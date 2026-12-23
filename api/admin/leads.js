// Back-office Leads inbox. Admin + sales can work leads; editors have no
// leads access; permanent delete is admin-only. Roles are re-checked
// against the database on every call (see _lib/admin.js).
//
// GET                 list + counts + assignable staff (filters: view
//                     unread|all|mine|unassigned, status, source, q)
// GET ?counts=1       unread / new-today counts only (nav badge)
// GET ?id=N           one lead + notes thread; opening marks it read
// POST {id, action}   mark_read | mark_unread | assign | status |
//                     add_note | delete (admin only)

import {
  db, requireAuth, readBody, csrfOk, cleanText, USER_FIELDS,
} from '../_lib/admin.js';
import { scoreLead } from '../_lib/leadscore.js';

const STATUSES = ['new', 'working', 'contacted', 'waiting', 'closed'];
const SOURCES = ['parts-order', 'contact', 'careers', 'website'];
const LEAD_FIELDS = [
  'id', 'name', 'phone', 'email', 'message', 'source', 'status',
  'read_at', 'read_by', 'assigned_to', 'assigned_at',
  'hot_score', 'is_hot', 'hot_reasons',
  'created_at', 'updated_at',
].join(',');

function chicagoDate(d) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

async function listStaff() {
  const { ok, data } = await db(
    `admin_users?select=${USER_FIELDS}&order=created_at.asc`);
  return ok && Array.isArray(data) ? data : null;
}

function staffName(staff, id) {
  if (!id) return null;
  const u = (staff || []).find(s => s.id === id);
  return u ? (u.display_name || u.email) : null;
}

function decorate(lead, staff, noteCounts) {
  return {
    ...lead,
    assigned_name: staffName(staff, lead.assigned_to),
    read_by_name: staffName(staff, lead.read_by),
    note_count: noteCounts ? (noteCounts[lead.id] || 0) : undefined,
  };
}

async function getLead(id) {
  const { ok, data } = await db(
    `leads?id=eq.${encodeURIComponent(id)}&select=${LEAD_FIELDS}`);
  return ok && Array.isArray(data) ? data[0] || null : null;
}

