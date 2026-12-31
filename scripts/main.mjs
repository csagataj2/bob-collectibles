import {
  BOB_MODULE_ID,
  BOON_KEYS,
  DEFAULT_LEVEL_XP,
  FLAG_SCOPE,
  MANAGED_EFFECTS,
  MANAGER_ID,
  MODULE_ID,
  PHANTOM_ACTOR_IDS,
  PHANTOM_KEYS,
  RELIQUARY_ACTOR_ID,
  RELIQUARY_ACTOR_NAME,
  SETTING_KEYS,
  TEMPLATE_PATHS
} from "./constants.mjs";
import {discoverBastionCollectibles, findCollectibleOnActor} from "./catalog.mjs";
import {
  boonKeyForCategory,
  createEmptyState,
  defaultItemState,
  deriveState,
  getSoulheartUse,
  isRankUpRow,
  normalizeState
} from "./state.mjs";
import {
  awardPartyXP,
  clearSuppressedItemCreate,
  clearSuppressedItemDelete,
  escapeHtml,
  findFlaggedItem,
  getCollectibleId,
  getManagedEffectKind,
  getPartyActors,
  isSuppressedItemCreate,
  isSuppressedItemDelete,
  moveItemToActor,
  postChatCard,
  removeAllManagedEffects,
  removeFlaggedItem,
  removeManagedEffect,
  restoreRemovedItem,
  revertMovedItem,
  suppressNextItemCreate,
  syncPartyEffects,
  tagCollectibleItem,
  updateSupportRankRules
} from "./effects.mjs";
import {buildView} from "./view.mjs";

const clone = (value) => foundry.utils.deepClone(value);
const now = () => Date.now();
const RELIQUARY_TRANSFER_WINDOW = 2000;
const t = (key, data) => data
  ? game.i18n.format(`BOB_COLLECTIBLES.${key}`, data)
  : game.i18n.localize(`BOB_COLLECTIBLES.${key}`);

const DialogV2 = () => foundry.applications.api.DialogV2;

function settingEnabled(key) {
  try {
    return Boolean(game.settings.get(MODULE_ID, key));
  } catch {
    return true;
  }
}

function getPartyPlain() {
  return getPartyActors().map((actor) => ({id: actor.id, name: actor.name}));
}

function rowLabel(row) {
  return `${row.itemName} (${row.areaCode})`;
}

function actorLabel(actorId) {
  if (!actorId) return t("Carrier.Unassigned");
  return getPartyActors().find((actor) => actor.id === actorId)?.name
    ?? game.actors?.get(actorId)?.name
    ?? t("Rows.UnknownActor");
}

function pageLinkFromRow(row) {
  return `<a class="content-link bcol-journal-link" data-link data-uuid="${escapeHtml(row.pageUuid)}" data-id="${escapeHtml(row.pageId)}" data-type="JournalEntryPage"><i class="fa-solid fa-file-lines" inert></i>${escapeHtml(row.areaLabel)}</a>`;
}

function readLegacyCounts() {
  let campaign;
  try {
    campaign = game.settings.get(BOB_MODULE_ID, "campaign");
  } catch {
    return null;
  }
  const raw = campaign?.specialItems ?? {};
  const counts = {
    soulhearts: Math.max(0, Math.min(21, Math.trunc(Number(raw.soulhearts) || 0))),
    artworks: Math.max(0, Math.min(13, Math.trunc(Number(raw.artworks) || 0))),
    gears: Math.max(0, Math.min(14, Math.trunc(Number(raw.gears) || 0))),
    remnants: Math.max(0, Math.min(8, Math.trunc(Number(raw.remnants) || 0)))
  };
  return Object.values(counts).some((value) => value > 0) ? counts : null;
}

function actorSelectOptions(party, selectedId) {
  const fallback = party[0]?.id ?? "";
  const selected = party.some((actor) => actor.id === selectedId) ? selectedId : fallback;
  return party.map((actor) => `<option value="${escapeHtml(actor.id)}"${actor.id === selected ? " selected" : ""}>${escapeHtml(actor.name)}</option>`).join("");
}

function checkItem(label, done) {
  return `<li class="${done ? "ok" : "missing"}"><i class="fa-solid ${done ? "fa-circle-check" : "fa-circle-xmark"}" inert></i> ${escapeHtml(label)}</li>`;
}

class CollectiblesController {
  #apps = new WeakMap();
  #refreshTimer = null;
  #searchTimer = null;
  #initPromise = null;
  #resolvingPickups = false;

  catalog = null;
  ui = {
    view: "ledger",
    category: "all",
    status: "all",
    search: "",
    currentOnly: false,
    closedChapters: new Set(),
    restoreSearchFocus: false
  };
  recentCreates = [];
  pendingPickups = [];
  pendingReliquaryRemovals = [];

  constructor() {
    this.scheduleRefresh = this.scheduleRefresh.bind(this);
    this.refreshOpenManager = this.refreshOpenManager.bind(this);
  }

  /* -------------------------------------------- */
  /*  Catalog and state                           */
  /* -------------------------------------------- */

  getCatalog(force = false) {
    if (!force && this.catalog) return this.catalog;
    const catalog = discoverBastionCollectibles();
    let storedSources = {};
    try {
      storedSources = game.settings.get(MODULE_ID, SETTING_KEYS.sources) ?? {};
    } catch {
      storedSources = {};
    }
    if (catalog?.items && storedSources && typeof storedSources === "object") {
      for (const row of catalog.items) {
        const saved = storedSources[row.id];
        if (!saved?.sourceActorId) continue;
        row.sourceActorId = saved.sourceActorId ?? row.sourceActorId;
        row.sourceActorUuid = saved.sourceActorUuid ?? row.sourceActorUuid;
        row.sourceActorName = saved.sourceActorName ?? row.sourceActorName;
        const sourceActor = game.actors?.get?.(row.sourceActorId);
        const savedItemExists = Boolean(saved.sourceItemId && sourceActor?.items?.get?.(saved.sourceItemId));
        row.sourceItemId = saved.sourceItemId ?? row.sourceItemId;
        row.sourceItemName = saved.sourceItemName ?? row.sourceItemName;
        if (sourceActor && !savedItemExists) {
          const liveItem = findCollectibleOnActor(sourceActor, row.category, {tier: row.tier});
          if (liveItem) {
            row.sourceItemId = liveItem.id;
            row.sourceItemName = liveItem.name;
          }
        }
      }
    }
    this.catalog = catalog;
    return catalog;
  }

