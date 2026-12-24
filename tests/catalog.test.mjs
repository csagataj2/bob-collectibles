import test from "node:test";
import assert from "node:assert/strict";
import {
  decodeHtml,
  detectPhantomKey,
  detectPureUnlock,
  detectSoulheartTier,
  discoverBastionCollectibles,
  extractUuidTokens,
  getPhantomDefinitions,
  parseAreaLabel,
  parseChapterLabel,
  parseSpecialItemsTables,
  plainTextFromHtml
} from "../scripts/catalog.mjs";
import {PHANTOM_KEYS} from "../scripts/constants.mjs";

const fakePhantomNames = ["Aron Test", "Ausken Test", "Banijer Test", "Esmira Test", "Ilana Test", "Shirail Test"];
const fakePhantoms = PHANTOM_KEYS.reduce((map, key, index) => {
  map[`BASTION.Manager.PHANTOMS.${key}`] = fakePhantomNames[index];
  return map;
}, {});
const fakeI18n = {localize: (key) => fakePhantoms[key] ?? key};

function token(uuid, label) {
  return `@UUID[${uuid}]{${label}}`;
}

function makeSoulheartRow(chapterLabel, chapterId, areaCode, areaName, entryId, pageId) {
  return `<tr><td><p>${token(`JournalEntry.${chapterId}`, chapterLabel)}</p></td><td><p>${token(`JournalEntry.${entryId}.JournalEntryPage.${pageId}`, `${areaCode}. ${areaName}`)}</p></td></tr>`;
}

test("HTML and UUID helpers normalize Foundry journal text", () => {
  assert.equal(decodeHtml("A &amp; B &lt;3&gt; &#39;quoted&#39;"), "A & B <3> 'quoted'");
  assert.equal(plainTextFromHtml(`<p>Touch the ${token("JournalEntry.A", "thing")} &amp; wait.</p>`), "Touch the thing & wait.");
  const tokens = extractUuidTokens(`<p>${token("Actor.abc", "Pile")}</p>`);
  assert.deepEqual(tokens.map(({uuid, label}) => ({uuid, label})), [{uuid: "Actor.abc", label: "Pile"}]);
});

test("area and chapter labels parse natural codes", () => {
  assert.deepEqual(parseAreaLabel("F10d. Bedrooms"), {code: "F10d", name: "Bedrooms"});
  assert.deepEqual(parseAreaLabel("B7"), {code: "B7", name: ""});
  assert.deepEqual(parseAreaLabel("A16b. Farm"), {code: "A16b", name: "Farm"});
  assert.deepEqual(parseChapterLabel("4. The Reception Halls"), {number: 4, label: "4. The Reception Halls"});
  assert.deepEqual(parseChapterLabel("No chapter"), {number: 99, label: "No chapter"});
});

test("Special Bastardhall Items tables parse into category rows", () => {
  const html = `
    <h2>Soulheart Locations</h2>
    <table><thead><tr><th>Chapter</th><th>Area</th></tr></thead><tbody>
      ${makeSoulheartRow("2. Grounds", "j2", "B5", "Apiary", "j2", "p5")}
      ${makeSoulheartRow("3. Cellars", "j3", "C47", "Wine Cellar", "j3", "p47")}
    </tbody></table>
    <h2>Vile Remnant Locations</h2>
    <table><tbody>
      ${makeSoulheartRow("1. Shore", "j1", "A16b", "Farm", "j1", "p16")}
    </tbody></table>
    <h2>Gear Locations</h2>
    <table><tbody>
      ${makeSoulheartRow("7. Temple", "j7", "G4", "Gearworks", "j7", "p4")}
    </tbody></table>
    <h2>Lost Artwork Locations</h2>
    <table><tbody>
      <tr><td><p>Painting</p></td><td><p>“A Test Plaque”</p></td><td><p>${token("JournalEntry.j2.JournalEntryPage.p7", "B7")}</p></td></tr>
    </tbody></table>`;
  const tables = parseSpecialItemsTables(html);
  assert.equal(tables.soulheart.length, 2);
  assert.equal(tables.remnant.length, 1);
  assert.equal(tables.gear.length, 1);
  assert.equal(tables.artwork.length, 1);
  assert.deepEqual(tables.soulheart[0], {
    category: "soulheart",
    chapterLabel: "2. Grounds",
    chapterNumber: 2,
    areaLabelRaw: "B5. Apiary",
    areaUuid: "JournalEntry.j2.JournalEntryPage.p5",
    chapterUuid: "JournalEntry.j2"
  });
  assert.equal(tables.artwork[0].artworkType, "Painting");
  assert.equal(tables.artwork[0].plaque, "“A Test Plaque”");
  assert.equal(tables.artwork[0].areaUuid, "JournalEntry.j2.JournalEntryPage.p7");
});