async function patchLead(id, patch) {
  const { ok, data } = await db(`leads?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH', prefer: 'return=representation',
    body: { ...patch, updated_at: new Date().toISOString() },
  });
  return ok && Array.isArray(data) ? data[0] || null : null;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const user = await requireAuth(req, res, { roles: ['admin', 'sales'] });
  if (!user) return;

  if (req.method === 'GET') {
    const staff = await listStaff();
    if (!staff) return res.status(502).json({ error: 'Could not load staff accounts.' });
    const assignable = staff
      .filter(s => s.is_active && ['admin', 'sales'].includes(s.role))
      .map(s => ({ id: s.id, name: s.display_name || s.email, email: s.email, role: s.role }));

    // One lead + notes; opening it marks it read (who + when recorded).
    if (req.query && req.query.id) {
      let lead = await getLead(req.query.id);
      if (!lead) return res.status(404).json({ error: 'Lead not found.' });
      if (!lead.read_at) {
        lead = await patchLead(lead.id, {
          read_at: new Date().toISOString(), read_by: user.id,
        }) || lead;
      }
      const notesRes = await db(
        `lead_notes?lead_id=eq.${encodeURIComponent(lead.id)}` +
        '&select=id,lead_id,author_id,author_name,body,created_at&order=created_at.asc');
      const notes = notesRes.ok && Array.isArray(notesRes.data) ? notesRes.data : [];
      return res.status(200).json({ lead: decorate(lead, staff), notes, staff: assignable });
    }

    const { ok, data } = await db(
      `leads?select=${LEAD_FIELDS}&order=created_at.desc&limit=500`);
    if (!ok || !Array.isArray(data)) {
      return res.status(502).json({ error: 'Could not load leads. Try again.' });
    }
    // Backfill hot scores for leads that arrived before scoring existed
    // (hot_score null). Persisted so the inbox and email alerts agree.
    for (const lead of data) {
      if (lead.hot_score == null) {
        const hot = scoreLead(lead);
        lead.hot_score = hot.score;
        lead.is_hot = hot.is_hot;
        lead.hot_reasons = hot.reasons;
        db(`leads?id=eq.${lead.id}`, {
          method: 'PATCH',
          body: { hot_score: hot.score, is_hot: hot.is_hot, hot_reasons: hot.reasons },
        }).catch(() => {});
      }
    }
    const today = chicagoDate(new Date());
    const counts = {
      unread: data.filter(l => !l.read_at).length,
      new_today: data.filter(l => chicagoDate(new Date(l.created_at)) === today).length,
      mine: data.filter(l => l.assigned_to === user.id && l.status !== 'closed').length,
      unassigned: data.filter(l => !l.assigned_to && l.status !== 'closed').length,
      hot: data.filter(l => l.is_hot && l.status !== 'closed').length,
      hot_unread: data.filter(l => l.is_hot && !l.read_at).length,
      total: data.length,
    };
    if (req.query && req.query.counts) {
      return res.status(200).json({ counts });
    }

    const notesRes = await db('lead_notes?select=lead_id&limit=5000');
    const noteCounts = {};
    if (notesRes.ok && Array.isArray(notesRes.data)) {
      for (const n of notesRes.data) noteCounts[n.lead_id] = (noteCounts[n.lead_id] || 0) + 1;
    }

    let leads = data;
    const view = req.query && req.query.view;
    if (view === 'unread') leads = leads.filter(l => !l.read_at);
    else if (view === 'mine') leads = leads.filter(l => l.assigned_to === user.id);
    else if (view === 'unassigned') leads = leads.filter(l => !l.assigned_to);
    else if (view === 'hot') leads = leads.filter(l => l.is_hot);
    const status = req.query && req.query.status;
    if (status && status !== 'all' && STATUSES.includes(status)) {
      leads = leads.filter(l => l.status === status);
    }
    const source = req.query && req.query.source;
    if (source && source !== 'all' && SOURCES.includes(source)) {
      leads = leads.filter(l => l.source === source);
    }
    const q = String((req.query && req.query.q) || '').trim().toLowerCase();
    if (q) {
      leads = leads.filter(l => [l.name, l.phone, l.email, l.message]
        .filter(Boolean).join(' ').toLowerCase().includes(q));
    }
    if ((req.query && req.query.sort) === 'hot') {
      leads = [...leads].sort((a, b) =>
        (b.is_hot - a.is_hot) ||
        ((b.hot_score || 0) - (a.hot_score || 0)) ||
        String(b.created_at).localeCompare(String(a.created_at)));
    }
    return res.status(200).json({
      leads: leads.map(l => decorate(l, staff, noteCounts)),
      counts,
      staff: assignable,
    });
  }

  if (!['POST', 'PATCH'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!csrfOk(req)) return res.status(403).json({ error: 'Bad request.' });
  const body = readBody(req);
  const id = Number(body.id);
  const action = body.action;
  if (!Number.isInteger(id) || id <= 0 || !action) {
    return res.status(400).json({ error: 'Missing lead id or action.' });
  }
  const existing = await getLead(id);
  if (!existing) return res.status(404).json({ error: 'Lead not found.' });
  const now = new Date().toISOString();

  if (action === 'delete') {
    if (user.role !== 'admin') {
      return res.status(403).json({ error: 'Only an admin can delete a lead.' });
    }
    const { ok } = await db(`leads?id=eq.${id}`, { method: 'DELETE' });
    if (!ok) return res.status(502).json({ error: 'Could not delete the lead. Try again.' });
    return res.status(200).json({ ok: true, deleted_id: id });
  }

  if (action === 'add_note') {
    const text = cleanText(body.body, 2000);
    if (!text) return res.status(400).json({ error: 'Write a note first.' });
    const { ok, data } = await db('lead_notes', {
      method: 'POST', prefer: 'return=representation',
      body: {
        lead_id: id, author_id: user.id,
        author_name: user.display_name || user.email, body: text,
      },
    });
    if (!ok) return res.status(502).json({ error: 'Could not save the note. Try again.' });
    // Touch the lead so it sorts as recently worked; a note also means
    // the lead has been seen.
    const lead = await patchLead(id, existing.read_at
      ? {} : { read_at: now, read_by: user.id });
    const staff = await listStaff();
    return res.status(201).json({
      note: Array.isArray(data) ? data[0] : data,
      lead: lead ? decorate(lead, staff || []) : null,
    });
  }

  let patch = null;
  if (action === 'mark_read') {
    patch = { read_at: now, read_by: user.id };
  } else if (action === 'mark_unread') {
    patch = { read_at: null, read_by: null };
  } else if (action === 'assign') {
    const target = body.assigned_to || null;
    if (target) {
      const staff = await listStaff();
      const person = (staff || []).find(s => s.id === target);
      if (!person || !person.is_active || !['admin', 'sales'].includes(person.role)) {
        return res.status(400).json({ error: 'Pick a staff member who works leads (admin or sales).' });
      }
    }
    patch = { assigned_to: target, assigned_at: target ? now : null };
    if (target && !existing.read_at && target === user.id) {
      patch.read_at = now;
      patch.read_by = user.id;
    }
  } else if (action === 'status') {
    if (!STATUSES.includes(body.status)) {
      return res.status(400).json({ error: 'Pick a valid status.' });
    }
    patch = { status: body.status };
    if (!existing.read_at) { patch.read_at = now; patch.read_by = user.id; }
  } else {
    return res.status(400).json({ error: 'Unknown action.' });
  }

  const lead = await patchLead(id, patch);
  if (!lead) return res.status(502).json({ error: 'Could not update the lead. Try again.' });
  const staff = await listStaff();
  return res.status(200).json({ lead: decorate(lead, staff || []) });
}
