import test from "node:test";
import assert from "node:assert/strict";
import {
  createEmptyState,
  deriveState,
  getNextTier,
  getSoulheartUse,
  isRankUpRow,
  normalizeState
} from "../scripts/state.mjs";
import {PHANTOM_KEYS, RANK_TIERS, TIERS} from "../scripts/constants.mjs";

function makeRow(category, id, extra = {}) {
  return {
    id,
    category,
    order: 0,
    areaCode: id,
    areaName: "",
    areaLabel: id,
    chapterNumber: 1,
    chapterLabel: "1. Test",
    pageId: id,
    pageUuid: `JournalEntry.j.JournalEntryPage.${id}`,
    pageName: id,
    journalId: "j",
    tier: null,
    phantomKey: null,
    unlock: null,
    artworkType: "",
    plaque: "",
    itemName: id,
    ...extra
  };
}

function buildCatalog() {
  const items = [];
  let order = 0;
  for (const phantomKey of PHANTOM_KEYS) {
    for (const tier of RANK_TIERS) {
      const id = `soulheart:${phantomKey}:${tier}`;
      items.push(makeRow("soulheart", id, {order: order++, tier, phantomKey, itemName: `Soulheart (${tier})`}));
    }
  }
  items.push(makeRow("soulheart", "soulheart:pure-art", {order: order++, tier: "pure", unlock: "artwork", itemName: "Soulheart (Pure)"}));
  items.push(makeRow("soulheart", "soulheart:pure-gear", {order: order++, tier: "pure", unlock: "gear", itemName: "Soulheart (Pure)"}));
  items.push(makeRow("soulheart", "soulheart:angelic", {order: order++, tier: "angelic", itemName: "Soulheart (Angelic)"}));
  for (let index = 1; index <= 13; index += 1) {
    items.push(makeRow("artwork", `artwork:${index}`, {order: order++, itemName: `Artwork ${index}`}));
    items.push(makeRow("gear", `gear:${index}`, {order: order++, itemName: `Gear ${index}`}));
  }
  for (let index = 1; index <= 8; index += 1) {
    items.push(makeRow("remnant", `remnant:${index}`, {order: order++, itemName: `Remnant ${index}`}));
  }
  return {
    items,
    byId: Object.fromEntries(items.map((item) => [item.id, item])),
    phantoms: PHANTOM_KEYS.map((key) => ({key, name: `Phantom ${key}`, firstName: key})),
    ok: true
  };
}

const catalog = buildCatalog();
const phantomId = (key, tier) => `soulheart:${key}:${tier}`;

test("empty state starts with every item unknown and no progress", () => {
  const state = createEmptyState(catalog);
  assert.equal(Object.keys(state.items).length, 55);
  assert.deepEqual(Object.values(state.items).map((item) => item.status).filter((status) => status !== "unknown"), []);
  const derived = deriveState(catalog, state);
  assert.equal(derived.rankUp.total, 18);
  assert.equal(derived.rankUp.maxHp, 36);
  assert.equal(derived.rankUp.hpBonus, 0);
  assert.equal(derived.artwork.total, 13);
  assert.equal(derived.gear.total, 13);
  assert.equal(derived.remnant.total, 8);
  assert.equal(derived.ending.secretEndingReady, false);
  assert.equal(derived.ending.defyChargReady, false);
  assert.equal(derived.ending.remnantPathReady, false);
});

