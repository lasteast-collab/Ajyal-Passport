# AJYAL HIGH SCHOOL PASSPORT

**Explore the World. Discover. Learn. Collect Stamps.**

The digital passport for Ajyal High School, Jaffa. Students walk between country stations around the school, scan each station's QR code, complete the challenge and receive a personalised passport stamp. Teachers follow progress live, and administrators run the whole event: accounts, countries, stations, QR posters, activities, scoring, achievements and reports.

Interface languages: **Arabic, Hebrew and English**, with full right-to-left support.

**Live site:** https://ajyal-passport.netlify.app

Everything runs on **Netlify**: the website, the API (one Netlify Function) and the database (Netlify Database, which is managed PostgreSQL). There are no other services or accounts to set up.

---

## 1. Signing in

| Role | Username | Password | Login button |
|---|---|---|---|
| Administrator | `admin` | `Admin-Demo-2026!` | Teacher / Admin login |
| Teacher (classes 10A, 10B) | `teacher.demo` | `Teacher-Demo-2026!` | Teacher / Admin login |
| Students (10A) | `layan.h`, `omar.k`, `sara.m` (or by name: e.g. *Layan Haddad*, class 10A) | `Globe-2026` | Student login |
| Students (10B) | `yousef.a`, `noor.s`, `adam.s` | `Globe-2026` | Student login |

These demo accounts are created automatically on the first deploy. **Before real use, create your own admin account and delete the demo accounts** (see section 4), because these passwords are published in this README.

The demo event, **"Around the World with Ajyal"**, has five fully configured countries: Japan, Italy, France, Egypt and Brazil. Each has an introduction, a capital, facts, five questions across at least three types, a passing score, a QR code and its own stamp design. A further 15 countries are ready to be added as stations.

---

## 2. What's inside

| Area | Highlights |
|---|---|
| **Student** | Choose an avatar for the passport from 166 school avatars (classic, cartoon, portrait, fun faces) · passport with an opening animation, page turns, MRZ data page, travel map and stamp pages · QR scanner with a manual-code fallback · country introduction with audio, images, video and facts · 12 question types · immediate or end-of-activity feedback · full-screen stamping celebration · interactive world map (grey/yellow/green) · achievements · certificate PDF · passport PDF · event history · optional leaderboard |
| **Teacher** | Dashboard for their own classes · per-country progress matrix · charts · search and filters · individual passports · answer review · CSV/Excel export (if the event allows it) |
| **Administrator** | Students and teachers (single, CSV or Excel import, printable login cards, password reset, deactivate) · classes · events and settings · countries and stamp designer · stations, QR codes and printable posters · activity builder with live preview, templates and duplication · achievements · teams · reports · branding · student self sign-in on/off · school access code · reset event progress · audit log |
| **Live screen** | Projector view at `/live`: animated world map, counters, latest stamps (refreshed every 5 seconds), class progress, and an option to hide names |

**The 12 question types:** multiple choice · true/false · short text · image recognition · match the pairs · drag and drop (also works by tapping on phones) · put in order · audio comprehension · video comprehension (file or YouTube) · word puzzle · geography (tap the country on a map) · mini-game ("tap all the correct items").

---

## 3. How it is deployed

```
GitHub (main) ──push──► Netlify build
                         ├─ website        dist/ (React + TypeScript + Tailwind)
                         ├─ API            netlify/functions/api.mts  →  /api/*
                         └─ database       netlify/database/migrations/*.sql
                                           (applied automatically before each production publish)
```

* **Every push to `main` redeploys automatically.** Database migrations run first; if one fails, the new version isn't published.
* **Check it's working:** `https://ajyal-passport.netlify.app/api/health` should return `{"ok":true,...}`.
* **Uploaded logos and media** are stored in Netlify Blobs and served from `/api/media/...`.
* **No environment variables are required.** The session-signing key is generated inside the database. Optional: `SESSION_SECRET` and `LOGIN_EMAIL_DOMAIN` (see `.env.example`).
* **Netlify Database needs a credit-based Netlify plan** (it uses credits for compute).

