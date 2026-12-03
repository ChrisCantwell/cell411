package cell411.services;

import android.content.Context;
import android.content.Intent;
import android.os.Build;

import com.parse.Parse;

import cell411.ui.base.BaseApp;

/**
 * Matches the location-sharing foreground service to the user's Profile
 * toggle and login state. Call after either of those changes (and at Parse
 * init); a no-op when the desired state already holds is unnecessary because
 * start/stop on an already-correct service is cheap and side-effect free.
 */
public class LocationShareControl
{
  /**
   * True while auto location sharing is on, the Settings master switch
   * ("Location updates") is on, and an account is signed in.
   */
  public static boolean shouldShare(Context ctx)
  {
    try {
      BaseApp app = BaseApp.opt();
      if (app == null) {
        return false;
      }
      boolean autoShare =
        app.getAppPrefs().getBoolean("Location.autoShare", true);
      boolean updates =
        app.getAppPrefs().getBoolean("LocationUpdate", true);
      return autoShare && updates && Parse.isInitialized()
        && Parse.getCurrentUser() != null;
    } catch (Throwable t) {
      return false;
    }
  }

  public static void sync(Context ctx)
  {
    Context app = ctx.getApplicationContext();
    if (shouldShare(app)) {
      Intent intent = new Intent(app, LocationShareService.class);
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        app.startForegroundService(intent);
      } else {
        app.startService(intent);
      }
    } else {
      app.stopService(new Intent(app, LocationShareService.class));
    }
  }
}
