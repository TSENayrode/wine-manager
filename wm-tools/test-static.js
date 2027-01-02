#!/usr/bin/env node
/*
 * Wine Manager — harnais de test du shim mobile (mobile/wm-static.js).
 * Usage : node wm-tools/test-static.js
 * Node >= 18, aucune dépendance npm. Charge le shim dans un contexte VM simulant
 * window/localStorage/Response, puis interroge l’API via fetch comme le fait app.js.
 */
"use strict";

const assert = require("assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");
const SHIM_PATH = path.join(ROOT, "mobile", "wm-static.js");
const CARGO_PATH = path.join(ROOT, "Cargo.toml");
const DATA_KEY = "wm-mobile-data-v1";
const BASE = "/wine-manager";

if (typeof Response !== "function" || typeof URL !== "function" || typeof globalThis.fetch !== "function") {
  console.error("KO  Node 18+ est requis (Response, URL et fetch natifs indisponibles).");
  process.exit(1);
}

// Version lue dans Cargo.toml, injectée comme le fait wm-tools/build-mobile.js.
function readVersion() {
  const toml = fs.readFileSync(CARGO_PATH, "utf8");
  const pkg = toml.match(/\[package\]([\s\S]*?)(?:\n\[|$)/);
  const m = pkg && pkg[1].match(/^\s*version\s*=\s*"([^"]+)"/m);
  if (!m) throw new Error("Version introuvable dans Cargo.toml");
  return m[1].trim();
}
const VERSION = readVersion();
let shimSource = fs.readFileSync(SHIM_PATH, "utf8");
if (shimSource.indexOf("__WM_VERSION__") === -1) throw new Error("Marqueur __WM_VERSION__ absent de mobile/wm-static.js");
shimSource = shimSource.split("__WM_VERSION__").join(VERSION);

class MemoryStorage {
  constructor() { this.map = new Map(); this.maxBytes = Infinity; }
  get length() { return this.map.size; }
  key(i) { const keys = Array.from(this.map.keys()); return i >= 0 && i < keys.length ? keys[i] : null; }
  getItem(k) { k = String(k); return this.map.has(k) ? this.map.get(k) : null; }
  removeItem(k) { this.map.delete(String(k)); }
  clear() { this.map.clear(); }
  setItem(k, v) {
    k = String(k); v = String(v);
    let total = Buffer.byteLength(v, "utf8");
    for (const [key, val] of this.map) if (key !== k) total += Buffer.byteLength(val, "utf8");
    if (total > this.maxBytes) {
      const e = new Error("QuotaExceededError");
      e.name = "QuotaExceededError"; e.code = 22;
      throw e;
    }
    this.map.set(k, v);
  }
}

function loadShim(storage, options) {
  options = options || {};
  const pageUrl = options.pageUrl || "https://tsenayrode.github.io/wine-manager/";
  const parsed = new URL(pageUrl);
  const registrations = [];
  const unregistrations = [];
  const sandbox = {
    console: { log: console.log, warn: function () {}, error: console.error },
    setTimeout, clearTimeout, URL, URLSearchParams, Response, TextEncoder, TextDecoder,
    localStorage: storage,
    location: { protocol: parsed.protocol, origin: parsed.origin, href: parsed.href, pathname: parsed.pathname },
    navigator: options.withServiceWorker ? {
      serviceWorker: {
        register: function (script) { registrations.push(script); return Promise.resolve({}); },
        getRegistrations: function () { return Promise.resolve([{ unregister: function () { unregistrations.push("wm"); return Promise.resolve(true); } }]); }
      }
    } : {},
    fetch: function () { return globalThis.fetch.apply(globalThis, arguments); }
  };
  if (options.document) sandbox.document = options.document;
  if (options.MutationObserver) sandbox.MutationObserver = options.MutationObserver;
  if (options.WMUpdate) sandbox.WMUpdate = options.WMUpdate;
  if (options.Capacitor) sandbox.Capacitor = options.Capacitor;
  if (options.navigator) sandbox.navigator = options.navigator;
  if (options.caches) sandbox.caches = options.caches;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(shimSource, sandbox, { filename: "mobile/wm-static.js" });
  sandbox.__registrations = registrations;
  sandbox.__unregistrations = unregistrations;
  return sandbox;
}

async function call(ctx, url, init) {
  const res = await ctx.fetch(url, init);
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch (e) { json = undefined; }
  return { status: res.status, ok: res.ok, contentType: res.headers.get("content-type") || "", text, json };
}
function get(ctx, p) { return call(ctx, p); }
function post(ctx, p, data) { return call(ctx, p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }); }

function localToday() { const d = new Date(); const p = (n) => (n < 10 ? "0" + n : String(n)); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); }
function currentYear() { return new Date().getFullYear(); }
function sortedKeys(o) { return Object.keys(o).sort(); }
function assertJsonOk(res, label) {
  assert.equal(res.status, 200, label + " : statut HTTP 200 attendu");
  assert.match(res.contentType, /^application\/json/, label + " : Content-Type JSON attendu");
}

// ---------------------------------------------------------------------------
// Scénarios
// ---------------------------------------------------------------------------
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

const storage = new MemoryStorage();
const S = { ctx: null, mainId: null, minimalId: null, whiteWineId: null, tastingId: null, whiteTastingId: null, aocId: null, finalAocId: null, photo: null };
const FICHE_EMPTY = {
  complement: "", alcool: "", contenance: "", classification: "", propriete: "", sol: "", type_vin: "",
  vinification: "", vieillissement: "", accords: "", saison: "", histoire: "", prix_vente: "", duree_vie: ""
};
const PLAN_EMPTY = { name: "Ma cave — casier principal", rows: 0, cols: 0, cells: [], shelves: [], walls: [] };
const WINE_KEYS = ["aoc", "apogee_start", "bottle_shape", "bought_date", "bought_where", "color", "country", "drink_until", "fiche", "grape", "id", "location", "name", "notes", "price", "producer", "quantity", "region", "vintage"];
const TASTING_KEYS = ["aromas", "comment", "date", "fraicheur", "id", "nose", "nose_notes", "onctuosite", "pairing", "palate", "palate_notes", "photo", "scale", "tanins", "visual", "visual_notes", "wine_id", "wine_name"];

test("état initial vide (plan par défaut, sans données de démo) et routage sous /wine-manager/", async () => {
  S.ctx = loadShim(storage);
  const ctx = S.ctx;
  assert.equal(ctx.WM_STATIC, true, "window.WM_STATIC doit valoir true");
  assert.equal(ctx.WMStatic.dataKey, DATA_KEY);
  assert.equal(ctx.WMStatic.storage, "localStorage");

  const st = await get(ctx, BASE + "/api/state");
  assertJsonOk(st, "state");
  assert.deepEqual(st.json, { wines: [], tastings: [], plan: PLAN_EMPTY, custom_aocs: [], temp_cellars: [], year: currentYear(), today: localToday() });
  assert.equal(storage.getItem(DATA_KEY), null, "aucune donnée ne doit être écrite avant la première mutation");

  assert.deepEqual((await get(ctx, "/api/wines")).json, []);
  assert.deepEqual((await get(ctx, "/api/tastings")).json, []);
  assert.deepEqual((await get(ctx, "/api/plan")).json, PLAN_EMPTY);
  assert.deepEqual((await get(ctx, "/api/state")).json, st.json, "un chemin /api/... absolu doit aussi fonctionner");

  const unknown = await get(ctx, BASE + "/api/inconnu");
  assert.equal(unknown.status, 404, "route inconnue : 404 comme le serveur");
  assert.equal(unknown.text, "Not found");
});

test("/api/version (version Cargo.toml, os web, can_update false) et refus de /api/update/install", async () => {
  const ctx = S.ctx;
  const v = await get(ctx, BASE + "/api/version");
  assertJsonOk(v, "version");
  assert.deepEqual(v.json, { version: VERSION, os: "web", can_update: false });
  assert.equal(ctx.WMStatic.version, VERSION);

  const install = await post(ctx, BASE + "/api/update/install", { tag: "v9.9.9" });
  assertJsonOk(install, "update/install");
  assert.equal(install.json.ok, false);
  assert.match(install.json.error, /mise à jour automatique n’est pas disponible en version mobile/);
  assert.match(install.json.error, /releases\/latest/);
  assert.equal(install.json.restarting, undefined, "aucun redémarrage simulé");

  const installGet = await get(ctx, BASE + "/api/update/install");
  assert.equal(installGet.status, 404, "GET /api/update/install n’existe pas, comme sur le serveur");
});

test("création de vin : réponse {ok, wine} identique en forme au serveur, valeurs par défaut et validation", async () => {
  const ctx = S.ctx;
  const payload = {
    name: "Château Test", producer: "Domaine Test", vintage: 2019, region: "Bordeaux", country: "  France  ", aoc: " Graves ",
    color: "Rouge", grape: "Cabernet Sauvignon", quantity: 3, price: 24.5, apogee_start: 2025, drink_until: 2032,
    bottle_shape: "bordelaise", location: "Cave", notes: "Note", bought_where: "  Caviste du coin  ", bought_date: " 2025-11-08 ",
    fiche: { histoire: "ignoré à la création" }
  };
  const res = await post(ctx, BASE + "/api/wines", payload);
  assertJsonOk(res, "add wine");
  assert.deepEqual(sortedKeys(res.json), ["ok", "wine"]);
  assert.equal(res.json.ok, true);
  const w = res.json.wine;
  S.mainId = w.id;
  assert.deepEqual(sortedKeys(w), WINE_KEYS);
  assert.ok(Number.isInteger(w.id) && w.id > 0 && w.id <= Number.MAX_SAFE_INTEGER, "id entier positif et exact en JS");
  const expected = Object.assign({}, payload, {
    id: w.id, country: "France", aoc: "Graves", bought_where: "Caviste du coin", bought_date: "2025-11-08", fiche: FICHE_EMPTY
  });
  assert.deepEqual(w, expected);
  assert.deepEqual(w.fiche, FICHE_EMPTY, "la fiche technique est vide à la création (le serveur ignore payload.fiche)");

  const bad = await post(ctx, BASE + "/api/wines", { name: "   ", producer: "X" });
  assertJsonOk(bad, "add wine sans nom");
  assert.deepEqual(bad.json, { ok: false, error: "Le nom du vin est obligatoire." });

  const min = await post(ctx, BASE + "/api/wines", { name: "Vin Minimal" });
  assertJsonOk(min, "add minimal wine");
  S.minimalId = min.json.wine && min.json.wine.id;
  assert.deepEqual(min.json.wine, {
    id: S.minimalId, name: "Vin Minimal", producer: "", vintage: 2021, region: "", country: "", aoc: "", color: "Rouge", grape: "",
    quantity: 1, price: 0, apogee_start: currentYear() + 2, drink_until: currentYear() + 8, bottle_shape: "", location: "", notes: "",
    bought_where: "", bought_date: "", fiche: FICHE_EMPTY
  });

  const st = await get(ctx, BASE + "/api/state");
  assert.equal(st.json.wines.length, 2);
  assert.deepEqual((await get(ctx, "/api/wines")).json, st.json.wines);
  assert.equal(JSON.parse(storage.getItem(DATA_KEY)).wines.length, 2, "sauvegarde après mutation");
});

test("mise à jour de vin (complète, partielle, id inconnu toléré comme le serveur)", async () => {
  const ctx = S.ctx;
  const id = S.mainId;
  const res = await post(ctx, BASE + "/api/wines/update", {
    id, name: "Château Test Modifié", producer: "Domaine Test", vintage: 2020, region: "Bordeaux", country: "  France  ", aoc: " Pessac-Léognan ",
    color: "Rouge", grape: "Merlot", quantity: 4, price: 27.9, apogee_start: 2026, drink_until: 2034, bottle_shape: "bordeaux",
    location: "Étagère", notes: "Mise à jour", bought_where: "  Caviste  ", bought_date: " 2026-01-02 "
  });
  assertJsonOk(res, "update");
  assert.deepEqual(res.json, { ok: true, message: "Vin modifié ✓" });

  let w = (await get(ctx, BASE + "/api/state")).json.wines.find((x) => x.id === id);
  assert.equal(w.name, "Château Test Modifié");
  assert.equal(w.vintage, 2020);
  assert.equal(w.aoc, "Pessac-Léognan");
  assert.equal(w.quantity, 4);
  assert.equal(w.price, 27.9);
  assert.equal(w.bought_where, "Caviste");
  assert.equal(w.bought_date, "2026-01-02");

  // Mise à jour partielle : seuls name et quantity changent, le reste est conservé.
  const part = await post(ctx, BASE + "/api/wines/update", { id, name: "Château Test", quantity: 5 });
  assert.deepEqual(part.json, { ok: true, message: "Vin modifié ✓" });
  w = (await get(ctx, "/api/wines")).json.find((x) => x.id === id);
  assert.equal(w.name, "Château Test");
  assert.equal(w.quantity, 5);
  assert.equal(w.producer, "Domaine Test");
  assert.equal(w.country, "France");
  assert.equal(w.aoc, "Pessac-Léognan");
  assert.equal(w.price, 27.9);
  assert.equal(w.notes, "Mise à jour");
  assert.equal(w.bought_where, "Caviste");

  const ghost = await post(ctx, BASE + "/api/wines/update", { id: 999999999, name: "Fantôme" });
  assert.deepEqual(ghost.json, { ok: true, message: "Vin modifié ✓" }, "id inconnu : ok sans erreur, comportement du serveur");
  assert.equal((await get(ctx, "/api/wines")).json.length, 2);
});

test("delta de stock : ajout, rachat (prix/lieu/date), plancher à 0", async () => {
  const ctx = S.ctx;
  const id = S.mainId;
  let r = await post(ctx, BASE + "/api/wines/delta", { id, delta: 2, price: 30.5, bought_where: "  Domaine  ", bought_date: " 2026-02-03 " });
  assertJsonOk(r, "delta +2");
  assert.deepEqual(r.json, { ok: true, message: "Stock mis à jour ✓" });
  let w = (await get(ctx, "/api/wines")).json.find((x) => x.id === id);
  assert.equal(w.quantity, 7, "5 + 2");
  assert.equal(w.price, 30.5);
  assert.equal(w.bought_where, "Domaine");
  assert.equal(w.bought_date, "2026-02-03");

  r = await post(ctx, BASE + "/api/wines/delta", { id, delta: -100 });
  assert.deepEqual(r.json, { ok: true, message: "Stock mis à jour ✓" });
  w = (await get(ctx, "/api/wines")).json.find((x) => x.id === id);
  assert.equal(w.quantity, 0, "le stock ne devient jamais négatif");
  assert.equal(w.price, 30.5, "prix conservé si absent de la requête");
  assert.equal(w.bought_where, "Domaine");

  r = await post(ctx, BASE + "/api/wines/delta", { id, delta: 3, price: -5 });
  assert.deepEqual(r.json, { ok: true, message: "Stock mis à jour ✓" });
  w = (await get(ctx, "/api/wines")).json.find((x) => x.id === id);
  assert.equal(w.quantity, 3);
  assert.equal(w.price, 0, "prix borné à 0");
  assert.equal(w.bought_where, "Domaine", "lieu d’achat conservé si absent");

  r = await post(ctx, BASE + "/api/wines/delta", { id, delta: 1, price: 29.9 });
  w = (await get(ctx, "/api/wines")).json.find((x) => x.id === id);
  assert.equal(w.quantity, 4);
  assert.equal(w.price, 29.9);

  const ghost = await post(ctx, BASE + "/api/wines/delta", { id: 42, delta: 5 });
  assert.deepEqual(ghost.json, { ok: true, message: "Stock mis à jour ✓" });
});

test("fiche technique : enregistrement partiel, nettoyage/limites, vin introuvable", async () => {
  const ctx = S.ctx;
  const id = S.mainId;
  const first = await post(ctx, BASE + "/api/wines/fiche", {
    id, fiche: { histoire: "  Belle histoire  ", alcool: " 13,5 ", complement: "", accords: "Fromage", propriete: "P".repeat(200) }
  });
  assertJsonOk(first, "fiche");
  assert.deepEqual(sortedKeys(first.json), ["ok", "wine"]);
  assert.equal(first.json.ok, true);
  assert.equal(first.json.wine.id, id);
  assert.deepEqual(first.json.wine.fiche, Object.assign({}, FICHE_EMPTY, {
    histoire: "Belle histoire", alcool: "13,5", accords: "Fromage", propriete: "P".repeat(160)
  }));

  const second = await post(ctx, BASE + "/api/wines/fiche", { id, fiche: { saison: "Automne" } });
  assert.equal(second.json.ok, true);
  assert.deepEqual(second.json.wine.fiche, Object.assign({}, FICHE_EMPTY, {
    histoire: "Belle histoire", alcool: "13,5", accords: "Fromage", propriete: "P".repeat(160), saison: "Automne"
  }), "les champs absents de la requête sont conservés");

  const saved = (await get(ctx, BASE + "/api/wines")).json.find((x) => x.id === id);
  assert.deepEqual(saved.fiche, second.json.wine.fiche);

  const ghost = await post(ctx, BASE + "/api/wines/fiche", { id: 123456789, fiche: { histoire: "x" } });
  assert.deepEqual(ghost.json, { ok: false, error: "Vin introuvable." });
});

test("AOC personnalisée : ajout, doublon insensible à la casse ASCII, validation, suppression", async () => {
  const ctx = S.ctx;
  const add = await post(ctx, BASE + "/api/aocs", { name: "  Cotes Perso  ", country: " France ", region: "Bordeaux", level: "AOC", desc: "  Ma description  " });
  assertJsonOk(add, "aoc");
  assert.deepEqual(sortedKeys(add.json), ["aoc", "ok"]);
  assert.equal(add.json.ok, true);
  const aoc = add.json.aoc;
  S.aocId = aoc.id;
  assert.deepEqual(sortedKeys(aoc), ["country", "desc", "id", "level", "name", "region"]);
  assert.deepEqual(aoc, { id: aoc.id, name: "Cotes Perso", country: "France", region: "Bordeaux", level: "AOC", desc: "Ma description" });

  const dup = await post(ctx, BASE + "/api/aocs", { name: "COTES PERSO" });
  assert.deepEqual(dup.json, { ok: false, error: "Cette AOC est déjà dans votre liste." });

  const empty = await post(ctx, BASE + "/api/aocs", { name: "   " });
  assert.deepEqual(empty.json, { ok: false, error: "Le nom de l’AOC est obligatoire." });

  let st = await get(ctx, BASE + "/api/state");
  assert.equal(st.json.custom_aocs.length, 1);

  const del = await post(ctx, BASE + "/api/aocs/delete", { id: aoc.id });
  assert.deepEqual(del.json, { ok: true, message: "AOC supprimée ✓" });
  st = await get(ctx, BASE + "/api/state");
  assert.deepEqual(st.json.custom_aocs, []);

  // Une AOC finale pour vérifier la persistance après rechargement.
  const again = await post(ctx, BASE + "/api/aocs", { name: "Cotes Perso", country: "France", region: "Bordeaux", level: "AOC", desc: "Pour persistance" });
  assert.equal(again.json.ok, true);
  S.finalAocId = again.json.aoc.id;
});

