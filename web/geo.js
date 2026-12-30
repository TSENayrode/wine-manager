// ============================================================================
// geo.js — Régions du monde, AOC et carte d'origine (World → Pays → Région)
// Données : window.WM_GEO (geo-data.js), window.WM_GEO_MAPS + window.WM_GEO_SUBS (geo-maps.js)
// ============================================================================
(function(){
  "use strict";
  const RAW = window.WM_GEO || { countries: [] };
  const MAPS = window.WM_GEO_MAPS || { world: { vb: "0 12 1000 400", land: "", byId: {}, center: {} }, shapes: {}, regPos: {} };
  const SUBS = window.WM_GEO_SUBS || {};
  const f1 = function(x){ return (Math.round(x * 10) / 10).toFixed(1); };
  function norm(s){
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’']/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  }
  function slugOf(s){ return norm(s).replace(/ /g, "-"); }
  function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]; }); }
  function fold(s){ return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }

  // ---------- Index (référentiel intégré + AOC ajoutées par l'utilisateur) ----------
  const idx = { countries: [], byId: {}, regionByKey: {} };
  function buildIndex(customAocs){
    idx.countries = []; idx.byId = {}; idx.regionByKey = {};
    RAW.countries.forEach(function(c){
      const co = { id: c.id, name: c.name, desc: c.desc || "", custom: false, regions: [] };
      (c.regions || []).forEach(function(r){
        const rg = { id: r.id, name: r.name, desc: r.desc || "", countryId: co.id, countryName: co.name, aocs: (r.aocs || []).map(function(a){ return { name: a.name, level: a.level || "", desc: a.desc || "", custom: false }; }), custom: false };
        rg.key = co.id + ":" + rg.id;
        co.regions.push(rg); idx.regionByKey[rg.key] = rg;
      });
      idx.countries.push(co); idx.byId[co.id] = co;
    });
    (customAocs || []).forEach(function(a){
      const cname = String(a.country || "").trim(), rname = String(a.region || "").trim();
      if (!cname || !a.name) return;
      let co = null; const cn = norm(cname);
      idx.countries.forEach(function(c){ if (!co && (norm(c.name) === cn || c.id === slugOf(cname))) co = c; });
      if (!co){ co = { id: slugOf(cname) || "perso", name: cname, desc: "", custom: true, regions: [] }; idx.countries.push(co); idx.byId[co.id] = co; }
      let rg = null; const rn = norm(rname || "Autres appellations");
      co.regions.forEach(function(r){ if (!rg && (norm(r.name) === rn || r.id === slugOf(rname))) rg = r; });
      if (!rg){ rg = { id: slugOf(rname || "autres") || "autres", name: rname || "Autres appellations", desc: "", countryId: co.id, countryName: co.name, aocs: [], custom: true }; rg.key = co.id + ":" + rg.id; co.regions.push(rg); idx.regionByKey[rg.key] = rg; }
      rg.aocs.push({ name: a.name, level: a.level || "", desc: a.desc || "", custom: true, cid: a.id });
    });
    idx.countries.forEach(function(c){ c.nbAocs = c.regions.reduce(function(n, r){ return n + r.aocs.length; }, 0); });
  }
  buildIndex([]);

  function regionByAny(countryId, regionIdOrName){
    const co = idx.byId[countryId]; if (!co) return null;
    if (idx.regionByKey[countryId + ":" + regionIdOrName]) return idx.regionByKey[countryId + ":" + regionIdOrName];
    const rn = norm(regionIdOrName || ""); if (!rn) return null;
    let found = null;
    co.regions.forEach(function(r){ if (!found && norm(r.name) === rn) found = r; });
    if (!found) co.regions.forEach(function(r){ if (!found && rn.length >= 3 && (norm(r.name).indexOf(rn) >= 0 || rn.indexOf(norm(r.name)) >= 0)) found = r; });
    return found;
  }
  function findCountry(nameOrId){
    if (!nameOrId) return null;
    const n = norm(nameOrId);
    if (idx.byId[nameOrId]) return idx.byId[nameOrId];
    let found = null;
    idx.countries.forEach(function(c){ if (!found && (norm(c.name) === n || c.id === slugOf(nameOrId))) found = c; });
    if (!found) idx.countries.forEach(function(c){ if (!found && n.length >= 4 && (norm(c.name).indexOf(n) === 0 || n.indexOf(norm(c.name)) === 0)) found = c; });
    return found;
  }
  function findAocByName(name, countryId, regionId){
    const n = norm(name); if (!n) return null;
    const exact = [], partial = [];
    idx.countries.forEach(function(c){
      if (countryId && c.id !== countryId) return;
      c.regions.forEach(function(r){
        if (regionId && r.id !== regionId) return;
        r.aocs.forEach(function(a){
          const an = norm(a.name);
          if (an === n) exact.push({ aoc: a, country: c, region: r });
          else if (an.length >= 4 && (n.indexOf(an) >= 0 || an.indexOf(n) >= 0)) partial.push({ aoc: a, country: c, region: r });
        });
      });
    });
    const list = exact.length ? exact : partial;
    if (!list.length) return null;
    // le plus proche : nom d'AOC le plus long contenu dans le nom cherché (ex. « Saint-Émilion grand cru » → « Saint-Émilion grand cru »)
    list.sort(function(a, b){ return norm(b.aoc.name).length - norm(a.aoc.name).length; });
    return list[0];
  }
  // Retrouve l'origine (pays / région / AOC) d'un vin ; utilise aussi le texte libre (nom, région, AOC) pour la rétro-compatibilité
  function resolveOrigin(w){
    w = w || {};
    let co = findCountry(w.country || ""), rg = null, aoc = String(w.aoc || "").trim();
    if (co && w.region){ rg = regionByAny(co.id, w.region); }
    if (!rg && w.aoc){ const fa = findAocByName(w.aoc, co ? co.id : "", ""); if (fa){ co = co || fa.country; rg = rg || fa.region; } }
    if (!rg && w.region){ const n = norm(w.region); let best = null;
      idx.countries.forEach(function(c){ if (co && c.id !== co.id) return; c.regions.forEach(function(r){ if (!best && (norm(r.name) === n || r.id === slugOf(w.region))) best = { c: c, r: r }; }); });
      if (!best) idx.countries.forEach(function(c){ if (co && c.id !== co.id) return; c.regions.forEach(function(r){ if (!best && n.length >= 4 && (norm(r.name).indexOf(n) === 0 || n.indexOf(norm(r.name)) === 0)) best = { c: c, r: r }; }); });
      if (best){ co = co || best.c; rg = best.r; }
    }
    if (!co && rg) co = idx.byId[rg.countryId];
    let aocInfo = null;
    if (rg && aoc){ aocInfo = rg.aocs.filter(function(a){ return norm(a.name) === norm(aoc); })[0] || null; }
    if (!aocInfo && aoc){ const fa = findAocByName(aoc, co ? co.id : "", rg ? rg.id : ""); if (fa){ aocInfo = fa.aoc; co = co || fa.country; rg = rg || fa.region; } }
    return { country: co, region: rg, aoc: aoc, aocInfo: aocInfo };
  }

  // ---------- Sous-zones ----------
  function subFor(countryId, regionId){ return SUBS[countryId + ":" + regionId] || null; }
  function zoneOfAoc(sub, aocName){
    if (!sub) return null;
    const n = norm(aocName);
    for (let i = 0; i < sub.zones.length; i++){
      try { if (new RegExp(sub.zones[i].match).test(n)) return sub.zones[i]; } catch(e){}
    }
    return null;
  }

  // ---------- Recherche (pour les listes cliquables / recherchables) ----------
  function searchCountries(q){
    const n = norm(q), out = [];
    idx.countries.forEach(function(c){
      if (!n || norm(c.name).indexOf(n) >= 0 || (n.length >= 2 && norm(c.name).indexOf(n) >= 0)) out.push({ id: c.id, label: c.name, sub: c.regions.length + " région" + (c.regions.length > 1 ? "s" : "") + " · " + c.nbAocs + " AOC", desc: c.desc });
    });
    return out;
  }
  function searchRegions(q, countryId){
    const n = norm(q), out = [];
    idx.countries.forEach(function(c){
      if (countryId && c.id !== countryId) return;
      c.regions.forEach(function(r){
        if (!n || norm(r.name).indexOf(n) >= 0) out.push({ key: r.key, countryId: c.id, regionId: r.id, label: r.name, sub: (countryId ? "" : c.name + " · ") + r.aocs.length + " AOC", desc: r.desc });
      });
    });
    return out;
  }
  function searchAocs(q, scope){
    const n = norm(q), out = []; scope = scope || {};
    idx.countries.forEach(function(c){
      if (scope.countryId && c.id !== scope.countryId) return;
      c.regions.forEach(function(r){
        if (scope.regionKey && r.key !== scope.regionKey) return;
        r.aocs.forEach(function(a){
          const an = norm(a.name);
          if (n && an.indexOf(n) < 0 && norm(c.name).indexOf(n) < 0 && norm(r.name).indexOf(n) < 0) return;
          out.push({ key: r.key + "|" + a.name, name: a.name, level: a.level, desc: a.desc, countryId: c.id, regionId: r.id, regionKey: r.key, regionName: r.name, countryName: c.name, custom: a.custom, cid: a.cid });
        });
      });
    });
    return out;
  }
  // Détecte pays / région / AOC dans un texte libre (import web, saisie libre)
  function detect(text){
    const low = " " + norm(text) + " ";
    let bestAoc = null, bestLen = 0;
    idx.countries.forEach(function(c){
      c.regions.forEach(function(r){
        r.aocs.forEach(function(a){
          const an = norm(a.name);
          if (an.length >= 5 && an.length > bestLen && low.indexOf(" " + an + " ") >= 0){ bestAoc = { aoc: a.name, countryId: c.id, regionId: r.id, key: r.key }; bestLen = an.length; }
        });
      });
    });
    if (bestAoc) return bestAoc;
    let bestReg = null, bestRLen = 0;
    idx.countries.forEach(function(c){ c.regions.forEach(function(r){ const rn = norm(r.name); if (rn.length >= 4 && rn.length > bestRLen && low.indexOf(" " + rn + " ") >= 0){ bestReg = { countryId: c.id, regionId: r.id, key: r.key, name: r.name }; bestRLen = rn.length; } }); });
    if (bestReg) return bestReg;
    let bestC = null, bestCLen = 0;
    idx.countries.forEach(function(c){ const cn = norm(c.name); if (cn.length >= 4 && cn.length > bestCLen && low.indexOf(" " + cn + " ") >= 0){ bestC = { countryId: c.id, name: c.name }; bestCLen = cn.length; } });
    return bestC || null;
  }

  // ---------- Carte d'origine (modale #originModal) ----------
  // Carte d'un pays = contour SVG + une zone SVG par région viticole (découpée par le contour).
  // Mode « vin » (ouvert depuis le stock) : seule la région / l'AOC du vin est proposée ;
  // l'exploration libre de toutes les régions reste accessible par un bouton dédié.
  const MAP_STATE = { open: false, level: "world", zoom: "world", countryId: "", regionId: "", aoc: "", zone: "", wineName: "", wine: null, wineAoc: "", wineMode: false, explore: false, onPick: null };
  const EUROPE_SMALL = ["belgique","luxembourg","suisse","autriche","slovenie","croatie","slovaquie","tchequie","hongrie","moldavie","serbie","macedoine","montenegro","liban","israel","chypre","georgie"];
  const SEP = '<span class="geo-sep">›</span>';
  function isEurope(c){ const p = MAPS.world.center[c.id]; return p && p[0] > 470 && p[0] < 610 && p[1] > 80 && p[1] < 150; }
  function blobPath(cx, cy, rx, ry, seed){
    const n = 10, pts = [];
    for (let i = 0; i < n; i++){
      const a = i / n * Math.PI * 2;
      const wob = 1 + 0.13 * Math.sin(a * 3 + seed * 1.7) + 0.07 * Math.sin(a * 5 + seed * 2.9);
      pts.push([cx + Math.cos(a) * rx * wob, cy + Math.sin(a) * ry * wob]);
    }
    let d = "";
    for (let i = 0; i < n; i++){
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
      const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += (i === 0 ? "M" + f1(p1[0]) + " " + f1(p1[1]) : "") + "C" + [c1x, c1y, c2x, c2y, p2[0], p2[1]].map(f1).join(" ") + " ";
    }
    return d + "Z";
  }
  function hash(s){ let h = 0; for (let i = 0; i < s.length; i++){ h = (h * 31 + s.charCodeAt(i)) | 0; } return Math.abs(h % 97) / 10; }

  function curCountry(){ return idx.byId[MAP_STATE.countryId] || null; }
  function curRegion(){ return idx.regionByKey[MAP_STATE.countryId + ":" + MAP_STATE.regionId] || null; }
  function cellsOf(countryId){ return (MAPS.regions && MAPS.regions[countryId]) || {}; }
  function hasCell(countryId, regionId){ return !!cellsOf(countryId)[regionId]; }
  function isWineFocus(){ return !!MAP_STATE.wineMode && !MAP_STATE.explore; }
  function focusRegion(){ return isWineFocus() && MAP_STATE.regionId ? curRegion() : null; }
  function zoneMatch(z, aocNorm){
    if (!aocNorm) return false;
    try { return new RegExp(z.match).test(aocNorm); } catch(e){ return false; }
  }
  // première sous-région qui correspond à l'AOC (comme à l'affichage : une AOC n'appartient qu'à une zone)
  function activeZone(sub, aocNorm){
    if (!sub || !sub.zones || !aocNorm) return null;
    for (let i = 0; i < sub.zones.length; i++){ if (typeof sub.zones[i].x === "number" && zoneMatch(sub.zones[i], aocNorm)) return sub.zones[i]; }
    return null;
  }
  function wineLevel(){
    if (!MAP_STATE.countryId) return "world";
    if (MAP_STATE.regionId && !hasCell(MAP_STATE.countryId, MAP_STATE.regionId)) return "region";
    return "country";
  }

  function openOrigin(origin, opts){
    opts = opts || {};
    const o = resolveOrigin(origin || {});
    MAP_STATE.countryId = o.country ? o.country.id : ""; MAP_STATE.regionId = o.region ? o.region.id : "";
    MAP_STATE.aoc = o.aoc || ""; MAP_STATE.wineAoc = o.aoc || "";
    MAP_STATE.wineName = opts.wineName || (origin && origin.name) || ""; MAP_STATE.wine = origin && origin.name ? origin : null;
    MAP_STATE.onPick = opts.onPick || null; MAP_STATE.zoom = "world"; MAP_STATE.zone = "";
    MAP_STATE.wineMode = !opts.onPick && !!(o.country || o.region);
    MAP_STATE.explore = false;
    MAP_STATE.level = MAP_STATE.wineMode ? wineLevel() : (MAP_STATE.regionId ? "region" : (MAP_STATE.countryId ? "country" : "world"));
    const m = document.getElementById("originModal"); if (!m) return;
    m.hidden = false; MAP_STATE.open = true;
    document.body.classList.add("no-scroll");
    renderOrigin();
    const c = m.querySelector(".origin-close"); if (c) c.focus();
  }
  function closeOrigin(){
    const m = document.getElementById("originModal"); if (m) m.hidden = true;
    MAP_STATE.open = false; if (!document.querySelector(".fiche-modal:not([hidden]), .web-modal:not([hidden]), .wish-modal:not([hidden])")) document.body.classList.remove("no-scroll");
  }
  function goto(level, countryId, regionId, zone){
    if (level === "world"){ MAP_STATE.level = "world"; MAP_STATE.countryId = ""; MAP_STATE.regionId = ""; MAP_STATE.zone = ""; }
    else if (level === "country"){ MAP_STATE.level = "country"; MAP_STATE.countryId = countryId || MAP_STATE.countryId; MAP_STATE.regionId = ""; MAP_STATE.zone = ""; }
    else if (level === "region"){ MAP_STATE.level = "region"; MAP_STATE.regionId = regionId || MAP_STATE.regionId; MAP_STATE.zone = zone || ""; }
    renderOrigin();
  }
  // Quitte le focus « vin » pour explorer toutes les régions du pays
  function exploreAll(){
    if (!MAP_STATE.wineMode) return;
    MAP_STATE.explore = true; MAP_STATE.regionId = ""; MAP_STATE.zone = "";
    MAP_STATE.level = MAP_STATE.countryId ? "country" : "world";
    renderOrigin();
  }
  // Revient sur la région / l'AOC du vin
  function returnToWine(){
    if (!MAP_STATE.wineMode) return;
    MAP_STATE.explore = false; MAP_STATE.aoc = MAP_STATE.wineAoc; MAP_STATE.zone = "";
    MAP_STATE.level = wineLevel();
    renderOrigin();
  }
  function pickOrigin(){
    if (!MAP_STATE.onPick) return;
    const co = curCountry(), rg = curRegion();
    const aoc = MAP_STATE.aoc || "";
    MAP_STATE.onPick({ countryId: co ? co.id : "", countryName: co ? co.name : "", regionId: rg ? rg.id : "", regionName: rg ? rg.name : "", aoc: aoc });
    closeOrigin();
  }

  function renderCrumbs(){
    const bc = document.getElementById("originCrumbs"); if (!bc) return;
    const co = curCountry(), rg = curRegion();
    let h = "";
    if (isWineFocus()){
      h += '<button type="button" class="geo-crumb geo-crumb-anchor" data-geo-focus="1" title="Revenir à la région de ce vin">🍷 ' + esc(MAP_STATE.wineName || "Mon vin") + '</button>';
      if (co) h += SEP + '<button type="button" class="geo-crumb' + (MAP_STATE.level === "region" ? "" : " on") + '" data-geo-level="country">' + esc(co.name) + '</button>';
      if (co && rg && MAP_STATE.level === "region") h += SEP + '<button type="button" class="geo-crumb on" data-geo-level="region">' + esc(rg.name) + '</button>';
      if (MAP_STATE.aoc) h += SEP + '<span class="geo-crumb-cur">' + esc(MAP_STATE.aoc) + '</span>';
      bc.innerHTML = h; return;
    }
    h += '<button type="button" class="geo-crumb' + (MAP_STATE.level === "world" ? " on" : "") + '" data-geo-level="world">🌍 Monde</button>';
    if (co || MAP_STATE.level !== "world") h += SEP + '<button type="button" class="geo-crumb' + (MAP_STATE.level === "country" ? " on" : "") + '" data-geo-level="country">' + esc(co ? co.name : "Pays") + '</button>';
    if (rg) h += SEP + '<button type="button" class="geo-crumb' + (MAP_STATE.level === "region" && !MAP_STATE.zone ? " on" : "") + '" data-geo-level="region">' + esc(rg.name) + '</button>';
    if (rg && MAP_STATE.aoc) h += SEP + '<span class="geo-crumb-cur">🍷 ' + esc(MAP_STATE.aoc) + '</span>';
    bc.innerHTML = h;
  }

  function renderMapWorld(){
    const W = MAPS.world, euro = MAP_STATE.zoom === "europe";
    const vb = euro ? "462 74 150 72" : W.vb;
    let s = '<svg class="geo-svg geo-world" viewBox="' + vb + '" role="img" aria-label="Carte du monde des pays producteurs">';
    s += '<path class="geo-land" d="' + W.land + '"/>';
    idx.countries.forEach(function(c){
      const d = W.byId[c.id]; if (!d) return;
      s += '<path class="geo-country' + (c.id === MAP_STATE.countryId ? " on" : "") + '" data-geo-country="' + c.id + '" d="' + d + '"><title>' + esc(c.name) + ' — ' + c.regions.length + ' régions, ' + c.nbAocs + ' AOC</title></path>';
    });
    idx.countries.forEach(function(c){
      const p = W.center[c.id]; if (!p) return;
      const small = EUROPE_SMALL.indexOf(c.id) >= 0;
      if (!euro && small) return;
      if (euro && !(isEurope(c) || ["liban","israel","chypre","georgie","turquie","maroc","tunisie"].indexOf(c.id) >= 0)) return;
      const r = euro ? 1.15 : (small ? 2.6 : 4.2);
      s += '<circle class="geo-pin' + (c.id === MAP_STATE.countryId ? " on" : "") + '" data-geo-country="' + c.id + '" cx="' + p[0] + '" cy="' + p[1] + '" r="' + r + '"><title>' + esc(c.name) + '</title></circle>';
      if (euro) s += '<text class="geo-pin-lbl" x="' + (p[0] + 1.6) + '" y="' + (p[1] + 0.5) + '">' + esc(c.name) + '</text>';
    });
    s += '</svg>';
    s += '<div class="geo-zoom"><button type="button" class="geo-zoom-btn' + (!euro ? " on" : "") + '" data-geo-zoom="world">🌍 Monde</button><button type="button" class="geo-zoom-btn' + (euro ? " on" : "") + '" data-geo-zoom="europe">🇪🇺 Europe</button></div>';
    return s;
  }

  // Carte d'un pays : contour + zones SVG des régions viticoles (clippées par le contour)
  function renderMapCountry(){
    const co = curCountry(); if (!co) return "";
    const sh = MAPS.shapes[co.id]; if (!sh) return '<p class="hint">Carte indisponible pour ce pays.</p>';
    const cells = cellsOf(co.id);
    const focus = isWineFocus(), fr = focus ? focusRegion() : null;
    const clipId = "geoClip-" + co.id;
    const fs = Math.max(2, Math.min(sh.w, sh.h) / 32);
    let s = '<svg class="geo-svg geo-country-svg' + (focus ? " focus" : "") + '" viewBox="0 0 ' + sh.w + ' ' + sh.h + '" role="img" aria-label="Carte des régions viticoles — ' + esc(co.name) + '">';
    s += '<defs><clipPath id="' + clipId + '"><path d="' + sh.d + '"/></clipPath></defs>';
    s += '<path class="geo-land" d="' + sh.d + '"/>';
    s += '<g clip-path="url(#' + clipId + ')">';
    let n = 0;
    co.regions.forEach(function(r, i){
      const c = cells[r.id]; if (!c) return;
      n++;
      const sel = r.id === MAP_STATE.regionId, isFr = !!(fr && fr.id === r.id);
      let cls = "geo-cell p" + (i % 6), attrs = "";
      if (focus){
        if (isFr){ cls += " focus-on"; attrs = ' data-geo-region="' + r.id + '" tabindex="0" role="button" aria-label="' + esc(r.name) + '"'; }
        else cls += " ghost";
      } else {
        if (sel) cls += " on"; else if (MAP_STATE.regionId) cls += " dim";
        attrs = ' data-geo-region="' + r.id + '" tabindex="0" role="button" aria-label="' + esc(r.name) + ' — ' + r.aocs.length + ' AOC"';
      }
      s += '<path class="' + cls + '" d="' + c.d + '"' + attrs + '><title>' + esc(r.name) + ' — ' + r.aocs.length + ' AOC</title></path>';
    });
    s += '</g>';
    s += '<path class="geo-outline" d="' + sh.d + '"/>';
    // libellé : uniquement la région mise en avant (vin en focus ou région sélectionnée)
    co.regions.forEach(function(r){
      const c = cells[r.id]; if (!c) return;
      const isFr = !!(fr && fr.id === r.id);
      if (focus && !isFr) return;
      if (!focus && r.id !== MAP_STATE.regionId) return;
      s += '<text class="geo-cell-lbl' + (isFr ? " focus" : " sel") + '" x="' + c.x + '" y="' + c.y + '" dy="0.34em" style="font-size:' + f1(fs) + 'px">' + esc(r.name) + '</text>';
    });
    s += '</svg>';
    if (!n) s += '<p class="hint geo-nomap">Aucune région viticole n’est cartographiée pour ce pays : utilisez la liste à droite.</p>';
    else if (!focus) s += '<p class="geo-map-note">Survolez les zones viticoles pour les nommer, cliquez pour ouvrir la région.</p>';
    return s;
  }

  // Niveau région : sous-régions (formes schématiques) ou appellation du vin
  function renderMapRegion(){
    const co = curCountry(), rg = curRegion(); if (!co || !rg) return "";
    const sub = subFor(co.id, rg.id);
    const focus = isWineFocus();
    const aocNorm = norm(MAP_STATE.aoc);
    if (sub && sub.vb){
      const zn = sub.zones, act = activeZone(sub, aocNorm);
      const vb = sub.vb.split(" ");
      let s = '<svg class="geo-svg geo-region-svg' + (focus ? " focus" : "") + '" viewBox="' + sub.vb + '" role="img" aria-label="Sous-régions — ' + esc(rg.name) + '">';
      s += '<rect class="geo-region-bg" x="4" y="4" width="' + (parseInt(vb[2], 10) - 8) + '" height="' + (parseInt(vb[3], 10) - 8) + '" rx="18"/>';
      zn.forEach(function(z){
        if (typeof z.x !== "number") return;
        const isAct = !!(act && act.id === z.id), sel = MAP_STATE.zone === z.id;
        let cls = "geo-zone", attrs = "";
        if (focus){
          if (isAct){ cls += " on" + (sel ? " sel" : ""); attrs = ' data-geo-zone="' + z.id + '" tabindex="0" role="button" aria-label="' + esc(z.name) + '"'; }
          else cls += " off";
        } else {
          cls += (sel ? " sel" : "") + (isAct ? " on" : "");
          attrs = ' data-geo-zone="' + z.id + '" tabindex="0" role="button" aria-label="' + esc(z.name) + '"';
        }
        s += '<path class="' + cls + '" d="' + blobPath(z.x, z.y, z.rx, z.ry, hash(z.id)) + '"' + attrs + '><title>' + esc(z.name) + '</title></path>';
      });
      zn.forEach(function(z){
        if (typeof z.x !== "number") return;
        const isAct = !!(act && act.id === z.id), sel = MAP_STATE.zone === z.id;
        if (focus && !isAct) return;
        const parts = String(z.name).split(" — ");
        if (parts.length > 1){
          s += '<text class="geo-zone-lbl' + (sel ? " sel" : "") + '" x="' + z.x + '" y="' + (z.y - 3) + '">' + esc(parts[0]) + '</text>';
          s += '<text class="geo-zone-lbl geo-zone-lbl-sub' + (sel ? " sel" : "") + '" x="' + z.x + '" y="' + (z.y + 9) + '">' + esc(parts.slice(1).join(" — ")) + '</text>';
        } else {
          s += '<text class="geo-zone-lbl' + (sel ? " sel" : "") + '" x="' + z.x + '" y="' + (z.y + 1) + '">' + esc(z.name) + '</text>';
        }
      });
      s += '</svg>';
      if (focus && !act && MAP_STATE.aoc) s += '<p class="geo-map-note">🍷 « ' + esc(MAP_STATE.aoc) + ' » ne correspond à aucune sous-région répertoriée.</p>';
      return s;
    }
    const list = rg.aocs.slice().sort(function(a, b){ return a.name.localeCompare(b.name, "fr"); });
    if (focus){
      const cur = MAP_STATE.aoc ? list.filter(function(a){ return norm(a.name) === aocNorm; })[0] || null : null;
      const name = cur ? cur.name : (MAP_STATE.aoc || "");
      if (!name) return '<div class="geo-focus-panel"><span class="geo-focus-kicker">Région viticole</span><b class="geo-focus-aoc">' + esc(rg.name) + '</b><span class="geo-focus-level">' + list.length + ' AOC référencées</span><p>Aucune appellation n’est renseignée pour ce vin : choisissez une AOC dans la liste ou explorez librement.</p></div>';
      return '<div class="geo-focus-panel"><span class="geo-focus-kicker">Appellation de votre vin</span><b class="geo-focus-aoc">' + esc(name) + '</b>'
        + (cur && cur.level ? '<span class="geo-focus-level">' + esc(cur.level) + '</span>' : (!cur ? '<span class="geo-focus-level">hors référentiel</span>' : ""))
        + (cur && cur.desc ? '<p>' + esc(cur.desc) + '</p>' : "") + '</div>';
    }
    if (!list.length) return '<p class="hint">Aucune AOC référencée pour cette région.</p>';
    let s = '<div class="geo-cloud" role="list">';
    list.forEach(function(a){
      const on = aocNorm && norm(a.name) === aocNorm;
      s += '<button type="button" class="geo-cloud-item' + (on ? " on" : "") + '" data-geo-aoc="' + esc(a.name) + '" role="listitem">' + esc(a.name) + (a.level ? ' <small>' + esc(a.level) + '</small>' : "") + '</button>';
    });
    return s + '</div>';
  }

  function renderSide(){
    const co = curCountry(), rg = curRegion();
    const lvl = MAP_STATE.level, focus = isWineFocus();
    let h = "";
    if (lvl === "world"){
      h += '<h4>🌍 Régions du monde</h4><p class="hint">' + idx.countries.length + ' pays producteurs répertoriés. Cliquez un pays sur la carte ou dans la liste.</p><div class="geo-list">';
      idx.countries.slice().sort(function(a, b){ return a.name.localeCompare(b.name, "fr"); }).forEach(function(c){
        h += '<button type="button" class="geo-pick-row" data-geo-country="' + c.id + '"><b>' + esc(c.name) + '</b><span class="geo-pick-meta">' + c.regions.length + ' région' + (c.regions.length > 1 ? "s" : "") + ' · ' + c.nbAocs + ' AOC</span><small>' + esc(c.desc) + '</small></button>';
      });
      h += '</div>';
    } else if (lvl === "country" && co && focus){
      const fr = focusRegion();
      if (fr){
        h += '<span class="geo-focus-kicker">🎯 Région de votre vin</span>';
        h += '<div class="geo-focus-card"><b>' + esc(fr.name) + '</b><small>' + esc(co.name) + ' · ' + fr.aocs.length + ' AOC</small><p>' + esc(fr.desc) + '</p><div class="geo-focus-actions"><button type="button" class="btn btn-primary btn-sm" data-geo-region="' + fr.id + '">Voir la région →</button></div></div>';
        if (MAP_STATE.aoc){
          const curAoc = fr.aocs.filter(function(a){ return norm(a.name) === norm(MAP_STATE.aoc); })[0];
          h += '<p class="geo-current-aoc">🍷 <b>' + esc(MAP_STATE.aoc) + '</b><span>' + (curAoc ? 'Appellation de votre vin' + (curAoc.level ? " · " + esc(curAoc.level) : "") : 'Appellation de votre vin — hors référentiel') + '</span></p>';
        }
      } else {
        h += '<h4>' + esc(co.name) + '</h4><p class="geo-region-desc">' + esc(co.desc) + '</p>';
        h += '<div class="geo-focus-card"><b>Région non renseignée</b><p>Ce vin n’a pas de région viticole : la carte ne met donc aucune zone en avant.</p></div>';
      }
      h += '<button type="button" class="geo-link geo-explore-link" data-geo-explore="1">🧭 Explorer librement les ' + co.regions.length + ' régions de ' + esc(co.name) + '</button>';
    } else if (lvl === "country" && co){
      if (MAP_STATE.wineMode) h += '<button type="button" class="geo-back-wine" data-geo-focus="1">🎯 Revenir à la région de mon vin</button>';
      h += '<h4>' + esc(co.name) + '</h4><p class="geo-region-desc">' + esc(co.desc) + '</p><p class="hint">' + co.regions.length + ' région' + (co.regions.length > 1 ? "s" : "") + ' viticole' + (co.regions.length > 1 ? "s" : "") + ' · ' + co.nbAocs + ' AOC. Cliquez une zone sur la carte ou une région ci-dessous.</p><div class="geo-list">';
      co.regions.forEach(function(r){
        h += '<button type="button" class="geo-pick-row' + (r.id === MAP_STATE.regionId ? " on" : "") + '" data-geo-region="' + r.id + '"' + (hasCell(co.id, r.id) ? "" : ' data-nocell="1"') + '><b>' + esc(r.name) + '</b><span class="geo-pick-meta">' + r.aocs.length + ' AOC</span><small>' + esc(r.desc) + '</small></button>';
      });
      h += '</div>';
    } else if (lvl === "region" && co && rg){
      const sub = subFor(co.id, rg.id);
      const aocNorm = norm(MAP_STATE.aoc);
      const act = activeZone(sub, aocNorm);
      if (focus) h += '<span class="geo-focus-kicker">📍 Région de votre vin</span>';
      else if (MAP_STATE.wineMode) h += '<button type="button" class="geo-back-wine" data-geo-focus="1">🎯 Revenir à la région de mon vin</button>';
      h += '<h4>' + esc(rg.name) + ' <small class="geo-in">' + esc(co.name) + '</small></h4><p class="geo-region-desc">' + esc(rg.desc) + '</p>';
      let filt = null;
      if (sub && sub.zones && sub.zones.length > 1){
        // Mode vin : seule la sous-région qui correspond à l'AOC est proposée (les autres restent en repère)
        let shown = sub.zones;
        if (focus) shown = act ? [act] : [];
        else if (MAP_STATE.zone) filt = sub.zones.filter(function(x){ return x.id === MAP_STATE.zone; })[0] || null;
        if (shown.length){
          h += '<div class="geo-zones" role="group" aria-label="Sous-régions">';
          shown.forEach(function(z){
            const sel = MAP_STATE.zone === z.id || (focus && act && act.id === z.id);
            h += '<button type="button" class="geo-zone-chip' + (sel ? " on" : "") + '" data-geo-zone="' + z.id + '" title="' + esc(z.desc || "") + '">' + esc(z.name) + '</button>';
          });
          h += '</div>';
        }
        const z = filt || (focus ? act : null);
        if (z) h += '<p class="geo-zone-desc">📍 <b>' + esc(z.name) + '</b> — ' + esc(z.desc || "") + '</p>';
        if (!focus && MAP_STATE.zone && sub) h += '<p class="hint">Filtre « ' + esc(MAP_STATE.zone) + ' ». <button type="button" class="geo-link" data-geo-zone="">Tout afficher</button></p>';
      }
      let aocs = rg.aocs.slice();
      if (filt) aocs = aocs.filter(function(a){ return zoneOfAoc({ zones: [filt] }, a.name) != null; });
      aocs.sort(function(a, b){ return a.name.localeCompare(b.name, "fr"); });
      const curAoc = MAP_STATE.aoc ? aocs.filter(function(a){ return norm(a.name) === aocNorm; })[0] : null;
      if (MAP_STATE.aoc && !curAoc && !filt){
        h += '<p class="geo-current-aoc">🍷 <b>' + esc(MAP_STATE.aoc) + '</b><span>' + (focus ? "Appellation de votre vin — hors liste référencée." : "Appellation sélectionnée — hors liste référencée.") + '</span></p>';
      }
      const aocRow = function(a){
        const on = aocNorm && norm(a.name) === aocNorm;
        return '<button type="button" class="geo-aoc-row' + (on ? " on" : "") + (a.custom ? " custom" : "") + '" data-geo-aoc="' + esc(a.name) + '"><span class="geo-aoc-head"><b>' + esc(a.name) + '</b>' + (a.level ? '<span class="geo-level">' + esc(a.level) + '</span>' : "") + '</span><span class="geo-aoc-desc">' + esc(a.desc || "") + '</span></button>';
      };
      if (focus){
        // Mode vin : l'AOC du vin d'abord ; le reste de la liste est replié pour ne pas surcharger
        const cur = curAoc || (MAP_STATE.aoc ? { name: MAP_STATE.aoc, level: "", desc: "", custom: true } : null);
        if (cur){
          h += '<div class="geo-aoc-list geo-aoc-focus">' + aocRow(cur) + '</div>';
        } else if (aocs.length){
          h += '<p class="hint">Aucune appellation n’est renseignée pour ce vin.</p>';
        }
        const others = aocs.filter(function(a){ return !MAP_STATE.aoc || norm(a.name) !== aocNorm; });
        if (others.length){
          h += '<details class="geo-more"><summary>Voir les ' + others.length + ' autre' + (others.length > 1 ? "s" : "") + ' AOC de ' + esc(rg.name) + '</summary><div class="geo-aoc-list">';
          others.forEach(function(a){ h += aocRow(a); });
          h += '</div></details>';
        }
        h += '<button type="button" class="geo-link geo-explore-link" data-geo-explore="1">🧭 Explorer toutes les AOC de ' + esc(rg.name) + '</button>';
      } else {
        h += '<div class="geo-aoc-list">';
        aocs.forEach(function(a){ h += aocRow(a); });
        if (!aocs.length) h += '<p class="hint">Aucune AOC dans cette sous-région.</p>';
        h += '</div>';
      }
    }
    return h;
  }

  function renderOrigin(){
    const m = document.getElementById("originModal"); if (!m || m.hidden) return;
    const map = document.getElementById("originMap"), side = document.getElementById("originSide"), pick = document.getElementById("originPickBtn");
    renderCrumbs();
    const t = document.getElementById("originTitle");
    if (t){
      const curCo = MAP_STATE.countryId ? idx.byId[MAP_STATE.countryId] : null;
      const curRg = MAP_STATE.regionId ? idx.regionByKey[MAP_STATE.countryId + ":" + MAP_STATE.regionId] : null;
      let nm = MAP_STATE.aoc || (curRg && curRg.name) || (curCo && curCo.name) || "";
      if (isWineFocus()) nm = (curRg && curRg.name) || (curCo && curCo.name) || "";
      t.textContent = nm ? "🌍 Origine — " + nm : "🌍 Origine du vin";
    }
    const vn = document.getElementById("originWine");
    if (vn) vn.textContent = MAP_STATE.wineName ? "🍷 " + MAP_STATE.wineName + (MAP_STATE.wineAoc ? " · " + MAP_STATE.wineAoc : "") : "";
    if (map) map.innerHTML = MAP_STATE.level === "world" ? renderMapWorld() : MAP_STATE.level === "country" ? renderMapCountry() : renderMapRegion();
    if (side) side.innerHTML = renderSide();
    const hint = document.getElementById("originHint");
    if (hint) hint.textContent = isWineFocus() ? "🍷 Seule la région de votre vin est proposée sur la carte. L’exploration libre reste accessible depuis le panneau de droite." : (MAP_STATE.onPick ? "🌍 Cliquez une zone du pays, puis une sous-région ou une AOC dans la liste, et validez avec « Choisir »." : "🌍 Monde → pays → région → AOC : cliquez pour explorer, ou utilisez les listes à droite.");
    if (pick) pick.hidden = !MAP_STATE.onPick || MAP_STATE.level === "world";
    if (pick) pick.textContent = MAP_STATE.level === "country" ? "✓ Choisir ce pays" : "✓ Choisir cette origine";
    m.classList.toggle("is-focus", isWineFocus());
  }

  // Interactions (délégation d'événements une seule fois)
  document.addEventListener("click", function(ev){
    const m = document.getElementById("originModal"); if (!m || m.hidden) return;
    const t = ev.target.closest ? ev.target.closest("[data-geo-level],[data-geo-country],[data-geo-region],[data-geo-zone],[data-geo-aoc],[data-geo-zoom],[data-geo-focus],[data-geo-explore],#originClose,#originPickBtn,.origin-close,.origin-scrim") : null;
    if (!t) return;
    if (t.id === "originClose" || t.classList.contains("origin-close") || t.classList.contains("origin-scrim")){ closeOrigin(); return; }
    if (t.id === "originPickBtn"){ pickOrigin(); return; }
    if (t.dataset.geoExplore){ exploreAll(); return; }
    if (t.dataset.geoFocus){ returnToWine(); return; }
    if (t.dataset.geoZoom){ MAP_STATE.zoom = t.dataset.geoZoom; renderOrigin(); return; }
    if (t.dataset.geoLevel){ if (t.dataset.geoLevel === "country" && MAP_STATE.countryId) goto("country", MAP_STATE.countryId); else if (t.dataset.geoLevel === "region" && MAP_STATE.regionId) goto("region", MAP_STATE.countryId, MAP_STATE.regionId); else goto("world"); return; }
    if (t.dataset.geoCountry){ goto("country", t.dataset.geoCountry); return; }
    if (t.dataset.geoRegion !== undefined && t.dataset.geoRegion !== ""){ goto("region", MAP_STATE.countryId, t.dataset.geoRegion); return; }
    if (t.dataset.geoZone !== undefined){ MAP_STATE.zone = t.dataset.geoZone || ""; renderOrigin(); return; }
    if (t.dataset.geoAoc !== undefined && t.dataset.geoAoc !== ""){ MAP_STATE.aoc = t.dataset.geoAoc; renderOrigin(); const row = document.querySelector("#originSide .geo-aoc-row.on"); if (row && row.scrollIntoView) row.scrollIntoView({ block: "nearest" }); return; }
  });
  // Clavier : Entrée / Espace sur les zones SVG actives
  document.addEventListener("keydown", function(ev){
    if (ev.key === "Escape" && MAP_STATE.open){ closeOrigin(); return; }
    if (ev.key !== "Enter" && ev.key !== " ") return;
    const m = document.getElementById("originModal"); if (!m || m.hidden) return;
    const t = ev.target;
    if (t && t.closest && t.closest("#originModal") && t.matches && t.matches(".geo-cell[data-geo-region],.geo-zone[data-geo-zone]")){ ev.preventDefault(); t.dispatchEvent(new MouseEvent("click", { bubbles: true })); }
  });
  // ---------- Export ----------
  window.Geo = {
    refresh: function(customAocs){ buildIndex(customAocs || []); },
    countries: function(){ return idx.countries; },
    country: function(id){ return idx.byId[id] || null; },
    regionsOf: function(countryId){ const c = idx.byId[countryId]; return c ? c.regions : []; },
    region: function(key){ return idx.regionByKey[key] || null; },
    regionOf: function(countryId, regionIdOrName){ return regionByAny(countryId, regionIdOrName); },
    aocsOf: function(countryId, regionId){ const r = regionByAny(countryId, regionId); return r ? r.aocs : []; },
    searchCountries: searchCountries, searchRegions: searchRegions, searchAocs: searchAocs, detect: detect,
    resolveOrigin: resolveOrigin, findAoc: findAocByName, findCountry: findCountry,
    subFor: subFor, zoneOfAoc: zoneOfAoc, norm: norm,
    openOrigin: openOrigin, closeOrigin: closeOrigin, goto: goto,
    state: MAP_STATE
  };
})();