test("soulheart tier, pure unlock and phantom memory are detected from page text", () => {
  assert.equal(detectSoulheartTier("A softly glowing crystal is a soulheart."), "standard");
  assert.equal(detectSoulheartTier("The glowing crystal is a greater soulheart."), "greater");
  assert.equal(detectSoulheartTier("Soulheart (Major) sits on the altar."), "major");
  assert.equal(detectSoulheartTier("Here, a pure soulheart has appeared."), "pure");
  assert.equal(detectSoulheartTier("This is an angelic soulheart."), "angelic");

  assert.equal(detectPureUnlock("Upon returning the 13th piece of artwork, a pure soulheart appears."), "artwork");
  assert.equal(detectPureUnlock("Upon returning the 13th gear, a pure soulheart appears."), "gear");
  assert.equal(detectPureUnlock("No milestone wording here.", "D14"), "artwork");
  assert.equal(detectPureUnlock("No milestone wording here.", "G4"), "gear");

  const defs = getPhantomDefinitions(fakeI18n);
  assert.equal(defs[0].name, "Aron Test");
  assert.equal(defs[0].firstName, "Aron");
  assert.equal(defs.length, PHANTOM_KEYS.length);
  const customDefs = [
    {key: "mordimus", name: "Aron Mordimus", firstName: "Aron"},
    {key: "dast", name: "Ausken Dast", firstName: "Ausken"},
    {key: "greely", name: "Banijer Greely", firstName: "Banijer"}
  ];
  assert.equal(detectPhantomKey("The first PC receives a memory of Aron and his friend Brensen.", customDefs), "mordimus");
  assert.equal(detectPhantomKey("The memory of Banijer Greeley languishing in a cell.", customDefs), "greely");
  assert.equal(detectPhantomKey("No memory sentence mentions anyone.", customDefs), null);
});

