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
