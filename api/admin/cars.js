// Back-office Cars management. All roles (admin/editor/sales) can work
// cars; permanent delete is admin-only. Editing any car flips it to
// managed_in_backoffice so the daily Vehica sync never overwrites it.
//
// Automation batch 1 (2026-12-23) also lives here, because the Hobby
// plan's 12-function ceiling forbids new api files:
//  - POST {action:'ai_description', car:{...}} AI/template description draft
//  - GET ?demand=1  no-match parts demand summary (all roles)
//  - stale-car age (first_seen_at) in list + counts + stale60/stale90 filter

import {
  db, requireAuth, readBody, csrfOk, cleanText, cleanInt, cleanMoney, cleanList,
  supabaseConfig, supabaseHeaders,
} from '../_lib/admin.js';

const CAR_FIELDS = [
  'id', 'stock_number', 'year', 'make', 'model', 'trim', 'title', 'price',
  'price_type', 'mileage', 'location', 'status', 'photo_urls', 'description',
  'vin', 'transmission', 'drive_type', 'fuel_type', 'engine_size', 'color',
  'interior_color', 'body_type', 'vehicle_type', 'condition', 'cylinders',
  'horsepower', 'doors', 'seats', 'offer_type', 'featured', 'features',
  'safety_features', 'managed_in_backoffice', 'deleted_at', 'prev_status',
  'source_url', 'created_at', 'updated_at', 'first_seen_at',
].join(',');

const STATUSES = ['available', 'draft', 'sold', 'layaway', 'pending'];
const LOCATIONS = ['armington', 'heyworth'];

function sanitizeCar(body) {
  const car = {
    stock_number: cleanText(body.stock_number, 40),
    year: cleanInt(body.year, { min: 1900, max: 2100 }),
    make: cleanText(body.make, 80),
    model: cleanText(body.model, 80),
    trim: cleanText(body.trim, 80),
    title: cleanText(body.title, 200),
    price: cleanMoney(body.price),
    price_type: cleanText(body.price_type, 60),
    mileage: cleanInt(body.mileage, { max: 2000000 }),
    location: LOCATIONS.includes(body.location) ? body.location : 'armington',
    status: STATUSES.includes(body.status) ? body.status : 'draft',
    description: cleanText(body.description, 6000),
    vin: cleanText(body.vin, 40),
    transmission: cleanText(body.transmission, 60),
    drive_type: cleanText(body.drive_type, 60),
    fuel_type: cleanText(body.fuel_type, 60),
    engine_size: cleanText(body.engine_size, 60),
    color: cleanText(body.color, 60),
    interior_color: cleanText(body.interior_color, 60),
    body_type: cleanText(body.body_type, 60),
    vehicle_type: cleanText(body.vehicle_type, 60),
    condition: cleanText(body.condition, 60),
    cylinders: cleanText(body.cylinders, 30),
    horsepower: cleanInt(body.horsepower, { max: 3000 }),
    doors: cleanInt(body.doors, { max: 10 }),
    seats: cleanInt(body.seats, { max: 30 }),
    offer_type: cleanText(body.offer_type, 60),
    featured: body.featured === true,
    features: cleanList(body.features),
    safety_features: cleanList(body.safety_features),
  };
  if (!car.title) {
    car.title = [car.year, car.make, car.model, car.trim].filter(Boolean).join(' ') || null;
  }
  // Keep status and offer type in step for the public site.
  if (car.status === 'sold') car.offer_type = 'Sold';
  else if (car.offer_type === 'Sold') car.offer_type = null;
  return car;
}

async function getCar(id) {
  const { ok, data } = await db(
    `vehicles?id=eq.${encodeURIComponent(id)}&select=${CAR_FIELDS}`);
  return ok && Array.isArray(data) ? data[0] || null : null;
}

async function stockTaken(stock, exceptId) {
  const { ok, data } = await db(
    `vehicles?stock_number=eq.${encodeURIComponent(stock)}&select=id,deleted_at`);
  if (!ok || !Array.isArray(data)) return null;
  return data.find(v => String(v.id) !== String(exceptId)) || null;
}

function derivedStatus(car) {
  return car.deleted_at ? 'trashed' : car.status;
}