test("dégustation : barème, arômes, profil, tanins des vins rouges seulement, valeurs bornées", async () => {
  const ctx = S.ctx;
  const res = await post(ctx, BASE + "/api/tastings", {
    wine_id: S.mainId, wine_name: "Château Test 2020", visual: 2.5, visual_notes: "Robe rubis", nose: 6, nose_notes: "Fruits noirs",
    aromas: "Cerise,  Vanille ,, Épices ", palate: 8.5, palate_notes: "Belle longueur", comment: "Très bon", pairing: "Magret",
    onctuosite: 4, fraicheur: 7, tanins: 5
  });
  assertJsonOk(res, "tasting");
  assert.deepEqual(sortedKeys(res.json), ["id", "message", "ok"]);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.message, "Dégustation enregistrée ✓");
  const id = res.json.id;
  S.tastingId = id;
  assert.ok(Number.isInteger(id) && id > 0);

  let st = await get(ctx, BASE + "/api/state");
  let t = st.json.tastings.find((x) => x.id === id);
  assert.deepEqual(sortedKeys(t), TASTING_KEYS);
  assert.deepEqual(t, {
    id, wine_id: S.mainId, wine_name: "Château Test 2020", date: localToday(), visual: 2.5, visual_notes: "Robe rubis",
    nose: 6, nose_notes: "Fruits noirs", aromas: ["Cerise", "Vanille", "Épices"], palate: 8.5, palate_notes: "Belle longueur",
    comment: "Très bon", pairing: "Magret", photo: "", onctuosite: 4, fraicheur: 7, tanins: 5, scale: 2
  });
  assert.deepEqual((await get(ctx, "/api/tastings")).json, st.json.tastings);

  // Vin blanc : scores bornés, tanins forcés à null, branches non numériques -> null.
  const wres = await post(ctx, BASE + "/api/wines", { name: "Blanc Test", color: "Blanc" });
  S.whiteWineId = wres.json.wine.id;
  const wresT = await post(ctx, BASE + "/api/tastings", {
    wine_id: S.whiteWineId, wine_name: "Blanc Test", visual: 99, nose: -2, palate: 7, aromas: "", tanins: 8, onctuosite: 12, fraicheur: "x"
  });
  assert.equal(wresT.json.ok, true);
  S.whiteTastingId = wresT.json.id;
  t = (await get(ctx, "/api/tastings")).json.find((x) => x.id === S.whiteTastingId);
  assert.equal(t.visual, 3, "Œil borné à 3");
  assert.equal(t.nose, 0, "Nez borné à 0");
  assert.equal(t.palate, 7);
  assert.equal(t.tanins, null, "pas de tanins pour un vin blanc");
  assert.equal(t.onctuosite, 10, "branche bornée à 10");
  assert.equal(t.fraicheur, null, "valeur non numérique -> null");
  assert.deepEqual(t.aromas, []);

  // Cas par défaut : aucun score fourni.
  const dres = await post(ctx, BASE + "/api/tastings", { wine_id: S.mainId, wine_name: "Défauts" });
  assert.equal(dres.json.ok, true);
  t = (await get(ctx, "/api/tastings")).json.find((x) => x.id === dres.json.id);
  assert.equal(t.visual, 1.5); assert.equal(t.nose, 3.5); assert.equal(t.palate, 5);
  assert.equal(t.onctuosite, null); assert.equal(t.fraicheur, null); assert.equal(t.tanins, null);
  assert.equal(t.scale, 2); assert.equal(t.photo, ""); assert.equal(t.date, localToday());
  const delDefault = await post(ctx, BASE + "/api/tastings/delete", { id: dres.json.id });
  assert.deepEqual(delDefault.json, { ok: true, message: "Dégustation supprimée ✓" });
});

test("photo de dégustation : validation puis stockage en data URL dans le champ photo", async () => {
  const ctx = S.ctx;
  const id = S.tastingId;
  const validPng = "data:image/png;base64," + Buffer.alloc(80, 3).toString("base64");
  const validWebp = "data:image/webp;base64," + Buffer.alloc(70, 5).toString("base64");
  const validJpeg = "data:image/jpeg;base64," + Buffer.alloc(96, 7).toString("base64");
  S.photo = validJpeg;

  let r = await post(ctx, BASE + "/api/tastings/photo", { tasting_id: id, data: "data:text/plain;base64," + Buffer.alloc(80, 1).toString("base64") });
  assert.deepEqual(r.json, { ok: false, error: "Format d'image non reconnu (JPEG, PNG ou WebP)." });

  r = await post(ctx, BASE + "/api/tastings/photo", { tasting_id: id, data: "data:image/png;base64," + Buffer.alloc(10, 1).toString("base64") });
  assert.deepEqual(r.json, { ok: false, error: "Image vide." });

  r = await post(ctx, BASE + "/api/tastings/photo", { tasting_id: id, data: "data:image/jpeg;base64," + "!".repeat(100) });
  assert.deepEqual(r.json, { ok: false, error: "Image illisible." });

  r = await post(ctx, BASE + "/api/tastings/photo", { tasting_id: 424242, data: validPng });
  assert.deepEqual(r.json, { ok: false, error: "Dégustation introuvable." });

  // Formats acceptés et remplacement de l’ancienne photo.
  r = await post(ctx, BASE + "/api/tastings/photo", { tasting_id: id, data: validPng });
  assertJsonOk(r, "photo png");
  assert.deepEqual(r.json, { ok: true, message: "Photo enregistrée ✓", photo: validPng });
  assert.equal((await get(ctx, "/api/tastings")).json.find((x) => x.id === id).photo, validPng);

  r = await post(ctx, BASE + "/api/tastings/photo", { tasting_id: id, data: validWebp });
  assert.deepEqual(r.json, { ok: true, message: "Photo enregistrée ✓", photo: validWebp });
  assert.equal((await get(ctx, "/api/tastings")).json.find((x) => x.id === id).photo, validWebp);

  r = await post(ctx, BASE + "/api/tastings/photo", { tasting_id: id, data: validJpeg });
  assert.deepEqual(r.json, { ok: true, message: "Photo enregistrée ✓", photo: validJpeg });
  assert.equal((await get(ctx, "/api/tastings")).json.find((x) => x.id === id).photo, validJpeg, "la photo est bien la data URL complète");

  // Photo « brute » trop lourde : > 9 000 000 octets de corps, comme le serveur (limite 6 Mo).
  const huge = "data:image/jpeg;base64," + "A".repeat(9000100);
  r = await post(ctx, BASE + "/api/tastings/photo", { tasting_id: id, data: huge });
  assert.deepEqual(r.json, { ok: false, error: "Photo trop lourde (6 Mo max)." });
  assert.equal((await get(ctx, "/api/tastings")).json.find((x) => x.id === id).photo, validJpeg, "photo inchangée après refus");
});

test("quota localStorage : message clair, photo refusée sans altérer les données existantes", async () => {
  const ctx = S.ctx;
  const id = S.tastingId;
  const before = (await get(ctx, "/api/state")).json;
  const bigPhoto = "data:image/jpeg;base64," + crypto.randomBytes(90000).toString("base64");
  storage.maxBytes = Buffer.byteLength(storage.getItem(DATA_KEY), "utf8") + 1000;
  let r;
  try { r = await post(ctx, BASE + "/api/tastings/photo", { tasting_id: id, data: bigPhoto }); }
  finally { storage.maxBytes = Infinity; }
  assertJsonOk(r, "photo en quota");
  assert.equal(r.json.ok, false);
  assert.equal(r.json.error, "Stockage du navigateur plein : impossible d’enregistrer la photo. Supprimez d’anciennes photos ou vins, puis réessayez.");
  const after = (await get(ctx, "/api/state")).json;
  assert.deepEqual(after, before, "l’état précédent reste intact après un dépassement de quota");

  // Même contrôle pour une mutation ordinaire (création de vin).
  storage.maxBytes = Buffer.byteLength(storage.getItem(DATA_KEY), "utf8");
  try { r = await post(ctx, BASE + "/api/wines", { name: "Vin en trop" }); }
  finally { storage.maxBytes = Infinity; }
  assert.deepEqual(r.json, { ok: false, error: "Stockage du navigateur plein : impossible d’enregistrer les modifications. Supprimez d’anciennes photos ou vins, puis réessayez." });
  assert.deepEqual((await get(ctx, "/api/state")).json, before, "aucune donnée partiellement enregistrée");
});

test("plan de cave : migration, emplacements synchronisés et validation", async () => {
  const ctx = S.ctx;
  // 1) Plan invalide (nom manquant) : refus, plan inchangé.
  let r = await post(ctx, BASE + "/api/plan/update", { plan: { shelves: [] } });
  assert.deepEqual(r.json, { ok: false, error: "Plan invalide." });
  r = await post(ctx, BASE + "/api/plan/update", {});
  assert.deepEqual(r.json, { ok: false, error: "Plan invalide." });

  // 2) Ancienne grille (cells/rows/cols) -> étagères, puis emplacement des vins.
  r = await post(ctx, BASE + "/api/plan/update", { plan: {
    name: "Cave de test", rows: 2, cols: 2,
    cells: [
      { row: 0, col: 1, label: "B1", wine_id: S.minimalId },
      { row: 0, col: 0, label: "A1", wine_id: S.mainId },
      { row: 1, col: 0, label: "A2", wine_id: null }
    ],
    shelves: [], walls: [{ id: "mur-1", label: "", orientation: "diagonale", x: 200, y: -5, length: 2 }]
  } });
  assertJsonOk(r, "plan cells");
  assert.deepEqual(r.json, { ok: true, message: "Plan sauvegardé ✓" });
  let plan = (await get(ctx, "/api/plan")).json;
  assert.equal(plan.name, "Cave de test");
  assert.deepEqual([plan.rows, plan.cols, plan.cells], [0, 0, []]);
  assert.deepEqual(plan.walls, [{ id: "mur-1", label: "Mur", orientation: "horizontal", x: 96, y: 0, length: 8 }]);
  assert.equal(plan.shelves.length, 2);
  assert.deepEqual(plan.shelves[0], {
    id: "shelf-1", label: "Étagère 1", kind: "", orientation: "horizontal", x: 8, y: 8, length: 84, slots: 2, tiers: 1, wall_id: "",
    slot_wine_ids: [S.mainId, S.minimalId]
  });
  assert.deepEqual(plan.shelves[1], {
    id: "shelf-2", label: "Étagère 2", kind: "", orientation: "horizontal", x: 8, y: 28, length: 84, slots: 1, tiers: 1, wall_id: "",
    slot_wine_ids: [null]
  });
  let wines = (await get(ctx, "/api/wines")).json;
  assert.equal(wines.find((w) => w.id === S.mainId).location, "Étagère 1 · étage 1 · place 1");
  assert.equal(wines.find((w) => w.id === S.minimalId).location, "Étagère 1 · étage 1 · place 2");

  // 3) Plan libre : mur du fond, étagère sur ce mur, deux étages ; suppression d’un emplacement.
  r = await post(ctx, BASE + "/api/plan/update", { plan: {
    name: "Cave de test", rows: 0, cols: 0, cells: [],
    shelves: [{
      id: "sh-1", label: "Étagère du fond", kind: "Rouges", orientation: "vertical", x: 8, y: 3, length: 46,
      slots: 2, tiers: 2, wall_id: "north", slot_wine_ids: [S.mainId, null, null, S.minimalId]
    }],
    walls: [{ id: "mur-1", label: "Cloison", orientation: "vertical", x: 50, y: 50, length: 40 }]
  } });
  assert.deepEqual(r.json, { ok: true, message: "Plan sauvegardé ✓" });
  plan = (await get(ctx, "/api/plan")).json;
  assert.equal(plan.shelves[0].orientation, "horizontal", "un mur north impose une étagère horizontale");
  assert.deepEqual(plan.shelves[0].slot_wine_ids, [S.mainId, null, null, S.minimalId]);
  wines = (await get(ctx, "/api/wines")).json;
  assert.equal(wines.find((w) => w.id === S.mainId).location, "Mur du fond — Étagère du fond · étage 1 · place 1");
  assert.equal(wines.find((w) => w.id === S.minimalId).location, "Mur du fond — Étagère du fond · étage 2 · place 2");

  // 4) Le vin minimal n’est plus rangé (retiré du plan) : son emplacement est effacé.
  const mainSlot = await get(ctx, BASE + "/api/state");
  assert.equal(mainSlot.json.plan.shelves[0].slot_wine_ids[3], S.minimalId);
  r = await post(ctx, BASE + "/api/plan/update", { plan: {
    name: "Cave de test", rows: 0, cols: 0, cells: [],
    shelves: [{ id: "sh-1", label: "Étagère du fond", kind: "Rouges", orientation: "horizontal", x: 8, y: 3, length: 46, slots: 2, tiers: 2, wall_id: "north", slot_wine_ids: [S.mainId, null, null, null] }],
    walls: []
  } });
  assert.equal(r.json.ok, true);
  wines = (await get(ctx, "/api/wines")).json;
  assert.equal(wines.find((w) => w.id === S.mainId).location, "Mur du fond — Étagère du fond · étage 1 · place 1");
  assert.equal(wines.find((w) => w.id === S.minimalId).location, "", "un vin qui n’est plus rangé perd son emplacement");
});

test("mur intégré « Mur de l'entrée » : libellé et emplacement identiques à web/app.js (apostrophe ASCII)", async () => {
  const ctx = S.ctx;
  const r = await post(ctx, BASE + "/api/plan/update", { plan: {
    name: "Cave de test", rows: 0, cols: 0, cells: [],
    shelves: [{ id: "sh-1", label: "Étagère du fond", kind: "Rouges", orientation: "vertical", x: 8, y: 3, length: 46, slots: 2, tiers: 2, wall_id: "south", slot_wine_ids: [S.mainId, null, null, null] }],
    walls: []
  } });
  assert.deepEqual(r.json, { ok: true, message: "Plan sauvegardé ✓" });
  const wines = (await get(ctx, "/api/wines")).json;
  assert.equal(wines.find((w) => w.id === S.mainId).location, "Mur de l'entrée — Étagère du fond · étage 1 · place 1");

  // Les murs intégrés du shim doivent rester strictement identiques à ceux du frontend (id + libellé).
  const appJs = fs.readFileSync(path.join(ROOT, "web", "app.js"), "utf8");
  const appWalls = appJs.match(/const BUILTIN_WALLS = \[([\s\S]*?)\];/);
  const shimWalls = fs.readFileSync(SHIM_PATH, "utf8").match(/var BUILTIN_WALLS = \[([\s\S]*?)\];/);
  assert.ok(appWalls, "BUILTIN_WALLS introuvable dans web/app.js");
  assert.ok(shimWalls, "BUILTIN_WALLS introuvable dans mobile/wm-static.js");
  const labels = (block) => Array.from(block.matchAll(/id:\s*"([a-z]+)",\s*label:\s*"([^"]+)"/g)).map((x) => [x[1], x[2]]);
  assert.deepEqual(labels(shimWalls[1]), labels(appWalls[1]), "mêmes murs intégrés (id + libellé) que web/app.js");
  assert.equal(labels(shimWalls[1]).length, 4);
});

test("suppression photo, dégustation, vin (emplacements libérés) et AOC sans effet de bord", async () => {
  const ctx = S.ctx;
  // Photo retirée.
  let r = await post(ctx, BASE + "/api/tastings/photo/delete", { tasting_id: S.tastingId });
  assertJsonOk(r, "photo delete");
  assert.deepEqual(r.json, { ok: true, message: "Photo retirée ✓" });
  assert.equal((await get(ctx, "/api/tastings")).json.find((x) => x.id === S.tastingId).photo, "");
  r = await post(ctx, BASE + "/api/tastings/photo/delete", { tasting_id: S.tastingId });
  assert.deepEqual(r.json, { ok: true, message: "Photo retirée ✓" }, "retirer une photo déjà absente reste ok");
  r = await post(ctx, BASE + "/api/tastings/photo/delete", { tasting_id: 999999 });
  assert.deepEqual(r.json, { ok: false, error: "Dégustation introuvable." });

  // Suppression de la dégustation du vin blanc, puis du vin blanc (id inexact : rien ne change).
  r = await post(ctx, BASE + "/api/tastings/delete", { id: S.whiteTastingId });
  assert.deepEqual(r.json, { ok: true, message: "Dégustation supprimée ✓" });
  r = await post(ctx, BASE + "/api/tastings/delete", { id: S.whiteTastingId });
  assert.deepEqual(r.json, { ok: true, message: "Dégustation supprimée ✓" }, "suppression idempotente comme le serveur");
  r = await post(ctx, BASE + "/api/wines/delete", { id: S.whiteWineId });
  assert.deepEqual(r.json, { ok: true, message: "Vin supprimé ✓" });
  assert.ok(!(await get(ctx, "/api/wines")).json.some((w) => w.id === S.whiteWineId));
  assert.ok(!(await get(ctx, "/api/tastings")).json.some((t) => t.id === S.whiteTastingId));

  // Suppression du vin minimal, rangé dans le plan : son emplacement devient null.
  r = await post(ctx, BASE + "/api/wines/delete", { id: S.minimalId });
  assert.deepEqual(r.json, { ok: true, message: "Vin supprimé ✓" });
  let st = await get(ctx, BASE + "/api/state");
  assert.ok(!st.json.wines.some((w) => w.id === S.minimalId));
  assert.equal(st.json.plan.shelves[0].slot_wine_ids[1] !== null || st.json.plan.shelves[0].slot_wine_ids[3] !== null, false, "l’emplacement du vin supprimé est libéré");
  assert.deepEqual(st.json.plan.shelves[0].slot_wine_ids, [S.mainId, null, null, null]);

  // Suppression d’une AOC inexistante : ok quand même (retain du serveur).
  r = await post(ctx, BASE + "/api/aocs/delete", { id: 987654321 });
  assert.deepEqual(r.json, { ok: true, message: "AOC supprimée ✓" });
});

test("endpoints web : erreur JSON propre, affichable telle quelle par app.js (post → e.message)", async () => {
  for (const route of ["/api/web/search", "/api/web/fetch"]) {
    for (const payload of [{ q: "Château Margaux 2015" }, { url: "https://exemple.fr/vin" }, {}]) {
      const r = await post(S.ctx, BASE + route, payload);
      assertJsonOk(r, route);
      assert.deepEqual(sortedKeys(r.json), ["error", "ok"], route + " : forme {ok:false,error}");
      assert.equal(r.json.ok, false);
      assert.equal(r.json.error, "La recherche web et l’import de page ne sont pas disponibles ici. Vérifiez votre connexion, puis rechargez la page.");
    }
    const g = await get(S.ctx, BASE + route);
    assert.equal(g.status, 404, route + " en GET n’existe pas, comme sur le serveur");
  }
  // Rappel du chemin UI : post() dans app.js convertit {ok:false,error} en Error(error), affichée par webRunSearch/webFetchUrl.
  const simulatePost = async (pathname, data) => { const r = await post(S.ctx, BASE + pathname, data); if (r.json && r.json.ok === false) throw new Error(r.json.error || "Erreur"); return r.json; };
  await assert.rejects(() => simulatePost("/api/web/search", { q: "test" }), (e) => e.message === "La recherche web et l’import de page ne sont pas disponibles ici. Vérifiez votre connexion, puis rechargez la page.");
});

test("persistance après « rechargement » : nouveau contexte shim sur le même localStorage", async () => {
  const before = (await get(S.ctx, BASE + "/api/state")).json;
  assert.equal(before.wines.length, 1);
  assert.equal(before.wines[0].id, S.mainId);
  assert.equal(before.wines[0].name, "Château Test");
  assert.equal(before.wines[0].quantity, 4);
  assert.equal(before.wines[0].fiche.saison, "Automne");
  assert.equal(before.tastings.length, 1);
  assert.equal(before.tastings[0].id, S.tastingId);
  assert.equal(before.tastings[0].photo, "");
  assert.equal(before.custom_aocs.length, 1);
  assert.equal(before.custom_aocs[0].id, S.finalAocId);
  assert.equal(before.plan.shelves[0].slot_wine_ids[0], S.mainId);

  // Nouveau contexte VM = page rechargée : même stockage, aucune variable JS conservée.
  const ctx2 = loadShim(storage);
  const after = (await get(ctx2, BASE + "/api/state")).json;
  assert.deepEqual(after, before, "l’état complet doit survivre au rechargement");
  assert.deepEqual((await get(ctx2, BASE + "/api/version")).json, { version: VERSION, os: "web", can_update: false });

  // Les compteurs d’identifiants continuent après les anciens (pas de collision).
  const extra = await post(ctx2, BASE + "/api/wines", { name: "Après rechargement" });
  assert.equal(extra.json.ok, true);
  assert.ok(extra.json.wine.id > S.finalAocId && extra.json.wine.id > S.mainId, "nouvel id strictement supérieur aux anciens");
  const list = (await get(ctx2, "/api/wines")).json;
  assert.equal(new Set(list.map((w) => w.id)).size, list.length, "identifiants uniques");

  // Une nouvelle page doit lire la dernière version des données.
  const ctx3 = loadShim(storage);
  assert.ok((await get(ctx3, BASE + "/api/wines")).json.some((w) => w.name === "Après rechargement"));
  S.ctx = ctx2;
});

