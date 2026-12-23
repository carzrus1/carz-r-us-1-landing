// Carz R Us 1 back office. Talks only to /api/admin/* on this site;
// the server checks login + role on every call.
'use strict';

const $ = id => document.getElementById(id);
const money = n => n == null ? 'Call for price' : '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const titleOf = v => v.title || [v.year, v.make, v.model, v.trim].filter(Boolean).join(' ') || 'Vehicle';
const statusLabel = s => ({ available: 'For sale', draft: 'Draft', sold: 'Sold', trashed: 'Trash', layaway: 'Layaway', pending: 'Pending' }[s] || s);
const derivedStatus = v => v.deleted_at ? 'trashed' : v.status;

let me = null;
let currentCar = null; // car being edited (null = adding)
let carsCache = [];
let leadsCache = [];
let leadStaff = [];
let currentLead = null;
let leadView = 'unread';
let pagesCache = [];
let postsCache = [];
let currentContent = null; // {type:'page'|'post', item|null}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json', 'X-Admin-Request': '1' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch { /* keep empty */ }
  if (res.status === 401 && me) { showLogin(); }
  if (!res.ok) {
    const err = new Error(data.error || 'Something went wrong. Try again.');
    err.code = data.code;
    throw err;
  }
  return data;
}

function banner(message, kind = 'ok') {
  const b = $('banner');
  b.textContent = message;
  b.className = 'banner ' + kind;
  b.hidden = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
  clearTimeout(banner.timer);
  banner.timer = setTimeout(() => { b.hidden = true; }, 8000);
}

function show(view) {
  for (const id of ['loginView', 'setupView', 'passwordView', 'carsView', 'editView', 'leadsView', 'leadDetailView', 'demandView', 'pagesView', 'blogView', 'contentEditView', 'usersView']) {
    $(id).hidden = id !== view;
  }
  document.querySelectorAll('#mainNav .nav-btn[data-view]').forEach(btn => {
    btn.classList.toggle('active',
      btn.dataset.view === view.replace('View', '') ||
      (view === 'editView' && btn.dataset.view === 'cars') ||
      (view === 'leadDetailView' && btn.dataset.view === 'leads') ||
      (view === 'contentEditView' && currentContent &&
        btn.dataset.view === (currentContent.type === 'page' ? 'pages' : 'blog')));
  });
}

function showLogin() {
  me = null;
  $('mainNav').hidden = true;
  $('whoRow').hidden = true;
  show('loginView');
}

function showApp() {
  $('mainNav').hidden = false;
  $('whoRow').hidden = false;
  $('whoRow').textContent =
    `Logged in as ${me.display_name || me.email} (${me.role})`;
  $('usersNav').hidden = me.role !== 'admin';
  $('leadsNav').hidden = !['admin', 'sales'].includes(me.role);
  $('pagesNav').hidden = !['admin', 'editor'].includes(me.role);
  $('blogNav').hidden = !['admin', 'editor'].includes(me.role);
  refreshLeadBadge();
  if (me.must_change_password) {
    $('passwordHeading').textContent = 'Set Your New Password';
    $('passwordSub').textContent =
      'You logged in with a temporary password. Set your own password to continue.';
    show('passwordView');
  } else {
    show('carsView');
    loadCars();
  }
}

// ---------- Login / password ----------
$('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('loginError').textContent = '';
  $('loginBtn').disabled = true;
  try {
    const { user } = await api('/api/admin/auth', {
      method: 'POST',
      body: { action: 'login', email: $('loginEmail').value, password: $('loginPassword').value },
    });
    me = user;
    $('loginPassword').value = '';
    showApp();
  } catch (err) {
    $('loginError').textContent = err.message;
  } finally {
    $('loginBtn').disabled = false;
  }
});

$('logoutBtn').addEventListener('click', async () => {
  try { await api('/api/admin/auth', { method: 'POST', body: { action: 'logout' } }); } catch { /* still log out locally */ }
  showLogin();
});

$('passwordForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('passwordError').textContent = '';
  if ($('newPassword').value !== $('newPassword2').value) {
    $('passwordError').textContent = 'The two new passwords do not match.';
    return;
  }
  try {
    await api('/api/admin/auth', {
      method: 'POST',
      body: {
        action: 'change-password',
        current_password: $('currentPassword').value,
        new_password: $('newPassword').value,
      },
    });
    me.must_change_password = false;
    $('passwordForm').reset();
    banner('Password saved. You are all set.');
    showApp();
  } catch (err) {
    $('passwordError').textContent = err.message;
  }
});

document.querySelectorAll('#mainNav .nav-btn[data-view]').forEach(btn => {
  btn.addEventListener('click', () => {
    if (me && me.must_change_password) { show('passwordView'); return; }
    const view = btn.dataset.view;
    if (view === 'cars') { show('carsView'); loadCars(); refreshLeadBadge(); }
    if (view === 'leads') { show('leadsView'); loadLeads(); }
    if (view === 'demand') { show('demandView'); loadDemand(); }
    if (view === 'users') { show('usersView'); loadUsers(); }
    if (view === 'pages') { show('pagesView'); loadContent(); }
    if (view === 'blog') { show('blogView'); loadContent(); }
    if (view === 'password') {
      $('passwordHeading').textContent = 'Change My Password';
      $('passwordSub').textContent = 'Pick a new password at least 10 characters long.';
      show('passwordView');
    }
  });
});

// ---------- Cars list ----------
async function loadCars() {
  const params = new URLSearchParams({
    status: $('statusFilter').value,
    location: $('locationFilter').value,
    q: $('searchBox').value.trim(),
    sort: $('sortSelect').value,
  });
  try {
    const { cars, counts } = await api('/api/admin/cars?' + params);
    carsCache = cars;
    renderCounts(counts);
    renderCars(cars);
  } catch (err) {
    if (me) banner(err.message, 'err');
  }
}

