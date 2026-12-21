// Bilder (z. B. Fotos von Gerichten) in IndexedDB – NICHT im localStorage (5-MB-Limit).
// Bilder werden vor dem Speichern per Canvas verkleinert und als JPEG abgelegt.
//   putImage(fileOrBlob, { maxSize=1024, quality=0.8 }) → Promise<id>
//   getImageURL(id) → Promise<objectURL|null>   (URL wird pro id zwischengespeichert)
//   getImageBlob(id) → Promise<Blob|null>
//   deleteImage(id) → Promise<boolean>
//   listImageIds() → Promise<string[]>
//   imageUsage() → Promise<{ count, bytes }>
//   exportImages() → Promise<{ [id]: dataURL }>
//   importImages(map, { overwrite=false }) → Promise<number>  (Anzahl importierter Bilder)
//   clearImages() → Promise<void>
//   mediaSupported() → boolean

const DB_NAME = 'life-media';
const DB_VERSION = 1;
const STORE = 'images';
const MAX_INPUT_BYTES = 40 * 1024 * 1024;
const MAX_IMPORT_BYTES = 15 * 1024 * 1024;

let dbPromise = null;
const urlCache = new Map();

export function mediaSupported() {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch (e) {
    return false;
  }
}

function openDB() {
  if (dbPromise) return dbPromise;
  if (!mediaSupported()) return Promise.reject(new Error('Fotos werden auf diesem Gerät nicht unterstützt.'));
  dbPromise = new Promise((resolve, reject) => {
    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (e) {
      reject(e);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error('Fotospeicher konnte nicht geöffnet werden.'));
    req.onblocked = () => reject(new Error('Fotospeicher ist blockiert – schließe andere Tabs der App.'));
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

/** Führt fn(store) in einer Transaktion aus und wartet auf deren Abschluss. */
async function tx(mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    let result;
    let t;
    try {
      t = db.transaction(STORE, mode);
    } catch (e) {
      reject(e);
      return;
    }
    const store = t.objectStore(STORE);
    try {
      const r = fn(store);
      if (r && typeof r === 'object' && 'onsuccess' in r) {
        r.onsuccess = () => { result = r.result; };
      } else {
        result = r;
      }
    } catch (e) {
      try { t.abort(); } catch (err) { /* ignorieren */ }
      reject(e);
      return;
    }
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error || new Error('Fotospeicher-Fehler.'));
    t.onabort = () => reject(t.error || new Error('Fotospeicher-Vorgang abgebrochen.'));
  });
}

function newId() {
  const rand = Math.random().toString(36).slice(2, 8);
  return `img-${Date.now().toString(36)}${rand}`;
}

function blobToArrayBuffer(blob) {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error || new Error('Datei konnte nicht gelesen werden.'));
    fr.readAsArrayBuffer(blob);
  });
}

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error || new Error('Bild konnte nicht gelesen werden.'));
    fr.readAsDataURL(blob);
  });
}

function dataURLToBlob(dataUrl) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(String(dataUrl || ''));
  if (!m) return null;
  const type = m[1] || 'image/jpeg';
  if (!/^image\//.test(type)) return null;
  let bytes;
  if (m[2]) {
    const bin = atob(m[3]);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    bytes = new TextEncoder().encode(decodeURIComponent(m[3]));
  }
  return new Blob([bytes], { type });
}

function recordToBlob(rec) {
  if (!rec) return null;
  if (rec.blob instanceof Blob) return rec.blob;
  if (rec.buf) return new Blob([rec.buf], { type: rec.type || 'image/jpeg' });
  return null;
}

// ---------- Verkleinern ----------

/** Lädt ein Bild als zeichenbare Quelle. HTMLImageElement zuerst (beachtet EXIF-Drehung in Safari). */
async function decodeImage(blob) {
  if (typeof Image !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.decoding = 'async';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
        el.src = url;
      });
      return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
    } catch (e) {
      URL.revokeObjectURL(url);
    }
  }
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(blob);
    return { source: bmp, width: bmp.width, height: bmp.height, release: () => { try { bmp.close(); } catch (e) { /* ignorieren */ } } };
  }
  throw new Error('Dieses Bildformat wird nicht unterstützt.');
}

function canvasToBlob(canvas, quality) {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality);
    } else {
      try {
        resolve(dataURLToBlob(canvas.toDataURL('image/jpeg', quality)));
      } catch (e) {
        resolve(null);
      }
    }
  });
}

async function resizeToJpeg(blob, maxSize, quality) {
  const decoded = await decodeImage(blob);
  try {
    const w = decoded.width;
    const h = decoded.height;
    if (!w || !h) throw new Error('Leeres Bild.');
    const scale = Math.min(1, maxSize / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * scale));
    const ch = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas nicht verfügbar.');
    // JPEG kennt keine Transparenz → weißer Hintergrund statt schwarzer Flächen.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cw, ch);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(decoded.source, 0, 0, cw, ch);
    const out = await canvasToBlob(canvas, quality);
    canvas.width = 0;
    canvas.height = 0;
    if (!out || !out.size) throw new Error('Bild konnte nicht umgewandelt werden.');
    return { blob: out, width: cw, height: ch };
  } finally {
    decoded.release();
  }
}