test("service worker : enregistré en relatif uniquement en http/https, jamais en file:// ; /api/ jamais intercepté", async () => {
  const httpCtx = loadShim(new MemoryStorage(), { withServiceWorker: true, pageUrl: "https://tsenayrode.github.io/wine-manager/" });
  assert.deepEqual(httpCtx.__registrations, ["sw.js"]);
  const localCtx = loadShim(new MemoryStorage(), { withServiceWorker: true, pageUrl: "http://127.0.0.1:8080/" });
  assert.deepEqual(localCtx.__registrations, ["sw.js"]);
  const fileCtx = loadShim(new MemoryStorage(), { withServiceWorker: true, pageUrl: "file:///C:/wine-manager/index.html" });
  assert.deepEqual(fileCtx.__registrations, [], "aucun service worker en file://");

  // Le service worker ne doit contenir aucun respondWith pour /api/ : contrôle statique du code source.
  const sw = fs.readFileSync(path.join(ROOT, "mobile", "sw.js"), "utf8");
  assert.match(sw, /url\.pathname\.indexOf\("\/api\/"\) !== -1/);
  assert.match(sw, /url\.href\.indexOf\("\/api\/"\) !== -1/);
  assert.ok(sw.indexOf("if (url.pathname.indexOf(\"/api/\")") !== -1, "garde /api/ avant tout respondWith");
  // Cause racine des mises à jour figées dans l’APK : les URL proxy CapacitorHttp (same-origin) ne doivent jamais être interceptées.
  assert.ok(sw.indexOf('url.pathname.indexOf("/_capacitor_") !== -1') !== -1, "URL internes Capacitor (/_capacitor_…) ignorées");
  assert.ok(sw.indexOf('url.href.indexOf("_capacitor_") !== -1') !== -1, "proxy CapacitorHttp ignoré");
  assert.ok(sw.indexOf("url.searchParams.has(\"u\")") !== -1, "paramètre ?u= du proxy ignoré");
  // Liste blanche de l’app-shell : seuls les fichiers de APP_SHELL sont gérés.
  assert.ok(sw.indexOf("function dansAppShell(url)") !== -1, "liste blanche APP_SHELL");
  assert.ok(sw.indexOf("if (!dansAppShell(url)) return;") !== -1, "aucune interception hors app-shell");
  // Préchargement forcé depuis le réseau (jamais l’ancien cache HTTP) et network-first pour les assets.
  assert.ok(sw.indexOf('new Request(u, { cache: "reload" })') !== -1, "cache.addAll avec cache reload");
  assert.ok(sw.indexOf("caches.match(request).then(function (cached)") === -1, "plus de cache-first aveugle sur les assets");
  assert.ok(sw.indexOf("return caches.match(request, { ignoreSearch: true });") !== -1, "repli hors-ligne sur le cache");
  const iFetchAsset = sw.indexOf("// Assets de l’app-shell : network-first");
  assert.ok(iFetchAsset !== -1 && sw.slice(iFetchAsset).indexOf("fetch(request).then") !== -1 && sw.slice(iFetchAsset).indexOf("fetch(request).then") < sw.slice(iFetchAsset).indexOf("caches.match(request"), "assets : réseau d’abord, cache en secours");
  // cache.put("index.html") réservé aux navigations.
  assert.equal(sw.split('cache.put("index.html"').length - 1, 1, "index.html mis en cache uniquement pour les navigations");
});

test("service worker : jamais enregistré dans l’application native (APK), nettoyage des anciens service workers et caches", async () => {
  const deleted = [];
  const fakeCaches = {
    keys: function () { return Promise.resolve(["wm-mobile-0.10.5", "autre-cache"]); },
    "delete": function (k) { deleted.push(k); return Promise.resolve(true); }
  };
  // APK récente : pont WMUpdate présent, same-origin https://localhost (le SW y était enregistré avant v0.10.6).
  const ctxApk = loadShim(new MemoryStorage(), {
    withServiceWorker: true, pageUrl: "https://localhost/", caches: fakeCaches,
    WMUpdate: { installer: function () {} }
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(Array.from(ctxApk.__registrations), [], "APK : aucun enregistrement de service worker");
  assert.deepEqual(Array.from(ctxApk.__unregistrations), ["wm"], "APK : service worker existant désinscrit");
  assert.deepEqual(deleted, ["wm-mobile-0.10.5"], "APK : seuls les caches wm-mobile-* sont supprimés");
  assert.ok(ctxApk.WMStatic && ctxApk.WMStatic.version === VERSION, "shim toujours fonctionnel");

  // Application Capacitor native sans pont WMUpdate (plateforme native) : même comportement.
  deleted.length = 0;
  const ctxCap = loadShim(new MemoryStorage(), {
    withServiceWorker: true, pageUrl: "https://localhost/", caches: fakeCaches,
    Capacitor: { isNativePlatform: function () { return true; } }
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(Array.from(ctxCap.__registrations), [], "Capacitor natif : aucun enregistrement de service worker");
  assert.deepEqual(Array.from(ctxCap.__unregistrations), ["wm"], "Capacitor natif : SW désinscrit");
  assert.deepEqual(deleted, ["wm-mobile-0.10.5"], "Capacitor natif : caches wm-mobile-* supprimés");

  // PWA navigateur (ni WMUpdate ni Capacitor natif) : le service worker reste enregistré, rien n’est supprimé.
  deleted.length = 0;
  const ctxPwa = loadShim(new MemoryStorage(), {
    withServiceWorker: true, pageUrl: "https://tsenayrode.github.io/wine-manager/", caches: fakeCaches
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(Array.from(ctxPwa.__registrations), ["sw.js"], "PWA navigateur : sw.js toujours enregistré");
  assert.deepEqual(Array.from(ctxPwa.__unregistrations), [], "PWA navigateur : aucun service worker désinscrit");
  assert.deepEqual(deleted, [], "PWA navigateur : aucun cache supprimé");
});

test("interface de mise à jour : bouton d’installation masqué, statut remplacé par le lien Releases, sans boucle", async () => {
  // DOM minimal simulant les éléments de #updateCard et la carte « À propos ».
  function fakeElement(initial) {
    const attrs = {};
    let html = "";
    let text = null;
    const el = {
      hidden: false,
      className: "",
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      setAttribute(k, v) { attrs[k] = String(v); },
      querySelector() { return null; },
      get innerHTML() { return html; },
      set innerHTML(v) { html = String(v); text = null; },
      get textContent() { return text !== null ? text : html.replace(/<[^>]*>/g, ""); },
      set textContent(v) { text = String(v); html = String(v); }
    };
    return Object.assign(el, initial || {});
  }
  const aboutHint = fakeElement();
  const about = fakeElement();
  about.querySelector = (sel) => (sel === ".hint" ? aboutHint : null);
  const updateHint = fakeElement();
  const E = {
    "#updateInstallBtn": fakeElement({ hidden: true }),
    "#updateStatus": fakeElement(),
    "#updateLatest": fakeElement(),
    "#updateCurrent": fakeElement(),
    "#updateCard": fakeElement(),
    ".about-card": about,
    "#updateCard .hint": updateHint
  };
  const fakeDocument = { readyState: "complete", querySelector: (sel) => E[sel] || null };
  let trigger = null;
  function FakeMutationObserver(cb) { this.cb = cb; }
  FakeMutationObserver.prototype.observe = function () { trigger = () => this.cb([]); };

  const domStorage = new MemoryStorage();
  const ctx = loadShim(domStorage, {
    withServiceWorker: true, pageUrl: "https://tsenayrode.github.io/wine-manager/",
    document: fakeDocument, MutationObserver: FakeMutationObserver
  });
  assert.equal(typeof trigger, "function", "l’observateur doit surveiller #updateCard");
  assert.deepEqual(ctx.__registrations, ["sw.js"]);

  // Textes « version mobile » posés au démarrage, en conservant #aboutVersion pour app.js.
  assert.match(aboutHint.innerHTML, /id="aboutVersion"/);
  assert.match(aboutHint.innerHTML, /version mobile/);
  assert.equal(about.getAttribute("data-wm-static"), "1");
  assert.match(updateHint.innerHTML, /ne s’installe pas toute seule/);

  const RELEASES = "https://github.com/TSENayrode/wine-manager/releases/latest";
  const btn = E["#updateInstallBtn"], status = E["#updateStatus"];
  const latest = E["#updateLatest"], current = E["#updateCurrent"];

  // 1) app.js détecte une release avec WineManager.exe : bouton affiché + message « Cliquez Installer… ».
  current.textContent = "v0.7.0";
  latest.textContent = "v0.8.0 (1,4 Mo)";
  btn.hidden = false;
  status.innerHTML = "🎉 La version <b>v0.8.0</b> est disponible (vous avez la 0.7.0). Cliquez « Installer la mise à jour » : Wine Manager télécharge la nouvelle version, redémarre et vos données restent intactes.";
  status.className = "update-status ok";
  trigger();
  assert.equal(btn.hidden, true, "le bouton d’installation doit être masqué");
  let html = status.innerHTML;
  assert.match(html, /La version <b>v0\.8\.0<\/b> est disponible/);
  assert.ok(html.indexOf(RELEASES) !== -1, "lien vers GitHub Releases présent");
  assert.match(html, /mise à jour automatique n’est pas disponible pour la version mobile/);
  assert.ok(html.indexOf("Installer la mise à jour") === -1, "plus aucune invitation à installer automatiquement");
  assert.equal(status.className, "update-status ok");

  // 2) Nos propres mutations (ou un nouvel appel de updateBadges) ne déclenchent aucune réécriture en boucle.
  trigger();
  assert.equal(status.innerHTML, html);
  btn.hidden = false; // renderSettings -> updateBadges(true)
  trigger();
  assert.equal(btn.hidden, true, "le bouton est masqué de nouveau");
  assert.equal(status.innerHTML, html, "statut inchangé (pas de boucle)");

  // 3) Pendant une vérification manuelle (statut « pending »), on ne touche à rien.
  btn.hidden = true;
  status.innerHTML = "Recherche de la dernière version sur GitHub…";
  status.className = "update-status pending";
  trigger();
  assert.equal(status.innerHTML, "Recherche de la dernière version sur GitHub…");
  assert.equal(btn.hidden, true);

  // 4) Nouvelle vérification qui trouve v0.9.0 : le shim remplace à nouveau le message.
  latest.textContent = "v0.9.0 (1,5 Mo)";
  btn.hidden = false;
  status.innerHTML = "🎉 La version <b>v0.9.0</b> est disponible (vous avez la 0.7.0). Cliquez « Installer la mise à jour » : …";
  status.className = "update-status ok";
  trigger();
  assert.equal(btn.hidden, true);
  assert.match(status.innerHTML, /v0\.9\.0/);
  assert.ok(status.innerHTML.indexOf(RELEASES) !== -1);
  assert.ok(status.innerHTML.indexOf("Installer la mise à jour") === -1);

  // 5) Release sans WineManager.exe (uniquement le zip mobile) : app.js conclut « à jour » à tort,
  //    alors que updateLatest indique une version plus récente -> le shim corrige le message.
  btn.hidden = true;
  latest.textContent = "v0.10.0 (1,5 Mo)";
  status.innerHTML = "✅ Wine Manager est à jour (version 0.7.0). Dernière vérification : 10:00.";
  status.className = "update-status ok";
  trigger();
  assert.match(status.innerHTML, /v0\.10\.0/);
  assert.ok(status.innerHTML.indexOf(RELEASES) !== -1);
  assert.ok(status.innerHTML.indexOf("est à jour") === -1);

  // 6) Vraiment à jour, erreur réseau : les messages de app.js sont laissés tels quels.
  current.textContent = "v0.10.0";
  status.innerHTML = "✅ Wine Manager est à jour (version 0.10.0). Dernière vérification : 10:05.";
  trigger();
  assert.equal(status.innerHTML, "✅ Wine Manager est à jour (version 0.10.0). Dernière vérification : 10:05.");
  current.textContent = "v0.7.0";
  status.innerHTML = "⚠️ Vérification impossible (GitHub a répondu 503). Vérifiez votre connexion Internet, puis réessayez.";
  status.className = "update-status err";
  trigger();
  assert.match(status.innerHTML, /Vérification impossible/);
  assert.equal(status.className, "update-status err");
  assert.equal(btn.hidden, true);

  // Aucune donnée n’a été créée ni /api/update/install appelé pendant ces changements d’interface.
  assert.equal(domStorage.getItem(DATA_KEY), null);
  const install = await post(ctx, BASE + "/api/update/install", { tag: "v0.10.0" });
  assert.equal(install.json.ok, false);
  assert.equal(install.json.restarting, undefined);
});

test("téléchargement de l’APK Android : bandeau Import web + carte Paramètres masqués par défaut, lien direct stable", async () => {
  const APK_URL = "https://github.com/TSENayrode/wine-manager/releases/latest/download/WineManager-android.apk";
  const html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "web", "style.css"), "utf8");
  const appJs = fs.readFileSync(path.join(ROOT, "web", "app.js"), "utf8");

  // index.html : deux liens vers le même APK stable (bandeau du modal + carte Paramètres), sécurisés et masqués par défaut.
  assert.equal(html.split('href="' + APK_URL + '"').length - 1, 2, "deux liens vers l’APK stable");
  assert.match(html, /<div class="web-apk" id="webApkBox" hidden>/);
  assert.match(html, /<div class="card android-card" id="androidCard" hidden>/);
  assert.match(html, /id="webApkLink" href="https:\/\/github\.com\/TSENayrode\/wine-manager\/releases\/latest\/download\/WineManager-android\.apk" target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /id="androidApkLink" href="https:\/\/github\.com\/TSENayrode\/wine-manager\/releases\/latest\/download\/WineManager-android\.apk" target="_blank" rel="noopener noreferrer"/);
  assert.equal(html.split("⬇️ Télécharger l’APK Android").length - 1, 2, "libellé du bouton dans les deux emplacements");
  assert.ok(html.indexOf('href="https://github.com/TSENayrode/wine-manager/releases/latest"') !== -1, "lien vers toutes les versions");

  // app.js : même URL, détection Capacitor et affichage réservé à la version navigateur/PWA.
  assert.ok(appJs.indexOf('const APK_ANDROID_URL = "' + APK_URL + '";') !== -1, "constante APK_ANDROID_URL");
  assert.match(appJs, /function estApplicationAndroid\(\)/);
  assert.match(appJs, /function afficherTelechargementApk\(\)/);
  assert.match(appJs, /const visible = window\.WM_STATIC === true && !estApplicationAndroid\(\);/);
  assert.ok(appJs.indexOf("afficherTelechargementApk();") !== -1, "appel au démarrage (DOMContentLoaded)");

  // style.css : bandeau discret, cartes masquées et boutons-lieux non soulignés.
  assert.match(css, /\.web-apk\{/);
  assert.match(css, /\.web-apk\[hidden\]\{display:none\}/);
  assert.match(css, /\.android-card\[hidden\]\{display:none\}/);
  assert.match(css, /a\.btn\{text-decoration:none\}/);
});

test("couleur de vin Orange : formulaires, styles, détection et axes de dégustation", async () => {
  const html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "web", "style.css"), "utf8");
  const appJs = fs.readFileSync(path.join(ROOT, "web", "app.js"), "utf8");

  // index.html : Orange dans les trois listes de couleur et dans la datalist des étagères.
  const selFilter = (html.match(/<select id="colorFilter">([\s\S]*?)<\/select>/) || [])[1] || "";
  const selQw = (html.match(/<select id="qwColor">([\s\S]*?)<\/select>/) || [])[1] || "";
  const selF = (html.match(/<select id="fColor">([\s\S]*?)<\/select>/) || [])[1] || "";
  [["Filtre du stock", selFilter], ["Ajout rapide", selQw], ["Formulaire", selF]].forEach((pair) => {
    assert.ok(pair[1].indexOf("<option>Orange</option>") !== -1, "option Orange dans le select « " + pair[0] + " »");
    assert.ok(pair[1].indexOf("<option>Rouge</option>") !== -1 && pair[1].indexOf("<option>Pétillant</option>") !== -1, "couleurs existantes conservées (" + pair[0] + ")");
  });
  assert.ok(html.indexOf('<option value="Oranges"></option>') !== -1, "datalist des étagères : Oranges");

  // app.js : classes, couleur, palette de bouteille, ordres, quiz, accords, import et axes.
  assert.ok(appJs.indexOf('Orange:"orange","Pétillant":"petillant"') !== -1, "colorClass");
  assert.ok(appJs.indexOf('Orange:"#e08a3c"') !== -1, "colorHex");
  assert.ok(appJs.indexOf('Orange:      { glass:"#d9822f"') !== -1, "palette de bouteille");
  assert.ok(appJs.indexOf('const colorOrder = ["Rouge", "Blanc", "Rosé", "Orange", "Pétillant"];') !== -1, "ordre Accueil");
  assert.ok(appJs.indexOf('const order = ["Rouge","Blanc","Rosé","Orange","Pétillant"];') !== -1, "ordre résumé d’étagère");
  assert.ok(appJs.indexOf('["Orange", "Orange", "🍊", "Ambré et gourmand"]') !== -1, "quiz Selon mes envies");
  assert.ok(appJs.indexOf('"Blanc, rosé, orange, pétillant · 1 axe"') !== -1, "libellé des axes");
  assert.ok(appJs.indexOf('const kindChips = ["Rouges","Blancs","Rosés","Oranges","Pétillants","Mixtes","Champagnes"];') !== -1, "chips d’étagère");
  assert.ok(appJs.indexOf('const colors = ["Rouge", "Blanc", "Rosé", "Orange", "Pétillant"];') !== -1, "aperçu d’import");
  assert.ok(appJs.indexOf('return "Orange";') !== -1 && appJs.indexOf("vin orange|orange wine|orange|maceration") !== -1, "détection à l’import");
  assert.ok(appJs.indexOf('const isLightLike = color === "Blanc" || color === "Rosé" || color === "Orange";') !== -1, "ajout rapide : garde courte comme blanc/rosé");
  assert.ok(appJs.indexOf('colors: ["Blanc", "Rosé", "Orange", "Rouge"]') !== -1, "accord cuisine épicée");
  // Les tanins ne sont enregistrés que pour les rouges (1 axe pour Orange).
  assert.ok(appJs.indexOf('const keys = ["fraicheur"].concat(w.color === "Rouge" ? ["tanins"] : []);') !== -1, "Orange sans axe tanins");

  // style.css : variantes .orange à côté des autres couleurs.
  for (const rule of [".badge.orange{", ".plan-cell.orange{", ".tc-wine-dot.orange{", ".tg-initial.orange{", ".tp-wine-dot.orange{", ".hwr-dot.orange{", ".wish-other-dot.orange{", ".ov-seg.ov-orange,.ov-dot.ov-orange{"]) {
    assert.ok(css.indexOf(rule) !== -1, "règle CSS " + rule);
  }
  // Le correctif mobile du pied de l’aperçu d’import web reste en place.
  assert.ok(css.indexOf(".web-scroll{overflow:visible;flex:0 0 auto;min-height:auto;padding-right:0}") !== -1, "pas de chevauchement des boutons sur mobile");
});

test("bouton retour du téléphone : fenêtres refermées par le geste retour ou le bouton Android", async () => {
  const appJs = fs.readFileSync(path.join(ROOT, "web", "app.js"), "utf8");
  // app.js : API wmRetour, pile d’historique (pushState/popstate) et observation des fenêtres.
  assert.ok(appJs.indexOf("window.wmRetour = function(){") !== -1, "API window.wmRetour exposée");
  assert.ok(appJs.indexOf('history.pushState({ wmRetour: retourSeq }, "")') !== -1, "entrée d’historique par fenêtre ouverte");
  assert.ok(appJs.indexOf('window.addEventListener("popstate", function(){') !== -1, "gestion du geste retour (popstate)");
  assert.ok(appJs.indexOf("new MutationObserver(function(){ retourSync(); })") !== -1, "surveillance de l’attribut hidden des fenêtres");
  assert.ok(appJs.indexOf('attributeFilter: ["hidden"]') !== -1, "observation ciblée sur hidden");
  assert.ok(appJs.indexOf("retourFermerDessus(true)") !== -1, "fermeture sans history.back après un retour navigateur");
  assert.ok(appJs.indexOf('history.replaceState(history.state || null, "", "#" + tab)') !== -1, "setTab préserve l’état d’historique");
  for (const sel of ["#tour", "#webWineModal", "#ficheModal", "#originModal", "#photoLightbox", "#wishModal", "#notesModal", "#rebuyModal", "#tastePicker", "#wineSheet"]) {
    assert.ok(appJs.indexOf('sel: "' + sel + '", fermer:') !== -1, "fenêtre prise en charge : " + sel);
  }
  assert.equal(appJs.indexOf(String.fromCharCode(96)), -1, "aucun backtick dans app.js");
  // Activité Android : onBackPressed → window.wmRetour(), sinon comportement Android par défaut.
  const java = fs.readFileSync(path.join(ROOT, "capacitor", "native", "MainActivity.java"), "utf8");
  assert.match(java, /package com\.tsenayrode\.winemanager;/);
  assert.match(java, /public class MainActivity extends BridgeActivity/);
  assert.match(java, /public void onBackPressed\(\)/);
  assert.ok(java.indexOf("window.wmRetour&&window.wmRetour()") !== -1, "appel à window.wmRetour() depuis Java");
  assert.ok(java.indexOf("evaluateJavascript(JS_RETOUR") !== -1, "évaluation dans la WebView");
  assert.ok(java.indexOf("MainActivity.super.onBackPressed();") !== -1, "sortie normale sans fenêtre ouverte");
  // Script d’application (CI + local) : icône ET MainActivity.
  const apply = fs.readFileSync(path.join(ROOT, "capacitor", "scripts", "apply-android.js"), "utf8");
  assert.ok(apply.indexOf('path.join(ROOT, "native", "MainActivity.java")') !== -1, "source native/MainActivity.java");
  assert.ok(apply.indexOf("fs.copyFileSync(nativePath, mainJava)") !== -1, "installation dans android/app/src/main/java/<appId>/");
  assert.ok(apply.indexOf("window.wmRetour") !== -1, "contrôle de l’appel à window.wmRetour");
  assert.ok(!fs.existsSync(path.join(ROOT, "capacitor", "scripts", "apply-icon.js")), "ancien script apply-icon.js remplacé");
  const yml = fs.readFileSync(path.join(ROOT, ".github", "workflows", "android.yml"), "utf8");
  assert.ok(yml.indexOf("run: node scripts/apply-android.js") !== -1, "CI : apply-android.js avant Gradle");
  assert.ok(yml.indexOf("apply-icon.js") === -1, "CI : plus de référence à apply-icon.js");
  assert.ok(yml.indexOf("apply-android.js") < yml.indexOf("assembleDebug --no-daemon"), "personnalisations appliquées avant la compilation Gradle");
  const capReadme = fs.readFileSync(path.join(ROOT, "capacitor", "README.md"), "utf8");
  assert.ok(capReadme.indexOf("native/MainActivity.java") !== -1, "README capacitor : MainActivity.java");
  assert.ok(capReadme.indexOf("scripts/apply-android.js") !== -1 && capReadme.indexOf("apply-icon.js") === -1, "README capacitor : apply-android.js");
});

test("PWA iPhone : icône Apple 180×180 opaque, métadonnées iOS et import web désactivé sur iOS", async () => {
  const zlib = require("zlib");
  const build = fs.readFileSync(path.join(ROOT, "wm-tools", "build-mobile.js"), "utf8");
  const sw = fs.readFileSync(path.join(ROOT, "mobile", "sw.js"), "utf8");
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "mobile", "manifest.webmanifest"), "utf8"));
  const appJs = fs.readFileSync(path.join(ROOT, "web", "app.js"), "utf8");
  const wmWeb = fs.readFileSync(path.join(ROOT, "mobile", "wm-web.js"), "utf8");

  // Icône Apple dédiée : PNG 180×180 RGBA 8 bits entièrement opaque (iOS applique son propre masque).
  const ico = fs.readFileSync(path.join(ROOT, "mobile", "apple-touch-icon.png"));
  assert.equal(ico.readUInt32BE(16), 180); assert.equal(ico.readUInt32BE(20), 180);
  assert.equal(ico[24], 8); assert.equal(ico[25], 6); assert.equal(ico[28], 0);
  let off = 8; const idat = [];
  while (off < ico.length) { const len = ico.readUInt32BE(off), type = ico.toString("ascii", off + 4, off + 8); if (type === "IDAT") idat.push(ico.subarray(off + 8, off + 8 + len)); off += 12 + len; }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = 180 * 4; let prev = Buffer.alloc(stride), cur = Buffer.alloc(stride), minAlpha = 255;
  for (let y = 0; y < 180; y++) {
    const ft = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? cur[x - 4] : 0, up = prev[x], c = x >= 4 ? prev[x - 4] : 0; let v = line[x];
      if (ft === 1) v += a; else if (ft === 2) v += up; else if (ft === 3) v += Math.floor((a + up) / 2);
      else if (ft === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? up : c); }
      cur[x] = v & 255;
    }
    for (let x = 3; x < stride; x += 4) if (cur[x] < minAlpha) minAlpha = cur[x];
    const t = prev; prev = cur; cur = t;
  }
  assert.equal(minAlpha, 255, "icône Apple sans transparence");

  // Build mobile : icône Apple déclarée dans le <head>, fichier requis et précaché par le service worker.
  assert.ok(build.indexOf('"apple-touch-icon.png"') !== -1, "apple-touch-icon.png dans REQUIRED_MOBILE_FILES");
  assert.ok(build.indexOf('<link rel="apple-touch-icon" sizes="180x180" href="apple-touch-icon.png">') !== -1, "balise apple-touch-icon 180×180");
  assert.ok(build.indexOf('"apple-mobile-web-app-title"') !== -1 && build.indexOf('"apple-mobile-web-app-capable"') !== -1, "métadonnées iOS");
  assert.ok(build.indexOf("apple-mobile-web-app-status-bar-style") !== -1, "barre d’état iOS");
  assert.ok(sw.indexOf('"apple-touch-icon.png"') !== -1, "apple-touch-icon.png dans APP_SHELL");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.id, "./");
  assert.ok(manifest.icons.some(i => i.sizes === "512x512" && i.purpose === "any"), "icône 512 du manifeste");

  // app.js : détection iPhone/iPad/iPod + iPadOS tactile, import web désactivé sur iOS.
  assert.match(appJs, /function estAppareilIOS\(\)\{/);
  assert.ok(appJs.indexOf("/iPhone|iPad|iPod/i.test(ua)") !== -1, "détection iPhone/iPad/iPod");
  assert.ok(appJs.indexOf("Number(navigator.maxTouchPoints) > 1") !== -1, "détection iPadOS (Mac tactile)");
  assert.match(appJs, /function importWebDisponible\(\)\{\s*return !\(estAppareilIOS\(\) && !estApplicationAndroid\(\)\);\s*\}/);
  assert.ok(appJs.indexOf("function configurerImportWebIOS(){") !== -1 && appJs.indexOf("  configurerImportWebIOS();") !== -1, "carte Import web adaptée au démarrage");
  const posOuvrir = appJs.indexOf("function openWebImportModal(tab){"), posRech = appJs.indexOf("async function webRunSearch(q){"), posUrl = appJs.indexOf("async function webFetchUrl(url){");
  assert.ok(appJs.slice(posOuvrir, posOuvrir + 260).indexOf("if (!importWebDisponible())") !== -1, "ouverture de l’import web bloquée sur iOS");
  assert.ok(appJs.slice(posRech, posRech + 220).indexOf("if (!importWebDisponible())") !== -1, "recherche web bloquée sur iOS");
  assert.ok(appJs.slice(posUrl, posUrl + 220).indexOf("if (!importWebDisponible())") !== -1, "lecture d’URL bloquée sur iOS");

  // wm-web.js : même détection, available() faux sur iOS sans Capacitor, message dédié.
  assert.ok(wmWeb.indexOf("function estIOS() {") !== -1, "estIOS dans wm-web.js");
  assert.ok(wmWeb.indexOf('var MSG_IOS = "La recherche web et l’import de page ne sont pas disponibles sur iPhone et iPad.";') !== -1, "message iOS");
  assert.ok(wmWeb.indexOf("function available() { return !!(pluginHttp() || fetchNatif) && (!!pluginHttp() || !estIOS()); }") !== -1, "available() faux sur iOS");
  assert.ok(wmWeb.indexOf("if (!http && estIOS()) return Promise.resolve({ ok: false, error: MSG_IOS });") !== -1, "search bloquée sur iOS");
  assert.ok(wmWeb.indexOf("if (!pluginHttp() && estIOS()) return Promise.resolve({ ok: false, error: MSG_IOS });") !== -1, "fetch bloqué sur iOS");
  assert.equal(wmWeb.indexOf(String.fromCharCode(96)), -1, "aucun backtick dans wm-web.js");

  // Comportement réel de WMWeb.available() dans un contexte VM (iPhone, iPadOS, Android, PC).
  function chargerWmWeb(ua, maxTouchPoints) {
    const sandbox = { console: { log: function () {}, warn: function () {}, error: function () {} }, navigator: { userAgent: ua, maxTouchPoints: maxTouchPoints || 0 } };
    sandbox.window = sandbox; sandbox.window.fetch = function () { return Promise.resolve(); }; sandbox.fetch = sandbox.window.fetch;
    vm.runInNewContext(wmWeb, sandbox, { filename: "wm-web.js" });
    return sandbox.WMWeb;
  }
  const UA_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  assert.equal(chargerWmWeb(UA_IPHONE).available(), false, "iPhone : import web indisponible");
  assert.equal(chargerWmWeb("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", 5).available(), false, "iPadOS (Mac tactile) : import web indisponible");
  assert.equal(chargerWmWeb("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", 0).available(), true, "Mac sans tactile : import web disponible");
  assert.equal(chargerWmWeb("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36").available(), true, "Android : import web disponible");
  assert.equal(chargerWmWeb("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36").available(), true, "PC : import web disponible");
  const wmIos = chargerWmWeb(UA_IPHONE);
  const rIos = await wmIos.search({ q: "Château Margaux" });
  assert.equal(rIos.ok, false); assert.equal(rIos.error, "La recherche web et l’import de page ne sont pas disponibles sur iPhone et iPad.");
  const rIos2 = await wmIos.fetch({ url: "https://example.com/vin" });
  assert.equal(rIos2.ok, false); assert.equal(rIos2.error, rIos.error);
});

