// Back-office login / logout / session / change-password / first setup.
// POST {action:'login', email, password}
// POST {action:'logout'}
// POST {action:'change-password', current_password, new_password}
// POST {action:'setup', token, password}  one-time first-admin claim:
//   only while zero staff accounts exist, single-use expiring token
//   (hash stored in backoffice_setup). The owner types his own password
//   on the setup screen; nobody else ever sees it.
// GET  -> current user (or 401)

import crypto from 'node:crypto';

const FIRST_ADMIN_EMAIL = 'cevat@carzrus1.com';
const FIRST_ADMIN_NAME = 'Cevat Karasen';

import {
  db, verifyPassword, hashPassword, DUMMY_HASH, makeSessionToken,
  setSessionCookie, clearSessionCookie, requireAuth, readBody, csrfOk,
  publicUser, USER_FIELDS,
} from '../_lib/admin.js';

const MAX_FAILS = 8;
const LOCK_MINUTES = 15;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const user = await requireAuth(req, res, { allowMustChange: true });
    if (!user) return;
    return res.status(200).json({ user: publicUser(user) });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!csrfOk(req)) return res.status(403).json({ error: 'Bad request.' });

  const body = readBody(req);
  const action = body.action;

  if (action === 'setup') {
    const token = String(body.token || '');
    const password = String(body.password || '');
    const invalid = () => res.status(403).json({
      error: 'This setup link is not valid anymore. Ask Karabaş for a fresh one.',
    });
    if (!token || password.length < 8) {
      return res.status(400).json({ error: 'Enter a password of at least 8 characters.' });
    }
    // Only claimable before any staff account exists.
    const existing = await db('admin_users?select=id&limit=1');
    if (!existing.ok) return res.status(502).json({ error: 'Setup is unavailable right now. Try again.' });
    if (Array.isArray(existing.data) && existing.data.length) return invalid();

    const setup = await db('backoffice_setup?id=eq.1&select=token_hash,expires_at,used_at');
    const row = setup.ok && Array.isArray(setup.data) ? setup.data[0] : null;
    if (!row || row.used_at || new Date(row.expires_at) <= new Date()) return invalid();
    const given = crypto.createHash('sha256').update(token).digest();
    const expected = Buffer.from(row.token_hash, 'hex');
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      return invalid();
    }

    const created = await db('admin_users', {
      method: 'POST',
      prefer: 'return=representation',
      body: {
        email: FIRST_ADMIN_EMAIL,
        display_name: FIRST_ADMIN_NAME,
        password_hash: hashPassword(password),
        role: 'admin',
        must_change_password: false,
        last_login_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    });
    if (!created.ok) return invalid();
    const user = Array.isArray(created.data) ? created.data[0] : created.data;
    await db('backoffice_setup?id=eq.1', {
      method: 'PATCH',
      body: { used_at: new Date().toISOString() },
    });
    const session = makeSessionToken(user.id);
    if (session) setSessionCookie(res, session);
    return res.status(201).json({ user: publicUser(user) });
  }

  if (action === 'logout') {
    clearSessionCookie(res);
    return res.status(200).json({ ok: true });
  }

  if (action === 'login') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    const { ok, data } = await db(
      `admin_users?email=eq.${encodeURIComponent(email)}&select=${USER_FIELDS},password_hash,failed_login_count,locked_until`);
    const user = ok && Array.isArray(data) ? data[0] : null;

    if (user && user.locked_until && new Date(user.locked_until) > new Date()) {
      verifyPassword(password, DUMMY_HASH); // keep timing even
      return res.status(429).json({
        error: 'Too many tries. Wait a few minutes and try again, or ask an admin to reset your password.',
      });
    }

    const passwordOk = verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !user.is_active || !passwordOk) {
      if (user && user.is_active) {
        const fails = (user.failed_login_count || 0) + 1;
        const patch = { failed_login_count: fails, updated_at: new Date().toISOString() };
        if (fails >= MAX_FAILS) {
          patch.locked_until = new Date(Date.now() + LOCK_MINUTES * 60000).toISOString();
          patch.failed_login_count = 0;
        }
        await db(`admin_users?id=eq.${user.id}`, { method: 'PATCH', body: patch });
      }
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }

    await db(`admin_users?id=eq.${user.id}`, {
      method: 'PATCH',
      body: {
        failed_login_count: 0, locked_until: null,
        last_login_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      },
    });
    const token = makeSessionToken(user.id);
    if (!token) return res.status(503).json({ error: 'Back office is not wired up yet.' });
    setSessionCookie(res, token);
    return res.status(200).json({ user: publicUser(user) });
  }

  if (action === 'change-password') {
    const user = await requireAuth(req, res, { allowMustChange: true });
    if (!user) return;
    const current = String(body.current_password || '');
    const next = String(body.new_password || '');
    if (!verifyPassword(current, user.password_hash)) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }
    if (next.length < 10) {
      return res.status(400).json({ error: 'New password must be at least 10 characters.' });
    }
    if (next === current) {
      return res.status(400).json({ error: 'New password must be different from the current one.' });
    }
    const { ok } = await db(`admin_users?id=eq.${user.id}`, {
      method: 'PATCH',
      body: {
        password_hash: hashPassword(next), must_change_password: false,
        failed_login_count: 0, locked_until: null, updated_at: new Date().toISOString(),
      },
    });
    if (!ok) return res.status(502).json({ error: 'Could not save the new password. Try again.' });
    return res.status(200).json({ ok: true });
  }

  return res.status(400).json({ error: 'Unknown action.' });
}
