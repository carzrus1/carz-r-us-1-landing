// Public parts search over the yard inventory in Supabase.
// Query: /api/parts?q=2015 silverado alternator  (year optional)

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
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
    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
    return res.status(200).json({ parts: page, count: page.length, total, offset, hasMore: offset + PAGE < parts.length });
  } catch (err) {
    console.error('Parts search error:', err);
    return res.status(502).json({ parts: [], error: 'Parts search unavailable' });
  }
}