test("mise à jour de l’APK Android : pont natif WMUpdate, signature fixe et bouton « Installer la mise à jour » conservé", async () => {
  const appJs = fs.readFileSync(path.join(ROOT, "web", "app.js"), "utf8");
  const java = fs.readFileSync(path.join(ROOT, "capacitor", "native", "MainActivity.java"), "utf8");
  const apply = fs.readFileSync(path.join(ROOT, "capacitor", "scripts", "apply-android.js"), "utf8");

  // app.js : détection de l’APK, choix de l’asset Android, appel du pont et réception des états.
  assert.ok(appJs.indexOf("function estApkAndroid(){") !== -1, "estApkAndroid défini");
  assert.ok(appJs.indexOf('return estApplicationAndroid() && !!window.WMUpdate && typeof window.WMUpdate.installer === "function";') !== -1, "estApkAndroid exige le pont natif");
  assert.ok(appJs.indexOf('a.name === (apkAndroid ? "WineManager-android.apk" : "WineManager.exe")') !== -1, "asset Android choisi dans l’APK");
  assert.ok(appJs.indexOf("if (estApkAndroid()){ installerMajApk(u); return; }") !== -1, "installUpdate passe par le pont natif dans l’APK");
  assert.ok(appJs.indexOf("window.WMUpdate.installer(u.url, majApkTag);") !== -1, "appel window.WMUpdate.installer(url, version)");
  assert.ok(appJs.indexOf("window.wmMajApkEtat = function(info){") !== -1, "réception des états natifs");
  for (const etat of ["telechargement", "permission", "installation", "attente", "erreur"]) {
    assert.ok(appJs.indexOf('etat === "' + etat + '"') !== -1, "état géré : " + etat);
  }
  assert.equal(appJs.indexOf(String.fromCharCode(96)), -1, "aucun backtick dans app.js");

  // MainActivity.java : pont window.WMUpdate, FileProvider et autorisation d’installer.
  assert.ok(java.indexOf('addJavascriptInterface(new MajApk(), "WMUpdate")') !== -1, "interface JavaScript WMUpdate");
  assert.ok(java.indexOf("@JavascriptInterface") !== -1);
  assert.ok(java.indexOf("public void installer(final String url, final String version)") !== -1);
  assert.ok(java.indexOf("HttpURLConnection") !== -1);
  assert.ok(java.indexOf('new File(getCacheDir(), "maj")') !== -1);
  assert.ok(java.indexOf('FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", apk)') !== -1);
  assert.ok(java.indexOf("Intent.ACTION_VIEW") !== -1);
  assert.ok(java.indexOf('"application/vnd.android.package-archive"') !== -1);
  assert.ok(java.indexOf("FLAG_GRANT_READ_URI_PERMISSION") !== -1);
  assert.ok(java.indexOf("canRequestPackageInstalls()") !== -1);
  assert.ok(java.indexOf("Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES") !== -1);
  assert.ok(java.indexOf("window.wmMajApkEtat") !== -1, "envoi des états à l’application web");
  assert.ok(java.indexOf("window.wmRetour") !== -1, "bouton retour conservé");
  assert.ok(java.indexOf("public class MainActivity extends BridgeActivity") !== -1);
  assert.equal(java.indexOf(String.fromCharCode(96)), -1, "aucun backtick dans MainActivity.java");

  // apply-android.js : permission, FileProvider, cache « maj/ » et signature fixe.
  for (const attendu of [
    "REQUEST_INSTALL_PACKAGES",
    "androidx.core.content.FileProvider",
    "res/xml/file_paths.xml",
    "<cache-path",
    'path.join(ROOT, "signing", "wm-update.p12")',
    'path.join(ROOT, "android", "app", "wm-update.p12")',
    "signingConfigs",
    'storeFile file("wm-update.p12")',
    'storePassword "android"',
    'keyAlias "wm-update"',
    'keyPassword "android"'
  ]) {
    assert.ok(apply.indexOf(attendu) !== -1, "apply-android.js : " + attendu);
  }
  assert.ok(apply.indexOf("window.wmRetour") !== -1, "apply-android.js contrôle toujours le bouton retour");

  // Clé de signature fixe versionnée : PKCS12 (SEQUENCE DER 0x30).
  const p12 = fs.readFileSync(path.join(ROOT, "capacitor", "signing", "wm-update.p12"));
  assert.ok(p12.length > 1500, "clé PKCS12 présente dans capacitor/signing/");
  assert.equal(p12[0], 0x30, "en-tête DER PKCS12");

  // DOM minimal partagé par les scénarios de #updateCard.
  function fakeElement(initial) {
    const attrs = {};
    let html = "";
    let text = null;
    const el = {
      hidden: false,
      className: "",
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      setAttribute(k, v) { attrs[k] = String(v); },
      querySelector() { return null; },
      get innerHTML() { return html; },
      set innerHTML(v) { html = String(v); text = null; },
      get textContent() { return text !== null ? text : html.replace(/<[^>]*>/g, ""); },
      set textContent(v) { text = String(v); html = String(v); }
    };
    return Object.assign(el, initial || {});
  }
  function FakeObs(cb) { this.cb = cb; }
  FakeObs.prototype.observe = function () { this.observerActif = true; };

  // 1) APK Android récente : WMUpdate.installer présent -> le bouton et le statut de app.js restent intacts.
  const aboutHintApk = fakeElement();
  const aboutApk = fakeElement();
  aboutApk.querySelector = (sel) => (sel === ".hint" ? aboutHintApk : null);
  const hintApk = fakeElement();
  const E2 = {
    "#updateInstallBtn": fakeElement({ hidden: false }),
    "#updateStatus": fakeElement(),
    "#updateLatest": fakeElement(),
    "#updateCurrent": fakeElement(),
    "#updateCard": fakeElement(),
    ".about-card": aboutApk,
    "#updateCard .hint": hintApk
  };
  const docApk = { readyState: "complete", querySelector: (sel) => E2[sel] || null };
  let triggerApk = null;
  function ObsApk(cb) { this.cb = cb; }
  ObsApk.prototype.observe = function () { triggerApk = () => this.cb([]); };
  const appels = [];
  const ctxApk = loadShim(new MemoryStorage(), {
    withServiceWorker: true, pageUrl: "https://tsenayrode.github.io/wine-manager/",
    document: docApk, MutationObserver: ObsApk,
    WMUpdate: { installer: function (url, version) { appels.push([url, version]); } }
  });
  assert.equal(typeof triggerApk, "function", "observateur posé sur #updateCard dans l’APK");
  assert.match(hintApk.innerHTML, /Dans l’application Android, « Installer la mise à jour » télécharge la nouvelle APK/);
  assert.equal(hintApk.getAttribute("data-wm-static"), "apk");
  const msgApk = "🎉 La version <b>v0.10.5</b> est disponible (vous avez la 0.10.4). Cliquez « Installer la mise à jour » : Wine Manager télécharge la nouvelle APK, puis Android propose de l’installer par-dessus. Vos données restent intactes.";
  E2["#updateCurrent"].textContent = "v0.10.4";
  E2["#updateLatest"].textContent = "v0.10.5 (5,1 Mo)";
  E2["#updateStatus"].innerHTML = msgApk;
  E2["#updateStatus"].className = "update-status ok";
  triggerApk();
  assert.equal(E2["#updateInstallBtn"].hidden, false, "APK : bouton « Installer la mise à jour » non masqué");
  assert.equal(E2["#updateStatus"].innerHTML, msgApk, "APK : statut de app.js conservé");
  assert.equal(E2["#updateStatus"].className, "update-status ok");
  // Pendant le téléchargement (statut « pending »), le message de progression reste également affiché.
  E2["#updateStatus"].innerHTML = "Téléchargement de la nouvelle APK en cours : ne fermez pas Wine Manager.";
  E2["#updateStatus"].className = "update-status pending";
  triggerApk();
  assert.equal(E2["#updateStatus"].innerHTML, "Téléchargement de la nouvelle APK en cours : ne fermez pas Wine Manager.");
  assert.equal(E2["#updateInstallBtn"].hidden, false);
  assert.equal(appels.length, 0, "aucun appel natif spontané du shim");
  assert.equal(ctxApk.WMStatic.version, VERSION);
  // Le pont fourni par le contexte est bien celui que app.js appelle.
  ctxApk.WMUpdate.installer("https://github.com/TSENayrode/wine-manager/releases/latest/download/WineManager-android.apk", "v0.10.5");
  assert.deepEqual(appels, [["https://github.com/TSENayrode/wine-manager/releases/latest/download/WineManager-android.apk", "v0.10.5"]]);

  // 2) Objet WMUpdate sans fonction installer (ancienne APK) : comportement PWA inchangé (bouton masqué).
  const hintAncien = fakeElement();
  const E3 = {
    "#updateInstallBtn": fakeElement({ hidden: false }),
    "#updateStatus": fakeElement(),
    "#updateLatest": fakeElement(),
    "#updateCurrent": fakeElement(),
    "#updateCard": fakeElement(),
    ".about-card": fakeElement(),
    "#updateCard .hint": hintAncien
  };
  const docAncien = { readyState: "complete", querySelector: (sel) => E3[sel] || null };
  const ctxAncien = loadShim(new MemoryStorage(), { pageUrl: "https://tsenayrode.github.io/wine-manager/", document: docAncien, WMUpdate: {} });
  assert.equal(E3["#updateInstallBtn"].hidden, true, "sans fonction installer : bouton masqué comme en PWA");
  assert.match(hintAncien.innerHTML, /ne s’installe pas toute seule/);
  assert.equal(hintAncien.getAttribute("data-wm-static"), "1");
  assert.equal(typeof ctxAncien.WMStatic.version, "string");
});

