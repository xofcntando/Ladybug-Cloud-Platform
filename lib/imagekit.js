/**
 * ImageKit file storage (REST API, no SDK): the cloud home of every FILE the platform keeps -
 * WhatsApp media, bot session/data backups and Ladybug Drive uploads. MongoDB stays the store
 * for the structured database (users, bots, coins, sessions, chat history).
 *
 * Env (all three needed, from imagekit.io/dashboard/developer/api-keys):
 *   IMAGEKIT_PRIVATE_KEY    server-side secret (never sent to the browser)
 *   IMAGEKIT_PUBLIC_KEY     kept for completeness / future client uploads
 *   IMAGEKIT_URL_ENDPOINT   e.g. https://ik.imagekit.io/your_id
 * Optional: IMAGEKIT_ROOT (default /ladybug) - top folder inside the ImageKit media library.
 *
 * Without the keys every function reports enabled() === false and callers fall back to
 * MongoDB GridFS / the local disk, exactly as before.
 */
const PRIVATE = process.env.IMAGEKIT_PRIVATE_KEY || '';
const ENDPOINT = (process.env.IMAGEKIT_URL_ENDPOINT || '').replace(/\/+$/, '');
const ROOT = '/' + String(process.env.IMAGEKIT_ROOT || 'ladybug').replace(/^\/+|\/+$/g, '');
const API = 'https://api.imagekit.io/v1';
const UPLOAD = 'https://upload.imagekit.io/api/v1/files/upload';
const TIMEOUT = Math.max(5000, Number(process.env.IMAGEKIT_TIMEOUT_MS) || 60000);

const stats = { uploads: 0, downloads: 0, deletes: 0, lastError: null, lastErrorAt: null };
const ids = new Map(); // filePath -> fileId (filled by uploads and listings)

function enabled() { return !!(PRIVATE && ENDPOINT); }
const auth = () => 'Basic ' + Buffer.from(PRIVATE + ':').toString('base64');

function clean(p) {
  const parts = String(p || '').replace(/\\/g, '/').split('/').filter((x) => x && x !== '.' && x !== '..');
  return parts.join('/');
}
/** Absolute ImageKit path for a logical path ("drive/u1/a.png" -> "/ladybug/drive/u1/a.png"). */
function full(p) { const c = clean(p); return c ? ROOT + '/' + c : ROOT; }

function fail(e) { stats.lastError = (e && e.message) || String(e); stats.lastErrorAt = Date.now(); return e; }

async function call(url, opts = {}, retries = 2) {
  let last;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, { ...opts, headers: { Authorization: auth(), ...(opts.headers || {}) }, signal: AbortSignal.timeout(TIMEOUT) });
      if (res.status === 429 || res.status >= 500) { last = new Error(`ImageKit ${res.status}`); await new Promise((r) => setTimeout(r, 1000 * (i + 1))); continue; }
      return res;
    } catch (e) { last = e; await new Promise((r) => setTimeout(r, 800 * (i + 1))); }
  }
  throw fail(last);
}

/** Upload (or overwrite) a file. `logical` is relative to the ImageKit root, e.g. "wamedia/<bot>/<id>.dat". */
async function put(logical, buf) {
  const abs = full(logical);
  const slash = abs.lastIndexOf('/');
  const fd = new FormData();
  fd.append('file', new Blob([buf]), abs.slice(slash + 1));
  fd.append('fileName', abs.slice(slash + 1));
  fd.append('folder', abs.slice(0, slash) || '/');
  fd.append('useUniqueFileName', 'false');
  fd.append('overwriteFile', 'true');
  const res = await call(UPLOAD, { method: 'POST', body: fd });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw fail(new Error(`ImageKit upload ${res.status}: ${j.message || ''}`));
  if (j.fileId) ids.set(abs, j.fileId);
  stats.uploads++;
  return { fileId: j.fileId, url: j.url };
}

/** Download a file, or null when it does not exist. */
async function get(logical) {
  const abs = full(logical);
  const url = ENDPOINT + abs.split('/').map(encodeURIComponent).join('/') + '?ik-t=' + Date.now(); // bust the CDN cache after overwrites
  const res = await call(url, { headers: {} });
  if (res.status === 404) return null;
  if (!res.ok) throw fail(new Error(`ImageKit download ${res.status}`));
  stats.downloads++;
  return Buffer.from(await res.arrayBuffer());
}

/**
 * List a folder: [{ name, path (logical), size, at, fileId }]. With recursive:true sub-folders are walked too
 * (path is then relative to the ImageKit root). Folders are returned as {folder:true}.
 */
async function list(logicalFolder, { recursive = false, includeFolders = false } = {}) {
  const out = [];
  const walk = async (folderLogical) => {
    const abs = full(folderLogical);
    for (let skip = 0; ; skip += 1000) {
      const res = await call(`${API}/files?type=all&limit=1000&skip=${skip}&path=${encodeURIComponent(abs)}`);
      if (res.status === 404) return;
      const arr = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(arr)) throw fail(new Error(`ImageKit list ${res.status}`));
      for (const f of arr) {
        if (f.type === 'folder') {
          const lp = clean(folderLogical) + '/' + f.name;
          if (includeFolders) out.push({ folder: true, name: f.name, path: lp });
          if (recursive) await walk(lp);
        } else {
          const lp = clean(folderLogical) + '/' + f.name;
          ids.set(f.filePath || abs + '/' + f.name, f.fileId);
          out.push({ name: f.name, path: lp, size: f.size || 0, at: +new Date(f.createdAt || f.updatedAt || 0), fileId: f.fileId });
        }
      }
      if (arr.length < 1000) break;
    }
  };
  await walk(logicalFolder);
  return out;
}

async function fileId(logical) {
  const abs = full(logical);
  if (ids.has(abs)) return ids.get(abs);
  const slash = logical.lastIndexOf('/');
  const dir = slash > 0 ? logical.slice(0, slash) : '';
  const name = logical.slice(slash + 1);
  await list(dir);
  return ids.get(abs) || null;
}

/** Delete one file (silently ok when it is already gone). */
async function del(logical) {
  const id = await fileId(logical);
  if (!id) return false;
  const res = await call(`${API}/files/${id}`, { method: 'DELETE' });
  ids.delete(full(logical));
  if (!res.ok && res.status !== 404) throw fail(new Error(`ImageKit delete ${res.status}`));
  stats.deletes++;
  return true;
}

/** Delete a whole folder (and everything in it). */
async function delFolder(logical) {
  const res = await call(`${API}/folder`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folderPath: full(logical) }) });
  const abs = full(logical) + '/';
  for (const k of [...ids.keys()]) if (k.startsWith(abs)) ids.delete(k);
  if (!res.ok && res.status !== 404) throw fail(new Error(`ImageKit folder delete ${res.status}`));
  return true;
}

function status() { return { enabled: enabled(), root: ROOT, endpointSet: !!ENDPOINT, ...stats }; }

module.exports = { enabled, put, get, list, del, delFolder, status, ROOT };
