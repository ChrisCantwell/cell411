package cell411.ui.cell;

import static cell411.enums.RequestType.CellJoinApprove;
import static cell411.enums.RequestType.CellJoinReject;
import static cell411.utils.ViewType.vtString;
import static cell411.utils.ViewType.vtUser;

import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.os.Bundle;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.MenuItem;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import cell411.ui.base.*;
import com.google.android.material.floatingactionbutton.FloatingActionButton;
import com.parse.Parse;
import com.parse.ParseQuery;
import com.parse.model.ParseRelation;
import com.safearx.cell411.Cell411;
import com.safearx.cell411.R;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;

import cell411.json.JSONObject;
import cell411.model.XRequest;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.enums.CellCategory;
import cell411.enums.CellStatus;
import cell411.enums.RequestType;
import cell411.logic.LiveQueryService;
import cell411.logic.RelationWatcher;
import cell411.logic.rel.Rel;
import cell411.model.XPublicCell;
import cell411.model.XUser;
import cell411.model.util.XItem;
import cell411.services.DataService;
import cell411.ui.base.FragmentFactory.TypedFactory;
import cell411.ui.friend.AddFriendModules;
import cell411.ui.profile.UserFragment;
import cell411.ui.widget.CircularImageView;
import cell411.utils.concurrent.ThreadUtil;
import cell411.utils.Util;
import cell411.utils.ViewType;
import cell411.utils.io.XLog;
import cell411.utils.reflect.XTAG;
import cell411.utils.collect.Collect;
import cell411.utils.reflect.Reflect;

/**
 * Created by Sachin on 7/13/2015.
 */