test("zones de sécurité mobiles : encoche, heure, batterie et barre de gestes (safe-area CSS + marges natives Android)", async () => {
  const html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "web", "style.css"), "utf8");
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "capacitor", "capacitor.config.json"), "utf8"));
  const apply = fs.readFileSync(path.join(ROOT, "capacitor", "scripts", "apply-android.js"), "utf8");
  const capReadme = fs.readFileSync(path.join(ROOT, "capacitor", "README.md"), "utf8");

  // 1) PWA / navigateur : la page occupe tout l’écran et lit les zones de sécurité (iPhone à encoche, Android bord-à-bord).
  assert.ok(html.indexOf('content="width=device-width, initial-scale=1, viewport-fit=cover"') !== -1, "viewport-fit=cover dans web/index.html");
  for (const cote of ["top", "right", "bottom", "left"]) {
    assert.ok(css.indexOf("--safe-" + cote + ":env(safe-area-inset-" + cote + ",0px)") !== -1, "variable --safe-" + cote + " définie");
  }
  // Toutes les règles passent par ces variables (sinon un côté serait oublié) : les env() ne sont définis qu’une seule fois, sur la ligne des variables.
  const lignesCss = css.split(/\r?\n/);
  const lignesEnv = lignesCss.filter((l) => l.indexOf("env(safe-area-inset") !== -1);
  assert.equal(lignesEnv.length, 1, "env(safe-area-inset-*) définis uniquement dans les variables --safe-*");
  assert.ok(lignesEnv[0].indexOf("--safe-top:env(safe-area-inset-top,0px); --safe-right:env(safe-area-inset-right,0px); --safe-bottom:env(safe-area-inset-bottom,0px); --safe-left:env(safe-area-inset-left,0px);") !== -1, "les quatre côtés ont leur variable");

  function regle(sel, depuis) {
    const i = css.indexOf(sel, depuis || 0);
    assert.ok(i !== -1, "règle CSS introuvable : " + sel);
    return css.slice(i, css.indexOf("}", i));
  }

  // 2) Barre du haut : le fond s’étend jusque sous l’heure et la batterie, le texte descend de la hauteur de la zone de sécurité.
  const topbar = regle(".topbar{");
  assert.ok(topbar.indexOf("padding:calc(16px + var(--safe-top)) calc(22px + var(--safe-right)) 16px calc(22px + var(--safe-left))") !== -1, "barre du haut (base) : marge haute += safe-top");
  assert.ok(topbar.indexOf("margin:0 calc(-22px - var(--safe-right)) 0 calc(-22px - var(--safe-left))") !== -1, "barre du haut (base) : fond étiré jusqu’aux bords");
  assert.ok(topbar.indexOf("position:sticky;top:0") !== -1, "barre du haut toujours collante en haut");

  // Menu latéral (PC/tablette) et tiroir mobile : zones haute, basse et gauche.
  const sidebar = regle(".sidebar{");
  assert.ok(sidebar.indexOf("padding:calc(22px + var(--safe-top)) 18px calc(22px + var(--safe-bottom)) calc(18px + var(--safe-left))") !== -1, "barre latérale : zones de sécurité haute, basse et gauche");
  assert.ok(sidebar.indexOf("height:100vh;height:100dvh") !== -1, "barre latérale : hauteur dynamique (barre d’adresse mobile)");
  const tiroir = regle(".sidebar{", css.indexOf("@media (max-width:820px)"));
  assert.ok(tiroir.indexOf("position:fixed") !== -1 && tiroir.indexOf("padding") === -1, "tiroir mobile : garde les marges de sécurité de la barre latérale");
  assert.ok(regle(".sidebar{", css.indexOf("@media (max-height:860px)")).indexOf("padding:calc(16px + var(--safe-top)) 14px calc(16px + var(--safe-bottom)) calc(14px + var(--safe-left))") !== -1, "barre latérale compacte (petits écrans) : marges conservées");

  // Contenu et barre de navigation basse (≤ 820 px puis ≤ 720 px).
  assert.ok(css.indexOf(".main{padding:0 calc(14px + var(--safe-right)) calc(32px + var(--safe-bottom)) calc(14px + var(--safe-left))}") !== -1, "contenu tablette (≤ 820 px) : safe right/bottom/left");
  assert.ok(css.indexOf(".topbar{margin:0 calc(-14px - var(--safe-right)) 0 calc(-14px - var(--safe-left));padding:calc(12px + var(--safe-top)) calc(14px + var(--safe-right)) 12px calc(14px + var(--safe-left))}") !== -1, "barre du haut tablette (≤ 820 px) : safe top/right/left");
  assert.ok(css.indexOf(".main{padding:0 calc(12px + var(--safe-right)) calc(96px + var(--safe-bottom)) calc(12px + var(--safe-left))}") !== -1, "contenu téléphone (≤ 720 px) : safe right/bottom/left");
  assert.ok(css.indexOf(".topbar{margin:0 calc(-12px - var(--safe-right)) 0 calc(-12px - var(--safe-left));padding:calc(10px + var(--safe-top)) calc(12px + var(--safe-right)) 10px calc(12px + var(--safe-left));gap:10px}") !== -1, "barre du haut téléphone (≤ 720 px) : safe top/right/left");
  const navBasse = regle(".mobile-nav{display:grid", css.indexOf("@media (max-width:720px)"));
  assert.ok(navBasse.indexOf("padding:4px calc(4px + var(--safe-right)) calc(4px + var(--safe-bottom)) calc(4px + var(--safe-left))") !== -1, "navigation basse : barre de gestes (safe bottom) et encoche en paysage (left/right)");
  assert.ok(css.indexOf(".toast{bottom:calc(86px + var(--safe-bottom));z-index:95}") !== -1, "toast mobile au-dessus de la navigation basse et de la barre de gestes");
  assert.ok(regle(".toast{").indexOf("bottom:calc(22px + var(--safe-bottom))") !== -1, "toast (base) : safe bottom");
  assert.ok(css.indexOf(".app{display:flex;min-height:100vh;min-height:100dvh}") !== -1, "hauteur dynamique 100dvh (barre d’adresse mobile)");

  // Fenêtres et panneaux : jamais sous l’heure, la batterie, l’encoche ou la barre de gestes.
  assert.ok(regle(".taste-picker{").indexOf("padding:calc(5vh + var(--safe-top)) calc(14px + var(--safe-right)) calc(18px + var(--safe-bottom)) calc(14px + var(--safe-left))") !== -1, "fenêtre Nouvelle dégustation : quatre zones");
  assert.ok(regle(".photo-lightbox{").indexOf("padding:calc(18px + var(--safe-top)) calc(18px + var(--safe-right)) calc(18px + var(--safe-bottom)) calc(18px + var(--safe-left))") !== -1, "visionneuse photo : quatre zones");
  assert.ok(regle(".photo-lightbox-x{").indexOf("top:calc(14px + var(--safe-top));right:calc(14px + var(--safe-right))") !== -1, "bouton fermer de la visionneuse : sous l’heure et l’encoche");
  assert.ok(regle(".wish-modal{").indexOf("padding:calc(5vh + var(--safe-top)) calc(14px + var(--safe-right)) calc(20px + var(--safe-bottom)) calc(14px + var(--safe-left))") !== -1, "fenêtre Selon mes envies : quatre zones");
  // Les règles compactes (≤ 520 px) ne doivent pas écraser ces marges.
  assert.ok(css.indexOf(".taste-picker{padding:calc(12px + var(--safe-top)) calc(10px + var(--safe-right)) calc(16px + var(--safe-bottom)) calc(10px + var(--safe-left))}") !== -1, "fenêtre Nouvelle dégustation compacte (≤ 520 px) : quatre zones conservées");
  assert.ok(css.indexOf(".wish-modal{padding:calc(10px + var(--safe-top)) calc(8px + var(--safe-right)) calc(14px + var(--safe-bottom)) calc(8px + var(--safe-left))}") !== -1, "fenêtre Selon mes envies compacte (≤ 520 px) : quatre zones conservées");
  assert.ok(css.indexOf(".wish-box.notes-box{width:min(680px,100%);max-height:calc(88vh - var(--safe-top) - var(--safe-bottom));") !== -1 && css.indexOf(".wish-box.notes-box{max-height:calc(92vh - var(--safe-top) - var(--safe-bottom))}") !== -1, "fenêtres Notes et Rachat : hauteur réduite des zones de sécurité");
  // Aucune règle ne redéfinit un padding fixe en pixels sur une fenêtre déjà sécurisée (hors boutons/éléments internes).
  for (const sel of [".taste-picker{", ".wish-modal{"]) {
    let i = css.indexOf(sel), n = 0;
    while (i !== -1) {
      const bloc = css.slice(i, css.indexOf("}", i));
      if (bloc.indexOf("padding:") !== -1) {
        n++;
        assert.ok(bloc.indexOf("var(--safe-top)") !== -1 && bloc.indexOf("var(--safe-right)") !== -1 && bloc.indexOf("var(--safe-bottom)") !== -1 && bloc.indexOf("var(--safe-left)") !== -1, "règle " + sel + " avec padding : les quatre zones de sécurité sont conservées");
      }
      i = css.indexOf(sel, i + 1);
    }
    assert.ok(n >= 2, "surcharge compacte présente pour " + sel + " (" + n + " règles avec padding)");
  }
  for (const [nom, sel, classe] of [["Import web", ".web-modal{", ".web-box{"], ["Fiche technique", ".fiche-modal{", ".fiche-box{"], ["Carte d’origine", ".origin-modal{", ".origin-box{"]]) {
    assert.ok(regle(sel).indexOf("padding:calc(18px + var(--safe-top)) calc(18px + var(--safe-right)) calc(18px + var(--safe-bottom)) calc(18px + var(--safe-left))") !== -1, "fenêtre " + nom + " (base) : quatre zones");
    assert.ok(regle(classe).indexOf("max-height:calc(100vh - 36px - var(--safe-top) - var(--safe-bottom))") !== -1, "fenêtre " + nom + " : hauteur réduite des zones de sécurité");
  }
  assert.ok(css.indexOf(".web-modal{align-items:flex-start;padding:calc(10px + var(--safe-top)) calc(10px + var(--safe-right)) calc(10px + var(--safe-bottom)) calc(10px + var(--safe-left))}") !== -1, "fenêtre Import web mobile : quatre zones");
  assert.ok(css.indexOf(".web-box{max-height:calc(100vh - 20px - var(--safe-top) - var(--safe-bottom));overflow:auto;padding:14px 14px 12px}") !== -1, "fenêtre Import web mobile : hauteur réduite");
  assert.ok(css.indexOf(".fiche-modal{align-items:flex-start;padding:calc(10px + var(--safe-top)) calc(10px + var(--safe-right)) calc(10px + var(--safe-bottom)) calc(10px + var(--safe-left))}") !== -1, "fenêtre Fiche technique mobile : quatre zones");
  assert.ok(css.indexOf(".fiche-box{max-height:calc(100vh - 20px - var(--safe-top) - var(--safe-bottom));overflow:auto;padding:14px 14px 12px}") !== -1, "fenêtre Fiche technique mobile : hauteur réduite");
  assert.ok(css.indexOf(".origin-box{width:100%;max-height:none;height:100%;border-radius:0;border:0;padding:calc(12px + var(--safe-top)) calc(14px + var(--safe-right)) calc(14px + var(--safe-bottom)) calc(14px + var(--safe-left))}") !== -1, "carte d’origine plein écran : quatre zones");
  // Carte d’origine sur mobile : le pied (mention, bouton Choisir, crédit des fonds de carte ©) est fixe HORS zone de défilement ;
  // seule la zone carte + listes défile. Avant, le pied collant recouvrait les pays, régions et AOC et disparaissait au défilement.
  const geoJs = fs.readFileSync(path.join(ROOT, "web", "geo.js"), "utf8");
  const iBlocCarte = css.indexOf("/* Carte d’origine sur mobile : plein écran, carte compacte, listes tactiles */");
  assert.ok(iBlocCarte !== -1, "carte d’origine mobile : bloc CSS dédié présent");
  const blocCarte = css.slice(iBlocCarte, css.indexOf("/* Carte d’un pays", iBlocCarte));
  assert.ok(blocCarte.indexOf(".origin-box{overflow:hidden}") !== -1, "carte d’origine mobile : la fenêtre entière ne défile plus");
  assert.ok(blocCarte.indexOf(".origin-body{flex:1 1 auto;min-height:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding-bottom:2px}") !== -1, "carte d’origine mobile : seule la zone carte + listes défile");
  assert.ok(blocCarte.indexOf(".origin-foot{position:static;flex:0 0 auto;background:var(--card2);margin-top:8px;padding:8px 0 0}") !== -1, "carte d’origine mobile : pied (bouton Choisir + crédit) hors recouvrement");
  assert.ok(blocCarte.indexOf("position:sticky") === -1, "carte d’origine mobile : plus de pied collant qui masque les listes");
  assert.ok(geoJs.indexOf("function resetOriginScroll(){") !== -1 && (geoJs.match(/resetOriginScroll\(\);/g) || []).length === 4, "carte d’origine : défilement remis en haut à l’ouverture et à chaque changement de niveau");
  assert.ok(geoJs.indexOf('[".origin-body", ".origin-side", ".origin-map"]') !== -1, "carte d’origine : les trois zones de défilement réinitialisées");
  assert.ok(regle(".ws-box{").indexOf("padding:6px calc(18px + var(--safe-right)) calc(18px + var(--safe-bottom)) calc(18px + var(--safe-left))") !== -1, "feuille Options du vin : safe right/bottom/left");
  assert.ok(regle(".tour-card{").indexOf("max-height:calc(100vh - 24px - var(--safe-top) - var(--safe-bottom))") !== -1, "visite guidée : hauteur réduite des zones de sécurité");
  const panneau = regle(".cell-action{");
  assert.ok(panneau.indexOf("right:calc(22px + var(--safe-right));bottom:calc(22px + var(--safe-bottom))") !== -1, "panneau de choix du vin (base) : safe right/bottom");
  assert.ok(css.indexOf(".cell-action{left:calc(10px + var(--safe-left));right:calc(10px + var(--safe-right));bottom:calc(82px + var(--safe-bottom));width:auto;") !== -1, "panneau de choix du vin mobile : safe left/right/bottom");

  // 3) APK Android : marges natives sous les barres système sur Android 15+ (bord-à-bord imposé) et barres bordeaux.
  assert.equal(cfg.appId, "com.tsenayrode.winemanager");
  assert.ok(cfg.android && cfg.android.adjustMarginsForEdgeToEdge === "auto", "capacitor.config.json : android.adjustMarginsForEdgeToEdge = auto");
  assert.ok(apply.indexOf("const BARRE_COULEUR = \"#5c1226\";") !== -1, "apply-android.js : couleur bordeaux des barres système (= theme-color de la PWA)");
  for (const nom of ["android:windowBackground", "android:statusBarColor", "android:windowLightStatusBar", "android:windowLightNavigationBar"]) {
    assert.ok(apply.indexOf('["' + nom + '"') !== -1, "apply-android.js : réglage " + nom);
  }
  assert.ok(apply.indexOf('path.join(RES, "values", "styles.xml")') !== -1 && apply.indexOf("AppTheme.NoActionBar") !== -1, "apply-android.js : thème AppTheme.NoActionBar dans res/values/styles.xml");
  assert.ok(apply.indexOf('console.log("Zones de sécurité : "') !== -1, "apply-android.js : étape zones de sécurité exécutée");
  const yml = fs.readFileSync(path.join(ROOT, ".github", "workflows", "android.yml"), "utf8");
  assert.ok(yml.indexOf("run: node scripts/apply-android.js") !== -1 && yml.indexOf("apply-android.js") < yml.indexOf("assembleDebug --no-daemon"), "CI : thème et marges appliqués avant la compilation Gradle");
  assert.ok(capReadme.indexOf("adjustMarginsForEdgeToEdge") !== -1 && capReadme.indexOf("Zones de sécurité") !== -1, "README capacitor : zones de sécurité documentées");
});

