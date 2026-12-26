# Bastion of Blasphemies Collectibles

An **unofficial companion module** for the Foundry VTT module [Pathfinder: Bastion of Blasphemies](https://foundryvtt.com/packages/pf2e-bastion-of-blasphemies).

It replaces the **Special Items** tab inside the existing **Campaign Manager** with a full collectibles ledger and table-automation layer. No macros are needed or modified: keep using the existing **Open Campaign Manager** macro or the castle button beside the party in the Actors directory, then open **Special Items**.

This module does not contain Bastion of Blasphemies code, journal prose, artwork, fonts, or packs. It discovers its catalog from the copy of the adventure already installed in your world. It is not affiliated with or endorsed by Paizo Inc. or Foundry Gaming LLC.

## What it replaces

The stock tab only stores four numbers. This module tracks the individual entries, their carriers, and what they unlock:

- **21 soulhearts**: 18 rank-up soulhearts (6 standard, 6 greater, 6 major), 2 pure soulhearts, and 1 angelic soulheart.
- **13 lost artworks**.
- **13 missing gears**.
- **8 vile remnants**.
- **55 entries total**.

## Screenshots

![Collectibles ledger with summary cards, filters, remnant banner, and chapter rows](docs/images/ledger.png)

*The **Ledger** view with sample data: summary cards, category and status filters, remnant tracking, and per-entry state, carrier, and notes.*

![Phantom soulheart board with rank pips and soulheart cells](docs/images/phantoms.png)

*The **Phantoms** view: rank pips, per-phantom rank steps, carried soulheart choices for the next step, and use controls.*

![Ending readiness cards and divine boon tracking](docs/images/endings.png)

*The **Endings** view: readiness checks for each route, the boss toggle, and boon tracking.*

Screenshots use illustrative sample data rendered with the module's UI. Journal-extracted rows, locations, plaques, phantom names, and party names were replaced with synthetic samples; the remaining labels are the module's own UI copy. No adventure text or artwork is included in the repository. They are generated from the module's real template, view builder, CSS, and localization by `tools/screenshots/capture_screenshots.py`; the release workflow regenerates them and commits any changes back to `main`.

## Features

### Ledger

- Entries are grouped by chapter and area, with the Campaign Manager's active chapter highlighted. Future and past chapters remain available.
- Filter by category, state, search text, or the active chapter. Collapse and reopen chapters as needed.
- Every entry tracks **found/carried** separately from **returned/installed/used**. Carriers are chosen from the current party; an entry can also stay unassigned.
- Per-entry GM notes, a journal link to the source page, and a link to the source pile or NPC where available.
- Summary cards show true progress: rank-ups used and bonus HP out of 36, artwork returned out of 13, gears installed out of 13, and remnant progress.

### Soulhearts and phantoms

The **Phantoms** view presents each of the six Maiserene phantoms as a three-step board (standard, greater, major):

- The phantom described in a soulheart's GM note is shown as a **Memory of …** label. It is informational only; it does not restrict which phantom the soulheart can bolster.
- Any found standard soulheart can bolster any Maiserene phantom currently at rank 0, any greater soulheart any phantom at rank 1, and any major soulheart any phantom at rank 2. Standard advances 0→1 (+1 max HP per PC), greater 1→2 (+2), and major 2→3 (+3).
- Using a soulheart is confirmed first; the dialog lets you choose any phantom at the required rank (the remembered phantom is preselected when eligible). On confirmation, the module consumes a tagged physical soulheart from the carrier, advances the chosen phantom, and updates the party's vitality effect.
- The Phantoms board shows which soulheart completed each step and lists carried soulhearts available for a phantom's next step. A phantom can only be advanced one step at a time.
- Changing a phantom's rank syncs that phantom NPC actor's **Physical Manifestation → Support Rank** toggle in the official Bastion module (rank 0 disables it; ranks 1–3 select the matching support rank). Actor-linked phantom tokens then update their derived stats and HP bar automatically; no artwork, ring, or status-icon changes are added. This also syncs on Undo, import, legacy import, reset, and world load.
- **Soulheart Vitality** is a PF2e effect containing a `FlatModifier` for maximum HP (+1, +2, or +3 per rank-up; maximum +36). It is created or updated on every party member and applied to replacement PCs when they join the party.
- Pure soulhearts are separate. A pure soulheart becomes available when its matching 13/13 collection (artwork or gears) is completed. It can be used for **Restore Life** (with an optional target note) or kept in the ledger. It never counts toward phantom bonus HP.
- The angelic soulheart can only be used for **Defy Charg** once the angelic soulheart is held, both locations are restored, and Caydserris is marked defeated.

### Artwork and gears

- **Return to Gallery** and **Install Gear** ask which party member completed the return, consume the tagged physical item, and update the ledger.
- Each non-final return grants that collection's **minor boon** to the returning PC. If they already hold it, the boon is routed to the next party member who does not; if everyone holds it, the card says no minor boon was granted.
- Boon holders are listed under **Endings → Divine Boons** and receive a module-managed effect item. Mark a boon spent with its check button; the effect is removed from the sheet.
- Completing all 13 works or all 13 gears:
  - Replaces all outstanding minor boons with that deity's moderate boon for every party member.
  - Applies the moderate boon effect to every party member.
  - Makes the matching pure soulheart available.
  - Awards **80 XP to each party member** (capped at the PF2e XP maximum; leveling remains manual), unless the XP setting is disabled.
  - Posts a milestone chat card.

### Vile remnants

- Vile remnants move through **Not found → Carried → Reliquary / Lost**, or become **Combined**.
- The remnant banner shows how many remnants are carried and reminds the GM of the carrier penalty and the non-cumulative bonus against other curses. It does not auto-apply these to saves because which saves qualify is a GM call.
- **Reliquary storage** follows the Adventure Toolbox rules:
  - The panel **Reliquary** action is available only while Shirail is rescued and her Maiserene Church home is marked restored in the Campaign Manager.
  - Shirail can hide **1 remnant at rank 0, 2 at rank 1, 5 at rank 2, and 8 at rank 3**. The banner shows `Reliquary stored / capacity` and blocks panel storage when full.
  - Storing moves the tagged physical Vile Remnant into the existing **Reliquary** loot actor; taking it back opens a party-carrier prompt, moves the item into that character's inventory, and sets the ledger carrier to them. One-step Undo reverses both state and item moves.
  - If a player manually drags a tagged remnant into or out of the Reliquary loot actor, the ledger follows the physical move automatically (including either add/remove event order). Manual transfers are treated as physical truth and clear any stale Undo; if they exceed capacity or happen while the church is not restored, the banner shows an over-capacity/unavailable warning.
  - Reliquary token visibility, discovery, damage, and repair remain GM-managed; the module never changes the scene token's hidden state.
- **Combine into Whispering Remnant** becomes available only when all eight remnants are held (carried or in the reliquary). It consumes all tagged remnant items, including those inside the Reliquary actor, marks every remnant entry combined, and cannot be undone by splitting; one-step undo is still available immediately.
- After combining, choose who carries the whispering remnant. **Cast into the Soul Vortex** becomes available after Caydserris is marked defeated and completes the remnant route on the ending board.

### Ending readiness

The **Endings** view checks the collectible prerequisites for each route:

1. **Consecrate the Soul Vortex** — informational; it has no collectible requirement.
2. **Sacrifice a Whispering Remnant** — all eight found, combined, Caydserris defeated, cast into the vortex.
3. **The Secret Ending** — artwork 13/13, gears 13/13, Caydserris defeated, then challenge Charg.
4. **Defy Charg** — angelic soulheart held, both locations restored, Caydserris defeated. The angelic soulheart can be spent directly from this card.

Caydserris's defeat is a manual toggle because it is not stored by the stock Campaign Manager. The tracker does not advance the Campaign Manager's areas, weather, or clocktower toggles.

### Pickup tracking and drag-and-drop

With **Track pickups from source piles** enabled (default):

- When a collectible item is moved from its original loot actor or NPC to another actor, the module correlates the removal and creation (in either order), marks the entry found, assigns the receiving party member, and tags the item with a `bob-collectibles.collectibleId` flag.
- Removing a tagged item without moving it elsewhere clears its carrier. Moving a tagged item to another actor updates the carrier. Items tagged by the module remain identifiable even when several items share the same name.
- Source piles that were emptied while the GM was offline are detected on world load and marked found for review. **Tracker tools → Scan source piles for pickups** reruns this check manually.
- The source-actor mapping is stored per world once discovered, so moving items out of their piles does not break later discovery.
- You can also drag a party character or an item from a character's inventory onto a ledger row to mark it found, assign the carrier, and tag the item. Carried soulheart rows shown on the Phantoms board also accept character and item drops.
- If an entry was already completed in the ledger before the physical item is picked up, the physical pickup is ignored rather than reopening the entry.

### Safety and tools

The tracker tools menu (top-right) provides:

- **Sync party effects** — re-creates or updates vitality, minor-boon, and moderate-boon effects on party sheets, including replacement PCs.
- **Scan source piles for pickups** — marks unknown entries whose source piles no longer contain their collectible.
- **Export progress** / **Import progress** — JSON backup and restore. Import replaces current ledger progress after confirmation.
- **Reset tracker** — resets ledger, phantom ranks, remnant state, boons, milestones, notes, and history; removes module-managed effects and collectible tags. It does not restore inventory items, delete chat cards, or roll back XP already awarded.

One-step **Undo** appears in the header after ledger actions. It restores the previous state, re-creates physically consumed items on their former actors, rolls back XP awarded by that action, removes or restores effects as needed, and clears tags from items that return to "not found".

### Legacy progress

If the stock Special Items counters are nonzero when the module first initializes, the tracker shows a **legacy totals** banner. **Assign progress** opens a review dialog where you select the matching artwork, gears, remnants, and phantom ranks. Applying replaces the pending totals, syncs party effects, and does not post chat cards or award XP. Dismissing the banner keeps the stock counts only as untouched data.

### Stock counter mirror

Compatible counts are mirrored to the stock Campaign Manager setting so the original tab remains reasonable if this module is disabled:

- Soulhearts: bonus HP, capped at the stock maximum of 21.
- Artworks: returned count.
- Gears: installed count (13 fits within the stock maximum of 14).
- Vile Remnants: number found.

The module's own world setting is always the source of truth.

## Requirements

- Foundry Virtual Tabletop 14 (minimum 14.368, verified 14)
- Pathfinder Second Edition system 8.6.1 or later
- The official `pf2e-bastion-of-blasphemies` module, version 1.0.1 verified, with its journals and actors imported into the world

## Installation

Install with this manifest URL in Foundry's **Add-on Modules → Install Module** screen:

```text
https://github.com/csagataj2/bob-collectibles/releases/latest/download/module.json
```

Enable **Bastion of Blasphemies Collectibles** in your world and reload. Open the Campaign Manager and select **Special Items**. The existing Open Campaign Manager macro continues to work unchanged. Detaching the Campaign Manager into its own window resizes it to fit the active Special Items tab and keeps it within the available screen space.

## Module settings

All settings are world-scoped and enabled by default:

- **Track pickups from source piles** — correlate source-item moves, tag items, and assign carriers.
- **Apply party effects** — create, update, and remove Soulheart Vitality and boon effects on party sheets.
- **Award milestone XP** — award 80 XP to each party member on the 13th artwork and 13th gear.
- **Post chat cards** — post soulheart, return, boon, milestone, and remnant cards.
- **Mirror stock counters** — keep the stock Special Items counters approximately in sync.

The tools menu's **Sync party effects** works regardless of the effect setting. Turning off **Post chat cards** only suppresses chat cards; notifications, history, and state updates still occur.

## Automation notes and limits

- **Physical item removal** happens only for tagged collectible items when you confirm using a soulheart, returning artwork, installing a gear, combining remnants, or using the angelic soulheart for Defy Charg. Untagged items are left in inventories; use drag-and-drop to tag them.
- **Reliquary storage** moves tagged remnants into the existing Reliquary loot actor and back to a chosen party carrier. If no tagged physical remnant can be found, the ledger still updates with a warning (and panel storage creates a tagged remnant from the source template when available). Manual drags into/out of the Reliquary actor sync the ledger automatically, but an untagged remnant cannot be matched to a specific ledger row until it is tagged.
- **Lost state** remains ledger-only: marking a remnant lost does not delete a physical item; recovering it sets the entry to carried with no carrier selected.
- **Bonus HP** is applied through PF2e effect rule elements, so it follows the actor's HP derivation. Removing the effect manually clears the bonus; **Sync party effects** restores it.
- **Boon effects** carry original reminder text and are not rules-enforced. Converting a failed Diplomacy check into a critical success, or deciding when to add Pharasma's +2 status bonus, remains a player/GM action. Mark the boon used in the tracker afterwards.
- **Minor boons cannot be re-opened** from the boon panel after being marked used except through one-step Undo immediately afterwards.
- **XP** is added directly to each party character's `system.details.xp.value` and capped at the actor's XP maximum. Level-up remains manual.
- **Pure and angelic soulhearts** never contribute to phantom ranks or bonus HP.
- **Discovery fallback**: if the installed journal layout cannot be parsed, the stock Special Items tab is left untouched. The module needs the official module's journals imported into the world.
- **Source-actor fallback**: a small number of table entries (such as one gear whose loot actor is linked from another page of the same area) are bound to the single unclaimed non-character actor holding a matching item on first discovery, then stored in the world.

## Development

The module is plain ES modules, Handlebars templates, CSS, and localization. There is no build step.

Run the unit tests with Node 22+:

```text
node --test tests/catalog.test.mjs tests/state.test.mjs
```

In this workspace Node is available inside Foundry's Electron runtime:

```powershell
$env:ELECTRON_RUN_AS_NODE='1'
& 'D:\Program Files\FoundryVTT-WindowsPortable-14.364\App\Foundry Virtual Tabletop.exe' --test tests/catalog.test.mjs tests/state.test.mjs
```

The tests use synthetic fixtures only; no Bastion data is bundled.

### README screenshots

The screenshots in `docs/images/` are generated from the module's actual Handlebars template, `buildView()` output, localization, and CSS using synthetic sample data (plus vendored OFL-licensed Signika and Font Awesome Free assets under `tools/screenshots/vendor/`). Regenerate them with Python + Playwright:

```text
python -m pip install playwright
python -m playwright install chromium
python tools/screenshots/capture_screenshots.py --out docs/images
```

The release workflow runs the generator automatically and commits any changed screenshots to `main` before building the module package.

## License

Original module code and documentation are released under the [MIT License](LICENSE). *Pathfinder*, *Bastion of Blasphemies*, and associated content remain the property of their respective rights holders. No such content is distributed in this repository.
