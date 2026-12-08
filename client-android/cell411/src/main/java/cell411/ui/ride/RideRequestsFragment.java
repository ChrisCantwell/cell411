package cell411.ui.ride;

import android.annotation.SuppressLint;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.safearx.cell411.R;

import java.util.ArrayList;
import java.util.List;

import javax.annotation.Nonnull;

import cell411.logic.MyObservable;
import cell411.logic.MyObserver;
import cell411.model.XRideRequest;
import cell411.model.XRideResponse;
import cell411.model.XUser;
import cell411.ui.base.FragmentFactory;
import cell411.ui.base.ModelBaseFragment;
import cell411.utils.Util;
import cell411.utils.concurrent.ThreadUtil;

/**
 * Driver request list (parity: iOS C411RideRequestsVC): the pending
 * requests addressed to me (XRideRequest.qForDriver) that are neither
 * expired nor resolved. Tapping a row opens its detail (offer / decline).
 * When one of my offers is confirmed and the ride is not finished, the
 * bottom button opens my active trip (RideDetailFragment driver mode).
 */
public class RideRequestsFragment
  extends ModelBaseFragment
{
  private final RequestsAdapter mAdapter = new RequestsAdapter();
  private final FragmentFactory mDetailFactory =
    FragmentFactory.fromClass(RideRequestDetailFragment.class);
  private final FragmentFactory mTripFactory =
    FragmentFactory.fromClass(RideDetailFragment.class);
  private RecyclerView mRecycler;
  private View mBtnActiveTrip;
  private String mActiveTripRequestId;
  private String mActiveTripResponseId;
  private MyObserver mObserver;
  private cell411.logic.rel.AggRel mRequestRel;

  public RideRequestsFragment()
  {
    super(R.layout.fragment_ride_requests);
  }

  @Override
  public void onViewCreated(@Nonnull View view,
                            @androidx.annotation.Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    mRecycler = findViewById(R.id.rv_ride_requests);
    mRecycler.setAdapter(mAdapter);
    mRecycler.setHasFixedSize(true);
    mRecycler.setLayoutManager(new LinearLayoutManager(getActivity()));
    mBtnActiveTrip = findViewById(R.id.btn_active_trip);
    mBtnActiveTrip.setOnClickListener(v -> openTrip());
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
      List<XRideRequest> items = new ArrayList<>();
      String tripRequestId = null;
      String tripResponseId = null;
      try {
        XUser me = XUser.reqCurrentUser();
        for (XRideRequest request : XRideRequest.qForDriver(me)
          .include("requestedBy")
          .orderByDescending("createdAt")
          .setLimit(50)
          .find())
        {
          if (request.isOpen() && !request.isExpired()) {
            items.add(request);
          }
        }
        // My confirmed offer with the ride still running = active trip.
        for (XRideResponse response : XRideResponse.qForDriver(me)
          .orderByDescending("createdAt")
          .setLimit(20)
          .find())
        {
          if (!XRideResponse.STATUS_CONFIRMED.equals(response.getStatus())) {
            continue;
          }
          String reqId = response.getRideRequestId();
          if (reqId == null) {
            continue;
          }
          XRideRequest request = XRideRequest.q().get(reqId);
          if (request != null && !request.getRideCompleted()) {
            tripRequestId = reqId;
            tripResponseId = response.getObjectId();
            break;
          }
        }
      } catch (Exception ignored) {
        // Whatever loaded still renders.
      }
      final List<XRideRequest> finalItems = items;
      final String finalTripRequestId = tripRequestId;
      final String finalTripResponseId = tripResponseId;
      ThreadUtil.onMain(() -> {
        if (!isAdded()) {
          return;
        }
        mActiveTripRequestId = finalTripRequestId;
        mActiveTripResponseId = finalTripResponseId;
        mBtnActiveTrip.setVisibility(finalTripRequestId == null
          ? View.GONE : View.VISIBLE);
        mAdapter.setData(finalItems);
      });
    });
  }

  private void openTrip()
  {
    if (mActiveTripRequestId == null) {
      return;
    }
    mTripFactory.setObjectId(mActiveTripRequestId);
    mTripFactory.putString("responseId", mActiveTripResponseId);
    mTripFactory.putString("mode", RideDetailFragment.MODE_DRIVER);
    push(mTripFactory);
  }

  public class RequestsAdapter
    extends RecyclerView.Adapter<RequestsAdapter.ViewHolder>
  {
    /** Rows to show; a single null entry renders the empty placeholder. */
    private final List<XRideRequest> mItems = new ArrayList<>();

    @SuppressLint("NotifyDataSetChanged")
    public void setData(List<XRideRequest> requests)
    {
      mItems.clear();
      if (requests.isEmpty()) {
        mItems.add(null);
      } else {
        mItems.addAll(requests);
      }
      notifyDataSetChanged();
    }

    @Nonnull
    @Override
    public ViewHolder onCreateViewHolder(@Nonnull ViewGroup parent,
                                         int viewType)
    {
      View v = LayoutInflater.from(parent.getContext())
        .inflate(R.layout.cell_ride_request, parent, false);
      return new ViewHolder(v);
    }

    @Override
    public void onBindViewHolder(@Nonnull ViewHolder holder, int position)
    {
      final XRideRequest request = mItems.get(position);
      if (request == null) {
        holder.txtRequester.setText(R.string.ride_no_requests);
        holder.txtNote.setText("");
        holder.txtAge.setText("");
        holder.itemView.setOnClickListener(null);
        return;
      }
      XUser requester = request.getRequestedBy();
      holder.txtRequester.setText(requester == null
        ? getString(R.string.ride_unknown_user) : requester.getName());
      String note = request.getAdditionalNote();
      holder.txtNote.setText(note == null ? "" : note);
      holder.txtNote.setVisibility(note == null || note.isEmpty()
        ? View.GONE : View.VISIBLE);
      java.util.Date createdAt = request.getCreatedAt();
      long ageMs = createdAt == null ? 0
                   : System.currentTimeMillis() - createdAt.getTime();
      long ttlMin = XRideRequest.TTL_MS / 60000L;
      long ageMin = ageMs / 60000L;
      if (ageMin >= ttlMin) {
        holder.txtAge.setText(R.string.ride_request_expired);
      } else {
        holder.txtAge.setText(getString(R.string.ride_request_expires_in,
          (int) (ttlMin - ageMin)));
      }
      holder.itemView.setOnClickListener(v -> {
        mDetailFactory.setObjectId(request.getObjectId());
        push(mDetailFactory);
      });
    }

    @Override
    public int getItemCount()
    {
      return mItems.size();
    }

    public class ViewHolder
      extends RecyclerView.ViewHolder
    {
      final TextView txtRequester;
      final TextView txtNote;
      final TextView txtAge;

      public ViewHolder(@NonNull View view)
      {
        super(view);
        txtRequester = view.findViewById(R.id.txt_requester_name);
        txtNote = view.findViewById(R.id.txt_request_note);
        txtAge = view.findViewById(R.id.txt_request_age);
      }
    }
  }
}
