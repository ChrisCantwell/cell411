package cell411.services;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Looper;
import android.os.Handler;
import android.os.SystemClock;
import androidx.core.location.LocationManagerCompat;
import androidx.core.os.CancellationSignal;
import androidx.core.os.ExecutorCompat;
import java.util.List;
import com.parse.model.ParseGeoPoint;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import cell411.ui.base.BaseApp;
import cell411.utils.LocationUtil;
import cell411.utils.collect.ObservableValueRW;
import cell411.utils.collect.ValueObserver;

/** Device fixes only; never substitutes mock or default coordinates. */
public class DeviceLocationService implements LocationService {
  private final ObservableValueRW<Location> fixes = new ObservableValueRW<>(Location.class, null);
  private final Set<String> watching = new HashSet<>();
  private long lastCurrentRequest = -30000L;
  private final Handler main = new Handler(Looper.getMainLooper());
  private final LocationListener listener = new LocationListener() {
    @Override public void onLocationChanged(Location location) { accept(location); }
    @Override public void onProviderEnabled(String provider) { watching.remove(provider); init(); }
    @Override public void onProviderDisabled(String provider) { watching.remove(provider); }
    @Override public void onStatusChanged(String provider, int status, android.os.Bundle extras) { }
  };
  private synchronized void accept(Location location) {
    Location previous = fixes.get();
    if (location != null && (previous == null || location.getElapsedRealtimeNanos() >= previous.getElapsedRealtimeNanos())) fixes.set(location);
  }
  /** Settings master switch ("LocationUpdate" pref in AppPrefs). */
  private boolean updatesEnabled() {
    BaseApp app = BaseApp.opt();
    if (app == null) {
      return true;
    }
    return app.getAppPrefs().getBoolean("LocationUpdate", true);
  }

  /** Honors the Settings master switch: off removes all fix requests. */
  @Override public synchronized void setUpdatesEnabled(boolean enabled) {
    if (enabled) {
      init();
      return;
    }
    BaseApp app = BaseApp.opt();
    if (app == null) {
      return;
    }
    LocationManager manager =
      app.getApplicationContext().getSystemService(LocationManager.class);
    if (manager != null) {
      try {
        manager.removeUpdates(listener);
      } catch (SecurityException ignored) {
        // Permission was already gone; nothing left to remove.
      }
    }
    watching.clear();
  }

  @Override public synchronized void init() {
    if (BaseApp.opt() == null) return;
    if (!updatesEnabled()) return;
    Context context = BaseApp.req().getApplicationContext();
    if (context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED && context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) return;
    LocationManager manager = context.getSystemService(LocationManager.class);
    if (manager == null) return;
    List<String> providers = manager.getProviders(true);
    // "GPS Accurate Tracking" off = battery-sipping mode: skip the GNSS fix
    // whenever a network/fused provider exists and relax the cadence to
    // 30s/10m instead of 5s/continuous. (The pref used to be written but
    // read by nothing.)
    boolean accurate = BaseApp.req().getAppPrefs().getBoolean("LocationAccuracy", true);
    boolean coarseOnly = !accurate && providers.stream().anyMatch(
      p -> LocationManager.NETWORK_PROVIDER.equals(p) || "fused".equals(p));
    long minTime = accurate ? 5000L : 30000L;
    float minDist = accurate ? 0f : 10f;
    boolean refresh = locationAge() > 30000L && SystemClock.elapsedRealtime() - lastCurrentRequest >= 15000L;
    if (refresh) lastCurrentRequest = SystemClock.elapsedRealtime();
    for (String provider : providers) {
      if (!LocationManager.GPS_PROVIDER.equals(provider) && !LocationManager.NETWORK_PROVIDER.equals(provider) && !"fused".equals(provider)) continue;
      // Coarse mode: a network fix is enough; don't power up GNSS.
      if (coarseOnly && LocationManager.GPS_PROVIDER.equals(provider)) continue;
      try {
        accept(manager.getLastKnownLocation(provider));
        if (watching.add(provider)) {
          // Stationary users still need fresh timestamps for alert validation.
          try { manager.requestLocationUpdates(provider, minTime, minDist, listener, Looper.getMainLooper()); }
          catch (SecurityException | IllegalArgumentException error) { watching.remove(provider); throw error; }
        }
        if (refresh) {
          CancellationSignal cancellation = new CancellationSignal();
          main.postDelayed(cancellation::cancel, 20000L);
          LocationManagerCompat.getCurrentLocation(manager, provider, cancellation, ExecutorCompat.create(main), this::accept);
        }
      } catch (SecurityException | IllegalArgumentException ignored) {
        // Approximate grants may reject a provider; try the others.
      }
    }
  }
  @Override public void loadLocation() { init(); }
  @Override public void storeLocation() { /* Do not persist precise fixes. */ }
  @Override public long locationAge() {
    Location location = fixes.get();
    return location == null ? Long.MAX_VALUE : Math.max(0L, (android.os.SystemClock.elapsedRealtimeNanos() - location.getElapsedRealtimeNanos()) / 1000000L);
  }
  @Override public Location getLocation() { init(); return fixes.get(); }
  @Override public ParseGeoPoint getParseGeoPoint() { return LocationUtil.getGeoPoint(getLocation()); }
  @Override public void addObserver(ValueObserver<Location> observer) { fixes.addObserver(observer); init(); }
  @Override public void removeObserver(ValueObserver<Location> observer) { fixes.removeObserver(observer); }
  @Override public Set<String> getPermRequests() { return new HashSet<>(Arrays.asList(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION)); }
  @Override public void onSharedPreferenceChanged(SharedPreferences preferences, String key) { }
}