test("discovery builds rows, phantom links, pure unlocks and a stable source map", () => {
  const entries = new Map();
  const addJournal = (id, name, pages) => {
    const pageMap = new Map(pages.map((page) => [page.id, {...page, parent: {id}}]));
    entries.set(id, {id, name, pages: {contents: pages.map((page) => pageMap.get(page.id)), get: (pageId) => pageMap.get(pageId)}});
  };
  const actors = new Map();
  const addActor = (id, name, items, type = "loot") => {
    const actor = {
      id,
      uuid: `Actor.${id}`,
      name,
      type,
      items: {contents: items.map((item, index) => ({id: `item${index}`, ...item})), get: (itemId) => actor.items.contents.find((item) => item.id === itemId)}
    };
    actors.set(id, actor);
    return actor;
  };

  const soulheartTables = [];
  addActor("aStd", "Source Standard", [{name: "Soulheart", type: "equipment", system: {level: {value: 5}}}]);
  addActor("aGreater", "Source Greater", [{name: "Soulheart (Greater)", type: "equipment", system: {level: {value: 10}}}]);
  addActor("aPure", "Source Pure", [{name: "Soulheart (Pure)", type: "equipment", system: {level: {value: 20}}}]);
  addActor("aGear", "Source Gear", [{name: "Brass Gear", type: "equipment", system: {level: {value: 0}}}]);
  addActor("aRemnant", "Source Remnant", [{name: "Vile Remnant", type: "equipment", system: {level: {value: 7}}}]);
  addActor("aArt", "Source Art", [{name: "Test Painting", type: "equipment", system: {level: {value: 0}, price: {value: {gp: 500}}}}]);

  const pages = [
    {
      id: "pStd",
      name: "Room One",
      type: "text",
      text: {content: `<p>The pool glitters with a ${token("JournalEntry.toolbox.JournalEntryPage.itemPage", "soulheart")}. The first PC to touch this soulheart receives a brief memory of Aron visiting the room.</p><p>${token("Actor.aStd", "Source Standard")}</p>`}
    },
    {
      id: "pGreater",
      name: "Room Two",
      type: "text",
      text: {content: `<p>Inside the desk is a greater soulheart. The first PC receives a brief memory of Banijer in the room.</p><p>${token("Actor.aGreater", "Source Greater")}</p>`}
    },
    {
      id: "pPure",
      name: "Gallery Room",
      type: "text",
      text: {content: `<p>Upon returning the 13th piece of artwork, a pure soulheart appears.</p><p>${token("Actor.aPure", "Source Pure")}</p>`}
    },
    {
      id: "pGear",
      name: "Gear Room",
      type: "text",
      text: {content: `<p>A brass gear is hidden here.</p><p>${token("Actor.aGear", "Source Gear")}</p>`}
    },
    {
      id: "pRemnant",
      name: "Remnant Room",
      type: "text",
      text: {content: `<p>A vile remnant is buried here.</p><p>${token("Actor.aRemnant", "Source Remnant")}</p>`}
    },
    {
      id: "pArt",
      name: "Gallery",
      type: "text",
      text: {content: `<p>A painting hangs here.</p><p>${token("Actor.aArt", "Source Art")}</p>`}
    }
  ];
  addJournal("area", "2. Test Area", pages);
  const tableHtml = `
    <h2>Soulheart Locations</h2><table><tbody>
      ${makeSoulheartRow("2. Test Area", "area", "T1", "Room One", "area", "pStd")}
      ${makeSoulheartRow("2. Test Area", "area", "T2", "Room Two", "area", "pGreater")}
      ${makeSoulheartRow("2. Test Area", "area", "T3", "Gallery Room", "area", "pPure")}
    </tbody></table>
    <h2>Vile Remnant Locations</h2><table><tbody>
      ${makeSoulheartRow("2. Test Area", "area", "T4", "Remnant Room", "area", "pRemnant")}
    </tbody></table>
    <h2>Gear Locations</h2><table><tbody>
      ${makeSoulheartRow("2. Test Area", "area", "T5", "Gear Room", "area", "pGear")}
    </tbody></table>
    <h2>Lost Artwork Locations</h2><table><tbody>
      <tr><td><p>Painting</p></td><td><p>“Test Plaque”</p></td><td><p>${token("JournalEntry.area.JournalEntryPage.pArt", "T6")}</p></td></tr>
    </tbody></table>`;
  addJournal("toolbox", "Adventure Toolbox", [{id: "index", name: "Special Bastardhall Items", type: "text", text: {content: tableHtml}}]);
  entries.get("toolbox").pages.contents.push({...entries.get("toolbox").pages.get("index")});
  entries.get("toolbox").pages.get("index").parent = {id: "area"};
  entries.get("area").pages.get("pArt").parent = {id: "area", name: "2. Test Area"};
  const journals = {contents: [...entries.values()], get: (id) => entries.get(id)};
  const actorCollection = {contents: [...actors.values()], get: (id) => actors.get(id)};

  const catalog = discoverBastionCollectibles({journals, actors: actorCollection, i18n: fakeI18n});
  assert.equal(catalog.items.length, 6);
  assert.deepEqual(catalog.counts, {soulheart: 3, artwork: 1, gear: 1, remnant: 1});
  const std = catalog.byId["soulheart:T1"];
  assert.equal(std.tier, "standard");
  assert.equal(std.phantomKey, "mordimus");
  assert.equal(std.sourceActorId, "aStd");
  assert.equal(std.sourceItemName, "Soulheart");
  assert.equal(catalog.byId["soulheart:T2"].tier, "greater");
  assert.equal(catalog.byId["soulheart:T2"].phantomKey, "greely");
  assert.equal(catalog.byId["soulheart:T3"].tier, "pure");
  assert.equal(catalog.byId["soulheart:T3"].unlock, "artwork");
  assert.equal(catalog.byId["artwork:T6"].itemName, "Test Painting");
  assert.equal(catalog.byId["artwork:T6"].plaque, "“Test Plaque”");
  assert.equal(catalog.byId["gear:T5"].sourceActorId, "aGear");
  assert.equal(catalog.byId["remnant:T4"].sourceActorId, "aRemnant");
  assert.equal(catalog.sourceMap["soulheart:T1"].sourceActorId, "aStd");
});
