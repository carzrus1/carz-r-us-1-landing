// Back-office Pages + Blog CMS (Piece 3). Admin + editor only; sales
// accounts get 403 and no Pages/Blog nav. Roles are re-checked against
// the database on every call (see _lib/admin.js).
//
// GET                       list pages + posts (status, updated)
// GET ?type=page|post&id=N  one item for editing
// POST {type:'post', ...}   create a blog post (draft unless publish)
// POST {action:'preview', body, mode}  rendered HTML preview, saves nothing
// POST {type, id, action}   publish | unpublish | delete (admin only;
//                           core pages cannot be deleted)
// PUT  {type, id, ...}      save edits; status draft|published in body
//
// Pages are a fixed core set (about/privacy/faq/careers) wired into the
// site layout, so they cannot be created, renamed, or deleted here.
// Blog post slugs are editable but must stay unique.

import {
  db, requireAuth, readBody, csrfOk, cleanText,
} from '../_lib/admin.js';
import { renderBody, slugify } from '../_lib/content.js';

const PAGE_FIELDS = [
  'id', 'slug', 'title', 'subtitle', 'meta_description', 'body', 'status',
  'is_core', 'updated_at', 'updated_by',
].join(',');
const POST_FIELDS = [
  'id', 'slug', 'title', 'excerpt', 'category', 'meta_description', 'body',
  'status', 'published_at', 'created_at', 'updated_at', 'updated_by',
].join(',');
const MAX_BODY = 60000;

function tableFor(type) {
  return type === 'page' ? 'site_pages' : type === 'post' ? 'blog_posts' : null;
}
function fieldsFor(type) {
  return type === 'page' ? PAGE_FIELDS : POST_FIELDS;
}

async function getItem(type, id) {
  const { ok, data } = await db(
    `${tableFor(type)}?id=eq.${encodeURIComponent(id)}&select=${fieldsFor(type)}`);
  return ok && Array.isArray(data) ? data[0] || null : null;
}