async function deleteStoragePhoto(url) {
  const cfg = supabaseConfig();
  if (!cfg) return;
  const marker = '/storage/v1/object/public/vehicle-photos/';
  const i = String(url).indexOf(marker);
  if (i < 0) return; // hotlinked photo: nothing in our bucket
  const path = decodeURIComponent(String(url).slice(i + marker.length));
  try {
    await fetch(`${cfg.url}/storage/v1/object/vehicle-photos/${path}`, {
      method: 'DELETE',
      headers: supabaseHeaders(cfg.key),
    });
  } catch (err) {
    console.error('Storage photo delete failed:', err.message);
  }
}


// ---- Stale cars: days since first seen, available cars only ----
function daysOnLot(car) {
  if (!car.first_seen_at) return null;
  const ms = Date.now() - new Date(car.first_seen_at).getTime();
  return Math.max(0, Math.floor(ms / 86400000));
}
function staleInfo(car) {
  const days = daysOnLot(car);
  const available = !car.deleted_at && car.status === 'available';
  const level = !available || days == null ? null
    : days >= 90 ? 'stale90' : days >= 60 ? 'stale60' : null;
  let suggestion = null;
  if (level && car.price) {
    const pct = level === 'stale90' ? 0.10 : 0.05;
    const tryPrice = Math.max(1, Math.round(car.price * (1 - pct) / 5) * 5 - 1);
    suggestion = `On the lot ${days} days. Consider featuring it, or a price ` +
      `drop toward $${tryPrice.toLocaleString('en-US')} (about ${pct * 100}% off). ` +
      'Suggestion only — nothing changes until you edit the car.';
  } else if (level) {
    suggestion = `On the lot ${days} days. Consider featuring it or reviewing the price.`;
  }
  return { days_on_lot: days, stale_level: level, stale_suggestion: suggestion };
}

