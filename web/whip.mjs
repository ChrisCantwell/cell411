// WHIP (WebRTC-HTTP Ingestion Protocol) push client: browser -> streaming
// provider, direct. This is the only web-native ingest path — browsers cannot
// push RTMP/RTMPS (no raw sockets), and Cell411 runs no relay by doctrine, so
// RTMP-only providers stay Android-only (docs/video-streaming.md).
//
// Key custody (the same iron rule as the Android app): the stream key travels
// only in the Authorization header of requests to the user's own provider
// endpoint. It is never included in any Cell411 request and never logged.

export function whipSupported() {
  return typeof RTCPeerConnection === "function" && typeof fetch === "function";
}

/** RFC 9725 Link headers: <stun:…>; rel="ice-server"; username=…; credential=… */
export function parseIceServers(linkHeader) {
  if (!linkHeader) return [];
  const servers = [];
  for (const entry of String(linkHeader).split(/,\s*(?=<)/)) {
    const match = entry.match(/<([^>]+)>(.*)/);
    if (!match) continue;
    const params = {};
    for (const part of match[2].split(";")) {
      const [key, ...rest] = part.split("=");
      if (!rest.length) continue;
      params[key.trim().toLowerCase()] = rest.join("=").trim().replace(/^"|"$/g, "");
    }
    if (params.rel !== "ice-server") continue;
    const server = { urls: match[1] };
    if (params.username) server.username = params.username;
    if (params.credential) server.credential = params.credential;
    servers.push(server);
  }
  return servers;
}

function gatheringComplete(pc, timeoutMs) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const check = () => { if (pc.iceGatheringState === "complete") done(); };
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

/**
 * Start a WHIP session on an existing media stream (non-trickle ICE).
 * Resolves { resource, stop() }; stop() DELETEs the session and closes WebRTC.
 * The provider keeps whatever it recorded — Cell411 deletes nothing remotely.
 */
export async function startWhip({ endpoint, token, stream, onState = () => {} }) {
  if (!whipSupported()) throw new Error("This browser cannot stream video (no WebRTC).");
  const url = String(endpoint || "").trim();
  if (!/^https?:\/\//i.test(url)) throw new Error("Enter your provider's WHIP endpoint URL (https://…).");
  const pc = new RTCPeerConnection();
  for (const track of stream.getTracks()) pc.addTrack(track, stream);
  pc.addEventListener("connectionstatechange", () => onState(pc.connectionState));
  const headers = { "Content-Type": "application/sdp" };
  const key = String(token || "").trim();
  if (key) headers.Authorization = `Bearer ${key}`;
  try {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await gatheringComplete(pc, 4000); // non-trickle: one POST with the full offer
    let response;
    try {
      response = await fetch(url, { method: "POST", headers, body: pc.localDescription.sdp });
    } catch {
      throw new Error("Could not reach the WHIP endpoint (network or CORS refused). Check the endpoint and that your provider allows browser streaming.");
    }
    if (!response.ok) {
      throw new Error(`Your provider refused the stream (HTTP ${response.status}). Check the endpoint and stream key.`);
    }
    const iceServers = parseIceServers(response.headers.get("Link"));
    if (iceServers.length) pc.setConfiguration({ iceServers });
    const answer = await response.text();
    await pc.setRemoteDescription({ type: "answer", sdp: answer });
    const location = response.headers.get("Location");
    const resource = location ? new URL(location, url).href : null;
    return {
      resource,
      async stop() {
        pc.close();
        if (!resource) return;
        try {
          await fetch(resource, { method: "DELETE", headers: key ? { Authorization: `Bearer ${key}` } : {} });
        } catch { /* the provider will expire the session on its own */ }
      },
    };
  } catch (error) {
    pc.close();
    throw error;
  }
}