### Changing the database later
Never edit or delete a migration that has already been deployed; Netlify rejects the deploy. Add a **new** file with a later timestamp instead, for example `netlify/database/migrations/20270115090000_add_column.sql`.

---

## 4. Replacing the demo with real school data

1. Sign in as `admin`. Go to *Teachers → Add teacher*, or import a file with `role` set to admin, and create **your own admin account**. Sign in with it, then **delete the demo `admin`** (*Teachers* list → Delete).
2. *Settings*: set the default language, choose whether **students sign in by themselves** (on by default), and optionally require a **school access code** for students. The app uses one official logo everywhere — *Ajyal Around the World* (`public/brand/logo.png`); to change it, replace that file and the `icon-*.png` files next to it.
3a. *Classes*: add every class (e.g. 10A, 10B). Students choose from this list when they sign in.
3. *Classes*: create the real classes.
4. *Students → Import CSV / Excel* using `docs/students-template.csv` (columns `first_name, last_name, class, username, password, nickname`; only `first_name` is required). Usernames and temporary passwords are generated automatically. **Print the login cards straight away**, because passwords are shown only once and only scrambled versions are stored.
5. Add teachers the same way and assign them to classes.
6. *Events*: edit the event or create a new one, choose the participating classes, and set feedback, order, leaderboard, privacy and certificate rules.
7. *Stations & QR*: add a station per country, edit each activity in the **Activity builder** (try **Live preview**), **Publish**, then print **All posters (PDF)**.
8. Delete the demo students and the demo teacher, or clear the demo progress with *Events → Danger zone → Reset event progress*.

Student accounts persist between events. Each event has its own passport, and past events stay archived under *Event history*.

---

## 5. On event day

