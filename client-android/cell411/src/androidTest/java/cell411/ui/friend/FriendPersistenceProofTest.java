package cell411.ui.friend;

import static org.junit.Assert.*;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.parse.Parse;
import com.parse.ParseCloud;
import com.safearx.cell411.LoginActivity;
import cell411.logic.LiveQueryService;
import cell411.model.XRequest;
import cell411.model.XUser;
import java.util.*;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Explicit opt-in read-only inspection of the phone's already signed-in account.
 * Never logs credentials/profiles, submits a request, or changes a relationship. */
@RunWith(AndroidJUnit4.class)
public class FriendPersistenceProofTest {
  @Test public void comparePersistedFriendshipToGraphAndAndroidCache() throws Exception {
    Assume.assumeTrue("Explicit read-only live-account proof only", "true".equals(
        InstrumentationRegistry.getArguments().getString("friendProof")));
    Context ctx = ApplicationProvider.getApplicationContext();
    ctx.startActivity(new Intent(ctx, LoginActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    long end = SystemClock.uptimeMillis() + 30000;
    while ((XUser.getCurrentUser() == null || LiveQueryService.opt() == null || !LiveQueryService.opt().isReady())
        && SystemClock.uptimeMillis() < end) SystemClock.sleep(100);
    XUser me = XUser.reqCurrentUser();
    assertNotNull(LiveQueryService.opt()); assertTrue(LiveQueryService.opt().isReady());
    String expectedSelf = InstrumentationRegistry.getArguments().getString("expectedSelf");
    if (expectedSelf != null) assertTrue("Expected signed-in account is preserved", expectedSelf.equals(me.getUsername()));
    int directCount = -1;
    try { directCount = me.queryFriends().find().size(); } catch (com.parse.ParseException denied) { }

    Map<String,Object> graph = ParseCloud.run("relations", Collections.singletonMap("dates", Collections.emptyMap()));
    Map<String,Object> rels = (Map<String,Object>) graph.get("rels");
    Collection<?> canonical = (Collection<?>) rels.get("_User:friends:_User:objectId:" + me.getObjectId());
    assertNotNull("Canonical web/server friend relation exists", canonical);
    Set<String> stored = new TreeSet<>(); for (Object id : canonical) stored.add(String.valueOf(id));
    String expectedFriend = InstrumentationRegistry.getArguments().getString("expectedFriend");
    String expectedFriendId = null;
    for (String id : stored) {
      XUser person = Parse.getObject(id);
      if (expectedFriend != null && person != null && expectedFriend.equals(person.getUsername())) expectedFriendId = id;
    }
    if (expectedFriend != null) assertNotNull("Expected accepted friend is persisted", expectedFriendId);
    int approved = 0, open = 0;
    try {
      for (XRequest request : XRequest.qReceived(me).find()) {
        if (request.getCell() != null) continue;
        if (expectedFriendId != null && !expectedFriendId.equals(request.getOwner().getObjectId())) continue;
        if ("APPROVED".equals(request.getStatus())) approved++;
        if (request.isOpen()) open++;
      }
    } catch (com.parse.ParseException denied) { approved = -1; open = -1; }
    Set<String> cached = new TreeSet<>(LiveQueryService.req().getRelationWatcher().getFriends().getRelatedIds());
    android.os.Bundle proof = new android.os.Bundle();
    proof.putString("friendProof", "directRelationQuery=" + directCount + "; canonical=" + canonical.size()
        + "; cached=" + cached.size() + "; approvedReceived=" + approved + "; openReceived=" + open
        + "; cacheMatches=" + cached.equals(stored));
    InstrumentationRegistry.getInstrumentation().sendStatus(2, proof);
    assertTrue("An accepted friendship persists on the server", stored.size() > 0);
    assertEquals("Accepted request is approved", 1, approved);
    assertEquals("No pending request remains for the accepted friend", 0, open);
    assertEquals("Android cache matches canonical graph", stored, cached);
  }
}
