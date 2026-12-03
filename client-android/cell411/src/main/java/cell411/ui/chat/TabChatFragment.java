package cell411.ui.chat;

import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.TextView;
import java.util.Collections;
import java.util.Map;

import androidx.annotation.CallSuper;
import androidx.fragment.app.FragmentActivity;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.safearx.cell411.R;

import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.enums.EntityType;
import cell411.logic.ChatRoomWatcher;
import cell411.logic.LQListener;
import cell411.logic.LiveQueryService;
import cell411.logic.MyObservable;
import cell411.logic.MyObserver;
import cell411.model.XChatRoom;
import cell411.model.XEntity;
import cell411.ui.base.BaseApp;
import cell411.ui.base.FragmentFactory;
import cell411.ui.base.ModelBaseFragment;
import cell411.utils.concurrent.ThreadUtil;
import cell411.utils.Util;

public class TabChatFragment
  extends ModelBaseFragment
{
  private final ChatRoomListAdapter mAdapter = new ChatRoomListAdapter();
  FragmentFactory mNewChatFactory =
    FragmentFactory.fromClass(NewChatFragment.class);

  HashSet<String> mRemoved = new HashSet<>();
  private Map<String, Integer> mUnread = Collections.emptyMap();
  private int mUnreadGeneration;
  private View mDispEmpty;
  private RecyclerView mRecycler;
  private Button mButton;

  public TabChatFragment()
  {
    super(R.layout.fragment_chat_rooms);
  }

  ChatRoomWatcher getChatRoomWatcher()
  {
    return getLiveQueryService().getChatRoomWatcher();
  }

  LiveQueryService getLiveQueryService()
  {
    return LiveQueryService.req();
  }

  @Override
  public void onViewCreated(@Nonnull View view,
                            @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);

    mDispEmpty = findViewById(R.id.disp_empty, true);

    mRecycler = findViewById(R.id.recycler, true);
    mRecycler.setHasFixedSize(true);
    mRecycler.setLayoutManager(new LinearLayoutManager(requireActivity()));
    mRecycler.setAdapter(mAdapter);
    getChatRoomWatcher().getRooms().addObserver(mAdapter);
    refreshUnread();
  }

  @Override
  public void onResume()
  {
    super.onResume();
    refreshUnread();
  }

  private void refreshUnread()
  {
    final int generation = ++mUnreadGeneration;
    ThreadUtil.onExec(() -> {
      try {
        ChatUnreadState state = ChatUnreadState.fetch();
        ThreadUtil.onMain(() -> applyUnread(generation, state));
      } catch (Exception ignored) {
        ThreadUtil.onMain(() -> {
          if (!isAdded() || generation != mUnreadGeneration) return;
          TextView tab = getActivity() == null ? null
            : getActivity().findViewById(R.id.txt_tab_chat_unread);
          if (tab != null && tab.getVisibility() != View.VISIBLE) {
            tab.setVisibility(View.VISIBLE);
            tab.setText("!");
          }
        });
      }
    });
  }

  private void applyUnread(int generation, ChatUnreadState state)
  {
    if (!isAdded() || generation != mUnreadGeneration || getActivity() == null) return;
    mUnread = state.rooms;
    mAdapter.notifyDataSetChanged();
    TextView tab = getActivity().findViewById(R.id.txt_tab_chat_unread);
    if (tab == null) return;
    if (state.total <= 0) {
      tab.setVisibility(View.GONE);
      tab.setText("");
    } else {
      tab.setVisibility(View.VISIBLE);
      tab.setText(state.total > 99 ? "99+" : String.valueOf(state.total));
    }
    tab.setContentDescription(state.total + " unread");

    mButton = findViewById(R.id.fab_new_chat, true);
    mButton.setOnClickListener(this::onNewChatClick);

    mRecycler.setVisibility(View.GONE);
    mAdapter.change();
  }

  public void onNewChatClick(View view)
  {
    if (view == mButton) {
      push(mNewChatFactory);
    }
  }

  @CallSuper
  public void loadData3()
  {
    LiveQueryService lqs = LiveQueryService.opt();
    if (lqs == null) {
      return;
    }

    mAdapter.change();
  }

  public static class ChatRoomViewHolder
    extends RecyclerView.ViewHolder
  {
    // each data item is just a string in this case
    private final TextView txtChatRoomName;
    private final TextView txtTime;
    private final TextView txtUnread;

    public ChatRoomViewHolder(View view)
    {
      super(view);
      txtChatRoomName = view.findViewById(R.id.txt_chat_room_name);
      txtTime = view.findViewById(R.id.txt_time);
      txtUnread = view.findViewById(R.id.txt_room_unread);
    }
  }

  public class ChatRoomListAdapter
    extends RecyclerView.Adapter<ChatRoomViewHolder>
    implements LQListener<XChatRoom>, MyObserver
  {

    private static final int VIEW_TYPE_PUBLIC_CELL = 0;
    private static final int VIEW_TYPE_ALERT = 1;
    private static final int VIEW_TYPE_PRIVATE_CELL = 2;
    ArrayList<XChatRoom> mItems = new ArrayList<>();
    FragmentFactory mFragmentFactory =
      FragmentFactory.fromClass(ChatFragment.class);

    public ChatRoomListAdapter()
    {
    }

    @Override
    @Nonnull
    public TabChatFragment.ChatRoomViewHolder onCreateViewHolder(
      ViewGroup parent, int viewType)
    {
      LayoutInflater inflater = LayoutInflater.from(parent.getContext());
      View v = inflater.inflate(R.layout.cell_chat_room, parent, false);
      TabChatFragment.ChatRoomViewHolder vh = new ChatRoomViewHolder(v);
      v.setOnClickListener(this::onChatRoomClick);
      v.setOnLongClickListener(this::onChatRoomLongClick);
      return vh;
    }

    public void onChatRoomClick(View v)
    {
      int position = mRecycler.getChildAdapterPosition(v);
      if (position < 0 || position >= mItems.size()) {
        showToast("That chat could not be opened.");
        return;
      }
      XChatRoom room = mItems.get(position);
      // The row already has the room. Opening through the entity failed
      // when that alert or cell was not in memory, and the activity path
      // called itself instead of showing the conversation.
      mFragmentFactory.setObjectId(room.getObjectId());
      push(mFragmentFactory);
    }

    public boolean onChatRoomLongClick(View v)
    {
      int position = mRecycler.getChildAdapterPosition(v);
      // Delete this friend
      showDeleteChatRoomDialog(position);
      return false;
    }

    private void showDeleteChatRoomDialog(final int position)
    {
      BaseApp.req();
      assert ThreadUtil.isMainThread();

      final FragmentActivity activity = getActivity();
      assert activity != null;
      AlertDialog.Builder alert = new AlertDialog.Builder(activity);
      alert.setMessage(R.string.dialog_msg_delete_chat);
      alert.setNegativeButton(R.string.dialog_btn_cancel,
        Util.nullClickListener());
      alert.setPositiveButton(R.string.dialog_btn_yes, (dialogInterface, i) ->
      {
        XChatRoom item = mAdapter.mItems.remove(position);
        mRemoved.add(item.getObjectId());
      });
      AlertDialog dialog = alert.create();
      dialog.show();
    }

    @Override
    public void onBindViewHolder(
      @Nonnull TabChatFragment.ChatRoomViewHolder chatRoomViewHolder,
      int position)
    {
      final XChatRoom chatRoom = mItems.get(position);
      final Date lastDate = chatRoom.getUpdatedAt();
      chatRoomViewHolder.txtTime.setText(Util.formatTime(lastDate));
      String entityName = chatRoom.getDisplayName();
      if (entityName == null || entityName.isEmpty())
        entityName = "Chat";
      chatRoomViewHolder.txtChatRoomName.setText(entityName);
      int unread = 0;
      Integer count = mUnread.get(chatRoom.getObjectId());
      if (count != null && count > 0) unread = count;
      if (chatRoomViewHolder.txtUnread != null) {
        if (unread <= 0) {
          chatRoomViewHolder.txtUnread.setVisibility(View.GONE);
          chatRoomViewHolder.itemView.setContentDescription(entityName);
        } else {
          chatRoomViewHolder.txtUnread.setVisibility(View.VISIBLE);
          chatRoomViewHolder.txtUnread.setText(unread > 99 ? "99+" : String.valueOf(unread));
          chatRoomViewHolder.itemView.setContentDescription(entityName + ", " + unread + " unread");
        }
      }
    }

    @Override
    public int getItemViewType(int position)
    {
      super.getItemViewType(position);
      XChatRoom xChatRoom = mItems.get(position);
      XEntity entity = xChatRoom.getEntity();
      if (entity == null)
        return VIEW_TYPE_PRIVATE_CELL;
      EntityType type = entity.getType();
      if (type == EntityType.PUBLIC_CELL) {
        return VIEW_TYPE_PUBLIC_CELL;
      } else if (type == EntityType.PRIVATE_CELL) {
        return VIEW_TYPE_PRIVATE_CELL;
      } else if (type == EntityType.ALERT) {
        return VIEW_TYPE_ALERT;
      } else {
        throw new RuntimeException("Unexpected ItemViewType");
      }
    }

    // Return the size of your data set (invoked by the layout manager)
    @Override
    public int getItemCount()
    {
      return mItems.size();
    }

    @SuppressLint("NotifyDataSetChanged")
    public void update(MyObservable observed, Object arg)
    {
      change();
    }

    public void change()
    {
      mItems.clear();
      for (XChatRoom room : getChatRoomWatcher().getValues()) {
        if (room != null) {
          mItems.add(room);
        }
      }
      ThreadUtil.onMain(() ->
        {
          if (mRecycler == null) {
            return;
          }
          notifyDataSetChanged();
          mRecycler.setVisibility(View.VISIBLE);
          if (mItems.isEmpty()) {
            mDispEmpty.setVisibility(View.VISIBLE);
          } else {
            mDispEmpty.setVisibility(View.GONE);
          }
        });
    }
  }
}

