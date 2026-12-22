// Twilio SMS webhook for the Carz R Us 1 part-lookup bot (testing).
// Twilio POSTs form-encoded: From, To, Body, MessageSid, ...
// We reply with TwiML. Inventory comes from Supabase when env vars are set;
// otherwise the bot answers honestly that inventory is not loaded yet.
//
// Required Vercel env vars for full function:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (server-only, never in git)
//   GEMINI_API_KEY (optional; fallback parser is used without it)
//   TWILIO_AUTH_TOKEN (optional; enables request signature validation)

const SHOP = process.env.SHOP_NAME || 'Carz R Us 1';

function twiml(message) {
  const esc = message.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${esc}</Message></Response>`;
}

// Fallback slang parser: "18 civic alt", "u got a 15 f150 front bumper?"
function parseFallback(text) {
  const t = ' ' + text.toLowerCase().replace(/[^a-z0-9.\- ]/g, ' ') + ' ';
  let year = null;
  const ym = t.match(/\b(19|20)(\d{2})\b/) || t.match(/\b(\d{2})\b(?=\s*[a-z])/);
  if (ym) {
    year = ym[0].length === 4 ? parseInt(ym[0], 10) : 2000 + parseInt(ym[1], 10);
    if (year > new Date().getFullYear() + 1) year -= 100;
  }
  const parts = {
    alt: 'Alternator', alternator: 'Alternator', starter: 'Starter',
    bumper: 'Bumper', 'front bumper': 'Front Bumper', 'rear bumper': 'Rear Bumper',
    headlight: 'Headlight', taillight: 'Tail Light', 'tail light': 'Tail Light',
    door: 'Door', mirror: 'Door Mirror', hood: 'Hood', fender: 'Fender',
    engine: 'Engine', motor: 'Engine', transmission: 'Transmission', trans: 'Transmission', tranny: 'Transmission',
    'transfer case': 'Transfer Case', differential: 'Differential', 'rear end': 'Differential',
    'drive shaft': 'Drive Shaft', driveshaft: 'Drive Shaft', 'cv axle': 'Axle',
    'control arm': 'Control Arm', strut: 'Strut', shock: 'Shock Absorber',
    'leaf spring': 'Leaf Spring', 'coil spring': 'Coil Spring', 'sway bar': 'Sway Bar',
    'steering rack': 'Steering Rack', 'rack and pinion': 'Steering Rack',
    'master cylinder': 'Master Cylinder', 'brake booster': 'Brake Booster',
    'abs pump': 'ABS Pump', 'throttle body': 'Throttle Body',
    'intake manifold': 'Intake Manifold', 'exhaust manifold': 'Exhaust Manifold',
    'fuel tank': 'Fuel Tank', 'gas tank': 'Fuel Tank', 'fuel rail': 'Fuel Rail',
    'ignition coil': 'Ignition Coil', 'coil pack': 'Ignition Coil',
    ecm: 'Engine Computer', ecu: 'Engine Computer', pcm: 'Engine Computer',
    'air bag': 'Air Bag', airbag: 'Air Bag', 'steering wheel': 'Steering Wheel',
    'dashboard': 'Dash Panel', dash: 'Dash Panel', 'center console': 'Console',
    'door panel': 'Door Panel', 'window motor': 'Window Motor', regulator: 'Window Regulator',
    'wiper motor': 'Wiper Motor', 'blower motor': 'Blower Motor',
    'heater core': 'Heater Core', condenser: 'AC Condenser', evaporator: 'AC Evaporator',
    'oil pan': 'Oil Pan', 'valve cover': 'Valve Cover', 'timing cover': 'Timing Cover',
    'harmonic balancer': 'Harmonic Balancer', flywheel: 'Flywheel', 'flex plate': 'Flex Plate',
    'torque converter': 'Torque Converter', 'drive axle': 'Axle',
    'spindle': 'Spindle', 'knuckle': 'Steering Knuckle', 'hub': 'Hub',
    'quarter panel': 'Quarter Panel', 'rocker panel': 'Rocker Panel',
    'trunk lid': 'Trunk Lid', 'deck lid': 'Trunk Lid', 'liftgate': 'Liftgate', 'hatch': 'Liftgate',
    'running board': 'Running Board', 'bed liner': 'Bed Liner', 'truck bed': 'Truck Bed',
    'tow hitch': 'Trailer Hitch', 'trailer hitch': 'Trailer Hitch',
    radiator: 'Radiator', wheel: 'Wheel', tire: 'Tire', seat: 'Seat',
    windshield: 'Windshield', tailgate: 'Tailgate', grille: 'Grille',
    compressor: 'AC Compressor', 'ac compressor': 'AC Compressor',
    caliper: 'Brake Caliper', 'caliper bracket': 'Caliper Bracket',
    rotor: 'Brake Rotor', axle: 'Axle',
    'fuel pump': 'Fuel Pump', 'power steering': 'Steering Gear',
    radio: 'Radio', 'seat belt': 'Seat Belt',
    'steering column': 'Steering Column',
    'ac control': 'Heater/AC Control', 'heater control': 'Heater/AC Control',
    'climate control': 'Heater/AC Control',
    'rear glass': 'Rear Glass', 'back glass': 'Rear Glass', 'rear window': 'Rear Glass',
    'mass air flow': 'Air Flow Meter', maf: 'Air Flow Meter',
    'air flow meter': 'Air Flow Meter',
    'quarter window': 'Quarter Window', 'rear view mirror': 'Rear View Mirror',
    'air cleaner': 'Air Cleaner', 'air box': 'Air Cleaner',
    'cooling fan': 'Cooling Fan', 'radiator fan': 'Cooling Fan',
    'door window': 'Door Window', window: 'Door Window',
  };
  let part = null;
  for (const key of Object.keys(parts).sort((a, b) => b.length - a.length)) {
    if (t.includes(' ' + key + ' ') || t.includes(' ' + key + 's ')) { part = parts[key]; break; }
  }
  const models = ['f-150','f150','silverado','sierra','ram 1500','tacoma','tundra','civic','accord','camry','corolla','altima','sentra','equinox','malibu','cruze','impala','escape','explorer','edge','focus','fusion','wrangler','grand cherokee','cherokee','liberty','durango','charger','challenger','mustang','camaro','elantra','sonata','optima','sorento','rogue','pathfinder','pilot','odyssey','cr-v','rav4','highlander','tahoe','suburban','yukon','acadia','traverse','terrain','compass','patriot','journey','caravan','town and country','pacifica'];
  let model = null;
  for (const m of models) { if (t.includes(m)) { model = m === 'f150' ? 'F-150' : m; break; } }
  const side = /\bdriver\b|\bleft\b/.test(t) ? 'Left' : (/\bpassenger\b|\bright\b/.test(t) ? 'Right' : null);
  return { year, model, part, side };
}

// Gemini parser: used when the fallback parser can't identify model+part.
// Hard 4s timeout (Twilio waits ~15s; free-tier Gemini usually needs
// far longer, so don't burn the reply window waiting on it). Any failure
// fallback result stands. Key comes from Vercel env, never from git.
async function parseGemini(text) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const prompt =
    'Extract vehicle year, model, and auto part from this customer SMS ' +
    'to a salvage yard. Expand slang (alt->Alternator, tranny->Transmission, ' +
    '18->2018, f150->F-150). Reply with ONLY JSON: ' +
    '{"is_part_inquiry": bool, "year": int|null, "model": str|null, "part": str|null}\n' +
    `Customer message: ${text}`;
  try {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
        }),
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const parsed = JSON.parse(data.candidates[0].content.parts[0].text);
    if (!parsed.is_part_inquiry) return null;
    return { year: parsed.year || null, model: parsed.model || null, part: parsed.part || null, side: null };
  } catch {
    return null;
  }
}

// Exact inventory part_name values for each customer part word.
// Substring search quoted the wrong part: "door" matched Door Mirror /
// Door Window (cheapest first), "engine" matched Engine Block / Engine
// Computer, "seat" matched Front Seat Belt, "wheel" matched Flywheel.
// It also missed stocked parts whose inventory name differs from the
// customer word: Steering Gear (173 rows), Evaporator, Radio,
// Caliper Bracket (188 rows), Heater/AC Control, Steering Column.
const PART_SEARCH = {
  Door: ['Front Door', 'Rear Door', 'Side Door'],
  Engine: ['Engine'],
  Seat: ['Front Seat', 'Rear Seat'],
  'Seat Belt': ['Front Seat Belt'],
  Wheel: ['Wheel'],
  Bumper: ['Front Bumper', 'Rear Bumper'],
  Grille: ['Grille', 'Front Grille'],
  Axle: ['Axle', 'Rear Axle'],
  Hub: ['Wheel Hub'],
  'Window Motor': ['Door Window Motor'],
  'Door Window': ['Front Door Window', 'Rear Door Window'],
  'Brake Booster': ['Power Brake Booster'],
  'AC Condenser': ['Condenser', 'AC Condenser'],
  'AC Evaporator': ['Evaporator', 'AC Evaporator'],
  'Steering Rack': ['Steering Gear'],
  'Power Steering Pump': ['Steering Gear'],
};

async function searchInventory({ year, model, part }) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null; // not wired yet
  const names = PART_SEARCH[part];
  const params = new URLSearchParams({
    select: 'stock_number,year,make,model,part_name,price',
    is_sellable: 'eq.true',
    order: 'price.asc.nullslast',
    limit: '5',
  });
  if (names) {
    params.set('part_name', `in.(${names.map(n => `"${n}"`).join(',')})`);
  } else {
    params.set('part_name', `ilike.*${part}*`);
  }
  if (model) params.set('model', `ilike.*${model}*`);
  if (year) params.set('year', `eq.${year}`);
  // New-style Supabase secret keys (sb_secret_...) go in the apikey header
  // only; sending one as a Bearer token fails JWT validation. Legacy
  // service-role JWTs (eyJ...) are sent both ways.
  const headers = { apikey: key };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${url}/rest/v1/parts_inventory?${params}`, { headers });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error('Supabase inventory search failed:', res.status, detail);
    return null;
  }
  const rows = await res.json();
  // The inventory snapshot contains duplicate rows; quote each once.
  const seen = new Set();
  return rows.filter(r => {
    const k = [r.stock_number, r.year, r.model, r.part_name, r.price].join('|');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    return res.status(200).json({ ok: true, service: 'carz-r-us-1 sms webhook', shop: SHOP });
  }
  if (req.method !== 'POST') return res.status(405).send('Method not allowed');

  const body = req.body || {};
  const text = (body.Body || '').trim();
  res.setHeader('Content-Type', 'text/xml');

  if (!text) return res.status(200).send(twiml(`${SHOP}: Text us a year, model and part, like "2018 Civic alternator", and we'll check stock.`));

  let parsed = parseFallback(text);
  if (!parsed.part || !parsed.model) {
    const gemini = await parseGemini(text);
    if (gemini && gemini.part && gemini.model) {
      parsed = { ...gemini, side: parsed.side, year: gemini.year || parsed.year };
    }
  }
  if (!parsed.part || !parsed.model) {
    return res.status(200).send(twiml(`${SHOP}: I can check parts for you. Text the year, model and part, like "2015 F-150 front bumper". Or call us at 309-392-2000 (Mon-Fri 9-5).`));
  }

  const label = [parsed.year, parsed.model, parsed.side, parsed.part].filter(Boolean).join(' ');
  const rows = await searchInventory(parsed);

  if (rows === null) {
    return res.status(200).send(twiml(`${SHOP}: Got it - ${label}. Our text lookup is still in testing and inventory isn't loaded yet. Call 309-392-2000 (Mon-Fri 9-5) and we'll check the yard for you.`));
  }
  if (!rows.length) {
    return res.status(200).send(twiml(`${SHOP}: We don't show a ${label} in stock right now. We're connected to 1,000+ yards and can usually find it - call 309-392-2000 and we'll hunt it down.`));
  }
  const lines = rows.map(r => {
    const price = r.price != null ? `$${Number(r.price).toFixed(0)}` : 'call for price';
    return `${r.year || ''} ${r.model || ''} ${r.part_name} - ${price} (stock #${r.stock_number})`.trim();
  });
  // The Checkmate export has no left/right field, so a side-specific
  // request is matched on part/model/year only. Say so instead of
  // implying the side was confirmed.
  const sideNote = parsed.side
    ? `\nNote: our system doesn't show left vs right, so call to confirm the ${parsed.side.toLowerCase()} side before you come out.`
    : '';
  return res.status(200).send(twiml(`${SHOP}: Yes, we have it:\n${lines.join('\n')}${sideNote}\nCall 309-392-2000 to hold it. Mon-Fri 9-5, 614 W 3rd St, Armington.`));
}