test("normalization drops invalid statuses, keeps null timestamps, and clears minors on moderate boons", () => {
  const raw = {
    version: 1,
    migrated: true,
    items: {
      "artwork:1": {status: "returned", returnedBy: "actorA", updatedAt: null},
      "gear:1": {status: "not-a-status"},
      "remnant:1": {status: "hidden", carrierId: "actorA"},
      "soulheart:angelic": {status: "used", usedFor: {type: "defy-charg"}}
    },
    remnants: {combined: true, combinedAt: null, sacrificed: true},
    boons: {
      shelyn: {minor: ["actorA"], moderate: true, moderateApplied: ["actorA", "actorA"]},
      pharasma: {minor: "nope", moderate: false}
    },
    legacy: {soulhearts: 2, artworks: 0, gears: 0, remnants: 0},
    history: [{at: 1, text: "event"}, null, "bad"],
    undo: {label: "x", state: {version: 1}}
  };
  const state = normalizeState(catalog, raw);
  assert.equal(state.items["artwork:1"].status, "returned");
  assert.equal(state.items["artwork:1"].updatedAt, null);
  assert.equal(state.items["gear:1"].status, "unknown");
  assert.equal(state.items["remnant:1"].carrierId, null);
  assert.equal(state.items["soulheart:angelic"].usedFor.type, "defy-charg");
  assert.equal(state.remnants.combined, true);
  assert.equal(state.remnants.combinedAt, null);
  assert.equal(state.remnants.sacrificed, true);
  assert.deepEqual(state.boons.shelyn.minor, []);
  assert.deepEqual(state.boons.shelyn.moderateApplied, ["actorA"]);
  assert.deepEqual(state.boons.pharasma.minor, []);
  assert.deepEqual(state.legacy, {soulhearts: 2, artworks: 0, gears: 0, remnants: 0});
  assert.equal(state.history.length, 1);
  assert.equal(state.undo.label, "x");
});

test("soulheart use enforces phantom rank and soulheart tier order", () => {
  const state = createEmptyState(catalog, {migrated: true});
  const key = PHANTOM_KEYS[0];
  const standardId = phantomId(key, "standard");
  const greaterId = phantomId(key, "greater");
  const majorId = phantomId(key, "major");
  assert.equal(getSoulheartUse(catalog, state, standardId).ok, false);

  for (const id of [standardId, greaterId, majorId]) {
    state.items[id].status = "found";
    state.items[id].carrierId = "actorA";
  }
  let use = getSoulheartUse(catalog, state, standardId);
  assert.equal(use.ok, true);
  assert.equal(use.type, "phantom");
  assert.equal(use.hp, 1);
  use = getSoulheartUse(catalog, state, greaterId);
  assert.equal(use.ok, false);
  assert.equal(use.reason, "wrong-tier");
  assert.equal(use.expectedTier, "standard");

  state.items[standardId].status = "used";
  state.items[standardId].usedFor = {type: "phantom", phantomKey: key, tier: "standard", hp: 1};
  use = getSoulheartUse(catalog, state, greaterId);
  assert.equal(use.ok, true);
  assert.equal(use.currentRank, 1);
  assert.equal(use.nextRank, 2);
  use = getSoulheartUse(catalog, state, majorId);
  assert.equal(use.ok, false);
  assert.equal(use.expectedTier, "greater");
});

test("phantom ranks and bonus HP derive from used rank-up soulhearts", () => {
  const state = createEmptyState(catalog, {migrated: true});
  const key = PHANTOM_KEYS[0];
  for (const tier of RANK_TIERS) {
    const id = phantomId(key, tier);
    state.items[id].status = "used";
    state.items[id].usedFor = {type: "phantom", phantomKey: key, tier, hp: TIERS[tier].hp};
  }
  const derived = deriveState(catalog, state);
  assert.equal(derived.phantoms[key].rank, 3);
  assert.equal(derived.phantoms[key].hpBonus, 6);
  assert.equal(derived.phantoms[key].nextTier, null);
  assert.equal(derived.rankUp.used, 3);
  assert.equal(derived.rankUp.hpBonus, 6);
  assert.equal(derived.rankUp.maxHp, 36);
  assert.equal(derived.rankUp.remaining, 15);

  state.items[phantomId(key, "major")].status = "found";
  const partial = deriveState(catalog, state);
  assert.equal(partial.phantoms[key].rank, 2);
  assert.equal(partial.phantoms[key].nextTier, "major");
  assert.equal(partial.rankUp.hpBonus, 3);
});

