// Back-office vehicle photo upload. The browser resizes/compresses each
// photo first, then sends it here as base64; this server endpoint stores
// it in the public-read Supabase Storage bucket "vehicle-photos" using
// the server secret key and appends the public URL to the car.
// POST {vehicle_id, filename, content_type, data_base64}

import crypto from 'node:crypto';
import {
  db, requireAuth, readBody, csrfOk, supabaseConfig, supabaseHeaders,
} from '../_lib/admin.js';

const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_BYTES = 4 * 1024 * 1024; // under Vercel request limits post-base64

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const user = await requireAuth(req, res, { roles: ['admin', 'editor', 'sales'] });
  if (!user) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!csrfOk(req)) return res.status(403).json({ error: 'Bad request.' });

  const cfg = supabaseConfig();
  if (!cfg) return res.status(503).json({ error: 'Back office is not wired up yet.' });

  const body = readBody(req);
  const vehicleId = body.vehicle_id;
  const contentType = String(body.content_type || '').toLowerCase();
  const ext = TYPES[contentType];
  if (!vehicleId) return res.status(400).json({ error: 'Missing car id.' });
  if (!ext) return res.status(400).json({ error: 'Photos must be JPG, PNG, or WebP images.' });

  let bytes;
  try {
    bytes = Buffer.from(String(body.data_base64 || ''), 'base64');
  } catch {
    return res.status(400).json({ error: 'That photo could not be read. Try again.' });
  }
  if (!bytes.length) return res.status(400).json({ error: 'That photo is empty.' });
  if (bytes.length > MAX_BYTES) {
    return res.status(413).json({ error: 'That photo is too large. Try a smaller one.' });
  }
  // Sniff the real format so a renamed file cannot sneak through.
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isWebp = bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (!((contentType === 'image/jpeg' && isJpeg) ||
        (contentType === 'image/png' && isPng) ||
        (contentType === 'image/webp' && isWebp))) {
    return res.status(400).json({ error: 'That file is not really a JPG, PNG, or WebP image.' });
  }

  const { ok: carOk, data: carData } = await db(
    `vehicles?id=eq.${encodeURIComponent(vehicleId)}&select=id,stock_number,photo_urls`);
  const car = carOk && Array.isArray(carData) ? carData[0] : null;
  if (!car) return res.status(404).json({ error: 'Car not found.' });

  const safeStock = String(car.stock_number || car.id).replace(/[^A-Za-z0-9_-]/g, '_');
  const path = `${safeStock}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;

  let upload;
  try {
    upload = await fetch(`${cfg.url}/storage/v1/object/vehicle-photos/${path}`, {
      method: 'POST',
      headers: supabaseHeaders(cfg.key, {
        'Content-Type': contentType,
        'x-upsert': 'false',
        'cache-control': 'public, max-age=31536000, immutable',
      }),
      body: bytes,
    });
  } catch (err) {
    console.error('Photo upload error:', err.message);
    return res.status(502).json({ error: 'Photo upload failed. Try again.' });
  }
  if (!upload.ok) {
    console.error('Photo upload failed:', upload.status, (await upload.text()).slice(0, 300));
    return res.status(502).json({ error: 'Photo upload failed. Try again.' });
  }

  const publicUrl = `${cfg.url}/storage/v1/object/public/vehicle-photos/${path}`;
  const photoUrls = [...(car.photo_urls || []), publicUrl];
  const { ok, data } = await db(`vehicles?id=eq.${encodeURIComponent(vehicleId)}`, {
    method: 'PATCH',
    prefer: 'return=representation',
    body: {
      photo_urls: photoUrls,
      managed_in_backoffice: true,
      updated_at: new Date().toISOString(),
    },
  });
  if (!ok) {
    // Roll back the stored file so it does not orphan in the bucket.
    try {
      await fetch(`${cfg.url}/storage/v1/object/vehicle-photos/${path}`, {
        method: 'DELETE', headers: supabaseHeaders(cfg.key),
      });
    } catch { /* best effort */ }
    return res.status(502).json({ error: 'Photo uploaded but could not attach to the car. Try again.' });
  }
  return res.status(201).json({
    url: publicUrl,
    car: Array.isArray(data) ? data[0] : data,
  });
}
