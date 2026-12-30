// Wine Manager — frontend (HTML/CSS pur, backend Rust tiny_http)
let state = { wines: [], tastings: [], plan: null, year: 2026, today: "" };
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
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
function wineStatus(w) {
  const yr = state.year;
  if (yr < w.apogee_start) return { text: "À garder — apogée dans " + (w.apogee_start - yr) + " an(s)", cls: "wait", urgent: false, ready: false };
  if (yr <= w.drink_until) {
    const left = w.drink_until - yr;
    if (left <= 1) return { text: "À boire maintenant — fin de fenêtre proche", cls: "late", urgent: true, ready: true };
    return { text: "Dans sa fenêtre — encore " + left + " an(s)", cls: "ok", urgent: false, ready: true };
  }
  return { text: "Hors fenêtre — à boire en priorité", cls: "late", urgent: true, ready: false };
}
function isUrgent(w){ return wineStatus(w).urgent; }
function colorClass(c){ return {Rouge:"rouge",Blanc:"blanc","Rosé":"rose","Pétillant":"petillant"}[c] || "rouge"; }
function colorHex(c){ return {Rouge:"#8a1c34",Blanc:"#e9c46a","Rosé":"#dd7f8a","Pétillant":"#e3c94f"}[c] || "#8a1c34"; }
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
function norm(s){ return String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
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
  renderAll();
}
function setTab(tab){
  currentTab = tab;
  $$(".tab").forEach(t => t.classList.toggle("active", t.id === "tab-" + tab));
  $$(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  const titles = {
    home: ["Ma cave", "Vue d’ensemble, alertes et dernières dégustations"],
    stock: ["Stock & rappels", "Ce que vous avez, ce qui attend, ce qu’il faut boire vite"],
    tasting: ["Dégustation", "Œil, nez, bouche sur 20 — fiches rangées par vin"],
    plan: ["Plan de cave", "Retrouvez chaque vin dans votre casier"],
    add: [editingId ? "Modifier un vin" : "Ajouter un vin", "Fiche complète + estimation de garde"],
  };
  const pair = titles[tab] || titles.home;
  $("#pageTitle").textContent = pair[0];
  $("#pageSub").textContent = pair[1];
  $("#sidebar").classList.remove("open");
  try{ if (history.replaceState) history.replaceState(null, "", "#" + tab); }catch(e){}
  window.scrollTo({top:0, behavior:"smooth"});
}
function renderAll(){
  renderSidebarStats(); renderHome(); renderStock(); renderTastingSheet(); renderTastingHistory(); renderPlan(); syncPlanWineOptions(); updateOverall();
}
function renderSidebarStats(){
  const bottles = state.wines.reduce((a,w)=>a+w.quantity,0);
  const value = state.wines.reduce((a,w)=>a+w.quantity*w.price,0);
  const urg = state.wines.filter(isUrgent).length;
  $("#statBottles").textContent = bottles;
  $("#statValue").textContent = Math.round(value) + " €";
  $("#statUrgent").textContent = urg;
  const badge = $("#stockBadge"); badge.hidden = urg === 0; badge.textContent = urg;
}
function renderHome(){
  const urgents = state.wines.filter(isUrgent);
  const ready = state.wines.filter(w => wineStatus(w).ready && !isUrgent(w)).length;
  const waiting = state.wines.filter(w => state.year < w.apogee_start).length;
  const bottles = state.wines.reduce((a,w)=>a+w.quantity,0);
  const value = state.wines.reduce((a,w)=>a+w.quantity*w.price,0);
  if (urgents.length){
    $("#urgentBox").innerHTML = '<div class="alert-card"><h3>🚨 À boire en priorité</h3><p class="hint">Ces vins sortent de leur fenêtre idéale — ouvrez-les avant qu’ils ne soient trop tard.</p>' +
      urgents.map(w=>'<div class="urgent-row"><div class="alert-bottle">'+bottleSVG(w,68)+'<span class="vintage">'+w.vintage+'</span></div><div style="flex:1;min-width:0"><b>'+esc(w.name)+' '+w.vintage+'</b><div class="muted">📍 '+esc(w.location||"—")+' • '+w.quantity+' bouteille(s) • fenêtre '+w.apogee_start+' → '+w.drink_until+'</div></div><button class="btn btn-primary btn-sm" data-taste="'+w.id+'">👃 Noter</button></div>').join("") + '</div>';
  } else {
    $("#urgentBox").innerHTML = '<div class="card" style="display:flex;gap:10px;align-items:center"><span style="font-size:22px">✅</span><div><b>Aucune urgence</b><div class="hint">Tous vos vins sont encore dans les temps.</div></div></div>';
  }
  const stats = [["🧴", bottles, "bouteilles en cave", ""],["✅", ready, "prêts à boire", "#1e7a3c"],["⏳", waiting, "en garde (à attendre)", "#b08d45"],["⭐", state.tastings.length, "dégustations notées", "#5a46b4"],["💶", Math.round(value)+" €", "valeur estimée", ""]];
  $("#statsGrid").innerHTML = stats.map(s=>'<div class="stat-card"><div class="ico">'+s[0]+'</div><div class="val" '+(s[3]?'style="color:'+s[3]+'"':"")+'>'+s[1]+'</div><div class="lbl">'+s[2]+'</div></div>').join("");
  renderPlanLegendHomeMini();
  const last = [...state.tastings].reverse().slice(0,4);
  $("#homeTastings").innerHTML = last.length ? last.map(t=>'<div class="tasting-item"><div class="tasting-score" title="Note globale sur 20">'+fmtScore(overall(t))+'<small>/20</small></div>'+(t.photo?'<img class="tasting-mini" src="'+photoUrl(t.photo)+'" alt="Photo de '+esc(t.wine_name)+'" loading="lazy">':"")+'<div class="tasting-meta"><b>'+esc(t.wine_name)+'</b> — le '+esc(t.date)+'<br><span class="muted">👁️ Œil '+fmtScore(t.visual)+'/3 • 👃 Nez '+fmtScore(t.nose)+'/7 • 👅 Bouche '+fmtScore(t.palate)+'/10</span>'+(t.comment?'<br><i>'+esc(t.comment)+'</i>':"")+'</div></div>').join("") : '<p class="hint">Aucune dégustation pour le moment. Touchez « Nouvelle dégustation » dans l’onglet Déguster pour noter œil, nez et bouche sur 20.</p>';
}
function bottleHTML(w){ return bottleSVG(w, 110); }
function renderStock(){
  const q = ($("#searchInput").value || "").toLowerCase();
  const cf = $("#colorFilter").value;
  const urgentFirst = $("#sortUrgent").checked;
  let list = state.wines.filter(w => (cf === "Tous" || w.color === cf) && (!q || [w.name,w.region,w.producer,w.grape].join(" ").toLowerCase().includes(q)));
  if (urgentFirst) list.sort((a,b)=> ((isUrgent(b)?1:0)-(isUrgent(a)?1:0)) || (a.drink_until-b.drink_until));
  else list.sort((a,b)=> a.name.localeCompare(b.name));
  $("#stockCount").textContent = list.length + " vin(s)";
  if (!list.length){
    $("#stockList").innerHTML = '<div class="card" style="text-align:center;padding:34px 18px"><div style="font-size:40px">🍷</div><h3>Votre cave est vide ici</h3><p class="hint">Aucun vin ne correspond. Essayez un autre filtre ou ajoutez un vin.</p><button class="btn btn-primary" data-goto="add">＋ Ajouter un vin</button></div>';
    bindGoto(); return;
  }
  $("#stockList").innerHTML = list.map(w=>{
    const st = wineStatus(w);
    return '<article class="wine-card '+(st.urgent?"urgent":"")+'">'+bottleHTML(w)+'<div class="wine-main">'
      +'<div class="wine-title"><h3>'+esc(w.name)+' '+w.vintage+'</h3><span class="badge '+colorClass(w.color)+'">'+esc(w.color)+'</span>'+(st.urgent?'<span class="badge red">⚠ À boire vite</span>':"")+'</div>'
      +'<div class="wine-sub">'+esc(w.producer)+' • '+esc(w.region)+' • '+esc(w.grape)+'</div>'
      +'<div class="wine-status '+st.cls+'">'+st.text+'</div>'
      +'<div class="wine-meta">Fenêtre idéale : '+w.apogee_start+' → '+w.drink_until+' • 📍 '+esc(w.location||"—")+(w.notes?' • <i>'+esc(w.notes)+'</i>':"")+'</div>'
      +'<div class="stock-row"><b>Stock :</b><button class="qty-btn" data-delta="-1" data-id="'+w.id+'">−</button><span class="qty-val">'+w.quantity+' bouteille(s)</span><button class="qty-btn plus" data-delta="1" data-id="'+w.id+'">＋</button><span class="muted">'+w.price.toFixed(0)+' € × '+w.quantity+' = <b>'+(w.price*w.quantity).toFixed(0)+' €</b></span><button class="btn btn-ghost btn-sm" data-drink="'+w.id+'">🍷 J’ai bu une bouteille</button></div>'
      +'<div class="wine-actions"><button class="btn btn-primary" data-taste="'+w.id+'">👃 Déguster / noter</button><button class="btn btn-ghost" data-edit="'+w.id+'">✏️ Modifier</button><button class="btn btn-ghost" data-goto="plan">🗺️ Dans le plan</button><button class="btn btn-danger" data-del="'+w.id+'">🗑️ Supprimer</button></div>'
      +'</div></article>';
  }).join("");
  bindStockActions();
}
function bindGoto(){ $$("[data-goto]").forEach(b=> b.onclick = ()=> setTab(b.dataset.goto)); }
function bindStockActions(){
  bindGoto();
  // boutons générés dynamiquement (accueil alertes inclus)
  $$("[data-taste]").forEach(b=> b.onclick = ()=>{ openTastingForWine(Number(b.dataset.taste)); setTab("tasting"); });
  $$("[data-delta]").forEach(b=> b.onclick = async ()=>{ try{ await post("/api/wines/delta", {id: Number(b.dataset.id), delta: Number(b.dataset.delta)}); await loadState(); }catch(e){ toast(e.message, true); } });
  $$("[data-drink]").forEach(b=> b.onclick = async ()=>{ try{ await post("/api/wines/delta", {id: Number(b.dataset.drink), delta: -1}); await loadState(); toast("Bouteille dégustée, stock mis à jour 🍷"); }catch(e){ toast(e.message, true); } });
  $$("[data-edit]").forEach(b=> b.onclick = ()=>{ const w = state.wines.find(x=> String(x.id)===b.dataset.edit); if (w) fillForm(w); });
  $$("[data-del]").forEach(b=> b.onclick = async ()=>{ if (!confirm("Supprimer ce vin de la cave ?")) return; try{ await post("/api/wines/delete", {id: Number(b.dataset.del)}); await loadState(); toast("Vin supprimé"); }catch(e){ toast(e.message, true); } });
}
// ---- Fiche de dégustation en cours : choix du vin (nouveau ou en stock) ----
function activeTastingWine(){
  return state.wines.find(w => w.id === activeTastingWineId) || null;
}
function renderTastingSheet(){
  const sheet = $("#tastingSheet"); if (!sheet) return;
  const w = activeTastingWine();
  if (!w){ activeTastingWineId = null; sheet.hidden = true; return; }
  sheet.hidden = false;
  const dot = $("#tCurDot");
  if (dot){ dot.textContent = (w.name || "?").trim().charAt(0).toUpperCase(); dot.className = "tc-wine-dot " + colorClass(w.color); }
  const nm = $("#tCurName"); if (nm) nm.textContent = w.name + (w.vintage ? " " + w.vintage : "");
  const meta = $("#tCurMeta");
  if (meta) meta.textContent = [w.color, w.region, w.producer].filter(Boolean).join(" · ");
  syncProfileVisibility();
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
}
// --- Fenêtre « Nouvelle dégustation » : nouveau vin (par défaut) ou vin en stock ---
function openTastePicker(tab){
  const pk = $("#tastePicker"); if (!pk) return;
  tastingPickerTab = tab || "new";
  const qs = $("#tpStockSearch"); if (qs) qs.value = "";
  pk.hidden = false; document.body.classList.add("no-scroll");
  renderTastePicker();
  if (tastingPickerTab === "new"){ const n = $("#qwName"); if (n) setTimeout(()=>{ try{ n.focus(); }catch(e){} }, 40); }
  else { const s = $("#tpStockSearch"); if (s) setTimeout(()=>{ try{ s.focus(); }catch(e){} }, 40); }
}
function closeTastePicker(){
  const pk = $("#tastePicker"); if (pk) pk.hidden = true;
  const lb = $("#photoLightbox");
  if (!lb || lb.hidden) document.body.classList.remove("no-scroll");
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

// ---- Profil du vin : schéma gradué (rail horizontal pour blancs/rosés/pétillants, étoile en Y pour les rouges) ----
function isRedWine(w){ return !!(w && w.color === "Rouge"); }
function profileMode(){ return isRedWine(activeTastingWine()) ? "y" : "line"; }
const PROFILE_SVG_NS = "http://www.w3.org/2000/svg";
// Vue « line » : axe horizontal gradué, 0 = Onctuosité (à gauche), 10 = Fraîcheur (à droite)
const PROFILE_LINE = { w: 360, h: 143, x0: 24, x1: 336, y: 60 };
// Vue « y » : trois branches graduées partant du centre — Fraîcheur (haut), Onctuosité (bas gauche), Tanins (bas droite)
const PROFILE_Y = (() => {
  const cx = 180, cy = 146, L = 84;
  const dirs = { fraicheur: { x: 0, y: -1 }, onctuosite: { x: -0.866, y: 0.5 }, tanins: { x: 0.866, y: 0.5 } };
  const out = { cx, cy, L, branches: {} };
  for (const k in dirs){
    const d = dirs[k];
    const ex = cx + d.x * L, ey = cy + d.y * L;
    out.branches[k] = {
      dx: d.x, dy: d.y, ex, ey, nx: -d.y, ny: d.x,
      label: k === "fraicheur" ? { x: ex, y: ey - 26, anchor: "middle" } : k === "onctuosite" ? { x: ex - 6, y: ey + 36, anchor: "middle" } : { x: ex + 6, y: ey + 36, anchor: "middle" },
      cls: k === "fraicheur" ? "f" : k === "onctuosite" ? "o" : "t",
      text: k === "fraicheur" ? "Fraîcheur" : k === "onctuosite" ? "Onctuosité" : "Tanins",
    };
  }
  return out;
})();
const PROFILE_META = {
  onctuosite: { letter: "O", name: "Onctuosité" },
  fraicheur: { letter: "F", name: "Fraîcheur" },
  tanins: { letter: "T", name: "Tanins" },
};
function svgEl(tag, attrs){
  const el = document.createElementNS(PROFILE_SVG_NS, tag);
  if (attrs) for (const k in attrs) el.setAttribute(k, attrs[k]);
  return el;
}
// Vue « line » : le centre de l'axe = 0 ; la poignée Onctuosité s'écarte vers la gauche, la Fraîcheur vers la droite (10 = extrémité)
function profileLinePoint(branch, v){
  const g = PROFILE_LINE, half = (g.x1 - g.x0) / 2, cx = (g.x0 + g.x1) / 2;
  const dir = branch === "onctuosite" ? -1 : 1;
  return { x: cx + dir * half * (v / 10), y: g.y };
}
function profileYPoint(branch, v){
  const g = PROFILE_Y, b = g.branches[branch];
  const d = g.L * (v / 10);
  return { x: g.cx + b.dx * d, y: g.cy + b.dy * d };
}
function buildProfileWidget(mode){
  const widget = $("#branchWidget"); if (!widget) return;
  widget.dataset.mode = mode;
  widget.innerHTML = "";
  if (mode === "y"){
    const g = PROFILE_Y;
    const svg = svgEl("svg", { class: "profile-svg profile-y", viewBox: "0 0 360 240", role: "group", "aria-label": "Profil du vin : branches graduées Onctuosité, Fraîcheur et Tanins, de 0 à 10" });
    ["onctuosite", "fraicheur", "tanins"].forEach(k => {
      const b = g.branches[k];
      const grp = svgEl("g", { class: "pb-branch " + b.cls });
      grp.appendChild(svgEl("line", { class: "pb-axis", x1: g.cx, y1: g.cy, x2: b.ex, y2: b.ey }));
      for (let i = 1; i <= 20; i++){
        const v = i / 2, major = i % 2 === 0, half = major ? 8 : 4.5;
        const p = profileYPoint(k, v);
        grp.appendChild(svgEl("line", { class: "pb-tick" + (major ? " major" : ""), x1: p.x - b.nx * half, y1: p.y - b.ny * half, x2: p.x + b.nx * half, y2: p.y + b.ny * half }));
      }
      svg.appendChild(grp);
      const lab = svgEl("text", { class: "pb-label " + b.cls, x: b.label.x, y: b.label.y, "text-anchor": b.label.anchor });
      lab.textContent = b.text;
      svg.appendChild(lab);
    });
    svg.appendChild(svgEl("circle", { class: "pb-hub", cx: g.cx, cy: g.cy, r: 5.5 }));
    ["fraicheur", "onctuosite", "tanins"].forEach(k => {
      const m = PROFILE_META[k];
      const h = svgEl("g", { class: "pb-handle " + k.charAt(0), "data-branch": k, role: "slider", tabindex: "0", "aria-label": m.name, "aria-valuemin": "0", "aria-valuemax": "10", "aria-valuenow": "5" });
      h.appendChild(svgEl("circle", { class: "pb-knob", r: 14 }));
      const t = svgEl("text", { class: "pb-letter", x: 0, y: 0, "text-anchor": "middle", dy: "0.36em" });
      t.textContent = m.letter;
      h.appendChild(t);
      svg.appendChild(h);
    });
    widget.appendChild(svg);
  } else {
    const g = PROFILE_LINE;
    const svg = svgEl("svg", { class: "profile-svg profile-line", viewBox: "0 0 360 143", role: "group", "aria-label": "Profil du vin : axe gradué de l’onctuosité (à gauche) à la fraîcheur (à droite)" });
    const ticks = svgEl("g", { class: "pb-ticks" });
    for (let i = 0; i <= 20; i++){
      const major = i % 2 === 0, half = major ? (i % 10 === 0 ? 15 : 11) : 6;
      const x = g.x0 + (g.x1 - g.x0) * (i / 20);
      ticks.appendChild(svgEl("line", { class: "pb-tick" + (major ? " major" : "") + (i % 10 === 0 ? " end" : ""), x1: x, y1: g.y - half, x2: x, y2: g.y + half }));
    }
    svg.appendChild(ticks);
    svg.appendChild(svgEl("line", { class: "pb-axis", x1: g.x0 - 8, y1: g.y, x2: g.x1 + 8, y2: g.y }));
    const labO = svgEl("text", { class: "pb-label o", x: 8, y: 131, "text-anchor": "start" }); labO.textContent = "Onctuosité";
    const labF = svgEl("text", { class: "pb-label f", x: 352, y: 131, "text-anchor": "end" }); labF.textContent = "Fraîcheur";
    svg.appendChild(labO); svg.appendChild(labF);
    // poignées : O (dorée) sous l'axe, F (turquoise) au-dessus
    const mk = (branch) => {
      const m = PROFILE_META[branch];
      const side = branch === "onctuosite" ? 1 : -1;
      const h = svgEl("g", { class: "pb-handle " + branch.charAt(0), "data-branch": branch, role: "slider", tabindex: "0", "aria-label": m.name, "aria-valuemin": "0", "aria-valuemax": "10", "aria-valuenow": "5" });
      h.appendChild(svgEl("line", { class: "pb-stem", x1: 0, y1: side * 8, x2: 0, y2: side * 22 }));
      h.appendChild(svgEl("circle", { class: "pb-knob", cx: 0, cy: side * 31, r: 14 }));
      const t = svgEl("text", { class: "pb-letter", x: 0, y: side * 31, "text-anchor": "middle", dy: "0.36em" });
      t.textContent = m.letter;
      h.appendChild(t);
      return h;
    };
    svg.appendChild(mk("onctuosite"));
    svg.appendChild(mk("fraicheur"));
    widget.appendChild(svg);
  }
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
    h.setAttribute("aria-valuetext", v.toFixed(1) + " sur 10");
  });
  const ro = $("#readOnctuosite"), rf = $("#readFraicheur"), rt = $("#readTanins");
  if (ro) ro.textContent = tastingProfile.onctuosite.toFixed(1);
  if (rf) rf.textContent = tastingProfile.fraicheur.toFixed(1);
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
  if (kind) kind.textContent = red ? "Rouge · 3 branches" : "Blanc, rosé, pétillant · 2 branches";
  const hint = $("#profileHint");
  if (hint) hint.textContent = red
    ? "Étoile à trois branches graduées : Fraîcheur (vers le haut), Onctuosité (à gauche) et Tanins (à droite). Glissez une poignée, ou touchez une branche pour y amener la poignée."
    : "Axe gradué de l’Onctuosité (à gauche) à la Fraîcheur (à droite). Glissez la poignée dorée sous l’axe ou la turquoise au-dessus, ou touchez directement l’axe.";
  renderProfile();
}
function setBranchValue(branch, value){
  if (!(branch in tastingProfile)) return;
  const v = Math.round(Math.min(10, Math.max(0, value)) * 2) / 2;
  if (tastingProfile[branch] === v){ return; }
  tastingProfile[branch] = v;
  positionProfileWidget();
}
// Valeur (0..10) correspondant à un point de l'espace écran, selon la branche
function profileValueFromPoint(branch, clientX, clientY){
  const svg = $("#branchWidget .profile-svg"); if (!svg) return 5;
  const r = svg.getBoundingClientRect();
  const mode = svg.classList.contains("profile-y") ? "y" : "line";
  const vbW = mode === "y" ? 360 : PROFILE_LINE.w, vbH = mode === "y" ? 240 : PROFILE_LINE.h;
  const sx = (clientX - r.left) / r.width * vbW, sy = (clientY - r.top) / r.height * vbH;
  if (mode === "line"){
    const g = PROFILE_LINE, half = (g.x1 - g.x0) / 2, cx = (g.x0 + g.x1) / 2;
    const d = branch === "onctuosite" ? (cx - sx) / half : (sx - cx) / half;
    return Math.min(10, Math.max(0, d * 10));
  }
  const g = PROFILE_Y, b = g.branches[branch];
  const px = sx - g.cx, py = sy - g.cy;
  const d = (px * b.dx + py * b.dy) / g.L * 10;
  return Math.min(10, Math.max(0, d));
}
// Branche la plus proche d'un point (vue « y »), pour le toucher sur une branche ou au centre
function profileNearestYBranch(clientX, clientY){
  const svg = $("#branchWidget .profile-svg"); if (!svg) return "fraicheur";
  const r = svg.getBoundingClientRect();
  const sx = (clientX - r.left) / r.width * 360, sy = (clientY - r.top) / r.height * 240;
  const g = PROFILE_Y; let best = null, bestD = Infinity;
  for (const k in g.branches){
    const b = g.branches[k];
    const t = Math.min(1, Math.max(0, ((sx - g.cx) * b.dx + (sy - g.cy) * b.dy) / g.L));
    const qx = g.cx + b.dx * g.L * t, qy = g.cy + b.dy * g.L * t;
    const dist = Math.hypot(sx - qx, sy - qy);
    if (dist < bestD){ bestD = dist; best = k; }
  }
  return best || "fraicheur";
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
    else {
      // Rail gradué : la poignée la plus proche (en valeur) de l'endroit touché suit le doigt
      const vO = profileValueFromPoint("onctuosite", e.clientX, e.clientY);
      const vF = profileValueFromPoint("fraicheur", e.clientX, e.clientY);
      branch = Math.abs(tastingProfile.onctuosite - vO) <= Math.abs(tastingProfile.fraicheur - vF) ? "onctuosite" : "fraicheur";
    }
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
  const onKey = (e) => {
    const h = e.target && e.target.closest ? e.target.closest(".pb-handle") : null; if (!h) return;
    const b = h.dataset.branch; if (!(b in tastingProfile)) return;
    const cur = tastingProfile[b]; let v = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") v = cur - 0.5;
    else if (e.key === "ArrowRight" || e.key === "ArrowUp") v = cur + 0.5;
    else if (e.key === "PageDown") v = cur - 1;
    else if (e.key === "PageUp") v = cur + 1;
    else if (e.key === "Home") v = 0;
    else if (e.key === "End") v = 10;
    if (v === null) return;
    e.preventDefault();
    profileFocusBranch = b;
    setBranchValue(b, v);
    if (tastingProfile[b] === v && profileFocusBranch){
      // le rendu n'a pas eu lieu (valeur inchangée) : on garde simplement le focus
      profileFocusBranch = null;
    } else if (profileFocusBranch){
      const again = widget.querySelector('.pb-handle[data-branch="' + b + '"]');
      profileFocusBranch = null;
      if (again){ try { again.focus({ preventScroll: true }); } catch(err){ try { again.focus(); } catch(e2){} } }
    }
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
function photoUrl(name){ return name ? "/photos/" + encodeURIComponent(name) : ""; }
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
  lb.hidden = false; document.body.classList.add("no-scroll");
}
function closeLightbox(){
  const lb = $("#photoLightbox"), img = $("#photoLightboxImg");
  if (!lb) return;
  lb.hidden = true; if (img) img.removeAttribute("src");
  const pk = $("#tastePicker"); if (!pk || pk.hidden) document.body.classList.remove("no-scroll");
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
    const target = activeTastingWineId ? groups.find(g=> g.wine_id === activeTastingWineId) : null;
    openTastingGroups.add((target || groups[0]).key);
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
function syncPlanWineOptions(){
  const sel = $("#planWine"); if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = state.wines.map(w=>'<option value="'+w.id+'">'+esc(w.name)+' '+w.vintage+'</option>').join("") || '<option value="">Aucun vin</option>';
  if (state.wines.some(w=>String(w.id)===cur)) sel.value = cur;
}
let selectedShelfId = null;
let selectedWallId = null;
let activeWall = "north"; // onglet de la vue de face : north/east/south/west, id de mur perso, ou "islands"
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
    el.className = "shelf-el " + (vert ? "vertical" : "horizontal") + (sh.id === selectedShelfId ? " selected" : "") + (sh.wall_id ? "" : " island");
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
    tag.textContent = "⠿ " + sh.label + " · " + sh.tiers + " ét. × " + sh.slots + (vert ? " · " + filled + "/" + shelfCapacity(sh) : "");
    el.appendChild(tag);
    const rh = document.createElement("span"); rh.className = "resize-handle " + (vert ? "vertical" : "horizontal"); rh.title = vert ? "Glisser pour changer la longueur" : "Glisser pour changer la longueur"; el.appendChild(rh);
    el.addEventListener("pointerdown", (ev)=>{
      if (ev.target.classList.contains("resize-handle")) return;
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
    b.onclick = ()=>{ activeWall = w.id; selectedWallId = w.builtin ? null : w.id; selectedShelfId = null; renderPlan(); };
    tabsEl.appendChild(b);
  });
  const isl = document.createElement("button"); isl.type = "button";
  isl.className = "wall-tab" + (activeWall === "islands" ? " active" : "");
  isl.textContent = "🏝️ Îlots"; isl.dataset.wall = "islands"; isl.title = "Étagères non adossées à un mur";
  isl.onclick = ()=>{ activeWall = "islands"; selectedWallId = null; selectedShelfId = null; renderPlan(); };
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
  const f = document.createElement("div");
  f.className = "furniture" + (active ? " selected" : "") + (island ? " island-furniture" : "");
  f.dataset.shelfId = sh.id;
  f.title = sh.label + " — " + sh.tiers + " étage(s) × " + sh.slots + " place(s)";
  const head = document.createElement("button"); head.type = "button"; head.className = "furn-head";
  head.innerHTML = '<span class="furn-name">' + esc(sh.label) + '</span><span class="furn-cap">' + sh.tiers + " ét. × " + sh.slots + '</span>';
  head.onclick = (ev)=>{ ev.stopPropagation(); selectedShelfId = sh.id; renderPlan(); };
  f.appendChild(head);
  const body = document.createElement("div"); body.className = "furn-body"; body.style.gridTemplateColumns = "repeat(" + sh.slots + ", minmax(0,1fr))";
  for (let t = 0; t < sh.tiers; t++){
    for (let c = 0; c < sh.slots; c++){
      const w = slotWine(sh, t, c);
      const cell = document.createElement("button"); cell.type = "button";
      cell.className = "furn-slot" + (w ? " filled" : "");
      cell.dataset.shelfId = sh.id; cell.dataset.tier = String(t); cell.dataset.col = String(c);
      cell.title = w ? (w.name + " " + w.vintage + " — cliquer pour retirer") : ("Placer le vin sélectionné : " + shelfLocationLabel(sh, t * sh.slots + c));
      if (w){
        cell.innerHTML = bottleSVG(w, 58) + '<span class="furn-vint">' + String(w.vintage).slice(2) + '</span>';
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
    btn.onclick = async (ev)=>{
      ev.stopPropagation();
      const sh = state.plan.shelves.find(x=>x.id===btn.dataset.shelfId); if (!sh) return;
      const idx = Number(btn.dataset.tier) * sh.slots + Number(btn.dataset.col);
      const selEl = $("#planWine");
      const sel = selEl ? Number(selEl.value || 0) : 0;
      if (sh.slot_wine_ids[idx]){
        sh.slot_wine_ids[idx] = null;
      } else {
        if (!sel){ toast("Choisissez d’abord un vin à placer dans la liste « Vin à placer »", true); return; }
        state.plan.shelves.forEach(s2=>{ s2.slot_wine_ids = s2.slot_wine_ids.map(v => v === sel ? null : v); });
        sh.slot_wine_ids[idx] = sel;
      }
      selectedShelfId = sh.id;
      await persistPlan("Emplacement mis à jour 📍");
    };
  });
}

// ============ ÉTAT GÉNÉRAL DU PLAN ============
function renderPlan(){
  ensurePlan();
  const nameEl = $("#planName"); if (nameEl && document.activeElement !== nameEl) nameEl.value = state.plan.name || "";
  renderTopView();
  renderFrontView();
  renderShelfEditor();
  renderPlanLegendHomeMini();
  const sum = $("#planSummary");
  if (sum) sum.textContent = (state.plan.shelves||[]).length + " étagère(s) • " + (state.plan.walls||[]).length + " mur(s) ajouté(s) • " + allPlacedWineIds().size + " vin(s) rangé(s)";
}
async function persistPlan(msg){
  try{
    state.plan.rows = 0; state.plan.cols = 0;
    await post("/api/plan/update", {plan: clonePlan(state.plan)});
    planDirty = false;
    await loadState();
    if (msg) toast(msg);
  }catch(e){ toast(e.message, true); }
}
function renderPlanLegendHomeMini(){
  const leg = $("#planLegend");
  if (leg){
    const placed = allPlacedWineIds();
    leg.innerHTML = state.wines.map(w=>{
      let loc = null;
      (state.plan.shelves||[]).forEach(sh=> (sh.slot_wine_ids||[]).forEach((id,i)=>{ if(id===w.id) loc = shelfLocationLabel(sh, i); }));
      return '<div class="legend-row"><span>🍷 ' + esc(w.name) + ' ' + w.vintage + '</span><b>' + (loc ? "📍 " + esc(loc) : '<span class="muted">non rangé</span>') + '</b></div>';
    }).join("") || '<p class="hint">Aucun vin pour le moment.</p>';
  }
  const home = $("#homePlan");
  if (home && state.plan){
    home.className = "mini-cave";
    home.style.cssText = "position:relative;aspect-ratio:1/1;background:linear-gradient(180deg,#fbf6ea,#f3ead6);border:2px solid #8a7a5e;border-radius:14px;overflow:hidden;cursor:pointer;width:100%;max-width:420px";
    home.innerHTML = "";
    ["north","east","south","west"].forEach(id=>{ const w = document.createElement("div"); w.style.cssText = "position:absolute;background:#8a7a5e;"; if(id==="north") w.style.cssText+="left:0;right:0;top:0;height:6px;"; if(id==="south") w.style.cssText+="left:0;right:0;bottom:0;height:6px;"; if(id==="west") w.style.cssText+="left:0;top:0;bottom:0;width:6px;"; if(id==="east") w.style.cssText+="right:0;top:0;bottom:0;width:6px;"; home.appendChild(w); });
    (state.plan.shelves||[]).forEach(sh=>{
      const vert = shelfAxis(sh) === "vertical";
      const bar = document.createElement("div");
      bar.title = sh.label + " — " + sh.tiers + " étage(s) × " + sh.slots + " place(s)";
      bar.style.cssText = "position:absolute;border-radius:4px;background:#6b4423;box-shadow:0 1px 3px rgba(0,0,0,.25);";
      bar.style.left = sh.x + "%"; bar.style.top = sh.y + "%";
      if (vert){ bar.style.width = "8px"; bar.style.height = sh.length + "%"; }
      else { bar.style.width = sh.length + "%"; bar.style.height = "8px"; }
      home.appendChild(bar);
      (sh.slot_wine_ids||[]).forEach((wid,i)=>{
        if(!wid) return;
        const w = state.wines.find(x=>x.id===wid); if(!w) return;
        const dot = document.createElement("div"); dot.title = w.name + " " + w.vintage;
        dot.style.cssText = "position:absolute;width:10px;height:10px;border-radius:50%;border:1.5px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.3);";
        dot.style.background = colorHex(w.color);
        const per = sh.slots > 1 ? ((i % sh.slots) / (sh.slots - 1)) : 0.5;
        if (vert){ dot.style.left = "clamp(6px, calc(" + sh.x + "% + 12px), calc(100% - 16px))"; dot.style.top = "clamp(6px, calc(" + sh.y + "% + " + (per*sh.length) + "% - 5px), calc(100% - 16px))"; }
        else { dot.style.left = "clamp(6px, calc(" + sh.x + "% + " + (per*sh.length) + "% - 5px), calc(100% - 16px))"; dot.style.top = "clamp(6px, calc(" + sh.y + "% - 14px), calc(100% - 16px))"; }
        home.appendChild(dot);
      });
    });
    if (!(state.plan.shelves||[]).length) home.innerHTML = '<p class="hint" style="padding:16px;text-align:center">Cave vide — ouvrez le plan pour dessiner vos étagères.</p>';
    home.onclick = ()=> setTab("plan");
  }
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
  box.innerHTML = '<div class="shelf-editor-card"><h4>⚙️ ' + esc(sh.label) + '</h4>'
    + '<label class="field"><span>Nom</span><input type="text" id="shLabel" value="' + esc(sh.label).replace(/"/g,"&quot;") + '"></label>'
    + '<label class="field"><span>Adossée au mur</span><select id="shWall">' + wallOptions + '</select></label>'
    + '<div class="tiers-row"><div><b>Étages</b><span class="hint">1 à 8 niveaux</span></div><div class="stepper"><button type="button" class="step-btn" id="shTiersMinus" aria-label="Un étage de moins">−</button><input type="number" id="shTiers" min="1" max="8" value="' + sh.tiers + '"><button type="button" class="step-btn" id="shTiersPlus" aria-label="Un étage de plus">＋</button></div></div>'
    + '<div class="tiers-row"><div><b>Places par étage</b><span class="hint">1 à 12 emplacements</span></div><div class="stepper"><button type="button" class="step-btn" id="shSlotsMinus" aria-label="Une place de moins">−</button><input type="number" id="shSlots" min="1" max="12" value="' + sh.slots + '"><button type="button" class="step-btn" id="shSlotsPlus" aria-label="Une place de plus">＋</button></div></div>'
    + '<div class="capacity-line">📦 <b>' + shelfCapacity(sh) + ' place(s)</b> au total · ' + shelfFilledCount(sh) + ' bouteille(s) rangée(s)</div>'
    + '<div class="mini-row"><label for="shLen">Longueur le long du mur :</label><input type="number" id="shLen" min="12" max="96" value="' + Math.round(sh.length) + '"><span>%</span></div>'
    + '<div class="mini-row"><button type="button" class="btn btn-sm btn-ghost" id="shDup">⧉ Dupliquer</button><button type="button" class="btn btn-sm btn-danger" id="shDel">🗑️ Supprimer</button></div>'
    + '</div>';
  const on = async (fn, msg)=>{ fn(); await persistPlan(msg); };
  const lbl = $("#shLabel"); if (lbl) lbl.addEventListener("change", ()=> on(()=>{ sh.label = lbl.value.trim() || sh.label; }, "Nom mis à jour ✓"));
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
    await persistPlan("Plan vidé — à vous de dessiner ! 🗺️");
  };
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
function resetForm(){
  editingId = null;
  const f = $("#wineForm"); if (f) f.reset();
  const fid = $("#fId"); if (fid) fid.value = "";
  if ($("#fVintage")) $("#fVintage").value = state.year - 5;
  if ($("#fQty")) $("#fQty").value = 1;
  if ($("#fPrice")) $("#fPrice").value = 25;
  if ($("#fPreset")) $("#fPreset").value = "leger";
  if ($("#formTitle")) $("#formTitle").textContent = "🍷 Nouveau vin";
  applyPreset();
}
function fillForm(w){
  editingId = w.id;
  $("#fId").value = w.id;
  $("#fName").value = w.name; $("#fProducer").value = w.producer;
  $("#fVintage").value = w.vintage; $("#fColor").value = w.color;
  $("#fRegion").value = w.region; $("#fGrape").value = w.grape;
  $("#fQty").value = w.quantity; $("#fPrice").value = w.price;
  $("#fApogee").value = w.apogee_start; $("#fUntil").value = w.drink_until;
  if ($("#fShape")) $("#fShape").value = w.bottle_shape || "auto";
  $("#fLocation").value = w.location; $("#fNotes").value = w.notes;
  $("#fPreset").value = "custom";
  $("#formTitle").textContent = "✏️ Modifier le vin";
  updateStatusPreview();
  setTab("add");
}
document.addEventListener("DOMContentLoaded", ()=>{
  bindGoto();
  $$(".nav-btn").forEach(b=> b.onclick = ()=> setTab(b.dataset.tab));
  const mb = $("#menuBtn"); if (mb) mb.onclick = ()=> $("#sidebar").classList.toggle("open");
  const si = $("#searchInput"); if (si) si.addEventListener("input", renderStock);
  const cf = $("#colorFilter"); if (cf) cf.addEventListener("change", renderStock);
  const su = $("#sortUrgent"); if (su) su.addEventListener("change", renderStock);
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
      const isWhiteLike = color === "Blanc" || color === "Rosé";
      const payload = {
        name, color,
        vintage: Number($("#qwVintage").value || year),
        producer: ($("#qwProducer").value || "").trim(),
        region: ($("#qwRegion").value || "").trim(),
        quantity: Math.max(0, Number($("#qwQty").value || 0)),
        price: 0,
        apogee_start: year + (isWhiteLike ? 1 : 2),
        drink_until: year + (isWhiteLike ? 4 : 8),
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
      if (!lb.hidden) closeLightbox();
      const pk = $("#tastePicker"); if (pk && !pk.hidden) closeTastePicker();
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
      toast("Dégustation enregistrée" + photoNote + " 👃");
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
    const payload = {
      id: editingId || undefined,
      name: $("#fName").value.trim(), producer: $("#fProducer").value.trim(),
      vintage: Number($("#fVintage").value||state.year), color: $("#fColor").value,
      region: $("#fRegion").value.trim(), grape: $("#fGrape").value.trim(),
      quantity: Number($("#fQty").value||0), price: Number($("#fPrice").value||0),
      apogee_start: Number($("#fApogee").value||state.year), drink_until: Number($("#fUntil").value||state.year),
      bottle_shape: $("#fShape") ? $("#fShape").value : "auto",
      location: $("#fLocation").value.trim(), notes: $("#fNotes").value.trim(),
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
  resetForm();
  bindPlanButtons();
  const initialTab = (location.hash || "").replace("#", "");
  if (["home","stock","tasting","plan","add"].includes(initialTab)) setTab(initialTab);
  loadState();
});