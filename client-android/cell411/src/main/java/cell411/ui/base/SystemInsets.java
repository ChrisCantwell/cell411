package cell411.ui.base;

import android.app.Activity;
import android.view.View;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

/** Keep legacy view layouts clear of enforced edge-to-edge bars, cutouts and IME. */
public final class SystemInsets {
  private SystemInsets() {}

  public static void apply(Activity activity) {
    androidx.core.view.WindowCompat.setDecorFitsSystemWindows(activity.getWindow(), false);
    boolean light = (activity.getResources().getConfiguration().uiMode
        & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
        != android.content.res.Configuration.UI_MODE_NIGHT_YES;
    androidx.core.view.WindowInsetsControllerCompat controller =
        androidx.core.view.WindowCompat.getInsetsController(activity.getWindow(), activity.getWindow().getDecorView());
    controller.setAppearanceLightStatusBars(light);
    controller.setAppearanceLightNavigationBars(light);
    View content = activity.findViewById(android.R.id.content);
    int left = content.getPaddingLeft(), top = content.getPaddingTop();
    int right = content.getPaddingRight(), bottom = content.getPaddingBottom();
    ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {
      Insets safe = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars()
          | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
      view.setPadding(left + safe.left, top + safe.top, right + safe.right, bottom + safe.bottom);
      return WindowInsetsCompat.CONSUMED;
    });
    ViewCompat.requestApplyInsets(content);
  }
}
