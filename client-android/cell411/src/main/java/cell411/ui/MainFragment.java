package cell411.ui;

import android.os.Bundle;
import android.view.View;

import androidx.annotation.CallSuper;
import androidx.annotation.MainThread;

import com.safearx.cell411.R;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import cell411.model.XEntity;
import cell411.ui.base.FragmentFactory;
import cell411.ui.base.FragmentFrame;
import cell411.ui.base.MainActivity;
import cell411.ui.base.XSelectFragment;
import cell411.ui.chat.ChatFragment;
import cell411.ui.chat.TabChatFragment;
import cell411.utils.reflect.Reflect;

public class MainFragment
  extends XSelectFragment
  implements View.OnClickListener
{
  FragmentFactory mChatFactory = FragmentFactory.fromClass(ChatFragment.class);
  FragmentFactory mMainFactory = FragmentFactory.fromClass(MainFragment.class);
  public MainFragment()
  {
    super(R.layout.fragment_main);
  }

  @MainThread
  @Override
  public void onSaveInstanceState(@Nonnull Bundle outState)
  {
    Reflect.announce("onSaveInstanceState");
    super.onSaveInstanceState(outState);
    outState.putInt("index", getIndex());
  }  @Override
  public void onViewCreated(@Nonnull final View view,
                            @Nullable final Bundle savedInstanceState)
  {
    java.util.List<FragmentTab> tabs = FragmentTab.setupTabBar(this);
    if (getFactories().isEmpty()) {
      setFactories(tabs);
    } else {
      selectFragment();
    }
    super.onViewCreated(view, savedInstanceState);
  }

  @MainThread
  @CallSuper
  @Override
  public void onViewStateRestored(@Nullable Bundle savedInstanceState)
  {
    super.onViewStateRestored(savedInstanceState);
    if (savedInstanceState != null) {
      int index = savedInstanceState.getInt("index");
      setIndex(index);
      selectFragment();
    }
  }  @Override
  public void selectFragment()
  {
    super.selectFragment();
    for (FragmentFactory factory : getFactories()) {
      if (factory instanceof FragmentTab) {
        FragmentTab tab = (FragmentTab) factory;
        tab.setSelected(tab.mIndex == getIndex());
      }
    }
  }

  @Override
  public void onClick(final View view)
  {
    if (view == null || !(view.getTag() instanceof Integer)) {
      return;
    }
    int index = (int) view.getTag();
    FragmentFrame frameOrNull = null;
    if (getActivity() instanceof MainActivity) {
      frameOrNull = ((MainActivity) getActivity()).getFragmentFrame();
    }
    final FragmentFrame frame = frameOrNull;
    // A pushed screen covers the home fragment. Return there before
    // changing tabs, or the selection changes underneath the cover.
    // An editor with unsaved edits may veto the navigation first.
    cell411.ui.base.BaseFragment top = frame == null ? null : frame.peek();
    if (top instanceof cell411.ui.base.UnsavedEdits
      && ((cell411.ui.base.UnsavedEdits) top).hasUnsavedChanges()) {
      cell411.methods.Dialogs.confirmDiscardUnsaved(requireContext(), () -> {
        ((cell411.ui.base.UnsavedEdits) top).discardChanges();
        goToTab(frame, index);
      });
      return;
    }
    goToTab(frame, index);
  }

  private void goToTab(@Nullable FragmentFrame frame, int index)
  {
    if (frame != null) {
      // Close every screen covering home before drawing the selected tab.
      // The close must finish first: drawing a tab while another screen is
      // still visible puts that screen on top of the new selection.
      while (frame.getDepth() > 1) {
        frame.pop();
      }
    }
    selectFragment(index);
  }

  public void openChat(XEntity cell)
  {
    selectFragment(TabChatFragment.class);
    mChatFactory.setObjectId(cell.getObjectId());
    push(mChatFactory);
  }




}