  async #ensureSourceMap(catalog) {
    let stored = {};
    try {
      stored = game.settings.get(MODULE_ID, SETTING_KEYS.sources) ?? {};
    } catch {
      stored = {};
    }
    const next = {...stored};
    let changed = false;
    for (const [rowId, source] of Object.entries(catalog.sourceMap ?? {})) {
      if (next[rowId]?.sourceActorId) continue;
      next[rowId] = source;
      changed = true;
    }
    if (changed) await game.settings.set(MODULE_ID, SETTING_KEYS.sources, next);
    return next;
  }

  getState(catalog = this.getCatalog()) {
    const raw = game.settings.get(MODULE_ID, SETTING_KEYS.state);
    return normalizeState(catalog, raw);
  }

  async writeState(state) {
    await game.settings.set(MODULE_ID, SETTING_KEYS.state, state);
  }

  scheduleRefresh(delay = 40) {
    if (this.#refreshTimer) clearTimeout(this.#refreshTimer);
    this.#refreshTimer = setTimeout(() => {
      this.#refreshTimer = null;
      this.refreshOpenManager();
    }, delay);
  }

  async initialize() {
    if (this.#initPromise) return this.#initPromise;
    this.#initPromise = (async () => {
      const catalog = this.getCatalog(true);
      if (!catalog.ok) {
        console.warn(`${MODULE_ID} | Could not discover collectibles from the installed Bastion journals`, catalog.reason);
        return;
      }
      await this.#ensureSourceMap(catalog);
      const raw = game.settings.get(MODULE_ID, SETTING_KEYS.state);
      const fresh = !raw || typeof raw !== "object" || !raw.version;
      let state;
      if (fresh) {
        state = createEmptyState(catalog, {migrated: true, legacy: readLegacyCounts()});
      } else {
        state = normalizeState(catalog, raw);
        if (!state.migrated) {
          state.migrated = true;
          state.legacy ??= readLegacyCounts();
        }
      }
      await this.writeState(state);
      await this.#reconcileFlaggedItems();
      const afterFlags = this.getState(catalog);
      await this.#reconcileMissingSources(afterFlags, {notify: true, save: true});
      const finalState = this.getState(catalog);
      await this.#afterPersist(finalState, {syncEffects: true});
    })();
    return this.#initPromise;
  }

  #beginAction(state, label) {
    const snapshot = clone(state);
    snapshot.undo = null;
    state.undo = {
      label,
      at: now(),
      by: game.user.id,
      state: snapshot,
      removedItems: [],
      movedItems: [],
      xp: []
    };
  }

  #pushHistory(state, kind, text) {
    state.history ??= [];
    state.history.push({at: now(), by: game.user.name, kind, text});
    if (state.history.length > 30) state.history = state.history.slice(-30);
  }

  #touch(item) {
    item.updatedAt = now();
    item.updatedBy = game.user.id;
  }

  #displayName(row) {
    return rowLabel(row);
  }

  #phantomName(key) {
    return this.getCatalog().phantoms?.find((phantom) => phantom.key === key)?.name ?? key;
  }

  async #afterPersist(state, {syncEffects = true, mirror = true, syncPhantoms = true} = {}) {
    const catalog = this.getCatalog();
    if (mirror) {
      try {
        await this.#mirrorOfficial(state, catalog);
      } catch (error) {
        console.warn(`${MODULE_ID} | Could not mirror progress to the stock Special Items counters`, error);
      }
    }
    if (syncPhantoms) {
      try {
        await this.syncPhantomActors(state, catalog);
      } catch (error) {
        console.error(`${MODULE_ID} | Could not sync phantom actor support ranks`, error);
        ui.notifications.warn(t("Notifications.PhantomSyncFailed"));
      }
    }
    if (syncEffects && settingEnabled(SETTING_KEYS.applyEffects)) {
      try {
        const changed = await syncPartyEffects(state, deriveState(catalog, state));
        if (changed) await this.writeState(state);
      } catch (error) {
        console.error(`${MODULE_ID} | Could not sync party effects`, error);
        ui.notifications.warn(t("Notifications.EffectsFailed"));
      }
    }
  }

  async syncPhantomActors(state = this.getState(), catalog = this.getCatalog()) {
    if (!game.actors) return [];
    const derived = deriveState(catalog, state);
    const results = [];
    for (const key of PHANTOM_KEYS) {
      const actorId = PHANTOM_ACTOR_IDS[key];
      const actor = actorId ? game.actors.get?.(actorId) : null;
      if (!actor) continue;
      const rank = derived.phantoms?.[key]?.rank ?? 0;
      for (const item of actor.items?.contents ?? []) {
        const rules = item.system?.rules;
        if (!Array.isArray(rules) || !rules.some((rule) => rule?.key === "RollOption" && rule.option === "support-rank")) {
          continue;
        }
        const {changed, rules: nextRules} = updateSupportRankRules(rules, rank);
        if (!changed) continue;
        await item.update({"system.rules": nextRules});
        results.push({key, actorId, itemId: item.id, rank});
      }
    }
    return results;
  }

  async #mirrorOfficial(state, catalog) {
    if (!settingEnabled(SETTING_KEYS.mirrorOfficial)) return;
    const campaign = game.settings.get(BOB_MODULE_ID, "campaign");
    if (!campaign) return;
    const plain = typeof campaign.toObject === "function" ? campaign.toObject() : clone(campaign);
    delete plain._id;
    const derived = deriveState(catalog, state);
    const next = {
      soulhearts: Math.min(21, derived.rankUp.hpBonus),
      artworks: derived.artwork.returned,
      gears: derived.gear.installed,
      remnants: derived.remnant.foundCount
    };
    const current = plain.specialItems ?? {};
    if (Object.entries(next).every(([key, value]) => Number(current[key] ?? 0) === value)) return;
    plain.specialItems = {...current, ...next};
    await game.settings.set(BOB_MODULE_ID, "campaign", plain);
  }

  async #commit(state, {syncEffects = true} = {}) {
    await this.writeState(state);
    await this.#afterPersist(state, {syncEffects});
    this.scheduleRefresh(0);
  }

  findReliquaryActor() {
    const byId = game.actors?.get?.(RELIQUARY_ACTOR_ID);
    if (byId?.type === "loot") return byId;
    const actors = game.actors?.contents ?? [];
    return actors.find((actor) => actor?.type === "loot" && actor.name === RELIQUARY_ACTOR_NAME)
      ?? actors.find((actor) => actor?.type === "loot" && /reliquary/i.test(actor.name ?? ""))
      ?? null;
  }

  #reliquaryState(state, catalog = this.getCatalog()) {
    const derived = deriveState(catalog, state);
    const animender = this.#campaign()?.areas?.shore?.phantoms?.animender;
    const available = Boolean(animender?.rescued && animender?.home?.cleared);
    const capacity = derived.remnant.capacity;
    const stored = derived.remnant.stored;
    return {
      derived,
      available,
      capacity,
      stored,
      full: stored >= capacity,
      overCapacity: stored > capacity,
      actor: this.findReliquaryActor()
    };
  }

  async #reconcileFlaggedItems() {
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    const party = getPartyPlain();
    const reliquaryId = this.findReliquaryActor()?.id ?? null;
    let changed = false;
    for (const actor of game.actors?.contents ?? []) {
      for (const item of actor.items?.contents ?? []) {
        const rowId = getCollectibleId(item);
        if (!rowId) continue;
        const row = catalog.byId?.[rowId];
        const entry = state.items?.[rowId];
        if (!row || !entry) continue;
        if (row.category === "remnant" && reliquaryId && actor.id === reliquaryId) {
          if (entry.status === "unknown" || entry.status === "found") {
            entry.status = "stored";
            entry.carrierId = null;
            this.#touch(entry);
            this.#pushHistory(state, "remnant-store", t("History.StoredRemnant", {item: rowLabel(row)}));
            changed = true;
          }
          continue;
        }
        const carrierId = actor.type === "character" ? (party.some((member) => member.id === actor.id) ? actor.id : null) : null;
        if (entry.status === "unknown") {
          entry.status = "found";
          entry.carrierId = carrierId;
          this.#touch(entry);
          this.#pushHistory(state, "pickup", t("History.FlaggedItem", {item: rowLabel(row), actor: actor.name}));
          changed = true;
        } else if (entry.status === "found" && entry.carrierId !== carrierId) {
          entry.carrierId = carrierId;
          this.#touch(entry);
          changed = true;
        }
      }
    }
    if (changed) await this.writeState(state);
  }

  async #reconcileMissingSources(state, {notify = false, save = true} = {}) {
    const catalog = this.getCatalog();
    const foundRows = [];
    for (const row of catalog.items) {
      if (row.category === "soulheart" && row.tier === "pure") continue;
      if (state.items[row.id]?.status !== "unknown") continue;
      if (!row.sourceActorId) continue;
      const actor = game.actors?.get(row.sourceActorId);
      if (!actor) continue;
      const sourceStillThere = findCollectibleOnActor(actor, row.category, {tier: row.tier});
      if (sourceStillThere) continue;
      foundRows.push(row);
    }
    if (!foundRows.length) return foundRows;
    this.#beginAction(state, t("History.ScanSources"));
    for (const row of foundRows) {
      const entry = state.items[row.id];
      entry.status = "found";
      entry.carrierId = null;
      this.#touch(entry);
      this.#pushHistory(state, "pickup", t("History.SourceMissing", {item: rowLabel(row)}));
    }
    if (save) {
      await this.#commit(state);
      if (notify) ui.notifications.info(t("Notifications.ScanFound", {count: foundRows.length}));
    }
    return foundRows;
  }

  /* -------------------------------------------- */
  /*  Campaign Manager integration                */
  /* -------------------------------------------- */

  #getPanel(root) {
    return root.querySelector(".window-content .panel[data-tab='specialItems']")
      ?? root.querySelector(".panel[data-tab='specialItems']");
  }

  #getActiveTab(app) {
    const content = app.element?.querySelector(".window-content") ?? app.element;
    const direct = [...(content?.children ?? [])].find((child) => child.matches?.(".panel.active[data-tab]"));
    return direct?.dataset.tab ?? null;
  }

  /** @param {Application} app */
  #isPrimaryDetached(app) {
    return Boolean(app?.window?.windowId && app.window.windowId === app.id);
  }

  /** @param {Application} app @param {number} delay */
  #scheduleHeightSync(app, delay) {
    const entry = this.#apps.get(app);
    if (!entry) return;
    if (entry.syncTimer !== null && entry.syncTimer !== undefined) window.clearTimeout(entry.syncTimer);
    entry.syncTimer = window.setTimeout(() => {
      entry.syncTimer = null;
      this.syncHeight(app);
    }, delay);
  }

  /**
   * Size a primary application in a detached window. Updates the application position,
   * inline screen constraints, and the popup's outer window size together.
   * @param {Application} app
   * @param {number} targetHeight
   */
  #fitDetachedWindow(app, targetHeight) {
    if (!this.#isPrimaryDetached(app)) return;
    const element = app.element;
    const win = element?.ownerDocument?.defaultView;
    if (!win || win === window) return;

    const scale = Math.max(0.1, Number(app.position.scale) || 1);
    const browserWidth = Math.max(0, (win.outerWidth ?? win.innerWidth) - win.innerWidth);
    const browserHeight = Math.max(0, (win.outerHeight ?? win.innerHeight) - win.innerHeight);
    const screenWidth = Number(win.screen?.availWidth ?? win.screen?.width ?? win.innerWidth);
    const screenHeight = Number(win.screen?.availHeight ?? win.screen?.height ?? win.innerHeight);
    const maxInnerWidth = Math.max(1, screenWidth - browserWidth);
    const maxInnerHeight = Math.max(1, screenHeight - browserHeight);

    const rect = element.getBoundingClientRect();
    const configuredWidth = Number(app.options?.position?.width);
    const positionWidth = Number(app.position.width);
    const currentWidth = Number.isFinite(configuredWidth) && configuredWidth > 0
      ? configuredWidth
      : (Number.isFinite(positionWidth) && positionWidth > 0 ? positionWidth : rect.width / scale);
    const computedStyle = win.getComputedStyle(element);
    const minHeight = Number.parseFloat(computedStyle.minHeight) || 0;
    const desiredWidth = Math.max(1, Math.min(currentWidth, maxInnerWidth / scale));
    const desiredHeight = Math.max(minHeight, Math.min(targetHeight, maxInnerHeight / scale));
    const outerWidth = Math.max(1, Math.round(desiredWidth * scale + browserWidth));
    const outerHeight = Math.max(1, Math.round(desiredHeight * scale + browserHeight));
    const expectedMaxWidth = `min(${maxInnerWidth / scale}px, 100vw)`;
    const expectedMaxHeight = `min(${maxInnerHeight / scale}px, 100vh)`;

    const needsResize = Math.abs(win.innerWidth - desiredWidth * scale) > 1
      || Math.abs(win.innerHeight - desiredHeight * scale) > 1;
    const positionHeight = Number(app.position.height);
    const needsPosition = Math.abs(rect.height - desiredHeight * scale) > 1
      || Math.abs(rect.width - desiredWidth * scale) > 1
      || Math.abs(Number(app.position.width) - desiredWidth) > 1
      || !Number.isFinite(positionHeight) || Math.abs(positionHeight - desiredHeight) > 1
      || Math.abs(Number(app.position.left) || 0) > 1
      || Math.abs(Number(app.position.top) || 0) > 1
      || element.style.maxWidth !== expectedMaxWidth
      || element.style.maxHeight !== expectedMaxHeight;

    const apply = () => {
      if (!element.isConnected || element.ownerDocument?.defaultView !== win
        || !this.#isPrimaryDetached(app)) return;
      Object.assign(element.style, {maxWidth: "", maxHeight: ""});
      app.setPosition({width: desiredWidth, height: desiredHeight, left: 0, top: 0});
      Object.assign(element.style, {maxWidth: expectedMaxWidth, maxHeight: expectedMaxHeight});
    };

    if (!needsResize && !needsPosition) return;
    if (needsResize) {
      const onResize = () => apply();
      win.addEventListener("resize", onResize);
      window.setTimeout(() => {
        if (!win.closed) win.removeEventListener("resize", onResize);
      }, 1500);
    }
    Object.assign(element.style, {maxWidth: "", maxHeight: ""});
    if (needsResize) win.resizeTo(outerWidth, outerHeight);
    apply();
    if (needsResize) {
      window.setTimeout(apply, 100);
      window.setTimeout(apply, 400);
    }
  }

  async attach(app) {
    if (app?.id !== MANAGER_ID || !app.element) return;
    const panel = this.#getPanel(app.element);
    if (!panel) return;

    let entry = this.#apps.get(app);
    if (!entry) {
      entry = {abort: null, baseHeight: null, renderToken: 0, syncTimer: null};
      this.#apps.set(app, entry);
    }
    if (entry.syncTimer !== null && entry.syncTimer !== undefined) {
      window.clearTimeout(entry.syncTimer);
      entry.syncTimer = null;
    }
    entry.abort?.abort();
    entry.abort = new AbortController();
    const {signal} = entry.abort;
    const root = app.element;
    if (!entry.baseHeight && !app.minimized) {
      const height = root.getBoundingClientRect().height;
      if (height > 0) entry.baseHeight = height;
    }

    root.addEventListener("click", (event) => this.#onClick(app, event), {capture: true, signal});
    root.addEventListener("change", (event) => this.#onChange(app, event), {capture: true, signal});
    root.addEventListener("input", (event) => this.#onInput(app, event), {capture: true, signal});
    root.addEventListener("dragover", (event) => this.#onDragOver(app, event), {capture: true, signal});
    root.addEventListener("drop", (event) => this.#onDrop(app, event), {capture: true, signal});
    root.addEventListener("toggle", (event) => this.#onToggle(app, event), {capture: true, signal});

    await this.renderPanel(app);
    this.syncHeight(app);
    this.#settleHeight(app);
  }

  #settleHeight(app) {
    for (const delay of [0, 120, 350]) {
      window.setTimeout(() => {
        if (app?.id === MANAGER_ID && app.element?.isConnected) this.syncHeight(app);
      }, delay);
    }
  }

  refreshOpenManager() {
    if (!game.user?.isGM) return;
    const app = foundry.applications.instances.get(MANAGER_ID);
    if (!app?.rendered || !app.element?.isConnected) return;
    if (!this.#getPanel(app.element)) return;
    if (!this.#apps.has(app)) {
      void this.attach(app);
      return;
    }
    void this.renderPanel(app).then(() => this.syncHeight(app));
  }

  syncHeight(app) {
    if (app?.id !== MANAGER_ID || !app.element?.isConnected || app.minimized) return;
    const entry = this.#apps.get(app);
    if (!entry) return;
    if (!entry.baseHeight) {
      const height = app.element.getBoundingClientRect().height;
      if (height > 0) entry.baseHeight = height;
    }
    if (!entry.baseHeight) return;

    const activeTab = this.#getActiveTab(app);
    const isCollectibles = activeTab === "specialItems";
    const isResearch = activeTab === "research"
      && Boolean(app.element.querySelector(".panel[data-tab='research'] .bob-research-manager"));
    const isTall = isCollectibles || isResearch;

    if (this.#isPrimaryDetached(app)) {
      this.#fitDetachedWindow(app, isTall ? entry.baseHeight * 2 : entry.baseHeight);
      return;
    }

    if (!isTall) {
      if (app.position.height !== "auto") app.setPosition({ height: "auto" });
      return;
    }

    const target = isTall
      ? Math.max(entry.baseHeight, Math.min(entry.baseHeight * 2, Math.max(640, window.innerHeight - 60)))
      : entry.baseHeight;
    const current = app.element.getBoundingClientRect().height;
    const positionHeight = Number(app.position?.height);
    const alreadySized = Number.isFinite(positionHeight) && Math.abs(positionHeight - target) <= 1;
    if (Math.abs(current - target) > 1 && !alreadySized) app.setPosition({height: target});
  }

  async renderPanel(app) {
    const panel = this.#getPanel(app.element);
    if (!panel) return;
    const entry = this.#apps.get(app);
    if (!entry) return;
    const token = ++entry.renderToken;

    const catalog = this.getCatalog();
    if (!catalog.ok) return;

    const state = this.getState(catalog);
    const derived = deriveState(catalog, state);
    const campaign = game.settings.get(BOB_MODULE_ID, "campaign");
    const party = getPartyPlain();
    const actorsById = new Map((game.actors?.contents ?? []).map((actor) => [actor.id, actor]));

    let activeChapter = Number.isInteger(app?.data?.activeArea?.chapter) ? app.data.activeArea.chapter : null;
    if (activeChapter == null && app?.data?.areas) {
      const accessible = Object.values(app.data.areas).filter((area) => area?.accessible && Number.isInteger(area.chapter));
      if (accessible.length) activeChapter = Math.max(...accessible.map((area) => area.chapter));
    }
    const ui = {...this.ui, currentOnly: this.ui.currentOnly && activeChapter != null};
    const view = buildView({
      catalog,
      state,
      derived,
      ui,
      campaign,
      party,
      actorsById,
      activeChapter,
      i18n: game.i18n
    });

    let html;
    try {
      html = await foundry.applications.handlebars.renderTemplate(TEMPLATE_PATHS.panel, view);
    } catch (error) {
      console.error(`${MODULE_ID} | Could not render the collectibles panel; keeping the stock tab`, error);
      return;
    }
    if (token !== entry.renderToken || !app.element?.isConnected) return;

    const oldBody = panel.querySelector(".bcol-body");
    const scrollTop = oldBody?.scrollTop ?? 0;
    panel.innerHTML = html;
    const body = panel.querySelector(".bcol-body");
    if (body) {
      body.scrollTop = scrollTop;
      for (const details of body.querySelectorAll("details[data-bcol-chapter]")) {
        if (this.ui.closedChapters.has(details.dataset.bcolChapter)) details.open = false;
      }
    }
    if (this.ui.restoreSearchFocus) {
      const input = panel.querySelector("[data-bcol-search]");
      if (input) {
        input.focus();
        const end = input.value.length;
        try {
          input.setSelectionRange(end, end);
        } catch {
          // Search inputs do not support selection ranges in every browser mode.
        }
      }
      this.ui.restoreSearchFocus = false;
    }
  }

  #eventElement(target) {
    if (!target) return null;
    if (target.nodeType === 1 && typeof target.closest === "function") return target;
    return target.parentElement ?? null;
  }

  #onToggle(app, event) {
    const target = this.#eventElement(event.target);
    if (!target?.matches?.("details[data-bcol-chapter]")) return;
    const key = target.dataset.bcolChapter;
    if (!key) return;
    if (target.open) this.ui.closedChapters.delete(key);
    else this.ui.closedChapters.add(key);
  }

  #onClick(app, event) {
    const target = this.#eventElement(event.target);
    if (!target) return;
    const tabLink = target.closest("a[data-tab]");
    if (tabLink) {
      // Detached windows are also sized by other companion panels on tab clicks.
      this.#scheduleHeightSync(app, this.#isPrimaryDetached(app) ? 160 : 30);
    }
    const panel = target.closest(".bob-collectibles");
    if (!panel) return;
    const actionEl = target.closest("[data-bcol-action]");
    if (!actionEl || !panel.contains(actionEl)) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    for (const tools of panel.querySelectorAll("details.bcol-tools[open]")) tools.open = false;
    const action = actionEl.dataset.bcolAction;
    void this.#handleAction(app, action, actionEl, event).catch((error) => {
      console.error(`${MODULE_ID} | Action failed: ${action}`, error);
      ui.notifications.error(t("Notifications.ActionFailed"));
    });
  }

  #onChange(app, event) {
    const target = this.#eventElement(event.target);
    if (!target || !target.closest(".bob-collectibles")) return;
    if (target.matches("select[data-bcol-carrier]")) {
      event.stopPropagation();
      event.stopImmediatePropagation();
      void this.setCarrier(target.dataset.itemId, target.value || null);
      return;
    }
    if (target.matches("select[data-bcol-whisper-carrier]")) {
      event.stopPropagation();
      event.stopImmediatePropagation();
      void this.setWhisperCarrier(target.value || null);
      return;
    }
    if (target.matches("input[data-bcol-current]")) {
      event.stopPropagation();
      event.stopImmediatePropagation();
      this.ui.currentOnly = Boolean(target.checked);
      this.refreshOpenManager();
      return;
    }
    if (target.matches("select[data-bcol-status]")) {
      event.stopPropagation();
      event.stopImmediatePropagation();
      this.ui.status = target.value;
      this.refreshOpenManager();
      return;
    }
    if (target.matches("input[data-bcol-note]")) {
      event.stopPropagation();
      event.stopImmediatePropagation();
      void this.setNote(target.dataset.itemId, target.value ?? "");
      return;
    }
    if (target.matches("input[data-bcol-import]")) {
      event.stopPropagation();
      event.stopImmediatePropagation();
      const file = target.files?.[0];
      if (file) void this.importStateFile(file);
      target.value = "";
    }
  }

  #onInput(app, event) {
    const target = this.#eventElement(event.target);
    if (!target?.matches?.("input[data-bcol-search]")) return;
    event.stopPropagation();
    event.stopImmediatePropagation();
    const value = target.value ?? "";
    this.ui.search = value;
    this.ui.restoreSearchFocus = true;
    if (this.#searchTimer) clearTimeout(this.#searchTimer);
    this.#searchTimer = setTimeout(() => {
      this.#searchTimer = null;
      this.refreshOpenManager();
    }, 180);
  }

  #dropTarget(event) {
    return this.#eventElement(event.target)?.closest("[data-bcol-row]") ?? null;
  }

  #onDragOver(app, event) {
    const row = this.#dropTarget(event);
    if (!row) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    for (const other of row.closest(".bob-collectibles")?.querySelectorAll(".bcol-drop-hover") ?? []) {
      if (other !== row) other.classList.remove("bcol-drop-hover");
    }
    row.classList.add("bcol-drop-hover");
  }

  #onDrop(app, event) {
    const row = this.#dropTarget(event);
    if (!row) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    row.classList.remove("bcol-drop-hover");
    const raw = event.dataTransfer?.getData("text/plain") || "";
    void this.#handleDrop(row.dataset.bcolRow, raw).catch((error) => {
      console.error(`${MODULE_ID} | Drop failed`, error);
      ui.notifications.error(t("Notifications.DropFailed"));
    });
  }

  async #handleDrop(rowId, raw) {
    if (!rowId) return;
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch {
      data = raw ? {uuid: raw} : null;
    }
    if (!data?.uuid) return;
    let document;
    try {
      document = await fromUuid(data.uuid);
    } catch {
      document = null;
    }
    if (!document) return;
    const docType = data.type ?? document.documentName;

    if (docType === "Actor" || document.documentName === "Actor") {
      if (document.documentName !== "Actor" || document.type !== "character") {
        ui.notifications.warn(t("Notifications.DropActorOnly"));
        return;
      }
      await this.assignActorToRow(rowId, document.id);
      return;
    }
    if (docType === "Token" || document.documentName === "Token") {
      const actor = document.actor;
      if (!actor || actor.type !== "character") {
        ui.notifications.warn(t("Notifications.DropActorOnly"));
        return;
      }
      await this.assignActorToRow(rowId, actor.id);
      return;
    }
    if (docType === "Item" || document.documentName === "Item") {
      const item = document.item ?? document;
      const actor = item.parent;
      if (!actor || actor.documentName !== "Actor") {
        ui.notifications.warn(t("Notifications.DropOwnedItem"));
        return;
      }
      await this.bindDroppedItem(rowId, item);
    }
  }

  /* -------------------------------------------- */
  /*  UI-only actions                             */
  /* -------------------------------------------- */

  async #handleAction(app, action, element) {
    const itemId = element.dataset.itemId ?? "";
    switch (action) {
      case "set-view":
        this.ui.view = element.dataset.view ?? "ledger";
        this.refreshOpenManager();
        break;
      case "open-phantoms":
        this.ui.view = "phantoms";
        this.refreshOpenManager();
        break;
      case "open-category":
        this.ui.view = "ledger";
        this.ui.category = element.dataset.category ?? "all";
        this.refreshOpenManager();
        break;
      case "set-category":
        this.ui.category = element.dataset.category ?? "all";
        this.refreshOpenManager();
        break;
      case "undo":
        await this.undoLast();
        break;
      case "sync-effects":
        await this.syncEffectsManual();
        break;
      case "scan-sources":
        await this.scanSourcesManual();
        break;
      case "export-state":
        this.exportState();
        break;
      case "import-state":
        element.closest(".bob-collectibles")?.querySelector("input[data-bcol-import]")?.click();
        break;
      case "reset-state":
        await this.promptReset();
        break;
      case "review-legacy":
        await this.promptLegacyReview();
        break;
      case "dismiss-legacy":
        await this.dismissLegacy();
        break;
      case "mark-found":
        await this.markFound(itemId);
        break;
      case "use-soulheart":
        await this.promptSoulheart(itemId);
        break;
      case "use-soulheart-on-phantom":
        await this.promptSoulheart(itemId, element.dataset.phantomKey ?? null);
        break;
      case "return-artwork":
        await this.promptReturn(itemId, "artwork");
        break;
      case "install-gear":
        await this.promptReturn(itemId, "gear");
        break;
      case "store-remnant":
        await this.storeRemnant(itemId);
        break;
      case "take-remnant":
        await this.promptTakeRemnant(itemId);
        break;
      case "hide-remnant":
        await this.promptHideRemnant(itemId);
        break;
      case "recover-remnant":
        await this.recoverRemnant(itemId);
        break;
      case "combine-remnants":
        await this.promptCombineRemnants();
        break;
      case "sacrifice-remnant":
        await this.promptSacrificeRemnant();
        break;
      case "defy-charg":
        await this.promptDefyCharg(itemId);
        break;
      case "toggle-boss":
        await this.toggleBoss();
        break;
      case "mark-boon-used":
        await this.markBoonUsed(element.dataset.boonKey, element.dataset.actorId);
        break;
      default:
        break;
    }
  }

  /* -------------------------------------------- */
  /*  Dialogs                                     */
  /* -------------------------------------------- */

  async #confirmDialog({title, content, yesLabel, noLabel}) {
    return Boolean(await DialogV2().confirm({
      window: {title, icon: "fa-solid fa-gem"},
      content: `<div class="bob-collectibles-dialog">${content}</div>`,
      yes: {label: yesLabel ?? t("Dialogs.Confirm"), icon: "fa-solid fa-check"},
      no: {label: noLabel ?? t("Dialogs.Cancel"), icon: "fa-solid fa-xmark"},
      rejectClose: false,
      modal: true,
      position: {width: 470}
    }));
  }

  async #formDialog({title, content, confirmLabel, width = 470}) {
    return DialogV2().wait({
      window: {title, icon: "fa-solid fa-gem"},
      content: `<div class="bob-collectibles-dialog">${content}</div>`,
      buttons: [
        {
          action: "confirm",
          label: confirmLabel,
          icon: "fa-solid fa-check",
          default: true,
          callback: (event, button, dialog) => {
            const root = dialog.element;
            const data = {};
            for (const field of root.querySelectorAll("[name]")) {
              if (field.type === "checkbox") {
                if (field.dataset.bcolMulti) {
                  (data[field.name] ??= []);
                  if (field.checked) data[field.name].push(field.value);
                } else {
                  data[field.name] = field.checked;
                }
              } else {
                data[field.name] = field.value;
              }
            }
            return data;
          }
        },
        {action: "cancel", label: t("Dialogs.Cancel"), icon: "fa-solid fa-xmark", callback: () => null}
      ],
      rejectClose: false,
      modal: true,
      position: {width}
    });
  }

  /* -------------------------------------------- */
  /*  Basic item actions                          */
  /* -------------------------------------------- */

  async markFound(itemId) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[itemId];
    if (!row) return;
    const state = this.getState(catalog);
    const entry = state.items[itemId];
    if (!entry || entry.status !== "unknown") return;
    this.#beginAction(state, t("History.MarkFound", {item: rowLabel(row)}));
    entry.status = "found";
    entry.carrierId = null;
    this.#touch(entry);
    this.#pushHistory(state, "found", t("History.MarkFound", {item: rowLabel(row)}));
    await this.#commit(state);
  }

  async setCarrier(itemId, actorId) {
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    const row = catalog.byId?.[itemId];
    const entry = state.items?.[itemId];
    if (!row || !entry || entry.status !== "found") return;
    const partyIds = new Set(getPartyActors().map((actor) => actor.id));
    const nextCarrier = actorId && partyIds.has(actorId) ? actorId : null;
    if (entry.carrierId === nextCarrier) return;
    const previous = entry.carrierId;
    this.#beginAction(state, t("History.SetCarrier", {item: rowLabel(row), actor: actorLabel(nextCarrier)}));
    entry.carrierId = nextCarrier;
    this.#touch(entry);
    this.#pushHistory(state, "carrier", t("History.CarrierChanged", {
      item: rowLabel(row),
      from: actorLabel(previous),
      to: actorLabel(nextCarrier)
    }));
    await this.#commit(state);
  }

  async setNote(itemId, value) {
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    const entry = state.items?.[itemId];
    if (!entry) return;
    const note = String(value ?? "").slice(0, 2000);
    if (entry.note === note) return;
    const row = catalog.byId[itemId];
    this.#beginAction(state, t("History.Note", {item: rowLabel(row)}));
    entry.note = note;
    this.#touch(entry);
    this.#pushHistory(state, "note", t("History.NoteChanged", {item: rowLabel(row)}));
    await this.#commit(state, {syncEffects: false});
  }

  async assignActorToRow(rowId, actorId) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[rowId];
    if (!row) return;
    const state = this.getState(catalog);
    const entry = state.items[rowId];
    const partyIds = new Set(getPartyActors().map((actor) => actor.id));
    if (!partyIds.has(actorId)) {
      ui.notifications.warn(t("Notifications.DropActorOnly"));
      return;
    }
    if (!["unknown", "found"].includes(entry.status)) {
      ui.notifications.warn(t("Notifications.AlreadyResolved", {item: row.itemName}));
      return;
    }
    const actorName = actorLabel(actorId);
    const wasUnknown = entry.status === "unknown";
    this.#beginAction(state, wasUnknown
      ? t("History.PickupCarrier", {item: rowLabel(row), actor: actorName})
      : t("History.SetCarrier", {item: rowLabel(row), actor: actorName}));
    if (wasUnknown) {
      entry.status = "found";
      this.#pushHistory(state, "pickup", t("History.PickupCarrier", {item: rowLabel(row), actor: actorName}));
    } else {
      this.#pushHistory(state, "carrier", t("History.CarrierChanged", {
        item: rowLabel(row),
        from: actorLabel(entry.carrierId),
        to: actorName
      }));
    }
    entry.carrierId = actorId;
    this.#touch(entry);
    await this.#commit(state);
    ui.notifications.info(t("Notifications.PickupCarrier", {item: row.itemName, actor: actorName}));
  }

  async bindDroppedItem(rowId, item) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[rowId];
    if (!row) return;
    const state = this.getState(catalog);
    const entry = state.items[rowId];
    if (!entry) return;
    if (!["unknown", "found"].includes(entry.status)) {
      ui.notifications.warn(t("Notifications.AlreadyResolved", {item: row.itemName}));
      return;
    }
    const existing = getCollectibleId(item);
    if (existing && existing !== rowId) {
      ui.notifications.warn(t("Notifications.ItemLinkedElsewhere"));
      return;
    }
    const actor = item.parent;
    const partyIds = new Set(getPartyActors().map((member) => member.id));
    const carrierId = actor?.type === "character" && partyIds.has(actor.id) ? actor.id : null;
    const wasUnknown = entry.status === "unknown";
    this.#beginAction(state, wasUnknown
      ? t("History.PickupCarrier", {item: rowLabel(row), actor: actor?.name ?? actorLabel(carrierId)})
      : t("History.SetCarrier", {item: rowLabel(row), actor: actor?.name ?? actorLabel(carrierId)}));
    await tagCollectibleItem(item, rowId);
    if (wasUnknown) {
      entry.status = "found";
      this.#pushHistory(state, "pickup", t("History.PickupCarrier", {item: rowLabel(row), actor: actor?.name ?? actorLabel(carrierId)}));
    } else {
      this.#pushHistory(state, "carrier", t("History.CarrierChanged", {
        item: rowLabel(row),
        from: actorLabel(entry.carrierId),
        to: actor?.name ?? actorLabel(carrierId)
      }));
    }
    entry.carrierId = carrierId;
    this.#touch(entry);
    await this.#commit(state);
    ui.notifications.info(t("Notifications.ItemLinked", {item: row.itemName, actor: actor?.name ?? t("Carrier.Unassigned")}));
  }

  /* -------------------------------------------- */
  /*  Soulheart actions                           */
  /* -------------------------------------------- */

  async promptSoulheart(itemId, preferredTargetKey = null) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[itemId];
    if (!row || row.category !== "soulheart") return;
    const state = this.getState(catalog);
    const entry = state.items[itemId];
    if (!entry || entry.status !== "found") return;
    const derived = deriveState(catalog, state);
    const useInfo = getSoulheartUse(catalog, state, itemId);

    if (row.tier === "pure") {
      const content = `
        <p class="bcol-dialog-summary">${escapeHtml(t("Dialogs.RestoreLife.Intro"))}</p>
        <div class="form-group">
          <label for="bcol-restore-target">${escapeHtml(t("Dialogs.RestoreLife.Target"))}</label>
          <input id="bcol-restore-target" name="target" type="text" maxlength="200" placeholder="${escapeHtml(t("Dialogs.RestoreLife.TargetPlaceholder"))}" autocomplete="off">
        </div>
        <p class="bcol-dialog-warning">${escapeHtml(t("Dialogs.RestoreLife.Warning"))}</p>`;
      const result = await this.#formDialog({
        title: t("Dialogs.RestoreLife.Title"),
        content,
        confirmLabel: t("Actions.RestoreLife")
      });
      if (result) await this.useSoulheartPure(itemId, result.target ?? "");
      return;
    }

    if (row.tier === "angelic") {
      if (!useInfo.ok) {
        ui.notifications.warn(t("Notifications.DefyNotReady"));
        return;
      }
      const content = `
        <p class="bcol-dialog-summary">${escapeHtml(t("Dialogs.Defy.Intro"))}</p>
        <ul class="bcol-dialog-checks">
          ${checkItem(t("Endings.Steps.AngelicSoulheart"), true)}
          ${checkItem(t("Endings.Steps.ArtworkReturned", {returned: derived.artwork.returned, total: derived.artwork.total}), derived.ending.galleryRestored)}
          ${checkItem(t("Endings.Steps.GearsInstalled", {installed: derived.gear.installed, total: derived.gear.total}), derived.ending.clocktowerRestored)}
          ${checkItem(t("Endings.Steps.BossDefeated"), derived.ending.bossDefeated)}
        </ul>
        <p class="bcol-dialog-warning">${escapeHtml(t("Dialogs.Defy.Warning"))}</p>`;
      const confirmed = await this.#confirmDialog({
        title: t("Dialogs.Defy.Title"),
        content,
        yesLabel: t("Actions.DefyCharg")
      });
      if (confirmed) await this.useSoulheartAngelic(itemId);
      return;
    }

    const targets = useInfo.targets ?? [];
    if (!useInfo.ok || !targets.length) {
      ui.notifications.warn(this.#blockedSoulheartText(useInfo));
      return;
    }
    const campaign = this.#campaign();
    const preferred = targets.includes(preferredTargetKey)
      ? preferredTargetKey
      : targets.includes(row.phantomKey)
        ? row.phantomKey
        : targets[0];
    const targetOptions = targets.map((key) => {
      const name = this.#phantomName(key);
      const rescued = Boolean(campaign?.areas?.shore?.phantoms?.[key]?.rescued);
      const label = t("Dialogs.UsePhantom.TargetOption", {phantom: name, rank: useInfo.requiredRank})
        + (rescued ? "" : ` · ${t("Phantoms.NotRescued")}`);
      return `<option value="${escapeHtml(key)}"${key === preferred ? " selected" : ""}>${escapeHtml(label)}</option>`;
    }).join("");
    const newTotal = derived.rankUp.hpBonus + useInfo.hp;
    const content = `
      <p class="bcol-dialog-summary">${escapeHtml(t("Dialogs.UsePhantom.Intro", {
        item: row.itemName,
        from: useInfo.requiredRank,
        to: useInfo.nextRank
      }))}</p>
      <div class="form-group">
        <label for="bcol-phantom-target">${escapeHtml(t("Dialogs.UsePhantom.Target"))}</label>
        <select id="bcol-phantom-target" name="phantomKey">${targetOptions}</select>
      </div>
      <p class="hint">${escapeHtml(t("Dialogs.UsePhantom.RuleHint", {rank: useInfo.requiredRank}))}</p>
      <ul class="bcol-dialog-checks">
        ${checkItem(t("Dialogs.UsePhantom.Effect", {hp: useInfo.hp}), true)}
        ${checkItem(t("Dialogs.UsePhantom.NewTotal", {hp: newTotal, maxHp: derived.rankUp.maxHp}), true)}
      </ul>
      <p class="bcol-dialog-warning">${escapeHtml(t("Dialogs.UsePhantom.Warning"))}</p>`;
    const result = await this.#formDialog({
      title: t("Dialogs.UsePhantom.Title"),
      content,
      confirmLabel: t("Actions.UseSoulheart")
    });
    if (result?.phantomKey) await this.useSoulheartOnPhantom(itemId, result.phantomKey);
  }

  #campaign() {
    try {
      return game.settings.get(BOB_MODULE_ID, "campaign");
    } catch {
      return null;
    }
  }

  #blockedSoulheartText(useInfo) {
    if (useInfo.allComplete) return t("Rows.AllPhantomsComplete");
    if (useInfo.reason === "wrong-tier" && useInfo.targetKey && useInfo.requiredRank != null) {
      return t("Rows.TargetWrongRank", {
        phantom: this.#phantomName(useInfo.targetKey),
        rank: useInfo.requiredRank
      });
    }
    return t("Rows.NeedsPhantomRank", {rank: useInfo.requiredRank ?? 0});
  }

  async useSoulheartOnPhantom(itemId, targetKey) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[itemId];
    if (!row || !isRankUpRow(row)) return;
    const state = this.getState(catalog);
    const entry = state.items[itemId];
    const useInfo = getSoulheartUse(catalog, state, itemId, targetKey);
    if (!entry || !useInfo.ok) {
      ui.notifications.warn(this.#blockedSoulheartText(useInfo));
      return;
    }
    const phantomKey = useInfo.targetKey;
    const phantomName = this.#phantomName(phantomKey);
    const label = t("History.UseSoulheart", {item: row.itemName, phantom: phantomName});
    this.#beginAction(state, label);
    const removed = await removeFlaggedItem(entry.carrierId, itemId);
    if (removed) state.undo.removedItems.push(removed);
    entry.status = "used";
    entry.carrierId = null;
    entry.returnedBy = null;
    entry.usedFor = {type: "phantom", phantomKey, tier: row.tier, hp: useInfo.hp};
    this.#touch(entry);
    this.#pushHistory(state, "use-soulheart", t("History.UsedOnPhantom", {item: row.itemName, phantom: phantomName, hp: useInfo.hp}));
    const derived = deriveState(catalog, state);
    await this.#commit(state);
    if (settingEnabled(SETTING_KEYS.postChatCards)) {
      await postChatCard({
        title: t("Chat.PhantomTitle", {phantom: phantomName}),
        icon: "fa-solid fa-heart-pulse",
        intro: escapeHtml(t("Chat.PhantomIntro", {phantom: phantomName, rank: useInfo.nextRank})),
        lines: [
          escapeHtml(t("Chat.PhantomLineHp", {hp: useInfo.hp})),
          escapeHtml(t("Chat.PhantomLineTotal", {hp: derived.rankUp.hpBonus, maxHp: derived.rankUp.maxHp}))
        ],
        tone: "milestone"
      });
    }
    ui.notifications.info(t("Notifications.SoulheartUsed", {phantom: phantomName, hp: useInfo.hp}));
  }

  async useSoulheartPure(itemId, target = "") {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[itemId];
    if (!row || row.tier !== "pure") return;
    const state = this.getState(catalog);
    const entry = state.items[itemId];
    if (!entry || entry.status !== "found") return;
    this.#beginAction(state, t("History.UseRestoreLife", {item: row.itemName}));
    const removed = await removeFlaggedItem(entry.carrierId, itemId);
    if (removed) state.undo.removedItems.push(removed);
    entry.status = "used";
    entry.carrierId = null;
    entry.usedFor = {type: "restore-life", target: String(target ?? "").slice(0, 200)};
    this.#touch(entry);
    this.#pushHistory(state, "restore-life", t("History.UsedRestoreLife", {item: row.itemName, target: target || t("Rows.UnnamedTarget")}));
    await this.#commit(state);
    if (settingEnabled(SETTING_KEYS.postChatCards)) {
      await postChatCard({
        title: t("Chat.RestoreLifeTitle"),
        icon: "fa-solid fa-heart-pulse",
        intro: escapeHtml(t("Chat.RestoreLifeIntro")),
        lines: target ? [escapeHtml(t("Chat.RestoreLifeTarget", {target}))] : [],
        tone: "milestone"
      });
    }
    ui.notifications.info(t("Notifications.RestoreLifeUsed"));
  }

  async promptDefyCharg(itemId) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[itemId];
    if (!row || row.tier !== "angelic") return;
    await this.promptSoulheart(itemId);
  }

  async useSoulheartAngelic(itemId) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[itemId];
    if (!row || row.tier !== "angelic") return;
    const state = this.getState(catalog);
    const entry = state.items[itemId];
    const useInfo = getSoulheartUse(catalog, state, itemId);
    if (!entry || entry.status !== "found" || !useInfo.ok) {
      ui.notifications.warn(t("Notifications.DefyNotReady"));
      return;
    }
    this.#beginAction(state, t("History.UseDefyCharg", {item: row.itemName}));
    const removed = await removeFlaggedItem(entry.carrierId, itemId);
    if (removed) state.undo.removedItems.push(removed);
    entry.status = "used";
    entry.carrierId = null;
    entry.usedFor = {type: "defy-charg"};
    this.#touch(entry);
    this.#pushHistory(state, "defy-charg", t("History.UsedDefyCharg"));
    await this.#commit(state);
    if (settingEnabled(SETTING_KEYS.postChatCards)) {
      await postChatCard({
        title: t("Chat.DefyTitle"),
        icon: "fa-solid fa-hands-bound",
        intro: escapeHtml(t("Chat.DefyIntro")),
        tone: "milestone"
      });
    }
    ui.notifications.info(t("Notifications.DefyUsed"));
  }

  /* -------------------------------------------- */
  /*  Artwork and gear actions                    */
  /* -------------------------------------------- */

  async promptReturn(itemId, category) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[itemId];
    if (!row || row.category !== category) return;
    const state = this.getState(catalog);
    const entry = state.items[itemId];
    if (!entry || entry.status !== "found") return;
    const party = getPartyActors();
    if (!party.length) {
      ui.notifications.warn(t("Notifications.NoParty"));
      return;
    }
    const derived = deriveState(catalog, state);
    const count = category === "artwork" ? derived.artwork : derived.gear;
    const isFinal = count.returned + 1 >= count.total;
    const partyPlain = party.map((actor) => ({id: actor.id, name: actor.name}));
    const defaultActor = entry.carrierId && partyPlain.some((actor) => actor.id === entry.carrierId)
      ? entry.carrierId
      : partyPlain[0].id;
    const isArtwork = category === "artwork";
    const finalKey = isArtwork ? "Dialogs.FinalReturn.Artwork" : "Dialogs.FinalReturn.Gear";
    const normalKey = isArtwork ? "Dialogs.ReturnArtwork" : "Dialogs.InstallGear";
    const content = `
      <p class="bcol-dialog-summary">${escapeHtml(t(normalKey, {item: row.itemName, area: row.areaLabel}))}</p>
      <div class="form-group">
        <label for="bcol-return-actor">${escapeHtml(t(isArtwork ? "Dialogs.ReturnedBy" : "Dialogs.InstalledBy"))}</label>
        <select id="bcol-return-actor" name="actorId">${actorSelectOptions(partyPlain, defaultActor)}</select>
      </div>
      <p class="bcol-dialog-warning">${escapeHtml(t(finalKey))}</p>`;
    const result = await this.#formDialog({
      title: isArtwork ? t("Actions.ReturnArtwork") : t("Actions.InstallGear"),
      content,
      confirmLabel: isArtwork ? t("Actions.ReturnArtwork") : t("Actions.InstallGear")
    });
    if (result?.actorId) await this.returnCollectible(itemId, result.actorId, category);
  }

  async returnCollectible(itemId, actorId, category) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[itemId];
    if (!row || row.category !== category) return;
    const state = this.getState(catalog);
    const entry = state.items[itemId];
    if (!entry || entry.status !== "found") return;
    const partyIds = new Set(getPartyActors().map((actor) => actor.id));
    if (!partyIds.has(actorId)) {
      ui.notifications.warn(t("Notifications.NoParty"));
      return;
    }
    const boonKey = boonKeyForCategory(category);
    const isArtwork = category === "artwork";
    const beforeDerived = deriveState(catalog, state);
    const beforeCount = isArtwork ? beforeDerived.artwork.returned : beforeDerived.gear.installed;
    const total = isArtwork ? beforeDerived.artwork.total : beforeDerived.gear.total;
    const returnedNow = beforeCount + 1;
    const isFinal = returnedNow >= total;
    const label = isArtwork
      ? t("History.ReturnArtwork", {item: row.itemName, actor: actorLabel(actorId)})
      : t("History.InstallGear", {item: row.itemName, actor: actorLabel(actorId)});
    this.#beginAction(state, label);
    const removed = await removeFlaggedItem(entry.carrierId, itemId);
    if (removed) state.undo.removedItems.push(removed);
    entry.status = isArtwork ? "returned" : "installed";
    entry.carrierId = null;
    entry.returnedBy = actorId;
    this.#touch(entry);

    const boon = state.boons[boonKey];
    let minorRecipientId = null;
    let moderateActivated = false;

    if (isFinal) {
      boon.minor = [];
      boon.moderate = true;
      moderateActivated = true;
      this.#pushHistory(state, isArtwork ? "return-artwork" : "install-gear", label);
    } else if (!boon.moderate) {
      if (!boon.minor.includes(actorId)) {
        minorRecipientId = actorId;
      } else {
        const eligible = getPartyActors().find((actor) => !boon.minor.includes(actor.id));
        minorRecipientId = eligible?.id ?? null;
      }
      if (minorRecipientId) boon.minor.push(minorRecipientId);
      this.#pushHistory(state, isArtwork ? "return-artwork" : "install-gear", label);
    } else {
      this.#pushHistory(state, isArtwork ? "return-artwork" : "install-gear", label);
    }

    let xpResults = [];
    let pureRow = null;
    let milestoneAwarded = false;
    if (isFinal) {
      pureRow = catalog.items.find((candidate) => candidate.category === "soulheart" && candidate.tier === "pure" && candidate.unlock === (isArtwork ? "artwork" : "gear")) ?? null;
      const milestoneKey = isArtwork ? "artwork13" : "gear13";
      state.milestones ??= {artwork13: {xpAwarded: false}, gear13: {xpAwarded: false}};
      state.milestones[milestoneKey] ??= {xpAwarded: false};
      if (settingEnabled(SETTING_KEYS.awardMilestoneXP) && !state.milestones[milestoneKey].xpAwarded) {
        try {
          xpResults = await awardPartyXP(DEFAULT_LEVEL_XP);
          if (xpResults.length) {
            state.milestones[milestoneKey].xpAwarded = true;
            state.undo.xp.push(...xpResults.map((result) => ({...result})));
            milestoneAwarded = true;
          }
        } catch (error) {
          console.error(`${MODULE_ID} | Could not award milestone XP`, error);
          ui.notifications.warn(t("Notifications.XpFailed"));
        }
      }
    }

    const derived = deriveState(catalog, state);
    await this.#commit(state);

    if (settingEnabled(SETTING_KEYS.postChatCards)) {
      if (isFinal) {
        const favorTitle = isArtwork ? "Chat.GalleryTitle" : "Chat.ClocktowerTitle";
        const favorLines = [];
        if (isArtwork) {
          favorLines.push(escapeHtml(t("Chat.GalleryLineShelyn")));
        } else {
          favorLines.push(escapeHtml(t("Chat.ClocktowerLinePharasma")));
        }
        if (pureRow) {
          favorLines.push(t("Chat.PureSoulheartLine", {link: pageLinkFromRow(pureRow)}));
        }
        if (milestoneAwarded) {
          favorLines.push(escapeHtml(t("Chat.XpLine", {xp: DEFAULT_LEVEL_XP, xpTotal: xpResults.map((r) => r.after).join(", ")})));
        } else if (settingEnabled(SETTING_KEYS.awardMilestoneXP)) {
          favorLines.push(escapeHtml(t("Chat.XpAlreadyLine", {xp: DEFAULT_LEVEL_XP})));
        } else {
          favorLines.push(escapeHtml(t("Chat.XpManualLine", {xp: DEFAULT_LEVEL_XP})));
        }
        if (settingEnabled(SETTING_KEYS.applyEffects)) {
          favorLines.push(escapeHtml(t("Chat.EffectsAppliedLine")));
        }
        await postChatCard({
          title: t(favorTitle),
          icon: isArtwork ? "fa-solid fa-palette" : "fa-solid fa-gear",
          intro: escapeHtml(t("Chat.FinalIntro", {count: total})),
          lines: favorLines,
          tone: "milestone"
        });
      } else {
        const lines = [];
        if (minorRecipientId) {
          lines.push(escapeHtml(t("Chat.MinorBoonGranted", {
            boon: t(isArtwork ? "Boons.shelyn.MinorTitle" : "Boons.pharasma.MinorTitle"),
            actor: actorLabel(minorRecipientId)
          })));
        } else if (boon.moderate) {
          lines.push(escapeHtml(t("Chat.ModerateAlready")));
        } else {
          lines.push(escapeHtml(t("Chat.NoMinorBoon")));
        }
        await postChatCard({
          title: isArtwork ? t("Chat.ArtworkTitle") : t("Chat.GearTitle"),
          icon: isArtwork ? "fa-solid fa-palette" : "fa-solid fa-gear",
          intro: escapeHtml(t("Chat.ReturnIntro", {item: row.itemName, actor: actorLabel(actorId), count: returnedNow, total})),
          lines,
          tone: "milestone"
        });
      }
    }
    ui.notifications.info(isArtwork
      ? t("Notifications.ArtworkReturned", {count: returnedNow, total})
      : t("Notifications.GearInstalled", {count: returnedNow, total}));
  }

  /* -------------------------------------------- */
  /*  Vile remnant actions                        */
  /* -------------------------------------------- */

  #itemSyncQueue = Promise.resolve();

  #enqueueItemSync(task) {
    const run = this.#itemSyncQueue.then(task, task);
    this.#itemSyncQueue = run.catch(() => {});
    return run;
  }

  async #createRemnantItem(row) {
    const reliquary = this.findReliquaryActor();
    if (!reliquary) return null;
    let data = null;
    const sourceActor = row.sourceActorId ? game.actors?.get(row.sourceActorId) : null;
    if (sourceActor) {
      const sourceItem = (row.sourceItemId ? sourceActor.items?.get?.(row.sourceItemId) : null)
        ?? findCollectibleOnActor(sourceActor, "remnant")
        ?? sourceActor.items?.find?.((item) => /^vile remnant\b/i.test(item.name ?? ""));
      if (sourceItem) data = sourceItem.toObject();
    }
    if (!data) {
      for (const actor of game.actors?.contents ?? []) {
        const item = actor.items?.find?.((candidate) => /^vile remnant\b/i.test(candidate.name ?? "") && !getManagedEffectKind(candidate));
        if (item) {
          data = item.toObject();
          break;
        }
      }
    }
    if (!data) return null;
    data._id = foundry.utils.randomID();
    data.flags ??= {};
    data.flags[FLAG_SCOPE] = {...(data.flags[FLAG_SCOPE] ?? {}), collectibleId: row.id};
    delete data._stats;
    return restoreRemovedItem({actorId: reliquary.id, itemId: data._id, itemData: data});
  }

  async storeRemnant(itemId) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[itemId];
    if (!row || row.category !== "remnant") return;
    const state = this.getState(catalog);
    const entry = state.items?.[itemId];
    if (!entry || entry.status !== "found") return;
    const reliquary = this.#reliquaryState(state, catalog);
    if (!reliquary.available) {
      ui.notifications.warn(t("Notifications.ReliquaryUnavailable"));
      return;
    }
    if (reliquary.full) {
      ui.notifications.warn(t("Notifications.ReliquaryFull", {stored: reliquary.stored, capacity: reliquary.capacity}));
      return;
    }
    this.#beginAction(state, t("History.StoreRemnant", {item: row.itemName}));
    const previousState = clone(state.undo.state);
    const previousCarrierId = entry.carrierId;
    entry.status = "stored";
    entry.carrierId = null;
    this.#touch(entry);
    this.#pushHistory(state, "remnant-store", t("History.StoredRemnant", {item: rowLabel(row)}));
    await this.writeState(state);
    try {
      const reliquaryActor = reliquary.actor;
      if (reliquaryActor) {
        let located = findFlaggedItem(itemId, previousCarrierId);
        if (!located && previousCarrierId) {
          const carrier = game.actors?.get(previousCarrierId);
          const candidate = carrier ? findCollectibleOnActor(carrier, "remnant") : null;
          if (candidate && !getCollectibleId(candidate)) {
            await tagCollectibleItem(candidate, itemId);
            located = {actor: carrier, item: candidate};
          }
        }
        if (!located && reliquaryActor.items?.find?.((item) => getCollectibleId(item) === itemId)) {
          located = {actor: reliquaryActor, item: reliquaryActor.items.find((item) => getCollectibleId(item) === itemId)};
        }
        let moved = false;
        if (located?.actor?.id === reliquaryActor.id) {
          moved = true;
        } else if (located?.item) {
          const moveRecord = await moveItemToActor(located.item, reliquaryActor);
          if (moveRecord) {
            state.undo.movedItems.push(moveRecord);
            moved = true;
          }
        } else {
          const created = await this.#createRemnantItem(row);
          if (created) {
            state.undo.movedItems.push({
              fromActorId: null,
              toActorId: reliquaryActor.id,
              itemId: created.id,
              itemData: created.toObject()
            });
            moved = true;
          }
        }
        if (!moved) ui.notifications.warn(t("Notifications.ReliquaryItemMissing", {item: row.itemName}));
      } else {
        ui.notifications.warn(t("Notifications.ReliquaryActorMissing"));
      }
    } catch (error) {
      await this.writeState(previousState);
      throw error;
    }
    await this.#commit(state, {syncEffects: false});
  }

  async promptTakeRemnant(itemId) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[itemId];
    if (!row || row.category !== "remnant") return;
    const state = this.getState(catalog);
    const entry = state.items?.[itemId];
    if (!entry || entry.status !== "stored" || state.remnants.combined) return;
    const party = getPartyPlain();
    if (!party.length) {
      ui.notifications.warn(t("Notifications.NoParty"));
      return;
    }
    const content = `
      <p class="bcol-dialog-summary">${escapeHtml(t("Dialogs.TakeRemnant.Intro", {item: rowLabel(row)}))}</p>
      <div class="form-group">
        <label for="bcol-remnant-carrier">${escapeHtml(t("Dialogs.TakeRemnant.Carrier"))}</label>
        <select id="bcol-remnant-carrier" name="carrierId">${actorSelectOptions(party, entry.carrierId)}</select>
      </div>`;
    const result = await this.#formDialog({
      title: t("Dialogs.TakeRemnant.Title"),
      content,
      confirmLabel: t("Actions.TakeRemnant")
    });
    if (result?.carrierId) await this.takeRemnant(itemId, result.carrierId);
  }

  async takeRemnant(itemId, targetActorId = null) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[itemId];
    if (!row || row.category !== "remnant") return;
    const state = this.getState(catalog);
    const entry = state.items?.[itemId];
    if (!entry || entry.status !== "stored" || state.remnants.combined) return;
    const partyActors = getPartyActors();
    const target = targetActorId
      ? partyActors.find((actor) => actor.id === targetActorId) ?? null
      : null;
    if (targetActorId && !target) {
      ui.notifications.warn(t("Notifications.DropActorOnly"));
      return;
    }
    const reliquaryActor = this.findReliquaryActor();
    this.#beginAction(state, t("History.TakeRemnant", {item: row.itemName}));
    const previousState = clone(state.undo.state);
    entry.status = "found";
    entry.carrierId = target?.id ?? null;
    this.#touch(entry);
    this.#pushHistory(state, "remnant-take", t("History.TookRemnant", {item: rowLabel(row)}));
    await this.writeState(state);
    try {
      let moved = false;
      if (target) {
        const located = findFlaggedItem(itemId, reliquaryActor?.id ?? target.id);
        if (located?.item) {
          if (located.actor.id === target.id) {
            moved = true;
          } else {
            const moveRecord = await moveItemToActor(located.item, target);
            if (moveRecord) {
              state.undo.movedItems.push(moveRecord);
              moved = true;
            }
          }
        }
        if (!moved) ui.notifications.warn(t("Notifications.ReliquaryTakeItemMissing", {item: row.itemName}));
      }
    } catch (error) {
      await this.writeState(previousState);
      throw error;
    }
    await this.#commit(state, {syncEffects: false});
  }

  async #applyManualReliquaryStore(rowId) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[rowId];
    if (!row || row.category !== "remnant") return;
    const state = this.getState(catalog);
    const entry = state.items?.[rowId];
    if (!entry || !["unknown", "found"].includes(entry.status)) return;
    entry.status = "stored";
    entry.carrierId = null;
    this.#touch(entry);
    this.#pushHistory(state, "remnant-store", t("History.StoredRemnant", {item: rowLabel(row)}));
    state.undo = null;
    await this.#commit(state, {syncEffects: false});
  }

  async #applyManualReliquaryTake(rowId, item = null) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[rowId];
    if (!row || row.category !== "remnant") return;
    const state = this.getState(catalog);
    const entry = state.items?.[rowId];
    if (!entry || entry.status !== "stored") return;
    const actor = item?.parent?.documentName === "Actor" ? item.parent : null;
    const partyIds = new Set(getPartyActors().map((actorEntry) => actorEntry.id));
    const carrierId = actor?.type === "character" && partyIds.has(actor.id) ? actor.id : null;
    entry.status = "found";
    entry.carrierId = carrierId;
    this.#touch(entry);
    this.#pushHistory(state, "remnant-take", actor
      ? t("History.TookRemnantManual", {item: rowLabel(row), actor: actor.name})
      : t("History.TookRemnant", {item: rowLabel(row)}));
    state.undo = null;
    await this.#commit(state, {syncEffects: false});
  }

  #consumePendingReliquaryRemoval(rowId) {
    const before = this.pendingReliquaryRemovals.length;
    this.pendingReliquaryRemovals = this.pendingReliquaryRemovals.filter((pending) => pending.rowId !== rowId);
    return this.pendingReliquaryRemovals.length !== before;
  }

  async #flushPendingReliquaryRemoval(pending) {
    const index = this.pendingReliquaryRemovals.indexOf(pending);
    if (index < 0) return;
    this.pendingReliquaryRemovals.splice(index, 1);
    await this.#applyManualReliquaryTake(pending.rowId, null);
  }

  async promptHideRemnant(itemId) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[itemId];
    const state = this.getState(catalog);
    const entry = state.items?.[itemId];
    if (!row || row.category !== "remnant" || entry?.status !== "found" || state.remnants.combined) return;
    const confirmed = await this.#confirmDialog({
      title: t("Dialogs.HideRemnant.Title"),
      content: `<p class="bcol-dialog-summary">${escapeHtml(t("Dialogs.HideRemnant.Intro", {item: rowLabel(row)}))}</p><p class="bcol-dialog-warning">${escapeHtml(t("Dialogs.HideRemnant.Warning"))}</p>`,
      yesLabel: t("Actions.HideRemnant")
    });
    if (confirmed) await this.hideRemnant(itemId);
  }

  async hideRemnant(itemId) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[itemId];
    const state = this.getState(catalog);
    const entry = state.items?.[itemId];
    if (!row || row.category !== "remnant" || entry?.status !== "found" || state.remnants.combined) return;
    this.#beginAction(state, t("History.HideRemnant", {item: row.itemName}));
    entry.status = "hidden";
    entry.carrierId = null;
    this.#touch(entry);
    this.#pushHistory(state, "remnant-hide", t("History.HiddenRemnant", {item: rowLabel(row)}));
    await this.#commit(state, {syncEffects: false});
  }

  async recoverRemnant(itemId) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[itemId];
    const state = this.getState(catalog);
    const entry = state.items?.[itemId];
    if (!row || row.category !== "remnant" || entry?.status !== "hidden" || state.remnants.combined) return;
    this.#beginAction(state, t("History.RecoverRemnant", {item: row.itemName}));
    entry.status = "found";
    entry.carrierId = null;
    this.#touch(entry);
    this.#pushHistory(state, "remnant-recover", t("History.RecoveredRemnant", {item: rowLabel(row)}));
    await this.#commit(state, {syncEffects: false});
  }

  async promptCombineRemnants() {
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    const derived = deriveState(catalog, state);
    if (!derived.remnant.canCombine) {
      ui.notifications.warn(t("Notifications.CannotCombine"));
      return;
    }
    const content = `
      <p class="bcol-dialog-summary">${escapeHtml(t("Dialogs.Combine.Intro"))}</p>
      <ul class="bcol-dialog-checks">
        ${checkItem(t("Endings.Steps.AllRemnants", {found: derived.remnant.foundCount, total: derived.remnant.total}), true)}
      </ul>
      <p class="bcol-dialog-warning">${escapeHtml(t("Dialogs.Combine.Warning"))}</p>`;
    const confirmed = await this.#confirmDialog({
      title: t("Dialogs.Combine.Title"),
      content,
      yesLabel: t("Actions.CombineRemnants")
    });
    if (confirmed) await this.combineRemnants();
  }

  async combineRemnants() {
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    const derived = deriveState(catalog, state);
    if (!derived.remnant.canCombine) {
      ui.notifications.warn(t("Notifications.CannotCombine"));
      return;
    }
    const rowIds = catalog.items.filter((row) => row.category === "remnant").map((row) => row.id);
    this.#beginAction(state, t("History.CombineRemnants"));
    for (const rowId of rowIds) {
      const entry = state.items[rowId];
      const removed = await removeFlaggedItem(entry.carrierId, rowId);
      if (removed) state.undo.removedItems.push(removed);
      entry.status = "combined";
      entry.carrierId = null;
      entry.usedFor = {type: "combined"};
      this.#touch(entry);
    }
    state.remnants.combined = true;
    state.remnants.combinedAt = now();
    state.remnants.combinedBy = game.user.id;
    state.remnants.sacrificed = false;
    state.remnants.sacrificedAt = null;
    state.remnants.sacrificedBy = null;
    state.remnants.whisperCarrierId = null;
    this.#pushHistory(state, "remnants-combine", t("History.CombinedRemnants"));
    await this.#commit(state, {syncEffects: false});
    if (settingEnabled(SETTING_KEYS.postChatCards)) {
      await postChatCard({
        title: t("Chat.CombinedTitle"),
        icon: "fa-solid fa-skull",
        intro: escapeHtml(t("Chat.CombinedIntro")),
        lines: [escapeHtml(t("Chat.CombinedLine")), escapeHtml(t("Chat.CombinedLineTwo"))],
        tone: "danger"
      });
    }
    ui.notifications.info(t("Notifications.RemnantsCombined"));
  }

  async promptSacrificeRemnant() {
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    const derived = deriveState(catalog, state);
    if (!derived.remnant.combined) return;
    if (derived.remnant.sacrificed) return;
    if (!derived.ending.bossDefeated) {
      ui.notifications.warn(t("RemnantBanner.NeedBoss"));
      return;
    }
    const content = `
      <p class="bcol-dialog-summary">${escapeHtml(t("Dialogs.Sacrifice.Intro"))}</p>
      <p class="bcol-dialog-warning">${escapeHtml(t("Dialogs.Sacrifice.Warning"))}</p>`;
    const confirmed = await this.#confirmDialog({
      title: t("Dialogs.Sacrifice.Title"),
      content,
      yesLabel: t("Actions.CastIntoVortex")
    });
    if (confirmed) await this.sacrificeRemnant();
  }

  async sacrificeRemnant() {
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    const derived = deriveState(catalog, state);
    if (!derived.remnant.canSacrifice) {
      ui.notifications.warn(derived.remnant.bossDefeated ? t("Notifications.CannotSacrifice") : t("RemnantBanner.NeedBoss"));
      return;
    }
    this.#beginAction(state, t("History.SacrificeRemnant"));
    state.remnants.sacrificed = true;
    state.remnants.sacrificedAt = now();
    state.remnants.sacrificedBy = game.user.id;
    state.remnants.whisperCarrierId = null;
    this.#pushHistory(state, "remnants-sacrifice", t("History.SacrificedRemnant"));
    await this.#commit(state, {syncEffects: false});
    if (settingEnabled(SETTING_KEYS.postChatCards)) {
      await postChatCard({
        title: t("Chat.SacrificedTitle"),
        icon: "fa-solid fa-fire-flame-curved",
        intro: escapeHtml(t("Chat.SacrificedIntro")),
        lines: [escapeHtml(t("Chat.SacrificedLine"))],
        tone: "milestone"
      });
    }
    ui.notifications.info(t("Notifications.RemnantSacrificed"));
  }

  async setWhisperCarrier(actorId) {
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    if (!state.remnants.combined || state.remnants.sacrificed) return;
    const partyIds = new Set(getPartyActors().map((actor) => actor.id));
    const next = actorId && partyIds.has(actorId) ? actorId : null;
    if (state.remnants.whisperCarrierId === next) return;
    const previous = state.remnants.whisperCarrierId;
    this.#beginAction(state, t("History.WhisperCarrier", {actor: actorLabel(next)}));
    state.remnants.whisperCarrierId = next;
    this.#pushHistory(state, "remnant-carrier", t("History.WhisperCarrierChanged", {
      from: actorLabel(previous),
      to: actorLabel(next)
    }));
    await this.#commit(state, {syncEffects: false});
  }

  /* -------------------------------------------- */
  /*  Ending and boons                            */
  /* -------------------------------------------- */

  async toggleBoss() {
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    const next = !state.ending.caydserrisDefeated;
    this.#beginAction(state, next ? t("History.BossDefeated") : t("History.BossUndefeated"));
    state.ending.caydserrisDefeated = next;
    this.#pushHistory(state, "boss", next ? t("History.BossDefeated") : t("History.BossUndefeated"));
    await this.#commit(state, {syncEffects: false});
  }

  async markBoonUsed(boonKey, actorId) {
    if (!BOON_KEYS.includes(boonKey)) return;
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    const boon = state.boons[boonKey];
    if (!boon || !boon.minor.includes(actorId)) return;
    const name = actorLabel(actorId);
    this.#beginAction(state, t("History.BoonUsed", {boon: t(`Boons.${boonKey}.MinorTitle`), actor: name}));
    boon.minor = boon.minor.filter((id) => id !== actorId);
    this.#pushHistory(state, "boon", t("History.BoonUsedLong", {boon: t(`Boons.${boonKey}.MinorTitle`), actor: name}));
    await this.#commit(state);
  }

  /* -------------------------------------------- */
  /*  Tools and maintenance                       */
  /* -------------------------------------------- */

  async syncEffectsManual() {
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    const derived = deriveState(catalog, state);
    try {
      const changed = await syncPartyEffects(state, derived);
      if (changed) await this.writeState(state);
      await this.#mirrorOfficial(state, catalog);
      ui.notifications.info(t("Notifications.SyncedEffects"));
      this.scheduleRefresh(0);
    } catch (error) {
      console.error(`${MODULE_ID} | Manual party effect sync failed`, error);
      ui.notifications.error(t("Notifications.EffectsFailed"));
    }
  }

  async syncPartyAfterChange() {
    if (!settingEnabled(SETTING_KEYS.applyEffects)) return;
    try {
      const catalog = this.getCatalog();
      const state = this.getState(catalog);
      const changed = await syncPartyEffects(state, deriveState(catalog, state));
      if (changed) await this.writeState(state);
      this.scheduleRefresh(80);
    } catch (error) {
      console.warn(`${MODULE_ID} | Could not sync party effects after actor change`, error);
    }
  }

  async scanSourcesManual() {
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    const found = await this.#reconcileMissingSources(state, {notify: false, save: true});
    if (!found.length) {
      ui.notifications.info(t("Notifications.ScanNone"));
      return;
    }
    ui.notifications.info(t("Notifications.ScanFound", {count: found.length}));
  }

  exportState() {
    const state = this.getState();
    const payload = {
      module: MODULE_ID,
      version: state.version,
      exportedAt: new Date().toISOString(),
      world: game.world?.id ?? null,
      state
    };
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const filename = `${MODULE_ID}-${stamp}.json`;
    const data = JSON.stringify(payload, null, 2);
    if (typeof foundry?.utils?.saveDataToFile === "function") {
      foundry.utils.saveDataToFile(data, "application/json", filename);
    } else {
      const blob = new Blob([data], {type: "application/json"});
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.dispatchEvent(new MouseEvent("click", {bubbles: true, cancelable: true, view: window}));
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    ui.notifications.info(t("Notifications.Exported"));
  }

  async importStateFile(file) {
    let payload;
    try {
      payload = JSON.parse(await file.text());
    } catch (error) {
      console.error(`${MODULE_ID} | Import file is not valid JSON`, error);
      ui.notifications.error(t("Notifications.ImportInvalid"));
      return;
    }
    const raw = payload?.state ?? payload;
    if (!raw || typeof raw !== "object" || !raw.items) {
      ui.notifications.error(t("Notifications.ImportInvalid"));
      return;
    }
    const catalog = this.getCatalog();
    const state = normalizeState(catalog, raw);
    state.legacy = null;
    state.undo = null;
    state.migrated = true;
    const confirmed = await this.#confirmDialog({
      title: t("Dialogs.Import.Title"),
      content: `<p class="bcol-dialog-summary">${escapeHtml(t("Dialogs.Import.Intro", {file: file.name}))}</p><p class="bcol-dialog-warning">${escapeHtml(t("Dialogs.Import.Warning"))}</p>`,
      yesLabel: t("Dialogs.Import.Confirm")
    });
    if (!confirmed) return;
    await this.writeState(state);
    await this.#afterPersist(state, {syncEffects: true});
    await this.writeState(state);
    ui.notifications.info(t("Notifications.Imported"));
    this.scheduleRefresh(0);
  }

  async promptReset() {
    const confirmed = await this.#confirmDialog({
      title: t("Dialogs.Reset.Title"),
      content: `<p class="bcol-dialog-summary">${escapeHtml(t("Dialogs.Reset.Intro"))}</p><p class="bcol-dialog-warning">${escapeHtml(t("Dialogs.Reset.Warning"))}</p>`,
      yesLabel: t("Dialogs.Reset.Confirm")
    });
    if (!confirmed) return;
    await this.resetState();
  }

  async resetState() {
    const catalog = this.getCatalog();
    try {
      await removeAllManagedEffects();
    } catch (error) {
      console.warn(`${MODULE_ID} | Could not remove managed effects during reset`, error);
    }
    for (const actor of game.actors?.contents ?? []) {
      for (const item of actor.items?.contents ?? []) {
        if (getCollectibleId(item)) {
          try {
            await item.unsetFlag(MODULE_ID, "collectibleId");
          } catch (error) {
            console.warn(`${MODULE_ID} | Could not clear collectible tag from ${item.name}`, error);
          }
        }
      }
    }
    const state = createEmptyState(catalog, {migrated: true, legacy: null});
    await this.writeState(state);
    await this.#afterPersist(state, {syncEffects: false});
    this.ui.closedChapters.clear();
    this.scheduleRefresh(0);
    ui.notifications.info(t("Notifications.Reset"));
  }

  async dismissLegacy() {
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    state.legacy = null;
    await this.writeState(state);
    this.scheduleRefresh(0);
  }

  async promptLegacyReview() {
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    if (!state.legacy) return;
    const legacy = state.legacy;
    const artworkRows = catalog.items.filter((row) => row.category === "artwork");
    const gearRows = catalog.items.filter((row) => row.category === "gear");
    const remnantRows = catalog.items.filter((row) => row.category === "remnant");
    const phantomNames = Object.fromEntries((catalog.phantoms ?? []).map((p) => [p.key, p.name]));

    const checkList = (name, rows) => `<div class="bcol-legacy-checks">${rows.map((row) => `
      <label class="bcol-legacy-check">
        <input type="checkbox" name="${name}" data-bcol-multi="true" value="${escapeHtml(row.id)}">
        <span>${escapeHtml(row.itemName)} <small>${escapeHtml(row.areaLabel)}</small></span>
      </label>`).join("")}</div>`;
    const phantomSelects = Object.entries(phantomNames).map(([key, name]) => `
      <div class="form-group">
        <label for="bcol-legacy-${key}">${escapeHtml(name)}</label>
        <select id="bcol-legacy-${key}" name="phantom-${key}">
          ${[0, 1, 2, 3].map((rank) => `<option value="${rank}"${rank === 0 ? " selected" : ""}>${escapeHtml(t("Legacy.RankOption", {rank}))}</option>`).join("")}
        </select>
      </div>`).join("");

    const content = `
      <p class="bcol-dialog-summary">${escapeHtml(t("Legacy.DialogIntro", {
        soulhearts: legacy.soulhearts,
        artworks: legacy.artworks,
        gears: legacy.gears,
        remnants: legacy.remnants
      }))}</p>
      <h4>${escapeHtml(t("Legacy.SoulheartsTitle"))}</h4>
      <p class="hint">${escapeHtml(t("Legacy.SoulheartsHint"))}</p>
      ${phantomSelects}
      <h4>${escapeHtml(t("Legacy.ArtworkTitle", {count: legacy.artworks}))}</h4>
      ${checkList("artwork", artworkRows)}
      <h4>${escapeHtml(t("Legacy.GearTitle", {count: legacy.gears}))}</h4>
      ${checkList("gear", gearRows)}
      <h4>${escapeHtml(t("Legacy.RemnantTitle", {count: legacy.remnants}))}</h4>
      ${checkList("remnant", remnantRows)}
      <p class="bcol-dialog-warning">${escapeHtml(t("Legacy.DialogWarning"))}</p>`;
    const result = await this.#formDialog({
      title: t("Legacy.DialogTitle"),
      content,
      confirmLabel: t("Legacy.Apply"),
      width: 620
    });
    if (result) await this.applyLegacySelection(result);
  }

  async applyLegacySelection(selection) {
    const catalog = this.getCatalog();
    const state = this.getState(catalog);
    const list = (value) => Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
    const selectedArtwork = list(selection.artwork);
    const selectedGear = list(selection.gear);
    const selectedRemnant = list(selection.remnant);
    this.#beginAction(state, t("History.Legacy"));
    for (const row of catalog.items) {
      const entry = state.items[row.id];
      if (row.category === "artwork" && selectedArtwork.includes(row.id) && entry.status === "unknown") {
        entry.status = "returned";
        entry.returnedBy = null;
        this.#touch(entry);
      } else if (row.category === "gear" && selectedGear.includes(row.id) && entry.status === "unknown") {
        entry.status = "installed";
        entry.returnedBy = null;
        this.#touch(entry);
      } else if (row.category === "remnant" && selectedRemnant.includes(row.id) && entry.status === "unknown") {
        entry.status = "found";
        entry.carrierId = null;
        this.#touch(entry);
      }
    }
    for (const key of PHANTOM_KEYS) {
      const rank = Math.max(0, Math.min(3, Math.trunc(Number(selection[`phantom-${key}`]) || 0)));
      if (!rank) continue;
      for (let index = 0; index < rank; index += 1) {
        const tier = ["standard", "greater", "major"][index];
        const row = catalog.items.find((candidate) => isRankUpRow(candidate) && candidate.phantomKey === key && candidate.tier === tier);
        if (!row) continue;
        const entry = state.items[row.id];
        if (entry.status === "unknown" || entry.status === "found") {
          entry.status = "used";
          entry.carrierId = null;
          entry.usedFor = {type: "phantom", phantomKey: key, tier, hp: tier === "standard" ? 1 : tier === "greater" ? 2 : 3};
          this.#touch(entry);
        }
      }
    }
    const after = deriveState(catalog, state);
    for (const key of BOON_KEYS) {
      const complete = key === "shelyn" ? after.artwork.complete : after.gear.complete;
      if (complete) {
        state.boons[key].minor = [];
        state.boons[key].moderate = true;
      }
    }
    state.legacy = null;
    this.#pushHistory(state, "legacy", t("History.Legacy"));
    await this.#commit(state);
    ui.notifications.info(t("Notifications.LegacyApplied"));
  }

  async undoLast() {
    const catalog = this.getCatalog();
    const current = this.getState(catalog);
    const undo = current.undo;
    if (!undo?.state) return;
    const restored = normalizeState(catalog, undo.state);
    restored.undo = null;
    restored.migrated = true;
    await this.writeState(restored);
    for (const record of [...(undo.movedItems ?? [])].reverse()) {
      try {
        await revertMovedItem(record);
      } catch (error) {
        console.warn(`${MODULE_ID} | Could not revert moved item during undo`, error);
      }
    }
    for (const record of [...(undo.removedItems ?? [])].reverse()) {
      try {
        await restoreRemovedItem(record);
      } catch (error) {
        console.warn(`${MODULE_ID} | Could not restore item during undo`, error);
      }
    }
    for (const xp of undo.xp ?? []) {
      const actor = game.actors?.get(xp.actorId);
      if (!actor) continue;
      try {
        await actor.update({"system.details.xp.value": xp.before});
      } catch (error) {
        console.warn(`${MODULE_ID} | Could not restore XP during undo`, error);
      }
    }
    restored.history = [
      ...(current.history ?? []),
      {at: now(), by: game.user.name, kind: "undo", text: t("History.Undone", {label: undo.label ?? ""})}
    ].slice(-30);
    // Pickup undo returns a row to "unknown"; remove its tag from the item so a
    // future reload does not immediately mark it found again. Stored remains tagged.
    for (const actor of game.actors?.contents ?? []) {
      for (const item of actor.items?.contents ?? []) {
        const rowId = getCollectibleId(item);
        if (!rowId) continue;
        const restoredStatus = restored.items?.[rowId]?.status;
        if (restoredStatus === "found" || restoredStatus === "stored") continue;
        try {
          await item.unsetFlag(MODULE_ID, "collectibleId");
        } catch (error) {
          console.warn(`${MODULE_ID} | Could not clear stale collectible tag during undo`, error);
        }
      }
    }
    await this.writeState(restored);
    await this.#afterPersist(restored, {syncEffects: true});
    await this.writeState(restored);
    ui.notifications.info(t("Notifications.Undone", {label: undo.label ?? ""}));
    this.scheduleRefresh(0);
  }

  /* -------------------------------------------- */
  /*  Item tracking hooks                         */
  /* -------------------------------------------- */

  onItemDeleted(item, userId) {
    return this.#enqueueItemSync(() => this.#handleItemDeleted(item, userId));
  }

  async #handleItemDeleted(item, userId) {
    if (!game.user.isActiveGM || !item?.parent) return;
    if (item.parent.documentName !== "Actor") return;
    if (isSuppressedItemDelete(item)) {
      clearSuppressedItemDelete(item);
      return;
    }
    if (getManagedEffectKind(item)) return;
    const catalog = this.getCatalog();
    const flaggedId = getCollectibleId(item);
    if (flaggedId) {
      const state = this.getState(catalog);
      const entry = state.items?.[flaggedId];
      const reliquaryId = this.findReliquaryActor()?.id ?? null;
      if (reliquaryId && item.parent.id === reliquaryId) {
        if (entry?.status === "stored") {
          const pending = {rowId: flaggedId, itemId: item.id, itemName: item.name, at: now()};
          this.pendingReliquaryRemovals.push(pending);
          this.pendingReliquaryRemovals = this.pendingReliquaryRemovals.slice(-20);
          window.setTimeout(() => {
            void this.#enqueueItemSync(() => this.#flushPendingReliquaryRemoval(pending)).catch((error) => {
              console.error(`${MODULE_ID} | Could not finish reliquary removal sync`, error);
            });
          }, RELIQUARY_TRANSFER_WINDOW);
        }
        return;
      }
      if (entry?.status === "found" && entry.carrierId === item.parent.id) {
        entry.carrierId = null;
        this.#touch(entry);
        await this.writeState(state);
      }
      return;
    }
    if (!settingEnabled(SETTING_KEYS.trackPickups)) return;
    const sourceRow = catalog.items.find((row) => row.category
      && row.sourceActorId === item.parent.id
      && (row.sourceItemId === item.id || row.itemName === item.name));
    if (!sourceRow) return;
    this.pendingPickups.push({
      rowId: sourceRow.id,
      itemName: item.name,
      byUserId: userId ?? game.user.id,
      at: now()
    });
    this.pendingPickups = this.pendingPickups.slice(-20);
    window.setTimeout(() => {
      const cutoff = now() - 5000;
      this.pendingPickups = this.pendingPickups.filter((entry) => entry.at >= cutoff);
      this.recentCreates = this.recentCreates.filter((entry) => entry.at >= cutoff);
    }, 5200);
    await this.resolvePendingPickups();
  }

  onItemCreated(item, userId) {
    return this.#enqueueItemSync(() => this.#handleItemCreated(item, userId));
  }

  async #handleItemCreated(item, userId) {
    if (!game.user.isActiveGM || !item?.parent) return;
    if (item.parent.documentName !== "Actor") return;
    if (getManagedEffectKind(item)) return;
    if (isSuppressedItemCreate(item)) {
      clearSuppressedItemCreate(item.uuid);
      return;
    }
    const catalog = this.getCatalog();
    const flaggedId = getCollectibleId(item);
    if (flaggedId) {
      const reliquaryId = this.findReliquaryActor()?.id ?? null;
      if (reliquaryId && item.parent.id === reliquaryId) {
        await this.#applyManualReliquaryStore(flaggedId);
        return;
      }
      const state = this.getState(catalog);
      const entry = state.items?.[flaggedId];
      if (entry?.status === "stored") {
        this.#consumePendingReliquaryRemoval(flaggedId);
        await this.#applyManualReliquaryTake(flaggedId, item);
        return;
      }
      if (entry?.status === "found") {
        const partyIds = new Set(getPartyActors().map((actor) => actor.id));
        const carrierId = item.parent.type === "character" && partyIds.has(item.parent.id) ? item.parent.id : null;
        if (entry.carrierId !== carrierId) {
          entry.carrierId = carrierId;
          this.#touch(entry);
          await this.writeState(state);
        }
      }
      return;
    }
    if (!settingEnabled(SETTING_KEYS.trackPickups)) return;
    this.recentCreates.push({
      item,
      itemUuid: item.uuid,
      name: item.name,
      byUserId: userId ?? game.user.id,
      at: now()
    });
    this.recentCreates = this.recentCreates.slice(-30);
    await this.resolvePendingPickups();
  }

  async resolvePendingPickups() {
    if (this.#resolvingPickups) return;
    this.#resolvingPickups = true;
    try {
      while (true) {
        let match = null;
        for (let index = 0; index < this.pendingPickups.length && !match; index += 1) {
          const pending = this.pendingPickups[index];
          const createIndex = this.recentCreates.findIndex((created) => created.name === pending.itemName
            && created.byUserId === pending.byUserId
            && Math.abs(created.at - pending.at) <= 5000);
          if (createIndex >= 0) {
            match = {pending, pendingIndex: index, created: this.recentCreates[createIndex], createIndex};
          }
        }
        if (!match) break;
        this.pendingPickups.splice(match.pendingIndex, 1);
        this.recentCreates.splice(match.createIndex, 1);
        await this.#applyPickup(match.pending, match.created.itemUuid);
      }
    } finally {
      this.#resolvingPickups = false;
    }
  }

  async #applyPickup(pending, itemUuid) {
    const catalog = this.getCatalog();
    const row = catalog.byId?.[pending.rowId];
    if (!row) return;
    const state = this.getState(catalog);
    const entry = state.items[pending.rowId];
    if (!entry || !["unknown", "found"].includes(entry.status)) return;

    let item = null;
    try {
      item = await fromUuid(itemUuid);
    } catch {
      item = null;
    }
    const actor = item?.parent?.documentName === "Actor" ? item.parent : null;
    const party = getPartyPlain();
    const carrierId = actor?.type === "character" && party.some((member) => member.id === actor.id) ? actor.id : null;
    const actorName = actor?.name ?? t("Carrier.Unassigned");
    const wasUnknown = entry.status === "unknown";

    this.#beginAction(state, t("History.PickupCarrier", {item: rowLabel(row), actor: actorName}));
    if (wasUnknown) {
      entry.status = "found";
      this.#pushHistory(state, "pickup", t("History.PickupAuto", {item: rowLabel(row), actor: actorName}));
    } else {
      this.#pushHistory(state, "carrier", t("History.CarrierChanged", {
        item: rowLabel(row),
        from: actorLabel(entry.carrierId),
        to: actorName
      }));
    }
    entry.carrierId = carrierId;
    this.#touch(entry);
    if (item) {
      try {
        await tagCollectibleItem(item, row.id);
      } catch (error) {
        console.warn(`${MODULE_ID} | Could not tag picked-up item ${row.id}`, error);
      }
    }
    await this.#commit(state, {syncEffects: false});
    ui.notifications.info(t("Notifications.PickupAuto", {item: row.itemName, actor: actorName}));
  }
}

