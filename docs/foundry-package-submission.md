# Foundry Package Directory Submission

This checklist is for the repository owner when submitting the module to the Foundry VTT package directory. A package listing is reviewed by Foundry staff and is separate from publishing a GitHub release.

## Preliminary values

- **Package Name / ID:** `bob-collectibles`
- **Title:** Bastion of Blasphemies Collectibles
- **Author:** csagataj2
- **Repository URL:** https://github.com/csagataj2/bob-collectibles
- **Latest Manifest URL:** https://github.com/csagataj2/bob-collectibles/releases/latest/download/module.json
- **Version:** `1.1.0` (tag `v1.1.0`)
- **License:** MIT (original module code only)
- **Foundry compatibility:** minimum `14.368`, verified `14`, maximum `14`
- **Required system:** `pf2e`, minimum `8.6.1`
- **Required module:** `pf2e-bastion-of-blasphemies`, version `1.0.1`

Suggested short description:

> Unofficial companion module for Bastion of Blasphemies. Replaces the Campaign Manager's Special Items tab with an item-by-item ledger, phantom soulheart board, ending-readiness dashboard, boon tracking, and table automation discovered from the installed Bastion journals.

## Submission notes

- The module is a compatibility add-on for owners of the official Bastion of Blasphemies module. It requires that module and does not bundle its code, journals, artwork, fonts, packs, or adventure data.
- It reads the installed Bastion journals and actors at runtime. The public repository contains no Bastion data; only synthetic test fixtures are included.
- The title identifies it as an unofficial companion and does not claim endorsement by Paizo Inc. or Foundry Gaming LLC.
- No macros are added, edited, or required. The module replaces the rendered Special Items tab of the existing Campaign Manager.
- If Foundry review asks for clarification on journal-derived names shown at runtime, explain that every title, location, plaque, item name, phantom association, and source-pile mapping is discovered from the installed world and stored only in that world's settings.

## Steps

1. Create the public GitHub repository `csagataj2/bob-collectibles` and push the `main` branch.
2. Create and push tag `v1.1.0`. The release workflow runs unit tests and publishes `bob-collectibles.zip` plus the release `module.json`.
3. Add the Foundry account's **Package Release Token** as the `FOUNDRY_RELEASE_TOKEN` secret in the repository (Settings → Secrets and variables → Actions). The token cannot be read or copied from another repository's secret store.
4. Submit the package via https://foundryvtt.com/packages/submit using the manifest URL above, or re-run the release workflow after the secret is set.
5. Future version tags (`v*`) will test, build, publish the GitHub release, and notify the Foundry package API when the secret is present.
