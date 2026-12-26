import {PHANTOM_KEYS, RANK_TIERS, TIERS} from "../../scripts/constants.mjs";
import {createEmptyState} from "../../scripts/state.mjs";

const PARTY = [
  {id: "actor-alex", name: "Alex"},
  {id: "actor-bryn", name: "Bryn"},
  {id: "actor-cora", name: "Cora"},
  {id: "actor-dain", name: "Dain"}
];

const PHANTOM_NAMES = {
  mordimus: "Phantom of the Hearth",
  dast: "Phantom of the Watch",
  greely: "Phantom of the Market",
  vermidian: "Phantom of the Schoolroom",
  greenbough: "Phantom of the Workshop",
  animender: "Phantom of the Chapel"
};

const CHAPTERS = {
  2: "Chapter 2 · West Wing",
  3: "Chapter 3 · East Cellars",
  4: "Chapter 4 · Great Halls",
  5: "Chapter 5 · Lower Vaults",
  6: "Chapter 6 · Private Rooms",
  7: "Chapter 7 · Fallen Temple",
  8: "Chapter 8 · Inner Vault"
};

const ARTWORK_TITLES = [
  "Framed Landscape",
  "Painted Portrait",
  "Still Life",
  "Etched Plaque",
  "Oil Sketch",
  "Gilded Icon",
  "Watercolor Scene",
  "Charcoal Drawing",
  "Carved Relief",
  "Miniature Portrait",
  "Pastel Landscape",
  "Woodcut Print",
  "Mosaic Panel"
];

const ARTWORK_PLAQUES = [
  "“Moonlit valley, oil on canvas”",
  "“Portrait of a robed scholar”",
  "“Still life with orchard fruit”",
  "“Etched memorial plaque”",
  "“Coastal sketch in oils”",
  "“Gilded devotional icon”",
  "“Watercolor of the west garden”",
  "“Charcoal study of a doorway”",
  "“Carved stone relief”",
  "“Miniature court portrait”",
  "“Pastel view from the terrace”",
  "“Woodcut of the old bridge”",
  "“Mosaic floor panel”"
];

const LOCATIONS = {
  "soulheart:greely:standard": [2, "W1. Atrium"],
  "artwork:1": [2, "W2. East Hall"],
  "soulheart:dast:standard": [2, "W3. Courtyard"],
  "gear:1": [2, "W4. Study"],
  "remnant:2": [2, "W5. Garden"],
  "artwork:2": [2, "W6. West Tower"],
  "artwork:3": [2, "W7. Terrace"],
  "soulheart:mordimus:standard": [6, "W8. Solar"],
  "soulheart:mordimus:greater": [6, "W9. Chapel"],
  "soulheart:mordimus:major": [6, "W10. Belfry"],
  "soulheart:dast:greater": [5, "W11. Armory"],
  "soulheart:dast:major": [5, "W12. Great Hall"],
  "soulheart:greely:greater": [3, "W13. Market Square"],
  "soulheart:greely:major": [3, "W14. Clocktower"],
  "soulheart:vermidian:standard": [4, "W15. Classroom"],
  "soulheart:vermidian:greater": [4, "W16. Library"],
  "soulheart:vermidian:major": [4, "W17. Map Room"],
  "soulheart:greenbough:standard": [7, "W18. Workshop"],
  "soulheart:greenbough:greater": [7, "W19. Kiln"],
  "soulheart:animender:standard": [8, "W20. Shrine"],
  "soulheart:animender:greater": [8, "W21. Vestry"]
};

function pageUuid(id) {
  return `JournalEntry.demo-journal.JournalEntryPage.page-${id.replace(/[^a-z0-9]+/gi, "-")}`;
}

