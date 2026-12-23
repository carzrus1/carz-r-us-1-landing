// Public parts search over the yard inventory in Supabase.
// Query: /api/parts?q=2015 silverado alternator  (year optional)
// Also serves /api/vin?vin=... (rewritten here) — Vercel Hobby caps a
// deployment at 12 serverless functions, so VIN decode shares this one.

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  if (req.query && req.query.vin) return vinHandler(req, res);
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return res.status(503).json({ parts: [], error: 'Parts search not wired yet' });
  const headers = { apikey: key, Prefer: 'count=exact' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;

  const q = String((req.query && req.query.q) || '').toLowerCase().trim();
  const tokens = q.split(/[^a-z0-9]+/).filter(t => t.length > 1 && !['for', 'the', 'and', 'need'].includes(t));
  if (!tokens.length) return res.status(400).json({ parts: [], error: 'Tell us the year, model and part.' });

  const yearTok = tokens.find(t => /^(19|20)\d{2}$/.test(t));
  const words = tokens.filter(t => t !== yearTok).slice(0, 5);
  const params = new URLSearchParams({
    select: 'stock_number,year,make,model,part_name,description,price',
    is_sellable: 'eq.true',
    order: 'price.asc.nullslast',
    limit: '1000',
  });
  if (yearTok) params.set('year', `eq.${yearTok}`);
  if (words.length) {
    const clauses = words.map(w =>
      `or(model.ilike.*${w}*,part_name.ilike.*${w}*,description.ilike.*${w}*)`);
    params.set('and', `(${clauses.join(',')})`);
  }

  try {
    const r = await fetch(`${url}/rest/v1/parts_inventory?${params}`, { headers });
    if (!r.ok) {
      console.error('Parts search failed:', r.status, (await r.text()).slice(0, 300));
      return res.status(502).json({ parts: [], error: 'Parts search unavailable' });
    }
    const rows = await r.json();
    const seen = new Set();
    const parts = rows.filter(p => {
      const k = [p.stock_number, p.year, p.model, p.part_name, p.price].join('|');
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    // Rank exact part matches first ("door" -> Door, not Door Mirror).
    const score = p => {
      const name = (p.part_name || '').toLowerCase();
      let sc = 0;
      for (const w of words) {
        if (name === w) sc += 10;
        else if (name.split(/[^a-z0-9]+/).pop() === w) sc += 8;
        else if (name.split(/[^a-z0-9]+/).includes(w)) sc += 4;
        if ((p.model || '').toLowerCase().includes(w)) sc += 2;
      }
      return sc;
    };
    parts.sort((a, b) => score(b) - score(a));
    const range = r.headers.get('content-range') || '';
    const total = rows.length >= 1000 ? (Number(range.split('/')[1]) || parts.length) : parts.length;
    const PAGE = 60;
    const offset = Math.max(0, Math.min(Number(req.query.offset) || 0, parts.length));
    const page = parts.slice(offset, offset + PAGE);
    if (total === 0 && offset === 0) {
      // Demand log: what customers searched for that we don't stock.
      // Query words only — no IP or customer info. Awaited with a short
      // timeout and fully guarded so it can never slow or break search;
      // the CDN cache above also keeps repeats from re-logging.
      try {
        const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        const dup = await fetch(
          `${url}/rest/v1/parts_demand_log?query=eq.${encodeURIComponent(q.slice(0, 200))}` +
          `&created_at=gte.${since}&select=id&limit=1`,
          { headers, signal: AbortSignal.timeout(2500) });
        const dupRows = dup.ok ? await dup.json() : [];
        if (!Array.isArray(dupRows) || dupRows.length === 0) {
          await fetch(`${url}/rest/v1/parts_demand_log`, {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
            body: JSON.stringify({
              query: q.slice(0, 200),
              year: yearTok ? Number(yearTok) : null,
              terms: words.join(' ').slice(0, 200) || null,
              result_count: 0,
            }),
            signal: AbortSignal.timeout(2500),
          });
        }
      } catch { /* demand logging is best-effort */ }
    }
    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
    return res.status(200).json({ parts: page, count: page.length, total, offset, hasMore: offset + PAGE < parts.length });
  } catch (err) {
    console.error('Parts search error:', err);
    return res.status(502).json({ parts: [], error: 'Parts search unavailable' });
  }
}

// Public VIN decoder via the free NHTSA vPIC service (no key needed).
// Query: /api/vin?vin=1FTFW1ET5DFC10312
// VINs are not stored or logged; they are only passed to NHTSA for decoding.

async function vinHandler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const vin = String((req.query && req.query.vin) || '').replace(/[\s-]/g, '').toUpperCase();
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) {
    return res.status(400).json({
      error: 'That VIN does not look right. A VIN is 17 letters and numbers (no I, O, or Q) — check it and try again.',
    });
  }
  try {
    const r = await fetch(
      `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${vin}?format=json`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) },
    );
    if (!r.ok) throw new Error(`NHTSA ${r.status}`);
    const data = await r.json();
    const v = (data.Results && data.Results[0]) || {};
    const clean = s => {
      const t = String(s || '').trim();
      return t && t !== 'Not Applicable' ? t : null;
    };
    const titleCase = s => s ? s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()) : null;
    const year = Number(v.ModelYear) || null;
    const make = titleCase(clean(v.Make));
    const model = clean(v.Model);
    if (!year && !make && !model) {
      return res.status(404).json({
        error: 'We could not identify that VIN. Double-check the characters, or call us at 309-392-2000 and we will help.',
      });
    }
    const errorText = clean(v.ErrorText);
    const warning = errorText && !/^0\b/.test(errorText)
      ? 'Heads up: part of this VIN did not check out, so some details may be off. Please confirm before ordering.'
      : null;
    res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).json({
      vin,
      year,
      make,
      model,
      trim: clean(v.Trim),
      bodyClass: clean(v.BodyClass),
      engineCylinders: clean(v.EngineCylinders),
      displacementL: clean(v.DisplacementL),
      fuel: clean(v.FuelTypePrimary),
      driveType: clean(v.DriveType),
      transmission: clean(v.TransmissionStyle),
      doors: clean(v.Doors),
      warning,
    });
  } catch (err) {
    console.error('VIN decode failed:', err.message);
    return res.status(502).json({
      error: 'The VIN decoder is unavailable right now. Try again in a minute, or call 309-392-2000.',
    });
  }
}
