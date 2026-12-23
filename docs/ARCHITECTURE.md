# Architecture

## Today
- Static landing page (HTML/CSS/JS, no framework, no build step) on Vercel.
- Supabase project `carzrus1` (us-east-1) holds the schema in
  `supabase/migrations/` with row-level security enabled and no public
  policies yet, so nothing is exposed until we deliberately open reads.

## Planned data flow (SMS part lookup)
1. Customer texts 309-392-2000 (go-live number strategy TBD: hosted SMS vs
   port vs separate number; the number is VoIP).
2. Twilio webhook → server function (Vercel) validates the Twilio signature.
3. Gemini parses the text into year / model / part.
4. Supabase query against sellable inventory (Checkmate export, filtered).
5. TwiML reply with stock and price; inquiry logged to `sms_inquiries`.

## Rules
- Testing only until Cevat is satisfied; no spending until then.
- Secrets live in Vercel environment variables / secure vaults, never in git,
  chat, or email.
- Inventory freshness depends on the Checkmate refresh until sync is automated.

## Back office (Piece 1: auth + Cars, 2026-12-23)
- `/admin` (admin.html + assets/admin.js/css) talks to serverless
  `api/admin/{auth,cars,users,photos}.js`; shared helpers in
  `api/_lib/admin.js`. The Supabase secret key stays in Vercel env and is
  never sent to the browser.
- Staff auth is custom server-side: `admin_users` table (scrypt password
  hashes, roles admin/editor/sales, lockout after repeated failures,
  must-change flag for temporary passwords) + HMAC-signed httpOnly
  session cookie. Roles are re-checked against the database on every
  admin API call. (Supabase Auth admin mutations are unreliable with the
  new sb_secret_ key, so auth does not depend on GoTrue.)
- Cars: full Vehica field set on `vehicles`, draft/publish/sold/trash/
  restore, duplicate stock # checks, photo manager backed by the
  public-read Supabase Storage bucket `vehicle-photos` (writes only via
  the admin API; browser resizes before upload).
- Sync protection: editing a car in the back office sets
  `managed_in_backoffice`; `api/sync-vehicles.js` skips those cars
  entirely (no overwrite, no auto-sold). Synced cars stay sync-managed
  until first edited in the back office.
- Public `api/vehicles.js` only returns published (available/sold),
  non-trashed cars.
- First-admin bootstrap: one-time setup link (`/admin?setup=…`, token
  hash in `backoffice_setup`, single-use + expiring, only works while
  zero staff accounts exist). The owner sets his own password on that
  screen — the same password as his WordPress login, per his direction —
  so no credential value passes through Muse, files, or chat.

## Back office (Piece 2: Leads inbox, 2026-12-23)
- Leads section in `/admin` backed by `api/admin/leads.js` on the same
  `leads` table the website forms write to (`api/order.js` unchanged;
  the 30-minute email-alert check keys off lead id and is unaffected).
- Workflow columns: `read_at`/`read_by` (opening a lead marks it read),
  `assigned_to`/`assigned_at`, `updated_at`; status widened to
  new/working/contacted/waiting/closed (new/contacted/closed unchanged
  in meaning). Internal staff notes in `lead_notes` (author + time,
  cascade-deleted with the lead).
- Roles: admin + sales work leads; editors get 403 and no Leads nav;
  permanent delete is admin-only. Unread badge in nav + unread alert
  card on the Cars dashboard. Old Fluent Forms history (175 entries)
  stays in WordPress and was not imported.

## Back office (Piece 3: Pages + Blog CMS, 2026-12-23)
- Tables `site_pages` (fixed core set: about, privacy, faq, careers)
  and `blog_posts`, seeded 2026-12-23 with the exact text previously in
  the static HTML; RLS on, service_role only. Admin/editor manage them
  in `/admin` via `api/admin/content.js` (sales 403, no nav; delete is
  admin-only and core pages cannot be deleted/renamed).
- Editable: About heading/intro/quote, full Privacy text, the home-page
  FAQ section, Careers intro text, and all blog posts (create/edit/
  draft/publish/unpublish/delete, own URL `/blog/<slug>` via rewrite to
  blog-post.html; `/faq` redirects to `/#faq`).
- Still code-managed (by design): home hero/cars/parts/services/
  locations/contact sections, About stats + team blocks, Careers form
  and position list, loan calculator, nav/footer/topbar hours and phone
  numbers (they repeat site-wide, so they stay in one place in code),
  car/lead workflows.
