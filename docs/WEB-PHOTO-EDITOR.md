# Web photo editing

Both profile and chat file inputs open the same local crop editor, and so do the Take photo (getUserMedia) and Device camera (`capture="environment"`) shortcuts beside each input. Choosing or capturing a file does not upload it. Accepting the crop creates a preview; Save profile or Send performs the existing shared Parse upload. Cancel/Escape discards the file selection, and Remove selected photo discards the accepted draft. Upload failures retain the accepted draft for retry.

## Controls and bounds

- Drag the crop box/edges, rotate left/right by 90 degrees, zoom, or reset. Numeric left/top/width/height fields provide keyboard cropping.
- Profile crops stay square. Use centered square bypasses manual framing while preserving the chosen rotation. Profile output is a JPEG with an edge no larger than 512px.
- Chat crops are free-form. Keep whole photo preserves the entire rotated image. Chat JPEGs have a longest edge no larger than 1280px.
- The browser applies source EXIF orientation during bitmap decode. Before opening Cropper, the decoded image is scaled to a maximum 2048px edge. Export fills transparent areas white and uses JPEG quality 0.85. The server retains its own compression/validation.
- Native modal dialog contains focus. Escape closes only the editor, not the sidebar. Cancel works while decoding or exporting; stale decode/export completions are discarded. Invalid images show an error with a working Cancel control. Blob preview URLs are revoked on replacement, removal, successful upload, or logout.
- Submit and file controls are disabled while editing or uploading, preventing raw-file bypass and duplicate submissions.

## Dependency

Cropper.js 1.6.2 (MIT) is vendored under `web/vendor/cropperjs-1.6.2/`, using its stable canvas-based ESM interface with no framework or runtime CDN. `cropper.mjs` is the npm package's unmodified `dist/cropper.esm.js` renamed for static serving; CSS and LICENSE are included. Source archive: `https://registry.npmjs.org/cropperjs/-/cropperjs-1.6.2.tgz`.

SHA-256:

```
23679f552ce73499f817de22b5dcdd9e1e5a1e50cd9d77e34bbd31bf65a85186 cropper.min.css
e72099d275b7e4becb14eac76cc22f596f24292b7d3bbf54b8d7a53c9d7fcc73 cropper.mjs
eb917650781dcf06a60b97cba9b05bf583931ec2d311d8a5548a8dca90a57e0f LICENSE
```

## Tests

With Playwright and Chrome available, run:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node web/test-photo-editor.mjs
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node web/test-navigation.mjs
node --test js/cell411-server/test/*.test.cjs
```

The browser proofs use synthetic images and in-memory API fixtures. The crop proof checks actual output pixels/dimensions, profile and chat upload paths, square and free crops, full rotated framing, size caps, local-only drafts, save failure/retry, corrupt images, delayed-decode cancellation, pointer movement, export failure recovery, focus restoration and mobile layout. `SCREENSHOT_DIR` can save a mobile editor screenshot. Physical touch/pinch and Safari are not covered by the Chromium proof.

Set `BASE_URL=https://mail.getcell411.com/app/` to fetch the deployed static assets; all API calls and sockets remain isolated. Publish the two editor assets and versioned vendor directory first, then atomically replace the backed-up index after comparing its baseline hash. No Parse/backend restart is required. The existing nginx `/app/` location had its own `types` block listing only HTML and JS/MJS. Add `text/css css;` within that block (preserving the other entries), validate with `sudo -n nginx -t`, and reload nginx. Require a served editor stylesheet to report `Content-Type: text/css`; matching file bytes alone do not prove browser styling. The original config is backed up at `/var/backups/cell411-mail-before-web-crop-css-20261128.conf`. Leave other web roots and APIs untouched.
