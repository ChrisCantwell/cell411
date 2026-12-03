// Standalone recording via MediaRecorder, and the shared "recording finished"
// local-media step. video/mp4 where the browser supports it (Safari, recent
// Chromium), video/webm everywhere else — always feature-detected, never
// assumed. Recordings never upload anywhere (docs/web-media.md).

import { humanSize, saveToDevice } from "./local-media.mjs";

const MIME_CANDIDATES = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

export function pickRecorderMime() {
  if (typeof MediaRecorder === "undefined") return null;
  for (const candidate of MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(candidate)) return candidate;
    } catch { /* an unusual implementation; try the next candidate */ }
  }
  return null;
}

export function extForMime(mime) {
  return String(mime || "").startsWith("video/mp4") ? "mp4" : "webm";
}

/**
 * Record an existing stream (standalone camera or a live stream).
 * Returns { mimeType, stop, finished } where finished resolves to a File.
 */
export function startRecorder(stream, { prefix = "recording", mimeType } = {}) {
  const mime = mimeType || pickRecorderMime();
  if (!mime || typeof MediaRecorder === "undefined") throw new Error("This browser cannot record video.");
  const recorder = new MediaRecorder(stream, { mimeType: mime });
  const chunks = [];
  recorder.addEventListener("dataavailable", (event) => {
    if (event.data && event.data.size) chunks.push(event.data);
  });
  const finished = new Promise((resolve, reject) => {
    recorder.addEventListener("stop", () => {
      const type = recorder.mimeType || mime;
      const blob = new Blob(chunks, { type });
      if (!blob.size) { reject(new Error("No video was recorded.")); return; }
      resolve(new File([blob], `${prefix}-${Date.now()}.${extForMime(type)}`, { type }));
    });
    recorder.addEventListener("error", (event) => reject(event.error || new Error("Recording failed.")));
  });
  recorder.start(1000);
  return {
    mimeType: recorder.mimeType || mime,
    stop() { if (recorder.state !== "inactive") recorder.stop(); },
    finished,
  };
}

let active = false;

function cameraError(error) {
  if (error && error.name === "NotAllowedError") return "Camera or microphone permission was denied. Allow access and try again.";
  if (error && error.name === "NotFoundError") return "No camera or microphone was found on this device.";
  if (error && error.name === "NotReadableError") return "The camera or microphone is busy in another app. Close it there and try again.";
  return "Could not open the camera and microphone.";
}

