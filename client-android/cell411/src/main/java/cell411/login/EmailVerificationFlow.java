package cell411.login;

import java.util.Locale;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

/**
 * Pure-Java mapping for the email-confirmation UX shared by login and
 * sign-up, mirroring the web client copy. Like {@link SignupCaptchaBridge},
 * it holds no Android dependencies so the behavior can be unit-tested on
 * the JVM (see EmailVerificationFlowTest).
 *
 * <p>The backend enforces confirm-before-login: logging into an account
 * whose address is not confirmed fails with Parse error code 205
 * (EMAIL_NOT_FOUND) and a "not verified" message, and the cloud function
 * {@code resendVerification} always succeeds (it is rate-limited
 * server-side) with a message meant for the user.
 */
public class EmailVerificationFlow
{
  /** Resulting UI state for an error outcome. */
  public enum ViewState
  {
    NONE,            // unrelated to email confirmation: keep existing handling
    UNVERIFIED_LOGIN // login refused because the address is not confirmed
  }

  /**
   * Parse error code returned by the server for an unconfirmed address
   * (EMAIL_NOT_FOUND). Kept here because this class owns the detection.
   */
  public static final int CODE_EMAIL_NOT_FOUND = 205;

  private EmailVerificationFlow()
  {
  }

  /** The server uses code 205 plus a "not verified" message for this case. */
  public static boolean isUnverifiedLoginError(int code, @Nullable String message)
  {
    return code == CODE_EMAIL_NOT_FOUND
      && message != null
      && message.toLowerCase(Locale.US).contains("not verified");
  }

  @Nonnull
  public static ViewState viewStateFor(int code, @Nullable String message)
  {
    return isUnverifiedLoginError(code, message)
      ? ViewState.UNVERIFIED_LOGIN
      : ViewState.NONE;
  }

  /** Heading of the post-signup confirmation dialog. */
  @Nonnull
  public static String checkEmailTitle()
  {
    return "Check your email";
  }

  /** Body shown after a successful sign-up; same copy as the web client. */
  @Nonnull
  public static String checkEmailMessage(@Nullable String email)
  {
    String address = email == null ? "" : email.trim();
    return "We sent a confirmation link to " + address
      + ". Click it to activate your account, then log in."
      + "\n\nIt can take a minute to arrive - check your spam folder too.";
  }

  /** Message when a login hits the confirm-before-login wall. */
  @Nonnull
  public static String unverifiedLoginMessage()
  {
    return "Your email is not confirmed yet. Check your inbox (and spam "
      + "folder) for the confirmation link.";
  }

  /**
   * The cloud function's message text is meant for the user; fall back to
   * the same wording when it is missing or blank.
   */
  @Nonnull
  public static String resendResultMessage(@Nullable String serverMessage)
  {
    if (serverMessage == null || serverMessage.trim().isEmpty()) {
      return "If that address has an account, a new confirmation email is "
        + "on its way.";
    }
    return serverMessage;
  }

  /** Shown when the resend call itself fails (network, etc.). */
  @Nonnull
  public static String resendFailureMessage()
  {
    return "Could not send the confirmation email. Please try again later.";
  }
}
