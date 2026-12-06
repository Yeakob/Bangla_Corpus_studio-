import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { config } from '../config.js';
import { HttpError } from './helpers.js';

/** True when Supabase Storage credentials are configured. */
export function isCloudStorage() {
  return Boolean(config.supabaseUrl && config.supabaseKey);
}

/** Normalize a relative storage path to forward-slash object key. */
export function normalizeKey(relPath) {
  return String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
}

function objectUrl(relPath) {
  const key = normalizeKey(relPath)
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  return `${config.supabaseUrl}/storage/v1/object/${encodeURIComponent(config.supabaseBucket)}/${key}`;
}

function authHeaders(extra = {}) {
  return {
    apikey: config.supabaseKey,
    Authorization: `Bearer ${config.supabaseKey}`,
    ...extra,
  };
}

function localPath(relPath) {
  return path.join(config.uploadDir, normalizeKey(relPath));
}

async function localExists(relPath) {
  try {
    await fs.access(localPath(relPath));
    return true;
  } catch {
    return false;
  }
}

/** Upload a local temp file to Supabase Storage (or move into local uploadDir). */
export async function putFile(relPath, srcPath, contentType = 'application/octet-stream') {
  const key = normalizeKey(relPath);
  if (!isCloudStorage()) {
    const dest = localPath(key);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.rename(srcPath, dest);
    return key;
  }

  const body = await fs.readFile(srcPath);
  const res = await fetch(objectUrl(key), {
    method: 'POST',
    headers: authHeaders({
      'Content-Type': contentType,
      'x-upsert': 'true',
    }),
    body,
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => res.statusText);
    throw new HttpError(502, `Storage upload failed (${res.status}): ${msg}`);
  }
  return key;
}

/** Read an object into a Buffer from Supabase Storage, falling back to local uploadDir. */
export async function getBuffer(relPath) {
  const key = normalizeKey(relPath);
  if (isCloudStorage()) {
    const res = await fetch(objectUrl(key), { headers: authHeaders() });
    if (res.ok) {
      return Buffer.from(await res.arrayBuffer());
    }
    if (res.status !== 404 && res.status !== 400) {
      const msg = await res.text().catch(() => res.statusText);
      throw new HttpError(502, `Storage read failed (${res.status}): ${msg}`);
    }
  }

  return fs.readFile(localPath(key));
}

/** Check whether an object exists in Supabase Storage or local uploadDir. */
export async function objectExists(relPath) {
  const key = normalizeKey(relPath);
  if (isCloudStorage()) {
    const res = await fetch(objectUrl(key), { method: 'HEAD', headers: authHeaders() });
    if (res.ok) return true;
  }
  return localExists(key);
}

/** Stream an object to an Express response (supporting Range requests), with local fallback. */
export async function sendStoredFile(relPath, req, res, contentType = 'application/octet-stream') {
  const key = normalizeKey(relPath);
  if (isCloudStorage()) {
    const headers = authHeaders();
    if (req.headers.range) headers.Range = req.headers.range;
    const upstream = await fetch(objectUrl(key), { headers });
    if (upstream.ok) {
      res.status(upstream.status);
      res.type(contentType);
      for (const h of ['content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      if (!upstream.body) return res.end();
      Readable.fromWeb(upstream.body).pipe(res);
      return;
    }
    if (upstream.status !== 404 && upstream.status !== 400) {
      const msg = await upstream.text().catch(() => upstream.statusText);
      throw new HttpError(502, `Storage stream failed (${upstream.status}): ${msg}`);
    }
  }

  const file = localPath(key);
  if (!(await localExists(key))) {
    console.error(`[storage] missing file: ${key}`);
    throw new HttpError(404, `Audio file missing on the server: ${key}`);
  }
  res.type(contentType);
  res.sendFile(file);
}

/** Delete an object from Supabase Storage and local uploadDir (ignoring missing). */
export async function deleteFile(relPath) {
  const key = normalizeKey(relPath);
  if (!key || key === 'pending') return;
  if (isCloudStorage()) {
    await fetch(objectUrl(key), { method: 'DELETE', headers: authHeaders() }).catch(() => {});
  }
  await fs.rm(localPath(key), { force: true }).catch(() => {});
}
