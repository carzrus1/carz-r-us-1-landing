import { scoreLead } from './_lib/leadscore.js';

// Parts order / lead form -> Supabase leads table.
// No payment is taken here; the counter confirms price and availability,
// and payment uses the existing billing.carzrus1.com authorization page.

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return res.status(503).json({ error: 'Order form not wired yet' });

  const b = req.body || {};
  if (b.website) return res.status(200).json({ ok: true }); // honeypot
  const name = String(b.name || '').trim().slice(0, 120);
  const phone = String(b.phone || '').trim().slice(0, 40);
  const email = String(b.email || '').trim().slice(0, 160);
  const message = String(b.message || '').trim().slice(0, 2000);
  if (!name || !phone || !message) {
    return res.status(400).json({ error: 'Name, phone and what part you need are required.' });
  }
  const headers = { apikey: key, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  const source = ['contact','careers'].includes(b.source) ? b.source : 'parts-order';
  const hot = scoreLead({ source, phone, email, message });
  const r = await fetch(`${url}/rest/v1/leads`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name, phone, email: email || null, message, source,
      hot_score: hot.score, is_hot: hot.is_hot, hot_reasons: hot.reasons,
    }),
  });
  if (!r.ok) {
    console.error('Lead insert failed:', r.status, (await r.text()).slice(0, 300));
    return res.status(502).json({ error: 'Could not send. Please call 309-392-2000.' });
  }
  return res.status(200).json({ ok: true });
}
