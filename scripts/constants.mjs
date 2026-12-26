export const MODULE_ID = "bob-collectibles";
export const BOB_MODULE_ID = "pf2e-bastion-of-blasphemies";
export const MANAGER_ID = "bastion-campaign-manager";
export const FLAG_SCOPE = "bob-collectibles";

export const SETTING_KEYS = Object.freeze({
  state: "state",
  sources: "sources",
  trackPickups: "trackPickups",
  applyEffects: "applyEffects",
  awardMilestoneXP: "awardMilestoneXP",
  postChatCards: "postChatCards",
  mirrorOfficial: "mirrorOfficial"
});

export const TEMPLATE_DIR = `modules/${MODULE_ID}/templates`;
export const TEMPLATE_PATHS = Object.freeze({
  panel: `${TEMPLATE_DIR}/collectibles-panel.hbs`
});

export const CATEGORIES = Object.freeze(["soulheart", "artwork", "gear", "remnant"]);
export const CATEGORY_ORDER = Object.freeze({soulheart: 0, artwork: 1, gear: 2, remnant: 3});
export const CATEGORY_LABEL_KEYS = Object.freeze({
  all: "Categories.All",
  soulheart: "Categories.Soulheart",
  artwork: "Categories.Artwork",
  gear: "Categories.Gear",
  remnant: "Categories.Remnant"
});
export const CATEGORY_ICONS = Object.freeze({
  soulheart: "fa-solid fa-heart-pulse",
  artwork: "fa-solid fa-palette",
  gear: "fa-solid fa-gear",
  remnant: "fa-solid fa-skull"
});

export const PHANTOM_KEYS = Object.freeze(["mordimus", "dast", "greely", "vermidian", "greenbough", "animender"]);
export const PHANTOM_ACTOR_IDS = Object.freeze({
  mordimus: "ZixxJrXEmD4voY9g",
  dast: "amsxeDlpOVfUTxbx",
  greely: "fzR7RcghT8KUk4nd",
  vermidian: "jjJtjn6IC9SC7zl3",
  greenbough: "l4VX4Iwxdyyo4mAI",
  animender: "y4pwwFi0rSVwHOz6"
});
export const RANK_TIERS = Object.freeze(["standard", "greater", "major"]);

export const TIERS = Object.freeze({
  standard: Object.freeze({id: "standard", rank: 0, hp: 1, level: 5, labelKey: "Tiers.Standard"}),
  greater: Object.freeze({id: "greater", rank: 1, hp: 2, level: 10, labelKey: "Tiers.Greater"}),
  major: Object.freeze({id: "major", rank: 2, hp: 3, level: 15, labelKey: "Tiers.Major"}),
  pure: Object.freeze({id: "pure", rank: null, hp: 0, level: 20, labelKey: "Tiers.Pure"}),
  angelic: Object.freeze({id: "angelic", rank: null, hp: 0, level: 21, labelKey: "Tiers.Angelic"})
});

export const RELIQUARY_CAPACITY = Object.freeze([1, 2, 5, 8]);
export const RELIQUARY_ACTOR_ID = "JIDpUhUHdkYe9Clo";
export const RELIQUARY_ACTOR_NAME = "Reliquary";

export const ITEM_STATUSES = Object.freeze({
  soulheart: ["unknown", "found", "used"],
  artwork: ["unknown", "found", "returned"],
  gear: ["unknown", "found", "installed"],
  remnant: ["unknown", "found", "stored", "hidden", "combined"]
});

export const MANAGED_EFFECTS = Object.freeze({
  vitality: "soulheart-vitality",
  shelynMinor: "boon-shelyn-minor",
  shelynModerate: "boon-shelyn-moderate",
  pharasmaMinor: "boon-pharasma-minor",
  pharasmaModerate: "boon-pharasma-moderate"
});

export const BOON_KEYS = Object.freeze(["shelyn", "pharasma"]);

export const DEFAULT_LEVEL_XP = 80;
