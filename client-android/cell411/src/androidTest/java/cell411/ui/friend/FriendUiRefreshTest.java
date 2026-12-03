package cell411.ui.friend;

import static org.junit.Assert.*;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import androidx.recyclerview.widget.RecyclerView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.parse.Parse;
import com.parse.model.ParseObject;
import com.safearx.cell411.Cell411Activity;
import com.safearx.cell411.LoginActivity;
import com.safearx.cell411.R;
import cell411.enums.RequestType;
import cell411.logic.LiveQueryService;
import cell411.logic.rel.Rel;
import cell411.model.XRequest;
import cell411.model.XUser;
import cell411.services.RelationshipRefresh;
import cell411.services.RequestCompletion;
import cell411.ui.MainFragment;
import cell411.ui.base.BaseFragment;
import cell411.model.util.XItem;
import java.lang.reflect.Field;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Opt-in existing-account proof. Synthetic cache objects only; never sends or answers a server request. */
@RunWith(AndroidJUnit4.class)
public class FriendUiRefreshTest {
  @Test public void confirmedCompletionRefreshesVisibleRequestsAndFriendsWithoutNavigation() throws Exception {
    Assume.assumeTrue("Explicit live read-only fixture proof", "true".equals(
        InstrumentationRegistry.getArguments().getString("friendProof")));
    Context ctx = ApplicationProvider.getApplicationContext();
    ctx.startActivity(new Intent(ctx, LoginActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    long end = SystemClock.uptimeMillis() + 30000;
    while ((XUser.getCurrentUser() == null || LiveQueryService.opt() == null || !LiveQueryService.opt().isReady())
        && SystemClock.uptimeMillis() < end) SystemClock.sleep(100);
    assertNotNull(XUser.getCurrentUser()); assertTrue(LiveQueryService.req().isReady());
    RelationshipRefresh.refreshNow();
    Rel friends = LiveQueryService.req().getRelationWatcher().getFriends();
    Rel received = LiveQueryService.req().getRequestWatcher().getReceived();
    Set<String> canonical = new TreeSet<>(friends.getRelatedIds());
    assertFalse("Existing approved friendship only", canonical.isEmpty());
    XUser friend = Parse.getObject(canonical.iterator().next());
    String fixtureId = "local-friend-proof-" + UUID.randomUUID();
    XRequest fixture = new XRequest(); fixture.setObjectId(fixtureId);
    fixture.setState(fixture.getState().newBuilder()
        .put("owner", friend).put("sentTo", XUser.reqCurrentUser())
        .put("status", "PENDING").put("type", "FriendRequest").isComplete(true).build());
    assertTrue("Fixture must never trigger a fetch", fixture.isComplete());
    ParseObject.putObject(fixture);
    AtomicReference<TabFriendFragment> tab = new AtomicReference<>();
    AtomicReference<RequestFragment> requests = new AtomicReference<>();
    AtomicReference<FriendFragment> list = new AtomicReference<>();
    java.util.concurrent.atomic.AtomicInteger requestObservers = new java.util.concurrent.atomic.AtomicInteger();
    try (ActivityScenario<Cell411Activity> scenario = ActivityScenario.launch(Cell411Activity.class)) {
      scenario.onActivity(a -> {
        while (a.getFragmentFrame().getDepth() > 1) a.getFragmentFrame().pop();
        MainFragment main = (MainFragment) a.getFragmentFrame().peek();
        main.selectFragment(TabFriendFragment.class);
        tab.set(child(main, TabFriendFragment.class));
        tab.get().selectFragment(RequestFragment.class);
        requests.set(child(tab.get(), RequestFragment.class));
        requestObservers.set(received.countObservers());
      });
      // Serialize against view-open reads so the synthetic stale state is deterministic.
      synchronized (RelationshipRefresh.class) {
        scenario.onActivity(a -> received.add(fixtureId));
        awaitRequest(scenario, requests.get(), fixtureId, true);
        assertEquals(RequestCompletion.Outcome.COMMITTED, RequestCompletion.reconcile(
            RequestType.FriendApprove, true,
            () -> LiveQueryService.req().getRequestWatcher().resolved(fixture), RelationshipRefresh::refreshNow));
        awaitRequest(scenario, requests.get(), fixtureId, false);
        scenario.onActivity(a -> assertSame("Request view did not need navigation", requests.get(), child(tab.get(), RequestFragment.class)));
        snapshot("after-requests");
        scenario.onActivity(a -> {
          tab.get().selectFragment(FriendFragment.class);
          list.set(child(tab.get(), FriendFragment.class));
          assertEquals("Destroyed request view releases its exact observer", requestObservers.get() - 1, received.countObservers());
          friends.clear(); // Local stale-cache fixture, never persisted to Parse.
        });
        awaitFriends(scenario, list.get(), 0);
        RelationshipRefresh.refreshNow();
        awaitFriends(scenario, list.get(), canonical.size());
        scenario.onActivity(a -> assertSame("Friend view updated in place", list.get(), child(tab.get(), FriendFragment.class)));
        snapshot("after-friends");
        assertEquals("Authoritative friend membership unchanged", canonical, new TreeSet<>(friends.getRelatedIds()));
      }
    } finally {
      received.remove(fixtureId);
      synchronized (ParseObject.smCache) { ParseObject.smCache.remove(fixtureId); }
      RelationshipRefresh.refreshNow(); // Restore/cache only the actual server graph.
    }
  }

  private static <T> T child(androidx.fragment.app.Fragment parent, Class<T> type) {
    for (androidx.fragment.app.Fragment fragment : parent.getChildFragmentManager().getFragments())
      if (type.isInstance(fragment) && fragment.isAdded()) return type.cast(fragment);
    throw new AssertionError("Expected visible fragment " + type.getSimpleName());
  }
  private static boolean contains(RequestFragment fragment, String id) {
    RecyclerView recycler = fragment.requireView().findViewById(R.id.rv_requests);
    for (XItem item : ((RequestFragment.RequestListAdapter)recycler.getAdapter()).mItems)
      if (id.equals(item.getObjectId())) return true;
    return false;
  }
  private static void awaitRequest(ActivityScenario<Cell411Activity> s, RequestFragment f, String id, boolean wanted) {
    java.util.concurrent.atomic.AtomicBoolean actual = new java.util.concurrent.atomic.AtomicBoolean(!wanted);
    long end = SystemClock.uptimeMillis() + 5000;
    do { s.onActivity(a -> actual.set(contains(f,id))); if(actual.get()==wanted) return; SystemClock.sleep(50); }
    while(SystemClock.uptimeMillis()<end);
    assertEquals("Visible request row changes without navigating", wanted, actual.get());
  }
  private static void awaitFriends(ActivityScenario<Cell411Activity> s, FriendFragment f, int wanted) {
    java.util.concurrent.atomic.AtomicInteger actual = new java.util.concurrent.atomic.AtomicInteger(-1);
    long end = SystemClock.uptimeMillis() + 5000;
    do { s.onActivity(a -> actual.set(((RecyclerView)f.requireView().findViewById(R.id.rv_friends)).getAdapter().getItemCount()));
      if(actual.get()==wanted) return; SystemClock.sleep(50); } while(SystemClock.uptimeMillis()<end);
    assertEquals("Visible friend list follows canonical relation in place",wanted,actual.get());
  }
  private static void snapshot(String name) throws Exception {
    android.app.Instrumentation i = InstrumentationRegistry.getInstrumentation(); i.waitForIdleSync();
    i.getUiAutomation().waitForIdle(500,5000);
    android.view.accessibility.AccessibilityNodeInfo root=i.getUiAutomation().getRootInActiveWindow();
    assertNotNull(root);
    assertEquals("Capture only the authorized app window", "com.safearx.cell411", String.valueOf(root.getPackageName()));
    android.graphics.Bitmap bitmap=i.getUiAutomation().takeScreenshot(); assertNotNull(bitmap);
    java.io.File dir=((Context)ApplicationProvider.getApplicationContext()).getExternalFilesDir("friend-repair-proof");
    assertNotNull(dir); assertTrue(dir.isDirectory()||dir.mkdirs());
    try(java.io.FileOutputStream out=new java.io.FileOutputStream(new java.io.File(dir,name+".png"))) {
      assertTrue(bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out));
    } finally {bitmap.recycle();}
  }
}
