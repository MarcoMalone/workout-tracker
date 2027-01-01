// POST /api/messages: in-app questions and ideas. Logic and limits are in _messages.js;
// this file only connects it to the private Blob store.
import { randomUUID } from 'node:crypto';
// Bundled copy (npm run vendor:blob): this project deploys without an install step.
import * as blob from './_blob.cjs';
import { readJsonBody, sameOrigin } from './strava/_strava.js';
import { handle } from './_messages.js';

const { get, put, del, list, BlobPreconditionFailedError, BlobNotFoundError } = blob;

const store = {
  async read(path) {
    try {
      const r = await get(path, { access: 'private', useCache: false });
      if (!r || r.statusCode !== 200) return null;
      return { data: JSON.parse(await new Response(r.stream).text()), etag: r.blob.etag };
    } catch (e) { if (e instanceof BlobNotFoundError) return null; throw e; }
  },
  // false = the file changed (or appeared) since it was read.
  async write(path, data, etag) {
    try {
      await put(path, JSON.stringify(data), { access: 'private', contentType: 'application/json', ...(etag ? { allowOverwrite: true, ifMatch: etag } : {}) });
      return true;
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError || (!etag && /already exists/i.test(e.message))) return false;
      throw e;
    }
  },
  // Only the version that was read; a newer one stays.
  async remove(path, etag) {
    try { await del(path, { ifMatch: etag }); } catch (e) { if (!(e instanceof BlobPreconditionFailedError || e instanceof BlobNotFoundError)) throw e; }
  },
  async list(prefix) { return (await list({ prefix, limit: 100 })).blobs.map(b => b.pathname); },
};

export default async function handler(req, res) {
  const send = (status, obj) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); };
  if (req.method !== 'POST') return send(405, { error: 'post_only' });
  if (!sameOrigin(req)) return send(403, { error: 'forbidden' });
  try {
    return send(200, await handle(readJsonBody(req), { store, ownerHash: process.env.INBOX_OWNER_HASH, newId: randomUUID }));
  } catch (e) {
    if (!e.status) console.error('messages failed', e.name, e.message);
    return send(e.status || 502, { error: e.status ? e.message : 'upstream_error' });
  }
}
