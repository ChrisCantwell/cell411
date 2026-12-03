package cell411.push;

import android.content.Intent;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

import javax.annotation.Nullable;

import cell411.utils.io.XLog;
import cell411.utils.reflect.XTAG;

/**
 * Receives FCM messages. High-priority data messages containing
 * {@link PushContract} keys are handed to {@link PushProcessor} on a
 * background thread; notification messages (which we do not send) are
 * ignored. Tokens are forwarded to {@link PushManager}; token values are
 * never logged.
 */
public class PushService
  extends FirebaseMessagingService
{
  private static final XTAG TAG = new XTAG();

  @Override
  public void onMessageReceived(@Nullable RemoteMessage message)
  {
    try {
      Map<String, String> data = message == null ? null : message.getData();
      if (data == null || data.isEmpty()) {
        return;
      }
      // Copy the map: the RemoteMessage is only valid on this callback.
      Map<String, String> copy = new java.util.HashMap<>(data);
      // FCM delivers this on a background thread and holds the service
      // wakelock only for the duration of the callback; process
      // synchronously (bounded network work) so the fetch cannot be cut
      // short by the lock being released when we return.
      PushProcessor.process(getApplicationContext(), copy);
    } catch (Throwable t) {
      XLog.w(TAG, "onMessageReceived failed: %s", t.getClass().getSimpleName());
    }
  }

  @Override
  public void onNewToken(@Nullable String token)
  {
    try {
      if (token == null || token.isEmpty()) {
        return;
      }
      PushManager.onNewToken(getApplicationContext(), token);
    } catch (Throwable t) {
      XLog.w(TAG, "onNewToken failed: %s", t.getClass().getSimpleName());
    }
  }

  @Override
  public void onDeletedMessages()
  {
    // Server told us messages were dropped before delivery; nothing to do.
    XLog.i(TAG, "onDeletedMessages");
  }

  @Override
  public void handleIntent(@Nullable Intent intent)
  {
    // Default implementation dispatches the callbacks above.
    super.handleIntent(intent);
  }
}
