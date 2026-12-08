package cell411.push;

import org.junit.Test;

import java.util.HashMap;
import java.util.Map;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/** Deterministic JVM tests for the data-only FCM payload contract. */
public class PushPayloadTest
{
  private static Map<String, String> validMap()
  {
    Map<String, String> map = new HashMap<>();
    map.put(PushContract.KEY_CLASS_NAME, "Alert");
    map.put(PushContract.KEY_OBJECT_ID, "abc123");
    map.put(PushContract.KEY_USER_ID, "user1");
    map.put(PushContract.KEY_SERVER_URL, "https://mail.getcell411.com/parse/");
    map.put(PushContract.KEY_EVENT_ID, "evt9");
    return map;
  }

  @Test
  public void validPayloadParses()
  {
    PushPayload payload = PushPayload.from(validMap());
    assertTrue(payload != null);
    if (payload != null) {
      assertEquals("Alert", payload.className);
      assertEquals("abc123", payload.objectId);
      assertEquals("user1", payload.userId);
      assertEquals("https://mail.getcell411.com/parse/", payload.serverUrl);
      assertEquals("evt9", payload.eventId);
    }
  }

  @Test
  public void rideClassesGetGenericPrivacySafeMessages()
  {
    Map<String, String> map = validMap();
    map.put(PushContract.KEY_CLASS_NAME, PushContract.CLASS_RIDE_REQUEST);
    PushPayload request = PushPayload.from(map);
    assertTrue(request != null);
    if (request != null) {
      assertEquals("Ride request", request.genericMessage());
      assertEquals("obj:RideRequest:abc123", request.dedupKey());
    }
    map.put(PushContract.KEY_CLASS_NAME, PushContract.CLASS_RIDE_RESPONSE);
    PushPayload response = PushPayload.from(map);
    assertTrue(response != null);
    if (response != null) {
      assertEquals("Ride offer", response.genericMessage());
    }
    map.put(PushContract.KEY_CLASS_NAME, PushContract.CLASS_ADDITIONAL_NOTE_4_RIDE);
    PushPayload note = PushPayload.from(map);
    assertTrue(note != null);
    if (note != null) {
      assertEquals("Ride message", note.genericMessage());
    }
    map.put(PushContract.KEY_CLASS_NAME, "SomethingNew");
    PushPayload unknown = PushPayload.from(map);
    assertTrue(unknown != null);
    if (unknown != null) {
      assertEquals("Update", unknown.genericMessage());
    }
  }

  @Test
  public void eventIsOptional()
  {
    Map<String, String> map = validMap();
    map.remove(PushContract.KEY_EVENT_ID);
    PushPayload payload = PushPayload.from(map);
    assertTrue(payload != null);
    if (payload != null) {
      assertNull(payload.eventId);
    }
  }

  @Test
  public void missingRequiredKeyRejected()
  {
    for (String key : new String[]{PushContract.KEY_CLASS_NAME,
                                   PushContract.KEY_OBJECT_ID,
                                   PushContract.KEY_USER_ID,
                                   PushContract.KEY_SERVER_URL}) {
      Map<String, String> map = validMap();
      map.remove(key);
      assertNull("missing " + key + " must reject", PushPayload.from(map));
    }
  }

  @Test
  public void blankRequiredValueRejected()
  {
    Map<String, String> map = validMap();
    map.put(PushContract.KEY_USER_ID, "   ");
    assertNull(PushPayload.from(map));
    assertNull(PushPayload.from(null));
  }

  @Test
  public void extraKeysIgnored()
  {
    Map<String, String> map = validMap();
    map.put("ownerName", "Alice");
    map.put("message", "help me at 5th and main");
    PushPayload payload = PushPayload.from(map);
    assertTrue(payload != null); // private keys are simply not read
  }

  @Test
  public void serverMatchNormalizesTrailingSlashAndCase()
  {
    PushPayload payload = PushPayload.from(validMap());
    assertTrue(payload != null);
    if (payload != null) {
      assertTrue(payload.matchesServer("https://mail.getcell411.com/parse/"));
      assertTrue(payload.matchesServer("https://MAIL.getcell411.com/parse"));
      assertTrue(payload.matchesServer("https://MAIL.getcell411.com/parse///"));
      assertFalse(payload.matchesServer("https://evil.example.com/parse/"));
      assertFalse(payload.matchesServer(null));
    }
  }

  @Test
  public void sameServerHelperHandlesNulls()
  {
    assertTrue(PushContract.sameServer(null, null));
    assertFalse(PushContract.sameServer(null, "https://mail.getcell411.com/parse"));
    assertTrue(PushContract.sameServer("HTTPS://x.example.com/PARSE",
                                       "https://x.example.com/parse/"));
  }

  @Test
  public void serverMismatchRejected()
  {
    Map<String, String> map = validMap();
    map.put(PushContract.KEY_SERVER_URL, "https://other.example.com/parse/");
    PushPayload payload = PushPayload.from(map);
    assertTrue(payload != null);
    if (payload != null) {
      assertFalse(payload.matchesServer("https://mail.getcell411.com/parse/"));
    }
  }

  @Test
  public void productionAliasesMatchButOtherOriginsRemainRejected()
  {
    assertTrue(PushContract.sameServer("https://app.cell411.org/parse/", "https://mail.getcell411.com/parse/"));
    assertFalse(PushContract.sameServer("http://app.cell411.org/parse", "https://mail.getcell411.com/parse"));
    assertFalse(PushContract.sameServer("https://app.cell411.org:444/parse", "https://mail.getcell411.com/parse"));
    assertFalse(PushContract.sameServer("https://app.cell411.org/other", "https://mail.getcell411.com/parse"));
    assertFalse(PushContract.sameServer("https://app.cell411.org.evil.invalid/parse", "https://mail.getcell411.com/parse"));
  }

  @Test
  public void userMatchRequiresExactId()
  {
    PushPayload payload = PushPayload.from(validMap());
    assertTrue(payload != null);
    if (payload != null) {
      assertTrue(payload.matchesUser("user1"));
      assertFalse(payload.matchesUser("user2"));
      assertFalse(payload.matchesUser(null));
    }
  }

  @Test
  public void dedupKeyIsObjectIdentity()
  {
    PushPayload payload = PushPayload.from(validMap());
    assertTrue(payload != null);
    if (payload != null) {
      assertEquals(PushContract.OBJECT_KEY_PREFIX + "Alert:abc123",
                   payload.dedupKey());
    }
  }

  @Test
  public void registerAndUnregisterParamsConform()
  {
    Map<String, Object> reg =
      PushContract.registerParams("tok", "dev");
    assertEquals(2, reg.size());
    assertEquals("tok", reg.get(PushContract.PARAM_TOKEN));
    assertEquals("dev", reg.get(PushContract.PARAM_DEVICE_ID));
    Map<String, Object> unreg = PushContract.unregisterParams("dev");
    assertEquals(1, unreg.size());
    assertEquals("dev", unreg.get(PushContract.PARAM_DEVICE_ID_ONLY));
  }

  @Test
  public void genericMessageNeverContainsPayloadData()
  {
    PushPayload payload = PushPayload.from(validMap());
    assertTrue(payload != null);
    if (payload != null) {
      for (String text : new String[]{payload.genericTitle(),
                                      payload.genericMessage()}) {
        assertFalse(text.contains("abc123"));
        assertFalse(text.contains("user1"));
        assertFalse(text.contains("evt9"));
      }
    }
  }
}
