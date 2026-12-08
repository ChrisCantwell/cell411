package cell411.ui.ride;

import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;

import com.safearx.cell411.R;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.logic.MyObservable;
import cell411.logic.MyObserver;
import cell411.model.XReview;
import cell411.model.XRideRequest;
import cell411.model.XRideResponse;
import cell411.model.XUser;
import cell411.ui.base.FragmentFactory;
import cell411.ui.base.ModelBaseFragment;
import cell411.utils.concurrent.ThreadUtil;

/**
 * Rider status screen (parity: iOS C411RideStatusOverlay) over the active
 * request's lifecycle: Pending shows "waiting for offers" plus Cancel;
 * Selected shows the driver, their rating and offer and the trip flags
 * pickupReached ("driver arrived") and rideCompleted (review prompt).
 * Dismiss ends the overlay (updateRideStatus overlayDismissed). The screen
 * refetches on RideRequestWatcher updates so driver-side changes (accepted,
 * arrived, completed) land live.
 */
public class RideStatusFragment
  extends ModelBaseFragment
{
  private final FragmentFactory mOffersFactory =
    FragmentFactory.fromClass(RideOffersFragment.class);
  private final FragmentFactory mTripFactory =
    FragmentFactory.fromClass(RideDetailFragment.class);
  private final FragmentFactory mReviewFactory =
    FragmentFactory.fromClass(RideReviewsFragment.class);
  private final FragmentFactory mRequestFactory =
    FragmentFactory.fromClass(RideRequestFragment.class);
  private TextView mStatus;
  private TextView mDriverInfo;
  private TextView mOffer;
  private TextView mFlagArrived;
  private TextView mFlagCompleted;
  private Button mViewOffers;
  private Button mViewTrip;
  private Button mRate;
  private Button mRequestRide;
  private Button mCancel;
  private Button mDismiss;
  private String mRequestId;
  private XUser mDriver;
  private MyObserver mObserver;
  private cell411.logic.rel.AggRel mRequestRel;

  public RideStatusFragment()
  {
    super(R.layout.fragment_ride_status);
  }

  @Override
  public void onViewCreated(@Nonnull View view,
                            @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    mStatus = findViewById(R.id.txt_active_request);
    mDriverInfo = findViewById(R.id.txt_driver_info);
    mOffer = findViewById(R.id.txt_offer);
    mFlagArrived = findViewById(R.id.txt_flag_arrived);
    mFlagCompleted = findViewById(R.id.txt_flag_completed);
    mViewOffers = findViewById(R.id.btn_view_offers);
    mViewTrip = findViewById(R.id.btn_view_trip);
    mRate = findViewById(R.id.btn_rate);
    mRequestRide = findViewById(R.id.btn_request_ride);
    mCancel = findViewById(R.id.btn_cancel_request);
    mDismiss = findViewById(R.id.btn_dismiss);
    mViewOffers.setOnClickListener(v -> {
      if (mRequestId != null) {
        mOffersFactory.setObjectId(mRequestId);
        push(mOffersFactory);
      }
    });
    mViewTrip.setOnClickListener(v -> {
      if (mRequestId != null) {
        mTripFactory.setObjectId(mRequestId);
        mTripFactory.putString("mode", RideDetailFragment.MODE_RIDER);
        push(mTripFactory);
      }
    });
    mRate.setOnClickListener(v -> {
      if (mDriver != null && mDriver.getObjectId() != null) {
        mReviewFactory.setObjectId(mDriver.getObjectId());
        push(mReviewFactory);
      }
    });
    mRequestRide.setOnClickListener(v -> push(mRequestFactory));
    mCancel.setOnClickListener(v -> cancelRequest());
    mDismiss.setOnClickListener(v -> dismiss());
    // Live refetch on every ride request change (both sides ride here).
    mRequestRel = cell411.logic.LiveQueryService.req()
      .getRelationWatcher().getAggRel(cell411.logic.rel.Key.create("RideRequest"));
    mObserver = (MyObservable o, Object arg) -> ThreadUtil.onMain(() -> {
      if (isAdded()) {
        reload();
      }
    });
    mRequestRel.addObserver(mObserver);
    reload();
  }

  @Override
  public void onDestroyView()
  {
    if (mRequestRel != null && mObserver != null) {
      mRequestRel.deleteObserver(mObserver);
    }
    mRequestRel = null;
    mObserver = null;
    super.onDestroyView();
  }

  @Override
  public void onResume()
  {
    super.onResume();
    reload();
  }

  private void reload()
  {
    ThreadUtil.onExec(() -> {
      XRideRequest request = null;
      XRideResponse offer = null;
      XUser driver = null;
      double average = 0;
      int reviewCount = 0;
      boolean reviewed = false;
      try {
        XUser me = XUser.reqCurrentUser();
        request = RideOffersFragment.activeRequest(me);
        if (request != null
            && XRideRequest.STATUS_SELECTED.equals(request.getStatus()))
        {
          driver = request.getSelectedUser();
          if (request.getObjectId() != null) {
            for (XRideResponse response : XRideResponse
              .qForRequest(request.getObjectId())
              .include("respondedBy")
              .orderByDescending("createdAt")
              .setLimit(50)
              .find())
            {
              if (XRideResponse.STATUS_CONFIRMED.equals(
                response.getStatus()))
              {
                offer = response;
                break;
              }
            }
          }
          if (driver != null) {
            List<Integer> ratings = new ArrayList<>();
            for (XReview review : XReview.qForRatedUser(driver)
              .setLimit(50).find())
            {
              ratings.add(review.getRating());
            }
            reviewCount = ratings.size();
            average = RideUiFormat.averageRating(ratings);
          }
          if (driver != null && request.getRideCompleted()) {
            reviewed = hasReviewed(me, driver, request.getObjectId());
          }
        }
      } catch (Exception ignored) {
        // Whatever loaded still renders.
      }
      final XRideRequest finalRequest = request;
      final XRideResponse finalOffer = offer;
      final XUser finalDriver = driver;
      final double finalAverage = average;
      final int finalCount = reviewCount;
      final boolean finalReviewed = reviewed;
      ThreadUtil.onMain(() -> {
        if (!isAdded()) {
          return;
        }
        bind(finalRequest, finalOffer, finalDriver, finalAverage,
          finalCount, finalReviewed);
      });
    });
  }

  /** One review per completed ride: did I already review this driver? */
  private static boolean hasReviewed(XUser me, XUser driver, String rideId)
    throws Exception
  {
    if (rideId == null) {
      return false;
    }
    for (XReview review : XReview.q()
      .whereEqualTo("rideRequestId", rideId)
      .whereEqualTo("ratedBy", me)
      .setLimit(10)
      .find())
    {
      XUser rated = review.getRatedUser();
      if (rated != null && rated.hasSameId(driver)) {
        return true;
      }
    }
    return false;
  }

  private void bind(@Nullable XRideRequest request,
                    @Nullable XRideResponse offer,
                    @Nullable XUser driver, double average, int count,
                    boolean reviewed)
  {
    mRequestId = request == null ? null : request.getObjectId();
    mDriver = driver;
    if (request == null) {
      mStatus.setText(R.string.ride_no_active_request);
      showOnly(mRequestRide);
      return;
    }
    if (XRideRequest.STATUS_SELECTED.equals(request.getStatus())) {
      mStatus.setText(R.string.ride_status_selected);
      String name = driver == null
        ? getString(R.string.ride_unknown_user) : driver.getName();
      String stars = RideUiFormat.stars(Math.round((float) average));
      String rating = count == 0 ? getString(R.string.ride_no_reviews)
                      : getString(R.string.ride_rating_average, stars, count);
      mDriverInfo.setText(getString(R.string.ride_driver_info, name)
                          + " \u00b7 " + rating);
      mDriverInfo.setVisibility(View.VISIBLE);
      if (offer != null) {
        mOffer.setText(getString(R.string.ride_offer_cost,
          RideUiFormat.formatCost(RideCurrency.forUser(driver),
            offer.getCost())));
        mOffer.setVisibility(View.VISIBLE);
      } else {
        mOffer.setVisibility(View.GONE);
      }
      mFlagArrived.setVisibility(request.getPickupReached()
        ? View.VISIBLE : View.GONE);
      boolean completed = request.getRideCompleted();
      mFlagCompleted.setVisibility(completed ? View.VISIBLE : View.GONE);
      mViewTrip.setVisibility(View.VISIBLE);
      mRate.setVisibility(completed && !reviewed ? View.VISIBLE : View.GONE);
      if (completed && !reviewed && driver != null) {
        mStatus.setText(getString(R.string.ride_rate_prompt, name));
      }
      showOnly(mDriverInfo, mOffer, mFlagArrived, mFlagCompleted,
        mViewTrip, mRate, mDismiss);
      return;
    }
    // Pending (or unfetched): waiting for offers; Cancel applies here.
    mStatus.setText(R.string.ride_status_pending);
    showOnly(mViewOffers, mCancel, mDismiss);
  }

  /** Exactly the given views visible; everything else on the screen hides. */
  private void showOnly(View... visible)
  {
    List<View> all = new ArrayList<>();
    java.util.Collections.addAll(all, mDriverInfo, mOffer, mFlagArrived,
      mFlagCompleted, mViewOffers, mViewTrip, mRate, mRequestRide, mCancel,
      mDismiss);
    for (View view : all) {
      boolean show = false;
      for (View candidate : visible) {
        if (candidate == view) {
          show = true;
          break;
        }
      }
      view.setVisibility(show ? View.VISIBLE : View.GONE);
    }
  }

  private void cancelRequest()
  {
    if (mRequestId == null) {
      return;
    }
    HashMap<String, Object> params = new HashMap<>();
    params.put("rideRequestId", mRequestId);
    RideCloud.call("cancelRideRequest", params, (result, data) -> {
      if (!isAdded()) {
        return;
      }
      if (result.success) {
        reload();
      } else {
        showAlertDialog(getString(R.string.ride_action_failed),
          result.messageOr(getString(R.string.ride_server_no_response)));
      }
    });
  }

  /** updateRideStatus {flag:'overlayDismissed'}: either party may do this. */
  private void dismiss()
  {
    if (mRequestId == null) {
      return;
    }
    HashMap<String, Object> params = new HashMap<>();
    params.put("rideRequestId", mRequestId);
    params.put("flag", "overlayDismissed");
    RideCloud.call("updateRideStatus", params, (result, data) -> {
      if (!isAdded()) {
        return;
      }
      if (!result.success) {
        showAlertDialog(getString(R.string.ride_action_failed),
          result.messageOr(getString(R.string.ride_server_no_response)));
        return;
      }
      pop();
    });
  }
}
