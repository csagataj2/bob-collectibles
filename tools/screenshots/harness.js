import {buildView} from "../../scripts/view.mjs";
import {deriveState} from "../../scripts/state.mjs";
import {buildDemo} from "./demo-data.mjs";

const params = new URLSearchParams(window.location.search);
const viewName = params.get("view") || "ledger";

function lookup(dictionary, key) {
  const path = String(key ?? "").replace(/^BOB_COLLECTIBLES\./, "").split(".");
  let value = dictionary;
  for (const part of path) value = value?.[part];
  return typeof value === "string" ? value : key;
}

function formatString(template, data) {
  return String(template ?? "").replace(/\{(\w+)\}/g, (match, key) => {
    const value = data?.[key];
    return value === undefined || value === null ? match : String(value);
  });
}

async function render() {
  const lang = await fetch("/lang/en.json").then((response) => response.json());
  const dictionary = lang.BOB_COLLECTIBLES ?? {};
  const i18n = {
    localize: (key) => lookup(dictionary, key),
    format: (key, data) => formatString(lookup(dictionary, key), data)
  };
  Handlebars.registerHelper("localize", (key) => lookup(dictionary, String(key)));

  const [templateText, demo] = await Promise.all([
    fetch("/templates/collectibles-panel.hbs").then((response) => response.text()),
    Promise.resolve(buildDemo(viewName))
  ]);
  const template = Handlebars.compile(templateText);
  const derived = deriveState(demo.catalog, demo.state);
  const view = buildView({
    catalog: demo.catalog,
    state: demo.state,
    derived,
    ui: demo.ui,
    campaign: demo.campaign,
    party: demo.party,
    actorsById: new Map(),
    activeChapter: demo.activeChapter,
    i18n
  });
  const panel = document.querySelector("#bastion-campaign-manager .panel");
  panel.innerHTML = template(view);

  if (viewName === "ledger") {
    for (const chapter of [...panel.querySelectorAll("details[data-bcol-chapter]")]) {
      const title = chapter.querySelector(".bcol-chapter-title")?.textContent ?? "";
      if (!title.includes("Chapter 2")) chapter.remove();
    }
  }
  const body = panel.querySelector(".bcol-body");
  if (body) body.scrollTop = 0;

  await document.fonts.ready;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  window.__screenshotReady = true;
}

render().catch((error) => {
  console.error(error);
  window.__screenshotError = String(error?.stack || error);
  window.__screenshotReady = true;
});
