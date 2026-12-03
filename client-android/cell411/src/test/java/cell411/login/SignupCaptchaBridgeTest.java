package cell411.login;

import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/** Deterministic JVM tests for the sign-up captcha state machine. */
public class SignupCaptchaBridgeTest
{
  private static final String URL = SignupCaptchaBridge.CAPTCHA_URL;

  private static SignupCaptchaBridge pendingBridge()
  {
    SignupCaptchaBridge bridge = new SignupCaptchaBridge();
    bridge.markPending();
    return bridge;
  }

  @Test
  public void initialStateIsEmpty()
  {
    SignupCaptchaBridge bridge = new SignupCaptchaBridge();
    assertEquals(SignupCaptchaBridge.State.EMPTY, bridge.state());
    assertFalse(bridge.isReady());
    assertNull(bridge.token());
  }

  @Test
  public void markPendingTransitionsToPending()
  {
    SignupCaptchaBridge bridge = new SignupCaptchaBridge();
    bridge.markPending();
    assertEquals(SignupCaptchaBridge.State.PENDING, bridge.state());
    bridge.markPending(); // repeated markPending is harmless
    assertEquals(SignupCaptchaBridge.State.PENDING, bridge.state());
  }

  @Test
  public void markPendingAfterTerminalStateIsIgnored()
  {
    SignupCaptchaBridge bridge = pendingBridge();
    bridge.reset(); // back to EMPTY
    bridge.markPending();
    bridge.onToken("x"); // a rejected payload terminates the attempt
    bridge.markPending(); // must not rewind EXPIRED
    assertEquals(SignupCaptchaBridge.State.EXPIRED, bridge.state());
  }

  @Test
  public void validTokenFromPendingBecomesReadyAndStoresTrimmed()
  {
    SignupCaptchaBridge bridge = pendingBridge();
    bridge.onToken("  abc123DEF._~+=/-:  ");
    assertEquals(SignupCaptchaBridge.State.READY, bridge.state());
    assertTrue(bridge.isReady());
    assertEquals("abc123DEF._~+=/-:", bridge.token());
  }

  @Test
  public void invalidPayloadTerminatesWithoutStoringValue()
  {
    String[] bad = {null, "", "     ", "with space", "bad\ttoken",
                    "bad\nline", "x", "x1234567890abcd", repeat('a', 15)};
    for (String payload : bad) {
      SignupCaptchaBridge bridge = pendingBridge();
      bridge.onToken(payload);
      assertEquals(SignupCaptchaBridge.State.EXPIRED, bridge.state());
      assertFalse(bridge.isReady());
      assertNull(bridge.token());
    }
  }

  @Test
  public void realisticLongTokenAccepted()
  {
    // Real reCAPTCHA v2 tokens routinely exceed 512 characters; an
    // earlier cap rejected them and silently aborted the check.
    SignupCaptchaBridge bridge = pendingBridge();
    bridge.onToken(repeat('a', 800));
    assertEquals(SignupCaptchaBridge.State.READY, bridge.state());
    assertEquals(800, bridge.token().length());
  }

  @Test
  public void overlyLongPayloadRejected()
  {
    SignupCaptchaBridge bridge = pendingBridge();
    bridge.onToken(repeat('a', SignupCaptchaBridge.MAX_TOKEN_LENGTH));
    assertEquals(SignupCaptchaBridge.State.READY, bridge.state());
    assertEquals(SignupCaptchaBridge.MAX_TOKEN_LENGTH,
                 bridge.token().length());

    SignupCaptchaBridge bridge2 = pendingBridge();
    bridge2.onToken(
      repeat('a', SignupCaptchaBridge.MAX_TOKEN_LENGTH + 1));
    assertEquals(SignupCaptchaBridge.State.EXPIRED, bridge2.state());
    assertNull(bridge2.token());
  }

  @Test
  public void tokenFromNonPendingStateIgnored()
  {
    SignupCaptchaBridge fresh = new SignupCaptchaBridge();
    fresh.onToken("abc123");
    assertEquals(SignupCaptchaBridge.State.EMPTY, fresh.state());
    assertNull(fresh.token());

    SignupCaptchaBridge ready = pendingBridge();
    ready.onToken("first-token-abcdef123");
    ready.onToken("second-token"); // duplicate delivery ignored (16+ chars needed elsewhere)
    assertTrue(ready.isReady());
    assertEquals("first-token-abcdef123", ready.token());

    SignupCaptchaBridge terminated = pendingBridge();
    terminated.onToken("x"); // rejected payload terminates the attempt
    terminated.onToken("late-token-abcdef123");
    assertEquals(SignupCaptchaBridge.State.EXPIRED, terminated.state());
    assertNull(terminated.token());
  }

