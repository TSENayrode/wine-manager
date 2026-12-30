// Wine Manager — frontend (HTML/CSS pur, backend Rust tiny_http)
let state = { wines: [], tastings: [], plan: null, year: 2026, today: "" };
let currentTab = "home";
let editingId = null;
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
// ---- Formes de bouteilles par région (silhouettes SVG) ----
function shapeForWine(w){
  const manual = (w.bottle_shape || "").toLowerCase().trim();
  const shapes = ["alsace","bordelaise","bourgogne","champagne","provence","flute"];
  if (shapes.includes(manual)) return manual;
  const r = ((w.region||"") + " " + (w.name||"")).toLowerCase();
  if (/(alsace|riesling|gewurz|pinot gris|muscat)/.test(r)) return "alsace";
  if (/champagne|crémant|cremant|pétillant|petillant/.test(r) || w.color === "Pétillant") return "champagne";
  if (/(bourgogne|côte de nuits|cote de nuits|beaujolais|pinot noir|mersault|volnay|pommard|gevrey|chablis)/.test(r)) return "bourgogne";
  if (/(provence|rosé de|bandol|côtes de provence)/.test(r) || w.color === "Rosé") return "provence";
  if (/(italie|piémont|piemont|toscane|venetie|venise|chianti|barolo|sicile|puglia)/.test(r)) return "flute";
  return "bordelaise";
}
function bottleSVG(w, hPx){
  const shape = shapeForWine(w);
  const h = hPx || 96;
  const glass = {Rouge:"#571226",Blanc:"#c9a24d","Rosé":"#dd7f8a","Pétillant":"#d9b45f"}[w.color] || "#571226";
  const capsule = "#c8a55c";
  // viewBox 0 0 40 120 ; silhouettes simplifiées mais caractéristiques
  const paths = {
    bordelaise: { body:"M14 6 h12 v26 c0 8 6 12 6 22 v56 a6 6 0 0 1 -6 6 H14 a6 6 0 0 1 -6 -6 V54 c0 -10 6 -14 6 -22 Z", neckW:12 },
    bourgogne:  { body:"M15 6 h10 v20 c0 14 11 20 11 34 v50 a6 6 0 0 1 -6 6 H10 a6 6 0 0 1 -6 -6 V60 c0 -14 11 -20 11 -34 Z", neckW:10 },
    alsace:     { body:"M16 4 h8 v52 c0 10 3 14 3 24 v30 a6 6 0 0 1 -6 6 h-2 a6 6 0 0 1 -6 -6 V80 c0 -10 3 -14 3 -24 Z", neckW:8 },
    champagne:  { body:"M13 8 h14 v20 c0 10 8 14 8 26 v56 a6 6 0 0 1 -6 6 H11 a6 6 0 0 1 -6 -6 V54 c0 -12 8 -16 8 -26 Z", neckW:14 },
    provence:   { body:"M15 6 h10 v24 c0 10 9 14 9 26 v54 a6 6 0 0 1 -6 6 H12 a6 6 0 0 1 -6 -6 V56 c0 -12 9 -16 9 -26 Z", neckW:10 },
    flute:      { body:"M16 4 h8 v44 c0 12 4 16 4 28 v34 a6 6 0 0 1 -6 6 h-4 a6 6 0 0 1 -6 -6 V76 c0 -12 4 -16 4 -28 Z", neckW:8 },
  };
  const p = paths[shape] || paths.bordelaise;
  const neckX = 20 - p.neckW/2;
  const isFlute = shape === "alsace" || shape === "flute";
  const labelY = isFlute ? 72 : 62, labelH = isFlute ? 26 : 34;
  const wpx = Math.round(h * 40/120);
  return '<svg class="bottle-svg" width="'+wpx+'" height="'+h+'" viewBox="0 0 40 120" role="img" aria-label="Bouteille '+(shape)+'">'
    + '<rect x="'+neckX+'" y="2" width="'+p.neckW+'" height="12" rx="3" fill="'+capsule+'"/>'
    + '<path d="'+p.body+'" fill="'+glass+'" stroke="rgba(0,0,0,.28)" stroke-width="1.2"/>'
    + '<rect class="lbl-rect" x="11" y="'+labelY+'" width="18" height="'+labelH+'" rx="2.5"/>'
    + '<circle cx="20" cy="'+(labelY+9)+'" r="3.2" fill="none" stroke="#571226" stroke-width="1.4"/>'
    + '<rect class="lbl-line" x="15" y="'+(labelY+16)+'" width="10" height="1.8"/>'
    + '<rect class="lbl-line" x="16.5" y="'+(labelY+21)+'" width="7" height="1.8"/>'
    + '<path d="M12 40 Q10 70 12 104" fill="none" stroke="#ffffff" stroke-opacity=".35" stroke-width="2.4" stroke-linecap="round"/>'
    + '</svg>';
}
function esc(s){ return String(s ?? "").replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
function overall(t){ return Math.min(10, Math.max(0, t.visual*0.20 + t.nose*0.35 + t.palate*0.45)); }
function stars(score){ const n = Math.round(score/2); return "★".repeat(Math.min(5,n)) + "☆".repeat(5-Math.min(5,n)); }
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
    tasting: ["Dégustation", "Notez visuel, nez et bouche — arômes et accord mets"],
    plan: ["Plan de cave", "Retrouvez chaque vin dans votre casier"],
    add: [editingId ? "Modifier un vin" : "Ajouter un vin", "Fiche complète + estimation de garde"],
  };
  const pair = titles[tab] || titles.home;
  $("#pageTitle").textContent = pair[0];
  $("#pageSub").textContent = pair[1];
  $("#sidebar").classList.remove("open");
  window.scrollTo({top:0, behavior:"smooth"});
}
function renderAll(){
  renderSidebarStats(); renderHome(); renderStock(); renderTastingHistory(); renderPlan(); syncTastingWineOptions(); syncPlanWineOptions(); updateOverall();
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
  $("#homeTastings").innerHTML = last.length ? last.map(t=>'<div class="tasting-item"><div class="tasting-score">'+overall(t).toFixed(1)+'</div><div class="tasting-meta"><b>'+esc(t.wine_name)+'</b> — le '+esc(t.date)+'<br><span class="muted">👁️ Visuel '+t.visual+' • 👃 Nez '+t.nose+' • 👅 Bouche '+t.palate+'</span>'+(t.comment?'<br><i>'+esc(t.comment)+'</i>':"")+'</div></div>').join("") : '<p class="hint">Aucune dégustation pour le moment. Ouvrez une bouteille, puis notez visuel, nez et bouche dans l’onglet Déguster.</p>';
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
  $$("[data-taste]").forEach(b=> b.onclick = ()=>{ const sel = $("#tastingWine"); if (sel) sel.value = b.dataset.taste; resetTasting(); setTab("tasting"); });
  $$("[data-delta]").forEach(b=> b.onclick = async ()=>{ try{ await post("/api/wines/delta", {id: Number(b.dataset.id), delta: Number(b.dataset.delta)}); await loadState(); }catch(e){ toast(e.message, true); } });
  $$("[data-drink]").forEach(b=> b.onclick = async ()=>{ try{ await post("/api/wines/delta", {id: Number(b.dataset.drink), delta: -1}); await loadState(); toast("Bouteille dégustée, stock mis à jour 🍷"); }catch(e){ toast(e.message, true); } });
  $$("[data-edit]").forEach(b=> b.onclick = ()=>{ const w = state.wines.find(x=> String(x.id)===b.dataset.edit); if (w) fillForm(w); });
  $$("[data-del]").forEach(b=> b.onclick = async ()=>{ if (!confirm("Supprimer ce vin de la cave ?")) return; try{ await post("/api/wines/delete", {id: Number(b.dataset.del)}); await loadState(); toast("Vin supprimé"); }catch(e){ toast(e.message, true); } });
}
function syncTastingWineOptions(){
  const sel = $("#tastingWine"); if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = state.wines.map(w=>'<option value="'+w.id+'">'+esc(w.name)+' '+w.vintage+' — '+esc(w.region)+'</option>').join("") || '<option value="">Aucun vin — ajoutez-en un d’abord</option>';
  if (state.wines.some(w=>String(w.id)===cur)) sel.value = cur;
}
function resetTasting(){
  ["tVisual","tNose","tPalate"].forEach(id=> $("#"+id).value = 7);
  ["tVisualNotes","tNoseNotes","tPalateNotes","tAromas","tComment","tPairing"].forEach(id=> $("#"+id).value = "");
  updateOverall();
}
function updateOverall(){
  const v = Number(($("#tVisual")||{}).value ?? 7), n = Number(($("#tNose")||{}).value ?? 7), p = Number(($("#tPalate")||{}).value ?? 7);
  const s1 = $("#scoreVisualLabel"), s2 = $("#scoreNoseLabel"), s3 = $("#scorePalateLabel");
  if (s1) s1.textContent = v.toFixed(1) + " / 10";
  if (s2) s2.textContent = n.toFixed(1) + " / 10";
  if (s3) s3.textContent = p.toFixed(1) + " / 10";
  const o = Math.min(10, Math.max(0, v*0.20 + n*0.35 + p*0.45));
  const os = $("#overallScore"), ost = $("#overallStars");
  if (os) os.textContent = o.toFixed(1);
  if (ost) ost.textContent = stars(o);
}
function renderTastingHistory(){
  const el = $("#tastingHistory"); if (!el) return;
  if (!state.tastings.length){ el.innerHTML = '<p class="hint">Aucune dégustation enregistrée pour le moment.</p>'; return; }
  const list = [...state.tastings].reverse();
  el.innerHTML = list.map(t=>'<div class="tasting-item"><div class="tasting-score">'+overall(t).toFixed(1)+'</div><div class="tasting-meta"><b>'+esc(t.wine_name)+'</b> — '+esc(t.date)+'<br><span class="muted">👁️ '+t.visual+' • 👃 '+t.nose+' • 👅 '+t.palate+'</span>'
    +(t.aromas && t.aromas.length?'<br>Arômes : '+t.aromas.map(esc).join(", "):"")
    +(t.visual_notes?'<br><span class="muted">Visuel : '+esc(t.visual_notes)+'</span>':"")
    +(t.nose_notes?'<br><span class="muted">Nez : '+esc(t.nose_notes)+'</span>':"")
    +(t.palate_notes?'<br><span class="muted">Bouche : '+esc(t.palate_notes)+'</span>':"")
    +(t.comment?'<br><i>'+esc(t.comment)+'</i>':"")
    +(t.pairing?'<br>🍽️ '+esc(t.pairing):"")
    +'</div><button class="btn btn-danger btn-sm" data-del-tasting="'+t.id+'">🗑️</button></div>').join("");
  $$("[data-del-tasting]").forEach(b=> b.onclick = async ()=>{ if (!confirm("Supprimer cette dégustation ?")) return; try{ await post("/api/tastings/delete", {id: Number(b.dataset.delTasting)}); await loadState(); toast("Dégustation supprimée"); }catch(e){ toast(e.message, true); } });
}
function syncPlanWineOptions(){
  const sel = $("#planWine"); if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = state.wines.map(w=>'<option value="'+w.id+'">'+esc(w.name)+' '+w.vintage+'</option>').join("") || '<option value="">Aucun vin</option>';
  if (state.wines.some(w=>String(w.id)===cur)) sel.value = cur;
}
let selectedShelfId = null;
let planDirty = false;
function clonePlan(p){ return JSON.parse(JSON.stringify(p)); }
function ensureShelves(){
  if (!state.plan) state.plan = { name: "Ma cave — plan libre", rows: 0, cols: 0, cells: [], shelves: [] };
  if (!Array.isArray(state.plan.shelves)) state.plan.shelves = [];
  state.plan.shelves.forEach(sh=>{
    if (!sh.orientation) sh.orientation = "horizontal";
    if (typeof sh.x !== "number") sh.x = 8;
    if (typeof sh.y !== "number") sh.y = 10;
    if (typeof sh.length !== "number" || sh.length <= 5) sh.length = 62;
    if (!Number.isInteger(sh.slots) || sh.slots < 1) sh.slots = (sh.slot_wine_ids||[]).length || 4;
    if (!Array.isArray(sh.slot_wine_ids)) sh.slot_wine_ids = [];
    while (sh.slot_wine_ids.length < sh.slots) sh.slot_wine_ids.push(null);
    sh.slot_wine_ids.length = sh.slots;
    if (!sh.id) sh.id = "shelf-" + Math.random().toString(36).slice(2,9);
    if (!sh.label) sh.label = "Étagère";
  });
}
function shelfLocationLabel(sh, i){ return (sh.label || "Étagère") + " · emplacement " + (i+1); }
function allPlacedWineIds(){
  const s = new Set();
  (state.plan?.shelves||[]).forEach(sh=> (sh.slot_wine_ids||[]).forEach(id=>{ if(id) s.add(id); }));
  (state.plan?.cells||[]).forEach(c=>{ if(c.wine_id) s.add(c.wine_id); });
  return s;
}
function renderPlan(){
  ensureShelves();
  const nameEl = $("#planName"); if (nameEl) nameEl.value = state.plan.name || "";
  const canvas = $("#caveCanvas");
  const empty = $("#canvasEmpty");
  if (!canvas) return;
  const shelves = state.plan.shelves || [];
  if (empty) empty.hidden = shelves.length > 0;
  canvas.innerHTML = "";
  shelves.forEach(sh=>{
    const el = document.createElement("div");
    el.className = "shelf-el" + (sh.id === selectedShelfId ? " selected" : "");
    el.dataset.shelfId = sh.id;
    const vert = sh.orientation === "vertical";
    el.style.left = sh.x + "%";
    el.style.top = sh.y + "%";
    if (vert){ el.style.width = "12px"; el.style.height = sh.length + "%"; }
    else { el.style.width = sh.length + "%"; el.style.height = "12px"; }
    const handle = document.createElement("div");
    handle.className = "shelf-handle" + (vert ? " vertical" : "");
    handle.textContent = "⠿ " + (sh.label || "Étagère");
    handle.title = "Glisser pour déplacer";
    el.appendChild(handle);
    const bar = document.createElement("div");
    bar.className = "shelf-bar" + (vert ? " vertical" : "");
    el.appendChild(bar);
    const slots = document.createElement("div");
    slots.className = "shelf-slots " + (vert ? "vertical" : "horizontal");
    for (let i=0;i<sh.slots;i++){
      const wid = sh.slot_wine_ids[i];
      const w = wid ? state.wines.find(x=>x.id===wid) : null;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "slot" + (w ? " filled " + colorClass(w.color) : "") + (vert ? "" : " laid");
      b.dataset.shelfId = sh.id; b.dataset.slotIndex = String(i);
      b.textContent = w ? String(w.vintage).slice(2) : "+";
      b.title = w ? (w.name + " " + w.vintage + " — cliquer pour retirer") : ("Placer le vin sélectionné ici (" + shelfLocationLabel(sh,i) + ")");
      slots.appendChild(b);
    }
    el.appendChild(slots);
    const rh = document.createElement("div");
    rh.className = "resize-handle " + (vert ? "vertical" : "horizontal");
    rh.title = vert ? "Glisser pour changer la hauteur" : "Glisser pour changer la longueur";
    el.appendChild(rh);
    canvas.appendChild(el);
  });
  canvas.querySelectorAll(".slot").forEach(btn=>{
    btn.addEventListener("click", async (ev)=>{
      ev.stopPropagation();
      const sid = btn.dataset.shelfId, i = Number(btn.dataset.slotIndex);
      const sel = Number(($("#planWine")||{}).value || 0);
      const sh = state.plan.shelves.find(x=>x.id===sid);
      if (!sh) return;
      if (sh.slot_wine_ids[i]){ sh.slot_wine_ids[i] = null; }
      else {
        if (!sel){ toast("Sélectionnez d’abord un vin à placer", true); return; }
        state.plan.shelves.forEach(s2=>{ s2.slot_wine_ids = s2.slot_wine_ids.map(v=> v===sel ? null : v); });
        sh.slot_wine_ids[i] = sel;
      }
      selectedShelfId = sid;
      await persistPlan("Emplacement mis à jour 📍");
    });
  });
  canvas.querySelectorAll(".shelf-el").forEach(el=>{
    const sid = el.dataset.shelfId;
    const bar = el.querySelector(".shelf-bar");
    const handle = el.querySelector(".shelf-handle");
    if (bar) attachDrag(bar, el, sid, "move");
    if (handle) attachDrag(handle, el, sid, "move");
    const rh = el.querySelector(".resize-handle");
    if (rh) attachDrag(rh, el, sid, "resize");
    el.addEventListener("pointerdown", ()=>{ selectedShelfId = sid; renderShelfEditor(); });
  });
  renderShelfEditor();
  renderPlanLegendHomeMini();
  const sum = $("#planSummary");
  if (sum) sum.textContent = shelves.length + " élément(s) • " + allPlacedWineIds().size + " vin(s) rangé(s)";
}
function clamp(v,a,b){ return Math.min(b, Math.max(a, v)); }
function attachDrag(handleEl, shelfEl, sid, mode){
  handleEl.addEventListener("pointerdown", (ev)=>{
    ev.preventDefault(); ev.stopPropagation();
    const canvas = $("#caveCanvas");
    const rect = canvas.getBoundingClientRect();
    const sh0 = state.plan.shelves.find(x=>x.id===sid);
    if (!sh0) return;
    const startLen = sh0.length;
    const vert = sh0.orientation === "vertical";
    const sx = ev.clientX, sy = ev.clientY, ox = sh0.x, oy = sh0.y;
    try{ handleEl.setPointerCapture(ev.pointerId); }catch(e){}
    canvas.classList.add("dragging");
    function move(e){
      const sh = state.plan.shelves.find(x=>x.id===sid); if(!sh) return;
      if (mode === "move"){
        sh.x = clamp(ox + (e.clientX-sx)/rect.width*100, 0, 96);
        sh.y = clamp(oy + (e.clientY-sy)/rect.height*100, 0, 96);
      } else if (vert){
        sh.length = clamp(startLen + (e.clientY-sy)/rect.height*100, 12, 96);
      } else {
        sh.length = clamp(startLen + (e.clientX-sx)/rect.width*100, 12, 96);
      }
      shelfEl.style.left = sh.x + "%"; shelfEl.style.top = sh.y + "%";
      if (vert) shelfEl.style.height = sh.length + "%"; else shelfEl.style.width = sh.length + "%";
      planDirty = true;
    }
    function up(){
      handleEl.removeEventListener("pointermove", move);
      handleEl.removeEventListener("pointerup", up);
      canvas.classList.remove("dragging");
      if (planDirty) persistPlan("Disposition sauvegardée ✓");
    }
    handleEl.addEventListener("pointermove", move);
    handleEl.addEventListener("pointerup", up);
  });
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
      let loc = "—";
      (state.plan.shelves||[]).forEach(sh=> sh.slot_wine_ids.forEach((id,i)=>{ if(id===w.id) loc = shelfLocationLabel(sh,i); }));
      return '<div class="legend-row"><span>🍷 '+esc(w.name)+' '+w.vintage+'</span><b>'+(placed.has(w.id)?"📍 "+esc(loc):'<span class="muted">non rangé</span>')+'</b></div>';
    }).join("") || '<p class="hint">Aucun vin pour le moment.</p>';
  }
  const home = $("#homePlan");
  if (home && state.plan){
    if ((state.plan.cells||[]).length && typeof renderPlanGrid === "function"){ renderPlanGrid(home, state.plan, true); }
    else {
      home.className = "mini-cave";
      home.style.cssText = "position:relative;aspect-ratio:1/1;background:linear-gradient(180deg,#fbf6ea,#f3ead6);border:1.5px dashed #cfc0a4;border-radius:14px;overflow:hidden;cursor:pointer;width:100%";
      home.innerHTML = "";
      (state.plan.shelves||[]).forEach(sh=>{
        const vert = sh.orientation === "vertical";
        const bar = document.createElement("div");
        bar.style.cssText = "position:absolute;border-radius:4px;background:#6b4423;";
        bar.style.left = sh.x + "%"; bar.style.top = sh.y + "%";
        if (vert){ bar.style.width = "7px"; bar.style.height = sh.length + "%"; }
        else { bar.style.width = sh.length + "%"; bar.style.height = "7px"; }
        home.appendChild(bar);
        (sh.slot_wine_ids||[]).forEach((wid,i)=>{
          if(!wid) return;
          const w = state.wines.find(x=>x.id===wid); if(!w) return;
          const dot = document.createElement("div");
          dot.title = w.name + " " + w.vintage;
          dot.style.cssText = "position:absolute;width:12px;height:12px;border-radius:50%;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.3);";
          dot.style.background = colorHex(w.color);
          const per = sh.slots > 1 ? (i/(sh.slots-1)) : 0;
          if (vert){ dot.style.left = "calc(" + sh.x + "% + 14px)"; dot.style.top = "calc(" + sh.y + "% + " + (per*sh.length) + "% - 6px)"; }
          else { dot.style.left = "calc(" + sh.x + "% + " + (per*sh.length) + "% - 6px)"; dot.style.top = "calc(" + sh.y + "% - 17px)"; }
          home.appendChild(dot);
        });
      });
      if (!(state.plan.shelves||[]).length) home.innerHTML = '<p class="hint" style="padding:16px;text-align:center">Cave vide — ouvrez le plan pour dessiner vos étagères.</p>';
      home.onclick = ()=> setTab("plan");
    }
  }
}
function renderShelfEditor(){
  const box = $("#shelfEditor"); if (!box) return;
  const sh = state.plan.shelves.find(x=>x.id===selectedShelfId);
  if (!sh){ box.innerHTML = '<p class="hint">Cliquez sur une étagère (ou son étiquette) pour la régler : nom, nombre d’emplacements, orientation, taille.</p>'; return; }
  box.innerHTML = '<div class="shelf-editor-card"><h4>⚙️ ' + esc(sh.label) + '</h4>'
    + '<label class="field"><span>Nom</span><input type="text" id="shLabel" value="' + esc(sh.label).replace(/"/g,"&quot;") + '"></label>'
    + '<div class="mini-row"><label>Emplacements</label><input type="number" id="shSlots" min="1" max="16" value="' + sh.slots + '"><label>Longueur %</label><input type="number" id="shLen" min="12" max="96" value="' + Math.round(sh.length) + '"></div>'
    + '<div class="mini-row"><label>Orientation</label><button type="button" class="btn btn-sm '+(sh.orientation==="horizontal"?"btn-primary":"btn-ghost")+'" id="shOrientH">↔ Horizontale</button><button type="button" class="btn btn-sm '+(sh.orientation==="vertical"?"btn-primary":"btn-ghost")+'" id="shOrientV">↕ Verticale</button></div>'
    + '<div class="mini-row"><button type="button" class="btn btn-sm btn-ghost" id="shDup">⧉ Dupliquer</button><button type="button" class="btn btn-sm btn-danger" id="shDel">🗑️ Supprimer</button></div>'
    + '</div>';
  const on = async (fn, msg)=>{ fn(); await persistPlan(msg); };
  const lbl = $("#shLabel");
  if (lbl) lbl.addEventListener("change", ()=> on(()=>{ sh.label = lbl.value.trim() || sh.label; }, "Nom mis à jour ✓"));
  const sl = $("#shSlots");
  if (sl) sl.addEventListener("change", ()=> on(()=>{ const n = clamp(Number(sl.value||4),1,16); sh.slots = n; while(sh.slot_wine_ids.length<n) sh.slot_wine_ids.push(null); sh.slot_wine_ids.length = n; }, "Emplacements mis à jour ✓"));
  const ln = $("#shLen");
  if (ln) ln.addEventListener("change", ()=> on(()=>{ sh.length = clamp(Number(ln.value||62),12,96); }, "Taille mise à jour ✓"));
  const bH = $("#shOrientH"), bV = $("#shOrientV");
  if (bH) bH.onclick = ()=> on(()=>{ sh.orientation = "horizontal"; }, "Orientation changée ✓");
  if (bV) bV.onclick = ()=> on(()=>{ sh.orientation = "vertical"; }, "Orientation changée ✓");
  const bD = $("#shDup");
  if (bD) bD.onclick = async ()=>{
    const copy = JSON.parse(JSON.stringify(sh));
    copy.id = "shelf-" + Math.random().toString(36).slice(2,9);
    copy.label = (sh.label||"Étagère") + " (copie)";
    copy.slot_wine_ids = copy.slot_wine_ids.map(()=>null);
    copy.x = clamp(copy.x + 4, 0, 90); copy.y = clamp(copy.y + 8, 0, 90);
    state.plan.shelves.push(copy); selectedShelfId = copy.id;
    await persistPlan("Étagère dupliquée ✓");
  };
  const bDel = $("#shDel");
  if (bDel) bDel.onclick = async ()=>{
    if (!confirm("Supprimer « " + sh.label + " » ? Les vins rangés dedans redeviennent non rangés.")) return;
    state.plan.shelves = state.plan.shelves.filter(x=>x.id!==sh.id);
    selectedShelfId = null;
    await persistPlan("Étagère supprimée");
  };
}
function addShelf(orientation, slots){
  ensureShelves();
  const n = state.plan.shelves.length;
  const vert = orientation === "vertical";
  const sh = {
    id: "shelf-" + Math.random().toString(36).slice(2,9),
    label: vert ? ("Colonne " + (n+1)) : ("Étagère " + (n+1)),
    orientation: orientation,
    x: vert ? 12 + (n%4)*22 : 9,
    y: vert ? 10 : 10 + (n%5)*18,
    length: 62,
    slots: slots || 4,
    slot_wine_ids: [],
  };
  sh.slot_wine_ids = new Array(sh.slots).fill(null);
  state.plan.shelves.push(sh);
  selectedShelfId = sh.id;
  persistPlan(vert ? "Colonne ajoutée ↕" : "Étagère ajoutée ↔");
}
function bindPlanButtons(){
  const b1 = $("#addShelfHBtn"); if (b1) b1.onclick = ()=> addShelf("horizontal", 4);
  const b2 = $("#addShelfVBtn"); if (b2) b2.onclick = ()=> addShelf("vertical", 4);
  const b3 = $("#addCaseBtn"); if (b3) b3.onclick = ()=> addShelf("horizontal", 1);
  const b4 = $("#clearPlanBtn"); if (b4) b4.onclick = async ()=>{
    if (!confirm("Tout effacer du plan ? Les étagères et les rangements seront supprimés (les vins restent en stock).")) return;
    state.plan.shelves = []; selectedShelfId = null;
    await persistPlan("Plan vidé — à vous de dessiner ! 🗺️");
  };
  const pn = $("#planName");
  if (pn) pn.addEventListener("change", async ()=>{ state.plan.name = pn.value.trim() || "Ma cave — plan libre"; await persistPlan("Nom de la cave mis à jour ✓"); });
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
  const stb = $("#saveTastingBtn"); if (stb) stb.onclick = async ()=>{
    const wineId = Number(($("#tastingWine")||{}).value || 0);
    if (!wineId){ toast("Choisissez d’abord un vin à déguster", true); return; }
    const w = state.wines.find(x=>x.id===wineId);
    try{
      await post("/api/tastings", {
        wine_id: wineId, wine_name: w.name + " " + w.vintage,
        visual: Number($("#tVisual").value), visual_notes: $("#tVisualNotes").value,
        nose: Number($("#tNose").value), nose_notes: $("#tNoseNotes").value, aromas: $("#tAromas").value,
        palate: Number($("#tPalate").value), palate_notes: $("#tPalateNotes").value,
        comment: $("#tComment").value, pairing: $("#tPairing").value,
      });
      await loadState(); resetTasting();
      toast("Dégustation enregistrée 👃");
    }catch(e){ toast(e.message, true); }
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
  loadState();
});