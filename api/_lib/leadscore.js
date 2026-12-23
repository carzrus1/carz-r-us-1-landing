// Hot-lead scoring, shared by the public form handler (api/order.js,
// scores at insert) and the back-office leads inbox (api/admin/leads.js,
// backfills older rows). Plain signals a counter person would use:
// a specific part/stock #, urgency words, a vehicle year, real detail.
// Returns { score, is_hot, reasons[] } with reasons in plain words.

const HOT_THRESHOLD = 6;

export function scoreLead({ source, phone, email, message } = {}) {
  const msg = String(message || '');
  const lower = msg.toLowerCase();
  let score = 0;
  const reasons = [];

  if (source === 'parts-order') {
    score += 2;
    reasons.push('Parts request from the website');
  }
  if (/\bstock\s*#?\s*[a-z0-9]{2,}\b/i.test(msg) || /#\d{3,}\b/.test(msg)) {
    score += 3;
    reasons.push('Mentions a stock #');
  }
  if (/\b(today|asap|urgent|right away|right now|this week|tomorrow|cash in hand|have cash|paying cash)\b/.test(lower) ||
      /\bneed (it|one|this) (now|today|asap)\b/.test(lower)) {
    score += 3;
    reasons.push('Sounds urgent / ready to buy');
  }
  if (/\b(19|20)\d{2}\b/.test(msg)) {
    score += 2;
    reasons.push('Named a vehicle year');
  }
  if (/\$\s?\d/.test(msg) || /\bhow much\b/.test(lower)) {
    score += 1;
    reasons.push('Asked about price');
  }
  if (msg.trim().length >= 300) {
    score += 2;
    reasons.push('Detailed message');
  } else if (msg.trim().length >= 120) {
    score += 1;
    reasons.push('Detailed message');
  }
  if (String(phone || '').replace(/\D/g, '').length >= 10) {
    score += 1;
    reasons.push('Phone number given');
  }
  if (email && /@/.test(String(email))) {
    score += 1;
    reasons.push('Email given');
  }

  return { score, is_hot: score >= HOT_THRESHOLD, reasons };
}
