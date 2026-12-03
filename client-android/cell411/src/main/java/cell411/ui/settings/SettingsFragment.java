package cell411.ui.settings;

import android.Manifest;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.widget.SeekBar;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatDelegate;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import cell411.methods.Dialogs;
import cell411.ui.base.*;
import cell411.utils.concurrent.ThreadUtil;
import com.google.android.material.floatingactionbutton.FloatingActionButton;
import com.parse.Parse;
import com.safearx.cell411.Cell411;
import com.safearx.cell411.R;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.model.XUser;
import cell411.utils.LocationUtil;
import cell411.utils.Util;

/**
 * Created by Sachin on 19-04-2016.
 */
public class SettingsFragment
  extends ModelBaseFragment
{
  private static final int PERMISSION_CAMERA = 1;
  FragmentFactory mVideoSettingsFactory =
    FragmentFactory.fromClass(VideoSettingsFragment.class);
  FragmentFactory mSpammedUsersFactory =
    FragmentFactory.fromClass(SpammedUsersFragment.class);
  private boolean mIsLocationAccuracyEnabled;
  private boolean mIsLocationUpdateEnabled;
  private boolean mIsDarkModeEnabled;

  private boolean mPatrolMode;
  private int mPatrolModeRadius;
  private boolean mUseMetric;
  private FloatingActionButton mFabNewPublicCellAlert;
  private FloatingActionButton mFabPatrolMode;
  private FloatingActionButton mFabDarkMode;
  private TextView mTxtDownloadData;
  private int mEnabledColor;
  private int mDisabledColor;
  private SharedPreferences mPrefs;

  private TextView mTxtLblMiles;
  private TextView mTxtLblKilometers;
  private TextView mTxtLblPatrolRange;
  private TextView mTxtPatrolRadius;
  private FloatingActionButton mFabGPSAccurateTracking;
  private FloatingActionButton mFabLocationUpdates;
  private TextView mTxtRingtoneSettings;

  public SettingsFragment()
  {
    super(R.layout.fragment_settings);
  }

  @Override
  public void onViewCreated(@Nonnull View view,
                            @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    mFabDarkMode = findViewById(R.id.fab_dark_mode);
    mFabNewPublicCellAlert = findViewById(R.id.fab_new_public_cell_alert);
    mTxtLblMiles = findViewById(R.id.txt_lbl_miles);
    mTxtLblKilometers = findViewById(R.id.txt_lbl_kilometers);
    mTxtLblPatrolRange = findViewById(R.id.txt_lbl_patrol_range);
    mTxtPatrolRadius = findViewById(R.id.txt_patrol_radius);
    mFabGPSAccurateTracking = findViewById(R.id.fab_gps_accurate_tracking);
    mFabLocationUpdates = findViewById(R.id.fab_location_updates);
    mTxtRingtoneSettings = findViewById(R.id.btn_ringtone_settings);
    TextView txtSpammedUsers = findViewById(R.id.txt_btn_spammed_users);
    mEnabledColor = getColor(R.color.colorAccent);
    mDisabledColor = getColor(R.color.gray_ccc);
    mPrefs = Cell411.req().getAppPrefs();
    // Single source of truth is the "metric" string key (written by the unit
    // buttons and on pause, read by LocationUtil). The old "useMetric"
    // boolean was never written anywhere, so this read always came back false
    // and the unit selection silently reset to miles on every screen open.
    mUseMetric = "kms".equals(mPrefs.getString("metric", "miles"));
    mIsDarkModeEnabled = mPrefs.getBoolean("DarkMode", false);
    mIsLocationAccuracyEnabled = mPrefs.getBoolean("LocationAccuracy", true);
    mIsLocationUpdateEnabled = mPrefs.getBoolean("LocationUpdate", true);
    setDarkModeEnabled(mIsDarkModeEnabled);
    setNewPublicCellAlert(getNewPublicCellAlert());
    mFabNewPublicCellAlert.setOnClickListener(v ->
    {
      setNewPublicCellAlert(!getNewPublicCellAlert());
      String format = "New Public Cell Alerts " +
        (getNewPublicCellAlert() ? "enabled" : "disabled");
      showToast(format);
    });
    setUseMetric(mUseMetric);
    mTxtLblMiles.setOnClickListener(v ->
    {
      setUseMetric(false);
      showToast("Metric distances disabled");
    });
    mTxtLblKilometers.setOnClickListener(v ->
    {
      setUseMetric(true);
      showToast("Metric distances enabled");
    });
    setLocationAccuracyEnabled(mIsLocationAccuracyEnabled, false);
    mFabGPSAccurateTracking.setOnClickListener(v ->
    {
      setLocationAccuracyEnabled(!mIsLocationAccuracyEnabled, true);
    });
    setLocationUpdateEnabled(mIsLocationUpdateEnabled, false);
    mFabLocationUpdates.setOnClickListener(v ->
    {
      boolean turningOff = mIsLocationUpdateEnabled;
      if (turningOff && (mPatrolMode || getNewPublicCellAlert())) {
        // Warn before killing features that need location updates.
        showPatrolModeAlertDialog();
      } else {
        setLocationUpdateEnabled(!mIsLocationUpdateEnabled, true);
      }
    });
    setNewPublicCellAlert(getNewPublicCellAlert());
    txtSpammedUsers.setOnClickListener(this::onClick);
    mTxtDownloadData = findViewById(R.id.txt_btn_download_data);
    mTxtDownloadData.setOnClickListener(v -> downloadUserData());
    if (System.currentTimeMillis() <
      mPrefs.getLong("DisableDownloadUntil", 0))
    {
      // If current time is less than the time until which the button should
      // be disabled,
      // then gray out the button and disabled it
      mTxtDownloadData.setBackgroundColor(Color.GRAY);
      mTxtDownloadData.setEnabled(false);
    }
    TextView txtDeleteAccount = findViewById(R.id.txt_btn_delete_account);
    txtDeleteAccount.setOnClickListener(
      v -> Dialogs.showConfirmDeletionAlertDialog(BaseApp.req().getCurrentActivity()));
    applyPatrolModeSettingsIfEnabled();
    applyLiveStreamingSettingsIfEnabled();
  }

  @Override
  public void onPause()
  {
    super.onPause();
    SharedPreferences.Editor editor = mPrefs.edit();
    editor.putBoolean("LocationAccuracy", mIsLocationAccuracyEnabled);
    editor.putString("metric", mUseMetric ? "kms" : "miles");
    editor.putBoolean("LocationUpdate", mIsLocationUpdateEnabled);
    editor.putBoolean("DarkMode", mIsDarkModeEnabled);

    editor.putInt("patrolModeRadius", mPatrolModeRadius);
    editor.apply();
  }

  private void setDarkModeEnabled(boolean enabled)
  {
    mFabDarkMode.setImageResource(R.drawable.fab_dark_mode);
    mFabDarkMode.setBackgroundTintList(
      ColorStateList.valueOf(enabled ? mEnabledColor : mDisabledColor));
    if (mIsDarkModeEnabled != enabled) {
      mIsDarkModeEnabled = enabled;
      AppCompatDelegate.setDefaultNightMode(
        enabled ? AppCompatDelegate.MODE_NIGHT_YES :
          AppCompatDelegate.MODE_NIGHT_NO);
      if (mIsDarkModeEnabled) {
        showToast("Dark Mode: enabled");
      } else {
        showToast("Dark Mode: disabled");
      }
    }
  }

  private void setLocationAccuracyEnabled(boolean enabled, boolean changed)
  {
    mIsLocationAccuracyEnabled = enabled;
    if (enabled) {
      mFabGPSAccurateTracking.setBackgroundTintList(
        ColorStateList.valueOf(mEnabledColor));
      mFabGPSAccurateTracking.setImageResource(R.drawable.fab_gps_enabled);
    } else {
      mFabGPSAccurateTracking.setBackgroundTintList(
        ColorStateList.valueOf(mDisabledColor));
      mFabGPSAccurateTracking.setImageResource(R.drawable.fab_gps_disabled);
    }
    // Persist immediately: no save button on this screen (mirrors the
    // Location Updates fix — this setter used to invert its own argument,
    // so taps never changed the state and each visit flipped the color).
    mPrefs.edit().putBoolean("LocationAccuracy", enabled).apply();
    // Re-register with the new accuracy/cadence; the pref is read inside
    // LocationService.init(), so a toggle has to bounce the requests to
    // take effect (off clears, on re-registers per the new mode).
    boolean updatesOn = mPrefs.getBoolean("LocationUpdate", true);
    Cell411.req().getLocationService().setUpdatesEnabled(false);
    Cell411.req().getLocationService().setUpdatesEnabled(updatesOn);
    if (changed) {
      String format = getString(R.string.gps_accurate_tracking) +
        (enabled ? "enabled" : "disabled");
      showToast(format);
    }
  }

  private void setUseMetric(boolean useMetric)
  {
    mUseMetric = useMetric;
    if (mUseMetric) {
      mTxtLblMiles.setBackgroundResource(R.drawable.bg_metric_un_selected);
      mTxtLblMiles.setTextColor(getColor(R.color.gray_333));
      mTxtLblKilometers.setBackgroundResource(R.drawable.bg_metric_selected);
      mTxtLblKilometers.setTextColor(getColor(R.color.white));
      mTxtLblPatrolRange.setText(R.string.km_1_80);
    } else {
      mTxtLblMiles.setBackgroundResource(R.drawable.bg_metric_selected);
      mTxtLblMiles.setTextColor(getColor(R.color.white));
      mTxtLblKilometers.setBackgroundResource(R.drawable.bg_metric_un_selected);
      mTxtLblKilometers.setTextColor(getColor(R.color.gray_333));
      mTxtLblPatrolRange.setText(R.string.miles_1_50);
    }
    // Persist immediately: no save button on this screen, and "metric" is
    // the key LocationUtil and the next visit read.
    mPrefs.edit().putString("metric", useMetric ? "kms" : "miles").apply();
    if (mTxtPatrolRadius != null) {
      // Seek progress is stored in km; the chip must follow the selected unit.
      mTxtPatrolRadius.setText(
        LocationUtil.formatDistance(mPatrolModeRadius, !useMetric));
    }
  }

  private void downloadUserData()
  {
    //    mTxtDownloadData.setBackgroundColor(Color.GRAY);
    //    Date dateBefore7Days = new Date();
    //    dateBefore7Days.setTime(System.currentTimeMillis() - (1000 * 60 *
    //    60 * 24));
    //    ParseQuery<ParseObject> queryAppUserLog = ParseQuery.getQuery
    //    ("AppUserLog");
    //    queryAppUserLog.whereEqualTo("user", XUser.getCurrentUser());
    //    queryAppUserLog.whereEqualTo("action", 1);
    //    queryAppUserLog.whereGreaterThanOrEqualTo("createdAt",
    //    dateBefore7Days); // 7 days
    //    queryAppUserLog.orderByDescending("createdAt");
    //    queryAppUserLog.getFirstInBackground((object, e) -> {
    //      if (e == null) {
    //        XLog.i(TAG, "success");
    //        Date downloadDate = object.getCreatedAt();
    //        int difference = new Date().compareTo(downloadDate);
    //        XLog.i(TAG, "difference: " + difference);
    //        String msg = getString(R.string.msg_download_data_error, (7 -
    //        difference));
    //        showDownloadDataSuccessAlertDialog(msg);
    //        mTxtDownloadData.setBackgroundColor(Color.GRAY);
    //      } else {
    //        XLog.i(TAG, "error: " + e.getCode() + " - " + e
    //        .getLocalizedMessage());
    //        if (e.getCode() == 101) { // Response success but query found
    //        no results to return
    //          showDownloadDataSuccessAlertDialog(getString(R.string
    //          .msg_download_data_success));
    //          mTxtDownloadData.setText(R.string.btn_download_data_processing);
    //          HashMap<String, Object> params = new HashMap<>();
    //          ParseCloud.callFunctionInBackground("downloadUserData", params,
    //          (FunctionCallback<String>) (response, e1) -> {
    //            mTxtDownloadData.setText(R.string.btn_download_data);
    //            if (e1 == null) {
    //              long disableForMillis = 86400000; // 1000 * 60 * 60 * 24
    //              (1 day)
    //              long disableTime = System.currentTimeMillis();
    //              long disableUntil = disableTime + disableForMillis;
    //              Cell411.get()
    //                     .getAppPrefs()
    //                     .edit()
    //                     .putLong("DisableDownloadUntil", disableUntil)
    //                     .apply();
    //            } else {
    //              mTxtDownloadData.setBackgroundResource(R.drawable
    //              .ripple_btn_primary);
    //              handleException("FIXME:  doing what?", e1, null);
    //            }
    //          });
    //        }
    //      }
    //    });
  }

  private void applyPatrolModeSettingsIfEnabled()
  {
    mFabPatrolMode = findViewById(R.id.fab_patrol_mode);
    mPatrolMode = ((XUser) Parse.getCurrentUser()).getPatrolMode();
    mPatrolModeRadius = mPrefs.getInt("patrolModeRadius", 50);
    final SeekBar seekBarPatrolModeRadius = findViewById(R.id.sb_patrol_radius);
    mFabPatrolMode.setOnClickListener(
      view -> setPatrolModeEnabled(!mPatrolMode));
    seekBarPatrolModeRadius.setOnSeekBarChangeListener(
      new SeekBar.OnSeekBarChangeListener()
      {
        @Override
        public void onProgressChanged(SeekBar seekBar, int progress,
                                      boolean fromUser)
        {
          mTxtPatrolRadius.setText(
            // Progress is km; formatDistance's second arg is the ENGLISH
            // flag, so this call used to be inverted (miles showed "kms").
            LocationUtil.formatDistance(progress, !mUseMetric));
          mPatrolModeRadius = progress;
        }

        @Override
        public void onStartTrackingTouch(SeekBar seekBar)
        {
        }

        @Override
        public void onStopTrackingTouch(SeekBar seekBar)
        {
          // Moving the slider is the explicit action that applies the radius:
          // persist locally and upload so the server's global-alert fan-out
          // honors it (unset users keep the historical 50-mile reach).
          mPrefs.edit().putInt("patrolModeRadius", mPatrolModeRadius).apply();
          XUser user = XUser.reqCurrentUser();
          user.put("patrolRadiusKm", mPatrolModeRadius);
          ThreadUtil.onExec(user::save);
        }
      });
    seekBarPatrolModeRadius.setProgress(mPatrolModeRadius);
    if (this.mPatrolMode) {
      mFabPatrolMode.setBackgroundTintList(
        ColorStateList.valueOf(mEnabledColor));
    } else {
      mFabPatrolMode.setBackgroundTintList(
        ColorStateList.valueOf(mDisabledColor));
    }
    mFabPatrolMode.setImageResource(R.drawable.img_patrol_mode);
  }

  private void setPatrolModeEnabled(boolean value)
  {
    mPatrolMode = value;
    if (mPatrolMode) {
      setLocationUpdateEnabled(true, false);
    }
    mFabPatrolMode.setImageResource(R.drawable.img_patrol_mode);
    int currentColor = mPatrolMode ? mEnabledColor : mDisabledColor;
    mFabPatrolMode.setBackgroundTintList(ColorStateList.valueOf(currentColor));
    String currentState = mPatrolMode ? " enabled" : " disabled";
    showToast(getString(R.string.patrol_mode) + currentState);
    mFabPatrolMode.setImageResource(R.drawable.img_patrol_mode);
    XUser user = XUser.reqCurrentUser();
    if (mPatrolMode != user.getPatrolMode()) {
      user.put("patrolMode", mPatrolMode);
      ThreadUtil.onExec(user::save);
    }
  }

  private void applyLiveStreamingSettingsIfEnabled()
  {
    TextView txtVideoSettings = findViewById(R.id.txt_btn_video_settings);
    txtVideoSettings.setOnClickListener(v -> push(mVideoSettingsFactory));
  }

  private void requestCameraPermission()
  {
    ActivityCompat.requestPermissions(requireActivity(),
      new String[]{Manifest.permission.CAMERA}, PERMISSION_CAMERA);
  }

  private void showPatrolModeAlertDialog()
  {
    AlertDialog.Builder alert = new AlertDialog.Builder(getContext());
    String feature;
    String message;
    if (mPatrolMode && getNewPublicCellAlert()) {
      message = getString(R.string.dialog_message_disable_two_features,
        getString(R.string.patrol_mode),
        getString(R.string.new_public_cell_alert));
      feature = getString(R.string.two_features_disabled,
        getString(R.string.patrol_mode),
        getString(R.string.new_public_cell_alert));
    } else if (mPatrolMode) {
      message = getString(R.string.dialog_message_disable_one_feature,
        getString(R.string.patrol_mode));
      feature = getString(R.string.patrol_mode);
    } else if (getNewPublicCellAlert()) {
      message = getString(R.string.dialog_message_disable_one_feature,
        getString(R.string.new_public_cell_alert));
      feature = getString(R.string.new_public_cell_alert);
    } else {
      return;
    }
    alert.setMessage(message + "  " + feature);
    alert.setNegativeButton(R.string.dialog_btn_cancel,
      (dialog, arg1) -> {
        // Nothing has been changed yet; keep location updates as-is.
      });
    alert.setPositiveButton(R.string.dialog_btn_yes,
      (dialog, which) -> setLocationUpdateEnabled(false, true));
    AlertDialog dialog = alert.create();
    dialog.show();
  }

  private void setLocationUpdateEnabled(boolean enabled, boolean changed)
  {
    mIsLocationUpdateEnabled = enabled;
    if (enabled) {
      mFabLocationUpdates.setBackgroundTintList(
        ColorStateList.valueOf(mEnabledColor));
      mFabLocationUpdates.setImageResource(R.drawable.img_location_enabled);
    } else {
      mFabLocationUpdates.setBackgroundTintList(
        ColorStateList.valueOf(mDisabledColor));
      mFabLocationUpdates.setImageResource(R.drawable.img_location_enabled);
    }
    // Persist immediately: this screen has no save button by design, and
    // the value must survive navigating away. (It used to be written from
    // a field that was never assigned, so every return silently reset it.)
    mPrefs.edit().putBoolean("LocationUpdate", enabled).apply();
    // The master switch actually gates device fixes and auto-share upload.
    Cell411.req().getLocationService().setUpdatesEnabled(enabled);
    cell411.services.LocationShareControl.sync(Cell411.req());
    if (!changed) {
      return;
    }
    String format = getString(R.string.location_updates) +
      (enabled ? "enabled" : "disabled");
    showToast(format);
    if (!enabled) {
      // Dependent features cannot work without location updates.
      if (mPatrolMode) {
        setPatrolModeEnabled(false);
      }
      if (getNewPublicCellAlert()) {
        setNewPublicCellAlert(false);
      }
    }
  }



  // Instead of storing state, we use the actual data in the user object.
  public boolean getNewPublicCellAlert()
  {
    return XUser.reqCurrentUser().getNewPublicCellAlert();
  }

  // When we update the user object, though, we have some side effects.
  public void setNewPublicCellAlert(boolean enable)
  {
    final XUser currentUser = (XUser) Parse.getCurrentUser();
    if (enable != currentUser.getNewPublicCellAlert()) {
      currentUser.setNewPublicCellAlert(enable);
      ThreadUtil.onExec(currentUser::save);
    }
    final int color = enable ? mEnabledColor : mDisabledColor;
    final int drawable = enable ? R.drawable.fab_new_public_cell_enabled :
      R.drawable.fab_new_public_cell_disabled;
    mFabNewPublicCellAlert.setBackgroundTintList(ColorStateList.valueOf(color));
    mFabNewPublicCellAlert.setImageResource(drawable);
    if (enable) {
      setLocationUpdateEnabled(true, false);
    }
  }

  private void onClick(View v)
  {
    push(mSpammedUsersFactory);
  }
}

