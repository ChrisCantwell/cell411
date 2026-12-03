package cell411.streaming;

import java.util.Collections;
import java.util.List;

/**
 * One streaming provider preset for the bring-your-own-RTMP video feature.
 * Provider facts (ingest servers, stream-key link, recommended encoder caps)
 * come from the bundled stream-services.json asset; the user supplies their
 * own credentials. Immutable; parsing lives in {@link StreamServices}.
 */
public final class StreamService {

  public static final class IngestServer {
    public final String name;
    /** rtmp:// or rtmps:// URL. */
    public final String url;

    public IngestServer(String name, String url) {
      this.name = name;
      this.url = url;
    }
  }

  public static final class BitrateCap {
    public final String res;
    public final Integer fps;
    public final Integer maxBitrateKbps;

    public BitrateCap(String res, Integer fps, Integer maxBitrateKbps) {
      this.res = res;
      this.fps = fps;
      this.maxBitrateKbps = maxBitrateKbps;
    }
  }

  /** Recommended encoder settings; every field may be absent. */
  public static final class EncoderProfile {
    public final Integer keyint;
    public final Integer maxVideoBitrateKbps;
    public final Integer maxAudioBitrateKbps;
    public final String profile;
    public final Integer maxFps;
    public final List<String> supportedResolutions;
    public final List<BitrateCap> bitrateMatrix;

    public EncoderProfile(Integer keyint, Integer maxVideoBitrateKbps,
        Integer maxAudioBitrateKbps, String profile, Integer maxFps,
        List<String> supportedResolutions, List<BitrateCap> bitrateMatrix) {
      this.keyint = keyint;
      this.maxVideoBitrateKbps = maxVideoBitrateKbps;
      this.maxAudioBitrateKbps = maxAudioBitrateKbps;
      this.profile = profile;
      this.maxFps = maxFps;
      this.supportedResolutions = supportedResolutions == null ? null
          : Collections.unmodifiableList(supportedResolutions);
      this.bitrateMatrix = bitrateMatrix == null ? null
          : Collections.unmodifiableList(bitrateMatrix);
    }
  }

  public final String name;
  /** Shortlist tier shown above the full list (OBS's "common" flag). */
  public final boolean common;
  public final List<String> altNames;
  /** Where the user gets their stream key; may be null. */
  public final String streamKeyLink;
  public final String moreInfoLink;
  /** At least one rtmp:// or rtmps:// ingest server. */
  public final List<IngestServer> servers;
  public final EncoderProfile recommended;
  public final List<String> supportedVideoCodecs;

  public StreamService(String name, boolean common, List<String> altNames,
      String streamKeyLink, String moreInfoLink, List<IngestServer> servers,
      EncoderProfile recommended, List<String> supportedVideoCodecs) {
    this.name = name;
    this.common = common;
    this.altNames = altNames == null ? Collections.<String>emptyList()
        : Collections.unmodifiableList(altNames);
    this.streamKeyLink = streamKeyLink;
    this.moreInfoLink = moreInfoLink;
    this.servers = Collections.unmodifiableList(servers);
    this.recommended = recommended;
    this.supportedVideoCodecs = supportedVideoCodecs == null
        ? Collections.<String>emptyList()
        : Collections.unmodifiableList(supportedVideoCodecs);
  }
}
