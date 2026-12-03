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
    boolean locationGranted = app.checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION)
        == android.content.pm.PackageManager.PERMISSION_GRANTED
        || app.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)
        == android.content.pm.PackageManager.PERMISSION_GRANTED;
    android.location.LocationManager locationManager = app.getSystemService(android.location.LocationManager.class);
    boolean locationEnabled = locationManager != null
        && androidx.core.location.LocationManagerCompat.isLocationEnabled(locationManager);
    if (shouldShare(app) && locationGranted && locationEnabled) {
      // Let Android determine app visibility, not the Context object's type:
      // foreground settings/login callbacks legitimately use Application context.
      Intent intent = new Intent(app, LocationShareService.class);
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        try {
          app.startForegroundService(intent);
        } catch (IllegalStateException | SecurityException deferred) {
          // Android 12+ background-start and Android 14+ while-in-use restrictions.
          // Retry from a visible Activity onResume; never weaken permission checks.
        }
      } else {
        app.startService(intent);
      }
    } else {
      app.stopService(new Intent(app, LocationShareService.class));
    }
  }
}
