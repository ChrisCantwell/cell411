package cell411.ui.ride;

import android.app.AlertDialog;
import android.os.Bundle;
import android.widget.EditText;
import android.widget.RadioButton;
import android.widget.SeekBar;
import android.widget.TextView;

import com.parse.model.ParseGeoPoint;
import com.safearx.cell411.R;

import org.osmdroid.util.GeoPoint;
import org.osmdroid.views.MapView;
import org.osmdroid.views.overlay.Marker;

import java.io.IOException;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.geocode.AreaGeocoder;
import cell411.model.RidePricing;
import cell411.ui.base.FragmentFactory;
import cell411.ui.base.ModelBaseFragment;
import cell411.utils.concurrent.ThreadUtil;

/**
 * Rider request screen (parity: iOS C411RequestRideVC): draggable pickup and
 * drop pins on an osmdroid map, address search, radius slider (1..100 mi),
 * additional note and the Request action backed by the sendRideRequest
 * cloud function. A soft-fail (e.g. 'no driver available in range') or a
 * thrown error surfaces the message and NEVER drops the form input.
 */
public class RideRequestFragment
  extends ModelBaseFragment
{
  /** Initial search radius; adjustable 1..100 miles like iOS. */
  private static final int DEFAULT_RADIUS_MILES = 30;
  private final FragmentFactory mStatusFactory =
    FragmentFactory.fromClass(RideStatusFragment.class);
  private MapView mMap;
  private Marker mPickupMarker;
  private Marker mDropMarker;
  private TextView mPinLabels;
  private TextView mRadiusLabel;
  private SeekBar mRadius;
  private EditText mSearch;
  private EditText mNote;
  /**
   * Reused across retries of THIS action (server contract); regenerated
   * only after a confirmed send so a new request gets a fresh id.
   */
  private String mRideRequestId;

  public RideRequestFragment()
  {
    super(R.layout.fragment_ride_request);
  }

  @Override
  public void onViewCreated(@Nonnull android.view.View view,
                            @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    mMap = findViewById(R.id.map_view);
    RideMapHelper.initMap(mMap);
    mPinLabels = findViewById(R.id.txt_pin_labels);
    mRadiusLabel = findViewById(R.id.txt_radius_label);
    mRadius = findViewById(R.id.seek_radius);
    mSearch = findViewById(R.id.edt_address_search);
    mNote = findViewById(R.id.edt_note);

    ParseGeoPoint me = getLocationService().getParseGeoPoint();
    double lat = me == null ? 0 : me.getLatitude();
    double lon = me == null ? 0 : me.getLongitude();
    mPickupMarker = draggableMarker(new GeoPoint(lat, lon),
      getString(R.string.ride_pickup));
    mDropMarker = draggableMarker(new GeoPoint(lat, lon),
      getString(R.string.ride_drop));
    mMap.getController().setCenter(new GeoPoint(lat, lon));
    mMap.getController().setZoom(me == null ? 4.0 : 15.0);
    updatePinLabels();

    mRadius.setProgress(RideUiFormat.radiusProgress(DEFAULT_RADIUS_MILES));
    updateRadiusLabel();
    mRadius.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener()
    {
      @Override
      public void onProgressChanged(SeekBar seekBar, int progress,
                                    boolean fromUser)
      {
        updateRadiusLabel();
      }

      @Override
      public void onStartTrackingTouch(SeekBar seekBar)
      {
      }

      @Override
      public void onStopTrackingTouch(SeekBar seekBar)
      {
      }
    });

    findViewById(R.id.btn_search_address).setOnClickListener(v -> searchAddress());
    findViewById(R.id.btn_request_ride).setOnClickListener(v -> sendRequest());
  }

  private Marker draggableMarker(GeoPoint point, String title)
  {
    Marker marker = RideMapHelper.marker(mMap, point, title);
    marker.setDraggable(true);
    marker.setOnMarkerDragListener(new Marker.OnMarkerDragListener()
    {
      @Override
      public void onMarkerDragStart(Marker marker)
      {
      }

      @Override
      public void onMarkerDrag(Marker marker)
      {
      }

      @Override
      public void onMarkerDragEnd(Marker marker)
      {
        updatePinLabels();
      }
    });
    mMap.getOverlays().add(marker);
    return marker;
  }

  private void updatePinLabels()
  {
    String pickup = format(mPickupMarker);
    String drop = format(mDropMarker);
    mPinLabels.setText(getString(R.string.ride_pickup) + ": " + pickup
                       + "\n" + getString(R.string.ride_drop) + ": " + drop);
  }

  private static String format(@Nullable Marker marker)
  {
    if (marker == null) {
      return "";
    }
    GeoPoint point = marker.getPosition();
    return RidePricing.formatLatLon(point.getLatitude(), point.getLongitude());
  }

  private void updateRadiusLabel()
  {
    mRadiusLabel.setText(
      getString(R.string.ride_radius_label, RideUiFormat.radiusMiles(
        mRadius.getProgress())));
  }

  /** Blocking geocoder lookup runs off the UI thread (AreaGeocoder contract). */
  private void searchAddress()
  {
    String query = mSearch.getText().toString().trim();
    if (query.isEmpty()) {
      showAlertDialog(getString(R.string.ride_address_search),
        getString(R.string.ride_address_search));
      return;
    }
    findViewById(R.id.btn_search_address).setEnabled(false);
    ThreadUtil.onExec(() -> {
      List<AreaGeocoder.Result> results = null;
      try {
        results = AreaGeocoder.search(query);
      } catch (IOException ignore) {
        // surfaced below as a friendly message
      }
      final List<AreaGeocoder.Result> found = results;
      ThreadUtil.onMain(() -> {
        if (getView() != null) {
          findViewById(R.id.btn_search_address).setEnabled(true);
        }
        if (!isAdded()) {
          return;
        }
        if (found == null || found.isEmpty()) {
          showToast(getString(R.string.area_no_match));
          return;
        }
        showAreaChoices(found);
      });
    });
  }

  private void showAreaChoices(List<AreaGeocoder.Result> results)
  {
    android.app.Activity activity = activity();
    if (activity == null) {
      return;
    }
    String[] labels = new String[results.size()];
    for (int i = 0; i < results.size(); i++) {
      labels[i] = results.get(i).summary();
    }
    new AlertDialog.Builder(activity)
      .setTitle(R.string.ride_address_search)
      .setItems(labels, (dialog, which) -> applyArea(results.get(which)))
      .setCancelable(true)
      .show();
  }

  private void applyArea(AreaGeocoder.Result result)
  {
    if (result.center == null) {
      return;
    }
    RadioButton moveDrop = findViewById(R.id.rb_move_drop);
    Marker marker = moveDrop.isChecked() ? mDropMarker : mPickupMarker;
    marker.setPosition(RideMapHelper.toGeo(result.center));
    mMap.getController().animateTo(RideMapHelper.toGeo(result.center));
    mSearch.setText(result.summary());
    updatePinLabels();
  }

  /** Request button -> sendRideRequest; keeps every field on failure. */
  private void sendRequest()
  {
    String note = mNote.getText().toString().trim();
    if (!RideUiFormat.validNote(note)) {
      showToast(getString(R.string.ride_note_failed));
      return;
    }
    int radiusMiles = RideUiFormat.radiusMiles(mRadius.getProgress());
    GeoPoint pickup = mPickupMarker.getPosition();
    GeoPoint drop = mDropMarker.getPosition();
    HashMap<String, Object> params = new HashMap<>();
    params.put("rideRequestId", nextRideRequestId());
    params.put("pickupLocation",
      new ParseGeoPoint(pickup.getLatitude(), pickup.getLongitude()));
    params.put("dropLocation",
      RidePricing.formatLatLon(drop.getLatitude(), drop.getLongitude()));
    params.put("radiusMiles", (double) radiusMiles);
    if (!note.isEmpty()) {
      params.put("additionalNote", note);
    }
    RideCloud.call("sendRideRequest", params, (result, data) -> {
      if (!isAdded()) {
        return;
      }
      if (!result.success) {
        showAlertDialog(getString(R.string.ride_request_failed),
          result.messageOr(getString(R.string.ride_server_no_response)));
        return;
      }
      int count = 0;
      if (data != null && data.get("count") instanceof Number) {
        count = ((Number) data.get("count")).intValue();
      }
      showToast(getString(R.string.ride_request_sent, count));
      // Confirmed: the next request must use a fresh id.
      mRideRequestId = null;
      push(mStatusFactory);
    });
  }

  private String nextRideRequestId()
  {
    if (mRideRequestId == null) {
      mRideRequestId = UUID.randomUUID().toString().toLowerCase(Locale.US);
    }
    return mRideRequestId;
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
    mPickupMarker = null;
    mDropMarker = null;
    super.onDestroyView();
  }
}