test("mise à jour robuste : anti-cache, délai max, version stricte, asset manquant, statut manuel PWA, revérification à la reprise", async () => {
  const appJs = fs.readFileSync(path.join(ROOT, "web", "app.js"), "utf8");
  const java = fs.readFileSync(path.join(ROOT, "capacitor", "native", "MainActivity.java"), "utf8");
  const apply = fs.readFileSync(path.join(ROOT, "capacitor", "scripts", "apply-android.js"), "utf8");
  const ymlA = fs.readFileSync(path.join(ROOT, ".github", "workflows", "android.yml"), "utf8");
  const ymlP = fs.readFileSync(path.join(ROOT, ".github", "workflows", "pages.yml"), "utf8");

  // app.js : plus aucun cache possible de la réponse GitHub (paramètre ?t=), délai maximal de 15 s.
  assert.ok(appJs.indexOf('"/releases/latest?t=" + Date.now()') !== -1, "URL GitHub avec paramètre anti-cache ?t=");
  assert.ok(appJs.indexOf("AbortController") !== -1 && appJs.indexOf("ctrl.abort()") !== -1 && appJs.indexOf("15000") !== -1, "délai maximal de 15 s");
  assert.ok(appJs.indexOf("Cache-Control") === -1 || appJs.indexOf("pas d’en-tête Cache-Control") !== -1, "pas d’en-tête Cache-Control (préflight CORS)");
  // Version publiée stricte et comparaisons sans faux « à jour ».
  assert.ok(appJs.indexOf("/^v?\\d+(?:\\.\\d+){1,3}$/") !== -1, "tag de release strictement numérique");
  assert.ok(appJs.indexOf("if (!pa || !pb) return null;") !== -1, "compareVersions renvoie null si illisible");
  // Comportement réel de compareVersions extrait de app.js.
  const srcCmp = appJs.slice(appJs.indexOf("function compareVersions(a, b){"), appJs.indexOf("function majIntegreeDisponible(){"));
  const cmpCtx = {};
  vm.runInNewContext(srcCmp + "; r = [compareVersions('v0.10.6','0.10.5'), compareVersions('0.10.6','v0.10.6'), compareVersions('0.10.4','0.10.6'), compareVersions('v0.10.6',''), compareVersions('version bizarre','0.10.6'), compareVersions('v1.0','0.10.6')];", cmpCtx);
  assert.deepEqual(Array.from(cmpCtx.r), [1, 0, -1, null, null, 1], "compareVersions strict");
  // Asset manquant : jamais « à jour », message explicite avec lien.
  assert.ok(appJs.indexOf("n’y est pas joint") !== -1, "message si l’asset attendu est absent");
  assert.ok(appJs.indexOf("ne JAMAIS annoncer « à jour »") !== -1, "règle : asset absent ≠ à jour");
  // Version mobile / PWA : statut manuel avec lien Releases (can_update lu depuis /api/version).
  assert.ok(appJs.indexOf("if (v && typeof v.can_update === \"boolean\") appCanUpdate = v.can_update;") !== -1, "can_update lu depuis /api/version");
  assert.ok(appJs.indexOf('updateInfo.status = "manual";') !== -1, "statut manuel sans bouton Installer");
  assert.ok(appJs.indexOf("function majIntegreeDisponible(){ return estApkAndroid() || (appCanUpdate && window.WM_STATIC !== true); }") !== -1, "mise à jour intégrée : APK avec pont ou PC Windows");
  assert.ok(appJs.indexOf("UPDATE_LATEST_URL") !== -1 && appJs.indexOf("Ouvrir GitHub Releases") !== -1, "lien vers GitHub Releases");
  // Erreurs toujours visibles, heure du contrôle issue de checkedAt, pas de double vérification.
  assert.ok(appJs.indexOf("updateInfo.checkedAt = Date.now();") !== -1);
  assert.ok(appJs.indexOf("esc(horodatage(updateInfo.checkedAt))") !== -1, "heure affichée = heure réelle du contrôle");
  assert.ok(appJs.indexOf("if (updateCheckBusy) return;") !== -1, "une seule vérification à la fois");
  assert.ok(appJs.indexOf('if (majApkTag && updateInfo.status === "pending") return true;') !== -1, "pas de nouvelle vérification pendant une installation d’APK en cours");
  // Revérification : ouverture des Paramètres (TTL 60 s), retour au premier plan, appel natif.
  assert.ok(appJs.indexOf("Date.now() - updateInfo.checkedAt > UPDATE_TTL") !== -1, "TTL de 60 s");
  assert.ok(appJs.indexOf("window.wmVerifierMaj = function(){") !== -1, "window.wmVerifierMaj défini");
  assert.ok(appJs.indexOf('document.addEventListener("visibilitychange", function(){ if (!document.hidden) window.wmVerifierMaj(); });') !== -1, "revérification au retour sur l’onglet");
  assert.ok(appJs.indexOf("if (!u.url){") !== -1 && appJs.indexOf("jamais un téléchargement vide") !== -1, "installUpdate refuse une URL vide");
  // Java : onResume → wmVerifierMaj, intégrité de l’APK, réutilisation du cache, suppression du fichier partiel.
  assert.ok(java.indexOf("public void onResume()") !== -1, "MainActivity.onResume défini");
  assert.ok(java.indexOf("window.wmVerifierMaj && window.wmVerifierMaj();") !== -1, "appel à window.wmVerifierMaj depuis onResume");
  assert.ok(java.indexOf("private static boolean apkValide(File apk)") !== -1, "helper apkValide");
  assert.ok(java.indexOf("apk.length() < 50000") !== -1 && java.indexOf("tete[0] == 'P'") !== -1 && java.indexOf("tete[2] == 3") !== -1, "contrôle taille + en-tête ZIP");
  assert.ok(java.indexOf("total > 0 && recu != total") !== -1, "taille reçue comparée au total annoncé");
  assert.ok(java.indexOf("cible.delete()") !== -1, "fichier partiel supprimé en cas d’exception");
  assert.ok(java.indexOf("final File deja = fichierApk(version);") !== -1 && java.indexOf("apkValide(deja)") !== -1, "réutilisation de l’APK en cache après autorisation");
  assert.ok(java.indexOf("new File(getCacheDir(), \"maj\")") !== -1, "dossier maj/ conservé");
  // apply-android.js : versionCode/versionName depuis Cargo.toml, garde WM_VERSION, file_paths wm_update.
  assert.ok(apply.indexOf('path.join(ROOT, "..", "Cargo.toml")') !== -1, "lecture de Cargo.toml");
  assert.ok(apply.indexOf("appVersionCode") !== -1 && apply.indexOf("versionCode ") !== -1 && apply.indexOf('versionName \"') !== -1, "versionCode/versionName écrits dans build.gradle");
  assert.ok(apply.indexOf('indexOf(\'var WM_VERSION = "\' + appVersion + \'"\')') !== -1, "garde-fou WM_VERSION embarqué = version Cargo");
  assert.ok(apply.indexOf('chemins.indexOf("wm_update") === -1') !== -1 && apply.indexOf('indexOf("wm_update") === -1') !== -1, "file_paths.xml : wm_update réellement vérifié");
  // Workflows : Cargo.toml/Cargo.lock (source de la version) déclenchent bien les compilations.
  for (const [nom, yml] of [["android.yml", ymlA], ["pages.yml", ymlP]]) {
    assert.ok(yml.indexOf('- "Cargo.toml"') !== -1 && yml.indexOf('- "Cargo.lock"') !== -1, nom + " : Cargo.toml et Cargo.lock dans paths");
  }
  assert.ok(ymlA.indexOf('- "assets/**"') !== -1, "android.yml : assets/** dans paths");
  // prepare-web.js : l’expression régulière qui accepte ?v=<version> est réellement exécutée (elle avait perdu son échappement).
  const prep = fs.readFileSync(path.join(ROOT, "capacitor", "scripts", "prepare-web.js"), "utf8");
  const iPS = prep.indexOf("const posScript = function (src, name) {");
  const iPSfin = prep.indexOf('const idxWeb = posScript(html, "wm-web.js");');
  assert.ok(iPS !== -1 && iPSfin > iPS, "prepare-web.js : helper posScript présent");
  const psCtx = {};
  vm.runInNewContext("(function(){" + prep.slice(iPS, iPSfin) + "; this.posScript = posScript; })()", psCtx);
  const hV = '<script src="wm-web.js?v=0.10.6"></script>\n<script src="wm-static.js?v=0.10.6"></script>\n<script src="app.js?v=0.10.6"></script>';
  const pWeb = psCtx.posScript(hV, "wm-web.js"), pShim = psCtx.posScript(hV, "wm-static.js"), pApp = psCtx.posScript(hV, "app.js");
  assert.ok(pWeb === 0 && pShim > pWeb && pApp > pShim, "prepare-web.js : balises ?v= reconnues et ordre des scripts contrôlé");
  assert.ok(psCtx.posScript('<script src="app.js"></script>', "app.js") === 0, "prepare-web.js : balise sans ?v= toujours reconnue");
  assert.ok(psCtx.posScript('<script src="autre.js?v=1"></script>', "app.js") === -1, "prepare-web.js : autre script non confondu");
});

test("estimation de garde : panneau « Étapes de vie du vin » et bases des dates", async () => {
  const html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "web", "style.css"), "utf8");
  const appJs = fs.readFileSync(path.join(ROOT, "web", "app.js"), "utf8");

  // 1) Fenêtre dédiée dans web/index.html.
  assert.ok(html.indexOf('id="gardeModal" class="garde-modal" hidden role="dialog" aria-modal="true" aria-labelledby="gardeTitle"') !== -1, "fenêtre #gardeModal");
  for (const cls of ["garde-scrim", "garde-box", "garde-box-head", "garde-box-body"]) assert.ok(html.indexOf('class="' + cls + '"') !== -1, "classe " + cls + " dans index.html");
  assert.equal(html.split("data-garde-close").length - 1, 2, "voile + bouton de fermeture");
  assert.ok(html.indexOf('id="gardeTitle"') !== -1 && html.indexOf('id="gardeSub"') !== -1 && html.indexOf('id="gardeBody"') !== -1, "titre, sous-titre et corps");
  assert.ok(html.indexOf('class="garde-modal"') < html.indexOf('id="wineSheet"'), "fenêtre placée avant la feuille Options");

  // 2) app.js : déclencheur dans la feuille Options, ouverture/fermeture, intégrations (scroll, Escape, retour Android).
  assert.ok(appJs.indexOf('data-sheet-act="gardeinfo"') !== -1, "bouton d’ouverture dans Ajuster l’estimation de garde");
  assert.ok(appJs.indexOf('if (act === "gardeinfo"){ closeWineSheet(); openGardeModal(w); return; }') !== -1, "action gardeinfo");
  assert.ok(appJs.indexOf("function openGardeModal(w){") !== -1 && appJs.indexOf("function closeGardeModal(){") !== -1, "openGardeModal / closeGardeModal");
  assert.ok(appJs.indexOf('"#ficheModal", "#gardeModal", "#webWineModal", "#wineSheet"') !== -1, "#gardeModal compté dans syncBodyScroll");
  assert.ok(appJs.indexOf('{ sel: "#gardeModal", fermer: closeGardeModal }') !== -1, "#gardeModal dans retourCouches (bouton retour Android)");
  assert.ok(appJs.indexOf('$$("#gardeModal [data-garde-close]").forEach(el => el.onclick = closeGardeModal);') !== -1, "fermeture par voile et bouton");
  assert.ok(appJs.indexOf('const gm = $("#gardeModal"); if (ev.key === "Escape" && gm && !gm.hidden) closeGardeModal();') !== -1, "fermeture par Échap");
  assert.ok(appJs.indexOf('gardeCurveSVG(w, "gardeinfo")') !== -1, "courbe de garde dans le panneau");
  // Feuille Options → panneau (fermeture + ouverture dans le même geste) : l’entrée d’historique du panneau n’est
  // poussée qu’après le popstate du retour demandé par la fermeture de la feuille (sinon le geste retour quittait la page).
  assert.ok(appJs.indexOf("if (retourIgnorer > 0) return;") !== -1, "pas de nouvelle entrée d’historique pendant un retour en arrière en attente");
  assert.ok(appJs.indexOf("if (retourIgnorer === 0){ try{ retourSync(); }catch(e){} }") !== -1, "pile d’historique réconciliée à l’arrivée du popstate");
  // Calcul des étapes à partir du modèle existant.
  assert.ok(appJs.indexOf("const rise = mm.v + (mm.a - mm.v) * 0.62;") !== -1, "matStart calculé via 62 %");
  assert.ok(appJs.indexOf("const matStart = Math.min(mm.a, Math.max(mm.v, Math.ceil(rise)));") !== -1, "matStart borné et arrondi à l’année supérieure");
  assert.ok(appJs.indexOf("const courant = gi.phase === s.key;") !== -1 && appJs.indexOf('class="garde-step-now">Aujourd’hui</span>') !== -1, "étape en cours surlignée");
  assert.ok(appJs.indexOf('gi.phase === "Millésime à venir"') !== -1 && appJs.indexOf("Les étapes seront franchies à partir de") !== -1, "cas millésime à venir");
  // 3) Contenus : les cinq étapes et les bases des dates.
  for (const txt of ["Millésime", "Jeunesse", "Maturation", "Apogée", "Déclin", "Sur quoi se basent ces dates ?", "Comment la courbe est dessinée", "Estimation indicative"]) {
    assert.ok(appJs.indexOf(txt) !== -1, "texte présent : " + txt);
  }
  for (const txt of ["À boire jeune (apogée +0 an, fin +2 ans)", "Léger (+1 / +2)", "Moyen (+2 / +5)", "Garde (+4 / +10)", "Grand cru (+8 / +20)", "42 %", "30 %", "62 %", "100 %", "93 %", "45 %", "Ajout rapide depuis l’onglet Déguster", "L’origine de la date (profil ou saisie manuelle) n’est pas conservée", "la région, le cépage, l’appellation"]) {
    assert.ok(appJs.indexOf(txt) !== -1, "base documentée : " + txt);
  }
  assert.equal(appJs.indexOf(String.fromCharCode(96)), -1, "aucun backtick dans app.js");

  // 4) CSS : fenêtre au-dessus des autres, zones de sécurité, étape en cours, bouton dans la feuille.
  const regle = (sel, depuis) => { const i = css.indexOf(sel, depuis || 0); assert.ok(i !== -1, "règle CSS introuvable : " + sel); return css.slice(i, css.indexOf("}", i)); };
  const gm = regle(".garde-modal{");
  assert.ok(gm.indexOf("z-index:88") !== -1, "fenêtre au-dessus de la fiche technique (86) et de la feuille Options");
  assert.ok(gm.indexOf("padding:calc(18px + var(--safe-top)) calc(18px + var(--safe-right)) calc(18px + var(--safe-bottom)) calc(18px + var(--safe-left))") !== -1, "quatre zones de sécurité");
  assert.ok(regle(".garde-box{").indexOf("max-height:calc(100vh - 36px - var(--safe-top) - var(--safe-bottom))") !== -1, "hauteur réduite des zones de sécurité");
  assert.ok(css.indexOf(".garde-modal{align-items:flex-start;padding:calc(10px + var(--safe-top)) calc(10px + var(--safe-right)) calc(10px + var(--safe-bottom)) calc(10px + var(--safe-left))}") !== -1, "fenêtre mobile : quatre zones");
  assert.ok(css.indexOf(".garde-box{max-height:calc(100vh - 20px - var(--safe-top) - var(--safe-bottom));overflow:auto;padding:14px 14px 12px}") !== -1, "fenêtre mobile : hauteur réduite");
  for (const sel of [".garde-step.now{", ".garde-step-now{", ".garde-info-btn{", ".garde-basis{", ".garde-warn{"]) assert.ok(css.indexOf(sel) !== -1, "style présent : " + sel);
});

test("carte du monde : accès direct sans vin (menu latéral, navigation basse, exploration libre)", async () => {
  const html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "web", "style.css"), "utf8");
  const appJs = fs.readFileSync(path.join(ROOT, "web", "app.js"), "utf8");
  const geoJs = fs.readFileSync(path.join(ROOT, "web", "geo.js"), "utf8");

  // 1) Entrée « Carte du monde » dans le menu latéral (bureau + tiroir mobile), sans data-tab (ce n’est pas un onglet).
  const iNav = html.indexOf('<nav class="nav" id="mainNav">');
  const fNav = html.indexOf("</nav>", iNav);
  assert.ok(iNav !== -1 && fNav > iNav, "menu latéral #mainNav présent");
  const navHtml = html.slice(iNav, fNav);
  const boutonCarte = '<button type="button" class="nav-btn" id="navWorldMap"><span class="nav-icon">🌍</span> Carte du monde</button>';
  assert.ok(navHtml.indexOf(boutonCarte) !== -1, "entrée « Carte du monde » dans #mainNav");
  assert.equal(navHtml.split("navWorldMap").length - 1, 1, "une seule entrée Carte du monde dans le menu latéral");
  assert.ok(navHtml.indexOf('data-tab=') >= 0 && navHtml.indexOf(boutonCarte) > navHtml.indexOf('data-tab="plan"') && navHtml.indexOf(boutonCarte) < navHtml.indexOf('data-tab="add"'), "entrée placée entre Plan de cave et Ajouter un vin");
  assert.equal(boutonCarte.indexOf("data-tab"), -1, "pas de data-tab : setTab ne l’active jamais et ne le confond pas avec un onglet");

  // 2) Bouton « Carte » dans la navigation basse mobile (un seul geste depuis n’importe quel onglet).
  const iMnav = html.indexOf('<nav class="mobile-nav" id="mobileNav"');
  assert.ok(iMnav !== -1 && html.indexOf('<button type="button" class="mnav-btn" id="mnavMap"><span class="mnav-ico" aria-hidden="true">🌍</span><small>Carte</small></button>', iMnav) !== -1 && html.indexOf('id="mnavMap"') < html.indexOf('id="mnavMore"'), "bouton Carte dans la navigation basse, avant « Plus »");
  assert.ok(css.indexOf(".mobile-nav{display:grid;grid-template-columns:repeat(6,1fr);") !== -1, "navigation basse : 6 colonnes (5 onglets + Carte)");

  // 3) app.js : ouverture de la carte en exploration libre (sans vin, sans changement d’onglet).
  const fn = appJs.slice(appJs.indexOf("function openWorldMap(){"), appJs.indexOf("function renderAll(){"));
  assert.ok(fn.indexOf("setSidebarOpen(false);") !== -1, "openWorldMap referme le tiroir mobile");
  assert.ok(fn.indexOf("Geo.openOrigin({}, {})") !== -1, "openWorldMap ouvre la carte sans origine ni sélection (mode exploration libre)");
  assert.ok(appJs.indexOf('const navMap = $("#navWorldMap"); if (navMap) navMap.onclick = openWorldMap;') !== -1, "clic sur l’entrée du menu latéral → openWorldMap");
  assert.ok(appJs.indexOf('const mnavMap = $("#mnavMap"); if (mnavMap) mnavMap.onclick = openWorldMap;') !== -1, "clic sur le bouton Carte mobile → openWorldMap");
  assert.ok(appJs.indexOf('$$(".nav-btn[data-tab]").forEach(b=> b.onclick = ()=> setTab(b.dataset.tab));') !== -1, "seuls les boutons à data-tab appellent setTab (jamais setTab(undefined))");
  assert.ok(appJs.indexOf('$$(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));') !== -1, "setTab n’active que l’onglet correspondant");

  // 4) geo.js : en exploration libre, la fenêtre s’appelle « Carte du monde » (et non « Origine du vin »).
  assert.ok(geoJs.indexOf("const libre = !MAP_STATE.wineMode && !MAP_STATE.onPick && !MAP_STATE.wineName;") !== -1, "détection de l’exploration libre (ni vin, ni choix, ni nom de vin)");
  assert.ok(geoJs.indexOf('t.textContent = nm ? "🌍 " + (libre ? "Carte" : "Origine") + " — " + nm : (libre ? "🌍 Carte du monde" : "🌍 Origine du vin");') !== -1, "titre « Carte du monde » / « Carte — pays » en exploration libre, « Origine » sinon");
  assert.ok(geoJs.indexOf('kick.textContent = libre ? "🌍 Carte du monde" : "🌍 Carte d’origine";') !== -1, "surtitre adapté en exploration libre");
  assert.equal(geoJs.indexOf(String.fromCharCode(96)), -1, "aucun backtick dans geo.js");

  // 5) Bureau : le fil d’Ariane n’est plus écrasé quand la liste des pays est longue (en-tête, fil d’Ariane et grille ne se compriment plus au détriment du fil d’Ariane).
  assert.ok(css.indexOf(".origin-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex:0 0 auto}") !== -1, "carte d’origine (bureau) : en-tête non compressible");
  assert.ok(css.indexOf(".origin-crumbs{display:flex;align-items:center;gap:6px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;min-width:0;max-width:100%;margin:10px 0;padding-bottom:2px;flex:0 0 auto}") !== -1, "carte d’origine (bureau) : fil d’Ariane non compressible");
  assert.ok(css.indexOf(".origin-body{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:16px;min-height:0;flex:1 1 auto;overflow:hidden}") !== -1, "carte d’origine (bureau) : la grille carte + listes absorbe la hauteur");
});

// Contexte VM minimal pour web/temp.js (aucun document nécessaire : seules les fonctions _test sont appelées).
function tempSandbox(opts) {
  opts = opts || {};
  const loc = opts.location || { protocol: "https:", hostname: "tsenayrode.github.io", origin: "https://tsenayrode.github.io", pathname: "/wine-manager/", href: "https://tsenayrode.github.io/wine-manager/" };
  const sandbox = {
    console: { log: console.log, warn: function () {}, error: console.error },
    TextEncoder, TextDecoder, Blob, Response, URL, URLSearchParams,
    btoa: globalThis.btoa, atob: globalThis.atob,
    crypto: { getRandomValues: function (arr) { const b = crypto.randomBytes(arr.byteLength); for (let i = 0; i < arr.length; i++) arr[i] = b.readUInt32LE(i * 4); return arr; } },
    location: loc
  };
  if (!opts.noCompression) {
    if (typeof CompressionStream === "function") sandbox.CompressionStream = CompressionStream;
    if (typeof DecompressionStream === "function") sandbox.DecompressionStream = DecompressionStream;
  }
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "web", "temp.js"), "utf8"), sandbox, { filename: "web/temp.js" });
  return sandbox;
}

