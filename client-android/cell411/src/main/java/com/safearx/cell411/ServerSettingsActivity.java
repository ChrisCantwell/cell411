package com.safearx.cell411;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.text.InputType;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.IOException;

/** Also reachable before login, without relying on a response from the selected server. */
public class ServerSettingsActivity extends Activity {
  private EditText address;
  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    setTitle(R.string.server_settings);
    LinearLayout layout = new LinearLayout(this);
    layout.setOrientation(LinearLayout.VERTICAL);
    int padding = (int) (24 * getResources().getDisplayMetrics().density);
    layout.setPadding(padding, padding, padding, padding);
    TextView label = new TextView(this);
    label.setText(R.string.server_address_label);
    layout.addView(label);
    address = new EditText(this);
    address.setId(android.view.View.generateViewId());
    label.setLabelFor(address.getId());
    address.setSingleLine(true);
    address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
    address.setText(state == null ? ServerConfiguration.endpoint(this)
        : state.getString("address", ServerConfiguration.endpoint(this)));
    layout.addView(address);
    TextView help = new TextView(this);
    help.setText(R.string.server_address_help);
    layout.addView(help);
    Button defaults = new Button(this);
    defaults.setText(R.string.server_use_default);
    defaults.setOnClickListener(v -> address.setText(ServerAddress.DEFAULT));
    layout.addView(defaults);
    Button save = new Button(this);
    save.setText(R.string.server_save);
    layout.addView(save);
    Button cancel = new Button(this);
    cancel.setText(android.R.string.cancel);
    cancel.setOnClickListener(v -> finish());
    layout.addView(cancel);
    android.widget.ScrollView scroll = new android.widget.ScrollView(this);
    scroll.addView(layout);
    setContentView(scroll);
    cell411.ui.base.SystemInsets.apply(this);
    save.setOnClickListener(v -> {
      final String endpoint;
      try { endpoint = ServerAddress.normalize(address.getText().toString()); }
      catch (IllegalArgumentException ex) { address.setError(ex.getMessage()); return; }
      if (!cell411.compat.LocalNetworkAccess.ensure(this, endpoint)) return;
      if (endpoint.equals(ServerConfiguration.endpoint(this))) { finish(); return; }
      new AlertDialog.Builder(this).setTitle(R.string.server_change_title)
          .setMessage(getString(R.string.server_change_warning, endpoint))
          .setNegativeButton(android.R.string.cancel, null)
          .setPositiveButton(R.string.server_change_confirm, (dialog, which) -> {
            try {
              ServerConfiguration.select(this, endpoint);
              finishAffinity();
              android.os.Process.killProcess(android.os.Process.myPid());
            } catch (IOException ex) {
              address.setError(getString(R.string.server_save_failed));
            }
          }).show();
    });
  }
  @Override protected void onSaveInstanceState(Bundle state) {
    state.putString("address", address.getText().toString());
    super.onSaveInstanceState(state);
  }
}
