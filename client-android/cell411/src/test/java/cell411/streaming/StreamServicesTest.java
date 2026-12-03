package cell411.streaming;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import org.junit.Test;

/**
 * Exercises the real bundled stream-services.json asset through the parser.
 * Counts are pinned deliberately: regenerating the asset from a newer upstream
 * data file is a reviewed change and should update these numbers on purpose.
 */
public class StreamServicesTest {

  private static StreamServices load() throws Exception {
    byte[] raw = Files.readAllBytes(Paths.get("src/main/assets/stream-services.json"));
    return StreamServices.parse(new String(raw, StandardCharsets.UTF_8));
  }

  @Test
  public void assetFormatVersionIs1() throws Exception {
    assertEquals(1, load().formatVersion);
  }

  @Test
  public void allRtmpPushableServicesParse() throws Exception {
    assertEquals(74, load().all().size());
  }

  @Test
  public void commonTierHasTheKnownServices() throws Exception {
    List<StreamService> common = load().common();
    assertEquals(6, common.size());
    List<String> names = new ArrayList<>();
    for (StreamService s : common) names.add(s.name);
    for (String expected : Arrays.asList("Twitch", "YouTube - RTMPS",
        "Facebook Live", "Restream.io", "Twitter", "Odysee")) {
      assertTrue("missing common service " + expected, names.contains(expected));
    }
  }

  @Test
  public void odyseePresetMatchesMeasuredIngest() throws Exception {
    StreamService odysee = load().find("Odysee");
    assertNotNull(odysee);
    assertTrue(odysee.common);
    assertEquals("rtmp://whip.odysee.live/live", odysee.servers.get(0).url);
  }

  @Test
  public void everyPresetHasAnRtmpServer() throws Exception {
    for (StreamService s : load().all()) {
      assertFalse("no servers for " + s.name, s.servers.isEmpty());
      for (StreamService.IngestServer srv : s.servers) {
        String u = srv.url.toLowerCase();
        assertTrue("non-rtmp url in " + s.name + ": " + srv.url,
            u.startsWith("rtmp://") || u.startsWith("rtmps://"));
      }
    }
  }

  @Test
  public void youtubeHasTlsPrimaryAndLegacyFallback() throws Exception {
    StreamService yt = load().find("YouTube - RTMPS");
    assertNotNull(yt);
    List<String> urls = new ArrayList<>();
    for (StreamService.IngestServer s : yt.servers) urls.add(s.url);
    assertTrue(urls.contains("rtmps://a.rtmps.youtube.com:443/live2"));
    assertTrue(urls.contains("rtmp://a.rtmp.youtube.com/live2"));
  }

  @Test
  public void twitchEncoderCapsParse() throws Exception {
    StreamService tw = load().find("Twitch");
    assertNotNull(tw);
    assertNotNull(tw.recommended);
    assertEquals(Integer.valueOf(2), tw.recommended.keyint);
    assertEquals(Integer.valueOf(6000), tw.recommended.maxVideoBitrateKbps);
    assertEquals(Integer.valueOf(320), tw.recommended.maxAudioBitrateKbps);
  }

  @Test
  public void facebookBitrateMatrixParses() throws Exception {
    StreamService.EncoderProfile rec = load().find("Facebook Live").recommended;
    assertNotNull(rec);
    assertNotNull(rec.bitrateMatrix);
    assertTrue(rec.bitrateMatrix.size() >= 8);
    assertEquals("640x360", rec.bitrateMatrix.get(0).res);
    assertEquals(Integer.valueOf(1000), rec.bitrateMatrix.get(0).maxBitrateKbps);
  }

  @Test
  public void searchMatchesNamesAndAltNames() throws Exception {
    StreamServices all = load();
    List<StreamService> hit = all.search("gaming");
    boolean found = false;
    for (StreamService s : hit) if (s.name.equals("YouTube - RTMPS")) found = true;
    assertTrue("alt-name search should find YouTube - RTMPS", found);
  }

  @Test
  public void streamKeyLinkSurvivesForCommonServices() throws Exception {
    assertNotNull(load().find("Twitch").streamKeyLink);
    assertNotNull(load().find("YouTube - RTMPS").streamKeyLink);
  }

  @Test
  public void customIsDeliberatelyNotInData() throws Exception {
    assertNull(load().find("Custom RTMP"));
    assertNull(load().find("Custom RTMPS"));
  }
}
