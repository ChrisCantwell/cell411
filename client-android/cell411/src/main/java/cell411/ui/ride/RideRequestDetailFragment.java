package cell411.ui.ride;

import android.app.AlertDialog;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.widget.EditText;
import android.widget.TextView;

import com.safearx.cell411.R;

import java.util.Date;
import java.util.HashMap;
import java.util.Locale;
import java.util.UUID;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.model.RidePricing;
import cell411.model.XRideRequest;
import cell411.model.XUser;
import cell411.ui.base.ModelBaseFragment;
import cell411.utils.concurrent.ThreadUtil;

import org.osmdroid.views.MapView;

/**
 * Driver-side incoming request detail (parity: iOS C411RideRequestPopup):
 * map preview of pickup/drop, requester name, note and request age/expiry.
 * "Offer ride" opens the cost offer dialog prefilled from my DriverProfile
 * via RidePricing.estimateCost (fully editable, currency symbol shown);
 * "Not interested" declines the request (declineRideRequest).
 */
public class RideRequestDetailFragment
  extends ModelBaseFragment
{
  private MapView mMap;
  private TextView mRequester;
  private TextView mNote;
  private TextView mAge;
  private String mRequestId;
  private XRideRequest mRequest;

  public RideRequestDetailFragment()
  {
    super(R.layout.fragment_ride_request_detail);
  }

  @Override
  public void onViewCreated(@Nonnull View view,
                            @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    mMap = findViewById(R.id.map_view);
    RideMapHelper.initMap(mMap);
    mRequester = findViewById(R.id.txt_requester_name);
    mNote = findViewById(R.id.txt_request_note);
    mAge = findViewById(R.id.txt_request_age);
    findViewById(R.id.btn_offer_ride).setOnClickListener(v -> showOfferDialog());
    findViewById(R.id.btn_not_interested).setOnClickListener(v -> decline());
    if (getArguments() != null) {
      mRequestId = getArguments().getString("objectId");
    }
    reload();
  }

  @Override
  public void onResume()
  {
    super.onResume();
    if (mMap != null) {
      mMap.onResume();
    }
  }

  @Override
  public void onPause()
  {
    if (mMap != null) {
      mMap.onPause();
    }
    super.onPause();
  }

  @Override
  public void onDestroyView()
  {
    RideMapHelper.detach(mMap);
    mMap = null;
    super.onDestroyView();
  }

  private void reload()
  {
    if (mRequestId == null) {
      return;
    }
    ThreadUtil.onExec(() -> {
      XRideRequest request = null;
      try {
        request = XRideRequest.q().get(mRequestId);
        if (request != null) {
          request.getRequestedBy();
        }
      } catch (Exception ignored) {
        // The message below stands in for the failed fetch.
      }
      final XRideRequest found = request;
      ThreadUtil.onMain(() -> {
        if (!isAdded() || mMap == null) {
          return;
        }
        if (found == null) {
          showToast(getString(R.string.ride_server_no_response));
          return;
        }
        mRequest = found;
        XUser requester = found.getRequestedBy();
        mRequester.setText(getString(R.string.ride_rider_info,
          requester == null
          ? getString(R.string.ride_unknown_user) : requester.getName()));
        String note = found.getAdditionalNote();
        mNote.setText(note == null ? "" : note);
        mNote.setVisibility(note == null || note.isEmpty()
          ? View.GONE : View.VISIBLE);
        Date createdAt = found.getCreatedAt();
        long ageMs = createdAt == null ? 0
                     : System.currentTimeMillis() - createdAt.getTime();
        long ttlMin = XRideRequest.TTL_MS / 60000L;
        String age = createdAt == null ? "" : getString(R.string.ride_request_age,
          cell411.utils.Util.formatDateTime(createdAt));
        if (ageMs / 60000L >= ttlMin) {
          mAge.setText(age + " \u00b7 " + getString(R.string.ride_request_expired));
        } else {
          mAge.setText(age + " \u00b7 " + getString(
            R.string.ride_request_expires_in,
            (int) (ttlMin - ageMs / 60000L)));
        }
        RideMapHelper.showRoute(mMap, found.getPickUpLocation(),
          found.getDropGeoPoint());
      });
    });
  }

  /** Cost offer dialog: prefill from my profile, editable, like iOS. */
  private void showOfferDialog()
  {
    if (mRequest == null) {
      return;
    }
    android.app.Activity activity = activity();
    if (activity == null) {
      return;
    }
    View form = LayoutInflater.from(activity)
      .inflate(R.layout.layout_ride_offer_dialog, null, false);
    final EditText edtCost = form.findViewById(R.id.edt_cost);
    final EditText edtNote = form.findViewById(R.id.edt_offer_note);
    final TextView txtCurrency = form.findViewById(R.id.txt_currency);
    ThreadUtil.onExec(() -> {
      double pickUp = RideUiFormat.DEFAULT_PICKUP_COST;
      double perMin = RideUiFormat.DEFAULT_PER_MIN_COST;
      double perMile = RideUiFormat.DEFAULT_PER_MILE_COST;
      String currency = cell411.model.XDriverProfile.DEFAULT_CURRENCY;
      try {
        cell411.model.XDriverProfile profile =
          cell411.model.XDriverProfile.qForUser(XUser.reqCurrentUser())
            .getFirst();
        if (profile != null) {
          pickUp = profile.getPickUpCost();
          perMin = profile.getPerMinuteCost();
          perMile = profile.getPerMileCost();
          currency = profile.getCurrency();
        }
      } catch (Exception ignored) {
        // No profile yet: the iOS defaults above prefill the offer.
      }
      double meters = distanceMeters(mRequest);
      final double cost = RideUiFormat.estimateOffer(pickUp, perMin, perMile,
        meters);
      final String symbol = currency;
      ThreadUtil.onMain(() -> {
        if (!isAdded()) {
          return;
        }
        txtCurrency.setText(symbol);
        edtCost.setText(String.format(Locale.US, "%.2f", cost));
        edtCost.setSelection(edtCost.getText().length());
        new AlertDialog.Builder(activity)
          .setTitle(R.string.ride_offer_dialog_title)
          .setView(form)
          .setPositiveButton(R.string.ride_offer_ride,
            (dialog, which) -> sendOffer(edtCost.getText().toString(),
              edtNote.getText().toString()))
          .setNegativeButton(R.string.ride_reject, null)
          .show();
      });
    });
  }

  private static double distanceMeters(XRideRequest request)
  {
    com.parse.model.ParseGeoPoint pickup = request.getPickUpLocation();
    com.parse.model.ParseGeoPoint drop = request.getDropGeoPoint();
    if (pickup == null || drop == null) {
      return 0;
    }
    return RidePricing.distanceMeters(pickup.getLatitude(),
      pickup.getLongitude(), drop.getLatitude(), drop.getLongitude());
  }

  /** sendRideResponse {rideResponseId, rideRequestId, cost, note?}. */
  private void sendOffer(String costText, String noteText)
  {
    Double cost = RideUiFormat.parseCost(costText);
    if (cost == null || mRequest == null) {
      showToast(getString(R.string.ride_cost_invalid));
      return;
    }
    String note = noteText == null ? "" : noteText.trim();
    if (!RideUiFormat.validNote(note)) {
      showToast(getString(R.string.ride_note_failed));
      return;
    }
    HashMap<String, Object> params = new HashMap<>();
    params.put("rideResponseId",
      UUID.randomUUID().toString().toLowerCase(Locale.US));
    params.put("rideRequestId", mRequestId);
    params.put("cost", cost);
    if (!note.isEmpty()) {
      params.put("additionalNote", note);
    }
    RideCloud.call("sendRideResponse", params, (result, data) -> {
      if (!isAdded()) {
        return;
      }
      if (result.success) {
        showToast(getString(R.string.ride_offer_sent));
        pop();
      } else {
        showAlertDialog(getString(R.string.ride_offer_failed),
          result.messageOr(getString(R.string.ride_server_no_response)));
      }
    });
  }

  /** declineRideRequest: soft-fails mirror the send contract. */
  private void decline()
  {
    if (mRequestId == null) {
      return;
    }
    HashMap<String, Object> params = new HashMap<>();
    params.put("rideRequestId", mRequestId);
    RideCloud.call("declineRideRequest", params, (result, data) -> {
      if (!isAdded()) {
        return;
      }
      if (result.success) {
        pop();
      } else {
        showAlertDialog(getString(R.string.ride_action_failed),
          result.messageOr(getString(R.string.ride_server_no_response)));
      }
    });
  }
}
