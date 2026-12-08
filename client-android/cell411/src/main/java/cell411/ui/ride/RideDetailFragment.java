package cell411.ui.ride;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.parse.model.ParseGeoPoint;
import com.safearx.cell411.R;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.model.RidePricing;
import cell411.model.XAdditionalNote4Ride;
import cell411.model.XReview;
import cell411.model.XRideRequest;
import cell411.model.XRideResponse;
import cell411.model.XUser;
import cell411.ui.base.FragmentFactory;
import cell411.ui.base.ModelBaseFragment;
import cell411.utils.concurrent.ThreadUtil;

import org.osmdroid.views.MapView;

/**
 * Trip screen in both roles (parity: iOS C411RideDetailVC): route map with
 * pickup/drop, counterparty name with their average rating, Call (tel:) and
 * Navigate (geo:) actions, the note thread (AdditionalNote4Ride on the
 * selected response) and, in driver mode only, "I've arrived"
 * (updateRideStatus pickupReached) and "Ride completed"
 * (updateRideStatus rideCompleted) followed by the review prompt.
 */
public class RideDetailFragment
  extends ModelBaseFragment
{
  public static final String MODE_DRIVER = "driver";
  public static final String MODE_RIDER = "rider";
  private final FragmentFactory mReviewFactory =
    FragmentFactory.fromClass(RideReviewsFragment.class);
  private final NotesAdapter mAdapter = new NotesAdapter();
  private MapView mMap;
  private TextView mCounterparty;
  private TextView mFlags;
  private View mDriverActions;
  private EditText mNote;
  private RecyclerView mNotes;
  private String mRequestId;
  private String mResponseId;
  private String mMode = MODE_RIDER;
  private XRideRequest mRequest;
  private XRideResponse mResponse;
  private XUser mCounterpartyUser;

  public RideDetailFragment()
  {
    super(R.layout.fragment_ride_detail);
  }

  @Override
  public void onViewCreated(@Nonnull View view,
                            @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    mMap = findViewById(R.id.map_view);
    RideMapHelper.initMap(mMap);
    mCounterparty = findViewById(R.id.txt_counterparty);
    mFlags = findViewById(R.id.txt_trip_flags);
    mDriverActions = findViewById(R.id.ll_driver_actions);
    mNote = findViewById(R.id.edt_note);
    mNotes = findViewById(R.id.rv_notes);
    mNotes.setAdapter(mAdapter);
    mNotes.setHasFixedSize(true);
    mNotes.setLayoutManager(new LinearLayoutManager(getActivity()));
    if (getArguments() != null) {
      mRequestId = getArguments().getString("objectId");
      mResponseId = getArguments().getString("responseId");
      String mode = getArguments().getString("mode");
      if (MODE_DRIVER.equals(mode)) {
        mMode = MODE_DRIVER;
      }
    }
    findViewById(R.id.btn_call).setOnClickListener(v -> callCounterparty());
    findViewById(R.id.btn_nav_pickup).setOnClickListener(v -> navigate(true));
    findViewById(R.id.btn_nav_drop).setOnClickListener(v -> navigate(false));
    findViewById(R.id.btn_ive_arrived).setOnClickListener(v -> flag("pickupReached"));
    findViewById(R.id.btn_ride_completed).setOnClickListener(v -> flag("rideCompleted"));
    findViewById(R.id.btn_add_note).setOnClickListener(v -> addNote());
    reload();
  }

  @Override
  public void onResume()
  {
    super.onResume();
    if (mMap != null) {
      mMap.onResume();
    }
    reload();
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
      XRideResponse response = null;
      XUser counterparty = null;
      double average = 0;
      int reviewCount = 0;
      List<XAdditionalNote4Ride> notes = new ArrayList<>();
      try {
        XUser me = XUser.reqCurrentUser();
        request = XRideRequest.q().get(mRequestId);
        if (request != null) {
          XUser requester = request.getRequestedBy();
          XUser selected = request.getSelectedUser();
          if (MODE_DRIVER.equals(mMode)) {
            counterparty = requester;
          } else {
            counterparty = selected;
          }
          response = resolveResponse(request, me);
          if (counterparty != null) {
            List<XReview> reviews =
              XReview.qForRatedUser(counterparty).setLimit(50).find();
            List<Integer> ratings = new ArrayList<>();
            for (XReview review : reviews) {
              ratings.add(review.getRating());
            }
            reviewCount = ratings.size();
            average = cell411.ui.ride.RideUiFormat.averageRating(ratings);
          }
          if (response != null && response.getObjectId() != null) {
            notes.addAll(XAdditionalNote4Ride
              .qForResponse(response.getObjectId())
              .orderByDescending("createdAt")
              .setLimit(50)
              .find());
          }
        }
      } catch (Exception ignored) {
        // Whatever loaded still renders.
      }
      final XRideRequest finalRequest = request;
      final XRideResponse finalResponse = response;
      final XUser finalCounterparty = counterparty;
      final double finalAverage = average;
      final int finalCount = reviewCount;
      final List<XAdditionalNote4Ride> finalNotes = notes;
      ThreadUtil.onMain(() -> {
        if (!isAdded() || mMap == null) {
          return;
        }
        mRequest = finalRequest;
        mResponse = finalResponse;
        mCounterpartyUser = finalCounterparty;
        if (finalRequest == null) {
          return;
        }
        RideMapHelper.showRoute(mMap, finalRequest.getPickUpLocation(),
          finalRequest.getDropGeoPoint());
        bindCounterparty(finalCounterparty, finalAverage, finalCount);
        bindFlags(finalRequest);
        mAdapter.setData(finalNotes);
      });
    });
  }

  /** The offer this trip rides on: my response as driver, the confirmed
   *  one as rider; falls back to the passed responseId. */
  @Nullable
  private XRideResponse resolveResponse(XRideRequest request, XUser me)
    throws Exception
  {
    List<XRideResponse> responses =
      XRideResponse.qForRequest(request.getObjectId())
        .include("respondedBy")
        .orderByDescending("createdAt")
        .setLimit(50)
        .find();
    XRideResponse fallback = null;
    for (XRideResponse response : responses) {
      if (mResponseId != null
          && mResponseId.equals(response.getObjectId())) {
        return response;
      }
      XUser by = response.getRespondedBy();
      if (MODE_DRIVER.equals(mMode) && by != null && by.hasSameId(me)) {
        return response;
      }
      if (XRideResponse.STATUS_CONFIRMED.equals(response.getStatus())) {
        fallback = response;
      }
    }
    return fallback;
  }

  private void bindCounterparty(@Nullable XUser user, double average,
                                int count)
  {
    String name = user == null
      ? getString(R.string.ride_unknown_user) : user.getName();
    String role = MODE_DRIVER.equals(mMode)
      ? getString(R.string.ride_rider_info, name)
      : getString(R.string.ride_driver_info, name);
    String stars = RideUiFormat.stars(Math.round((float) average));
    String rating = count == 0 ? getString(R.string.ride_no_reviews)
                    : getString(R.string.ride_rating_average, stars, count);
    mCounterparty.setText(role + " \u00b7 " + rating);
  }

  private void bindFlags(XRideRequest request)
  {
    List<String> flags = new ArrayList<>();
    if (request.getPickupReached()) {
      flags.add(getString(R.string.ride_pickup_reached_label));
    }
    if (request.getRideCompleted()) {
      flags.add(getString(R.string.ride_completed_label));
    }
    mFlags.setText(String.join(" \u00b7 ", flags));
    mFlags.setVisibility(flags.isEmpty() ? View.GONE : View.VISIBLE);
    boolean driverActive = MODE_DRIVER.equals(mMode)
                           && XRideRequest.STATUS_SELECTED.equals(
    request.getStatus())
                           && !request.getRideCompleted();
    mDriverActions.setVisibility(driverActive ? View.VISIBLE : View.GONE);
  }

  private void callCounterparty()
  {
    XUser user = mCounterpartyUser;
    String number = user == null ? null : user.getMobileNumber();
    if (number == null || number.trim().isEmpty()) {
      showToast(getString(R.string.ride_phone_missing));
      return;
    }
    try {
      Intent intent = new Intent(Intent.ACTION_DIAL,
        Uri.parse("tel:" + number.trim()));
      startActivity(intent);
    } catch (Exception e) {
      showToast(getString(R.string.ride_phone_missing));
    }
  }

  private void navigate(boolean pickup)
  {
    if (mRequest == null) {
      return;
    }
    ParseGeoPoint point = pickup
      ? mRequest.getPickUpLocation() : mRequest.getDropGeoPoint();
    if (point == null) {
      showToast(getString(R.string.ride_action_failed));
      return;
    }
    try {
      Intent intent = new Intent(Intent.ACTION_VIEW,
        Uri.parse(RideMapHelper.geoUri(point)));
      startActivity(intent);
    } catch (Exception e) {
      showToast(getString(R.string.ride_action_failed));
    }
  }

  /** updateRideStatus: driver-only progress flags on a Selected ride. */
  private void flag(final String flag)
  {
    if (mRequestId == null) {
      return;
    }
    HashMap<String, Object> params = new HashMap<>();
    params.put("rideRequestId", mRequestId);
    params.put("flag", flag);
    RideCloud.call("updateRideStatus", params, (result, data) -> {
      if (!isAdded()) {
        return;
      }
      if (!result.success) {
        showAlertDialog(getString(R.string.ride_action_failed),
          result.messageOr(getString(R.string.ride_server_no_response)));
        return;
      }
      reload();
      if ("rideCompleted".equals(flag)) {
        promptReview();
      }
    });
  }

  /** Review prompt after a completed ride (parity: iOS review nudge). */
  private void promptReview()
  {
    if (mCounterpartyUser == null || mCounterpartyUser.getObjectId() == null) {
      return;
    }
    mReviewFactory.setObjectId(mCounterpartyUser.getObjectId());
    push(mReviewFactory);
  }

  /** addRideNote {rideResponseId, note}; participants only (server checks). */
  private void addNote()
  {
    String note = mNote.getText().toString().trim();
    if (note.isEmpty() || !RideUiFormat.validNote(note)) {
      showToast(getString(R.string.ride_note_failed));
      return;
    }
    String responseId = mResponse == null ? mResponseId
                        : mResponse.getObjectId();
    if (responseId == null) {
      showToast(getString(R.string.ride_note_failed));
      return;
    }
    HashMap<String, Object> params = new HashMap<>();
    params.put("rideResponseId", responseId);
    params.put("note", note);
    RideCloud.call("addRideNote", params, (result, data) -> {
      if (!isAdded()) {
        return;
      }
      if (result.success) {
        mNote.setText("");
        reload();
      } else {
        showAlertDialog(getString(R.string.ride_note_failed),
          result.messageOr(getString(R.string.ride_server_no_response)));
      }
    });
  }

  public class NotesAdapter
    extends RecyclerView.Adapter<NotesAdapter.ViewHolder>
  {
    private final List<XAdditionalNote4Ride> mItems = new ArrayList<>();

    @android.annotation.SuppressLint("NotifyDataSetChanged")
    public void setData(List<XAdditionalNote4Ride> items)
    {
      mItems.clear();
      mItems.addAll(items);
      notifyDataSetChanged();
    }

    @Nonnull
    @Override
    public ViewHolder onCreateViewHolder(@Nonnull ViewGroup parent,
                                         int viewType)
    {
      View v = LayoutInflater.from(parent.getContext())
        .inflate(R.layout.cell_ride_note, parent, false);
      return new ViewHolder(v);
    }

    @Override
    public void onBindViewHolder(@Nonnull ViewHolder holder, int position)
    {
      XAdditionalNote4Ride item = mItems.get(position);
      String writer = item.getWriterName();
      holder.txtWriter.setText(writer == null
        ? getString(R.string.ride_unknown_user) : writer);
      holder.txtNote.setText(item.getNote() == null ? "" : item.getNote());
    }

    @Override
    public int getItemCount()
    {
      return mItems.size();
    }

    public class ViewHolder
      extends RecyclerView.ViewHolder
    {
      final TextView txtWriter;
      final TextView txtNote;

      public ViewHolder(@NonNull View view)
      {
        super(view);
        txtWriter = view.findViewById(R.id.txt_note_writer);
        txtNote = view.findViewById(R.id.txt_note_text);
      }
    }
  }
}
