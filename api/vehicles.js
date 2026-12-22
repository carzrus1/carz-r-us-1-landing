// Public cars-for-sale inventory for the Carz R Us 1 website.
// Reads available vehicles from Supabase (server-side, service key stays
// in Vercel env) and returns only the fields the website displays.

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return res.status(503).json({ vehicles: [], error: 'Inventory not wired yet' });

  const stock = req.query && req.query.stock;
  const params = new URLSearchParams({
    select: 'stock_number,year,make,model,trim,price,mileage,location,status,photo_urls,description,created_at,title,vin,transmission,drive_type,fuel_type,engine_size,color,body_type,vehicle_type,offer_type,source_url',
    status: req.query && req.query.sold ? 'eq.sold' : 'eq.available',
    order: 'created_at.desc',
    limit: stock ? '1' : '200',
    ...(stock ? { stock_number: `eq.${stock}` } : {}),
    ...(req.query && req.query.sold ? { stock_number: 'not.like.WP-*' } : {}),
  });
  // New-style Supabase secret keys (sb_secret_...) go in the apikey header
  // only; legacy service-role JWTs (eyJ...) are sent both ways.
  const headers = { apikey: key };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;

  try {
    const r = await fetch(`${url}/rest/v1/vehicles?${params}`, { headers });
    if (!r.ok) {
      console.error('Vehicles search failed:', r.status, (await r.text()).slice(0, 300));
      return res.status(502).json({ vehicles: [], error: 'Inventory unavailable' });
    }
    const vehicles = await r.json();
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    return res.status(200).json({ vehicles, count: vehicles.length });
  } catch (err) {
    console.error('Vehicles search error:', err);
    return res.status(502).json({ vehicles: [], error: 'Inventory unavailable' });
  }
}
