# AJYAL HIGH SCHOOL PASSPORT

**Explore the World. Discover. Learn. Collect Stamps.**

The digital passport for Ajyal High School, Jaffa. Students walk between country stations around the school, scan each station's QR code, complete the challenge and receive a personalised passport stamp. Teachers follow progress live, and administrators run the whole event: accounts, countries, stations, QR posters, activities, scoring, achievements and reports.

Interface languages: **Arabic, Hebrew and English**, with full right-to-left support.

---

## 1. What's inside

| Area | Highlights |
|---|---|
| **Student** | Passport with an opening animation, page turns, MRZ data page, travel map and stamp pages · QR scanner with a manual-code fallback · country introduction with audio, images, video and facts · 12 question types · immediate or end-of-activity feedback · full-screen stamping celebration · interactive world map (grey/yellow/green) · achievements · certificate PDF · passport PDF · event history · optional leaderboard |
| **Teacher** | Dashboard for their own classes · per-country progress matrix · charts · search and filters · individual passports · answer review · CSV/Excel export (if the event allows it) |
| **Administrator** | Students and teachers (single, CSV or Excel import, printable login cards, password reset, deactivate) · classes · events and settings · countries and stamp designer · stations, QR codes and printable posters · activity builder with live preview, templates and duplication · achievements · teams · reports · branding · school access code · reset event progress · audit log |
| **Live screen** | Projector view at `/live` with an animated world map, counters, latest stamps (realtime), class progress and an option to hide names |

### The 12 question types
Multiple choice · True/false · Short text · Image recognition · Match the pairs · Drag and drop (also works by tapping on phones) · Put in order · Audio comprehension · Video comprehension (file or YouTube) · Word puzzle · Geography (tap the country on a world map) · Mini-game ("tap all the correct items").

---

## 2. Security model (why students can't cheat)

* **Scanning never awards anything.** `resolve_station()` only identifies the station and marks it "in progress".
* **Answers never reach the browser.** Correct options and answer keys sit in tables that only staff can read. Students receive questions through `start_attempt()`, which strips every secret.
* **All grading happens in the database.** `submit_attempt()` grades, checks required questions and the passing score, and awards the stamp and achievements in **one transaction**.
* **No duplicate stamps.** A unique index enforces one official stamp per student, country and event. Submissions are idempotent (`client_submission_id`), so retries on bad Wi-Fi are safe.
* **Row Level Security on every table.** Students see only their own data, teachers only their classes, and admins everything. Students have no write access to stamps, attempts, answers or scores.
* **Secure QR tokens.** Each QR holds a 64-character random token, plus a 6-character manual code. Admins can regenerate (which invalidates the old code) or deactivate it.
* **Rate limiting** on scanning, starting, checking and submitting.
* **Locked immediate feedback.** Once an answer is checked, it can't be changed.
* **Time limits are enforced on the server**, with a 2-minute grace period for slow connections.
* **The service-role key stays out of the browser.** Account management runs in the `admin-users` Edge Function, which first verifies that the caller is an active admin.
* **Audit log** of scans, attempts, account changes, QR changes and resets.
* **Public stamp verification** at `/verify/<code>` masks the passport number.

---

## 3. Setup (about 20 minutes)

