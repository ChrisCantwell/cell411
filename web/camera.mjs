// In-app camera capture (getUserMedia). Returns a JPEG File of the captured
// frame, or null when the user cancels. The capture feeds the shared photo
// crop editor (photo-editor.mjs) exactly like a picked file does; the caller
// owns the local-media duty (docs/web-media.md).

let active = false;

export function cameraSupported() {
  return Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function");
}

function snap(video) {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, video.videoWidth);
    canvas.height = Math.max(1, video.videoHeight);
    canvas.getContext("2d").drawImage(video, 0, 0);
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not prepare that photo."))), "image/jpeg", 0.9);
  });
}

function cameraError(error) {
  if (error && error.name === "NotAllowedError") return "Camera permission was denied. Allow camera access and try again, or use Device camera / choose a file.";
  if (error && error.name === "NotFoundError") return "No camera was found on this device. Use Device camera or choose a file instead.";
  if (error && error.name === "NotReadableError") return "The camera is busy in another app. Close it there and try again, or choose a file.";
  return "Could not open the camera. Use Device camera or choose a file instead.";
}

/** Modal capture dialog. null means cancel; no network request is made here. */
export async function takePhoto() {
  if (active) throw new Error("Finish the open camera first.");
  active = true;
  const dialog = document.createElement("dialog");
  dialog.className = "photo-editor";
  dialog.setAttribute("aria-labelledby", "camera-title");
  dialog.innerHTML = `
    <h2 id="camera-title">Take photo</h2>
    <p id="camera-help">Point the camera, then choose Take photo. Nothing uploads until you send it.</p>
    <div class="photo-editor-stage">
      <video aria-label="Camera preview" aria-describedby="camera-help" autoplay playsinline muted></video>
      <img alt="Captured photo preview" hidden>
    </div>
    <p role="status" aria-live="polite" class="photo-editor-status">Opening camera…</p>
    <div class="photo-editor-actions">
      <button type="button" data-action="snap" disabled>Take photo</button>
      <button type="button" data-action="use" hidden>Use photo</button>
      <button type="button" data-action="retake" hidden>Retake</button>
      <button type="button" data-action="cancel">Cancel</button>
    </div>`;
  document.body.append(dialog);
  let stream = null, capture = null, captureUrl = null, finished = false;
  const status = dialog.querySelector('[role="status"]');
  const video = dialog.querySelector("video");
  const image = dialog.querySelector("img");
  const snapButton = dialog.querySelector('[data-action="snap"]');
  const useButton = dialog.querySelector('[data-action="use"]');
  const retakeButton = dialog.querySelector('[data-action="retake"]');
  const previousFocus = document.activeElement;
  let settle;
  const answer = new Promise((resolve) => { settle = resolve; });

  function stopStream() {
    if (stream) for (const track of stream.getTracks()) track.stop();
    stream = null;
    video.srcObject = null;
  }
  function close(result) {
    if (finished) return;
    finished = true;
    stopStream();
    if (captureUrl) URL.revokeObjectURL(captureUrl);
    dialog.close();
    dialog.remove();
    video.removeAttribute("src");
    active = false;
    if (previousFocus && previousFocus.isConnected) previousFocus.focus();
    settle(result);
  }
  function previewState() {
    capture = null;
    if (captureUrl) URL.revokeObjectURL(captureUrl);
    captureUrl = null;
    image.hidden = true;
    image.removeAttribute("src");
    video.hidden = false;
    snapButton.hidden = false;
    snapButton.disabled = !stream;
    useButton.hidden = true;
    retakeButton.hidden = true;
  }
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(null); });
  dialog.addEventListener("click", async (event) => {
    const action = event.target.closest("button")?.dataset.action;
    if (action === "cancel") return close(null);
    if (action === "retake") { previewState(); status.textContent = "Ready for another try."; snapButton.focus({ preventScroll: true }); return; }
    if (action === "use") { if (capture) close(new File([capture], `photo-${Date.now()}.jpg`, { type: "image/jpeg" })); return; }
    if (action !== "snap" || !stream || capture) return;
    snapButton.disabled = true;
    status.textContent = "Taking photo…";
    try {
      capture = await snap(video);
      captureUrl = URL.createObjectURL(capture);
      image.src = captureUrl;
      image.hidden = false;
      video.hidden = true;
      snapButton.hidden = true;
      useButton.hidden = false;
      retakeButton.hidden = false;
      status.textContent = "Use this photo, or retake it.";
      useButton.focus({ preventScroll: true });
    } catch (error) {
      capture = null;
      snapButton.disabled = false;
      status.textContent = error.message || "Could not take the photo. Try again.";
    }
  });
  dialog.tabIndex = -1;
  dialog.showModal();
  dialog.focus({ preventScroll: true });
  // Acquire the camera independently so cancel returns immediately.
  (async () => {
    try {
      if (!cameraSupported()) throw { name: "NotFoundError" };
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      if (finished) { stopStream(); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});
      previewState();
      status.textContent = "Ready. Choose Take photo when you are framed.";
      snapButton.focus({ preventScroll: true });
    } catch (error) {
      if (finished) return;
      snapButton.hidden = true;
      status.textContent = cameraError(error);
      dialog.querySelector('[data-action="cancel"]').focus({ preventScroll: true });
    }
  })();
  return answer;
}
