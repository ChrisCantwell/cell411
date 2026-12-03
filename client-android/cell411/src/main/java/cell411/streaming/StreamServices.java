package cell411.streaming;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Parses and queries the bundled stream-services.json provider list. The
 * asset is our own maintained copy of provider facts (see
 * docs/video-streaming.md); "Custom RTMP/RTMPS" is handled in the UI and is
 * deliberately not a data entry.
 */
public final class StreamServices {

  public final int formatVersion;
  private final List<StreamService> services;

  private StreamServices(int formatVersion, List<StreamService> services) {
    this.formatVersion = formatVersion;
    this.services = java.util.Collections.unmodifiableList(services);
  }

  public static StreamServices parse(String json) throws JSONException {
    JSONObject root = new JSONObject(json);
    JSONArray arr = root.getJSONArray("services");
    List<StreamService> out = new ArrayList<>();
    for (int i = 0; i < arr.length(); i++) {
      out.add(fromJson(arr.getJSONObject(i)));
    }
    return new StreamServices(root.optInt("formatVersion", 0), out);
  }

  private static StreamService fromJson(JSONObject o) throws JSONException {
    JSONArray serversJson = o.getJSONArray("servers");
    List<StreamService.IngestServer> servers = new ArrayList<>();
    for (int i = 0; i < serversJson.length(); i++) {
      JSONObject s = serversJson.getJSONObject(i);
      String url = s.getString("url");
      if (!url.regionMatches(true, 0, "rtmp:", 0, 5)
          && !url.regionMatches(true, 0, "rtmps:", 0, 6)) {
        throw new JSONException("non-RTMP server url in preset " + o.getString("name"));
      }
      servers.add(new StreamService.IngestServer(s.optString("name", "Default"), url));
    }
    if (servers.isEmpty()) {
      throw new JSONException("preset without RTMP servers: " + o.getString("name"));
    }
    List<String> altNames = strings(o.optJSONArray("altNames"));
    List<String> codecs = strings(o.optJSONArray("supportedVideoCodecs"));
    return new StreamService(o.getString("name"), o.optBoolean("common", false),
        altNames, o.optString("streamKeyLink", null), o.optString("moreInfoLink", null),
        servers, profile(o.optJSONObject("recommended")), codecs);
  }

  private static StreamService.EncoderProfile profile(JSONObject r) throws JSONException {
    if (r == null) return null;
    List<String> resolutions = strings(r.optJSONArray("supportedResolutions"));
    List<StreamService.BitrateCap> matrix = new ArrayList<>();
    JSONArray m = r.optJSONArray("bitrateMatrix");
    if (m != null) {
      for (int i = 0; i < m.length(); i++) {
        JSONObject b = m.optJSONObject(i);
        if (b == null) continue;
        matrix.add(new StreamService.BitrateCap(b.optString("res", null),
            b.has("fps") ? b.getInt("fps") : null,
            b.has("maxBitrateKbps") ? b.getInt("maxBitrateKbps") : null));
      }
    }
    return new StreamService.EncoderProfile(
        r.has("keyint") ? r.getInt("keyint") : null,
        r.has("maxVideoBitrateKbps") ? r.getInt("maxVideoBitrateKbps") : null,
        r.has("maxAudioBitrateKbps") ? r.getInt("maxAudioBitrateKbps") : null,
        r.optString("profile", null),
        r.has("maxFps") ? r.getInt("maxFps") : null,
        resolutions,
        matrix.isEmpty() ? null : matrix);
  }

  private static List<String> strings(JSONArray a) throws JSONException {
    if (a == null) return null;
    List<String> out = new ArrayList<>();
    for (int i = 0; i < a.length(); i++) out.add(a.getString(i));
    return out;
  }

  /** Full list, common tier first (the asset's stored order). */
  public List<StreamService> all() {
    return services;
  }

  public List<StreamService> common() {
    List<StreamService> out = new ArrayList<>();
    for (StreamService s : services) if (s.common) out.add(s);
    return out;
  }

  /** Exact name lookup; null when absent (Custom is never in the data). */
  public StreamService find(String name) {
    if (name == null) return null;
    for (StreamService s : services) if (s.name.equals(name)) return s;
    return null;
  }

  /** Case-insensitive substring search over names and alt names. */
  public List<StreamService> search(String query) {
    List<StreamService> out = new ArrayList<>();
    if (query == null || query.trim().isEmpty()) return out;
    String q = query.toLowerCase(Locale.ROOT).trim();
    for (StreamService s : services) {
      if (s.name.toLowerCase(Locale.ROOT).contains(q)) {
        out.add(s);
        continue;
      }
      for (String alt : s.altNames) {
        if (alt.toLowerCase(Locale.ROOT).contains(q)) {
          out.add(s);
          break;
        }
      }
    }
    return out;
  }
}