function renderCounts(c) {
  const cards = [
    ['available', c.available, 'For sale'],
    ['draft', c.draft, 'Drafts'],
    ['sold', c.sold, 'Sold'],
    ['trashed', c.trashed, 'Trash'],
    ['armington', c.armington, 'Armington lot'],
    ['heyworth', c.heyworth, 'Heyworth lot'],
    ['stale60', c.stale60 || 0, 'On lot 60+ days'],
    ['stale90', c.stale90 || 0, 'On lot 90+ days'],
  ];
  $('counts').innerHTML = cards.map(([key, n, label]) =>
    `<button type="button" class="count-card${key.startsWith('stale') && n > 0 ? ' stale-card' : ''}" data-count="${key}"><strong>${n}</strong><span>${label}</span></button>`
  ).join('');
  document.querySelectorAll('[data-count]').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.count;
      if (key === 'armington' || key === 'heyworth') {
        $('locationFilter').value = key;
        $('statusFilter').value = 'all';
      } else {
        $('statusFilter').value = key;
        $('locationFilter').value = 'all';
        if (key.startsWith('stale')) $('sortSelect').value = 'days_desc';
      }
      loadCars();
    });
  });
}

function renderCars(cars) {
  $('carsSummary').textContent = cars.length === 1 ? '1 car' : `${cars.length} cars`;
  $('carsEmpty').hidden = cars.length > 0;
  $('carsBody').innerHTML = cars.map(v => {
    const status = derivedStatus(v);
    const photo = (v.photo_urls || [])[0];
    const actions = [
      `<button class="btn small" data-act="edit" data-id="${v.id}">Edit</button>`,
    ];
    if (status === 'available' || status === 'draft') {
      actions.push(`<button class="btn small dark" data-act="mark_sold" data-id="${v.id}">Mark Sold</button>`);
    }
    if (status === 'draft' || status === 'sold') {
      actions.push(`<button class="btn small dark" data-act="publish" data-id="${v.id}">Publish</button>`);
    }
    if (status !== 'trashed') {
      actions.push(`<button class="btn small ghost" data-act="trash" data-id="${v.id}">Trash</button>`);
    } else {
      actions.push(`<button class="btn small dark" data-act="restore" data-id="${v.id}">Restore</button>`);
      if (me.role === 'admin') {
        actions.push(`<button class="btn small ghost" data-act="delete_permanent" data-id="${v.id}">Delete Forever</button>`);
      }
    }
    return `<tr>
      <td>${photo ? `<img class="thumb" src="${esc(photo)}" alt="" loading="lazy">` : '<div class="thumb-none">🚗</div>'}</td>
      <td class="stock-cell">${esc(v.stock_number || '—')}</td>
      <td><div class="car-name">${esc(titleOf(v))}${v.featured ? ' ★' : ''}</div>
          <div class="car-sub">${esc([v.body_type, v.color, v.transmission].filter(Boolean).join(' · '))}
          <span class="pill ${v.managed_in_backoffice ? 'managed' : 'synced'}">${v.managed_in_backoffice ? 'Back office' : 'Synced'}</span>
          ${v.stale_level ? `<span class="pill ${v.stale_level}">On lot ${v.days_on_lot} days</span>` : ''}</div></td>
      <td class="price-cell">${money(v.price)}
          ${v.stale_suggestion ? `<div class="stale-suggestion">${esc(v.stale_suggestion)}</div>` : ''}</td>
      <td>${v.mileage != null ? Number(v.mileage).toLocaleString('en-US') : '—'}</td>
      <td>${v.location === 'heyworth' ? 'Heyworth' : 'Armington'}</td>
      <td><span class="pill ${status}">${statusLabel(status)}</span></td>
      <td>${v.offer_type ? `<span class="pill offer">${esc(v.offer_type)}</span>` : '—'}</td>
      <td><div class="row-actions">${actions.join('')}</div></td>
    </tr>`;
  }).join('');
}

$('carsBody').addEventListener('click', async e => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = btn.dataset.id;
  const act = btn.dataset.act;
  const car = carsCache.find(v => String(v.id) === String(id));
  if (act === 'edit') { openEdit(car); return; }
  const confirms = {
    mark_sold: `Mark ${titleOf(car)} (stock #${car.stock_number}) as SOLD?`,
    trash: `Move ${titleOf(car)} (stock #${car.stock_number}) to the trash? It will come off the website. You can restore it later.`,
    delete_permanent: `Permanently delete ${titleOf(car)} (stock #${car.stock_number}) and its uploaded photos? This cannot be undone.`,
  };
  if (confirms[act] && !confirm(confirms[act])) return;
  btn.disabled = true;
  try {
    await api('/api/admin/cars', { method: 'POST', body: { id, action: act } });
    banner(act === 'delete_permanent' ? 'Car deleted.' : 'Saved.');
    loadCars();
  } catch (err) {
    banner(err.message, 'err');
    btn.disabled = false;
  }
});

let searchTimer;
$('searchBox').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadCars, 300);
});
for (const id of ['statusFilter', 'locationFilter', 'sortSelect']) {
  $(id).addEventListener('change', loadCars);
}
$('addCarBtn').addEventListener('click', () => openEdit(null));
$('backToCars').addEventListener('click', () => { show('carsView'); loadCars(); });

// ---------- Car form ----------
const FIELDS = [
  { section: 'The Basics', fields: [
    ['stock_number', 'Stock # *', 'text'],
    ['year', 'Year', 'number'],
    ['make', 'Make', 'text'],
    ['model', 'Model', 'text'],
    ['trim', 'Trim', 'text'],
    ['title', 'Listing title (blank = year make model trim)', 'text', 'wide'],
    ['location', 'Located at', 'select', '', [['armington', 'Armington'], ['heyworth', 'Heyworth']]],
    ['status', 'Status', 'select', '', [['draft', 'Draft — not on website'], ['available', 'For sale — on website'], ['sold', 'Sold'], ['layaway', 'Layaway'], ['pending', 'Pending']]],
    ['featured', 'Featured car ★', 'checkbox'],
    ['offer_type', 'Offer type', 'select', '', [['', 'None'], ['Special', 'Special'], ['Reduced', 'Reduced'], ['Must Go', 'Must Go'], ['Sold', 'Sold']]],
  ]},
  { section: 'Price & Miles', fields: [
    ['price', 'Price ($)', 'number'],
    ['price_type', 'Price type (e.g. Cash price)', 'text'],
    ['mileage', 'Mileage', 'number'],
    ['vin', 'VIN', 'text'],
  ]},
  { section: 'Specs', fields: [
    ['body_type', 'Body (SUV, Truck, Sedan…)', 'text'],
    ['vehicle_type', 'Type', 'text'],
    ['condition', 'Condition', 'select', '', [['', '—'], ['Used', 'Used'], ['New', 'New'], ['Certified', 'Certified']]],
    ['fuel_type', 'Fuel', 'text'],
    ['transmission', 'Transmission', 'text'],
    ['drive_type', 'Drive type (FWD, AWD, 4WD…)', 'text'],
    ['cylinders', 'Cylinders', 'text'],
    ['engine_size', 'Engine size', 'text'],
    ['horsepower', 'Horsepower', 'number'],
    ['color', 'Color', 'text'],
    ['interior_color', 'Interior color', 'text'],
    ['doors', 'Doors', 'number'],
    ['seats', 'Seats', 'number'],
  ]},
  { section: 'Features & Description', fields: [
    ['features', 'Features (one per line)', 'textarea', 'wide'],
    ['safety_features', 'Safety features (one per line)', 'textarea', 'wide'],
    ['description', 'Description', 'textarea', 'wide'],
  ]},
];

