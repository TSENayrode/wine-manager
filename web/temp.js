// Wine Manager — cave temporaire : stock indépendant, partage par lien ou QR code, fusion et fin de cave.
// Le journal d’opérations (ops) est fusionnable : chaque modification porte un identifiant unique,
// l’import fait l’union des opérations sans écraser celles des autres participants.
(function () {
  "use strict";

  var TEMP_BASE_URL = "https://tsenayrode.github.io/wine-manager/";
  var COLORS = ["Rouge", "Blanc", "Rosé", "Orange", "Pétillant"];
  var MAX_OPS = 2000;
  var ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  var PAYLOAD_RE = /^[zj][A-Za-z0-9_-]+$/;

  var activeId = null;
  var modalMode = "";
  var modalCellarId = null;
  var modalShare = null;
  var importPending = null;
  var busy = false;
  var lastHashHandled = "";
  var bound = false;

  function byId(id) { return document.getElementById(id); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function cellars() {
    if (typeof state === "undefined" || !state) return [];
    if (!Array.isArray(state.temp_cellars)) state.temp_cellars = [];
    return state.temp_cellars;
  }
  function findCellar(id) {
    if (id === null || id === undefined) return null;
    var list = cellars();
    for (var i = 0; i < list.length; i++) if (list[i] && Number(list[i].id) === Number(id)) return list[i];
    return null;
  }
  function ensureActive() {
    var list = cellars();
    if (!list.length) { activeId = null; return null; }
    if (findCellar(activeId)) return activeId;
    activeId = Number(list[0].id);
    return activeId;
  }
  function nowMs() { return Date.now(); }
  function randomPart() {
    try {
      if (typeof crypto !== "undefined" && crypto.getRandomValues) {
        var a = new Uint32Array(2); crypto.getRandomValues(a);
        return a[0].toString(36) + a[1].toString(36);
      }
    } catch (e) {}
    return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  }
  function newOpId(cellar) {
    var prefix = nowMs().toString(36);
    for (var i = 0; i < 20; i++) {
      var id = prefix + "-" + randomPart();
      if (id.length > 64) id = id.slice(0, 64);
      var exists = false;
      if (cellar && Array.isArray(cellar.ops)) {
        for (var j = 0; j < cellar.ops.length; j++) if (cellar.ops[j] && cellar.ops[j].id === id) { exists = true; break; }
      }
      if (!exists) return id;
    }
    return (prefix + "-" + Math.random().toString(36).slice(2, 10)).slice(0, 64);
  }
  function asIntStrict(v) { return typeof v === "number" && isFinite(v) ? Math.trunc(v) : undefined; }
  function clampInt(v, lo, hi, def) {
    var n = typeof v === "number" && isFinite(v) ? Math.trunc(v) : (typeof v === "string" && v.trim() !== "" && isFinite(Number(v)) ? Math.trunc(Number(v)) : def);
    return Math.max(lo, Math.min(hi, n));
  }
  function cleanText(s, max) {
    var t = String(s === null || s === undefined ? "" : s).trim();
    if (t.length > max) t = t.slice(0, max).trim();
    return t;
  }
  function plural(n, one, many) { return n + " " + (n > 1 ? (many || one + "s") : one); }
  function normColor(c) {
    var s = String(c === null || c === undefined ? "" : c).trim();
    for (var i = 0; i < COLORS.length; i++) if (COLORS[i] === s) return s;
    return "Rouge";
  }

  // ---------------------------------------------------------------------------
  // Journal d’opérations : normalisation, tri, calcul du stock (miroir de src/model.rs)
  // ---------------------------------------------------------------------------
  function normalizeOp(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!ID_RE.test(id)) return null;
    var k = typeof raw.k === "string" ? raw.k : "";
    var t = Math.max(0, asIntStrict(raw.t) === undefined ? 0 : asIntStrict(raw.t));
    var op = { id: id, t: t, k: k };
    if (k === "name") {
      var v = cleanText(raw.v, 80);
      if (!v) return null;
      op.v = v;
      return op;
    }
    if (k === "add") {
      var w = typeof raw.w === "string" ? raw.w.trim() : "";
      if (!ID_RE.test(w)) return null;
      var n = cleanText(raw.n, 120);
      if (!n) return null;
      op.w = w; op.n = n;
      var p = cleanText(raw.p, 120); if (p) op.p = p;
      var y = Math.max(0, Math.min(9999, asIntStrict(raw.y) === undefined ? 0 : asIntStrict(raw.y)));
      if (y > 0) op.y = y;
      op.c = normColor(raw.c);
      var r = cleanText(raw.r, 120); if (r) op.r = r;
      var q = asIntStrict(raw.q);
      op.q = Math.max(0, Math.min(9999, q === undefined ? 1 : q));
      return op;
    }
    if (k === "qty") {
      var w2 = typeof raw.w === "string" ? raw.w.trim() : "";
      if (!ID_RE.test(w2)) return null;
      var d = asIntStrict(raw.d);
      if (d === undefined) return null;
      d = Math.max(-9999, Math.min(9999, d));
      if (d === 0) return null;
      op.w = w2; op.d = d;
      return op;
    }
    if (k === "del") {
      var w3 = typeof raw.w === "string" ? raw.w.trim() : "";
      if (!ID_RE.test(w3)) return null;
      op.w = w3;
      return op;
    }
    return null;
  }

  function sortUniqueOps(ops) {
    var list = [];
    for (var i = 0; i < (ops || []).length; i++) if (ops[i]) list.push(ops[i]);
    list.sort(function (a, b) { return (a.t - b.t) || (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)); });
    var seen = {}, out = [];
    for (var j = 0; j < list.length; j++) {
      if (Object.prototype.hasOwnProperty.call(seen, list[j].id)) continue;
      seen[list[j].id] = true;
      out.push(list[j]);
    }
    return out;
  }

  // Contenu d’une cave temporaire : nom (dernière opération « name ») et vins avec leur stock restant.
  function derive(ops) {
    var sorted = sortUniqueOps((ops || []).map(normalizeOp).filter(Boolean));
    var name = "";
    var items = [], byW = {};
    for (var i = 0; i < sorted.length; i++) {
      var op = sorted[i];
      if (op.k === "name") { name = op.v; continue; }
      if (op.k === "add") {
        if (Object.prototype.hasOwnProperty.call(byW, op.w)) continue;
        var it = { w: op.w, n: op.n, p: op.p || "", y: op.y || 0, c: op.c, r: op.r || "", qty: Math.max(0, op.q), deleted: false };
        byW[op.w] = it; items.push(it); continue;
      }
      if (op.k === "qty") {
        if (Object.prototype.hasOwnProperty.call(byW, op.w)) {
          var it2 = byW[op.w];
          if (!it2.deleted) it2.qty = Math.max(0, it2.qty + op.d);
        }
        continue;
      }
      if (op.k === "del") {
        if (Object.prototype.hasOwnProperty.call(byW, op.w)) byW[op.w].deleted = true;
      }
    }
    if (!name) name = "Cave temporaire";
    return { name: name, items: items };
  }
  function visibleItems(ops) {
    return derive(ops).items.filter(function (it) { return !it.deleted && it.qty > 0; });
  }
  function totalBottles(ops) {
    return visibleItems(ops).reduce(function (a, it) { return a + it.qty; }, 0);
  }

  // ---------------------------------------------------------------------------
  // Lien et code de partage : { v: 1, id, ops } → JSON → (deflate-raw si dispo) → base64url
  // ---------------------------------------------------------------------------
  function bytesToB64url(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlToBytes(str) {
    var s = String(str).replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  async function encodeShare(cellar) {
    var ops = sortUniqueOps((cellar.ops || []).map(normalizeOp).filter(Boolean));
    var json = JSON.stringify({ v: 1, id: Number(cellar.id), ops: ops });
    var bytes = new TextEncoder().encode(json);
    if (typeof CompressionStream === "function") {
      try {
        var cs = new CompressionStream("deflate-raw");
        var buf = await new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer();
        return "z" + bytesToB64url(new Uint8Array(buf));
      } catch (e) {}
    }
    return "j" + bytesToB64url(bytes);
  }
  function extractCode(text) {
    var s = String(text === null || text === undefined ? "" : text).trim();
    if (!s) return "";
    var i = s.indexOf("#tc=");
    if (i !== -1) s = s.slice(i + 4);
    else if (s.indexOf("tc=") === 0) s = s.slice(3);
    var amp = s.indexOf("&"); if (amp !== -1) s = s.slice(0, amp);
    return s.trim();
  }
  async function decodeShare(text) {
    var code = extractCode(text);
    if (!PAYLOAD_RE.test(code)) throw new Error("Lien ou code de partage invalide.");
    var kind = code.charAt(0);
    var bytes;
    try { bytes = b64urlToBytes(code.slice(1)); } catch (e) { throw new Error("Lien ou code de partage invalide."); }
    if (kind === "z") {
      if (typeof DecompressionStream !== "function") throw new Error("Ce navigateur ne sait pas décompresser ce lien de partage : ouvrez-le dans un navigateur à jour.");
      try {
        var ds = new DecompressionStream("deflate-raw");
        var buf = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
        bytes = new Uint8Array(buf);
      } catch (e) { throw new Error("Lien ou code de partage invalide ou incomplet."); }
    }
    var json;
    try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch (e) { throw new Error("Lien ou code de partage invalide."); }
    if (!json || typeof json !== "object" || json.v !== 1) throw new Error("Ce lien de partage n’est pas reconnu (version différente ?).");
    var id = asIntStrict(json.id);
    if (id === undefined || id <= 0 || id > 9007199254740991 || !Array.isArray(json.ops)) throw new Error("Lien ou code de partage invalide.");
    if (json.ops.length > MAX_OPS) throw new Error("Ce partage est trop volumineux (" + MAX_OPS + " opérations maximum).");
    var ops = sortUniqueOps(json.ops.map(normalizeOp).filter(Boolean));
    if (!ops.length) throw new Error("Ce partage ne contient aucune donnée.");
    return { id: id, ops: ops };
  }
  // Base du lien : l’adresse courante si l’application est servie ailleurs qu’en local,
  // sinon la version mobile publique (GitHub Pages) pour que le lien s’ouvre sur n’importe quel appareil.
  function shareBase() {
    try {
      var loc = window.location;
      var h = loc.hostname;
      if ((loc.protocol === "http:" || loc.protocol === "https:") && h && h !== "localhost" && h !== "127.0.0.1" && h !== "[::1]" && h !== "::1") {
        var p = loc.pathname || "/";
        if (/\/index\.html$/.test(p)) p = p.slice(0, -"index.html".length);
        return loc.origin + p;
      }
    } catch (e) {}
    return TEMP_BASE_URL;
  }

  // ---------------------------------------------------------------------------
  // Fenêtre modale (création, renommage, ajout, partage, import, fin de cave)
  // ---------------------------------------------------------------------------
  function openModal(mode, cellarId) {
    modalMode = mode;
    modalCellarId = cellarId === undefined ? null : cellarId;
    modalShare = null;
    var md = byId("tempModal"); if (!md) return;
    md.hidden = false;
    try { if (typeof syncBodyScroll === "function") syncBodyScroll(); } catch (e) {}
  }
  function closeModal() {
    var md = byId("tempModal"); if (!md || md.hidden) return;
    md.hidden = true;
    modalMode = ""; modalCellarId = null; modalShare = null; importPending = null;
    try { if (typeof syncBodyScroll === "function") syncBodyScroll(); } catch (e) {}
  }
  function setModal(kicker, title, sub, bodyHtml) {
    var k = byId("tempModalKicker"); if (k) k.textContent = kicker;
    var t = byId("tempModalTitle"); if (t) t.textContent = title;
    var s = byId("tempModalSub"); if (s) s.textContent = sub || "";
    var b = byId("tempModalBody"); if (b) { b.innerHTML = bodyHtml; b.scrollTop = 0; }
  }
  function focusSoon(id) {
    setTimeout(function () { var el = byId(id); if (el) { try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} } } }, 40);
  }

  function openNew() {
    openModal("new", null);
    var tips = ["Vacances été 2027", "Fête de fin d’année", "Week-end entre amis", "Séjour au ski"];
    setModal("🧳 Nouvelle cave temporaire", "Créer une cave temporaire", "Donnez-lui un nom : elle restera indépendante de votre cave principale.",
      '<form id="tempNewForm" class="temp-form" novalidate>'
      + '<label class="field"><span>Nom de la cave temporaire *</span><input id="tempNewName" type="text" maxlength="80" placeholder="Ex. Vacances été 2027" autocomplete="off" required></label>'
      + '<div class="temp-suggest">' + tips.map(function (t) { return '<button type="button" data-temp-act="tip" data-temp-tip="' + esc(t) + '">' + esc(t) + '</button>'; }).join("") + '</div>'
      + '<p class="hint">Vous pourrez la renommer, y ajouter des vins, puis la partager par lien ou QR code pour que plusieurs personnes gèrent les quantités ensemble.</p>'
      + '<div class="temp-form-actions"><button type="button" class="btn btn-ghost" data-temp-close>Annuler</button><button type="submit" class="btn btn-primary" id="tempNewSubmit">Créer la cave temporaire</button></div>'
      + '</form>');
    focusSoon("tempNewName");
  }
  function fillNameSuggestion(name) {
    var inp = byId("tempNewName"); if (!inp) return;
    inp.value = name; try { inp.focus(); } catch (e) {}
  }
  async function submitNew() {
    if (busy) return;
    var name = cleanText((byId("tempNewName") || {}).value, 80);
    if (!name) { toast("Le nom de la cave temporaire est obligatoire.", true); focusSoon("tempNewName"); return; }
    busy = true;
    try {
      var r = await post("/api/temp/create", { name: name });
      if (r && r.cellar && r.cellar.id) activeId = Number(r.cellar.id);
      await loadState();
      if (r && r.cellar && r.cellar.id) activeId = Number(r.cellar.id);
      closeModal();
      if (typeof setTab === "function") setTab("temp");
      toast("Cave temporaire « " + name + " » créée ✓");
    } catch (e) { toast(e.message, true); }
    finally { busy = false; }
  }

  function openRename(cellarId) {
    var cellar = findCellar(cellarId); if (!cellar) return;
    openModal("rename", cellarId);
    var d = derive(cellar.ops || []);
    setModal("✏️ Renommer", "Renommer la cave temporaire", "Le nouveau nom sera repris dans le prochain lien partagé.",
      '<form id="tempRenameForm" class="temp-form" novalidate>'
      + '<label class="field"><span>Nom de la cave temporaire *</span><input id="tempRenameName" type="text" maxlength="80" value="' + esc(d.name) + '" autocomplete="off" required></label>'
      + '<div class="temp-form-actions"><button type="button" class="btn btn-ghost" data-temp-close>Annuler</button><button type="submit" class="btn btn-primary">Enregistrer le nom</button></div>'
      + '</form>');
    focusSoon("tempRenameName");
  }
  async function submitRename() {
    if (busy) return;
    var cellar = findCellar(modalCellarId); if (!cellar) return;
    var name = cleanText((byId("tempRenameName") || {}).value, 80);
    if (!name) { toast("Le nom de la cave temporaire est obligatoire.", true); focusSoon("tempRenameName"); return; }
    var op = normalizeOp({ id: newOpId(cellar), t: nowMs(), k: "name", v: name });
    if (!op) { toast("Nom invalide.", true); return; }
    busy = true;
    try {
      await post("/api/temp/op", { id: Number(cellar.id), op: op });
      await loadState();
      closeModal();
      toast("Cave temporaire renommée ✓");
    } catch (e) { toast(e.message, true); }
    finally { busy = false; }
  }

  function openAdd(cellarId) {
    var cellar = findCellar(cellarId); if (!cellar) return;
    openModal("add", cellarId);
    var d = derive(cellar.ops || []);
    var year = Number((typeof state !== "undefined" && state && state.year) || new Date().getFullYear());
    var colorOpts = COLORS.map(function (c) { return '<option value="' + esc(c) + '"' + (c === "Rouge" ? " selected" : "") + '>' + esc(c) + '</option>'; }).join("");
    setModal("➕ Ajouter un vin", "Ajouter un vin à « " + d.name + " »", "Ce vin n’est ajouté qu’à la cave temporaire : votre cave principale reste inchangée.",
      '<form id="tempAddForm" class="temp-form" novalidate>'
      + '<label class="field"><span>Nom du vin *</span><input id="taName" type="text" maxlength="120" placeholder="Ex. Château Margaux" autocomplete="off" required></label>'
      + '<div class="temp-form-grid">'
      + '<label class="field"><span>Producteur</span><input id="taProducer" type="text" maxlength="120" placeholder="Domaine, maison…" autocomplete="off"></label>'
      + '<label class="field"><span>Millésime</span><input id="taVintage" type="number" min="0" max="9999" step="1" inputmode="numeric" placeholder="' + year + '"></label>'
      + '<label class="field"><span>Couleur</span><select id="taColor">' + colorOpts + '</select></label>'
      + '<label class="field"><span>Région</span><input id="taRegion" type="text" maxlength="120" placeholder="Ex. Bordeaux" autocomplete="off"></label>'
      + '<label class="field"><span>Quantité</span><input id="taQty" type="number" min="1" max="9999" step="1" inputmode="numeric" value="1"></label>'
      + '</div>'
      + '<div class="temp-form-actions"><button type="button" class="btn btn-ghost" data-temp-close>Annuler</button><button type="submit" class="btn btn-primary" id="taSubmit">➕ Ajouter à la cave temporaire</button></div>'
      + '</form>');
    focusSoon("taName");
  }
  async function submitAdd() {
    if (busy) return;
    var cellar = findCellar(modalCellarId); if (!cellar) return;
    var name = cleanText((byId("taName") || {}).value, 120);
    if (!name) { toast("Le nom du vin est obligatoire.", true); focusSoon("taName"); return; }
    var qty = clampInt((byId("taQty") || {}).value, 1, 9999, 1);
    var yEl = byId("taVintage");
    var y = yEl && String(yEl.value || "").trim() !== "" ? clampInt(yEl.value, 0, 9999, 0) : 0;
    var op = normalizeOp({
      id: newOpId(cellar), t: nowMs(), k: "add",
      w: newOpId(cellar), n: name,
      p: cleanText((byId("taProducer") || {}).value, 120), y: y,
      c: (byId("taColor") || {}).value || "Rouge",
      r: cleanText((byId("taRegion") || {}).value, 120), q: qty
    });
    if (!op) { toast("Vin invalide.", true); return; }
    busy = true;
    try {
      await post("/api/temp/op", { id: Number(cellar.id), op: op });
      await loadState();
      closeModal();
      toast("« " + name + " » ajouté à la cave temporaire ✓");
    } catch (e) { toast(e.message, true); }
    finally { busy = false; }
  }

  async function sendOp(cellar, op) {
    if (busy || !op) return;
    busy = true;
    try {
      await post("/api/temp/op", { id: Number(cellar.id), op: op });
      await loadState();
    } catch (e) { toast(e.message, true); }
    finally { busy = false; }
  }
  async function pushQty(cellarId, w, delta) {
    if (!delta) return;
    var cellar = findCellar(cellarId); if (!cellar) return;
    await sendOp(cellar, normalizeOp({ id: newOpId(cellar), t: nowMs(), k: "qty", w: w, d: delta }));
  }
  async function pushDel(cellarId, w) {
    var cellar = findCellar(cellarId); if (!cellar) return;
    await sendOp(cellar, normalizeOp({ id: newOpId(cellar), t: nowMs(), k: "del", w: w }));
  }

  // ---------------------------------------------------------------------------
  // Partage : lien + QR code + copie / partage natif
  // ---------------------------------------------------------------------------
  function copyText(text, okMsg) {
    function fallback() {
      var ok = false;
      try {
        var ta = document.createElement("textarea");
        ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.top = "0"; ta.style.left = "0"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.focus(); ta.select();
        try { ta.setSelectionRange(0, text.length); } catch (e) {}
        try { ok = document.execCommand("copy"); } catch (e) {}
        document.body.removeChild(ta);
      } catch (e) { ok = false; }
      toast(ok ? okMsg : "Copie impossible : sélectionnez le lien puis copiez-le à la main.", !ok);
    }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(text).then(function () { toast(okMsg); }, fallback);
        return;
      }
    } catch (e) {}
    fallback();
  }
  async function nativeShare() {
    if (!modalShare) return;
    try {
      if (navigator.share) { await navigator.share({ title: "Wine Manager — cave temporaire", text: "Cave temporaire à gérer ensemble dans Wine Manager", url: modalShare.link }); return; }
    } catch (e) { if (e && e.name === "AbortError") return; }
    copyText(modalShare.link, "Lien de partage copié ✓");
  }
  async function openShare(cellarId) {
    var cellar = findCellar(cellarId); if (!cellar) return;
    var d = derive(cellar.ops || []);
    openModal("share", cellarId);
    setModal("🔗 Partager", "Partager « " + d.name + " »", "Lien et QR code à envoyer aux personnes qui gèrent la cave avec vous", '<div class="temp-share-loading">Préparation du lien de partage…</div>');
    try {
      var code = await encodeShare(cellar);
      var link = shareBase() + "#tc=" + code;
      var qrHtml = "";
      var qrErr = "";
      try {
        if (!window.WMQR || typeof window.WMQR.svg !== "function") qrErr = "Générateur de QR code indisponible.";
        else qrHtml = '<div class="temp-qr">' + window.WMQR.svg(link, { ecc: "L", label: "QR code de partage de la cave temporaire " + d.name }) + '</div>';
      } catch (e) { qrErr = "Ce lien est trop long pour tenir dans un QR code : copiez-le et envoyez-le tel quel."; }
      modalShare = { link: link, code: code, cellarId: Number(cellar.id) };
      if (modalMode !== "share" || Number(modalCellarId) !== Number(cellar.id)) return;
      setModal("🔗 Partager", "Partager « " + d.name + " »", "Lien et QR code à envoyer aux personnes qui gèrent la cave avec vous",
        '<div class="temp-share">'
        + (qrHtml || '<div class="temp-qr temp-qr-none"><b>QR code indisponible</b><span>' + esc(qrErr) + '</span></div>')
        + '<div class="temp-share-side">'
        + '<label class="field"><span>Lien de partage</span><input type="text" id="tempShareLink" readonly value="' + esc(link) + '"></label>'
        + '<div class="temp-share-btns">'
        + '<button type="button" class="btn btn-primary" data-temp-act="copy" data-temp-copy="link">📋 Copier le lien</button>'
        + '<button type="button" class="btn btn-ghost" data-temp-act="copy" data-temp-copy="code">📋 Copier le code seul</button>'
        + '<button type="button" class="btn btn-ghost" data-temp-act="native-share">📤 Partager…</button>'
        + '</div>'
        + '<p class="hint">Toute personne qui ouvre ce lien dans Wine Manager (ordinateur, mobile ou Android) peut importer la cave, gérer les quantités et vous renvoyer son propre lien à jour. À l’import, les modifications de chacun sont fusionnées.</p>'
        + '<p class="hint">🔒 Le lien contient les noms et quantités de cette cave temporaire : ne le diffusez qu’aux personnes concernées.</p>'
        + '</div></div>');
    } catch (e) {
      if (modalMode !== "share" || Number(modalCellarId) !== Number(cellar.id)) return;
      setModal("🔗 Partager", "Partager « " + d.name + " »", "", '<p class="hint">' + esc(e.message || "Impossible de préparer le lien de partage.") + '</p>');
    }
  }

  // ---------------------------------------------------------------------------
  // Import / fusion d’un lien ou code de partage
  // ---------------------------------------------------------------------------
  function openImport(decoded) {
    importPending = decoded || null;
    openModal("import", null);
    renderImportModal();
  }
  function renderImportModal() {
    var intro = '<p class="hint">Collez le lien de partage reçu (ou seulement son code) puis validez : la cave temporaire est ajoutée à votre liste, et les modifications de chacun sont fusionnées sans écraser les vôtres.</p>';
    if (!importPending) {
      setModal("📥 Importer", "Importer une cave temporaire partagée", "Lien ou code reçu par message, e-mail ou QR code", intro
        + '<form id="tempImportForm" class="temp-form" novalidate>'
        + '<label class="field"><span>Lien ou code de partage</span><textarea id="tempImportText" rows="3" placeholder="https://…/#tc=… ou code z… / j…" autocomplete="off" spellcheck="false"></textarea></label>'
        + '<div class="temp-form-actions"><button type="button" class="btn btn-ghost" data-temp-close>Annuler</button><button type="submit" class="btn btn-primary" id="tempImportGo">Analyser le lien</button></div>'
        + '</form>');
      focusSoon("tempImportText");
      return;
    }
    var d = derive(importPending.ops);
    var items = visibleItems(importPending.ops);
    var bottles = items.reduce(function (a, it) { return a + it.qty; }, 0);
    var local = findCellar(importPending.id);
    var prev = local ? derive(local.ops || []) : null;
    var preview = items.length
      ? '<ul class="temp-import-list">' + items.slice(0, 12).map(function (it) {
          return '<li><span class="temp-dot" style="background:' + colorHex(it.c) + '"></span><span>' + esc(it.n) + (it.y ? ' ' + esc(String(it.y)) : '') + '</span><b>× ' + it.qty + '</b></li>';
        }).join("") + (items.length > 12 ? '<li class="hint">… et ' + (items.length - 12) + ' autre' + (items.length - 12 > 1 ? 's' : '') + '</li>' : '') + '</ul>'
      : '<p class="hint">Cette cave temporaire ne contient aucun vin en stock pour l’instant.</p>';
    setModal("📥 Importer", "Importer « " + d.name + " »", plural(items.length, "vin") + " · " + plural(bottles, "bouteille"),
      '<div class="temp-import-preview">'
      + (prev
        ? '<p class="temp-import-merge">🔀 Cette cave existe déjà chez vous (« ' + esc(prev.name) + ' ») : les nouvelles opérations seront fusionnées avec les vôtres.</p>'
        : '<p class="temp-import-merge">🆕 Cette cave temporaire sera ajoutée à votre liste.</p>')
      + preview
      + '<div class="temp-form-actions"><button type="button" class="btn btn-ghost" data-temp-act="import-other">← Coller un autre lien</button><button type="button" class="btn btn-primary" data-temp-act="import-confirm">' + (prev ? "🔀 Fusionner les modifications" : "📥 Importer la cave") + '</button></div>'
      + '</div>');
  }
  async function submitImportText() {
    if (busy) return;
    var raw = (byId("tempImportText") || {}).value || "";
    if (!extractCode(raw)) { toast("Collez un lien ou un code de partage.", true); focusSoon("tempImportText"); return; }
    busy = true;
    try {
      importPending = await decodeShare(raw);
      busy = false;
      renderImportModal();
    } catch (e) { busy = false; toast(e.message || "Lien ou code de partage invalide.", true); }
  }
  async function confirmImport() {
    if (busy || !importPending) return;
    busy = true;
    try {
      var r = await post("/api/temp/import", { cellar: { id: importPending.id, ops: importPending.ops } });
      activeId = Number(importPending.id);
      importPending = null;
      await loadState();
      if (r && r.cellar && r.cellar.id) activeId = Number(r.cellar.id);
      closeModal();
      if (typeof setTab === "function") setTab("temp");
      var added = r && typeof r.added === "number" ? r.added : 0;
      toast((r && r.merged ? "Modifications fusionnées" : "Cave temporaire importée") + (added ? " (" + plural(added, "nouvelle modification", "nouvelles modifications") + ")" : "") + " ✓");
    } catch (e) { toast(e.message, true); }
    finally { busy = false; }
  }
  async function checkHash() {
    var h = "";
    try { h = String(window.location.hash || ""); } catch (e) { return; }
    if (h.indexOf("tc=") === -1 || h === lastHashHandled) return;
    lastHashHandled = h;
    var code = extractCode(h);
    try { if (window.history && history.replaceState) history.replaceState(history.state || null, "", window.location.pathname + window.location.search); } catch (e) {}
    if (!code) return;
    try {
      var decoded = await decodeShare(code);
      if (typeof setTab === "function") setTab("temp");
      openImport(decoded);
    } catch (e) {
      toast(e.message || "Lien ou code de partage invalide.", true);
    }
  }

  // ---------------------------------------------------------------------------
  // Fin de cave : ajouter tout ou partie du stock restant à la cave principale, ou supprimer
  // ---------------------------------------------------------------------------
  function openFinish(cellarId) {
    var cellar = findCellar(cellarId); if (!cellar) return;
    openModal("finish", cellarId);
    renderFinishModal();
  }
  function renderFinishModal() {
    var cellar = findCellar(modalCellarId); if (!cellar) { closeModal(); return; }
    var d = derive(cellar.ops || []);
    var items = visibleItems(cellar.ops || []);
    var bottles = items.reduce(function (a, it) { return a + it.qty; }, 0);
    var rows = items.map(function (it) {
      var meta = [it.p, it.r, it.c].filter(Boolean).join(" · ");
      return '<div class="temp-finish-row">'
        + '<input type="checkbox" class="temp-finish-check" id="tfc-' + esc(it.w) + '" data-finish-check="' + esc(it.w) + '" checked>'
        + '<label class="temp-finish-name" for="tfc-' + esc(it.w) + '"><b>' + esc(it.n) + (it.y ? ' <span class="temp-vint">' + esc(String(it.y)) + '</span>' : '') + '</b><small>' + esc(meta ? meta + ' · ' + it.qty + ' en stock' : it.qty + ' en stock') + '</small></label>'
        + '<span class="temp-finish-qty"><input type="number" class="temp-finish-num" data-finish-qty="' + esc(it.w) + '" min="1" max="' + it.qty + '" step="1" value="' + it.qty + '" inputmode="numeric" aria-label="Quantité à ajouter pour ' + esc(it.n) + '"><span class="temp-finish-max">/ ' + it.qty + '</span></span>'
        + '</div>';
    }).join("");
    var body = '<div class="temp-finish">'
      + '<p class="hint">Choisissez ce que vous voulez garder : cochez les vins et ajustez les quantités à ajouter à votre <b>cave principale</b>. Les vins non cochés et les bouteilles non ajoutées sont supprimés avec la cave temporaire.</p>'
      + (items.length ? '<div class="temp-finish-list">' + rows + '</div>' : '<p class="hint">Cette cave temporaire ne contient plus aucune bouteille : il ne reste qu’à la supprimer.</p>')
      + (items.length ? '<label class="temp-finish-all"><input type="checkbox" id="tempFinishAll" checked> Tout sélectionner (' + plural(bottles, "bouteille") + ')</label>' : "")
      + '<div class="temp-form-actions temp-finish-actions">'
      + '<button type="button" class="btn btn-ghost" data-temp-close>Annuler</button>'
      + '<button type="button" class="btn btn-danger" data-temp-act="finish-delete">🗑️ Supprimer sans ajouter</button>'
      + (items.length ? '<button type="button" class="btn btn-primary" data-temp-act="finish-add">🏠 Ajouter la sélection à ma cave</button>' : "")
      + '</div></div>';
    setModal("🏁 Terminer", "Terminer « " + d.name + " »", plural(items.length, "vin") + " · " + plural(bottles, "bouteille") + " restante" + (bottles > 1 ? "s" : ""), body);
  }
  function syncFinishRow(chk) {
    if (!chk || !chk.getAttribute) return;
    var w = chk.getAttribute("data-finish-check"); if (!w) return;
    var inp = qsa(".temp-finish-num", byId("tempModalBody")).filter(function (x) { return x.getAttribute("data-finish-qty") === w; })[0];
    if (inp) inp.disabled = !chk.checked;
  }
  function syncFinishAll() {
    var all = byId("tempFinishAll"); if (!all) return;
    var checks = qsa(".temp-finish-check", byId("tempModalBody"));
    var n = 0;
    checks.forEach(function (c) { if (c.checked) n++; });
    all.checked = checks.length > 0 && n === checks.length;
    all.indeterminate = n > 0 && n < checks.length;
  }
  async function finishAdd() {
    if (busy) return;
    var cellar = findCellar(modalCellarId); if (!cellar) return;
    var d = derive(cellar.ops || []);
    var items = visibleItems(cellar.ops || []);
    var selection = [];
    qsa(".temp-finish-check", byId("tempModalBody")).forEach(function (chk) {
      if (!chk.checked) return;
      var w = chk.getAttribute("data-finish-check");
      var it = null;
      for (var i = 0; i < items.length; i++) if (items[i].w === w) { it = items[i]; break; }
      if (!it) return;
      var inp = qsa(".temp-finish-num", byId("tempModalBody")).filter(function (x) { return x.getAttribute("data-finish-qty") === w; })[0];
      var q = inp ? clampInt(inp.value, 1, it.qty, it.qty) : it.qty;
      selection.push({ w: w, qty: Math.max(1, Math.min(it.qty, q)) });
    });
    if (!selection.length) { toast("Cochez au moins un vin à ajouter, ou choisissez « Supprimer sans ajouter ».", true); return; }
    var total = selection.reduce(function (a, s) { return a + s.qty; }, 0);
    var rest = items.reduce(function (a, it) { return a + it.qty; }, 0);
    var msg = total < rest
      ? "Ajouter " + plural(total, "bouteille") + " à votre cave principale et supprimer la cave temporaire « " + d.name + " » avec le reste de son stock ?"
      : "Ajouter " + plural(total, "bouteille") + " à votre cave principale et supprimer la cave temporaire « " + d.name + " » ?";
    if (typeof confirm === "function" && !confirm(msg)) return;
    busy = true;
    try {
      var r = await post("/api/temp/finish", { id: Number(cellar.id), action: "add", items: selection });
      activeId = null;
      await loadState();
      closeModal();
      var added = r && typeof r.added === "number" ? r.added : total;
      toast(plural(added, "bouteille") + " ajoutée" + (added > 1 ? "s" : "") + " à votre cave principale ✓");
    } catch (e) { toast(e.message, true); }
    finally { busy = false; }
  }
  async function finishDelete() {
    if (busy) return;
    var cellar = findCellar(modalCellarId); if (!cellar) return;
    var d = derive(cellar.ops || []);
    var bottles = totalBottles(cellar.ops || []);
    var msg = bottles
      ? "Supprimer définitivement la cave temporaire « " + d.name + " » et ses " + plural(bottles, "bouteille") + " ? Votre cave principale n’est pas modifiée."
      : "Supprimer définitivement la cave temporaire « " + d.name + " » ?";
    if (typeof confirm === "function" && !confirm(msg)) return;
    busy = true;
    try {
      await post("/api/temp/finish", { id: Number(cellar.id), action: "delete" });
      activeId = null;
      await loadState();
      closeModal();
      toast("Cave temporaire supprimée");
    } catch (e) { toast(e.message, true); }
    finally { busy = false; }
  }

  // ---------------------------------------------------------------------------
  // Rendu de l’onglet et des évènements
  // ---------------------------------------------------------------------------
  function updateBadge() {
    var b = byId("tempBadge"); if (!b) return;
    var list = cellars(), n = 0;
    for (var i = 0; i < list.length; i++) n += totalBottles(list[i] && list[i].ops || []);
    b.hidden = n === 0;
    b.textContent = n > 999 ? "999+" : String(n);
  }
  function render() {
    updateBadge();
    var root = byId("tempRoot"); if (!root) return;
    var list = cellars();
    if (!list.length) {
      activeId = null;
      root.innerHTML = '<div class="card empty-card temp-empty"><div class="empty-ico">🧳</div><h3>Aucune cave temporaire</h3><p class="hint">Créez une cave éphémère pour un événement ou des vacances (ex. « Vacances été 2027 »), ajoutez-y des vins, puis partagez-la par lien ou QR code pour gérer les stocks à plusieurs.</p><button type="button" class="btn btn-primary" data-temp-act="new">➕ Nouvelle cave temporaire</button></div>';
      return;
    }
    ensureActive();
    var active = findCellar(activeId) || list[0];
    activeId = Number(active.id);
    var d = derive(active.ops || []);
    var items = visibleItems(active.ops || []);
    var bottles = items.reduce(function (a, it) { return a + it.qty; }, 0);
    var chips = "";
    if (list.length > 1) {
      chips = '<div class="temp-chips" role="tablist" aria-label="Mes caves temporaires">' + list.map(function (c) {
        var cd = derive(c.ops || []);
        return '<button type="button" class="temp-chip' + (Number(c.id) === Number(active.id) ? " active" : "") + '" role="tab" aria-selected="' + (Number(c.id) === Number(active.id) ? "true" : "false") + '" data-temp-act="select" data-temp-id="' + esc(String(c.id)) + '">🧳 ' + esc(cd.name) + ' <small>' + totalBottles(c.ops || []) + '</small></button>';
      }).join("") + '</div>';
    }
    var listHtml = items.length
      ? '<div class="temp-list">' + items.map(function (it) {
          var meta = [it.p, it.r, it.c].filter(Boolean).join(" · ");
          return '<div class="temp-item">'
            + '<span class="temp-dot" style="background:' + colorHex(it.c) + '" title="' + esc(it.c) + '"></span>'
            + '<div class="temp-item-main"><b>' + esc(it.n) + (it.y ? ' <span class="temp-vint">' + esc(String(it.y)) + '</span>' : '') + '</b>'
            + (meta ? '<span class="temp-item-meta">' + esc(meta) + '</span>' : '') + '</div>'
            + '<div class="temp-qty" role="group" aria-label="Quantité pour ' + esc(it.n) + '">'
            + '<button type="button" class="qty-btn" data-temp-act="qty" data-temp-id="' + esc(String(active.id)) + '" data-temp-w="' + esc(it.w) + '" data-temp-d="-1" aria-label="Retirer une bouteille de ' + esc(it.n) + '">−</button>'
            + '<span class="qty-val temp-qty-val">' + it.qty + '</span>'
            + '<button type="button" class="qty-btn plus" data-temp-act="qty" data-temp-id="' + esc(String(active.id)) + '" data-temp-w="' + esc(it.w) + '" data-temp-d="1" aria-label="Ajouter une bouteille de ' + esc(it.n) + '">＋</button>'
            + '</div>'
            + '<button type="button" class="temp-del" data-temp-act="del" data-temp-id="' + esc(String(active.id)) + '" data-temp-w="' + esc(it.w) + '" aria-label="Retirer ' + esc(it.n) + ' de la cave temporaire" title="Retirer ce vin">🗑️</button>'
            + '</div>';
        }).join("") + '</div>'
      : '<div class="card empty-card temp-empty-items"><div class="empty-ico">🍷</div><h3>Cette cave temporaire est vide</h3><p class="hint">Ajoutez un vin, ou importez un lien de partage pour récupérer le stock géré par d’autres personnes.</p><button type="button" class="btn btn-primary" data-temp-act="add" data-temp-id="' + esc(String(active.id)) + '">➕ Ajouter un vin</button></div>';
    root.innerHTML = chips
      + '<div class="card temp-card">'
      + '<div class="temp-head"><div class="temp-head-txt"><h3 class="temp-name">🧳 ' + esc(d.name) + '</h3>'
      + '<p class="temp-meta">' + plural(items.length, "vin") + ' · ' + plural(bottles, "bouteille") + ' · indépendante de votre cave principale</p></div>'
      + '<div class="temp-head-actions"><button type="button" class="btn btn-ghost btn-sm" data-temp-act="rename" data-temp-id="' + esc(String(active.id)) + '" title="Renommer la cave temporaire">✏️ Renommer</button></div></div>'
      + '<div class="temp-actions">'
      + '<button type="button" class="btn btn-primary" data-temp-act="add" data-temp-id="' + esc(String(active.id)) + '">➕ Ajouter un vin</button>'
      + '<button type="button" class="btn btn-gold" data-temp-act="share" data-temp-id="' + esc(String(active.id)) + '">🔗 Partager (lien + QR)</button>'
      + '<button type="button" class="btn btn-ghost" data-temp-act="import">📥 Importer un partage</button>'
      + '<button type="button" class="btn btn-ghost" data-temp-act="finish" data-temp-id="' + esc(String(active.id)) + '">🏁 Terminer la cave</button>'
      + '</div>'
      + listHtml
      + '<p class="hint temp-note">Comment gérer à plusieurs : créez la cave, ajoutez les vins, puis envoyez le lien ou le QR code (« 🔗 Partager »). Chaque personne l’importe dans Wine Manager et gère les quantités ; en important à nouveau le lien d’un autre (ou le sien), les modifications sont fusionnées sans rien écraser. Quand la cave est terminée, choisissez ce qui reste : tout ou partie du stock peut rejoindre votre cave principale, le reste est supprimé.</p>'
      + '</div>';
  }

  function onClick(e) {
    var t = e.target && e.target.closest ? e.target.closest("[data-temp-act], [data-temp-close]") : null;
    if (!t) return;
    if (t.hasAttribute("data-temp-close")) { var md = byId("tempModal"); if (md && !md.hidden) closeModal(); return; }
    var act = t.getAttribute("data-temp-act");
    if (!act) return;
    var idAttr = t.getAttribute("data-temp-id");
    var cid = idAttr !== null ? Number(idAttr) : null;
    if (act === "new") { e.preventDefault(); openNew(); }
    else if (act === "tip") { e.preventDefault(); fillNameSuggestion(t.getAttribute("data-temp-tip") || ""); }
    else if (act === "import") { e.preventDefault(); openImport(null); }
    else if (act === "import-other") { e.preventDefault(); importPending = null; renderImportModal(); }
    else if (act === "import-confirm") { e.preventDefault(); confirmImport(); }
    else if (act === "select") { e.preventDefault(); if (cid !== null) { activeId = cid; render(); } }
    else if (act === "rename") { e.preventDefault(); openRename(cid !== null ? cid : ensureActive()); }
    else if (act === "add") { e.preventDefault(); openAdd(cid !== null ? cid : ensureActive()); }
    else if (act === "share") { e.preventDefault(); openShare(cid !== null ? cid : ensureActive()); }
    else if (act === "finish") { e.preventDefault(); openFinish(cid !== null ? cid : ensureActive()); }
    else if (act === "qty") { e.preventDefault(); pushQty(cid, t.getAttribute("data-temp-w"), Number(t.getAttribute("data-temp-d"))); }
    else if (act === "del") { e.preventDefault(); pushDel(cid, t.getAttribute("data-temp-w")); }
    else if (act === "copy") { e.preventDefault(); if (modalShare) copyText(t.getAttribute("data-temp-copy") === "code" ? modalShare.code : modalShare.link, t.getAttribute("data-temp-copy") === "code" ? "Code de partage copié ✓" : "Lien de partage copié ✓"); }
    else if (act === "native-share") { e.preventDefault(); nativeShare(); }
    else if (act === "finish-delete") { e.preventDefault(); finishDelete(); }
    else if (act === "finish-add") { e.preventDefault(); finishAdd(); }
  }
  function onSubmit(e) {
    if (!e.target) return;
    if (e.target.id === "tempNewForm") { e.preventDefault(); submitNew(); }
    else if (e.target.id === "tempRenameForm") { e.preventDefault(); submitRename(); }
    else if (e.target.id === "tempAddForm") { e.preventDefault(); submitAdd(); }
    else if (e.target.id === "tempImportForm") { e.preventDefault(); submitImportText(); }
  }
  function onChange(e) {
    var t = e.target; if (!t) return;
    if (t.id === "tempFinishAll") {
      qsa(".temp-finish-check", byId("tempModalBody")).forEach(function (c) { c.checked = t.checked; syncFinishRow(c); });
      t.indeterminate = false;
    } else if (t.classList && t.classList.contains("temp-finish-check")) {
      syncFinishRow(t); syncFinishAll();
    } else if (t.classList && t.classList.contains("temp-finish-num")) {
      var max = parseInt(t.getAttribute("max"), 10) || 1;
      t.value = String(clampInt(t.value, 1, max, max));
    }
  }
  function init() {
    if (bound) return;
    bound = true;
    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit);
    document.addEventListener("change", onChange);
    document.addEventListener("keydown", function (ev) {
      if (ev.key !== "Escape") return;
      var md = byId("tempModal");
      if (md && !md.hidden) closeModal();
    });
    try { window.addEventListener("hashchange", function () { checkHash(); }); } catch (e) {}
    render();
  }

  window.Temp = {
    init: init, render: render, closeModal: closeModal, checkHash: checkHash,
    _test: {
      normalizeOp: normalizeOp, derive: derive, visibleItems: visibleItems, totalBottles: totalBottles,
      encodeShare: encodeShare, decodeShare: decodeShare, extractCode: extractCode,
      shareBase: shareBase, newOpId: newOpId, sortUniqueOps: sortUniqueOps, MAX_OPS: MAX_OPS
    }
  };
})();
