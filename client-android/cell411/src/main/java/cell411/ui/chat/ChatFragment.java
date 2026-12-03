package cell411.ui.chat;

import static cell411.ui.chat.ChatViewType.VIEW_TYPE_RECEIVED;
import static cell411.ui.chat.ChatViewType.VIEW_TYPE_RECEIVED_IMAGE;
import static cell411.ui.chat.ChatViewType.VIEW_TYPE_RECEIVED_LOCATION;
import static cell411.ui.chat.ChatViewType.VIEW_TYPE_SENT;
import static cell411.ui.chat.ChatViewType.VIEW_TYPE_SENT_IMAGE;
import static cell411.ui.chat.ChatViewType.VIEW_TYPE_SENT_LOCATION;

import android.annotation.SuppressLint;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.location.Location;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.RelativeLayout;
import android.widget.TextView;

import androidx.activity.result.ActivityResultCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.annotation.CallSuper;
import androidx.fragment.app.Fragment;
import androidx.fragment.app.FragmentManager;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.parse.Parse;
import com.parse.ParseCloud;
import com.parse.ParseQuery;
import com.parse.model.ParseObject;
import com.parse.model.ObjectEvent;
import com.parse.model.ObjectEventsCallback;
import com.parse.model.ParseFile;
import com.parse.model.ParseGeoPoint;
import com.safearx.cell411.Cell411;
import com.safearx.cell411.R;

import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.logic.LiveQueryService;
import cell411.model.XChatMsg;
import cell411.model.XChatRoom;
import cell411.model.XEntity;
import cell411.model.XUser;
import cell411.services.DataService;
import cell411.ui.base.BaseApp;
import cell411.ui.base.ModelBaseFragment;
import cell411.ui.ip.ImagePickerContract;
import cell411.ui.ip.PicPrefs;
import cell411.utils.ImageUtils;
import cell411.utils.LocationUtil;
import cell411.utils.Util;
import cell411.utils.collect.ValueObserver;
import cell411.utils.concurrent.ThreadUtil;
import cell411.utils.io.XLog;
import cell411.utils.reflect.Reflect;
import cell411.utils.reflect.XTAG;

