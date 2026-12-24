import {PHANTOM_KEYS, RANK_TIERS, TIERS} from "./constants.mjs";

const UUID_TOKEN_PATTERN = /@UUID\[([^\]]+)\]\{([^}]*)\}/g;

/** Decode the small set of HTML entities used by Foundry journal HTML. */
export function decodeHtml(value) {
  return String(value ?? "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, dec) => String.fromCodePoint(Number(dec)));
}

/** Strip journal HTML and UUID tokens to normalized plain text. */
export function plainTextFromHtml(html) {
  const withoutTokens = String(html ?? "").replace(UUID_TOKEN_PATTERN, (_match, _uuid, label) => label);
  return decodeHtml(withoutTokens.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/** Extract all @UUID tokens from raw journal HTML. */
export function extractUuidTokens(html) {
  return [...String(html ?? "").matchAll(UUID_TOKEN_PATTERN)].map((match) => ({
    uuid: match[1],
    label: decodeHtml(match[2]),
    index: match.index ?? 0
  }));
}

/** Parse a label such as "F10d. Bedrooms" into its area code and name. */
export function parseAreaLabel(label) {
  const text = String(label ?? "").replace(/\s+/g, " ").trim();
  const match = text.match(/^([A-Za-z]+\d+[a-z]?)(?:\.|\s+)?\s*(.*)$/);
  if (!match) return {code: text, name: ""};
  const code = match[1][0].toUpperCase() + match[1].slice(1);
  return {code, name: match[2].trim()};
}

/** Parse a chapter label such as "4. The Reception Halls". */
export function parseChapterLabel(label) {
  const text = String(label ?? "").replace(/\s+/g, " ").trim();
  const match = text.match(/^(\d+)\s*\.?\s*(.*)$/);
  if (!match) return {number: 99, label: text || "Other"};
  return {number: Number(match[1]), label: text};
}

function categoryFromHeading(heading) {
  const normalized = plainTextFromHtml(heading).toLowerCase();
  if (normalized.includes("soulheart")) return "soulheart";
  if (normalized.includes("remnant")) return "remnant";
  if (normalized.includes("gear")) return "gear";
  if (normalized.includes("artwork") || normalized.includes("art ")) return "artwork";
  return null;
}

/**
 * Parse the four tables out of the "Special Bastardhall Items" journal page.
 * The parser works on raw journal HTML containing @UUID tokens.
 * @param {string} html
 */
export function parseSpecialItemsTables(html) {
  const content = String(html ?? "");
  const headingPattern = /<h2[^>]*>([\s\S]*?)<\/h2>/gi;
  const headings = [...content.matchAll(headingPattern)];
  const tables = {soulheart: [], remnant: [], gear: [], artwork: []};

  for (let index = 0; index < headings.length; index += 1) {
    const match = headings[index];
    const category = categoryFromHeading(match[1]);
    if (!category) continue;
    const start = (match.index ?? 0) + match[0].length;
    const end = index + 1 < headings.length ? headings[index + 1].index ?? content.length : content.length;
    const section = content.slice(start, end);
    const tableMatch = section.match(/<table[^>]*>([\s\S]*?)<\/table>/i);
    if (!tableMatch) continue;

    const rows = [...tableMatch[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
    for (const rowMatch of rows) {
      const cells = [...rowMatch[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => cell[1]);
      if (!cells.length) continue;
      const parsedCells = cells.map((cellHtml) => ({
        html: cellHtml,
        text: plainTextFromHtml(cellHtml),
        tokens: extractUuidTokens(cellHtml)
      }));

      if (category === "artwork") {
        if (parsedCells.length < 3) continue;
        const areaToken = parsedCells[2].tokens[0];
        if (!areaToken) continue;
        tables[category].push({
          category,
          artworkType: parsedCells[0].text,
          plaque: parsedCells[1].text,
          areaLabelRaw: areaToken.label,
          areaUuid: areaToken.uuid,
          chapterLabel: "",
          chapterNumber: 99
        });
      } else {
        if (parsedCells.length < 2) continue;
        const chapterToken = parsedCells[0].tokens[0];
        const areaToken = parsedCells[1].tokens[0];
        if (!areaToken) continue;
        const chapter = parseChapterLabel(chapterToken?.label ?? parsedCells[0].text);
        tables[category].push({
          category,
          chapterLabel: chapter.label,
          chapterNumber: chapter.number,
          areaLabelRaw: areaToken.label,
          areaUuid: areaToken.uuid,
          chapterUuid: chapterToken?.uuid ?? null
        });
      }
    }
  }
  return tables;
}

function resolveWorldDocument(uuid, {journals, actors}) {
  const parts = String(uuid ?? "").split(".");
  if (parts[0] === "JournalEntry" && parts[2] === "JournalEntryPage") {
    const entry = journals?.get?.(parts[1]);
    const page = entry?.pages?.get?.(parts[3]);
    return page ? {kind: "page", document: page, entryId: entry.id, entryName: entry.name} : null;
  }
  if (parts[0] === "Actor" && parts.length === 2) {
    const actor = actors?.get?.(parts[1]);
    return actor ? {kind: "actor", document: actor} : null;
  }
  return null;
}

/** Build localized phantom definitions (names and first-name matchers). */
export function getPhantomDefinitions(i18n = globalThis.game?.i18n) {
  return PHANTOM_KEYS.map((key) => {
    const localized = i18n?.localize?.(`BASTION.Manager.PHANTOMS.${key}`) ?? "";
    const name = localized && !localized.startsWith("BASTION.") ? localized : key;
    const firstName = name.split(/\s+/)[0] ?? name;
    return {key, name, firstName};
  });
}

/** Detect which Maiserene phantom a rank-up soulheart memory points at. */
export function detectPhantomKey(plainText, phantomDefs) {
  const text = String(plainText ?? "");
  const lower = text.toLowerCase();
  const memoryIndex = lower.indexOf("memory of");
  const snippet = (memoryIndex >= 0 ? lower.slice(memoryIndex, memoryIndex + 240) : lower);
  let best = null;
  for (const phantom of phantomDefs) {
    const candidates = [phantom.name, phantom.firstName]
      .filter(Boolean)
      .map((value) => value.toLowerCase());
    for (const candidate of candidates) {
      const pattern = new RegExp(`(?:^|[^a-z])${candidate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[^a-z]|$)`, "i");
      const match = pattern.exec(snippet);
      if (!match) continue;
      const position = match.index + (match[0].toLowerCase().indexOf(candidate));
      if (!best || position < best.position) best = {key: phantom.key, position};
    }
  }
  return best?.key ?? null;
}

/** Detect a soulheart tier from its location page text. */
export function detectSoulheartTier(plainText) {
  const text = String(plainText ?? "");
  const match = text.match(/\b(angelic|pure|greater|major)\s+soulheart\b/i)
    ?? text.match(/\bsoulheart\s*\((angelic|pure|greater|major)\)/i);
  return (match?.[1] ?? "standard").toLowerCase();
}

/** Detect which 13/13 milestone makes a pure soulheart appear. */
export function detectPureUnlock(plainText, areaCode = "") {
  const text = String(plainText ?? "");
  if (/13th\s+(?:piece\s+of\s+)?art|thirteenth\s+(?:piece\s+of\s+)?art/i.test(text)) return "artwork";
  if (/13th\s+gear|thirteenth\s+gear/i.test(text)) return "gear";
  const code = String(areaCode ?? "").toUpperCase();
  if (code === "D14") return "artwork";
  if (code === "G4") return "gear";
  return null;
}

function soulheartNameMatchesTier(itemName, tier) {
  const name = String(itemName ?? "").toLowerCase();
  if (!name.startsWith("soulheart")) return false;
  if (tier === "standard") return !/\((?:greater|major|pure|angelic)\)/.test(name) && !/greater|major|pure|angelic/.test(name);
  return name.includes(tier);
}

/** Find the collectible item held by a source actor for the given category. */
export function findCollectibleOnActor(actor, category, {tier = null} = {}) {
  const items = actor?.items?.contents ?? actor?.items ?? [];
  const list = Array.from(items);
  if (category === "soulheart") {
    return list.find((item) => soulheartNameMatchesTier(item.name, tier ?? "standard"))
      ?? list.find((item) => String(item.name).toLowerCase().startsWith("soulheart"))
      ?? null;
  }
  if (category === "gear") {
    return list.find((item) => /\bbrass gear\b/i.test(item.name))
      ?? list.find((item) => item.type === "equipment" && /\bgear\b/i.test(item.name) && Number(item.system?.level?.value ?? 0) === 0)
      ?? null;
  }
  if (category === "remnant") {
    return list.find((item) => /^vile remnant\b/i.test(item.name)) ?? null;
  }
  if (category === "artwork") {
    return list.find((item) => {
      const level = Number(item.system?.level?.value ?? -1);
      const gold = Number(item.system?.price?.value?.gp ?? 0);
      return item.type === "equipment" && level === 0 && gold === 500;
    }) ?? null;
  }
  return null;
}

function uniqueBy(list, keyFn) {
  const seen = new Set();
  return list.filter((entry) => {
    const key = keyFn(entry);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function naturalAreaCompare(a, b) {
  const codeA = String(a.areaCode ?? "");
  const codeB = String(b.areaCode ?? "");
  const matchA = codeA.match(/^([A-Za-z]+)(\d+)([a-z]?)$/);
  const matchB = codeB.match(/^([A-Za-z]+)(\d+)([a-z]?)$/);
  if (matchA && matchB) {
    const letter = matchA[1].localeCompare(matchB[1]);
    if (letter !== 0) return letter;
    const number = Number(matchA[2]) - Number(matchB[2]);
    if (number !== 0) return number;
    return (matchA[3] ?? "").localeCompare(matchB[3] ?? "");
  }
  return codeA.localeCompare(codeB);
}

/**
 * Discover all collectible rows from installed Bastion journals and actors.
 * @param {object} [options]
 * @param {Collection} [options.journals]
 * @param {Collection} [options.actors]
 * @param {object} [options.i18n]
 */
export function discoverBastionCollectibles({
  journals = globalThis.game?.journal,
  actors = globalThis.game?.actors,
  i18n = globalThis.game?.i18n
} = {}) {
  const empty = (reason) => ({
    ok: false,
    reason,
    source: null,
    phantoms: getPhantomDefinitions(i18n),
    items: [],
    counts: {soulheart: 0, artwork: 0, gear: 0, remnant: 0},
    links: {}
  });
  if (!journals || !actors) return empty("missing-collections");

  let toolboxEntry = null;
  let toolboxPage = null;
  for (const journal of journals.contents ?? journals) {
    for (const page of journal.pages?.contents ?? []) {
      if (page?.name === "Special Bastardhall Items" && page?.type === "text") {
        toolboxEntry = journal;
        toolboxPage = page;
        break;
      }
    }
    if (toolboxPage) break;
  }
  if (!toolboxPage) return empty("missing-toolbox-page");

  const tables = parseSpecialItemsTables(toolboxPage.text?.content ?? "");
  const phantomDefs = getPhantomDefinitions(i18n);
  const context = {journals, actors};
  const items = [];
  const seenIds = new Set();
  const counts = {soulheart: 0, artwork: 0, gear: 0, remnant: 0};

  for (const category of ["soulheart", "remnant", "gear", "artwork"]) {
    let categoryOrder = 0;
    for (const row of tables[category]) {
      const resolvedArea = resolveWorldDocument(row.areaUuid, context);
      const page = resolvedArea?.kind === "page" ? resolvedArea.document : null;
      if (!page) continue;
      const rawPageHtml = page.text?.content ?? "";
      const pageText = plainTextFromHtml(rawPageHtml);
      const parsedArea = parseAreaLabel(row.areaLabelRaw);
      let tier = null;
      let phantomKey = null;
      let unlock = null;

      if (category === "soulheart") {
        tier = detectSoulheartTier(pageText);
        if (RANK_TIERS.includes(tier)) phantomKey = detectPhantomKey(pageText, phantomDefs);
        if (tier === "pure") unlock = detectPureUnlock(pageText, parsedArea.code);
      }

      const actorTokens = uniqueBy(
        extractUuidTokens(rawPageHtml).filter((token) => token.uuid.startsWith("Actor.")),
        (token) => token.uuid
      );
      let sourceActor = null;
      let sourceItem = null;
      for (const token of actorTokens) {
        const resolvedActor = resolveWorldDocument(token.uuid, context);
        const actor = resolvedActor?.kind === "actor" ? resolvedActor.document : null;
        if (!actor) continue;
        const candidate = findCollectibleOnActor(actor, category, {tier});
        if (!candidate) continue;
        sourceActor = actor;
        sourceItem = candidate;
        break;
      }

      const areaName = parsedArea.name || page.name || "";
      let chapterNumber = row.chapterNumber;
      let chapterLabel = row.chapterLabel;
      if (!chapterLabel) {
        const entry = page.parent?.name ?? resolvedArea?.entryName ?? "";
        const parsedChapter = parseChapterLabel(entry);
        chapterNumber = parsedChapter.number;
        chapterLabel = parsedChapter.label;
      }
      if (category === "artwork") {
        // The artwork table lists only the area code; the resolved page supplies the area name.
        if (!areaName) parsedArea.name = page.name ?? "";
      }

      let id = `${category}:${parsedArea.code || page.id}`;
      if (seenIds.has(id)) id = `${id}-${page.id.slice(0, 5)}`;
      seenIds.add(id);

      const tierInfo = tier ? TIERS[tier] : null;
      const fallbackName = category === "soulheart"
        ? `Soulheart${tier && tier !== "standard" ? ` (${tier[0].toUpperCase()}${tier.slice(1)})` : ""}`
        : category === "gear"
          ? "Brass Gear"
          : category === "remnant"
            ? "Vile Remnant"
            : row.artworkType;

      items.push({
        id,
        category,
        order: categoryOrder,
        areaCode: parsedArea.code,
        areaName: parsedArea.name || page.name || "",
        areaLabel: parsedArea.name ? `${parsedArea.code}. ${parsedArea.name}` : parsedArea.code,
        chapterNumber: Number.isFinite(chapterNumber) ? chapterNumber : 99,
        chapterLabel: chapterLabel || "Other",
        pageId: page.id,
        pageUuid: row.areaUuid,
        pageName: page.name,
        journalId: page.parent?.id ?? resolvedArea?.entryId ?? "",
        tier,
        tierLabel: tierInfo?.labelKey ?? null,
        phantomKey,
        unlock,
        artworkType: row.artworkType ?? "",
        plaque: row.plaque ?? "",
        itemName: sourceItem?.name ?? fallbackName,
        sourceActorId: sourceActor?.id ?? null,
        sourceActorUuid: sourceActor?.uuid ?? null,
        sourceActorName: sourceActor?.name ?? null,
        sourceItemId: sourceItem?.id ?? null,
        sourceItemName: sourceItem?.name ?? null
      });
      counts[category] += 1;
      categoryOrder += 1;
    }
  }

  // Some table entries (for example a gear listed on a summary page while its
  // loot actor is linked from the area's encounter page) do not expose the
  // source actor on their own page. If exactly one unclaimed world actor in the
  // same category holds a matching collectible, bind it as the source.
  const claimedByCategory = new Map();
  for (const item of items) {
    if (!item.sourceActorId) continue;
    if (!claimedByCategory.has(item.category)) claimedByCategory.set(item.category, new Set());
    claimedByCategory.get(item.category).add(item.sourceActorId);
  }
  for (const item of items) {
    if (item.sourceActorId) continue;
    if (!claimedByCategory.has(item.category)) claimedByCategory.set(item.category, new Set());
    const claimed = claimedByCategory.get(item.category);
    const candidates = [];
    for (const actor of actors.contents ?? actors) {
      if (claimed.has(actor.id)) continue;
      if (actor.type === "character" || actor.type === "party") continue;
      const candidate = findCollectibleOnActor(actor, item.category, {tier: item.tier});
      if (candidate) candidates.push({actor, candidate});
    }
    if (candidates.length === 1) {
      const [{actor, candidate}] = candidates;
      item.sourceActorId = actor.id;
      item.sourceActorUuid = actor.uuid ?? `Actor.${actor.id}`;
      item.sourceActorName = actor.name;
      item.sourceItemId = candidate.id;
      item.sourceItemName = candidate.name;
      claimed.add(actor.id);
    }
  }

  items.sort((a, b) => {
    if (a.chapterNumber !== b.chapterNumber) return a.chapterNumber - b.chapterNumber;
    const area = naturalAreaCompare(a, b);
    if (area !== 0) return area;
    const categoryIndex = ["soulheart", "artwork", "gear", "remnant"];
    return categoryIndex.indexOf(a.category) - categoryIndex.indexOf(b.category);
  });

  const links = {toolbox: {label: "Special Bastardhall Items", uuid: `JournalEntry.${toolboxEntry.id}.JournalEntryPage.${toolboxPage.id}`, id: toolboxPage.id}};
  for (const journal of journals.contents ?? journals) {
    for (const page of journal.pages?.contents ?? []) {
      if (/^the secret ending$/i.test(page.name) && !links.secretEnding) {
        links.secretEnding = {label: page.name, uuid: `JournalEntry.${journal.id}.JournalEntryPage.${page.id}`, id: page.id};
      }
      if (/^inner sanctum$/i.test(page.name) && !links.innerSanctum) {
        links.innerSanctum = {label: page.name, uuid: `JournalEntry.${journal.id}.JournalEntryPage.${page.id}`, id: page.id};
      }
    }
  }

  const sourceMap = Object.fromEntries(items
    .filter((item) => item.sourceActorId)
    .map((item) => [item.id, {
      sourceActorId: item.sourceActorId,
      sourceActorUuid: item.sourceActorUuid,
      sourceActorName: item.sourceActorName,
      sourceItemId: item.sourceItemId,
      sourceItemName: item.sourceItemName
    }]));

  const ok = items.length >= 20 && counts.soulheart >= 10 && counts.artwork > 0 && counts.gear > 0 && counts.remnant > 0;
  return {
    ok,
    reason: ok ? null : "incomplete-tables",
    source: {
      journalId: toolboxEntry.id,
      pageId: toolboxPage.id,
      pageUuid: `JournalEntry.${toolboxEntry.id}.JournalEntryPage.${toolboxPage.id}`
    },
    phantoms: phantomDefs,
    items,
    byId: Object.fromEntries(items.map((item) => [item.id, item])),
    sourceMap,
    counts,
    links
  };
}