test("cave temporaire (shim statique) : journal d’opérations, partage/import, limites et fin de cave", async () => {
  const T_LIMIT = "Limite de 20 caves temporaires atteinte : terminez-en une avant d’en ajouter une nouvelle.";
  const NO_SEL = "Sélectionnez au moins une bouteille à ajouter à votre cave principale.";
  const tStore = new MemoryStorage();
  const ctx = loadShim(tStore);
  const ctx2 = loadShim(new MemoryStorage());

  // 1) État initial, création et validation du nom.
  assert.deepEqual((await get(ctx, BASE + "/api/state")).json.temp_cellars, []);
  let r = await post(ctx, BASE + "/api/temp/create", { name: "   " });
  assert.deepEqual(r.json, { ok: false, error: "Le nom de la cave temporaire est obligatoire." });
  r = await post(ctx, BASE + "/api/temp/create", {});
  assert.deepEqual(r.json, { ok: false, error: "Le nom de la cave temporaire est obligatoire." });
  assert.equal(tStore.getItem(DATA_KEY), null, "aucune écriture après un refus");
  r = await post(ctx, BASE + "/api/temp/create", { name: "  Vacances été 2027  " });
  assertJsonOk(r, "création cave temporaire");
  assert.equal(r.json.ok, true);
  const cid = r.json.cellar.id;
  assert.ok(Number.isInteger(cid) && cid > 0, "identifiant numérique");
  assert.deepEqual(sortedKeys(r.json.cellar), ["id", "ops"]);
  assert.equal(r.json.cellar.ops.length, 1);
  assert.equal(r.json.cellar.ops[0].k, "name");
  assert.equal(r.json.cellar.ops[0].v, "Vacances été 2027", "nom débarrassé des espaces");
  assert.match(r.json.cellar.ops[0].id, /^[A-Za-z0-9_-]{1,64}$/);
  let st = (await get(ctx, BASE + "/api/state")).json;
  assert.equal(st.temp_cellars.length, 1);
  assert.equal(st.temp_cellars[0].id, cid);
  assert.equal(st.wines.length, 0, "la cave principale reste vide");

  // 2) Ajout d’un vin, quantités, suppression, opérations idempotentes et invalides.
  r = await post(ctx, BASE + "/api/temp/op", { id: cid, op: { id: "op-add-1", t: 10, k: "add", w: "w1", n: "Château Été", p: "Domaine des Sables", y: 2020, c: "Blanc", r: "Loire", q: 2 } });
  assert.equal(r.json.ok, true);
  r = await post(ctx, BASE + "/api/temp/op", { id: cid, op: { id: "op-qty-1", t: 11, k: "qty", w: "w1", d: 1 } });
  assert.equal(r.json.ok, true);
  r = await post(ctx, BASE + "/api/temp/op", { id: cid, op: { id: "op-add-2", t: 12, k: "add", w: "w2", n: "Vin épuisé", c: "Rouge", q: 1 } });
  assert.equal(r.json.ok, true);
  r = await post(ctx, BASE + "/api/temp/op", { id: cid, op: { id: "op-qty-2", t: 13, k: "qty", w: "w2", d: -5 } });
  assert.equal(r.json.ok, true);
  r = await post(ctx, BASE + "/api/temp/op", { id: cid, op: { id: "op-del-1", t: 14, k: "del", w: "w2" } });
  assert.equal(r.json.ok, true);
  assert.equal(r.json.cellar.ops.length, 6);
  // Tri par (t, id) : l’opération de nom (t = Date.now()) reste en dernier.
  assert.equal(r.json.cellar.ops[0].id, "op-add-1");
  assert.equal(r.json.cellar.ops[5].k, "name");
  // Doublon d’identifiant : réponse ok, journal inchangé (pas de nouvelle opération).
  const beforeDup = tStore.getItem(DATA_KEY);
  r = await post(ctx, BASE + "/api/temp/op", { id: cid, op: { id: "op-add-1", t: 99, k: "add", w: "w9", n: "Doublon", q: 4 } });
  assert.equal(r.json.ok, true);
  assert.equal(r.json.cellar.ops.length, 6, "opération en double ignorée");
  assert.equal(tStore.getItem(DATA_KEY), beforeDup, "aucune écriture pour un doublon");
  // Opérations invalides / cave inconnue.
  for (const badOp of [null, {}, { id: "bad id!", k: "del", w: "w1" }, { id: "x1", k: "qty", w: "w1", d: 0 }, { id: "x2", k: "add", w: "w1", n: "" }, { id: "x3", k: "inconnu", w: "w1" }, { id: "x4", k: "name", v: "   " }]) {
    r = await post(ctx, BASE + "/api/temp/op", { id: cid, op: badOp });
    assert.deepEqual(r.json, { ok: false, error: "Opération invalide." }, "op invalide refusée : " + JSON.stringify(badOp));
  }
  r = await post(ctx, BASE + "/api/temp/op", { id: 987654, op: { id: "op-x", k: "del", w: "w1" } });
  assert.deepEqual(r.json, { ok: false, error: "Cave temporaire introuvable." });
  // Entiers non numériques : q retombe à 1 (défaut, comme le serveur Rust), y et c vides sont omis / normalisés.
  const ctxDef = loadShim(new MemoryStorage());
  const cdef = (await post(ctxDef, BASE + "/api/temp/create", { name: "Défauts" })).json.cellar.id;
  r = await post(ctxDef, BASE + "/api/temp/op", { id: cdef, op: { id: "d1", t: 1, k: "add", w: "w1", n: "Vin", q: "3", y: "2020", c: "", p: "   " } });
  assert.equal(r.json.ok, true);
  assert.deepEqual(r.json.cellar.ops.find((o) => o.id === "d1"), { id: "d1", t: 1, k: "add", w: "w1", n: "Vin", c: "Rouge", q: 1 });

  // 3) Persistance : un rechargement retrouve la cave et son journal.
  const reload = loadShim(tStore);
  st = (await get(reload, BASE + "/api/state")).json;
  assert.equal(st.temp_cellars.length, 1);
  assert.equal(st.temp_cellars[0].id, cid);
  assert.equal(st.temp_cellars[0].ops.length, 6);

  // 4) Partage : import dans un second appareil, modifications des deux côtés, fusion par identifiants.
  const partage = st.temp_cellars[0];
  r = await post(ctx2, BASE + "/api/temp/import", { cellar: partage });
  assert.equal(r.json.ok, true);
  assert.equal(r.json.merged, false);
  assert.equal(r.json.added, 6);
  assert.equal(r.json.cellar.id, cid);
  assert.equal((await get(ctx2, BASE + "/api/state")).json.temp_cellars.length, 1);

  // Appareil 2 : +2 sur w1 et ajout d’un autre vin (orthographe sans accent, autre millésime).
  r = await post(ctx2, BASE + "/api/temp/op", { id: cid, op: { id: "op2-qty-w1", t: 20, k: "qty", w: "w1", d: 2 } });
  assert.equal(r.json.ok, true);
  r = await post(ctx2, BASE + "/api/temp/op", { id: cid, op: { id: "op2-add-w3", t: 21, k: "add", w: "w3", n: "Château Ete", y: 2021, c: "Blanc", q: 4 } });
  assert.equal(r.json.ok, true);
  const partage2 = (await get(ctx2, BASE + "/api/state")).json.temp_cellars[0];
  assert.equal(partage2.ops.length, 8);

  // Retour vers l’appareil 1 : fusion (2 opérations inédites), puis réimport idempotent.
  r = await post(ctx, BASE + "/api/temp/import", { cellar: partage2 });
  assert.equal(r.json.ok, true);
  assert.equal(r.json.merged, true);
  assert.equal(r.json.added, 2);
  assert.equal(r.json.cellar.ops.length, 8);
  r = await post(ctx, BASE + "/api/temp/import", { cellar: partage2 });
  assert.equal(r.json.merged, true);
  assert.equal(r.json.added, 0);
  assert.equal(r.json.cellar.ops.length, 8, "réimport : aucune opération en double");
  assert.equal((await get(ctx, BASE + "/api/state")).json.temp_cellars.length, 1, "toujours une seule cave");

  // Import invalide / vide.
  r = await post(ctx2, BASE + "/api/temp/import", { cellar: { id: 0, ops: [] } });
  assert.deepEqual(r.json, { ok: false, error: "Lien ou code de partage invalide." });
  r = await post(ctx2, BASE + "/api/temp/import", {});
  assert.deepEqual(r.json, { ok: false, error: "Lien ou code de partage invalide." });
  r = await post(ctx2, BASE + "/api/temp/import", { cellar: { id: 555, ops: [] } });
  assert.deepEqual(r.json, { ok: false, error: "Ce partage ne contient aucune donnée." });
  r = await post(ctx2, BASE + "/api/temp/import", { cellar: { id: 555, ops: [{ id: "a", k: "inconnu" }, { id: "bad id!", k: "name", v: "x" }] } });
  assert.deepEqual(r.json, { ok: false, error: "Ce partage ne contient aucune donnée." });
  assert.equal((await get(ctx2, BASE + "/api/state")).json.temp_cellars.length, 1, "aucune cave créée par un import invalide");

  // 5) Limite de 2000 opérations : import de 2000 ops accepté, op suivante refusée, nouvel import tronqué.
  const many = [];
  for (let i = 0; i < 2000; i++) many.push({ id: "n" + i, t: i, k: "name", v: "Nom " + i });
  r = await post(ctx2, BASE + "/api/temp/import", { cellar: { id: 777, ops: many } });
  assert.equal(r.json.ok, true);
  assert.equal(r.json.merged, false);
  assert.equal(r.json.added, 2000);
  assert.equal(r.json.cellar.ops.length, 2000);
  r = await post(ctx2, BASE + "/api/temp/op", { id: 777, op: { id: "extra-1", t: 5000, k: "name", v: "Trop" } });
  assert.deepEqual(r.json, { ok: false, error: "Limite de 2000 opérations atteinte pour cette cave temporaire." });
  r = await post(ctx2, BASE + "/api/temp/import", { cellar: { id: 777, ops: many.concat([{ id: "extra-2", t: 5001, k: "name", v: "Trop" }]) } });
  assert.deepEqual(r.json, { ok: false, error: "Ce partage est trop volumineux (2000 opérations maximum)." });
  r = await post(ctx2, BASE + "/api/temp/import", { cellar: { id: 777, ops: [many[0], { id: "extra-3", t: 5002, k: "name", v: "Trop" }] } });
  assert.equal(r.json.ok, true);
  assert.equal(r.json.merged, true);
  assert.equal(r.json.added, 0, "plus de place : aucune opération ajoutée");
  assert.equal(r.json.cellar.ops.length, 2000);

  // 6) Limite de 20 caves : 20 caves possibles, la 21e est refusée (création ou import).
  const ctx3 = loadShim(new MemoryStorage());
  for (let i = 1; i <= 20; i++) {
    r = await post(ctx3, BASE + "/api/temp/import", { cellar: { id: 100 + i, ops: [{ id: "seed-" + i, t: 1, k: "name", v: "Cave " + i }] } });
    assert.equal(r.json.ok, true, "cave " + i + " importée");
  }
  r = await post(ctx3, BASE + "/api/temp/create", { name: "Une de trop" });
  assert.deepEqual(r.json, { ok: false, error: T_LIMIT });
  r = await post(ctx3, BASE + "/api/temp/import", { cellar: { id: 999, ops: [{ id: "seed-x", t: 1, k: "name", v: "Trop" }] } });
  assert.deepEqual(r.json, { ok: false, error: T_LIMIT });
  // Une cave existante reste fusionnable même quand la limite est atteinte.
  r = await post(ctx3, BASE + "/api/temp/import", { cellar: { id: 101, ops: [{ id: "seed-1", t: 1, k: "name", v: "Cave 1" }, { id: "seed-1b", t: 2, k: "name", v: "Cave 1 renommée" }] } });
  assert.equal(r.json.ok, true);
  assert.equal(r.json.merged, true);
  assert.equal(r.json.added, 1);
  assert.equal((await get(ctx3, BASE + "/api/state")).json.temp_cellars.length, 20);

  // 7) Fin de cave : ajout partiel à la cave principale (fusion d’un vin existant).
  // Cave cid : w1 « Château Été » Blanc 2020 (2 + 1 + 2 = 5), w2 supprimé, w3 « Château Ete » Blanc 2021 (4).
  r = await post(ctx, BASE + "/api/wines", { name: "Château Été", vintage: 2020, color: "Blanc", region: "Loire", quantity: 2 });
  assert.equal(r.json.ok, true);
  const mainId = r.json.wine.id;
  r = await post(ctx, BASE + "/api/temp/finish", { id: cid, action: "add", items: [] });
  assert.deepEqual(r.json, { ok: false, error: NO_SEL });
  r = await post(ctx, BASE + "/api/temp/finish", { id: cid, action: "add" });
  assert.deepEqual(r.json, { ok: false, error: NO_SEL });
  r = await post(ctx, BASE + "/api/temp/finish", { id: cid, action: "add", items: [{ w: "w2", qty: 1 }, { w: "w1", qty: 0 }, { w: "inconnu", qty: 3 }, { w: "w1", qty: "2" }, { w: "w1", qty: -1 }] });
  assert.deepEqual(r.json, { ok: false, error: NO_SEL }, "vins supprimés, inconnus, quantités nulles, négatives ou non numériques ignorés");
  assert.equal((await get(ctx, BASE + "/api/state")).json.temp_cellars.length, 1, "un refus ne retire pas la cave");
  r = await post(ctx, BASE + "/api/temp/finish", { id: cid, action: "add", items: [{ w: "w1", qty: 3 }] });
  assert.deepEqual(r.json, { ok: true, added: 3, wines_created: 0, wines_merged: 1 });
  st = (await get(ctx, BASE + "/api/state")).json;
  assert.equal(st.wines.find((w) => w.id === mainId).quantity, 5, "vin existant : 2 + 3 bouteilles");
  assert.equal(st.wines.length, 1, "aucun vin créé");
  assert.equal(st.temp_cellars.length, 0, "cave temporaire retirée après la fin (le stock non repris est abandonné)");

  // Fin partielle : on choisit une partie du stock restant. Quantités plafonnées au stock (w1 : 99 → 5 ; w3 : 2 + 99 → 4),
  // sélections cumulées pour un même vin, w1 fusionne le vin existant, w3 (millésime 2021) crée un vin.
  r = await post(ctx, BASE + "/api/temp/create", { name: "Fin partielle" });
  const cidB = r.json.cellar.id;
  r = await post(ctx, BASE + "/api/temp/op", { id: cidB, op: { id: "b-add-1", t: 1, k: "add", w: "w1", n: "Château Été", p: "Domaine des Sables", y: 2020, c: "Blanc", r: "Loire", q: 5 } });
  r = await post(ctx, BASE + "/api/temp/op", { id: cidB, op: { id: "b-add-3", t: 2, k: "add", w: "w3", n: "Château Ete", y: 2021, c: "Blanc", q: 4 } });
  r = await post(ctx, BASE + "/api/temp/finish", { id: cidB, action: "add", items: [{ w: "w1", qty: 99 }, { w: "w3", qty: 2 }, { w: "w3", qty: 99 }] });
  // wines_merged compte chaque prise qui rejoint un vin existant (ou créé plus tôt dans le même appel) : w1 existant + 2e prise de w3.
  assert.deepEqual(r.json, { ok: true, added: 9, wines_created: 1, wines_merged: 2 }, "sélection plafonnée : 5 + 4");
  st = (await get(ctx, BASE + "/api/state")).json;
  assert.equal(st.temp_cellars.length, 0, "cave temporaire retirée après la fin");
  const created = st.wines.find((w) => w.name === "Château Ete");
  assert.ok(created, "vin créé depuis la cave temporaire");
  assert.equal(created.quantity, 4);
  assert.equal(created.vintage, 2021);
  assert.equal(created.color, "Blanc");
  assert.equal(created.price, 0);
  assert.equal(created.apogee_start, 2022, "vin blanc : millésime + 1");
  assert.equal(created.drink_until, 2025, "vin blanc : millésime + 4");
  assert.equal(st.wines.find((w) => w.id === mainId).quantity, 10, "vin existant : 2 + 3 + 5 bouteilles");
  assert.deepEqual(sortedKeys(created), WINE_KEYS, "vin créé au format complet du modèle");

  // 8) Fin de cave sans millésime : base = année en cours (rouge : +2 / +8).
  r = await post(ctx, BASE + "/api/temp/create", { name: "Fin sans millésime" });
  const cid2 = r.json.cellar.id;
  r = await post(ctx, BASE + "/api/temp/op", { id: cid2, op: { id: "c2-add", t: 1, k: "add", w: "wv", n: "Vin de table", c: "Rouge", q: 2 } });
  assert.equal(r.json.ok, true);
  r = await post(ctx, BASE + "/api/temp/finish", { id: cid2, action: "add", items: [{ w: "wv", qty: 5 }] });
  assert.deepEqual(r.json, { ok: true, added: 2, wines_created: 1, wines_merged: 0 });
  st = (await get(ctx, BASE + "/api/state")).json;
  const table = st.wines.find((w) => w.name === "Vin de table");
  assert.equal(table.vintage, 0);
  assert.equal(table.color, "Rouge");
  assert.equal(table.producer, "");
  assert.equal(table.region, "");
  assert.equal(table.apogee_start, currentYear() + 2);
  assert.equal(table.drink_until, currentYear() + 8);

  // 9) Action inconnue, suppression, cave introuvable.
  r = await post(ctx, BASE + "/api/temp/create", { name: "À supprimer" });
  const cid3 = r.json.cellar.id;
  r = await post(ctx, BASE + "/api/temp/finish", { id: cid3, action: "emporter" });
  assert.deepEqual(r.json, { ok: false, error: "Action inconnue." });
  r = await post(ctx, BASE + "/api/temp/finish", { id: cid3, action: "delete" });
  assert.deepEqual(r.json, { ok: true, deleted: true });
  assert.equal((await get(ctx, BASE + "/api/state")).json.temp_cellars.length, 0);
  r = await post(ctx, BASE + "/api/temp/finish", { id: cid3, action: "delete" });
  assert.deepEqual(r.json, { ok: false, error: "Cave temporaire introuvable." });
  r = await post(ctx, BASE + "/api/temp/finish", { id: 123456, action: "add", items: [] });
  assert.deepEqual(r.json, { ok: false, error: "Cave temporaire introuvable." });
  assert.equal((await get(ctx, BASE + "/api/state")).json.temp_cellars.length, 0);
});

