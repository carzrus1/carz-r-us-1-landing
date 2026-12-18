# Carz R Us 1 — Website

Landing page and future website for **Carz R Us 1**, a family-owned used car
dealer and salvage yard in Central Illinois (since 1997).

- **Armington** (salvage yard & parts): 614 W 3rd St, Armington, IL 61721 · 309-392-2000 · Mon–Fri 9–5
- **Heyworth** (car lot): 1281 W Cleveland St, Heyworth, IL 61745 · 309-557-0220 · Mon–Fri 9–5, Sat 9–2
- Email: care@carzrus1.com

Live: https://carz-r-us-1-landing-carzrus1.vercel.app

## Stack

| Piece | Service | Notes |
| --- | --- | --- |
| Code | GitHub (`carzrus1`) | This repo |
| Hosting | Vercel (`carzrus1`, Hobby) | Auto-deploys from `main` once git is linked |
| Database | Supabase (`carzrus1`, Free, us-east-1) | Inventory, leads, SMS inquiries |
| SMS | Twilio (trial) | Part-lookup bot, testing only |
| AI parsing | Gemini (free tier) | Parses customer part requests |

Everything is on free tiers. No payment method is attached anywhere.

## Run locally

No build step. Serve the folder with any static server:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Deploy

Push to `main` → Vercel builds and deploys automatically (once the repo is
linked in Vercel). Preview deployments are created for other branches/PRs.

## Project layout

```
index.html            Landing page
404.html              Not-found page
assets/               CSS, JS, favicon
vercel.json           Headers, caching, clean URLs
supabase/migrations/  Database schema (SQL)
docs/                 Architecture and runbooks
.env.example          Environment variable template (never commit real keys)
```

## Roadmap

1. Link GitHub repo to Vercel for auto-deploy.
2. Load real Checkmate inventory into Supabase.
3. SMS part-lookup bot (Twilio + Gemini) — testing, then go live on 309-392-2000.
4. Cars-for-sale listings and parts search on the site.
5. Point carzrus1.com at Vercel.
