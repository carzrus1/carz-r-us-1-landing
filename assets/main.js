// Carz R Us 1 - site scripts
document.addEventListener('DOMContentLoaded', () => {
  loadVehicles();
});

async function loadVehicles() {
  const grid = document.getElementById('vehicleGrid');
  if (!grid) return;
  const countEl = document.getElementById('vehicleCount');
  const searchEl = document.getElementById('vehicleSearch');
  const locEl = document.getElementById('vehicleLocation');
  const sortEl = document.getElementById('vehicleSort');
  const filterEls = {
    make: document.getElementById('vehicleMake'),
    body_type: document.getElementById('vehicleBody'),
    fuel_type: document.getElementById('vehicleFuel'),
    transmission: document.getElementById('vehicleTrans'),
    drive_type: document.getElementById('vehicleDrive'),
  };
  const maxPriceEl = document.getElementById('vehicleMaxPrice');
  const maxMilesEl = document.getElementById('vehicleMaxMiles');
  let vehicles = [];

  const phones = { armington: '309-392-2000', heyworth: '309-557-0220' };
  const placeNames = { armington: 'Armington', heyworth: 'Heyworth' };
  const money = n => '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });

  function render() {
    const q = (searchEl.value || '').toLowerCase().trim();
    const loc = locEl.value;
    let list = vehicles.filter(v => {
      if (loc && v.location !== loc) return false;
      for (const [field, el] of Object.entries(filterEls)) {
        if (el && el.value && String(v[field] || '') !== el.value) return false;
      }
      if (maxPriceEl && maxPriceEl.value && !(v.price != null && v.price <= Number(maxPriceEl.value))) return false;
      if (maxMilesEl && maxMilesEl.value && !(v.mileage != null && v.mileage <= Number(maxMilesEl.value))) return false;
      if (!q) return true;
      const hay = [v.year, v.make, v.model, v.trim, v.stock_number, v.description]
        .filter(Boolean).join(' ').toLowerCase();
      return q.split(/\s+/).every(w => hay.includes(w));
    });
    if (sortEl.value === 'price-asc') list.sort((a, b) => (a.price ?? 1e9) - (b.price ?? 1e9));
    if (sortEl.value === 'price-desc') list.sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
    if (sortEl.value === 'mileage-asc') list.sort((a, b) => (a.mileage ?? 1e9) - (b.mileage ?? 1e9));
    if (sortEl.value === 'year-desc') list.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));

    countEl.textContent = vehicles.length
      ? `Showing ${list.length} of ${vehicles.length} vehicles — call to confirm availability.`
      : '';
    grid.replaceChildren();
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'inv-empty';
      empty.textContent = vehicles.length
        ? 'No vehicles match that search. Try a different make or model, or call us — inventory changes frequently.'
        : 'Live listings are being loaded. Call Armington at 309-392-2000 or Heyworth at 309-557-0220 for current cars.';
      grid.appendChild(empty);
      return;
    }
    for (const v of list) {
      const card = document.createElement('article');
      card.className = 'vehicle';
      const photo = Array.isArray(v.photo_urls) && v.photo_urls[0];
      if (photo) {
        const imgLink = document.createElement('a');
        imgLink.href = '/car.html?stock=' + encodeURIComponent(v.stock_number);
        const img = document.createElement('img');
        img.src = photo;
        img.alt = [v.year, v.make, v.model].filter(Boolean).join(' ');
        img.loading = 'lazy';
        imgLink.appendChild(img);
        card.appendChild(imgLink);
      } else {
        const ph = document.createElement('div');
        ph.className = 'no-photo';
        ph.textContent = '🚗';
        card.appendChild(ph);
      }
      const body = document.createElement('div');
      body.className = 'body';
      const title = document.createElement('h3');
      const link = document.createElement('a');
      link.href = '/car.html?stock=' + encodeURIComponent(v.stock_number);
      link.textContent = [v.year, v.make, v.model, v.trim].filter(Boolean).join(' ') || 'Vehicle';
      title.appendChild(link);
      body.appendChild(title);
      const price = document.createElement('div');
      price.className = 'price';
      price.textContent = v.price != null ? money(v.price) : 'Call for price';
      body.appendChild(price);
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = [
        v.mileage != null ? Number(v.mileage).toLocaleString('en-US') + ' miles' : null,
        placeNames[v.location] || null,
        v.stock_number && !String(v.stock_number).startsWith('WP-') ? 'Stock #' + v.stock_number : null,
      ].filter(Boolean).join(' · ');
      body.appendChild(meta);
      if (v.description) {
        const desc = document.createElement('p');
        desc.className = 'desc';
        desc.textContent = v.description;
        body.appendChild(desc);
      }
      const call = document.createElement('div');
      call.className = 'call';
      const phone = phones[v.location] || phones.armington;
      const a = document.createElement('a');
      a.className = 'btn';
      a.href = 'tel:+1' + phone.replace(/\D/g, '');
      a.textContent = 'Call ' + phone;
      call.appendChild(a);
      body.appendChild(call);
      card.appendChild(body);
      grid.appendChild(card);
    }
  }

  try {
    const res = await fetch('/api/vehicles');
    const data = await res.json();
    vehicles = Array.isArray(data.vehicles) ? data.vehicles : [];
  } catch {
    vehicles = [];
  }
  for (const [field, el] of Object.entries(filterEls)) {
    if (!el) continue;
    const values = [...new Set(vehicles.map(v => v[field]).filter(Boolean))].sort();
    for (const val of values) {
      const opt = document.createElement('option');
      opt.value = val; opt.textContent = val;
      el.appendChild(opt);
    }
  }
  for (const el of [searchEl, locEl, sortEl, maxPriceEl, maxMilesEl, ...Object.values(filterEls)])
    if (el) el.addEventListener('input', render);
  render();
}