function buildForm(car) {
  const form = $('carForm');
  form.innerHTML = FIELDS.map(group => `
    <fieldset><legend>${group.section}</legend><div class="form-grid">
      ${group.fields.map(([name, label, type, cls, options]) => {
        const value = car ? car[name] : null;
        if (type === 'select') {
          return `<label class="${cls || ''}">${label}
            <select name="${name}">${options.map(([v, l]) =>
              `<option value="${esc(v)}" ${String(value ?? '') === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}
            </select></label>`;
        }
        if (type === 'checkbox') {
          return `<label class="check-row ${cls || ''}">
            <input type="checkbox" name="${name}" ${value ? 'checked' : ''}> ${label}</label>`;
        }
        if (type === 'textarea') {
          const text = Array.isArray(value) ? value.join('\n') : (value ?? '');
          return `<label class="${cls || ''}">${label}
            <textarea name="${name}">${esc(text)}</textarea></label>`;
        }
        return `<label class="${cls || ''}">${label}
          <input type="${type}" name="${name}" value="${esc(value ?? '')}" ${name === 'stock_number' ? 'required' : ''}>
        </label>`;
      }).join('')}
    </div></fieldset>`).join('') + `
    <div class="ai-row">
      <button class="btn dark" type="button" id="aiDescBtn">✨ Write Description with AI</button>
      <span class="ai-status" id="aiDescStatus" role="status">Drafts the Description from the specs above. You review and edit it before saving — nothing publishes on its own. AI can take up to a minute; if it is slow, a ready-made draft appears instead.</span>
    </div>
    <div class="vin-row">
      <button class="btn dark" type="button" id="decodeVinBtn">Decode VIN &amp; Fill Empty Fields</button>
      <span class="vin-status" id="vinStatus" role="status">Enter a VIN above, then decode to fill year, make, model and specs. Fields you already filled are left alone.</span>
    </div>
    <div class="save-row">
      <button class="btn" type="submit" data-save="publish">Save &amp; Publish</button>
      <button class="btn dark" type="submit" data-save="draft">Save as Draft</button>
      <button class="btn ghost" type="button" id="cancelEdit">Cancel</button>
    </div>
    <p class="form-error" id="carError" role="alert"></p>`;
  $('cancelEdit').addEventListener('click', () => { show('carsView'); loadCars(); });
  $('decodeVinBtn').addEventListener('click', decodeVinIntoForm);
  $('aiDescBtn').addEventListener('click', writeAiDescription);
}


async function writeAiDescription() {
  const form = $('carForm');
  const status = $('aiDescStatus');
  const btn = $('aiDescBtn');
  const descEl = form.elements.description;
  if (descEl.value.trim() &&
      !confirm('Replace the current description with a new AI draft? Your current text will be lost unless you copy it first.')) {
    return;
  }
  const car = {};
  for (const group of FIELDS) {
    for (const [name, , type] of group.fields) {
      const el = form.elements[name];
      if (el) car[name] = type === 'checkbox' ? el.checked : el.value;
    }
  }
  btn.disabled = true;
  const started = Date.now();
  const tick = () => {
    const secs = Math.round((Date.now() - started) / 1000);
    status.textContent = `Writing… (${secs}s) AI can take up to a minute on the free tier. You can keep filling in other fields.`;
  };
  tick();
  const timer = setInterval(tick, 1000);
  try {
    const result = await api('/api/admin/cars', {
      method: 'POST', body: { action: 'ai_description', car },
    });
    descEl.value = result.description;
    descEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    status.textContent = result.source === 'ai'
      ? 'AI draft is in the Description box. Read it over, fix anything, then Save.'
      : 'AI was slow or unavailable, so a ready-made draft from the specs is in the Description box. Edit it, then Save.';
  } catch (err) {
    status.textContent = err.message || 'Could not write a description. Try again.';
  } finally {
    clearInterval(timer);
    btn.disabled = false;
  }
}

async function decodeVinIntoForm() {
  const form = $('carForm');
  const status = $('vinStatus');
  const vin = (form.elements.vin.value || '').replace(/[\s-]/g, '').toUpperCase();
  if (!vin) { status.textContent = 'Type or paste the VIN first, then decode.'; return; }
  status.textContent = 'Decoding VIN…';
  try {
    const res = await fetch('/api/vin?vin=' + encodeURIComponent(vin));
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || 'Could not decode that VIN.');
    const drive = (d.driveType || '').toLowerCase();
    const driveType = drive.includes('4wd') || drive.includes('4-wheel') || drive.includes('4x4') ? '4WD'
      : drive.includes('awd') || drive.includes('all-wheel') ? 'AWD'
      : drive.includes('fwd') || drive.includes('front') ? 'FWD'
      : drive.includes('rwd') || drive.includes('rear') ? 'RWD' : '';
    const body = (d.bodyClass || '').toLowerCase();
    const bodyType = body.includes('pickup') ? 'Truck'
      : body.includes('sport utility') || body.includes('suv') ? 'SUV'
      : body.includes('sedan') ? 'Sedan'
      : body.includes('coupe') ? 'Coupe'
      : body.includes('hatchback') ? 'Hatchback'
      : body.includes('van') || body.includes('minivan') ? 'Van'
      : body.includes('convertible') ? 'Convertible'
      : body.includes('wagon') ? 'Wagon' : (d.bodyClass || '');
    const trans = (d.transmission || '').toLowerCase();
    const transmission = trans.includes('automatic') ? 'Automatic'
      : trans.includes('manual') ? 'Manual'
      : trans.includes('cvt') ? 'CVT' : (d.transmission || '');
    const fuel = (d.fuel || '').toLowerCase();
    const fuelType = fuel.includes('diesel') ? 'Diesel'
      : fuel.includes('electric') ? 'Electric'
      : fuel.includes('hybrid') ? 'Hybrid'
      : fuel.includes('gasoline') || fuel.includes('flex') ? 'Gasoline' : (d.fuel || '');
    const values = {
      year: d.year, make: d.make, model: d.model, trim: d.trim,
      body_type: bodyType, fuel_type: fuelType, transmission,
      drive_type: driveType, cylinders: d.engineCylinders,
      engine_size: d.displacementL ? d.displacementL + 'L' : '',
      doors: d.doors,
    };
    const labels = { year: 'Year', make: 'Make', model: 'Model', trim: 'Trim',
      body_type: 'Body', fuel_type: 'Fuel', transmission: 'Transmission',
      drive_type: 'Drive type', cylinders: 'Cylinders', engine_size: 'Engine size',
      doors: 'Doors' };
    const filled = [];
    for (const [name, value] of Object.entries(values)) {
      const el = form.elements[name];
      if (!el || value == null || value === '') continue;
      if (String(el.value || '').trim() !== '') continue; // never overwrite staff entries
      el.value = value;
      filled.push(labels[name]);
    }
    const label = [d.year, d.make, d.model, d.trim].filter(Boolean).join(' ');
    status.textContent = filled.length
      ? `Decoded: ${label}. Filled: ${filled.join(', ')}. Check them over, then save.`
      : `Decoded: ${label}. Nothing filled — those fields already had values.`;
    if (d.warning) status.textContent += ' ' + d.warning;
  } catch (err) {
    status.textContent = err.message || 'Could not decode that VIN.';
  }
}

function openEdit(car) {
  currentCar = car;
  $('editHeading').textContent = car
    ? `Edit ${titleOf(car)} — Stock #${car.stock_number || ''}`
    : 'Add a Car';
  const notice = $('managedNotice');
  if (car && !car.managed_in_backoffice) {
    notice.textContent =
      'This car came from the daily website sync. When you save it here, the back office ' +
      'takes over this car: the sync will stop overwriting it and will not mark it sold on its own.';
    notice.hidden = false;
  } else if (car) {
    notice.textContent =
      'This car is managed in the back office. The daily sync leaves it alone — ' +
      'mark it sold here when it sells.';
    notice.hidden = false;
  } else {
    notice.hidden = true;
  }
  buildForm(car);
  renderPhotos();
  show('editView');
  window.scrollTo({ top: 0 });
}