const controller = new CollectiblesController();

function registerSettings() {
  game.settings.register(MODULE_ID, SETTING_KEYS.state, {
    name: "BOB_COLLECTIBLES.Settings.StateName",
    scope: "world",
    config: false,
    type: Object,
    default: {},
    onChange: () => controller.scheduleRefresh()
  });
  game.settings.register(MODULE_ID, SETTING_KEYS.sources, {
    name: "BOB_COLLECTIBLES.Settings.SourcesName",
    scope: "world",
    config: false,
    type: Object,
    default: {}
  });
  const booleanSettings = [
    [SETTING_KEYS.trackPickups, "TrackPickups"],
    [SETTING_KEYS.applyEffects, "ApplyEffects"],
    [SETTING_KEYS.awardMilestoneXP, "AwardMilestoneXP"],
    [SETTING_KEYS.postChatCards, "PostChatCards"],
    [SETTING_KEYS.mirrorOfficial, "MirrorOfficial"]
  ];
  for (const [key, suffix] of booleanSettings) {
    game.settings.register(MODULE_ID, key, {
      name: `BOB_COLLECTIBLES.Settings.${suffix}.Name`,
      hint: `BOB_COLLECTIBLES.Settings.${suffix}.Hint`,
      scope: "world",
      config: true,
      type: Boolean,
      default: true
    });
  }
}

