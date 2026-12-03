#!/usr/bin/env node
// Generates client-android/cell411/src/main/assets/stream-services.json from a
// copy of OBS Studio's public rtmp-services data file (services.json, format
// v5). Provider facts (names, ingest URLs, key links, recommended encoder
// caps) are derived from that public data; this is our own maintained copy in
// our own schema, not vendored OBS code. Usage:
//   node tools/generate-stream-services.mjs <path-to-services.json>
import fs from "node:fs";

const src = process.argv[2];
if (!src) { console.error("usage: generate-stream-services.mjs <services.json>"); process.exit(1); }
const raw = fs.readFileSync(src, "utf8");
const body = raw.slice(raw.indexOf("{")).replace(/\s*<<<END_EXTERNAL_UNTRUSTED_CONTENT[\s\S]*$/, "");
const up = JSON.parse(body);

const services = [];
for (const s of up.services || []) {
  const servers = (s.servers || [])
    .filter(x => /^rtmps?:/i.test(x.url || ""))
    .map(x => ({ name: x.name || "Default", url: x.url }));
  if (servers.length === 0) continue; // not RTMP-pushable (HLS/WHIP output etc.)
  const r = s.recommended || {};
  const rec = {};
  if (r.keyint !== undefined) rec.keyint = r.keyint;
  if (r["max video bitrate"] !== undefined) rec.maxVideoBitrateKbps = r["max video bitrate"];
  if (r["max audio bitrate"] !== undefined) rec.maxAudioBitrateKbps = r["max audio bitrate"];
  if (r.profile !== undefined) rec.profile = r.profile;
  if (r["max fps"] !== undefined) rec.maxFps = r["max fps"];
  if (Array.isArray(r["supported resolutions"])) rec.supportedResolutions = r["supported resolutions"];
  if (Array.isArray(r["bitrate matrix"])) rec.bitrateMatrix = r["bitrate matrix"].map(b => ({ res: b.res, fps: b.fps, maxBitrateKbps: b["max bitrate"] }));
  const out = { name: s.name, common: !!s.common, servers };
  if (Array.isArray(s.alt_names) && s.alt_names.length) out.altNames = s.alt_names;
  if (s.stream_key_link) out.streamKeyLink = s.stream_key_link;
  if (s.more_info_link) out.moreInfoLink = s.more_info_link;
  if (Object.keys(rec).length) out.recommended = rec;
  if (Array.isArray(s["supported video codecs"]) && s["supported video codecs"].length) out.supportedVideoCodecs = s["supported video codecs"];
  services.push(out);
}
services.sort((a, b) => (b.common - a.common) || a.name.localeCompare(b.name));

// Hand-maintained additions/overrides (our own measured facts, e.g. providers
// missing upstream). Same-name entries override upstream; new names append.
const extrasPath = "tools/stream-services-extras.json";
if (fs.existsSync(extrasPath)) {
  const extras = JSON.parse(fs.readFileSync(extrasPath, "utf8"));
  for (const e of extras.services || []) {
    const servers = (e.servers || []).filter(x => /^rtmps?:/i.test(x.url || ""));
    if (!e.name || servers.length === 0) throw new Error("bad extras entry: " + e.name);
    const entry = { name: e.name, common: !!e.common, servers };
    if (e.altNames) entry.altNames = e.altNames;
    if (e.streamKeyLink) entry.streamKeyLink = e.streamKeyLink;
    if (e.moreInfoLink) entry.moreInfoLink = e.moreInfoLink;
    if (e.recommended) entry.recommended = e.recommended;
    if (e.supportedVideoCodecs) entry.supportedVideoCodecs = e.supportedVideoCodecs;
    const idx = services.findIndex(s => s.name === e.name);
    if (idx >= 0) services[idx] = entry; else services.push(entry);
  }
  services.sort((a, b) => (b.common - a.common) || a.name.localeCompare(b.name));
}

const doc = {
  formatVersion: 1,
  generatedFrom: "obs-studio plugins/rtmp-services/data/services.json (format v5) public data file; our own maintained copy in our own schema (provider facts only, no OBS code)",
  generatedAt: "2026-11-28",
  services,
};
const dest = "client-android/cell411/src/main/assets/stream-services.json";
fs.mkdirSync("client-android/cell411/src/main/assets", { recursive: true });
fs.writeFileSync(dest, JSON.stringify(doc, null, 2) + "\n");
console.log("wrote", dest, "services:", services.length, "common:", services.filter(s => s.common).map(s => s.name).join(", "));
