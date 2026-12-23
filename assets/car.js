// Carz R Us 1 - vehicle detail page
document.addEventListener('DOMContentLoaded', loadCar);

const PHONES = { armington: '309-392-2000', heyworth: '309-557-0220' };
const PLACES = {
  armington: 'Armington — 614 W 3rd St, Armington, IL 61721',
  heyworth: 'Heyworth — 1281 W Cleveland St, Heyworth, IL 61745',
};
const money = n => '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
const titleOf = v => [v.year, v.make, v.model, v.trim].filter(Boolean).join(' ') || 'Vehicle';

async function loadCar() {
  const stock = new URLSearchParams(location.search).get('stock');
  const el = document.getElementById('carDetail');
  if (!stock) { el.innerHTML = '<p class="sub">No vehicle selected. <a href="/#cars">Browse all cars</a>.</p>'; return; }
  let v = null, all = [];
  try {
    const [one, list] = await Promise.all([
      fetch('/api/vehicles?stock=' + encodeURIComponent(stock)).then(r => r.json()),
      fetch('/api/vehicles').then(r => r.json()),
    ]);
    v = (one.vehicles || [])[0] || null;
    all = list.vehicles || [];
  } catch { /* handled below */ }
  if (!v) {
    el.innerHTML = '<p class="sub">That vehicle may have sold. <a href="/#cars">Browse current cars</a> or call 309-392-2000.</p>';
    renderRelated(all, null);
    return;
  }
  document.title = `${titleOf(v)} — ${v.price != null ? money(v.price) : 'Call for price'} | Carz R Us 1`;
  renderDetail(el, v);
  renderRelated(all, v);
}

function renderDetail(el, v) {
  el.replaceChildren();
  const h = document.createElement('h1');
  h.className = 'car-title';
  h.textContent = v.title || titleOf(v);
  el.appendChild(h);

  const sub = document.createElement('p');
  sub.className = 'sub';
  sub.textContent = [
    v.mileage != null ? Number(v.mileage).toLocaleString('en-US') + ' miles' : null,
    v.body_type, v.fuel_type, v.transmission,
    'Stock #' + v.stock_number,
    v.offer_type,
  ].filter(Boolean).join(' · ');
  el.appendChild(sub);

  const layout = document.createElement('div');
  layout.className = 'car-layout';

  // Gallery
  const gal = document.createElement('div');
  gal.className = 'gallery';
  const photos = Array.isArray(v.photo_urls) ? v.photo_urls : [];
  let idx = 0;
  const main = document.createElement('img');
  main.className = 'gallery-main';
  main.alt = titleOf(v);
  const counter = document.createElement('div');
  counter.className = 'gallery-counter';
  const thumbs = document.createElement('div');
  thumbs.className = 'gallery-thumbs';
  function show(i) {
    if (!photos.length) return;
    idx = (i + photos.length) % photos.length;
    main.src = photos[idx];
    counter.textContent = `${idx + 1} / ${photos.length}`;
    [...thumbs.children].forEach((t, j) => t.classList.toggle('active', j === idx));
  }
  if (photos.length) {
    gal.appendChild(main);
    const prev = document.createElement('button');
    prev.className = 'gallery-nav prev'; prev.textContent = '‹'; prev.setAttribute('aria-label', 'Previous photo');
    prev.onclick = () => show(idx - 1);
    const next = document.createElement('button');
    next.className = 'gallery-nav next'; next.textContent = '›'; next.setAttribute('aria-label', 'Next photo');
    next.onclick = () => show(idx + 1);
    gal.append(prev, next, counter);
    photos.forEach((src, i) => {
      const t = document.createElement('img');
      t.src = src; t.alt = ''; t.loading = 'lazy';
      t.onclick = () => show(i);
      thumbs.appendChild(t);
    });
    gal.appendChild(thumbs);
    show(0);
  } else {
    const ph = document.createElement('div');
    ph.className = 'no-photo'; ph.textContent = '🚗';
    gal.appendChild(ph);
  }
  layout.appendChild(gal);

  // Side panel: price, specs, call
  const side = document.createElement('div');
  side.className = 'car-side';
  const price = document.createElement('div');
  price.className = 'car-price';
  price.textContent = v.price != null ? money(v.price) : 'Call for price';
  side.appendChild(price);
  const note = document.createElement('p');
  note.className = 'meta';
  note.textContent = 'Cash & carry wholesale price. Layaway available. Call to confirm availability.';
  side.appendChild(note);

  const specs = [
    ['Located at', PLACES[v.location] || v.location],
    ['Year', v.year], ['Make', v.make], ['Model', v.model], ['Trim', v.trim],
    ['Mileage', v.mileage != null ? Number(v.mileage).toLocaleString('en-US') + ' miles' : null],
    ['Transmission', v.transmission], ['Body', v.body_type], ['Drive type', v.drive_type],
    ['Engine', v.engine_size], ['Cylinders', v.cylinders],
    ['Horsepower', v.horsepower], ['Fuel', v.fuel_type],
    ['Color', v.color], ['Interior color', v.interior_color],
    ['Doors', v.doors], ['Seats', v.seats], ['Condition', v.condition],
    ['Stock #', v.stock_number], ['VIN', v.vin],
  ].filter(([, val]) => val != null && val !== '');
  const table = document.createElement('table');
  table.className = 'spec-table';
  for (const [k, val] of specs) {
    const tr = document.createElement('tr');
    const th = document.createElement('th'); th.textContent = k;
    const td = document.createElement('td'); td.textContent = val;
    tr.append(th, td);
    table.appendChild(tr);
  }
  side.appendChild(table);

  const phone = PHONES[v.location] || PHONES.armington;
  const call = document.createElement('a');
  call.className = 'btn car-call';
  call.href = 'tel:+1' + phone.replace(/\D/g, '');
  call.textContent = 'Call ' + phone;
  side.appendChild(call);
  layout.appendChild(side);
  el.appendChild(layout);

  const featureLists = [
    ['Features', v.features],
    ['Safety features', v.safety_features],
  ].filter(([, list]) => Array.isArray(list) && list.length);
  for (const [heading, list] of featureLists) {
    const fh = document.createElement('h2');
    fh.textContent = heading;
    fh.style.marginTop = '40px';
    const fp = document.createElement('p');
    fp.className = 'car-desc';
    fp.textContent = list.join(' · ');
    el.append(fh, fp);
  }

  if (v.description) {
    const dh = document.createElement('h2');
    dh.textContent = 'About this vehicle';
    dh.style.marginTop = '40px';
    const dp = document.createElement('p');
    dp.className = 'car-desc';
    dp.textContent = v.description;
    el.append(dh, dp);
  }
}

