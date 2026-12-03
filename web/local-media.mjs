// Local media handling for the web client. The doctrine (docs/local-media.md,
// docs/web-media.md): media the user creates is theirs.
//
// 1. We never host it forever. Nothing here uploads anywhere. Alert/chat photo
//    copies on the server keep their documented 7-day expiry.
// 2. We never silently destroy it. "Save to your device" is the primary action
//    (File System Access picker on Chromium, download elsewhere). Keeping a
//    copy in this browser is an opt-in, default-off toggle.
// 3. Nothing hides. Anything kept in this browser is listed on the Media
//    screen with view/save/share/delete, a storage meter, and an honest
//    eviction warning when the browser has not promised to keep the data.

const KEEP_KEY = "cell411-web-keep-media";
const DB_NAME = "cell411-local-media";
const STORE = "media";

export function keepEnabled() {
  return localStorage.getItem(KEEP_KEY) === "on";
}

export function setKeepEnabled(on) {
  localStorage.setItem(KEEP_KEY, on ? "on" : "off");
}

export function humanSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "?";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = units[0];
  for (let i = 1; i < units.length && value >= 1024; i++) {
    value /= 1024;
    unit = units[i];
  }
  return `${value.toFixed(1)} ${unit}`;
}

let dbPromise = null;
let persistAsked = false;

function openDb() {
  if (!("indexedDB" in window)) {
    return Promise.reject(new Error("This browser cannot keep media locally."));
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: "id" });
          store.createIndex("created", "created");
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error("Could not open this browser's media storage."));
    });
  }
  return dbPromise;
}

function run(mode, operation) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const request = operation(transaction.objectStore(STORE));
    transaction.oncomplete = () => resolve(request ? request.result : undefined);
    transaction.onerror = () => reject(transaction.error || new Error("This browser's media storage failed."));
    transaction.onabort = () => reject(transaction.error || new Error("This browser's media storage aborted."));
  }));
}

/** Keep one locally created item in this browser (IndexedDB blob). */
export async function keepMedia({ kind, name, type, blob }) {
  const item = {
    id: crypto.randomUUID(),
    kind: kind === "video" ? "video" : "photo",
    name,
    type: type || blob.type || "application/octet-stream",
    bytes: blob.size,
    created: Date.now(),
    blob,
  };
  await run("readwrite", (store) => store.put(item));
  if (!persistAsked) {
    persistAsked = true;
    requestPersistence(); // honest request on first keep; state is re-read, never assumed
  }
  return item;
}

/** Newest first, metadata only. Use getMedia() for the blob. */
export async function listMedia() {
  const items = (await run("readonly", (store) => store.getAll())) || [];
  return items
    .map(({ id, kind, name, type, bytes, created }) => ({ id, kind, name, type, bytes, created }))
    .sort((a, b) => b.created - a.created);
}

export async function getMedia(id) {
  return (await run("readonly", (store) => store.get(id))) || null;
}

/** Deletes only this browser's kept copy. Nothing on the device or remotely. */
export async function deleteMedia(id) {
  await run("readwrite", (store) => store.delete(id));
}

/** Save to the user's own device: File System Access picker, download fallback. */
export async function saveToDevice(blob, filename) {
  if ("showSaveFilePicker" in window) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: "Media", accept: { [blob.type || "application/octet-stream"]: [`.${filename.split(".").pop()}`] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return "picker";
    } catch (error) {
      if (error && error.name === "AbortError") return "canceled";
      // Picker unavailable at runtime (permissions, sandboxing): fall through.
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return "download";
}

/** Web Share API on mobile. Returns "unsupported" when files cannot be shared. */
export async function shareMedia(blob, filename) {
  if (typeof navigator.share !== "function") return "unsupported";
  const file = new File([blob], filename, { type: blob.type });
  if (typeof navigator.canShare === "function" && !navigator.canShare({ files: [file] })) return "unsupported";
  try {
    await navigator.share({ files: [file], title: filename });
    return "shared";
  } catch (error) {
    if (error && error.name === "AbortError") return "canceled";
    if (error && (error.name === "NotAllowedError" || error.name === "TypeError")) return "unsupported";
    throw error;
  }
}

export async function storageStatus() {
  const storage = navigator.storage;
  const supported = Boolean(storage && typeof storage.estimate === "function");
  let usage = null;
  let quota = null;
  if (supported) {
    try {
      const estimate = await storage.estimate();
      usage = estimate.usage ?? null;
      quota = estimate.quota ?? null;
    } catch { /* meter unavailable; the UI says so */ }
  }
  let persisted = null;
  try {
    persisted = storage && typeof storage.persisted === "function" ? await storage.persisted() : null;
  } catch { /* treat unknown as unknown, never as granted */ }
  return { supported, usage, quota, persisted, canRequest: Boolean(storage && typeof storage.persist === "function") };
}

/** Ask the browser to keep origin storage. Honest: a refusal stays visible. */
export async function requestPersistence() {
  const storage = navigator.storage;
  if (!storage || typeof storage.persist !== "function") return false;
  try {
    return await storage.persist();
  } catch {
    return false;
  }
}
