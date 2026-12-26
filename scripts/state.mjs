import {
  BOON_KEYS,
  CATEGORIES,
  ITEM_STATUSES,
  PHANTOM_KEYS,
  RANK_TIERS,
  RELIQUARY_CAPACITY,
  TIERS
} from "./constants.mjs";

export const STATE_VERSION = 1;

/** Create the default state for one collectible row. */
export function defaultItemState() {
  return {
    status: "unknown",
    carrierId: null,
    note: "",
    usedFor: null,
    returnedBy: null,
    updatedAt: null,
    updatedBy: null
  };
}

function defaultBoonState() {
  return {minor: [], moderate: false, moderateApplied: []};
}

/** Create a fresh tracker state for a discovered catalog. */
export function createEmptyState(catalog, {migrated = false, legacy = null} = {}) {
  const state = {
    version: STATE_VERSION,
    migrated,
    items: {},
    remnants: {
      combined: false,
      combinedAt: null,
      combinedBy: null,
      sacrificed: false,
      sacrificedAt: null,
      sacrificedBy: null,
      whisperCarrierId: null
    },
    boons: {
      shelyn: defaultBoonState(),
      pharasma: defaultBoonState()
    },
    ending: {caydserrisDefeated: false},
    milestones: {
      artwork13: {xpAwarded: false},
      gear13: {xpAwarded: false}
    },
    legacy,
    history: [],
    undo: null
  };
  for (const row of catalog?.items ?? []) state.items[row.id] = defaultItemState();
  return state;
}

function uniqueStringArray(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((entry) => typeof entry === "string" && entry.length > 0))];
}

function normalizeUsedFor(row, value) {
  if (!value || typeof value !== "object") return null;
  if (row.category === "soulheart") {
    if (RANK_TIERS.includes(row.tier) && (!value.type || value.type === "phantom")) {
      const targetKey = PHANTOM_KEYS.includes(value.phantomKey)
        ? value.phantomKey
        : PHANTOM_KEYS.includes(row.phantomKey)
          ? row.phantomKey
          : null;
      if (!targetKey) return null;
      return {
        type: "phantom",
        phantomKey: targetKey,
        tier: row.tier,
        hp: TIERS[row.tier]?.hp ?? 0
      };
    }
    if (row.tier === "pure" && value.type === "restore-life") {
      return {
        type: "restore-life",
        target: typeof value.target === "string" ? value.target.slice(0, 200) : ""
      };
    }
    if (row.tier === "angelic" && value.type === "defy-charg") return {type: "defy-charg"};
    return null;
  }
  if (row.category === "remnant" && value.type === "combined") return {type: "combined"};
  return null;
}

/** Normalize one item state against its catalog row. */
export function normalizeItemState(row, raw) {
  const allowed = ITEM_STATUSES[row.category] ?? ["unknown"];
  const source = raw && typeof raw === "object" ? raw : {};
  let status = allowed.includes(source.status) ? source.status : "unknown";
  const normalized = defaultItemState();
  normalized.status = status;
  normalized.carrierId = typeof source.carrierId === "string" && source.carrierId ? source.carrierId : null;
  normalized.note = typeof source.note === "string" ? source.note.slice(0, 2000) : "";
  normalized.usedFor = normalizeUsedFor(row, source.usedFor);
  normalized.returnedBy = typeof source.returnedBy === "string" && source.returnedBy ? source.returnedBy : null;
  normalized.updatedAt = source.updatedAt != null && Number.isFinite(Number(source.updatedAt)) ? Number(source.updatedAt) : null;
  normalized.updatedBy = typeof source.updatedBy === "string" ? source.updatedBy : null;

  if (status === "unknown") {
    normalized.usedFor = null;
    normalized.returnedBy = null;
    normalized.carrierId = null;
  }
  if (status === "found") {
    normalized.usedFor = null;
    normalized.returnedBy = null;
  }
  if (status === "used" || status === "returned" || status === "installed") {
    normalized.carrierId = null;
    if (status === "used" && !normalized.usedFor) normalized.usedFor = normalizeUsedFor(row, {});
  }
  if (status === "stored" || status === "hidden") {
    normalized.carrierId = null;
    normalized.usedFor = null;
    normalized.returnedBy = null;
  }
  if (status === "combined") {
    normalized.carrierId = null;
    normalized.returnedBy = null;
    normalized.usedFor = {type: "combined"};
  }
  if (row.category !== "soulheart") normalized.usedFor = status === "combined" ? {type: "combined"} : null;
  if (row.category !== "artwork" && row.category !== "gear") normalized.returnedBy = null;
  return normalized;
}

function normalizeHistoryEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  return {
    at: Number.isFinite(Number(entry.at)) ? Number(entry.at) : 0,
    by: typeof entry.by === "string" ? entry.by : "",
    text: typeof entry.text === "string" ? entry.text.slice(0, 500) : "",
    kind: typeof entry.kind === "string" ? entry.kind : ""
  };
}

/** Normalize arbitrary persisted data against the current catalog. */
export function normalizeState(catalog, rawState) {
  const source = rawState && typeof rawState === "object" ? rawState : {};
  const state = createEmptyState(catalog, {
    migrated: Boolean(source.migrated),
    legacy: null
  });

  for (const row of catalog?.items ?? []) {
    state.items[row.id] = normalizeItemState(row, source.items?.[row.id]);
  }

  const remnants = source.remnants && typeof source.remnants === "object" ? source.remnants : {};
  state.remnants = {
    combined: Boolean(remnants.combined),
    combinedAt: remnants.combinedAt != null && Number.isFinite(Number(remnants.combinedAt)) ? Number(remnants.combinedAt) : null,
    combinedBy: typeof remnants.combinedBy === "string" ? remnants.combinedBy : null,
    sacrificed: Boolean(remnants.sacrificed),
    sacrificedAt: remnants.sacrificedAt != null && Number.isFinite(Number(remnants.sacrificedAt)) ? Number(remnants.sacrificedAt) : null,
    sacrificedBy: typeof remnants.sacrificedBy === "string" ? remnants.sacrificedBy : null,
    whisperCarrierId: typeof remnants.whisperCarrierId === "string" && remnants.whisperCarrierId
      ? remnants.whisperCarrierId
      : null
  };
  if (!state.remnants.combined) {
    state.remnants.sacrificed = false;
    state.remnants.whisperCarrierId = null;
  }
  if (state.remnants.sacrificed) state.remnants.whisperCarrierId = null;

  for (const key of BOON_KEYS) {
    const rawBoon = source.boons?.[key] && typeof source.boons[key] === "object" ? source.boons[key] : {};
    state.boons[key] = {
      minor: uniqueStringArray(rawBoon.minor),
      moderate: Boolean(rawBoon.moderate),
      moderateApplied: uniqueStringArray(rawBoon.moderateApplied)
    };
    if (state.boons[key].moderate) state.boons[key].minor = [];
  }

  state.ending.caydserrisDefeated = Boolean(source.ending?.caydserrisDefeated);
  state.milestones = {
    artwork13: {xpAwarded: Boolean(source.milestones?.artwork13?.xpAwarded)},
    gear13: {xpAwarded: Boolean(source.milestones?.gear13?.xpAwarded)}
  };

  const legacySource = source.legacy && typeof source.legacy === "object" ? source.legacy : null;
  if (legacySource) {
    const legacy = {
      soulhearts: clampCount(legacySource.soulhearts, 0, 999),
      artworks: clampCount(legacySource.artworks, 0, 999),
      gears: clampCount(legacySource.gears, 0, 999),
      remnants: clampCount(legacySource.remnants, 0, 999)
    };
    state.legacy = Object.values(legacy).some((value) => value > 0) ? legacy : null;
  }

  state.history = (Array.isArray(source.history) ? source.history : [])
    .map(normalizeHistoryEntry)
    .filter(Boolean)
    .slice(-30);
  state.undo = source.undo && typeof source.undo === "object" ? foundryClone(source.undo) : null;
  return state;
}

function foundryClone(value) {
  if (globalThis.foundry?.utils?.deepClone) return globalThis.foundry.utils.deepClone(value);
  return JSON.parse(JSON.stringify(value));
}

