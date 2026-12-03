package cell411.ui.base;

import android.app.Activity;
import android.content.Context;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;

import androidx.annotation.CallSuper;
import androidx.annotation.LayoutRes;
import androidx.annotation.MainThread;
import androidx.fragment.app.FragmentManager;
import androidx.fragment.app.FragmentTransaction;

import com.safearx.cell411.R;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.utils.concurrent.ThreadUtil;

public class XSelectFragment
  extends BaseFragment
{
  private final List<FragmentFactory> mFactories = new ArrayList<>();
  FragmentFactory mPanicFactory =
    FragmentFactory.fromClass(LayoutFragment.class);

  private View header;
  private LinearLayout mButtonsHeader;
  private final ArrayList<Button> mPageButtons = new ArrayList<>();
  private int mIndex = -1;

  public XSelectFragment(@LayoutRes int layout)
  {
    super(layout);
    setFactories(createFactories());
  }

  public XSelectFragment()
  {
    this(R.layout.fragment_selectx);
  }

  public List<FragmentFactory> createFactories()
  {
    return FragmentFactory.fromLayout(getTypes());
  }

  public List<Class<? extends BaseFragment>> getTypes()
  {
    return new ArrayList<>();
  }

  public int getHeaderVisibility()
  {
    return getFactories().size() < 2 ? View.GONE : View.VISIBLE;
  }

  /** One header button per page, labeled with the page it opens. */
  private void rebuildPageButtons()
  {
    if (!(header instanceof LinearLayout)) {
      Log.i("Cell411Nav", getClass().getSimpleName() + " no header view=" + header);
      return;
    }
    // A recreated view gets a fresh header; buttons bound to the old one are stale.
    if (mButtonsHeader != header) {
      if (mButtonsHeader != null) {
        for (Button button : mPageButtons) {
          mButtonsHeader.removeView(button);
        }
      }
      mPageButtons.clear();
      mButtonsHeader = (LinearLayout) header;
    }
    if (mPageButtons.size() == getFactories().size()) {
      updatePageButtons();
      Log.i("Cell411Nav", getClass().getSimpleName() + " reuse " + mPageButtons.size()
        + " factories=" + getFactories().size() + " index=" + getIndex());
      return;
    }
    LinearLayout group = (LinearLayout) header;
    for (Button button : mPageButtons) {
      group.removeView(button);
    }
    mPageButtons.clear();
    for (int i = 0; i < getFactories().size(); i++) {
      final int index = i;
      Button button = new Button(requireContext());
      button.setText(getFactories().get(i).getTitle());
      button.setOnClickListener(v -> {
        setIndex(index);
        selectFragment();
      });
      group.addView(button, new LinearLayout.LayoutParams(
        0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
      mPageButtons.add(button);
    }
    updatePageButtons();
    Log.i("Cell411Nav", getClass().getSimpleName() + " built " + mPageButtons.size()
      + " factories=" + getFactories().size() + " index=" + getIndex()
      + " headerChildren=" + group.getChildCount());
  }

  /** The current page's button reads as "you are here"; the rest stay tappable. */
  private void updatePageButtons()
  {
    for (int i = 0; i < mPageButtons.size(); i++) {
      enableButton(mPageButtons.get(i), i != getIndex());
    }
  }

  public int color(boolean enabled, boolean foreground)
  {
    return (enabled == foreground) ? 0xffffffff : 0xff000000;
  }

  public void selectFragment(int index)
  {
    if (index >= mFactories.size()) {
      index = mFactories.size() - 1;
    }
    if (index < 0) {
      index = 0;
    }
    mIndex = index;
    selectFragment();
  }

  public void selectFragment()
  {
    if (!ThreadUtil.isMainThread() || !isAdded()) {
      ThreadUtil.onMain((Runnable) this::selectFragment, (long) 100);
      return;
    }
    FragmentManager fm = getChildFragmentManager();
    assert fm != null;
    // Android restores child fragments before our Java factory list is rebuilt.
    for (FragmentFactory factory : mFactories) {
      if (factory.get(false) == null) {
        for (androidx.fragment.app.Fragment restored : fm.getFragments()) {
          if (restored instanceof BaseFragment && factory.isForClass(restored.getClass().asSubclass(BaseFragment.class))) {
            factory.bindRestored((BaseFragment) restored);
            break;
          }
        }
      }
    }
    FragmentTransaction tx = fm.beginTransaction();
    FragmentFactory toAdd = null;
    for (int i = 0; i < mFactories.size(); i++) {
      FragmentFactory factory = mFactories.get(i);
      if (i == getIndex()) {
        toAdd = factory;
      } else {
        BaseFragment fragment = factory.get(false);
        if (fragment != null && fragment.isAdded()) {
          tx.remove(fragment);
        }
      }
    }
    if (toAdd != null) {
      BaseFragment fragment = toAdd.get(true);
      tx.replace(R.id.pager, fragment);
    }
    tx.commitNowAllowingStateLoss();
    if (toAdd != null) {
      BaseFragment shown = toAdd.get(false);
      View added = shown == null ? null : shown.getView();
      // commitNow can attach the page during an in-progress layout. That
      // pass records the new view as 0x0 and drops the follow-up request.
      if (added != null) {
        added.post(() -> relayoutIfCollapsed(shown, added));
      }
    }
    rebuildPageButtons();
    updatePageButtons();
  }

  @Nonnull
  //  public List<FragmentFactory> getFactoryList(int index) {
  //    int size = getFactories().size();
  //    if (index < 0 || index >= size)
  //      throw new ArrayIndexOutOfBoundsException(Util.format("size=%d
  //      index=%d",size,index));
  //    return getFactories().get(index);
  //  }
  public FragmentFactory getFactory(int index)
  {
    if (index == 0 && getFactories().size() == 0) {
      return mPanicFactory;
    } else {
      return mFactories.get(index);
    }
  }

  public int indexOf(FragmentFactory factory)
  {
    return mFactories.indexOf(factory);
  }

  public void selectFragment(final @Nonnull FragmentFactory factory)
  {
    int pos = indexOf(factory);
    if (pos < 0) {
      mFactories.add(factory);
      pos = indexOf(factory);
    }
    selectFragment(pos);
  }

  @SuppressWarnings("deprecation")
  @MainThread
  @CallSuper
  @Override
  public void onAttach(@Nonnull Activity activity)
  {
    super.onAttach(activity);
  }

  @MainThread
  @CallSuper
  @Override
  public void onCreate(@Nullable Bundle savedInstanceState)
  {
    super.onCreate(savedInstanceState);
  }

  @MainThread
  @CallSuper
  @Override
  public void onAttach(@Nonnull Context context)
  {
    super.onAttach(context);
  }

  @Override
  @CallSuper
  public void onViewCreated(@Nonnull View view,
                            @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    assert isAdded();
    if (mIndex < 0 || mIndex >= mFactories.size()) {
      this.selectFragment(0);
    }
    header = view.findViewById(R.id.header);
    rebuildPageButtons();

    if (getIndex() < 0 || getIndex() >= getFactories().size()) {
      setIndex(0);
    }

    if (header != null) {
      header.setVisibility(getHeaderVisibility());
    }
    Log.i("Cell411Nav", getClass().getSimpleName() + " onViewCreated headerVisibility="
      + (header == null ? "null"
        : (header.getVisibility() == View.VISIBLE ? "VISIBLE" : "GONE"))
      + " factories=" + getFactories().size() + " buttons=" + mPageButtons.size());

    selectFragment();
  }

  @CallSuper
  @Override
  public void onDestroyView()
  {
    // The next onViewCreated gets a new header; these buttons die with the old view.
    mPageButtons.clear();
    mButtonsHeader = null;
    header = null;
    super.onDestroyView();
  }

  @CallSuper
  @Override
  public void onResume()
  {
    super.onResume();
    rebuildPageButtons();
    updatePageButtons();
  }

  /**
   * Pushed screens (editors, detail views) hide this container, never the
   * selected page child, so the child's onResume/onHiddenChanged do not fire
   * when they pop. Forward the reveal so a just-saved item shows up
   * immediately instead of only after switching tabs and back.
   */
  @Override
  public void onHiddenChanged(boolean hidden)
  {
    super.onHiddenChanged(hidden);
    if (!hidden) {
      forwardReveal();
    }
  }

  /**
   * Deliver a container reveal to the selected page. Nested XSelect hosts
   * (main tabs -> Cells pages) do not receive their own onHiddenChanged when
   * an ancestor is hidden, so keep forwarding down the chain.
   */
  void forwardReveal()
  {
    if (mFactories.isEmpty()) {
      return;
    }
    int index = Math.max(0, Math.min(getIndex(), mFactories.size() - 1));
    BaseFragment page = mFactories.get(index).get(false);
    if (page instanceof XSelectFragment) {
      ((XSelectFragment) page).forwardReveal();
    } else if (page instanceof Reloadable) {
      ((Reloadable) page).reload();
    }
  }

  private void relayoutIfCollapsed(BaseFragment shown, View added)
  {
    View parent = added.getParent() instanceof View ? (View) added.getParent() : null;
    if (parent == null || added.getWidth() > 0 || parent.getWidth() <= 0) {
      return;
    }
    ViewGroup.LayoutParams lp = added.getLayoutParams();
    Log.i("Cell411Layout", "collapsed " + shown.getClass().getSimpleName()
      + " lp=" + (lp == null ? "null" : lp.width + "x" + lp.height
      + " " + lp.getClass().getSimpleName())
      + " parent=" + parent.getWidth() + "x" + parent.getHeight());
    if (lp == null) {
      added.setLayoutParams(new ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    } else {
      lp.width = ViewGroup.LayoutParams.MATCH_PARENT;
      lp.height = ViewGroup.LayoutParams.MATCH_PARENT;
      if (lp instanceof ViewGroup.MarginLayoutParams) {
        ((ViewGroup.MarginLayoutParams) lp).setMargins(0, 0, 0, 0);
      }
    }
    View cursor = added;
    while (cursor != null) {
      cursor.forceLayout();
      if (!(cursor.getParent() instanceof View)) {
        cursor.requestLayout();
        break;
      }
      cursor = (View) cursor.getParent();
    }
    added.post(() -> Log.i("Cell411Layout", "relayout "
      + shown.getClass().getSimpleName() + " " + added.getWidth() + "x" + added.getHeight()));
  }

  public void enableButton(Button btn, boolean enabled)
  {
    if (btn == null) {
      return;
    }
    btn.setEnabled(enabled);
  }

  public int getIndex()
  {
    return mIndex;
  }

  public List<FragmentFactory> getFactories()
  {
    return mFactories;
  }

  public <X extends FragmentFactory, C extends Collection<X>> void setFactories(
    @Nonnull C c)
  {
    List<FragmentFactory> factories = getFactories();
    factories.clear();
    factories.addAll(c);
    if (isAdded() && (mIndex < 0 || mIndex >= factories.size())) {
      selectFragment(0);
    }
  }

  public void setIndex(int index)
  {
    mIndex = index;
  }

  @MainThread
  @CallSuper
  @Override
  public void onDetach()
  {
    super.onDetach();
  }

  public void setLastReloadTime(int which)
  {

  }

  public String getTitle()
  {
    return getCurrentFactory() == null ? "(null)" :
      getCurrentFactory().getTitle();
  }

  public FragmentFactory getCurrentFactory()
  {
    return getFactory(mIndex);
  }

  public FragmentFactory getFactory(Class<? extends BaseFragment> type)
  {
    for (FragmentFactory factory : mFactories) {
      if (factory.isForClass(type)) {
        return factory;
      }
    }
    return null;
  }

  public void selectFragment(final Class<? extends BaseFragment> type)
  {
    FragmentFactory factory = getFactory(type);
    if (factory == null) {
      mFactories.add(FragmentFactory.fromClass(type));
    }
    selectFragment(mFactories.indexOf(factory));
  }
}