function renderRelated(all, current) {
  const grid = document.getElementById('relatedGrid');
  if (!grid) return;
  let list = all.filter(v => !current || v.stock_number !== current.stock_number);
  if (current) {
    list.sort((a, b) =>
      ((b.make === current.make) - (a.make === current.make)) ||
      ((b.location === current.location) - (a.location === current.location)));
  }
  grid.replaceChildren();
  for (const v of list.slice(0, 4)) {
    const card = document.createElement('article');
    card.className = 'vehicle';
    const a = document.createElement('a');
    a.href = '/car.html?stock=' + encodeURIComponent(v.stock_number);
    if (v.photo_urls && v.photo_urls[0]) {
      const img = document.createElement('img');
      img.src = v.photo_urls[0]; img.alt = titleOf(v); img.loading = 'lazy';
      a.appendChild(img);
    }
    card.appendChild(a);
    const body = document.createElement('div');
    body.className = 'body';
    const t = document.createElement('h3');
    const tl = document.createElement('a');
    tl.href = a.href; tl.textContent = titleOf(v);
    t.appendChild(tl);
    const p = document.createElement('div');
    p.className = 'price';
    p.textContent = v.price != null ? money(v.price) : 'Call for price';
    const m = document.createElement('div');
    m.className = 'meta';
    m.textContent = [
      v.mileage != null ? Number(v.mileage).toLocaleString('en-US') + ' miles' : null,
      v.location === 'heyworth' ? 'Heyworth' : 'Armington',
      'Stock #' + v.stock_number,
    ].filter(Boolean).join(' · ');
    body.append(t, p, m);
    card.appendChild(body);
    grid.appendChild(card);
  }
}
