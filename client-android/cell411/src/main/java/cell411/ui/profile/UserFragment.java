package cell411.ui.profile;

import static cell411.enums.RequestType.FriendRequest;

import android.app.AlertDialog;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.RelativeLayout;
import android.widget.TextView;

import cell411.ui.base.BaseApp;

import com.parse.ParseCloud;
import com.parse.model.ParseGeoPoint;
import com.parse.model.ParseObject;
import com.safearx.cell411.Cell411;
import com.safearx.cell411.R;

import java.util.HashMap;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.imgstore.ImageStore;
import cell411.logic.LiveQueryService;
import cell411.logic.UserWatcher;
import cell411.model.XAddress;
import cell411.model.XUser;
import cell411.ui.base.FragmentFactory;
import cell411.ui.base.ModelBaseFragment;
import cell411.ui.friend.AddFriendModules;
import cell411.utils.Util;
import cell411.utils.concurrent.ThreadUtil;
import cell411.utils.reflect.Reflect;
import cell411.utils.concurrent.Task;

public class UserFragment
  extends ModelBaseFragment
{
  FragmentFactory mImageFragmentFactory =
    FragmentFactory.fromClass(ProfileImageFragment.class);
  private TextView mTxtAlertsSent;
  private TextView mTxtAlertsResponded;
  private LinearLayout mLinearLayout;
  private RelativeLayout mAddFriendButton;
  private ImageView mAddFriendImage;
  private TextView mAddFriendText;
  private RelativeLayout mSpamButton;
  private XUser mUser;
  private int COLOR_PRIMARY;
  private int COLOR_WHITE;
  private TextView mTxtCity;
  private ImageView mImgUser;
  private TextView mTxtName;
  private TextView mTxtEmail;
  private ImageView mCloseImage;
  private boolean mIsFriend;
  private android.widget.Button mMessageButton;
  private final java.util.List<cell411.logic.rel.Rel> mObserved = new java.util.ArrayList<>();
  private final cell411.logic.MyObserver mMembershipObserver = (source, change) ->
      ThreadUtil.onMain(this::updateProfileActions);

  public UserFragment()
  {
    super(R.layout.fragment_user);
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

  @Override
  public void onViewCreated(@Nonnull final View view,
                            @Nullable final Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);

    COLOR_PRIMARY = getColor(R.color.highlight_color);
    COLOR_WHITE = getColor(R.color.white);
    mImgUser = findViewById(R.id.avatar);
    mTxtName = findViewById(R.id.name);
    mTxtEmail = findViewById(R.id.txt_email);
    mTxtCity = findViewById(R.id.txt_city_name);
    mTxtAlertsSent = findViewById(R.id.txt_alerts_sent);
    mTxtAlertsResponded = findViewById(R.id.txt_alerts_responded);
    mLinearLayout = findViewById(R.id.ll_actions);
    mAddFriendButton = findViewById(R.id.rl_btn_add_friend);
    mAddFriendImage = findViewById(R.id.img_btn_add_friend);
    mAddFriendText = findViewById(R.id.txt_btn_action);
    mSpamButton = findViewById(R.id.rl_btn_spam);
    mLinearLayout.setVisibility(View.GONE);
    mCloseImage = findViewById(R.id.img_close);
    mCloseImage.setOnClickListener(v -> finish());
    mImgUser.setOnClickListener(this::showProfileImage);
    mAddFriendButton.setOnClickListener(this::onAddFriendClicked);
    mSpamButton.setOnClickListener(this::onSpamButtonClicked);
    mSpamButton.setEnabled(false);
    mLinearLayout.setVisibility(View.VISIBLE);
    String text = "Waiting for data";
    mTxtName.setText(text);
    mTxtCity.setText(text);
    mUser = findUser();
    mMessageButton = view.findViewById(R.id.btn_message_friend);
    mMessageButton.setOnClickListener(v -> {
      updateProfileActions();
      if (!canMessage()) return;
      FragmentFactory conversation = FragmentFactory.fromClass(cell411.ui.chat.ChatFragment.class);
      conversation.setObjectId(mUser.getObjectId());
      push(conversation);
    });
    LiveQueryService lqs = LiveQueryService.opt();
    if (lqs != null) {
      mObserved.add(lqs.getRelationWatcher().getFriends());
      mObserved.add(lqs.getRelationWatcher().getBlocksMe());
      mObserved.add(lqs.getRelationWatcher().getMyBlocks());
      for (cell411.logic.rel.Rel relation : mObserved) relation.addObserver(mMembershipObserver);
    }
    ImageStore.req().setupImage(mUser, mImgUser);
    mTxtName.setText(mUser.getName());
    updateProfileActions();
    if (canMessage() || mUser.isCurrentUser()) {
      ThreadUtil.onExec(mSetupAlertCounts);
      ThreadUtil.onExec(mSetupAddress);
    }
  }

  private boolean canMessage() {
    LiveQueryService live = LiveQueryService.opt();
    XUser me = XUser.getCurrentUser();
    if (live == null || mUser == null || me == null) return false;
    String id = mUser.getObjectId();
    boolean blocked = live.getRelationWatcher().getBlocksMe().contains(id)
        || live.getRelationWatcher().getMyBlocks().contains(id);
    return cell411.profile.FriendProfilePolicy.canMessage(me.getObjectId(), id,
        live.getUserWatcher().isFriend(id), blocked);
  }

  private void updateProfileActions() {
    if (getView() == null || mUser == null || mMessageButton == null) return;
    LiveQueryService live = LiveQueryService.opt();
    mIsFriend = live != null && live.getUserWatcher().isFriend(mUser);
    mMessageButton.setVisibility(canMessage() ? View.VISIBLE : View.GONE);
    if (isFriend()) {
      mAddFriendImage.setImageTintList(ColorStateList.valueOf(COLOR_PRIMARY));
      mAddFriendButton.setBackgroundResource(R.drawable.bg_un_friend);
      mAddFriendText.setText(R.string.un_friend);
      mAddFriendText.setTextColor(getColor(R.color.highlight_color));
      String email = canMessage() ? mUser.getEmail() : null;
      if (Util.isNoE(email)) {
        mTxtEmail.setVisibility(View.GONE);
      } else {
        mTxtEmail.setVisibility(View.VISIBLE);
        mTxtEmail.setText(email);
      }
    } else {
      mAddFriendImage.setImageTintList(ColorStateList.valueOf(COLOR_WHITE));
      mAddFriendButton.setBackgroundResource(R.drawable.bg_cell_join);
      mAddFriendText.setText(R.string.add_friend);
      mAddFriendText.setTextColor(Color.WHITE);
      mTxtEmail.setVisibility(View.GONE);
    }
    if (!canMessage() && !mUser.isCurrentUser()) {
      mTxtCity.setText(R.string.profile_not_shared);
      mTxtAlertsSent.setText("—"); mTxtAlertsResponded.setText("—");
    }
  }

  @Override public void onDestroyView() {
    for (cell411.logic.rel.Rel relation : mObserved) relation.deleteObserver(mMembershipObserver);
    mObserved.clear(); mMessageButton = null;
    super.onDestroyView();
  }
  private final Task<Void> mSetupAlertCounts =
    Task.forVirtual(Void.class, this,"setupAlertCounts");
  private final Task<Void> mSetupAddress =
    Task.forVirtual(Void.class, this,"setupAddress");
  public void setupAddress()
  {
    if (!canMessage() && !mUser.isCurrentUser()) return;
    ParseGeoPoint location = mUser.getLocation();
    if (location == null && mUser.isCurrentUser()) {
      Cell411 app = Cell411.req();
      location = app.getLocationService().getParseGeoPoint();
    }
    if (location != null) {
        BaseApp.getDataServer().requestCity(location, this::onAddressSet);
    }
  }

  public void setupAlertCounts()
  {
    if (!canMessage() && !mUser.isCurrentUser()) return;
    HashMap<String, Object> result;
    String sent = "—";
    String resp = "—";

    HashMap<String, Object> params = new HashMap<>();
    params.put("user", mUser.getObjectId());
    try {
      result = ParseCloud.run("countAlerts", params);
      sent = String.valueOf(result.get("sent"));
      resp = String.valueOf(result.get("responded"));
    } catch (Exception ex) {
      ex.printStackTrace();
    }
    ThreadUtil.onMain(getRunnable(sent, resp));
  }

  public void onAddressSet(XAddress address)
  {
    ThreadUtil.onMain(() -> {
      if (getView() != null && (canMessage() || mUser.isCurrentUser())) mTxtCity.setText(address.cityPlus());
    });
  }

  @Nonnull
  private Runnable getRunnable(String sent, String resp)
  {
    return new CountUpdater(sent, resp);
  }

  private void showProfileImage(View ignored)
  {
    mImageFragmentFactory.setObjectId(mUser.getObjectId());
    push(mImageFragmentFactory);
  }

  private void onAddFriendClicked(View view)
  {
    mAddFriendButton.setBackgroundResource(R.drawable.bg_cell_join_processing);
    if (isFriend()) {
      // Delete this friend
      AddFriendModules.showDeleteFriendDialog(getContext(), mUser,
        success ->
        {
        });
    } else { // Add Friend (send friend request)
        BaseApp.getDataServer().handleRequest(FriendRequest, mUser,
        t -> showAlertDialog("alert", "Failed to send friend request: " + t), null);
    }
  }

  private void onSpamButtonClicked(View view)
  {
    //    if (!mAnySpam) {
    //      AddFriendModules.showFlagAlertDialog(
    //        this, mUser, ok -> loadData3());
    //    } else {
    showToast(mUser.getName() + " is already blocked");
    //    }
  }

  private XUser findUser()
  {
    Bundle arguments = getArguments();
    XUser user = null;
    if (arguments != null) {
      String objectId = arguments.getString("objectId");
      if (objectId == null) {
        throw new RuntimeException("Missing objectId");
      }
      user = ParseObject.getIfExists(objectId);
    }
    if (user == null) {
      throw new RuntimeException("Missing user");
    }
    return user;
  }

  public boolean isFriend()
  {
    return mIsFriend;
  }

  private void showFriendRequestFailedDialog()
  {
    AlertDialog.Builder alert = new AlertDialog.Builder(getContext());
    alert.setMessage(R.string.cannot_send_friend_request);
    alert.setPositiveButton(R.string.dialog_btn_ok, (dialogInterface, i) ->
    {
    });
    AlertDialog dialog = alert.create();
    dialog.show();
  }

  public void setUser(final XUser user)
  {
    mUser = user;
  }

  class CountUpdater
    implements Runnable
  {
    private final String mSent;
    private final String mResponded;

    CountUpdater(String sent, String responded)
    {
      mSent = sent;
      mResponded = responded;
    }

    @Override
    public void run()
    {
      if (getView() == null || (!canMessage() && !mUser.isCurrentUser())) return;
      mTxtAlertsSent.setText(mSent);
      mTxtAlertsResponded.setText(mResponded);
      if (mUser.getLocation() == null) {
        mTxtCity.setText(R.string.no_location_on_file);
      }
    }
  }
}
