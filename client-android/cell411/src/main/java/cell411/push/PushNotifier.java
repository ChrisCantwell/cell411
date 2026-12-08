package cell411.push;

import android.Manifest;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationChannelCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import javax.annotation.Nonnull;
import javax.annotation.Nullable;

import com.safearx.cell411.Cell411Activity;
import com.safearx.cell411.R;
import cell411.utils.io.XLog;
import cell411.utils.reflect.XTAG;

/**
 * Builds and posts the local notification for an already validated push.
 * Content is deliberately generic (no private payload); tapping opens the
 * main app. Channels are created idempotently.
 */
public class PushNotifier
{
  private static final XTAG TAG = new XTAG();
  private static final String CHANNEL_ALERT = "pushAlert";
  private static final String CHANNEL_REQUEST = "pushRequest";
  private static final String CHANNEL_CHAT = "pushChat";

  private PushNotifier()
  {
  }

  public static void copyNotificationExtras(Intent source, Intent destination) {
    if (source == null || !"ChatMsg".equals(source.getStringExtra(PushContract.KEY_CLASS_NAME))) return;
    for (String key : new String[]{PushContract.KEY_CLASS_NAME, PushContract.KEY_OBJECT_ID,
        PushContract.KEY_EVENT_ID, PushContract.KEY_USER_ID, PushContract.KEY_SERVER_URL}) {
      String value = source.getStringExtra(key);
      if (value != null) destination.putExtra(key, value);
    }
  }

  public static void notify(@Nonnull Context appContext, @Nonnull PushPayload payload)
  {
    NotificationManagerCompat manager =
      NotificationManagerCompat.from(appContext);
    String channelId = channelIdFor(payload.className);
    createChannel(appContext, manager, channelId);
    // POST_NOTIFICATIONS is a runtime permission only from API 33; on
    // API 26-32 it is implicitly granted, so skip the check when the
    // permission would otherwise look absent but is not needed.
    if (Build.VERSION.SDK_INT >= 33
          && ActivityCompat.checkSelfPermission(
               appContext, Manifest.permission.POST_NOTIFICATIONS)
             != PackageManager.PERMISSION_GRANTED)
    {
      // Runtime permission not granted on API 33+; posting would throw.
      XLog.i(TAG, "notification skipped: POST_NOTIFICATIONS not granted");
      return;
    }
    Intent intent = new Intent(appContext, Cell411Activity.class);
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    intent.putExtra(PushContract.KEY_CLASS_NAME, payload.className);
    intent.putExtra(PushContract.KEY_OBJECT_ID, payload.objectId);
    intent.putExtra(PushContract.KEY_EVENT_ID, payload.eventId);
    intent.putExtra(PushContract.KEY_USER_ID, payload.userId);
    intent.putExtra(PushContract.KEY_SERVER_URL, payload.serverUrl);
    PendingIntent contentIntent = PendingIntent.getActivity(
      appContext,
      (payload.className + "#" + payload.objectId).hashCode(),
      intent,
      PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

    NotificationCompat.Builder builder =
      new NotificationCompat.Builder(appContext, channelId);
    builder.setAutoCancel(true);
    builder.setSmallIcon(R.drawable.ic_push_stat);
    builder.setContentIntent(contentIntent);
    builder.setContentTitle(payload.genericTitle());
    builder.setContentText(payload.genericMessage());
    builder.setStyle(
      new NotificationCompat.BigTextStyle().bigText(payload.genericMessage()));

    int notificationId = payload.dedupKey().hashCode();
    try {
      manager.notify(notificationId, builder.build());
      XLog.i(TAG, "notification posted: %s", payload.eventId);
    } catch (SecurityException se) {
      XLog.w(TAG, "notification rejected", se);
    }
  }

  @Nonnull
  private static String channelIdFor(@Nullable String className)
  {
    switch (className == null ? "" : className) {
      case PushContract.CLASS_ALERT:
        return CHANNEL_ALERT;
      case PushContract.CLASS_REQUEST:
      case PushContract.CLASS_RESPONSE:
      case PushContract.CLASS_RIDE_REQUEST:
      case PushContract.CLASS_RIDE_RESPONSE:
        return CHANNEL_REQUEST;
      default:
        return CHANNEL_CHAT;
    }
  }

  private static void createChannel(@Nonnull Context appContext,
                                    @Nonnull NotificationManagerCompat manager,
                                    @Nonnull String channelId)
  {
    int importance = channelId.equals(CHANNEL_ALERT)
                       ? NotificationManagerCompat.IMPORTANCE_MAX
                       : NotificationManagerCompat.IMPORTANCE_DEFAULT;
    NotificationChannelCompat.Builder channel =
      new NotificationChannelCompat.Builder(channelId, importance);
    channel.setName(channelName(channelId));
    manager.createNotificationChannel(channel.build());
  }

  @Nonnull
  private static String channelName(@Nonnull String channelId)
  {
    switch (channelId) {
      case CHANNEL_ALERT:
        return "Emergency Alerts (Push)";
      case CHANNEL_REQUEST:
        return "Requests (Push)";
      default:
        return "Chat (Push)";
    }
  }
}