$('carForm').addEventListener('submit', async e => {
  e.preventDefault();
  const saveAs = e.submitter && e.submitter.dataset.save;
  const data = {};
  for (const group of FIELDS) {
    for (const [name, , type] of group.fields) {
      const el = e.target.elements[name];
      if (!el) continue;
      data[name] = type === 'checkbox' ? el.checked : el.value;
    }
  }
  if (saveAs === 'publish' && data.status === 'draft') data.status = 'available';
  if (saveAs === 'draft') data.status = 'draft';
  $('carError').textContent = '';
  try {
    let result;
    if (currentCar) {
      result = await api('/api/admin/cars', {
        method: 'PUT', body: { id: currentCar.id, ...data },
      });
      banner('Car saved.');
    } else {
      result = await api('/api/admin/cars', { method: 'POST', body: data });
      banner('Car added. Now you can upload its photos below.');
    }
    currentCar = result.car;
    $('editHeading').textContent =
      `Edit ${titleOf(currentCar)} — Stock #${currentCar.stock_number || ''}`;
    buildForm(currentCar);
    renderPhotos();
  } catch (err) {
    $('carError').textContent = err.message;
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  }
});

// ---------- Photos ----------
function renderPhotos() {
  const grid = $('photoGrid');
  const photos = currentCar ? (currentCar.photo_urls || []) : [];
  $('uploadLabel').style.display = currentCar ? '' : 'none';
  $('photoHelp').textContent = currentCar
    ? 'The first photo is the main photo customers see first. Use the arrows to reorder, ★ to make a photo the main one, ✕ to remove it.'
    : 'Save the car first, then come back here to upload photos.';
  grid.innerHTML = photos.map((url, i) => `
    <div class="photo-card">
      ${i === 0 ? '<div class="main-badge">Main photo</div>' : ''}
      <img src="${esc(url)}" alt="" loading="lazy">
      <div class="photo-tools">
        <button type="button" data-photo="left" data-i="${i}" title="Move left" ${i === 0 ? 'disabled' : ''}>←</button>
        <button type="button" data-photo="main" data-i="${i}" title="Make main photo">★</button>
        <button type="button" data-photo="right" data-i="${i}" title="Move right" ${i === photos.length - 1 ? 'disabled' : ''}>→</button>
        <button type="button" data-photo="delete" data-i="${i}" title="Remove photo">✕</button>
      </div>
    </div>`).join('') || '<p class="sub">No photos yet.</p>';
}

$('photoGrid').addEventListener('click', async e => {
  const btn = e.target.closest('button[data-photo]');
  if (!btn || !currentCar) return;
  const i = Number(btn.dataset.i);
  const photos = [...(currentCar.photo_urls || [])];
  const act = btn.dataset.photo;
  try {
    if (act === 'delete') {
      if (!confirm('Remove this photo from the car?')) return;
      const { car } = await api('/api/admin/cars', {
        method: 'POST', body: { id: currentCar.id, action: 'photo_delete', url: photos[i] },
      });
      currentCar = car;
    } else {
      if (act === 'left') [photos[i - 1], photos[i]] = [photos[i], photos[i - 1]];
      if (act === 'right') [photos[i + 1], photos[i]] = [photos[i], photos[i + 1]];
      if (act === 'main') photos.unshift(photos.splice(i, 1)[0]);
      const { car } = await api('/api/admin/cars', {
        method: 'POST', body: { id: currentCar.id, action: 'photo_order', photo_urls: photos },
      });
      currentCar = car;
    }
    renderPhotos();
  } catch (err) {
    banner(err.message, 'err');
  }
});

// Resize/compress in the browser so uploads are fast and storage stays small.
function preparePhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const max = 1600;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(blob => {
        if (!blob) return reject(new Error('Could not read that photo.'));
        const reader = new FileReader();
        reader.onload = () => resolve({
          content_type: 'image/jpeg',
          data_base64: String(reader.result).split(',')[1],
        });
        reader.onerror = () => reject(new Error('Could not read that photo.'));
        reader.readAsDataURL(blob);
      }, 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error(`Could not read ${file.name}.`)); };
    img.src = objectUrl;
  });
}

