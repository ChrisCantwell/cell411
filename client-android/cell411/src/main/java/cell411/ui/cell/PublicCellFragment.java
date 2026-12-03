package cell411.ui.cell;

import static cell411.utils.ViewType.vtNull;
import static cell411.utils.ViewType.vtRequest;
import static cell411.utils.ViewType.vtString;

import android.annotation.SuppressLint;
import android.os.Bundle;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.TextView;

import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.google.android.material.floatingactionbutton.FloatingActionButton;
import com.safearx.cell411.Cell411;
import com.safearx.cell411.R;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import com.parse.ParseException;
import com.parse.Parse;
import com.parse.ParseQuery;

import cell411.enums.CellStatus;
import cell411.imgstore.ImageStore;
import cell411.logic.LQListener;
import cell411.logic.LiveQueryService;
import cell411.logic.MyObservable;
import cell411.logic.MyObserver;
import cell411.logic.RequestWatcher;
import cell411.logic.Watcher;
import cell411.logic.rel.Rel;
import cell411.model.XBaseCell;
import cell411.model.XPublicCell;
import cell411.model.XRequest;
import cell411.model.XUser;
import cell411.model.util.XItem;
import cell411.ui.base.BaseActivity;
import cell411.ui.base.BaseApp;
import cell411.ui.base.BaseFragment;
import cell411.ui.base.Reloadable;
import cell411.ui.base.FragmentFactory;
import cell411.ui.base.FragmentFactory.TypedFactory;
import cell411.ui.base.RequestActionHelper;
import cell411.ui.friend.ItemCompare;
import cell411.ui.profile.UserFragment;
import cell411.utils.concurrent.ThreadUtil;
import cell411.utils.ViewType;
import cell411.utils.reflect.XTAG;
import cell411.utils.collect.Collect;
import cell411.utils.reflect.Reflect;

/**
 * Created by Sachin on 18-04-2016.
 */
