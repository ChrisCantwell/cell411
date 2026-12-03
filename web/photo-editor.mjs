import Cropper from './vendor/cropperjs-1.6.2/cropper.mjs';

let active = false;

function jpeg(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not prepare that photo.')), 'image/jpeg', 0.85));
}

/** Local-only editor. null means cancel; no network request is made here. */
export async function editPhoto(file, { avatar = false, title = '' } = {}) {
  if (active) throw new Error('Finish the open photo editor first.');
  active = true;
  const dialog = document.createElement('dialog');
  dialog.className = 'photo-editor';
  dialog.setAttribute('aria-labelledby', 'photo-editor-title');
  dialog.innerHTML = `
    <h2 id="photo-editor-title">${title || (avatar ? 'Edit profile photo' : 'Edit chat photo')}</h2>
    <p id="photo-editor-help">Drag the crop edges to frame your photo. Drag inside to move the crop; pinch or use Zoom. ${avatar ? 'Profile and cell photos use a square crop.' : 'Chat crops can have any shape.'}</p>
    <div class="photo-editor-stage"><canvas aria-label="Photo crop preview" aria-describedby="photo-editor-help"></canvas></div>
    <div class="photo-editor-tools">
      <button type="button" data-action="left" disabled>Rotate left</button>
      <button type="button" data-action="right" disabled>Rotate right</button>
      <button type="button" data-action="in" disabled>Zoom in</button>
      <button type="button" data-action="out" disabled>Zoom out</button>
      <button type="button" data-action="reset" disabled>Reset</button>
    </div>
    <fieldset class="photo-editor-bounds" disabled><legend>Crop bounds (pixels)</legend>
      <label>Left <input name="x" type="number" min="0" step="1"></label>
      <label>Top <input name="y" type="number" min="0" step="1"></label>
      <label>Width <input name="width" type="number" min="1" step="1"></label>
      <label>Height <input name="height" type="number" min="1" step="1"></label>
    </fieldset>
    <p role="status" aria-live="polite" class="photo-editor-status">Loading photo…</p>
    <div class="photo-editor-actions">
      <button type="button" data-action="use" disabled>Use crop</button>
      <button type="button" data-action="whole" disabled>${avatar ? 'Use centered square' : 'Keep whole photo'}</button>
      <button type="button" data-action="cancel">Cancel</button>
    </div>`;
  document.body.append(dialog);
  let cropper = null, finished = false, exporting = false;
  const status = dialog.querySelector('[role="status"]');
  const canvas = dialog.querySelector('canvas');
  const fields = dialog.querySelector('fieldset');
  const buttons = [...dialog.querySelectorAll('button')];
  const previousFocus = document.activeElement;
  let settle;
  const answer = new Promise(resolve => { settle = resolve; });
  function close(result) {
    if (finished) return;
    finished = true;
    cropper?.destroy();
    dialog.close(); dialog.remove();
    canvas.width = canvas.height = 1;
    active = false;
    if (previousFocus?.isConnected) previousFocus.focus();
    settle(result);
  }
  function controls(enabled) {
    for (const button of buttons) button.disabled = button.dataset.action !== 'cancel' && !enabled;
    fields.disabled = !enabled;
  }
  function updateBounds(force = false) {
    if (!cropper || finished) return;
    const data = cropper.getData(true);
    for (const key of ['x', 'y', 'width', 'height']) {
      const input = fields.querySelector(`[name="${key}"]`);
      if (force || document.activeElement !== input) input.value = Math.round(data[key]);
    }
  }
  for (const input of fields.querySelectorAll('input')) input.addEventListener('change', () => {
    if (!cropper || exporting) return;
    const key = input.name, value = Number(input.value);
    if (!Number.isFinite(value) || value < (key === 'x' || key === 'y' ? 0 : 1)) { updateBounds(true); return; }
    const data = { [key]: value };
    if (avatar && (key === 'width' || key === 'height')) data[key === 'width' ? 'height' : 'width'] = value;
    cropper.setData(data);
    updateBounds(true);
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(null); });
  dialog.addEventListener('click', async event => {
    const action = event.target.closest('button')?.dataset.action;
    if (action === 'cancel') return close(null);
    if (!cropper || exporting || !action) return;
    if (action === 'left' || action === 'right') { cropper.rotate(action === 'left' ? -90 : 90); updateBounds(); return; }
    if (action === 'in' || action === 'out') { cropper.zoom(action === 'in' ? 0.1 : -0.1); updateBounds(); return; }
    if (action === 'reset') { cropper.reset(); updateBounds(); return; }
    if (action !== 'use' && action !== 'whole') return;
    exporting = true; controls(false); status.textContent = 'Preparing photo…';
    try {
      if (action === 'whole') cropper.clear();
      const edge = avatar ? 512 : 1280;
      const data = cropper.getData();
      const scale = Math.min(1, edge / Math.max(data.width, data.height));
      const options = { maxWidth: action === 'use' || avatar ? 2048 : edge, maxHeight: action === 'use' || avatar ? 2048 : edge, fillColor: '#fff', imageSmoothingQuality: 'high' };
      if (action === 'use') { options.width = Math.max(1, Math.round(data.width * scale)); options.height = Math.max(1, Math.round(data.height * scale)); }
      let output = cropper.getCroppedCanvas(options);
      if (!output?.width || !output?.height) throw new Error('The selected crop is empty.');
      if (action === 'whole' && avatar) {
        const size = Math.min(output.width, output.height);
        const square = document.createElement('canvas');
        square.width = square.height = Math.min(edge, size);
        square.getContext('2d').drawImage(output, (output.width - size) / 2, (output.height - size) / 2, size, size, 0, 0, square.width, square.height);
        output = square;
      }
      const blob = await jpeg(output);
      if (!finished) close(blob);
    } catch (error) {
      if (finished) return;
      exporting = false;
      cropper.crop(); controls(true);
      status.textContent = error.message || 'Could not prepare the photo. Try another crop.';
    }
  });
  dialog.tabIndex = -1;
  dialog.showModal();
  dialog.focus({ preventScroll: true });
  dialog.scrollTop = 0;
  // Decode independently so cancel returns immediately, even for a slow/large file.
  (async () => {
  try {
    const bitmap = await createImageBitmap(file); // browser applies camera EXIF orientation once
    if (finished) { bitmap.close(); return; }
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    cropper = new Cropper(canvas, {
      aspectRatio: avatar ? 1 : NaN,
      viewMode: 1, autoCropArea: 0.85, background: true, checkOrientation: false,
      ready() { if (!finished) { controls(true); updateBounds(); status.textContent = 'Adjust your crop, then choose Use crop. Nothing uploads until you save or send.'; dialog.querySelector('[data-action="left"]').focus({ preventScroll: true }); dialog.scrollTop = 0; } },
      crop() { updateBounds(); },
    });
  } catch {
    if (!finished) { controls(false); status.textContent = 'Could not read that image. Cancel and choose a JPEG, PNG, or WebP photo supported by your browser.'; }
  }
  })();
  return answer;
}
