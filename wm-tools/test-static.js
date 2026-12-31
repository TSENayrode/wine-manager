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
  const sandbox = {
    console: { log: console.log, warn: function () {}, error: console.error },
    setTimeout, clearTimeout, URL, URLSearchParams, Response, TextEncoder, TextDecoder,
    localStorage: storage,
    location: { protocol: parsed.protocol, origin: parsed.origin, href: parsed.href, pathname: parsed.pathname },
    navigator: options.withServiceWorker ? {
      serviceWorker: { register: function (script) { registrations.push(script); return Promise.resolve({}); } }
    } : {},
    fetch: function () { return globalThis.fetch.apply(globalThis, arguments); }
  };
  if (options.document) sandbox.document = options.document;
  if (options.MutationObserver) sandbox.MutationObserver = options.MutationObserver;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(shimSource, sandbox, { filename: "mobile/wm-static.js" });
  sandbox.__registrations = registrations;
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
  assert.deepEqual(st.json, { wines: [], tastings: [], plan: PLAN_EMPTY, custom_aocs: [], year: currentYear(), today: localToday() });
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
  assert.ok(sw.indexOf("event.respondWith") < sw.indexOf("/api/") || sw.indexOf("if (url.pathname.indexOf(\"/api/\")") !== -1, "garde /api/ avant tout respondWith");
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

// ---------------------------------------------------------------------------
// Exécution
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