// ---------- öffentliche API ----------

/** Speichert ein Bild verkleinert als JPEG. → Promise<id> */
export async function putImage(fileOrBlob, { maxSize = 1024, quality = 0.8 } = {}) {
  if (!(fileOrBlob instanceof Blob)) throw new Error('Kein Bild ausgewählt.');
  if (fileOrBlob.type && !/^image\//.test(fileOrBlob.type)) throw new Error('Bitte wähle ein Bild aus.');
  if (fileOrBlob.size > MAX_INPUT_BYTES) throw new Error('Das Bild ist zu groß.');
  const size = Math.max(64, Math.min(4096, Number(maxSize) || 1024));
  const q = Math.max(0.3, Math.min(0.95, Number(quality) || 0.8));
  const { blob, width, height } = await resizeToJpeg(fileOrBlob, size, q);
  const buf = await blobToArrayBuffer(blob);
  const id = newId();
  await tx('readwrite', (s) => s.put({ id, buf, type: 'image/jpeg', width, height, bytes: blob.size, createdAt: Date.now() }));
  return id;
}

export async function getImageBlob(id) {
  if (!id || typeof id !== 'string') return null;
  try {
    const rec = await tx('readonly', (s) => s.get(id));
    return recordToBlob(rec);
  } catch (e) {
    return null;
  }
}

/** Object-URL für <img src>. Gleiche id → gleiche URL (kein Speicherleck). */
export async function getImageURL(id) {
  if (!id || typeof id !== 'string') return null;
  if (urlCache.has(id)) return urlCache.get(id);
  const blob = await getImageBlob(id);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urlCache.set(id, url);
  return url;
}

function revoke(id) {
  const url = urlCache.get(id);
  if (url) {
    try { URL.revokeObjectURL(url); } catch (e) { /* ignorieren */ }
    urlCache.delete(id);
  }
}

export async function deleteImage(id) {
  if (!id || typeof id !== 'string') return false;
  revoke(id);
  try {
    await tx('readwrite', (s) => s.delete(id));
    return true;
  } catch (e) {
    return false;
  }
}

export async function listImageIds() {
  if (!mediaSupported()) return [];
  try {
    const keys = await tx('readonly', (s) => s.getAllKeys());
    return Array.isArray(keys) ? keys.map(String) : [];
  } catch (e) {
    return [];
  }
}

export async function imageUsage() {
  if (!mediaSupported()) return { count: 0, bytes: 0 };
  try {
    const all = await tx('readonly', (s) => s.getAll());
    const list = Array.isArray(all) ? all : [];
    const bytes = list.reduce((sum, r) => sum + (Number(r.bytes) || (r.buf ? r.buf.byteLength : 0) || (r.blob ? r.blob.size : 0)), 0);
    return { count: list.length, bytes };
  } catch (e) {
    return { count: 0, bytes: 0 };
  }
}

/** Alle Bilder als { id: dataURL } (für Backups). */
export async function exportImages() {
  if (!mediaSupported()) return {};
  const all = await tx('readonly', (s) => s.getAll());
  const out = {};
  for (const rec of Array.isArray(all) ? all : []) {
    const blob = recordToBlob(rec);
    if (!blob || !rec.id) continue;
    out[rec.id] = await blobToDataURL(blob);
  }
  return out;
}

/** Importiert { id: dataURL }. Vorhandene ids bleiben, außer overwrite:true. → Anzahl importierter Bilder */
export async function importImages(map, { overwrite = false } = {}) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return 0;
  const existing = new Set(overwrite ? [] : await listImageIds());
  const records = [];
  Object.keys(map).forEach((id) => {
    if (!/^[\w.-]{1,80}$/.test(id) || existing.has(id)) return;
    const value = map[id];
    if (typeof value !== 'string' || value.length > MAX_IMPORT_BYTES * 1.4) return;
    let blob = null;
    try { blob = dataURLToBlob(value); } catch (e) { blob = null; }
    if (blob && blob.size) records.push({ id, blob });
  });
  let count = 0;
  for (const { id, blob } of records) {
    const buf = await blobToArrayBuffer(blob);
    await tx('readwrite', (s) => s.put({ id, buf, type: blob.type || 'image/jpeg', bytes: blob.size, createdAt: Date.now() }));
    revoke(id);
    count++;
  }
  return count;
}

export async function clearImages() {
  if (!mediaSupported()) return;
  Array.from(urlCache.keys()).forEach(revoke);
  try {
    await tx('readwrite', (s) => s.clear());
  } catch (e) { /* nichts zu löschen */ }
}

export default { putImage, getImageURL, getImageBlob, deleteImage, listImageIds, imageUsage, exportImages, importImages, clearImages, mediaSupported };
