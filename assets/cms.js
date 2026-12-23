// Loads published back-office content (pages + blog) into the static
// pages. The HTML already contains the same text as a fallback, so if
// this fetch fails the page simply keeps showing the built-in copy.
'use strict';

(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const fmtDate = iso => iso ? new Date(iso).toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
  }) : '';

  function setMeta(description) {
    if (!description) return;
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', description);
  }

  async function loadPage(el) {
    const slug = el.dataset.cmsPage;
    const mode = el.dataset.cmsMode || 'full';
    try {
      const res = await fetch('/api/content?page=' + encodeURIComponent(slug));
      if (!res.ok) return; // keep static fallback
      const { page } = await res.json();
      if (!page) return;
      if (mode === 'intro') {
        el.innerHTML = page.body_html;
      } else {
        el.innerHTML =
          '<h2>' + esc(page.title) + '</h2>' +
          (page.subtitle ? '<p class="sub">' + esc(page.subtitle) + '</p>' : '') +
          page.body_html;
      }
      if (mode !== 'section') {
        document.title = page.title + ' | Carz R Us 1';
        setMeta(page.meta_description);
      }
    } catch { /* keep static fallback */ }
  }

  async function loadPosts(el) {
    try {
      const res = await fetch('/api/content?posts=1');
      if (!res.ok) return; // keep static fallback list
      const { posts } = await res.json();
      if (!Array.isArray(posts) || !posts.length) return;
      el.innerHTML = posts.map(p =>
        '<article class="post"><h3><a href="/blog/' + esc(p.slug) + '">' +
        esc(p.title) + '</a></h3>' +
        '<p class="meta">' + esc([fmtDate(p.published_at), p.category]
          .filter(Boolean).join(' · ')) + '</p>' +
        '<p>' + esc(p.excerpt) + '</p>' +
        '<p><a href="/blog/' + esc(p.slug) + '">Read more →</a></p></article>'
      ).join('');
    } catch { /* keep static fallback list */ }
  }

  async function loadPost(el) {
    const slug = location.pathname.replace(/^\/blog\//, '').replace(/\/$/, '');
    if (!slug) return;
    try {
      const res = await fetch('/api/content?post=' + encodeURIComponent(slug));
      if (!res.ok) throw new Error('not found');
      const { post } = await res.json();
      document.title = post.title + ' | Carz R Us 1';
      setMeta(post.excerpt);
      el.innerHTML =
        '<h2>' + esc(post.title) + '</h2>' +
        '<p class="sub">' + esc([fmtDate(post.published_at), post.category]
          .filter(Boolean).join(' · ')) + '</p>' +
        post.body_html +
        '<p style="margin-top:28px"><a class="btn ghost" href="/blog">← All blog posts</a> ' +
        '<a class="btn" href="tel:+13093922000">Call 309-392-2000</a></p>';
    } catch {
      el.innerHTML =
        '<h2>Post not found</h2>' +
        '<p class="sub">That blog post may have moved. ' +
        '<a href="/blog">See all blog posts</a> or call ' +
        '<a href="tel:+13093922000">309-392-2000</a>.</p>';
    }
  }

  document.querySelectorAll('[data-cms-page]').forEach(loadPage);
  document.querySelectorAll('[data-cms-posts]').forEach(loadPosts);
  document.querySelectorAll('[data-cms-post]').forEach(loadPost);
})();
