package cell411.login;

import java.util.Locale;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

/**
 * Plain-Java state machine for the sign-up human check (captcha). The
 * captcha web page hands its result to a WebView JavascriptInterface
 * named {@link #BRIDGE_NAME}, which forwards to {@link #onToken} and
 * {@link #onExpired}.
 *
 * Holds the captcha token as a transient field only. The token never
 * appears in {@link #toString()} and never reaches a log.
 */
public class SignupCaptchaBridge
{
  /** States of the sign-up captcha flow. */
  public enum State
  {
    EMPTY,   // no attempt in progress
    PENDING, // dialog shown, waiting for the page to report a result
    READY,   // a valid token has been received and stored
    EXPIRED  // a rejected payload terminated the attempt (tamper path)
  }

  /** Name of the JavascriptInterface exposed to the captcha page. */
  public static final String BRIDGE_NAME = "AndroidBridge";

  /** The only URL the captcha WebView is allowed to load. */
  public static final String CAPTCHA_URL =
    "https://mail.getcell411.com/app/captcha.html";

  /**
   * Upper bound for accepted token payloads. reCAPTCHA v2 tokens are
   * long (routinely 500-1200 characters); keep generous headroom.
   */
  public static final int MAX_TOKEN_LENGTH = 4096;

  /** Lower bound for accepted token payloads. */
  public static final int MIN_TOKEN_LENGTH = 16;

  @Nonnull
  private State mState = State.EMPTY;

  /** Transient token; cleared by {@link #reset()} and {@link #onExpired()}. */
  @Nullable
  private String mToken;

  /**
   * Marks the attempt pending after the dialog has been shown. No-op
   * unless the state is EMPTY.
   */
  public void markPending()
  {
    if (mState == State.EMPTY) {
      mState = State.PENDING;
    }
  }

  /**
   * Called by the JavascriptInterface when the page reports a token.
   * Accepted only while PENDING and only for a valid payload; a
   * rejected payload terminates the attempt like an expiry, without
   * ever storing or logging the rejected value.
   */
  public void onToken(@Nullable String token)
  {
    if (mState != State.PENDING) {
      return; // too early, duplicate, or already finished
    }
    if (!isValidTokenPayload(token)) {
      mToken = null;
      mState = State.EXPIRED;
      return;
    }
    String trimmed = token.trim();
    mToken = trimmed;
    mState = State.READY;
  }

  /**
   * Called by the JavascriptInterface when the page reports expiry.
   * Clears any stored token and keeps the attempt PENDING so the user
   * can simply re-run the check in the same dialog.
   */
  public void onExpired()
  {
    if (mState == State.PENDING || mState == State.READY) {
      mToken = null;
      mState = State.PENDING;
    }
  }

  /**
   * Called by the JavascriptInterface when the widget reports an error
   * (for example a transient network failure on Google's side). Clears
   * any stored token and keeps the attempt PENDING so the user can
   * retry in the same dialog. Errors never dismiss the check.
   */
  public void onError()
  {
    if (mState == State.PENDING || mState == State.READY) {
      mToken = null;
      mState = State.PENDING;
    }
  }

  /**
   * Clears the token and returns to the initial state; used on Cancel
   * and to dispose the bridge once sign-up has completed or aborted.
   */
  public void reset()
  {
    mToken = null;
    mState = State.EMPTY;
  }

  @Nonnull
  public State state()
  {
    return mState;
  }

  /** @return true only in the READY state. */
  public boolean isReady()
  {
    return mState == State.READY;
  }

  /** @return the stored token; only meaningful while READY. */
  @Nullable
  public String token()
  {
    return mToken;
  }

  /**
   * Small payload check for tokens offered by the page: trimmed, non-
   * empty, bounded, and made only of printable ASCII characters with
   * no embedded whitespace or control characters.
   */
  public static boolean isValidTokenPayload(@Nullable String raw)
  {
    if (raw == null) {
      return false;
    }
    String trimmed = raw.trim();
    if (trimmed.length() < MIN_TOKEN_LENGTH ||
      trimmed.length() > MAX_TOKEN_LENGTH)
    {
      return false;
    }
    for (int i = 0; i < trimmed.length(); i++) {
      char c = trimmed.charAt(i);
      if (c < 33 || c > 126) { // no spaces, whitespace, or control chars
        return false;
      }
    }
    return true;
  }

  /**
   * Allow-list: only the captcha page URL may load (scheme https,
   * host mail.getcell411.com, exact path, case-insensitive compare).
   */
  public static boolean isAllowedUrl(@Nullable String url)
  {
    if (url == null) {
      return false;
    }
    String trimmed = url.trim().toLowerCase(Locale.US);
    return trimmed.equals(CAPTCHA_URL.toLowerCase(Locale.US));
  }

  /** Generic representation; never includes the token. */
  @Nonnull
  @Override
  public String toString()
  {
    return "SignupCaptchaBridge{state=" + mState + ", token=<withheld>}";
  }
}