$('photoInput').addEventListener('change', async e => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length || !currentCar) return;
  let done = 0;
  for (const file of files) {
    $('uploadStatus').textContent = `Uploading photo ${done + 1} of ${files.length}…`;
    try {
      const prepared = await preparePhoto(file);
      const { car } = await api('/api/admin/photos', {
        method: 'POST',
        body: { vehicle_id: currentCar.id, filename: file.name, ...prepared },
      });
      currentCar = car;
      done++;
      renderPhotos();
    } catch (err) {
      banner(`${file.name}: ${err.message}`, 'err');
      break;
    }
  }
  $('uploadStatus').textContent = done
    ? `${done} photo${done === 1 ? '' : 's'} uploaded.`
    : '';
});

// ---------- Leads inbox ----------
const leadStatusLabel = s => ({
  new: 'New', working: 'Working on it', contacted: 'Contacted customer',
  waiting: 'Waiting on customer', closed: 'Closed',
}[s] || s);
const leadSourceLabel = s => ({
  'parts-order': 'Parts request', contact: 'Contact form',
  careers: 'Job application', website: 'Website',
}[s] || s);
const fmtWhen = iso => iso ? new Date(iso).toLocaleString('en-US', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
}) : '—';

async function refreshLeadBadge() {
  const badge = $('leadsBadge');
  const alertBox = $('leadsAlert');
  if (!me || !['admin', 'sales'].includes(me.role) || me.must_change_password) {
    badge.hidden = true;
    alertBox.hidden = true;
    return;
  }
  try {
    const { counts } = await api('/api/admin/leads?counts=1');
    badge.textContent = counts.unread;
    badge.hidden = counts.unread === 0;
    if (counts.unread > 0) {
      alertBox.textContent =
        `📥 ${counts.unread} unread customer lead${counts.unread === 1 ? '' : 's'}` +
        (counts.new_today ? ` (${counts.new_today} new today)` : '') +
        ' — tap to open the leads inbox.';
      alertBox.hidden = false;
    } else {
      alertBox.hidden = true;
    }
  } catch { /* badge is best-effort; inbox itself reports errors */ }
}
$('leadsAlert').addEventListener('click', () => { show('leadsView'); loadLeads(); });

async function loadLeads() {
  const params = new URLSearchParams({
    view: leadView,
    status: $('leadStatusFilter').value,
    source: $('leadSourceFilter').value,
    q: $('leadSearch').value.trim(),
    sort: $('leadSort').value,
  });
  document.querySelectorAll('#leadTabs button').forEach(btn =>
    btn.classList.toggle('active', btn.dataset.leadView === leadView));
  try {
    const { leads, counts, staff } = await api('/api/admin/leads?' + params);
    leadsCache = leads;
    leadStaff = staff || [];
    $('leadsSummary').textContent =
      `${counts.unread} unread · ${counts.new_today} new today · ` +
      `${counts.mine} assigned to you · ${counts.unassigned} unassigned · ` +
      `${counts.hot || 0} 🔥 hot · ${counts.total} total. ` +
      'New website messages also email Cevat every 30 minutes.';
    renderLeads(leads);
    refreshLeadBadge();
  } catch (err) {
    if (me) banner(err.message, 'err');
  }
}

function renderLeads(leads) {
  $('leadsEmpty').hidden = leads.length > 0;
  $('leadsBody').innerHTML = leads.map(l => {
    const unread = !l.read_at;
    const snippet = String(l.message || '').replace(/\s+/g, ' ').slice(0, 110);
    return `<tr class="${unread ? 'unread' : ''}">
      <td>${unread ? '<span class="unread-dot" title="Unread"></span>' : ''}${esc(fmtWhen(l.created_at))}</td>
      <td><div class="lead-name">${l.is_hot ? '<span class="pill hot">🔥 Hot</span> ' : ''}${esc(l.name || 'No name')}</div>
          <div class="lead-sub">${esc(l.phone || '')}${l.email ? ' · ' + esc(l.email) : ''}</div></td>
      <td><span class="pill lead-source">${esc(leadSourceLabel(l.source))}</span></td>
      <td class="lead-snippet">${esc(snippet)}${l.note_count ? ` <span class="lead-sub">(${l.note_count} note${l.note_count === 1 ? '' : 's'})</span>` : ''}</td>
      <td><span class="pill lead-${esc(l.status)}">${esc(leadStatusLabel(l.status))}</span></td>
      <td>${esc(l.assigned_name || '—')}</td>
      <td><div class="row-actions">
        <button class="btn small" data-lead-open="${l.id}">Open</button>
      </div></td>
    </tr>`;
  }).join('');
}

document.querySelectorAll('#leadTabs button').forEach(btn => {
  btn.addEventListener('click', () => { leadView = btn.dataset.leadView; loadLeads(); });
});
let leadSearchTimer;
$('leadSearch').addEventListener('input', () => {
  clearTimeout(leadSearchTimer);
  leadSearchTimer = setTimeout(loadLeads, 300);
});
for (const id of ['leadStatusFilter', 'leadSourceFilter', 'leadSort']) {
  $(id).addEventListener('change', loadLeads);
}
$('leadsBody').addEventListener('click', e => {
  const btn = e.target.closest('button[data-lead-open]');
  if (btn) openLead(btn.dataset.leadOpen);
});
$('backToLeads').addEventListener('click', () => { show('leadsView'); loadLeads(); });

async function openLead(id) {
  try {
    const { lead, notes, staff } = await api('/api/admin/leads?id=' + encodeURIComponent(id));
    currentLead = lead;
    leadStaff = staff || leadStaff;
    renderLeadDetail(lead, notes);
    show('leadDetailView');
    window.scrollTo({ top: 0 });
    refreshLeadBadge();
  } catch (err) {
    banner(err.message, 'err');
  }
}

