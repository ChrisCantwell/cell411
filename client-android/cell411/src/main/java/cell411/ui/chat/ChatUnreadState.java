package cell411.ui.chat;

import com.parse.ParseCloud;

import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/** Session-scoped unread counts from chatUnreadState. Never invents a zero on failure. */
public final class ChatUnreadState {
  public final int total;
  public final Map<String, Integer> rooms;

  ChatUnreadState(int total, Map<String, Integer> rooms) {
    this.total = total;
    this.rooms = rooms;
  }

  public static ChatUnreadState fetch() throws Exception {
    Map<String, Object> result = ParseCloud.run("chatUnreadState", new HashMap<>());
    return parse(result);
  }

  @SuppressWarnings("unchecked")
  public static ChatUnreadState parse(Map<String, Object> result) {
    if (result == null) throw new IllegalStateException("Unread count unavailable");
    Object totalValue = result.get("total");
    if (!(totalValue instanceof Number) || ((Number) totalValue).intValue() < 0)
      throw new IllegalStateException("Unread count unavailable");
    Map<String, Integer> rooms = new HashMap<>();
    Object raw = result.get("rooms");
    if (raw instanceof Map) {
      for (Map.Entry<?, ?> entry : ((Map<?, ?>) raw).entrySet()) {
        if (!(entry.getKey() instanceof String) || !(entry.getValue() instanceof Number)) continue;
        int count = ((Number) entry.getValue()).intValue();
        if (count > 0) rooms.put((String) entry.getKey(), count);
      }
    }
    return new ChatUnreadState(((Number) totalValue).intValue(), Collections.unmodifiableMap(rooms));
  }
}
