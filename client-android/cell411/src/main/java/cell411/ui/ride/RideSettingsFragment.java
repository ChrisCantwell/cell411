package cell411.ui.ride;

import android.os.Bundle;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.TextView;

import com.safearx.cell411.R;

import java.util.HashMap;
import java.util.Locale;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.model.XDriverProfile;
import cell411.model.XUser;
import cell411.ui.base.BaseApp;
import cell411.ui.base.ModelBaseFragment;
import cell411.utils.concurrent.ThreadUtil;

/**
 * Driver profile editor (parity: iOS C411RideSettingsVC minus the avatar /
 * car image entry points): pickup cost, per-minute and per-distance cost,
 * currency symbol and the five payment toggles. The distance cost is stored
 * per-mile on the wire; when the app-wide unit setting is metric the field
 * shows per-km and converts at load/save exactly like iOS
 * (perKm = perMile / MILES_TO_KM). Save calls saveDriverProfile with every
 * field.
 */
public class RideSettingsFragment
  extends ModelBaseFragment
{
  private EditText mPickupCost;
  private EditText mPerMinuteCost;
  private EditText mPerDistanceCost;
  private EditText mCurrency;
  private TextView mDistanceUnit;
  private CheckBox mReceiveRequests;
  private CheckBox mCash;
  private CheckBox mSilver;
  private CheckBox mCrypto;
  private CheckBox mBartering;
  private CheckBox mCreditCard;
  /** Cached profile; null until loaded (or when none exists yet). */
  @Nullable
  private XDriverProfile mProfile;
  private boolean mMetric;

  public RideSettingsFragment()
  {
    super(R.layout.fragment_ride_settings);
  }

  @Override
  public void onViewCreated(@Nonnull android.view.View view,
                            @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    mPickupCost = findViewById(R.id.edt_pickup_cost);
    mPerMinuteCost = findViewById(R.id.edt_per_minute_cost);
    mPerDistanceCost = findViewById(R.id.edt_per_distance_cost);
    mCurrency = findViewById(R.id.edt_currency);
    mDistanceUnit = findViewById(R.id.txt_distance_unit);
    mReceiveRequests = findViewById(R.id.chk_receive_requests);
    mCash = findViewById(R.id.chk_cash);
    mSilver = findViewById(R.id.chk_silver);
    mCrypto = findViewById(R.id.chk_crypto);
    mBartering = findViewById(R.id.chk_bartering);
    mCreditCard = findViewById(R.id.chk_credit_card);
    findViewById(R.id.btn_save_profile).setOnClickListener(v -> save());
    // Same pref key the Settings screen and LocationUtil use.
    mMetric = "kms".equals(BaseApp.req().getAppPrefs()
      .getString("metric", "miles"));
    mDistanceUnit.setText(mMetric
      ? R.string.ride_cost_per_km : R.string.ride_cost_per_mile);
    load();
  }

  @Override
  public void onResume()
  {
    super.onResume();
    load();
  }

  private void load()
  {
    ThreadUtil.onExec(() -> {
      XDriverProfile profile = null;
      try {
        profile = XDriverProfile.qForUser(XUser.reqCurrentUser()).getFirst();
      } catch (Exception ignored) {
        // No profile yet: the iOS defaults fill the fields below.
      }
      final XDriverProfile found = profile;
      ThreadUtil.onMain(() -> {
        if (!isAdded()) {
          return;
        }
        mProfile = found;
        XUser loadUser = XUser.reqCurrentUser();
        mReceiveRequests.setChecked(loadUser != null
                                    && loadUser.getRideRequestAlert());
        double pickup = RideUiFormat.DEFAULT_PICKUP_COST;
        double perMinute = RideUiFormat.DEFAULT_PER_MIN_COST;
        double perMile = RideUiFormat.DEFAULT_PER_MILE_COST;
        String currency = XDriverProfile.DEFAULT_CURRENCY;
        if (found != null) {
          pickup = found.getPickUpCost();
          perMinute = found.getPerMinuteCost();
          perMile = found.getPerMileCost();
          currency = found.getCurrency();
          mCash.setChecked(found.isCashAccepted());
          mSilver.setChecked(found.isSilverAccepted());
          mCrypto.setChecked(found.isCryptoAccepted());
          mBartering.setChecked(found.isBarteringAccepted());
          mCreditCard.setChecked(found.isCreditCardAccepted());
        }
        double perDistance = mMetric
          ? RideUiFormat.perMileToPerKm(perMile) : perMile;
        mPickupCost.setText(decimal(pickup));
        mPerMinuteCost.setText(decimal(perMinute));
        mPerDistanceCost.setText(decimal(perDistance));
        mCurrency.setText(currency);
      });
    });
  }

  private static String decimal(double value)
  {
    return String.format(Locale.US, "%.2f", value);
  }

  /** saveDriverProfile with every field; per-km converts back to per-mile. */
  private void save()
  {
    Double pickup = RideUiFormat.parseCost(mPickupCost.getText().toString());
    Double perMinute =
      RideUiFormat.parseCost(mPerMinuteCost.getText().toString());
    Double perDistance =
      RideUiFormat.parseCost(mPerDistanceCost.getText().toString());
    String currency = mCurrency.getText().toString().trim();
    if (pickup == null || perMinute == null || perDistance == null) {
      showToast(getString(R.string.ride_cost_invalid));
      return;
    }
    if (!RideUiFormat.validCurrency(currency)) {
      showToast(getString(R.string.ride_currency_invalid));
      return;
    }
    double perMile = mMetric
      ? RideUiFormat.perKmToPerMile(perDistance) : perDistance;
    // rideRequestAlert lives on _User (iOS kUserRideRequestAlertKey); save it
    // the same way ProfileEditFragment saves patrolMode.
    XUser alertUser = XUser.reqCurrentUser();
    if (alertUser != null) {
      alertUser.setRideRequestAlert(mReceiveRequests.isChecked());
      ThreadUtil.onExec(alertUser::save);
    }
    HashMap<String, Object> params = new HashMap<>();
    params.put("pickUpCost", pickup);
    params.put("perMinuteCost", perMinute);
    params.put("perMileCost", perMile);
    params.put("currency", currency);
    params.put("isCashAccepted", mCash.isChecked());
    params.put("isSilverAccepted", mSilver.isChecked());
    params.put("isCryptoAccepted", mCrypto.isChecked());
    params.put("isBarteringAccepted", mBartering.isChecked());
    params.put("isCreditCardAccepted", mCreditCard.isChecked());
    RideCloud.call("saveDriverProfile", params, (result, data) -> {
      if (!isAdded()) {
        return;
      }
      if (result.success) {
        showToast(getString(R.string.ride_settings_saved));
        load();
      } else {
        showAlertDialog(getString(R.string.ride_settings_save_failed),
          result.messageOr(getString(R.string.ride_server_no_response)));
      }
    });
  }
}