function clock(seconds) {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Modal standalone recorder. null means cancel/escape; nothing is kept. */
export async function recordVideo() {
  if (active) throw new Error("Finish the open recording first.");
  active = true;
  const dialog = document.createElement("dialog");
  dialog.className = "photo-editor";
  dialog.setAttribute("aria-labelledby", "recorder-title");
  dialog.innerHTML = `
    <h2 id="recorder-title">Record video</h2>
    <p id="recorder-help">Video and audio stay on this device until you share them. Choose Start recording to begin.</p>
    <div class="photo-editor-stage"><video aria-label="Recording preview" aria-describedby="recorder-help" autoplay playsinline muted></video></div>
    <p role="status" aria-live="polite" class="photo-editor-status">Opening camera…</p>
    <div class="photo-editor-actions">
      <button type="button" data-action="start" disabled>Start recording</button>
      <button type="button" data-action="stop" hidden>Stop recording</button>
      <button type="button" data-action="cancel">Cancel</button>
    </div>`;
  document.body.append(dialog);
  let stream = null, recorder = null, timer = 0, elapsed = 0, finished = false;
  const status = dialog.querySelector('[role="status"]');
  const video = dialog.querySelector("video");
  const startButton = dialog.querySelector('[data-action="start"]');
  const stopButton = dialog.querySelector('[data-action="stop"]');
  const cancelButton = dialog.querySelector('[data-action="cancel"]');
  const previousFocus = document.activeElement;
  let settle;
  const answer = new Promise((resolve) => { settle = resolve; });

  function stopStream() {
    clearInterval(timer);
    if (stream) for (const track of stream.getTracks()) track.stop();
    stream = null;
    video.srcObject = null;
  }
  function close(result) {
    if (finished) return;
    finished = true;
    stopStream();
    dialog.close();
    dialog.remove();
    active = false;
    if (previousFocus && previousFocus.isConnected) previousFocus.focus();
    settle(result);
  }
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (recorder) {
      if (!confirm("Discard this recording?")) return;
      close(null);
      return;
    }
    close(null);
  });
  dialog.addEventListener("click", async (event) => {
    const action = event.target.closest("button")?.dataset.action;
    if (action === "cancel") {
      if (recorder && !confirm("Discard this recording?")) return;
      return close(null);
    }
    if (action === "start" && stream && !recorder) {
      try {
        recorder = startRecorder(stream, { prefix: "recording" });
      } catch (error) {
        status.textContent = error.message;
        return;
      }
      elapsed = 0;
      status.textContent = "Recording… 00:00";
      timer = setInterval(() => {
        elapsed += 1;
        status.textContent = `Recording… ${clock(elapsed)}`;
      }, 1000);
      startButton.hidden = true;
      stopButton.hidden = false;
      stopButton.focus({ preventScroll: true });
      return;
    }
    if (action === "stop" && recorder) {
      stopButton.disabled = true;
      cancelButton.disabled = true;
      status.textContent = "Preparing recording…";
      const current = recorder;
      recorder = null;
      current.stop();
      try {
        const file = await current.finished;
        if (!finished) close(file);
      } catch (error) {
        if (finished) return;
        stopButton.hidden = true;
        startButton.hidden = false;
        startButton.disabled = false;
        cancelButton.disabled = false;
        stopButton.disabled = false;
        status.textContent = error.message || "Recording failed.";
      }
    }
  });
  dialog.tabIndex = -1;
  dialog.showModal();
  dialog.focus({ preventScroll: true });
  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
      if (finished) { stopStream(); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});
      if (!pickRecorderMime()) throw new Error("This browser cannot record video.");
      startButton.disabled = false;
      status.textContent = "Ready. Choose Start recording when you are framed.";
      startButton.focus({ preventScroll: true });
    } catch (error) {
      if (finished) return;
      status.textContent = cameraError(error);
      cancelButton.focus({ preventScroll: true });
    }
  })();
  return answer;
}

let finishing = false;

/**
 * The local-media step for one finished recording: Save to your device is the
 * primary action. `kept` reflects whether the opt-in browser copy was stored.
 */
export async function finishRecording(file, { kept = false } = {}) {
  if (finishing) return;
  finishing = true;
  const dialog = document.createElement("dialog");
  dialog.className = "photo-editor";
  dialog.setAttribute("aria-labelledby", "finish-title");
  dialog.innerHTML = `
    <h2 id="finish-title">Your recording</h2>
    <p>${file.name} · ${humanSize(file.size)}</p>
    <p role="status" aria-live="polite" class="photo-editor-status">${kept ? "Kept in this browser — manage it on the Media screen." : "This recording is not stored in this browser."}</p>
    <div class="photo-editor-actions">
      <button type="button" class="save-device" data-action="save">Save to your device</button>
      <button type="button" data-action="close">${kept ? "Done" : "Discard"}</button>
    </div>`;
  document.body.append(dialog);
  const status = dialog.querySelector('[role="status"]');
  const saveButton = dialog.querySelector('[data-action="save"]');
  let done = false;
  const answer = new Promise((resolve) => {
    const close = () => {
      if (done) return;
      done = true;
      finishing = false;
      dialog.close();
      dialog.remove();
      resolve();
    };
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
    dialog.addEventListener("click", async (event) => {
      const action = event.target.closest("button")?.dataset.action;
      if (action === "close") return close();
      if (action === "save") {
        saveButton.disabled = true;
        try {
          const how = await saveToDevice(file, file.name);
          if (how === "canceled") { saveButton.disabled = false; return; }
          saveButton.textContent = "Saved to your device";
          status.textContent = kept
            ? "Saved to your device, and kept in this browser."
            : "Saved to your device.";
        } catch (error) {
          saveButton.disabled = false;
          status.textContent = error.message || "Could not save the recording.";
        }
      }
    });
  });
  dialog.tabIndex = -1;
  dialog.showModal();
  dialog.focus({ preventScroll: true });
  return answer;
}
