# Changelog

## 1.2.2 - 2026-12-31

- Allowed the Campaign Manager window to resize itself normally when viewing tabs other than **Collectibles**.

## 1.2.1 - 2026-12-26

- Fixed the Campaign Manager opening at half height when reopened from the **Open Campaign Manager** macro while **Special Items** was the last active tab. The height is now re-applied after Foundry's saved window position and companion panel sizing finish.
- Kept Research, Special Items, and base tabs sized correctly when switching or reopening the Campaign Manager.

## 1.2.0 - 2026-12-26

- Synced phantom ranks to the official Bastion phantom NPC actors' **Physical Manifestation → Support Rank** toggle:
  - Rank 0 disables the toggleable `support-rank` roll option; ranks 1–3 enable it with the matching selection.
  - Linked phantom tokens update their derived physical manifestation stats automatically (traits, immunities, speeds, AC, Athletics, Strength, and +20 max HP).
  - Runs on soulheart use, Undo, JSON import, legacy import, tracker reset, and world load.
- Added unit coverage for the support-rank rule update helper.

## 1.1.1 - 2026-12-26

- Added a self-contained Playwright screenshot generator (`tools/screenshots/capture_screenshots.py`) that renders README screenshots from the real module template, view builder, CSS, and localization using synthetic sample data.
- Integrated README screenshot regeneration into the release workflow; changed screenshots are committed back to `main`.
- Refreshed all README screenshots for this release, including the new reliquary status/capacity banner.

## 1.1.0 - 2026-12-26

- Added rules-aware Reliquary automation for Vile Remnants:
  - Storage requires Shirail rescued and the Maiserene Church home restored in the Campaign Manager.
  - Storage capacity follows Shirail's rank: 1 at rank 0, 2 at rank 1, 5 at rank 2, and 8 at rank 3.
  - Storing moves the tagged Vile Remnant item into the existing Reliquary loot actor; Take back prompts for a party carrier and moves the item to that character.
  - One-step Undo reverses both ledger state and physical item moves.
- Added automatic ledger sync for manual player drag/drop into or out of the Reliquary loot actor, in either add/remove event order, including delete-only timeout handling and over-capacity/unavailable warnings.
- Added a Reliquary status/capacity line to the remnant banner and blocked-storage hints on carried remnant rows.

## 1.0.2 - 2026-12-24

- Rank-up soulhearts now follow the Soulheart rules: any standard, greater, or major soulheart can bolster any Maiserene phantom currently at rank 0, 1, or 2. The phantom named in a soulheart's memory is informational only.
- Added target-phantom selection to the Use Soulheart dialog and a blocked hint when no phantom is at the required rank.
- Reworked the Phantoms board into per-phantom rank steps showing which soulheart completed each step and listing carried soulhearts available for the next step.
- Preserved existing saved progress and legacy-import assignments.

## 1.0.1 - 2026-12-24

- Kept the Collectibles panel at the correct height when the Campaign Manager is detached into its own window.
- Resized detached windows with the active tab, kept them within the screen's available space, and restored the correct size after re-attaching.
- Kept the tall panel layout stable when switching between Special Items and the companion Research panel.
- Fixed Collectibles controls, filters, search, chapter toggles, and tracker tools when used inside a detached window.

## 1.0.0 - 2026-12-24

Initial release.

- Replaces the Campaign Manager's **Special Items** tab in place. No macros are added or modified.
- Discovers the collectible locations, tiers, phantom memories, source actors, and pure-soulheart unlocks from the installed Bastion of Blasphemies journals at runtime. No adventure prose, art, packs, or fonts are bundled.
- Tracks all 55 collectibles as individual entries with carrier, status, and per-entry GM notes:
  - 21 soulhearts: 18 rank-up (6 standard, 6 greater, 6 major), 2 pure, 1 angelic.
  - 13 lost artworks.
  - 13 missing gears (corrected from the stock tab's 14).
  - 8 vile remnants.
- Adds a phantom board with 6×3 tier cells, strict tier/rank validation, computed bonus HP up to +36 per PC, and automatic PF2e `FlatModifier` vitality effects on party sheets.
- Adds an ending-readiness board for the Consecrate ritual, whispering-remnant sacrifice, the Secret Ending, and Defy Charg, with a manual "Caydserris defeated" toggle.
- Automates Shelyn and Pharasma boons: minor boons are tracked per PC, auto-routed to an eligible PC, applied as module-managed effects, and marked used from the tracker. The 13th return replaces all minors with the moderate boon and applies it to the party.
- Automates the 13th artwork / 13th gear milestones: pure soulheart unlock, moderate boon, chat card, and optional 80 XP award to every party member.
- Automates vile remnants: carried/stored/lost tracking, carry warnings, one-way combination into a whispering remnant after all eight are held, carrier assignment, and casting into the soul vortex after Caydserris is defeated.
- Tracks pickups from original source piles and NPCs, tags the moved item, assigns its carrier, follows transfers between actors, and clears the carrier when a tagged item is deleted. If the destination is ambiguous, the entry is still marked found for GM review.
- Supports dropping party actors or owned inventory items onto ledger rows to mark found, assign carriers, and tag items.
- Adds party-sheet sync for replacement PCs when they join the party, and removes stale effects when progress is undone or reset.
- Adds one-step undo (including restoring physically removed items and rolling back auto-awarded XP), JSON export/import, source-pile scan, effect sync, and a full reset.
- Adds guided legacy progress review for worlds that already recorded nonzero stock Special Items counters.
- Mirrors compatible counts back to the stock Special Items fields so they remain meaningful if the module is disabled.
- Adds five world automation toggles: pickup tracking, party effects, milestone XP, chat cards, and stock-counter mirroring.
