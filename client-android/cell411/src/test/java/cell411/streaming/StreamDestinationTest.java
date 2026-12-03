package cell411.streaming;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.junit.Test;

/**
 * Destination validation and the key-custody rule at unit level: secret values
 * must be impossible to leak through toString()/redacted helpers, which are
 * the accidental-logging paths.
 */
public class StreamDestinationTest {

  private static StreamDestination ok() {
    return new StreamDestination("Odysee", "rtmp://whip.odysee.live/live",
        "SECRET-KEY-123", null, null, null, false);
  }

  @Test
  public void validDestinationConstructs() {
    StreamDestination d = ok();
    assertNull(d.validate());
  }

  @Test
  public void pushUrlAppendsKeyAsStreamName() {
    assertEquals("rtmp://whip.odysee.live/live/SECRET-KEY-123", ok().pushUrl());
  }

  @Test
  public void trailingSlashesCollapseBeforeKeyAppend() {
    StreamDestination d = new StreamDestination("Custom RTMP/RTMPS",
        "rtmps://ingest.example.com:443/app//", "k", null, null, null, false);
    assertEquals("rtmps://ingest.example.com:443/app/k", d.pushUrl());
  }

  @Test
  public void missingKeyIsRejected() {
    assertEquals("stream key is required",
        StreamDestination.validate("Odysee", "rtmp://whip.odysee.live/live", "  "));
    assertEquals("stream key is required",
        StreamDestination.validate("Odysee", "rtmp://whip.odysee.live/live", null));
  }

  @Test
  public void missingOrWrongSchemeIsRejected() {
    assertEquals("ingest URL is required",
        StreamDestination.validate("Custom", null, "k"));
    String reason = StreamDestination.validate("Custom", "https://example.com/live", "k");
    assertNotNull(reason);
    assertTrue(reason.contains("rtmp://"));
  }

  @Test
  public void missingProviderIsRejected() {
    assertEquals("provider is required",
        StreamDestination.validate("  ", "rtmp://h/app", "k"));
  }

  @Test
  public void constructorRejectsInvalid() {
    try {
      new StreamDestination("X", "file:///tmp/x", "k", null, null, null, false);
      fail("expected IllegalArgumentException");
    } catch (IllegalArgumentException expected) {
      assertTrue(expected.getMessage().contains("rtmp"));
    }
  }

  @Test
  public void toStringNeverLeaksSecrets() {
    StreamDestination d = new StreamDestination("Odysee", "rtmp://whip.odysee.live/live",
        "SECRET-KEY-123", "user1", "SECRET-PASS-456", "https://odysee.com/x", true);
    String s = d.toString();
    assertFalse(s.contains("SECRET-KEY-123"));
    assertFalse(s.contains("SECRET-PASS-456"));
    assertTrue(s.contains("<redacted>"));
  }

  @Test
  public void redactedPushUrlHidesKeyButKeepsHost() {
    String r = ok().redactedPushUrl();
    assertEquals("rtmp://whip.odysee.live/live/<key>", r);
    assertFalse(r.contains("SECRET-KEY-123"));
  }

  @Test
  public void optionalFieldsStayOptional() {
    StreamDestination d = ok();
    assertNull(d.username);
    assertNull(d.password);
    assertNull(d.watchUrl);
    assertFalse(d.saveLocalCopy);
  }
}
