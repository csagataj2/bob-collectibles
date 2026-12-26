import {
  BOON_KEYS,
  CATEGORIES,
  CATEGORY_ICONS,
  CATEGORY_LABEL_KEYS,
  PHANTOM_KEYS,
  RANK_TIERS,
  TIERS
} from "./constants.mjs";
import {escapeHtml} from "./effects.mjs";
import {getSoulheartUse, getTierInfo, isRankUpRow} from "./state.mjs";

function pct(value, total) {
  if (!total) return 0;
  return Math.max(0, Math.min(100, Math.round((value / total) * 100)));
}

function chapterKey(row) {
  return `${row.chapterNumber}|${row.chapterLabel}`;
}

function compareRows(a, b) {
  if (a.chapterNumber !== b.chapterNumber) return a.chapterNumber - b.chapterNumber;
  const area = String(a.areaCode ?? "").localeCompare(String(b.areaCode ?? ""), undefined, {numeric: true});
  if (area !== 0) return area;
  return a.order - b.order;
}

function isRowDone(row, itemState) {
  if (!itemState) return false;
  if (row.category === "soulheart") return itemState.status === "used";
  if (row.category === "artwork") return itemState.status === "returned";
  if (row.category === "gear") return itemState.status === "installed";
  if (row.category === "remnant") return itemState.status === "combined";
  return false;
}

function statusLabelKey(category, status) {
  return `Statuses.${category}.${status}`;
}