test("pure soulhearts unlock from their matching 13/13 milestone and stay separate", () => {
  const state = createEmptyState(catalog, {migrated: true});
  let derived = deriveState(catalog, state);
  assert.equal(derived.pure.unlocked, 0);
  assert.equal(derived.pure.locked, 2);

  for (let index = 1; index <= 12; index += 1) state.items[`artwork:${index}`].status = "returned";
  derived = deriveState(catalog, state);
  assert.equal(derived.pure.unlocked, 0);
  assert.equal(derived.artwork.remaining, 1);
  assert.equal(derived.ending.secretEndingReady, false);

  state.items["artwork:13"].status = "returned";
  derived = deriveState(catalog, state);
  assert.equal(derived.artwork.complete, true);
  assert.equal(derived.pure.unlocked, 1);
  assert.equal(derived.pure.available, 1);
  assert.equal(derived.pure.locked, 1);
  assert.equal(derived.ending.galleryRestored, true);
  assert.equal(derived.ending.secretEndingReady, false);

  state.items["soulheart:pure-art"].status = "found";
  const use = getSoulheartUse(catalog, state, "soulheart:pure-art");
  assert.equal(use.ok, true);
  assert.equal(use.type, "restore-life");
});

test("remnant combine and sacrifice rules depend on all eight held and boss state", () => {
  const state = createEmptyState(catalog, {migrated: true});
  for (let index = 1; index <= 7; index += 1) state.items[`remnant:${index}`].status = "found";
  let derived = deriveState(catalog, state);
  assert.equal(derived.remnant.foundCount, 7);
  assert.equal(derived.remnant.canCombine, false);

  state.items["remnant:8"].status = "stored";
  derived = deriveState(catalog, state);
  assert.equal(derived.remnant.foundCount, 8);
  assert.equal(derived.remnant.canCombine, true);
  assert.equal(derived.remnant.canSacrifice, false);

  state.items["remnant:8"].status = "hidden";
  assert.equal(deriveState(catalog, state).remnant.canCombine, false);
  state.items["remnant:8"].status = "found";
  state.remnants.combined = true;
  for (let index = 1; index <= 8; index += 1) state.items[`remnant:${index}`].status = "combined";
  derived = deriveState(catalog, state);
  assert.equal(derived.remnant.combined, true);
  assert.equal(derived.remnant.canCombine, false);
  assert.equal(derived.remnant.canSacrifice, false);
  state.ending.caydserrisDefeated = true;
  derived = deriveState(catalog, state);
  assert.equal(derived.remnant.canSacrifice, true);
  assert.equal(derived.remnant.ready, true);
  state.remnants.sacrificed = true;
  derived = deriveState(catalog, state);
  assert.equal(derived.remnant.complete, true);
  assert.equal(derived.remnant.canSacrifice, false);
});

test("ending readiness combines gallery, clocktower, angelic and boss state", () => {
  const state = createEmptyState(catalog, {migrated: true});
  for (let index = 1; index <= 13; index += 1) {
    state.items[`artwork:${index}`].status = "returned";
    state.items[`gear:${index}`].status = "installed";
  }
  state.items["soulheart:angelic"].status = "found";
  state.items["soulheart:angelic"].carrierId = "actorA";
  let derived = deriveState(catalog, state);
  assert.equal(derived.ending.galleryRestored, true);
  assert.equal(derived.ending.clocktowerRestored, true);
  assert.equal(derived.ending.secretEndingReady, false);
  assert.equal(derived.ending.defyChargReady, false);
  assert.equal(getSoulheartUse(catalog, state, "soulheart:angelic").ok, false);

  state.ending.caydserrisDefeated = true;
  derived = deriveState(catalog, state);
  assert.equal(derived.ending.secretEndingReady, true);
  assert.equal(derived.ending.defyChargReady, true);
  assert.equal(getSoulheartUse(catalog, state, "soulheart:angelic").ok, true);

  state.items["soulheart:angelic"].status = "used";
  derived = deriveState(catalog, state);
  assert.equal(derived.ending.defyChargReady, false);
  assert.equal(derived.ending.defyChargUsed, true);
  assert.equal(derived.ending.secretEndingReady, true);
});

test("small helpers report rank-up rows and next tiers", () => {
  assert.equal(getNextTier(0), "standard");
  assert.equal(getNextTier(2), "major");
  assert.equal(getNextTier(3), null);
  assert.equal(isRankUpRow(catalog.byId[phantomId(PHANTOM_KEYS[0], "standard")]), true);
  assert.equal(isRankUpRow(catalog.byId["soulheart:pure-art"]), false);
});
