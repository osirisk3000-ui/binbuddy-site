# BinBuddy v19 redesign

## Included
- Reworked the visual system to a calmer evergreen + warm-neutral palette; removed loud gradient treatments.
- Added subtle view transitions, hover/press feedback, and reduced-motion support while retaining the scan reward animation.
- Removed student ID login/linking UI and the barcode scanner; removed the obsolete ID-login Edge Function from this package.
- Kept email/password auth. Google and Apple OAuth remain supported by the app but require provider setup in Supabase and enabling the flags in `js/config.js`.
- Replaced map category tabs with a compact dropdown, added a map-style dropdown, compacted the campus bin count, and collapsed the full bin list.
- Hid indoor bins, buildings, and floor management from the map UI for now; existing database records are retained.
- Replaced NFC tap/write instructions with QR-only admin management.
- Added QR + GPS proximity verification: the database checks a QR token, a GPS accuracy threshold of 75 m, and a 120 m distance from the saved bin pin.
- Added campus-wide all-time item totals by Recycling, Compost, and Trash.

## Required backend step
Apply `supabase/schema_patch_8.sql` in the Supabase SQL Editor after schema patches 1–7. Then enable **Require QR + location check** in Admin after the QR labels are attached.

## Important limits
- GPS is not tamper-proof and QR images can be copied. This raises the effort required for casual cheating but cannot guarantee physical presence.
- Campus totals represent logged scans, not verified weights or disposal events.
- The local image classifier is retained to avoid paid APIs and avoid uploading student photos. Predictions can be wrong.
