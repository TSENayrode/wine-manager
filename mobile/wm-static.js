/*
 * Wine Manager — version mobile statique (sans serveur Rust).
 * Remplace window.fetch pour les appels /api/* par un stockage localStorage.
 * À charger AVANT app.js (le script de build l’injecte dans index.html).
 * Généré pour GitHub Pages : les données restent dans le navigateur de l’appareil.
 */
(function () {
  "use strict";

  // Le script de build remplace ce marqueur par la version de Cargo.toml.
  var WM_VERSION = "__WM_VERSION__";
  if (WM_VERSION.indexOf("__WM_") === 0) WM_VERSION = "0.0.0-dev";

  var DATA_KEY = "wm-mobile-data-v1";
  var RELEASES_URL = "https://github.com/TSENayrode/wine-manager/releases/latest";
  var MAX_PHOTO_BODY_BYTES = 9000000;

  var MSG_WEB = "La recherche web et l’import de page ne sont pas disponibles ici. Vérifiez votre connexion, puis rechargez la page.";
  var MSG_INSTALL = "La mise à jour automatique n’est pas disponible en version mobile. Téléchargez la nouvelle version sur " + RELEASES_URL + ", puis rechargez la page : vos données restent dans ce navigateur.";
  var MSG_QUOTA = "Stockage du navigateur plein : impossible d’enregistrer les modifications. Supprimez d’anciennes photos ou vins, puis réessayez.";
  var MSG_QUOTA_PHOTO = "Stockage du navigateur plein : impossible d’enregistrer la photo. Supprimez d’anciennes photos ou vins, puis réessayez.";
  var MSG_STORAGE = "Impossible d’enregistrer les données dans le stockage local de ce navigateur.";

  var FICHE_FIELDS = [
    ["complement", 80], ["alcool", 12], ["contenance", 12], ["classification", 100],
    ["propriete", 160], ["sol", 160], ["type_vin", 80], ["vinification", 400],
    ["vieillissement", 300], ["accords", 300], ["saison", 120], ["histoire", 2000],
    ["prix_vente", 20], ["duree_vie", 20]
  ];

  // ---------------------------------------------------------------------------
  // Stockage : localStorage sous une clé versionnée (repli mémoire si interdit)
  // ---------------------------------------------------------------------------
  var memoryStore = {};
  var memoryStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(memoryStore, k) ? memoryStore[k] : null; },
    setItem: function (k, v) { memoryStore[k] = String(v); },
    removeItem: function (k) { delete memoryStore[k]; }
  };
  var storageMode = "localStorage";

  function pickStorage() {
    try {
      var ls = window.localStorage;
      if (ls && typeof ls.getItem === "function" && typeof ls.setItem === "function") return ls;
    } catch (e) { /* accès interdit (iframe, mode privé strict…) */ }
    storageMode = "memory";
    return memoryStorage;
  }
  var storage = pickStorage();

  function isQuotaError(e) {
    if (!e) return false;
    return e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED" || e.code === 22 || e.code === 1014;
  }
  // Retourne null si l’enregistrement a réussi, sinon le message d’erreur à afficher.
  function saveData(data, isPhoto) {
    try {
      storage.setItem(DATA_KEY, JSON.stringify(data));
      return null;
    } catch (e) {
      return isQuotaError(e) ? (isPhoto ? MSG_QUOTA_PHOTO : MSG_QUOTA) : MSG_STORAGE;
    }
  }

  // ---------------------------------------------------------------------------
  // Petits utilitaires (équivalents de ceux de model.rs / server.rs)
  // ---------------------------------------------------------------------------
  var hasOwn = Object.prototype.hasOwnProperty;
  function has(o, k) { return !!o && hasOwn.call(o, k); }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function pad2(n) { return n < 10 ? "0" + n : String(n); }
  function currentYear() { return new Date().getFullYear(); }
  function today() { var d = new Date(); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); }

  function asStr(v) { return typeof v === "string" ? v : undefined; }
  function asUint(v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v && v >= 0 && v <= 9007199254740991 ? v : undefined; }
  function asInt(v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v && v >= -9007199254740991 && v <= 9007199254740991 ? v : undefined; }
  function asNum(v) { return typeof v === "number" && isFinite(v) ? v : undefined; }
  function strOr(v, fallback) { var s = asStr(v); return s === undefined ? fallback : s; }
  function intOr(v, fallback) { var n = asInt(v); return n === undefined ? fallback : n; }
  function uintOr(v, fallback) { var n = asUint(v); return n === undefined ? fallback : n; }
  function numOr(v, fallback) { var n = asNum(v); return n === undefined ? fallback : n; }
  function isPlainObject(v) { return !!v && typeof v === "object" && !Array.isArray(v); }

  // Texte court : espaces retirés aux extrémités, longueur limitée en caractères (points de code).
  function shortText(v, max) {
    var s = asStr(v);
    if (s === undefined) return "";
    s = s.trim();
    var chars = Array.from(s);
    if (chars.length > max) s = chars.slice(0, max).join("");
    return s.trim();
  }
  // Rust eq_ignore_ascii_case : seules les lettres ASCII A-Z sont insensibles à la casse.
  function asciiLower(s) { return s.replace(/[A-Z]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 32); }); }
  function sameId(a, b) { return Number(a) === Number(b); }
  function eqId(a, b) { return a === b; }

  var lastId = 0;
  function nextId() {
    var now = Date.now() * 1000; // microsecondes, comme model::next_id
    lastId = now > lastId ? now : lastId + 1;
    return lastId;
  }

  // Longueur en octets UTF-8 (le serveur Rust compare body.len(), en octets).
  function utf8Length(s) {
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) {
        var c2 = s.charCodeAt(i + 1);
        if (c2 >= 0xDC00 && c2 <= 0xDFFF) { n += 4; i += 1; } else n += 3;
      } else n += 3;
    }
    return n;
  }

  function parseBody(body) {
    try {
      var v = JSON.parse(body);
      return isPlainObject(v) ? v : {};
    } catch (e) { return {}; }
  }

  // ---------------------------------------------------------------------------
  // Modèle Data (mêmes champs que wine_manager_data.json / struct Data)
  // ---------------------------------------------------------------------------
  function defaultFiche() {
    return {
      complement: "", alcool: "", contenance: "", classification: "",
      propriete: "", sol: "", type_vin: "", vinification: "",
      vieillissement: "", accords: "", saison: "", histoire: "",
      prix_vente: "", duree_vie: ""
    };
  }
  function emptyPlan() {
    // Même plan par défaut que CavePlanData::default(), sans données de démonstration.
    return { name: "Ma cave — casier principal", rows: 0, cols: 0, cells: [], shelves: [], walls: [] };
  }
  function emptyData() {
    return { wines: [], tastings: [], plan: { plan: emptyPlan() }, custom_aocs: [], temp_cellars: [] };
  }

  function loadData() {
    var raw = null;
    try { raw = storage.getItem(DATA_KEY); } catch (e) { raw = null; }
    if (raw === null || raw === undefined || raw === "") return emptyData();
    try {
      var parsed = JSON.parse(raw);
      if (!isPlainObject(parsed)) return emptyData();
      var plan = (isPlainObject(parsed.plan) && isPlainObject(parsed.plan.plan)) ? parsed.plan.plan : emptyPlan();
      var data = {
        wines: Array.isArray(parsed.wines) ? parsed.wines : [],
        tastings: Array.isArray(parsed.tastings) ? parsed.tastings : [],
        plan: { plan: plan },
        custom_aocs: Array.isArray(parsed.custom_aocs) ? parsed.custom_aocs : [],
        temp_cellars: Array.isArray(parsed.temp_cellars) ? parsed.temp_cellars : []
      };
      // Reload / nouvel onglet : les nouveaux identifiants restent strictement supérieurs aux anciens.
      ["wines", "tastings", "custom_aocs", "temp_cellars"].forEach(function (k) {
        data[k].forEach(function (item) { var id = item && asUint(item.id); if (id !== undefined && id > lastId) lastId = id; });
      });
      return data;
    } catch (e) { return emptyData(); }
  }

  // ---------------------------------------------------------------------------
  // Plan de cave : désérialisation tolérante + migration (miroir de model.rs)
  // ---------------------------------------------------------------------------
  function isUintOrMissing(o, k) { return !has(o, k) || asUint(o[k]) !== undefined; }
  function isNumOrMissing(o, k) { return !has(o, k) || asNum(o[k]) !== undefined; }
  function isStrOrMissing(o, k) { return !has(o, k) || asStr(o[k]) !== undefined; }

  // Retourne un CavePlan normalisé (valeurs par défaut de serde appliquées) ou null si invalide.
  function deserializeCavePlan(raw) {
    if (!isPlainObject(raw) || asStr(raw.name) === undefined) return null;
    if (!isUintOrMissing(raw, "rows") || !isUintOrMissing(raw, "cols")) return null;
    var plan = {
      name: raw.name,
      rows: uintOr(raw.rows, 0), cols: uintOr(raw.cols, 0),
      cells: [], shelves: [], walls: []
    };
    var i, c;
    if (has(raw, "cells")) {
      if (!Array.isArray(raw.cells)) return null;
      for (i = 0; i < raw.cells.length; i++) {
        c = raw.cells[i];
        if (!isPlainObject(c)) return null;
        if (!isUintOrMissing(c, "row") || !isUintOrMissing(c, "col") || !isStrOrMissing(c, "label")) return null;
        if (has(c, "wine_id") && c.wine_id !== null && asUint(c.wine_id) === undefined) return null;
        plan.cells.push({
          row: uintOr(c.row, 0), col: uintOr(c.col, 0), label: strOr(c.label, ""),
          wine_id: (has(c, "wine_id") && c.wine_id !== null) ? c.wine_id : null
        });
      }
    }
    if (has(raw, "shelves")) {
      if (!Array.isArray(raw.shelves)) return null;
      for (i = 0; i < raw.shelves.length; i++) {
        var sh = raw.shelves[i];
        if (!isPlainObject(sh) || asStr(sh.id) === undefined) return null;
        if (!isStrOrMissing(sh, "label") || !isStrOrMissing(sh, "kind") || !isStrOrMissing(sh, "orientation") || !isStrOrMissing(sh, "wall_id")) return null;
        if (!isNumOrMissing(sh, "x") || !isNumOrMissing(sh, "y") || !isNumOrMissing(sh, "length")) return null;
        if (!isUintOrMissing(sh, "slots") || !isUintOrMissing(sh, "tiers")) return null;
        var slots = [];
        if (has(sh, "slot_wine_ids")) {
          if (!Array.isArray(sh.slot_wine_ids)) return null;
          for (var j = 0; j < sh.slot_wine_ids.length; j++) {
            var sid = sh.slot_wine_ids[j];
            if (sid === null) { slots.push(null); continue; }
            if (asUint(sid) === undefined) return null;
            slots.push(sid);
          }
        }
        plan.shelves.push({
          id: sh.id, label: strOr(sh.label, ""), kind: strOr(sh.kind, ""),
          orientation: strOr(sh.orientation, "horizontal"),
          x: numOr(sh.x, 0), y: numOr(sh.y, 0), length: numOr(sh.length, 62),
          slots: uintOr(sh.slots, 4), tiers: uintOr(sh.tiers, 1), wall_id: strOr(sh.wall_id, ""),
          slot_wine_ids: slots
        });
      }
    }
    if (has(raw, "walls")) {
      if (!Array.isArray(raw.walls)) return null;
      for (i = 0; i < raw.walls.length; i++) {
        var w = raw.walls[i];
        if (!isPlainObject(w) || asStr(w.id) === undefined) return null;
        if (!isStrOrMissing(w, "label") || !isStrOrMissing(w, "orientation")) return null;
        if (!isNumOrMissing(w, "x") || !isNumOrMissing(w, "y") || !isNumOrMissing(w, "length")) return null;
        plan.walls.push({
          id: w.id, label: strOr(w.label, ""), orientation: strOr(w.orientation, "horizontal"),
          x: numOr(w.x, 0), y: numOr(w.y, 0), length: numOr(w.length, 62)
        });
      }
    }
    return plan;
  }

  var BUILTIN_WALLS = [
    { id: "north", label: "Mur du fond", orientation: "horizontal", x: 0, y: 0, length: 100 },
    { id: "east", label: "Mur de droite", orientation: "vertical", x: 100, y: 0, length: 100 },
    { id: "south", label: "Mur de l'entrée", orientation: "horizontal", x: 0, y: 100, length: 100 },
    { id: "west", label: "Mur de gauche", orientation: "vertical", x: 0, y: 100, length: 100 }
  ];
  function allWalls(plan) { return BUILTIN_WALLS.concat(plan.walls || []); }
  function wallLabel(plan, wallId) {
    if (!wallId) return "Îlot libre";
    var ws = allWalls(plan);
    for (var i = 0; i < ws.length; i++) { if (ws[i].id === wallId) return ws[i].label; }
    return "Îlot libre";
  }
  function shelfSlotLocation(plan, sh, index) {
    var slots = Math.max(1, sh.slots || 1);
    var tier = Math.floor(index / slots) + 1;
    var col = (index % slots) + 1;
    var prefix = sh.wall_id ? (wallLabel(plan, sh.wall_id) + " — ") : "";
    return prefix + sh.label + " · étage " + tier + " · place " + col;
  }

  function migratePlan(plan) {
    if (!Array.isArray(plan.cells)) plan.cells = [];
    if (!Array.isArray(plan.shelves)) plan.shelves = [];
    if (!Array.isArray(plan.walls)) plan.walls = [];

    // 1) Ancienne grille (cells/rows/cols) -> étagères (une par ligne), en îlots libres.
    if (plan.shelves.length === 0 && plan.cells.length > 0) {
      var maxRow = 0;
      plan.cells.forEach(function (c) { var r = intOr(c && c.row, 0); if (r > maxRow) maxRow = r; });
      var shelves = [];
      for (var r = 0; r <= maxRow; r++) {
        var rowCells = plan.cells.filter(function (c) { return intOr(c && c.row, 0) === r; });
        rowCells.sort(function (a, b) { return intOr(a && a.col, 0) - intOr(b && b.col, 0); });
        if (!rowCells.length) continue;
        shelves.push({
          id: "shelf-" + (r + 1), label: "Étagère " + (r + 1), kind: "", orientation: "horizontal",
          x: 8, y: Math.min(8 + r * 20, 70), length: 84, slots: rowCells.length, tiers: 1, wall_id: "",
          slot_wine_ids: rowCells.map(function (c) { return (c && c.wine_id !== undefined && c.wine_id !== null) ? c.wine_id : null; })
        });
      }
      plan.shelves = shelves;
    }
    plan.cells = [];
    plan.rows = 0;
    plan.cols = 0;

    // 2) Normalisation des murs intérieurs ajoutés.
    var seen = {};
    plan.walls = plan.walls.filter(function (w) {
      if (!w || typeof w.id !== "string" || w.id === "") return false;
      if (seen[w.id]) return false;
      seen[w.id] = true;
      return true;
    });
    plan.walls.forEach(function (w) {
      var label = asStr(w.label);
      w.label = (label === undefined || label.trim() === "") ? "Mur" : label;
      w.orientation = w.orientation === "vertical" ? "vertical" : "horizontal";
      w.length = clamp(numOr(w.length, 62), 8, 96);
      w.x = clamp(numOr(w.x, 0), 0, 96);
      w.y = clamp(numOr(w.y, 0), 0, 96);
    });

    // 3) Normalisation des étagères : étages, places, mur, orientation.
    var walls = plan.walls.slice();
    plan.shelves.forEach(function (sh) {
      if (typeof sh.id !== "string" || sh.id === "") sh.id = "shelf-" + nextId();
      var label = asStr(sh.label);
      if (label === undefined || label.trim() === "") sh.label = "Étagère";
      sh.kind = strOr(sh.kind, "");
      sh.slots = clamp(Math.trunc(numOr(sh.slots, 4)), 1, 12);
      sh.tiers = clamp(Math.trunc(numOr(sh.tiers, 1)), 1, 8);
      sh.length = clamp(numOr(sh.length, 62), 8, 98);
      sh.x = clamp(numOr(sh.x, 0), 0, 98);
      sh.y = clamp(numOr(sh.y, 0), 0, 98);
      if (typeof sh.orientation !== "string") sh.orientation = "horizontal";
      if (typeof sh.wall_id !== "string") sh.wall_id = "";
      if (sh.wall_id === "north" || sh.wall_id === "south") sh.orientation = "horizontal";
      else if (sh.wall_id === "east" || sh.wall_id === "west") sh.orientation = "vertical";
      else if (sh.wall_id === "") { if (sh.orientation !== "vertical") sh.orientation = "horizontal"; }
      else {
        var found = null;
        for (var i = 0; i < walls.length; i++) { if (walls[i].id === sh.wall_id) { found = walls[i]; break; } }
        if (found) sh.orientation = found.orientation;
        else sh.wall_id = "";
      }
      if (!Array.isArray(sh.slot_wine_ids)) sh.slot_wine_ids = [];
      var n = sh.slots * sh.tiers;
      while (sh.slot_wine_ids.length < n) sh.slot_wine_ids.push(null);
      if (sh.slot_wine_ids.length > n) sh.slot_wine_ids.length = n;
    });
    return plan;
  }

  // ---------------------------------------------------------------------------
  // Réponses (mêmes formes que server.rs)
  // ---------------------------------------------------------------------------
  function ok(msg) { return { ok: true, message: msg }; }
  function err(msg) { return { ok: false, error: msg }; }
  function okData(w) { return { ok: true, wine: w }; }

  // ---------------------------------------------------------------------------
  // Routes API
  // ---------------------------------------------------------------------------
  function apiVersion() {
    return { version: WM_VERSION, os: "web", can_update: false };
  }

  function apiState() {
    var d = loadData();
    var plan = clone(d.plan.plan);
    migratePlan(plan);
    return {
      wines: d.wines, tastings: d.tastings, plan: plan,
      custom_aocs: d.custom_aocs, temp_cellars: d.temp_cellars, year: currentYear(), today: today()
    };
  }

  function apiWines() { return loadData().wines; }
  function apiTastings() { return loadData().tastings; }
  function apiPlan() { return loadData().plan.plan; }

  function apiAddWine(body) {
    var v = parseBody(body);
    var d = loadData();
    var y = currentYear();
    var wine = {
      id: nextId(),
      name: strOr(v.name, ""),
      producer: strOr(v.producer, ""),
      vintage: intOr(v.vintage, 2021),
      region: strOr(v.region, ""),
      country: shortText(v.country, 60),
      aoc: shortText(v.aoc, 90),
      color: strOr(v.color, "Rouge"),
      grape: strOr(v.grape, ""),
      quantity: intOr(v.quantity, 1),
      price: numOr(v.price, 0),
      apogee_start: intOr(v.apogee_start, y + 2),
      drink_until: intOr(v.drink_until, y + 8),
      bottle_shape: strOr(v.bottle_shape, ""),
      location: strOr(v.location, ""),
      notes: strOr(v.notes, ""),
      bought_where: shortText(v.bought_where, 120),
      bought_date: shortText(v.bought_date, 10),
      fiche: defaultFiche()
    };
    if (wine.name.trim() === "") return err("Le nom du vin est obligatoire.");
    d.wines.push(wine);
    var failure = saveData(d, false);
    if (failure) return err(failure);
    return okData(wine);
  }

  function apiUpdateWine(body) {
    var v = parseBody(body);
    var id = uintOr(v.id, 0);
    var d = loadData();
    for (var i = 0; i < d.wines.length; i++) {
      var w = d.wines[i];
      if (!sameId(w.id, id)) continue;
      w.name = strOr(v.name, w.name);
      w.producer = strOr(v.producer, w.producer);
      w.vintage = intOr(v.vintage, w.vintage);
      w.region = strOr(v.region, w.region);
      if (has(v, "country")) w.country = shortText(v.country, 60);
      if (has(v, "aoc")) w.aoc = shortText(v.aoc, 90);
      w.color = strOr(v.color, w.color);
      w.grape = strOr(v.grape, w.grape);
      w.quantity = intOr(v.quantity, w.quantity);
      w.price = numOr(v.price, w.price);
      w.apogee_start = intOr(v.apogee_start, w.apogee_start);
      w.drink_until = intOr(v.drink_until, w.drink_until);
      w.bottle_shape = strOr(v.bottle_shape, w.bottle_shape);
      w.location = strOr(v.location, w.location);
      w.notes = strOr(v.notes, w.notes);
      if (has(v, "bought_where")) w.bought_where = shortText(v.bought_where, 120);
      if (has(v, "bought_date")) w.bought_date = shortText(v.bought_date, 10);
      break;
    }
    var failure = saveData(d, false);
    if (failure) return err(failure);
    return ok("Vin modifié ✓");
  }

  function apiDeleteWine(body) {
    var v = parseBody(body);
    var id = uintOr(v.id, 0);
    var d = loadData();
    d.wines = d.wines.filter(function (w) { return !eqId(w.id, id); });
    (d.plan.plan.cells || []).forEach(function (c) { if (c && c.wine_id === id) c.wine_id = null; });
    (d.plan.plan.shelves || []).forEach(function (sh) {
      if (!sh || !Array.isArray(sh.slot_wine_ids)) return;
      sh.slot_wine_ids = sh.slot_wine_ids.map(function (sid) { return sid === id ? null : sid; });
    });
    var failure = saveData(d, false);
    if (failure) return err(failure);
    return ok("Vin supprimé ✓");
  }

  function apiDelta(body) {
    var v = parseBody(body);
    var id = uintOr(v.id, 0);
    var delta = intOr(v.delta, 0);
    var d = loadData();
    for (var i = 0; i < d.wines.length; i++) {
      var w = d.wines[i];
      if (!sameId(w.id, id)) continue;
      w.quantity = Math.max(0, intOr(w.quantity, 0) + delta);
      var p = asNum(v.price);
      if (p !== undefined) w.price = Math.max(0, p);
      if (has(v, "bought_where")) w.bought_where = shortText(v.bought_where, 120);
      if (has(v, "bought_date")) w.bought_date = shortText(v.bought_date, 10);
      break;
    }
    var failure = saveData(d, false);
    if (failure) return err(failure);
    return ok("Stock mis à jour ✓");
  }

  function apiWineFiche(body) {
    var v = parseBody(body);
    var id = uintOr(v.id, 0);
    var f = isPlainObject(v.fiche) ? v.fiche : {};
    var d = loadData();
    var wine = null;
    for (var i = 0; i < d.wines.length; i++) {
      if (sameId(d.wines[i].id, id)) { wine = d.wines[i]; break; }
    }
    if (!wine) return err("Vin introuvable.");
    var cur = isPlainObject(wine.fiche) ? wine.fiche : defaultFiche();
    var next = {};
    for (var k = 0; k < FICHE_FIELDS.length; k++) {
      var key = FICHE_FIELDS[k][0], max = FICHE_FIELDS[k][1];
      next[key] = has(f, key) ? shortText(f[key], max) : strOr(cur[key], "");
    }
    wine.fiche = next;
    var failure = saveData(d, false);
    if (failure) return err(failure);
    return okData(wine);
  }

  function apiAddAoc(body) {
    var v = parseBody(body);
    var name = shortText(v.name, 80);
    if (name === "") return err("Le nom de l’AOC est obligatoire.");
    var d = loadData();
    var lower = asciiLower(name);
    for (var i = 0; i < d.custom_aocs.length; i++) {
      if (d.custom_aocs[i] && typeof d.custom_aocs[i].name === "string" && asciiLower(d.custom_aocs[i].name) === lower) {
        return err("Cette AOC est déjà dans votre liste.");
      }
    }
    var aoc = {
      id: nextId(), name: name,
      country: shortText(v.country, 60), region: shortText(v.region, 60),
      level: shortText(v.level, 30), desc: shortText(v.desc, 300)
    };
    d.custom_aocs.push(aoc);
    var failure = saveData(d, false);
    if (failure) return err(failure);
    return { ok: true, aoc: aoc };
  }

  function apiDeleteAoc(body) {
    var v = parseBody(body);
    var id = uintOr(v.id, 0);
    var d = loadData();
    d.custom_aocs = d.custom_aocs.filter(function (a) { return !eqId(a.id, id); });
    var failure = saveData(d, false);
    if (failure) return err(failure);
    return ok("AOC supprimée ✓");
  }

  function branchValue(v, key) {
    var x = asNum(v[key]);
    return x === undefined ? null : clamp(x, 0, 10);
  }

  function apiAddTasting(body) {
    var v = parseBody(body);
    var d = loadData();
    var wineId = uintOr(v.wine_id, 0);
    var aromas = strOr(v.aromas, "").split(",").map(function (s) { return s.trim(); }).filter(function (s) { return s !== ""; });
    function score(key, def, max) {
      var x = asNum(v[key]);
      return clamp(x === undefined ? def : x, 0, max);
    }
    var isRed = true;
    for (var i = 0; i < d.wines.length; i++) {
      if (sameId(d.wines[i].id, wineId)) { isRed = d.wines[i].color === "Rouge"; break; }
    }
    var t = {
      id: nextId(), wine_id: wineId, wine_name: strOr(v.wine_name, ""), date: today(),
      visual: score("visual", 1.5, 3), visual_notes: strOr(v.visual_notes, ""),
      nose: score("nose", 3.5, 7), nose_notes: strOr(v.nose_notes, ""),
      aromas: aromas,
      palate: score("palate", 5, 10), palate_notes: strOr(v.palate_notes, ""),
      comment: strOr(v.comment, ""), pairing: strOr(v.pairing, ""),
      photo: "",
      onctuosite: branchValue(v, "onctuosite"),
      fraicheur: branchValue(v, "fraicheur"),
      tanins: isRed ? branchValue(v, "tanins") : null,
      scale: 2
    };
    d.tastings.push(t);
    var failure = saveData(d, false);
    if (failure) return err(failure);
    return { ok: true, message: "Dégustation enregistrée ✓", id: t.id };
  }

  function apiDeleteTasting(body) {
    var v = parseBody(body);
    var id = uintOr(v.id, 0);
    var d = loadData();
    d.tastings = d.tastings.filter(function (t) { return !eqId(t.id, id); });
    var failure = saveData(d, false);
    if (failure) return err(failure);
    return ok("Dégustation supprimée ✓");
  }

  function base64DecodedLength(s) {
    var acc = 0, bits = 0, out = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c === 61 || c === 10 || c === 13 || c === 32) continue; // '=', LF, CR, espace
      var val;
      if (c >= 65 && c <= 90) val = c - 65;
      else if (c >= 97 && c <= 122) val = c - 97 + 26;
      else if (c >= 48 && c <= 57) val = c - 48 + 52;
      else if (c === 43) val = 62;
      else if (c === 47) val = 63;
      else return -1;
      acc = ((acc << 6) | val) & 0xFFFFFF;
      bits += 6;
      if (bits >= 8) { bits -= 8; out += 1; acc &= ((1 << bits) - 1); }
    }
    return out;
  }

  function apiSaveTastingPhoto(body) {
    if (utf8Length(body) > MAX_PHOTO_BODY_BYTES) return err("Photo trop lourde (6 Mo max).");
    var v = parseBody(body);
    var tid = uintOr(v.tasting_id, 0);
    var data = strOr(v.data, "");
    var b64, bytes;
    if (data.indexOf("data:image/jpeg;base64,") === 0) { b64 = data.slice("data:image/jpeg;base64,".length); bytes = base64DecodedLength(b64); }
    else if (data.indexOf("data:image/png;base64,") === 0) { b64 = data.slice("data:image/png;base64,".length); bytes = base64DecodedLength(b64); }
    else if (data.indexOf("data:image/webp;base64,") === 0) { b64 = data.slice("data:image/webp;base64,".length); bytes = base64DecodedLength(b64); }
    else return err("Format d'image non reconnu (JPEG, PNG ou WebP).");
    if (bytes < 0) return err("Image illisible.");
    if (bytes < 64) return err("Image vide.");
    var d = loadData();
    var idx = -1;
    for (var i = 0; i < d.tastings.length; i++) { if (sameId(d.tastings[i].id, tid)) { idx = i; break; } }
    if (idx < 0) return err("Dégustation introuvable.");
    // En version mobile, la photo est stockée directement en data URL dans le champ photo.
    d.tastings[idx].photo = data;
    var failure = saveData(d, true);
    if (failure) return err(failure);
    return { ok: true, message: "Photo enregistrée ✓", photo: data };
  }

  function apiDeleteTastingPhoto(body) {
    var v = parseBody(body);
    var tid = uintOr(v.tasting_id, 0);
    var d = loadData();
    var idx = -1;
    for (var i = 0; i < d.tastings.length; i++) { if (sameId(d.tastings[i].id, tid)) { idx = i; break; } }
    if (idx < 0) return err("Dégustation introuvable.");
    d.tastings[idx].photo = "";
    var failure = saveData(d, false);
    if (failure) return err(failure);
    return ok("Photo retirée ✓");
  }

  function apiUpdatePlan(body) {
    var v = parseBody(body);
    var plan = deserializeCavePlan(v.plan);
    if (!plan) return err("Plan invalide.");
    var d = loadData();
    migratePlan(plan);

    // Vins rangés dans l’ancien plan : ceux qui ne le sont plus perdent leur emplacement.
    var prevPlaced = [];
    (d.plan.plan.shelves || []).forEach(function (sh) {
      (sh && sh.slot_wine_ids || []).forEach(function (wid) { if (wid !== null && wid !== undefined) prevPlaced.push(wid); });
    });
    (d.plan.plan.cells || []).forEach(function (c) { if (c && c.wine_id !== null && c.wine_id !== undefined) prevPlaced.push(c.wine_id); });
    d.plan.plan = plan;

    // Synchronise l’emplacement des vins depuis les étagères (mur + étagère + étage + place) + anciennes cellules.
    var nowPlaced = [];
    plan.shelves.forEach(function (sh) {
      (sh.slot_wine_ids || []).forEach(function (wid, index) {
        if (wid === null || wid === undefined) return;
        nowPlaced.push(wid);
        var loc = shelfSlotLocation(plan, sh, index);
        for (var i = 0; i < d.wines.length; i++) {
          if (sameId(d.wines[i].id, wid)) { d.wines[i].location = loc; break; }
        }
      });
    });
    plan.cells.forEach(function (cell) {
      if (!cell || cell.wine_id === null || cell.wine_id === undefined) return;
      nowPlaced.push(cell.wine_id);
      for (var i = 0; i < d.wines.length; i++) {
        if (sameId(d.wines[i].id, cell.wine_id)) { d.wines[i].location = strOr(cell.label, ""); break; }
      }
    });
    function contains(list, id) { for (var i = 0; i < list.length; i++) { if (eqId(list[i], id)) return true; } return false; }
    d.wines.forEach(function (w) {
      if (contains(prevPlaced, w.id) && !contains(nowPlaced, w.id)) w.location = "";
    });

    var failure = saveData(d, false);
    if (failure) return err(failure);
    return ok("Plan sauvegardé ✓");
  }

  // Recherche web et import de page : confiés à window.WMWeb (chargé avant ce script) quand
  // l’application tourne sous Capacitor (plugin natif CapacitorHttp) ou dans un navigateur
  // disposant de fetch (repli de WMWeb).
  // Sinon, comportement habituel : message d’indisponibilité de la version statique.
  function webDisponible() {
    try {
      return !!(window.WMWeb && typeof window.WMWeb.available === "function" && window.WMWeb.available());
    } catch (e) { return false; }
  }

  // Retourne un objet JSON (mode statique) ou une Promise d’objet JSON (mode Capacitor).
  function appelWeb(kind, body) {
    if (!webDisponible()) return err(MSG_WEB);
    var message = kind === "search"
      ? "La recherche web a échoué (vérifiez la connexion)."
      : "Impossible de lire cette page (vérifiez la connexion).";
    try {
      var module = window.WMWeb;
      var promesse = kind === "search" ? module.search(parseBody(body)) : module.fetch(parseBody(body));
      return Promise.resolve(promesse).then(function (r) {
        return isPlainObject(r) ? r : err("Réponse inattendue du module web.");
      }, function () { return err(message); });
    } catch (e) {
      return err(message);
    }
  }

  // ---------------------------------------------------------------------------
  // Cave temporaire : cave éphémère partageable (miroir de model.rs / server.rs)
  // ---------------------------------------------------------------------------
  var TEMP_MAX_OPS = 2000;
  var TEMP_MAX_CELLARS = 20;
  var TEMP_LIMIT_MSG = "Limite de 20 caves temporaires atteinte : terminez-en une avant d’en ajouter une nouvelle.";
  var TEMP_COLORS = ["Rouge", "Blanc", "Rosé", "Orange", "Pétillant"];
  var TEMP_FOLD = {
    "à": "a", "â": "a", "ä": "a", "á": "a", "ã": "a", "å": "a", "é": "e", "è": "e", "ê": "e", "ë": "e",
    "î": "i", "ï": "i", "í": "i", "ì": "i", "ô": "o", "ö": "o", "ó": "o", "ò": "o", "õ": "o",
    "ù": "u", "û": "u", "ü": "u", "ú": "u", "ç": "c", "ÿ": "y", "ý": "y", "ñ": "n", "œ": "oe", "æ": "ae"
  };
  function tempValidId(s) { return typeof s === "string" && s.length >= 1 && s.length <= 64 && /^[A-Za-z0-9_-]+$/.test(s); }
  function tempColor(c) { var s = typeof c === "string" ? c.trim() : ""; return TEMP_COLORS.indexOf(s) !== -1 ? s : "Rouge"; }
  function tempInt(v) { return typeof v === "number" && isFinite(v) ? Math.trunc(v) : undefined; }
  // Valide et normalise une opération brute venue d'un partage ou d'une requête (même règles que normalize_temp_op).
  function normalizeTempOp(v) {
    if (!isPlainObject(v)) return null;
    var id = strOr(v.id, "").trim();
    if (!tempValidId(id)) return null;
    var k = strOr(v.k, "");
    var t = tempInt(v.t); t = t === undefined ? 0 : Math.max(0, t);
    var op = { id: id, t: t, k: k };
    if (k === "name") {
      var val = shortText(v.v, 80);
      if (val === "") return null;
      op.v = val;
      return op;
    }
    if (k === "add") {
      var w = strOr(v.w, "").trim();
      if (!tempValidId(w)) return null;
      var n = shortText(v.n, 120);
      if (n === "") return null;
      op.w = w; op.n = n;
      var p = shortText(v.p, 120); if (p !== "") op.p = p;
      var y = tempInt(v.y); y = y === undefined ? 0 : clamp(y, 0, 9999);
      if (y > 0) op.y = y;
      op.c = tempColor(v.c);
      var r = shortText(v.r, 120); if (r !== "") op.r = r;
      var q = tempInt(v.q); op.q = clamp(q === undefined ? 1 : q, 0, 9999);
      return op;
    }
    if (k === "qty") {
      var w2 = strOr(v.w, "").trim();
      if (!tempValidId(w2)) return null;
      var d = tempInt(v.d); if (d === undefined) return null;
      d = clamp(d, -9999, 9999); if (d === 0) return null;
      op.w = w2; op.d = d;
      return op;
    }
    if (k === "del") {
      var w3 = strOr(v.w, "").trim();
      if (!tempValidId(w3)) return null;
      op.w = w3;
      return op;
    }
    return null;
  }
  function tempSortUnique(ops) {
    var list = (ops || []).filter(function (o) { return o && typeof o.id === "string" && o.id !== ""; });
    list.sort(function (a, b) { return (a.t - b.t) || (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)); });
    var seen = {}, out = [];
    for (var i = 0; i < list.length; i++) { if (has(seen, list[i].id)) continue; seen[list[i].id] = true; out.push(list[i]); }
    return out;
  }
  // Contenu d'une cave : nom effectif (dernière opération « name ») et vins avec leur stock.
  function tempDerive(ops) {
    var sorted = tempSortUnique(ops);
    var name = "", items = [], byW = {};
    for (var i = 0; i < sorted.length; i++) {
      var op = sorted[i];
      if (op.k === "name") { if (typeof op.v === "string" && op.v !== "") name = op.v; continue; }
      if (op.k === "add") {
        var w = typeof op.w === "string" ? op.w : "", n = typeof op.n === "string" ? op.n : "";
        if (!tempValidId(w) || n === "" || has(byW, w)) continue;
        byW[w] = {
          w: w, n: n, p: typeof op.p === "string" ? op.p : "", y: clamp(intOr(op.y, 0), 0, 9999),
          c: tempColor(op.c), r: typeof op.r === "string" ? op.r : "", qty: clamp(intOr(op.q, 1), 0, 9999), deleted: false
        };
        items.push(byW[w]);
        continue;
      }
      if (op.k === "qty") {
        if (typeof op.w === "string" && has(byW, op.w) && !byW[op.w].deleted) {
          byW[op.w].qty = Math.max(0, byW[op.w].qty + clamp(intOr(op.d, 0), -9999, 9999));
        }
        continue;
      }
      if (op.k === "del") { if (typeof op.w === "string" && has(byW, op.w)) byW[op.w].deleted = true; }
    }
    if (name === "") name = "Cave temporaire";
    return { name: name, items: items };
  }
  // Nom de vin normalisé pour la fusion (minuscules, accents repliés, espaces réduits).
  function tempFold(s) {
    var lower = strOr(s, "").trim().toLowerCase(), out = "";
    for (var i = 0; i < lower.length; i++) {
      var ch = lower.charAt(i), r = has(TEMP_FOLD, ch) ? TEMP_FOLD[ch] : ch;
      out += r;
    }
    return out.split(/\s+/).filter(function (x) { return x !== ""; }).join(" ");
  }
  // Fin de cave « ajouter » : plafonne chaque sélection au stock restant, fusionne ou crée les vins, retire la cave.
  function tempFinishAdd(d, cellarId, selection) {
    var idx = -1;
    for (var i = 0; i < d.temp_cellars.length; i++) { if (sameId(d.temp_cellars[i].id, cellarId)) { idx = i; break; } }
    if (idx === -1) return { error: "Cave temporaire introuvable." };
    var vis = tempDerive(d.temp_cellars[idx].ops).items.filter(function (it) { return !it.deleted && it.qty > 0; });
    var takes = [], total = 0;
    for (var s = 0; s < selection.length; s++) {
      var w = selection[s].w, qty = selection[s].qty, it = null;
      for (var j = 0; j < vis.length; j++) { if (vis[j].w === w) { it = vis[j]; break; } }
      if (!it) continue;
      var already = 0;
      for (var k = 0; k < takes.length; k++) { if (takes[k].it.w === w) already += takes[k].take; }
      var remaining = it.qty - already;
      if (remaining <= 0) continue;
      var take = clamp(qty, 0, remaining);
      if (take <= 0) continue;
      takes.push({ it: it, take: take });
      total += take;
    }
    if (total <= 0) return { error: "Sélectionnez au moins une bouteille à ajouter à votre cave principale." };
    var year = currentYear(), created = 0, merged = 0;
    takes.forEach(function (t) {
      var item = t.it, keyName = tempFold(item.n), keyColor = tempColor(item.c);
      var light = keyColor === "Blanc" || keyColor === "Rosé" || keyColor === "Orange";
      var existing = null;
      for (var wi = 0; wi < d.wines.length; wi++) {
        var wv = d.wines[wi];
        if (tempFold(wv.name) === keyName && intOr(wv.vintage, 0) === item.y && tempColor(wv.color) === keyColor) { existing = wv; break; }
      }
      if (existing) { existing.quantity = intOr(existing.quantity, 0) + t.take; merged += 1; return; }
      var base = item.y > 0 ? item.y : year;
      d.wines.push({
        id: nextId(), name: item.n, producer: item.p, vintage: item.y, region: item.r,
        country: "", aoc: "", color: keyColor, grape: "", quantity: t.take, price: 0,
        apogee_start: base + (light ? 1 : 2), drink_until: base + (light ? 4 : 8),
        bottle_shape: "", location: "", notes: "", bought_where: "", bought_date: "", fiche: defaultFiche()
      });
      created += 1;
    });
    d.temp_cellars.splice(idx, 1);
    return { added: total, created: created, merged: merged };
  }

  function apiTempCreate(body) {
    var v = parseBody(body);
    var d = loadData();
    var name = shortText(v.name, 80);
    if (name === "") return err("Le nom de la cave temporaire est obligatoire.");
    if (d.temp_cellars.length >= TEMP_MAX_CELLARS) return err(TEMP_LIMIT_MSG);
    var cellar = { id: nextId(), ops: [{ id: String(nextId()), t: Date.now(), k: "name", v: name }] };
    d.temp_cellars.push(cellar);
    var failure = saveData(d, false);
    if (failure) return err(failure);
    return { ok: true, cellar: cellar };
  }

  function apiTempOp(body) {
    var v = parseBody(body);
    var id = uintOr(v.id, 0);
    var d = loadData();
    var idx = -1;
    for (var i = 0; i < d.temp_cellars.length; i++) { if (sameId(d.temp_cellars[i].id, id)) { idx = i; break; } }
    if (idx === -1) return err("Cave temporaire introuvable.");
    var op = normalizeTempOp(v.op);
    if (!op) return err("Opération invalide.");
    // Un identifiant d'opération déjà connu est ignoré (idempotence des réimports)
    var exists = false;
    for (var j = 0; j < d.temp_cellars[idx].ops.length; j++) { if (d.temp_cellars[idx].ops[j].id === op.id) { exists = true; break; } }
    if (!exists) {
      if (d.temp_cellars[idx].ops.length >= TEMP_MAX_OPS) return err("Limite de 2000 opérations atteinte pour cette cave temporaire.");
      d.temp_cellars[idx].ops.push(op);
      d.temp_cellars[idx].ops = tempSortUnique(d.temp_cellars[idx].ops);
      var failure = saveData(d, false);
      if (failure) return err(failure);
    }
    return { ok: true, cellar: d.temp_cellars[idx] };
  }

  function apiTempImport(body) {
    var v = parseBody(body);
    var c = isPlainObject(v.cellar) ? v.cellar : {};
    var id = uintOr(c.id, 0);
    if (id === 0) return err("Lien ou code de partage invalide.");
    if (!Array.isArray(c.ops)) return err("Ce partage ne contient aucune donnée.");
    var ops = [];
    for (var i = 0; i < c.ops.length; i++) { var op = normalizeTempOp(c.ops[i]); if (op) ops.push(op); }
    ops = tempSortUnique(ops);
    if (ops.length === 0) return err("Ce partage ne contient aucune donnée.");
    if (ops.length > TEMP_MAX_OPS) return err("Ce partage est trop volumineux (2000 opérations maximum).");
    var d = loadData();
    var idx = -1;
    for (var j = 0; j < d.temp_cellars.length; j++) { if (sameId(d.temp_cellars[j].id, id)) { idx = j; break; } }
    if (idx !== -1) {
      var existing = {};
      d.temp_cellars[idx].ops.forEach(function (o) { existing[o.id] = true; });
      var room = TEMP_MAX_OPS - d.temp_cellars[idx].ops.length;
      var fresh = ops.filter(function (o) { return !has(existing, o.id); });
      if (fresh.length > room) fresh = fresh.slice(0, room);
      var added = fresh.length;
      if (added > 0) {
        d.temp_cellars[idx].ops = tempSortUnique(d.temp_cellars[idx].ops.concat(fresh));
        var failure = saveData(d, false);
        if (failure) return err(failure);
      }
      return { ok: true, cellar: d.temp_cellars[idx], added: added, merged: true };
    }
    if (d.temp_cellars.length >= TEMP_MAX_CELLARS) return err(TEMP_LIMIT_MSG);
    var cellar = { id: id, ops: ops };
    d.temp_cellars.push(cellar);
    var failure2 = saveData(d, false);
    if (failure2) return err(failure2);
    return { ok: true, cellar: cellar, added: ops.length, merged: false };
  }

  function apiTempFinish(body) {
    var v = parseBody(body);
    var id = uintOr(v.id, 0);
    var action = strOr(v.action, "");
    var d = loadData();
    var idx = -1;
    for (var i = 0; i < d.temp_cellars.length; i++) { if (sameId(d.temp_cellars[i].id, id)) { idx = i; break; } }
    if (idx === -1) return err("Cave temporaire introuvable.");
    if (action === "delete") {
      d.temp_cellars.splice(idx, 1);
      var failure = saveData(d, false);
      if (failure) return err(failure);
      return { ok: true, deleted: true };
    }
    if (action !== "add") return err("Action inconnue.");
    var selection = [];
    if (Array.isArray(v.items)) {
      for (var j = 0; j < v.items.length; j++) {
        var it = isPlainObject(v.items[j]) ? v.items[j] : {};
        var w = strOr(it.w, ""), q = tempInt(it.qty);
        if (w === "" || q === undefined || q <= 0) continue;
        selection.push({ w: w, qty: Math.min(q, 9007199254740991) });
      }
    }
    var res = tempFinishAdd(d, id, selection);
    if (res.error) return err(res.error);
    var failure2 = saveData(d, false);
    if (failure2) return err(failure2);
    return { ok: true, added: res.added, wines_created: res.created, wines_merged: res.merged };
  }

  // Routeur : retourne un objet JSON, ou null si la route n’existe pas (404 comme le serveur).
  // Les routes web peuvent renvoyer une Promise (voir appelWeb).
  function routeApi(method, path, body) {
    var key = method + " " + path;
    if (method === "GET") {
      if (path === "/api/wines") return apiWines();
      if (path === "/api/tastings") return apiTastings();
      if (path === "/api/plan") return apiPlan();
      if (path === "/api/state") return apiState();
      if (path === "/api/version") return apiVersion();
      return null;
    }
    if (method === "POST") {
      if (path === "/api/wines") return apiAddWine(body);
      if (path === "/api/wines/update") return apiUpdateWine(body);
      if (path === "/api/wines/delete") return apiDeleteWine(body);
      if (path === "/api/wines/delta") return apiDelta(body);
      if (path === "/api/wines/fiche") return apiWineFiche(body);
      if (path === "/api/web/search") return appelWeb("search", body);
      if (path === "/api/web/fetch") return appelWeb("fetch", body);
      if (path === "/api/aocs") return apiAddAoc(body);
      if (path === "/api/aocs/delete") return apiDeleteAoc(body);
      if (path === "/api/tastings") return apiAddTasting(body);
      if (path === "/api/tastings/delete") return apiDeleteTasting(body);
      if (path === "/api/tastings/photo") return apiSaveTastingPhoto(body);
      if (path === "/api/tastings/photo/delete") return apiDeleteTastingPhoto(body);
      if (path === "/api/plan/update") return apiUpdatePlan(body);
      if (path === "/api/update/install") return err(MSG_INSTALL);
      if (path === "/api/temp/create") return apiTempCreate(body);
      if (path === "/api/temp/op") return apiTempOp(body);
      if (path === "/api/temp/import") return apiTempImport(body);
      if (path === "/api/temp/finish") return apiTempFinish(body);
      return null;
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Remplacement de window.fetch pour /api/*
  // ---------------------------------------------------------------------------
  var nativeFetch = typeof window.fetch === "function" ? window.fetch.bind(window) : null;

  function parseUrl(raw) {
    var base = "http://localhost/";
    try { if (window.location && window.location.href) base = window.location.href; } catch (e) {}
    try { return new URL(raw, base); } catch (e) { try { return new URL(raw, "http://localhost/"); } catch (e2) { return null; } }
  }

  function describeRequest(input, init) {
    var rawUrl = (input && typeof input === "object" && typeof input.url === "string") ? input.url : String(input);
    var url = parseUrl(rawUrl);
    var info = { isApi: false, method: "GET", apiPath: "" };
    if (!url) return info;
    var idx = url.pathname.indexOf("/api/");
    if (idx === -1) return info;
    // Un éventuel /api/ d’un autre domaine (ex. API externe) n’est pas intercepté.
    if ((url.protocol === "http:" || url.protocol === "https:") && window.location) {
      var loc = window.location;
      if ((loc.protocol === "http:" || loc.protocol === "https:") && loc.origin && url.origin !== loc.origin) return info;
    }
    info.isApi = true;
    info.apiPath = url.pathname.slice(idx);
    info.method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
    return info;
  }

  function readBody(input, init) {
    try {
      if (init && init.body !== undefined && init.body !== null) {
        var b = init.body;
        if (typeof b === "string") return Promise.resolve(b);
        if (typeof URLSearchParams !== "undefined" && b instanceof URLSearchParams) return Promise.resolve(b.toString());
        if (typeof b.text === "function") return b.text().then(function (t) { return String(t); }, function () { return ""; });
        return Promise.resolve(String(b));
      }
      if (input && typeof input === "object" && typeof input.text === "function") {
        return input.text().then(function (t) { return String(t); }, function () { return ""; });
      }
    } catch (e) {}
    return Promise.resolve("");
  }

  function wmFetch(input, init) {
    var rawInit = init;
    var opts = init || {};
    var info = describeRequest(input, opts);
    if (!info.isApi) {
      if (nativeFetch) return nativeFetch(input, rawInit);
      return Promise.reject(new Error("fetch indisponible dans ce navigateur."));
    }
    return readBody(input, opts).then(function (bodyText) {
      // routeApi répond de façon synchrone (stockage local) ou asynchrone (recherche web Capacitor).
      return Promise.resolve(routeApi(info.method, info.apiPath, bodyText)).then(function (result) {
        if (result === null) {
          return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
        }
        return new Response(JSON.stringify(result), { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" } });
      });
    });
  }

  window.fetch = wmFetch;

  // DRAPEAU GLOBAL : le front peut tester window.WM_STATIC pour adapter ses textes
  // (non utilisé par app.js à ce jour ; le shim adapte lui-même l’interface ci-dessous).
  window.WM_STATIC = true;
  window.WMStatic = {
    version: WM_VERSION, dataKey: DATA_KEY, storage: storageMode,
    releasesUrl: RELEASES_URL, webUnavailableMessage: MSG_WEB, installUnavailableMessage: MSG_INSTALL
  };

  // ---------------------------------------------------------------------------
  // Interface : mises à jour manuelles et textes « version mobile »
  // ---------------------------------------------------------------------------
  function escHtml(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (m) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m];
    });
  }
  // Vrai dans l’APK Android récente : le pont natif window.WMUpdate (MainActivity.java) sait télécharger
  // la nouvelle APK et ouvrir l’écran d’installation Android. Dans ce cas on ne masque pas le bouton.
  function apkNatif() {
    return !!(typeof window !== "undefined" && window.WMUpdate && typeof window.WMUpdate.installer === "function");
  }
  function releaseLink() {
    return '<a href="' + RELEASES_URL + '" target="_blank" rel="noopener noreferrer">télécharger la nouvelle version sur GitHub Releases</a>';
  }

  function adaptStaticTexts() {
    if (typeof document === "undefined") return;
    try {
      var about = document.querySelector && document.querySelector(".about-card");
      if (about && !about.getAttribute("data-wm-static")) {
        about.setAttribute("data-wm-static", "1");
        var aboutHint = about.querySelector(".hint");
        if (aboutHint) {
          // On conserve #aboutVersion : app.js continue d’y écrire la version installée.
          aboutHint.innerHTML = 'Wine Manager <b id="aboutVersion">—</b> · version mobile (100 % statique, sans serveur). Vos données restent dans ce navigateur (stockage local) et ne sont jamais envoyées. Utilisez toujours le même navigateur et le même appareil pour les retrouver.';
        }
      }
      var hint = document.querySelector && document.querySelector("#updateCard .hint");
      if (hint) {
        var cleHint = apkNatif() ? "apk" : "1";
        if (hint.getAttribute("data-wm-static") !== cleHint) {
          hint.setAttribute("data-wm-static", cleHint);
          hint.innerHTML = apkNatif()
            ? "Dans l’application Android, « Installer la mise à jour » télécharge la nouvelle APK puis Android propose de l’installer par-dessus. Vos vins, dégustations et photos restent dans l’application."
            : "La version mobile ne s’installe pas toute seule : vérifiez s’il existe une version plus récente sur GitHub, téléchargez-la, puis rechargez la page. Vos vins, dégustations et photos restent dans ce navigateur.";
        }
      }
    } catch (e) {}
  }

  // Dernier message de mise à jour écrit par le shim : sert à reconnaître nos propres mutations.
  var lastStaticStatusHtml = "";

  // Même comparaison que app.js (compareVersions) : « v0.8.0 » > « 0.7.0 ».
  function compareVersions(a, b) {
    var pa = String(a || "0").replace(/^v/i, "").split(/[.\-+]/).map(function (x) { return parseInt(x, 10) || 0; });
    var pb = String(b || "0").replace(/^v/i, "").split(/[.\-+]/).map(function (x) { return parseInt(x, 10) || 0; });
    for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
      var d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }

  function patchUpdateUi() {
    if (typeof document === "undefined" || !document.querySelector) return;
    // APK Android : le bouton « Installer la mise à jour » télécharge et installe la nouvelle APK ;
    // on laisse donc le bouton et les messages de app.js intacts.
    if (apkNatif()) return;
    try {
      var btn = document.querySelector("#updateInstallBtn");
      var status = document.querySelector("#updateStatus");
      var text = status ? String(status.textContent || "") : "";
      var latestEl = document.querySelector("#updateLatest");
      var currentEl = document.querySelector("#updateCurrent");
      var latest = latestEl ? String(latestEl.textContent || "").replace(/\s*\([^)]*\)\s*$/, "").trim() : "";
      var current = currentEl ? String(currentEl.textContent || "").trim() : "";
      // app.js ne détecte une mise à jour que si la release contient « WineManager.exe » ;
      // côté mobile, on se fie aussi à la simple comparaison des versions (le zip mobile suffit).
      var newer = !!(latest && current && compareVersions(latest, current) > 0);
      var available = (btn && !btn.hidden) || /Installer la mise à jour/.test(text) || (newer && /est à jour/.test(text));
      if (btn && !btn.hidden) btn.hidden = true;
      if (!available || !status) return;
      // Le statut porte encore notre message : ne rien refaire (évite toute boucle sur nos mutations).
      if (status.innerHTML === lastStaticStatusHtml) return;
      var msg = "🎉 La version <b>" + escHtml(latest || "la plus récente") + "</b> est disponible" + (current ? " (vous avez la " + escHtml(current) + ")" : "") + ". La mise à jour automatique n’est pas disponible pour la version mobile : " + releaseLink() + ", puis rechargez cette page. Vos données restent dans ce navigateur.";
      lastStaticStatusHtml = msg;
      status.innerHTML = msg;
      status.className = "update-status ok";
    } catch (e) {}
  }

  function watchUpdates() {
    adaptStaticTexts();
    patchUpdateUi();
    if (typeof MutationObserver === "undefined" || typeof document === "undefined") return;
    try {
      var target = document.querySelector && document.querySelector("#updateCard");
      if (!target) return;
      var obs = new MutationObserver(function () {
        // app.js vient d’écrire le bouton ou le statut : on masque le bouton et on remplace le message.
        adaptStaticTexts();
        patchUpdateUi();
      });
      obs.observe(target, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden", "class"] });
    } catch (e) {}
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watchUpdates);
    else watchUpdates();
  }

  // ---------------------------------------------------------------------------
  // Service worker (app-shell hors-ligne de la PWA navigateur) :
  //   - jamais dans l’application native (APK Capacitor) : les fichiers sont déjà embarqués
  //     dans l’APK et un service worker y mettait en cache les réponses de l’API GitHub
  //     (proxy same-origin CapacitorHttp), ce qui figeait la version « dernière publiée » ;
  //   - dans l’APK, on désinscrit les service workers et on supprime les caches wm-mobile-*
  //     laissés par les anciennes versions (nettoyage au premier lancement après mise à jour) ;
  //   - en PWA navigateur : uniquement en http/https, jamais en file://.
  // ---------------------------------------------------------------------------
  try {
    var loc = window.location;
    var nav = window.navigator;
    var plateformeNative = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());
    if (apkNatif() || plateformeNative) {
      if (nav && nav.serviceWorker && typeof nav.serviceWorker.getRegistrations === "function") {
        nav.serviceWorker.getRegistrations().then(function (regs) {
          (regs || []).forEach(function (r) { try { r.unregister(); } catch (e) {} });
        }).catch(function () {});
      }
      if (window.caches && typeof window.caches.keys === "function") {
        window.caches.keys().then(function (keys) {
          (keys || []).forEach(function (k) {
            if (String(k).indexOf("wm-mobile-") === 0) { try { window.caches.delete(k); } catch (e) {} }
          });
        }).catch(function () {});
      }
    } else if (loc && (loc.protocol === "http:" || loc.protocol === "https:") && nav && nav.serviceWorker && typeof nav.serviceWorker.register === "function") {
      nav.serviceWorker.register("sw.js").catch(function (e) {
        if (window.console && console.warn) console.warn("Wine Manager : service worker non enregistré.", e);
      });
    }
  } catch (e) {}
})();
