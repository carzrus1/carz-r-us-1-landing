// Back-office staff accounts. Admin role only, enforced server-side.
// POST   {email, password, role, display_name}  create (temp password,
//        must change on first login)
// PATCH  {id, role?, is_active?, display_name?, reset_password?}
// DELETE {id}  (cannot delete yourself or the last active admin)

import {
  db, requireAuth, readBody, csrfOk, hashPassword, publicUser, USER_FIELDS, ROLES,
} from '../_lib/admin.js';

async function listUsers() {
  const { ok, data } = await db(`admin_users?select=${USER_FIELDS}&order=created_at.asc`);
  return ok && Array.isArray(data) ? data : null;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const me = await requireAuth(req, res, { roles: ['admin'] });
  if (!me) return;

  if (req.method === 'GET') {
    const users = await listUsers();
    if (!users) return res.status(502).json({ error: 'Could not load staff accounts.' });
    return res.status(200).json({ users: users.map(publicUser) });
  }
  if (!['POST', 'PATCH', 'DELETE'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!csrfOk(req)) return res.status(403).json({ error: 'Bad request.' });
  const body = readBody(req);
  const now = new Date().toISOString();

  if (req.method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const role = ROLES.includes(body.role) ? body.role : null;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (!role) return res.status(400).json({ error: 'Pick a role: admin, editor, or sales.' });
    if (password.length < 10) {
      return res.status(400).json({ error: 'Temporary password must be at least 10 characters.' });
    }
    const { ok, data, status } = await db('admin_users', {
      method: 'POST',
      prefer: 'return=representation',
      body: {
        email,
        display_name: String(body.display_name || '').trim().slice(0, 80) || null,
        password_hash: hashPassword(password),
        role,
        must_change_password: true,
        created_by: me.id,
        updated_at: now,
      },
    });
    if (!ok) {
      return res.status(status === 409 ? 409 : 502).json({
        error: status === 409
          ? 'An account with that email already exists.'
          : 'Could not create the account. Try again.',
      });
    }
    return res.status(201).json({ user: publicUser(Array.isArray(data) ? data[0] : data) });
  }

  const id = body.id;
  if (!id) return res.status(400).json({ error: 'Missing account id.' });
  const users = await listUsers();
  if (!users) return res.status(502).json({ error: 'Could not load staff accounts.' });
  const target = users.find(u => u.id === id);
  if (!target) return res.status(404).json({ error: 'Account not found.' });
  const activeAdmins = users.filter(u => u.role === 'admin' && u.is_active);

  if (req.method === 'DELETE') {
    if (target.id === me.id) {
      return res.status(400).json({ error: 'You cannot delete your own account.' });
    }
    if (target.role === 'admin' && target.is_active && activeAdmins.length <= 1) {
      return res.status(400).json({ error: 'That is the last active admin account.' });
    }
    const { ok } = await db(`admin_users?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!ok) return res.status(502).json({ error: 'Could not delete the account. Try again.' });
    return res.status(200).json({ ok: true });
  }

  // PATCH
  const patch = { updated_at: now };
  if (body.role !== undefined) {
    if (!ROLES.includes(body.role)) return res.status(400).json({ error: 'Pick a role: admin, editor, or sales.' });
    if (target.id === me.id && body.role !== 'admin') {
      return res.status(400).json({ error: 'You cannot remove your own admin access.' });
    }
    if (target.role === 'admin' && body.role !== 'admin' && target.is_active && activeAdmins.length <= 1) {
      return res.status(400).json({ error: 'That is the last active admin account.' });
    }
    patch.role = body.role;
  }
  if (body.is_active !== undefined) {
    if (target.id === me.id && body.is_active === false) {
      return res.status(400).json({ error: 'You cannot deactivate your own account.' });
    }
    if (target.role === 'admin' && body.is_active === false && target.is_active && activeAdmins.length <= 1) {
      return res.status(400).json({ error: 'That is the last active admin account.' });
    }
    patch.is_active = body.is_active === true;
    if (patch.is_active) { patch.failed_login_count = 0; patch.locked_until = null; }
  }
  if (body.display_name !== undefined) {
    patch.display_name = String(body.display_name || '').trim().slice(0, 80) || null;
  }
  if (body.reset_password !== undefined) {
    const password = String(body.reset_password || '');
    if (password.length < 10) {
      return res.status(400).json({ error: 'Temporary password must be at least 10 characters.' });
    }
    patch.password_hash = hashPassword(password);
    patch.must_change_password = true;
    patch.failed_login_count = 0;
    patch.locked_until = null;
  }
  const { ok, data } = await db(`admin_users?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH', prefer: 'return=representation', body: patch,
  });
  if (!ok) return res.status(502).json({ error: 'Could not update the account. Try again.' });
  return res.status(200).json({ user: publicUser(Array.isArray(data) ? data[0] : data) });
}