function makeRow(category, id, extra = {}) {
  return {
    id,
    category,
    order: 0,
    areaCode: "",
    areaName: "",
    areaLabel: "",
    chapterNumber: 3,
    chapterLabel: CHAPTERS[3],
    pageId: `page-${id}`,
    pageUuid: pageUuid(id),
    pageName: "",
    journalId: "demo-journal",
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
  let otherArea = 0;
  const nextOtherLocation = () => {
    const chapters = [3, 4, 5, 6, 7, 8];
    const chapterNumber = chapters[otherArea % chapters.length];
    otherArea += 1;
    return [chapterNumber, `S${otherArea}. Side Chamber`];
  };

  const add = (category, id, extra = {}) => {
    const location = LOCATIONS[id] ?? nextOtherLocation();
    const [chapterNumber, areaLabel] = location;
    const [areaCode, ...rest] = areaLabel.split(". ");
    const row = makeRow(category, id, {
      order: order++,
      chapterNumber,
      chapterLabel: CHAPTERS[chapterNumber] ?? CHAPTERS[2],
      areaCode,
      areaName: rest.join(". "),
      areaLabel,
      pageName: areaLabel,
      ...extra
    });
    items.push(row);
    return row;
  };

  for (const phantomKey of PHANTOM_KEYS) {
    for (const tier of RANK_TIERS) {
      const suffix = tier === "standard" ? "" : ` (${tier[0].toUpperCase()}${tier.slice(1)})`;
      add("soulheart", `soulheart:${phantomKey}:${tier}`, {
        tier,
        phantomKey,
        itemName: `Soulheart${suffix}`
      });
    }
  }
  add("soulheart", "soulheart:pure-art", {
    tier: "pure",
    unlock: "artwork",
    itemName: "Soulheart (Pure)"
  });
  add("soulheart", "soulheart:pure-gear", {
    tier: "pure",
    unlock: "gear",
    itemName: "Soulheart (Pure)"
  });
  add("soulheart", "soulheart:angelic", {
    tier: "angelic",
    itemName: "Soulheart (Angelic)"
  });

  for (let index = 1; index <= 13; index += 1) {
    add("artwork", `artwork:${index}`, {
      itemName: ARTWORK_TITLES[index - 1],
      plaque: ARTWORK_PLAQUES[index - 1],
      artworkType: index % 3 === 0 ? "Painting" : index % 3 === 1 ? "Framed Landscape" : "Painted Portrait"
    });
  }
  for (let index = 1; index <= 13; index += 1) {
    add("gear", `gear:${index}`, {itemName: "Brass Gear"});
  }
  for (let index = 1; index <= 8; index += 1) {
    add("remnant", `remnant:${index}`, {itemName: "Vile Remnant"});
  }

  const phantoms = PHANTOM_KEYS.map((key) => ({
    key,
    name: PHANTOM_NAMES[key],
    firstName: PHANTOM_NAMES[key].split(" ").at(-1)
  }));
  const link = (label, id) => ({
    label,
    uuid: `JournalEntry.demo-journal.JournalEntryPage.${id}`,
    id
  });
  return {
    ok: true,
    items,
    byId: Object.fromEntries(items.map((item) => [item.id, item])),
    phantoms,
    links: {
      toolbox: link("Collectibles reference", "collectibles-reference"),
      innerSanctum: link("Reference notes", "ritual-reference"),
      secretEnding: link("Reference notes", "ending-reference")
    },
    source: null,
    sourceMap: {},
    counts: {
      soulheart: items.filter((row) => row.category === "soulheart").length,
      artwork: items.filter((row) => row.category === "artwork").length,
      gear: items.filter((row) => row.category === "gear").length,
      remnant: items.filter((row) => row.category === "remnant").length
    }
  };
}

function buildCampaign() {
  return {
    areas: {
      shore: {
        phantoms: Object.fromEntries(PHANTOM_KEYS.map((key) => [
          key,
          {rescued: true, home: {cleared: true}}
        ]))
      }
    }
  };
}

function applyMidCampaignState(catalog) {
  const state = createEmptyState(catalog, {migrated: true, legacy: null});
  const [alex, bryn, cora, dain] = PARTY.map((member) => member.id);
  const set = (id, patch) => {
    state.items[id] = {...state.items[id], ...patch};
  };
  const found = (id, carrier = null, note = "") => {
    set(id, {status: "found", carrierId: carrier, note});
  };
  const used = (id, targetKey, tier) => {
    set(id, {
      status: "used",
      carrierId: null,
      usedFor: {type: "phantom", phantomKey: targetKey, tier, hp: TIERS[tier].hp}
    });
  };
  const returned = (id, actorId) => {
    set(id, {status: "returned", carrierId: null, returnedBy: actorId});
  };
  const installed = (id, actorId) => {
    set(id, {status: "installed", carrierId: null, returnedBy: actorId});
  };

  for (const tier of RANK_TIERS) {
    used(`soulheart:mordimus:${tier}`, "mordimus", tier);
  }
  used("soulheart:dast:standard", "dast", "standard");
  used("soulheart:dast:greater", "dast", "greater");
  for (const tier of RANK_TIERS) {
    used(`soulheart:greely:${tier}`, "greely", tier);
  }
  used("soulheart:vermidian:standard", "vermidian", "standard");
  used("soulheart:vermidian:greater", "vermidian", "greater");

  found("soulheart:dast:major", dain);
  found("soulheart:vermidian:major", cora);
  found("soulheart:greenbough:standard", cora, "Found in the dry trough.");
  found("soulheart:greenbough:greater", alex);
  found("soulheart:animender:standard", bryn);
  found("soulheart:animender:greater", alex);

  returned("artwork:1", alex);
  returned("artwork:2", bryn);
  found("artwork:3", cora);
  returned("artwork:4", alex);
  returned("artwork:5", bryn);
  returned("artwork:6", cora);
  returned("artwork:7", dain);
  returned("artwork:8", cora);

  found("gear:1", bryn, "Lifted from the garden fountain.");
  installed("gear:2", alex);
  installed("gear:3", alex);
  installed("gear:4", bryn);
  installed("gear:5", cora);
  installed("gear:6", dain);

  found("remnant:1", alex, "Recovered from the farm cellar.");
  set("remnant:2", {status: "stored", carrierId: null, note: "Left in the reliquary."});
  found("remnant:3", bryn);
  found("remnant:4", cora);

  state.boons.shelyn.minor = [alex, bryn];
  state.boons.pharasma = {minor: [cora], moderate: false, moderateApplied: []};
  return state;
}

function applyEndingsState(catalog) {
  const state = createEmptyState(catalog, {migrated: true, legacy: null});
  const partyIds = PARTY.map((member) => member.id);
  const [alex] = partyIds;
  const set = (id, patch) => {
    state.items[id] = {...state.items[id], ...patch};
  };
  const used = (id, targetKey, tier) => {
    set(id, {
      status: "used",
      carrierId: null,
      usedFor: {type: "phantom", phantomKey: targetKey, tier, hp: TIERS[tier].hp}
    });
  };

  for (const tier of RANK_TIERS) {
    used(`soulheart:mordimus:${tier}`, "mordimus", tier);
    used(`soulheart:greely:${tier}`, "greely", tier);
  }
  used("soulheart:dast:standard", "dast", "standard");
  used("soulheart:dast:greater", "dast", "greater");
  used("soulheart:vermidian:standard", "vermidian", "standard");
  used("soulheart:vermidian:greater", "vermidian", "greater");

  for (let index = 1; index <= 13; index += 1) {
    set(`artwork:${index}`, {
      status: "returned",
      carrierId: null,
      returnedBy: partyIds[(index - 1) % partyIds.length]
    });
    set(`gear:${index}`, {
      status: "installed",
      carrierId: null,
      returnedBy: partyIds[(index - 1) % partyIds.length]
    });
  }
  for (let index = 1; index <= 8; index += 1) {
    set(`remnant:${index}`, {
      status: "combined",
      carrierId: null,
      usedFor: {type: "combined"}
    });
  }
  state.remnants = {
    combined: true,
    combinedAt: 1,
    combinedBy: alex,
    sacrificed: true,
    sacrificedAt: 1,
    sacrificedBy: alex,
    whisperCarrierId: null
  };
  state.ending = {caydserrisDefeated: true};
  state.boons = {
    shelyn: {minor: [], moderate: true, moderateApplied: [...partyIds]},
    pharasma: {minor: [], moderate: true, moderateApplied: [...partyIds]}
  };
  state.milestones = {
    artwork13: {xpAwarded: true},
    gear13: {xpAwarded: true}
  };
  set("soulheart:angelic", {status: "found", carrierId: alex});
  return state;
}

export function buildDemo(view) {
  const catalog = buildCatalog();
  const campaign = buildCampaign();
  const endings = view === "endings";
  return {
    catalog,
    campaign,
    party: PARTY,
    state: endings ? applyEndingsState(catalog) : applyMidCampaignState(catalog),
    activeChapter: view === "ledger" ? 2 : null,
    ui: {
      view,
      category: "all",
      status: "all",
      search: "",
      currentOnly: false
    }
  };
}
