package cell411.ui.ride;

import android.annotation.SuppressLint;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.safearx.cell411.R;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.logic.MyObservable;
import cell411.logic.MyObserver;
import cell411.model.XRideRequest;
import cell411.model.XRideResponse;
import cell411.model.XUser;
import cell411.ui.base.FragmentFactory;
import cell411.ui.base.ModelBaseFragment;
import cell411.utils.concurrent.ThreadUtil;

/**
 * Rider offers list (parity: iOS C411ReceivedRideResponsesVC +
 * C411RideResponsePopup): every offer on the active request with its cost,
 * driver, note and status. Rows mark themselves seen (markRideResponseSeen
 * by 'rider') when viewed, Accept/Reject call resolveRideResponse, and the
 * header carries the request status plus the Cancel Request action
 * (cancelRideRequest). Accepting opens the trip screen in rider mode.
 */
public class RideOffersFragment
  extends ModelBaseFragment
{
  private final OffersAdapter mAdapter = new OffersAdapter();
  private final FragmentFactory mTripFactory =
    FragmentFactory.fromClass(RideDetailFragment.class);
  private final FragmentFactory mStatusFactory =
    FragmentFactory.fromClass(RideStatusFragment.class);
  private RecyclerView mRecycler;
  private TextView mStatus;
  private String mRequestId;
  private String mRequestStatus;
  /** Rider-side list is per request; RideResponse watcher is driver-side,
   *  so refetch on the RideRequest agg rel (selection changes arrive there). */
  private MyObserver mObserver;
  private cell411.logic.rel.AggRel mRequestRel;

  public RideOffersFragment()
  {
    super(R.layout.fragment_ride_offers);
  }

  @Override
  public void onViewCreated(@Nonnull View view,
                            @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    mStatus = findViewById(R.id.txt_request_status);
    mRecycler = findViewById(R.id.rv_offers);
    mRecycler.setAdapter(mAdapter);
    mRecycler.setHasFixedSize(true);
    mRecycler.setLayoutManager(new LinearLayoutManager(getActivity()));
    findViewById(R.id.btn_cancel_request).setOnClickListener(v -> cancelRequest());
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
      List<XRideResponse> offers = new ArrayList<>();
      String status = null;
      String requestId = mRequestId;
      HashMap<String, String> currencies = new HashMap<>();
      try {
        XUser me = XUser.reqCurrentUser();
        XRideRequest request = null;
        if (getArguments() != null) {
          String argId = getArguments().getString("objectId");
          if (argId != null) {
            request = XRideRequest.q().get(argId);
            requestId = argId;
          }
        }
        if (request == null) {
          request = activeRequest(me);
          if (request != null) {
            requestId = request.getObjectId();
          }
        }
        if (request != null) {
          status = request.getStatus();
          if (requestId != null) {
            offers.addAll(XRideResponse.qForRequest(requestId)
              .include("respondedBy")
              .orderByDescending("createdAt")
              .setLimit(50)
              .find());
          }
          List<XUser> drivers = new ArrayList<>();
          for (XRideResponse offer : offers) {
            XUser driver = offer.getRespondedBy();
            if (driver != null) {
              drivers.add(driver);
            }
          }
          currencies = RideCurrency.forUsers(drivers);
        }
      } catch (Exception ignored) {
        // An empty list and a fallback status still render usefully.
      }
      final String finalRequestId = requestId;
      final String finalStatus = status;
      final List<XRideResponse> finalOffers = offers;
      final HashMap<String, String> finalCurrencies = currencies;
      ThreadUtil.onMain(() -> {
        if (!isAdded()) {
          return;
        }
        mRequestId = finalRequestId;
        mRequestStatus = finalStatus;
        if (finalRequestId == null) {
          mStatus.setText(R.string.ride_no_active_request);
        } else {
          mStatus.setText(getString(R.string.ride_active_request) + ": "
            + getString(RideUiFormat.requestStatusText(finalStatus)));
        }
        mAdapter.setData(finalOffers, finalCurrencies);
      });
    });
  }

  /** Newest owned request that is still Pending or Selected. */
  @Nullable
  static XRideRequest activeRequest(@Nullable XUser me)
    throws Exception
  {
    if (me == null) {
      return null;
    }
    List<XRideRequest> owned = XRideRequest.qOwned(me)
      .include("selectedUser")
      .orderByDescending("createdAt")
      .setLimit(10)
      .find();
    for (XRideRequest request : owned) {
      if (XRideRequest.STATUS_CANCELLED.equals(request.getStatus())) {
        continue;
      }
      if (request.isOpen() && request.isExpired()) {
        continue;
      }
      return request;
    }
    return null;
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
        push(mStatusFactory);
      } else {
        showAlertDialog(getString(R.string.ride_action_failed),
          result.messageOr(getString(R.string.ride_server_no_response)));
      }
    });
  }

  /** resolveRideResponse {rideResponseId, action:'accept'|'reject'}. */
  private void resolve(final XRideResponse offer, String action)
  {
    HashMap<String, Object> params = new HashMap<>();
    params.put("rideResponseId", offer.getObjectId());
    params.put("action", action);
    RideCloud.call("resolveRideResponse", params, (result, data) -> {
      if (!isAdded()) {
        return;
      }
      if (!result.success) {
        showAlertDialog(getString(R.string.ride_action_failed),
          result.messageOr(getString(R.string.ride_server_no_response)));
        return;
      }
      reload();
      if ("accept".equals(action)) {
        mTripFactory.setObjectId(mRequestId);
        mTripFactory.putString("responseId", offer.getObjectId());
        mTripFactory.putString("mode", RideDetailFragment.MODE_RIDER);
        push(mTripFactory);
      }
    });
  }

  /** markRideResponseSeen {rideResponseId, by:'rider'} once per offer. */
  private void markSeen(XRideResponse offer)
  {
    String id = offer.getObjectId();
    if (id == null || offer.getSeen() || !mSeenSent.add(id)) {
      return;
    }
    HashMap<String, Object> params = new HashMap<>();
    params.put("rideResponseId", id);
    params.put("by", "rider");
    RideCloud.call("markRideResponseSeen", params, (result, data) -> {
    });
  }

  private final Set<String> mSeenSent = new HashSet<>();

  public class OffersAdapter
    extends RecyclerView.Adapter<OffersAdapter.ViewHolder>
  {
    private final List<XRideResponse> mItems = new ArrayList<>();
    private HashMap<String, String> mCurrencies = new HashMap<>();

    @SuppressLint("NotifyDataSetChanged")
    public void setData(List<XRideResponse> items,
                        HashMap<String, String> currencies)
    {
      mItems.clear();
      mItems.addAll(items);
      mCurrencies = currencies == null ? new HashMap<>() : currencies;
      notifyDataSetChanged();
    }

    @Nonnull
    @Override
    public ViewHolder onCreateViewHolder(@Nonnull ViewGroup parent,
                                         int viewType)
    {
      View v = LayoutInflater.from(parent.getContext())
        .inflate(R.layout.cell_ride_response, parent, false);
      return new ViewHolder(v);
    }

    @Override
    public void onBindViewHolder(@Nonnull ViewHolder holder, int position)
    {
      final XRideResponse offer = mItems.get(position);
      XUser driver = offer.getRespondedBy();
      String name = driver == null
        ? getString(R.string.ride_unknown_user) : driver.getName();
      holder.txtDriverName.setText(name);
      String currency = null;
      if (driver != null && driver.getObjectId() != null) {
        currency = mCurrencies.get(driver.getObjectId());
      }
      holder.txtCost.setText(getString(R.string.ride_offer_cost,
        RideUiFormat.formatCost(currency, offer.getCost())));
      String note = offer.getAdditionalNote();
      holder.txtNote.setText(note == null ? "" : note);
      holder.txtNote.setVisibility(note == null || note.isEmpty()
        ? View.GONE : View.VISIBLE);
      holder.txtStatus.setText(
        RideUiFormat.responseStatusText(offer.getStatus()));
      boolean open = XRideResponse.STATUS_WAITING.equals(offer.getStatus())
                     || offer.getStatus() == null;
      boolean pendingRequest =
        mRequestStatus == null
        || XRideRequest.STATUS_PENDING.equals(mRequestStatus);
      holder.llActions.setVisibility(open && pendingRequest
        ? View.VISIBLE : View.GONE);
      holder.btnAccept.setOnClickListener(v -> resolve(offer, "accept"));
      holder.btnReject.setOnClickListener(v -> resolve(offer, "reject"));
      markSeen(offer);
    }

    @Override
    public int getItemCount()
    {
      return mItems.size();
    }

    public class ViewHolder
      extends RecyclerView.ViewHolder
    {
      final TextView txtDriverName;
      final TextView txtCost;
      final TextView txtNote;
      final TextView txtStatus;
      final View llActions;
      final Button btnAccept;
      final Button btnReject;

      public ViewHolder(@NonNull View view)
      {
        super(view);
        txtDriverName = view.findViewById(R.id.txt_driver_name);
        txtCost = view.findViewById(R.id.txt_offer_cost);
        txtNote = view.findViewById(R.id.txt_offer_note);
        txtStatus = view.findViewById(R.id.txt_offer_status);
        llActions = view.findViewById(R.id.ll_offer_actions);
        btnAccept = view.findViewById(R.id.btn_accept_offer);
        btnReject = view.findViewById(R.id.btn_reject_offer);
      }
    }
  }
}
