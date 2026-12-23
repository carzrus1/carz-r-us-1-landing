-- Back office Piece 3: Pages + Blog CMS.
-- site_pages is the fixed core set wired into the site layout
-- (about / privacy / faq section / careers intro); blog_posts are the
-- editable blog. Seeded with the exact text that was live in the static
-- HTML on 2026-12-23, so nothing visible changes on day one. The static
-- HTML keeps the same text as a fallback if the database read fails.
-- Server-only access: RLS on, no public policies; the public site reads
-- published content through api/content.js (service_role).

create table if not exists public.site_pages (
  id bigint generated always as identity primary key,
  slug text not null unique,
  title text not null,
  subtitle text,
  meta_description text,
  body text not null,
  status text not null default 'draft' check (status in ('draft','published')),
  is_core boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.admin_users(id) on delete set null
);

create table if not exists public.blog_posts (
  id bigint generated always as identity primary key,
  slug text not null unique,
  title text not null,
  excerpt text,
  category text,
  meta_description text,
  body text not null,
  status text not null default 'draft' check (status in ('draft','published')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.admin_users(id) on delete set null
);
create index if not exists blog_posts_status_idx
  on public.blog_posts (status, published_at desc);

alter table public.site_pages enable row level security;
alter table public.blog_posts enable row level security;

revoke all on public.site_pages from anon, authenticated;
revoke all on public.blog_posts from anon, authenticated;
grant select, insert, update, delete on public.site_pages to service_role;
grant select, insert, update, delete on public.blog_posts to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Seed: current live page text (published).
insert into public.site_pages (slug, title, subtitle, meta_description, body, status, is_core) values
  ('about','About Carz R Us 1','Family owned since 1997 · Armington & Heyworth, Illinois · 10 miles south of Bloomington–Normal on Route 51','Family-owned since 1997 — used cars and new & used parts at wholesale prices to the public in Armington and Heyworth, IL.','Carz R Us 1 is a used car dealer with two locations. Our **Armington** location also operates as a salvage yard — millions of used, tested OEM parts ready to ship anywhere in the USA, plus thousands of new aftermarket parts. Our **Heyworth** lot sells cars, trucks, SUVs, vans, hybrids, electrics and diesels — all makes and models.

We''re a **cash-and-carry** dealer offering **wholesale prices to the public**. No in-house financing games — that''s how the prices stay low. Many prices are negotiable, layaway is available, trade-ins are welcome, and we buy cars in any condition for cash.

> “Quality is never an accident; it is always the result of high intention.”
> — CK, CEO','published',true),
  ('privacy','Privacy policy','Last updated December 22, 2026','How Carz R Us 1 handles information you send through this website.','Carz R Us 1 ("we") operates this website for our Armington and Heyworth, Illinois locations. This page explains what information we collect through the site and how we use it.

## Information you send us

When you use our contact form, parts order form, or job application, we collect what you type in — typically your name, phone number, email address, and your message (for job applications, also the employment details you provide). We use it only to respond to you: answer your question, confirm a part''s price and availability, or review your application.

## What we don''t do

We don''t sell or rent your information. We don''t take card details on this website — payments are handled in person or through our separate billing page. We don''t use advertising trackers on this site.

## Text messages

If you text our parts line, we use your number and message to look up parts and reply. Message and data rates from your carrier may apply. Reply STOP to opt out of texting with us.

## Keeping and removing your information

Form submissions are kept in our business records so we can follow up. To ask what we have or have it removed, email [care@carzrus1.com](mailto:care@carzrus1.com) or call 309-392-2000.

## Changes

If this policy changes, we''ll update this page and the date above.','published',true),
  ('faq','Common questions',NULL,NULL,'## What kind of business is Carz R Us 1?
Carz R Us 1 is a used car dealer with two locations — one in Armington, IL, and the other in Heyworth, IL. Our Armington location also operates as a salvage yard. Both locations offer wholesale prices to the public.

## Where are your locations?
Armington: 614 W 3rd Street, Armington, IL 61721 — call 309-392-2000. Heyworth: 1281 W Cleveland St, Heyworth, IL 61745 — call 309-557-0220.

## What are your hours of operation?
Armington: Monday–Friday 9:00–5:00. Heyworth: Monday–Friday 9:00–5:00, Saturday 9:00–2:00.

## Are you a “Cash & Carry” dealer?
Yes. You can purchase a vehicle and take it home the same day once the transaction is complete, knowing you saved a huge amount of money. We have the lowest prices at all times.

## Can I trade in my old car?
Yes, we take trade-ins. The value depends on the condition, year, make, and model of your vehicle. Bring it in for an evaluation.

## Are the prices on your website negotiable?
Yes! Many vehicles on our website are negotiable and some are firm. We are always open to reasonable, fair offers.

## What kind of vehicles do you sell?
A wide range of used cars, trucks, SUVs, vans, hybrids, electric cars, and diesels — all makes and models. Inventory changes frequently, so check the website for the most up-to-date listings.

## Do you buy used cars from the public?
Yes. If your car is not running or has many issues, you can offer it to us as a parts car instead. Call us for more information.

## How far are you from Bloomington–Normal?
Only 10 miles south of Bloomington–Normal, IL on Route 51.

## Do you offer financing?
No in-house financing — we''re cash and carry, which allows us to offer wholesale prices. However, we can write up a purchase order on company letterhead to help you get financed through your own bank.

## What payment methods do you accept?
We primarily accept cash, Cash App, and Zelle — and cash is king.

## Do you offer wholesale prices?
Yes, our business model allows us to offer vehicles and parts at competitive wholesale prices.

## Can I test drive a vehicle?
Yes, you''re welcome to test drive any of our vehicles. We recommend calling ahead to schedule.

## What documents do I need to bring to buy a car?
A valid driver''s license and proof of insurance. If you plan to trade in a vehicle, bring the title and registration.

## Can I have a pre-purchase inspection done on a vehicle?
Yes, we welcome pre-purchase inspections. Please let us know in advance to arrange it.

## Do you offer layaway?
Yes — if you see something you''d like to purchase, you may put it on layaway.

## Do you sell car parts?
Yes — millions of used, tested OEM car parts ready to ship anywhere in the USA, plus thousands of new aftermarket parts. Search above or call the parts counter at 309-392-2000.

## Can you get a part you don''t have in stock?
Yes. We''re connected to over 1,000 yards nationwide and can also get new aftermarket parts from a variety of vendors. We''ll try to beat any competitor''s price.

## Do you buy junk cars?
Yes — we buy cars in any condition and pay cash. Call 309-392-2000 for a price.','published',true),
  ('careers','Careers — now hiring',NULL,'Carz R Us 1 is hiring in Armington and Heyworth, IL. Apply online for dismantler, parts sales, mechanic, body & paint, tow driver and more.','Carz R Us 1 is currently hiring. Fill out the application below and we''ll be in touch. Prefer to talk first? Call [309-392-2000](tel:+13093922000). Have a résumé? Email it to [care@carzrus1.com](mailto:care@carzrus1.com) after applying.','published',true)
on conflict (slug) do nothing;

-- Seed: the 5 current blog posts (published, original dates).
insert into public.blog_posts (slug, title, excerpt, category, body, status, published_at) values
  ('complete-auto-repair-and-service','Complete Auto Repair & Service by Carz R Us 1 — Save $1000''s','From brakes and suspension to engines and diagnostics, our Armington shop repairs vehicles A to Z — and because we have a salvage yard full of tested OEM parts plus thousands of new aftermarket parts, we can often fix your car for far less than a dealership quote. Call 309-392-2000 for an estimate, or stop by 614 W 3rd St, Armington.','Complete Auto Repair & Service','From brakes and suspension to engines and diagnostics, our Armington shop repairs vehicles A to Z — and because we have a salvage yard full of tested OEM parts plus thousands of new aftermarket parts, we can often fix your car for far less than a dealership quote. Call 309-392-2000 for an estimate, or stop by 614 W 3rd St, Armington.','published','2026-01-21T12:00:00Z'),
  ('professional-auto-body-repair','Professional Auto Body Repair by Carz R Us 1','Dents, collision damage, paint — our body shop brings cars back to looking right. With our own parts inventory on site, we can source panels, doors, lights and trim at wholesale prices and pass the savings to you. Call 309-392-2000 to talk about your vehicle.','Autobody Repair','Dents, collision damage, paint — our body shop brings cars back to looking right. With our own parts inventory on site, we can source panels, doors, lights and trim at wholesale prices and pass the savings to you. Call 309-392-2000 to talk about your vehicle.','published','2025-09-13T12:00:00Z'),
  ('flatbed-towing-services','Carz R Us 1 Armington / Heyworth IL Flatbed Towing Services','Need a vehicle moved or picked up in Central Illinois? We run flatbed towing out of Armington and Heyworth — including buying junk and non-running cars for cash, picked up from your location. Call 309-392-2000 for towing or a cash offer on your car.','Towing Services','Need a vehicle moved or picked up in Central Illinois? We run flatbed towing out of Armington and Heyworth — including buying junk and non-running cars for cash, picked up from your location. Call 309-392-2000 for towing or a cash offer on your car.','published','2025-09-13T12:00:00Z'),
  ('millions-of-oem-car-parts','We Have Millions of OEM Car Parts at Carz R Us 1 Armington IL','Need car parts? Carz R Us 1 has millions of OEM parts available in Armington, IL, and we guarantee the lowest prices in Central Illinois on car parts. If you need a part, let us know — we will beat any price and help you save $$$. Search parts right on this site, or call the parts counter at 309-392-2000.','OEM Used & New Aftermarket Parts','Need car parts? Carz R Us 1 has millions of OEM parts available in Armington, IL, and we guarantee the lowest prices in Central Illinois on car parts. If you need a part, let us know — we will beat any price and help you save $$$. Search parts right on this site, or call the parts counter at 309-392-2000.','published','2025-09-13T12:00:00Z'),
  ('why-buy-your-next-car-from-carz-r-us-1','Why Buy Your Next Car From Carz R Us 1?','Family owned since 1997, we sell cars, trucks, SUVs, vans, hybrids, electrics and diesels at wholesale prices to the public. We''re cash-and-carry — no in-house financing games — which is how prices stay low. Many prices are negotiable, layaway is available, trade-ins are welcome, and test drives and pre-purchase inspections are encouraged. Two locations: Armington and Heyworth, 10 miles south of Bloomington–Normal.','Carz R Us 1 News','Family owned since 1997, we sell cars, trucks, SUVs, vans, hybrids, electrics and diesels at wholesale prices to the public. We''re cash-and-carry — no in-house financing games — which is how prices stay low. Many prices are negotiable, layaway is available, trade-ins are welcome, and test drives and pre-purchase inspections are encouraged. Two locations: Armington and Heyworth, 10 miles south of Bloomington–Normal.','published','2025-09-13T12:00:00Z')
on conflict (slug) do nothing;