function renderLeadDetail(lead, notes) {
  $('leadHeading').textContent = lead.name || 'Customer Lead';
  const phoneDigits = String(lead.phone || '').replace(/[^0-9+]/g, '');
  $('leadDetail').innerHTML = `
    <div class="lead-meta">
      <span class="pill lead-source">${esc(leadSourceLabel(lead.source))}</span>
      ${lead.is_hot ? '<span class="pill hot">🔥 Hot</span>' : ''}
      <span class="pill lead-${esc(lead.status)}">${esc(leadStatusLabel(lead.status))}</span>
      <span class="lead-sub">Received ${esc(fmtWhen(lead.created_at))}` +
      (lead.read_by_name ? ` · read by ${esc(lead.read_by_name)}` : '') + `</span>
    </div>
    <p class="lead-contact">
      ${lead.phone ? `📞 <a href="tel:${esc(phoneDigits)}">${esc(lead.phone)}</a>` : 'No phone given'}
      ${lead.email ? ` &nbsp;·&nbsp; ✉️ <a href="mailto:${esc(lead.email)}">${esc(lead.email)}</a>` : ''}
    </p>
    <div class="lead-message">${esc(lead.message || '(no message)')}</div>
    ${lead.is_hot ? `<div class="hot-reasons"><strong>🔥 Hot lead</strong> (score ${lead.hot_score ?? '—'}) — call this one first.` +
      ((lead.hot_reasons || []).length
        ? `<br>Why: ${esc(lead.hot_reasons.join(' · '))}` : '') + '</div>' : ''}`;
  $('leadAssign').innerHTML =
    '<option value="">Unassigned</option>' +
    leadStaff.map(s =>
      `<option value="${esc(s.id)}" ${lead.assigned_to === s.id ? 'selected' : ''}>${esc(s.name)} (${esc(s.role)})</option>`
    ).join('');
  $('leadStatus').value = lead.status;
  $('leadDelete').hidden = me.role !== 'admin';
  $('leadError').textContent = '';
  renderLeadNotes(notes || []);
}

function renderLeadNotes(notes) {
  $('leadNotes').innerHTML = notes.length ? notes.map(n => `
    <div class="note">
      <div class="note-head">${esc(n.author_name || 'Staff')} <span>· ${esc(fmtWhen(n.created_at))}</span></div>
      <div class="note-body">${esc(n.body)}</div>
    </div>`).join('')
    : '<p class="sub">No notes yet. Add the first one below — call results, part location, price quoted.</p>';
}

async function leadAction(body, okMessage) {
  $('leadError').textContent = '';
  try {
    const result = await api('/api/admin/leads', { method: 'POST', body });
    if (result.lead) currentLead = result.lead;
    if (okMessage) banner(okMessage);
    refreshLeadBadge();
    return result;
  } catch (err) {
    $('leadError').textContent = err.message;
    return null;
  }
}

$('leadAssign').addEventListener('change', async e => {
  if (!currentLead) return;
  const result = await leadAction(
    { id: currentLead.id, action: 'assign', assigned_to: e.target.value || null },
    e.target.value ? 'Lead assigned.' : 'Lead unassigned.');
  if (result && result.lead) renderLeadDetail(result.lead, currentNotesCache);
});
$('leadStatus').addEventListener('change', async e => {
  if (!currentLead) return;
  const result = await leadAction(
    { id: currentLead.id, action: 'status', status: e.target.value },
    'Status saved: ' + leadStatusLabel(e.target.value) + '.');
  if (result && result.lead) renderLeadDetail(result.lead, currentNotesCache);
});
$('leadMarkUnread').addEventListener('click', async () => {
  if (!currentLead) return;
  const result = await leadAction({ id: currentLead.id, action: 'mark_unread' },
    'Marked unread — it will stand out in the inbox again.');
  if (result) { show('leadsView'); loadLeads(); }
});
$('leadDelete').addEventListener('click', async () => {
  if (!currentLead) return;
  if (!confirm(`Permanently delete this lead from ${currentLead.name || 'this customer'}? This cannot be undone.`)) return;
  const result = await leadAction({ id: currentLead.id, action: 'delete' }, 'Lead deleted.');
  if (result) { currentLead = null; show('leadsView'); loadLeads(); }
});

let currentNotesCache = [];
const _renderLeadNotes = renderLeadNotes;
renderLeadNotes = notes => { currentNotesCache = notes || []; _renderLeadNotes(currentNotesCache); };

$('noteForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!currentLead) return;
  const text = $('noteBody').value.trim();
  if (!text) { $('leadError').textContent = 'Write a note first.'; return; }
  const result = await leadAction(
    { id: currentLead.id, action: 'add_note', body: text }, 'Note saved.');
  if (result && result.note) {
    $('noteBody').value = '';
    renderLeadNotes([...currentNotesCache, result.note]);
    if (result.lead) currentLead = result.lead;
  }
});



// ---------- Parts demand (no-match searches) ----------
async function loadDemand() {
  try {
    const { demand } = await api('/api/admin/cars?demand=1');
    $('demandSummary').textContent =
      `${demand.total_7d} no-match search${demand.total_7d === 1 ? '' : 'es'} in the last 7 days · ` +
      `${demand.total_30d} in the last 30 days. Repeated searches for the same part ` +
      'within an hour count once.';
    $('demandEmpty').hidden = demand.total_30d > 0;
    const row = r => `<tr>
      <td class="car-name">${esc(r.query)}</td>
      <td><strong>${r.count}</strong></td>
      <td>${esc(fmtWhen(r.last_at))}</td>
    </tr>`;
    $('demandTop30').innerHTML = demand.top_30d.map(row).join('');
    $('demandTop7').innerHTML = demand.top_7d.map(row).join('') ||
      '<tr><td colspan="3" class="sub">Nothing in the last 7 days.</td></tr>';
    $('demandRecent').innerHTML = demand.recent.map(r => `<tr>
      <td>${esc(fmtWhen(r.created_at))}</td>
      <td class="car-name">${esc(r.query)}</td>
    </tr>`).join('');
  } catch (err) {
    if (me) banner(err.message, 'err');
  }
}

// ---------- Pages + Blog CMS ----------
const PAGE_WHERE = {
  about: 'About page (/about) — heading and intro text',
  privacy: 'Privacy page (/privacy) — full text',
  faq: 'FAQ section on the home page (/#faq)',
  careers: 'Careers page (/careers) — intro text above the application form',
};
const contentStatusPill = st =>
  `<span class="pill ${st === 'published' ? 'published' : 'draft'}">${st === 'published' ? 'Published' : 'Draft — hidden'}</span>`;
const fmtDay = iso => iso ? new Date(iso).toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', year: 'numeric',
}) : '—';

async function loadContent() {
  try {
    const { pages, posts } = await api('/api/admin/content');
    pagesCache = pages;
    postsCache = posts;
    renderPages();
    renderPosts();
  } catch (err) {
    if (me) banner(err.message, 'err');
  }
}

