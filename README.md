# BinBuddy (v20)

Snap your trash, find the right bin, earn points. Static site (GitHub Pages) + Supabase.

## Structure
- `index.html` markup only · `css/app.css` design system (dark by default, light option, mobile bottom bar / desktop sidebar)
- `js/app.js` accounts, scanning UI, points, leaderboard, challenges, profile, admin panel
- `js/map.js` bin map (OpenFreeMap + our canvas): phone-orientation, buildings/floors, search, add bins
- `js/nfc.js` NFC/QR bin verification + admin sticker manager · `js/ai-barcode.js` on-device AI + ID barcode scanner
- `supabase/` SQL (`schema.sql`, then `schema_patch_1…7.sql` in order), `SETUP.md`, `functions/id-login`
- `sw.js`, `manifest.webmanifest`, `icons/` PWA. Bump `V` in `sw.js` after every change so phones update.

## Run / deploy
Camera needs https or localhost: `python3 -m http.server 8000`. Deploy: upload the folder to a GitHub Pages repo root. Setup of the database: `supabase/SETUP.md`.

## What the app does
- **Home**: points + level, three big tiles (Scan, Find a bin, Leaderboard), "what goes where" guide.
- **Bins**: type filter, search, map that follows the way you face, nearest-bin walking route, buildings with floors (inside bins are tagged and may be closed). People the admin approves get a single **+ Add a bin** button.
- **Scan**: camera -> on-device AI -> points. If the admin turns on NFC verification, the player taps the bin's NFC sticker (or scans its QR) first.
- **Play**: leaderboard and challenges. **Profile**: stats, achievements, history, settings. **Admin panel** (admin account only): who can add bins, NFC/QR stickers, NFC switch.

## v16 cleanup (what was removed or merged)
Removed: Rewards (was a preview that did nothing), map style picker, zoom buttons, compass and scale bar, All/Outside/Inside filter row, bin counter bar, "Drop a pin" button (merged into one **+ Add a bin**), optional student-ID step at sign-up (link it in Profile), "Unlink ID", the automatic add-to-home-screen popup (still in Profile > Settings), Home stats/achievements/challenges duplicates.
Moved: History to Profile, account settings into one collapsible Settings card, bin count into the Find-a-bin tile and the map subtitle.
New look: dark by default (light still available), bold colour tiles, pill buttons, icon-only bottom bar with a round Scan button.

## Tested vs not tested
Smoke-tested in headless Chromium against a mock of Supabase (no page errors on any tab). Not tested on real phones, with real NFC stickers, or against your live project after this cleanup.

## v17: motion and look
- `js/motion.js`: the "catch" reward after Add to bin (item drops into the mascot, lid flips, points count up, coins burst; confetti on level-up; tap to skip), count-up numbers for points. All skipped when the phone asks for reduced motion.
- Home: Scan is one big tile with a slow scan-line sweep; Find a bin and Leaderboard are quiet cards side by side. Rounded display font (Fredoka) for headings, numbers and buttons; Poppins stays for body text.
- Mascot lid flips every few seconds; scan result card and leaderboard rows enter with a short spring. Service worker cache is `binbuddy-v17`.

## v18: Google sign-in
OAuth buttons (hidden until enabled in `js/config.js`), PKCE return handling, username prompt for new Google users. Setup: SETUP.md "v18". Service worker cache is `binbuddy-v18`.


## v19 redesign update
This build removes the student-ID/barcode login UI and removes NFC tap/write flows. Email/password auth remains available. Google and Apple sign-in are supported by the existing Supabase OAuth buttons, but they remain hidden until their providers are configured in Supabase and enabled in `js/config.js`.

### New QR + GPS verification
1. Apply `supabase/schema_patch_8.sql` in the Supabase SQL Editor after schema patches 1–7 (and after patch 5 created the QR token tables/functions).
2. In BinBuddy, open Admin panel → turn on **Require QR + location check** only after printing and attaching the QR codes.
3. Open a bin on the map → QR codes → Generate QR code → View / print. Each generated token is unique to that bin.
4. Players scan an item, tap **Add to bin**, scan the bin's QR label, and allow location access. The server checks the supplied GPS fix against the bin's saved map coordinates (120 m radius; reported accuracy must be 75 m or better) before creating a short-lived check-in.

**Important security limit:** browser GPS is a useful proximity deterrent, not tamper-proof proof of presence. A determined person with a modified device or spoofed location may bypass it. QR labels can also be photographed/copied. Keep rate limits enabled and treat campus totals as app-reported scans, not verified disposal weights.

### Current scope choices
- The map only displays outdoor bins. Building interiors and floor management are hidden for now; old records remain in the database.
- The bin filter and map style are compact dropdowns; the full bin directory is collapsed by default.
- Campus impact totals now show all-time app scans split by Recycling, Compost, and Trash after patch 8 is applied.
- The on-device item classifier remains in place to avoid paid image APIs and keep scans private/offline after its model is cached. Its predictions are approximate; do not treat them as authoritative sorting instructions without checking campus rules.

## v21: live bin fullness (ESP32 + HC-SR04)
A real sensor now feeds the app. The ESP32 measures the distance from the lid down to the trash and posts it to Supabase every 3 seconds. The **Bins** screen has a **Fullness** tab (next to **Map**) with one trash-can panel: a can that fills up to the current reading, the percentage, a state chip (empty / filling up / getting full / full / no signal), how many cm of trash are in it and how old the reading is. Three sliders set where **empty**, **getting full** and **full** begin (drawn as lines on the can; kept on the device, which is enough for a demo), and **Calibrate** teaches the sensor the height of the empty can.

**Set up**
1. Run `supabase/schema_patch_9.sql` in the Supabase SQL editor (after patch 8).
2. Add the sensor row and copy its `device_key`:
   ```sql
   insert into public.bin_sensors(name, device_key)
   values ('Library trash can', replace(gen_random_uuid()::text,'-',''))
   returning id, name, device_key;
   ```
3. Open `firmware/binbuddy_fill/binbuddy_fill.ino` and fill in WiFi name/password, the project URL, the public (publishable) key from `js/config.js`, and that `device_key`. Flash it to the ESP32 (board "ESP32 Dev Module") with the HC-SR04 wired TRIG→GPIO5, ECHO→GPIO18 (1k/2k divider on ECHO, sensor on 5V), pointing down into the can.
4. In the app, open **Bins** → **Fullness**. The trash-can panel lives there.

**Calibrate**
Empty the can, hold/mount the sensor at the top of it, then tap **Calibrate** on the sensor's card. Within ~3 seconds the ESP32's next reading becomes that bin's height (0% = empty, 100% = trash at the sensor); the card starts updating live and shows the measured depth. Recalibrate whenever the sensor is moved. Emptying the can needs no recalibration. The **full** warning fires at 85% by default (`bin_sensors.full_pct`, change it with `bin_sensor_set_full`).

Only the admin account can calibrate (the server enforces it). Readings are a distance proxy for volume, not measured volume: bags and wide items read fuller than they look. The firmware still prints `DIST:` / `FILL:` on serial, so `arduino-distance-dashboard/dashboard.html` keeps working. Service worker cache is `binbuddy-v23`.

## v20: v19 functions in the v18 look
Everything functional from the v19 redesign (QR + location check, campus totals, map dropdowns, collapsed bin list, no student-ID/NFC UI) running in the v18 interface: its stylesheet, tiles, round Scan button, rounded type, motion and sounds. The new v19 controls are styled to match. Run `schema_patch_8.sql` if you have not (see V19-CHANGELOG.md). Service worker cache is `binbuddy-v20`.
