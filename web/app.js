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
      urgents.map(w=>'<div style="display:flex;gap:12px;align-items:center;padding:10px 0;border-top:1px solid #f3d3d3"><div style="width:26px;height:52px;border-radius:5px 5px 9px 9px;background:'+colorHex(w.color)+';display:grid;place-items:end center;color:#fff;font-size:10px;font-weight:800;padding-bottom:5px">'+w.vintage+'</div><div style="flex:1;min-width:0"><b>'+esc(w.name)+' '+w.vintage+'</b><div class="muted">📍 '+esc(w.location||"—")+' • '+w.quantity+' bouteille(s) • fenêtre '+w.apogee_start+' → '+w.drink_until+'</div></div><button class="btn btn-primary btn-sm" data-taste="'+w.id+'">👃 Noter</button></div>').join("") + '</div>';
  } else {
    $("#urgentBox").innerHTML = '<div class="card" style="display:flex;gap:10px;align-items:center"><span style="font-size:22px">✅</span><div><b>Aucune urgence</b><div class="hint">Tous vos vins sont encore dans les temps.</div></div></div>';
  }
  const stats = [["🧴", bottles, "bouteilles en cave", ""],["✅", ready, "prêts à boire", "#1e7a3c"],["⏳", waiting, "en garde (à attendre)", "#b08d45"],["⭐", state.tastings.length, "dégustations notées", "#5a46b4"],["💶", Math.round(value)+" €", "valeur estimée", ""]];
  $("#statsGrid").innerHTML = stats.map(s=>'<div class="stat-card"><div class="ico">'+s[0]+'</div><div class="val" '+(s[3]?'style="color:'+s[3]+'"':"")+'>'+s[1]+'</div><div class="lbl">'+s[2]+'</div></div>').join("");
  renderPlanGrid($("#homePlan"), state.plan, true);
  const last = [...state.tastings].reverse().slice(0,4);
  $("#homeTastings").innerHTML = last.length ? last.map(t=>'<div class="tasting-item"><div class="tasting-score">'+overall(t).toFixed(1)+'</div><div class="tasting-meta"><b>'+esc(t.wine_name)+'</b> — le '+esc(t.date)+'<br><span class="muted">👁️ Visuel '+t.visual+' • 👃 Nez '+t.nose+' • 👅 Bouche '+t.palate+'</span>'+(t.comment?'<br><i>'+esc(t.comment)+'</i>':"")+'</div></div>').join("") : '<p class="hint">Aucune dégustation pour le moment. Ouvrez une bouteille, puis notez visuel, nez et bouche dans l’onglet Déguster.</p>';
}
function bottleHTML(w){
  const c = colorHex(w.color);
  const tc = (w.color==="Blanc"||w.color==="Rosé"||w.color==="Pétillant") ? "#5b4310" : "#fff";
  return '<div class="bottle"><div class="bottle-neck" style="background:'+c+'"></div><div class="bottle-body" style="background:'+c+';color:'+tc+'">'+w.vintage+'</div></div>';
}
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
function renderPlanGrid(container, plan, mini){
  if (!plan || !container) return;
  container.style.gridTemplateColumns = "repeat(" + plan.cols + ", 1fr)";
  container.innerHTML = plan.cells.map((cell, idx)=>{
    const w = state.wines.find(x=> x.id === cell.wine_id);
    const cls = w ? "plan-cell " + colorClass(w.color) : "plan-cell";
    const name = w ? esc(w.name) + " " + w.vintage : "· libre";
    return '<button type="button" class="'+cls+'" data-cell="'+idx+'"><span class="lbl">'+esc(cell.label)+'</span><span class="nm">'+name+'</span></button>';
  }).join("");
  container.querySelectorAll("[data-cell]").forEach(btn=>{ btn.onclick = ()=> onCellClick(Number(btn.dataset.cell), mini); });
}
function renderPlan(){
  if (!state.plan) return;
  $("#planName").value = state.plan.name || "";
  $("#planRows").value = state.plan.rows;
  $("#planCols").value = state.plan.cols;
  renderPlanGrid($("#planGrid"), state.plan, false);
  $("#planLegend").innerHTML = state.wines.map(w=>'<div class="legend-row"><span>🍷 '+esc(w.name)+' '+w.vintage+'</span><b>📍 '+esc(w.location||"—")+'</b></div>').join("") || '<p class="hint">Aucun vin pour le moment.</p>';
}
function clonePlan(p){ return JSON.parse(JSON.stringify(p)); }
async function onCellClick(idx, mini){
  if (mini){ setTab("plan"); return; }
  const selId = Number(($("#planWine")||{}).value || 0);
  if (!selId){ toast("Sélectionnez d’abord un vin à placer", true); return; }
  const plan = clonePlan(state.plan);
  const cell = plan.cells[idx];
  if (cell.wine_id === selId){ cell.wine_id = null; }
  else { cell.wine_id = selId; }
  try{
    await post("/api/plan/update", {plan: plan});
    await loadState();
    toast(cell.wine_id ? ("Vin rangé en " + cell.label + " 📍") : "Case libérée");
  }catch(e){ toast(e.message, true); }
}
async function savePlanFromForm(){
  const rows = Math.max(1, Math.min(12, Number($("#planRows").value||4)));
  const cols = Math.max(1, Math.min(12, Number($("#planCols").value||6)));
  const name = $("#planName").value.trim() || "Ma cave";
  const old = state.plan;
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const cells = [];
  for (let r=0;r<rows;r++) for (let c=0;c<cols;c++){
    const prev = old && old.cells ? old.cells.find(x=>x.row===r && x.col===c) : null;
    cells.push({row:r, col:c, label: prev ? prev.label : ((letters[r]||"?") + (c+1)), wine_id: prev ? prev.wine_id : null});
  }
  await post("/api/plan/update", {plan: {name:name, rows:rows, cols:cols, cells:cells}});
  await loadState();
  toast("Plan sauvegardé 🗺️");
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
  const el = $("#statusPreview"); if (el) el.textContent = txt;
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
  const rpb = $("#resizePlanBtn"); if (rpb) rpb.onclick = async ()=>{ try{ await savePlanFromForm(); }catch(e){ toast(e.message, true); } };
  const spb = $("#savePlanBtn"); if (spb) spb.onclick = async ()=>{ try{ await savePlanFromForm(); }catch(e){ toast(e.message, true); } };
  const rnb = $("#resetNamesBtn"); if (rnb) rnb.onclick = async ()=>{
    if (!confirm("Réinitialiser les noms des cases (A1, A2…) ? Les vins rangés sont conservés.")) return;
    try{
      const plan = clonePlan(state.plan);
      const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
      plan.cells.forEach(c=> c.label = (letters[c.row]||"?") + (c.col+1));
      await post("/api/plan/update", {plan: plan}); await loadState(); toast("Noms réinitialisés");
    }catch(e){ toast(e.message, true); }
  };
  const fp = $("#fPreset"); if (fp) fp.addEventListener("change", applyPreset);
  ["fVintage","fApogee","fUntil"].forEach(id=> { const el = $("#"+id); if (el) el.addEventListener("input", updateStatusPreview); });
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
  loadState();
});