async function patchItem(type, id, patch) {
  const { ok, data, status } = await db(
    `${tableFor(type)}?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH', prefer: 'return=representation', body: patch,
    });
  return { ok, status, item: ok && Array.isArray(data) ? data[0] || null : null };
}

// Validate + normalize editable fields from a request body. Returns
// { patch } or { error }.
function cleanFields(type, body, existing) {
  const title = cleanText(body.title, 200);
  if (!title) return { error: 'Give it a title first.' };
  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (!text) return { error: 'The text cannot be empty.' };
  if (text.length > MAX_BODY) return { error: 'That text is too long to save.' };
  const status = body.status === 'published' ? 'published' : 'draft';

  const patch = {
    title,
    body: text,
    status,
    meta_description: cleanText(body.meta_description, 300),
  };
  if (type === 'page') {
    patch.subtitle = cleanText(body.subtitle, 300);
  } else {
    patch.excerpt = cleanText(body.excerpt, 500);
    patch.category = cleanText(body.category, 80);
    const slug = slugify(body.slug || title);
    if (!slug) return { error: 'The web address (slug) cannot be empty.' };
    patch.slug = slug;
    if (status === 'published' && !(existing && existing.published_at)) {
      patch.published_at = new Date().toISOString();
    }
  }
  return { patch };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const user = await requireAuth(req, res, { roles: ['admin', 'editor'] });
  if (!user) return;

  if (req.method === 'GET') {
    const type = req.query && req.query.type;
    const id = req.query && req.query.id;
    if (type && id) {
      if (!tableFor(type)) return res.status(400).json({ error: 'Unknown type.' });
      const item = await getItem(type, id);
      if (!item) return res.status(404).json({ error: 'Not found.' });
      return res.status(200).json({ item });
    }
    const [pagesRes, postsRes] = await Promise.all([
      db(`site_pages?select=${PAGE_FIELDS}&order=slug.asc`),
      db(`blog_posts?select=${POST_FIELDS}&order=published_at.desc.nullslast,created_at.desc&limit=200`),
    ]);
    if (!pagesRes.ok || !Array.isArray(pagesRes.data) ||
        !postsRes.ok || !Array.isArray(postsRes.data)) {
      return res.status(502).json({ error: 'Could not load pages and blog posts. Try again.' });
    }
    const strip = ({ body, ...rest }) => rest;
    return res.status(200).json({
      pages: pagesRes.data.map(strip),
      posts: postsRes.data.map(strip),
    });
  }

  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!csrfOk(req)) return res.status(403).json({ error: 'Bad request.' });
  const body = readBody(req);
  const now = new Date().toISOString();

  // Preview renders exactly what customers would see; nothing is saved.
  if (body.action === 'preview') {
    const mode = body.mode === 'faq' ? 'faq' : 'page';
    return res.status(200).json({
      html: renderBody(String(body.body || '').slice(0, MAX_BODY), mode),
    });
  }

  const type = body.type;
  if (!tableFor(type)) return res.status(400).json({ error: 'Unknown type.' });

  // Create: blog posts only (pages are the fixed core set).
  if (req.method === 'POST' && !body.id && !body.action) {
    if (type !== 'post') {
      return res.status(400).json({
        error: 'New pages cannot be added here — the site pages are a fixed set. Blog posts can be added any time.',
      });
    }
    const { patch, error } = cleanFields(type, body, null);
    if (error) return res.status(400).json({ error });
    const { ok, data, status } = await db('blog_posts', {
      method: 'POST', prefer: 'return=representation',
      body: { ...patch, updated_at: now, updated_by: user.id },
    });
    if (!ok) {
      return res.status(status === 409 ? 409 : 502).json({
        error: status === 409
          ? 'Another blog post already uses that web address (slug). Change it and save again.'
          : 'Could not create the post. Try again.',
      });
    }
    return res.status(201).json({ item: Array.isArray(data) ? data[0] : data });
  }

  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Missing id.' });
  }
  const existing = await getItem(type, id);
  if (!existing) return res.status(404).json({ error: 'Not found.' });

  if (body.action) {
    if (body.action === 'delete') {
      if (user.role !== 'admin') {
        return res.status(403).json({ error: 'Only an admin can delete pages or blog posts.' });
      }
      if (type === 'page' && existing.is_core) {
        return res.status(400).json({
          error: 'This is a core website page and cannot be deleted. You can unpublish it instead, which takes its text off the site.',
        });
      }
      const { ok } = await db(`${tableFor(type)}?id=eq.${id}`, { method: 'DELETE' });
      if (!ok) return res.status(502).json({ error: 'Could not delete. Try again.' });
      return res.status(200).json({ ok: true, deleted_id: id });
    }
    if (body.action === 'publish' || body.action === 'unpublish') {
      const patch = {
        status: body.action === 'publish' ? 'published' : 'draft',
        updated_at: now, updated_by: user.id,
      };
      if (type === 'post' && body.action === 'publish' && !existing.published_at) {
        patch.published_at = now;
      }
      const { ok, item } = await patchItem(type, id, patch);
      if (!ok || !item) return res.status(502).json({ error: 'Could not update. Try again.' });
      return res.status(200).json({ item });
    }
    return res.status(400).json({ error: 'Unknown action.' });
  }

  // Save edits (PUT/PATCH).
  const { patch, error } = cleanFields(type, body, existing);
  if (error) return res.status(400).json({ error });
  const { ok, status, item } = await patchItem(type, id, {
    ...patch, updated_at: now, updated_by: user.id,
  });
  if (!ok || !item) {
    return res.status(status === 409 ? 409 : 502).json({
      error: status === 409
        ? 'Another blog post already uses that web address (slug). Change it and save again.'
        : 'Could not save. Try again.',
    });
  }
  return res.status(200).json({ item });
}
