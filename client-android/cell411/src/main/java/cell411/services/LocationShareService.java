package cell411.services;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.os.IBinder;

import com.safearx.cell411.R;

/**
 * Foreground service that keeps the process — and with it the existing
 * LocationService → BaseApp.LocationObserver upload chain — alive while auto
 * location sharing is on. The persistent notification is Android's required
 * visibility for background location work; uploads themselves stay gated by
 * the Profile toggle and the observer's movement dedupe.
 */
public class LocationShareService
  extends Service
{
  private static final String CHANNEL_ID = "location_share";
  private static final int NOTIFICATION_ID = 7111;
  private boolean mForeground;

  @Override
  public void onCreate()
  {
    super.onCreate();
    NotificationManager manager = getSystemService(NotificationManager.class);
    NotificationChannel channel = new NotificationChannel(CHANNEL_ID,
      "Location sharing", NotificationManager.IMPORTANCE_LOW);
    channel.setDescription(
      "Shown while Cell411 keeps your position updated so friends can find you.");
    manager.createNotificationChannel(channel);
    Notification notification = new Notification.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.drawable.ic_push_stat)
      .setContentTitle("Location sharing")
      .setContentText("Cell411 is updating your position so friends can find you.")
      .setOngoing(true)
      .build();
    // Always foreground first: a sticky restart can arrive after the toggle
    // was switched off, and onStartCommand stops us immediately after.
    try {
      startForeground(NOTIFICATION_ID, notification);
      mForeground = true;
    } catch (SecurityException permissionChanged) {
      // Permission/provider/while-in-use eligibility can change after sync().
      // Stop rather than crash or keep location work alive without authorization.
      stopSelf();
    }
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId)
  {
    if (!mForeground || !LocationShareControl.shouldShare(this)) {
      stopForeground(true);
      stopSelf();
      return START_NOT_STICKY;
    }
    return START_STICKY;
  }

  @Override
  public IBinder onBind(Intent intent)
  {
    return null;
  }
}
