// Sync cars for sale from carzrus1.com (Vehica listings) into Supabase.
// Source of truth stays the current website: whatever is listed there is
// "available" here, and anything that disappears there is marked sold.
// Runs on a daily Vercel cron; can also be triggered manually.
//
// Back-office protection: any car edited in the back office is flagged
// managed_in_backoffice and is skipped entirely here — never overwritten
// and never auto-marked sold. Staff edits always win over the sync.

const SOURCE = 'https://carzrus1.com/wp-json/vehica/v1/cars';

function attr(car, name) {
  return (car.attributes || []).find(a => a.name === name);
}
function taxName(car, name) {
  const a = attr(car, name);
  if (!a || !Array.isArray(a.value) || !a.value[0]) return null;
  return a.value[0].name || null;
}
function num(v) {
  if (v == null) return null;
  if (typeof v === 'object') v = Object.values(v)[0];
  const n = Number(String(v).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}
function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim().slice(0, 2500);
}

function textVal(v) {
  if (v == null) return '';
  if (typeof v === 'object') v = Object.values(v).find(x => typeof x === 'string' && x.trim()) || '';
  return String(v).trim();
}
function toVehicle(car, seen) {
  let stock = textVal(attr(car, 'Stock #')?.value) || textVal(attr(car, 'Stock #')?.displayValue) || `WP-${car.id}`;
  if (seen.has(stock)) stock = `${stock}-${car.id}`;
  seen.add(stock);
  const located = (taxName(car, 'Located at') || '').toLowerCase();
  const gallery = attr(car, 'Gallery');
  const photos = (gallery?.images || []).map(i => i.url).filter(Boolean);
  return {
    stock_number: stock,
    year: num(attr(car, 'Year')?.value),
    make: taxName(car, 'Make'),
    model: taxName(car, 'Model'),
    trim: textVal(attr(car, 'Trim')?.value) || null,
    price: num(attr(car, 'Price')?.value),
    mileage: num(attr(car, 'Mileage')?.value),
    location: located.includes('heyworth') ? 'heyworth' : 'armington',
    status: 'available',
    photo_urls: photos,
    description: stripHtml(car.description) || car.name || null,
    title: car.name || null,
    vin: textVal(attr(car, 'VIN')?.value) || null,
    transmission: taxName(car, 'Transmission'),
    drive_type: taxName(car, 'Drive Type'),
    fuel_type: taxName(car, 'Fuel Type'),
    engine_size: textVal(attr(car, 'Engine Size')?.displayValue) || textVal(attr(car, 'Engine Size')?.value) || null,
    color: taxName(car, 'Color'),
    body_type: taxName(car, 'Body'),
    vehicle_type: taxName(car, 'Type'),
    offer_type: taxName(car, 'Offer Type'),
    source_url: car.url || null,
    updated_at: new Date().toISOString(),
  };
}

export default async function handler(req, res) {
  if (process.env.CRON_SECRET &&
      req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return res.status(503).json({ error: 'Supabase not wired' });
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;

  const src = await fetch(SOURCE, { headers: { Accept: 'application/json' } });
  if (!src.ok) return res.status(502).json({ error: `Source fetch failed: ${src.status}` });
  const data = await src.json();
  const cars = data.results || [];
  if (!cars.length || cars.length !== data.resultsCount) {
    return res.status(502).json({ error: 'Source count mismatch', got: cars.length, expected: data.resultsCount });
  }

  const seen = new Set();
  const allVehicles = cars.map(c => toVehicle(c, seen));

  // Which cars are managed in the back office? Those are hands-off.
  let managedStocks = new Set();
  const managedRes = await fetch(
    `${url}/rest/v1/vehicles?managed_in_backoffice=eq.true&select=stock_number&limit=1000`,
    { headers });
  if (!managedRes.ok) {
    console.error('Managed-cars lookup failed:', managedRes.status,
      (await managedRes.text()).slice(0, 300));
    return res.status(502).json({ error: 'Managed-cars lookup failed; sync aborted to protect back-office edits' });
  }
  managedStocks = new Set((await managedRes.json()).map(v => v.stock_number));
  const vehicles = allVehicles.filter(v => !managedStocks.has(v.stock_number));
  const skippedManaged = allVehicles.length - vehicles.length;

  const up = vehicles.length ? await fetch(`${url}/rest/v1/vehicles?on_conflict=stock_number`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(vehicles),
  }) : { ok: true };
  if (!up.ok) {
    console.error('Vehicle upsert failed:', up.status, (await up.text()).slice(0, 300));
    return res.status(502).json({ error: 'Upsert failed', status: up.status });
  }

  // Anything available here but no longer listed there has sold/gone —
  // except back-office-managed cars, which staff control by hand.
  let markedSold = null;
  if (allVehicles.length >= 50) {
    const keep = allVehicles.map(v => `"${v.stock_number.replace(/"/g, '')}"`).join(',');
    const patch = await fetch(
      `${url}/rest/v1/vehicles?status=eq.available&managed_in_backoffice=eq.false&deleted_at=is.null&stock_number=not.in.(${encodeURIComponent(keep)})`,
      {
        method: 'PATCH',
        headers: { ...headers, Prefer: 'return=representation' },
        body: JSON.stringify({ status: 'sold', updated_at: new Date().toISOString() }),
      });
    if (patch.ok) markedSold = (await patch.json()).length;
    else console.error('Mark-sold failed:', patch.status, (await patch.text()).slice(0, 300));
  }

  return res.status(200).json({
    synced: vehicles.length,
    skippedManaged,
    heyworth: vehicles.filter(v => v.location === 'heyworth').length,
    armington: vehicles.filter(v => v.location === 'armington').length,
    withPhotos: vehicles.filter(v => v.photo_urls.length).length,
    markedSold,
  });
}
