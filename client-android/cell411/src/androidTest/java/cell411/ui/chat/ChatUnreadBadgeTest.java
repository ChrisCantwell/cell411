package cell411.ui.chat;

import android.view.LayoutInflater;
import android.view.View;
import android.widget.TextView;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import com.safearx.cell411.R;
import java.util.HashMap;
import java.util.Map;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class ChatUnreadBadgeTest {
  @Test public void perRoomCountsRejectMissingTotalsAndLayoutsExposeBadges() {
    Map<String, Object> raw = new HashMap<>();
    Map<String, Object> rooms = new HashMap<>();
    rooms.put("room-a", 2);
    rooms.put("room-b", 0);
    raw.put("total", 2);
    raw.put("rooms", rooms);
    ChatUnreadState state = ChatUnreadState.parse(raw);
    assertEquals(2, state.total);
    assertEquals(Integer.valueOf(2), state.rooms.get("room-a"));
    assertFalse(state.rooms.containsKey("room-b"));
    try { ChatUnreadState.parse(new HashMap<>()); fail("missing total"); }
    catch (IllegalStateException expected) {}
    View row = LayoutInflater.from(ApplicationProvider.getApplicationContext())
      .inflate(R.layout.cell_chat_room, null, false);
    TextView badge = row.findViewById(R.id.txt_room_unread);
    assertEquals(View.GONE, badge.getVisibility());
    View tabs = LayoutInflater.from(ApplicationProvider.getApplicationContext())
      .inflate(R.layout.tab_bar, null, false);
    assertEquals(View.GONE, tabs.findViewById(R.id.txt_tab_chat_unread).getVisibility());
  }
}