test("cave temporaire (web/temp.js + web/qr.js) : journal fusionnable, partage autonome, QR code hors ligne", async () => {
  const tempSrc = fs.readFileSync(path.join(ROOT, "web", "temp.js"), "utf8");
  const qrSrc = fs.readFileSync(path.join(ROOT, "web", "qr.js"), "utf8");
  assert.equal(tempSrc.indexOf(String.fromCharCode(96)), -1, "aucun backtick dans temp.js");
  assert.equal(qrSrc.indexOf(String.fromCharCode(96)), -1, "aucun backtick dans qr.js");

  const loc = { protocol: "https:", hostname: "tsenayrode.github.io", origin: "https://tsenayrode.github.io", pathname: "/wine-manager/", href: "https://tsenayrode.github.io/wine-manager/" };
  const sb = tempSandbox({ location: loc });
  const T = sb.Temp && sb.Temp._test;
  assert.ok(T, "window.Temp._test exposé");
  const plain = (x) => JSON.parse(JSON.stringify(x));

  // 1) Normalisation des opérations (mêmes règles que le serveur Rust et le shim).
  assert.equal(T.normalizeOp(null), null);
  assert.equal(T.normalizeOp([]), null);
  assert.equal(T.normalizeOp({ id: "bad id!", k: "name", v: "x" }), null);
  assert.equal(T.normalizeOp({ id: "a", k: "name", v: "   " }), null);
  assert.equal(T.normalizeOp({ id: "a", k: "qty", w: "w1", d: 0 }), null);
  assert.equal(T.normalizeOp({ id: "a", k: "qty", w: "w1", d: "2" }), null, "entier strict : pas de chaîne");
  assert.equal(T.normalizeOp({ id: "a", k: "del" }), null);
  assert.equal(T.normalizeOp({ id: "a", k: "inconnu" }), null);
  assert.deepEqual(plain(T.normalizeOp({ id: " a1 ", t: -5, k: "add", w: "w1", n: "  Vin  ", y: "2020", c: "INCONNU", q: 2.9, p: "  ", r: " Rhône " })), { id: "a1", t: 0, k: "add", w: "w1", n: "Vin", c: "Rouge", r: "Rhône", q: 2 });
  assert.deepEqual(plain(T.normalizeOp({ id: "a2", t: 7, k: "name", v: "  Été  " })), { id: "a2", t: 7, k: "name", v: "Été" });
  assert.deepEqual(plain(T.normalizeOp({ id: "a3", k: "qty", w: "w1", d: -3 })), { id: "a3", t: 0, k: "qty", w: "w1", d: -3 });
  assert.deepEqual(plain(T.normalizeOp({ id: "a4", k: "del", w: "w1" })), { id: "a4", t: 0, k: "del", w: "w1" });
  assert.equal(T.MAX_OPS, 2000);

  // 2) Tri et déduplication par identifiant (la première occurrence dans l’ordre (t, id) gagne).
  const sorted = plain(T.sortUniqueOps([
    { id: "b", t: 5, k: "name", v: "B" },
    { id: "a", t: 5, k: "name", v: "A" },
    { id: "c", t: 1, k: "name", v: "C" },
    { id: "b", t: 9, k: "name", v: "B bis" },
    { id: "c", t: 3, k: "name", v: "C bis" }
  ]));
  assert.deepEqual(sorted.map((o) => o.id + "@" + o.t), ["c@1", "a@5", "b@5"]);

  // 3) Dérivation : dernier nom, stock, plancher à 0, suppression définitive, ajout unique par vin.
  const ops = [
    { id: "n1", t: 1, k: "name", v: "Vacances" },
    { id: "a1", t: 2, k: "add", w: "w1", n: "Château Été", y: 2020, c: "Blanc", q: 2 },
    { id: "a2", t: 3, k: "add", w: "w2", n: "Vin rouge", c: "Rouge", q: 1 },
    { id: "q1", t: 4, k: "qty", w: "w1", d: 3 },
    { id: "a3", t: 5, k: "add", w: "w1", n: "Doublon ignoré", q: 9 },
    { id: "q2", t: 6, k: "qty", w: "w2", d: -4 },
    { id: "q3", t: 7, k: "qty", w: "w2", d: 2 },
    { id: "d1", t: 8, k: "del", w: "w2" },
    { id: "q4", t: 9, k: "qty", w: "w2", d: 5 },
    { id: "n2", t: 10, k: "name", v: "Vacances été 2027" }
  ];
  const d = plain(T.derive(ops));
  assert.equal(d.name, "Vacances été 2027");
  assert.deepEqual(d.items.map((it) => it.w + ":" + it.qty + ":" + it.deleted), ["w1:5:false", "w2:2:true"], "w2 : plancher à 0 (1 − 4), puis +2, puis supprimé (quantité ultérieure ignorée)");
  assert.equal(d.items[0].n, "Château Été", "second ajout du même vin ignoré");
  assert.equal(d.items[0].c, "Blanc");
  assert.deepEqual(plain(T.visibleItems(ops)).map((it) => it.w), ["w1"]);
  assert.equal(T.totalBottles(ops), 5);
  assert.equal(plain(T.derive([])).name, "Cave temporaire", "nom par défaut");
  assert.equal(T.totalBottles([{ id: "a", k: "add", w: "w", n: "Vin", c: "Blanc", q: 0 }]), 0);

  // 4) Partage : code autoportant (préfixe z compressé si le navigateur le permet, sinon j), lien #tc=, aller-retour.
  const cellar = { id: 42, ops: ops.concat([{ id: "a9", t: 11, k: "add", w: "w9", n: "Pétillant maison 🍾", c: "Pétillant", q: 3 }]) };
  const code = await T.encodeShare(cellar);
  assert.match(code, /^[zj][A-Za-z0-9_-]+$/);
  const decoded = plain(await T.decodeShare(code));
  assert.equal(decoded.id, 42);
  assert.equal(decoded.v, undefined);
  assert.equal(decoded.ops.length, 11);
  assert.equal(decoded.ops.find((o) => o.id === "a9").n, "Pétillant maison 🍾");
  assert.deepEqual(decoded.ops, plain(await T.decodeShare("https://exemple.fr/cave/#tc=" + code + "&x=1")).ops, "lien complet : même contenu");
  assert.deepEqual(decoded.ops, plain(await T.decodeShare(code + "&y=2")).ops, "code collé avec paramètres : coupé à &");
  // Un code non compressé (j) reste lisible même si la décompression est disponible.
  const b64u = (obj) => Buffer.from(JSON.stringify(obj), "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  assert.deepEqual(plain(await T.decodeShare("j" + b64u({ v: 1, id: 42, ops: ops }))).ops.length, 10);

  // extractCode : lien, code seul, préfixe tc=, texte vide.
  assert.equal(T.extractCode("  https://tsenayrode.github.io/wine-manager/#tc=" + code + "  "), code);
  assert.equal(T.extractCode(code), code);
  assert.equal(T.extractCode("tc=" + code + "&a=b"), code);
  assert.equal(T.extractCode("https://exemple.fr/#tc="), "");
  assert.equal(T.extractCode(null), "");

  // Sans CompressionStream : repli non compressé (j), toujours lisible par un autre appareil.
  const sbNoZip = tempSandbox({ noCompression: true });
  const codeJ = await sbNoZip.Temp._test.encodeShare(cellar);
  assert.equal(codeJ.charAt(0), "j");
  assert.deepEqual(plain(await T.decodeShare(codeJ)).ops, decoded.ops, "code j lisible par un navigateur avec décompression");
  if (code.charAt(0) === "z") {
    await assert.rejects(sbNoZip.Temp._test.decodeShare(code), /ouvrez-le dans un navigateur à jour/);
  }

  // Codes invalides / versions inconnues / vides / trop volumineux.
  await assert.rejects(T.decodeShare("n’importe quoi"), /Lien ou code de partage invalide/);
  await assert.rejects(T.decodeShare("j!!!a"), /Lien ou code de partage invalide/);
  await assert.rejects(T.decodeShare("j" + b64u({ v: 2, id: 1, ops: ops })), /Ce lien de partage n’est pas reconnu/);
  await assert.rejects(T.decodeShare("j" + b64u({ v: 1, id: 0, ops: ops })), /Lien ou code de partage invalide/);
  await assert.rejects(T.decodeShare("j" + b64u({ v: 1, id: 1, ops: [] })), /Ce partage ne contient aucune donnée/);
  await assert.rejects(T.decodeShare("j" + b64u({ v: 1, id: 1, ops: [{ id: "x", k: "inconnu" }] })), /Ce partage ne contient aucune donnée/);
  const big = []; for (let i = 0; i < 2001; i++) big.push({ id: "o" + i, k: "name", v: "N" + i });
  await assert.rejects(T.decodeShare("j" + b64u({ v: 1, id: 1, ops: big })), /trop volumineux \(2000 opérations maximum\)/);
  await assert.rejects(T.decodeShare("z" + b64u({ v: 1, id: 1, ops: ops })), /invalide ou incomplet|ne sait pas décompresser/);

  // 5) Base du lien : adresse publique si servie ailleurs, sinon version GitHub Pages.
  assert.equal(T.shareBase(), "https://tsenayrode.github.io/wine-manager/");
  loc.protocol = "http:"; loc.hostname = "localhost"; loc.origin = "http://localhost:8080"; loc.pathname = "/"; loc.href = "http://localhost:8080/";
  assert.equal(T.shareBase(), "https://tsenayrode.github.io/wine-manager/", "localhost → lien public");
  loc.protocol = "http:"; loc.hostname = "127.0.0.1"; loc.origin = "http://127.0.0.1:5173"; loc.pathname = "/index.html"; loc.href = "http://127.0.0.1:5173/index.html";
  assert.equal(T.shareBase(), "https://tsenayrode.github.io/wine-manager/");
  loc.protocol = "https:"; loc.hostname = "exemple.fr"; loc.origin = "https://exemple.fr"; loc.pathname = "/cave/index.html"; loc.href = "https://exemple.fr/cave/index.html";
  assert.equal(T.shareBase(), "https://exemple.fr/cave/", "index.html retiré, dossier conservé");
  loc.protocol = "https:"; loc.hostname = "exemple.fr"; loc.origin = "https://exemple.fr"; loc.pathname = "/cave/"; loc.href = "https://exemple.fr/cave/";
  assert.equal(T.shareBase(), "https://exemple.fr/cave/");
  loc.protocol = "file:"; loc.hostname = ""; loc.origin = "null"; loc.pathname = "/C:/wine-manager/index.html"; loc.href = "file:///C:/wine-manager/index.html";
  assert.equal(T.shareBase(), "https://tsenayrode.github.io/wine-manager/", "fichier local → lien public");

  // 6) Identifiants d’opération : format valide et unicité.
  const ids = new Set();
  for (let i = 0; i < 50; i++) { const id = T.newOpId(cellar); assert.match(id, /^[A-Za-z0-9_-]{1,64}$/); ids.add(id); }
  assert.equal(ids.size, 50, "identifiants uniques");

  // 7) QR code hors ligne (bibliothèque embarquée, aucun appel réseau).
  const qsb = { console: { log: console.log, warn: function () {}, error: console.error } };
  qsb.window = qsb; qsb.self = qsb;
  vm.createContext(qsb);
  vm.runInContext(qrSrc, qsb, { filename: "web/qr.js" });
  assert.ok(qsb.WMQR && typeof qsb.WMQR.svg === "function" && typeof qsb.WMQR.matrix === "function", "window.WMQR exposé");
  const qrText = "https://tsenayrode.github.io/wine-manager/#tc=" + code;
  const m = qsb.WMQR.matrix(qrText, "L");
  assert.ok(m.count >= 21 && m.count <= 177 && (m.count - 17) % 4 === 0, "taille de matrice QR valide (21 + 4k)");
  let dark = 0;
  for (let rr = 0; rr < m.count; rr++) for (let cc = 0; cc < m.count; cc++) if (m.get(rr, cc)) dark++;
  assert.ok(dark > m.count * m.count * 0.3 && dark < m.count * m.count * 0.7, "proportion de modules sombres plausible");
  // Trois motifs de repérage aux coins (7 × 7), comme tout QR code.
  const finder = (r0, c0) => { for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) { const edge = r === 0 || r === 6 || c === 0 || c === 6; const core = r >= 2 && r <= 4 && c >= 2 && c <= 4; if (!!m.get(r0 + r, c0 + c) !== (edge || core)) return false; } return true; };
  assert.ok(finder(0, 0) && finder(0, m.count - 7) && finder(m.count - 7, 0), "motifs de repérage présents");
  const m2 = qsb.WMQR.matrix("Bonjour 🍷", "L");
  const svg = qsb.WMQR.svg("Bonjour 🍷", { label: "Partage & <cave>", quiet: 2 });
  const side = m2.count + 4;
  assert.equal(svg.indexOf('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + side + " " + side + '"'), 0, "viewBox = modules + marge");
  assert.ok(svg.indexOf('aria-label="Partage &amp; &lt;cave&gt;"') !== -1, "label échappé");
  assert.ok(svg.indexOf('<rect width="' + side + '" height="' + side + '" fill="#ffffff"/>') !== -1 && svg.indexOf('fill="#111111"') !== -1, "fond blanc + modules sombres");
  assert.equal((svg.match(/<rect/g) || []).length, 1);
  assert.equal((svg.match(/<path/g) || []).length, 1);
  assert.ok(qsb.WMQR.svg("https://exemple.fr/").indexOf('aria-label="QR code"') !== -1, "label par défaut");
  assert.throws(() => qsb.WMQR.svg("x".repeat(4000)), "texte trop long refusé (capacité du QR dépassée)");
});

test("cave temporaire : intégration web, PWA et APK (onglet, fenêtre, retour Android, build mobile)", async () => {
  const html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "web", "style.css"), "utf8");
  const appJs = fs.readFileSync(path.join(ROOT, "web", "app.js"), "utf8");
  const sw = fs.readFileSync(path.join(ROOT, "mobile", "sw.js"), "utf8");
  const build = fs.readFileSync(path.join(ROOT, "wm-tools", "build-mobile.js"), "utf8");
  const prep = fs.readFileSync(path.join(ROOT, "capacitor", "scripts", "prepare-web.js"), "utf8");

  // 1) index.html : entrée du menu latéral, onglet, fenêtre, scripts dans l’ordre.
  const iNav = html.indexOf('<nav class="nav" id="mainNav">');
  const fNav = html.indexOf("</nav>", iNav);
  assert.ok(iNav !== -1 && fNav > iNav, "menu latéral #mainNav présent");
  const navHtml = html.slice(iNav, fNav);
  const boutonTemp = '<button data-tab="temp" class="nav-btn"><span class="nav-icon">🧳</span> Cave temporaire <span class="nav-badge" id="tempBadge" hidden>0</span></button>';
  assert.ok(navHtml.indexOf(boutonTemp) !== -1, "entrée « Cave temporaire » dans le menu latéral");
  assert.ok(navHtml.indexOf(boutonTemp) > navHtml.indexOf('data-tab="plan"') && navHtml.indexOf(boutonTemp) < navHtml.indexOf('id="navWorldMap"'), "entrée placée entre Plan de cave et Carte du monde");
  assert.ok(html.indexOf('<section id="tab-temp" class="tab">') !== -1, "section #tab-temp");
  assert.ok(html.indexOf('id="tempNewBtn" data-temp-act="new"') !== -1 && html.indexOf('id="tempImportBtn" data-temp-act="import"') !== -1, "boutons de la carte d’accueil");
  assert.ok(html.indexOf('<div id="tempModal" class="temp-modal" hidden role="dialog" aria-modal="true" aria-labelledby="tempModalTitle">') !== -1, "fenêtre #tempModal");
  for (const id of ["tempModalKicker", "tempModalTitle", "tempModalSub", "tempModalBody"]) assert.ok(html.indexOf('id="' + id + '"') !== -1, "élément " + id);
  assert.equal(html.split("data-temp-close").length - 1, 2, "voile + bouton de fermeture");
  const iQr = html.indexOf('<script src="/qr.js"></script>'), iTemp = html.indexOf('<script src="/temp.js"></script>'), iFiche = html.indexOf('<script src="/fiche.js"></script>'), iApp = html.indexOf('<script src="/app.js"></script>');
  assert.ok(iFiche !== -1 && iQr > iFiche && iTemp > iQr && iApp > iTemp, "scripts : fiche.js → qr.js → temp.js → app.js");

  // 2) app.js : rendu, initialisation, import par le lien (#tc=) au démarrage, fermeture (scroll, retour Android).
  assert.ok(appJs.indexOf("temp_cellars: []") !== -1, "temp_cellars dans l’état initial");
  assert.ok(appJs.indexOf("if (window.Temp && Temp.render) Temp.render();") !== -1, "Temp.render appelé par renderAll");
  assert.ok(appJs.indexOf("if (window.Temp && Temp.init) Temp.init();") !== -1, "Temp.init appelé au démarrage");
  assert.ok(appJs.indexOf("loadState().then(()=>{ if (window.Temp && Temp.checkHash) Temp.checkHash(); });") !== -1, "checkHash après le chargement de l’état");
  assert.ok(appJs.indexOf('if (["home","stock","tasting","plan","temp","add","settings"].includes(initialTab)) setTab(initialTab);') !== -1, "onglet temp accepté par le hash initial");
  assert.ok(appJs.indexOf('"#ficheModal", "#gardeModal", "#webWineModal", "#wineSheet", "#tempModal"]') !== -1, "#tempModal compté dans syncBodyScroll");
  assert.ok(appJs.indexOf('{ sel: "#tempModal", fermer: function(){ if (window.Temp && Temp.closeModal) Temp.closeModal(); } }') !== -1, "#tempModal dans retourCouches (bouton retour Android)");
  assert.ok(appJs.indexOf('temp: ["Cave temporaire", "Créez une cave éphémère, partagez-la par lien ou QR code et gérez-la à plusieurs"]') !== -1, "titre de l’onglet");

  // 3) CSS : variables de thème, fenêtre au-dessus des autres couches, plein écran mobile.
  const regle = (sel) => { const i = css.indexOf(sel); assert.ok(i !== -1, "règle CSS introuvable : " + sel); return css.slice(i, css.indexOf("}", i)); };
  assert.ok(regle(".temp-hero{").indexOf("var(--brand)") !== -1 && regle(".temp-hero{").indexOf("var(--gold)") !== -1, "carte d’accueil aux couleurs du thème");
  const tm = regle(".temp-modal{");
  assert.ok(tm.indexOf("z-index:89") !== -1, "fenêtre au-dessus de la fiche (86) et de la fenêtre d’origine (88)");
  assert.ok(tm.indexOf("padding:calc(18px + var(--safe-top)) calc(18px + var(--safe-right)) calc(18px + var(--safe-bottom)) calc(18px + var(--safe-left))") !== -1, "quatre zones de sécurité");
  assert.ok(regle(".temp-box{").indexOf("max-height:calc(100vh - 36px - var(--safe-top) - var(--safe-bottom))") !== -1, "hauteur réduite des zones de sécurité");
  assert.ok(css.indexOf(".temp-modal[hidden]{display:none}") !== -1, "fenêtre masquée par [hidden]");
  for (const sel of [".temp-chip{", ".temp-item{", ".temp-qty{", ".temp-qr{", ".temp-finish-list{"]) assert.ok(css.indexOf(sel) !== -1, "style présent : " + sel);
  assert.ok(css.indexOf(".temp-hero-actions .btn-primary{background:#fff;color:var(--brand);border-color:#fff}") !== -1, "bouton principal lisible sur le dégradé");
  const cssTmp = css.slice(css.indexOf("/* ===== Cave temporaire"));
  assert.ok(cssTmp.indexOf("@media (max-width:700px){") !== -1 && cssTmp.indexOf(".temp-share{grid-template-columns:1fr}") !== -1, "partage empilé sur mobile");
  assert.ok(cssTmp.indexOf(".temp-modal{align-items:flex-start;padding:calc(10px + var(--safe-top)) calc(10px + var(--safe-right)) calc(10px + var(--safe-bottom)) calc(10px + var(--safe-left))}") !== -1, "fenêtre mobile : quatre zones");
  assert.ok(cssTmp.indexOf(".temp-finish-list{max-height:none}") !== -1, "liste de fin sans hauteur fixe sur mobile");

  // 4) Service worker, build mobile et préparation Capacitor : nouveaux fichiers inclus dans le bon ordre.
  assert.ok(sw.indexOf('"fiche.js",\n  "qr.js",\n  "temp.js",\n  "favicon.png",') !== -1, "APP_SHELL : qr.js et temp.js entre fiche.js et favicon.png");
  assert.ok(build.indexOf('const WEB_FILES = ["index.html", "style.css", "app.js", "geo.js", "geo-data.js", "geo-maps.js", "fiche.js", "qr.js", "temp.js", "favicon.png"];') !== -1, "build-mobile : WEB_FILES");
  assert.ok(build.indexOf('const APP_SCRIPTS = ["geo-data.js", "geo-maps.js", "geo.js", "fiche.js", "qr.js", "temp.js", "app.js"];') !== -1, "build-mobile : APP_SCRIPTS");
  assert.ok(build.indexOf('"geo-data.js", "geo-maps.js", "geo.js", "fiche.js", "qr.js", "temp.js", "app.js", "wm-web.js", "wm-static.js"]') !== -1, "build-mobile : fichiers versionnés");
  assert.ok(prep.indexOf('"fiche.js", "qr.js", "temp.js", "favicon.png"') !== -1, "prepare-web : REQUIRED");
  assert.ok(prep.indexOf('if (idxQr === -1 || idxTemp === -1) fail(label + " : balises script qr.js / temp.js introuvables dans index.html.");') !== -1 && prep.indexOf("if (!(idxQr < idxTemp && idxTemp < idxApp))") !== -1, "prepare-web : ordre qr.js < temp.js < app.js contrôlé");
  assert.ok(prep.indexOf("wm-web.js → wm-static.js → geo-data.js → geo-maps.js → geo.js → fiche.js → qr.js → temp.js → app.js") !== -1, "prepare-web : journal de l’ordre des scripts");
});

// ---------------------------------------------------------------------------
// Exécution
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
(async function run() {
  console.log("Wine Manager — test du shim statique mobile (version " + VERSION + ", Node " + process.version + ")");
  let passed = 0, failed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      passed++;
      console.log("OK  " + t.name);
    } catch (err) {
      failed++;
      console.log("KO  " + t.name);
      const details = String(err && err.message ? err.message : err).split("\n");
      for (const line of details.slice(0, 12)) console.log("      " + line);
      if (err && err.actual !== undefined && err.expected !== undefined) {
        console.log("      attendu : " + JSON.stringify(err.expected));
        console.log("      obtenu  : " + JSON.stringify(err.actual));
      }
    }
  }
  console.log("");
  console.log("Résultat : " + passed + " scénario(s) OK, " + failed + " KO sur " + tests.length + ".");
  process.exit(failed > 0 ? 1 : 0);
})();
