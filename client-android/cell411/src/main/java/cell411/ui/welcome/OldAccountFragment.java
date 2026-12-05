package cell411.ui.welcome;

import android.os.Bundle;
import android.view.View;
import android.widget.EditText;

import com.parse.ParseCloud;
import com.parse.model.ParseUser;
import com.safearx.cell411.R;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.ui.base.BaseFragment;
import cell411.utils.concurrent.ThreadUtil;

/**
 * Old-account choice. The server never says whether the password matched.
 * A proof email is sent only when it did. Finishing the restore requires the
 * person to already be signed in to the confirmed new account.
 */
public class OldAccountFragment extends BaseFragment {
  private EditText mEmail;
  private EditText mPassword;
  private EditText mProof;
  private AccountFragment mAccountFragment;

  public OldAccountFragment() {
    super(R.layout.fragment_old_account);
  }

  @Override
  public void onViewCreated(@Nonnull View view, @Nullable Bundle savedInstanceState) {
    super.onViewCreated(view, savedInstanceState);
    mAccountFragment = (AccountFragment) getParentFragment();
    mEmail = view.findViewById(R.id.et_old_email);
    mPassword = view.findViewById(R.id.et_old_password);
    mProof = view.findViewById(R.id.et_restore_proof);
    view.findViewById(R.id.txt_btn_request_restore).setOnClickListener(v -> requestProof());
    view.findViewById(R.id.txt_btn_finish_restore).setOnClickListener(v -> finishRestore());
    view.findViewById(R.id.txt_btn_old_account_back).setOnClickListener(v ->
      mAccountFragment.selectFragment(LoginFragment.class));
  }

  private void requestProof() {
    final String email = mEmail.getText().toString().trim().toLowerCase(Locale.US);
    final String password = mPassword.getText().toString();
    if (email.isEmpty() || !email.contains("@") || password.isEmpty()) {
      showAlertDialog("alert", getString(R.string.old_account_need_both));
      return;
    }
    ThreadUtil.onExec(() -> {
      try {
        Map<String, Object> params = new HashMap<>();
        params.put("email", email);
        params.put("password", password);
        ParseCloud.run("beginHistoricalClaim", params);
        ThreadUtil.onMain(() -> {
          mPassword.setText("");
          showAlertDialog("alert", getString(R.string.old_account_requested));
        });
      } catch (Throwable e) {
        ThreadUtil.onMain(() -> showAlertDialog("alert", getString(R.string.old_account_failed)));
      }
    });
  }

  private void finishRestore() {
    final String token = mProof.getText().toString().trim();
    if (ParseUser.getCurrentUser() == null) {
      showAlertDialog("alert", getString(R.string.old_account_sign_in_first));
      return;
    }
    if (token.isEmpty()) {
      showAlertDialog("alert", getString(R.string.old_account_need_proof));
      return;
    }
    ThreadUtil.onExec(() -> {
      try {
        Map<String, Object> params = new HashMap<>();
        params.put("token", token);
        ParseCloud.run("confirmHistoricalClaim", params);
        ThreadUtil.onMain(() -> {
          mProof.setText("");
          showAlertDialog("alert", getString(R.string.old_account_restored));
        });
      } catch (Throwable e) {
        ThreadUtil.onMain(() -> showAlertDialog("alert", getString(R.string.old_account_failed)));
      }
    });
  }
}
