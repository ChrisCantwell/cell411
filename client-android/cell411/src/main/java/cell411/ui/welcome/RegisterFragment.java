package cell411.ui.welcome;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.text.style.ClickableSpan;
import android.text.style.URLSpan;
import android.view.View;
import android.widget.EditText;
import android.widget.Spinner;
import android.widget.TextView;

import cell411.ui.base.BaseApp;

import com.parse.ParseException;
import com.safearx.cell411.R;

import java.util.HashMap;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.model.CountryInfo;
import cell411.login.EmailVerificationDialogs;
import cell411.login.SignupCaptchaBridge;
import cell411.login.SignupCaptchaDialog;
import cell411.ui.Cell411GuiUtils;
import cell411.ui.base.BaseActivity;
import cell411.ui.base.BaseFragment;
import cell411.utils.concurrent.ThreadUtil;
import cell411.utils.Util;
import cell411.utils.io.XLog;
import cell411.utils.reflect.XTAG;

import com.parse.ParseCloud;

/**
 * Created by Sachin on 14-04-2016.
 */
public class RegisterFragment
  extends BaseFragment
{
  private static final XTAG TAG = new XTAG();

  static {
    XLog.i(TAG, "loading class");
  }

  private EditText etEmail;
  private EditText etPassword;
  private EditText etFirstName;
  private EditText etLastName;
  private EditText etMobile;
  private Spinner spCountryCode;
  private AccountFragment mAccountFragment;
  /** Transient sign-up state: captcha token (via bridge) + params. */
  private SignupCaptchaBridge mCaptchaBridge;
  private Map<String, Object> mSignupParams;

  public RegisterFragment()
  {
    super(R.layout.fragment_register);
  }

  @Nonnull
  private ClickableSpan getClickableSpan(URLSpan span)
  {
    return new ClickableSpan()
    {
      public void onClick(View view)
      {
        if (span.getURL().equals("terms")) {
          Intent intentWeb = new Intent(Intent.ACTION_VIEW);
          intentWeb.setData(
            Uri.parse(getString(R.string.terms_and_conditions_url)));
          startActivity(intentWeb);
        }
      }
    };
  }

  public void onClick(View v)
  {
    int id = v.getId();
    if (id == R.id.txt_btn_sign_up) {
      signUp();
    } else if (id == R.id.lbl_terms_and_conditions_part_1) {
      Intent intentWeb = new Intent(Intent.ACTION_VIEW);
      intentWeb.setData(
        Uri.parse(getString(R.string.terms_and_conditions_url)));
      startActivity(intentWeb);
    }
  }

  private void signUp()
  {
    if (ThreadUtil.isMainThread()) {
      
      ThreadUtil.onExec(this::signUp);
      return;
    }
    Map<String, String> vals = new TreeMap<>();
    try {
      vals.put("email", getText(etEmail, R.string.validation_email));
      vals.put("password", getText(etPassword, R.string.validation_password));
      vals.put("firstName",
        getText(etFirstName, R.string.validation_firstname));
      vals.put("lastName",
        getText(etLastName, R.string.validation_lastname));
      vals.put("mobileNumber",
        getText(etMobile, R.string.validation_mobile_number));

      String temp = vals.get("email");
      if (temp != null && temp.contains("@")) {
        vals.put("email", Util.lc(Util.trim(temp)));
      } else {
        throw new ParseException(ParseException.OTHER_CAUSE,
          getString(R.string.validation_email_invalid));
      }
      Map<String, Object> params = buildSignupParams(vals);
      requestCaptcha(params);
    } catch (Throwable e) {
      // Never log raw exceptions; show a generic failure category.
      // ParseExceptions here carry our own validation messages.
      if (e instanceof ParseException) {
        showAlertDialog("alert", e.getMessage());
      } else {
        showAlertDialog("alert",
          "Sign-up failed (unexpected). Please try again.");
      }
    }
  }

  /**
   * Builds the body for the shared cloud function "signUp", matching the
   * web client: {username: email, email, password, ...} plus the captcha
   * token added later. The server function creates the five default
   * private cells; the client must not create them again.
   */
  @Nonnull
  private Map<String, Object> buildSignupParams(@Nonnull Map<String, String> vals)
  {
    String email = Objects.requireNonNull(vals.get("email"));
    String password = Objects.requireNonNull(vals.get("password"));
    String firstName = Objects.requireNonNull(vals.get("firstName"));
    String lastName = Objects.requireNonNull(vals.get("lastName"));
    String mobileNumber = Objects.requireNonNull(vals.get("mobileNumber"));
    if (!mobileNumber.startsWith("+")) {
      String cc = ((CountryInfo) spCountryCode.getSelectedItem()).dialingCode;
      mobileNumber = cc + mobileNumber;
    }
    Map<String, Object> params = new HashMap<>();
    params.put("username", email);
    params.put("email", email);
    params.put("password", password);
    params.put("firstName", firstName);
    params.put("lastName", lastName);
    params.put("mobileNumber", mobileNumber);
    params.put("roleId", 0);
    params.put("phoneVerified", false);
    params.put("newPublicCellAlert", false);
    params.put("patrolMode", false);
    params.put("emailVerified", false);
    return params;
  }

  /** Shows the human-check dialog on the UI thread. */
  private void requestCaptcha(@Nonnull Map<String, Object> params)
  {
    mSignupParams = params;
    ThreadUtil.onMain(() -> showCaptchaDialog());
  }

  private void showCaptchaDialog()
  {
    BaseActivity activity = BaseApp.req().getCurrentActivity();
    if (activity == null || !isAdded() || mSignupParams == null) {
      clearCaptcha();
      return;
    }
    mCaptchaBridge = SignupCaptchaDialog.show(activity,
      new SignupCaptchaDialog.Callback()
      {
        public void onCaptchaToken(String token)
        {
          // The token lives in transient fields only and is never logged.
          Map<String, Object> params = mSignupParams;
          if (!isAdded() || params == null) {
            clearCaptcha();
            return;
          }
          params.put("captchaToken", token);
          ThreadUtil.onExec(() -> continueSignUp(params));
        }

        public void onCaptchaAborted()
        {
          // Expired, rejected, or cancelled: clear the token and stay
          // on the form.
          clearCaptcha();
        }
      });
  }

  /**
   * Calls the shared cloud function "signUp" and, on success, shows the
   * check-your-email confirmation instead of opening a session: the
   * backend enforces confirm-before-login, so a password login for the
   * fresh account would fail with error 205 until the emailed link is
   * clicked.
   */
  private void continueSignUp(@Nonnull Map<String, Object> params)
  {
    try {
      Map<String, Object> result = ParseCloud.run("signUp", params);
      if (result == null || !Boolean.TRUE.equals(result.get("success"))) {
        Object message = result == null ? null : result.get("message");
        showAlertDialog("alert", "Sign-up failed: " +
          (message == null ? "please try again." : message));
        clearCaptcha();
        return;
      }
      clearCaptcha();
      showCheckEmail((String) params.get("email"));
    } catch (Throwable e) {
      showAlertDialog("alert", "Sign-up failed (" + failureCategory(e) +
        "). Please try again.");
      clearCaptcha();
    }
  }

  /**
   * Shows the check-your-email dialog; dismissing it returns the user to
   * the login form, whose resend affordance covers missed emails.
   */
  private void showCheckEmail(String email)
  {
    ThreadUtil.onMain(() ->
    {
      if (!isAdded()) {
        return;
      }
      EmailVerificationDialogs.showCheckEmailDialog(email,
        () -> ThreadUtil.onMain(this::backToLogin));
    });
  }

  /** Returns from the confirmation step to the login form. */
  private void backToLogin()
  {
    if (isAdded() && mAccountFragment != null) {
      mAccountFragment.selectFragment(LoginFragment.class);
    }
  }

  /** Removes transient captcha state; the user stays on the form. */
  private void clearCaptcha()
  {
    SignupCaptchaBridge bridge = mCaptchaBridge;
    if (bridge != null) {
      bridge.reset();
    }
    mCaptchaBridge = null;
    mSignupParams = null;
  }

  /** @return a coarse, non-identifying failure category for display. */
  @Nonnull
  private static String failureCategory(Throwable e)
  {
    if (e instanceof ParseException) {
      ParseException pe = (ParseException) e;
      switch (pe.getCode()) {
        case ParseException.CONNECTION_FAILED:
        case ParseException.TIMEOUT:
          return "network";
        case ParseException.USERNAME_TAKEN:
        case ParseException.EMAIL_TAKEN:
          return "duplicate";
        default:
          return "server";
      }
    }
    return "unexpected";
  }

  private String getText(EditText editText, int msgId)
  {
    String res = editText.getText().toString().trim();
    if (res.isEmpty()) {
      showToast(msgId);
      return null;
    } else {
      return res;
    }
  }

  @Override
  public void onViewCreated(@Nonnull View view,
                            @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    assert isAdded();
    mAccountFragment = (AccountFragment) getParentFragment();
    etEmail = view.findViewById(R.id.et_email);
    etPassword = view.findViewById(R.id.et_password);
    etFirstName = view.findViewById(R.id.et_first_name);
    etLastName = view.findViewById(R.id.et_last_name);
    etMobile = view.findViewById(R.id.et_mobile);
    TextView txtBtnSignUp = view.findViewById(R.id.txt_btn_sign_up);
    TextView txtBtnTermsAndConditions =
      view.findViewById(R.id.lbl_terms_and_conditions_part_1);
    txtBtnTermsAndConditions.setOnClickListener(this::onClick);
    String text = getString(R.string.t_n_c, getString(R.string.app_name),
      getString(R.string.btn_terms_and_conditions));
    Cell411GuiUtils.setTextViewHTML(txtBtnTermsAndConditions, text,
      this::getClickableSpan);
    TextView txtBtnSignIn = view.findViewById(R.id.txt_btn_sign_in);
    txtBtnSignUp.setOnClickListener(this::onClick);
    txtBtnSignIn.setOnClickListener(this::toLoginFragment);

    view.findViewById(R.id.rl_separator).setVisibility(View.GONE);
      BaseActivity activity = BaseApp.req().getCurrentActivity();
    assert activity != null;
    spCountryCode = Cell411GuiUtils.createCCSpinner(activity, null, null);
  }

  public void toLoginFragment(final View view)
  {
    mAccountFragment.selectFragment(LoginFragment.class);
  }
}

