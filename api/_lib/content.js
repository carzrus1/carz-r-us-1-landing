// Shared CMS content helpers: safe markdown-lite rendering for pages and
// blog posts edited in the back office. Raw HTML typed by staff is always
// escaped — only the formatting below can produce markup:
//   blank line        new paragraph
//   ## Heading        section heading (### smaller heading)
//   - item            bullet list
//   > quoted text     blockquote
//   **bold**  *italic*
//   [link text](https://example.com)   links (http/https/mailto/tel or /path)
// In FAQ mode, each "## Question" becomes a tap-to-open <details> block.

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90)
    .replace(/-+$/g, '');
}

function safeUrl(url) {
  const u = String(url || '').trim();
  if (/^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i.test(u)) return u;
  return null;
}

// Inline formatting on already-escaped text. Links first (their text may
// contain bold), then bold, then italic.
function inline(escaped) {
  let out = escaped.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, url) => {
    const href = safeUrl(url.replace(/&amp;/g, '&'));
    if (!href) return m;
    const external = /^https?:\/\//i.test(href);
    return `<a href="${escapeHtml(href)}"${external ? ' target="_blank" rel="noopener"' : ''}>${text}</a>`;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  return out;
}

const fmt = line => inline(escapeHtml(line));

// Render markdown-lite body text to safe HTML.
// mode: 'page' (normal) or 'faq' (## headings become <details> questions).
export function renderBody(body, mode = 'page') {
  const lines = String(body || '').replace(/\r\n?/g, '\n').split('\n');
  const html = [];
  let para = [];
  let list = null;
  let quote = null;
  let faqOpen = false;

  const flushPara = () => {
    if (para.length) {
      html.push(`<p>${para.map(fmt).join('<br>')}</p>`);
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      html.push(`<ul>${list.map(item => `<li>${fmt(item)}</li>`).join('')}</ul>`);
      list = null;
    }
  };
  const flushQuote = () => {
    if (quote) {
      html.push(`<blockquote class="quote">${quote.map(fmt).join('<br>')}</blockquote>`);
      quote = null;
    }
  };
  const flushAll = () => { flushPara(); flushList(); flushQuote(); };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flushAll(); continue; }

    const heading = line.match(/^(#{2,3})\s+(.*)$/);
    if (heading) {
      flushAll();
      if (mode === 'faq' && heading[1] === '##') {
        if (faqOpen) html.push('</details>');
        html.push(`<details><summary>${fmt(heading[2])}</summary>`);
        faqOpen = true;
      } else {
        const tag = heading[1] === '##' ? 'h3' : 'h4';
        html.push(`<${tag}>${fmt(heading[2])}</${tag}>`);
      }
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      flushPara(); flushQuote();
      if (!list) list = [];
      list.push(line.replace(/^[-*]\s+/, ''));
      continue;
    }
    if (/^>\s?/.test(line)) {
      flushPara(); flushList();
      if (!quote) quote = [];
      quote.push(line.replace(/^>\s?/, ''));
      continue;
    }
    flushList(); flushQuote();
    para.push(line);
  }
  flushAll();
  if (faqOpen) html.push('</details>');
  return html.join('\n');
}

// Plain-text excerpt from markdown-lite (for meta descriptions / lists).
export function plainText(body, max = 300) {
  const text = String(body || '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[#>\-*]+\s+/gm, '')
    .replace(/\*\*?([^*]+)\*\*?/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;
}