function contentRowActions(type, item) {
  const actions = [
    `<button class="btn small" data-content-act="edit" data-type="${type}" data-id="${item.id}">Edit</button>`,
  ];
  if (item.status === 'published') {
    actions.push(`<button class="btn small dark" data-content-act="unpublish" data-type="${type}" data-id="${item.id}">Unpublish</button>`);
  } else {
    actions.push(`<button class="btn small dark" data-content-act="publish" data-type="${type}" data-id="${item.id}">Publish</button>`);
  }
  return `<div class="row-actions">${actions.join('')}</div>`;
}

function renderPages() {
  $('pagesBody').innerHTML = pagesCache.map(pg => `<tr>
    <td><div class="car-name">${esc(pg.title)}</div>
        <div class="car-sub">/${esc(pg.slug)}</div></td>
    <td>${esc(PAGE_WHERE[pg.slug] || 'Website page')}</td>
    <td>${contentStatusPill(pg.status)}</td>
    <td>${esc(fmtDay(pg.updated_at))}</td>
    <td>${contentRowActions('page', pg)}</td>
  </tr>`).join('');
}

function renderPosts() {
  $('postsEmpty').hidden = postsCache.length > 0;
  $('postsBody').innerHTML = postsCache.map(post => `<tr>
    <td><div class="car-name">${esc(post.title)}</div>
        <div class="car-sub">/blog/${esc(post.slug)}</div></td>
    <td>${esc(post.category || '—')}</td>
    <td>${contentStatusPill(post.status)}</td>
    <td>${esc(fmtDay(post.published_at))}</td>
    <td>${esc(fmtDay(post.updated_at))}</td>
    <td>${contentRowActions('post', post)}</td>
  </tr>`).join('');
}

async function contentListAction(type, id, act) {
  const item = (type === 'page' ? pagesCache : postsCache)
    .find(x => String(x.id) === String(id));
  if (act === 'edit') { openContentEdit(type, id); return; }
  const label = type === 'page' ? 'page' : 'blog post';
  const confirmMsg = act === 'unpublish'
    ? `Unpublish "${item.title}"? Its text will come off the website until you publish it again.` +
      (type === 'page' ? ' The built-in backup copy of the page will show instead.' : '')
    : `Publish "${item.title}"? Customers will see it on the website right away.`;
  if (!confirm(confirmMsg)) return;
  try {
    await api('/api/admin/content', { method: 'POST', body: { type, id: Number(id), action: act } });
    banner(act === 'publish' ? `Published — the ${label} is live.` : `Unpublished — the ${label} is hidden.`);
    loadContent();
  } catch (err) {
    banner(err.message, 'err');
  }
}
$('pagesBody').addEventListener('click', e => {
  const btn = e.target.closest('button[data-content-act]');
  if (btn) contentListAction('page', btn.dataset.id, btn.dataset.contentAct);
});
$('postsBody').addEventListener('click', e => {
  const btn = e.target.closest('button[data-content-act]');
  if (btn) contentListAction('post', btn.dataset.id, btn.dataset.contentAct);
});
$('addPostBtn').addEventListener('click', () => openContentEdit('post', null));
$('backToContent').addEventListener('click', () => {
  const type = currentContent ? currentContent.type : 'post';
  show(type === 'page' ? 'pagesView' : 'blogView');
  loadContent();
});

function liveUrlFor(type, item) {
  if (!item) return null;
  if (type === 'post') return '/blog/' + item.slug;
  return { about: '/about', privacy: '/privacy', faq: '/#faq', careers: '/careers' }[item.slug] || null;
}

async function openContentEdit(type, id) {
  let item = null;
  if (id) {
    try {
      ({ item } = await api(`/api/admin/content?type=${type}&id=${encodeURIComponent(id)}`));
    } catch (err) {
      banner(err.message, 'err');
      return;
    }
  }
  currentContent = { type, item };
  const isPage = type === 'page';
  $('contentHeading').textContent = item
    ? `Edit ${isPage ? 'Page' : 'Blog Post'}: ${item.title}`
    : 'New Blog Post';
  $('backToContent').textContent = isPage ? '← Back to pages' : '← Back to blog posts';
  const notice = $('contentNotice');
  if (isPage && item) {
    notice.textContent = (PAGE_WHERE[item.slug] || '') +
      '. Core pages cannot be deleted or renamed. If you save as a draft or unpublish, ' +
      'customers see the built-in backup copy of this page instead of your edited text.';
    notice.hidden = false;
  } else if (!item) {
    notice.textContent = 'Write the post, preview it, then Save & Publish when it is ready. ' +
      'Save as Draft keeps it hidden from customers.';
    notice.hidden = false;
  } else {
    notice.hidden = true;
  }
  $('contentTitle').value = item ? item.title : '';
  $('contentSlugRow').hidden = isPage;
  $('contentSlug').value = item ? item.slug : '';
  $('contentSlugHelp').textContent = item && item.status === 'published'
    ? 'This post is published. Changing the web address breaks old links to it — only change it if you mean to.'
    : 'Lowercase words with dashes, e.g. winter-car-care-tips. Leave blank to build it from the title.';
  $('contentSubtitleRow').hidden = !isPage || (item && item.slug === 'careers');
  $('contentSubtitle').value = item && isPage ? (item.subtitle || '') : '';
  $('contentCategoryRow').hidden = isPage;
  $('contentCategory').value = item && !isPage ? (item.category || '') : '';
  $('contentExcerptRow').hidden = isPage;
  $('contentExcerpt').value = item && !isPage ? (item.excerpt || '') : '';
  $('contentMeta').value = item ? (item.meta_description || '') : '';
  $('contentBody').value = item ? item.body : '';
  $('faqHelp').hidden = !(isPage && item && item.slug === 'faq');
  $('contentError').textContent = '';
  $('contentPreviewPanel').hidden = true;
  $('contentDraftNote').textContent = item && item.status === 'published'
    ? 'This is published now. “Save & Publish” updates the live text; “Save as Draft” takes your edited text off the site.'
    : 'This is a draft — customers cannot see it until you publish.';
  const live = liveUrlFor(type, item);
  $('contentLiveLink').hidden = !live || !item || item.status !== 'published';
  if (live) $('contentLiveLink').href = live;
  $('contentDelete').hidden = !(item && !isPage && me.role === 'admin');
  show('contentEditView');
  window.scrollTo({ top: 0 });
}

