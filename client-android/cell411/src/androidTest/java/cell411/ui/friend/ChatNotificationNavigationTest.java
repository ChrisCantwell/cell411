package cell411.ui.friend;

import static org.junit.Assert.*;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import androidx.test.core.app.ActivityScenario;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import com.parse.Parse;
import com.safearx.cell411.Cell411Activity;
import com.safearx.cell411.LoginActivity;
import cell411.logic.LiveQueryService;
import cell411.model.XChatMsg;
import cell411.model.XChatRoom;
import cell411.model.XUser;
import cell411.push.PushContract;
import cell411.ui.chat.ChatFragment;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.util.concurrent.atomic.AtomicBoolean;

/** Existing-message read-only notification navigation; never creates a message. */
@RunWith(AndroidJUnit4.class)
public class ChatNotificationNavigationTest {
 @Test public void coldAndWarmNotificationIntentsOpenTheirAuthenticatedRoom() throws Exception {
  Assume.assumeTrue("Explicit account opt-in", "true".equals(InstrumentationRegistry.getArguments().getString("friendProof")));
  Context ctx = ApplicationProvider.getApplicationContext();
  ctx.startActivity(new Intent(ctx, LoginActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
  long end = SystemClock.uptimeMillis() + 30000;
  while ((XUser.getCurrentUser()==null || LiveQueryService.opt()==null || !LiveQueryService.opt().isReady())
      && SystemClock.uptimeMillis()<end) SystemClock.sleep(100);
  assertNotNull(XUser.getCurrentUser());
  assertEquals(InstrumentationRegistry.getArguments().getString("expectedSelf"), XUser.reqCurrentUser().getUsername());
  XChatMsg message = XChatMsg.q().whereNotEqualTo("owner", XUser.reqCurrentUser()).orderByDescending("createdAt").getFirst();
  assertNotNull("An existing incoming message is required", message);
  XChatRoom room = message.getChatRoom(); assertNotNull(room); room.fetch();
  InstrumentationRegistry.getInstrumentation().waitForIdleSync();
  SystemClock.sleep(1000); // Let login bootstrap finish its own Activity transition.
  Intent tap = new Intent(ctx, Cell411Activity.class)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK)
      .putExtra(PushContract.KEY_CLASS_NAME, "ChatMsg")
      .putExtra(PushContract.KEY_OBJECT_ID, message.getObjectId())
      .putExtra(PushContract.KEY_USER_ID, XUser.reqCurrentUser().getObjectId())
      .putExtra(PushContract.KEY_SERVER_URL, Parse.getServer());
  try (ActivityScenario<Cell411Activity> scenario = ActivityScenario.launch(tap)) {
   awaitRoom(scenario, room.getObjectId());
   scenario.onActivity(a -> {
    a.getFragmentFrame().pop();
    a.startActivity(new Intent(tap).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP));
   });
   awaitRoom(scenario, room.getObjectId());
   scenario.recreate();
   awaitRoom(scenario, room.getObjectId());
  }
 }
 private void awaitRoom(ActivityScenario<Cell411Activity> scenario, String room) throws Exception {
  AtomicBoolean opened = new AtomicBoolean();
  long end = SystemClock.uptimeMillis()+30000;
  while (!opened.get() && SystemClock.uptimeMillis()<end) {
   scenario.onActivity(a -> {
    if (!(a.getFragmentFrame().peek() instanceof ChatFragment)) return;
    ChatFragment chat = (ChatFragment)a.getFragmentFrame().peek();
    opened.set(room.equals(chat.getArguments().getString("objectId")));
   });
   SystemClock.sleep(100);
  }
  assertTrue("Notification must open the message's room rather than the map", opened.get());
 }
}