function clampCount(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

export function getNextTier(rank) {
  return RANK_TIERS[rank] ?? null;
}

export function getTierInfo(tier) {
  return TIERS[tier] ?? null;
}

export function isRankUpRow(row) {
  return row?.category === "soulheart" && RANK_TIERS.includes(row.tier);
}

/** Maximum number of vile remnants Shirail can hide in the reliquary at her rank. */
export function getReliquaryCapacity(rank) {
  const numeric = Number(rank);
  const index = Number.isFinite(numeric) ? Math.max(0, Math.min(RELIQUARY_CAPACITY.length - 1, Math.trunc(numeric))) : 0;
  return RELIQUARY_CAPACITY[index];
}

/**
 * Derive all progress, phantom ranks, milestones and ending readiness from state.
 * @param {object} catalog
 * @param {object} state
 */
export function deriveState(catalog, state) {
  const rows = catalog?.items ?? [];
  const itemState = (row) => state.items?.[row.id] ?? defaultItemState();

  const artwork = {total: 0, unknown: 0, found: 0, returned: 0, remaining: 0, complete: false};
  const gear = {total: 0, unknown: 0, found: 0, installed: 0, remaining: 0, complete: false};
  for (const row of rows) {
    const status = itemState(row).status;
    if (row.category === "artwork") {
      artwork.total += 1;
      artwork.unknown += Number(status === "unknown");
      artwork.found += Number(status === "found");
      artwork.returned += Number(status === "returned");
    } else if (row.category === "gear") {
      gear.total += 1;
      gear.unknown += Number(status === "unknown");
      gear.found += Number(status === "found");
      gear.installed += Number(status === "installed");
    }
  }
  artwork.remaining = Math.max(0, artwork.total - artwork.returned);
  artwork.complete = artwork.total > 0 && artwork.returned >= artwork.total;
  gear.remaining = Math.max(0, gear.total - gear.installed);
  gear.complete = gear.total > 0 && gear.installed >= gear.total;

  const remnant = {
    total: 0,
    unknown: 0,
    found: 0,
    stored: 0,
    hidden: 0,
    combinedCount: 0,
    foundCount: 0,
    carriedCount: 0,
    combined: Boolean(state.remnants?.combined),
    sacrificed: Boolean(state.remnants?.sacrificed),
    whisperCarrierId: state.remnants?.whisperCarrierId ?? null,
    canCombine: false,
    canSacrifice: false
  };
  const remnantRows = rows.filter((row) => row.category === "remnant");
  for (const row of remnantRows) {
    const status = itemState(row).status;
    remnant.total += 1;
    if (status === "unknown") remnant.unknown += 1;
    else remnant.foundCount += 1;
    if (status === "found") {
      remnant.found += 1;
      remnant.carriedCount += 1;
    }
    if (status === "stored") remnant.stored += 1;
    if (status === "hidden") remnant.hidden += 1;
    if (status === "combined") remnant.combinedCount += 1;
  }
  const allRemnantsHeld = remnant.total > 0 && remnantRows.every((row) => ["found", "stored"].includes(itemState(row).status));
  remnant.canCombine = !remnant.combined && allRemnantsHeld;
  const bossDefeated = Boolean(state.ending?.caydserrisDefeated);
  remnant.canSacrifice = remnant.combined && !remnant.sacrificed && bossDefeated;

  const rankUp = {
    total: 0,
    unknown: 0,
    found: 0,
    used: 0,
    remaining: 0,
    hpBonus: 0,
    maxHp: 0
  };
  const pure = {total: 0, unknown: 0, found: 0, used: 0, unlocked: 0, available: 0, locked: 0};
  const angelic = {total: 0, unknown: 0, found: 0, used: 0};
  const phantoms = Object.fromEntries(PHANTOM_KEYS.map((key) => [key, {
    key,
    rank: 0,
    hpBonus: 0,
    nextTier: null,
    usedByTier: {}
  }]));

  for (const row of rows) {
    if (row.category !== "soulheart") continue;
    const item = itemState(row);
    const status = item.status;
    if (isRankUpRow(row)) {
      rankUp.total += 1;
      rankUp.maxHp += TIERS[row.tier]?.hp ?? 0;
      if (status === "unknown") rankUp.unknown += 1;
      if (status === "found") rankUp.found += 1;
      if (status === "used") {
        const hp = TIERS[row.tier]?.hp ?? 0;
        // The phantom named in the soulheart's memory is flavor only. Rule-wise,
        // any Maiserene phantom of the required rank can be bolstered.
        const targetKey = PHANTOM_KEYS.includes(item.usedFor?.phantomKey)
          ? item.usedFor.phantomKey
          : row.phantomKey;
        const phantom = phantoms[targetKey];
        rankUp.used += 1;
        rankUp.hpBonus += hp;
        if (phantom) {
          phantom.rank += 1;
          phantom.hpBonus += hp;
          if (!phantom.usedByTier[row.tier]) phantom.usedByTier[row.tier] = row.id;
        }
      }
    } else if (row.tier === "pure") {
      pure.total += 1;
      const unlocked = row.unlock === "artwork" ? artwork.complete : row.unlock === "gear" ? gear.complete : false;
      if (unlocked) pure.unlocked += 1;
      if (!unlocked) pure.locked += 1;
      if (status === "unknown") {
        pure.unknown += 1;
        if (unlocked) pure.available += 1;
      }
      if (status === "found") pure.found += 1;
      if (status === "used") pure.used += 1;
    } else if (row.tier === "angelic") {
      angelic.total += 1;
      if (status === "unknown") angelic.unknown += 1;
      if (status === "found") angelic.found += 1;
      if (status === "used") angelic.used += 1;
    }
  }
  rankUp.remaining = Math.max(0, rankUp.total - rankUp.used);
  for (const phantom of Object.values(phantoms)) {
    phantom.nextTier = getNextTier(phantom.rank);
  }
  const reliquaryCapacity = getReliquaryCapacity(phantoms.animender?.rank ?? 0);

  const angelicFound = angelic.found > 0 || angelic.used > 0;
  const angelicAvailable = angelic.found > 0;
  const angelicUsed = angelic.used > 0;

  const galleryRestored = artwork.complete;
  const clocktowerRestored = gear.complete;
  const secretEndingReady = galleryRestored && clocktowerRestored && bossDefeated;
  const defyChargReady = angelicAvailable && galleryRestored && clocktowerRestored && bossDefeated;
  const remnantPathReady = remnant.combined && bossDefeated && !remnant.sacrificed;
  const remnantPathComplete = remnant.sacrificed;

  const soulheartTotals = {
    total: rankUp.total + pure.total + angelic.total,
    unknown: rankUp.unknown + pure.unknown + angelic.unknown,
    found: rankUp.found + pure.found + angelic.found,
    used: rankUp.used + pure.used + angelic.used
  };

  return {
    artwork,
    gear,
    remnant: {
      ...remnant,
      capacity: reliquaryCapacity,
      overCapacity: remnant.stored > reliquaryCapacity,
      bossDefeated,
      ready: remnantPathReady,
      complete: remnantPathComplete
    },
    rankUp,
    pure: {
      ...pure,
      complete: pure.total > 0 && pure.unknown === 0 && pure.found === 0
    },
    angelic: {...angelic, foundOrUsed: angelicFound, available: angelicAvailable, used: angelicUsed},
    soulheart: soulheartTotals,
    phantoms,
    ending: {
      bossDefeated,
      galleryRestored,
      clocktowerRestored,
      secretEndingReady,
      defyChargReady,
      defyChargUsed: angelicUsed,
      remnantPathReady,
      remnantPathComplete,
      noCollectibleRequirement: true
    }
  };
}

/**
 * Validate whether a found soulheart can be used and on which phantoms.
 * Rank-up soulhearts require a Maiserene phantom at the rank matching the
 * soulheart's tier, regardless of which phantom its memory mentions. Pass
 * `targetKey` to validate a specific phantom as the target.
 */
export function getSoulheartUse(catalog, state, itemId, targetKey = null) {
  const row = catalog?.byId?.[itemId];
  if (!row || row.category !== "soulheart") return {ok: false, reason: "not-soulheart"};
  const item = state.items?.[itemId];
  if (item?.status !== "found") return {ok: false, reason: "not-found"};
  const derived = deriveState(catalog, state);
  if (row.tier === "pure") return {ok: true, type: "restore-life", tier: "pure"};
  if (row.tier === "angelic") {
    return {
      ok: derived.ending.defyChargReady,
      type: "defy-charg",
      tier: "angelic",
      reason: derived.ending.defyChargReady ? null : "requirements-not-met"
    };
  }
  if (!isRankUpRow(row)) return {ok: false, reason: "invalid-tier"};
  const tierInfo = TIERS[row.tier];
  const requiredRank = tierInfo.rank;
  const hp = tierInfo.hp;
  const phantomKeys = PHANTOM_KEYS.filter((key) => Boolean(derived.phantoms?.[key]));
  const targets = phantomKeys.filter((key) => derived.phantoms[key].rank === requiredRank);
  const allComplete = phantomKeys.length > 0 && phantomKeys.every((key) => derived.phantoms[key].rank >= 3);
  const result = {
    type: "phantom",
    tier: row.tier,
    hp,
    requiredRank,
    nextRank: requiredRank + 1,
    targets,
    allComplete
  };
  if (targetKey != null) {
    const key = String(targetKey);
    const currentRank = phantomKeys.includes(key) ? derived.phantoms[key].rank : null;
    if (currentRank == null) {
      return {...result, ok: false, reason: "invalid-target", targetKey: key, currentRank: null};
    }
    const matches = currentRank === requiredRank;
    return {
      ...result,
      ok: matches,
      reason: matches ? null : "wrong-tier",
      targetKey: key,
      currentRank
    };
  }
  const ok = targets.length > 0;
  return {...result, ok, reason: ok ? null : "no-eligible-phantom"};
}

/** Count table rows per category for validation. */
export function countRows(catalog) {
  const counts = Object.fromEntries(CATEGORIES.map((category) => [category, 0]));
  for (const row of catalog?.items ?? []) {
    if (row.category in counts) counts[row.category] += 1;
  }
  return counts;
}

/** Return boon key ("shelyn"/"pharasma") for an artwork/gear row. */
export function boonKeyForCategory(category) {
  if (category === "artwork") return "shelyn";
  if (category === "gear") return "pharasma";
  return null;
}