export function buildView({
  catalog,
  state,
  derived,
  ui,
  campaign,
  party,
  actorsById = new Map(),
  activeChapter = null,
  i18n = game.i18n
}) {
  const loc = (key) => i18n.localize(`BOB_COLLECTIBLES.${key}`);
  const fmt = (key, data) => i18n.format(`BOB_COLLECTIBLES.${key}`, data);
  const phantomNames = Object.fromEntries((catalog.phantoms ?? []).map((p) => [p.key, p.name]));
  const actorName = (id) => {
    if (!id) return null;
    const fromParty = party.find((member) => member.id === id);
    if (fromParty) return fromParty.name;
    return actorsById.get(id)?.name ?? null;
  };
  const pageLink = (row) => `<a class="content-link bcol-journal-link" data-link data-uuid="${escapeHtml(row.pageUuid)}" data-id="${escapeHtml(row.pageId)}" data-type="JournalEntryPage" data-tooltip="${escapeHtml(loc("Tooltips.OpenJournal"))}"><i class="fa-solid fa-file-lines" inert></i>${escapeHtml(row.areaLabel)}</a>`;
  const genericLink = (link) => {
    if (!link) return "";
    return `<a class="content-link bcol-journal-link" data-link data-uuid="${escapeHtml(link.uuid)}" data-id="${escapeHtml(link.id)}" data-type="JournalEntryPage"><i class="fa-solid fa-file-lines" inert></i>${escapeHtml(link.label)}</a>`;
  };

  const reliquaryCampaign = campaign?.areas?.shore?.phantoms?.animender;
  const reliquaryAvailable = Boolean(reliquaryCampaign?.rescued && reliquaryCampaign?.home?.cleared);
  const reliquaryStored = derived.remnant.stored;
  const reliquaryCapacity = derived.remnant.capacity ?? 1;
  const reliquaryFull = reliquaryStored >= reliquaryCapacity;
  const reliquaryOverCapacity = reliquaryStored > reliquaryCapacity;
  const reliquaryHint = !reliquaryAvailable
    ? loc("RemnantBanner.ReliquaryUnavailable")
    : reliquaryOverCapacity
      ? fmt("RemnantBanner.ReliquaryOverCapacityHint", {stored: reliquaryStored, capacity: reliquaryCapacity})
      : reliquaryFull
        ? fmt("RemnantBanner.ReliquaryFull", {stored: reliquaryStored, capacity: reliquaryCapacity})
        : "";

  const categoryCounts = Object.fromEntries(CATEGORIES.map((category) => [
    category,
    (catalog.items ?? []).filter((row) => row.category === category).length
  ]));

  const summary = {
    soulhearts: {
      used: derived.rankUp.used,
      rankTotal: derived.rankUp.total,
      hpBonus: derived.rankUp.hpBonus,
      maxHp: derived.rankUp.maxHp,
      found: derived.soulheart.found,
      total: derived.soulheart.total,
      usedAll: derived.soulheart.used,
      pureUnlocked: derived.pure.unlocked,
      pureTotal: derived.pure.total,
      angelicFound: derived.angelic.foundOrUsed,
      hpLabel: fmt("Summary.Hp", {hp: derived.rankUp.hpBonus, maxHp: derived.rankUp.maxHp}),
      rankLabel: fmt("Summary.RankUps", {used: derived.rankUp.used, total: derived.rankUp.total}),
      footLabel: fmt("Summary.SoulheartFoot", {
        found: derived.soulheart.found,
        total: derived.soulheart.total,
        unlocked: derived.pure.unlocked,
        pureTotal: derived.pure.total
      })
    },
    artwork: {
      returned: derived.artwork.returned,
      total: derived.artwork.total,
      found: derived.artwork.found,
      remaining: derived.artwork.remaining,
      complete: derived.artwork.complete,
      pct: pct(derived.artwork.returned, derived.artwork.total),
      footLabel: derived.artwork.complete
        ? loc("Summary.GalleryRestored")
        : fmt("Summary.InHand", {found: derived.artwork.found, remaining: derived.artwork.remaining})
    },
    gears: {
      installed: derived.gear.installed,
      total: derived.gear.total,
      found: derived.gear.found,
      remaining: derived.gear.remaining,
      complete: derived.gear.complete,
      pct: pct(derived.gear.installed, derived.gear.total),
      footLabel: derived.gear.complete
        ? loc("Summary.ClocktowerRestored")
        : fmt("Summary.InHand", {found: derived.gear.found, remaining: derived.gear.remaining})
    },
    remnants: {
      foundCount: derived.remnant.foundCount,
      total: derived.remnant.total,
      found: derived.remnant.found,
      carried: derived.remnant.carriedCount,
      stored: derived.remnant.stored,
      hidden: derived.remnant.hidden,
      combined: derived.remnant.combined,
      sacrificed: derived.remnant.sacrificed,
      pct: pct(derived.remnant.foundCount, derived.remnant.total),
      stateLabel: derived.remnant.sacrificed
        ? loc("Summary.RemnantCast")
        : derived.remnant.combined
          ? loc("Summary.RemnantCombined")
          : fmt("Summary.RemnantCarried", {carried: derived.remnant.carriedCount})
    }
  };

  const activeChapterLabel = activeChapter == null
    ? null
    : (() => {
      const chapterRow = (catalog.items ?? []).find((row) => row.chapterNumber === activeChapter);
      return chapterRow?.chapterLabel ?? null;
    })();
  const searchNeedle = String(ui.search ?? "").trim().toLowerCase();
  const hasFilters = ui.category !== "all" || ui.status !== "all" || searchNeedle.length > 0 || Boolean(ui.currentOnly);

  const carrierOptions = (item) => [
    {id: "", name: loc("Carrier.Unassigned"), selected: !item.carrierId && item.status === "found"},
    ...party.map((member) => ({id: member.id, name: member.name, selected: item.carrierId === member.id}))
  ];

  function buildRowView(row) {
    const item = state.items[row.id];
    const tierInfo = getTierInfo(row.tier);
    const status = item.status;
    const isRankUp = isRankUpRow(row);
    const memoryKey = row.phantomKey ?? null;
    const memoryName = memoryKey ? phantomNames[memoryKey] ?? memoryKey : "";
    const view = {
      id: row.id,
      category: row.category,
      categoryIcon: CATEGORY_ICONS[row.category],
      categoryLabel: loc(CATEGORY_LABEL_KEYS[row.category]),
      itemName: row.itemName,
      areaCode: row.areaCode,
      areaName: row.areaName,
      areaLabel: row.areaLabel,
      areaLink: pageLink(row),
      plaque: row.plaque,
      note: item.note,
      status,
      statusLabel: loc(statusLabelKey(row.category, status)),
      carrierId: item.carrierId,
      carrierName: actorName(item.carrierId),
      carrierOptions: carrierOptions(item),
      isFound: status === "found",
      isUnknown: status === "unknown",
      isUsed: status === "used",
      isReturned: status === "returned",
      isInstalled: status === "installed",
      isStored: status === "stored",
      isHidden: status === "hidden",
      isCombined: status === "combined",
      isSoulheart: row.category === "soulheart",
      isArtwork: row.category === "artwork",
      isGear: row.category === "gear",
      isRemnant: row.category === "remnant",
      tier: row.tier,
      tierLabel: tierInfo ? loc(tierInfo.labelKey) : "",
      tierClass: row.tier ? `tier-${row.tier}` : "",
      isRankUp,
      isPure: row.tier === "pure",
      isAngelic: row.tier === "angelic",
      phantomKey: memoryKey,
      phantomName: memoryName,
      memoryKey,
      memoryName,
      memoryLabel: memoryName ? fmt("Rows.MemoryOf", {phantom: memoryName}) : "",
      usedTargetKey: null,
      usedTargetName: "",
      canMarkFound: false,
      canUse: false,
      useBlockedHint: "",
      useLabel: "",
      usedSummary: "",
      pureLocked: false,
      pureWaitLabel: "",
      returnedByLabel: "",
      canReturn: false,
      returnLabel: "",
      canStore: false,
      canTake: false,
      canHide: false,
      canRecover: false,
      isLinked: false
    };

    if (row.category === "soulheart") {
      const useInfo = getSoulheartUse(catalog, state, row.id);
      if (isRankUp) {
        view.canMarkFound = status === "unknown";
        view.canUse = status === "found" && useInfo.ok;
        view.useLabel = loc("Actions.UseSoulheart");
        if (status === "found" && !useInfo.ok) {
          view.useBlockedHint = useInfo.allComplete
            ? loc("Rows.AllPhantomsComplete")
            : fmt("Rows.NeedsPhantomRank", {rank: useInfo.requiredRank ?? 0});
        }
        if (status === "used") {
          const targetKey = PHANTOM_KEYS.includes(item.usedFor?.phantomKey)
            ? item.usedFor.phantomKey
            : memoryKey;
          const targetName = targetKey ? phantomNames[targetKey] ?? targetKey : "";
          view.usedTargetKey = targetKey;
          view.usedTargetName = targetName;
          view.usedSummary = targetName
            ? fmt("Rows.UsedOnPhantom", {phantom: targetName, hp: TIERS[row.tier].hp})
            : "";
        }
      } else if (row.tier === "pure") {
        const unlocked = row.unlock === "artwork" ? derived.artwork.complete : derived.gear.complete;
        const neededCount = row.unlock === "artwork" ? derived.artwork.total : derived.gear.total;
        const neededLabel = loc(row.unlock === "artwork" ? "Categories.Artwork" : "Categories.Gear");
        view.pureLocked = !unlocked && status === "unknown";
        view.pureWaitLabel = fmt("Rows.PureWait", {count: neededCount, category: neededLabel});
        view.canMarkFound = status === "unknown" && unlocked;
        view.canUse = status === "found";
        view.useLabel = loc("Actions.RestoreLife");
        view.isAvailable = status === "unknown" && unlocked;
        view.availableLabel = loc("Rows.PureAvailable");
        if (status === "used" && item.usedFor?.type === "restore-life") {
          view.usedSummary = item.usedFor.target
            ? fmt("Rows.UsedRestoreLifeTarget", {target: item.usedFor.target})
            : loc("Rows.UsedRestoreLife");
        }
      } else if (row.tier === "angelic") {
        view.canMarkFound = status === "unknown";
        view.canUse = status === "found" && derived.ending.defyChargReady;
        view.useLabel = loc("Actions.DefyCharg");
        if (status === "found" && !derived.ending.defyChargReady) {
          view.useBlockedHint = loc("Rows.DefyNotReady");
        }
        if (status === "used") view.usedSummary = loc("Rows.UsedDefyCharg");
      }
    } else if (row.category === "artwork") {
      view.canMarkFound = status === "unknown";
      view.canReturn = status === "found";
      view.returnLabel = loc("Actions.ReturnArtwork");
      if (status === "returned") {
        view.returnedByLabel = item.returnedBy
          ? fmt("Rows.ReturnedBy", {name: actorName(item.returnedBy) ?? loc("Rows.UnknownActor")})
          : loc("Rows.Returned");
      }
    } else if (row.category === "gear") {
      view.canMarkFound = status === "unknown";
      view.canReturn = status === "found";
      view.returnLabel = loc("Actions.InstallGear");
      if (status === "installed") {
        view.returnedByLabel = item.returnedBy
          ? fmt("Rows.InstalledBy", {name: actorName(item.returnedBy) ?? loc("Rows.UnknownActor")})
          : loc("Rows.Installed");
      }
    } else if (row.category === "remnant") {
      view.canMarkFound = status === "unknown";
      view.canStore = status === "found" && reliquaryAvailable && !reliquaryFull;
      view.canTake = status === "stored";
      view.canHide = status === "found";
      view.canRecover = status === "hidden";
      if (status === "found" && !view.canStore) {
        view.useBlockedHint = !reliquaryAvailable
          ? loc("Rows.ReliquaryUnavailable")
          : fmt("Rows.ReliquaryFull", {stored: reliquaryStored, capacity: reliquaryCapacity});
      }
    }
    return view;
  }

  const rowsById = {};
  for (const row of catalog.items ?? []) rowsById[row.id] = buildRowView(row);

  function matchesStatus(row, view) {
    if (ui.status === "all") return true;
    if (ui.status === "missing") return view.isUnknown;
    if (ui.status === "carried") return view.isFound;
    if (ui.status === "done") return isRowDone(row, state.items[row.id]);
    return true;
  }

  function matchesFilters(row) {
    const view = rowsById[row.id];
    if (ui.category !== "all" && row.category !== ui.category) return false;
    if (ui.currentOnly && activeChapter != null && row.chapterNumber !== activeChapter) return false;
    if (!matchesStatus(row, view)) return false;
    if (searchNeedle) {
      const haystack = [
        row.itemName,
        row.areaCode,
        row.areaName,
        row.areaLabel,
        row.plaque,
        row.chapterLabel,
        row.tier ? loc(TIERS[row.tier].labelKey) : "",
        row.phantomKey ? phantomNames[row.phantomKey] : "",
        view.usedTargetName,
        view.statusLabel
      ].join(" ").toLowerCase();
      if (!haystack.includes(searchNeedle)) return false;
    }
    return true;
  }

  const chapterMap = new Map();
  for (const row of catalog.items ?? []) {
    const key = chapterKey(row);
    if (!chapterMap.has(key)) {
      chapterMap.set(key, {
        key,
        number: row.chapterNumber,
        label: row.chapterLabel,
        active: activeChapter != null && row.chapterNumber === activeChapter,
        done: 0,
        total: 0,
        rows: []
      });
    }
    const chapter = chapterMap.get(key);
    chapter.total += 1;
    if (isRowDone(row, state.items[row.id])) chapter.done += 1;
    if (matchesFilters(row)) chapter.rows.push(rowsById[row.id]);
  }
  const visibleChapters = [...chapterMap.values()]
    .filter((chapter) => chapter.rows.length > 0)
    .sort((a, b) => a.number - b.number || a.label.localeCompare(b.label));
  for (const chapter of visibleChapters) {
    chapter.rows.sort(compareRows);
    chapter.count = chapter.rows.length;
    chapter.progressLabel = fmt("Ledger.ChapterProgress", {done: chapter.done, total: chapter.total});
  }

  const visibleCount = visibleChapters.reduce((total, chapter) => total + chapter.rows.length, 0);
  const ledger = {
    chapters: visibleChapters,
    visibleCount,
    isEmpty: visibleCount === 0,
    emptyText: hasFilters ? loc("Ledger.EmptyFiltered") : loc("Ledger.Empty"),
    search: ui.search ?? "",
    currentOnly: Boolean(ui.currentOnly)
  };

  const categories = [
    {id: "all", label: loc(CATEGORY_LABEL_KEYS.all), count: catalog.items.length, active: ui.category === "all"},
    ...CATEGORIES.map((category) => ({
      id: category,
      label: loc(CATEGORY_LABEL_KEYS[category]),
      count: categoryCounts[category],
      active: ui.category === category
    }))
  ];
  const statusOptions = [
    {id: "all", label: loc("Filters.StatusAll"), selected: ui.status === "all"},
    {id: "missing", label: loc("Filters.StatusMissing"), selected: ui.status === "missing"},
    {id: "carried", label: loc("Filters.StatusCarried"), selected: ui.status === "carried"},
    {id: "done", label: loc("Filters.StatusDone"), selected: ui.status === "done"}
  ];

  const remnantBanner = {
    foundCount: derived.remnant.foundCount,
    total: derived.remnant.total,
    found: derived.remnant.found,
    carried: derived.remnant.carriedCount,
    stored: derived.remnant.stored,
    hidden: derived.remnant.hidden,
    combined: derived.remnant.combined,
    sacrificed: derived.remnant.sacrificed,
    canCombine: derived.remnant.canCombine,
    canSacrifice: derived.remnant.canSacrifice,
    bossDefeated: derived.remnant.bossDefeated,
    reliquary: {
      available: reliquaryAvailable,
      stored: reliquaryStored,
      capacity: reliquaryCapacity,
      full: reliquaryFull,
      overCapacity: reliquaryOverCapacity,
      countLabel: fmt("RemnantBanner.ReliquaryCount", {stored: reliquaryStored, capacity: reliquaryCapacity}),
      stateLabel: !reliquaryAvailable
        ? loc("RemnantBanner.ReliquaryStateUnavailable")
        : reliquaryOverCapacity
          ? loc("RemnantBanner.ReliquaryStateOverCapacity")
          : reliquaryFull
            ? loc("RemnantBanner.ReliquaryStateFull")
            : loc("RemnantBanner.ReliquaryStateReady"),
      hint: reliquaryHint
    },
    whisperCarrierId: derived.remnant.whisperCarrierId,
    whisperCarrierName: actorName(derived.remnant.whisperCarrierId),
    whisperCarrierOptions: [
      {id: "", name: loc("Carrier.Unassigned"), selected: !derived.remnant.whisperCarrierId},
      ...party.map((member) => ({id: member.id, name: member.name, selected: derived.remnant.whisperCarrierId === member.id}))
    ],
    statusLabel: derived.remnant.sacrificed
      ? loc("RemnantBanner.StatusCast")
      : derived.remnant.combined
        ? loc("RemnantBanner.StatusCombined")
        : fmt("RemnantBanner.StatusGathering", {found: derived.remnant.foundCount, total: derived.remnant.total}),
    countsLabel: fmt("RemnantBanner.Counts", {
      found: derived.remnant.found,
      stored: derived.remnant.stored,
      hidden: derived.remnant.hidden
    }),
    canCombineLabel: loc("Actions.CombineRemnants"),
    castLabel: loc("Actions.CastIntoVortex"),
    combineHint: derived.remnant.combined ? "" : loc("RemnantBanner.CombineHint"),
    castHint: derived.remnant.combined && !derived.remnant.bossDefeated ? loc("RemnantBanner.NeedBoss") : "",
    carriedWarning: derived.remnant.carriedCount > 0
      ? fmt("RemnantBanner.CarryWarning", {count: derived.remnant.carriedCount})
      : ""
  };

  const rankUpRows = (catalog.items ?? []).filter((row) => isRankUpRow(row));
  const phantomRows = PHANTOM_KEYS.map((key) => {
    const phantom = derived.phantoms[key];
    const phantomName = phantomNames[key] ?? key;
    const rescued = Boolean(campaign?.areas?.shore?.phantoms?.[key]?.rescued);
    const cells = RANK_TIERS.map((tier) => {
      const tierInfo = TIERS[tier];
      const requiredRank = tierInfo.rank;
      const nextRank = requiredRank + 1;
      const hp = tierInfo.hp;
      const isDone = phantom.rank >= nextRank;
      const isCurrent = phantom.rank === requiredRank;
      const isFuture = phantom.rank < requiredRank;
      const usedRowId = phantom.usedByTier?.[tier] ?? null;
      const usedView = usedRowId ? rowsById[usedRowId] : null;
      const candidates = isCurrent
        ? rankUpRows
          .filter((row) => row.tier === tier && state.items?.[row.id]?.status === "found")
          .map((row) => {
            const candidate = rowsById[row.id];
            return {
              id: row.id,
              areaLink: candidate.areaLink,
              carrierName: candidate.carrierName,
              memoryLabel: candidate.memoryLabel,
              phantomKey: key,
              targetName: phantomName,
              useTooltip: fmt("Actions.UseOnPhantom", {phantom: phantomName})
            };
          })
        : [];
      return {
        tier,
        tierLabel: loc(tierInfo.labelKey),
        tierClass: `tier-${tier}`,
        hpLabel: fmt("Phantoms.HpPerPc", {hp}),
        requiredRank,
        nextRank,
        isDone,
        isCurrent,
        isFuture,
        usedRowId: isDone ? usedRowId : null,
        usedAreaLink: isDone ? usedView?.areaLink ?? "" : "",
        usedStatusLabel: isDone ? loc("Statuses.soulheart.used") : "",
        usedSummary: isDone ? fmt("Rows.UsedOnPhantom", {phantom: phantomName, hp}) : "",
        candidates,
        hasCandidates: candidates.length > 0,
        emptyHint: isCurrent && candidates.length === 0
          ? fmt("Phantoms.NoCarriedTier", {tier: loc(tierInfo.labelKey).toLowerCase()})
          : "",
        lockedHint: isFuture ? fmt("Phantoms.ReachRankFirst", {rank: requiredRank}) : ""
      };
    });
    return {
      key,
      name: phantomName,
      rank: phantom.rank,
      hpBonus: phantom.hpBonus,
      rescued,
      rescuedLabel: rescued ? loc("Phantoms.Rescued") : loc("Phantoms.NotRescued"),
      pips: [1, 2, 3].map((step) => ({step, filled: phantom.rank >= step})),
      complete: phantom.rank >= 3,
      nextLabel: phantom.rank >= 3
        ? loc("Phantoms.RankComplete")
        : fmt("Phantoms.NextRank", {
          from: phantom.rank,
          to: phantom.rank + 1,
          tier: loc(TIERS[phantom.nextTier]?.labelKey ?? "Tiers.Standard"),
          hp: TIERS[phantom.nextTier]?.hp ?? 0
        }),
      statusLabel: phantom.rank >= 3 ? loc("Phantoms.StatusComplete") : loc("Phantoms.StatusInProgress"),
      cells
    };
  });

  const pureRows = (catalog.items ?? []).filter((row) => row.category === "soulheart" && row.tier === "pure").map((row) => rowsById[row.id]);
  const angelicRows = (catalog.items ?? []).filter((row) => row.category === "soulheart" && row.tier === "angelic").map((row) => rowsById[row.id]);
  const phantomsView = {
    hpBonus: derived.rankUp.hpBonus,
    maxHp: derived.rankUp.maxHp,
    used: derived.rankUp.used,
    total: derived.rankUp.total,
    hpSummary: fmt("Phantoms.HpBanner", {hp: derived.rankUp.hpBonus, maxHp: derived.rankUp.maxHp}),
    rankSummary: fmt("Summary.RankUps", {used: derived.rankUp.used, total: derived.rankUp.total}),
    pureSummary: fmt("Phantoms.PureSummary", {unlocked: derived.pure.unlocked, total: derived.pure.total, found: derived.pure.found, used: derived.pure.used}),
    angelicSummary: derived.angelic.foundOrUsed
      ? (derived.angelic.used ? loc("Phantoms.AngelicUsed") : loc("Phantoms.AngelicFound"))
      : loc("Phantoms.AngelicNotFound"),
    rows: phantomRows,
    pureRows,
    angelicRows,
    noPhantoms: phantomRows.length === 0
  };

  const bossDefeated = derived.ending.bossDefeated;
  const remnantFound = derived.remnant.foundCount >= derived.remnant.total && derived.remnant.total > 0;
  const secretChallengeStep = derived.ending.secretEndingReady
    ? loc("Endings.Secret.ChallengeReady")
    : loc("Endings.Secret.ChallengeLocked");
  const angelicRow = angelicRows[0] ?? null;
  const defyAction = angelicRow && angelicRow.isFound && derived.ending.defyChargReady
    ? {label: loc("Actions.DefyCharg"), itemId: angelicRow.id}
    : null;

  const paths = [
    {
      id: "consecrate",
      icon: "fa-solid fa-hands-praying",
      title: loc("Endings.Consecrate.Title"),
      description: loc("Endings.Consecrate.Description"),
      badge: loc("Endings.Badge.NoCollectibles"),
      badgeClass: "neutral",
      complete: false,
      ready: false,
      isInfo: true,
      steps: [],
      link: genericLink(catalog.links?.innerSanctum),
      linkLabel: loc("Endings.Link.InnerSanctum")
    },
    {
      id: "remnant",
      icon: "fa-solid fa-skull",
      title: loc("Endings.Remnant.Title"),
      description: loc("Endings.Remnant.Description"),
      badge: derived.remnant.sacrificed
        ? loc("Endings.Badge.Completed")
        : derived.remnant.ready
          ? loc("Endings.Badge.Ready")
          : loc("Endings.Badge.NotReady"),
      badgeClass: derived.remnant.sacrificed ? "done" : derived.remnant.ready ? "ready" : "pending",
      complete: derived.remnant.sacrificed,
      ready: derived.remnant.ready && !derived.remnant.sacrificed,
      isInfo: false,
      steps: [
        {label: fmt("Endings.Steps.AllRemnants", {found: derived.remnant.foundCount, total: derived.remnant.total}), done: remnantFound},
        {label: loc("Endings.Steps.CombinedRemnant"), done: derived.remnant.combined},
        {label: loc("Endings.Steps.BossDefeated"), done: bossDefeated},
        {label: loc("Endings.Steps.RemnantCast"), done: derived.remnant.sacrificed}
      ],
      action: derived.remnant.sacrificed
        ? null
        : !derived.remnant.combined
          ? {action: "combine-remnants", label: loc("Actions.CombineRemnants"), disabled: !derived.remnant.canCombine, hint: loc("RemnantBanner.CombineHint")}
          : {action: "sacrifice-remnant", label: loc("Actions.CastIntoVortex"), disabled: !derived.remnant.canSacrifice, hint: bossDefeated ? "" : loc("RemnantBanner.NeedBoss")}
    },
    {
      id: "secret",
      icon: "fa-solid fa-dragon",
      title: loc("Endings.Secret.Title"),
      description: loc("Endings.Secret.Description"),
      badge: derived.ending.secretEndingReady
        ? loc("Endings.Badge.Ready")
        : loc("Endings.Badge.NotReady"),
      badgeClass: derived.ending.secretEndingReady ? "ready" : "pending",
      complete: false,
      ready: derived.ending.secretEndingReady,
      isInfo: false,
      steps: [
        {label: fmt("Endings.Steps.ArtworkReturned", {returned: derived.artwork.returned, total: derived.artwork.total}), done: derived.ending.galleryRestored},
        {label: fmt("Endings.Steps.GearsInstalled", {installed: derived.gear.installed, total: derived.gear.total}), done: derived.ending.clocktowerRestored},
        {label: loc("Endings.Steps.BossDefeated"), done: bossDefeated},
        {label: secretChallengeStep, done: derived.ending.secretEndingReady}
      ],
      action: null,
      link: genericLink(catalog.links?.secretEnding),
      linkLabel: loc("Endings.Link.SecretEnding")
    },
    {
      id: "defy",
      icon: "fa-solid fa-hands-bound",
      title: loc("Endings.Defy.Title"),
      description: loc("Endings.Defy.Description"),
      badge: derived.ending.defyChargUsed
        ? loc("Endings.Badge.Completed")
        : derived.ending.defyChargReady
          ? loc("Endings.Badge.Ready")
          : loc("Endings.Badge.NotReady"),
      badgeClass: derived.ending.defyChargUsed ? "done" : derived.ending.defyChargReady ? "ready" : "pending",
      complete: derived.ending.defyChargUsed,
      ready: derived.ending.defyChargReady && !derived.ending.defyChargUsed,
      isInfo: false,
      steps: [
        {label: loc("Endings.Steps.AngelicSoulheart"), done: derived.angelic.foundOrUsed},
        {label: fmt("Endings.Steps.ArtworkReturned", {returned: derived.artwork.returned, total: derived.artwork.total}), done: derived.ending.galleryRestored},
        {label: fmt("Endings.Steps.GearsInstalled", {installed: derived.gear.installed, total: derived.gear.total}), done: derived.ending.clocktowerRestored},
        {label: loc("Endings.Steps.BossDefeated"), done: bossDefeated}
      ],
      action: derived.ending.defyChargUsed
        ? null
        : defyAction
          ? {action: "defy-charg", itemId: defyAction.itemId, label: defyAction.label, disabled: false, hint: ""}
          : {action: null, label: loc("Actions.DefyCharg"), disabled: true, hint: loc("Endings.Defy.NotReadyHint")}
    }
  ];

  const boonRows = BOON_KEYS.map((key) => {
    const boon = state.boons[key];
    const holders = boon.minor.map((actorId) => ({
      actorId,
      boonKey: key,
      name: actorName(actorId) ?? loc("Rows.UnknownActor"),
      usedLabel: loc("Boons.MarkUsed")
    }));
    return {
      key,
      usedLabel: loc("Boons.MarkUsed"),
      title: loc(`Boons.${key}.Title`),
      minorTitle: loc(`Boons.${key}.MinorTitle`),
      minorDescription: loc(`Boons.${key}.MinorDescription`),
      moderateTitle: loc(`Boons.${key}.ModerateTitle`),
      moderateDescription: loc(`Boons.${key}.ModerateDescription`),
      moderate: boon.moderate,
      moderateLabel: boon.moderate ? loc("Boons.ModerateActive") : loc("Boons.ModerateInactive"),
      minorHolders: holders,
      hasMinorHolders: holders.length > 0,
      emptyLabel: loc("Boons.NoMinor"),
      usedLabel: loc("Boons.MarkUsed")
    };
  });

  const endings = {
    bossDefeated,
    bossToggleLabel: bossDefeated ? loc("Endings.BossToggle.Defeated") : loc("Endings.BossToggle.NotDefeated"),
    bossHint: loc("Endings.BossToggle.Hint"),
    paths,
    boons: boonRows,
    hasModerateApplied: BOON_KEYS.some((key) => state.boons[key].moderate)
  };

  const legacy = state.legacy
    ? {
      ...state.legacy,
      summary: fmt("Legacy.Summary", {
        soulhearts: state.legacy.soulhearts,
        artworks: state.legacy.artworks,
        gears: state.legacy.gears,
        remnants: state.legacy.remnants
      })
    }
    : null;

  return {
    instructions: loc("Instructions"),
    toolboxLink: genericLink(catalog.links?.toolbox),
    summary,
    ledger,
    remnantBanner,
    showRemnantBanner: ui.category === "all" || ui.category === "remnant",
    phantoms: phantomsView,
    endings,
    categories,
    statusOptions,
    party,
    ui: {
      view: ui.view,
      category: ui.category,
      status: ui.status,
      search: ui.search ?? "",
      currentOnly: Boolean(ui.currentOnly),
      isLedger: ui.view === "ledger",
      isPhantoms: ui.view === "phantoms",
      isEndings: ui.view === "endings",
      hasActiveChapter: activeChapter != null && Boolean(activeChapterLabel),
      activeChapterLabel: activeChapterLabel ?? "",
      currentOnlyLabel: activeChapterLabel ? fmt("Filters.CurrentOnlyChapter", {chapter: activeChapterLabel}) : loc("Filters.CurrentOnly")
    },
    undo: state.undo?.label ? {label: state.undo.label, tooltip: fmt("Tools.UndoTooltip", {label: state.undo.label})} : null,
    legacy,
    historyCount: state.history?.length ?? 0
  };
}