$('contentForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!currentContent) return;
  const { type, item } = currentContent;
  const saveAs = e.submitter && e.submitter.dataset.save;
  const data = {
    type,
    title: $('contentTitle').value,
    slug: $('contentSlug').value,
    subtitle: $('contentSubtitle').value,
    category: $('contentCategory').value,
    excerpt: $('contentExcerpt').value,
    meta_description: $('contentMeta').value,
    body: $('contentBody').value,
    status: saveAs === 'publish' ? 'published' : 'draft',
  };
  if (item && type === 'post' && item.status === 'published' &&
      data.slug.trim() && data.slug.trim() !== item.slug &&
      !confirm('You changed the web address of a published post. Old links to it will stop working. Save anyway?')) {
    return;
  }
  $('contentError').textContent = '';
  try {
    let result;
    if (item) {
      result = await api('/api/admin/content', { method: 'PUT', body: { id: item.id, ...data } });
    } else {
      result = await api('/api/admin/content', { method: 'POST', body: data });
    }
    banner(data.status === 'published'
      ? 'Saved and published — customers see it now.'
      : 'Saved as a draft — hidden from customers.');
    openContentEdit(type, result.item.id);
  } catch (err) {
    $('contentError').textContent = err.message;
  }
});

$('contentPreviewBtn').addEventListener('click', async () => {
  if (!currentContent) return;
  const { type, item } = currentContent;
  try {
    const { html } = await api('/api/admin/content', {
      method: 'POST',
      body: {
        action: 'preview',
        body: $('contentBody').value,
        mode: type === 'page' && item && item.slug === 'faq' ? 'faq' : 'page',
      },
    });
    $('contentPreview').innerHTML =
      `<h2>${esc($('contentTitle').value || 'Untitled')}</h2>` + html;
    $('contentPreviewPanel').hidden = false;
    $('contentPreviewPanel').scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    $('contentError').textContent = err.message;
  }
});

$('contentDelete').addEventListener('click', async () => {
  if (!currentContent || !currentContent.item) return;
  const { type, item } = currentContent;
  if (!confirm(`Permanently delete the blog post "${item.title}"? This cannot be undone.`)) return;
  try {
    await api('/api/admin/content', {
      method: 'POST', body: { type, id: item.id, action: 'delete' },
    });
    banner('Blog post deleted.');
    currentContent = null;
    show('blogView');
    loadContent();
  } catch (err) {
    $('contentError').textContent = err.message;
  }
});

// ---------- Staff accounts ----------
async function loadUsers() {
  try {
    const { users } = await api('/api/admin/users');
    $('usersBody').innerHTML = users.map(u => `
      <tr>
        <td class="car-name">${esc(u.display_name || '—')}</td>
        <td>${esc(u.email)}</td>
        <td>
          <select data-user-role="${u.id}" ${u.id === me.id ? 'disabled' : ''}>
            ${['admin', 'editor', 'sales'].map(r =>
              `<option value="${r}" ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}
          </select>
        </td>
        <td>${u.is_active
          ? '<span class="pill available">Active</span>'
          : '<span class="pill trashed">Off</span>'}
          ${u.must_change_password ? ' <span class="pill pending">Temp password</span>' : ''}</td>
        <td>${u.last_login_at ? new Date(u.last_login_at).toLocaleString() : 'Never'}</td>
        <td><div class="row-actions">
          <button class="btn small dark" data-user-act="reset" data-id="${u.id}">Reset Password</button>
          ${u.id !== me.id ? `<button class="btn small ghost" data-user-act="toggle" data-id="${u.id}" data-active="${u.is_active}">${u.is_active ? 'Turn Off' : 'Turn On'}</button>` : ''}
        </div></td>
      </tr>`).join('');
  } catch (err) {
    banner(err.message, 'err');
  }
}

$('usersBody').addEventListener('change', async e => {
  const select = e.target.closest('select[data-user-role]');
  if (!select) return;
  try {
    await api('/api/admin/users', {
      method: 'PATCH', body: { id: select.dataset.userRole, role: select.value },
    });
    banner('Role saved.');
    loadUsers();
  } catch (err) {
    banner(err.message, 'err');
    loadUsers();
  }
});

$('usersBody').addEventListener('click', async e => {
  const btn = e.target.closest('button[data-user-act]');
  if (!btn) return;
  const id = btn.dataset.id;
  try {
    if (btn.dataset.userAct === 'reset') {
      const password = prompt('Type a temporary password for this person (10+ characters).\nThey will set their own password at next login.');
      if (!password) return;
      await api('/api/admin/users', { method: 'PATCH', body: { id, reset_password: password } });
      banner('Temporary password set. Give it to them in person.');
    } else if (btn.dataset.userAct === 'toggle') {
      const turnOn = btn.dataset.active !== 'true';
      await api('/api/admin/users', { method: 'PATCH', body: { id, is_active: turnOn } });
      banner(turnOn ? 'Account turned on.' : 'Account turned off.');
    }
    loadUsers();
  } catch (err) {
    banner(err.message, 'err');
  }
});

$('userForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('userError').textContent = '';
  try {
    await api('/api/admin/users', {
      method: 'POST',
      body: {
        display_name: $('userName').value,
        email: $('userEmail').value,
        role: $('userRole').value,
        password: $('userPassword').value,
      },
    });
    e.target.reset();
    banner('Staff account created. Give them the temporary password in person.');
    loadUsers();
  } catch (err) {
    $('userError').textContent = err.message;
  }
});

// ---------- One-time setup ----------
const setupToken = new URLSearchParams(location.search).get('setup');
$('setupForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('setupError').textContent = '';
  if ($('setupPassword').value !== $('setupPassword2').value) {
    $('setupError').textContent = 'The two passwords do not match.';
    return;
  }
  $('setupBtn').disabled = true;
  try {
    const { user } = await api('/api/admin/auth', {
      method: 'POST',
      body: { action: 'setup', token: setupToken, password: $('setupPassword').value },
    });
    me = user;
    history.replaceState(null, '', '/admin');
    banner('Your back office login is ready. Welcome, Cevat.');
    showApp();
  } catch (err) {
    $('setupError').textContent = err.message;
  } finally {
    $('setupBtn').disabled = false;
  }
});

// ---------- Boot ----------
(async () => {
  if (setupToken) {
    $('mainNav').hidden = true;
    show('setupView');
    return;
  }
  try {
    const { user } = await api('/api/admin/auth');
    me = user;
    showApp();
  } catch {
    showLogin();
  }
})();