public class ChatFragment
  extends ModelBaseFragment
{
  private static final XTAG TAG = new XTAG();
  private final ChatListAdapter mMessages = new ChatListAdapter();
  private final List<XChatMsg> mList = new ArrayList<>();
  private final LiveQueryService mLiveQueryService;
  private final ImagePickerContract mImagePickerContract;
  private final ActivityResultLauncher<PicPrefs> mImagePickerLauncher;
  private final Callback mCallback;
  ObjectEventsHandler mHandler = new ObjectEventsHandler();
  LocationChanged mLocationChanged = new LocationChanged();
  private XChatRoom mChatRoom;
  private ParseObject mEntity;
  private volatile int mViewGeneration;
  private TextView mConversationTitle;
  private RelativeLayout mEmptyMarker;
  private RecyclerView mMsgView;
  private EditText mEditText;
  private Button mSendLocation;
  private Button mSendImage;
  private Button mSendPlain;
  private ParseQuery<XChatMsg> mQuery;
  private Location mLocation;

  {
    mCallback = new Callback();
    mImagePickerContract = new ImagePickerContract();
    mImagePickerLauncher =
      registerForActivityResult(mImagePickerContract, mCallback);
  }

  public ChatFragment()
  {
    super(R.layout.fragment_chat);
    mLiveQueryService = LiveQueryService.req();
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
  public void onViewCreated(@Nonnull View view,
                            @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    ++mViewGeneration;
    mConversationTitle = view.findViewById(R.id.chat_conversation_title);
    mEmptyMarker = view.findViewById(R.id.disp_empty);
    mMsgView = view.findViewById(R.id.msg_view);
    mEditText = view.findViewById(R.id.edit_text);
    mSendImage = view.findViewById(R.id.rad_image);
    mSendLocation = view.findViewById(R.id.rad_location);
    mSendPlain = view.findViewById(R.id.rad_plain);
    mSendImage.setVisibility(View.VISIBLE);
    mSendImage.setOnClickListener(this::onSendClicked);
    mSendLocation.setVisibility(View.GONE);
    mSendPlain.setText(R.string.dialog_btn_send);
    mSendPlain.setOnClickListener(this::onSendClicked);
    mSendPlain.setEnabled(false); mSendImage.setEnabled(false);
    if (mEmptyMarker != null)
      mEmptyMarker.setVisibility(View.VISIBLE);
    mMsgView.setVisibility(View.INVISIBLE);
    mMsgView.setAdapter(mMessages);
    LinearLayoutManager layout = new LinearLayoutManager(Cell411.req());
    mMsgView.setLayoutManager(layout);
    mChatRoom = null;
    mEntity = null;
    mList.clear();
    Bundle arguments = getArguments();
    String objectId = arguments == null ? null : arguments.getString("objectId");
    ParseObject object = objectId == null ? null : Parse.getObject(objectId);
    if (object instanceof XChatRoom) {
      mChatRoom = (XChatRoom) object;
    } else if (object instanceof XEntity || object instanceof XUser) {
      mEntity = object;
      if (object instanceof XUser) mConversationTitle.setText(((XUser)object).getName());
    } else {
      showToast("That chat could not be opened.");
      return;
    }
    final int generation = mViewGeneration;
    ThreadUtil.onExec(() -> loadData2(generation));
  }

  @Override
  public void onResume()
  {
    super.onResume();
    super.getLocationService().addObserver(mLocationChanged);
    mLocation = super.getLocationService().getLocation();
  }

  @Override
  public void onPause()
  {
    super.onPause();
    super.getLocationService().removeObserver(mLocationChanged);
  }

  public void loadData2() { loadData2(mViewGeneration); }

  private void loadData2(int generation)
  {
    try {
      if (mChatRoom == null) {
        if (mEntity == null)
          throw new RuntimeException("That chat could not be opened.");
        HashMap<String, Object> params = new HashMap<>();
        params.put("entityClass", mEntity.getClassName());
        params.put("entityId", mEntity.getObjectId());
        HashMap<String, Object> result = ParseCloud.run("ensureChatRoom", params);
        Object roomId = result.get("roomId");
        if (!(roomId instanceof String) || ((String) roomId).isEmpty())
          throw new RuntimeException("The server did not open the chat.");
        if (generation != mViewGeneration) return;
        mChatRoom = ParseObject.createWithoutData(XChatRoom.class, (String) roomId);
      }
      mChatRoom.fetch();
      if ("_User".equals(mChatRoom.getEntityClass())) {
        java.util.List<String> ids = mChatRoom.getList("participantIds");
        String me = XUser.reqCurrentUser().getObjectId();
        String other = ids == null ? null : ids.stream().filter(id -> !me.equals(id)).findFirst().orElse(null);
        if (other == null) throw new IllegalStateException("Invalid private conversation");
        HashMap<String,Object> verify = new HashMap<>(); verify.put("entityClass", "_User"); verify.put("entityId", other);
        ParseCloud.run("ensureChatRoom", verify); // Recheck friendship/block state even from a cached room row.
      }
      if (generation != mViewGeneration) return;
      mLiveQueryService.getChatRoomWatcher().getRooms().add(mChatRoom.getObjectId());
      mLiveQueryService.getChatRoomWatcher().createSubscription();
    } catch (Exception e) {
      String message = e.getMessage() == null ? "That chat could not be opened." : e.getMessage();
      ThreadUtil.onMain(() -> showToast(message));
      return;
    }
    if (generation != mViewGeneration) return;
    if (mQuery != null) mLiveQueryService.unsubscribe(mQuery);
    final ParseQuery<XChatMsg> query = XChatMsg.q();
    final XChatRoom room = mChatRoom;
    query.whereEqualTo("chatRoom", room); query.include("owner");
    query.orderByAscending("createdAt"); query.setLimit(100);
    mQuery = query;
    mLiveQueryService.subscribe(query, event -> ThreadUtil.onMain(() -> {
      if (generation == mViewGeneration && mQuery == query && getView() != null) mHandler.onEvents(event);
    }));
    if (generation != mViewGeneration) { mLiveQueryService.unsubscribe(query); return; }
    final List<XChatMsg> loaded;
    try { loaded = DataService.findFully(query); }
    catch (Exception e) {
      ThreadUtil.onMain(() -> {
        if (generation == mViewGeneration && getView() != null) showToast("The messages could not be loaded.");
      });
      return;
    }
    ThreadUtil.onMain(() -> {
      if (generation != mViewGeneration || mQuery != query || getView() == null) return;
      mList.clear(); mList.addAll(loaded);
      mConversationTitle.setText(room.getDisplayName());
      mSendPlain.setEnabled(true); mSendImage.setEnabled(true);
      loadData3();
      acknowledgeVisible(generation);
    });
  }

  private void acknowledgeVisible(int generation)
  {
    if (generation != mViewGeneration || mChatRoom == null || getView() == null) return;
    ArrayList<String> ids = new ArrayList<>();
    for (XChatMsg message : mList) {
      if (message.getObjectId() != null) ids.add(message.getObjectId());
      if (ids.size() == 100) break;
    }
    if (ids.isEmpty()) return;
    final String roomId = mChatRoom.getObjectId();
    ThreadUtil.onExec(() -> {
      try {
        HashMap<String, Object> params = new HashMap<>();
        params.put("roomId", roomId);
        params.put("messageIds", ids);
        ParseCloud.run("markChatRead", params);
        ThreadUtil.onMain(() -> {
          if (generation == mViewGeneration) refreshOpenChatBadges();
        });
      } catch (Exception ignored) {
        // Leave the unread badges until the next successful acknowledgement.
      }
    });
  }

  private void refreshOpenChatBadges()
  {
    if (getActivity() == null) return;
    refreshBadges(getActivity().getSupportFragmentManager());
  }

  private void refreshBadges(FragmentManager manager)
  {
    for (Fragment fragment : manager.getFragments()) {
      if (fragment instanceof TabChatFragment) ((TabChatFragment) fragment).refreshUnread();
      if (fragment.isAdded()) refreshBadges(fragment.getChildFragmentManager());
    }
  }

  @CallSuper
  public void loadData3()
  {
    mMessages.run();
  }

  @Override public void onDestroyView() {
    ++mViewGeneration;
    if (mQuery != null) { mLiveQueryService.unsubscribe(mQuery); mQuery = null; }
    mMsgView = null; mSendPlain = null; mSendImage = null; mConversationTitle = null;
    super.onDestroyView();
  }

  public void onSendClicked(View view)
  {
    if (mChatRoom == null || mSendPlain == null || !mSendPlain.isEnabled()) {
      showToast("Open an authorized conversation first."); return;
    }
    if (mMessages.getItemCount() == 0) {
      hideSoftKeyboard();
    }
    if (view == mSendPlain) {
      String text = mEditText.getText().toString();
      mEditText.setText("");
      if (Util.isNoE(text)) {
        Cell411.req().showToast("Enter text, select image, or select loc");
        return;
      }
      
      ThreadUtil.onExec(new MessageSender(text));
    } else if (view == mSendLocation) {
      ParseGeoPoint location = LocationUtil.getGeoPoint(mLocation);
      if (location == null) {
        showToast("Location not available.  Please try again");
        return;
      }
      
      ThreadUtil.onExec(new MessageSender(location));
    } else if (view == mSendImage) {
      String baseName =
        "chat_" + mChatRoom.getObjectId() + "_" + Util.sortableDate();
      PicPrefs prefs = new PicPrefs(baseName, "image/jpeg");
      try {
        mImagePickerLauncher.launch(prefs);
      } catch (Exception e) {
        e.printStackTrace();
        showToast("Failed to start picture picker");
      }
    }
  }

  private void handleBitmapMessage(ChatItem item)
  {
    XLog.i(TAG, "handleBitmapMessage");
    XChatMsg msg = item.mMsg;
    msg.fetchIfNeeded();
    ParseFile image = msg.getParseFile("image");
    if (image == null) {
      return;
    }
    item.mBitmap = getBitmap(image);
    BaseApp.req();
    ThreadUtil.onMain(mMessages::notifyDataSetChanged, (long) 0);
  }

  public Bitmap getBitmap(ParseFile image)
  {
    byte[] bytes = image.getData();
    return ImageUtils.getBitmap(bytes);
  }

  public Bitmap getBitmap(byte[] image)
  {
    return BitmapFactory.decodeByteArray(image, 0, image.length);
  }

  static class ChatItem
  {
    final ChatViewType mViewType;
    final Date mDate;
    final XChatMsg mMsg;
    public Bitmap mBitmap;

    ChatItem(XChatMsg msg)
    {
      mDate = msg.getCreatedAt();
      mMsg = msg;
      boolean hasImage = msg.has("image") && msg.getImage() != null;
      boolean hasLocation = msg.has("location") && msg.getLocation() != null;
      boolean iSent = XUser.reqCurrentUser().hasSameId(msg.getOwner());
      switch ((iSent ? 0x100 : 0x000) + (hasImage ? 0x001 : 0x000) +
        (hasLocation ? 0x010 : 0x000)) {

        case 0x000:
          mViewType = VIEW_TYPE_RECEIVED;
          break;
        case 0x001:
          mViewType = VIEW_TYPE_RECEIVED_IMAGE;
          break;
        case 0x010:
        case 0x011:
          mViewType = VIEW_TYPE_RECEIVED_LOCATION;
          break;

        case 0x100:
          mViewType = VIEW_TYPE_SENT;
          break;
        case 0x101:
          mViewType = VIEW_TYPE_SENT_IMAGE;
          break;

        case 0x110:
        case 0x111:
          mViewType = VIEW_TYPE_SENT_LOCATION;
          break;

        default:
          throw new RuntimeException("Unexpected combo");
      }
    }
  }

  public static class ViewHolder
    extends RecyclerView.ViewHolder
  {
    // each data item is just a string in this case
    final TextView txtName;
    final TextView txtMsg;
    final TextView txtDate;
    final ImageView img;
    private final TextView txtTime;

    public ViewHolder(View view)
    {
      super(view);
      img = view.findViewById(R.id.image);
      txtDate = view.findViewById(R.id.txt_date);
      txtMsg = view.findViewById(R.id.text);
      txtName = view.findViewById(R.id.name);
      txtTime = view.findViewById(R.id.txt_msg_time);
    }
  }

  class LocationChanged
    implements ValueObserver<Location>
  {
    @Override
    public void onChange(@Nullable Location newValue,
                         @Nullable Location oldValue)
    {
      System.out.println("New location: " + newValue);
      mLocation = newValue;
    }
  }

  class Callback
    implements ActivityResultCallback<Integer>
  {
    private Integer mResult;

    @Override
    public void onActivityResult(Integer result)
    {
      if (result == null) return;
      mResult = result;
      PicPrefs prefs = ImagePickerContract.claimPicPref(mResult);
      if (prefs == null || prefs.mBitmap == null) {
        Cell411.req().showToast("That picture could not be saved.");
        return;
      }
      ThreadUtil.onExec(new MessageSender(ImageUtils.limitEdge(prefs.mBitmap, 1280)));
    }

  }

  class ObjectEventsHandler
    implements ObjectEventsCallback<XChatMsg>
  {
    @Override
    public void onEvents(final ObjectEvent<XChatMsg> event)
    {
      XChatMsg msg = event.getObject();
      switch (event.getEventId()) {
        case ENTER:
        case CREATE:
          mList.add(msg);
          break;

        case LEAVE:
        case DELETE:
          mList.remove(msg);
          break;

        case UPDATE: {
          boolean placed = false;
          for (int i = 0; i < mList.size(); i++) {
            if (mList.get(i).hasSameId(msg)) {
              mList.set(i, msg);
              placed = true;
              break;
            }
          }
          if (!placed) {
            mList.add(msg);
          }
          break;
        }
      }
      BaseApp.req();
      ThreadUtil.onMain(() -> {
        mMessages.run();
        acknowledgeVisible(mViewGeneration);
      });
    }
  }

  public class ChatListAdapter
    extends RecyclerView.Adapter<ViewHolder>
    implements Runnable
  {
    public final ArrayList<ChatItem> mItems = new ArrayList<>();

    public ChatListAdapter()
    {
    }

    // Create new views (invoked by the layout manager)
    @Nonnull
    @Override
    public ViewHolder onCreateViewHolder(@Nonnull ViewGroup parent,
                                         int iViewType)
    {
      ChatViewType viewType = ChatViewType.valueOf(iViewType);
      switch (viewType) {
        case VIEW_TYPE_DATE:
        case VIEW_TYPE_RECEIVED:
        case VIEW_TYPE_SENT:
        case VIEW_TYPE_RECEIVED_IMAGE:
        case VIEW_TYPE_SENT_IMAGE:
        case VIEW_TYPE_RECEIVED_LOCATION:
        case VIEW_TYPE_SENT_LOCATION:
          break;
        default:
          throw new RuntimeException("Unexpected view type: " + viewType);
      }
      LayoutInflater inflater = LayoutInflater.from(parent.getContext());
      View view = inflater.inflate(viewType.getLayout(), parent, false);

      return new ViewHolder(view);
    }

    // Replace the contents of a view (invoked by the layout manager)
    @Override
    public void onBindViewHolder(@Nonnull final ViewHolder vh,
                                 final int position)
    {
      final ChatItem item = mItems.get(position);
      if (item == null) {
        return;
      }
      final XChatMsg msg = item.mMsg;
      Bitmap bitmap = item.mBitmap;
      final XUser owner = msg.getOwner();
      final String name = (owner == null ? null : owner.getName());
      final Date date = (msg.getCreatedAt());
      final String text = (msg.getText());
      final ParseFile imageFile = (msg.getImage());
      final boolean iSent = (Parse.getCurrentUser().hasSameId(owner));
      if (vh.txtName != null) {
        if (!iSent && name != null) {
          vh.txtName.setText(name);
          vh.txtName.setVisibility(View.VISIBLE);
        } else {
          vh.txtName.setVisibility(View.GONE);
        }
      }
      if (vh.txtDate != null) {
        if (date != null) {
          vh.txtDate.setText(Util.formatDate(date, true));
          vh.txtDate.setVisibility(View.VISIBLE);
        } else {
          vh.txtDate.setVisibility(View.GONE);
        }
      }
      if (vh.txtTime != null) {
        if (date != null) {
          vh.txtTime.setText(Util.formatTime(date));
          vh.txtTime.setVisibility(View.VISIBLE);
        } else {
          vh.txtTime.setVisibility(View.GONE);
        }
      }
      if (vh.txtMsg != null) {
        if (text != null) {
          vh.txtMsg.setText(text);
          vh.txtMsg.setVisibility(View.VISIBLE);
        } else {
          vh.txtMsg.setVisibility(View.GONE);
        }
      }
      if (vh.img != null) {
        if (bitmap != null) {
          vh.img.setImageBitmap(bitmap);
        } else if (imageFile != null) {
          if (imageFile.isDataAvailable()) {
            byte[] bytes = imageFile.getData();
            item.mBitmap =
              BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            vh.img.setImageBitmap(item.mBitmap);
          } else {
            ThreadUtil.onExec(() -> ChatFragment.this.handleBitmapMessage(item));
          }
        } else if (vh.txtMsg != null) {
          vh.img.setVisibility(View.GONE);
          String oldText = "";
          if (vh.txtMsg.getVisibility() != View.GONE) {
            oldText = vh.txtMsg.getText().toString() + "\n\n";
          }
          oldText = oldText + "Image expired";
          vh.txtMsg.setVisibility(View.VISIBLE);
          vh.txtMsg.setText(oldText);
        }
      }

    }

    @Override
    public int getItemViewType(int position)
    {
      return mItems.get(position).mViewType.ordinal();
    }

    // Return the size of your data set (invoked by the layout manager)
    @Override
    public int getItemCount()
    {
      return mItems.size();
    }

    @SuppressLint("NotifyDataSetChanged")
    public void run()
    {
      if (!ThreadUtil.isMainThread()) { ThreadUtil.onMain(this); return; }
      if (getView() == null || mMsgView == null) return;
      mItems.clear();
      mItems.addAll(Util.transform(mList, ChatItem::new));
      notifyDataSetChanged();
      if (mItems.size() == 0) {
        mMsgView.setVisibility(View.INVISIBLE);
        if (mEmptyMarker != null)
          mEmptyMarker.setVisibility(View.VISIBLE);
      } else {
        mMsgView.setVisibility(View.VISIBLE);
        if (mEmptyMarker != null)
          mEmptyMarker.setVisibility(View.GONE);
        mMsgView.scrollToPosition(mMessages.getItemCount() - 1);
      }
    }

    public void add(XChatMsg xChatMsg)
    {
      mItems.add(new ChatItem(xChatMsg));
      BaseApp.req();
      ThreadUtil.onMain(this::notifyDataSetChanged, (long) 0);
    }

    public void update(XChatMsg msg)
    {
      for (int i = 0; i < mItems.size(); i++) {
        if (!mItems.get(i).mMsg.hasSameId(msg)) {
          continue;
        }
        mItems.remove(i);
        i--;
        BaseApp.req();
        ThreadUtil.onMain(this::notifyDataSetChanged, (long) 0);
      }

    }
  }

  class MessageSender
    implements Runnable
  {
    final String mMessage;
    final Bitmap mImage;
    final ParseGeoPoint mLocation;
    final XChatRoom mDestination;

    MessageSender(String message)
    {
      this(message, null, null);
    }

    MessageSender(String message, Bitmap image, ParseGeoPoint location)
    {
      mLocation = location;
      mDestination = mChatRoom;
      mImage = image;
      mMessage = message;
    }

    MessageSender(Bitmap image)
    {
      this(null, image, null);
    }

    MessageSender(ParseGeoPoint location)
    {
      this(null, null, location);
    }

    @Override
    public void run()
    {
      XChatMsg msg = new XChatMsg();
      XUser currentUser = XUser.reqCurrentUser();
      msg.setOwner(currentUser);
      if (mDestination == null) return;
      msg.setChatRoom(mDestination);
      if (mLocation != null) {
        msg.setLocation(mLocation);
      } else if (mImage != null) {
        try {
          String fileName =
            "chat_" + mDestination.getObjectId() + "_" + mMessages.getItemCount();
          ParseFile parseFile = ImageUtils.createParseFile(fileName, mImage);
          msg.setImage(parseFile);
          msg.save();
          return;
        } catch (Throwable throwable) {
          ThreadUtil.onMain(() -> Cell411.req().showToast("That picture could not be saved."));
          return;
        }
      } else if (mMessage != null) {
        msg.setText(mMessage);
      } else {
        throw new RuntimeException("WHere is my payload?");
      }
      msg.save();
    }
  }
}
