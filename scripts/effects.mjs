import {
  BOON_KEYS,
  FLAG_SCOPE,
  MANAGED_EFFECTS,
  MODULE_ID
} from "./constants.mjs";

const suppressedDeletes = new Set();
const suppressedCreates = new Set();

/** Mark a flagged collectible item delete as module-initiated. */
export function suppressNextItemDelete(item) {
  if (item?.uuid) suppressedDeletes.add(item.uuid);
}

export function clearSuppressedItemDelete(itemOrUuid) {
  const uuid = typeof itemOrUuid === "string" ? itemOrUuid : itemOrUuid?.uuid;
  if (uuid) suppressedDeletes.delete(uuid);
}

export function isSuppressedItemDelete(item) {
  return Boolean(item?.uuid && suppressedDeletes.has(item.uuid));
}

/** Mark a restored collectible item create as module-initiated. */
export function suppressNextItemCreate(itemUuid) {
  if (itemUuid) suppressedCreates.add(itemUuid);
}

export function clearSuppressedItemCreate(itemUuid) {
  if (itemUuid) suppressedCreates.delete(itemUuid);
}

export function isSuppressedItemCreate(item) {
  return Boolean(item?.uuid && suppressedCreates.has(item.uuid));
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

export function getCollectibleId(item) {
  return item?.flags?.[FLAG_SCOPE]?.collectibleId ?? item?.getFlag?.(MODULE_ID, "collectibleId") ?? null;
}

export function getManagedEffectKind(item) {
  return item?.flags?.[FLAG_SCOPE]?.managedEffect ?? item?.getFlag?.(MODULE_ID, "managedEffect") ?? null;
}

export function getManagedEffectValue(item) {
  const value = item?.flags?.[FLAG_SCOPE]?.value ?? item?.getFlag?.(MODULE_ID, "value");
  return Number.isFinite(Number(value)) ? Number(value) : 0;
}

export function hasModuleFlag(item) {
  return Boolean(item?.flags?.[FLAG_SCOPE]?.managedEffect || item?.flags?.[FLAG_SCOPE]?.collectibleId);
}

/**
 * Update the official phantom actor's Physical Manifestation support-rank rule.
 * Rank 0 disables the toggleable roll option; ranks 1-3 enable it with the matching selection.
 */
export function updateSupportRankRules(rules, rank) {
  const normalized = Number.isFinite(Number(rank))
    ? Math.max(0, Math.min(3, Math.trunc(Number(rank))))
    : 0;
  const enabled = normalized > 0;
  const selection = enabled ? String(normalized) : "1";
  let changed = false;
  const nextRules = (Array.isArray(rules) ? rules : []).map((rule) => {
    if (!rule || typeof rule !== "object" || rule.key !== "RollOption" || rule.option !== "support-rank") {
      return rule;
    }
    if (Boolean(rule.value) === enabled && String(rule.selection ?? "") === selection) return rule;
    changed = true;
    return {...rule, value: enabled, selection};
  });
  return {changed, rules: nextRules};
}

/** Party characters used for automatic effects and XP. */
export function getPartyActors() {
  const party = globalThis.game?.actors?.party;
  const members = Array.isArray(party?.members) ? party.members : [];
  const selected = members.filter((actor) => actor?.type === "character");
  if (selected.length) return [...new Map(selected.map((actor) => [actor.id, actor])).values()];
  return [...(globalThis.game?.actors?.contents ?? [])]
    .filter((actor) => actor?.type === "character" && actor.hasPlayerOwner);
}

function i18n(key, data) {
  return data ? game.i18n.format(`BOB_COLLECTIBLES.${key}`, data) : game.i18n.localize(`BOB_COLLECTIBLES.${key}`);
}

/** Build the PF2e effect item data for one managed effect kind. */
export function buildEffectData(kind, {value = 0} = {}) {
  const base = {
    type: "effect",
    system: {
      description: {value: "", gm: ""},
      rules: [],
      slug: "",
      level: {value: 1},
      duration: {value: -1, unit: "unlimited", expiry: null},
      traits: {value: [], rarity: "common"}
    },
    flags: {[FLAG_SCOPE]: {managedEffect: kind, value}}
  };

  if (kind === MANAGED_EFFECTS.vitality) {
    const amount = Math.max(0, Math.trunc(Number(value) || 0));
    return {
      ...base,
      name: i18n("Effects.Vitality.Name"),
      img: "icons/svg/heal.svg",
      system: {
        ...base.system,
        slug: "soulheart-vitality",
        description: {value: `<p>${escapeHtml(i18n("Effects.Vitality.Description", {value: amount}))}</p>`, gm: ""},
        rules: [{
          key: "FlatModifier",
          selector: "hp",
          value: amount,
          type: "untyped",
          label: i18n("Effects.Vitality.Label")
        }]
      }
    };
  }

  const boonData = {
    [MANAGED_EFFECTS.shelynMinor]: {
      slug: "shelyn-minor-boon",
      nameKey: "Effects.ShelynMinor.Name",
      descriptionKey: "Effects.ShelynMinor.Description"
    },
    [MANAGED_EFFECTS.shelynModerate]: {
      slug: "shelyn-moderate-boon",
      nameKey: "Effects.ShelynModerate.Name",
      descriptionKey: "Effects.ShelynModerate.Description"
    },
    [MANAGED_EFFECTS.pharasmaMinor]: {
      slug: "pharasma-minor-boon",
      nameKey: "Effects.PharasmaMinor.Name",
      descriptionKey: "Effects.PharasmaMinor.Description"
    },
    [MANAGED_EFFECTS.pharasmaModerate]: {
      slug: "pharasma-moderate-boon",
      nameKey: "Effects.PharasmaModerate.Name",
      descriptionKey: "Effects.PharasmaModerate.Description"
    }
  }[kind];
  if (!boonData) throw new Error(`Unknown managed effect kind: ${kind}`);

  return {
    ...base,
    name: i18n(boonData.nameKey),
    img: "icons/svg/aura.svg",
    system: {
      ...base.system,
      slug: boonData.slug,
      description: {value: `<p>${escapeHtml(i18n(boonData.descriptionKey))}</p>`, gm: ""}
    }
  };
}

/** Ensure a managed effect on an actor, creating or updating it as needed. */
export async function ensureManagedEffect(actor, kind, {value = 0} = {}) {
  if (!actor) return null;
  const existing = actor.items.find((item) => getManagedEffectKind(item) === kind) ?? null;
  const data = buildEffectData(kind, {value});
  if (!existing) {
    const created = await actor.createEmbeddedDocuments("Item", [data]);
    return created?.[0] ?? null;
  }
  const currentValue = getManagedEffectValue(existing);
  const currentRules = existing.system?.rules ?? [];
  const desiredRules = data.system.rules;
  const rulesDiffer = JSON.stringify(currentRules) !== JSON.stringify(desiredRules);
  if (existing.name !== data.name || existing.img !== data.img || currentValue !== value || rulesDiffer) {
    await existing.update({
      name: data.name,
      img: data.img,
      "system.description.value": data.system.description.value,
      "system.rules": desiredRules,
      [`flags.${FLAG_SCOPE}.managedEffect`]: kind,
      [`flags.${FLAG_SCOPE}.value`]: value
    });
    return existing;
  }
  return existing;
}

export async function removeManagedEffect(actor, kind) {
  if (!actor) return false;
  const matches = actor.items.filter((item) => getManagedEffectKind(item) === kind);
  if (!matches.length) return false;
  await actor.deleteEmbeddedDocuments("Item", matches.map((item) => item.id));
  return true;
}

/** Remove every managed effect from every actor. Used on reset. */
export async function removeAllManagedEffects() {
  const actors = [...(game.actors?.contents ?? [])];
  for (const actor of actors) {
    const managed = actor.items?.filter?.((item) => getManagedEffectKind(item)) ?? [];
    if (managed.length) await actor.deleteEmbeddedDocuments("Item", managed.map((item) => item.id));
  }
}

/**
 * Reconcile HP and boon effects on party sheets with the tracker state.
 * Mutates boon bookkeeping arrays on the provided state object.
 * @returns {Promise<boolean>} whether boon bookkeeping changed.
 */
export async function syncPartyEffects(state, derived) {
  const party = getPartyActors();
  const partyIds = new Set(party.map((actor) => actor.id));
  const characters = [...(game.actors?.contents ?? [])].filter((actor) => actor?.type === "character");
  const hp = Math.max(0, Math.trunc(derived?.rankUp?.hpBonus ?? 0));
  let changed = false;

  for (const actor of characters) {
    if (hp > 0 && partyIds.has(actor.id)) {
      await ensureManagedEffect(actor, MANAGED_EFFECTS.vitality, {value: hp});
    } else if (hp <= 0) {
      await removeManagedEffect(actor, MANAGED_EFFECTS.vitality);
    }
  }

  for (const key of BOON_KEYS) {
    const boon = state.boons[key];
    const minorKind = key === "shelyn" ? MANAGED_EFFECTS.shelynMinor : MANAGED_EFFECTS.pharasmaMinor;
    const moderateKind = key === "shelyn" ? MANAGED_EFFECTS.shelynModerate : MANAGED_EFFECTS.pharasmaModerate;

    if (boon.moderate) {
      for (const actor of party) {
        await ensureManagedEffect(actor, moderateKind, {value: 0});
        await removeManagedEffect(actor, minorKind);
        if (!boon.moderateApplied.includes(actor.id)) {
          boon.moderateApplied.push(actor.id);
          changed = true;
        }
      }
      if (boon.minor.length) {
        boon.minor = [];
        changed = true;
      }
      for (const actor of characters) {
        if (!partyIds.has(actor.id)) await removeManagedEffect(actor, minorKind);
      }
    } else {
      if (boon.moderateApplied.length) {
        for (const actor of characters) await removeManagedEffect(actor, moderateKind);
        boon.moderateApplied = [];
        changed = true;
      }
      for (const actor of party) {
        if (boon.minor.includes(actor.id)) await ensureManagedEffect(actor, minorKind, {value: 0});
        else await removeManagedEffect(actor, minorKind);
      }
      for (const actor of characters) {
        if (!partyIds.has(actor.id)) await removeManagedEffect(actor, minorKind);
      }
    }
  }

  return changed;
}

/** Award milestone XP to every party member, capped at the system's XP maximum. */
export async function awardPartyXP(amount) {
  const results = [];
  for (const actor of getPartyActors()) {
    const xp = actor.system?.details?.xp;
    const before = Number(xp?.value);
    if (!Number.isFinite(before)) continue;
    const max = Number.isFinite(Number(xp?.max)) ? Number(xp.max) : 1000;
    const after = Math.min(max, before + Math.max(0, Math.trunc(amount)));
    if (after === before) continue;
    await actor.update({"system.details.xp.value": after});
    results.push({actorId: actor.id, actorName: actor.name, before, after, amount: after - before});
  }
  return results;
}

/** Locate a flagged collectible item by row id, preferring an actor when given. */
export function findFlaggedItem(rowId, preferredActorId = null) {
  if (!rowId) return null;
  const candidates = [];
  const preferred = preferredActorId ? game.actors?.get?.(preferredActorId) : null;
  if (preferred) candidates.push(preferred);
  for (const actor of game.actors?.contents ?? []) {
    if (!candidates.includes(actor)) candidates.push(actor);
  }
  for (const actor of candidates) {
    const item = actor.items?.find?.((candidate) => getCollectibleId(candidate) === rowId);
    if (item) return {actor, item};
  }
  return null;
}

/** Delete a specific embedded item with hook suppression, returning undo data. */
export async function removeItemFromActor(actorId, itemId) {
  const actor = game.actors?.get?.(actorId);
  if (!actor || !itemId) return null;
  const item = actor.items?.get?.(itemId) ?? actor.items?.find?.((candidate) => candidate.id === itemId);
  if (!item) return null;
  const record = {actorId: actor.id, actorName: actor.name, itemId: item.id, itemData: item.toObject()};
  suppressNextItemDelete(item);
  try {
    await actor.deleteEmbeddedDocuments("Item", [item.id]);
  } catch (error) {
    clearSuppressedItemDelete(item);
    throw error;
  }
  return record;
}

/** Move one embedded item to another actor, preserving its data and id. */
export async function moveItemToActor(item, targetActor) {
  if (!item?.parent || !targetActor) return null;
  const sourceActor = item.parent;
  if (sourceActor.id === targetActor.id) return null;
  const itemData = item.toObject();
  const itemId = item.id ?? itemData._id;
  const removed = await removeItemFromActor(sourceActor.id, itemId);
  if (!removed) return null;
  try {
    const created = await restoreRemovedItem({actorId: targetActor.id, itemId, itemData: removed.itemData});
    if (!created) throw new Error(`Could not create ${itemData.name} on ${targetActor.name}`);
  } catch (error) {
    try {
      await restoreRemovedItem({actorId: sourceActor.id, itemId, itemData: removed.itemData});
    } catch (rollbackError) {
      console.error(`${MODULE_ID} | Could not roll back item move`, rollbackError);
    }
    throw error;
  }
  return {fromActorId: sourceActor.id, toActorId: targetActor.id, itemId, itemData: removed.itemData};
}

/** Revert a move recorded by moveItemToActor, or remove a module-created item. */
export async function revertMovedItem(record) {
  if (!record?.toActorId || !record?.itemData) return false;
  const itemData = JSON.parse(JSON.stringify(record.itemData));
  const itemId = record.itemId ?? itemData._id;
  const toActor = game.actors?.get?.(record.toActorId);
  if (toActor && itemId) await removeItemFromActor(toActor.id, itemId);
  if (!record.fromActorId) return true;
  const fromActor = game.actors?.get?.(record.fromActorId);
  if (fromActor && itemId && fromActor.items?.get?.(itemId)) return true;
  const restored = await restoreRemovedItem({actorId: record.fromActorId, itemId, itemData});
  return Boolean(restored);
}

/** Find and delete a flagged collectible item for a row, returning undo data. */
export async function removeFlaggedItem(carrierId, rowId) {
  const located = findFlaggedItem(rowId, carrierId);
  if (!located) return null;
  return removeItemFromActor(located.actor.id, located.item.id);
}

/** Re-create a previously removed collectible item on its actor. */
export async function restoreRemovedItem(record) {
  if (!record?.actorId || !record?.itemData) return null;
  const actor = game.actors?.get(record.actorId);
  if (!actor) return null;
  const data = JSON.parse(JSON.stringify(record.itemData));
  data._id = record.itemId ?? data._id;
  if (data._id) suppressNextItemCreate(`Actor.${actor.id}.Item.${data._id}`);
  try {
    const created = await actor.createEmbeddedDocuments("Item", [data], {keepId: Boolean(data._id)});
    return created?.[0] ?? null;
  } catch (error) {
    if (data._id) clearSuppressedItemCreate(`Actor.${actor.id}.Item.${data._id}`);
    throw error;
  }
}

/** Tag an item as one specific collectible row. */
export async function tagCollectibleItem(item, rowId) {
  if (!item) return;
  if (getCollectibleId(item) === rowId) return;
  await item.setFlag(MODULE_ID, "collectibleId", rowId);
}

/** Post a styled collectible chat card. */
export async function postChatCard({title, icon = "fa-solid fa-gem", intro = "", lines = [], tone = "default"}) {
  const introHtml = intro ? `<p class="bcol-chat-intro">${intro}</p>` : "";
  const linesHtml = lines.length
    ? `<ul class="bcol-chat-list">${lines.map((line) => `<li>${line}</li>`).join("")}</ul>`
    : "";
  const content = `
    <div class="bob-collectibles-chat-card tone-${escapeHtml(tone)}">
      <header class="bcol-chat-header">
        <i class="${escapeHtml(icon)}" inert></i>
        <strong>${escapeHtml(title)}</strong>
      </header>
      ${introHtml}
      ${linesHtml}
    </div>`;
  return ChatMessage.create({
    content,
    speaker: ChatMessage.getSpeaker({alias: game.i18n.localize("BOB_COLLECTIBLES.Chat.Alias")}),
    flags: {[MODULE_ID]: {collectiblesChat: true}}
  });
}
