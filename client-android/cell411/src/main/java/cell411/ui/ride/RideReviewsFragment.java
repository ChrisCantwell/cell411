package cell411.ui.ride;

import android.annotation.SuppressLint;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.RatingBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.parse.ParseQuery;
import com.safearx.cell411.R;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.model.XReview;
import cell411.model.XRideRequest;
import cell411.model.XUser;
import cell411.ui.base.ModelBaseFragment;
import cell411.utils.concurrent.ThreadUtil;

/**
 * Reviews for one user (parity: iOS C411RideReviewsVC): the review list with
 * its average in the header, plus the rate form (1..5 stars, title, comment)
 * shown only when I share a completed ride with this user that I have not
 * reviewed yet (XRideRequest: Selected AND rideCompleted on either side).
 * submitReview carries that ride's id so the server enforces one review per
 * completed ride.
 */
public class RideReviewsFragment
  extends ModelBaseFragment
{
  private final ReviewsAdapter mAdapter = new ReviewsAdapter();
  private TextView mAverage;
  private View mRateForm;
  private TextView mRatePrompt;
  private RatingBar mRating;
  private EditText mTitle;
  private EditText mComment;
  private String mUserId;
  private XUser mUser;
  /** The completed ride awaiting my review; null hides the form. */
  @Nullable
  private String mReviewableRideId;

  public RideReviewsFragment()
  {
    super(R.layout.fragment_ride_reviews);
  }

  @Override
  public void onViewCreated(@Nonnull View view,
                            @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    mAverage = findViewById(R.id.txt_average);
    mRateForm = findViewById(R.id.ll_rate_form);
    mRatePrompt = findViewById(R.id.txt_rate_prompt);
    mRating = findViewById(R.id.rating_bar);
    mTitle = findViewById(R.id.edt_review_title);
    mComment = findViewById(R.id.edt_review_comment);
    RecyclerView recycler = findViewById(R.id.rv_reviews);
    recycler.setAdapter(mAdapter);
    recycler.setHasFixedSize(false);
    recycler.setLayoutManager(new LinearLayoutManager(getActivity()));
    findViewById(R.id.btn_submit_review).setOnClickListener(v -> submit());
    if (getArguments() != null) {
      mUserId = getArguments().getString("objectId");
    }
    reload();
  }

  @Override
  public void onResume()
  {
    super.onResume();
    reload();
  }

  private void reload()
  {
    if (mUserId == null) {
      return;
    }
    ThreadUtil.onExec(() -> {
      List<XReview> reviews = new ArrayList<>();
      String reviewableRideId = null;
      double average = 0;
      try {
        XUser me = XUser.reqCurrentUser();
        mUser = XUser.q().get(mUserId);
        if (mUser != null) {
          reviews.addAll(XReview.qForRatedUser(mUser)
            .include("ratedBy")
            .orderByDescending("createdAt")
            .setLimit(50)
            .find());
          List<Integer> ratings = new ArrayList<>();
          for (XReview review : reviews) {
            ratings.add(review.getRating());
          }
          average = RideUiFormat.averageRating(ratings);
          reviewableRideId = findReviewableRide(me, mUser);
        }
      } catch (Exception ignored) {
        // Whatever loaded still renders.
      }
      final List<XReview> finalReviews = reviews;
      final String finalRideId = reviewableRideId;
      final double finalAverage = average;
      final int count = reviews.size();
      ThreadUtil.onMain(() -> {
        if (!isAdded()) {
          return;
        }
        mReviewableRideId = finalRideId;
        if (count == 0) {
          mAverage.setText(R.string.ride_no_reviews);
        } else {
          String stars = RideUiFormat.stars(
            Math.round((float) finalAverage));
          mAverage.setText(getString(R.string.ride_rating_average,
            stars, count));
        }
        mAdapter.setData(finalReviews);
        if (finalRideId == null) {
          mRateForm.setVisibility(View.GONE);
        } else {
          String name = mUser == null
            ? getString(R.string.ride_unknown_user) : mUser.getName();
          mRatePrompt.setText(getString(R.string.ride_rate_prompt, name));
          mRateForm.setVisibility(View.VISIBLE);
        }
      });
    });
  }

  /**
   * Newest completed ride on either side without a review from me yet.
   * (status Selected AND rideCompleted AND requestedBy/selectedUser pair).
   */
  @Nullable
  static String findReviewableRide(XUser me, XUser them)
    throws Exception
  {
    if (me == null || them == null) {
      return null;
    }
    ParseQuery<XRideRequest> mine = XRideRequest.q()
      .whereEqualTo("requestedBy", me)
      .whereEqualTo("selectedUser", them);
    ParseQuery<XRideRequest> theirs = XRideRequest.q()
      .whereEqualTo("requestedBy", them)
      .whereEqualTo("selectedUser", me);
    List<XRideRequest> rides = ParseQuery.or(mine, theirs)
      .whereEqualTo("status", XRideRequest.STATUS_SELECTED)
      .whereEqualTo("rideCompleted", true)
      .orderByDescending("createdAt")
      .setLimit(10)
      .find();
    for (XRideRequest ride : rides) {
      String rideId = ride.getObjectId();
      if (rideId == null) {
        continue;
      }
      List<XReview> mineForRide = XReview.q()
        .whereEqualTo("rideRequestId", rideId)
        .whereEqualTo("ratedBy", me)
        .setLimit(5)
        .find();
      if (mineForRide.isEmpty()) {
        return rideId;
      }
    }
    return null;
  }

  /** submitReview {ratedUserId, rating, title, comment?, rideRequestId}. */
  private void submit()
  {
    String title = mTitle.getText().toString().trim();
    String comment = mComment.getText().toString().trim();
    int rating = Math.round(mRating.getRating());
    if (rating < XReview.MIN_RATING) {
      rating = XReview.MIN_RATING;
    }
    if (rating > XReview.MAX_RATING) {
      rating = XReview.MAX_RATING;
    }
    if (mUser == null || mUserId == null || mReviewableRideId == null) {
      return;
    }
    if (!RideUiFormat.validReviewTitle(title)) {
      showToast(getString(R.string.ride_review_title_invalid));
      return;
    }
    if (!RideUiFormat.validReviewComment(comment)) {
      showToast(getString(R.string.ride_review_comment_invalid));
      return;
    }
    HashMap<String, Object> params = new HashMap<>();
    params.put("ratedUserId", mUserId);
    params.put("rating", rating);
    params.put("title", title);
    if (!comment.isEmpty()) {
      params.put("comment", comment);
    }
    params.put("rideRequestId", mReviewableRideId);
    RideCloud.call("submitReview", params, (result, data) -> {
      if (!isAdded()) {
        return;
      }
      if (result.success) {
        showToast(getString(R.string.ride_review_submitted));
        mTitle.setText("");
        mComment.setText("");
        reload();
      } else {
        showAlertDialog(getString(R.string.ride_review_failed),
          result.messageOr(getString(R.string.ride_server_no_response)));
      }
    });
  }

  public class ReviewsAdapter
    extends RecyclerView.Adapter<ReviewsAdapter.ViewHolder>
  {
    private final List<XReview> mItems = new ArrayList<>();

    @SuppressLint("NotifyDataSetChanged")
    public void setData(List<XReview> items)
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
        .inflate(R.layout.cell_ride_review, parent, false);
      return new ViewHolder(v);
    }

    @Override
    public void onBindViewHolder(@Nonnull ViewHolder holder, int position)
    {
      XReview review = mItems.get(position);
      holder.txtRating.setText(RideUiFormat.stars(review.getRating()));
      String title = review.getTitle();
      holder.txtTitle.setText(title == null ? "" : title);
      String comment = review.getComment();
      holder.txtComment.setText(comment == null ? "" : comment);
      holder.txtComment.setVisibility(comment == null || comment.isEmpty()
        ? View.GONE : View.VISIBLE);
      XUser by = review.getRatedBy();
      holder.txtReviewer.setText(by == null
        ? getString(R.string.ride_unknown_user) : by.getName());
    }

    @Override
    public int getItemCount()
    {
      return mItems.size();
    }

    public class ViewHolder
      extends RecyclerView.ViewHolder
    {
      final TextView txtRating;
      final TextView txtTitle;
      final TextView txtComment;
      final TextView txtReviewer;

      public ViewHolder(@NonNull View view)
      {
        super(view);
        txtRating = view.findViewById(R.id.txt_review_rating);
        txtTitle = view.findViewById(R.id.txt_review_title);
        txtComment = view.findViewById(R.id.txt_review_comment);
        txtReviewer = view.findViewById(R.id.txt_reviewer_name);
      }
    }
  }
}