  @Test
  public void expiryOrErrorKeepsAttemptRetryableAndClearsToken()
  {
    SignupCaptchaBridge pending = pendingBridge();
    pending.onExpired();
    assertEquals(SignupCaptchaBridge.State.PENDING, pending.state());
    assertFalse(pending.isReady());
    assertNull(pending.token());

    SignupCaptchaBridge ready = pendingBridge();
    ready.onToken("abc123DEF._~+=/-:");
    ready.onExpired(); // late expiry clears the token but allows retry
    assertEquals(SignupCaptchaBridge.State.PENDING, ready.state());
    assertNull(ready.token());
    ready.onToken("retry-token-abcdef12"); // retry succeeds in place
    assertTrue(ready.isReady());

    SignupCaptchaBridge errored = pendingBridge();
    errored.onError(); // transient widget error never dismisses
    assertEquals(SignupCaptchaBridge.State.PENDING, errored.state());
    assertFalse(errored.isReady());
    assertNull(errored.token());

    SignupCaptchaBridge readyError = pendingBridge();
    readyError.onToken("abc123DEF._~+=/-:");
    readyError.onError(); // error after token clears it for a retry
    assertEquals(SignupCaptchaBridge.State.PENDING, readyError.state());
    assertNull(readyError.token());
  }

  @Test
  public void expiredIgnoredFromTerminalStates()
  {
    SignupCaptchaBridge bridge = new SignupCaptchaBridge();
    bridge.onExpired();
    assertEquals(SignupCaptchaBridge.State.EMPTY, bridge.state());

    bridge.markPending();
    bridge.reset();
    bridge.onExpired();
    assertEquals(SignupCaptchaBridge.State.EMPTY, bridge.state());

    SignupCaptchaBridge terminated = pendingBridge();
    terminated.onToken("x"); // rejected payload terminates the attempt
    terminated.onError(); // terminal EXPIRED cannot be rewound
    terminated.onExpired();
    assertEquals(SignupCaptchaBridge.State.EXPIRED, terminated.state());
  }

  @Test
  public void resetRestoresInitialState()
  {
    SignupCaptchaBridge bridge = pendingBridge();
    bridge.onToken("abc123DEF._~+=/-:");
    assertTrue(bridge.isReady());
    bridge.reset();
    assertEquals(SignupCaptchaBridge.State.EMPTY, bridge.state());
    assertFalse(bridge.isReady());
    assertNull(bridge.token());
  }

  @Test
  public void allowedUrlMatchesOnlyCaptchaPage()
  {
    assertTrue(SignupCaptchaBridge.isAllowedUrl(URL));
    assertTrue(SignupCaptchaBridge.isAllowedUrl("  " + URL + "  "));
    assertTrue(SignupCaptchaBridge.isAllowedUrl(
      "https://MAIL.GETCELL411.COM/app/captcha.html"));
    assertFalse(SignupCaptchaBridge.isAllowedUrl(null));
    assertFalse(SignupCaptchaBridge.isAllowedUrl(""));
    assertFalse(SignupCaptchaBridge.isAllowedUrl(
      "http://mail.getcell411.com/app/captcha.html"));
    assertFalse(SignupCaptchaBridge.isAllowedUrl(
      "https://evil.example.com/app/captcha.html"));
    assertFalse(SignupCaptchaBridge.isAllowedUrl(
      "https://mail.getcell411.com/app/captcha.html?x=1"));
    assertFalse(SignupCaptchaBridge.isAllowedUrl(
      "https://mail.getcell411.com/app/captcha.html#extra"));
    assertFalse(SignupCaptchaBridge.isAllowedUrl(
      "file:///android_asset/evil.html"));
  }

  @Test
  public void toStringNeverContainsToken()
  {
    SignupCaptchaBridge bridge = pendingBridge();
    String secret = "super-secret-token-abc123";
    bridge.onToken(secret);
    assertTrue(bridge.isReady());
    assertFalse(bridge.toString().contains(secret));
  }

  private static String repeat(char c, int count)
  {
    StringBuilder builder = new StringBuilder(count);
    for (int i = 0; i < count; i++) {
      builder.append(c);
    }
    return builder.toString();
  }
}