@SuppressLint("NotifyDataSetChanged")
public class PublicCellMembersFragment
  extends BaseFragment
{
  private static final XTAG TAG = new XTAG();
  private final static FragmentFactory mUserFragmentFactory =
    FragmentFactory.fromClass(UserFragment.class);
  private final MemberListAdapter mAdapter = new MemberListAdapter();
  private final List<XItem> mMemberList = new ArrayList<>();
  private final TypedFactory<PublicCellCreateOrEditFragment>
    mCreateOrEditFactory =
    FragmentFactory.fromClass(PublicCellCreateOrEditFragment.class);
  private final LiveQueryService mLiveQueryService;
  private TextView mTxtStatus;
  private TextView mTxtTotalMembers;
  private FloatingActionButton mFabChat;
  private TextView mTxtCity;
  private TextView mTxtCellName;
  private TextView mTxtCellCategory;
  private TextView mTxtDescription;
  private boolean mShowJoin = false;
  private RecyclerView mRecyclerView;
  private String mObjectId;
  private XPublicCell mPublicCell;
  private Rel mFriendRel;
  private Button mEditButton;
  private Button mDoneButton;
  private RelationWatcher mRelationWatcher;
  private TextView mJoinHeader;
  private LinearLayout mJoinRequests;
  private final List<XRequest> mPendingJoins = new ArrayList<>();
  private String mJoinError;
  private boolean mJoinBusy;

  public PublicCellMembersFragment()
  {
    super(R.layout.fragment_public_cell_members);
    mLiveQueryService = LiveQueryService.opt();
    if (mLiveQueryService == null) {
      return;
    }
    mRelationWatcher = mLiveQueryService.getRelationWatcher();
  }

  @Nullable
  @Override
  public View onCreateView(@Nonnull final LayoutInflater inflater,
                           @Nullable final ViewGroup container,
                           @Nullable final Bundle savedInstanceState)
  {
    Reflect.announce();
    return super.onCreateView(inflater, container, savedInstanceState);
  }

  //  private static void requestVerificationOfPublicCell(final BaseActivity
  //  activity,
  //                                                      final XPublicCell
  //                                                      mPublicCell,
  //                                                      final TextView
  //                                                      txtBtnRequestVerification)
  //  {
  //    mPublicCell.setVerificationStatus(-1);
  //    mPublicCell.saveInBackground(e ->
  //    {
  //      if (e != null) {
  //        activity.handleException("updating verification status", e, null,
  //        true);
  //        return;
  //      }
  //      // Verification request sent successfully
  //      txtBtnRequestVerification.setText(R.string.verification_pending);
  //      txtBtnRequestVerification.setBackgroundColor(Color.GRAY);
  //      txtBtnRequestVerification.setEnabled(false);
  //    });
  //  }
  @Override
  public void onViewCreated(@Nonnull final View view,
                            @Nullable final Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    Bundle arguments = getArguments();
    String objectId;
    if (arguments != null) {
      objectId = arguments.getString("objectId");
    } else {
      showAlertDialog("alert", "No objectId Provided", success -> pop());
      return;
    }
    mObjectId = objectId;
    mTxtCellName = findViewById(R.id.txt_cell_name);
    mTxtCellCategory = findViewById(R.id.txt_cell_category);
    mTxtDescription = findViewById(R.id.txt_description);
    mTxtCity = findViewById(R.id.txt_city);
    mTxtStatus = findViewById(R.id.txt_status);
    mTxtTotalMembers = findViewById(R.id.txt_total_members);
    mFabChat = findViewById(R.id.fab_request_ride);
    mShowJoin = false;
    mDoneButton = findViewById(R.id.done);
    mDoneButton.setOnClickListener(this::onButtonClicked);
    mEditButton = findViewById(R.id.edit);
    mEditButton.setOnClickListener(this::onButtonClicked);
    mFabChat.hide();
    mEditButton.setVisibility(View.GONE);
    TextView descriptionLabel = findViewById(R.id.txt_lbl_description);
    descriptionLabel.setText(R.string.description);
    mTxtDescription.setText("");
    mRecyclerView = findViewById(R.id.list_members);
    mRecyclerView.setLayoutManager(new LinearLayoutManager(requireContext()));
    mRecyclerView.setHasFixedSize(true);
    mRecyclerView.setAdapter(mAdapter);
    mTxtTotalMembers.setOnClickListener(System.out::println);
    mJoinHeader = findViewById(R.id.txt_join_requests);
    mJoinRequests = findViewById(R.id.join_requests);
  }

  @Override
  public void onResume()
  {
    super.onResume();
    if (mObjectId != null) {
      ThreadUtil.onExec(this::loadData2);
    }
  }

  /** The editor hides this view instead of stopping it; refetch on reveal. */
  @Override
  public void onHiddenChanged(boolean hidden)
  {
    super.onHiddenChanged(hidden);
    if (!hidden && mObjectId != null) {
      ThreadUtil.onExec(this::loadData2);
    }
  }

  private void onButtonClicked(final View view)
  {
    if (view == mEditButton) {
      if (mPublicCell == null || !isOwner(mPublicCell)) {
        return;
      }
      mCreateOrEditFactory.setObjectId(mPublicCell.getObjectId());
      push(mCreateOrEditFactory);
    } else if (view == mDoneButton) {
      finish();
    }
  }

  private boolean isOwner(XPublicCell cell)
  {
    XUser owner = cell.getOwner();
    XUser current = XUser.reqCurrentUser();
    return owner != null && current != null && owner.hasSameId(current);
  }

  public void loadData2()
  {
    try {
      if (mObjectId == null) {
        return;
      }
      // A successful save can leave the in-memory copy stale. Read the cell
      // that was actually stored before drawing this page.
      XPublicCell cell;
      try {
        cell = XPublicCell.q().include("owner").get(mObjectId);
      } catch (Exception ignored) {
        cell = Parse.getObject(mObjectId);
      }
      if (cell == null) {
        ThreadUtil.onMain(() -> showAlertDialog("Could not open this cell",
          "This cell is no longer available.", success -> pop()));
        return;
      }
      mPublicCell = cell;
      if (mRelationWatcher != null) {
        try {
          mFriendRel = mRelationWatcher.getFriends();
        } catch (RuntimeException ignored) {
          mFriendRel = null;
        }
      }
      ArrayList<XUser> memberList = new ArrayList<>();
      try {
        ParseRelation<XUser> relation = cell.getRelation("members");
        ParseQuery<XUser> members = relation.getQuery();
        members.setLimit(100);
        memberList.addAll(members.find());
      } catch (Exception ignored) {
        // The cell itself can still be shown when the member query fails.
      }
      Collect.replaceAll(mMemberList, Util.transform(memberList, XItem::new));
      mPendingJoins.clear();
      mJoinError = null;
      XUser current = XUser.reqCurrentUser();
      if (current != null && isOwner(cell)) {
        try {
          ParseQuery<XRequest> pending = XRequest.qPendingJoins(cell, current);
          pending.setLimit(50);
          mPendingJoins.addAll(pending.find());
        } catch (Exception error) {
          String message = error.getMessage();
          mJoinError = message == null || message.isEmpty()
            ? "Could not load join requests." : message;
        }
      }
      ThreadUtil.onMain(this::loadData3);
    } catch (Exception e) {
      String message = e.getMessage() == null ? "Please try again." : e.getMessage();
      ThreadUtil.onMain(() -> showAlertDialog("Could not open this cell", message,
        success -> pop()));
    }
  }

  public void loadData3()
  {
    if (mPublicCell == null) {
      showAlertDialog("alert", "Unable to load public cell " + mObjectId);
      return;
    }
    boolean owner = isOwner(mPublicCell);
    boolean joined = false;
    XUser current = XUser.reqCurrentUser();
    for (XItem item : mMemberList) {
      XUser member = item.getUser();
      if (member != null && current != null && member.hasSameId(current)) {
        joined = true;
        break;
      }
    }
    if (mEditButton != null) {
      // A joined member can read the cell, but only the owner may change it.
      mEditButton.setVisibility(owner ? View.VISIBLE : View.GONE);
    }
    boolean canChat = owner || joined ||
      (mPublicCell.getStatus() == CellStatus.JOINED);
    if (mFabChat != null) {
      if (canChat) {
        mFabChat.setVisibility(View.VISIBLE);
        mFabChat.show();
        mFabChat.setOnClickListener(view -> openChat(mPublicCell));
      } else {
        mFabChat.hide();
        mFabChat.setOnClickListener(null);
      }
    }
    if (owner) {
      mPublicCell.setStatus(CellStatus.OWNER);
      mTxtStatus.setText(R.string.you_are_the_owner_of_this_cell);
    } else if (joined || mPublicCell.getStatus() == CellStatus.JOINED) {
      mPublicCell.setStatus(CellStatus.JOINED);
      mTxtStatus.setText(R.string.you_are_a_member_of_this_cell);
    } else if (mPublicCell.getStatus() == CellStatus.PENDING) {
      mTxtStatus.setText(R.string.request_sent_for_approval);
    } else {
      mTxtStatus.setText(R.string.you_are_not_a_member_of_this_cell);
      mShowJoin = true;
    }
    mTxtCellName.setText(mPublicCell.getName());
    CellCategory category = mPublicCell.getCategory();
    mTxtCellCategory.setText(category == null ? "" : category.toString());
    String description = mPublicCell.getDescription();
    mTxtDescription.setText(
      description == null || description.isEmpty() ? "No description" : description);
    if (mPublicCell.getLocation() != null) {
      com.parse.model.ParseGeoPoint location = mPublicCell.getLocation();
      mTxtCity.setText(String.format(java.util.Locale.US, "%.5f, %.5f",
        location.getLatitude(), location.getLongitude()));
      BaseApp.getDataServer().requestCity(location, address -> {
        if (address != null && address.cityPlus() != null &&
          !address.cityPlus().isEmpty()) {
          mTxtCity.setText(address.cityPlus());
        }
      });
    } else {
      mTxtCity.setText("No location on file");
    }
    if (mMemberList.isEmpty()) {
      mTxtTotalMembers.setText(R.string.no_members);
    } else {
      mMemberList.sort(this::nameCompare);
      mTxtTotalMembers.setText(getString(R.string.members, mMemberList.size()));
    }
    mAdapter.run();
    renderJoinRequests();
  }

  private void renderJoinRequests()
  {
    if (mJoinHeader == null || mJoinRequests == null || mPublicCell == null) {
      return;
    }
    mJoinRequests.removeAllViews();
    if (!isOwner(mPublicCell) || (mPendingJoins.isEmpty() && mJoinError == null)) {
      mJoinHeader.setVisibility(View.GONE);
      mJoinRequests.setVisibility(View.GONE);
      return;
    }
    mJoinHeader.setVisibility(View.VISIBLE);
    mJoinRequests.setVisibility(View.VISIBLE);
    if (mJoinError != null) {
      mJoinHeader.setText(mJoinError);
      return;
    }
    mJoinHeader.setText(R.string.join_requests);
    for (XRequest request : mPendingJoins) {
      mJoinRequests.addView(joinRow(request));
    }
  }

  private View joinRow(XRequest request)
  {
    float density = getResources().getDisplayMetrics().density;
    int pad = (int) (10 * density);
    LinearLayout row = new LinearLayout(requireContext());
    row.setOrientation(LinearLayout.HORIZONTAL);
    row.setGravity(Gravity.CENTER_VERTICAL);
    row.setPadding(pad, pad / 2, pad, pad / 2);
    TextView name = new TextView(requireContext());
    name.setLayoutParams(new LinearLayout.LayoutParams(0,
      ViewGroup.LayoutParams.WRAP_CONTENT, 1));
    name.setText(requesterName(request) + " wants to join");
    name.setTextColor(0xFF212121);
    name.setTextSize(16);
    row.addView(name);
    row.addView(joinButton(R.string.approve, request, CellJoinApprove));
    row.addView(joinButton(R.string.decline, request, CellJoinReject));
    return row;
  }

  private Button joinButton(int label, XRequest request, RequestType type)
  {
    Button button = new Button(requireContext());
    button.setText(label);
    int size = (int) (48 * getResources().getDisplayMetrics().density);
    button.setMinHeight(size);
    button.setMinWidth(size);
    button.setOnClickListener(view -> answerJoin(request, type));
    return button;
  }

  private void answerJoin(XRequest request, RequestType type)
  {
    if (mJoinBusy) {
      return;
    }
    mJoinBusy = true;
    if (mJoinHeader != null) {
      mJoinHeader.setText(type == CellJoinApprove ? "Approving\u2026" : "Declining\u2026");
    }
    BaseApp.getDataServer().handleRequest(type, request, null, (success, result) -> {
      if (!ThreadUtil.isMainThread()) {
        ThreadUtil.onMain(() -> finishJoin(request, type, success, result));
        return;
      }
      finishJoin(request, type, success, result);
    });
  }

  private void finishJoin(XRequest request, RequestType type, boolean success,
                          JSONObject result)
  {
    mJoinBusy = false;
    if (!isAdded()) {
      return;
    }
    boolean ok = success && (result == null || result.optBoolean("success", true));
    if (!ok) {
      String message = result == null ? "" : result.optString("message", "");
      if (message.isEmpty() || message.indexOf('{') >= 0 || message.indexOf('[') >= 0) {
        message = "That did not work. Please try again.";
      }
      if (mJoinHeader != null) {
        mJoinHeader.setText(message);
      }
      return;
    }
    String name = requesterName(request);
    if (type == CellJoinApprove) {
      showToast(name + " can now join this cell.");
    } else {
      showToast("You declined " + name + "'s request.");
    }
    ThreadUtil.onExec(this::loadData2);
  }

  private static String requesterName(XRequest request)
  {
    XUser owner = request == null ? null : request.getOwner();
    if (owner == null) {
      return "Someone";
    }
    String name = owner.getName();
    if (name == null || name.isEmpty() || "I have no name".equals(name)) {
      return "Someone";
    }
    return name;
  }

  private int nameCompare(final XItem lhs, final XItem rhs)
  {
    if (lhs.getViewType() != rhs.getViewType()) {
      return Integer.compare(lhs.getViewType().ordinal(),
        rhs.getViewType().ordinal());
    } else if (lhs.getViewType() == vtUser) {
      return lhs.getUser().nameCompare(rhs.getUser());
    } else {
      return lhs.getObjectId().compareTo(rhs.getObjectId());
    }
  }

  private void showRemoveMemberDialog(XUser user)
  {
    AlertDialog.Builder alert = new AlertDialog.Builder(BaseApp.req().getCurrentActivity());
    alert.setMessage(
      getString(R.string.dialog_msg_remove_member, user.getName()));
    alert.setNegativeButton(R.string.dialog_btn_no, (dialogInterface, i) ->
    {
    });
    alert.setPositiveButton(R.string.dialog_btn_yes, (dialogInterface, i) ->
    {
      RelationWatcher watcher = LiveQueryService.opt().getRelationWatcher();
      watcher.removeCellMember(mPublicCell, user);
    });
    AlertDialog dialog = alert.create();
    dialog.show();
  }

  //  @Override
  //  public boolean onCreateOptionsMenu(Menu menu) {
  //    if (mShowJoin) {
  //      MenuInflater inflater = getMenuInflater();
  //      inflater.inflate(R.menu.menu_public_cell_members, menu);
  //      mJoinMenuItem = menu.findItem(R.id.action_join);
  //      return true;
  //    } else {
  //      if (mPublicCell.getStatus() == CellStatus.OWNER) {
  //        MenuInflater inflater = getMenuInflater();
  //        inflater.inflate(R.menu.menu_request_verification, menu);
  //        return true;
  //      } else {
  //        return super.onCreateOptionsMenu(menu);
  //      }
  //    }
  //  }
  //
  //  @Override
  //  public boolean onPrepareOptionsMenu(Menu menu) {
  //    if (!mShowJoin && mJoinMenuItem != null) {
  //      mJoinMenuItem.setVisible(false);
  //    } else if (mJoinMenuItem != null) {
  //      if (mPublicCell.getStatus() == CellStatus.JOINED) {
  //        mJoinMenuItem.setTitle(R.string.leave_this_cell);
  //      } else {
  //        mJoinMenuItem.setTitle(R.string.join_this_cell);
  //      }
  //    }
  //    return super.onPrepareOptionsMenu(menu);
  //  }

  @Override
  public boolean onOptionsItemSelected(MenuItem item)
  {
    int itemId = item.getItemId();
    if (itemId == android.R.id.home) {
      finish();
      return true;
    } else if (itemId == R.id.action_join) {
      if (mShowJoin) {
        if (mPublicCell != null) {
          if (mPublicCell.getStatus() == CellStatus.JOINED) {
            mFabChat.hide();
            CellDialogs.showLeaveCellDialog(BaseApp.req().getCurrentActivity(), mPublicCell, null);
          } else {
            CellDialogs.joinCell(mPublicCell, null);
          }
        } else {
          showToast(R.string.please_wait);
        }
      }
      return true;
    } else if (itemId == R.id.action_request_verification) {
      showRequestVerificationDialog(BaseApp.req().getCurrentActivity(), mPublicCell);
      return true;
    } else if (itemId == R.id.action_edit_cell) {
      mCreateOrEditFactory.setObjectId(mPublicCell.getObjectId());
      push(mCreateOrEditFactory);
      return true;
    }
    return super.onOptionsItemSelected(item);
  }

  private static void showRequestVerificationDialog(BaseActivity ignored1,
                                                    XPublicCell ignored2)
  {
    //    AlertDialog.Builder alert = new AlertDialog.Builder(activity);
    //    alert.setTitle(R.string.request_verification);
    //    LayoutInflater inflater = (LayoutInflater) activity
    //    .getSystemService(Service
    //    .LAYOUT_INFLATER_SERVICE);
    //    View view = inflater.inflate(R.layout.layout_request_verification,
    //    null);
    //    final TextView txtBtnRequestVerification = view.findViewById(R.id
    //    .txt_btn_request_verification);
    //    final int verificationStatus = publicCell.getVerificationStatus();
    //    XLog.i(TAG, "verificationStatus: " + verificationStatus);
    //    if (verificationStatus == 1) { // APPROVED
    //      txtBtnRequestVerification.setText(R.string.officially_verified);
    //      txtBtnRequestVerification.setBackgroundColor(Color.parseColor
    //      ("#008000"));
    //      txtBtnRequestVerification.setEnabled(false);
    //    } else if (verificationStatus == -1) { // PENDING
    //      txtBtnRequestVerification.setText(R.string.verification_pending);
    //      txtBtnRequestVerification.setBackgroundColor(Color.GRAY);
    //      txtBtnRequestVerification.setEnabled(false);
    //    } else if (verificationStatus == -2) { // REJECTED
    //      txtBtnRequestVerification.setText(R.string.not_verified);
    //      txtBtnRequestVerification.setBackgroundColor(Color.RED);
    //      txtBtnRequestVerification.setEnabled(false);
    //    }
    //    alert.setView(view);
    //    alert.setPositiveButton(R.string.dialog_btn_done, (dialog, which)
    //    -> dialog.dismiss());
    //    final AlertDialog dialog = alert.create();
    //    txtBtnRequestVerification.setOnClickListener(v -> {
    //      if (publicCell.getVerificationStatus() != -1) {
    //        requestVerificationOfPublicCell(activity, publicCell,
    //        txtBtnRequestVerification);
    //        publicCell.setVerificationStatus(-1);
    //      }
    //    });
    //    dialog.show();
  }

  public void setPublicCell(final XPublicCell publicCell)
  {
    mPublicCell = publicCell;
  }

  private static class ViewHolder
    extends RecyclerView.ViewHolder
  {
    private TextView txtUserName;
    private CircularImageView imgUser;
    private TextView txtRemove;
    private TextView txtBtnAddFriend;

    public ViewHolder(@Nonnull View itemView)
    {
      super(itemView);
    }
  }

  private class MemberListAdapter
    extends RecyclerView.Adapter<ViewHolder>
    implements Runnable
  {
    final ArrayList<XItem> mItems = new ArrayList<>();

    public MemberListAdapter()
    {
      super();
    }

    //    public void replaceItems(List<XItem> items)
    //    {
    //      mItems.clear();
    //      mItems.addAll(items);
    //      notifyDataSetChanged();
    //    }

    @Nonnull
    @Override
    public ViewHolder onCreateViewHolder(@Nonnull ViewGroup parent, int i)
    {
      ViewType viewType = ViewType.valueOf(i);
      View v;
      if (viewType == vtString) {
        v = LayoutInflater.from(parent.getContext())
          .inflate(R.layout.cell_public_cell_title, parent, false);
      } else if (viewType == ViewType.vtUser) {
        v = LayoutInflater.from(parent.getContext())
          .inflate(R.layout.cell_user, parent, false);
      } else {
        throw new RuntimeException("Bad ViewType: " + viewType);
      }
      return new ViewHolder(v);
    }

    @Override
    public void onBindViewHolder(@Nonnull ViewHolder viewHolder, int position)
    {
      final XItem item = mItems.get(position);
      ViewType viewType = item.getViewType();
      XUser currentUser = (XUser) Parse.getCurrentUser();

      if (viewType == ViewType.vtUser) {
        viewHolder.txtUserName = viewHolder.itemView.findViewById(R.id.name);
        viewHolder.imgUser = viewHolder.itemView.findViewById(R.id.avatar);
        viewHolder.txtBtnAddFriend =
          viewHolder.itemView.findViewById(R.id.txt_btn_action);
        viewHolder.txtRemove =
          viewHolder.itemView.findViewById(R.id.txt_btn_neg);
        final XUser user = item.getUser();
        viewHolder.itemView.setOnClickListener(this::onUserClick);
        viewHolder.txtUserName.setText(user.getName());
        viewHolder.txtUserName.setOnClickListener(this::onUserClick);
        viewHolder.imgUser.setImageBitmap(user.getAvatarPic());
        final String userId = user.getObjectId();
        String currentUserId = currentUser.getObjectId();
        final String creatorUserId = mPublicCell.getOwner().getObjectId();
        if (creatorUserId.equals(currentUserId) &&
          !userId.equals(currentUserId))
        {
          viewHolder.txtRemove.setVisibility(View.VISIBLE);
          viewHolder.txtRemove.setOnClickListener(v ->
          {
            XLog.i(TAG, "remove clicked");
            showRemoveMemberDialog(user);
          });
        } else {
          viewHolder.txtRemove.setVisibility(View.GONE);
          viewHolder.txtRemove.setOnClickListener(null);
        }
        viewHolder.txtBtnAddFriend.setVisibility(View.VISIBLE);
        viewHolder.txtBtnAddFriend.setOnClickListener(null);
        if (currentUser.getObjectId().equals(userId)) {
          viewHolder.txtBtnAddFriend.setVisibility(View.GONE);
        } else if (mFriendRel != null && mFriendRel.contains(user.getObjectId())) {
          viewHolder.txtBtnAddFriend.setText(R.string.un_friend);
          viewHolder.txtBtnAddFriend.setEnabled(true);
          viewHolder.txtBtnAddFriend.setOnClickListener(view ->
          {
            XLog.i(TAG, "delete friend clicked");
            AddFriendModules.showDeleteFriendDialog(BaseApp.req().getCurrentActivity(), user, null);
          });
        } else {
          viewHolder.txtBtnAddFriend.setText(R.string.add_friend);
          viewHolder.txtBtnAddFriend.setEnabled(true);
          viewHolder.txtBtnAddFriend.setOnClickListener(v ->
          {
              BaseApp.getDataServer().handleRequest(RequestType.FriendRequest, user, null, null);
            viewHolder.txtBtnAddFriend.setText(R.string.resend);
            viewHolder.txtBtnAddFriend.setBackgroundResource(
              R.drawable.bg_cell_join);
          });
        }
      } else if (viewType == vtString) {
        String text = item.getText();
        XLog.i(TAG, "text: " + text);
      } else {
        throw new IllegalArgumentException("Unexpected ViewType: " + viewType);
      }
    }

    private void onUserClick(View view)
    {
      while (view != null && view.getParent() != mRecyclerView) {
        view = (View) view.getParent();
      }
      if (view == null) {
        return;
      }
      int pos = mRecyclerView.getChildAdapterPosition(view);
      XItem item = mItems.get(pos);
      if (item.getViewType() != ViewType.vtUser) {
        return;
      }
      XUser user = item.getUser();
      FragmentFactory factory = mUserFragmentFactory;
      factory.setObjectId(user.getObjectId());
      push(factory);
    }

    @Override
    public int getItemViewType(int position)
    {
      return mItems.get(position).getViewType().ordinal();
    }

    @Override
    public int getItemCount()
    {
      return mItems.size();
    }

    @Override
    public void onDetachedFromRecyclerView(@Nonnull RecyclerView recyclerView)
    {
      super.onDetachedFromRecyclerView(recyclerView);
    }

    public void run()
    {
      HashSet<String> oldIds = new HashSet<>();
      for (XItem item : mItems) {
        oldIds.add(item.getObjectId());
      }
      HashSet<String> newIds = new HashSet<>();
      for (XItem xItem : mMemberList) {
        newIds.add(xItem.getObjectId());
      }
      if (oldIds.equals(newIds)) {
        return;
      }
      HashSet<String> removedIds = new HashSet<>(oldIds);
      for (String id : newIds) {
        removedIds.remove(id);
      }
      if (!removedIds.isEmpty()) {
        for (int i = 0; i < mItems.size(); i++) {
          if (removedIds.contains(mItems.get(i).getObjectId())) {
            mItems.remove(i);
            notifyItemRemoved(i);
            --i;
          }
        }
      }
      HashSet<String> addedIds = new HashSet<>(newIds);
      for (String id : oldIds) {
        addedIds.remove(id);
      }
      for (XItem item : mMemberList) {
        if (addedIds.contains(item.getObjectId())) {
          int oldSize = mItems.size();
          mItems.add(item);
          notifyItemInserted(oldSize);
        }
      }
    }
  }
}
