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

  const moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.className = 'btn dark parts-more';
  moreBtn.textContent = 'Show more parts';
  moreBtn.style.display = 'none';
  results.after(moreBtn);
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
