package cell411.login;

import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

/**
 * Deterministic JVM tests for the email-confirmation UX mapping. The
 * backend rejects an unconfirmed login with code 205 and a "not verified"
 * message; only that pairing triggers the resend affordance.
 */
public class EmailVerificationFlowTest
{
  private static final String VERIFIED_MISMATCH =
    "User email is not verified.";

  @Test
  public void code205WithNotVerifiedMessageIsDetected()
  {
    assertTrue(EmailVerificationFlow.isUnverifiedLoginError(
      205, VERIFIED_MISMATCH));
    assertTrue(EmailVerificationFlow.isUnverifiedLoginError(
      205, " User email is not verified. "));
    assertEquals(EmailVerificationFlow.ViewState.UNVERIFIED_LOGIN,
      EmailVerificationFlow.viewStateFor(205, VERIFIED_MISMATCH));
  }

  @Test
  public void detectionIsCaseInsensitive()
  {
    assertTrue(EmailVerificationFlow.isUnverifiedLoginError(
      205, "USER EMAIL IS NOT VERIFIED."));
    assertTrue(EmailVerificationFlow.isUnverifiedLoginError(
      205, "User Email Is Not Verified."));
  }

  @Test
  public void code205WithoutNotVerifiedMessageIsNotDetected()
  {
    // Not every 205 means an unconfirmed address; keep the plain error UI.
    assertFalse(EmailVerificationFlow.isUnverifiedLoginError(
      205, "Object not found"));
    assertEquals(EmailVerificationFlow.ViewState.NONE,
      EmailVerificationFlow.viewStateFor(205, "Object not found"));
  }

  @Test
  public void notVerifiedMessageWithOtherCodeIsNotDetected()
  {
    int[] codes = {-1, 0, 101, 200, 204, 206, 210};
    for (int code : codes) {
      assertFalse(
        "code " + code,
        EmailVerificationFlow.isUnverifiedLoginError(code, VERIFIED_MISMATCH));
      assertEquals(EmailVerificationFlow.ViewState.NONE,
        EmailVerificationFlow.viewStateFor(code, VERIFIED_MISMATCH));
    }
  }

  @Test
  public void nullOrEmptyMessageIsNotDetected()
  {
    assertFalse(EmailVerificationFlow.isUnverifiedLoginError(205, null));
    assertFalse(EmailVerificationFlow.isUnverifiedLoginError(205, ""));
    assertEquals(EmailVerificationFlow.ViewState.NONE,
      EmailVerificationFlow.viewStateFor(205, null));
  }

  @Test
  public void checkEmailMessageMatchesWebCopy()
  {
    String message = EmailVerificationFlow.checkEmailMessage(
      "rider@example.com");
    assertTrue(message.startsWith(
      "We sent a confirmation link to rider@example.com."));
    assertTrue(message.contains(
      "Click it to activate your account, then log in."));
    assertTrue(message.contains(
      "It can take a minute to arrive - check your spam folder too."));
  }

  @Test
  public void checkEmailMessageTrimsAddressAndToleratesNull()
  {
    String message = EmailVerificationFlow.checkEmailMessage(
      "  rider@example.com  ");
    assertTrue(message.contains(
      "We sent a confirmation link to rider@example.com."));
    String blank = EmailVerificationFlow.checkEmailMessage(null);
    assertFalse(blank.contains("   "));
    assertTrue(blank.startsWith("We sent a confirmation link to ."));
  }

  @Test
  public void unverifiedLoginMessageMatchesWebCopy()
  {
    assertEquals(
      "Your email is not confirmed yet. Check your inbox (and spam folder) "
        + "for the confirmation link.",
      EmailVerificationFlow.unverifiedLoginMessage());
  }

  @Test
  public void resendResultPrefersServerMessageButHasFallback()
  {
    String server = "If that address has an account, a new confirmation "
      + "email is on its way.";
    assertEquals(server, EmailVerificationFlow.resendResultMessage(server));
    assertEquals(server, EmailVerificationFlow.resendResultMessage(null));
    assertEquals(server, EmailVerificationFlow.resendResultMessage(""));
    assertEquals(server, EmailVerificationFlow.resendResultMessage("   "));
    assertEquals("  custom server message  ",
      EmailVerificationFlow.resendResultMessage("  custom server message  "));
  }

  @Test
  public void resendFailureMessageIsUserFacing()
  {
    assertFalse(EmailVerificationFlow.resendFailureMessage().isEmpty());
    assertFalse(EmailVerificationFlow.resendFailureMessage()
      .toLowerCase().contains("exception"));
  }

  @Test
  public void titleIsStable()
  {
    assertEquals("Check your email",
      EmailVerificationFlow.checkEmailTitle());
  }
}
