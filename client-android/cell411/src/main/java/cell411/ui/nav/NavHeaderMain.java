package cell411.ui.nav;

import android.content.Context;
import android.util.AttributeSet;
import android.view.View;
import android.view.ViewParent;
import android.widget.ImageView;
import android.widget.RelativeLayout;
import android.widget.TextView;

import androidx.drawerlayout.widget.DrawerLayout;

import com.safearx.cell411.R;

import cell411.config.ConfigDepot;
import cell411.imgstore.ImageStore;
import cell411.model.XUser;
import cell411.ui.base.BaseContext;
import cell411.utils.concurrent.ThreadUtil;

public class NavHeaderMain
  extends RelativeLayout
  implements BaseContext, Runnable
{
  private DrawerLayout mDrawer;
  private final DrawerLayout.DrawerListener mDrawerListener =
    new DrawerLayout.SimpleDrawerListener() {
      @Override
      public void onDrawerOpened(View drawerView)
      {
        // Profile and avatar edits update the current user in place. The
        // header stays attached while navigating, so rebind on every open.
        run();
      }
    };

  public NavHeaderMain(Context context)
  {
    this(context, null);
  }

  public NavHeaderMain(Context context, AttributeSet attrs)
  {
    this(context, attrs, 0);
  }

  public NavHeaderMain(Context context, AttributeSet attrs, int defStyleAttr)
  {
    this(context, attrs, defStyleAttr, 0);
  }

  public NavHeaderMain(Context context, AttributeSet attrs, int defStyleAttr,
                       int defStyleRes)
  {
    super(context, attrs, defStyleAttr, defStyleRes);
  }

  @Override
  protected void onAttachedToWindow()
  {
    super.onAttachedToWindow();
    for (ViewParent parent = getParent(); parent != null; parent = parent.getParent()) {
      if (parent instanceof DrawerLayout) {
        mDrawer = (DrawerLayout) parent;
        mDrawer.addDrawerListener(mDrawerListener);
        break;
      }
    }
    run();
  }

  @Override
  protected void onDetachedFromWindow()
  {
    if (mDrawer != null) {
      mDrawer.removeDrawerListener(mDrawerListener);
      mDrawer = null;
    }
    removeCallbacks(this);
    super.onDetachedFromWindow();
  }

  @Override
  protected void onWindowVisibilityChanged(int visibility)
  {
    super.onWindowVisibilityChanged(visibility);
    if (visibility == VISIBLE) run();
  }

  @Override
  public void run()
  {
    if (!ThreadUtil.isMainThread()) {
      ThreadUtil.onMain(this);
      return;
    }
    if (!isAttachedToWindow()) return;
    // Do not block the UI on the user waiter or fetch from a view binder.
    // Read the same signed-in model as My Profile, never sample XML values.
    XUser user = XUser.getCurrentUser();
    ImageView avatar = findViewById(R.id.avatar);
    TextView name = findViewById(R.id.name);
    TextView email = findViewById(R.id.txt_email);
    TextView blood = findViewById(R.id.txt_blood_group);
    View bloodRow = findViewById(R.id.blood_group_row);
    TextView version = findViewById(R.id.txt_version);
    name.setText(displayValue(user == null ? null : user.getName()));
    email.setText(displayValue(user == null ? null : user.getEmail()));
    String bloodType = displayValue(user == null ? null : user.getBloodType());
    blood.setText(bloodType);
    bloodRow.setVisibility(bloodType.isEmpty() ? GONE : VISIBLE);
    ImageStore store = ImageStore.opt();
    if (store == null) {
      avatar.setImageDrawable(null);
      removeCallbacks(this);
      postDelayed(this, 250L);
    } else store.setupImage(user, avatar);
    if (version != null) version.setText(getVersion());
    setVisibility(user == null ? GONE : VISIBLE);
  }

  private static String displayValue(String value)
  {
    return value == null || value.trim().equalsIgnoreCase("null") ? "" : value.trim();
  }

  public String getVersion()
  {
    return ConfigDepot.getAppVersion();
  }
}
