// Public VIN decoder via the free NHTSA vPIC service (no key needed).
// Query: /api/vin?vin=1FTFW1ET5DFC10312
// VINs are not stored or logged; they are only passed to NHTSA for decoding.

export default async function handler(req, res) {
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