### Requirements
* Node.js 20 or newer
* A free [Supabase](https://supabase.com) project
* The [Supabase CLI](https://supabase.com/docs/guides/cli)
* Any static host with **HTTPS** (the camera only works over https). Netlify and Vercel configs are included.

### Steps

```bash
npm install                                    # also copies flag images into public/flags

# 1. Database: schema, security, functions, storage and demo data
supabase login
supabase link --project-ref YOUR-PROJECT-REF
supabase db push --include-seed                # runs supabase/migrations/* and supabase/seed.sql

# 2. Account-management function
supabase functions deploy admin-users
# optional: supabase secrets set LOGIN_EMAIL_DOMAIN=passport.ajyal.invalid ALLOWED_ORIGIN=https://your-site

# 3. Demo accounts (1 admin, 1 teacher, 6 students)
SUPABASE_URL=https://YOUR-PROJECT.supabase.co SUPABASE_SERVICE_ROLE_KEY=... npm run seed:demo-users

# 4. Web app
cp .env.example .env                           # fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run build                                  # output in dist/
```

**Supabase dashboard settings**
* *Authentication → Providers → Email*: enabled, with **"Confirm email" turned off**.
* *Authentication → Settings*: **turn off "Allow new users to sign up"**. Only admins create accounts.
* *Authentication → URL configuration*: set the Site URL to your production domain.

**Deploy** the `dist/` folder (Netlify: `netlify.toml`; Vercel: `vercel.json`; any other host needs a single-page-app fallback to `index.html`).

> Print the QR posters **from the production domain**. Each QR code encodes `https://<your-domain>/scan/<token>`.

### Demo accounts

| Role | Username | Password |
|---|---|---|
| Administrator | `admin` | `Admin-Demo-2026!` |
| Teacher (10A, 10B) | `teacher.demo` | `Teacher-Demo-2026!` |
| Students | `layan.h`, `omar.k`, `sara.m` (10A) · `yousef.a`, `noor.s`, `adam.s` (10B) | `Globe-2026` |

The demo event **"Around the World with Ajyal"** has five fully configured countries: Japan, Italy, France, Egypt and Brazil. Each has an introduction, a capital, facts, five questions across at least three types, a passing score, a QR code and its own stamp design. A further 15 countries (including the USA, India, Spain, South Korea and Greece) are ready to be added as stations.

---

## 4. Replacing the demo with real school data

1. **Sign in as `admin`** and immediately create your own admin account (*Teachers → Add* with role admin, or via the import). Then **delete or deactivate the demo admin.**
2. *Settings*: upload the **official school logo** and event logo, set the default language, and optionally require a school access code.
3. *Classes*: create the real classes.
4. *Students → Import CSV / Excel* using `docs/students-template.csv` (columns `first_name, last_name, class, username, password, nickname`; only `first_name` is required). Usernames and temporary passwords are generated automatically. **Print the login cards straight away**, because passwords are shown only once.
5. Add teachers the same way and assign them to classes.
6. *Events*: create or edit the event, choose the participating classes, and set feedback, order, leaderboard, privacy and certificate rules.
7. *Stations & QR*: add a station per country, edit each activity in the **Activity builder** (use **Live preview**), **Publish**, then print **All posters (PDF)**.
8. Delete the demo students (*Students → Delete*) or reset the demo progress (*Events → Danger zone → Reset event progress*).

Student accounts persist between events. Each event has its own passport, and past events stay archived under *Event history*.

---

## 5. Using it on event day

* Students open the site on their phones, sign in and tap **SCAN QR CODE**. If the camera fails, they type the 6-character code from the poster.
* **Weak Wi-Fi:** answers are saved on the phone as students go. If submitting fails, the answers are queued and sent automatically when the connection returns (safe to retry). **No stamp is shown until the server confirms.**
* Put `/live` on the projector (sign in as a teacher or admin). Names can be hidden in the event settings.
* Teachers watch `/t`. Admins can award manual achievements (for example "Curious Mind") from a student's page.

---

## 6. Development

```bash
npm run dev          # local dev server (needs .env pointing at a Supabase project, or `supabase start` locally)
npm run typecheck
npm test             # unit tests (grading parity, QR parsing, CSV export)
npm run test:db      # 36 database tests: full journey + security, on an embedded PostgreSQL
npm run build:seed   # regenerate supabase/seed.sql from supabase/seed-data/*.mjs
```

### Project structure
```
supabase/
  migrations/      001 schema · 002 security & RLS · 003 game logic (RPC) · 004 storage
  functions/admin-users/   Edge Function for account management (service role)
  seed-data/       readable demo data (countries, demo event, achievements, demo users)
  seed.sql         generated from seed-data
  tests/           database test suite (PGlite)
src/
  lib/             Supabase client, API/error mapping, i18n (strings.ts = all UI text), offline queue, exports
  components/      Brand, passport book, passport stamp, world map, celebration, certificate, UI kit
  questions/       renderer for all 12 question types
  pages/public     welcome, login, stamp verification
  pages/student    home, passport, map, scanner, station flow, achievements, certificate, history, leaderboard
  pages/staff      shared dashboard, student detail and answer review, reports
  pages/admin      users, classes, events, countries, stations/QR, activity builder, achievements, teams, settings, audit
  pages/live       projector screen
```

### Key database functions
`resolve_station` · `start_attempt` · `get_attempt` · `check_answer` · `submit_attempt` · `get_passport` · `my_events` · `leaderboard` · `live_stats` · `analytics` · `verify_stamp` · `verify_access_code` · `admin_regenerate_qr` · `admin_set_qr_active` · `admin_save_question` · `admin_duplicate_question` · `admin_grant_achievement` · `admin_set_access_code` · `admin_reset_event_progress`

---

## 7. Testing performed

* **Database (36 automated tests, `npm run test:db`):** scanning never stamps · answer keys never reach students · students can't insert stamps, edit scores or change their role · wrong answers fail · a missing required question fails · success awards exactly one stamp · duplicate submissions return the same stamp · duplicate stamps are rejected by the database · attempt limits · enforced order · disabled stations · closed events · non-participating classes · teachers see only their classes · regenerated QR codes invalidate the old ones · time limits · bonus questions · all achievements unlock · leaderboard privacy · live-screen name hiding · public verification · hashed access code · rate limiting · admin reset.
* **Browser end-to-end** (headless Chrome against the real migrations and functions): login → scan → intro → answering every question type in the UI → failed attempt (no stamp) → retry → celebration → three countries → passport (cover, profile, map, stamps) → map → achievements → certificate → leaderboard → scanner → invalid code → Arabic and Hebrew RTL → live screen → admin and teacher dashboards. No console errors.
* **Unit tests:** preview grading matches the server rules, QR parsing, CSV escaping.

**Still to do on your side before the event:** a real-phone camera test (iPhone Safari and Android Chrome) over your production https domain, and a run of the `admin-users` function on your Supabase project. The automated browser run used a local stand-in for Supabase's API layer, because Supabase can't run inside the build environment.

---

## 8. Notes
* Flags come from [flag-icons](https://github.com/lipis/flag-icons) (MIT), served locally because emoji flags don't render on Windows projectors.
* The world map uses Natural Earth data through `world-atlas`.
* Fonts: Rubik (Arabic, Hebrew and Latin) and Cinzel (passport titles), bundled locally.
* `xlsx` (SheetJS) is used only for admin import/export of files the admin chooses. `npm audit` lists an advisory for the npm build of SheetJS; if your policy requires it, switch to the SheetJS CDN build.
