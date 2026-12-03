package cell411.login;

import androidx.appcompat.app.AlertDialog;

import java.util.HashMap;
import java.util.Map;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.methods.Dialogs;
import cell411.ui.base.DialogShower;
import cell411.utils.Util;
import cell411.utils.concurrent.ThreadUtil;
import cell411.utils.except.TheWolf;

import com.parse.ParseCloud;

/**
 * AlertDialogs for the email-confirmation UX, following the app's
 * {@link Dialogs} helpers. "Resend confirmation email" calls the
 * {@code resendVerification} cloud function and shows its message as a
 * toast; the dismiss button returns the user to the login form. Outcome
 * mapping lives in the pure class {@link EmailVerificationFlow}.
 */
public class EmailVerificationDialogs
{
  /**
   * Shown after a completed sign-up: the account cannot be used until the
   * emailed link is clicked, so no session is opened. Dismissal runs
   * {@code onBackToLogin} (on the main thread).
   */
  public static void showCheckEmailDialog(@Nullable String email,
                                          @Nullable Runnable onBackToLogin)
  {
    show(email, EmailVerificationFlow.checkEmailMessage(email),
      "Back to login", onBackToLogin);
  }

  /** Shown when a login is refused for an unconfirmed address. */
  public static void showUnverifiedLoginDialog(@Nullable String email)
  {
    show(email, EmailVerificationFlow.unverifiedLoginMessage(), "OK", null);
  }

  private static void show(@Nullable String email, @Nonnull String message,
                           @Nonnull String dismissLabel,
                           @Nullable Runnable onBackToLogin)
  {
    final boolean hasAddress = !Util.isNoE(email);
    DialogShower shower = new DialogShower()
    {
      @Override
      protected AlertDialog createDialog()
      {
        AlertDialog.Builder builder =
          new AlertDialog.Builder(mActivity, getThemeRes());
        builder.setTitle(EmailVerificationFlow.checkEmailTitle());
        builder.setMessage(message);
        if (hasAddress) {
          builder.setPositiveButton("Resend confirmation email",
            (dialog, which) -> sendResendRequest(email));
        }
        builder.setNegativeButton(dismissLabel, null);
        final AlertDialog dialog = builder.create();
        dialog.setCancelable(false);
        dialog.setOnDismissListener(dialog1 ->
        {
          Dialogs.getShowing().removeIf((d) -> d == dialog1);
          if (onBackToLogin != null) {
            onBackToLogin.run();
          }
        });
        return dialog;
      }
    };
    ThreadUtil.onMain(shower);
  }

  /**
   * Calls the rate-limited cloud function off the main thread. It always
   * "succeeds"; the failure path covers lost connectivity. The resulting
   * message text is shown to the user as a toast.
   */
  private static void sendResendRequest(@Nonnull String email)
  {
    ThreadUtil.onExec(() ->
    {
      String message;
      try {
        Map<String, Object> params = new HashMap<>();
        params.put("email", email);
        Map<String, Object> result = ParseCloud.run("resendVerification", params);
        message = EmailVerificationFlow.resendResultMessage(
          result == null ? null : (String) result.get("message"));
      } catch (Throwable e) {
        message = EmailVerificationFlow.resendFailureMessage();
      }
      String finalMessage = message;
      ThreadUtil.onMain(() -> TheWolf.showToast(finalMessage));
    });
  }
}