* Students open the site on their phones, type their **first and last name**, choose their **class**, and tap **Start my journey** — no password. The same name in the same class always opens the same passport (spelling of letters like أ/ا and upper/lower case doesn't matter), so tell them to use the same name every time. Students with printed login cards can still use *I have a username and password*. Then they tap **SCAN QR CODE**. If the camera fails, they type the 6-character code from the poster. (The camera needs https; the Netlify address already uses it.)
* **Weak Wi-Fi:** answers are saved on the phone as students go. If submitting fails, the answers are queued and sent automatically when the connection returns (safe to retry). **No stamp is shown until the server confirms.**
* Put `/live` on the projector (sign in as a teacher or admin). Names can be hidden in the event settings.
* **Departures board** (`/live/board`): an airport-style split-flap board for a second screen. Create the flights under *Flight schedule* — tap *Create the schedule automatically* (every class flies to every country once, rotating between stations; choose the first departure time and minutes per flight), then adjust any flight: time, flight number, country, class, length, or a remark (delayed, gate change, cancelled). The gate is the station's location. Statuses change by themselves: *On time* → *Boarding* (10 minutes before) → *Departed* → *Arrived* with how many of the class got the stamp. The board switches between English, Arabic and Hebrew every 10 seconds and pages through the flights.
* Teachers watch their dashboard. Admins can award manual achievements (for example "Curious Mind") from a student's page.

---

## 6. Security model

* **Scanning never awards anything.** It only identifies the station.
* **Answers never reach the browser.** Questions are sent with every answer key removed.
* **All grading happens in the database.** One transaction grades the answers, checks required questions and the passing score, and awards the stamp and achievements.
* **No duplicate stamps.** A unique index allows one official stamp per student, country and event. Submissions carry an id, so retries are safe.
* **Row Level Security on every table.** Each request runs as a restricted database role with the signed-in user's id, so the database itself enforces that students see only their own data, teachers only their classes, and admins everything. Students can't write stamps, attempts or scores.
* **Accounts:** usernames with scrypt-hashed passwords, and HttpOnly, Secure, SameSite session cookies signed with a key held in the database (12 hours, renewed while active). Deactivating an account ends its sessions immediately. Login attempts are rate-limited, and there's an optional school access code. Student self sign-in (name + class) creates password-less student accounts; it can be switched off in *Settings*, and deactivated students cannot sign back in by name. Because there is no password, anyone who knows a student's full name and class could open that passport — use the school access code if that matters.
* **Request protection:** a same-origin guard on every change, and only listed database functions can be called.
* **QR codes:** each holds a 64-character random token plus a 6-character manual code, and can be regenerated or deactivated.
* **Uploads:** admins only, and only images, audio or video.
* **Audit log** of scans, attempts, account changes, QR changes and resets.
* **Stamp verification:** anyone can check a stamp at `/verify/<code>`, which masks the passport number.

---

## 7. Development

```bash
npm install
npm run typecheck    # front end + server
npm test             # unit tests (grading parity, QR parsing, CSV export)
npm run test:db      # 36 database tests + 16 API tests, on an embedded PostgreSQL
npm run build
netlify dev          # full local stack (site + API + local database), needs Netlify CLI ≥ 26
```

### Project structure
```
netlify/
  database/migrations/  000 platform (roles, accounts) · 100 schema · 200 security & RLS
                        300 game logic · 400 API access · 500 demo event · 600 demo accounts · 700 avatars
  functions/api.mts     the API entry point (/api/*)
server/                 API code: auth.ts (passwords, sessions) · api.ts (routes) · rest.ts (table access) · db.ts
db/seed-data/           readable demo data → scripts/build-seed.mjs generates migrations 500 and 600
src/
  lib/                  backend client, i18n (strings.ts = all UI text), offline queue, exports, grading preview
  components/           brand, passport book, passport stamp, world map, celebration, certificate, UI kit
  questions/            renderer for all 12 question types
  pages/                public · student · staff · admin · live
tests/
  db/                   database test suite
  api/                  API test suite
```

### Testing performed
* **Database (36 tests):** scanning never stamps · answer keys stay hidden · students can't insert stamps, edit scores or change their role · wrong answers fail · a missing required question fails · success awards exactly one stamp · duplicate submissions are de-duplicated · duplicate stamps are rejected by the database · attempt limits · enforced order · disabled stations · closed events · teachers see only their classes · regenerated QR codes invalidate the old ones · time limits · bonus points · all achievements unlock · leaderboard privacy · live-screen name hiding · public verification · access code · rate limits · reset.
* **API (19 tests):** departures board (schedule generation: every class to every country once, never two places at once; staff-only board; admin-only edits) · student self sign-in (create, reopen by name in any letter case/variant, different class = different student, admin-created students recognised, inactive refused, access code, switch off) · settings saved by admins only · avatars (approved set only, own profile only) · health · hashed demo passwords · login, cookie flags and wrong passwords · request protection · forged cookies · function allow-list · full student journey over HTTP · row-level security through the table access · nested admin queries · admin insert/update/upsert/delete · account create, reset, deactivate (sessions revoked) and delete · access code · login rate limit · uploads · logout.
* **Browser end-to-end** (headless Chrome, real front end against the real API code and migrations): login → scan → every question type → failed attempt (no stamp) → retry → celebration → three countries → passport, map, achievements, certificate, leaderboard, scanner → invalid code → Arabic and Hebrew RTL → live screen → admin and teacher dashboards → every admin page, creating a class and a student. No console errors.

**Before the event:** test the QR camera on a real iPhone (Safari) and a real Android phone (Chrome).

---

## 8. Notes
* Flags come from [flag-icons](https://github.com/lipis/flag-icons) (MIT), served locally because emoji flags don't render on Windows projectors.
* The world map uses Natural Earth data through `world-atlas`.
* Fonts: Rubik (Arabic, Hebrew and Latin) and Cinzel (passport titles), bundled locally.
* `xlsx` (SheetJS) is used only for admin import/export of files the admin chooses; `npm audit` lists an advisory for its npm build.
