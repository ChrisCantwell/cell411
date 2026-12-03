package cell411.ui.alert;

import android.animation.AnimatorInflater;
import android.animation.AnimatorSet;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;

import com.safearx.cell411.R;

import cell411.enums.ProblemType;
import cell411.ui.base.BaseApp;
import cell411.ui.base.FragmentFactory;
import cell411.ui.base.ModelBaseFragment;
import cell411.ui.widget.OpaqueAreaClickListener;
import cell411.ui.widget.PolygonImageView;
import cell411.utils.Util;
import cell411.utils.reflect.Reflect;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

/**
 * Alert type chooser: the radial category wheel, moved off the Map tab so
 * all alert creation lives behind the Alerts tab's "Create alert" button.
 * Picking a wedge pushes the existing AlertIssuingFragment unchanged.
 */
public class AlertCreateFragment
  extends ModelBaseFragment
  implements OpaqueAreaClickListener
{
  static int[] mImageIds =
    new int[]{R.id.img_medical, R.id.img_criminal, R.id.img_pulled_over,
      R.id.img_police_interaction, R.id.img_police_arrest,
      R.id.img_panic_button, R.id.img_danger, R.id.img_broken_car,
      R.id.img_being_bullied, R.id.img_general, R.id.img_photo, R.id.img_video,
      R.id.img_fire};
  ProblemType mProblemType;
  FragmentFactory mFragmentFactory =
    FragmentFactory.fromClass(AlertIssuingFragment.class);
  private AnimatorSet mOuterRing;
  private AnimatorSet mInnerRing;
  private android.widget.RelativeLayout rlRadialMenu;

  public AlertCreateFragment()
  {
    super(R.layout.fragment_alert_create);
  }

  @Nullable
  @Override
  public View onCreateView(@Nonnull final LayoutInflater inflater,
                           @Nullable final ViewGroup container,
                           @Nullable final Bundle savedInstanceState)
  {
    Reflect.announce();
    View res = super.onCreateView(inflater, container, savedInstanceState);
    Reflect.announce();
    return res;
  }

  @Override
  public void onViewCreated(@Nonnull View view,
                            @Nullable Bundle savedInstanceState)
  {
    super.onViewCreated(view, savedInstanceState);
    rlRadialMenu = view.findViewById(R.id.rl_radial_menu);
    android.widget.RelativeLayout outer = view.findViewById(R.id.rl_outer);
    android.widget.RelativeLayout inner = view.findViewById(R.id.rl_inner);
    prepareAnimator(outer, inner);
    for (int id : mImageIds) {
      PolygonImageView poly = rlRadialMenu.findViewById(id);
      poly.setOnOpaqueAreaClickListener(this);
    }
  }

  @Override
  public void onResume()
  {
    super.onResume();
    if (Util.theGovernmentIsHonest())
      ThreadUtilAnimate();
  }

  private void ThreadUtilAnimate()
  {
    if (mOuterRing != null)
      mOuterRing.start();
    if (mInnerRing != null)
      mInnerRing.start();
  }

  private void prepareAnimator(android.widget.RelativeLayout rlOuter,
                               android.widget.RelativeLayout rlInner)
  {
    try {
      mOuterRing = (AnimatorSet) AnimatorInflater.loadAnimator(
        BaseApp.req().getCurrentActivity(), R.animator.radial_outer_animator);
      mOuterRing.setTarget(rlOuter);
      mInnerRing = (AnimatorSet) AnimatorInflater.loadAnimator(
        BaseApp.req().getCurrentActivity(), R.animator.radial_inner_animator);
      mInnerRing.setTarget(rlInner);
    } catch (Throwable ignored) {
      mOuterRing = null;
      mInnerRing = null;
    }
  }

  @Override
  public void onOpaqueAreaClicked(View v, String tag)
  {
    mProblemType = ProblemType.valueOf(tag);
    mFragmentFactory.setProblemType(mProblemType);
    push(mFragmentFactory);
  }
}
