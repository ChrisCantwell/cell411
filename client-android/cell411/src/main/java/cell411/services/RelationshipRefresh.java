package cell411.services;

import com.parse.Parse;
import cell411.logic.LiveQueryService;
import cell411.logic.RelationWatcher;
import cell411.utils.concurrent.ThreadUtil;
import cell411.utils.io.TimeLog;
import java.io.ByteArrayOutputStream;

/** Use the same authenticated relations graph as the web client, never a guessed friend add. */
public final class RelationshipRefresh {
  private RelationshipRefresh() {}

  public static synchronized void refreshNow() {
    if (Parse.getCurrentUser() == null) throw new IllegalStateException("No signed-in user");
    LiveQueryService live = LiveQueryService.req();
    RelationWatcher relations = live.getRelationWatcher();
    relations.loadFromNet(new TimeLog(new ByteArrayOutputStream()));
    relations.saveToCache();
    live.getCache(true).createSubscription();
  }

  public static void refreshInBackground(Runnable redraw) {
    ThreadUtil.onExec(() -> {
      try { refreshNow(); }
      catch (RuntimeException unavailable) {
        // Keep the last known graph offline. A future explicit view open or
        // successful request retries; never erase friendships on read failure.
      } finally { ThreadUtil.onMain(redraw); }
    });
  }
}