- Body text is markdown-lite (`api/_lib/content.js`): blank line =
  paragraph, `##`/`###` headings, `-` bullets, `>` quote, `**bold**`,
  `*italic*`, `[text](url)` links (http/https/mailto/tel/site paths
  only). Raw HTML is escaped, never rendered. On the FAQ page each
  `## Question` renders as a tap-to-open `<details>` block.
- Public rendering: static pages carry the same text as fallback and
  `assets/cms.js` swaps in published CMS content from `api/content.js`
  (drafts never returned, no-store so publishing is immediate). If the
  DB read fails, visitors keep seeing the built-in copy. Unpublishing a
  page therefore falls back to that built-in copy rather than blanking
  the page; unpublishing a post removes it from `/blog` and its URL.
- Publishing: Save & Publish goes live immediately; Save as Draft hides
  the edited text. Post slugs must be unique (409 on clash); the UI
  warns before changing a published post's slug. Preview renders the
  exact customer HTML without saving.

## VIN decoder + Car-Part.com handoff (2026-12-23)
- `/api/vin` (rewritten into `api/parts.js` — Hobby plan caps a
  deployment at 12 serverless functions) proxies the free NHTSA vPIC
  DecodeVinValues service (no
  key, $0); VINs are validated, never stored/logged server-side, and
  responses are CDN-cached. Plain-language errors for bad VINs/outages.
- Parts search (index.html): VIN input decodes the vehicle, shows it,
  pre-fills year+model, and searches immediately if a part was already
  typed. Text search unchanged.
- Back office car form: "Decode VIN & Fill Empty Fields" fills year,
  make, model, trim, body, fuel, transmission, drive type, cylinders,
  engine size, doors — only into empty fields, never overwriting staff
  entries; reports which fields were filled.
- After a parts search (including no matches), a Car-Part.com box
  offers to send the same year/model/part to Car-Part.com nationwide
  yards via a GET replicating their homepage search form
  (userDate/userModel/userPart/userLocation=All States/userPreference=zip/userZip/userPage=1,
  ZIP 61721, new tab). Customer lands on Car-Part's variant-confirm
  step, one click from results (direct-to-results links are impossible;
  they need session/interchange tokens). Part keywords map to
  Car-Part's part option texts; Silverado/F-150 map to their exact
  model names, other models go as typed/decoded (non-interchange
  results). Unmapped parts fall back to the Car-Part.com homepage.
  Our own inventory results stay primary.

## Automation batch 1 (2026-12-23)
- AI description writer: "Write Description with AI" in the car form
  (POST /api/admin/cars {action:'ai_description'} — no new function, the
  Hobby 12-function ceiling is reached). Gemini free tier
  (gemini-flash-latest, 25s timeout — free-tier latency measured
  2026-12-23 consistently exceeded 52s, so the template usually wins
  until/unless Gemini billing is enabled; function maxDuration 60) drafts from
  the car's specs in the shop's voice, facts only; any timeout/error/
  quota falls back instantly to a template draft built from the same
  specs, so staff always get usable text. Draft lands in the form for
  staff review — never auto-saved or auto-published; replacing existing
  text asks first. Soft per-instance rate limit (20/hour/user).
- No-match demand log: zero-result parts searches log query words only
  (parts_demand_log; no IP/PII, same query deduped for 1 hour, guarded
  so logging can never break search) and show in the back-office
  "Parts Demand" tab (all roles): top searched-not-stocked last 7/30
  days + recent list. Served from GET /api/admin/cars?demand=1.
- Stale cars: vehicles.first_seen_at (backfilled from created_at, so
  synced cars count from the first sync 2026-12-22 and true lot age is
  understated until time passes; the daily sync never overwrites it;
  relisting a sold car resets it). Dashboard cards + status filter for
  60+/90+ days, days-on-lot badge, longest-first sort, and a
  suggestion-only price-drop/feature nudge. Nothing auto-changes.
- Hot leads: scoreLead() in api/_lib/leadscore.js scores at insert
  (api/order.js) into leads.hot_score/is_hot/hot_reasons (threshold 6:
  parts-order +2, stock # +3, urgency/cash words +3, vehicle year +2,
  price ask +1, detail +1/+2, phone +1, email +1); older rows backfill
  on inbox read. Leads UI: 🔥 Hot badge, Hot tab, hot-first sort,
  reasons in detail. The 30-minute email-alert check is unaffected and
  can read is_hot/hot_reasons when it emails a lead.
