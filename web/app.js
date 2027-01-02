// Wine Manager — frontend (HTML/CSS pur, backend Rust tiny_http)
let state = { wines: [], tastings: [], plan: null, year: 2026, today: "", temp_cellars: [] };
let currentTab = "home";
let editingId = null;
// Dégustation : fiche en cours (vin choisi), profil (branches), photo en attente, historique groupé par vin
let activeTastingWineId = null;      // vin de la fiche en cours (null = aucune fiche ouverte)
const tastingProfile = { onctuosite: 5, fraicheur: 5, tanins: 5 };
let pendingTastingPhoto = null;      // photo choisie avant l'enregistrement (data URL)
let historyPhotoTargetId = null;     // fiche existante à laquelle rattacher la photo choisie dans l'historique
const openTastingGroups = new Set();   // groupes de vins dépliés dans l'historique
const openTastingDetails = new Set();  // fiches dont le bloc « Plus de détails » est ouvert
let tastingSearchTerm = "";
let tastingInitDone = false;
let tastingPickerTab = "new";        // onglet de la fenêtre « Nouvelle dégustation » : "new" ou "stock"
let profileDrag = null;              // branche en cours de glissement dans le widget de profil
let profileFocusBranch = null;       // branche à refocaliser après un rendu clavier
// Stock (En stock / Hors stock), « Situer », « Selon mes envies », thèmes et mises à jour
let stockView = "in";                // "in" = vins en stock, "out" = vins épuisés (déjà goûtés)
let stockUnratedOnly = false;        // filtre « Reste à noter » (vins en stock sans dégustation)
let stockUrgentOnly = false;         // filtre « À boire vite » (depuis la tuile de l'accueil)
let locateWineId = null;             // vin à retrouver dans le plan
let locateShelfId = null;            // étagère où il est rangé (pour le surlignage)
let homeShelfId = null;              // étagère sélectionnée dans l’aperçu de la cave (accueil), pour afficher ses vins
let wishStep = 0;                    // étape du questionnaire « Selon mes envies »
let wishAnswers = { color: "Tous", aromas: [], style: "Peu importe", pairing: "" };
let wishResults = null;              // résultat calculé (liste triée + critères)
let wishShowAll = false;             // afficher aussi les vins qui correspondent peu
let pendingUpdate = null;            // dernière version trouvée sur GitHub
let majApkTag = "";                  // version de l’APK en cours de téléchargement/installation (application Android)
let appVersion = "";                 // version du programme renvoyée par /api/version
let appCanUpdate = true;             // /api/version.can_update : mise à jour intégrée possible (PC Windows)
let updateCheckBusy = false;         // une vérification est déjà en cours
const UPDATE_TTL = 60000;            // âge maximal d’une vérification avant d’en relancer une en arrière-plan
const UPDATE_LATEST_URL = "https://github.com/TSENayrode/wine-manager/releases/latest";
let updateInfo = { status: "idle", latest: "", html: "", checkedAt: 0 };
let notesWineId = null;              // vin dont on consulte les notes (fenêtre ouverte depuis le Stock)
let rebuyWineId = null;              // vin en cours de rachat (fenêtre « J'ai racheté une bouteille »)
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
function wineStatus(w) {
  const yr = state.year;
  if (yr < w.apogee_start) return { text: "À garder — apogée dans " + plural(w.apogee_start - yr, "an", "ans"), cls: "wait", urgent: false, ready: false };
  if (yr <= w.drink_until) {
    const left = w.drink_until - yr;
    if (left <= 1) return { text: "À boire maintenant — fin de fenêtre proche", cls: "late", urgent: true, ready: true };
    return { text: "Dans sa fenêtre — encore " + plural(left, "an", "ans"), cls: "ok", urgent: false, ready: true };
  }
  return { text: "Hors fenêtre — à boire en priorité", cls: "late", urgent: true, ready: false };
}
function isUrgent(w){ return wineStatus(w).urgent; }
function colorClass(c){ return {Rouge:"rouge",Blanc:"blanc","Rosé":"rose",Orange:"orange","Pétillant":"petillant"}[c] || "rouge"; }
function colorHex(c){ return {Rouge:"#8a1c34",Blanc:"#e9c46a","Rosé":"#dd7f8a",Orange:"#e08a3c","Pétillant":"#e3c94f"}[c] || "#8a1c34"; }
// ---- Bouteilles par région : silhouettes SVG soignées ----
const SHAPE_NAMES = { alsace:"Flûte alsacienne", bordelaise:"Bordelaise", bourgogne:"Bourgogne", champagne:"Champagne", provence:"Provençale", flute:"Flûte italienne" };
function shapeForWine(w){
  const manual = (w.bottle_shape || "").toLowerCase().trim();
  const shapes = ["alsace","bordelaise","bourgogne","champagne","provence","flute"];
  if (shapes.includes(manual)) return manual;
  const r = ((w.region||"") + " " + (w.name||"")).toLowerCase();
  if (/(alsace|riesling|gewurz|pinot gris|muscat)/.test(r)) return "alsace";
  if (/champagne|crémant|cremant|pétillant|petillant/.test(r) || w.color === "Pétillant") return "champagne";
  if (/(bourgogne|côte de nuits|cote de nuits|beaujolais|pinot noir|mersault|meursault|volnay|pommard|gevrey|chablis)/.test(r)) return "bourgogne";
  if (/(provence|rosé de|bandol|côtes de provence)/.test(r) || w.color === "Rosé") return "provence";
  if (/(italie|piémont|piemont|toscane|venetie|venise|chianti|barolo|sicile|puglia)/.test(r)) return "flute";
  return "bordelaise";
}
let _bottleUid = 0;
function bottleSVG(w, hPx){
  const shape = shapeForWine(w);
  const h = Math.max(24, Math.round(hPx || 96));
  const vbW = 44, vbH = 132;
  const wpx = Math.round(h * vbW / vbH);
  const uid = "bt" + (++_bottleUid);
  const pal = {
    Rouge:       { glass:"#5c1327", dark:"#360a17", light:"#93304a", shine:"#ffffff" },
    Blanc:       { glass:"#c9a24d", dark:"#8d6a28", light:"#f0d68c", shine:"#fffbea" },
    "Rosé":      { glass:"#dc8590", dark:"#a45a66", light:"#f7bfc6", shine:"#ffffff" },
    Orange:      { glass:"#d9822f", dark:"#8f4d17", light:"#f4bd85", shine:"#fff7ea" },
    "Pétillant": { glass:"#d3ad52", dark:"#91712b", light:"#f5de93", shine:"#fffdf0" },
  }[w.color] || { glass:"#5c1327", dark:"#360a17", light:"#93304a", shine:"#ffffff" };
  // Silhouettes dans un viewBox 44 × 132 (axe central x = 22). Chaque forme a son col, ses épaules et son étiquette.
  const shapes = {
    // Flûte alsacienne : très élancée, long col fin, épaules douces, corps étroit et haut
    alsace: {
      body: "M18 20 V46 C18 58 11.6 63 11.6 80 V121 C11.6 126 15 129.2 19.8 129.2 H24.2 C29 129.2 32.4 126 32.4 121 V80 C32.4 63 26 58 26 46 V20 Z",
      neckW: 8, capH: 18, lipW: 9.6,
      label: { x:15.4, y:94, w:13.2, h:24 },
      shine: "M14.7 83 C14.1 95 14.1 109 14.9 120",
    },
    // Bordelaise : épaules hautes et nettes, côtés droits, col moyen
    bordelaise: {
      body: "M17.5 22 V39 C17.5 44 9.6 45.5 9.6 56 V121 C9.6 125.6 12.8 129 17.4 129 H26.6 C31.2 129 34.4 125.6 34.4 121 V56 C34.4 45.5 26.5 44 26.5 39 V22 Z",
      neckW: 9, capH: 20, lipW: 10.6,
      label: { x:12.6, y:76, w:18.8, h:30 },
      shine: "M12.7 60 C12.3 76 12.3 100 12.9 118",
    },
    // Bourgogne : épaules en pente douce, corps large et arrondi
    bourgogne: {
      body: "M17.8 20 V32 C17.8 47 7.6 52 7.6 74 V120 C7.6 125.4 11.4 129 16.8 129 H27.2 C32.6 129 36.4 125.4 36.4 120 V74 C36.4 52 26.2 47 26.2 32 V20 Z",
      neckW: 8.4, capH: 17, lipW: 10,
      label: { x:12.2, y:80, w:19.6, h:28 },
      shine: "M11 76 C10.4 90 10.4 106 11.2 120",
    },
    // Champagne : col large, épaules larges, coffre puissant, longue capsule
    champagne: {
      body: "M16.9 22 V38 C16.9 48 7.4 51 7.4 66 V119 C7.4 125 11.4 129 17.4 129 H26.6 C32.6 129 36.6 125 36.6 119 V66 C36.6 51 27.1 48 27.1 38 V22 Z",
      neckW: 10.2, capH: 22, lipW: 12,
      label: { x:12.4, y:80, w:19.2, h:26 },
      shine: "M10.8 68 C10.2 84 10.2 102 10.8 118",
      extra: '<path d="M16.9 40 C18 43 26 43 27.1 40" fill="none" stroke="rgba(0,0,0,.25)" stroke-width="1"/>',
    },
    // Provençale : silhouette fine, épaules tombantes, corps légèrement fuselé vers le bas
    provence: {
      body: "M17.7 20 V40 C17.7 51 10.4 57 10.4 74 C10.4 92 13.4 108 13.8 121 C14 125.6 16.8 129 20.4 129 H23.6 C27.2 129 30 125.6 30.2 121 C30.6 108 33.6 92 33.6 74 C33.6 57 26.3 51 26.3 40 V20 Z",
      neckW: 8.6, capH: 18, lipW: 10.2,
      label: { x:15, y:88, w:14, h:24 },
      shine: "M13.6 77 C13.2 91 14.6 106 15.6 118",
    },
    // Flûte italienne : proche de l'alsacienne mais col plus court, épaules plus marquées, étiquette plus large
    flute: {
      body: "M17.9 20 V33 C17.9 43 11.4 46 11.4 58 V120 C11.4 125.4 15 129 20.2 129 H23.8 C29 129 32.6 125.4 32.6 120 V58 C32.6 46 26.1 43 26.1 33 V20 Z",
      neckW: 8.2, capH: 15, lipW: 9.8,
      label: { x:14.6, y:82, w:14.8, h:30 },
      shine: "M14.4 61 C13.8 77 13.8 101 14.4 118",
      extra: '<rect x="17.9" y="16.2" width="8.2" height="2.2" fill="#f7efdc" opacity=".85"/>',
    },
  };
  const s = shapes[shape] || shapes.bordelaise;
  const nkX = 22 - s.neckW / 2;
  const lx = s.lipW / 2;
  const L = s.label;
  const emY = L.y + L.h * 0.34, emR = Math.min(2.7, L.w * 0.17);
  const l1y = L.y + L.h * 0.62, l2y = L.y + L.h * 0.77;
  const svg = '<svg class="bottle-svg" width="' + wpx + '" height="' + h + '" viewBox="0 0 44 132" role="img" aria-label="Bouteille — ' + SHAPE_NAMES[shape] + '">'
    + '<defs>'
    + '<linearGradient id="' + uid + 'g" x1="0" y1="0" x2="1" y2="0">'
    +   '<stop offset="0" stop-color="' + pal.dark + '"/><stop offset=".22" stop-color="' + pal.glass + '"/><stop offset=".4" stop-color="' + pal.light + '"/><stop offset=".72" stop-color="' + pal.glass + '"/><stop offset="1" stop-color="' + pal.dark + '"/>'
    + '</linearGradient>'
    + '<linearGradient id="' + uid + 'c" x1="0" y1="0" x2="1" y2="0">'
    +   '<stop offset="0" stop-color="#9a7430"/><stop offset=".35" stop-color="#e6c987"/><stop offset=".6" stop-color="#c8a55c"/><stop offset="1" stop-color="#8a6626"/>'
    + '</linearGradient>'
    + '</defs>'
    + '<path d="' + s.body + '" fill="url(#' + uid + 'g)" stroke="' + pal.dark + '" stroke-opacity=".6" stroke-width="1"/>'
    + (s.extra || "")
    + '<rect x="' + (22 - lx + 0.9) + '" y="4" width="' + (s.lipW - 1.8) + '" height="3.6" rx="1.2" fill="url(#' + uid + 'c)"/>'
    + '<rect x="' + nkX + '" y="6.4" width="' + s.neckW + '" height="' + s.capH + '" rx="1.3" fill="url(#' + uid + 'c)"/>'
    + '<rect x="' + nkX + '" y="' + (6.4 + s.capH - 2.8) + '" width="' + s.neckW + '" height="2.8" fill="rgba(0,0,0,.22)"/>'
    + '<path d="' + s.shine + '" fill="none" stroke="' + pal.shine + '" stroke-opacity=".32" stroke-width="1.7" stroke-linecap="round"/>'
    + '<g>'
    +   '<rect x="' + L.x + '" y="' + L.y + '" width="' + L.w + '" height="' + L.h + '" rx="1.7" fill="#f8f0dd" stroke="#c8a55c" stroke-width=".9"/>'
    +   '<rect x="' + (L.x + 1.2) + '" y="' + (L.y + 1.2) + '" width="' + (L.w - 2.4) + '" height="' + (L.h - 2.4) + '" rx=".9" fill="none" stroke="#dcc9a3" stroke-width=".55"/>'
    +   '<circle cx="22" cy="' + emY.toFixed(2) + '" r="' + emR.toFixed(2) + '" fill="none" stroke="#7a1e32" stroke-width="1.1"/>'
    +   '<path d="M' + (22 - L.w * 0.24).toFixed(2) + ' ' + l1y.toFixed(2) + ' H' + (22 + L.w * 0.24).toFixed(2) + ' M' + (22 - L.w * 0.15).toFixed(2) + ' ' + l2y.toFixed(2) + ' H' + (22 + L.w * 0.15).toFixed(2) + '" fill="none" stroke="#9a8b74" stroke-width="1.15" stroke-linecap="round"/>'
    + '</g>'
    + '</svg>';
  return svg;
}
function esc(s){ return String(s ?? "").replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
// Barème Bourse du Vin : Œil /3, Nez /7, Bouche /10 — la note globale est la somme, sur 20
function overall(t){ return Math.min(20, Math.max(0, Number(t.visual||0) + Number(t.nose||0) + Number(t.palate||0))); }
function stars(score){ const n = Math.round(score/4); return "★".repeat(Math.min(5,n)) + "☆".repeat(5-Math.min(5,n)); }
// Note sur 20 (pas de 0,25 sur l'Œil) : 15,5 s'affiche « 15.5 », 15,75 « 15.75 » — jamais arrondie faussement
function fmtScore(x){ const v = Math.round(Number(x || 0) * 100) / 100; return Math.abs(v * 2 - Math.round(v * 2)) < 1e-9 ? v.toFixed(1) : v.toFixed(2); }
function norm(s){ return String(s ?? "").toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae").normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
// Dégustations d'un vin (par identifiant) : toutes, la meilleure note, la plus récente
function wineTastings(w){ const id = Number(w && w.id); return id ? state.tastings.filter(t => Number(t.wine_id) === id) : []; }
function wineBestTasting(w){ const ts = wineTastings(w); if (!ts.length) return null; return ts.reduce((a, b) => overall(b) > overall(a) ? b : a); }
function wineLastTasting(w){
  const ts = wineTastings(w).slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || (Number(b.id) - Number(a.id)));
  return ts[0] || null;
}
function unratedInStock(){ return state.wines.filter(w => w.quantity > 0 && wineTastings(w).length === 0); }
function bottleCount(n){ return n + " bouteille" + (n > 1 ? "s" : ""); }
function plural(n, one, many){ return n + " " + (n > 1 ? (many || one + "s") : one); }
function toast(msg, isErr){
  const el = $("#toast");
  el.textContent = (isErr ? "⚠️ " : "✓ ") + msg;
  el.className = "toast" + (isErr ? " err" : "");
  el.hidden = false;
  clearTimeout(el._t);
  el._t = setTimeout(()=>{ el.hidden = true; }, 3200);
}
async function api(path, opts){
  const res = await fetch(path, Object.assign({ headers: {"Content-Type":"application/json"} }, opts||{}));
  if (!res.ok) throw new Error("Erreur serveur " + res.status);
  return res.json();
}
async function post(path, data){
  const r = await api(path, { method:"POST", body: JSON.stringify(data) });
  if (r && r.ok === false) throw new Error(r.error || "Erreur");
  return r;
}
async function loadState(){
  try { state = await api("/api/state"); } catch(e){ toast("Serveur indisponible — vérifiez que WineManager est lancé", true); return; }
  if (window.Geo){ try{ Geo.refresh(state.custom_aocs || []); }catch(e){} }
  renderAll();
}
function setTab(tab){
  const prev = currentTab;
  currentTab = tab;
  if (tab !== "plan" && locateWineId !== null) clearLocate(false);
  $$(".tab").forEach(t => t.classList.toggle("active", t.id === "tab-" + tab));
  $$(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  $$(".mnav-btn[data-tab]").forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle("active", on); if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  const titles = {
    home: ["Ma cave", "Ce qui est prêt à boire, ce qui reste à noter, ce qu’il faut ouvrir en priorité"],
    stock: ["Stock & rappels", "Vos vins en stock, et ceux qui sont épuisés (déjà goûtés)"],
    tasting: ["Dégustation", "Œil, nez, bouche sur 20 — fiches rangées par vin"],
    plan: ["Plan de cave", "Retrouvez chaque vin dans votre casier"],
    temp: ["Cave temporaire", "Créez une cave éphémère, partagez-la par lien ou QR code et gérez-la à plusieurs"],
    add: [editingId ? "Modifier un vin" : "Ajouter un vin", "Fiche complète + estimation de garde"],
    settings: ["Paramètres", "Thème visuel et mises à jour de l’application"],
  };
  const pair = titles[tab] || titles.home;
  if (tab === "settings" && prev !== "settings"){ renderSettings(); if (!updateInfo.checkedAt || Date.now() - updateInfo.checkedAt > UPDATE_TTL) checkForUpdates(false, true); }
  $("#pageTitle").textContent = pair[0];
  $("#pageSub").textContent = pair[1];
  setSidebarOpen(false);
  try{ if (history.replaceState) history.replaceState(history.state || null, "", "#" + tab); }catch(e){}
  window.scrollTo({top:0, behavior:"smooth"});
}
// Ouvre ou ferme le menu latéral (tiroir sur mobile) et son voile
function setSidebarOpen(open){
  const sb = $("#sidebar"); if (sb) sb.classList.toggle("open", !!open);
  const sc = $("#sideScrim"); if (sc) sc.hidden = !open;
}
// Ouvre la carte du monde en exploration libre, sans passer par un vin (entrées « Carte du monde » / « Carte »)
function openWorldMap(){
  setSidebarOpen(false);
  if (window.Geo && Geo.openOrigin) Geo.openOrigin({}, {});
}
function renderAll(){
  renderSidebarStats(); renderHome(); renderStock(); renderTastingSheet(); renderTastingHistory(); renderPlan(); updateOverall(); renderSettings();
  if (window.Temp && Temp.render) Temp.render();
}
function renderSidebarStats(){
  const bottles = state.wines.reduce((a,w)=>a+w.quantity,0);
  const value = state.wines.reduce((a,w)=>a+w.quantity*w.price,0);
  const urg = state.wines.filter(isUrgent).length;
  $("#statBottles").textContent = bottles;
  $("#statValue").textContent = Math.round(value) + " €";
  $("#statUrgent").textContent = urg;
  const badge = $("#stockBadge"); badge.hidden = urg === 0; badge.textContent = urg;
  const mBadge = $("#mnavStockBadge"); if (mBadge){ mBadge.hidden = urg === 0; mBadge.textContent = urg; }
}
function heroGreeting(){
  const h = new Date().getHours();
  if (h < 6) return "Bonne nuit";
  if (h < 12) return "Bonjour";
  if (h < 18) return "Bon après-midi";
  return "Bonsoir";
}
// Ligne compacte d'un vin sur l'accueil (prêt à boire ou reste à noter)
function homeWineRow(w, kind){
  const st = wineStatus(w);
  const left = w.drink_until - state.year;
  const extra = kind === "ready"
    ? '<span class="hwr-meta">' + (st.cls === "late" ? "fin de fenêtre proche" : "encore " + plural(left, "an", "ans")) + ' · fenêtre ' + w.apogee_start + ' → ' + w.drink_until + '</span>'
    : '<span class="hwr-meta">' + esc([w.region, w.color, bottleCount(w.quantity)].filter(Boolean).join(" · ")) + '</span>';
  return '<div class="home-wine' + (st.urgent ? " urgent" : "") + '">'
    + '<span class="hwr-dot ' + colorClass(w.color) + '">' + esc((w.name || "?").trim().charAt(0).toUpperCase()) + '</span>'
    + '<span class="hwr-main"><b>' + esc(w.name) + ' <span class="hwr-vint">' + esc(String(w.vintage || "")) + '</span></b>' + extra + '</span>'
    + '<span class="hwr-actions">'
    +   (kind === "ready" ? '<button type="button" class="btn btn-ghost btn-sm hwr-loc" data-situate="' + w.id + '" title="Situer dans le plan" aria-label="Situer dans le plan">📍</button>' : "")
    +   '<button type="button" class="btn btn-primary btn-sm" data-taste="' + w.id + '">' + (kind === "ready" ? "👃 Noter" : "Noter →") + '</button>'
    + '</span></div>';
}
function renderHome(){
  const wines = state.wines || [];
  const urgents = wines.filter(isUrgent);
  const ready = wines.filter(w => w.quantity > 0 && wineStatus(w).ready && !isUrgent(w));
  const waiting = wines.filter(w => w.quantity > 0 && state.year < w.apogee_start);
  const inStock = wines.filter(w => w.quantity > 0);
  const outStock = wines.filter(w => w.quantity <= 0);
  const unrated = unratedInStock();
  const bottles = wines.reduce((a,w)=>a+w.quantity,0);
  const value = wines.reduce((a,w)=>a+w.quantity*w.price,0);

  // --- Hero : phrase de résumé construite à partir des données ---
  $("#heroTitle").textContent = heroGreeting() + " 🍷";
  let summary;
  if (!wines.length) summary = "Votre cave est vide pour l’instant : ajoutez votre premier vin, puis notez-le après dégustation.";
  else {
    const parts = [bottleCount(bottles) + " en cave pour " + Math.round(value) + " €"];
    if (urgents.length) parts.push(plural(urgents.length, "vin") + " à ouvrir en priorité");
    else if (ready.length) parts.push(plural(ready.length, "prêt", "prêts") + " à boire");
    if (unrated.length) parts.push(plural(unrated.length, "vin") + " à noter");
    summary = parts.join(" • ") + ".";
  }
  $("#heroSummary").textContent = summary;
  const chips = [];
  if (urgents.length) chips.push('<button type="button" class="hero-chip hero-chip-alert" data-go-stock="in" data-go-urgent="1">🚨 ' + urgents.length + ' à boire vite</button>');
  else chips.push('<span class="hero-chip hero-chip-ok">✅ aucune urgence</span>');
  chips.push('<span class="hero-chip">✅ ' + plural(ready.length, "prêt", "prêts") + ' à boire</span>');
  chips.push('<button type="button" class="hero-chip" data-go-stock="in" data-go-unrated="1">📝 ' + plural(unrated.length, "vin") + ' à noter</button>');
  chips.push('<button type="button" class="hero-chip" data-go-stock="out">🗄️ ' + outStock.length + ' hors stock</button>');
  $("#heroChips").innerHTML = chips.join("");

  // --- Tuiles rapides : 4 raccourcis parlants ---
  const tiles = [
    { ico: "🚨", val: urgents.length, lbl: "à boire vite", sub: urgents.length ? "hors fenêtre ou fin proche" : "rien d’urgent", cls: urgents.length ? "tile-alert" : "tile-ok", go: ' data-go-stock="in" data-go-urgent="1"' },
    { ico: "✅", val: ready.length, lbl: "prêts à boire", sub: "dans leur fenêtre idéale", cls: "tile-ok", go: ' data-go-stock="in"' },
    { ico: "📝", val: unrated.length, lbl: "à noter", sub: unrated.length ? "en stock, jamais goûtés" : "tout est noté !", cls: "tile-note", go: ' data-go-stock="in" data-go-unrated="1"' },
    { ico: "🗄️", val: outStock.length, lbl: "hors stock", sub: "déjà goûtés, à racheter ?", cls: "tile-out", go: ' data-go-stock="out"' },
  ];
  $("#quickTiles").innerHTML = tiles.map(t => '<button type="button" class="quick-tile ' + t.cls + '"' + t.go + '><span class="qt-ico">' + t.ico + '</span><span class="qt-main"><span class="qt-val">' + t.val + '</span><span class="qt-lbl">' + t.lbl + '</span><span class="qt-sub">' + t.sub + '</span></span><span class="qt-arrow" aria-hidden="true">→</span></button>').join("");

  // --- Urgences (même carte d'alerte qu'avant, en plus compact) ---
  if (urgents.length){
    $("#urgentBox").innerHTML = '<div class="alert-card"><h3>🚨 À boire en priorité</h3><p class="hint">Ces vins sortent de leur fenêtre idéale — ouvrez-les avant qu’ils ne soient trop tard.</p>' +
      urgents.map(w=>'<div class="urgent-row"><div class="alert-bottle">'+bottleSVG(w,68)+'<span class="vintage">'+w.vintage+'</span></div><div class="urgent-main"><b>'+esc(w.name)+' '+w.vintage+'</b><div class="muted">📍 '+esc(w.location||"—")+' • '+plural(w.quantity, "bouteille")+' • fenêtre '+w.apogee_start+' → '+w.drink_until+'</div></div><button class="btn btn-primary btn-sm" data-situate="'+w.id+'">📍 Situer</button><button class="btn btn-primary btn-sm" data-taste="'+w.id+'">👃 Noter</button></div>').join("") + '</div>';
  } else {
    $("#urgentBox").innerHTML = '<div class="card ok-card"><span class="ok-ico">✅</span><div><b>Aucune urgence</b><div class="hint">Tous vos vins sont encore dans les temps.</div></div></div>';
  }

  // --- Carte « Votre cave en un coup d’œil » : barres empilées + légende + mini-plan ---
  const colorOrder = ["Rouge", "Blanc", "Rosé", "Orange", "Pétillant"];
  const colorTotals = colorOrder.map(c => ({ label: c, n: inStock.filter(w => w.color === c).reduce((a,w)=>a+w.quantity,0), cls: "ov-" + colorClass(c) })).filter(x => x.n > 0);
  const totalIn = colorTotals.reduce((a,x)=>a+x.n,0);
  if (totalIn){
    $("#ovColorBar").innerHTML = colorTotals.map(x => '<span class="ov-seg ' + x.cls + '" style="flex:' + x.n + '" title="' + esc(x.label) + ' : ' + plural(x.n, "bouteille") + '"></span>').join("");
    $("#ovColorLegend").innerHTML = colorTotals.map(x => '<span class="ov-leg"><i class="ov-dot ' + x.cls + '"></i>' + esc(x.label) + ' <b>' + x.n + '</b> <em>' + Math.round(x.n * 100 / totalIn) + ' %</em></span>').join("");
  } else {
    $("#ovColorBar").innerHTML = '<span class="ov-seg ov-empty" style="flex:1"></span>';
    $("#ovColorLegend").innerHTML = '<span class="hint">Aucune bouteille en stock pour le moment.</span>';
  }
  const winOrder = [
    { label: "À boire vite", cls: "ov-late", n: urgents.reduce((a,w)=>a+w.quantity,0) },
    { label: "Dans la fenêtre", cls: "ov-ok", n: wines.filter(w => w.quantity > 0 && wineStatus(w).cls === "ok").reduce((a,w)=>a+w.quantity,0) },
    { label: "À garder", cls: "ov-wait", n: waiting.reduce((a,w)=>a+w.quantity,0) },
  ];
  const totalWin = winOrder.reduce((a,x)=>a+x.n,0);
  if (totalWin){
    $("#ovWindowBar").innerHTML = winOrder.filter(x => x.n > 0).map(x => '<span class="ov-seg ' + x.cls + '" style="flex:' + x.n + '" title="' + x.label + ' : ' + plural(x.n, "bouteille") + '"></span>').join("");
    $("#ovWindowLegend").innerHTML = winOrder.map(x => '<span class="ov-leg"><i class="ov-dot ' + x.cls + '"></i>' + x.label + ' <b>' + x.n + '</b></span>').join("");
  } else {
    $("#ovWindowBar").innerHTML = '<span class="ov-seg ov-empty" style="flex:1"></span>';
    $("#ovWindowLegend").innerHTML = '<span class="hint">Rien à surveiller pour l’instant.</span>';
  }
  renderPlanLegendHomeMini();
  const placedCount = (state.plan ? (state.plan.shelves || []) : []).reduce((a, sh) => a + (sh.slot_wine_ids || []).filter(id => wines.some(w => w.id === id)).length, 0);
  const hint = $("#ovPlanHint");
  if (hint) hint.innerHTML = wines.length
    ? (placedCount ? '📍 <b>' + plural(placedCount, "bouteille") + ' rangée' + (placedCount > 1 ? 's' : '') + '</b> dans le plan sur ' + inStock.length + ' en stock — cliquez une étagère pour afficher ses vins, une pastille pour voir les données du vin.' : 'Aucun vin rangé dans le plan pour l’instant — utilisez « Configurer le plan » pour dessiner votre cave.')
    : 'Ajoutez un vin pour voir votre cave ici.';

  // --- Prêts à boire / Reste à noter ---
  const readyList = ready.slice().sort((a,b)=> (a.drink_until - b.drink_until) || String(a.name).localeCompare(String(b.name), "fr")).slice(0, 4);
  const rc = $("#homeReadyCount"); if (rc) rc.textContent = ready.length ? ready.length + " vin" + (ready.length > 1 ? "s" : "") : "";
  const rl = $("#homeReadyList");
  if (rl) rl.innerHTML = readyList.length
    ? readyList.map(w => homeWineRow(w, "ready")).join("") + (ready.length > 4 ? '<button type="button" class="btn btn-ghost btn-sm home-more" data-go-stock="in">Voir les ' + ready.length + ' vins prêts →</button>' : "")
    : '<div class="home-empty"><span class="home-empty-ico">🥂</span><b>Aucun vin prêt à boire pour l’instant.</b><span class="hint">Les vins en garde s’ouvriront plus tard ; revenez quand leur fenêtre commencera.</span></div>';
  const uc = $("#homeUnratedCount"); if (uc) uc.textContent = unrated.length ? unrated.length + " vin" + (unrated.length > 1 ? "s" : "") : "";
  const ul = $("#homeUnratedList");
  if (ul) ul.innerHTML = unrated.length
    ? unrated.slice(0, 5).map(w => homeWineRow(w, "unrated")).join("")
    : '<div class="home-empty"><span class="home-empty-ico">🎉</span><b>Tous vos vins en stock sont notés.</b><span class="hint">Quand vous ajoutez un vin, il apparaît ici jusqu’à sa première dégustation.</span></div>';
  const more = $("#homeUnratedAll"); if (more) more.hidden = unrated.length <= 5;

  // --- Dernières dégustations ---
  const last = state.tastings.slice().sort((a,b)=> String(b.date || "").localeCompare(String(a.date || "")) || (Number(b.id) - Number(a.id))).slice(0, 4);
  $("#homeTastings").innerHTML = last.length ? last.map(t=>'<div class="tasting-item"><div class="tasting-score" title="Note globale sur 20">'+fmtScore(overall(t))+'<small>/20</small></div>'+(t.photo?'<img class="tasting-mini" src="'+photoUrl(t.photo)+'" alt="Photo de '+esc(t.wine_name)+'" loading="lazy">':"")+'<div class="tasting-meta"><b>'+esc(t.wine_name)+'</b> — le '+esc(t.date)+'<br><span class="muted">👁️ Œil '+fmtScore(t.visual)+'/3 • 👃 Nez '+fmtScore(t.nose)+'/7 • 👅 Bouche '+fmtScore(t.palate)+'/10</span>'+(t.comment?'<br><i>'+esc(t.comment)+'</i>':"")+'</div></div>').join("") : '<p class="hint">Aucune dégustation pour le moment. Touchez « Nouvelle dégustation » dans l’onglet Déguster pour noter œil, nez et bouche sur 20.</p>';
}
function bottleHTML(w){ return bottleSVG(w, 110); }
function goStock(opts){
  opts = opts || {};
  if (opts.view) stockView = opts.view;
  if (opts.unrated !== undefined) stockUnratedOnly = !!opts.unrated;
  if (opts.urgent !== undefined) stockUrgentOnly = !!opts.urgent;
  if (opts.resetFilters){
    const si = $("#searchInput"); if (si) si.value = "";
    const cf = $("#colorFilter"); if (cf) cf.value = "Tous";
    const su = $("#sortUrgent"); if (su) su.checked = true;
  }
  setTab("stock");
  renderStock();
}
// Prix lisible : 24 € ou 24,50 €
function fmtPrice(p){ const r = Math.round(Math.max(0, Number(p || 0)) * 100) / 100; return (Number.isInteger(r) ? r.toFixed(0) : r.toFixed(2).replace(".", ",")) + " €"; }
// Date AAAA-MM-JJ → JJ/MM/AAAA (sinon texte tel quel)
function fmtDateFR(d){ const s = String(d || ""); const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? m[3] + "/" + m[2] + "/" + m[1] : s; }
// Ligne « Dernier achat » d'un vin hors stock : prix · lieu · date (ou invitation à compléter)
function lastBuyHTML(w){
  const hasPrice = Number(w.price) > 0, hasWhere = !!w.bought_where, hasDate = !!w.bought_date;
  if (!hasPrice && !hasWhere && !hasDate) return '<div class="last-buy last-buy-empty">🛒 Dernier achat non renseigné — <button type="button" class="link-btn" data-edit="' + w.id + '">Modifier</button></div>';
  const parts = [];
  parts.push(hasPrice ? "<b>" + fmtPrice(w.price) + "</b>" : '<span class="muted">prix non renseigné</span>');
  parts.push(hasWhere ? esc(w.bought_where) : '<span class="muted">lieu non renseigné</span>');
  if (hasDate) parts.push("le " + esc(fmtDateFR(w.bought_date)));
  const incomplete = !hasPrice || !hasWhere;
  return '<div class="last-buy"><span class="last-buy-label">🛒 Dernier achat :</span> ' + parts.join(' <span class="lb-sep">·</span> ') + (incomplete ? ' <button type="button" class="link-btn" data-edit="' + w.id + '">Compléter</button>' : "") + '</div>';
}
function renderStock(){
  const q = norm(($("#searchInput") && $("#searchInput").value) || "");
  const cf = ($("#colorFilter") && $("#colorFilter").value) || "Tous";
  const urgentFirst = !$("#sortUrgent") || $("#sortUrgent").checked;
  const inStock = state.wines.filter(w => w.quantity > 0);
  const outStock = state.wines.filter(w => w.quantity <= 0);
  const unrated = unratedInStock();
  // Onglets « En stock » / « Hors stock »
  $$("#stockTabs .stock-tab").forEach(b => { const on = b.dataset.stockView === stockView; b.classList.toggle("active", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
  const ic = $("#stockInCount"); if (ic) ic.textContent = inStock.length ? "(" + inStock.length + ")" : "";
  const oc = $("#stockOutCount"); if (oc) oc.textContent = outStock.length ? "(" + outStock.length + ")" : "";
  const chip = $("#stockUnratedChip");
  if (chip){
    const on = stockView === "in" && stockUnratedOnly;
    chip.classList.toggle("active", on);
    chip.setAttribute("aria-pressed", on ? "true" : "false");
    chip.hidden = stockView !== "in";
    const uc = $("#stockUnratedCount"); if (uc) uc.textContent = unrated.length ? "(" + unrated.length + ")" : "";
  }
  const suWrap = $("#sortUrgentWrap"); if (suWrap) suWrap.hidden = stockView !== "in";
  let base = stockView === "in" ? inStock : outStock;
  let list = base.filter(w => (cf === "Tous" || w.color === cf) && (!q || norm([w.name, w.region, w.aoc, w.country, w.producer, w.grape, String(w.vintage || "")].join(" ")).includes(q)));
  if (stockView === "in" && stockUnratedOnly) list = list.filter(w => wineTastings(w).length === 0);
  if (stockView === "in" && stockUrgentOnly) list = list.filter(isUrgent);
  const lastDate = w => { const t = wineLastTasting(w); return t ? String(t.date || "") : ""; };
  if (stockView === "in"){
    if (urgentFirst) list.sort((a,b)=> ((isUrgent(b)?1:0)-(isUrgent(a)?1:0)) || (a.drink_until-b.drink_until));
    else list.sort((a,b)=> String(a.name).localeCompare(String(b.name), "fr"));
  } else {
    list.sort((a,b)=> String(lastDate(b)).localeCompare(String(lastDate(a))) || String(a.name).localeCompare(String(b.name), "fr"));
  }
  const hint = $("#stockHint");
  if (hint){
    if (stockView === "out") hint.textContent = "Vins dont le stock est épuisé : ceux que vous avez déjà goûtés. Remettez une bouteille avec ＋ pour les retrouver en stock.";
    else if (stockUrgentOnly) hint.textContent = "Filtre actif : uniquement les vins à boire vite (hors fenêtre ou fin de fenêtre proche). Cliquez « En stock » pour revoir toute la cave.";
    else if (stockUnratedOnly) hint.textContent = "Vins en stock qui n’ont encore jamais été notés : cliquez « Noter » pour ouvrir leur fiche de dégustation.";
    else hint.textContent = "Tri par urgence : hors fenêtre en premier, puis fin de fenêtre proche, puis garde. « Situer » retrouve la bouteille dans le plan.";
  }
  const ft = $("#stockFilterToggle");
  if (ft){
    const nf = (cf !== "Tous" ? 1 : 0) + (stockView === "in" && !urgentFirst ? 1 : 0) + (stockView === "in" && stockUnratedOnly ? 1 : 0);
    ft.textContent = "🎛 Filtres" + (nf ? " (" + nf + ")" : "");
    ft.classList.toggle("active", nf > 0);
    const tb = $("#stockToolbar");
    ft.setAttribute("aria-expanded", tb && tb.classList.contains("open") ? "true" : "false");
  }
  const count = $("#stockCount"); if (count) count.textContent = list.length + " vin" + (list.length > 1 ? "s" : "");
  if (!list.length){
    let title = "Votre cave est vide ici", text = "Aucun vin ne correspond. Essayez un autre filtre ou ajoutez un vin.";
    if (stockView === "out"){ title = "Aucun vin hors stock"; text = "Tous les vins que vous possédez sont encore en cave. Un vin passe ici quand sa quantité tombe à 0."; }
    else if (stockUrgentOnly){ title = "Aucune urgence 🎉"; text = "Aucun vin ne sort de sa fenêtre de garde en ce moment."; }
    else if (stockUnratedOnly){ title = "Tout est noté 🎉"; text = "Tous les vins en stock ont déjà une fiche de dégustation."; }
    else if (inStock.length && (q || cf !== "Tous")){ title = "Aucun résultat"; text = "Aucun vin en stock ne correspond à cette recherche ou à ce filtre."; }
    $("#stockList").innerHTML = '<div class="card empty-card"><div class="empty-ico">' + (stockView === "out" ? "🗄️" : "🍷") + '</div><h3>' + title + '</h3><p class="hint">' + text + '</p>'
      + (stockView === "in" && !inStock.length ? '<button class="btn btn-primary" data-goto="add">＋ Ajouter un vin</button>' : '')
      + (stockView === "out" && outStock.length === 0 && inStock.length ? '<button class="btn btn-ghost" data-go-stock="in">← Revenir aux vins en stock</button>' : "")
      + '</div>';
    bindStockActions(); return;
  }
  $("#stockList").innerHTML = list.map(w=>{
    const st = wineStatus(w);
    const ts = wineTastings(w);
    const best = wineBestTasting(w);
    const lastT = wineLastTasting(w);
    const head = '<div class="wine-title"><h3>'+esc(w.name)+' '+w.vintage+'</h3><span class="badge '+colorClass(w.color)+'">'+esc(w.color)+'</span>'
      + (stockView === "in" && st.urgent ? '<span class="badge red">⚠ À boire vite</span>' : "")
      + (stockView === "in" && !ts.length ? '<span class="badge badge-note">📝 À noter</span>' : "")
      + (stockView === "out" ? '<span class="badge badge-out">Hors stock</span>' : "")
      + '</div>';
    const sub = '<div class="wine-sub">'+esc([w.producer, [w.region, w.aoc].filter(Boolean).join(" › "), w.grape].filter(Boolean).join(" • "))+'</div>';
    const status = '<div class="wine-status '+st.cls+'">'+st.text+'</div>';
    const meta = '<div class="wine-meta">Fenêtre idéale : '+w.apogee_start+' → '+w.drink_until
      + (stockView === "in" ? ' • 📍 '+esc(w.location||"—") : '')
      + (best ? ' • ⭐ Meilleure note : <b>'+fmtScore(overall(best))+'/20</b> ('+plural(ts.length, "dégustation")+')' : ' • <i>jamais noté</i>')
      + (lastT ? ' • dernière le '+esc(lastT.date||"—") : '')
      + (w.notes?' • <i>'+esc(w.notes)+'</i>':"")+'</div>';
    const notesBtn = ts.length ? '<button class="btn btn-notes" data-notes="'+w.id+'" title="Voir le résumé des dégustations de ce vin">📖 Notes ('+ts.length+')</button>' : "";
    const curveBtn = '<button type="button" class="btn btn-curve" data-sheet="'+w.id+'" title="Voir la courbe de garde et ajuster l’estimation"><span aria-hidden="true">📈</span> Courbe de garde</button>';
    let body;
    if (stockView === "in"){
      body = '<div class="stock-row"><b>Stock :</b><button class="qty-btn" data-delta="-1" data-id="'+w.id+'" aria-label="Retirer une bouteille">−</button><span class="qty-val">'+plural(w.quantity, "bouteille")+'</span><button class="qty-btn plus" data-delta="1" data-id="'+w.id+'" aria-label="Ajouter une bouteille">＋</button><span class="muted">'+w.price.toFixed(0)+' € × '+w.quantity+' = <b>'+(w.price*w.quantity).toFixed(0)+' €</b></span><button class="btn btn-ghost btn-sm" data-drink="'+w.id+'">🍷 J’ai bu une bouteille</button></div>'
        + '<div class="wine-actions"><button class="btn btn-primary" data-taste="'+w.id+'">'+(ts.length ? "👃 Déguster / noter" : "📝 Noter ce vin")+'</button>'+curveBtn+notesBtn+'<button class="btn btn-locate" data-situate="'+w.id+'">📍 Situer</button><button class="btn btn-ghost" data-origin="'+w.id+'" title="Voir le pays, la région et l’AOC sur la carte">🌍 Origine</button><button class="btn btn-ghost" data-fiche="'+w.id+'" title="Fiche technique à compléter, télécharger ou imprimer">📋 Fiche technique</button><button class="btn btn-ghost" data-edit="'+w.id+'">✏️ Modifier</button><button class="btn btn-danger" data-del="'+w.id+'">🗑️ Supprimer</button></div>';
    } else {
      body = '<div class="stock-row"><b>Stock :</b><span class="qty-val qty-zero">0 bouteille</span><button class="btn btn-ghost btn-sm" data-rebuy="'+w.id+'">🛒 J’ai racheté une bouteille</button><span class="muted">Elle repassera dans « En stock ».</span></div>'
        + lastBuyHTML(w)
        + '<div class="wine-actions"><button class="btn btn-primary" data-taste="'+w.id+'">👃 Déguster / noter</button>'+curveBtn+notesBtn+'<button class="btn btn-ghost" data-origin="'+w.id+'" title="Voir le pays, la région et l’AOC sur la carte">🌍 Origine</button><button class="btn btn-ghost" data-fiche="'+w.id+'" title="Fiche technique à compléter, télécharger ou imprimer">📋 Fiche technique</button><button class="btn btn-ghost" data-edit="'+w.id+'">✏️ Modifier</button><button class="btn btn-danger" data-del="'+w.id+'">🗑️ Supprimer</button></div>';
    }
    return '<article class="wine-card '+(stockView === "in" && st.urgent?"urgent":"")+(stockView === "out" ? " out-stock" : "")+'" data-wine-id="'+w.id+'">'+bottleHTML(w)+'<div class="wine-main">'+head+sub+status+gardeSparkHTML(w)+meta+'<div class="wine-garde">'+gardeMiniHTML(w)+'</div>'+body+'</div>'
      + '<button type="button" class="wine-open" data-sheet="'+w.id+'" aria-label="Voir les options de '+esc(w.name)+'"><span class="wine-open-txt">Options</span><span class="wine-open-arrow" aria-hidden="true">›</span></button></article>';
  }).join("");
  bindStockActions();
}
function bindGoto(){ $$("[data-goto]").forEach(b=> b.onclick = ()=> setTab(b.dataset.goto)); }
function bindStockActions(){
  bindGoto();
  // raccourcis de l'accueil et du stock : data-go-stock="in|out" (+ data-go-unrated / data-go-urgent)
  $$("[data-go-stock]").forEach(b=> b.onclick = ()=> goStock({ view: b.dataset.goStock, unrated: !!b.dataset.goUnrated, urgent: !!b.dataset.goUrgent, resetFilters: true }));
  // boutons générés dynamiquement (accueil, stock, plan, envies)
  $$("[data-taste]").forEach(b=> b.onclick = ()=>{ openTastingForWine(Number(b.dataset.taste)); setTab("tasting"); });
  $$("[data-delta]").forEach(b=> b.onclick = async ()=>{ try{ await post("/api/wines/delta", {id: Number(b.dataset.id), delta: Number(b.dataset.delta)}); await loadState(); }catch(e){ toast(e.message, true); } });
  $$("[data-drink]").forEach(b=> b.onclick = async ()=>{ try{ await post("/api/wines/delta", {id: Number(b.dataset.drink), delta: -1}); await loadState(); toast("Bouteille dégustée, stock mis à jour 🍷"); }catch(e){ toast(e.message, true); } });
  $$("[data-rebuy]").forEach(b=> b.onclick = ()=> openRebuyModal(Number(b.dataset.rebuy)));
  $$("[data-notes]").forEach(b=> b.onclick = ()=> openNotesModal(Number(b.dataset.notes)));
  $$("[data-edit]").forEach(b=> b.onclick = ()=>{ const w = state.wines.find(x=> String(x.id)===b.dataset.edit); if (w) fillForm(w); });
  $$("[data-origin]").forEach(b=> b.onclick = ()=>{ const w = state.wines.find(x=> String(x.id)===b.dataset.origin); if (w && window.Geo) Geo.openOrigin(w, { wineName: w.name + (w.vintage ? " " + w.vintage : "") }); });
  $$("[data-fiche]").forEach(b=> b.onclick = ()=>{ const id = Number(b.dataset.fiche); if (typeof openFicheModal === "function") openFicheModal(id); });
  $$("[data-del]").forEach(b=> b.onclick = async ()=>{ if (!confirm("Supprimer ce vin de la cave ?")) return; try{ await post("/api/wines/delete", {id: Number(b.dataset.del)}); await loadState(); toast("Vin supprimé"); }catch(e){ toast(e.message, true); } });
  $$("[data-situate]").forEach(b=> b.onclick = ()=> locateWine(Number(b.dataset.situate)));
  $$("[data-wish-open]").forEach(b=> b.onclick = ()=> openWishModal());
  // Vignettes du stock : bouton « Options », bouton « Courbe de garde » et aperçus de la courbe ouvrent la feuille du vin
  $$("[data-sheet]").forEach(b=> b.onclick = (ev)=>{ ev.stopPropagation(); openWineSheet(Number(b.dataset.sheet)); });
  // Aperçus cliquables (role="button") : Entrée et Espace ouvrent aussi la feuille
  $$("[data-sheet][role='button']").forEach(b=> b.onkeydown = (ev)=>{
    if (ev.key === "Enter" || ev.key === " " || ev.key === "Spacebar"){ ev.preventDefault(); ev.stopPropagation(); openWineSheet(Number(b.dataset.sheet)); }
  });
  $$("#stockList .wine-card[data-wine-id]").forEach(c=> c.onclick = (ev)=>{
    if (ev.target.closest("button, a, input, select, textarea")) return;
    if (window.matchMedia && window.matchMedia("(max-width:720px)").matches) openWineSheet(Number(c.dataset.wineId));
  });
}
// ================= Feuille « options du vin » (mobile) =================
// La vignette du stock ouvre ce panneau : infos essentielles + toutes les actions du vin.
let wineSheetId = null;
function wineSheetWine(){ return wineSheetId == null ? null : (state.wines.find(x => x.id === Number(wineSheetId)) || null); }
function closeWineSheet(){
  const sh = $("#wineSheet"); if (!sh || sh.hidden) return;
  sh.hidden = true; wineSheetId = null;
  syncBodyScroll();
}
// ---- Courbe de garde : jeunesse → légère baisse → maturation → apogée arrondie → déclin raide après la fenêtre ----
function gardeCurveModel(w){
  let v = Number(w.vintage), a = Number(w.apogee_start), d = Number(w.drink_until);
  if (!isFinite(a) || a <= 0) a = (isFinite(v) && v > 0 ? v : Number(state.year) || 2026) + 2;
  if (!isFinite(v) || v <= 0 || v > a) v = a - 2;
  if (!isFinite(d) || d < a) d = a + 4;
  const end = d + Math.max(2, Math.round((d - a) * 0.45));
  return { v: v, a: a, d: d, end: end };
}
function gardeSmooth(t){ t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); }
// Qualité relative du vin (0..1) pour une année : 0,42 au millésime, creux à 0,30, montée vers 1 à l'apogée,
// plateau en léger dôme jusqu'à drink_until, puis chute raide jusqu'à ~0,05 (axe).
function gardeQ(m, yr){
  if (yr <= m.a){
    const t = (yr - m.v) / Math.max(1, m.a - m.v);
    if (t <= 0.3) return 0.42 - 0.12 * gardeSmooth(t / 0.3);
    return 0.30 + 0.70 * gardeSmooth((t - 0.3) / 0.7);
  }
  if (yr <= m.d){
    const s = (yr - m.a) / Math.max(1, m.d - m.a);
    return 1 - 0.07 * s * s;
  }
  const u = Math.min(1, (yr - m.d) / Math.max(1, m.end - m.d));
  return 0.93 - 0.88 * Math.pow(u, 0.55);
}
// Situation du vin sur la courbe pour l'année en cours : millésime, âge, phase et temps restant
function gardeNowInfo(w){
  const m = gardeCurveModel(w);
  const yr = Number(state.year) || m.a;
  const age = yr - m.v;
  let phase, detail, cls;
  if (yr < m.v){
    phase = "Millésime à venir";
    detail = "le millésime " + m.v + " n’est pas encore arrivé";
    cls = "wait";
  } else if (yr < m.a){
    const rise = m.v + (m.a - m.v) * 0.62;
    if (yr < rise) detail = "le vin se referme un peu — apogée prévue à partir de " + m.a;
    else detail = "le vin s’ouvre — apogée prévue à partir de " + m.a;
    phase = yr < rise ? "Jeunesse" : "Maturation";
    cls = "wait";
  } else if (yr <= m.d){
    const left = m.d - yr;
    phase = "Apogée";
    if (left <= 0) detail = "dernière année de la fenêtre idéale — à boire sans attendre";
    else if (left === 1) detail = "encore 1 an dans la fenêtre idéale (jusqu’en " + m.d + ")";
    else detail = "encore " + left + " ans dans la fenêtre idéale (jusqu’en " + m.d + ")";
    cls = left <= 1 ? "late" : "ok";
  } else {
    phase = "Déclin";
    detail = "la fenêtre idéale est passée depuis " + plural(yr - m.d, "an", "ans") + " — à boire en priorité";
    cls = "late";
  }
  return {
    m: m, yr: yr, age: age, phase: phase, detail: detail, cls: cls,
    ageTxt: yr < m.v ? "Millésime " + m.v : "Millésime " + m.v + " · " + plural(age, "an", "ans") + " en " + yr
  };
}
function gardeCurveSVG(w, scope){
  const m = gardeCurveModel(w);
  const gid = "gcFill-" + String(scope || "x").replace(/[^a-zA-Z0-9_-]/g, "") + "-" + String(w.id == null ? "0" : w.id).replace(/[^a-zA-Z0-9_-]/g, "");
  const x0 = 14, x1 = 346, yB = 118, yT = 18;
  const X = (yr) => x0 + (yr - m.v) / Math.max(1, m.end - m.v) * (x1 - x0);
  const Y = (q) => yB - Math.min(1, Math.max(0, q)) * (yB - yT);
  const f = (n) => n.toFixed(1);
  const clampX = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const N = 56;
  let d = "";
  for (let i = 0; i <= N; i++){
    const yr = m.v + (m.end - m.v) * (i / N);
    d += (i ? " L" : "M") + f(X(yr)) + " " + f(Y(gardeQ(m, yr)));
  }
  const xa = X(m.a), xd = X(m.d);
  const nowYr = Math.min(m.end, Math.max(m.v, Number(state.year) || m.a));
  const xt = X(nowYr), yNow = Y(gardeQ(m, nowYr));
  const labelX = clampX(xt, x0 + 40, x1 - 40);
  const riseX = X(m.v + (m.a - m.v) * 0.62);
  const nowInfo = gardeNowInfo(w);
  let h = '';
  h += '<svg class="garde-curve" viewBox="0 0 360 176" role="img" aria-label="' + esc("Courbe de garde : millésime " + m.v + ", apogée de " + m.a + " à " + m.d + ", puis déclin rapide. En " + nowInfo.yr + " : " + nowInfo.phase + ".") + '">';
  h += '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b08d45" stop-opacity=".32"/><stop offset="1" stop-color="#b08d45" stop-opacity=".03"/></linearGradient></defs>';
  h += '<rect class="gc-window" x="' + f(xa) + '" y="' + (yT - 6) + '" width="' + f(Math.max(2, xd - xa)) + '" height="' + (yB - yT + 6) + '" rx="6"></rect>';
  h += '<line class="gc-axis" x1="' + x0 + '" y1="' + yB + '" x2="' + x1 + '" y2="' + yB + '"></line>';
  h += '<path class="gc-area" style="fill:url(#' + gid + ')" d="' + d + ' L' + f(x1) + ' ' + yB + ' L' + f(x0) + ' ' + yB + ' Z"></path>';
  h += '<path class="gc-line" d="' + d + '"></path>';
  h += '<line class="gc-today" x1="' + f(xt) + '" y1="' + (yT - 4) + '" x2="' + f(xt) + '" y2="' + yB + '"></line>';
  h += '<circle class="gc-dot" cx="' + f(xt) + '" cy="' + f(yNow) + '" r="4.5"></circle>';
  h += '<text class="gc-today-label" x="' + f(labelX) + '" y="' + (yT - 8) + '" text-anchor="middle">Aujourd’hui ' + esc(String(nowInfo.yr)) + '</text>';
  // Années clés sous l'axe : millésime, début d'apogée, fin de fenêtre
  const yYr = yB + 15;
  h += '<line class="gc-tick" x1="' + f(x0) + '" y1="' + yB + '" x2="' + f(x0) + '" y2="' + (yB + 5) + '"></line>';
  h += '<text class="gc-year" x="' + f(x0) + '" y="' + yYr + '" text-anchor="start">' + esc(String(m.v)) + '</text>';
  if (xa - x0 > 30 && xd - xa > 24){
    h += '<line class="gc-tick" x1="' + f(xa) + '" y1="' + yB + '" x2="' + f(xa) + '" y2="' + (yB + 5) + '"></line>';
    h += '<text class="gc-year" x="' + f(clampX(xa, x0 + 22, x1 - 22)) + '" y="' + yYr + '" text-anchor="middle">' + esc(String(m.a)) + '</text>';
  }
  if (xd - x0 > 30){
    h += '<line class="gc-tick" x1="' + f(xd) + '" y1="' + yB + '" x2="' + f(xd) + '" y2="' + (yB + 5) + '"></line>';
    h += '<text class="gc-year" x="' + f(clampX(xd, x0 + 22, x1)) + '" y="' + yYr + '" text-anchor="middle">' + esc(String(m.d)) + '</text>';
  }
  // Phases (masquées si la portion est trop étroite)
  const yPh = yB + 31;
  h += '<text class="gc-phase" x="' + x0 + '" y="' + yPh + '" text-anchor="start">Jeunesse</text>';
  if (riseX - x0 > 56 && xa - riseX > 34) h += '<text class="gc-phase" x="' + f(riseX) + '" y="' + yPh + '" text-anchor="middle">Maturation</text>';
  if (xd - xa > 44) h += '<text class="gc-phase" x="' + f((xa + xd) / 2) + '" y="' + yPh + '" text-anchor="middle">Apogée</text>';
  if (x1 - xd > 40) h += '<text class="gc-phase" x="' + f((xd + x1) / 2) + '" y="' + yPh + '" text-anchor="middle">Déclin</text>';
  h += '</svg>';
  return h;
}
// Courbe de garde compacte, toujours visible sur les cartes de vin du Stock (PC) : tout le bloc est cliquable et ouvre la feuille Options
function gardeMiniHTML(w){
  const gi = gardeNowInfo(w);
  const ap = String(gi.m.a) + " → " + String(gi.m.d);
  const lbl = "Courbe de garde de " + w.name + (w.vintage ? " " + w.vintage : "") + " : apogée " + ap + ". Voir la courbe et ajuster l’estimation.";
  let h = '<div class="wg-mini" role="button" tabindex="0" data-sheet="' + esc(String(w.id)) + '" aria-label="' + esc(lbl) + '">';
  h += '<div class="wg-head"><span class="wg-title">📈 Courbe de garde</span><span class="wg-sub">apogée ' + esc(ap) + '</span>'
    + '<span class="wg-edit" aria-hidden="true">Voir / ajuster ›</span></div>';
  h += gardeCurveSVG(w, "card");
  h += '<div class="garde-now wg-now gc-now-' + gi.cls + '"><span class="garde-now-ico" aria-hidden="true">📍</span><div class="garde-now-txt"><b>' + esc(gi.yr + " · " + gi.phase) + '</b><span>' + esc(gi.ageTxt + " — " + gi.detail) + '</span></div></div>';
  h += '</div>';
  return h;
}
// Mini-courbe des vignettes mobiles du Stock : fenêtre d'apogée, aire, ligne et point du jour, sans texte ni axe
function gardeSparkSVG(w){
  const m = gardeCurveModel(w);
  const gid = "gcFill-spark-" + String(w.id == null ? "0" : w.id).replace(/[^a-zA-Z0-9_-]/g, "");
  const x0 = 4, x1 = 116, yB = 39, yT = 6;
  const X = (yr) => x0 + (yr - m.v) / Math.max(1, m.end - m.v) * (x1 - x0);
  const Y = (q) => yB - Math.min(1, Math.max(0, q)) * (yB - yT);
  const f = (n) => n.toFixed(1);
  const N = 28;
  let d = "";
  for (let i = 0; i <= N; i++){
    const yr = m.v + (m.end - m.v) * (i / N);
    d += (i ? " L" : "M") + f(X(yr)) + " " + f(Y(gardeQ(m, yr)));
  }
  const xa = X(m.a), xd = X(m.d);
  const nowYr = Math.min(m.end, Math.max(m.v, Number(state.year) || m.a));
  const xt = X(nowYr), yNow = Y(gardeQ(m, nowYr));
  let h = '';
  h += '<svg class="garde-spark" viewBox="0 0 120 46" aria-hidden="true" focusable="false">';
  h += '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b08d45" stop-opacity=".34"/><stop offset="1" stop-color="#b08d45" stop-opacity=".04"/></linearGradient></defs>';
  h += '<rect class="gc-window" x="' + f(xa) + '" y="' + (yT - 3) + '" width="' + f(Math.max(2, xd - xa)) + '" height="' + (yB - yT + 3) + '" rx="3"></rect>';
  h += '<path class="gc-area" style="fill:url(#' + gid + ')" d="' + d + ' L' + f(x1) + ' ' + yB + ' L' + f(x0) + ' ' + yB + ' Z"></path>';
  h += '<path class="gc-line" d="' + d + '"></path>';
  h += '<circle class="gc-dot" cx="' + f(xt) + '" cy="' + f(yNow) + '" r="4"></circle>';
  h += '</svg>';
  return h;
}
// Aperçu express de la courbe sur la vignette mobile du Stock : libellé + sparkline + chevron, le toucher ouvre la feuille Options
function gardeSparkHTML(w){
  const gi = gardeNowInfo(w);
  const ap = String(gi.m.a) + " → " + String(gi.m.d);
  const lbl = "Courbe de garde de " + w.name + (w.vintage ? " " + w.vintage : "") + " : apogée " + ap + ". Ouvrir pour voir la courbe et ajuster l’estimation.";
  let h = '<button type="button" class="wine-garde-mob" data-sheet="' + esc(String(w.id)) + '" aria-label="' + esc(lbl) + '">';
  h += '<span class="gm-txt"><span class="gm-title">📈 Courbe</span><span class="gm-sub">apogée ' + esc(ap) + '</span></span>';
  h += '<span class="gm-spark" aria-hidden="true">' + gardeSparkSVG(w) + '</span>';
  h += '<span class="gm-arrow" aria-hidden="true">›</span>';
  h += '</button>';
  return h;
}
// Carte « Courbe de garde » de la feuille Options du vin : courbe + situation actuelle + réglage de l'estimation
function gardeCardHTML(w){
  const gi = gardeNowInfo(w);
  const num = (name, label) => '<label><span>' + label + '</span><input type="number" name="' + name + '" inputmode="numeric" min="1800" max="2200" step="1" value="' + esc(String(Number(w[name]) || "")) + '"></label>';
  let h = '<div class="garde-card" id="gardeCard">';
  h += '<div class="garde-head"><span class="garde-title">📈 Courbe de garde</span><span class="garde-sub">apogée ' + esc(String(gi.m.a)) + ' → ' + esc(String(gi.m.d)) + '</span></div>';
  h += gardeCurveSVG(w, "sheet");
  h += '<div class="garde-now gc-now-' + gi.cls + '"><span class="garde-now-ico" aria-hidden="true">📍</span><div class="garde-now-txt"><b>' + esc(gi.yr + " · " + gi.phase) + '</b><span>' + esc(gi.ageTxt + " — " + gi.detail) + '</span></div></div>';
  h += '<details class="garde-edit"><summary>✏️ Ajuster l’estimation de garde</summary>';
  h += '<form class="garde-form" novalidate>' + num("vintage", "Millésime") + num("apogee_start", "Apogée dès") + num("drink_until", "À boire jusqu’à")
    + '<button type="submit" class="btn btn-sm btn-primary garde-save">Enregistrer</button></form>';
  h += '<p class="hint garde-edit-hint">Après vos tests : avancez ou reculez l’apogée et la fin de garde — la courbe et le statut du vin se mettent à jour.</p>';
  h += '<button type="button" class="garde-info-btn" data-sheet-act="gardeinfo">📖 Étapes de vie du vin — sur quoi se basent ces dates ?</button>';
  h += '</details></div>';
  return h;
}
// Enregistre l'estimation de garde saisie dans la carte (millésime ≤ apogée ≤ fin de garde)
async function saveGardeEstimate(w, form, btn){
  const val = (name) => { const el = form.querySelector('[name="' + name + '"]'); return el && String(el.value).trim() !== "" ? Number(String(el.value).replace(",", ".")) : NaN; };
  const v = val("vintage"), a = val("apogee_start"), d = val("drink_until");
  const okYear = (y) => isFinite(y) && Math.floor(y) === y && y >= 1800 && y <= 2200;
  if (!okYear(v)){ toast("Millésime invalide — saisissez une année entre 1800 et 2200.", true); return; }
  if (!okYear(a)){ toast("Début d’apogée invalide — saisissez une année entre 1800 et 2200.", true); return; }
  if (!okYear(d)){ toast("Fin de garde invalide — saisissez une année entre 1800 et 2200.", true); return; }
  if (a < v){ toast("L’apogée ne peut pas commencer avant le millésime (" + v + ").", true); return; }
  if (d < a){ toast("La fin de garde ne peut pas précéder le début de l’apogée (" + a + ").", true); return; }
  if (btn) btn.disabled = true;
  try{
    await post("/api/wines/update", { id: w.id, vintage: v, apogee_start: a, drink_until: d });
    await loadState();
    const nw = state.wines.find(x => x.id === w.id);
    if (nw && wineSheetId === w.id) renderWineSheet(nw);
    toast("Estimation de garde mise à jour");
  }catch(e){ toast(e.message || "Mise à jour impossible", true); if (btn) btn.disabled = false; }
}
// ---- Fenêtre « Étapes de vie du vin » : détail de l’estimation de garde et de ses bases ----
let gardeModalWineId = null;
function openGardeModal(w){
  const m = $("#gardeModal"), body = $("#gardeBody"); if (!m || !body || !w) return;
  gardeModalWineId = w.id;
  const gi = gardeNowInfo(w);
  const mm = gi.m;
  const rise = mm.v + (mm.a - mm.v) * 0.62;
  const matStart = Math.min(mm.a, Math.max(mm.v, Math.ceil(rise)));
  const steps = [
    { key: "Millésime", ico: "🍇", titre: "Millésime", de: mm.v, a: mm.v, desc: "Année des vendanges : le vin commence sa vie et se referme souvent après la mise en bouteille." },
    { key: "Jeunesse", ico: "🌱", titre: "Jeunesse", de: mm.v, a: matStart - 1, desc: "Le vin se referme un peu : les arômes se mettent en place, les tanins s’assouplissent." },
    { key: "Maturation", ico: "🫧", titre: "Maturation", de: matStart, a: mm.a - 1, desc: "Le vin s’ouvre et se complexifie (environ 62 % du chemin avant le début d’apogée)." },
    { key: "Apogée", ico: "✨", titre: "Apogée", de: mm.a, a: mm.d, desc: "Fenêtre idéale de dégustation, du début d’apogée jusqu’à la fin de garde." },
    { key: "Déclin", ico: "🍂", titre: "Déclin", de: mm.d + 1, a: mm.end, desc: "La fenêtre idéale est passée : le vin perd de son éclat, à boire sans attendre." }
  ];
  let h = '<p class="garde-lead">Pour ce vin, l’estimation de garde se lit en cinq étapes, du millésime jusqu’à la fin du déclin. Les années sont calculées à partir de trois repères enregistrés sur la fiche du vin.</p>';
  h += '<div class="garde-info-curve">' + gardeCurveSVG(w, "gardeinfo") + '</div>';
  h += '<div class="garde-now gc-now-' + gi.cls + '"><span class="garde-now-ico" aria-hidden="true">📍</span><div class="garde-now-txt"><b>' + esc(gi.yr + " · " + gi.phase) + '</b><span>' + esc(gi.ageTxt + " — " + gi.detail) + '</span></div></div>';
  h += '<div class="garde-steps">';
  steps.forEach(s => {
    const courant = gi.phase === s.key;
    const vide = s.a < s.de;
    const plage = vide ? "—" : (s.de === s.a ? String(s.de) : s.de + " → " + s.a);
    const nbAns = vide ? "" : plural(s.a - s.de + 1, "an", "ans");
    h += '<div class="garde-step' + (courant ? " now" : "") + (vide ? " empty" : "") + '">';
    h += '<span class="garde-step-ico" aria-hidden="true">' + s.ico + '</span>';
    h += '<div class="garde-step-main"><div class="garde-step-top"><b>' + esc(s.titre) + '</b><span class="garde-step-yrs">' + esc(plage) + (nbAns ? " · " + esc(nbAns) : "") + '</span>' + (courant ? '<span class="garde-step-now">Aujourd’hui</span>' : '') + '</div><span class="garde-step-desc">' + esc(s.desc) + '</span></div></div>';
  });
  h += '</div>';
  if (gi.phase === "Millésime à venir") h += '<p class="garde-warn">⏳ Millésime à venir : ' + esc(gi.detail) + '. Les étapes seront franchies à partir de ' + esc(String(mm.v)) + '.</p>';
  h += '<div class="garde-basis">';
  h += '<h4>📌 Sur quoi se basent ces dates ?</h4>';
  h += '<ul>';
  h += '<li><b>Trois repères enregistrés pour ce vin</b> : le millésime (' + esc(String(mm.v)) + '), le début d’apogée (' + esc(String(mm.a)) + ') et la fin de garde (' + esc(String(mm.d)) + '). Toutes les étapes et la courbe sont calculées à partir de ces années.</li>';
  h += '<li><b>À l’ajout d’un vin</b>, ces dates viennent du profil de garde choisi dans le formulaire (millésime + décalage) : À boire jeune (apogée +0 an, fin +2 ans), Léger (+1 / +2), Moyen (+2 / +5), Garde (+4 / +10), Grand cru (+8 / +20).</li>';
  h += '<li><b>Ajout rapide depuis l’onglet Déguster</b> : pour un vin blanc, rosé ou orange, apogée à l’année en cours + 1 et fin à + 4 ; pour un vin rouge ou pétillant, + 2 et + 8.</li>';
  h += '<li><b>Sans précision</b> : à défaut, l’application retient l’année en cours + 2 pour le début d’apogée et + 8 pour la fin de garde (côté mobile : millésime + 2 et millésime + 8).</li>';
  h += '<li><b>Ajustements manuels</b> : « ✏️ Ajuster l’estimation de garde » permet d’avancer ou de reculer l’apogée et la fin de garde après vos dégustations. L’origine de la date (profil ou saisie manuelle) n’est pas conservée.</li>';
  h += '<li><b>Ce qui n’est pas pris en compte</b> : la région, le cépage, l’appellation ou le millésime ne modifient pas automatiquement l’estimation — ces dates sont une estimation indicative, pas une garantie.</li>';
  h += '</ul>';
  h += '<h4>📈 Comment la courbe est dessinée</h4>';
  h += '<ul>';
  h += '<li>Au millésime, la qualité relative part de 42 % (0,42) puis descend à un creux de 30 % (0,30) à 30 % du temps avant l’apogée.</li>';
  h += '<li>Elle remonte ensuite en douceur jusqu’à 100 % au début de l’apogée : la maturité commence à 62 % du chemin entre le millésime et l’apogée (arrondie à l’année supérieure).</li>';
  h += '<li>Pendant l’apogée (début → fin de garde), elle forme un plateau en léger dôme de 100 % à 93 %.</li>';
  h += '<li>Après la fin de garde, elle chute raide jusqu’à environ 5 % : la fin du déclin est fixée à la fin de garde + max(2 ans, 45 % de la durée de l’apogée arrondie).</li>';
  h += '</ul>';
  h += '<p class="garde-warn">⚠️ Estimation indicative : ces dates sont une aide pour planifier vos ouvertures, à confronter à vos dégustations et au conseil du producteur.</p>';
  h += '</div>';
  body.innerHTML = h;
  const sub = $("#gardeSub");
  if (sub) sub.textContent = "🍷 " + w.name + (w.vintage ? " " + w.vintage : "") + (w.aoc ? " · " + w.aoc : "") + (w.producer ? " · " + w.producer : "");
  m.hidden = false;
  syncBodyScroll();
  body.scrollTop = 0;
  const closeBtn = m.querySelector(".origin-close"); if (closeBtn){ try{ closeBtn.focus({ preventScroll: true }); }catch(e){} }
}
function closeGardeModal(){
  const m = $("#gardeModal"); if (!m || m.hidden) return;
  m.hidden = true;
  gardeModalWineId = null;
  syncBodyScroll();
}
function renderWineSheet(w){
  const box = $("#wineSheetBox"); if (!box || !w) return;
  const st = wineStatus(w);
  const ts = wineTastings(w);
  const best = wineBestTasting(w);
  const lastT = wineLastTasting(w);
  const inStock = w.quantity > 0;
  let h = '';
  h += '<div class="ws-grip" aria-hidden="true"></div>';
  h += '<div class="ws-head"><div class="ws-head-txt"><span class="ws-kicker">🍷 Options du vin</span>'
    + '<h3 id="wsTitle">' + esc(w.name + (w.vintage ? " " + w.vintage : "")) + '</h3>'
    + '<div class="ws-vintage">' + esc([w.producer, [w.region, w.aoc].filter(Boolean).join(" › "), w.grape].filter(Boolean).join(" • ") || "Origine à compléter") + '</div>'
    + '<div class="ws-badges"><span class="badge ' + colorClass(w.color) + '">' + esc(w.color) + '</span>'
    + (inStock && st.urgent ? '<span class="badge red">⚠ À boire vite</span>' : '')
    + (inStock && !ts.length ? '<span class="badge badge-note">📝 À noter</span>' : '')
    + (!inStock ? '<span class="badge badge-out">Hors stock</span>' : '')
    + '</div></div>'
    + '<button type="button" class="origin-close ws-close" data-sheet-act="close" aria-label="Fermer les options">✕</button></div>';
  h += '<div class="ws-status ' + st.cls + '">' + st.text + '</div>';
  h += gardeCardHTML(w);
  h += '<div class="ws-meta">';
  h += '<div><span>Fenêtre idéale</span><b>' + w.apogee_start + ' → ' + w.drink_until + '</b></div>';
  if (inStock) h += '<div><span>Emplacement</span><b>' + esc(w.location || "—") + '</b></div>';
  h += '<div><span>' + (inStock ? 'Valeur en cave' : 'Prix d’achat') + '</span><b>' + (inStock ? Math.round(w.price * w.quantity) + ' € <small>(' + w.price.toFixed(0) + ' € × ' + w.quantity + ')</small>' : w.price.toFixed(0) + ' €') + '</b></div>';
  h += '<div><span>Meilleure note</span><b>' + (best ? '⭐ ' + fmtScore(overall(best)) + '/20 <small>(' + plural(ts.length, "dégustation") + ')</small>' : 'Jamais noté') + '</b></div>';
  if (lastT && lastT.date) h += '<div><span>Dernière dégustation</span><b>' + esc(lastT.date) + '</b></div>';
  h += '</div>';
  if (w.notes) h += '<div class="ws-notes">📝 ' + esc(w.notes) + '</div>';
  if (inStock){
    h += '<div class="ws-qty"><button type="button" class="qty-btn" data-sheet-act="delta" data-delta="-1" aria-label="Retirer une bouteille">−</button>'
      + '<span class="qty-val">' + plural(w.quantity, "bouteille") + '</span>'
      + '<button type="button" class="qty-btn plus" data-sheet-act="delta" data-delta="1" aria-label="Ajouter une bouteille">＋</button>'
      + '<button type="button" class="btn btn-ghost btn-sm ws-drink" data-sheet-act="drink">🍷 J’ai bu une bouteille</button></div>';
  } else {
    h += '<div class="ws-qty ws-qty-out"><span class="qty-val qty-zero">0 bouteille</span>'
      + '<button type="button" class="btn btn-primary btn-sm ws-drink" data-sheet-act="rebuy">🛒 J’ai racheté une bouteille</button></div>';
  }
  h += '<div class="ws-actions">';
  h += '<button type="button" class="btn btn-primary ws-act ws-act-wide" data-sheet-act="taste">' + (ts.length ? "👃 Déguster / noter" : "📝 Noter ce vin") + '</button>';
  if (ts.length) h += '<button type="button" class="btn btn-notes ws-act" data-sheet-act="notes">📖 Notes (' + ts.length + ')</button>';
  if (inStock) h += '<button type="button" class="btn btn-locate ws-act" data-sheet-act="situate">📍 Situer</button>';
  h += '<button type="button" class="btn btn-ghost ws-act" data-sheet-act="origin">🌍 Origine</button>';
  h += '<button type="button" class="btn btn-ghost ws-act" data-sheet-act="fiche">📋 Fiche technique</button>';
  h += '<button type="button" class="btn btn-ghost ws-act" data-sheet-act="edit">✏️ Modifier</button>';
  h += '<button type="button" class="btn btn-danger ws-act ws-act-wide" data-sheet-act="del">🗑️ Supprimer</button>';
  h += '</div>';
  box.innerHTML = h;
}
function openWineSheet(id){
  const w = state.wines.find(x => x.id === Number(id));
  if (!w){ toast("Vin introuvable", true); return; }
  wineSheetId = w.id;
  renderWineSheet(w);
  const sh = $("#wineSheet"); if (!sh) return;
  sh.hidden = false;
  syncBodyScroll();
  const box = $("#wineSheetBox"); if (box){ box.scrollTop = 0; try{ box.focus({ preventScroll: true }); }catch(e){} }
}
async function wineSheetAction(act, w, btn, delta){
  if (!w) return;
  if (act === "delta" || act === "drink"){
    const d = act === "drink" ? -1 : Number(delta);
    if (!d) return;
    if (btn) btn.disabled = true;
    try{
      await post("/api/wines/delta", { id: w.id, delta: d });
      await loadState();
      const nw = state.wines.find(x => x.id === w.id);
      if (nw && wineSheetId === w.id){
        renderWineSheet(nw);
        toast(act === "drink" ? "Bouteille dégustée, stock mis à jour 🍷" : (d > 0 ? "Bouteille ajoutée au stock" : "Bouteille retirée du stock"));
      } else closeWineSheet();
    }catch(e){ toast(e.message || "Mise à jour impossible", true); if (btn) btn.disabled = false; }
    return;
  }
  if (act === "rebuy"){ closeWineSheet(); openRebuyModal(w.id); return; }
  if (act === "taste"){ closeWineSheet(); openTastingForWine(w.id); setTab("tasting"); return; }
  if (act === "notes"){ closeWineSheet(); openNotesModal(w.id); return; }
  if (act === "situate"){ closeWineSheet(); locateWine(w.id); return; }
  if (act === "origin"){ closeWineSheet(); if (window.Geo) Geo.openOrigin(w, { wineName: w.name + (w.vintage ? " " + w.vintage : "") }); return; }
  if (act === "fiche"){ closeWineSheet(); if (typeof openFicheModal === "function") openFicheModal(w.id); return; }
  if (act === "gardeinfo"){ closeWineSheet(); openGardeModal(w); return; }
  if (act === "edit"){ closeWineSheet(); fillForm(w); return; }
  if (act === "del"){
    if (!confirm("Supprimer ce vin de la cave ?")) return;
    if (btn) btn.disabled = true;
    try{
      await post("/api/wines/delete", { id: w.id });
      closeWineSheet();
      await loadState();
      toast("Vin supprimé");
    }catch(e){ toast(e.message || "Suppression impossible", true); if (btn) btn.disabled = false; }
    return;
  }
}
function bindWineSheet(){
  const sh = $("#wineSheet"); if (!sh) return;
  sh.addEventListener("click", (e)=>{
    const el = e.target.closest("[data-sheet-act]"); if (!el || !sh.contains(el)) return;
    const act = el.dataset.sheetAct;
    if (act === "close"){ closeWineSheet(); return; }
    const w = wineSheetWine(); if (!w) return;
    wineSheetAction(act, w, el, el.dataset.delta);
  });
  sh.addEventListener("submit", (e)=>{
    const form = e.target && e.target.closest ? e.target.closest(".garde-form") : null;
    if (!form || !sh.contains(form)) return;
    e.preventDefault();
    const w = wineSheetWine(); if (!w) return;
    saveGardeEstimate(w, form, form.querySelector(".garde-save"));
  });
  document.addEventListener("keydown", (e)=>{ if (e.key === "Escape" && wineSheetId != null) closeWineSheet(); });
}
// ---- Fiche de dégustation en cours : choix du vin (nouveau ou en stock) ----
// ================= « Situer » : retrouver un vin dans le plan =================
// Toutes les cases où ce vin est rangé (un même vin peut occuper plusieurs emplacements)
function winePlacements(wineId){
  const id = Number(wineId), out = [];
  if (!id || !state.plan) return out;
  (state.plan.shelves || []).forEach(sh=>{
    (sh.slot_wine_ids || []).forEach((wid, idx)=>{
      if (Number(wid) !== id) return;
      const label = shelfLocationLabel(sh, idx);
      out.push({ shelf: sh, index: idx, label: label, full: wallName(sh.wall_id || "") + " · " + label, wall: sh.wall_id || "islands" });
    });
  });
  return out;
}
// Premier emplacement d'un vin (pour le repérage : on ouvre le mur de la première case trouvée)
function tastingPlacement(w){
  const placements = winePlacements(w && w.id);
  return placements.length ? placements[0] : null;
}
function clearLocate(rerender){
  if (locateWineId === null && locateShelfId === null) return;
  locateWineId = null; locateShelfId = null;
  if (rerender !== false){ renderPlan(); renderLocateBanner(); }
}
function locateWine(id){
  const w = state.wines.find(x => x.id === Number(id));
  if (!w){ toast("Vin introuvable", true); return; }
  ensurePlan();
  const p = tastingPlacement(w);
  locateWineId = w.id;
  locateShelfId = p ? p.shelf.id : null;
  // nouveau repérage : on repart d'une sélection de cases vide
  selectedCells = []; cellSelectionAnchor = null; cellWineQuery = "";
  if (p){ activeWall = p.wall; selectedShelfId = p.shelf.id; selectedWallId = null; }
  else { selectedShelfId = null; selectedWallId = null; if (!activeWall) activeWall = "north"; }
  setTab("plan");
  renderPlan();
  const banner = $("#planLocate");
  if (banner && banner.scrollIntoView){ try{ banner.scrollIntoView({ block: "start", behavior: "smooth" }); }catch(e){} }
  const target = document.querySelector("#elevation .furniture.located") || document.querySelector("#caveCanvas .shelf-el.located");
  if (target && target.scrollIntoView){ try{ target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" }); }catch(e){} }
  if (!p) toast("« " + w.name + " » n’est pas encore rangé dans le plan");
}
function renderLocateBanner(){
  const el = $("#planLocate"); if (!el) return;
  const w = locateWineId !== null ? state.wines.find(x => x.id === locateWineId) : null;
  if (!w){ el.hidden = true; el.innerHTML = ""; return; }
  const placements = winePlacements(w.id);
  const p = placements.length ? placements[0] : null;
  let html;
  if (p){
    const more = placements.length > 1 ? ' et ' + plural(placements.length - 1, "autre emplacement", "autres emplacements") : '';
    html = '<span class="pl-ico">📍</span><div class="pl-main"><b>' + esc(w.name) + ' ' + esc(String(w.vintage || "")) + '</b>'
      + '<span>' + esc(p.full) + more + ' — surligné dans la vue de dessus et dans la vue de face.</span></div>';
  } else {
    if (locateShelfId !== null){
      locateShelfId = null;
      $$("#elevation .located, #caveCanvas .located, #homePlan .located").forEach(n => n.classList.remove("located"));
    }
    const loc = (w.location || "").trim();
    html = '<span class="pl-ico">🧭</span><div class="pl-main"><b>' + esc(w.name) + ' ' + esc(String(w.vintage || "")) + ' n’est pas encore rangé dans le plan.</b>'
      + '<span>' + (loc ? 'Emplacement noté dans sa fiche : « ' + esc(loc) + ' ». ' : 'Aucun emplacement n’est indiqué dans sa fiche. ')
      + 'Cliquez une ou plusieurs cases dans la vue de face, puis choisissez ce vin dans la liste pour l’y ranger.</span></div>'
      + '<button type="button" class="btn btn-primary btn-sm" data-pl-place="' + w.id + '">📦 Je veux le ranger</button>';
  }
  html += '<button type="button" class="btn btn-ghost btn-sm pl-close" data-pl-close="1" aria-label="Fermer le repérage" title="Arrêter le repérage">✕</button>';
  el.innerHTML = html;
  el.hidden = false;
  const place = el.querySelector("[data-pl-place]");
  if (place) place.onclick = ()=>{
    const elev = $("#elevation"); if (elev && elev.scrollIntoView){ try{ elev.scrollIntoView({ block: "center", behavior: "smooth" }); }catch(e){} }
    toast("Cliquez une ou plusieurs cases dans la vue de face, puis choisissez « " + w.name + " » dans la liste");
  };
  const close = el.querySelector("[data-pl-close]");
  if (close) close.onclick = ()=> clearLocate(true);
}

// ================= « Selon mes envies » : moteur de recommandation =================
// Familles d'arômes : mots-clés normalisés (sans accents), comparés par mot entier (pluriel accepté)
const AROMA_FAMILIES = [
  { id: "fruits-rouges", label: "Fruits rouges", ico: "🍓", words: ["fraise", "framboise", "cerise", "griotte", "groseille", "cassis", "mure", "myrtille", "fruits rouges", "fruit rouge"] },
  { id: "fruits-noirs", label: "Fruits noirs & prune", ico: "🫐", words: ["cassis", "mure", "myrtille", "prune", "pruneau", "fruits noirs", "fruit noir", "cerise noire", "noir"] },
  { id: "fruits-blancs", label: "Fruits blancs & agrumes", ico: "🍑", words: ["peche", "abricot", "poire", "pomme", "coing", "mangue", "ananas", "litchi", "fruits blancs", "fruit jaune", "agrume", "agrumes", "citron", "pamplemousse", "orange", "zeste", "zeste d'agrume"] },
  { id: "fleurs", label: "Fleurs", ico: "🌸", words: ["fleur", "fleurs", "violette", "rose", "acacia", "tilleul", "aubepine", "jasmin", "fleurs blanches"] },
  { id: "epices", label: "Épices & garrigue", ico: "🌿", words: ["epice", "epices", "poivre", "cannelle", "girofle", "muscade", "reglisse", "garrigue", "thym", "romarin", "herbe", "herbes", "menthe", "eucalyptus", "laurier", "anis"] },
  { id: "boise", label: "Boisé, vanille, café", ico: "🪵", words: ["vanille", "cafe", "chocolat", "cacao", "tabac", "cuir", "boise", "boisee", "chene", "coco", "caramel", "toaste", "toastee", "grille", "grillee", "copeaux"] },
  { id: "miel", label: "Miel & fruits confits", ico: "🍯", words: ["miel", "confit", "confiture", "fruits confits", "raisin", "datte", "figue", "nougat", "brioche", "beurre"] },
  { id: "mineral", label: "Minéral & iodé", ico: "🪨", words: ["mineral", "minerale", "pierre", "silex", "craie", "iode", "iodee", "sal", "sale", "salins", "coquillage", "coquillages", "petrole", "pierre a fusil"] },
  { id: "vegetal", label: "Végétal & poivron", ico: "🫑", words: ["poivron", "herbe coupee", "vegetal", "vegetale", "feuille", "buis", "the", "poireau", "asperge", "legume"] },
  { id: "fume", label: "Fumé & torréfié", ico: "🔥", words: ["fume", "fumee", "fumeux", "cendre", "caoutchouc", "allumette", "bois brule"] },
  { id: "fruits-secs", label: "Fruits secs & épices douces", ico: "🥜", words: ["noix", "noisette", "amande", "fruits secs", "rancio", "madere", "curry", "safran"] },
];
const AROMA_BY_ID = {};
AROMA_FAMILIES.forEach(f => { AROMA_BY_ID[f.id] = f; });
// Styles recherchés : profil cible (0..10); fraîcheur et onctuosité sont complémentaires (onctuosite = 10 − fraicheur), tanins pour les rouges
const WISH_STYLES = [
  { id: "leger", label: "Léger & vif", sub: "frais, discret, sans lourdeur", ico: "🍃", target: { fraicheur: 7.5, onctuosite: 2.5, tanins: 2.5 } },
  { id: "souple", label: "Souple & fruité", sub: "rond, gourmand, tanins doux", ico: "🍒", target: { fraicheur: 4.5, onctuosite: 5.5, tanins: 4 } },
  { id: "ample", label: "Ample & généreux", sub: "plein en bouche, enveloppant", ico: "🥭", target: { fraicheur: 3, onctuosite: 7, tanins: 5.5 } },
  { id: "puissant", label: "Puissant & structuré", sub: "tanins présents, longue finale", ico: "🛡️", target: { fraicheur: 4.5, onctuosite: 5.5, tanins: 8 } },
  { id: "any", label: "Peu importe", sub: "laissez Wine Manager choisir", ico: "✨", target: null },
];
// Accords mets & vins : mots-clés reconnus (normalisés) et couleurs conseillées
const WISH_PAIRINGS = [
  { id: "viande-rouge", label: "Viande rouge", ico: "🥩", words: ["viande rouge", "boeuf", "steak", "entrecote", "agneau", "gigot", "gibier", "chevreuil", "sanglier", "cote de boeuf", "grillade", "barbecue"], colors: ["Rouge"] },
  { id: "volaille", label: "Volaille & veau", ico: "🍗", words: ["volaille", "poulet", "dinde", "veau", "canard", "escalope", "roti", "rotie"], colors: ["Rouge", "Blanc"] },
  { id: "charcuterie", label: "Charcuterie & fromages", ico: "🧀", words: ["charcuterie", "jambon", "saucisson", "fromage", "fromages", "comte", "roquefort", "camembert", "brie", "affine"], colors: ["Rouge", "Blanc"] },
  { id: "poisson", label: "Poisson & fruits de mer", ico: "🐟", words: ["poisson", "poissons", "saumon", "thon", "cabillaud", "colin", "dorade", "bar", "truite", "crevette", "crevettes", "huitre", "huitres", "fruits de mer", "coquillage", "coquillages", "sushi", "fruits de mer"], colors: ["Blanc", "Rosé", "Pétillant"] },
  { id: "apero", label: "Apéritif & fête", ico: "🥂", words: ["aperitif", "apero", "fete", "celebration", "bulles", "champagne", "cocktail", "anniversaire", "mariage"], colors: ["Pétillant", "Blanc", "Rosé"] },
  { id: "cuisine-epicee", label: "Cuisine épicée & exotique", ico: "🌶️", words: ["epice", "epicee", "curry", "indien", "indienne", "mexicain", "mexicaine", "tajine", "asiatique", "wok", "sushi", "couscous", "paprika", "harissa", "piment"], colors: ["Blanc", "Rosé", "Orange", "Rouge"] },
  { id: "dessert", label: "Dessert & foie gras", ico: "🍰", words: ["dessert", "gateau", "foie gras", "tarte", "chocolat", "fruit", "fruits", "miel", "confiture", "creme brulee", "sorbet"], colors: ["Pétillant", "Blanc"] },
  { id: "vegetarien", label: "Légumes & salades", ico: "🥗", words: ["legume", "legumes", "salade", "vrai", "pates", "riz", "risotto", "gratin", "soupe", "veloute", "omelette", "quiche", "vegetarien", "vegetarienne"], colors: ["Blanc", "Rosé", "Rouge"] },
];
const PAIRING_BY_ID = {};
WISH_PAIRINGS.forEach(p => { PAIRING_BY_ID[p.id] = p; });
const WISH_WEIGHTS = { aromes: 45, style: 25, accord: 15, note: 15 };

// Cherche un mot (ou une expression) dans un texte normalisé, en respectant les limites de mot et le pluriel
function wordInText(hay, word){
  const w = norm(word); if (!w) return false;
  let from = 0;
  while (true){
    const i = hay.indexOf(w, from);
    if (i < 0) return false;
    const before = i === 0 ? "" : hay.charAt(i - 1);
    const after = hay.charAt(i + w.length);
    const okBefore = !before || !/[a-z0-9]/.test(before);
    const okAfter = !after || !/[a-z0-9]/.test(after) || after === "s" || after === "x";
    if (okBefore && okAfter) return true;
    from = i + 1;
  }
}
function tastingAromaText(t){
  return norm([(t.aromas || []).join(", "), t.nose_notes, t.palate_notes, t.comment].filter(Boolean).join(" | "));
}
function tastingHasProfile(t){ return t && [t.onctuosite, t.fraicheur, t.tanins].some(v => v !== null && v !== undefined && !isNaN(Number(v))); }
// Profil du vin : celui de sa meilleure dégustation qui en a un, sinon de la dernière qui en a un, sinon neutre (5/10)
function wishWineProfile(w){
  const ts = wineTastings(w).slice().sort((a, b) => overall(b) - overall(a) || String(b.date || "").localeCompare(String(a.date || "")) || (Number(b.id) - Number(a.id)));
  const t = ts.find(tastingHasProfile);
  const has = !!t;
  const v = (key) => (has && t[key] !== null && t[key] !== undefined && !isNaN(Number(t[key]))) ? Number(t[key]) : 5;
  return { onctuosite: v("onctuosite"), fraicheur: v("fraicheur"), tanins: v("tanins"), has };
}
// Contexte « Selon mes envies » à partir du formulaire de la fenêtre modale
function wishCtx(){
  const fam = AROMA_BY_ID[wishAnswers.aromas[0]] || AROMA_FAMILIES[0];
  const st = WISH_STYLES.find(s => s.id === wishAnswers.style) || WISH_STYLES[WISH_STYLES.length - 1];
  const pairingTxt = norm(wishAnswers.pairing || "");
  const matchedPairings = pairingTxt ? WISH_PAIRINGS.filter(p => p.words.some(word => wordInText(pairingTxt, word))) : [];
  return { color: wishAnswers.color || "Tous", families: wishAnswers.aromas.map(id => AROMA_BY_ID[id]).filter(Boolean), style: st, pairingTxt, matchedPairings, fallback: !wishAnswers.aromas.length ? fam : null };
}
// Score d'un vin (déjà noté) pour les envies : 0..100 + raisons + détail par critère
function scoreWineForWish(w, ctx){
  const ts = wineTastings(w);
  if (!ts.length) return null;
  if (ctx.color !== "Tous" && w.color !== ctx.color) return null;
  const best = wineBestTasting(w);
  const noteScore = Math.min(20, Math.max(0, overall(best))) / 20;
  // 1) Arômes : familles trouvées dans les textes de dégustation
  const texts = ts.map(tastingAromaText).join(" | ");
  const foundFamilies = [], wantedFamilies = ctx.families.slice();
  let aromaScore = 0, aromaDetail = "";
  if (wantedFamilies.length){
    wantedFamilies.forEach(f => { if (f.words.some(word => wordInText(texts, word))) foundFamilies.push(f); });
    aromaScore = foundFamilies.length / wantedFamilies.length;
    aromaDetail = foundFamilies.length
      ? "Arômes trouvés : " + foundFamilies.map(f => f.ico + " " + f.label).join(", ") + (foundFamilies.length < wantedFamilies.length ? " (manque : " + wantedFamilies.filter(f => foundFamilies.indexOf(f) < 0).map(f => f.label).join(", ") + ")" : "")
      : "Aucun des arômes souhaités n’est ressorti dans vos fiches de dégustation";
  } else {
    // Aucune famille cochée : on valorise les vins dont la fiche décrit des arômes
    aromaScore = (best.aromas && best.aromas.length) || norm(best.nose_notes || "").trim() ? 0.6 : 0.35;
    aromaDetail = "Aucun arôme précis demandé — les fiches qui décrivent les arômes sont favorisées";
  }
  // 2) Style : proximité du profil du vin avec le profil cible (écart moyen ramené sur 10)
  const prof = wishWineProfile(w);
  let styleScore, styleDetail = "";
  if (ctx.style.target){
    // Un seul axe fraîcheur ↔ onctuosité : on compare la fraîcheur (l'onctuosité en découle), plus les tanins pour un rouge
    const keys = ["fraicheur"].concat(w.color === "Rouge" ? ["tanins"] : []);
    let sum = 0;
    keys.forEach(k => { sum += Math.abs(prof[k] - ctx.style.target[k]); });
    styleScore = Math.max(0, 1 - (sum / keys.length) / 10);
    if (!prof.has) styleDetail = "Profil non renseigné dans les fiches — estimé neutre (5/10)";
    else styleDetail = "Profil : fraîcheur " + prof.fraicheur.toFixed(1) + " (onctuosité " + (10 - prof.fraicheur).toFixed(1) + ")" + (w.color === "Rouge" ? ", tanins " + prof.tanins.toFixed(1) : "");
  } else {
    styleScore = 0.5;
    styleDetail = "Style libre";
  }
  // 3) Accord mets & vins : mots reconnus dans l'accord ou le texte des fiches, ou couleur conseillée
  let accordScore = 0.5, accordDetail = "Aucun accord précisé — neutre";
  if (ctx.pairingTxt){
    if (ctx.matchedPairings.length){
      const p = ctx.matchedPairings[0];
      const bestTxt = norm([best.pairing, best.comment, best.palate_notes, best.nose_notes].filter(Boolean).join(" | "));
      const allTxt = norm(ts.map(t => [t.pairing, t.comment, t.palate_notes].filter(Boolean).join(" ")).join(" | "));
      const inPairing = p.words.some(word => wordInText(bestTxt, word)) || (best.pairing && wordInText(norm(ctx.pairingTxt), norm(best.pairing)) && norm(best.pairing).length > 4);
      const inAll = p.words.some(word => wordInText(allTxt, word));
      const colorOk = p.colors.indexOf(w.color) >= 0;
      accordScore = (inPairing ? 1 : inAll ? 0.7 : 0.2) * 0.5 + (colorOk ? 1 : 0.25) * 0.5;
      accordDetail = "Accord « " + p.label + " » : " + (inPairing ? "cité dans votre fiche" : inAll ? "évoqué dans une fiche" : "pas cité dans vos fiches") + (colorOk ? " • " + w.color + " conseillé" : " • " + w.color + " peu adapté");
    } else {
      // Texte libre non reconnu : on compare les mots saisis (3 lettres et +) aux accords / commentaires des fiches
      const words = norm(ctx.pairingTxt).split(/[^a-z0-9]+/).filter(x => x.length >= 3);
      const allTxt = norm(ts.map(t => [t.pairing, t.comment, t.palate_notes, t.nose_notes].filter(Boolean).join(" ")).join(" | "));
      const hits = words.filter(x => wordInText(allTxt, x));
      accordScore = words.length ? 0.25 + 0.75 * hits.length / words.length : 0.5;
      accordDetail = hits.length ? "Vos fiches mentionnent : " + hits.join(", ") : "Aucune mention de « " + wishAnswers.pairing.trim() + " » dans vos fiches";
    }
  }
  // Raisons lisibles (max 3) pour la carte du résultat
  const reasons = [];
  if (ctx.families.length && foundFamilies.length) reasons.push("Arômes : " + foundFamilies.map(f => f.label).join(", "));
  if (ctx.style.target && prof.has && styleScore >= 0.66) reasons.push("Style " + ctx.style.label.toLowerCase() + " : " + styleDetail);
  if (ctx.pairingTxt && ctx.matchedPairings.length && accordScore >= 0.5) reasons.push("Accord : " + accordDetail);
  if (noteScore >= 0.8) reasons.push("Très bien noté : " + fmtScore(overall(best)) + "/20");
  return {
    wine: w, best, profile: prof,
    noteScore, aromaScore, styleScore, accordScore,
    total: WISH_WEIGHTS.aromes * aromaScore + WISH_WEIGHTS.style * styleScore + WISH_WEIGHTS.accord * accordScore + WISH_WEIGHTS.note * noteScore,
    foundFamilies, wantedFamilies, colors: ctx.color, bestPairing: best.pairing || "", reasons,
    details: {
      aromes: aromaDetail,
      style: styleDetail,
      accord: accordDetail,
      note: "Meilleure note : " + fmtScore(overall(best)) + "/20" + (wineTastings(w).length > 1 ? " (" + plural(wineTastings(w).length, "dégustation") + ")" : ""),
    },
  };
}
function computeWishResults(){
  const ctx = wishCtx();
  const list = (state.wines || []).filter(w => wineTastings(w).length > 0).map(w => scoreWineForWish(w, ctx)).filter(Boolean);
  list.sort((a, b) => b.total - a.total || overall(b.best) - overall(a.best) || String(a.wine.name).localeCompare(String(b.wine.name), "fr"));
  return { ctx, list };
}
function wishWineCount(ctx){ return (state.wines || []).filter(w => wineTastings(w).length > 0 && (ctx.color === "Tous" || w.color === ctx.color)).length; }
function wishPct(x){ return Math.round(Math.min(100, Math.max(0, x))); }
function wishCriterionBar(label, score, detail, cls){
  const pct = wishPct(score * 100);
  return '<div class="wr-crit"><div class="wr-crit-head"><span>' + label + '</span><b>' + pct + ' %</b></div><div class="wr-crit-bar"><span class="wr-crit-fill ' + cls + '" style="width:' + pct + '%"></span></div><span class="wr-crit-detail">' + esc(detail) + '</span></div>';
}
function renderWishModal(){
  const body = $("#wishBody"); if (!body) return;
  const totalSteps = 4;
  if (wishStep < totalSteps){
    // ----- Questionnaire -----
    let qHtml = "", opts = "", canNext = true, nextLabel = "Voir le résultat →";
    if (wishStep === 0){
      qHtml = '<span class="wish-q-kicker">Étape 1 sur 4</span><h4 class="wish-q">Quelle couleur de vin ?</h4>';
      const colors = [["Tous", "Peu importe", "✨", "Toutes les couleurs"], ["Rouge", "Rouge", "🍷", "Puissant ou fruité"], ["Blanc", "Blanc", "🥂", "Vif ou gras"], ["Rosé", "Rosé", "🌸", "Frais et léger"], ["Orange", "Orange", "🍊", "Ambré et gourmand"], ["Pétillant", "Pétillant", "🍾", "Bulles et fête"]];
      opts = colors.map(c => '<button type="button" class="wish-opt' + (wishAnswers.color === c[0] ? " active" : "") + '" data-wish-set="color" data-value="' + c[0] + '"><span class="wo-ico">' + c[2] + '</span><b>' + c[1] + '</b><span class="wo-sub">' + c[3] + '</span></button>').join("");
    } else if (wishStep === 1){
      qHtml = '<span class="wish-q-kicker">Étape 2 sur 4</span><h4 class="wish-q">Quels arômes vous font envie ? <small>plusieurs choix possibles</small></h4>';
      opts = AROMA_FAMILIES.map(f => '<button type="button" class="wish-opt wish-opt-chip' + (wishAnswers.aromas.indexOf(f.id) >= 0 ? " active" : "") + '" data-wish-toggle="' + f.id + '" aria-pressed="' + (wishAnswers.aromas.indexOf(f.id) >= 0 ? "true" : "false") + '"><span class="wo-ico">' + f.ico + '</span><b>' + f.label + '</b></button>').join("");
    } else if (wishStep === 2){
      qHtml = '<span class="wish-q-kicker">Étape 3 sur 4</span><h4 class="wish-q">Quel style de vin recherchez-vous ?</h4>';
      opts = WISH_STYLES.map(s => '<button type="button" class="wish-opt' + (wishAnswers.style === s.id ? " active" : "") + '" data-wish-set="style" data-value="' + s.id + '"><span class="wo-ico">' + s.ico + '</span><b>' + s.label + '</b><span class="wo-sub">' + s.sub + '</span></button>').join("");
    } else {
      qHtml = '<span class="wish-q-kicker">Étape 4 sur 4</span><h4 class="wish-q">Avec quoi allez-vous le boire ? <small>facultatif</small></h4>';
      opts = '<div class="wish-pairing-input"><span class="search-icon">🍽️</span><input id="wishPairing" type="text" placeholder="Ex. viande rouge, poisson grillé, fromages, apéritif…" value="' + esc(wishAnswers.pairing) + '" autocomplete="off" maxlength="80"></div>'
        + '<div class="wish-quick-pair">' + WISH_PAIRINGS.map(p => '<button type="button" class="chip-toggle" data-wish-pairing="' + p.id + '">' + p.ico + ' ' + p.label + '</button>').join("") + '</div>'
        + '<p class="hint">Vous pouvez écrire librement ou toucher une proposition. Laissez vide si vous ne savez pas.</p>';
    }
    const ctxPreview = wishCtx();
    const avail = wishWineCount(ctxPreview);
    const rec = [];
    if (wishStep === 0) rec.push("<b>Rappel :</b> seuls les vins que vous avez déjà dégustés et notés peuvent être conseillés — c’est ce qui permet de savoir s’ils correspondent à vos envies.");
    if (wishStep >= 1) rec.push("Couleur : <b>" + (wishAnswers.color === "Tous" ? "peu importe" : wishAnswers.color) + "</b>");
    if (wishStep >= 2) rec.push("Arômes : <b>" + (wishAnswers.aromas.length ? wishAnswers.aromas.map(id => AROMA_BY_ID[id] ? AROMA_BY_ID[id].label : id).join(", ") : "peu importe") + "</b>");
    if (wishStep >= 3) rec.push("Style : <b>" + (WISH_STYLES.find(s => s.id === wishAnswers.style) || {}).label + "</b>");
    let foot = '';
    if (wishStep > 0) foot += '<button type="button" class="btn btn-ghost" data-wish-nav="back">← Retour</button>';
    foot += '<span class="wish-count">' + (avail ? plural(avail, "vin") + " déjà noté" + (avail > 1 ? "s" : "") + " à comparer" : "Aucun vin déjà noté pour ces critères") + '</span>';
    if (wishStep < 3){
      foot += '<button type="button" class="btn btn-primary" data-wish-nav="next">Suivant →</button>';
    } else {
      foot += '<button type="button" class="btn btn-gold" data-wish-nav="go">' + nextLabel + '</button>';
    }
    body.innerHTML = qHtml
      + '<div class="wish-opts' + (wishStep === 1 ? " wish-opts-chips" : "") + '">' + opts + '</div>'
      + '<div class="wish-recap">' + rec.map(r => '<span>' + r + '</span>').join("") + '</div>'
      + '<div class="wish-foot">' + foot + '</div>';
    bindWishStep();
    return;
  }
  // ----- Résultats -----
  const res = wishResults || computeWishResults();
  wishResults = res;
  const { ctx, list } = res;
  const recap = [];
  recap.push("🎨 " + (ctx.color === "Tous" ? "Toutes couleurs" : ctx.color));
  recap.push("🌸 " + (ctx.families.length ? ctx.families.map(f => f.label).join(", ") : "Arômes : peu importe"));
  recap.push("✨ " + ctx.style.label);
  if (ctx.pairingTxt) recap.push("🍽️ " + wishAnswers.pairing.trim());
  if (!list.length){
    const anyRated = (state.wines || []).some(w => wineTastings(w).length > 0);
    body.innerHTML = '<div class="wish-recap">' + recap.map(r => '<span>' + esc(r) + '</span>').join("") + '</div>'
      + '<div class="wish-empty"><span class="wish-empty-ico">' + (anyRated ? "🔍" : "📖") + '</span><b>' + (anyRated ? "Aucun vin déjà noté ne correspond à ces critères." : "Aucun vin noté pour l’instant.") + '</b>'
      + '<p class="hint">' + (anyRated ? "Essayez une autre couleur, ou retirez une envie pour élargir la recherche." : "« Selon mes envies » s’appuie sur vos fiches de dégustation : notez d’abord quelques vins dans l’onglet Déguster, puis revenez.") + '</p>'
      + '<div class="actions-row"><button type="button" class="btn btn-ghost" data-wish-nav="back">← Modifier mes envies</button><button type="button" class="btn btn-primary" data-goto="tasting" data-wish-goto="tasting">👃 Aller noter un vin</button></div></div>';
    bindWishStep();
    return;
  }
  const top = list[0];
  const minShow = 25;
  const rest = wishShowAll ? list.slice(1) : list.slice(1).filter(r => r.total >= minShow);
  const hiddenCount = list.length - 1 - rest.length;
  const ring = Math.round(top.total * 10) / 10;
  const pct = wishPct(top.total);
  const w = top.wine;
  let html = '<div class="wish-recap">' + recap.map(r => '<span>' + esc(r) + '</span>').join("") + '</div>';
  html += '<div class="wish-best">'
    + '<div class="wish-best-head"><span class="wish-best-kicker">🥇 Notre meilleure proposition</span><span class="wish-best-pct" title="Correspondance globale">' + pct + ' %<small>de correspondance</small></span></div>'
    + '<div class="wish-best-main">' + bottleSVG(w, 92)
    + '<div class="wish-best-info"><b class="wish-best-name">' + esc(w.name) + ' ' + esc(String(w.vintage || "")) + '</b>'
    + '<span class="wish-best-sub">' + esc([w.color, w.region, w.producer].filter(Boolean).join(" · ")) + '</span>'
    + '<span class="wish-best-note">⭐ ' + fmtScore(overall(top.best)) + '/20 à votre dernière meilleure dégustation' + (top.best.date ? ' (' + esc(top.best.date) + ')' : "") + '</span>'
    + '<div class="wish-reasons">' + top.reasons.map(r => '<span>✓ ' + esc(r) + '</span>').join("") + '</div></div></div>'
    + '<div class="wish-crits">'
    + wishCriterionBar("🌸 Arômes", top.aromaScore, top.details.aromes, "c-aromes")
    + wishCriterionBar("✨ Style", top.styleScore, top.details.style, "c-style")
    + wishCriterionBar("🍽️ Accord", top.accordScore, top.details.accord, "c-accord")
    + wishCriterionBar("⭐ Note", top.noteScore, top.details.note, "c-note")
    + '</div>'
    + '<div class="wish-best-actions"><button type="button" class="btn btn-primary" data-wish-view="' + w.id + '">📖 Voir la fiche</button>'
    + (w.quantity > 0 ? '<button type="button" class="btn btn-locate" data-situate="' + w.id + '">📍 Situer</button><button type="button" class="btn btn-ghost" data-taste="' + w.id + '">👃 Noter</button>' : '<span class="muted">Hors stock — à racheter pour le déguster à nouveau</span>')
    + '</div></div>';
  if (rest.length){
    html += '<h4 class="wish-others-title">Les autres correspondances</h4><div class="wish-others">' + rest.map(r => {
      const rw = r.wine, rp = wishPct(r.total);
      return '<div class="wish-other"><span class="wish-other-dot ' + colorClass(rw.color) + '">' + esc((rw.name || "?").trim().charAt(0).toUpperCase()) + '</span>'
        + '<span class="wish-other-main"><b>' + esc(rw.name) + ' ' + esc(String(rw.vintage || "")) + '</b><span class="muted">' + esc([rw.color, rw.region, "meilleure note " + fmtScore(overall(r.best)) + "/20"].filter(Boolean).join(" · ")) + '</span>'
        + '<span class="wr-crit-detail">' + esc(r.reasons[0] || "Correspondance partielle à vos envies") + '</span></span>'
        + '<span class="wish-other-pct">' + rp + ' %</span>'
        + '<span class="wish-other-actions"><button type="button" class="btn btn-ghost btn-sm" data-wish-view="' + rw.id + '">📖 Fiche</button>' + (rw.quantity > 0 ? '<button type="button" class="btn btn-ghost btn-sm" data-situate="' + rw.id + '">📍</button>' : '') + '</span></div>';
    }).join("") + '</div>';
    if (hiddenCount > 0){
      html += '<button type="button" class="btn btn-ghost btn-sm wish-show-all" data-wish-nav="all">Afficher les ' + hiddenCount + ' autre' + (hiddenCount > 1 ? 's' : '') + ' vin' + (hiddenCount > 1 ? 's' : '') + ' noté' + (hiddenCount > 1 ? 's' : '') + ' (correspondance faible)</button>';
    }
  } else if (!wishShowAll && list.length > 1){
    html += '<p class="hint wish-none-other">Les autres vins notés correspondent à moins de ' + minShow + ' % : ils ne sont pas affichés.</p>';
  }
  html += '<div class="wish-foot"><button type="button" class="btn btn-ghost" data-wish-nav="back">← Modifier mes envies</button><button type="button" class="btn btn-ghost" data-wish-nav="restart">↺ Recommencer</button></div>';
  body.innerHTML = html;
  bindWishStep();
  // le pourcentage du meilleur vin est aussi lisible dans le titre (accessibilité)
  const b = body.querySelector(".wish-best-pct"); if (b) b.setAttribute("aria-label", "Correspondance " + pct + " pour cent");
}
function bindWishStep(){
  const body = $("#wishBody"); if (!body) return;
  $$("#wishBody [data-wish-set]").forEach(b => b.onclick = ()=>{ wishAnswers[b.dataset.wishSet] = b.dataset.value; wishShowAll = false; wishResults = null; renderWishModal(); });
  $$("#wishBody [data-wish-toggle]").forEach(b => b.onclick = ()=>{
    const id = b.dataset.wishToggle, i = wishAnswers.aromas.indexOf(id);
    if (i >= 0) wishAnswers.aromas.splice(i, 1); else wishAnswers.aromas.push(id);
    wishShowAll = false; wishResults = null; renderWishModal();
  });
  $$("#wishBody [data-wish-pairing]").forEach(b => b.onclick = ()=>{
    const p = PAIRING_BY_ID[b.dataset.wishPairing]; if (!p) return;
    const inp = $("#wishPairing");
    wishAnswers.pairing = inp ? (inp.value || "").trim() : "";
    if (!wishAnswers.pairing) wishAnswers.pairing = p.label;
    else if (!norm(wishAnswers.pairing).includes(norm(p.label))) wishAnswers.pairing = wishAnswers.pairing + ", " + p.label.toLowerCase();
    wishResults = null;
    renderWishModal();
    const again = $("#wishPairing"); if (again){ try{ again.focus(); const v = again.value; again.value = ""; again.value = v; }catch(e){} }
  });
  const pin = $("#wishPairing");
  if (pin){
    pin.addEventListener("input", ()=>{ wishAnswers.pairing = pin.value; wishResults = null; });
    pin.addEventListener("keydown", (e)=>{ if (e.key === "Enter"){ e.preventDefault(); wishAnswers.pairing = pin.value; wishStep = 4; wishResults = computeWishResults(); wishShowAll = false; renderWishModal(); } });
  }
  $$("#wishBody [data-wish-nav]").forEach(b => b.onclick = ()=>{
    const act = b.dataset.wishNav;
    if (act === "back"){ if (wishStep > 0){ wishStep--; if (wishStep < 4) wishResults = null; renderWishModal(); } }
    else if (act === "next"){ wishStep = Math.min(4, wishStep + 1); wishResults = null; renderWishModal(); }
    else if (act === "go"){ const pinEl = $("#wishPairing"); if (pinEl) wishAnswers.pairing = pinEl.value; wishStep = 4; wishResults = computeWishResults(); wishShowAll = false; renderWishModal(); }
    else if (act === "restart"){ wishStep = 0; wishAnswers = { color: "Tous", aromas: [], style: "Peu importe", pairing: "" }; wishResults = null; wishShowAll = false; renderWishModal(); }
    else if (act === "all"){ wishShowAll = true; renderWishModal(); }
  });
  $$("#wishBody [data-wish-goto]").forEach(b => b.onclick = ()=>{ closeWishModal(); setTab(b.dataset.wishGoto); });
  $$("#wishBody [data-wish-view]").forEach(b => b.onclick = ()=> openWishWine(Number(b.dataset.wishView)));
  // boutons data-situate / data-taste éventuels dans la fenêtre (déjà liés par bindStockActions au rendu complet)
  $$("#wishBody [data-situate]").forEach(b => b.onclick = ()=>{ closeWishModal(); locateWine(Number(b.dataset.situate)); });
  $$("#wishBody [data-taste]").forEach(b => b.onclick = ()=>{ closeWishModal(); openTastingForWine(Number(b.dataset.taste)); setTab("tasting"); });
}
// « Voir la fiche » : ouvre l'onglet Déguster sur le groupe du vin, déplié et amené à l'écran
function openWishWine(id){
  const w = state.wines.find(x => x.id === Number(id)); if (!w) return;
  closeWishModal();
  tastingSearchTerm = "";
  const tsi = $("#tastingSearch"); if (tsi) tsi.value = "";
  const k = "w:" + w.id;
  openTastingGroups.add(k);
  tastingInitDone = true;
  setTab("tasting");
  renderTastingHistory();
  const el = document.querySelector('#tastingHistory [data-toggle-group="' + k.replace(/"/g, '\\"') + '"]');
  if (el && el.scrollIntoView){ try{ el.scrollIntoView({ block: "center", behavior: "smooth" }); }catch(e){} }
  toast("Fiche de « " + w.name + " »");
}
function openWishModal(){
  const md = $("#wishModal"); if (!md) return;
  wishStep = 0; wishResults = null; wishShowAll = false;
  // garde les réponses précédentes (pratique pour ajuster), mais repart de l'étape 1
  if (!wishAnswers || !wishAnswers.color) wishAnswers = { color: "Tous", aromas: [], style: "Peu importe", pairing: "" };
  md.hidden = false;
  syncBodyScroll();
  renderWishModal();
}
function closeWishModal(){
  const md = $("#wishModal"); if (!md) return;
  md.hidden = true;
  syncBodyScroll();
}
// Bloque le défilement de la page tant qu'une fenêtre (modale) est ouverte
function syncBodyScroll(){
  const open = ["#wishModal", "#notesModal", "#rebuyModal", "#tastePicker", "#photoLightbox", "#tour", "#originModal", "#ficheModal", "#gardeModal", "#webWineModal", "#wineSheet", "#tempModal"].some(sel => { const el = $(sel); return el && !el.hidden; });
  document.body.classList.toggle("no-scroll", open);
}
// ================= Fenêtre « Notes de dégustation » (accès depuis le Stock) =================
function openNotesModal(id){
  const w = state.wines.find(x => x.id === Number(id)); if (!w) return;
  notesWineId = w.id;
  const md = $("#notesModal"); if (!md) return;
  md.hidden = false;
  renderNotesModal();
  syncBodyScroll();
  const body = $("#notesBody"); if (body) body.scrollTop = 0;
}
function closeNotesModal(){
  const md = $("#notesModal"); if (!md) return;
  md.hidden = true; notesWineId = null;
  syncBodyScroll();
}
function renderNotesModal(){
  const w = state.wines.find(x => x.id === notesWineId); if (!w) return;
  const title = $("#notesTitle"); if (title) title.textContent = (w.name || "Vin") + (w.vintage ? " " + w.vintage : "");
  const body = $("#notesBody"); if (!body) return;
  const ts = wineTastings(w).slice().sort((a,b)=> String(b.date || "").localeCompare(String(a.date || "")) || (Number(b.id) - Number(a.id)));
  const best = wineBestTasting(w);
  if (!ts.length){
    body.innerHTML = '<div class="tasting-empty"><div class="tasting-empty-ico">📖</div><p><b>Aucune dégustation pour ce vin pour le moment.</b></p><p class="hint">Notez-le dans l’onglet Déguster : œil, nez et bouche sur 20. Sa fiche apparaîtra ici.</p></div>'
      + '<div class="notes-actions"><button type="button" class="btn btn-primary" data-notes-open-tasting="' + w.id + '">👃 Ouvrir dans Déguster</button><button type="button" class="btn btn-ghost" data-notes-close="1">Fermer</button></div>';
  } else {
    let html = '<div class="notes-summary">'
      + '<div class="notes-sum-item"><small>Dégustations</small><b>' + ts.length + '</b></div>'
      + '<div class="notes-sum-item"><small>Meilleure note</small><b>' + fmtScore(overall(best)) + '<span>/20</span></b></div>'
      + (ts.length > 1 ? '<div class="notes-sum-item"><small>Dernière note</small><b>' + fmtScore(overall(ts[0])) + '<span>/20</span></b></div>' : "")
      + '<div class="notes-sum-item"><small>Stock</small><b class="notes-sum-stock">' + (w.quantity > 0 ? w.quantity + (w.quantity > 1 ? " bouteilles" : " bouteille") : "Hors stock") + '</b></div>'
      + '</div>';
    ts.forEach(function(t){
      const hasProfile = [t.onctuosite, t.fraicheur, t.tanins].some(v => v !== null && v !== undefined);
      const rows = [];
      const aromas = Array.isArray(t.aromas) ? t.aromas.join(", ") : (t.aromas || "");
      if (aromas) rows.push(["🌸 Arômes", aromas]);
      if (t.visual_notes) rows.push(["👁️ Œil", t.visual_notes]);
      if (t.nose_notes) rows.push(["👃 Nez", t.nose_notes]);
      if (t.palate_notes) rows.push(["👅 Bouche", t.palate_notes]);
      if (t.comment) rows.push(["💬 Commentaire", "« " + t.comment + " »"]);
      if (t.pairing) rows.push(["🍽️ Accord mets & vins", t.pairing]);
      let h = '<article class="note-item">'
        + '<div class="note-item-top"><span class="note-date">📅 ' + esc(t.date || "Date inconnue") + '</span>'
        + '<span class="tc-score" title="Note globale sur 20">' + fmtScore(overall(t)) + '<small>/20</small></span></div>'
        + '<div class="note-item-subs"><span>👁️ Œil <b>' + fmtScore(t.visual) + '/3</b></span><span>👃 Nez <b>' + fmtScore(t.nose) + '/7</b></span><span>👅 Bouche <b>' + fmtScore(t.palate) + '/10</b></span></div>';
      if (hasProfile) h += '<div class="profile-chips">' + tastingProfileChip("Onctuosité", t.onctuosite, "o") + tastingProfileChip("Fraîcheur", t.fraicheur, "f") + tastingProfileChip("Tanins", t.tanins, "t") + '</div>';
      if (rows.length) h += '<dl class="note-rows">' + rows.map(r => '<div class="note-row"><dt>' + r[0] + '</dt><dd>' + esc(r[1]) + '</dd></div>').join("") + '</dl>';
      if (t.photo) h += '<button type="button" class="tasting-photo note-photo" data-lightbox="' + esc(photoUrl(t.photo)) + '" data-caption="' + esc((t.wine_name || "") + " — " + (t.date || "")) + '" title="Agrandir la photo" aria-label="Agrandir la photo"><img src="' + photoUrl(t.photo) + '" alt="Photo de ' + esc(t.wine_name || "") + '" loading="lazy"></button>';
      h += '</article>';
      html += h;
    });
    html += '<div class="notes-actions"><button type="button" class="btn btn-primary" data-notes-open-tasting="' + w.id + '">👃 Ouvrir dans Déguster</button><button type="button" class="btn btn-ghost" data-notes-close="1">Fermer</button></div>';
    body.innerHTML = html;
  }
  $$("#notesBody [data-notes-open-tasting]").forEach(b => b.onclick = ()=>{ const id = Number(b.dataset.notesOpenTasting); closeNotesModal(); openWishWine(id); });
  $$("#notesBody [data-notes-close]").forEach(b => b.onclick = closeNotesModal);
  $$("#notesBody [data-lightbox]").forEach(b => b.onclick = ()=> openLightbox(b.dataset.lightbox, b.dataset.caption || ""));
}

// ================= Fenêtre « J'ai racheté une bouteille » (prix, lieu, date du dernier achat) =================
function todayISO(){ const d = new Date(); const p = n => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); }
function openRebuyModal(id){
  const w = state.wines.find(x => x.id === Number(id)); if (!w) return;
  const md = $("#rebuyModal"); if (!md) return;
  rebuyWineId = w.id;
  const sub = $("#rebuySub");
  if (sub) sub.innerHTML = '<b>' + esc(w.name + (w.vintage ? " " + w.vintage : "")) + '</b> — indiquez le prix, le lieu et la date de cet achat : ils seront retenus comme « dernier achat » quand la bouteille ne sera plus en stock.';
  const pr = $("#rbPrice"); if (pr) pr.value = Number(w.price) > 0 ? w.price : "";
  const wh = $("#rbWhere"); if (wh) wh.value = w.bought_where || "";
  const dt = $("#rbDate"); if (dt) dt.value = todayISO();
  md.hidden = false; syncBodyScroll();
  if (pr) setTimeout(()=>{ try{ pr.focus(); pr.select(); }catch(e){} }, 40);
}
function closeRebuyModal(){
  const md = $("#rebuyModal"); if (!md) return;
  md.hidden = true; rebuyWineId = null;
  syncBodyScroll();
}


// ================= Thèmes visuels =================
const THEMES = [
  { id: "bordeaux", name: "Bordeaux classique", sub: "Le rouge profond d’origine, chic et chaleureux", accent: "#5c1226", accent2: "#b08d45", bg: "#f8f3ea" },
  { id: "ivoire", name: "Or & Ivoire", sub: "Clair et lumineux, rehaussé d’or", accent: "#8a6a2a", accent2: "#c9a55a", bg: "#fbf8f1" },
  { id: "provence", name: "Rosé & Olivier", sub: "Doux, frais, esprit Méditerranée", accent: "#9d4a5e", accent2: "#6f8a4e", bg: "#fbf5f2" },
  { id: "emeraude", name: "Forêt & Cuivre", sub: "Vert profond et reflets cuivrés", accent: "#1f4a3a", accent2: "#c0803f", bg: "#f3f5ef" },
  { id: "nuit", name: "Nuit & Champagne", sub: "Thème sombre, élégant en soirée", accent: "#c9a55a", accent2: "#e6c987", bg: "#15121a", dark: true },
];
function currentThemeId(){
  const t = document.documentElement.getAttribute("data-theme");
  return THEMES.some(x => x.id === t) ? t : "bordeaux";
}
function applyTheme(id, silent){
  if (!THEMES.some(x => x.id === id)) id = "bordeaux";
  if (id === "bordeaux") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", id);
  try{ localStorage.setItem("wm-theme", id); }catch(e){}
  renderThemeGrid();
  if (!silent){ const th = THEMES.find(x => x.id === id); toast("Thème « " + th.name + " » appliqué 🎨"); }
}
function renderThemeGrid(){
  const grid = $("#themeGrid"); if (!grid) return;
  const cur = currentThemeId();
  const th = THEMES.find(x => x.id === cur) || THEMES[0];
  const label = $("#themeCurrent"); if (label) label.textContent = "Actuel : " + th.name;
  grid.innerHTML = THEMES.map(t =>
    '<button type="button" role="radio" aria-checked="' + (t.id === cur ? "true" : "false") + '" class="theme-card' + (t.id === cur ? " active" : "") + '" data-theme-id="' + t.id + '" style="--sw-accent:' + t.accent + ';--sw-accent2:' + t.accent2 + ';--sw-bg:' + t.bg + '">'
    + '<span class="theme-preview"><span class="tp-side"></span><span class="tp-body"><span class="tp-line tp-line-1"></span><span class="tp-line tp-line-2"></span><span class="tp-pill tp-pill-1"></span><span class="tp-pill tp-pill-2"></span></span></span>'
    + '<span class="theme-info"><b>' + esc(t.name) + (t.dark ? ' <span class="theme-dark-tag">sombre</span>' : "") + '</b><span>' + esc(t.sub) + '</span></span>'
    + '<span class="theme-check" aria-hidden="true">✓</span></button>').join("");
  $$("#themeGrid .theme-card").forEach(b => b.onclick = ()=> applyTheme(b.dataset.themeId));
}

// ================= Mises à jour =================
const UPDATE_REPO = "TSENayrode/wine-manager";
const APK_ANDROID_URL = "https://github.com/TSENayrode/wine-manager/releases/latest/download/WineManager-android.apk";
// Vrai dans l’application empaquetée avec Capacitor (Android/iOS), faux dans le navigateur/PWA ou sur PC.
function estApplicationAndroid(){
  try{
    const cap = window.Capacitor;
    if (!cap) return false;
    if (typeof cap.isNativePlatform === "function" && cap.isNativePlatform()) return true;
    if (typeof cap.getPlatform === "function"){
      const p = cap.getPlatform();
      return p === "android" || p === "ios";
    }
    return false;
  }catch(e){ return false; }
}
// Vrai dans l’APK Android récente : le pont natif window.WMUpdate (MainActivity.java) sait télécharger
// la nouvelle APK et ouvrir l’écran d’installation Android. Faux dans le navigateur/PWA et sur PC.
function estApkAndroid(){
  return estApplicationAndroid() && !!window.WMUpdate && typeof window.WMUpdate.installer === "function";
}
// Vrai sur iPhone / iPad / iPod (Safari ou PWA), y compris l’iPadOS qui se présente comme un Mac tactile.
function estAppareilIOS(){
  try{
    const ua = (navigator && navigator.userAgent) || "";
    if (/iPhone|iPad|iPod/i.test(ua)) return true;
    if (/Macintosh/i.test(ua) && Number(navigator.maxTouchPoints) > 1) return true;
  }catch(e){}
  return false;
}
// Recherche web et import de page : désactivés sur iPhone/iPad (Safari/PWA), car ces navigateurs bloquent
// la lecture des autres sites (CORS) et la recherche n’y sert donc à rien. Ils restent actifs sur ordinateur
// (serveur Rust), sur Android (navigateur ou APK) et dans une éventuelle application native iOS.
function importWebDisponible(){
  return !(estAppareilIOS() && !estApplicationAndroid());
}
// Sur iPhone/iPad : la carte « Importer depuis le web » de l’onglet Ajouter explique l’indisponibilité.
function configurerImportWebIOS(){
  if (importWebDisponible()) return;
  const card = $("#importCard"); if (!card) return;
  card.innerHTML = '<div class="card-head"><h3>🌐 Importer depuis le web</h3><span class="muted">Indisponible sur iPhone et iPad</span></div>'
    + '<p class="hint">La recherche et l’import depuis le web ne sont pas proposés sur iPhone et iPad : Safari bloque la lecture des autres sites. Renseignez le vin avec le formulaire ci-dessous, ou utilisez l’application Android (APK) qui propose la recherche web complète.</p>';
}
// Bandeau « Recherche web complète sur Android » (fenêtre Import web) et carte « Application Android » (Paramètres) :
// visibles uniquement dans la version navigateur/PWA, jamais sur PC (WM_STATIC absent) ni dans l’APK (natif).
function afficherTelechargementApk(){
  const visible = window.WM_STATIC === true && !estApplicationAndroid();
  ["#webApkBox", "#androidCard"].forEach(sel => {
    const el = $(sel); if (el) el.hidden = !visible;
  });
  if (visible){
    ["#webApkLink", "#androidApkLink"].forEach(sel => {
      const a = $(sel); if (a) a.href = APK_ANDROID_URL;
    });
    // Dans le navigateur, la recherche passe par l’API Wikipédia en français (pas DuckDuckGo/Brave/Bing).
    const hint = $("#webSearchHint");
    if (hint) hint.textContent = "La recherche interroge l’encyclopédie Wikipédia en français : une connexion Internet est nécessaire.";
  }
}
function setUpdateStatus(html, cls){
  const el = $("#updateStatus"); if (!el) return;
  el.innerHTML = html || "";
  el.className = "update-status" + (cls ? " " + cls : "");
}
function updateBadges(show){
  const nb = $("#navUpdateBadge"); if (nb) nb.hidden = !show;
  const sub = $("#sideUpdateBtn"); if (sub) sub.hidden = !show;
  const badge = $("#updateBadge"); if (badge) badge.hidden = !show;
  const btn = $("#updateInstallBtn"); if (btn) btn.hidden = !(show && pendingUpdate && pendingUpdate.url);
}
// Comparaison stricte de versions « v0.10.6 » / « 0.10.6 » : renvoie 1, 0 ou -1, ou null si l’une est illisible
// (jamais 0 par défaut : une version illisible ne doit pas être annoncée comme « à jour »).
function compareVersions(a, b){
  const parse = (s) => {
    const m = String(s == null ? "" : s).trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.(\d+))?$/i);
    return m ? [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0), Number(m[4] || 0)] : null;
  };
  const pa = parse(a), pb = parse(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 4; i++){ const d = pa[i] - pb[i]; if (d) return d > 0 ? 1 : -1; }
  return 0;
}
// Mise à jour intégrée possible : APK Android avec le pont natif window.WMUpdate, ou programme PC Windows (/api/version can_update).
function majIntegreeDisponible(){ return estApkAndroid() || (appCanUpdate && window.WM_STATIC !== true); }
function horodatage(ts){ try{ return new Date(ts).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); }catch(e){ return ""; } }
async function loadVersion(){
  try{
    const v = await api("/api/version");
    if (v && typeof v.can_update === "boolean") appCanUpdate = v.can_update;
    if (v && v.version){
      appVersion = v.version;
      const cur = $("#updateCurrent"); if (cur) cur.textContent = "v" + appVersion;
      const side = $("#sideVersion"); if (side) side.textContent = "v" + appVersion.split(".").slice(0, 2).join(".");
      const about = $("#aboutVersion"); if (about) about.textContent = "v" + appVersion;
    }
  }catch(e){}
}
async function checkForUpdates(manual, silent){
  if (updateCheckBusy) return;
  updateCheckBusy = true;
  if (!appVersion){ await loadVersion(); }
  const btn = $("#updateCheckBtn");
  const latestEl = $("#updateLatest");
  if (manual){ if (btn){ btn.disabled = true; btn.textContent = "Vérification…"; } setUpdateStatus("Recherche de la dernière version sur GitHub…", "pending"); }
  let ctrl = null, timer = null;
  try{
    if (typeof AbortController === "function"){ ctrl = new AbortController(); timer = setTimeout(() => { try{ ctrl.abort(); }catch(e){} }, 15000); }
    // ?t=… contourne tout cache HTTP (GitHub répond avec max-age=60) ; pas d’en-tête Cache-Control (préflight CORS).
    const res = await fetch("https://api.github.com/repos/" + UPDATE_REPO + "/releases/latest?t=" + Date.now(), {
      headers: { "Accept": "application/vnd.github+json" },
      cache: "no-store",
      signal: ctrl ? ctrl.signal : undefined
    });
    if (timer){ clearTimeout(timer); timer = null; }
    if (!res.ok) throw new Error("GitHub a répondu " + res.status);
    const rel = await res.json();
    const tag = String(rel.tag_name || rel.name || "").trim();
    if (!/^v?\d+(?:\.\d+){1,3}$/.test(tag)) throw new Error("Version publiée illisible");
    if (!appVersion) throw new Error("version installée inconnue");
    const cmp = compareVersions(tag, appVersion);
    if (cmp === null) throw new Error("version installée illisible");
    const apkAndroid = estApkAndroid();
    const asset = (rel.assets || []).find(a => a.name === (apkAndroid ? "WineManager-android.apk" : "WineManager.exe"));
    const lienRelease = rel.html_url || UPDATE_LATEST_URL;
    pendingUpdate = { tag, url: asset ? asset.browser_download_url : "", size: asset ? asset.size : 0, notes: lienRelease, date: rel.published_at || "", apk: apkAndroid };
    updateInfo.latest = tag; updateInfo.checkedAt = Date.now();
    if (latestEl) latestEl.textContent = tag + (asset ? " (" + (asset.size / 1048576).toFixed(1).replace(".", ",") + " Mo)" : "");
    if (cmp > 0){
      if (!asset){
        // Release plus récente mais fichier attendu absent : ne JAMAIS annoncer « à jour ».
        updateInfo.status = "manual";
        updateBadges(false);
        setUpdateStatus("🎉 La version <b>" + esc(tag) + "</b> est publiée (vous avez la " + esc(appVersion) + "), mais le fichier « " + (apkAndroid || estApplicationAndroid() ? "WineManager-android.apk" : "WineManager.exe") + " » n’y est pas joint. Téléchargez-la sur <a href=\"" + esc(lienRelease) + "\" target=\"_blank\" rel=\"noopener noreferrer\">GitHub Releases</a>.", "pending");
      } else if (!majIntegreeDisponible()){
        // Version mobile (PWA navigateur ou ancienne APK sans pont natif) : pas d’installation automatique, lien Releases.
        updateInfo.status = "manual";
        updateBadges(false);
        setUpdateStatus("🎉 La version <b>" + esc(tag) + "</b> est disponible (vous avez la " + esc(appVersion) + "). " + (estApplicationAndroid() ? "Téléchargez la nouvelle APK sur GitHub Releases, puis installez-la par-dessus : vos données restent dans l’application." : "La mise à jour automatique n’est pas disponible pour la version mobile : téléchargez la nouvelle version sur GitHub Releases, puis rechargez cette page. Vos données restent dans ce navigateur.") + " <a href=\"" + esc(UPDATE_LATEST_URL) + "\" target=\"_blank\" rel=\"noopener noreferrer\">Ouvrir GitHub Releases</a>", "ok");
      } else {
        updateInfo.status = "available";
        updateBadges(true);
        setUpdateStatus(apkAndroid
          ? "🎉 La version <b>" + esc(tag) + "</b> est disponible (vous avez la " + esc(appVersion) + "). Cliquez « Installer la mise à jour » : Wine Manager télécharge la nouvelle APK, puis Android propose de l’installer par-dessus. Vos données restent intactes."
          : "🎉 La version <b>" + esc(tag) + "</b> est disponible (vous avez la " + esc(appVersion) + "). Cliquez « Installer la mise à jour » : Wine Manager télécharge la nouvelle version, redémarre et vos données restent intactes.", "ok");
      }
    } else {
      updateInfo.status = "uptodate";
      pendingUpdate = null;
      updateBadges(false);
      setUpdateStatus("✅ Wine Manager est à jour (version " + esc(appVersion) + "). Dernière vérification : " + esc(horodatage(updateInfo.checkedAt)) + ".", "ok");
    }
  }catch(err){
    // Erreur toujours affichée (même en vérification automatique) : jamais « à jour » par défaut.
    updateInfo.status = "error";
    updateInfo.checkedAt = Date.now();
    updateBadges(false);
    const msg = ctrl && err && err.name === "AbortError" ? "délai dépassé" : (err && err.message ? err.message : "pas de connexion");
    setUpdateStatus("⚠️ Vérification impossible (" + esc(msg) + "). Vérifiez votre connexion Internet, puis réessayez. Vous pouvez aussi télécharger la dernière version sur github.com/" + UPDATE_REPO + "/releases.", "err");
  }finally{
    if (timer) clearTimeout(timer);
    updateCheckBusy = false;
    if (btn){ btn.disabled = false; btn.textContent = "🔄 Vérifier les mises à jour"; }
  }
}
async function installUpdate(){
  const u = pendingUpdate;
  if (!u || !u.tag || updateInfo.status !== "available"){ toast("Aucune mise à jour à installer", true); return; }
  if (!u.url){
    // Aucun fichier téléchargeable : on ouvre la page GitHub Releases, jamais un téléchargement vide.
    if (u.notes) window.open(u.notes, "_blank", "noopener");
    else toast("Téléchargez la dernière version sur GitHub Releases", true);
    return;
  }
  // Application Android (APK) : la nouvelle APK est téléchargée par le pont natif window.WMUpdate,
  // puis Android ouvre son écran d’installation (les données de l’application sont conservées).
  if (estApkAndroid()){ installerMajApk(u); return; }
  const btn = $("#updateInstallBtn"), chk = $("#updateCheckBtn");
  const prog = $("#updateProgress"), bar = $("#upBarFill"), ptxt = $("#updateProgressTxt");
  if (btn){ btn.disabled = true; btn.textContent = "Installation en cours…"; }
  if (chk) chk.disabled = true;
  if (prog) prog.hidden = false;
  const setProg = (msg, pct) => { if (ptxt) ptxt.textContent = msg; if (bar) bar.style.width = (pct == null ? "45%" : pct + "%"); if (bar) bar.classList.toggle("indeterminate", pct == null); };
  setProg("Téléchargement de la version " + u.tag + "… (environ " + (u.size ? (u.size / 1048576).toFixed(1).replace(".", ",") + " Mo" : "quelques Mo") + ")", null);
  setUpdateStatus("Installation en cours : ne fermez pas Wine Manager.", "pending");
  let res;
  try{
    res = await post("/api/update/install", { tag: u.tag });
  }catch(err){
    if (prog) prog.hidden = true;
    if (btn){ btn.disabled = false; btn.textContent = "⬆️ Installer la mise à jour"; }
    if (chk) chk.disabled = false;
    setUpdateStatus("⚠️ Installation impossible : " + esc(err.message || "erreur inconnue") + ". Votre version actuelle reste utilisable ; vous pouvez réessayer ou télécharger la nouvelle version sur GitHub.", "err");
    updateInfo.status = "available";
    return;
  }
  if (!res || res.restarting){
    setProg("Téléchargement terminé ✓ — redémarrage de Wine Manager…", 100);
    setUpdateStatus("🔄 Wine Manager redémarre avec la version " + esc(u.tag) + "…", "pending");
    // Le serveur s'arrête puis le programme est remplacé et relancé : on attend que l'API réponde à nouveau (ou change de version)
    const t0 = Date.now();
    const poll = async ()=>{
      await new Promise(r => setTimeout(r, 900));
      try{
        const v = await api("/api/version");
        const cv = v && v.version ? compareVersions(v.version, u.tag) : null;
        if (cv !== null && cv >= 0){ location.reload(); return; }
      }catch(e){ /* serveur momentanément arrêté : normal pendant le remplacement */ }
      if (Date.now() - t0 > 45000){
        setProg("Le redémarrage prend plus de temps que prévu. Rechargez la page dans quelques secondes (F5).", 100);
        setUpdateStatus("Si rien ne se passe, relancez Wine Manager à la main : votre nouvelle version est probablement déjà installée (en cas de doute, un journal est écrit dans wine-manager-update.log à côté du programme).", "err");
        if (btn){ btn.disabled = false; btn.textContent = "⬆️ Réessayer"; }
        if (chk) chk.disabled = false;
        return;
      }
      poll();
    };
    poll();
  }
}
// Mise à jour de l’APK Android (application native) : progression affichée grâce aux états envoyés par Java.
function installerMajApk(u){
  const btn = $("#updateInstallBtn"), chk = $("#updateCheckBtn");
  const prog = $("#updateProgress"), bar = $("#upBarFill"), ptxt = $("#updateProgressTxt");
  majApkTag = u.tag;
  if (btn){ btn.disabled = true; btn.textContent = "Téléchargement en cours…"; }
  if (chk) chk.disabled = true;
  if (prog) prog.hidden = false;
  const setProg = (msg, pct) => { if (ptxt) ptxt.textContent = msg; if (bar){ bar.style.width = (pct == null ? "45%" : pct + "%"); bar.classList.toggle("indeterminate", pct == null); } };
  setProg("Téléchargement de la version " + majApkTag + "… (environ " + (u.size ? (u.size / 1048576).toFixed(1).replace(".", ",") + " Mo" : "quelques Mo") + ")", null);
  setUpdateStatus("Téléchargement de la nouvelle APK en cours : ne fermez pas Wine Manager.", "pending");
  try{
    window.WMUpdate.installer(u.url, majApkTag);
  }catch(err){
    window.wmMajApkEtat({ etat: "erreur", code: "pont", detail: err && err.message ? err.message : "" });
  }
}
// Appelé par l’activité Android (MainActivity.java) : window.wmMajApkEtat({ etat: "telechargement" | "permission" | "installation" | "attente" | "erreur", ... }).
window.wmMajApkEtat = function(info){
  info = info || {};
  const tag = majApkTag || (pendingUpdate && pendingUpdate.tag) || "";
  const btn = $("#updateInstallBtn"), chk = $("#updateCheckBtn");
  const prog = $("#updateProgress"), bar = $("#upBarFill"), ptxt = $("#updateProgressTxt");
  const setProg = (msg, pct) => { if (ptxt) ptxt.textContent = msg; if (bar){ bar.style.width = (pct == null ? "45%" : pct + "%"); bar.classList.toggle("indeterminate", pct == null); } };
  const finir = () => { if (btn){ btn.disabled = false; btn.textContent = "⬆️ Installer la mise à jour"; } if (chk) chk.disabled = false; };
  const etat = String(info.etat || "");
  if (etat === "telechargement"){
    const pct = Math.max(0, Math.min(100, parseInt(info.pct, 10) || 0));
    const mo = n => (Number(n) / 1048576).toFixed(1).replace(".", ",");
    if (prog) prog.hidden = false;
    setProg("Téléchargement de la version " + tag + "… " + pct + " %" + (Number(info.total) > 0 ? " (" + mo(info.recu || 0) + " / " + mo(info.total) + " Mo)" : ""), pct);
    setUpdateStatus("Téléchargement de la nouvelle APK en cours : ne fermez pas Wine Manager.", "pending");
  } else if (etat === "permission"){
    setProg("Téléchargement terminé ✓ — autorisez Wine Manager à installer des applications, puis revenez dans Wine Manager.", 100);
    setUpdateStatus("📲 Android demande d’autoriser l’installation d’applications inconnues pour Wine Manager : activez le réglage, revenez dans Wine Manager puis cliquez à nouveau « Installer la mise à jour ».", "pending");
    finir();
  } else if (etat === "installation"){
    setProg("Téléchargement terminé ✓ — Android propose d’installer la version " + tag + ".", 100);
    setUpdateStatus("📲 Suivez l’écran d’installation Android pour terminer la mise à jour vers la version " + esc(tag) + ". Vos données restent intactes.", "ok");
    finir();
  } else if (etat === "attente"){
    setUpdateStatus("Un téléchargement de mise à jour est déjà en cours, patientez quelques instants.", "pending");
  } else if (etat === "erreur"){
    if (prog) prog.hidden = true;
    const details = { adresse: "adresse de téléchargement invalide", dossier: "impossible d’écrire dans le cache de l’application", http: "GitHub a refusé le téléchargement", incomplet: "fichier téléchargé incomplet", telechargement: "erreur réseau pendant le téléchargement", installation: "Android n’a pas pu ouvrir l’écran d’installation", pont: "liaison avec Android indisponible" };
    setUpdateStatus("⚠️ Mise à jour impossible : " + esc(details[info.code] || "erreur inconnue") + (info.detail ? " (" + esc(String(info.detail).slice(0, 160)) + ")" : "") + ". Votre version actuelle reste utilisable ; vérifiez la connexion puis réessayez, ou téléchargez l’APK sur github.com/" + UPDATE_REPO + "/releases.", "err");
    finir();
  }
};
// Appelé par l’activité Android (MainActivity.onResume) et à chaque retour sur l’onglet : revérifie si le dernier contrôle date de plus de 60 s.
window.wmVerifierMaj = function(){
  try{
    if (majApkTag && updateInfo.status === "pending") return true;
    if (!updateCheckBusy && Date.now() - (updateInfo.checkedAt || 0) > UPDATE_TTL) checkForUpdates(false, true);
  }catch(e){}
  return true;
};
document.addEventListener("visibilitychange", function(){ if (!document.hidden) window.wmVerifierMaj(); });
function openSettingsUpdates(){
  if (currentTab !== "settings") setTab("settings");
  const card = $("#updateCard");
  if (card && card.scrollIntoView){ try{ card.scrollIntoView({ block: "center", behavior: "smooth" }); }catch(e){} }
  if (updateInfo.status === "idle" || updateInfo.status === "error") checkForUpdates(true, false);
}
function renderSettings(){
  renderThemeGrid();
  const cur = $("#updateCurrent"); if (cur && appVersion) cur.textContent = "v" + appVersion;
  const side = $("#sideVersion"); if (side && appVersion) side.textContent = "v" + appVersion.split(".").slice(0, 2).join(".");
  const about = $("#aboutVersion"); if (about && appVersion) about.textContent = "v" + appVersion;
  updateBadges(updateInfo.status === "available" && !!pendingUpdate && !!pendingUpdate.url);
}
function activeTastingWine(){
  return state.wines.find(w => w.id === activeTastingWineId) || null;
}
// Ordre de l'onglet Déguster : les notes déjà prises d'abord ; quand une fiche est en cours, elle passe au-dessus
function arrangeTastingTab(){
  const tab = $("#tab-tasting"); if (!tab) return;
  const hist = tab.querySelector(".tasting-history-card"), bar = tab.querySelector(".tasting-bar"), sheet = $("#tastingSheet");
  if (!hist || !bar || !sheet) return;
  const open = !!activeTastingWineId;
  bar.hidden = !open;
  if (open){ tab.insertBefore(bar, hist); tab.insertBefore(sheet, hist); }
  else { tab.insertBefore(hist, bar); }
}
function renderTastingSheet(){
  const sheet = $("#tastingSheet"); if (!sheet) return;
  const w = activeTastingWine();
  if (!w){ activeTastingWineId = null; sheet.hidden = true; arrangeTastingTab(); return; }
  sheet.hidden = false;
  const dot = $("#tCurDot");
  if (dot){ dot.textContent = (w.name || "?").trim().charAt(0).toUpperCase(); dot.className = "tc-wine-dot " + colorClass(w.color); }
  const nm = $("#tCurName"); if (nm) nm.textContent = w.name + (w.vintage ? " " + w.vintage : "");
  const meta = $("#tCurMeta");
  if (meta) meta.textContent = [w.color, w.region, w.producer].filter(Boolean).join(" · ");
  syncProfileVisibility();
  arrangeTastingTab();
}
// Ouvre la fiche pour un vin déjà choisi (bouton « Noter » d'un vin en stock, ou sélection dans la fenêtre)
function openTastingForWine(wineId){
  const w = state.wines.find(x => x.id === Number(wineId));
  if (!w){ toast("Vin introuvable — rechargez la page", true); return; }
  activeTastingWineId = w.id;
  tastingInitDone = true;
  resetTasting();
  renderTastingSheet();
  const k = "w:" + w.id;
  if (state.tastings.some(t => Number(t.wine_id) === w.id) && !openTastingGroups.has(k)){ openTastingGroups.add(k); }
  renderTastingHistory();
  // la fiche vient de passer au-dessus des notes : on l'amène à l'écran (après le changement d'onglet)
  setTimeout(()=>{ const sh = $("#tastingSheet"); if (sh && !sh.hidden && sh.scrollIntoView){ try{ sh.scrollIntoView({ block: "start", behavior: "smooth" }); }catch(e){} } }, 140);
}
// --- Fenêtre « Nouvelle dégustation » : nouveau vin (par défaut) ou vin en stock ---
function openTastePicker(tab){
  const pk = $("#tastePicker"); if (!pk) return;
  tastingPickerTab = tab || "new";
  const qs = $("#tpStockSearch"); if (qs) qs.value = "";
  pk.hidden = false; syncBodyScroll();
  renderTastePicker();
  if (tastingPickerTab === "new"){ const n = $("#qwName"); if (n) setTimeout(()=>{ try{ n.focus(); }catch(e){} }, 40); }
  else { const s = $("#tpStockSearch"); if (s) setTimeout(()=>{ try{ s.focus(); }catch(e){} }, 40); }
}
function closeTastePicker(){
  const pk = $("#tastePicker"); if (pk) pk.hidden = true;
  syncBodyScroll();
}
function renderTastePicker(){
  const pk = $("#tastePicker"); if (!pk || pk.hidden) return;
  $$("#tastePicker .tp-tab").forEach(b => {
    const on = b.dataset.ptab === tastingPickerTab;
    b.classList.toggle("active", on); b.setAttribute("aria-selected", on ? "true" : "false");
  });
  const paneNew = $("#tpPaneNew"), paneStock = $("#tpPaneStock");
  if (paneNew) paneNew.hidden = tastingPickerTab !== "new";
  if (paneStock) paneStock.hidden = tastingPickerTab !== "stock";
  const cnt = $("#tpStockCount"); if (cnt) cnt.textContent = state.wines.length ? "(" + state.wines.length + ")" : "";
  if (tastingPickerTab === "stock") renderTastePickerStock();
}
function renderTastePickerStock(){
  const listEl = $("#tpStockList"); if (!listEl) return;
  const input = $("#tpStockSearch");
  const raw = input ? input.value : "";
  const q = norm(raw);
  const list = state.wines.filter(w => !q || norm([w.name, w.vintage, w.region, w.color, w.producer, w.grape].join(" ")).includes(q))
    .sort((a,b) => String(a.name).localeCompare(String(b.name), "fr") || (a.vintage - b.vintage));
  if (!list.length){
    listEl.innerHTML = '<div class="tasting-empty"><div class="tasting-empty-ico">' + (state.wines.length ? "🔍" : "🍷") + '</div><p><b>' +
      (state.wines.length ? "Aucun vin en stock ne correspond à « " + esc(raw) + " »." : "Votre cave est vide.") +
      '</b></p><p class="hint">' + (state.wines.length ? "Essayez un autre nom, une région ou un cépage." : "Créez un nouveau vin dans l’onglet « Nouveau vin » : il sera ajouté à votre cave.") + '</p></div>';
    return;
  }
  listEl.innerHTML = list.map(w =>
    '<button type="button" class="tp-wine" data-pick-wine="' + w.id + '">'
    + '<span class="tp-wine-dot ' + colorClass(w.color) + '">' + esc((w.name || "?").trim().charAt(0).toUpperCase()) + '</span>'
    + '<span class="tp-wine-main"><b>' + esc(w.name) + ' <span class="tp-wine-vintage">' + esc(String(w.vintage || "")) + '</span></b>'
    + '<span class="tp-wine-sub">' + esc([w.region, w.color].filter(Boolean).join(" · ")) + (w.quantity ? " · " + w.quantity + " bouteille" + (w.quantity > 1 ? "s" : "") : "") + '</span></span>'
    + '<span class="tp-wine-go">Déguster →</span></button>').join("");
}

// ---- Profil du vin : schéma gradué à curseur unique (Onctuosité ↔ Fraîcheur) + branche Tanins pour les rouges ----
function isRedWine(w){ return !!(w && w.color === "Rouge"); }
function profileMode(){ return isRedWine(activeTastingWine()) ? "y" : "line"; }
const PROFILE_SVG_NS = "http://www.w3.org/2000/svg";
// Vue « line » : un seul curseur sur l'axe horizontal gradué, 0 = Onctuosité maximale (à gauche), 10 = Fraîcheur maximale (à droite)
const PROFILE_LINE = { w: 360, h: 143, x0: 24, x1: 336, y: 60 };
// Vue « y » (rouges) : même axe horizontal Onctuosité ↔ Fraîcheur, plus une branche Tanins qui descend du centre (0 en haut, 10 en bas)
const PROFILE_Y = { w: 360, h: 240, cx: 180, cy: 92, L: 132, tanL: 92 };
const PROFILE_META = {
  fraicheur: { name: "Onctuosité ↔ Fraîcheur" },
  onctuosite: { name: "Onctuosité" },
  tanins: { name: "Tanins" },
};
function svgEl(tag, attrs){
  const el = document.createElementNS(PROFILE_SVG_NS, tag);
  if (attrs) for (const k in attrs) el.setAttribute(k, attrs[k]);
  return el;
}
function profileClamp(v){ return Math.min(10, Math.max(0, v)); }
// Position de la poignée unique « profil » (data-branch fraicheur) : même formule dans les deux vues
function profileLinePoint(branch, v){
  const g = PROFILE_LINE;
  return { x: g.x0 + (g.x1 - g.x0) * (profileClamp(v) / 10), y: g.y };
}
function profileYPoint(branch, v){
  const g = PROFILE_Y, t = profileClamp(v) / 10;
  if (branch === "tanins") return { x: g.cx, y: g.cy + g.tanL * t };
  return { x: g.cx - g.L + 2 * g.L * t, y: g.cy };
}
// Dégradé de l'axe : doré (onctuosité) à gauche, neutre au centre, turquoise (fraîcheur) à droite
function profileGradientDef(){
  const defs = svgEl("defs", {});
  // userSpaceOnUse : un dégradé en objectBoundingBox ne s'affiche pas sur une ligne horizontale (hauteur nulle)
  const grad = svgEl("linearGradient", { id: "pbGrad", gradientUnits: "userSpaceOnUse", x1: "0", y1: "0", x2: "360", y2: "0" });
  grad.appendChild(svgEl("stop", { offset: "0", "stop-color": "#d8ab55" }));
  grad.appendChild(svgEl("stop", { offset: "0.5", "stop-color": "#b9a98a" }));
  grad.appendChild(svgEl("stop", { offset: "1", "stop-color": "#3f9f99" }));
  defs.appendChild(grad);
  return defs;
}
// Graduations de l'axe horizontal (0..10 tous les 0,5) : moitié gauche dorée (onctuosité), moitié droite turquoise (fraîcheur)
function profileAxisTicks(svg, g, horizontal){
  const halfL = svgEl("g", { class: "pb-branch o" }), halfR = svgEl("g", { class: "pb-branch f" });
  for (let i = 0; i <= 20; i++){
    const major = i % 2 === 0, half = major ? (i % 10 === 0 ? 15 : 11) : 6;
    const t = i / 20;
    const x = horizontal ? g.x0 + (g.x1 - g.x0) * t : g.cx - g.L + 2 * g.L * t;
    const y = horizontal ? g.y : g.cy;
    const tick = svgEl("line", { class: "pb-tick" + (major ? " major" : "") + (i % 10 === 0 ? " end" : ""), x1: x, y1: y - half, x2: x, y2: y + half });
    if (i <= 10) halfL.appendChild(tick); else halfR.appendChild(tick);
  }
  svg.appendChild(halfL); svg.appendChild(halfR);
}
// Poignée unique du profil (valeur 0..10 de fraîcheur) ; side = 1 sous l'axe, -1 au-dessus
function profileHandle(side){
  const h = svgEl("g", { class: "pb-handle e", "data-branch": "fraicheur", role: "slider", tabindex: "0", "aria-label": PROFILE_META.fraicheur.name, "aria-valuemin": "0", "aria-valuemax": "10", "aria-valuenow": "5" });
  h.appendChild(svgEl("line", { class: "pb-stem", x1: 0, y1: side * 8, x2: 0, y2: side * 22 }));
  h.appendChild(svgEl("circle", { class: "pb-knob", cx: 0, cy: side * 31, r: 14 }));
  const t = svgEl("text", { class: "pb-letter", x: 0, y: side * 31, "text-anchor": "middle", dy: "0.36em" });
  t.textContent = "=";
  h.appendChild(t);
  return h;
}
function profileTaninsHandle(){
  const h = svgEl("g", { class: "pb-handle t", "data-branch": "tanins", role: "slider", tabindex: "0", "aria-label": "Tanins", "aria-valuemin": "0", "aria-valuemax": "10", "aria-valuenow": "5" });
  h.appendChild(svgEl("circle", { class: "pb-knob", r: 14 }));
  const t = svgEl("text", { class: "pb-letter", x: 0, y: 0, "text-anchor": "middle", dy: "0.36em" });
  t.textContent = "T";
  h.appendChild(t);
  return h;
}
function buildProfileWidget(mode){
  const widget = $("#branchWidget"); if (!widget) return;
  widget.dataset.mode = mode;
  widget.innerHTML = "";
  if (mode === "y"){
    const g = PROFILE_Y;
    const svg = svgEl("svg", { class: "profile-svg profile-y", viewBox: "0 0 360 240", role: "group", "aria-label": "Profil du vin : curseur unique Onctuosité (à gauche) ↔ Fraîcheur (à droite), et branche Tanins vers le bas, de 0 à 10" });
    svg.appendChild(profileGradientDef());
    profileAxisTicks(svg, g, false);
    svg.appendChild(svgEl("line", { class: "pb-axis-mix", stroke: "url(#pbGrad)", x1: g.cx - g.L - 8, y1: g.cy, x2: g.cx + g.L + 8, y2: g.cy }));
    const labO = svgEl("text", { class: "pb-label o", x: g.cx - g.L, y: g.cy + 36, "text-anchor": "start" }); labO.textContent = "Onctuosité";
    const labF = svgEl("text", { class: "pb-label f", x: g.cx + g.L, y: g.cy + 36, "text-anchor": "end" }); labF.textContent = "Fraîcheur";
    svg.appendChild(labO); svg.appendChild(labF);
    // Branche Tanins : du centre (0) vers le bas (10)
    const grp = svgEl("g", { class: "pb-branch t" });
    grp.appendChild(svgEl("line", { class: "pb-axis", x1: g.cx, y1: g.cy, x2: g.cx, y2: g.cy + g.tanL }));
    for (let i = 1; i <= 20; i++){
      const v = i / 2, major = i % 2 === 0, half = major ? (i % 10 === 0 ? 11 : 8) : 4.5;
      const p = profileYPoint("tanins", v);
      grp.appendChild(svgEl("line", { class: "pb-tick" + (major ? " major" : "") + (i % 10 === 0 ? " end" : ""), x1: p.x - half, y1: p.y, x2: p.x + half, y2: p.y }));
    }
    svg.appendChild(grp);
    const labT = svgEl("text", { class: "pb-label t", x: g.cx, y: g.cy + g.tanL + 30, "text-anchor": "middle" }); labT.textContent = "Tanins";
    svg.appendChild(labT);
    svg.appendChild(svgEl("circle", { class: "pb-hub", cx: g.cx, cy: g.cy, r: 5.5 }));
    svg.appendChild(profileHandle(-1));
    svg.appendChild(profileTaninsHandle());
    widget.appendChild(svg);
  } else {
    const g = PROFILE_LINE;
    const svg = svgEl("svg", { class: "profile-svg profile-line", viewBox: "0 0 360 143", role: "group", "aria-label": "Profil du vin : un seul curseur sur l’axe gradué, de l’Onctuosité (à gauche) à la Fraîcheur (à droite)" });
    svg.appendChild(profileGradientDef());
    profileAxisTicks(svg, g, true);
    svg.appendChild(svgEl("line", { class: "pb-axis-mix", stroke: "url(#pbGrad)", x1: g.x0 - 8, y1: g.y, x2: g.x1 + 8, y2: g.y }));
    const labO = svgEl("text", { class: "pb-label o", x: 8, y: 131, "text-anchor": "start" }); labO.textContent = "Onctuosité";
    const labF = svgEl("text", { class: "pb-label f", x: 352, y: 131, "text-anchor": "end" }); labF.textContent = "Fraîcheur";
    svg.appendChild(labO); svg.appendChild(labF);
    svg.appendChild(profileHandle(1));
    widget.appendChild(svg);
  }
}
// Texte lu par les lecteurs d'écran : on nomme le côté atteint, pas seulement la valeur de fraîcheur
function profileHandleText(branch, v){
  if (branch === "tanins") return v.toFixed(1) + " sur 10 — tanins";
  if (v < 5) return "Onctuosité " + (10 - v).toFixed(1) + " sur 10";
  if (v > 5) return "Fraîcheur " + v.toFixed(1) + " sur 10";
  return "5 sur 10 — équilibré, ni onctueux ni vif";
}
function positionProfileWidget(){
  const widget = $("#branchWidget"); if (!widget) return;
  const mode = widget.dataset.mode || "line";
  $$("#branchWidget .pb-handle").forEach(h => {
    const b = h.dataset.branch; if (!(b in tastingProfile)) return;
    const v = tastingProfile[b];
    const p = mode === "y" ? profileYPoint(b, v) : profileLinePoint(b, v);
    h.setAttribute("transform", "translate(" + p.x.toFixed(2) + " " + p.y.toFixed(2) + ")");
    h.setAttribute("aria-valuenow", v.toFixed(1));
    h.setAttribute("aria-valuetext", profileHandleText(b, v));
    if (b === "fraicheur"){
      // Lettre et couleur de la poignée unique : O (onctuosité, dorée) à gauche, F (fraîcheur, turquoise) à droite, = au centre
      const letter = v < 5 ? "O" : v > 5 ? "F" : "=";
      h.classList.remove("o", "f", "e"); h.classList.add(v < 5 ? "o" : v > 5 ? "f" : "e");
      const t = h.querySelector(".pb-letter"); if (t) t.textContent = letter;
    }
  });
  const rf = $("#readFraicheur"), ro = $("#readOnctuosite"), rt = $("#readTanins");
  if (rf) rf.textContent = tastingProfile.fraicheur.toFixed(1);
  if (ro) ro.textContent = (10 - tastingProfile.fraicheur).toFixed(1);
  if (rt) rt.textContent = tastingProfile.tanins.toFixed(1);
  const tc = $("#readTaninsChip"); if (tc) tc.classList.toggle("hidden", mode !== "y");
}
function renderProfile(){
  const widget = $("#branchWidget"); if (!widget) return;
  const mode = profileMode();
  if (widget.dataset.mode !== mode || !widget.querySelector(".profile-svg")) buildProfileWidget(mode);
  positionProfileWidget();
}
function syncProfileVisibility(){
  const red = isRedWine(activeTastingWine());
  const kind = $("#profileKind");
  if (kind) kind.textContent = red ? "Rouge · 2 axes" : "Blanc, rosé, orange, pétillant · 1 axe";
  const hint = $("#profileHint");
  if (hint) hint.textContent = red
    ? "Un seul curseur pour l’équilibre : glissez-le vers l’Onctuosité (à gauche) ou la Fraîcheur (à droite) — jamais les deux à la fois. La branche Tanins descend du centre."
    : "Un seul curseur sur l’axe : glissez-le vers l’Onctuosité (à gauche) ou la Fraîcheur (à droite) — jamais les deux à la fois. Vous pouvez aussi toucher directement l’axe.";
  renderProfile();
}
function setBranchValue(branch, value){
  if (!(branch in tastingProfile)) return;
  const v = Math.round(Math.min(10, Math.max(0, value)) * 2) / 2;
  if (tastingProfile[branch] === v){ return; }
  tastingProfile[branch] = v;
  // Onctuosité et Fraîcheur sont complémentaires (10 − fraîcheur) : un vin ne peut pas être les deux à la fois
  if (branch === "fraicheur") tastingProfile.onctuosite = Math.round((10 - v) * 2) / 2;
  else if (branch === "onctuosite") tastingProfile.fraicheur = Math.round((10 - v) * 2) / 2;
  positionProfileWidget();
}
// Valeur (0..10) correspondant à un point de l'espace écran, selon l'axe
function profileValueFromPoint(branch, clientX, clientY){
  const svg = $("#branchWidget .profile-svg"); if (!svg) return 5;
  const r = svg.getBoundingClientRect();
  const mode = svg.classList.contains("profile-y") ? "y" : "line";
  const vbW = mode === "y" ? 360 : PROFILE_LINE.w, vbH = mode === "y" ? 240 : PROFILE_LINE.h;
  const sx = (clientX - r.left) / r.width * vbW, sy = (clientY - r.top) / r.height * vbH;
  if (mode === "line"){
    const g = PROFILE_LINE;
    return profileClamp((sx - g.x0) / (g.x1 - g.x0) * 10);
  }
  const g = PROFILE_Y;
  if (branch === "tanins") return profileClamp((sy - g.cy) / g.tanL * 10);
  return profileClamp((sx - (g.cx - g.L)) / (2 * g.L) * 10);
}
// Axe le plus proche d'un point (vue « y ») : l'axe horizontal du profil ou la branche Tanins
function profileNearestYBranch(clientX, clientY){
  const svg = $("#branchWidget .profile-svg"); if (!svg) return "fraicheur";
  const r = svg.getBoundingClientRect();
  const sx = (clientX - r.left) / r.width * 360, sy = (clientY - r.top) / r.height * 240;
  const g = PROFILE_Y;
  const tx = Math.min(g.cx + g.L, Math.max(g.cx - g.L, sx));
  const dProfile = Math.hypot(sx - tx, sy - g.cy);
  const ty = Math.min(g.cy + g.tanL, Math.max(g.cy, sy));
  const dTanins = Math.hypot(sx - g.cx, sy - ty);
  return dTanins < dProfile ? "tanins" : "fraicheur";
}
function bindBranchWidget(){
  const widget = $("#branchWidget"); if (!widget) return;
  widget.addEventListener("pointerdown", (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    const svg = e.target && e.target.closest ? e.target.closest(".profile-svg") : null; if (!svg) return;
    const mode = svg.classList.contains("profile-y") ? "y" : "line";
    const handle = e.target.closest(".pb-handle");
    let branch;
    if (handle && handle.dataset.branch){ branch = handle.dataset.branch; }
    else if (mode === "y"){ branch = profileNearestYBranch(e.clientX, e.clientY); }
    else { branch = "fraicheur"; }
    profileDrag = { branch, pointerId: e.pointerId };
    try { svg.setPointerCapture(e.pointerId); } catch(err){}
    setBranchValue(branch, profileValueFromPoint(branch, e.clientX, e.clientY));
    e.preventDefault();
  });
  widget.addEventListener("pointermove", (e) => {
    if (!profileDrag || e.pointerId !== profileDrag.pointerId) return;
    setBranchValue(profileDrag.branch, profileValueFromPoint(profileDrag.branch, e.clientX, e.clientY));
  });
  const endDrag = (e) => {
    if (profileDrag && e.pointerId === profileDrag.pointerId){
      const svg = widget.querySelector(".profile-svg");
      if (svg){ try { svg.releasePointerCapture(e.pointerId); } catch(err){} }
      profileDrag = null;
    }
  };
  widget.addEventListener("pointerup", endDrag);
  widget.addEventListener("pointercancel", endDrag);
  // Clavier : flèches (pas de 0,5), Page haut/bas (1), Début/Fin (0 / 10)
  // Axe du profil : → / ↑ = plus de fraîcheur, ← / ↓ = plus d'onctuosité. Tanins : ↓ / → = plus de tanins, ↑ / ← = moins.
  const onKey = (e) => {
    const h = e.target && e.target.closest ? e.target.closest(".pb-handle") : null; if (!h) return;
    const b = h.dataset.branch; if (!(b in tastingProfile)) return;
    const cur = tastingProfile[b]; let v = null;
    const tan = b === "tanins";
    if (e.key === "ArrowLeft") v = cur + (tan ? -0.5 : -0.5);
    else if (e.key === "ArrowRight") v = cur + 0.5;
    else if (e.key === "ArrowDown") v = cur + (tan ? 0.5 : -0.5);
    else if (e.key === "ArrowUp") v = cur + (tan ? -0.5 : 0.5);
    else if (e.key === "PageDown") v = cur - 1;
    else if (e.key === "PageUp") v = cur + 1;
    else if (e.key === "Home") v = 0;
    else if (e.key === "End") v = 10;
    if (v === null) return;
    e.preventDefault();
    setBranchValue(b, v);
    // Le rendu éventuel recrée la poignée : on la refocalise pour que le clavier reste sur la branche
    const again = widget.querySelector('.pb-handle[data-branch="' + b + '"]');
    if (again){ try { again.focus({ preventScroll: true }); } catch(err){ try { again.focus(); } catch(e2){} } }
  };
  widget.addEventListener("keydown", onKey);
}
function resetTasting(){
  ["tVisual","tNose","tPalate"].forEach(id=> { const el = $("#"+id); if (el) el.value = el.defaultValue; });
  ["tVisualNotes","tNoseNotes","tPalateNotes","tAromas","tComment","tPairing"].forEach(id=> { const el = $("#"+id); if (el) el.value = ""; });
  tastingProfile.onctuosite = 5; tastingProfile.fraicheur = 5; tastingProfile.tanins = 5;
  renderProfile();
  setPendingTastingPhoto(null);
  updateOverall();
}

// ---- Photos des dégustations ----
function photoUrl(name){ if (!name) return ""; const s = String(name); if (s.indexOf("data:") === 0 || s.indexOf("blob:") === 0) return s; return "/photos/" + encodeURIComponent(s); }
// Redimensionne la photo (1000 px max) et la convertit en JPEG pour un stockage léger.
function loadImageFile(file){
  return new Promise((resolve, reject)=>{
    if (!file){ reject(new Error("Aucun fichier")); return; }
    if (!/^image\//.test(file.type || "")){ reject(new Error("Choisissez une image (JPEG, PNG…)")); return; }
    const fr = new FileReader();
    fr.onerror = ()=> reject(new Error("Lecture du fichier impossible"));
    fr.onload = ()=>{
      const img = new Image();
      img.onerror = ()=> reject(new Error("Image illisible"));
      img.onload = ()=>{
        try{
          const max = 1000;
          const sw = img.naturalWidth || img.width, sh = img.naturalHeight || img.height;
          const scale = Math.min(1, max / Math.max(sw, sh));
          const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
          const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
          const ctx = cv.getContext("2d");
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(cv.toDataURL("image/jpeg", 0.78));
        }catch(err){ reject(new Error("Impossible de préparer la photo")); }
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}
function setPendingTastingPhoto(dataUrl){
  pendingTastingPhoto = dataUrl || null;
  const prev = $("#tPhotoPrev"), img = $("#tPhotoImg"), label = $("#tPhotoBtnLabel");
  if (prev) prev.hidden = !pendingTastingPhoto;
  if (img){ if (pendingTastingPhoto) img.src = pendingTastingPhoto; else img.removeAttribute("src"); }
  if (label) label.textContent = pendingTastingPhoto ? "Changer la photo" : "Ajouter une photo";
}
function openLightbox(url, caption){
  const lb = $("#photoLightbox"), img = $("#photoLightboxImg"), cap = $("#photoLightboxCap");
  if (!lb || !img || !url) return;
  img.src = url; if (cap) cap.textContent = caption || "";
  lb.hidden = false; syncBodyScroll();
}
function closeLightbox(){
  const lb = $("#photoLightbox"), img = $("#photoLightboxImg");
  if (!lb) return;
  lb.hidden = true; if (img) img.removeAttribute("src");
  syncBodyScroll();
}
function updateOverall(){
  const v = Number((($("#tVisual")||{}).value) ?? 1.5), n = Number((($("#tNose")||{}).value) ?? 3.5), p = Number((($("#tPalate")||{}).value) ?? 5);
  const s1 = $("#scoreVisualLabel"), s2 = $("#scoreNoseLabel"), s3 = $("#scorePalateLabel");
  if (s1) s1.innerHTML = fmtScore(v) + ' <small>/ 3</small>';
  if (s2) s2.innerHTML = fmtScore(n) + ' <small>/ 7</small>';
  if (s3) s3.innerHTML = fmtScore(p) + ' <small>/ 10</small>';
  const o = Math.min(20, Math.max(0, v + n + p));
  const os = $("#overallScore"), ost = $("#overallStars");
  if (os) os.textContent = fmtScore(o);
  if (ost) ost.textContent = stars(o);
  const bo = $("#obOeil"), bn = $("#obNez"), bb = $("#obBouche");
  if (bo) bo.textContent = fmtScore(v);
  if (bn) bn.textContent = fmtScore(n);
  if (bb) bb.textContent = fmtScore(p);
}
function tastingGroupKeyOf(t){ return t.wine_id ? "w:" + t.wine_id : "n:" + (t.wine_name || "Vin inconnu"); }
function tastingProfileChip(label, val, cls){
  if (val === null || val === undefined || isNaN(Number(val))) return "";
  return '<span class="profile-chip '+cls+'"><i class="dot"></i>'+label+' <b>'+Number(val).toFixed(1)+'</b></span>';
}
function renderTastingCard(t){
  const hasProfile = [t.onctuosite, t.fraicheur, t.tanins].some(v=> v !== null && v !== undefined);
  const chips = hasProfile
    ? '<div class="profile-chips">'+tastingProfileChip("Onctuosité", t.onctuosite, "o")+tastingProfileChip("Fraîcheur", t.fraicheur, "f")+tastingProfileChip("Tanins", t.tanins, "t")+'</div>'
    : "";
  const photo = t.photo
    ? '<button type="button" class="tasting-photo" data-lightbox="'+esc(photoUrl(t.photo))+'" data-caption="'+esc((t.wine_name||"")+" — "+(t.date||""))+'" title="Agrandir la photo" aria-label="Agrandir la photo"><img src="'+photoUrl(t.photo)+'" alt="Photo de '+esc(t.wine_name)+'" loading="lazy"></button>'
    : "";
  const detailsOpen = openTastingDetails.has(Number(t.id));
  const bits = [];
  if (t.aromas && t.aromas.length) bits.push('<div class="td-row"><b>🌸 Arômes :</b> '+t.aromas.map(esc).join(", ")+'</div>');
  if (t.visual_notes) bits.push('<div class="td-row"><b>👁️ Œil :</b> '+esc(t.visual_notes)+'</div>');
  if (t.nose_notes) bits.push('<div class="td-row"><b>👃 Nez :</b> '+esc(t.nose_notes)+'</div>');
  if (t.palate_notes) bits.push('<div class="td-row"><b>👅 Bouche :</b> '+esc(t.palate_notes)+'</div>');
  if (t.pairing) bits.push('<div class="td-row"><b>🍽️ Accord mets & vins :</b> '+esc(t.pairing)+'</div>');
  const details = bits.length
    ? '<button type="button" class="btn btn-ghost btn-sm td-toggle" data-toggle-details="'+t.id+'" aria-expanded="'+detailsOpen+'">'+(detailsOpen ? "▴ Masquer les détails" : "▾ Plus de détails")+'</button><div class="tasting-details"'+(detailsOpen ? "" : " hidden")+'>'+bits.join("")+'</div>'
    : "";
  return '<article class="tasting-card">'
    + '<div class="tc-top"><span class="tc-date">📅 '+esc(t.date || "Date inconnue")+'</span><span class="tc-score" title="Note globale sur 20">'+fmtScore(overall(t))+'<small>/20</small></span></div>'
    + '<div class="tc-subs"><span>👁️ Œil <b>'+fmtScore(t.visual)+'/3</b></span><span>👃 Nez <b>'+fmtScore(t.nose)+'/7</b></span><span>👅 Bouche <b>'+fmtScore(t.palate)+'/10</b></span></div>'
    + chips
    + (t.comment ? '<p class="tc-comment">« '+esc(t.comment)+' »</p>' : "")
    + (photo ? '<div class="tc-photo-row">'+photo+'</div>' : "")
    + details
    + '<div class="tc-actions">'
    +   '<button type="button" class="btn btn-ghost btn-sm" data-photo-tasting="'+t.id+'">'+(t.photo ? "📷 Changer la photo" : "📷 Ajouter une photo")+'</button>'
    +   (t.photo ? '<button type="button" class="btn btn-ghost btn-sm" data-photo-remove="'+t.id+'">🚫 Retirer la photo</button>' : "")
    +   '<button type="button" class="btn btn-danger btn-sm" data-del-tasting="'+t.id+'">🗑️ Supprimer</button>'
    + '</div>'
    + '</article>';
}
function renderTastingHistory(){
  const el = $("#tastingHistory"); if (!el) return;
  const count = $("#tastingCount"), allBtn = $("#tastingToggleAll");
  if (!state.tastings.length){
    if (count) count.textContent = "";
    if (allBtn) allBtn.hidden = true;
    openTastingGroups.clear();
    tastingInitDone = true;
    el.innerHTML = '<div class="tasting-empty"><div class="tasting-empty-ico">📖</div><p><b>Aucune dégustation enregistrée pour le moment.</b></p><p class="hint">Touchez « Nouvelle dégustation » ci-dessus : créez un vin (il sera ajouté à votre cave) ou choisissez-en un en stock, notez œil, nez et bouche sur 20, puis enregistrez. Sa fiche apparaîtra ici, rangée par vin.</p></div>';
    return;
  }
  if (allBtn) allBtn.hidden = false;
  // Regroupement par vin
  const map = new Map();
  for (const t of state.tastings){
    const k = tastingGroupKeyOf(t);
    if (!map.has(k)) map.set(k, { key: k, wine_id: Number(t.wine_id) || 0, name: t.wine_name || "Vin inconnu", items: [] });
    map.get(k).items.push(t);
  }
  const groups = [...map.values()];
  groups.forEach(g=>{
    g.items.sort((a,b)=> String(b.date || "").localeCompare(String(a.date || "")) || (Number(b.id) - Number(a.id)));
    g.last = g.items[0];
    g.best = Math.max.apply(null, g.items.map(t=> overall(t)));
    g.lastDate = g.items.reduce((m,t)=> String(t.date || "") > m ? String(t.date || "") : m, "");
    g.photo = (g.items.find(t=> t.photo) || {}).photo || "";
    const w = state.wines.find(x=> x.id === g.wine_id);
    g.color = w ? w.color : "";
  });
  groups.sort((a,b)=> String(b.lastDate).localeCompare(String(a.lastDate)) || (Number(b.last.id) - Number(a.last.id)));
  // À la première ouverture : déplier le groupe du vin sélectionné, sinon le plus récent
  if (!tastingInitDone){
    tastingInitDone = true;
    if (activeTastingWineId){
      const target = groups.find(g=> g.wine_id === activeTastingWineId);
      openTastingGroups.add((target || groups[0]).key);
    } else {
      // à l'arrivée sur l'onglet Déguster : toutes les notes déjà prises sont visibles
      groups.forEach(g=> openTastingGroups.add(g.key));
    }
  }
  // Recherche insensible aux accents : nom du vin, date, arômes, commentaire, accord…
  const nq = norm(tastingSearchTerm.trim());
  const visible = groups.map(g=>{
    if (!nq) return g;
    const gMatch = norm(g.name).includes(nq);
    const items = gMatch ? g.items : g.items.filter(t=> norm([t.date, t.comment, t.pairing, (t.aromas || []).join(" "), t.visual_notes, t.nose_notes, t.palate_notes].join(" ")).includes(nq));
    return items.length ? Object.assign({}, g, { items, filtered: !gMatch }) : null;
  }).filter(Boolean);
  const total = visible.reduce((a,g)=> a + g.items.length, 0);
  if (count) count.textContent = total + " fiche" + (total > 1 ? "s" : "") + " · " + visible.length + " vin" + (visible.length > 1 ? "s" : "");
  if (allBtn) allBtn.textContent = openTastingGroups.size ? "Tout replier" : "Tout déplier";
  if (!visible.length){
    el.innerHTML = '<div class="tasting-empty"><div class="tasting-empty-ico">🔍</div><p><b>Aucune fiche ne correspond à « '+esc(tastingSearchTerm)+' ».</b></p><p class="hint">Essayez le nom du vin, un millésime, un arôme ou un mot du commentaire.</p></div>';
    return;
  }
  el.innerHTML = visible.map(g=>{
    const open = openTastingGroups.has(g.key);
    const col = colorClass(g.color || "Rouge");
    const thumb = g.photo
      ? '<img class="tg-thumb" src="'+photoUrl(g.photo)+'" alt="Photo de '+esc(g.name)+'" loading="lazy">'
      : '<span class="tg-thumb tg-initial '+col+'">'+esc((g.name || "?").trim().charAt(0).toUpperCase())+'</span>';
    const n = g.items.length;
    return '<section class="tasting-group'+(open ? " open" : "")+'">'
      + '<button type="button" class="tg-head" data-toggle-group="'+esc(g.key)+'" aria-expanded="'+open+'">'
      + thumb
      + '<span class="tg-main"><span class="tg-name">'+esc(g.name)+(g.filtered ? ' <small class="tg-filter">· '+n+' fiche'+(n>1?"s":"")+' trouvée'+(n>1?"s":"")+'</small>' : "")+'</span>'
      + '<span class="tg-sub">'+n+' dégustation'+(n>1?"s":"")+' · dernière le '+esc(g.lastDate)+' · meilleure note <b>'+fmtScore(g.best)+'</b></span></span>'
      + '<span class="tg-score" title="Meilleure note sur 20">'+fmtScore(g.best)+'<small>/20</small></span>'
      + '<span class="tg-chev" aria-hidden="true">▾</span>'
      + '</button>'
      + '<div class="tg-body"'+(open ? "" : " hidden")+'>'+g.items.map(renderTastingCard).join("")+'</div>'
      + '</section>';
  }).join("");
  bindTastingHistory();
}
function bindTastingHistory(){
  $$("#tastingHistory [data-toggle-group]").forEach(b=> b.onclick = ()=>{
    const k = b.dataset.toggleGroup;
    if (openTastingGroups.has(k)) openTastingGroups.delete(k); else openTastingGroups.add(k);
    renderTastingHistory();
  });
  $$("#tastingHistory [data-toggle-details]").forEach(b=> b.onclick = ()=>{
    const id = Number(b.dataset.toggleDetails);
    if (openTastingDetails.has(id)) openTastingDetails.delete(id); else openTastingDetails.add(id);
    renderTastingHistory();
  });
  $$("#tastingHistory [data-lightbox]").forEach(b=> b.onclick = ()=> openLightbox(b.dataset.lightbox, b.dataset.caption));
  $$("#tastingHistory [data-photo-tasting]").forEach(b=> b.onclick = ()=>{
    historyPhotoTargetId = Number(b.dataset.photoTasting);
    const inp = $("#historyPhotoInput"); if (inp){ inp.value = ""; inp.click(); }
  });
  $$("#tastingHistory [data-photo-remove]").forEach(b=> b.onclick = async ()=>{
    if (!confirm("Retirer la photo de cette dégustation ?")) return;
    try{ await post("/api/tastings/photo/delete", { tasting_id: Number(b.dataset.photoRemove) }); await loadState(); toast("Photo retirée"); }catch(e){ toast(e.message, true); }
  });
  $$("#tastingHistory [data-del-tasting]").forEach(b=> b.onclick = async ()=>{
    if (!confirm("Supprimer cette dégustation ?")) return;
    try{ await post("/api/tastings/delete", { id: Number(b.dataset.delTasting) }); openTastingDetails.delete(Number(b.dataset.delTasting)); await loadState(); toast("Dégustation supprimée"); }catch(e){ toast(e.message, true); }
  });
}
let selectedShelfId = null;
let selectedWallId = null;
let activeWall = "north"; // onglet de la vue de face : north/east/south/west, id de mur perso, ou "islands"
// Cases cochées dans la vue de face (une entrée par case, sur un mur ou plusieurs) : { shelfId, idx }
let selectedCells = [];
let cellSelectionAnchor = null; // dernière case cliquée, pour la sélection par plage (Maj+clic)
let cellWineQuery = "";         // recherche dans la liste des vins du panneau de sélection
let planBusy = false;            // évite un double envoi pendant l'enregistrement du plan
let shelfFocusTimer = null;      // minuterie de la mise en évidence d'une étagère ouverte depuis l'accueil
let planDirty = false;
function clonePlan(p){ return JSON.parse(JSON.stringify(p)); }
const BUILTIN_WALLS = [
  { id: "north", label: "Mur du fond", orientation: "horizontal" },
  { id: "east", label: "Mur de droite", orientation: "vertical" },
  { id: "south", label: "Mur de l'entrée", orientation: "horizontal" },
  { id: "west", label: "Mur de gauche", orientation: "vertical" },
];
const BUILTIN_WALL_IDS = BUILTIN_WALLS.map(w => w.id);
function clamp(v,a,b){ return Math.min(b, Math.max(a, v)); }
function builtinWall(id){ return BUILTIN_WALLS.find(w => w.id === id) || null; }
function wallById(id){
  const b = builtinWall(id); if (b) return Object.assign({ builtin: true }, b);
  const w = (state.plan?.walls || []).find(x => x.id === id);
  return w ? Object.assign({ builtin: false }, w) : null;
}
function allWalls(){ return BUILTIN_WALLS.concat(state.plan?.walls || []); }
function wallName(id){ const w = wallById(id); return w ? w.label : "Îlot libre"; }
function wallAxis(wallId){ const w = wallById(wallId); return w ? w.orientation : "horizontal"; }
function shelfAxis(sh){ return sh.wall_id ? wallAxis(sh.wall_id) : (sh.orientation === "vertical" ? "vertical" : "horizontal"); }
function ensurePlan(){
  if (!state.plan) state.plan = { name: "Ma cave", rows: 0, cols: 0, cells: [], shelves: [], walls: [] };
  const p = state.plan;
  if (!Array.isArray(p.shelves)) p.shelves = [];
  if (!Array.isArray(p.walls)) p.walls = [];
  p.walls.forEach(w=>{
    if (!w.id) w.id = "wall-" + Math.random().toString(36).slice(2,8);
    if (!w.label) w.label = "Mur";
    if (w.orientation !== "vertical") w.orientation = "horizontal";
    if (typeof w.length !== "number") w.length = 40;
    if (typeof w.x !== "number") w.x = 30;
    if (typeof w.y !== "number") w.y = 45;
  });
  p.shelves.forEach(sh=>{
    if (!sh.id) sh.id = "shelf-" + Math.random().toString(36).slice(2,8);
    if (!sh.label) sh.label = "Étagère";
    if (typeof sh.kind !== "string") sh.kind = "";
    if (sh.wall_id === undefined || sh.wall_id === null) sh.wall_id = "";
    if (!Number.isInteger(sh.tiers) || sh.tiers < 1) sh.tiers = 1;
    if (!Number.isInteger(sh.slots) || sh.slots < 1) sh.slots = (sh.slot_wine_ids||[]).length || 4;
    sh.tiers = clamp(sh.tiers, 1, 8); sh.slots = clamp(sh.slots, 1, 12);
    if (typeof sh.length !== "number") sh.length = 40;
    if (typeof sh.x !== "number") sh.x = 10;
    if (typeof sh.y !== "number") sh.y = 10;
    if (BUILTIN_WALL_IDS.includes(sh.wall_id)) sh.orientation = wallAxis(sh.wall_id);
    else if (sh.wall_id) { const w = wallById(sh.wall_id); if (w) sh.orientation = w.orientation; else sh.wall_id = ""; }
    if (!Array.isArray(sh.slot_wine_ids)) sh.slot_wine_ids = [];
    const n = sh.slots * sh.tiers;
    while (sh.slot_wine_ids.length < n) sh.slot_wine_ids.push(null);
    sh.slot_wine_ids.length = n;
  });
  if (activeWall !== "islands" && !wallById(activeWall)) activeWall = "north";
  if (selectedShelfId && !p.shelves.some(s=>s.id===selectedShelfId)) selectedShelfId = null;
  if (selectedWallId && !p.walls.some(w=>w.id===selectedWallId)) selectedWallId = null;
  syncCellSelection();
}
function shelfLocationLabel(sh, i){
  const slots = Math.max(1, sh.slots);
  const tier = Math.floor(i / slots) + 1, col = (i % slots) + 1;
  return (sh.label || "Étagère") + " · étage " + tier + " · place " + col;
}
function allPlacedWineIds(){
  const s = new Set();
  (state.plan?.shelves||[]).forEach(sh=> (sh.slot_wine_ids||[]).forEach(id=>{ if(id) s.add(id); }));
  return s;
}
function shelfFilledCount(sh){ return (sh.slot_wine_ids||[]).filter(Boolean).length; }
function shelfCapacity(sh){ return (sh.tiers||1) * (sh.slots||1); }
function slotWine(sh, tier, col){
  const wid = (sh.slot_wine_ids||[])[tier * sh.slots + col];
  return wid ? (state.wines.find(x=>x.id===wid) || null) : null;
}
// Vins actuellement rangés sur une étagère (bouteilles présentes dans les emplacements)
function shelfPlacedWines(sh){
  const list = [];
  (sh.slot_wine_ids||[]).forEach(id=>{ if (!id) return; const w = state.wines.find(x=>x.id===id); if (w) list.push(w); });
  return list;
}
// Un même vin peut occuper plusieurs cases : regroupe les bouteilles par vin pour les listes
function groupWineList(wines){
  const groups = [], byId = {};
  (wines||[]).forEach(w=>{
    const k = String(w.id);
    if (!byId[k]){ byId[k] = { wine: w, count: 0 }; groups.push(byId[k]); }
    byId[k].count++;
  });
  return groups;
}
// Vrai si l'étagère contient au moins une bouteille de ce vin
function shelfHasWine(sh, wineId){
  const id = Number(wineId);
  if (!id) return false;
  return (sh.slot_wine_ids||[]).some(wid => Number(wid) === id);
}
// Résumé des types de vins présents, par couleur : « 2 rouges · 1 blanc »
function shelfColorSummary(sh){
  const wines = shelfPlacedWines(sh);
  if (!wines.length) return "";
  const order = ["Rouge","Blanc","Rosé","Orange","Pétillant"];
  const counts = {};
  wines.forEach(w=>{ const c = (w.color || "Autre").trim() || "Autre"; counts[c] = (counts[c] || 0) + 1; });
  return Object.keys(counts).sort((a,b)=>{
    const ia = order.indexOf(a), ib = order.indexOf(b);
    return (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib);
  }).map(k=>{
    const n = counts[k];
    const base = k === "Pétillant" ? "pétillant" : k === "Rosé" ? "rosé" : k.toLowerCase();
    return n + " " + base + (n > 1 ? "s" : "");
  }).join(" · ");
}
// Type affiché sur le plan : le type choisi, complété par les couleurs réellement rangées ; sinon les couleurs seules
function shelfKindText(sh){
  const k = (sh.kind || "").trim(), sum = shelfColorSummary(sh);
  if (k && sum) return k + " — " + sum;
  return k || sum || "vide";
}

// ============ VUE DE DESSUS ============
function renderTopView(){
  const canvas = $("#caveCanvas"); if (!canvas) return;
  canvas.innerHTML = "";
  ["north","east","south","west"].forEach(id=>{ const w = document.createElement("div"); w.className = "room-wall " + id; canvas.appendChild(w); });
  [["north","Mur du fond"],["south","Mur de l'entrée"],["east","Mur de droite"],["west","Mur de gauche"]].forEach(([id,txt])=>{
    const l = document.createElement("span"); l.className = "room-label " + id; l.textContent = txt; canvas.appendChild(l);
  });
  // murs intérieurs ajoutés
  (state.plan.walls||[]).forEach(w=>{
    const vert = w.orientation === "vertical";
    const el = document.createElement("div");
    el.className = "wall-el " + (vert ? "vertical" : "horizontal") + (w.id === selectedWallId ? " selected" : "");
    el.dataset.wallId = w.id;
    el.style.left = w.x + "%"; el.style.top = w.y + "%";
    if (vert){ el.style.width = "16px"; el.style.height = w.length + "%"; }
    else { el.style.width = w.length + "%"; el.style.height = "16px"; }
    const tag = document.createElement("span"); tag.className = "wall-tag" + (w.y < 9 ? " below" : ""); tag.textContent = "🧱 " + w.label; el.appendChild(tag);
    const rh = document.createElement("span"); rh.className = "resize-handle " + (vert ? "vertical" : "horizontal"); rh.title = "Glisser pour allonger le mur"; el.appendChild(rh);
    el.addEventListener("pointerdown", (ev)=>{
      if (ev.target.classList.contains("resize-handle")) return;
      if (locateWineId !== null) clearLocate(false);
      selectedWallId = w.id; selectedShelfId = null; activeWall = w.id;
      renderPlan(); beginTopDrag(ev, "wall", w.id);
    });
    rh.addEventListener("pointerdown", (ev)=>{ ev.stopPropagation(); selectedWallId = w.id; beginTopDrag(ev, "wallresize", w.id, rh); });
    canvas.appendChild(el);
  });
  // étagères
  (state.plan.shelves||[]).forEach(sh=>{
    const vert = shelfAxis(sh) === "vertical";
    const el = document.createElement("div");
    el.className = "shelf-el " + (vert ? "vertical" : "horizontal") + (sh.id === selectedShelfId ? " selected" : "") + (sh.wall_id ? "" : " island") + (locateWineId !== null && shelfHasWine(sh, locateWineId) ? " located" : "");
    el.dataset.shelfId = sh.id;
    el.style.left = sh.x + "%"; el.style.top = sh.y + "%";
    if (vert){ el.style.width = "18px"; el.style.height = sh.length + "%"; }
    else { el.style.width = sh.length + "%"; el.style.height = "18px"; }
    const bar = document.createElement("div"); bar.className = "shelf-bar";
    if (!vert){
      const cnt = document.createElement("span"); cnt.className = "shelf-count"; cnt.textContent = shelfFilledCount(sh) + "/" + shelfCapacity(sh);
      bar.appendChild(cnt);
    }
    el.appendChild(bar);
    const tag = document.createElement("span"); tag.className = "shelf-tag" + (sh.y < 9 ? " below" : "");
    const filled = shelfFilledCount(sh);
    const kindTxt = shelfKindText(sh);
    tag.textContent = "⠿ " + sh.label + " · " + kindTxt + (vert ? " · " + filled + "/" + shelfCapacity(sh) : "");
    tag.title = sh.label + " — " + kindTxt + " · " + sh.tiers + " étage(s) × " + sh.slots + " place(s), " + filled + " bouteille(s) rangée(s)";
    el.appendChild(tag);
    const rh = document.createElement("span"); rh.className = "resize-handle " + (vert ? "vertical" : "horizontal"); rh.title = vert ? "Glisser pour changer la longueur" : "Glisser pour changer la longueur"; el.appendChild(rh);
    el.addEventListener("pointerdown", (ev)=>{
      if (ev.target.classList.contains("resize-handle")) return;
      if (locateWineId !== null) clearLocate(false);
      selectedShelfId = sh.id; selectedWallId = null; activeWall = sh.wall_id || "islands";
      renderPlan(); beginTopDrag(ev, "shelf", sh.id);
    });
    rh.addEventListener("pointerdown", (ev)=>{ ev.stopPropagation(); selectedShelfId = sh.id; selectedWallId = null; beginTopDrag(ev, "shelfresize", sh.id, rh); });
    canvas.appendChild(el);
  });
  const empty = $("#canvasEmpty"); if (empty) empty.hidden = ((state.plan.shelves||[]).length + (state.plan.walls||[]).length) > 0;
}
function beginTopDrag(ev, kind, id, handleEl){
  ev.preventDefault();
  const canvas = $("#caveCanvas"); if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const shelf = kind.startsWith("shelf") ? state.plan.shelves.find(s=>s.id===id) : null;
  const wall = kind.startsWith("wall") ? state.plan.walls.find(w=>w.id===id) : null;
  if (!shelf && !wall) return;
  const start = shelf
    ? { sx: ev.clientX, sy: ev.clientY, x: shelf.x, y: shelf.y, len: shelf.length }
    : { sx: ev.clientX, sy: ev.clientY, x: wall.x, y: wall.y, len: wall.length };
  const target = (handleEl ? handleEl.parentElement : (ev.currentTarget || canvas));
  try{ target.setPointerCapture(ev.pointerId); }catch(e){}
  canvas.classList.add("dragging");
  let moved = false;
  const thX = rect.width, thY = rect.height;
  function move(e){
    const dx = (e.clientX - start.sx) / thX * 100, dy = (e.clientY - start.sy) / thY * 100;
    if (Math.abs(e.clientX - start.sx) + Math.abs(e.clientY - start.sy) > 3) moved = true;
    if (!moved) return;
    if (shelf){
      const vert = shelfAxis(shelf) === "vertical";
      if (kind === "shelfresize"){
        shelf.length = clamp(start.len + (vert ? dy : dx), 12, Math.max(12, 97 - (vert ? start.y : start.x)));
      } else {
        shelf.x = clamp(start.x + dx, 1, vert ? 95 : 96 - shelf.length);
        shelf.y = clamp(start.y + dy, 1, vert ? 96 - shelf.length : 96);
      }
    } else if (wall){
      const vert = wall.orientation === "vertical";
      if (kind === "wallresize"){
        wall.length = clamp(start.len + (vert ? dy : dx), 10, 96);
      } else {
        wall.x = clamp(start.x + dx, 0, vert ? 94 : 96 - wall.length);
        wall.y = clamp(start.y + dy, 0, vert ? 96 - wall.length : 94);
      }
    }
    drawTopPositions();
  }
  function up(e){
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    canvas.classList.remove("dragging");
    if (!moved) return;
    if (shelf && kind === "shelf"){
      snapShelfAfterDrag(shelf);
      avoidOverlapOnWall(shelf);
      activeWall = shelf.wall_id || "islands";
    }
    persistPlan("Disposition sauvegardée ✓");
  }
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}
function drawTopPositions(){
  const canvas = $("#caveCanvas"); if (!canvas) return;
  canvas.querySelectorAll(".shelf-el").forEach(el=>{
    const sh = state.plan.shelves.find(s=>s.id===el.dataset.shelfId); if (!sh) return;
    el.style.left = sh.x + "%"; el.style.top = sh.y + "%";
    if (shelfAxis(sh) === "vertical"){ el.style.width = "18px"; el.style.height = sh.length + "%"; }
    else { el.style.width = sh.length + "%"; el.style.height = "18px"; }
  });
  canvas.querySelectorAll(".wall-el").forEach(el=>{
    const w = state.plan.walls.find(x=>x.id===el.dataset.wallId); if (!w) return;
    el.style.left = w.x + "%"; el.style.top = w.y + "%";
    if (w.orientation === "vertical"){ el.style.width = "16px"; el.style.height = w.length + "%"; }
    else { el.style.width = w.length + "%"; el.style.height = "16px"; }
  });
}
// Après un dépôt : adosse l'étagère au mur le plus proche, sinon elle devient un îlot.
function snapShelfAfterDrag(sh){
  const canvas = $("#caveCanvas"); if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const axis = shelfAxis(sh);
  const wpx = axis === "vertical" ? 18 : sh.length / 100 * rect.width;
  const hpx = axis === "vertical" ? sh.length / 100 * rect.height : 18;
  const left = sh.x / 100 * rect.width, top = sh.y / 100 * rect.height;
  const right = left + wpx, bottom = top + hpx;
  const cx = left + wpx / 2, cy = top + hpx / 2;
  // distance entre le bord de l'étagère et chaque mur (0 = contact) : une étagère longue peut ainsi atteindre n'importe quel mur
  const dists = [ ["north", top], ["south", rect.height - bottom], ["west", left], ["east", rect.width - right] ].sort((a,b)=>a[1]-b[1]);
  const [wid, dist] = dists[0];
  const threshold = Math.min(rect.width, rect.height) * 0.17;
  // murs intérieurs ajoutés : distance au segment si l'étagère le longe (ou le chevauche)
  let bestCustom = null, bestCustomDist = Infinity;
  (state.plan.walls||[]).forEach(w=>{
    const wx = w.x / 100 * rect.width, wy = w.y / 100 * rect.height, wlen = w.length / 100 * (w.orientation === "vertical" ? rect.height : rect.width);
    let d = Infinity;
    if (w.orientation === "vertical"){
      if (bottom >= wy - 10 && top <= wy + wlen + 10){ const wc = wx + 8; d = Math.max(0, left - wc, wc - right); }
    } else {
      if (right >= wx - 10 && left <= wx + wlen + 10){ const wc = wy + 8; d = Math.max(0, top - wc, wc - bottom); }
    }
    if (d < bestCustomDist){ bestCustomDist = d; bestCustom = w; }
  });
  if (bestCustom && bestCustomDist <= threshold && bestCustomDist <= dist){
    const w = bestCustom, len = clamp(sh.length, 12, 90);
    if (w.orientation === "vertical"){
      sh.y = clamp(cy / rect.height * 100 - len / 2, 2, 98 - len); sh.x = clamp(w.x + 3, 1, 90);
    } else {
      sh.x = clamp(cx / rect.width * 100 - len / 2, 2, 98 - len); sh.y = clamp(w.y + 3, 1, 90);
    }
    sh.length = len; sh.wall_id = w.id; sh.orientation = w.orientation;
    return;
  }
  if (dist <= threshold){
    const wall = wallById(wid);
    const len = clamp(sh.length, 12, 90);
    if (wall.orientation === "horizontal"){
      sh.x = clamp(cx / rect.width * 100 - len / 2, 3, 97 - len);
      sh.y = wid === "north" ? 2.5 : 91;
    } else {
      sh.y = clamp(cy / rect.height * 100 - len / 2, 3, 97 - len);
      sh.x = wid === "west" ? 2.5 : 89.5;
    }
    sh.length = len; sh.wall_id = wid; sh.orientation = wall.orientation;
  } else {
    sh.wall_id = "";
    if (axis === "vertical"){ sh.length = clamp(sh.length, 12, 90); sh.x = clamp(sh.x, 1, 95); sh.y = clamp(sh.y, 1, 96 - sh.length); }
    else { sh.length = clamp(sh.length, 12, 92); sh.x = clamp(sh.x, 1, 96 - sh.length); sh.y = clamp(sh.y, 1, 95); }
  }
}
// Place une étagère sur un mur donné (vue de dessus) : l'axe le long du mur est conservé.
function placeShelfOnWall(sh, wallId){
  if (!wallId){ sh.wall_id = ""; sh.orientation = "horizontal"; sh.x = 34; sh.y = 42; sh.length = 32; return; }
  const wall = wallById(wallId); if (!wall) return;
  const axisBefore = shelfAxis(sh);
  const len = clamp(sh.length || 40, 12, 88);
  const along = axisBefore === wall.orientation ? (wall.orientation === "vertical" ? sh.y : sh.x) : null;
  sh.wall_id = wallId; sh.orientation = wall.orientation; sh.length = len;
  const center = along === null ? 50 - len / 2 : along;
  if (wall.orientation === "horizontal"){
    sh.x = clamp(center, 4, 96 - len);
    sh.y = wallId === "north" ? 2.5 : wallId === "south" ? 91 : clamp(wall.y + 3, 2, 90);
  } else {
    sh.y = clamp(center, 4, 96 - len);
    sh.x = wallId === "west" ? 2.5 : wallId === "east" ? 89.5 : clamp(wall.x + 3, 2, 90);
  }
}
// Étagère la plus à droite le long d'un mur (pour placer une nouvelle étagère sans chevaucher).
function wallIntervals(wallId, exceptId){
  return (state.plan.shelves||[]).filter(s=>s.wall_id===wallId && s.id !== exceptId).map(s=>{
    const axis = shelfAxis(s); const start = axis === "vertical" ? s.y : s.x;
    return [start, start + s.length];
  }).sort((a,b)=>a[0]-b[0]);
}
// Première place libre le long d'un mur (ou dernière place disponible si le mur est presque plein)
function nextFreeAlong(wallId, len){
  const existing = wallIntervals(wallId);
  let cur = 4;
  for (const [a,b] of existing){
    if (a - cur >= len) return cur;
    cur = Math.max(cur, b);
  }
  return cur + len <= 97 ? cur : clamp(cur - len - 2, 3, Math.max(3, 97 - len));
}
// Après un dépôt sur un mur : si l'étagère chevauche une autre étagère du même mur, on la décale vers l'intervalle libre le plus proche
function avoidOverlapOnWall(sh){
  if (!sh.wall_id) return;
  const axis = shelfAxis(sh), len = sh.length, key = axis === "vertical" ? "y" : "x";
  const others = wallIntervals(sh.wall_id, sh.id);
  const cand = sh[key], candEnd = cand + len;
  const ov = others.reduce((m,[a,b]) => Math.max(m, Math.min(candEnd, b) - Math.max(cand, a)), 0);
  const sameSpan = others.reduce((m,[a,b]) => Math.max(m, Math.min(len, b - a)), 0) || len;
  if (ov * 100 / Math.min(len, sameSpan) < 12) return; // simple frôlement : on respecte le choix de l'utilisateur
  const gaps = []; let cur = 3;
  others.forEach(([a,b])=>{ if (a - cur >= len) gaps.push([cur, a]); cur = Math.max(cur, b); });
  if (97 - cur >= len) gaps.push([cur, 97]);
  if (!gaps.length) return; // mur plein : on laisse l'étagère où elle a été déposée
  let best = null, bestD = Infinity;
  gaps.forEach(([g0,g1])=>{ const p = clamp(cand, g0, g1 - len); const d = Math.abs(p - cand); if (d < bestD){ bestD = d; best = p; } });
  sh[key] = best;
}

// ============ VUE DE FACE ============
function renderFrontView(){
  const tabsEl = $("#wallTabs"), elev = $("#elevation");
  if (!tabsEl || !elev) return;
  ensurePlan();
  tabsEl.innerHTML = "";
  allWalls().forEach(w=>{
    const b = document.createElement("button"); b.type = "button";
    b.className = "wall-tab" + (activeWall === w.id ? " active" : "") + (w.id === selectedWallId ? " selected" : "");
    b.textContent = w.label; b.dataset.wall = w.id;
    b.title = w.builtin ? "Voir ce mur de face" : "Mur ajouté — cliquez pour le voir de face";
    b.onclick = ()=>{ if (locateWineId !== null) clearLocate(false); activeWall = w.id; selectedWallId = w.builtin ? null : w.id; selectedShelfId = null; renderPlan(); };
    tabsEl.appendChild(b);
  });
  const isl = document.createElement("button"); isl.type = "button";
  isl.className = "wall-tab" + (activeWall === "islands" ? " active" : "");
  isl.textContent = "🏝️ Îlots"; isl.dataset.wall = "islands"; isl.title = "Étagères non adossées à un mur";
  isl.onclick = ()=>{ if (locateWineId !== null) clearLocate(false); activeWall = "islands"; selectedWallId = null; selectedShelfId = null; renderPlan(); };
  tabsEl.appendChild(isl);

  elev.innerHTML = "";
  elev.classList.toggle("islands-mode", activeWall === "islands");
  if (activeWall === "islands"){
    const shelves = (state.plan.shelves||[]).filter(s=>!s.wall_id);
    if (!shelves.length){ elev.innerHTML = '<div class="elev-empty"><div class="elev-empty-ico">🏝️</div><b>Aucun îlot central.</b><div class="hint">Ajoutez un îlot ou déposez une étagère au centre de la pièce dans la vue de dessus.</div></div>'; return; }
    elev.style.minHeight = "0";
    const wrap = document.createElement("div"); wrap.className = "islands-floor";
    shelves.forEach(sh=>{ wrap.appendChild(buildFurniture(sh, true)); });
    elev.appendChild(wrap);
    bindFurniture(elev);
    return;
  }
  const wall = wallById(activeWall);
  elev.style.minHeight = "";
  const shelves = (state.plan.shelves||[]).filter(s=>s.wall_id === activeWall);
  // fond du mur : papier peint / pierre + plinthe
  const decor = document.createElement("div"); decor.className = "elev-decor " + (wall ? wall.orientation : "horizontal");
  decor.innerHTML = '<span class="elev-decor-label">' + esc(wall ? wall.label : "") + '</span>';
  elev.appendChild(decor);
  if (!shelves.length){
    const emp = document.createElement("div"); emp.className = "elev-empty";
    emp.innerHTML = '<div class="elev-empty-ico">🧱</div><b>Aucune étagère devant ' + esc(wall ? wall.label : "ce mur") + '.</b><div class="hint">Sélectionnez ce mur puis cliquez « Ajouter une étagère » : elle se placera ici, vue de face.</div>';
    elev.appendChild(emp);
    return;
  }
  let maxH = 260;
  const wAxis = wall ? wall.orientation : "horizontal";
  shelves.forEach(sh=>{
    const f = buildFurniture(sh, false);
    const along = wAxis === "vertical" ? sh.y : sh.x;
    f.style.left = clamp(along, 0, 98) + "%";
    f.style.width = "calc(" + clamp(sh.length, 8, 98) + "% - 3px)";
    elev.appendChild(f);
    const est = 64 + sh.tiers * 76 + 18;
    maxH = Math.max(maxH, est, f.offsetTop + f.offsetHeight + 22);
  });
  elev.style.minHeight = maxH + "px";
  bindFurniture(elev);
}
// Construit un meuble (étagère vue de face) : en-tête + grille étages × places.
function buildFurniture(sh, island){
  const active = sh.id === selectedShelfId;
  const locatedShelf = locateWineId !== null && shelfHasWine(sh, locateWineId);
  const f = document.createElement("div");
  f.className = "furniture" + (active ? " selected" : "") + (island ? " island-furniture" : "") + (locatedShelf ? " located" : "");
  f.dataset.shelfId = sh.id;
  f.title = sh.label + " — " + sh.tiers + " étage(s) × " + sh.slots + " place(s)";
  const head = document.createElement("div"); head.className = "furn-head";
  head.innerHTML = '<button type="button" class="furn-title" title="Sélectionner cette étagère pour la régler"><span class="furn-head-txt"><span class="furn-name">' + esc(sh.label) + '</span><span class="furn-kind">' + esc(shelfKindText(sh)) + '</span></span><span class="furn-cap">' + sh.tiers + " ét. × " + sh.slots + '</span></button>'
    + '<button type="button" class="furn-selall" aria-label="Tout sélectionner sur cette étagère" aria-pressed="false" title="Tout sélectionner sur cette étagère">☑</button>';
  const titleBtn = head.querySelector(".furn-title");
  titleBtn.onclick = (ev)=>{ ev.stopPropagation(); selectedShelfId = sh.id; selectedWallId = null; refreshPlanSelectionPanels(); };
  const allBtn = head.querySelector(".furn-selall");
  allBtn.onclick = (ev)=>{ ev.stopPropagation(); if (!planBusy) toggleShelfCellSelection(sh.id); };
  f.appendChild(head);
  const body = document.createElement("div"); body.className = "furn-body"; body.style.gridTemplateColumns = "repeat(" + sh.slots + ", minmax(0,1fr))";
  for (let t = 0; t < sh.tiers; t++){
    for (let c = 0; c < sh.slots; c++){
      const idx = t * sh.slots + c;
      const w = slotWine(sh, t, c);
      const isSel = isCellSelected(sh.id, idx);
      const isLoc = locateWineId !== null && Number((sh.slot_wine_ids || [])[idx]) === Number(locateWineId);
      const cell = document.createElement("button"); cell.type = "button";
      cell.className = "furn-slot" + (w ? " filled" : "") + (isSel ? " selected" : "") + (isLoc ? " located" : "");
      cell.dataset.shelfId = sh.id; cell.dataset.tier = String(t); cell.dataset.col = String(c);
      cell.setAttribute("aria-pressed", isSel ? "true" : "false");
      cell.setAttribute("aria-label", (w ? w.name + " " + w.vintage + " — " : "Case vide — ") + shelfLocationLabel(sh, idx) + (isSel ? " — sélectionnée" : " — cliquer pour sélectionner"));
      cell.title = w ? (w.name + " " + w.vintage + " — cliquer pour sélectionner ou désélectionner") : ("Case vide — cliquer pour sélectionner (" + shelfLocationLabel(sh, idx) + ")");
      if (w){
        cell.innerHTML = bottleSVG(w, 58) + '<span class="furn-vint">' + esc(String(w.vintage || "").slice(2)) + '</span>';
      } else {
        cell.innerHTML = '<span class="plus">+</span>';
      }
      body.appendChild(cell);
    }
  }
  f.appendChild(body);
  return f;
}
function bindFurniture(root){
  root.querySelectorAll(".furn-slot").forEach(btn=>{
    btn.onclick = (ev)=>{
      ev.stopPropagation();
      if (planBusy) return;
      const sh = state.plan.shelves.find(x=>x.id===btn.dataset.shelfId); if (!sh) return;
      const idx = Number(btn.dataset.tier) * sh.slots + Number(btn.dataset.col);
      toggleCellSelection(sh.id, idx, !!ev.shiftKey);
    };
  });
}

// ============ SÉLECTION DES CASES ET CHOIX DU VIN ============
// Un clic sur une case (vide ou remplie) la coche ou la décoche ; on peut en cocher sur plusieurs étagères et plusieurs murs.
function isCellSelected(shelfId, idx){
  return selectedCells.some(c => c.shelfId === shelfId && c.idx === idx);
}
// Retire de la sélection les cases dont l'étagère a été supprimée ou dont la grille a rétréci
function syncCellSelection(){
  const shelves = state.plan?.shelves || [];
  const seen = {}, next = [];
  selectedCells.forEach(c=>{
    if (!c) return;
    const sh = shelves.find(x=>x.id === c.shelfId); if (!sh) return;
    const idx = Number(c.idx);
    if (!Number.isInteger(idx) || idx < 0 || idx >= shelfCapacity(sh)) return;
    const key = c.shelfId + ":" + idx; if (seen[key]) return;
    seen[key] = true; next.push({ shelfId: c.shelfId, idx: idx });
  });
  selectedCells = next;
  if (cellSelectionAnchor){
    const a = cellSelectionAnchor, sh = shelves.find(x=>x.id === a.shelfId);
    if (!sh || !Number.isInteger(a.idx) || a.idx < 0 || a.idx >= shelfCapacity(sh)) cellSelectionAnchor = null;
  }
  return selectedCells;
}
// Met à jour la sélection de l'étagère (et du mur) dans la vue de dessus et le panneau latéral, sans re-rendre la vue de face
function refreshPlanSelectionPanels(){
  $$("#caveCanvas .shelf-el").forEach(el=> el.classList.toggle("selected", el.dataset.shelfId === selectedShelfId));
  $$("#caveCanvas .wall-el").forEach(el=> el.classList.toggle("selected", el.dataset.wallId === selectedWallId));
  $$("#elevation .furniture").forEach(el=> el.classList.toggle("selected", el.dataset.shelfId === selectedShelfId));
  renderShelfIndex();
  renderShelfEditor();
}
// Reflète la sélection sur les cases visibles et met à jour le panneau d'action
function refreshCellSelectionUI(opts){
  syncCellSelection();
  const lookup = {};
  selectedCells.forEach(c=>{ lookup[c.shelfId + ":" + c.idx] = true; });
  $$("#elevation .furn-slot").forEach(btn=>{
    const sh = state.plan.shelves.find(x=>x.id === btn.dataset.shelfId); if (!sh) return;
    const tier = Number(btn.dataset.tier), col = Number(btn.dataset.col), idx = tier * sh.slots + col;
    const on = !!lookup[sh.id + ":" + idx];
    btn.classList.toggle("selected", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    const w = slotWine(sh, tier, col);
    btn.title = (w ? w.name + " " + w.vintage + " — " : "Case vide — ") + shelfLocationLabel(sh, idx) + (on ? " — sélectionnée (cliquer pour désélectionner)" : " — cliquer pour sélectionner");
  });
  $$("#elevation .furn-selall").forEach(btn=>{
    const f = btn.closest(".furniture"); if (!f) return;
    const sh = state.plan.shelves.find(x=>x.id === f.dataset.shelfId); if (!sh) return;
    const cap = shelfCapacity(sh), cnt = selectedCells.filter(c=>c.shelfId === sh.id).length;
    const all = cap > 0 && cnt === cap;
    btn.classList.toggle("all-on", all);
    btn.setAttribute("aria-pressed", all ? "true" : "false");
    const label = all ? "Tout désélectionner sur cette étagère" : "Tout sélectionner sur cette étagère";
    btn.title = label; btn.setAttribute("aria-label", label);
  });
  renderPlanActionBar();
  if (opts && opts.panels) refreshPlanSelectionPanels();
}
// Clic simple : coche/décoche la case. Maj+clic : coche toute la plage depuis la dernière case cliquée, sur la même étagère.
function toggleCellSelection(shelfId, idx, range){
  syncCellSelection();
  const sh = state.plan.shelves.find(x=>x.id === shelfId); if (!sh) return;
  const cap = shelfCapacity(sh); idx = Number(idx);
  if (!Number.isInteger(idx) || idx < 0 || idx >= cap) return;
  if (range && cellSelectionAnchor && cellSelectionAnchor.shelfId === shelfId){
    const lo = Math.min(cellSelectionAnchor.idx, idx), hi = Math.max(cellSelectionAnchor.idx, idx);
    for (let i = lo; i <= hi; i++){ if (!isCellSelected(shelfId, i)) selectedCells.push({ shelfId: shelfId, idx: i }); }
  } else {
    const existing = selectedCells.findIndex(c=>c.shelfId === shelfId && c.idx === idx);
    if (existing >= 0){
      selectedCells.splice(existing, 1);
      if (cellSelectionAnchor && cellSelectionAnchor.shelfId === shelfId && cellSelectionAnchor.idx === idx) cellSelectionAnchor = null;
    } else {
      selectedCells.push({ shelfId: shelfId, idx: idx });
      cellSelectionAnchor = { shelfId: shelfId, idx: idx };
    }
  }
  if (!selectedCells.length){ cellSelectionAnchor = null; cellWineQuery = ""; }
  selectedShelfId = sh.id; selectedWallId = null;
  refreshCellSelectionUI({ panels: true });
}
// Bouton ☑ de l'en-tête d'une étagère : coche toutes ses cases, ou les décoche si elles le sont déjà toutes
function toggleShelfCellSelection(shelfId){
  syncCellSelection();
  const sh = state.plan.shelves.find(x=>x.id === shelfId); if (!sh) return;
  const cap = shelfCapacity(sh);
  const all = cap > 0 && selectedCells.filter(c=>c.shelfId === shelfId).length === cap;
  if (all){
    selectedCells = selectedCells.filter(c=>c.shelfId !== shelfId);
  } else {
    for (let i = 0; i < cap; i++){ if (!isCellSelected(shelfId, i)) selectedCells.push({ shelfId: shelfId, idx: i }); }
  }
  if (cellSelectionAnchor && cellSelectionAnchor.shelfId === shelfId) cellSelectionAnchor = null;
  if (!selectedCells.length){ cellSelectionAnchor = null; cellWineQuery = ""; }
  selectedShelfId = sh.id; selectedWallId = null;
  refreshCellSelectionUI({ panels: true });
}
function clearCellSelection(rerender){
  selectedCells = []; cellSelectionAnchor = null; cellWineQuery = "";
  if (rerender === false) return;
  refreshCellSelectionUI();
}
function cellWineMatches(w, q){
  if (!q) return true;
  return norm([w.name, w.vintage, w.producer, w.region, w.aoc, w.grape, w.color].filter(Boolean).join(" ")).includes(q);
}
function renderPlanWineChoices(){
  const box = $("#cellWineChoices"); if (!box) return;
  const wines = state.wines || [];
  if (!wines.length){ box.innerHTML = '<div class="ca-empty"><b>Aucun vin dans votre cave.</b><span>Ajoutez d’abord un vin depuis l’onglet « Ajouter un vin ».</span></div>'; return; }
  const raw = cellWineQuery.trim(), q = norm(raw);
  const list = wines.filter(w => cellWineMatches(w, q)).sort((a,b)=>{
    const da = Number(a.quantity || 0) > 0 ? 0 : 1, db = Number(b.quantity || 0) > 0 ? 0 : 1;
    if (da !== db) return da - db;
    return String(a.name || "").localeCompare(String(b.name || ""), "fr") || (Number(a.vintage || 0) - Number(b.vintage || 0));
  });
  if (!list.length){ box.innerHTML = '<div class="ca-empty"><b>Aucun vin ne correspond à « ' + esc(raw) + ' ».</b><span>Essayez un autre nom, un producteur, un millésime ou une région.</span></div>'; return; }
  const n = selectedCells.length;
  box.innerHTML = list.map(w=>{
    const qty = Number(w.quantity || 0);
    const sub = [w.vintage ? String(w.vintage) : "", w.producer, qty > 0 ? plural(qty, "bouteille") + " en stock" : "hors stock"].filter(Boolean).join(" · ");
    const fullName = w.name + (w.vintage ? " " + w.vintage : "");
    return '<button type="button" class="ca-wine" data-ca-wine="' + Number(w.id) + '" title="Remplir ' + n + ' case' + (n > 1 ? 's' : '') + ' avec ' + esc(fullName) + '">'
      + '<span class="ca-wine-dot" style="background:' + colorHex(w.color) + '" aria-hidden="true"></span>'
      + '<span class="ca-wine-main"><b>' + esc(w.name || "Vin sans nom") + '</b><span>' + esc(sub || "—") + '</span></span>'
      + '<span class="ca-wine-go" aria-hidden="true">Mettre →</span>'
      + '</button>';
  }).join("");
}
// ============ ÉTAGÈRE CLIQUÉE DEPUIS L'ACCUEIL ============
// Ouvre le plan directement sur l'étagère choisie dans l'aperçu de l'accueil, puis la met en évidence quelques secondes
function openShelfFromHome(shelfId){
  const sh = state.plan ? (state.plan.shelves || []).find(x=>x.id === shelfId) : null;
  if (!sh){ setTab("plan"); return; }
  selectedCells = []; cellSelectionAnchor = null; cellWineQuery = "";
  if (locateWineId !== null || locateShelfId !== null) clearLocate(false);
  selectedShelfId = sh.id; selectedWallId = null; activeWall = sh.wall_id || "islands";
  setTab("plan");
  renderPlan();
  revealShelfFromHome(sh.id);
}
// Fait défiler la vue de face jusqu'à l'étagère et l'entoure un instant d'un halo (classe .shelf-focus)
function revealShelfFromHome(shelfId){
  const run = ()=>{
    const target = Array.prototype.find.call(document.querySelectorAll("#elevation .furniture"), el => el.dataset.shelfId === shelfId);
    if (!target) return;
    // Défilement horizontal de la vue de face (les étagères peuvent dépasser à droite)
    const scroller = target.closest(".elevation-scroll");
    if (scroller && scroller.scrollTo){
      const left = Math.max(0, target.offsetLeft - Math.max(0, (scroller.clientWidth - target.offsetWidth) / 2));
      try{ scroller.scrollTo({ left: left, behavior: "smooth" }); }catch(e){ scroller.scrollLeft = left; }
    }
    // Défilement vertical de la page pour amener l'étagère au centre de l'écran
    try{
      const rect = target.getBoundingClientRect();
      const top = Math.max(0, rect.top + window.pageYOffset - Math.max(72, (window.innerHeight - rect.height) / 2));
      window.scrollTo({ top: top, behavior: "smooth" });
    }catch(e){}
    target.classList.remove("shelf-focus");
    void target.offsetWidth; // relance l'animation si on reclique très vite sur la même étagère
    target.classList.add("shelf-focus");
    const reduce = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    clearTimeout(shelfFocusTimer);
    shelfFocusTimer = setTimeout(()=>{ target.classList.remove("shelf-focus"); shelfFocusTimer = null; }, reduce ? 2600 : 2200);
  };
  if (window.requestAnimationFrame) requestAnimationFrame(()=> requestAnimationFrame(run));
  else setTimeout(run, 60);
}
// Panneau flottant : dès qu'une case est cochée, il liste les vins et les actions sur la sélection
function renderPlanActionBar(){
  const box = $("#planAction"); if (!box) return;
  const cells = syncCellSelection();
  if (!cells.length){ box.hidden = true; box.innerHTML = ""; return; }
  const keepSearch = !!(document.activeElement && document.activeElement.id === "cellWineSearch");
  const shelfIds = {};
  let filled = 0;
  cells.forEach(c=>{
    shelfIds[c.shelfId] = true;
    const sh = state.plan.shelves.find(x=>x.id === c.shelfId);
    if (sh && sh.slot_wine_ids[c.idx]) filled++;
  });
  const n = cells.length, shelfCount = Object.keys(shelfIds).length;
  const title = plural(n, "case sélectionnée", "cases sélectionnées");
  let sub = 'Choisissez un vin : il remplira ' + (shelfCount > 1 ? 'les ' + n + ' cases, réparties sur ' + plural(shelfCount, "étagère") : (n > 1 ? 'les ' + n + ' cases' : 'la case')) + '.';
  if (filled) sub += ' Les cases déjà remplies seront remplacées.';
  box.innerHTML = '<span class="cell-action-live" id="planActionLive" role="status" aria-live="polite">' + esc(title) + '.</span>'
    + '<div class="ca-head"><span class="ca-ico" aria-hidden="true">☑️</span><div class="ca-head-txt"><b id="planActionCount">' + esc(title) + '</b><span>' + esc(sub) + '</span></div><button type="button" class="ca-x" data-ca-deselect aria-label="Tout désélectionner" title="Tout désélectionner">✕</button></div>'
    + '<div class="ca-body">'
    +   '<div class="ca-tools"><button type="button" class="ca-tool ca-tool-danger" data-ca-empty' + (filled ? '' : ' disabled') + '>🗑️ Vider les cases sélectionnées</button><button type="button" class="ca-tool" data-ca-deselect>✕ Tout désélectionner</button></div>'
    +   '<label class="ca-search" for="cellWineSearch"><span aria-hidden="true">🔎</span><input id="cellWineSearch" type="search" placeholder="Rechercher un vin (nom, producteur, région…)" autocomplete="off" value="' + esc(cellWineQuery) + '"></label>'
    +   '<div id="cellWineChoices" class="ca-choices"></div>'
    + '</div>';
  box.hidden = false;
  renderPlanWineChoices();
  if (keepSearch){ const inp = $("#cellWineSearch"); if (inp){ inp.focus(); try{ inp.setSelectionRange(inp.value.length, inp.value.length); }catch(e){} } }
}
// Remplit toutes les cases sélectionnées avec le vin choisi, en une seule sauvegarde
async function applyWineToSelectedCells(wineId){
  if (planBusy) return;
  const w = state.wines.find(x => Number(x.id) === Number(wineId)); if (!w) return;
  const cells = syncCellSelection().slice();
  if (!cells.length) return;
  const previous = cells.map(c=>{
    const sh = state.plan.shelves.find(x=>x.id === c.shelfId);
    return sh ? (sh.slot_wine_ids[c.idx] || null) : null;
  });
  cells.forEach(c=>{
    const sh = state.plan.shelves.find(x=>x.id === c.shelfId);
    if (sh) sh.slot_wine_ids[c.idx] = w.id;
  });
  planBusy = true;
  const ok = await persistPlan(null);
  planBusy = false;
  if (!ok){
    cells.forEach((c, i)=>{
      const sh = state.plan.shelves.find(x=>x.id === c.shelfId);
      if (sh) sh.slot_wine_ids[c.idx] = previous[i];
    });
    refreshCellSelectionUI({ panels: true });
    return;
  }
  const n = cells.length;
  clearCellSelection(false);
  renderPlan();
  toast(n + " case" + (n > 1 ? "s" : "") + " remplie" + (n > 1 ? "s" : "") + " avec " + w.name + (w.vintage ? " " + w.vintage : ""));
}
// Vide uniquement les cases remplies parmi les cases sélectionnées, puis efface la sélection
async function emptySelectedCells(){
  if (planBusy) return;
  const cells = syncCellSelection().slice();
  if (!cells.length) return;
  const toClear = cells.filter(c=>{
    const sh = state.plan.shelves.find(x=>x.id === c.shelfId);
    return !!(sh && sh.slot_wine_ids[c.idx]);
  });
  if (!toClear.length){ toast("Les cases sélectionnées sont déjà vides"); return; }
  planBusy = true;
  toClear.forEach(c=>{
    const sh = state.plan.shelves.find(x=>x.id === c.shelfId);
    if (sh) sh.slot_wine_ids[c.idx] = null;
  });
  const ok = await persistPlan(null);
  planBusy = false;
  if (!ok){
    await loadState();
    return;
  }
  const n = toClear.length;
  clearCellSelection(false);
  renderPlan();
  toast(n + " case" + (n > 1 ? "s" : "") + " vidée" + (n > 1 ? "s" : ""));
}

// ============ ÉTAT GÉNÉRAL DU PLAN ============
function renderPlan(){
  ensurePlan();
  const nameEl = $("#planName"); if (nameEl && document.activeElement !== nameEl) nameEl.value = state.plan.name || "";
  renderTopView();
  renderFrontView();
  renderShelfIndex();
  renderShelfEditor();
  renderPlanLegendHomeMini();
  renderLocateBanner();
  renderPlanActionBar();
  const sum = $("#planSummary");
  const placedCount = (state.plan.shelves || []).reduce((a, sh) => a + shelfFilledCount(sh), 0);
  if (sum) sum.textContent = (state.plan.shelves||[]).length + " étagère(s) • " + placedCount + " bouteille(s) rangée(s) • " + allPlacedWineIds().size + " vin(s) différent(s) • " + (state.plan.walls||[]).length + " mur(s) ajouté(s)";
}
async function persistPlan(msg){
  try{
    state.plan.rows = 0; state.plan.cols = 0;
    await post("/api/plan/update", {plan: clonePlan(state.plan)});
    planDirty = false;
    await loadState();
    if (msg) toast(msg);
    return true;
  }catch(e){ toast(e.message, true); return false; }
}
function renderPlanLegendHomeMini(){
  const leg = $("#planLegend");
  if (leg){
    leg.innerHTML = state.wines.map(w=>{
      const locs = winePlacements(w.id);
      const multi = locs.length > 1 ? '<span class="legend-count" title="' + esc(locs.map(l=>l.full).join(" ; ")) + '">' + locs.length + ' emplacements</span>' : '';
      return '<div class="legend-row"><span>🍷 ' + esc(w.name) + ' ' + esc(String(w.vintage || "")) + '</span><b>' + (locs.length ? '📍 ' + multi + esc(locs[0].label) : '<span class="muted">non rangé</span>') + '</b></div>';
    }).join("") || '<p class="hint">Aucun vin pour le moment.</p>';
  }
  const home = $("#homePlan");
  const homeCfg = $("#homePlanConfig");
  if (homeCfg) homeCfg.onclick = ()=> setTab("plan");
  if (home && state.plan){
    const shelves = state.plan.shelves || [];
    if (homeShelfId && !shelves.some(x=>x.id === homeShelfId)) homeShelfId = null;
    home.className = "mini-cave" + (shelves.length ? "" : " is-empty");
    home.innerHTML = "";
    home.setAttribute("role", "group");
    home.setAttribute("aria-label", "Aperçu cliquable de la cave : cliquez une étagère pour voir ses vins, une pastille pour ouvrir la fiche d’un vin");
    if (!shelves.length){
      home.innerHTML = '<div class="mc-empty"><span class="mc-empty-ico" aria-hidden="true">🍾</span><b>Cave vide</b><span class="hint">Ouvrez le plan pour ajouter vos premières étagères et y ranger vos vins.</span><span class="mc-empty-cta">Dessiner ma cave →</span></div>';
    } else {
      ["north","east","south","west"].forEach(id=>{ const w = document.createElement("div"); w.className = "mc-wall " + id; home.appendChild(w); });
      // 1) les étagères (boutons) ; 2) les pastilles des vins, ajoutées après pour rester cliquables au-dessus
      shelves.forEach(sh=>{
        const vert = shelfAxis(sh) === "vertical";
        const bar = document.createElement("button"); bar.type = "button";
        const filled = shelfFilledCount(sh), cap = shelfCapacity(sh);
        bar.className = "mc-shelf " + (vert ? "vertical" : "horizontal") + (sh.id === homeShelfId ? " on" : "") + (locateWineId !== null && shelfHasWine(sh, locateWineId) ? " located" : "");
        bar.dataset.shelfId = sh.id;
        bar.setAttribute("aria-pressed", sh.id === homeShelfId ? "true" : "false");
        bar.title = "Voir les vins de l’étagère « " + sh.label + " » — " + shelfKindText(sh) + " · " + filled + "/" + cap + " bouteille(s)";
        bar.setAttribute("aria-label", "Afficher les vins de l’étagère " + sh.label + " (" + filled + " sur " + cap + " places)");
        bar.style.left = sh.x + "%"; bar.style.top = sh.y + "%";
        if (vert){ bar.style.width = "8px"; bar.style.height = sh.length + "%"; }
        else { bar.style.width = sh.length + "%"; bar.style.height = "8px"; }
        home.appendChild(bar);
      });
      shelves.forEach(sh=>{
        const vert = shelfAxis(sh) === "vertical";
        (sh.slot_wine_ids||[]).forEach((wid,i)=>{
          if(!wid) return;
          const w = state.wines.find(x=>Number(x.id)===Number(wid)); if(!w) return;
          const dot = document.createElement("button"); dot.type = "button";
          dot.className = "mc-dot" + (locateWineId !== null && Number(w.id) === Number(locateWineId) ? " located" : "");
          dot.dataset.wineId = String(w.id);
          dot.title = w.name + " " + (w.vintage || "") + " — voir la fiche du vin";
          dot.setAttribute("aria-label", "Voir la fiche de " + w.name + (w.vintage ? " " + w.vintage : ""));
          dot.style.background = colorHex(w.color);
          const per = sh.slots > 1 ? ((i % sh.slots) / (sh.slots - 1)) : 0.5;
          if (vert){ dot.style.left = "clamp(6px, calc(" + sh.x + "% + 12px), calc(100% - 16px))"; dot.style.top = "clamp(6px, calc(" + sh.y + "% + " + (per*sh.length) + "% - 5px), calc(100% - 16px))"; }
          else { dot.style.left = "clamp(6px, calc(" + sh.x + "% + " + (per*sh.length) + "% - 5px), calc(100% - 16px))"; dot.style.top = "clamp(6px, calc(" + sh.y + "% - 14px), calc(100% - 16px))"; }
          home.appendChild(dot);
        });
      });
    }
    // Légende sous le mini-plan : repère « étagère » + couleurs réellement présentes
    const homeLeg = $("#homePlanLegend");
    if (homeLeg){
      const colors = [];
      shelves.forEach(sh=> (sh.slot_wine_ids||[]).forEach(wid=>{
        if (!wid) return;
        const w = state.wines.find(x=>Number(x.id)===Number(wid)); if (!w) return;
        const c = w.color || "Autre";
        if (colors.indexOf(c) < 0) colors.push(c);
      }));
      homeLeg.innerHTML = shelves.length
        ? '<span><i class="mc-legend-bar" aria-hidden="true"></i> Étagère</span>' + colors.map(c=>'<span><i class="mc-legend-dot" style="background:' + colorHex(c) + '" aria-hidden="true"></i> ' + esc(c) + '</span>').join("")
        : "";
    }
    renderHomeShelfInfo();
    home.onclick = (ev)=>{
      const dot = ev.target.closest ? ev.target.closest(".mc-dot") : null;
      if (dot && home.contains(dot)){ const wid = Number(dot.dataset.wineId); if (wid) openWineSheet(wid); return; }
      const shelfBtn = ev.target.closest ? ev.target.closest(".mc-shelf") : null;
      if (shelfBtn && home.contains(shelfBtn)){
        // Aperçu en lecture seule : on affiche les vins de l'étagère sous le mini-plan, sans ouvrir le plan
        homeShelfId = homeShelfId === shelfBtn.dataset.shelfId ? null : shelfBtn.dataset.shelfId;
        renderPlanLegendHomeMini();
        return;
      }
      // Cave vide : seul le bouton « Dessiner ma cave » mène au plan
      if (ev.target.closest && ev.target.closest(".mc-empty-cta")){ setTab("plan"); return; }
      // Clic sur une zone vide : on ne navigue pas et on ne modifie rien
    };
  }
}
// Aperçu de l'accueil : vins rangés dans l'étagère sélectionnée (lecture seule ; clic sur un vin = données du vin)
function renderHomeShelfInfo(){
  const box = $("#homeShelfInfo"); if (!box) return;
  const shelves = state.plan ? (state.plan.shelves || []) : [];
  const sh = homeShelfId ? shelves.find(x => x.id === homeShelfId) : null;
  if (!sh){ homeShelfId = null; box.hidden = true; box.innerHTML = ""; return; }
  const filled = shelfFilledCount(sh), cap = shelfCapacity(sh);
  const groups = groupWineList(shelfPlacedWines(sh));
  let h = '<div class="mc-info-head"><b>🏷️ ' + esc(sh.label) + '</b><span class="mc-info-count">' + filled + '/' + cap + ' place' + (cap > 1 ? 's' : '') + '</span></div>';
  h += '<div class="mc-info-meta">' + esc(shelfKindText(sh)) + '</div>';
  if (!groups.length){
    h += '<p class="hint mc-info-empty">Cette étagère est vide pour le moment.</p>';
  } else {
    h += '<div class="mc-info-list">' + groups.map(function(g){
      const w = g.wine, st = wineStatus(w);
      return '<button type="button" class="mc-info-wine" data-info-wine="' + w.id + '" title="Voir les données et la courbe de garde de ' + esc(w.name + " " + (w.vintage || "")) + '">'
        + '<i class="mc-info-dot" style="background:' + colorHex(w.color) + '" aria-hidden="true"></i>'
        + '<span class="mc-info-name"><b>' + esc(w.name) + '</b> <small>' + esc(String(w.vintage || "")) + '</small>'
        + '<em class="mc-info-status ' + st.cls + '">' + esc(st.text) + '</em></span>'
        + (g.count > 1 ? '<span class="mc-info-qty" title="Emplacements de ce vin dans l’étagère">×' + g.count + '</span>' : '')
        + '<span class="mc-info-curve" aria-hidden="true">📈</span>'
        + '<span class="mc-info-arrow" aria-hidden="true">›</span></button>';
    }).join("") + '</div>';
  }
  h += '<p class="hint mc-info-hint">Cliquez un vin pour afficher ses données. Pour modifier le plan, utilisez « Configurer le plan » ci-dessous.</p>';
  box.innerHTML = h;
  box.hidden = false;
  $$("#homeShelfInfo [data-info-wine]").forEach(function(b){ b.onclick = function(){ openWineSheet(Number(b.dataset.infoWine)); }; });
}
// Liste « Mes étagères et leur contenu » : chaque ligne sélectionne l'étagère dans le plan.
function renderShelfIndex(){
  const box = $("#shelfIndex"); if (!box) return;
  const shelves = state.plan.shelves || [];
  if (!shelves.length){ box.innerHTML = '<p class="hint">Aucune étagère pour le moment.</p>'; return; }
  box.innerHTML = shelves.map(sh=>{
    const wines = shelfPlacedWines(sh), groups = groupWineList(wines);
    const filled = shelfFilledCount(sh), cap = shelfCapacity(sh);
    const kind = (sh.kind || "").trim(), sum = shelfColorSummary(sh);
    const wall = sh.wall_id ? wallName(sh.wall_id) : "Îlot libre";
    return '<button type="button" class="shelf-index-row' + (sh.id === selectedShelfId ? " on" : "") + '" data-shelf="' + esc(sh.id) + '">'
      + '<span class="si-top"><b>🏷️ ' + esc(sh.label) + '</b><span class="si-fill' + (filled >= cap ? " full" : "") + '" title="Bouteilles rangées / places">' + filled + '/' + cap + '</span></span>'
      + '<span class="si-kind">' + (kind ? esc(kind) : '<span class="muted">type non précisé</span>') + (sum ? ' · ' + esc(sum) : "") + '</span>'
      + '<span class="si-meta">🧱 ' + esc(wall) + ' · ' + sh.tiers + ' ét. × ' + sh.slots + ' place(s)' + (wines.length ? '' : ' · <span class="muted">vide</span>') + '</span>'
      + (groups.length ? '<span class="si-wines">🍷 ' + groups.map(g=>{ const w = g.wine; return '<span class="si-wine"><i style="background:' + colorHex(w.color) + '"></i>' + esc(w.name) + ' <small>' + esc(String(w.vintage || "")) + '</small>' + (g.count > 1 ? ' <span class="si-qty" title="' + g.count + ' emplacements de ce vin dans l’étagère">×' + g.count + '</span>' : '') + '</span>'; }).join("") + '</span>' : "")
      + '</button>';
  }).join("");
  $$("#shelfIndex .shelf-index-row").forEach(btn=>{ btn.onclick = ()=>{
    const sh = (state.plan.shelves || []).find(x=>x.id === btn.dataset.shelf); if (!sh) return;
    if (locateWineId !== null) clearLocate(false);
    selectedShelfId = sh.id; selectedWallId = null; activeWall = sh.wall_id || "islands";
    renderPlan();
    const ed = $("#shelfEditor"); if (ed && ed.scrollIntoView) ed.scrollIntoView({block: "nearest"});
  }; });
}
function renderShelfEditor(){
  const box = $("#shelfEditor"); if (!box) return;
  const sh = state.plan.shelves.find(x=>x.id===selectedShelfId);
  const wall = selectedWallId ? (state.plan.walls||[]).find(x=>x.id===selectedWallId) || null : null; // objet réel du plan (pas une copie) pour que les modifications soient persistées
  if (!sh && wall){
    box.innerHTML = '<div class="shelf-editor-card wall-editor"><h4>🧱 Mur ajouté</h4>'
      + '<label class="field"><span>Nom du mur</span><input type="text" id="wlLabel" value="' + esc(wall.label).replace(/"/g,"&quot;") + '"></label>'
      + '<div class="mini-row"><label>Longueur %</label><input type="number" id="wlLen" min="10" max="96" value="' + Math.round(wall.length) + '"><label>Orientation</label><button type="button" class="btn btn-sm ' + (wall.orientation === "horizontal" ? "btn-primary" : "btn-ghost") + '" id="wlOrientH">↔ Horizontale</button><button type="button" class="btn btn-sm ' + (wall.orientation === "vertical" ? "btn-primary" : "btn-ghost") + '" id="wlOrientV">↕ Verticale</button></div>'
      + '<div class="mini-row"><button type="button" class="btn btn-sm btn-danger" id="wlDel">🗑️ Supprimer ce mur</button></div>'
      + '<p class="hint">Les étagères adossées à ce mur restent en place et deviennent des îlots si vous le supprimez.</p></div>';
    const on = async (fn, msg)=>{ fn(); await persistPlan(msg); };
    const wl = $("#wlLabel"); if (wl) wl.addEventListener("change", ()=> on(()=>{ wall.label = wl.value.trim() || wall.label; activeWall = wall.id; }, "Nom du mur mis à jour ✓"));
    const wlLen = $("#wlLen"); if (wlLen) wlLen.addEventListener("change", ()=> on(()=>{ wall.length = clamp(Number(wlLen.value || 40), 10, 96 - (wall.orientation === "vertical" ? wall.y : wall.x)); }, "Longueur du mur mise à jour ✓"));
    const oh = $("#wlOrientH"), ov = $("#wlOrientV");
    if (oh) oh.onclick = ()=> on(()=>{ wall.orientation = "horizontal"; wall.length = clamp(wall.length, 10, 96 - wall.x); state.plan.shelves.forEach(s=>{ if (s.wall_id === wall.id) s.orientation = "horizontal"; }); }, "Mur horizontal ✓");
    if (ov) ov.onclick = ()=> on(()=>{ wall.orientation = "vertical"; wall.length = clamp(wall.length, 10, 96 - wall.y); state.plan.shelves.forEach(s=>{ if (s.wall_id === wall.id) s.orientation = "vertical"; }); }, "Mur vertical ✓");
    const wd = $("#wlDel"); if (wd) wd.onclick = async ()=>{
      if (!confirm("Supprimer ce mur ? Les étagères qui y sont adossées deviennent des îlots.")) return;
      state.plan.shelves.forEach(s=>{ if (s.wall_id === wall.id) s.wall_id = ""; });
      state.plan.walls = state.plan.walls.filter(w=>w.id !== wall.id);
      selectedWallId = null; if (activeWall === wall.id) activeWall = "islands";
      await persistPlan("Mur supprimé");
    };
    return;
  }
  if (!sh){
    box.innerHTML = '<div class="shelf-editor-card"><h4>⚙️ Régler une étagère</h4><p class="hint">Cliquez une étagère dans la vue de dessus ou dans la vue de face pour régler son nom, son mur, ses <b>étages</b> et ses places par étage.</p></div>';
    return;
  }
  const wallOptions = '<option value=""' + (sh.wall_id ? "" : " selected") + '>🏝️ Îlot libre (au centre)</option>'
    + allWalls().map(w=>'<option value="' + esc(w.id) + '"' + (sh.wall_id === w.id ? " selected" : "") + '>' + (w.builtin ? "🧱 " : "🧱 ") + esc(w.label) + (w.builtin ? "" : " (ajouté)") + '</option>').join("");
  const placedWines = shelfPlacedWines(sh), placedGroups = groupWineList(placedWines);
  const colorSum = shelfColorSummary(sh);
  const kindChips = ["Rouges","Blancs","Rosés","Oranges","Pétillants","Mixtes","Champagnes"];
  box.innerHTML = '<div class="shelf-editor-card"><h4>⚙️ ' + esc(sh.label) + '</h4>'
    + '<label class="field"><span>Nom de l’étagère</span><input type="text" id="shLabel" maxlength="40" placeholder="Ex. Rouges de garde, Blancs, Casier du fond…" value="' + esc(sh.label).replace(/"/g,"&quot;") + '"></label>'
    + '<label class="field"><span>Type de vins <small>(facultatif)</small></span><input type="text" id="shKind" list="shelfKindList" maxlength="40" placeholder="Ex. Rouges de garde, Champagne, À boire vite…" value="' + esc(sh.kind || "").replace(/"/g,"&quot;") + '"></label>'
    + '<div class="kind-chips" id="shKindChips" role="group" aria-label="Types de vins proposés">' + kindChips.map(k=>'<button type="button" class="kind-chip' + ((sh.kind || "") === k ? " on" : "") + '" data-kind="' + k + '">' + k + '</button>').join("") + '</div>'
    + '<p class="hint kind-hint">Ce que contient l’étagère aujourd’hui : <b>' + (colorSum ? esc(colorSum) : "vide") + '</b>. Le type choisi et les couleurs réellement rangées s’affichent sur l’étagère (vue de dessus et vue de face).</p>'
    + (placedGroups.length ? '<div class="shelf-wines-line">🍷 ' + placedGroups.map(g=>{ const w = g.wine; return '<span>' + esc(w.name) + ' <small>' + esc(String(w.vintage || "")) + '</small>' + (g.count > 1 ? ' <span class="sw-qty" title="' + g.count + ' emplacements de ce vin dans l’étagère">×' + g.count + '</span>' : '') + '</span>'; }).join(", ") + '</div>' : "")
    + '<label class="field"><span>Adossée au mur</span><select id="shWall">' + wallOptions + '</select></label>'
    + '<div class="tiers-row"><div><b>Étages</b><span class="hint">1 à 8 niveaux</span></div><div class="stepper"><button type="button" class="step-btn" id="shTiersMinus" aria-label="Un étage de moins">−</button><input type="number" id="shTiers" min="1" max="8" value="' + sh.tiers + '"><button type="button" class="step-btn" id="shTiersPlus" aria-label="Un étage de plus">＋</button></div></div>'
    + '<div class="tiers-row"><div><b>Places par étage</b><span class="hint">1 à 12 emplacements</span></div><div class="stepper"><button type="button" class="step-btn" id="shSlotsMinus" aria-label="Une place de moins">−</button><input type="number" id="shSlots" min="1" max="12" value="' + sh.slots + '"><button type="button" class="step-btn" id="shSlotsPlus" aria-label="Une place de plus">＋</button></div></div>'
    + '<div class="capacity-line">📦 <b>' + shelfCapacity(sh) + ' place(s)</b> au total · ' + shelfFilledCount(sh) + ' bouteille(s) rangée(s)</div>'
    + '<div class="mini-row"><label for="shLen">Longueur le long du mur :</label><input type="number" id="shLen" min="12" max="96" value="' + Math.round(sh.length) + '"><span>%</span></div>'
    + '<div class="mini-row"><button type="button" class="btn btn-sm btn-ghost" id="shDup">⧉ Dupliquer</button><button type="button" class="btn btn-sm btn-danger" id="shDel">🗑️ Supprimer</button></div>'
    + '</div>';
  const on = async (fn, msg)=>{ fn(); await persistPlan(msg); };
  const lbl = $("#shLabel"); if (lbl) lbl.addEventListener("change", ()=> on(()=>{ sh.label = (lbl.value.trim() || sh.label).slice(0, 40); }, "Nom de l’étagère mis à jour ✓"));
  const knd = $("#shKind"); if (knd) knd.addEventListener("change", ()=> on(()=>{ sh.kind = (knd.value.trim() || "").slice(0, 40); }, "Type de vins mis à jour ✓"));
  $$("#shKindChips .kind-chip").forEach(btn=>{ btn.onclick = ()=> on(()=>{
    // re-clic sur le même type = on l'enlève (retour au type automatique d'après les vins rangés)
    sh.kind = (sh.kind || "") === btn.dataset.kind ? "" : btn.dataset.kind;
  }, "Type de vins mis à jour ✓"); });
  const wal = $("#shWall"); if (wal) wal.addEventListener("change", ()=> on(()=>{ placeShelfOnWall(sh, wal.value); activeWall = sh.wall_id || "islands"; selectedWallId = null; }, sh.wall_id ? "Étagère adossée au mur ✓" : "Étagère placée en îlot ✓"));
  // Change le nombre d'étages en conservant les vins rangés (étage par étage)
  function setTiers(n){
    n = clamp(n, 1, 8); const S = sh.slots, old = sh.slot_wine_ids || [];
    const next = new Array(n * S).fill(null);
    for (let t = 0; t < Math.min(n, sh.tiers); t++) for (let c = 0; c < S; c++) next[t*S + c] = old[t*S + c] || null;
    sh.tiers = n; sh.slot_wine_ids = next;
  }
  // Change le nombre de places par étage en conservant les vins rangés (place par place, chaque étage)
  function setSlots(n){
    n = clamp(n, 1, 12); const old = sh.slot_wine_ids || [], T = sh.tiers, oldS = sh.slots;
    const next = new Array(T * n).fill(null);
    for (let t = 0; t < T; t++) for (let c = 0; c < Math.min(n, oldS); c++) next[t*n + c] = old[t*oldS + c] || null;
    sh.slots = n; sh.slot_wine_ids = next;
  }
  const tEl = $("#shTiers"); if (tEl) tEl.addEventListener("change", ()=> on(()=> setTiers(Number(tEl.value || 1)), "Nombre d’étages mis à jour ✓"));
  const tMinus = $("#shTiersMinus"); if (tMinus) tMinus.onclick = ()=> on(()=> setTiers(sh.tiers - 1), "Nombre d’étages mis à jour ✓");
  const tPlus = $("#shTiersPlus"); if (tPlus) tPlus.onclick = ()=> on(()=> setTiers(sh.tiers + 1), "Nombre d’étages mis à jour ✓");
  const sEl = $("#shSlots"); if (sEl) sEl.addEventListener("change", ()=> on(()=> setSlots(Number(sEl.value || 1)), "Places par étage mises à jour ✓"));
  const sMinus = $("#shSlotsMinus"); if (sMinus) sMinus.onclick = ()=> on(()=> setSlots(sh.slots - 1), "Places par étage mises à jour ✓");
  const sPlus = $("#shSlotsPlus"); if (sPlus) sPlus.onclick = ()=> on(()=> setSlots(sh.slots + 1), "Places par étage mises à jour ✓");
  const ln = $("#shLen"); if (ln) ln.addEventListener("change", ()=> on(()=>{ sh.length = clamp(Number(ln.value || 40), 12, 96); sh.x = clamp(sh.x, 0, 96 - sh.length); sh.y = clamp(sh.y, 0, 96 - sh.length); }, "Taille mise à jour ✓"));
  const bD = $("#shDup"); if (bD) bD.onclick = async ()=>{
    const copy = JSON.parse(JSON.stringify(sh));
    copy.id = "shelf-" + Math.random().toString(36).slice(2,9);
    copy.label = (sh.label || "Étagère") + " (copie)";
    copy.slot_wine_ids = copy.slot_wine_ids.map(()=>null);
    if (copy.wall_id){
      copy.length = clamp(copy.length, 12, Math.min(80, 96 - 8));
      const axis = shelfAxis(copy);
      if (axis === "vertical"){ const p = nextFreeAlong(copy.wall_id, copy.length); copy.y = p; } else { const p = nextFreeAlong(copy.wall_id, copy.length); copy.x = p; }
    } else { copy.x = clamp(copy.x + 6, 2, 90); copy.y = clamp(copy.y + 6, 2, 90); }
    state.plan.shelves.push(copy); selectedShelfId = copy.id; selectedWallId = null;
    if (copy.wall_id) activeWall = copy.wall_id;
    await persistPlan("Étagère dupliquée ✓");
  };
  const bDel = $("#shDel"); if (bDel) bDel.onclick = async ()=>{
    if (!confirm("Supprimer « " + sh.label + " » ? Les vins rangés dedans redeviennent non rangés.")) return;
    state.plan.shelves = state.plan.shelves.filter(x=>x.id !== sh.id);
    selectedShelfId = null;
    await persistPlan("Étagère supprimée");
  };
}
function addShelfOnActiveWall(){
  ensurePlan();
  const wallId = (activeWall && activeWall !== "islands" && wallById(activeWall)) ? activeWall : null;
  const n = (state.plan.shelves||[]).length;
  const len = wallId ? 38 : 34;
  const sh = {
    id: "shelf-" + Math.random().toString(36).slice(2,9),
    label: wallId ? ("Étagère " + (n + 1)) : ("Îlot " + ((state.plan.shelves||[]).filter(s=>!s.wall_id).length + 1)),
    orientation: "horizontal", x: 30, y: 40, length: len,
    slots: 4, tiers: 3, wall_id: "", slot_wine_ids: new Array(12).fill(null),
  };
  if (wallId){
    const wall = wallById(wallId);
    const pos = nextFreeAlong(wallId, len);
    sh.wall_id = wallId; sh.orientation = wall.orientation;
    if (wall.orientation === "horizontal"){ sh.x = pos; sh.y = wallId === "north" ? 2.5 : wallId === "south" ? 91 : clamp(wall.y + 3, 2, 88); }
    else { sh.y = pos; sh.x = wallId === "west" ? 2.5 : wallId === "east" ? 89.5 : clamp(wall.x + 3, 2, 88); }
  } else {
    sh.x = 33; sh.y = 40 + ((n % 3) * 6);
  }
  state.plan.shelves.push(sh);
  selectedShelfId = sh.id; selectedWallId = null;
  persistPlan(wallId ? "Étagère ajoutée sur " + wallName(wallId) + " ✓" : "Îlot ajouté ✓");
}
function addCustomWall(){
  ensurePlan();
  const n = (state.plan.walls||[]).length;
  const w = { id: "wall-" + Math.random().toString(36).slice(2,8), label: "Mur " + (n + 1), orientation: n % 2 === 0 ? "vertical" : "horizontal", x: 40 + (n % 3) * 6, y: 28, length: 34 };
  if (w.orientation === "vertical"){ w.x = 42 + (n % 3) * 8; w.y = 30; } else { w.x = 30; w.y = 42 + (n % 3) * 8; }
  state.plan.walls.push(w);
  selectedWallId = w.id; selectedShelfId = null; activeWall = w.id;
  persistPlan("Mur ajouté — vue de face sur ce mur ✓");
}
function bindPlanButtons(){
  const b1 = $("#addShelfBtn"); if (b1) b1.onclick = ()=> addShelfOnActiveWall();
  const b2 = $("#addIslandBtn"); if (b2) b2.onclick = ()=>{ if (activeWall !== "islands"){ activeWall = "islands"; renderPlan(); } addShelfOnActiveWall(); };
  const b3 = $("#addWallBtn"); if (b3) b3.onclick = ()=> addCustomWall();
  const b4 = $("#clearPlanBtn"); if (b4) b4.onclick = async ()=>{
    if (!confirm("Tout effacer du plan ? Les étagères, murs ajoutés et rangements seront supprimés (les vins restent en stock).")) return;
    state.plan.shelves = []; state.plan.walls = []; selectedShelfId = null; selectedWallId = null; activeWall = "north";
    selectedCells = []; cellSelectionAnchor = null; cellWineQuery = "";
    await persistPlan("Plan vidé — à vous de dessiner ! 🗺️");
  };
  // Panneau de sélection des cases : un clic sur le vin l'applique, les outils vident ou désélectionnent
  const act = $("#planAction");
  if (act){
    act.addEventListener("click", (ev)=>{
      const t = ev.target;
      const des = t.closest ? t.closest("[data-ca-deselect]") : null;
      if (des && act.contains(des)){ if (!planBusy) clearCellSelection(); return; }
      const emp = t.closest ? t.closest("[data-ca-empty]") : null;
      if (emp && act.contains(emp)){ if (!emp.disabled) emptySelectedCells(); return; }
      const wb = t.closest ? t.closest("[data-ca-wine]") : null;
      if (wb && act.contains(wb) && !planBusy) applyWineToSelectedCells(Number(wb.dataset.caWine));
    });
    act.addEventListener("input", (ev)=>{
      if (ev.target && ev.target.id === "cellWineSearch"){
        cellWineQuery = ev.target.value || "";
        renderPlanWineChoices();
      }
    });
    act.addEventListener("keydown", (ev)=>{
      if (!ev.target || ev.target.id !== "cellWineSearch") return;
      if (ev.key === "Escape"){
        ev.preventDefault(); ev.stopPropagation();
        if (ev.target.value){ ev.target.value = ""; cellWineQuery = ""; renderPlanWineChoices(); }
        else clearCellSelection();
      }
    });
  }
  const pn = $("#planName");
  if (pn) pn.addEventListener("change", async ()=>{ state.plan.name = pn.value.trim() || "Ma cave"; await persistPlan("Nom de la cave mis à jour ✓"); });
}
function applyPreset(){
  const preset = $("#fPreset").value;
  const vintage = Number($("#fVintage").value || state.year);
  const map = { jeune:[0,2], leger:[1,2], moyen:[2,5], garde:[4,10], cru:[8,20] };
  if (preset === "custom") return;
  const pair = map[preset] || [2,5];
  $("#fApogee").value = vintage + pair[0];
  $("#fUntil").value = vintage + pair[1];
  updateStatusPreview();
}
function updateStatusPreview(){
  const a = Number($("#fApogee").value||state.year), u = Number($("#fUntil").value||state.year);
  const yr = state.year;
  let txt;
  if (yr < a) txt = "Statut estimé : à garder — apogée dans " + (a-yr) + " an(s) (fenêtre " + a + " → " + u + ").";
  else if (yr <= u) txt = "Statut estimé : dans sa fenêtre, encore " + (u-yr) + " an(s) (fenêtre " + a + " → " + u + ").";
  else txt = "Statut estimé : hors fenêtre — à boire en priorité (fenêtre " + a + " → " + u + ").";
  const el = $("#statusPreview"); if (el) el.textContent = txt + " Bouteille : " + shapeForWine({region: ($('#fRegion')||{}).value||'', name: ($('#fName')||{}).value||'', color: ($('#fColor')||{}).value||'', bottle_shape: ($('#fShape')||{}).value||''}) + ".";
}
// ---------- Origine : pays / région / AOC (sélecteur du formulaire + carte) ----------
function geoDetectOrigin(text){
  const empty = { country: "", region: "", aoc: "" };
  if (!window.Geo || !text) return empty;
  const d = Geo.detect(text);
  if (!d) return empty;
  const co = Geo.country(d.countryId);
  const rg = d.key ? Geo.region(d.key) : (d.regionId ? Geo.regionOf(d.countryId, d.regionId) : null);
  return { country: co ? co.name : "", region: rg ? rg.name : "", aoc: d.aoc || "" };
}
// Lit les champs Pays / Région / AOC et retrouve les entrées du référentiel géo
function resolveOriginFields(){
  const cv = (($("#fCountry") || {}).value || "").trim();
  const rv = (($("#fRegion") || {}).value || "").trim();
  const av = (($("#fAoc") || {}).value || "").trim();
  const out = { country: cv, region: rv, aoc: av, countryId: "", regionId: "", regionKey: "", aocFound: false };
  if (!window.Geo) return out;
  let c = cv ? Geo.findCountry(cv) : null;
  let r = (c && rv) ? Geo.regionOf(c.id, rv) : null;
  // Pays vide ou inconnu mais région unique reconnue (hors ambiguïté sans AOC)
  if (!c && rv){
    const exact = Geo.searchRegions(rv, "").filter(x => Geo.norm(x.label) === Geo.norm(rv));
    if (exact.length === 1){ r = Geo.region(exact[0].key); c = Geo.country(r.countryId); }
  }
  let fa = null;
  if (av){
    fa = Geo.findAoc(av, c ? c.id : "", r ? r.id : "");
    if (!fa && c) fa = Geo.findAoc(av, c.id, "");
    if (!fa) fa = Geo.findAoc(av, "", "");
  }
  if (fa){
    out.aocFound = true;
    out.aoc = fa.aoc.name;
    c = fa.country; r = fa.region;
  }
  if (c){ out.countryId = c.id; out.country = c.name; }
  if (r){ out.regionId = r.id; out.regionKey = r.key; out.region = r.name; }
  return out;
}
function fillDatalist(id, items){
  const dl = document.getElementById(id); if (!dl) return;
  dl.innerHTML = (items || []).slice(0, 600).map(v => '<option value="' + esc(v) + '"></option>').join("");
}
function uniqSortedFr(list){
  const coll = new Intl.Collator("fr", { sensitivity: "base" });
  const seen = {}, out = [];
  (list || []).forEach(v => { const k = String(v); if (!v || seen[k]) return; seen[k] = 1; out.push(k); });
  return out.sort(coll.compare);
}
function syncOriginDatalists(){
  if (!window.Geo || !document.getElementById("countryList")) return;
  const cv = (($("#fCountry") || {}).value || "").trim();
  const rv = (($("#fRegion") || {}).value || "").trim();
  const c = cv ? Geo.findCountry(cv) : null;
  const r = (c && rv) ? Geo.regionOf(c.id, rv) : null;
  fillDatalist("countryList", uniqSortedFr(Geo.countries().map(x => x.name)));
  let regions = [];
  if (c) regions = c.regions.map(x => x.name);
  else regions = Geo.searchRegions("", "").map(x => x.label);
  regions = uniqSortedFr(regions);
  fillDatalist("regionList", regions);
  fillDatalist("regionListQw", regions);
  let aocs = [];
  if (r) aocs = r.aocs.map(a => a.name);
  else if (c) c.regions.forEach(x => x.aocs.forEach(a => aocs.push(a.name)));
  else aocs = Geo.searchAocs("", {}).map(a => a.name);
  fillDatalist("aocList", uniqSortedFr(aocs));
}
function updateOriginHint(){
  const hint = $("#fOriginHint"), btn = $("#fAddAocBtn");
  if (!hint) return;
  const r = resolveOriginFields();
  const parts = [r.country, r.region, r.aoc].filter(Boolean);
  if (!parts.length){
    hint.textContent = "Tapez un pays, une région ou une appellation : les suggestions s’adaptent. « Voir sur la carte » ouvre la carte du monde viticole.";
    if (btn) btn.hidden = true;
    return;
  }
  let txt = "📍 " + parts.join(" › ");
  if (r.aoc) txt += r.aocFound ? " — appellation reconnue ✓" : " — appellation personnalisée (pas encore dans la liste)";
  else if (r.regionId) txt += " — région reconnue ✓";
  else if (r.countryId) txt += " — pays reconnu ✓";
  hint.textContent = txt;
  if (btn) btn.hidden = !(r.aoc && !r.aocFound && r.country && r.country.length >= 2);
}
// Quand une AOC est reconnue, complète automatiquement les champs Pays et Région
function originAutoFillFromAoc(){
  const r = resolveOriginFields();
  if (r.aocFound){
    const ci = $("#fCountry"), ri = $("#fRegion");
    if (ci && r.country && ci.value.trim() !== r.country) ci.value = r.country;
    if (ri && r.region && ri.value.trim() !== r.region) ri.value = r.region;
  }
  syncOriginDatalists(); updateOriginHint(); updateStatusPreview();
}
function resetForm(){
  editingId = null;
  const f = $("#wineForm"); if (f) f.reset();
  const fid = $("#fId"); if (fid) fid.value = "";
  if ($("#fVintage")) $("#fVintage").value = state.year - 5;
  if ($("#fQty")) $("#fQty").value = 1;
  if ($("#fPrice")) $("#fPrice").value = 25;
  if ($("#fPreset")) $("#fPreset").value = "leger";
  if ($("#formTitle")) $("#formTitle").textContent = "🍷 Nouveau vin";
  if ($("#fCountry")) $("#fCountry").value = "";
  if ($("#fAoc")) $("#fAoc").value = "";
  syncOriginDatalists(); updateOriginHint();
  applyPreset();
}
function fillForm(w){
  editingId = w.id;
  $("#fId").value = w.id;
  $("#fName").value = w.name; $("#fProducer").value = w.producer;
  $("#fVintage").value = w.vintage; $("#fColor").value = w.color;
  $("#fRegion").value = w.region; $("#fGrape").value = w.grape;
  if ($("#fCountry")) $("#fCountry").value = w.country || "";
  if ($("#fAoc")) $("#fAoc").value = w.aoc || "";
  if (window.Geo && $("#fCountry")){ const o = Geo.resolveOrigin(w); if (o.country && !$("#fCountry").value) $("#fCountry").value = o.country.name; }
  syncOriginDatalists(); updateOriginHint();
  $("#fQty").value = w.quantity; $("#fPrice").value = w.price;
  $("#fApogee").value = w.apogee_start; $("#fUntil").value = w.drink_until;
  if ($("#fShape")) $("#fShape").value = w.bottle_shape || "auto";
  $("#fLocation").value = w.location; $("#fNotes").value = w.notes;
  if ($("#fBoughtWhere")) $("#fBoughtWhere").value = w.bought_where || "";
  if ($("#fBoughtDate")) $("#fBoughtDate").value = w.bought_date || "";
  $("#fPreset").value = "custom";
  $("#formTitle").textContent = "✏️ Modifier le vin";
  updateStatusPreview();
  setTab("add");
}
// ---------- Fiche technique : modale (aperçu + compléments), enregistrement, PDF, impression ----------
const FICHE_FIELDS = [
  { key: "complement", label: "Complément d’info (VT, SGN…)", max: 80, ph: "Ex. Vendanges tardives" },
  { key: "alcool", label: "% alcool", max: 12, ph: "Ex. 13,5" },
  { key: "contenance", label: "Contenance (cl)", max: 12, ph: "Ex. 75" },
  { key: "classification", label: "Classification", max: 100, ph: "Ex. Grand cru, 1er cru, DOCa…" },
  { key: "propriete", label: "Propriété & propriétaire", max: 160, ph: "Ex. Château X, famille Y" },
  { key: "sol", label: "Type de sol", max: 160, ph: "Ex. Graves, argilo-calcaire" },
  { key: "type_vin", label: "Type de vin (Bio, biodynamie, nature…)", max: 80, ph: "Ex. Bio, nature" },
  { key: "vinification", label: "Vinification", max: 400, long: true, rows: 2, ph: "Ex. Éraflage, macération 3 semaines, cuves inox…" },
  { key: "vieillissement", label: "Vieillissement (fût, etc.)", max: 300, long: true, rows: 2, ph: "Ex. 18 mois en barriques (50 % neuves)" },
  { key: "accords", label: "Accord vins et mets", max: 300, long: true, rows: 2, ph: "Ex. Agneau rôti, fromages affinés…" },
  { key: "saison", label: "Saison", max: 120, ph: "Ex. Toute l’année, automne" },
  { key: "histoire", label: "Histoire du vin", max: 2000, long: true, rows: 4, ph: "Terroir, domaine, anecdotes…" },
  { key: "prix_vente", label: "Prix de vente estimé (TVAC)", max: 20, ph: "Ex. 35 €" },
  { key: "duree_vie", label: "Durée de vie +/-(années)", max: 20, ph: "Ex. 10 à 15 ans" }
];
let ficheWineId = null;
function ficheValuesFromForm(){
  const f = {};
  FICHE_FIELDS.forEach(x => { const el = document.getElementById("fFiche_" + x.key); if (el) f[x.key] = el.value.trim(); });
  return f;
}
function ficheMergedWine(){
  const w = state.wines.find(x => String(x.id) === String(ficheWineId));
  if (!w) return null;
  return Object.assign({}, w, { fiche: ficheValuesFromForm() });
}
function renderFichePreview(){
  const w = ficheMergedWine(), box = $("#fichePreview");
  if (!w || !box || !window.Fiche) return;
  let h = '<div class="fiche-paper-title">Fiche technique</div>';
  h += '<div class="fiche-paper-sub">' + esc(w.name + (w.vintage ? " " + w.vintage : "")) + '</div>';
  Fiche.rows(w).forEach(r => {
    h += '<div class="fiche-paper-row"><b>' + esc(r.label) + '</b><span' + (r.value ? "" : ' class="empty"') + '>' + (r.value ? esc(r.value) : "—") + '</span></div>';
  });
  box.innerHTML = h;
}
function openFicheModal(id){
  const w = state.wines.find(x => String(x.id) === String(id)); if (!w) return;
  const m = $("#ficheModal"), fields = $("#ficheFields"); if (!m || !fields) return;
  ficheWineId = w.id;
  const f = w.fiche || {};
  let h = '<h4>Compléter la fiche technique</h4>';
  let open = false;
  FICHE_FIELDS.forEach(x => {
    if (x.long && open){ h += '</div>'; open = false; }
    if (!x.long && !open){ h += '<div class="fiche-grid">'; open = true; }
    const val = f[x.key] || "";
    const ctl = x.long
      ? '<textarea id="fFiche_' + x.key + '" rows="' + (x.rows || 2) + '" maxlength="' + x.max + '" placeholder="' + esc(x.ph || "") + '">' + esc(val) + '</textarea>'
      : '<input id="fFiche_' + x.key + '" type="text" maxlength="' + x.max + '" placeholder="' + esc(x.ph || "") + '" value="' + esc(val) + '">';
    h += '<label class="field"><span>' + esc(x.label) + '</span>' + ctl + '</label>';
  });
  if (open) h += '</div>';
  fields.innerHTML = h;
  const sub = $("#ficheSub");
  if (sub) sub.textContent = "🍷 " + w.name + (w.vintage ? " " + w.vintage : "") + (w.aoc ? " · " + w.aoc : "") + (w.producer ? " · " + w.producer : "");
  m.hidden = false;
  syncBodyScroll();
  renderFichePreview();
  fields.querySelectorAll("input,textarea").forEach(el => el.addEventListener("input", renderFichePreview));
  const first = fields.querySelector("input,textarea"); if (first) first.focus();
}
function closeFicheModal(){
  const m = $("#ficheModal"); if (m) m.hidden = true;
  ficheWineId = null;
  syncBodyScroll();
}
async function saveFiche(){
  const w = state.wines.find(x => String(x.id) === String(ficheWineId)); if (!w) return;
  const btn = $("#ficheSaveBtn"); if (btn) btn.disabled = true;
  try{
    const r = await post("/api/wines/fiche", { id: w.id, fiche: ficheValuesFromForm() });
    if (r && r.wine){ const i = state.wines.findIndex(x => String(x.id) === String(w.id)); if (i >= 0) state.wines[i] = r.wine; }
    renderStock(); renderHome();
    renderFichePreview();
    toast("Fiche technique enregistrée");
  }catch(e){ toast(e.message || "Enregistrement impossible", true); }
  finally{ if (btn) btn.disabled = false; }
}
// ---------- Import web : recherche / URL → aperçu éditable → ajout à la cave ----------
let webFetchData = null;
function openWebImportModal(tab){
  if (!importWebDisponible()){ toast("L’import depuis le web n’est pas disponible sur iPhone et iPad.", true); return; }
  const m = $("#webWineModal"); if (!m) return;
  m.hidden = false;
  syncBodyScroll();
  webSetTab(tab || "search");
  const inp = (tab === "url") ? $("#webUrlInput") : $("#webSearchInput"); if (inp) inp.focus();
}
function closeWebImportModal(){
  const m = $("#webWineModal"); if (m) m.hidden = true;
  webFetchData = null;
  const p = $("#webPreview"); if (p){ p.hidden = true; p.innerHTML = ""; }
  const a = $("#webAddBtn"), f = $("#webOpenFormBtn"); if (a) a.hidden = true; if (f) f.hidden = true;
  syncBodyScroll();
}
function webSetTab(tab){
  $$("#webWineModal .web-tab").forEach(b => { const on = b.dataset.webTab === tab; b.classList.toggle("active", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
  const ps = $("#webPaneSearch"), pu = $("#webPaneUrl");
  if (ps) ps.hidden = tab !== "search";
  if (pu) pu.hidden = tab !== "url";
}
function webGuessColor(text){
  const t = " " + norm(text) + " ";
  if (/\b(champagne|cremant|petillant|prosecco|spumante|cava|mousseux|sparkling|blanc de blancs|blanc de noirs|effervescent)\b/.test(t)) return "Pétillant";
  if (/\b(vin orange|orange wine|orange|maceration|macere|maceres|skin contact|amphore|amphora|ramato)\b/.test(t)) return "Orange";
  if (/\b(rose|roses|rosado|rosato)\b/.test(t)) return "Rosé";
  if (/\b(blanc|blancs|white)\b/.test(t)) return "Blanc";
  return "Rouge";
}
function webSyncLists(){
  if (!window.Geo || !document.getElementById("webCountryList")) return;
  const cv = (($("#wCountry") || {}).value || "").trim(), rv = (($("#wRegion") || {}).value || "").trim();
  const c = cv ? Geo.findCountry(cv) : null, r = (c && rv) ? Geo.regionOf(c.id, rv) : null;
  fillDatalist("webCountryList", uniqSortedFr(Geo.countries().map(x => x.name)));
  const regs = c ? c.regions.map(x => x.name) : Geo.searchRegions("", "").map(x => x.label);
  fillDatalist("webRegionList", uniqSortedFr(regs));
  let aocs = [];
  if (r) aocs = r.aocs.map(a => a.name);
  else if (c) c.regions.forEach(x => x.aocs.forEach(a => aocs.push(a.name)));
  else aocs = Geo.searchAocs("", {}).map(a => a.name);
  fillDatalist("webAocList", uniqSortedFr(aocs));
}
async function webRunSearch(q){
  if (!importWebDisponible()){ toast("La recherche web n’est pas disponible sur iPhone et iPad.", true); return; }
  const box = $("#webSearchResults"), hint = $("#webSearchHint"), btn = $("#webSearchBtn");
  q = (q || "").trim();
  if (!q){ if (hint) hint.textContent = "Indiquez ce que vous cherchez (nom du vin, producteur, millésime…)."; return; }
  if (btn){ btn.disabled = true; btn.textContent = "Recherche…"; }
  if (box) box.innerHTML = '<p class="hint web-loading">🔎 Recherche en cours…</p>';
  try{
    const r = await post("/api/web/search", { q: q });
    const list = (r && r.results) || [];
    if (!list.length){
      if (box) box.innerHTML = '<p class="hint">Aucun résultat. Essayez avec le nom du domaine et le millésime, ou collez directement l’adresse de la page.</p>';
      return;
    }
    let h = '<p class="hint">' + list.length + ' résultat' + (list.length > 1 ? "s" : "") + (r.engine ? " (" + esc(({ bing: "Bing", brave: "Brave", duckduckgo: "DuckDuckGo", wikipedia: "Wikipédia" })[r.engine] || r.engine) + ")" : "") + ' — cliquez une page pour l’analyser.</p>';
    list.forEach((it, i) => {
      h += '<button type="button" class="web-result" data-web-result="' + i + '"><b>' + esc(it.title || it.url || "") + '</b><span class="web-result-src">' + esc(it.source || "") + '</span>' + (it.snippet ? '<small>' + esc(it.snippet) + '</small>' : "") + '</button>';
    });
    if (box){
      box.innerHTML = h;
      box.querySelectorAll("[data-web-result]").forEach(b => b.onclick = () => { const it = list[Number(b.dataset.webResult)]; if (it && it.url) webFetchUrl(it.url); });
    }
  }catch(e){
    if (box) box.innerHTML = '<p class="web-error">⚠️ ' + esc(e.message || "La recherche web a échoué.") + '</p>';
  } finally { if (btn){ btn.disabled = false; btn.textContent = "Rechercher"; } }
}
async function webFetchUrl(url){
  if (!importWebDisponible()){ toast("L’import depuis le web n’est pas disponible sur iPhone et iPad.", true); return; }
  const btn = $("#webFetchBtn"), hint = $("#webUrlHint"), sbtn = $("#webSearchBtn");
  url = (url || "").trim();
  if (!/^https?:\/\//i.test(url)){
    if (hint) hint.textContent = "Collez une adresse complète commençant par http:// ou https://.";
    webSetTab("url");
    const ui = $("#webUrlInput"); if (ui){ ui.value = url; ui.focus(); }
    return;
  }
  if (btn){ btn.disabled = true; btn.textContent = "Analyse…"; }
  if (sbtn) sbtn.disabled = true;
  const pv = $("#webPreview");
  if (pv){ pv.hidden = false; pv.innerHTML = '<p class="hint web-loading">🌐 Lecture de la page en cours…</p>'; }
  try{
    const r = await post("/api/web/fetch", { url: url });
    webFetchData = r;
    webFillPreview(r);
  }catch(e){
    webFetchData = null;
    if (pv) pv.innerHTML = '<p class="web-error">⚠️ ' + esc(e.message || "Impossible de lire cette page.") + '</p>';
    const a = $("#webAddBtn"), f = $("#webOpenFormBtn"); if (a) a.hidden = true; if (f) f.hidden = true;
  } finally {
    if (btn){ btn.disabled = false; btn.textContent = "Analyser la page"; }
    if (sbtn) sbtn.disabled = false;
  }
}
function webFillPreview(r){
  const pv = $("#webPreview"); if (!pv) return;
  const text = [r.wine_name || "", r.title || "", r.description || "", String(r.text || "").slice(0, 2500)].join(" ");
  const o = geoDetectOrigin(text);
  const color = webGuessColor([r.wine_name || "", r.title || "", r.description || ""].join(" "));
  const cur = String(r.currency || "").toUpperCase();
  const rawPrice = (r.price === null || r.price === undefined || r.price === "") ? "" : Number(r.price);
  const price = (rawPrice !== "" && isFinite(rawPrice) && (cur === "" || cur === "EUR" || cur === "€")) ? rawPrice : "";
  const base = r.final_url || r.url || "";
  let host = ""; try { host = new URL(base).hostname.replace(/^www\./, ""); } catch(e){}
  const colors = ["Rouge", "Blanc", "Rosé", "Orange", "Pétillant"];
  let h = '<div class="web-preview-head"><h4>👁️ Aperçu à vérifier</h4><span class="hint">Source : ' + esc(r.site || host || "page web") + (base ? ' — <a href="' + esc(base) + '" target="_blank" rel="noopener noreferrer">ouvrir la page ↗</a>' : "") + '</span></div>';
  h += '<div class="web-grid">';
  h += '<label class="field web-col2"><span>Nom du vin *</span><input id="wName" type="text" maxlength="120" value="' + esc(r.wine_name || r.title || "") + '"></label>';
  h += '<label class="field"><span>Producteur / domaine</span><input id="wProducer" type="text" maxlength="120" value="' + esc(r.producer || "") + '"></label>';
  h += '<label class="field"><span>Millésime</span><input id="wVintage" type="number" min="1900" max="2100" value="' + esc(r.vintage || (state.year - 1)) + '"></label>';
  h += '<label class="field"><span>Couleur</span><select id="wColor">' + colors.map(c => '<option' + (c === color ? " selected" : "") + '>' + c + '</option>').join("") + '</select></label>';
  h += '<label class="field"><span>Prix / bouteille (€)</span><input id="wPrice" type="number" min="0" step="0.01" value="' + esc(price) + '" placeholder="' + esc(r.price !== "" && price === "" ? "Prix affiché en " + (r.currency || "devise étrangère") : "Ex. 25") + '"></label>';
  h += '<label class="field"><span>Quantité (bouteilles)</span><input id="wQty" type="number" min="0" max="999" value="1"></label>';
  h += '<label class="field"><span>Pays</span><input id="wCountry" type="text" maxlength="60" value="' + esc(o.country) + '" list="webCountryList" autocomplete="off"></label>';
  h += '<label class="field"><span>Région</span><input id="wRegion" type="text" maxlength="80" value="' + esc(o.region) + '" list="webRegionList" autocomplete="off"></label>';
  h += '<label class="field"><span>AOC / appellation</span><input id="wAoc" type="text" maxlength="90" value="' + esc(o.aoc) + '" list="webAocList" autocomplete="off"></label>';
  h += '<label class="field web-col2"><span>Cépage(s)</span><input id="wGrape" type="text" maxlength="120" value="" placeholder="Ex. Merlot, Cabernet franc"></label>';
  h += '<label class="field web-col2"><span>Description / histoire <small>(reprise dans la fiche technique)</small></span><textarea id="wDesc" rows="4" maxlength="2000">' + esc(r.description || "") + '</textarea></label>';
  h += '</div>';
  pv.innerHTML = h;
  pv.hidden = false;
  const a = $("#webAddBtn"), f = $("#webOpenFormBtn"); if (a) a.hidden = false; if (f) f.hidden = false;
  ["wCountry", "wRegion", "wAoc"].forEach(id => { const el = $("#" + id); if (el) el.addEventListener("input", webSyncLists); });
  webSyncLists();
}
function webPayloadFromPreview(){
  const v = (id) => (($("#" + id) || {}).value || "").trim();
  let country = v("wCountry"), region = v("wRegion"), aoc = v("wAoc");
  const det = geoDetectOrigin([region, aoc].join(" "));
  if (!country && det.country) country = det.country;
  if (!region && det.region) region = det.region;
  if (!aoc && det.aoc) aoc = det.aoc;
  return {
    name: v("wName"), producer: v("wProducer"), vintage: Number(v("wVintage") || state.year),
    color: v("wColor") || "Rouge", region: region, country: country, aoc: aoc, grape: v("wGrape"),
    price: Math.max(0, Number(v("wPrice") || 0)), quantity: Math.max(0, Number(v("wQty") || 1)),
    desc: v("wDesc")
  };
}
async function webAddToCave(){
  const d = webPayloadFromPreview();
  if (!d.name){ toast("Le nom du vin est obligatoire", true); const el = $("#wName"); if (el) el.focus(); return; }
  const btn = $("#webAddBtn"); if (btn) btn.disabled = true;
  try{
    const r = await post("/api/wines", { name: d.name, producer: d.producer, vintage: d.vintage, color: d.color, region: d.region, country: d.country, aoc: d.aoc, grape: d.grape, price: d.price, quantity: d.quantity, notes: "" });
    const nw = r && r.wine;
    if (nw && d.desc){ try { await post("/api/wines/fiche", { id: nw.id, fiche: { histoire: d.desc } }); } catch(e){} }
    await loadState();
    closeWebImportModal();
    toast("« " + d.name + " » ajouté à votre cave");
  }catch(e){ toast(e.message || "Ajout impossible", true); }
  finally{ if (btn) btn.disabled = false; }
}
function webOpenInForm(){
  const d = webPayloadFromPreview();
  if (!d.name){ toast("Le nom du vin est obligatoire", true); return; }
  closeWebImportModal();
  setTab("add"); resetForm();
  if ($("#fName")) $("#fName").value = d.name;
  if ($("#fProducer")) $("#fProducer").value = d.producer;
  if ($("#fVintage")) $("#fVintage").value = d.vintage;
  if ($("#fColor")) $("#fColor").value = d.color;
  if ($("#fGrape")) $("#fGrape").value = d.grape;
  if ($("#fCountry")) $("#fCountry").value = d.country;
  if ($("#fRegion")) $("#fRegion").value = d.region;
  if ($("#fAoc")) $("#fAoc").value = d.aoc;
  if ($("#fPrice")) $("#fPrice").value = d.price;
  if ($("#fQty")) $("#fQty").value = d.quantity;
  if ($("#fNotes")) $("#fNotes").value = d.desc ? d.desc.slice(0, 500) : "";
  syncOriginDatalists(); updateOriginHint(); updateStatusPreview();
  const form = $("#wineForm"); if (form && form.scrollIntoView) form.scrollIntoView({ behavior: "smooth", block: "start" });
  if ($("#fName")) $("#fName").focus();
}
document.addEventListener("DOMContentLoaded", ()=>{
  bindGoto();
  $$(".nav-btn[data-tab]").forEach(b=> b.onclick = ()=> setTab(b.dataset.tab));
  // Entrée « Carte du monde » (tiroir) : ouvre la carte sans vin, sans changer d’onglet
  const navMap = $("#navWorldMap"); if (navMap) navMap.onclick = openWorldMap;
  const mb = $("#menuBtn"); if (mb) mb.onclick = ()=> setSidebarOpen(!$("#sidebar").classList.contains("open"));
  // --- Navigation basse (mobile) : onglets + bouton Carte + bouton « Plus » (tiroir) + voile ---
  $$(".mnav-btn[data-tab]").forEach(b => b.onclick = ()=> setTab(b.dataset.tab));
  const mnavMap = $("#mnavMap"); if (mnavMap) mnavMap.onclick = openWorldMap;
  const mm = $("#mnavMore"); if (mm) mm.onclick = ()=> setSidebarOpen(true);
  const scrim = $("#sideScrim"); if (scrim) scrim.onclick = ()=> setSidebarOpen(false);
  bindWineSheet();
  // --- Stock : bouton « Filtres » repliable sur mobile ---
  const sft = $("#stockFilterToggle");
  if (sft) sft.onclick = ()=>{
    const tb = $("#stockToolbar"); if (!tb) return;
    const open = tb.classList.toggle("open");
    sft.setAttribute("aria-expanded", open ? "true" : "false");
  };
  const si = $("#searchInput"); if (si) si.addEventListener("input", renderStock);
  const cf = $("#colorFilter"); if (cf) cf.addEventListener("change", renderStock);
  const su = $("#sortUrgent"); if (su) su.addEventListener("change", renderStock);
  // --- Stock : onglets En stock / Hors stock + filtre « Reste à noter » ---
  $$("#stockTabs .stock-tab").forEach(b => b.onclick = ()=>{
    const v = b.dataset.stockView;
    // re-cliquer l'onglet déjà actif retire les filtres rapides (urgents, à noter)
    if (v === stockView){ stockUnratedOnly = false; stockUrgentOnly = false; }
    stockView = v;
    renderStock();
  });
  const suc = $("#stockUnratedChip");
  if (suc) suc.onclick = ()=>{ stockUnratedOnly = !stockUnratedOnly; stockUrgentOnly = false; renderStock(); };
  ["tVisual","tNose","tPalate"].forEach(id=> { const el = $("#"+id); if (el) el.addEventListener("input", updateOverall); });
  $$(".chips").forEach(group=>{
    const target = document.getElementById(group.dataset.target);
    group.querySelectorAll("button").forEach(btn=>{
      btn.onclick = ()=>{ if (!target) return; target.value = target.value ? target.value + ", " + btn.textContent : btn.textContent; target.focus(); };
    });
  });
  const rtb = $("#resetTastingBtn"); if (rtb) rtb.onclick = ()=>{ resetTasting(); toast("Nouvelle fiche de dégustation"); };
  // --- Dégustation : fiche en cours, fenêtre de choix du vin, profil (branches), photo, historique groupé ---
  bindBranchWidget(); renderProfile();
  const ntb = $("#newTastingBtn"); if (ntb) ntb.onclick = ()=> openTastePicker("new");
  const hntb = $("#historyNewTastingBtn"); if (hntb) hntb.onclick = ()=> openTastePicker("new");
  const tcw = $("#tChangeWineBtn"); if (tcw) tcw.onclick = ()=> openTastePicker("stock");
  const tpk = $("#tastePicker");
  if (tpk){
    tpk.addEventListener("click", (e)=>{ if (e.target === tpk) closeTastePicker(); });
    const tpc = $("#tastePickerClose"); if (tpc) tpc.onclick = closeTastePicker;
    $$("#tastePicker .tp-tab").forEach(b => b.onclick = ()=>{
      tastingPickerTab = b.dataset.ptab;
      renderTastePicker();
      const inp = tastingPickerTab === "new" ? $("#qwName") : $("#tpStockSearch");
      if (inp) setTimeout(()=>{ try{ inp.focus(); }catch(e){} }, 30);
    });
    const tps = $("#tpStockSearch"); if (tps) tps.addEventListener("input", renderTastePickerStock);
    const tpl = $("#tpStockList");
    if (tpl) tpl.addEventListener("click", (e)=>{
      const b = e.target && e.target.closest ? e.target.closest("[data-pick-wine]") : null; if (!b) return;
      const id = Number(b.dataset.pickWine);
      closeTastePicker();
      openTastingForWine(id);
      const w = activeTastingWine();
      toast("Dégustation de « " + (w ? w.name : "ce vin") + " » — à vous de noter 👃");
    });
    const qwf = $("#quickWineForm");
    if (qwf) qwf.addEventListener("submit", async (e)=>{
      e.preventDefault();
      const name = ($("#qwName").value || "").trim();
      if (!name){ toast("Le nom du vin est obligatoire", true); return; }
      const year = Number(state.year || new Date().getFullYear());
      const color = $("#qwColor").value || "Rouge";
      const isLightLike = color === "Blanc" || color === "Rosé" || color === "Orange";
      const oQw = geoDetectOrigin([($("#qwRegion").value || ""), name, ($("#qwProducer").value || "")].join(" "));
      const payload = {
        name, color,
        vintage: Number($("#qwVintage").value || year),
        producer: ($("#qwProducer").value || "").trim(),
        region: oQw.region || ($("#qwRegion").value || "").trim(),
        country: oQw.country || "",
        aoc: oQw.aoc || "",
        quantity: Math.max(0, Number($("#qwQty").value || 0)),
        price: 0,
        apogee_start: year + (isLightLike ? 1 : 2),
        drink_until: year + (isLightLike ? 4 : 8),
      };
      const btn = $("#qwSubmit"); if (btn) btn.disabled = true;
      try{
        const res = await post("/api/wines", payload);
        const w = res && res.wine;
        if (!w || !w.id) throw new Error("Réponse du serveur inattendue");
        await loadState();
        qwf.reset();
        closeTastePicker();
        openTastingForWine(w.id);
        toast("« " + w.name + " » ajouté à la cave — à vous de le noter 🍷");
        const tv = $("#tVisual"); if (tv) { try{ tv.focus({ preventScroll: true }); }catch(err){ tv.focus(); } }
      }catch(err){ toast(err.message, true); }
      finally{ if (btn) btn.disabled = false; }
    });
  }
  const tpBtn = $("#tPhotoBtn"), tpInp = $("#tastingPhotoInput");
  if (tpBtn && tpInp){
    tpBtn.onclick = ()=>{ tpInp.value = ""; tpInp.click(); };
    tpInp.addEventListener("change", async ()=>{
      const f = tpInp.files && tpInp.files[0]; if (!f) return;
      try{ const dataUrl = await loadImageFile(f); setPendingTastingPhoto(dataUrl); toast("Photo prête : elle sera jointe à la fiche enregistrée"); }
      catch(err){ toast(err.message, true); }
    });
  }
  const tpr = $("#tPhotoRemove"); if (tpr) tpr.onclick = ()=>{ setPendingTastingPhoto(null); };
  const hpInp = $("#historyPhotoInput");
  if (hpInp) hpInp.addEventListener("change", async ()=>{
    const f = hpInp.files && hpInp.files[0]; const tid = historyPhotoTargetId; if (!f || !tid) return;
    try{
      toast("Envoi de la photo…");
      const dataUrl = await loadImageFile(f);
      await post("/api/tastings/photo", { tasting_id: tid, data: dataUrl });
      historyPhotoTargetId = null;
      await loadState();
      toast("Photo enregistrée 📷");
    }catch(err){ toast(err.message, true); }
    finally{ hpInp.value = ""; }
  });
  const tsi = $("#tastingSearch");
  if (tsi) tsi.addEventListener("input", ()=>{ tastingSearchTerm = tsi.value; renderTastingHistory(); });
  const tta = $("#tastingToggleAll");
  if (tta) tta.onclick = ()=>{
    if (openTastingGroups.size) openTastingGroups.clear();
    else state.tastings.forEach(t=> openTastingGroups.add(tastingGroupKeyOf(t)));
    renderTastingHistory();
  };
  const lb = $("#photoLightbox");
  if (lb){
    lb.addEventListener("click", (e)=>{ if (e.target === lb || (e.target && e.target.id === "photoLightboxClose")) closeLightbox(); });
    document.addEventListener("keydown", (e)=>{
      if (e.key !== "Escape") return;
      if (lb && !lb.hidden){ closeLightbox(); return; }
      const pk = $("#tastePicker"); if (pk && !pk.hidden){ closeTastePicker(); return; }
      const rb = $("#rebuyModal"); if (rb && !rb.hidden){ closeRebuyModal(); return; }
      const nm = $("#notesModal"); if (nm && !nm.hidden){ closeNotesModal(); return; }
      const wmx = $("#wishModal"); if (wmx && !wmx.hidden) closeWishModal();
    });
  }
  const stb = $("#saveTastingBtn"); if (stb) stb.onclick = async ()=>{
    const w = activeTastingWine();
    if (!w){ toast("Choisissez d’abord un vin : « Nouvelle dégustation »", true); openTastePicker("new"); return; }
    const wineId = w.id;
    const isRed = w.color === "Rouge";
    const photoToSend = pendingTastingPhoto;
    stb.disabled = true;
    try{
      const res = await post("/api/tastings", {
        wine_id: wineId, wine_name: w.name + (w.vintage ? " " + w.vintage : ""),
        visual: Number($("#tVisual").value), visual_notes: $("#tVisualNotes").value,
        nose: Number($("#tNose").value), nose_notes: $("#tNoseNotes").value, aromas: $("#tAromas").value,
        palate: Number($("#tPalate").value), palate_notes: $("#tPalateNotes").value,
        comment: $("#tComment").value, pairing: $("#tPairing").value,
        onctuosite: tastingProfile.onctuosite, fraicheur: tastingProfile.fraicheur,
        tanins: isRed ? tastingProfile.tanins : null,
      });
      let photoNote = "";
      if (photoToSend && res && res.id){
        try{ await post("/api/tastings/photo", { tasting_id: res.id, data: photoToSend }); photoNote = " avec photo"; }
        catch(pe){ photoNote = " (photo non enregistrée : " + pe.message + ")"; }
      }
      // La nouvelle fiche s'affiche dépliée dans l'historique, sans filtre de recherche
      if (tastingSearchTerm){ tastingSearchTerm = ""; if (tsi) tsi.value = ""; }
      openTastingGroups.add("w:" + wineId);
      openTastingDetails.delete(Number(res && res.id));
      await loadState();
      resetTasting();
      // la dégustation est enregistrée : la fiche se referme et on revient sur les notes
      activeTastingWineId = null;
      renderTastingSheet();
      toast("Dégustation enregistrée" + photoNote + " 👃");
      const hist = document.querySelector("#tab-tasting .tasting-history-card");
      if (hist && hist.scrollIntoView){ try{ hist.scrollIntoView({ block: "start", behavior: "smooth" }); }catch(e){} }
    }catch(e){ toast(e.message, true); }
    finally{ stb.disabled = false; }
  };
  const fp = $("#fPreset"); if (fp) fp.addEventListener("change", applyPreset);
  ["fVintage","fApogee","fUntil","fRegion"].forEach(id=> { const el = $("#"+id); if (el) el.addEventListener("input", updateStatusPreview); });
  const fsh = $("#fShape"); if (fsh) fsh.addEventListener("change", updateStatusPreview);
  const fcol = $("#fColor"); if (fcol) fcol.addEventListener("change", updateStatusPreview);
  const ceb = $("#cancelEditBtn"); if (ceb) ceb.onclick = ()=>{ resetForm(); setTab("stock"); };
  const wf = $("#wineForm"); if (wf) wf.addEventListener("submit", async (e)=>{
    e.preventDefault();
    const oForm = resolveOriginFields();
    const payload = {
      id: editingId || undefined,
      name: $("#fName").value.trim(), producer: $("#fProducer").value.trim(),
      vintage: Number($("#fVintage").value||state.year), color: $("#fColor").value,
      region: oForm.region, country: oForm.country, aoc: oForm.aoc, grape: $("#fGrape").value.trim(),
      quantity: Number($("#fQty").value||0), price: Number($("#fPrice").value||0),
      apogee_start: Number($("#fApogee").value||state.year), drink_until: Number($("#fUntil").value||state.year),
      bottle_shape: $("#fShape") ? $("#fShape").value : "auto",
      location: $("#fLocation").value.trim(), notes: $("#fNotes").value.trim(),
      bought_where: $("#fBoughtWhere") ? $("#fBoughtWhere").value.trim() : "",
      bought_date: $("#fBoughtDate") ? $("#fBoughtDate").value : "",
    };
    if (!payload.name){ toast("Le nom du vin est obligatoire", true); return; }
    if (payload.drink_until < payload.apogee_start) payload.drink_until = payload.apogee_start;
    try{
      if (editingId) await post("/api/wines/update", payload);
      else await post("/api/wines", payload);
      await loadState();
      toast(editingId ? "Vin modifié ✓" : "Vin ajouté à la cave 🍷");
      resetForm();
      setTab("stock");
    }catch(err){ toast(err.message, true); }
  });
  // --- Import web : carte, modale, recherche, URL, aperçu, ajout ---
  const owb = $("#openWebImportBtn"); if (owb) owb.onclick = ()=> openWebImportModal("search");
  $$("#webWineModal [data-web-close]").forEach(el => el.onclick = closeWebImportModal);
  $$("#webWineModal .web-tab").forEach(b => b.onclick = ()=> webSetTab(b.dataset.webTab));
  const wsf = $("#webSearchForm"); if (wsf) wsf.addEventListener("submit", ev => { ev.preventDefault(); webRunSearch(($("#webSearchInput") || {}).value || ""); });
  const wuf = $("#webUrlForm"); if (wuf) wuf.addEventListener("submit", ev => { ev.preventDefault(); webFetchUrl(($("#webUrlInput") || {}).value || ""); });
  const wab = $("#webAddBtn"); if (wab) wab.onclick = webAddToCave;
  const wob = $("#webOpenFormBtn"); if (wob) wob.onclick = webOpenInForm;
  document.addEventListener("keydown", ev => { const wm = $("#webWineModal"); if (ev.key === "Escape" && wm && !wm.hidden) closeWebImportModal(); });
  // --- Fiche technique : fermeture, enregistrement, PDF, impression ---
  $$("#ficheModal [data-fiche-close]").forEach(el => el.onclick = closeFicheModal);
  const fsb = $("#ficheSaveBtn"); if (fsb) fsb.onclick = saveFiche;
  const fpb = $("#fichePdfBtn"); if (fpb) fpb.onclick = ()=>{ const w = ficheMergedWine(); if (w && window.Fiche) Fiche.download(w); };
  const fpr = $("#fichePrintBtn"); if (fpr) fpr.onclick = ()=>{ const w = ficheMergedWine(); if (w && window.Fiche) Fiche.print(w); };
  document.addEventListener("keydown", ev => { const fm = $("#ficheModal"); if (ev.key === "Escape" && fm && !fm.hidden) closeFicheModal(); });
  // --- Étapes de vie du vin (estimation de garde) : fermeture ---
  $$("#gardeModal [data-garde-close]").forEach(el => el.onclick = closeGardeModal);
  document.addEventListener("keydown", ev => { const gm = $("#gardeModal"); if (ev.key === "Escape" && gm && !gm.hidden) closeGardeModal(); });
  // --- Origine : suggestions pays / région / AOC + carte d’origine ---
  ["fCountry","fRegion","fAoc"].forEach(id=>{
    const el = $("#"+id); if (!el) return;
    el.addEventListener("input", ()=>{ syncOriginDatalists(); updateOriginHint(); });
    el.addEventListener("change", ()=>{ if (id === "fAoc") originAutoFillFromAoc(); else { syncOriginDatalists(); updateOriginHint(); updateStatusPreview(); } });
  });
  const fmb = $("#fOriginMapBtn");
  if (fmb) fmb.onclick = ()=>{
    if (!window.Geo) return;
    const r = resolveOriginFields();
    const nm = (($("#fName") || {}).value || "").trim();
    Geo.openOrigin({ country: r.country, region: r.region, aoc: r.aoc, name: nm }, { wineName: nm, onPick: function(o){
      if ($("#fCountry")) $("#fCountry").value = o.countryName || "";
      if ($("#fRegion")) $("#fRegion").value = o.regionName || "";
      if ($("#fAoc")) $("#fAoc").value = o.aoc || "";
      syncOriginDatalists(); updateOriginHint(); updateStatusPreview();
    } });
  };
  const fab = $("#fAddAocBtn");
  if (fab) fab.onclick = async ()=>{
    const r = resolveOriginFields();
    if (!r.aoc || !r.country) return;
    fab.disabled = true;
    try{
      await post("/api/aocs", { name: r.aoc, country: r.country, region: r.region || "Autres appellations", level: "AOC", desc: "" });
      await loadState();
      originAutoFillFromAoc();
      toast("AOC « " + r.aoc + " » ajoutée à votre liste");
    }catch(e){ toast(e.message, true); }
    finally{ fab.disabled = false; }
  };
  resetForm();
  bindPlanButtons();
  if (window.Temp && Temp.init) Temp.init();
  // --- Fenêtre « Selon mes envies » ---
  const wm = $("#wishModal");
  if (wm){
    wm.addEventListener("click", (e)=>{ if (e.target === wm) closeWishModal(); });
    const wc = $("#wishClose"); if (wc) wc.onclick = closeWishModal;
  }
  // --- Fenêtre « Notes de dégustation » (depuis le Stock) ---
  const nm = $("#notesModal");
  if (nm){
    nm.addEventListener("click", (e)=>{ if (e.target === nm) closeNotesModal(); });
    const nc = $("#notesClose"); if (nc) nc.onclick = closeNotesModal;
  }
  // --- Fenêtre « J'ai racheté une bouteille » ---
  const rbm = $("#rebuyModal");
  if (rbm){
    rbm.addEventListener("click", (e)=>{ if (e.target === rbm) closeRebuyModal(); });
    const rbc = $("#rebuyClose"); if (rbc) rbc.onclick = closeRebuyModal;
    const rbx = $("#rebuyCancel"); if (rbx) rbx.onclick = closeRebuyModal;
    const rbf = $("#rebuyForm");
    if (rbf) rbf.addEventListener("submit", async (e)=>{
      e.preventDefault();
      if (rebuyWineId === null) return;
      const id = rebuyWineId;
      const priceRaw = $("#rbPrice").value;
      const payload = { id: id, delta: 1, bought_where: $("#rbWhere").value.trim(), bought_date: $("#rbDate").value || todayISO() };
      if (priceRaw !== "" && !isNaN(Number(priceRaw))) payload.price = Number(priceRaw);
      const btn = $("#rebuySubmit"); if (btn) btn.disabled = true;
      try{
        await post("/api/wines/delta", payload);
        closeRebuyModal();
        await loadState();
        toast("Bouteille remise en stock 🍾");
      }catch(err){ toast(err.message, true); }
      finally{ if (btn) btn.disabled = false; }
    });
  }
  // --- Paramètres : thèmes + mises à jour + téléchargement Android (PWA) ---
  afficherTelechargementApk();
  configurerImportWebIOS();
  renderThemeGrid();
  const subBtn = $("#sideUpdateBtn"); if (subBtn) subBtn.onclick = ()=> openSettingsUpdates();
  const ucb = $("#updateCheckBtn"); if (ucb) ucb.onclick = ()=> checkForUpdates(true, false);
  const uib = $("#updateInstallBtn"); if (uib) uib.onclick = ()=> installUpdate();
  loadVersion().then(()=>{ checkForUpdates(false, true); });
  const initialTab = (location.hash || "").replace("#", "");
  if (["home","stock","tasting","plan","temp","add","settings"].includes(initialTab)) setTab(initialTab);
  loadState().then(()=>{ if (window.Temp && Temp.checkHash) Temp.checkHash(); });
  // Visite guidée : liée au menu et aux Paramètres, proposée une seule fois au premier lancement
  initTour();
  maybeAutoStartTour();
});
// ================= Visite guidée (tutoriel pour les nouveaux) =================
const TOUR_KEY = "wm-tour-done";
const TOUR_STEPS = [
  { ico: "👋", kicker: "Bienvenue", title: "Bienvenue dans Wine Manager", tab: "home", target: null,
    html: '<p>Wine Manager vous aide à <b>garder votre cave</b> : ce que vous possédez, où chaque bouteille est rangée, ce qu’il faut ouvrir en priorité… et ce que vous en avez pensé.</p>'
      + '<p>Vos données restent sur cet ordinateur. En quelques étapes, voici comment profiter de chaque fonctionnalité.</p>',
    tip: "Vous pourrez revoir ce guide à tout moment avec le bouton « 🎓 Guide de démarrage » du menu." },
  { ico: "🏠", kicker: "Étape 1 · Accueil", title: "Ma cave en un coup d’œil", tab: "home", target: ".hero",
    html: '<ul><li><span class="ti">👋</span><span>Le bandeau vous salue et <b>résume votre cave</b> : bouteilles, valeur, vins à ouvrir en priorité, vins à noter.</span></li>'
      + '<li><span class="ti">🔗</span><span>Les <b>pastilles</b> du bandeau sont cliquables : elles ouvrent le Stock avec le bon filtre.</span></li>'
      + '<li><span class="ti">🧭</span><span>Les boutons à droite lancent <b>« Selon mes envies »</b>, l’ajout d’un vin ou le plan de cave.</span></li></ul>' },
  { ico: "🧺", kicker: "Étape 2 · Accueil", title: "Tuiles, garde et mini-plan", tab: "home", target: "#quickTiles",
    html: '<ul><li><span class="ti">🔢</span><span>Les <b>quatre tuiles</b> (à boire vite, prêts à boire, à noter, hors stock) filtrent le Stock d’un simple clic.</span></li>'
      + '<li><span class="ti">🎨</span><span>« Votre cave en un coup d’œil » montre la <b>répartition par couleur</b> et la <b>fenêtre de garde</b>.</span></li>'
      + '<li><span class="ti">🗺️</span><span>Le <b>mini-plan</b> est cliquable : une <b>étagère</b> ouvre directement l’étagère dans le plan, une <b>pastille</b> ouvre la fiche du vin.</span></li></ul>' },
  { ico: "🍾", kicker: "Étape 3 · Stock", title: "En stock ou hors stock", tab: "stock", target: "#stockTabs",
    html: '<ul><li><span class="ti">🗂️</span><span>Deux onglets : <b>En stock</b> (bouteilles restantes) et <b>Hors stock</b> (vins épuisés, déjà goûtés).</span></li>'
      + '<li><span class="ti">🔎</span><span>Recherchez par nom, région ou cépage, filtrez par couleur, triez par urgence ou affichez seulement les vins <b>« Reste à noter »</b>.</span></li>'
      + '<li><span class="ti">🔴</span><span>Le compteur rouge du menu rappelle les vins à ouvrir en priorité.</span></li></ul>' },
  { ico: "🍷", kicker: "Étape 4 · Stock", title: "La carte d’un vin", tab: "stock", target: "#stockList .wine-card",
    html: '<ul><li><span class="ti">➕</span><span><b>Stock</b> : retirez ou ajoutez une bouteille, ou cliquez « 🍷 J’ai bu une bouteille ».</span></li>'
      + '<li><span class="ti">👃</span><span><b>Déguster / noter</b> ouvre sa fiche de dégustation ; <b>📖 Notes</b> montre le résumé de vos dégustations.</span></li>'
      + '<li><span class="ti">📍</span><span><b>Situer</b> retrouve la bouteille dans le plan de cave ; <b>Modifier</b> change sa fiche.</span></li>'
      + '<li><span class="ti">🛒</span><span>Hors stock : la carte affiche le <b>prix et le lieu du dernier achat</b> ; « J’ai racheté une bouteille » les met à jour.</span></li></ul>' },
  { ico: "📖", kicker: "Étape 5 · Déguster", title: "Vos notes d’abord", tab: "tasting", target: "#tab-tasting .tasting-head", mobileTarget: "#tab-tasting .tasting-head",
    html: '<ul><li><span class="ti">📚</span><span>En arrivant, vous voyez <b>toutes vos notes déjà prises</b>, rangées par vin et dépliées.</span></li>'
      + '<li><span class="ti">＋</span><span><b>Nouvelle dégustation</b> : choisissez un vin en stock ou créez-en un nouveau ; la fiche s’affiche alors au-dessus.</span></li>'
      + '<li><span class="ti">🎯</span><span>Notez <b>Œil /3, Nez /7 et Bouche /10</b> (note sur 20), le profil, les arômes, un commentaire, un accord et une photo. Après « Enregistrer », la note rejoint la liste.</span></li></ul>' },
  { ico: "＋", kicker: "Étape 6 · Ajouter", title: "Ajouter ou modifier un vin", tab: "add", target: "#wineForm .grid-2",
    html: '<ul><li><span class="ti">📝</span><span>Nom, millésime, couleur, région, quantité et prix.</span></li>'
      + '<li><span class="ti">⏳</span><span>Choisissez un <b>profil de garde</b> : Wine Manager estime la fenêtre idéale (apogée → à boire avant).</span></li>'
      + '<li><span class="ti">🛒</span><span>Indiquez le <b>lieu et la date du dernier achat</b> : ils seront affichés quand la bouteille ne sera plus en stock.</span></li></ul>' },
  { ico: "🗺️", kicker: "Étape 7 · Plan de cave", title: "Où est chaque bouteille ?", tab: "plan", target: "#tab-plan .editor-toolbar",
    html: '<ul><li><span class="ti">➕</span><span>Ajoutez des <b>étagères</b>, des <b>îlots centraux</b> et des <b>murs</b> ; déplacez-les à la souris ou au doigt.</span></li>'
      + '<li><span class="ti">🔳</span><span>La <b>vue de dessus</b> montre la pièce entière, la <b>vue de face</b> montre les étages et les places.</span></li>'
      + '<li><span class="ti">🍷</span><span>Cliquez une ou plusieurs <b>cases</b> dans la vue de face (Maj+clic pour une plage, ☑ pour toute l’étagère), puis choisissez le vin dans le panneau qui s’ouvre : il remplit toutes les cases cochées.</span></li></ul>' },
  { ico: "🧭", kicker: "Étape 8 · Envies", title: "Selon mes envies", tab: "home", target: ".wish-card",
    html: '<ul><li><span class="ti">❓</span><span>Répondez à quatre questions : <b>couleur</b>, <b>arômes</b>, <b>style</b> et <b>accord</b> avec un plat.</span></li>'
      + '<li><span class="ti">🎯</span><span>Wine Manager classe vos <b>vins déjà notés</b> et affiche le meilleur choix avec un <b>% de correspondance</b>.</span></li></ul>',
    tip: "Les vins jamais dégustés ne sont pas proposés : notez-les d’abord pour améliorer les suggestions !" },
  { ico: "🎨", kicker: "Étape 9 · Paramètres", title: "Thèmes et mises à jour", tab: "settings", target: "#themeGrid",
    html: '<ul><li><span class="ti">🎨</span><span>Cinq <b>thèmes visuels</b> : Bordeaux classique, Or & Ivoire, Rosé & Olivier, Forêt & Cuivre et Nuit & Champagne (sombre).</span></li>'
      + '<li><span class="ti">⬆️</span><span>Wine Manager vérifie s’il existe une <b>version plus récente</b> et peut l’installer pour vous, sans perdre vos données.</span></li>'
      + '<li><span class="ti">🎓</span><span>Ce guide reste disponible ici et dans le menu, via « Guide de démarrage ».</span></li></ul>' },
  { ico: "🎉", kicker: "C’est parti", title: "À vous de jouer !", tab: "home", target: null,
    html: '<p>Vous connaissez maintenant l’essentiel. Commencez simplement :</p>'
      + '<ul><li><span class="ti">1️⃣</span><span>Ajoutez vos vins (ou modifiez les exemples).</span></li>'
      + '<li><span class="ti">2️⃣</span><span>Rangez-les dans le plan de cave.</span></li>'
      + '<li><span class="ti">3️⃣</span><span>Notez chaque dégustation : plus vous notez, meilleurs sont les conseils « Selon mes envies ».</span></li></ul>',
    tip: "Le badge rouge du menu Stock signale les vins à ouvrir en priorité." },
];
let tourStep = 0;
let tourActive = false;
let tourTimers = [];

function initTour(){
  const t = $("#tour"); if (!t) return;
  t.addEventListener("click", (e)=>{ if (e.target === t) closeTour(); });
  const tc = $("#tourClose"); if (tc) tc.onclick = ()=> closeTour();
  const tp = $("#tourPrev"); if (tp) tp.onclick = ()=> goTourStep(tourStep - 1);
  const tn = $("#tourNext"); if (tn) tn.onclick = ()=>{ if (tourStep >= TOUR_STEPS.length - 1) closeTour(); else goTourStep(tourStep + 1); };
  const sg = $("#sideGuideBtn"); if (sg) sg.onclick = ()=> startTour();
  const sgb = $("#settingsGuideBtn"); if (sgb) sgb.onclick = ()=> startTour();
  document.addEventListener("keydown", (e)=>{
    if (!tourActive) return;
    if (e.key === "Escape"){ e.preventDefault(); closeTour(); }
    else if (e.key === "ArrowRight"){ e.preventDefault(); if (tourStep < TOUR_STEPS.length - 1) goTourStep(tourStep + 1); }
    else if (e.key === "ArrowLeft"){ e.preventDefault(); if (tourStep > 0) goTourStep(tourStep - 1); }
  });
  window.addEventListener("resize", ()=>{ if (tourActive) layoutTour(false); });
}
// Proposée une seule fois : au premier lancement (marqueur local wm-tour-done)
function maybeAutoStartTour(){
  let seen = false;
  try{ seen = !!localStorage.getItem(TOUR_KEY); }catch(e){}
  if (seen) return;
  setTimeout(()=>{ if (!tourActive) startTour(); }, 1200);
}
function startTour(){
  const t = $("#tour"); if (!t) return;
  // referme les fenêtres éventuellement ouvertes (envies, notes, rachat, choix du vin, photo)
  ["closeWishModal","closeNotesModal","closeRebuyModal","closeTastePicker","closeLightbox"].forEach(fn=>{ try{ if (typeof window[fn] === "function") window[fn](); }catch(e){} });
  tourActive = true;
  t.hidden = false;
  goTourStep(0);
}
function closeTour(){
  const t = $("#tour"); if (!t) return;
  tourActive = false;
  tourTimers.forEach(id => clearTimeout(id)); tourTimers = [];
  t.hidden = true;
  const sp = $("#tourSpot"); if (sp) sp.hidden = true;
  try{ localStorage.setItem(TOUR_KEY, "1"); }catch(e){}
  syncBodyScroll();
}
function goTourStep(i){
  const t = $("#tour"); if (!t || !tourActive) return;
  tourStep = Math.max(0, Math.min(TOUR_STEPS.length - 1, i));
  const step = TOUR_STEPS[tourStep];
  // l'écran derrière la visite montre la page dont on parle
  if (step.tab && currentTab !== step.tab) setTab(step.tab);
  const ico = $("#tourIco"); if (ico) ico.textContent = step.ico;
  const kick = $("#tourKicker"); if (kick) kick.textContent = step.kicker || "Visite guidée";
  const title = $("#tourTitle"); if (title) title.textContent = step.title;
  const body = $("#tourBody"); if (body) body.innerHTML = step.html + (step.tip ? '<p class="tour-tip">💡 ' + step.tip + '</p>' : "");
  const dots = $("#tourDots");
  if (dots) dots.innerHTML = TOUR_STEPS.map((s, k)=> '<span class="tour-dot' + (k === tourStep ? " on" : (k < tourStep ? " done" : "")) + '"></span>').join("");
  const prev = $("#tourPrev"), next = $("#tourNext");
  if (prev) prev.hidden = tourStep === 0;
  if (next) next.textContent = tourStep >= TOUR_STEPS.length - 1 ? "🎉 C’est parti !" : "Suivant →";
  const card = $("#tourCard"); if (card) card.scrollTop = 0;
  syncBodyScroll();
  // placement immédiat, puis après le changement d'onglet et la fin de tout défilement
  tourTimers.forEach(id => clearTimeout(id)); tourTimers = [];
  layoutTour(true);
  requestAnimationFrame(()=> layoutTour(false));
  const st = tourStep;
  tourTimers.push(setTimeout(()=>{ if (tourActive && tourStep === st) layoutTour(false); }, 130));
  tourTimers.push(setTimeout(()=>{ if (tourActive && tourStep === st) layoutTour(false); }, 380));
  tourTimers.push(setTimeout(()=>{ if (tourActive && tourStep === st) layoutTour(false); }, 700));
}
// Place le projecteur sur l'élément dont parle l'étape et la carte à côté (ou au centre / en bas sur mobile)
function layoutTour(scrollFirst){
  const t = $("#tour"), card = $("#tourCard"), spot = $("#tourSpot");
  if (!t || !card || !spot || t.hidden || !tourActive) return;
  const vw = window.innerWidth, vh = window.innerHeight;
  const narrow = vw < 820;
  const step = TOUR_STEPS[tourStep] || {};
  const sel = (narrow && step.mobileTarget !== undefined) ? step.mobileTarget : step.target;
  let r = null;
  if (sel){
    const el = document.querySelector(sel);
    if (el && el.getClientRects().length) r = el.getBoundingClientRect();
    if (r){
      // zone « idéale » : la cible est dans la moitié haute de l'écran, sous la barre du haut
      const zoneTop = 64, zoneBottom = narrow ? vh * 0.42 : vh * 0.40;
      const good = r.top >= zoneTop && r.top <= Math.max(zoneBottom, zoneTop + 30) && r.left >= -1 && r.right <= vw + 1;
      if (scrollFirst || !good){
        const y = Math.max(0, window.scrollY + r.top - (narrow ? 84 : 108));
        window.scrollTo(0, y);
        r = el.getBoundingClientRect();
      }
    }
  }
  // Projecteur : seulement si la cible est entièrement visible et pas trop grande
  let hasSpot = !!(r && r.width > 8 && r.height > 8 && r.top >= 56 && r.bottom <= vh - 6 && r.height <= vh * 0.56 && r.width <= vw - 16);
  const cw = card.offsetWidth, ch = card.offsetHeight;
  const m = 12;
  let left, top;
  if (narrow){
    left = Math.max(8, (vw - cw) / 2);
    top = vh - ch - 10;
    // si la cible passe sous la carte, on laisse tomber le projecteur
    if (hasSpot && r.bottom + 8 > top){ hasSpot = false; }
  } else {
    left = Math.max(m, Math.min(vw - cw - m, (hasSpot ? r.left + r.width / 2 : vw / 2) - cw / 2));
    if (hasSpot){
      const pad = 10, sy = r.top - 6, sh = r.height + 12, sx = r.left - 6, sw = r.width + 12;
      const below = vh - (sy + sh) - pad - m, above = sy - pad - m;
      if (below >= ch) top = sy + sh + pad;
      else if (above >= ch) top = sy - pad - ch;
      else top = (vh - ch) / 2;
    } else {
      top = (vh - ch) / 2;
    }
  }
  top = Math.max(m, Math.min(vh - ch - m, top));
  left = Math.max(8, Math.min(vw - cw - 8, left));
  card.style.left = Math.round(left) + "px";
  card.style.top = Math.round(top) + "px";
  t.classList.toggle("dim", !hasSpot);
  if (hasSpot){
    const pad = 6;
    spot.hidden = false;
    spot.style.left = Math.round(r.left - pad) + "px";
    spot.style.top = Math.round(r.top - pad) + "px";
    spot.style.width = Math.round(r.width + pad * 2) + "px";
    spot.style.height = Math.round(r.height + pad * 2) + "px";
  } else {
    spot.hidden = true;
  }
}

// ================= Retour du téléphone (bouton retour Android / geste retour) =================
// Chaque fenêtre superposée ouverte ajoute une entrée dans l’historique du navigateur ou de la WebView.
// Le geste retour (popstate) ou le bouton retour Android (MainActivity appelle window.wmRetour) referme
// la fenêtre du dessus au lieu de quitter la page ou l’application ; sans fenêtre ouverte, le
// comportement normal reprend (retour de page / sortie de l’application).
let retourPile = [];            // entrées d’historique ajoutées par l’app : { el, histo }
let retourIgnorer = 0;          // retours d’historique déclenchés par l’app elle-même (à ignorer)
let retourSansBack = [];        // fenêtres refermées par un retour déjà effectué (pas de history.back())
let retourSeq = 0;
let retourPret = false;

function retourCouches(){
  return [
    { sel: "#tour", fermer: closeTour },
    { sel: "#webWineModal", fermer: closeWebImportModal },
    { sel: "#ficheModal", fermer: closeFicheModal },
    { sel: "#gardeModal", fermer: closeGardeModal },
    { sel: "#originModal", fermer: function(){ if (window.Geo && Geo.closeOrigin) Geo.closeOrigin(); } },
    { sel: "#tempModal", fermer: function(){ if (window.Temp && Temp.closeModal) Temp.closeModal(); } },
    { sel: "#photoLightbox", fermer: closeLightbox },
    { sel: "#wishModal", fermer: closeWishModal },
    { sel: "#notesModal", fermer: closeNotesModal },
    { sel: "#rebuyModal", fermer: closeRebuyModal },
    { sel: "#tastePicker", fermer: closeTastePicker },
    { sel: "#wineSheet", fermer: closeWineSheet }
  ];
}
function retourPileIndex(el){
  for (let i = retourPile.length - 1; i >= 0; i--){ if (retourPile[i].el === el) return i; }
  return -1;
}
// Ferme la fenêtre visible du dessus (la plus haute dans l’empilement, puis la plus basse dans la page).
function retourFermerDessus(parHistorique){
  let meilleure = null, zMax = -1, elMax = null;
  retourCouches().forEach(function(c){
    const el = document.querySelector(c.sel);
    if (!el || el.hidden) return;
    let z = 0;
    try{ z = parseInt(getComputedStyle(el).zIndex, 10) || 0; }catch(e){}
    const auDessus = !meilleure || z > zMax || (z === zMax && !!(elMax.compareDocumentPosition(el) & 4));
    if (auDessus){ meilleure = c; zMax = z; elMax = el; }
  });
  if (!meilleure) return false;
  if (parHistorique) retourSansBack.push(elMax);
  try{ meilleure.fermer(); }catch(e){}
  return true;
}
// Réconcilie la pile d’historique avec les fenêtres réellement visibles.
function retourSync(){
  if (!retourPret) return;
  // 1) fenêtres refermées : on retire leur entrée d’historique
  retourCouches().forEach(function(c){
    const el = document.querySelector(c.sel); if (!el || !el.hidden) return;
    const k = retourSansBack.indexOf(el);
    const parRetour = k >= 0; if (parRetour) retourSansBack.splice(k, 1);
    const i = retourPileIndex(el); if (i < 0) return;
    const jeton = retourPile[i], etaitDessus = i === retourPile.length - 1;
    retourPile.splice(i, 1);
    if (parRetour) return; // l’historique a déjà reculé
    if (jeton.histo && etaitDessus){
      try{ retourIgnorer++; history.back(); }catch(e){ retourIgnorer = Math.max(0, retourIgnorer - 1); }
    }
  });
  // 2) fenêtres ouvertes : une entrée d’historique chacune (pour le geste retour).
  //    Si un history.back() vient d’être demandé (fenêtre fermée puis autre fenêtre ouverte dans le même
  //    geste, ex. feuille Options → étapes de garde), on attend l’événement popstate correspondant :
  //    pousser l’entrée maintenant la ferait aussitôt consommer par ce retour en arrière.
  if (retourIgnorer > 0) return;
  retourCouches().forEach(function(c){
    const el = document.querySelector(c.sel); if (!el || el.hidden) return;
    if (retourPileIndex(el) >= 0) return;
    const jeton = { el: el, histo: false };
    retourPile.push(jeton);
    try{ retourSeq++; history.pushState({ wmRetour: retourSeq }, ""); jeton.histo = true; }catch(e){}
  });
}
// Appelée par l’activité Android (bouton ou geste retour) : true si une fenêtre a été refermée.
window.wmRetour = function(){
  try{ return retourFermerDessus(false); }catch(e){ return false; }
};
function initRetour(){
  if (retourPret) return;
  retourPret = true;
  const obs = new MutationObserver(function(){ retourSync(); });
  retourCouches().forEach(function(c){
    const el = document.querySelector(c.sel);
    if (el) obs.observe(el, { attributes: true, attributeFilter: ["hidden"] });
  });
  window.addEventListener("popstate", function(){
    if (retourIgnorer > 0){
      retourIgnorer--;
      // Retour d’historique demandé par l’application : une fois arrivé, on réconcilie la pile
      // (les fenêtres ouvertes entre-temps reçoivent enfin leur entrée d’historique).
      if (retourIgnorer === 0){ try{ retourSync(); }catch(e){} }
      return;
    }
    retourFermerDessus(true);
  });
  retourSync();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initRetour);
else initRetour();