// ---- AI description writer (Gemini free tier + template fallback) ----
const LOT_INFO = {
  armington: { name: 'Armington', phone: '309-392-2000' },
  heyworth: { name: 'Heyworth', phone: '309-557-0220' },
};
function specLines(car) {
  const rows = [
    ['Year/make/model/trim', [car.year, car.make, car.model, car.trim].filter(Boolean).join(' ')],
    ['Price', car.price ? `$${Number(car.price).toLocaleString('en-US')}` : null],
    ['Mileage', car.mileage ? `${Number(car.mileage).toLocaleString('en-US')} miles` : null],
    ['Body', car.body_type], ['Color', car.color],
    ['Interior color', car.interior_color],
    ['Engine', [car.engine_size, car.cylinders ? `${car.cylinders}-cylinder` : null].filter(Boolean).join(' ')],
    ['Transmission', car.transmission], ['Drive type', car.drive_type],
    ['Fuel', car.fuel_type], ['Doors', car.doors], ['Seats', car.seats],
    ['Condition', car.condition], ['Stock #', car.stock_number],
    ['Features', (car.features || []).join(', ')],
    ['Safety features', (car.safety_features || []).join(', ')],
  ];
  return rows.filter(([, v]) => v != null && String(v).trim() !== '')
    .map(([k, v]) => `${k}: ${v}`);
}
function templateDescription(car) {
  const lot = LOT_INFO[car.location] || LOT_INFO.armington;
  const name = [car.year, car.make, car.model, car.trim].filter(Boolean).join(' ') || 'This vehicle';
  const bits = [];
  if (car.mileage) bits.push(`${Number(car.mileage).toLocaleString('en-US')} miles`);
  if (car.color) bits.push(`${car.color} outside`);
  if (car.engine_size || car.cylinders) {
    bits.push([car.engine_size, car.cylinders ? `${car.cylinders}-cylinder` : null]
      .filter(Boolean).join(' ') + ' engine');
  }
  if (car.transmission) bits.push(`${car.transmission} transmission`);
  if (car.drive_type) bits.push(car.drive_type);
  if (car.fuel_type) bits.push(car.fuel_type);
  const priceBit = car.price
    ? ` Priced at $${Number(car.price).toLocaleString('en-US')} — wholesale pricing to the public, cash-and-carry.`
    : ' Call for our wholesale-to-the-public cash price.';
  const features = [...(car.features || []), ...(car.safety_features || [])];
  const featureBit = features.length
    ? `\n\nEquipped with ${features.slice(0, 8).join(', ')}.`
    : '';
  return `${name} for sale at Carz R Us 1 in ${lot.name}, family owned since 1997.` +
    (bits.length ? ` It shows ${bits.join(', ')}.` : '') +
    `${priceBit}${featureBit}` +
    `\n\nStock #${car.stock_number || '—'}. Prices and availability change ` +
    `frequently, so call the ${lot.name} lot at ${lot.phone} to confirm it is ` +
    'still here and come take a look.';
}
// Simple per-instance rate limit (serverless instances are ephemeral, so
// this is a courtesy brake on accidental hammering, not a hard quota).
const aiCalls = new Map();
function aiRateOk(userId) {
  const now = Date.now();
  const hits = (aiCalls.get(userId) || []).filter(t => now - t < 3600000);
  if (hits.length >= 20) return false;
  hits.push(now);
  aiCalls.set(userId, hits);
  return true;
}
async function aiDescription(car) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { error: 'no_key' };
  const lot = LOT_INFO[car.location] || LOT_INFO.armington;
  const prompt =
    'Write a used-car listing description for Carz R Us 1, a family-owned ' +
    'Illinois dealership (since 1997) selling at wholesale prices to the ' +
    'public, cash-and-carry. Voice: plain-spoken, honest, no hype. ' +
    'Rules: use ONLY the facts below — never invent condition, history, ' +
    'warranty, financing, or equipment. 110-170 words, 2-3 short ' +
    'paragraphs, no headings, no bullet lists, no emojis. End by inviting ' +
    `the reader to call the ${lot.name} lot at ${lot.phone} to confirm ` +
    'availability. Facts:\n' + specLines(car).join('\n');
  const started = Date.now();
  try {
    const r = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.6,
            // Generous cap: flash models spend tokens "thinking" before
            // writing, and a tight cap returns empty text.
            maxOutputTokens: 2048,
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
        signal: AbortSignal.timeout(25000),
      });
    if (!r.ok) {
      console.error('Gemini description failed:', r.status);
      return { error: `http_${r.status}` };
    }
    const data = await r.json();
    const text = data?.candidates?.[0]?.content?.parts
      ?.map(p => p.text || '').join('').trim();
    if (!text || text.length < 80) return { error: 'empty' };
    return { text: text.slice(0, 4000), latency_ms: Date.now() - started };
  } catch (err) {
    console.error('Gemini description error:', err.message);
    return { error: err.name === 'TimeoutError' ? 'timeout' : 'network' };
  }
}

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const user = await requireAuth(req, res, { roles: ['admin', 'editor', 'sales'] });
  if (!user) return;

  if (req.method === 'GET') {
    if (req.query && req.query.demand) {
      const since30 = new Date(Date.now() - 30 * 86400000).toISOString();
      const { ok, data } = await db(
        `parts_demand_log?created_at=gte.${since30}` +
        '&select=query,year,terms,result_count,created_at&order=created_at.desc&limit=5000');
      if (!ok || !Array.isArray(data)) {
        return res.status(502).json({ error: 'Could not load parts demand. Try again.' });
      }
      const since7 = Date.now() - 7 * 86400000;
      const tally = rows => {
        const map = new Map();
        for (const r of rows) {
          const key = r.query;
          const cur = map.get(key) || { query: key, year: r.year, count: 0, last_at: r.created_at };
          cur.count++;
          if (r.created_at > cur.last_at) cur.last_at = r.created_at;
          map.set(key, cur);
        }
        return [...map.values()].sort((a, b) => b.count - a.count || b.last_at.localeCompare(a.last_at));
      };
      return res.status(200).json({
        demand: {
          total_30d: data.length,
          total_7d: data.filter(r => new Date(r.created_at).getTime() >= since7).length,
          top_30d: tally(data).slice(0, 25),
          top_7d: tally(data.filter(r => new Date(r.created_at).getTime() >= since7)).slice(0, 25),
          recent: data.slice(0, 50),
        },
      });
    }
    if (req.query && req.query.id) {
      const car = await getCar(req.query.id);
      if (!car) return res.status(404).json({ error: 'Car not found.' });
      return res.status(200).json({ car });
    }
    const { ok, data } = await db(
      `vehicles?select=${CAR_FIELDS}&order=updated_at.desc&limit=500`);
    if (!ok || !Array.isArray(data)) {
      return res.status(502).json({ error: 'Could not load cars. Try again.' });
    }
    const counts = { available: 0, draft: 0, sold: 0, trashed: 0, layaway: 0, pending: 0,
      armington: 0, heyworth: 0, stale60: 0, stale90: 0, total: data.length };
    for (const car of data) {
      const s = derivedStatus(car);
      if (counts[s] !== undefined) counts[s]++;
      if (!car.deleted_at && counts[car.location] !== undefined) counts[car.location]++;
      const stale = staleInfo(car).stale_level;
      if (stale === 'stale60') counts.stale60++;
      if (stale === 'stale90') { counts.stale60++; counts.stale90++; }
    }
    let cars = data;
    const status = req.query && req.query.status;
    const location = req.query && req.query.location;
    const q = String((req.query && req.query.q) || '').trim().toLowerCase();
    if (status === 'stale60' || status === 'stale90') {
      const min = status === 'stale90' ? 90 : 60;
      cars = cars.filter(c => !c.deleted_at && c.status === 'available' &&
        (daysOnLot(c) ?? -1) >= min);
    } else if (status && status !== 'all') {
      cars = cars.filter(c => derivedStatus(c) === status);
    }
    if (location && location !== 'all') cars = cars.filter(c => c.location === location);
    if (q) {
      cars = cars.filter(c => [c.stock_number, c.make, c.model, c.trim, c.title, c.vin,
        c.year].filter(Boolean).join(' ').toLowerCase().includes(q));
    }
    const sort = req.query && req.query.sort;
    const by = {
      price_asc: (a, b) => (a.price ?? 1e12) - (b.price ?? 1e12),
      price_desc: (a, b) => (b.price ?? -1) - (a.price ?? -1),
      year_desc: (a, b) => (b.year ?? 0) - (a.year ?? 0),
      year_asc: (a, b) => (a.year ?? 9999) - (b.year ?? 9999),
      miles_asc: (a, b) => (a.mileage ?? 1e12) - (b.mileage ?? 1e12),
      miles_desc: (a, b) => (b.mileage ?? -1) - (a.mileage ?? -1),
      days_desc: (a, b) => (daysOnLot(b) ?? -1) - (daysOnLot(a) ?? -1),
    }[sort];
    if (by) cars = [...cars].sort(by);
    return res.status(200).json({
      cars: cars.map(c => ({ ...c, ...staleInfo(c) })),
      counts,
    });
  }

  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!csrfOk(req)) return res.status(403).json({ error: 'Bad request.' });
  const body = readBody(req);
  const now = new Date().toISOString();

  // ---- AI description draft (never saves anything by itself) ----
  if (req.method === 'POST' && body.action === 'ai_description') {
    if (!aiRateOk(user.id)) {
      return res.status(429).json({
        error: 'That is a lot of description requests in an hour. Wait a bit, or write this one by hand.',
      });
    }
    const car = sanitizeCar(body.car || {});
    if (!car.make && !car.model && !car.year) {
      return res.status(400).json({
        error: 'Fill in at least the year, make, or model first — the writer needs something to work with.',
      });
    }
    const ai = await aiDescription(car);
    if (ai && ai.text) {
      return res.status(200).json({
        description: ai.text, source: 'ai', latency_ms: ai.latency_ms,
      });
    }
    return res.status(200).json({
      description: templateDescription(car), source: 'template', latency_ms: null,
      ai_error: ai ? ai.error : 'unknown',
    });
  }

  // ---- Create ----
  if (req.method === 'POST' && !body.action) {
    const car = sanitizeCar(body);
    if (!car.stock_number) {
      return res.status(400).json({ error: 'Stock # is required.' });
    }
    const taken = await stockTaken(car.stock_number, null);
    if (taken) {
      return res.status(409).json({
        error: `Stock # ${car.stock_number} is already used by another car` +
          (taken.deleted_at ? ' (it is in the trash — restore it or use a different stock #).' : '.'),
      });
    }
    const { ok, data, status } = await db('vehicles', {
      method: 'POST',
      prefer: 'return=representation',
      body: { ...car, photo_urls: [], managed_in_backoffice: true, updated_at: now },
    });
    if (!ok) {
      return res.status(status === 409 ? 409 : 502).json({
        error: status === 409
          ? `Stock # ${car.stock_number} is already used by another car.`
          : 'Could not save the car. Try again.',
      });
    }
    return res.status(201).json({ car: Array.isArray(data) ? data[0] : data });
  }

  // ---- Update ----
  if (req.method === 'PUT' || (req.method === 'PATCH' && !body.action)) {
    const id = body.id;
    if (!id) return res.status(400).json({ error: 'Missing car id.' });
    const existing = await getCar(id);
    if (!existing) return res.status(404).json({ error: 'Car not found.' });
    const car = sanitizeCar(body);
    if (!car.stock_number) return res.status(400).json({ error: 'Stock # is required.' });
    const taken = await stockTaken(car.stock_number, id);
    if (taken) {
      return res.status(409).json({
        error: `Stock # ${car.stock_number} is already used by another car.`,
      });
    }
    const { ok, data } = await db(`vehicles?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      prefer: 'return=representation',
      body: { ...car, managed_in_backoffice: true, updated_at: now },
    });
    if (!ok) return res.status(502).json({ error: 'Could not save the car. Try again.' });
    return res.status(200).json({ car: Array.isArray(data) ? data[0] : data });
  }

  // ---- Actions ----
  const { id, action } = body;
  if (!id || !action) return res.status(400).json({ error: 'Missing car id or action.' });
  const existing = await getCar(id);
  if (!existing) return res.status(404).json({ error: 'Car not found.' });

  let patch = null;
  if (action === 'mark_sold') {
    patch = { status: 'sold', offer_type: 'Sold' };
  } else if (action === 'publish') {
    patch = { status: 'available', deleted_at: null, prev_status: null,
      offer_type: existing.offer_type === 'Sold' ? null : existing.offer_type };
    // Relisting a sold car starts its on-the-lot clock over.
    if (existing.status === 'sold') patch.first_seen_at = now;
  } else if (action === 'draft') {
    patch = { status: 'draft' };
  } else if (action === 'trash') {
    patch = { deleted_at: now, prev_status: existing.deleted_at ? existing.prev_status : existing.status };
  } else if (action === 'restore') {
    patch = { deleted_at: null, status: existing.prev_status || 'draft', prev_status: null };
  } else if (action === 'photo_order') {
    const urls = Array.isArray(body.photo_urls) ? body.photo_urls.map(String) : null;
    const current = existing.photo_urls || [];
    if (!urls || urls.length !== current.length ||
        ![...urls].sort().every((u, i) => u === [...current].sort()[i])) {
      return res.status(400).json({ error: 'Photo list does not match this car. Reload and try again.' });
    }
    patch = { photo_urls: urls };
  } else if (action === 'photo_delete') {
    const url = String(body.url || '');
    if (!(existing.photo_urls || []).includes(url)) {
      return res.status(400).json({ error: 'That photo is not on this car.' });
    }
    patch = { photo_urls: existing.photo_urls.filter(u => u !== url) };
    const { ok, data } = await db(`vehicles?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH', prefer: 'return=representation',
      body: { ...patch, managed_in_backoffice: true, updated_at: now },
    });
    if (!ok) return res.status(502).json({ error: 'Could not remove the photo. Try again.' });
    await deleteStoragePhoto(url);
    return res.status(200).json({ car: Array.isArray(data) ? data[0] : data });
  } else if (action === 'delete_permanent') {
    if (user.role !== 'admin') {
      return res.status(403).json({ error: 'Only an admin can permanently delete a car.' });
    }
    if (!existing.deleted_at) {
      return res.status(400).json({ error: 'Move the car to the trash first.' });
    }
    const { ok } = await db(`vehicles?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!ok) return res.status(502).json({ error: 'Could not delete the car. Try again.' });
    for (const url of existing.photo_urls || []) await deleteStoragePhoto(url);
    return res.status(200).json({ ok: true, deleted_id: existing.id });
  } else {
    return res.status(400).json({ error: 'Unknown action.' });
  }

  const { ok, data } = await db(`vehicles?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH', prefer: 'return=representation',
    body: { ...patch, managed_in_backoffice: true, updated_at: now },
  });
  if (!ok) return res.status(502).json({ error: 'Could not update the car. Try again.' });
  return res.status(200).json({ car: Array.isArray(data) ? data[0] : data });
}
