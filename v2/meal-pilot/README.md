# Native meal module — synthetic pilot (not deployed)

This standalone module is designed to be integrated into the existing Hoje
route after native meal persistence and reconciliation are implemented. It
does not change existing nutrition imports or any production route.

- Photograph/select an image for local preview or continue without a photo;
  no photo upload, network analysis, EXIF extraction, or durable image storage.
- The five starter reference foods use TACO (NEPA/UNICAMP, 4th ed., table 1);
  estimates scale by the user-supplied edible grams and are editable. Users
  can enter a food and all nutrition fields manually. Portion, oil, and sauce
  uncertainty are explicitly recorded.
- A photo is NOT recognized automatically. The pilot must not be represented
  as photo-based automated food recognition. Local inference with pinned
  self-hosted model assets would need separate assessment on iOS and
  validation on mixed meals. A remote model requires express authorization.
- The harness uses only memory and a generated synthetic PNG; it has no
  access to the Health user or Supabase. The caller must implement owner-only
  persistence, stable operation identity, source-day reconciliation, and
  cleanup before release. Imported daily totals must never be added to a
  native meal total without explicit reconciliation.

Tests:
`node v2/meal-pilot/meal-model.test.mjs`
`npx playwright install chromium && node v2/meal-pilot/meal-ui.test.mjs`