function registerHooks() {
  Hooks.once("init", () => {
    registerSettings();
  });

  Hooks.once("ready", async () => {
    try {
      await foundry.applications.handlebars.loadTemplates([TEMPLATE_PATHS.panel]);
    } catch (error) {
      console.error(`${MODULE_ID} | Could not load templates`, error);
    }
    if (game.user.isGM) {
      try {
        await controller.initialize();
      } catch (error) {
        console.error(`${MODULE_ID} | Initialization failed`, error);
      }
    }
    controller.scheduleRefresh(0);
  });

  const onApplicationRender = (app) => {
    if (app?.id === MANAGER_ID) void controller.attach(app);
  };
  Hooks.on("renderApplicationV2", onApplicationRender);
  Hooks.on("renderApplication", onApplicationRender);

  Hooks.on("openDetachedWindow", (windowId) => {
    if (windowId !== MANAGER_ID) return;
    const app = foundry.applications.instances.get(MANAGER_ID);
    if (!app?.rendered) return;
    window.setTimeout(() => controller.syncHeight(app), 200);
    window.setTimeout(() => controller.syncHeight(app), 500);
    window.setTimeout(() => controller.syncHeight(app), 900);
  });

  Hooks.on("closeDetachedWindow", (windowId) => {
    if (windowId !== MANAGER_ID) return;
    const app = foundry.applications.instances.get(MANAGER_ID);
    if (!app?.rendered) return;
    window.setTimeout(() => controller.syncHeight(app), 120);
    window.setTimeout(() => controller.syncHeight(app), 400);
  });

  Hooks.on("updateSetting", (setting) => {
    if (setting?.key === `${MODULE_ID}.state` || setting?.key === `${BOB_MODULE_ID}.campaign`) {
      controller.scheduleRefresh();
    }
  });

  Hooks.on("deleteItem", (item, options, userId) => {
    if (!game.user.isActiveGM) return;
    void controller.onItemDeleted(item, userId).catch((error) => {
      console.error(`${MODULE_ID} | Item deletion tracking failed`, error);
    });
  });

  Hooks.on("createItem", (item, options, userId) => {
    if (!game.user.isActiveGM) return;
    void controller.onItemCreated(item, userId).catch((error) => {
      console.error(`${MODULE_ID} | Item creation tracking failed`, error);
    });
  });

  Hooks.on("createActor", (actor) => {
    if (!game.user.isActiveGM || actor?.type !== "character") return;
    window.setTimeout(() => void controller.syncPartyAfterChange(), 150);
  });

  Hooks.on("updateActor", (actor, changes) => {
    if (!game.user.isActiveGM) return;
    const isParty = actor?.type === "party" || actor?.id === game.actors?.party?.id;
    if (isParty) window.setTimeout(() => void controller.syncPartyAfterChange(), 150);
  });

  Hooks.on("updateJournalEntryPage", () => {
    controller.catalog = null;
    controller.scheduleRefresh(100);
  });
}

registerHooks();
