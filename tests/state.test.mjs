import test from "node:test";
import assert from "node:assert/strict";
import {
  createEmptyState,
  deriveState,
  getNextTier,
  getReliquaryCapacity,
  getSoulheartUse,
  isRankUpRow,
  normalizeState
} from "../scripts/state.mjs";
import {PHANTOM_ACTOR_IDS, PHANTOM_KEYS, RANK_TIERS, TIERS} from "../scripts/constants.mjs";
import {updateSupportRankRules} from "../scripts/effects.mjs";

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
      "soulheart:angelic": {status: "used", usedFor: {type: "defy-charg"}},
      "soulheart:mordimus:standard": {status: "used", usedFor: {type: "phantom", phantomKey: "dast", tier: "standard", hp: 1}},
      "soulheart:dast:greater": {status: "used", usedFor: {type: "phantom", phantomKey: "not-a-phantom", tier: "greater", hp: 99}}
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
  assert.equal(state.items["soulheart:mordimus:standard"].usedFor.phantomKey, "dast");
  assert.equal(state.items["soulheart:dast:greater"].usedFor.phantomKey, "dast");
  assert.equal(state.items["soulheart:dast:greater"].usedFor.hp, 2);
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

test("rank-up soulhearts can target any phantom at the required rank", () => {
  const state = createEmptyState(catalog, {migrated: true});
  const [keyA, keyB, keyC] = PHANTOM_KEYS;
  const standardA = phantomId(keyA, "standard");
  const greaterC = phantomId(keyC, "greater");
  const majorA = phantomId(keyA, "major");

  state.items[greaterC].status = "found";
  state.items[greaterC].carrierId = "actorA";
  let use = getSoulheartUse(catalog, state, greaterC);
  assert.equal(use.ok, false);
  assert.equal(use.reason, "no-eligible-phantom");
  assert.equal(use.requiredRank, 1);
  assert.deepEqual(use.targets, []);
  use = getSoulheartUse(catalog, state, greaterC, keyB);
  assert.equal(use.ok, false);
  assert.equal(use.reason, "wrong-tier");
  assert.equal(use.currentRank, 0);

  state.items[standardA].status = "found";
  state.items[standardA].carrierId = "actorA";
  use = getSoulheartUse(catalog, state, standardA);
  assert.equal(use.ok, true);
  assert.equal(use.type, "phantom");
  assert.equal(use.hp, 1);
  assert.equal(use.requiredRank, 0);
  assert.equal(use.targets.length, PHANTOM_KEYS.length);
  use = getSoulheartUse(catalog, state, standardA, keyB);
  assert.equal(use.ok, true);
  assert.equal(use.targetKey, keyB);
  assert.equal(use.currentRank, 0);
  assert.equal(use.nextRank, 1);
  use = getSoulheartUse(catalog, state, standardA, "missing");
  assert.equal(use.ok, false);
  assert.equal(use.reason, "invalid-target");

  // Memory names keyA, but the soulheart is spent on keyB.
  state.items[standardA].status = "used";
  state.items[standardA].usedFor = {type: "phantom", phantomKey: keyB, tier: "standard", hp: 1};
  let derived = deriveState(catalog, state);
  assert.equal(derived.phantoms[keyA].rank, 0);
  assert.equal(derived.phantoms[keyB].rank, 1);
  assert.equal(derived.phantoms[keyB].hpBonus, 1);
  assert.equal(derived.phantoms[keyB].usedByTier.standard, standardA);
  assert.equal(derived.rankUp.hpBonus, 1);

  // Greater soulheart with keyC's memory can now bolster keyB at rank 1.
  use = getSoulheartUse(catalog, state, greaterC);
  assert.equal(use.ok, true);
  assert.deepEqual(use.targets, [keyB]);
  assert.equal(getSoulheartUse(catalog, state, greaterC, keyA).ok, false);
  assert.equal(getSoulheartUse(catalog, state, greaterC, keyB).ok, true);
  state.items[greaterC].status = "used";
  state.items[greaterC].usedFor = {type: "phantom", phantomKey: keyB, tier: "greater", hp: 2};

  // Major soulheart with keyA's memory can bolster keyB at rank 2.
  state.items[majorA].status = "found";
  state.items[majorA].carrierId = "actorA";
  use = getSoulheartUse(catalog, state, majorA);
  assert.equal(use.ok, true);
  assert.equal(use.requiredRank, 2);
  assert.deepEqual(use.targets, [keyB]);
  assert.equal(getSoulheartUse(catalog, state, majorA, keyC).ok, false);
  assert.equal(getSoulheartUse(catalog, state, majorA, keyB).ok, true);
  state.items[majorA].status = "used";
  state.items[majorA].usedFor = {type: "phantom", phantomKey: keyB, tier: "major", hp: 3};
  derived = deriveState(catalog, state);
  assert.equal(derived.phantoms[keyA].rank, 0);
  assert.equal(derived.phantoms[keyB].rank, 3);
  assert.equal(derived.phantoms[keyB].hpBonus, 6);
  assert.equal(derived.phantoms[keyB].nextTier, null);
  assert.equal(derived.rankUp.used, 3);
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
  assert.equal(isRankUpRow(makeRow("soulheart", "soulheart:no-memory", {tier: "major", phantomKey: null})), true);
  assert.equal(isRankUpRow(catalog.byId["soulheart:pure-art"]), false);
  assert.equal(getReliquaryCapacity(0), 1);
  assert.equal(getReliquaryCapacity(1), 2);
  assert.equal(getReliquaryCapacity(2), 5);
  assert.equal(getReliquaryCapacity(3), 8);
  assert.equal(getReliquaryCapacity(99), 8);
  assert.equal(getReliquaryCapacity(-1), 1);
});

test("support-rank rule sync maps tracker ranks to phantom actor toggles", () => {
  assert.deepEqual(Object.keys(PHANTOM_ACTOR_IDS), [...PHANTOM_KEYS]);
  const base = [
    {key: "ActorTraits", remove: ["incorporeal"]},
    {key: "RollOption", option: "support-rank", value: false, selection: "1", toggleable: true, label: "Support Rank"}
  ];
  let update = updateSupportRankRules(base, 0);
  assert.equal(update.changed, false);
  for (const rank of [1, 2, 3]) {
    update = updateSupportRankRules(base, rank);
    assert.equal(update.changed, true);
    assert.equal(update.rules[0], base[0]);
    assert.equal(update.rules[1].value, true);
    assert.equal(update.rules[1].selection, String(rank));
    assert.equal(update.rules[1].toggleable, true);
    const repeat = updateSupportRankRules(update.rules, rank);
    assert.equal(repeat.changed, false);
  }
  const disabled = updateSupportRankRules(update.rules, 0);
  assert.equal(disabled.changed, true);
  assert.equal(disabled.rules[1].value, false);
  assert.equal(disabled.rules[1].selection, "1");
});

test("reliquary capacity follows Shirail's rank", () => {
  const state = createEmptyState(catalog, {migrated: true});
  assert.equal(deriveState(catalog, state).remnant.capacity, 1);
  for (const tier of RANK_TIERS) {
    const id = phantomId("animender", tier);
    state.items[id].status = "used";
    state.items[id].usedFor = {type: "phantom", phantomKey: "animender", tier, hp: TIERS[tier].hp};
    const expected = {standard: 2, greater: 5, major: 8}[tier];
    assert.equal(deriveState(catalog, state).remnant.capacity, expected);
  }
});
