// Public CMS content for the website: published pages and blog posts
// edited in the back office (Piece 3). Drafts are never returned here.
//   GET ?page=about|privacy|faq|careers   one published page
//   GET ?posts=1                          published blog post list
//   GET ?post=<slug>                      one published blog post
// The static HTML carries the same content as a fallback, so if this
// endpoint or the database is down the pages still read correctly.

import { db } from './_lib/admin.js';
import { renderBody, plainText } from './_lib/content.js';

const PAGE_FIELDS = 'slug,title,subtitle,meta_description,body,status,updated_at';
const POST_FIELDS =
  'slug,title,excerpt,category,body,status,published_at,updated_at';

function pagePayload(p) {
  return {
    slug: p.slug,
    title: p.title,
    subtitle: p.subtitle,
    meta_description: p.meta_description,
    body_html: renderBody(p.body, p.slug === 'faq' ? 'faq' : 'page'),
    updated_at: p.updated_at,
  };
}

function postPayload(p, withBody) {
  const out = {
    slug: p.slug,
    title: p.title,
    excerpt: p.excerpt || plainText(p.body, 280),
    category: p.category,
    published_at: p.published_at,
    updated_at: p.updated_at,
  };
  if (withBody) out.body_html = renderBody(p.body, 'page');
  return out;
}

export default async function handler(req, res) {
  // Publishing must show up right away, so no CDN/browser caching.
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const q = req.query || {};

  if (q.page) {
    const slug = String(q.page).toLowerCase();
    const { ok, data } = await db(
      `site_pages?slug=eq.${encodeURIComponent(slug)}&status=eq.published` +
      `&select=${PAGE_FIELDS}`);
    const page = ok && Array.isArray(data) ? data[0] : null;
    if (!page) return res.status(404).json({ error: 'Page not found.' });
    return res.status(200).json({ page: pagePayload(page) });
  }

  if (q.post) {
    const slug = String(q.post).toLowerCase();
    const { ok, data } = await db(
      `blog_posts?slug=eq.${encodeURIComponent(slug)}&status=eq.published` +
      `&select=${POST_FIELDS}`);
    const post = ok && Array.isArray(data) ? data[0] : null;
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    return res.status(200).json({ post: postPayload(post, true) });
  }

  if (q.posts) {
    const { ok, data } = await db(
      `blog_posts?status=eq.published&select=${POST_FIELDS}` +
      '&order=published_at.desc.nullslast,created_at.desc&limit=100');
    if (!ok || !Array.isArray(data)) {
      return res.status(502).json({ error: 'Could not load blog posts.' });
    }
    return res.status(200).json({ posts: data.map(p => postPayload(p, false)) });
  }

  return res.status(400).json({ error: 'Ask for a page, a post, or the post list.' });
}
