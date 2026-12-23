// Shared back-office server helpers: Supabase REST (secret key stays in
// Vercel env, never sent to the browser), scrypt password hashing, and
// HMAC-signed session cookies. Roles are re-checked against the database
// on every admin API call; the cookie only proves identity.

import crypto from 'node:crypto';

export const ROLES = ['admin', 'editor', 'sales'];
const COOKIE = 'carz_admin_session';
const SESSION_SECONDS = 24 * 60 * 60;

export function supabaseConfig() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url: url.replace(/\/$/, ''), key };
}

export function supabaseHeaders(key, extra = {}) {
  // New-style secret keys (sb_secret_...) go in the apikey header only;
  // legacy service-role JWTs (eyJ...) are sent both ways.
  const headers = { apikey: key, ...extra };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  return headers;
}

// REST call against PostgREST. Returns { ok, status, data }.
export async function db(path, { method = 'GET', body, prefer } = {}) {
  const cfg = supabaseConfig();
  if (!cfg) return { ok: false, status: 503, data: null };
  const headers = supabaseHeaders(cfg.key, { 'Content-Type': 'application/json' });
  if (prefer) headers.Prefer = prefer;
  try {
    const r = await fetch(`${cfg.url}/rest/v1/${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!r.ok) console.error('Supabase REST failed:', method, path.split('?')[0], r.status,
      typeof data === 'string' ? data.slice(0, 200) : JSON.stringify(data).slice(0, 200));
    return { ok: r.ok, status: r.status, data };
  } catch (err) {
    console.error('Supabase REST error:', err.message);
    return { ok: false, status: 502, data: null };
  }
}

// ---- Passwords (scrypt) ----
export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return ['scrypt', 16384, 8, 1, salt.toString('base64'), hash.toString('base64')].join('$');
}

export function verifyPassword(password, stored) {
  try {
    const [scheme, n, r, p, saltB64, hashB64] = String(stored || '').split('$');
    if (scheme !== 'scrypt') return false;
    const expected = Buffer.from(hashB64, 'base64');
    const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'),
      expected.length, { N: Number(n), r: Number(r), p: Number(p) });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

// A real hash of a throwaway password, so unknown-email logins take the
// same time as wrong-password logins.
export const DUMMY_HASH = hashPassword(crypto.randomBytes(24).toString('hex'));

// ---- Session cookie (HMAC-signed, keyed from the server-only secret) ----
function signingKey() {
  const cfg = supabaseConfig();
  if (!cfg) return null;
  return crypto.createHash('sha256')
    .update('carz-r-us-1 admin session v1:' + cfg.key).digest();
}

const b64url = buf => Buffer.from(buf).toString('base64url');

export function makeSessionToken(userId) {
  const key = signingKey();
  if (!key) return null;
  const payload = b64url(JSON.stringify({
    uid: userId,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS,
  }));
  const sig = crypto.createHmac('sha256', key).update(payload).digest();
  return `${payload}.${b64url(sig)}`;
}

export function parseSessionToken(token) {
  const key = signingKey();
  if (!key || !token || typeof token !== 'string') return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', key).update(payload).digest();
  let given;
  try { given = Buffer.from(sig, 'base64url'); } catch { return null; }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.uid || !data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

export function setSessionCookie(res, token) {
  res.setHeader('Set-Cookie',
    `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_SECONDS}`);
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie',
    `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`);
}

// Mutations must carry our custom header (a cross-site form cannot), and
// when an Origin header is present it must match the host.
export function csrfOk(req) {
  if (req.headers['x-admin-request'] !== '1') return false;
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) return false;
    } catch { return false; }
  }
  return true;
}

export const USER_FIELDS =
  'id,email,display_name,role,is_active,must_change_password,last_login_at,created_at';

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id, email: u.email, display_name: u.display_name, role: u.role,
    is_active: u.is_active, must_change_password: u.must_change_password,
    last_login_at: u.last_login_at, created_at: u.created_at,
  };
}

// Authenticate + authorize. On failure this sends the response and
// returns null. Options: roles (allowed roles), allowMustChange (let a
// user with a temporary password through, for me/change-password/logout).
export async function requireAuth(req, res, { roles, allowMustChange = false } = {}) {
  const session = parseSessionToken(readCookie(req, COOKIE));
  if (!session) {
    res.status(401).json({ error: 'Please log in.' });
    return null;
  }
  const { ok, data } = await db(
    `admin_users?id=eq.${encodeURIComponent(session.uid)}&select=${USER_FIELDS},password_hash`);
  const user = ok && Array.isArray(data) ? data[0] : null;
  if (!user || !user.is_active) {
    clearSessionCookie(res);
    res.status(401).json({ error: 'Please log in.' });
    return null;
  }
  if (roles && !roles.includes(user.role)) {
    res.status(403).json({ error: 'Your account does not have access to that.' });
    return null;
  }
  if (user.must_change_password && !allowMustChange) {
    res.status(403).json({
      error: 'Please set a new password first.',
      code: 'MUST_CHANGE_PASSWORD',
    });
    return null;
  }
  return user;
}

export function readBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body;
}

export function cleanText(v, max = 500) {
  if (v == null) return null;
  const s = String(v).trim().slice(0, max);
  return s === '' ? null : s;
}

export function cleanInt(v, { min = 0, max = 10000000 } = {}) {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/[^0-9.-]/g, ''));
  if (!Number.isFinite(n)) return null;
  const i = Math.round(n);
  return i >= min && i <= max ? i : null;
}

export function cleanMoney(v) {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(n) || n < 0 || n > 10000000) return null;
  return Math.round(n * 100) / 100;
}

export function cleanList(v, maxItems = 60) {
  if (Array.isArray(v)) {
    return v.map(x => cleanText(x, 120)).filter(Boolean).slice(0, maxItems);
  }
  if (typeof v === 'string') {
    return v.split(/[\n,]/).map(x => cleanText(x, 120)).filter(Boolean).slice(0, maxItems);
  }
  return [];
}
