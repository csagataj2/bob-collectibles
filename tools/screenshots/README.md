# README screenshot generator

`capture_screenshots.py` renders the README screenshots from the module's real Handlebars template, `buildView()` output, localization, and CSS using synthetic sample data. It does not require a live Foundry world.

## Usage

```text
python -m pip install playwright
python -m playwright install chromium
python tools/screenshots/capture_screenshots.py --out docs/images
```

Outputs:

- `docs/images/ledger.png`
- `docs/images/phantoms.png`
- `docs/images/endings.png`

The release workflow runs this generator automatically and commits any changed screenshots to `main`.

## Files

- `harness.html` / `harness.css` / `harness.js` — local browser harness and Campaign Manager window styling.
- `demo-data.mjs` — synthetic catalog, party, campaign, and demo tracker states. No Bastion journal text, locations, names, or artwork are bundled.
- `vendor/` — vendored browser dependencies needed for offline/CI rendering:
  - Handlebars 4.7.8 (MIT) — `vendor/handlebars/`
  - Font Awesome Free 6.5.2 (icons CC BY 4.0, fonts SIL OFL 1.1, code MIT) — `vendor/fontawesome/`
  - Signika font (SIL OFL 1.1) — `vendor/fonts/`