public class PublicCellFragment
  extends BaseFragment
  implements Reloadable
{
  public static final XTAG TAG = new XTAG();
  final TypedFactory<PublicCellMembersFragment> mMembersFactory =
    FragmentFactory.fromClass(PublicCellMembersFragment.class);

  final TypedFactory<PublicCellCreateOrEditFragment> mEditorFactory =
    FragmentFactory.fromClass(PublicCellCreateOrEditFragment.class);
  // Cell join requests are handled here (moved from Friends > Requests).
  final FragmentFactory mUserFactory =
    FragmentFactory.fromClass(UserFragment.class);
  private static final ItemCompare reqComp = new ItemCompare();
  private final RequestActionHelper mRequestActions =
    new RequestActionHelper(this);
  final WatcherListener mWatcherListener = new WatcherListener();
  final private CellListAdapter mAdapter = new CellListAdapter();
  private Watcher<XPublicCell> mPublicCellWatcher;
  private FloatingActionButton mFabCreate;
  private RecyclerView mRecyclerView;
  private LiveQueryService mService;
  private Rel mReqOwned;
  private Rel mReqReceived;
  private List<XPublicCell> mLoadedCells;
  private String mLoadError;
  // Cell join requests changed under us: re-render the sections on main.
  private final MyObserver mRequestObserver =
    (observable, arg) -> ThreadUtil.onMain(() -> {
      if (mReqOwned != null || mReqReceived != null) {
        mAdapter.rebuildItems();
      }
    });

  public PublicCellFragment()
  {
    super(R.layout.fragment_public_cells);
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
    mRecyclerView = view.findViewById(R.id.rv_public_cells);
    mRecyclerView.setHasFixedSize(false);
    mRecyclerView.setAdapter(mAdapter);
    mRecyclerView.setLayoutManager(new LinearLayoutManager(getActivity()));

    mFabCreate = view.findViewById(R.id.fab);
    mFabCreate.setOnClickListener(this::onCreateClicked);
    TextView refresh = view.findViewById(R.id.btn_refresh_public_cells);
    refresh.setOnClickListener(clicked -> ThreadUtil.onExec(this::loadCells));
    // Track cell join requests so they can render as sections above the
    // owned/joined lists; observer is dropped again in onDestroyView.
    RequestWatcher watcher = LiveQueryService.req().getRequestWatcher();
    mReqOwned = watcher.getOwned();
    mReqReceived = watcher.getReceived();
    mReqOwned.addObserver(mRequestObserver);
    mReqReceived.addObserver(mRequestObserver);
  }

  @Override
  public void onDestroyView()
  {
    if (mReqOwned != null) {
      mReqOwned.deleteObserver(mRequestObserver);
      mReqOwned = null;
    }
    if (mReqReceived != null) {
      mReqReceived.deleteObserver(mRequestObserver);
      mReqReceived = null;
    }
    mRequestActions.release();
    super.onDestroyView();
  }

  private void onCreateClicked(final View view)
  {
    assert view == mFabCreate;
    // A newly saved cell is not in the in-memory object cache, so handing
    // the editor its id makes load fail. Open a blank cell and save there.
    // Discard() matters: the factory caches its fragment, and reusing that
    // instance reopened the previously saved cell as a prefilled "new" draft
    // (a second save would then overwrite it).
    mEditorFactory.setObjectId(null);
    mEditorFactory.discard();
    push(mEditorFactory);
  }

  @Override
  public void onResume()
  {
    super.onResume();
    ThreadUtil.onExec(this::loadCells);
  }

  /** Container reveal: pushed screens hide the tab host, never this child. */
  @Override
  public void reload()
  {
    ThreadUtil.onExec(this::loadCells);
  }

  private void loadCells()
  {
    try {
      XUser user = XUser.reqCurrentUser();
      ParseQuery<XPublicCell> ownedQuery = XPublicCell.q();
      ownedQuery.whereEqualTo("owner", user);
      ownedQuery.orderByDescending("createdAt");
      ownedQuery.setLimit(50);
      ownedQuery.include("owner");
      List<XPublicCell> cells = new ArrayList<>(ownedQuery.find());
      for (XPublicCell cell : cells) {
        cell.setStatus(CellStatus.OWNER);
      }
      try {
        ParseQuery<XPublicCell> joinedQuery = XPublicCell.q();
        joinedQuery.whereEqualTo("members", user);
        joinedQuery.setLimit(50);
        joinedQuery.include("owner");
        for (XPublicCell cell : joinedQuery.find()) {
          boolean alreadyOwned = false;
          for (XPublicCell owned : cells) {
            if (owned.getObjectId().equals(cell.getObjectId())) {
              alreadyOwned = true;
              break;
            }
          }
          if (alreadyOwned) {
            continue;
          }
          cell.setStatus(CellStatus.JOINED);
          cells.add(cell);
        }
      } catch (Exception ignored) {
        // Owned cells still show when the membership query is rejected.
      }
      ThreadUtil.onMain(() -> {
        mAdapter.showCells(cells, null);
      });
    } catch (Exception e) {
      String message = e instanceof ParseException ? e.getMessage() : e.toString();
      ThreadUtil.onMain(() -> mAdapter.showCells(null, "Could not load cells: " + message));
    }
  }

  @Override
  public void onPause()
  {
    super.onPause();
  }

  public void loadData3()
  {
    mAdapter.update();
  }

  public static class ViewHolder
    extends RecyclerView.ViewHolder
  {
    final View mView;
    final ViewType mViewType;
    final TextView mTextView;
    final TextView txtBtnAction;
    final ImageView imgVerified;
    final ImageView imgCell;
    final ImageView imgChat;
    final ImageView imgAvatar;
    final TextView btnRespond;
    final TextView txtDistance;

    public ViewHolder(View view, ViewType viewType)
    {
      super(view);
      mView = view;
      mViewType = viewType;
      if (viewType == ViewType.vtPublicCell) {
        mTextView = view.findViewById(R.id.txt_cell_name);
        txtBtnAction = view.findViewById(R.id.txt_btn_action);
        imgChat = view.findViewById(R.id.img_chat);
        imgVerified = view.findViewById(R.id.img_verified);
        imgCell = view.findViewById(R.id.img_cell);
        txtDistance = view.findViewById(R.id.txt_distance);
        imgAvatar = null;
        btnRespond = null;
      } else if (viewType == ViewType.vtRequest) {
        mTextView = view.findViewById(R.id.name);
        imgAvatar = view.findViewById(R.id.avatar);
        btnRespond = view.findViewById(R.id.b_respond);
        txtBtnAction = null;
        imgChat = null;
        imgVerified = null;
        imgCell = null;
        txtDistance = null;
      } else if (viewType == vtNull) {
        mTextView = view.findViewById(R.id.name);
        txtBtnAction = null;
        imgChat = null;
        imgVerified = null;
        imgAvatar = null;
        btnRespond = null;
        imgCell = null;
        txtDistance = null;
      } else if (viewType == vtString) {
        mTextView = view.findViewById(R.id.name);
        mTextView.setVisibility(View.VISIBLE);
        mTextView.setBackgroundColor(0xff000000);
        mTextView.setTextColor(0xffffffff);
        mTextView.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        mTextView.setGravity(Gravity.CENTER);
        imgChat = null;
        imgVerified = null;
        txtBtnAction = null;
        imgAvatar = null;
        btnRespond = null;
        imgCell = null;
        txtDistance = null;
      } else {
        throw new RuntimeException("oops!");
      }
    }

    public ViewType getViewType()
    {
      return mViewType;
    }
  }

  class WatcherListener
    implements Runnable,
               LQListener<XPublicCell>
  {
    @Override
    public void change()
    {
      if (ThreadUtil.isMainThread()) {
        run();
      } else {
        ThreadUtil.onMain(this);
      }
    }

    @Override
    public void run()
    {
      mAdapter.update();
    }

  }

  public class CellListAdapter
    extends RecyclerView.Adapter<ViewHolder>
  {
    final List<XItem> mItems = new ArrayList<>();
    final XItem mOwnedTitle = new XItem("owned", "Owned Cells");
    final XItem mJoinedTitle = new XItem("joined", "Joined Cells");

    @Override
    @Nonnull
    public ViewHolder onCreateViewHolder(@Nonnull ViewGroup parent,
                                         int intViewType)
    {
      ViewType viewType = ViewType.valueOf(intViewType);
      View v = null;
      if (viewType == ViewType.vtString) {
        v = LayoutInflater.from(parent.getContext())
          .inflate(R.layout.cell_public_cell_title, parent, false);
      } else if (viewType == ViewType.vtPublicCell) {
        v = LayoutInflater.from(parent.getContext())
          .inflate(R.layout.cell_public_cell, parent, false);
      } else if (viewType == ViewType.vtRequest) {
        v = LayoutInflater.from(parent.getContext())
          .inflate(R.layout.cell_friend_request, parent, false);
      } else if (viewType == vtNull) {
        v = LayoutInflater.from(parent.getContext())
          .inflate(R.layout.cell_footer, parent, false);
      }
      return new ViewHolder(v, viewType);
    }

    @Override
    public void onBindViewHolder(@Nonnull final ViewHolder viewHolder,
                                 final int position)
    {
      final XItem item = getItem(position);
      ViewType viewType = item.getViewType();
      if (viewType != viewHolder.mViewType) {
        throw new Error(
          "Mismatched viewtypes: " + viewHolder.mViewType + " and " + viewType);
      }
      switch (viewType) {
        case vtPublicCell: {
          final XPublicCell cell = item.getPublicCell();
          if (viewHolder.mTextView != null) {
            viewHolder.mTextView.setText(cell.getName());
          }
          if (viewHolder.txtDistance != null) {
            viewHolder.txtDistance.setText(CellLabels.coverageLabel(cell,
              com.safearx.cell411.Cell411.req().getCurrentLocation()));
          }
          if (viewHolder.imgCell != null) {
            // The cell's own profile photo when it has one; cells that have
            // never set one keep the owner's avatar (same as request rows).
            if (cell.hasProfileImage()) {
              ImageStore.req().setupImage(cell, viewHolder.imgCell);
            } else {
              final XUser cellOwner = cell.getOwner();
              if (cellOwner != null && cellOwner.hasProfileImage()) {
                ImageStore.req().setupImage(cellOwner, viewHolder.imgCell);
              } else {
                viewHolder.imgCell.setOnClickListener(null);
                viewHolder.imgCell.setImageResource(R.drawable.ic_placeholder_cell);
              }
            }
          }
          if (viewHolder.txtBtnAction != null) {
            viewHolder.txtBtnAction.setVisibility(View.VISIBLE);
            viewHolder.txtBtnAction.setBackgroundResource(
              R.drawable.bg_cell_leave);
            viewHolder.txtBtnAction.setTextColor(getColor(R.color.red));
          }
          switch (cell.getStatus()) {
            case OWNER:
              if (viewHolder.txtBtnAction != null) {
                viewHolder.txtBtnAction.setText(R.string.delete);
                viewHolder.txtBtnAction.setOnClickListener(
                  view -> CellDialogs.showDeleteCellDialog(getActivity(), cell,
                    success ->
                    {
                      if (success) {
                        showToast("Cell deleted.");
                        ThreadUtil.onExec(PublicCellFragment.this::loadCells);
                      } else {
                        showAlertDialog("Cell not deleted", "The server rejected the delete.");
                      }
                    }));
              }
              break;
            case JOINED:
              if (viewHolder.txtBtnAction != null) {
                viewHolder.txtBtnAction.setText(R.string.leave);
                viewHolder.txtBtnAction.setOnClickListener(
                  view -> CellDialogs.showLeaveCellDialog(getActivity(), cell,
                    success ->
                    {
                      if (success) {
                        showToast("Cell deleted.");
                      } else {
                        showAlertDialog("alert", "Failed to delete cell");
                      }
                    }));
              }
              break;
            default:
              if (viewHolder.txtBtnAction != null) {
                viewHolder.txtBtnAction.setText("?");
                viewHolder.txtBtnAction.setOnClickListener(null);
              }
              break;
            case NOT_JOINED:
              if (viewHolder.txtBtnAction != null) {
                viewHolder.txtBtnAction.setText(R.string.join);
                viewHolder.txtBtnAction.setOnClickListener(
                  view -> CellDialogs.joinCell(cell, ex ->
                  {
                    if (ex == null) {
                      showToast(
                        "A request has been sent to the owner of cell " +
                          cell.getName());
                    } else {
                      showAlertDialog("alert", "Cell join failed: " + ex);
                    }
                  }));
              }
              break;
          }
          assert viewHolder.imgVerified != null;
          assert viewHolder.imgChat != null;
          viewHolder.imgVerified.setVisibility(
            (cell.getVerificationStatus() == 1) ? View.VISIBLE :
              View.INVISIBLE);
          boolean canChat = cell.getStatus() == CellStatus.OWNER ||
            cell.getStatus() == CellStatus.JOINED;
          viewHolder.imgChat.setVisibility(canChat ? View.VISIBLE : View.GONE);
          viewHolder.imgChat.setOnClickListener(canChat ? view -> openChat(cell) : null);
          viewHolder.mView.setOnClickListener(v ->
          {
            int pos = mRecyclerView.getChildAdapterPosition(v);
            XItem it = getItem(pos);
            XPublicCell publicCell = it.getPublicCell();
            mMembersFactory.setObjectId(publicCell.getObjectId());
            push(mMembersFactory);
          });
          break;
        }
        case vtRequest: {
          final XRequest req = item.getRequest();
          final boolean ownedByMe = req.ownedByCurrent();
          final XUser other = ownedByMe ? req.getSentTo() : req.getOwner();
          viewHolder.btnRespond.setText(ownedByMe ? "Resend" : "Respond");
          final XPublicCell requestCell = req.getCell();
          String label = null;
          if (requestCell != null && requestCell.getName() != null) {
            label = requestCell.getName();
          } else if (other != null && other.getName() != null) {
            label = other.getName();
          }
          viewHolder.mTextView.setText(label == null ? "" : label);
          if (other != null) {
            ImageStore.req().setupImage(other, viewHolder.imgAvatar);
          } else {
            viewHolder.imgAvatar.setImageResource(R.drawable.ic_placeholder_user);
          }
          viewHolder.btnRespond.setOnClickListener(
            view -> mRequestActions.requestAction(req, ownedByMe));
          viewHolder.itemView.setOnClickListener(v ->
          {
            if (other != null) {
              mUserFactory.setObjectId(other.getObjectId());
              push(mUserFactory);
            }
          });
          break;
        }
        case vtString:
          if (viewHolder.mTextView != null) {
            viewHolder.mTextView.setText(item.getText());
          }
          break;
        case vtNull:
          if (viewHolder.mTextView != null) {
            viewHolder.mTextView.setVisibility(View.INVISIBLE);
          }
          break;
        default:
          throw new RuntimeException();
      }
    }

    @Override
    public int getItemViewType(int position)
    {
      return getItemViewType(getItem(position)).ordinal();
    }

    @Override
    public int getItemCount()
    {
      return mItems.size();
    }

    public ViewType getItemViewType(XItem item)
    {
      return item.getViewType();
    }

    public XItem getItem(int position)
    {
      return mItems.get(position);
    }

    public int getColor(int resId)
    {
      final BaseActivity activity = (BaseActivity) getActivity();
      assert activity != null;
      return activity.getColor(resId);
    }

    @SuppressLint("NotifyDataSetChanged")
    public void showCells(List<XPublicCell> cells, String error)
    {
      mLoadedCells = cells;
      mLoadError = error;
      rebuildItems();
    }

    /**
     * Rebuild the whole list: cell join request sections first (moved here
     * from Friends > Requests), then the owned/joined cell sections.
     * Always called on the main thread.
     */
    @SuppressLint("NotifyDataSetChanged")
    void rebuildItems()
    {
      mItems.clear();
      List<XItem> received = collectCellRequests(mReqReceived);
      List<XItem> sent = collectCellRequests(mReqOwned);
      if (!received.isEmpty()) {
        mItems.add(new XItem("",
          "Received Cell Reqs (" + received.size() + ")"));
        mItems.addAll(received);
      }
      if (!sent.isEmpty()) {
        mItems.add(new XItem("",
          "Sent Cell Reqs (" + sent.size() + ")"));
        mItems.addAll(sent);
      }
      if (mLoadError != null) {
        mItems.add(new XItem("", mLoadError));
      } else if (mLoadedCells == null || mLoadedCells.isEmpty()) {
        mItems.add(new XItem("", "No public cells saved on this account."));
      } else {
        List<XPublicCell> owned = new ArrayList<>();
        List<XPublicCell> joined = new ArrayList<>();
        for (XPublicCell cell : mLoadedCells) {
          if (cell.getName() == null) {
            continue;
          }
          if (cell.getStatus() == CellStatus.JOINED) {
            joined.add(cell);
          } else {
            owned.add(cell);
          }
        }
        owned.sort(XBaseCell::nameCompare);
        joined.sort(XBaseCell::nameCompare);
        if (!owned.isEmpty()) {
          mItems.add(mOwnedTitle);
          mItems.addAll(XItem.asList(owned));
        }
        if (!joined.isEmpty()) {
          mItems.add(mJoinedTitle);
          mItems.addAll(XItem.asList(joined));
        }
        if (mItems.isEmpty()) {
          mItems.add(new XItem("", "No public cells saved on this account."));
        }
      }
      notifyDataSetChanged();
    }

    /**
     * Cell-join requests out of one request relation, sorted like the
     * Requests page used to sort them.
     */
    private List<XItem> collectCellRequests(Rel rel)
    {
      List<XItem> items = new ArrayList<>();
      if (rel == null) {
        return items;
      }
      for (String id : rel.getRelatedIds()) {
        XRequest req = Parse.getObject(id);
        if (req == null || req.getCell() == null) {
          continue;
        }
        // Defense in depth: if the watcher missed a resolution event
        // (approval on another device while offline, etc.), the status
        // still tells us this is no longer pending.
        if (!req.isOpen()) {
          continue;
        }
        items.add(new XItem(req));
      }
      items.sort(reqComp);
      return items;
    }

    public void update()
    {
      if (mPublicCellWatcher == null) {
        return;
      }
      Collection<XPublicCell> items = mPublicCellWatcher.getValues();
      mItems.clear();
      if (items == null) {
        mItems.addAll(Collect.asList(new XItem("", "Loading Data ...")));
      } else {
        List<XPublicCell> owned = new ArrayList<>();
        List<XPublicCell> joined = new ArrayList<>();
        for (XPublicCell cell : items) {
          if (!cell.has("name")) {
            cell.put("name", cell.getDescription());
          }
          if (cell.ownedByCurrent()) {
            owned.add(cell);
          } else {
            joined.add(cell);
          }
        }
        owned.sort(XBaseCell::nameCompare);
        joined.sort(XBaseCell::nameCompare);
        mItems.add(mOwnedTitle);
        mItems.addAll(XItem.asList(owned));
        mItems.add(mJoinedTitle);
        mItems.addAll(XItem.asList(joined));

        BaseApp.req();
        ThreadUtil.onMain(this::notifyDataSetChanged, (long) 0);
      }
    }
  }

}