// Parts search + order request
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('partsSearchForm');
  if (!form) return;
  const input = document.getElementById('partsQuery');
  const results = document.getElementById('partsResults');
  const count = document.getElementById('partsCount');
  const money = n => '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

  // --- VIN decode + Car-Part.com handoff ---
  let decodedVehicle = null; // {year, make, model, ...} from /api/vin

  // Customer words -> Car-Part.com part option text (their dropdown values).
  const CARPART_PARTS = [
    ['alternator', 'Alternator'], ['starter', 'Starter'],
    ['transmission', 'Transmission'], ['tranny', 'Transmission'],
    ['engine', 'Engine'], ['motor', 'Engine'],
    ['front door', 'Door Front (see also Door Shell, Front)'],
    ['rear door', 'Door Rear (side-see also Door Shell, Rear)'],
    ['door mirror', 'Mirror, Door'], ['mirror', 'Mirror, Door'],
    ['door handle', 'Door Handle, Outside'],
    ['window motor', 'Window Motor'], ['window regulator', 'Window Regulator (Front)'],
    ['door', 'Door Front (see also Door Shell, Front)'],
    ['front bumper', 'Bumper Assy (Front) includes cover'],
    ['rear bumper', 'Bumper Assy (Rear) includes cover'],
    ['bumper', 'Bumper Assy (Front) includes cover'],
    ['fender', 'Fender'], ['hood', 'Hood'],
    ['headlight', 'Headlight Assembly'], ['headlamp', 'Headlight Assembly'],
    ['tail light', 'Tail Light'], ['taillight', 'Tail Light'],
    ['radiator', 'Radiator'], ['condenser', 'Condenser'],
    ['a/c compressor', 'A/C Compressor'], ['ac compressor', 'A/C Compressor'],
    ['compressor', 'A/C Compressor'],
    ['wheel', 'Wheel (display w image)'], ['rim', 'Wheel (display w image)'],
    ['tire', 'Tire'], ['seat', 'Seat, Front'],
    ['steering rack', 'Steering Rack/Box/Gear'], ['steering gear', 'Steering Rack/Box/Gear'],
    ['rack and pinion', 'Steering Rack/Box/Gear'],
    ['caliper', 'Caliper'], ['rotor', 'Brake Rotor/Drum, Front'],
    ['differential', 'Differential Assembly (see also Carrier)'],
    ['rear end', 'Differential Assembly (see also Carrier)'],
    ['transfer case', 'Transfer Case'],
    ['driveshaft', 'Drive Shaft, Rear'], ['drive shaft', 'Drive Shaft, Rear'],
    ['fuel pump', 'Fuel Pump'], ['gas tank', 'Fuel Tank'], ['fuel tank', 'Fuel Tank'],
    ['exhaust manifold', 'Exhaust Manifold'],
    ['catalytic converter', 'Catalytic Converter'], ['cat converter', 'Catalytic Converter'],
    ['grille', 'Grille'], ['grill', 'Grille'],
    ['trunk lid', 'Trunk Lid/Hatch'], ['tailgate', 'Tailgate/Trunk Lid'],
    ['quarter panel', 'Quarter Panel'],
    ['control arm', 'Control Arm, Front Lower'],
    ['strut', 'Strut (see also Knee Assy)'], ['shock', 'Shock Absorber'],
    ['spindle', 'Spindle'], ['hub', 'Hub'],
    ['axle shaft', 'Axle Shaft'], ['cv axle', 'Axle Shaft'],
    ['power steering pump', 'Power Steering Pump'],
    ['water pump', 'Water Pump'], ['throttle body', 'Throttle Body/Throttle Valve Housing'],
    ['computer', 'Computer Box Engine'], ['ecm', 'Computer Box Engine'],
    ['radio', 'Radio/CD (see also A/C Control or TV Screen)'],
    ['air bag', 'Air Bag'], ['airbag', 'Air Bag'],
    ['instrument cluster', 'Instrument Cluster (see also Speedo)'],
    ['heater core', 'Heater Core'], ['blower motor', 'Blower Motor'],
    ['wiper motor', 'Wiper Motor, Front (Windshield)'],
    ['abs pump', 'Anti-Lock Brake Pump'],
    ['brake booster', 'Brake Booster'], ['master cylinder', 'Master Cylinder'],
    ['flywheel', 'Flywheel'], ['torque converter', 'Torque Convertor'],
    ['oil pan', 'Oil Pan, Engine'], ['valve cover', 'Valve Cover'],
    ['intake manifold', 'Intake Manifold'],
    ['turbo', 'Turbocharger/Supercharger'], ['intercooler', 'Intercooler'],
    ['leaf spring', 'Leaf Spring, Rear'], ['sway bar', 'Stabilizer Bar Only'],
    ['frame', 'Frame'], ['truck bed', 'Bed, Pickup'], ['cab', 'Cab'],
    ['sunroof', 'Sun Roof / T-Top'], ['windshield', 'Windshield'],
    ['back glass', 'Back Glass'], ['door glass', 'Front Door Glass'],
    ['axle', 'Axle Assy Rear (w. Housing)'],
  ];

  function parseSearch(q) {
    const lower = ' ' + q.toLowerCase() + ' ';
    const yearMatch = q.match(/\b(19|20)\d{2}\b/);
    let part = null, partWords = '';
    for (const [words, carpart] of CARPART_PARTS) {
      if (lower.includes(' ' + words + ' ') || lower.includes(' ' + words + 's ')) {
        if (words.length > partWords.length) { part = carpart; partWords = words; }
      }
    }
    let model = q.toLowerCase();
    if (yearMatch) model = model.replace(yearMatch[0], ' ');
    if (partWords) model = model.replace(partWords, ' ');
    model = model.replace(/\b(for|the|a|an|need|front|rear|left|right|driver|passenger)\b/g, ' ')
      .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    return { year: yearMatch ? yearMatch[0] : '', model, part };
  }

  function carpartModel(year, make, model) {
    const m = `${make || ''} ${model || ''}`.trim();
    if (/silverado/i.test(m)) return 'Chevy Truck-Silverado 1500 (1999 Up)';
    if (/\bf-?150\b/i.test(m)) return 'Ford Truck-F150';
    return m;
  }

  const carpartBox = document.createElement('div');
  carpartBox.className = 'carpart-box';
  carpartBox.style.display = 'none';
  results.after(carpartBox);

  function showCarpart(q) {
    const parsed = parseSearch(q);
    const year = (decodedVehicle && decodedVehicle.year) || parsed.year;
    const model = decodedVehicle
      ? carpartModel(year, decodedVehicle.make, decodedVehicle.model)
      : carpartModel(year, '', parsed.model);
    carpartBox.replaceChildren();
    const p = document.createElement('p');
    if (parsed.part && (year || model)) {
      p.textContent = 'Want to check yards nationwide too? We can send this same search to Car-Part.com — ' +
        'you will pick the exact version of the part there, then see listings from recyclers across the country. ' +
        'Or call us at 309-392-2000 and we will hunt it down for you.';
      const formEl = document.createElement('form');
      formEl.method = 'GET';
      formEl.action = 'https://www.car-part.com/cgi-bin/search.cgi';
      formEl.target = '_blank';
      formEl.rel = 'noopener';
      const fields = {
        userDate: year || '', userModel: model || '', userPart: parsed.part,
        userLocation: 'All States', userPreference: 'zip', userZip: '61721', userPage: '1',
      };
      for (const [name, value] of Object.entries(fields)) {
        const hidden = document.createElement('input');
        hidden.type = 'hidden'; hidden.name = name; hidden.value = value;
        formEl.appendChild(hidden);
      }
      const btn = document.createElement('button');
      btn.type = 'submit';
      btn.className = 'btn';
      btn.textContent = 'Search this part on Car-Part.com ↗';
      formEl.appendChild(btn);
      carpartBox.append(p, formEl);
    } else {
      p.textContent = 'Want to check yards nationwide too? Search Car-Part.com, or call us at 309-392-2000 and we will hunt it down for you.';
      const a = document.createElement('a');
      a.href = 'https://www.car-part.com/';
      a.target = '_blank';
      a.rel = 'noopener';
      a.className = 'btn';
      a.textContent = 'Search on Car-Part.com ↗';
      carpartBox.append(p, a);
    }
    carpartBox.style.display = '';
  }

  const moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.className = 'btn dark parts-more';
  moreBtn.textContent = 'Show more parts';
  moreBtn.style.display = 'none';
  results.after(moreBtn);
  moreBtn.after(carpartBox);
  let currentQ = '';
  let shown = 0;

  function renderParts(parts) {
    for (const p of parts) {
      const card = document.createElement('article');
      card.className = 'part-card';
      const t = document.createElement('h3');
      t.textContent = [p.year, p.make, p.model, p.part_name].filter(Boolean).join(' ');
      const price = document.createElement('div');
      price.className = 'price';
      price.textContent = p.price != null ? money(p.price) : 'Call for price';
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = 'Stock #' + p.stock_number + (p.description ? ' · ' + p.description : '');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Request this part';
      btn.onclick = () => {
        document.getElementById('orderMessage').value =
          `I need: ${t.textContent} (stock #${p.stock_number}${p.price != null ? ', listed ' + money(p.price) : ''}). Please confirm availability.`;
        document.getElementById('partsOrderForm').scrollIntoView({ behavior: 'smooth' });
      };
      card.append(t, price, meta, btn);
      results.appendChild(card);
    }
  }

  async function loadParts(offset) {
    const data = await fetch('/api/parts?q=' + encodeURIComponent(currentQ) + '&offset=' + offset).then(r => r.json());
    const parts = data.parts || [];
    renderParts(parts);
    shown += parts.length;
    const total = data.total != null ? data.total : shown;
    count.textContent = total
      ? `Showing ${shown} of ${total} match${total === 1 ? '' : 'es'} — call 309-392-2000 to confirm price and availability before you come.`
      : 'No matches in our yard right now. Send an order request below — we can check 1,000+ yards and new aftermarket.';
    moreBtn.style.display = data.hasMore ? '' : 'none';
    if (offset === 0) showCarpart(currentQ);
    moreBtn.disabled = false;
    moreBtn.textContent = 'Show more parts';
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    currentQ = q;
    shown = 0;
    count.textContent = 'Searching the yard…';
    results.replaceChildren();
    moreBtn.style.display = 'none';
    carpartBox.style.display = 'none';
    try {
      await loadParts(0);
    } catch {
      count.textContent = 'Search hit a snag — call the parts counter at 309-392-2000.';
    }
  });

  moreBtn.addEventListener('click', async () => {
    moreBtn.disabled = true;
    moreBtn.textContent = 'Loading…';
    try {
      await loadParts(shown);
    } catch {
      moreBtn.disabled = false;
      moreBtn.textContent = 'Show more parts';
      count.textContent = 'Search hit a snag — call the parts counter at 309-392-2000.';
    }
  });

  const vinForm = document.getElementById('vinForm');
  if (vinForm) {
    vinForm.addEventListener('submit', async e => {
      e.preventDefault();
      const status = document.getElementById('vinStatus');
      const vin = document.getElementById('vinInput').value.replace(/[\s-]/g, '').toUpperCase();
      if (!vin) return;
      status.textContent = 'Decoding your VIN…';
      try {
        const res = await fetch('/api/vin?vin=' + encodeURIComponent(vin));
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not decode that VIN.');
        decodedVehicle = data;
        const engine = [data.displacementL ? data.displacementL + 'L' : '',
          data.engineCylinders ? data.engineCylinders + '-cylinder' : ''].filter(Boolean).join(' ');
        const drive = data.driveType ? data.driveType.split('/')[0] : '';
        const label = [data.year, data.make, data.model, data.trim].filter(Boolean).join(' ');
        status.textContent = `Your vehicle: ${label}` +
          (engine || drive ? ` · ${[engine, drive].filter(Boolean).join(' · ')}` : '') +
          '. Now type the part you need above and hit Search Parts.' +
          (data.warning ? ' ' + data.warning : '');
        const typed = input.value.trim();
        const parsed = parseSearch(typed);
        const vehicleWords = [data.year, data.model].filter(Boolean).join(' ');
        if (parsed.part) {
          // They already named a part: search our yard for it on this vehicle now.
          input.value = `${vehicleWords} ${typed.replace(/\b(19|20)\d{2}\b/, '').trim()}`.trim();
          form.requestSubmit();
        } else {
          input.value = vehicleWords + ' ';
          input.placeholder = 'Part you need — e.g. alternator';
          input.focus();
        }
      } catch (err) {
        decodedVehicle = null;
        status.textContent = err.message || 'Could not decode that VIN — call 309-392-2000 and we will help.';
      }
    });
  }

  const order = document.getElementById('partsOrderForm');
  order.addEventListener('submit', async e => {
    e.preventDefault();
    const status = document.getElementById('orderStatus');
    status.textContent = 'Sending…';
    const body = Object.fromEntries(new FormData(order).entries());
    try {
      const res = await fetch('/api/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'failed');
      status.textContent = 'Got it — the parts counter will confirm price and availability. Need it faster? Call 309-392-2000.';
      order.reset();
    } catch (err) {
      status.textContent = err.message || 'Could not send — please call 309-392-2000.';
    }
  });
});

// Contact form
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('contactForm');
  if (!form) return;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const status = document.getElementById('contactStatus');
    status.textContent = 'Sending…';
    const body = Object.fromEntries(new FormData(form).entries());
    body.message = `[${body.topic || 'General'}] ${body.message}`;
    body.source = 'contact';
    try {
      const res = await fetch('/api/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'failed');
      status.textContent = 'Message sent — we\'ll get back to you. Need us sooner? Call 309-392-2000.';
      form.reset();
    } catch (err) {
      status.textContent = err.message || 'Could not send — please call 309-392-2000.';
    }
  });
});
