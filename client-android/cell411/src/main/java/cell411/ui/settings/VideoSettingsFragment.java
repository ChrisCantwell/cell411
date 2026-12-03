package cell411.ui.settings;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import androidx.annotation.CallSuper;

import com.safearx.cell411.R;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.streaming.StreamDestination;
import cell411.streaming.StreamDestinationStore;
import cell411.streaming.StreamService;
import cell411.streaming.StreamServices;
import cell411.streaming.StreamingActivity;
import cell411.ui.base.ModelBaseFragment;

/**
 * Bring-your-own-RTMP streaming settings: an OBS-style provider dial (common
 * tier + searchable full list) plus a Custom RTMP/RTMPS form. Provider facts
 * come from the bundled stream-services.json asset; the user supplies their
 * own credentials. Hard rule: stream keys and passwords live only in
 * {@link StreamDestinationStore} (Keystore-backed), go only to the user's
 * chosen provider, and must never reach any Cell411 service or log. Nothing
 * on this screen logs field values.
 */
public class VideoSettingsFragment
  extends ModelBaseFragment
{
  private static final String ASSET_NAME = "stream-services.json";
  private static final String CUSTOM_LABEL = "Custom RTMP/RTMPS";

  private StreamServices mServices;
  private StreamService mSelected;
  private StreamDestinationStore mStore;

  private LinearLayout mProviderList;
  private EditText mFilter;
  private View mForm;
  private TextView mProviderLabel;
  private Spinner mServer;
  private EditText mIngestUrl;
  private EditText mStreamKey;
  private Button mKeyLinkBtn;
  private EditText mUsername;
  private EditText mPassword;
  private EditText mWatchUrl;
  private CheckBox mSaveLocal;
  private TextView mStatus;

  public VideoSettingsFragment()
  {
    super(R.layout.fragment_video_settings);
  }

  @Override
  public void onViewCreated(@Nonnull View view,
                            @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);

    mProviderList = view.findViewById(R.id.stream_provider_list);
    mFilter = view.findViewById(R.id.stream_provider_filter);
    mForm = view.findViewById(R.id.stream_form);
    mProviderLabel = view.findViewById(R.id.stream_provider_label);
    mServer = view.findViewById(R.id.stream_server);
    mIngestUrl = view.findViewById(R.id.stream_ingest_url);
    mStreamKey = view.findViewById(R.id.stream_key);
    mKeyLinkBtn = view.findViewById(R.id.stream_key_link_btn);
    mUsername = view.findViewById(R.id.stream_username);
    mPassword = view.findViewById(R.id.stream_password);
    mWatchUrl = view.findViewById(R.id.stream_watch_url);
    mSaveLocal = view.findViewById(R.id.stream_save_local);
    mStatus = view.findViewById(R.id.stream_status);
    Button customBtn = view.findViewById(R.id.stream_custom_btn);
    Button saveBtn = view.findViewById(R.id.stream_save_btn);

    try {
      mServices = StreamServices.parse(readAsset(view));
    } catch (Exception e) {
      mStatus.setText(R.string.stream_load_failed);
      customBtn.setEnabled(false);
      return;
    }
    try {
      mStore = StreamDestinationStore.open(view.getContext());
    } catch (Exception e) {
      mStatus.setText(R.string.stream_store_failed);
      return;
    }

    renderProviders(null);
    mFilter.addTextChangedListener(new TextWatcher() {
      @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
      @Override public void onTextChanged(CharSequence s, int a, int b, int c) { }
      @Override public void afterTextChanged(Editable s) {
        renderProviders(s.toString());
      }
    });
    customBtn.setOnClickListener(v -> selectService(null));
    view.findViewById(R.id.stream_open_screen_btn)
        .setOnClickListener(v -> startActivity(
            new Intent(v.getContext(), StreamingActivity.class)));
    saveBtn.setOnClickListener(v -> saveDestination());
    mKeyLinkBtn.setOnClickListener(v -> openKeyLink());

    mServer.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
      @Override public void onItemSelected(AdapterView<?> parent, View v, int pos, long id) {
        if (mSelected != null && pos < mSelected.servers.size()) {
          mIngestUrl.setText(mSelected.servers.get(pos).url);
        }
      }
      @Override public void onNothingSelected(AdapterView<?> parent) { }
    });

    StreamDestination saved = mStore.load();
    if (saved != null) {
      selectService(mServices.find(saved.providerName));
      mIngestUrl.setText(saved.ingestUrl);
      mStreamKey.setText(saved.streamKey);
      mUsername.setText(saved.username);
      mPassword.setText(saved.password);
      mWatchUrl.setText(saved.watchUrl);
      mSaveLocal.setChecked(saved.saveLocalCopy);
    }
  }

  private String readAsset(View view) throws Exception {
    try (InputStream in = view.getContext().getAssets().open(ASSET_NAME)) {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      byte[] buf = new byte[8192];
      int n;
      while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
      return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }
  }

  private void renderProviders(@Nullable String query) {
    mProviderList.removeAllViews();
    boolean grouped = query == null || query.trim().isEmpty();
    if (grouped) {
      addHeader(R.string.stream_common_header);
      for (StreamService s : mServices.common()) addRow(s);
      addHeader(R.string.stream_all_header);
      for (StreamService s : mServices.all()) if (!s.common) addRow(s);
    } else {
      for (StreamService s : mServices.search(query)) addRow(s);
    }
  }

  private void addHeader(int resId) {
    TextView header = new TextView(getContext());
    header.setText(resId);
    header.setPadding(24, 24, 24, 8);
    header.setTextAppearance(android.R.style.TextAppearance_Medium);
    header.setTypeface(header.getTypeface(), android.graphics.Typeface.BOLD);
    mProviderList.addView(header);
  }

  private void addRow(StreamService service) {
    TextView row = new TextView(getContext());
    row.setText(service.name);
    row.setPadding(24, 20, 24, 20);
    row.setClickable(true);
    TypedValue tv = new TypedValue();
    if (row.getContext().getTheme().resolveAttribute(
        android.R.attr.selectableItemBackground, tv, true)) {
      row.setBackgroundResource(tv.resourceId);
    }
    row.setOnClickListener(v -> selectService(service));
    mProviderList.addView(row, new LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
  }

  /** Null service selects Custom mode. */
  private void selectService(@Nullable StreamService service) {
    mSelected = service;
    mForm.setVisibility(View.VISIBLE);
    mProviderLabel.setText(service == null ? CUSTOM_LABEL : service.name);
    mKeyLinkBtn.setVisibility(
        service != null && service.streamKeyLink != null ? View.VISIBLE : View.GONE);
    if (service == null) {
      mServer.setVisibility(View.GONE);
      mIngestUrl.setText("");
      return;
    }
    List<String> names = new ArrayList<>();
    for (StreamService.IngestServer s : service.servers) names.add(s.name);
    if (names.size() > 1) {
      ArrayAdapter<String> adapter = new ArrayAdapter<>(requireContext(),
          android.R.layout.simple_spinner_item, names);
      adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
      mServer.setAdapter(adapter);
      mServer.setVisibility(View.VISIBLE);
    } else {
      mServer.setVisibility(View.GONE);
    }
    mIngestUrl.setText(service.servers.get(0).url);
  }

  private void openKeyLink() {
    if (mSelected == null || mSelected.streamKeyLink == null) return;
    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(mSelected.streamKeyLink));
    try {
      startActivity(intent);
    } catch (Exception e) {
      mStatus.setText(R.string.stream_no_browser);
    }
  }

  private void saveDestination() {
    String provider = mSelected == null ? CUSTOM_LABEL : mSelected.name;
    String url = mIngestUrl.getText().toString().trim();
    String key = mStreamKey.getText().toString().trim();
    String err = StreamDestination.validate(provider, url, key);
    if (err != null) {
      mStatus.setText(err);
      return;
    }
    StreamDestination d = new StreamDestination(provider, url, key,
        mUsername.getText().toString().trim(),
        mPassword.getText().toString(),
        mWatchUrl.getText().toString().trim(),
        mSaveLocal.isChecked());
    mStore.save(d);
    mStatus.setText(R.string.stream_saved);
  }

  @CallSuper
  @Override
  public void onResume()
  {
    super.onResume();
  }

  @CallSuper
  @Override
  public void onPause()
  {
    super.onPause();
  }
}
