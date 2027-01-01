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
  // Monde : vrais tracés des pays (simplemaps). Pays : découpage administratif réel (admin-1)
  // en fond, régions viticoles en pastilles. Niveau région : zones viticoles réelles (contours et
  // polygones, ou marqueurs et libellés) ou liste d'AOC quand la région n'a pas de carte.
  // Mode « vin » (ouvert depuis le stock) : seule la zone du vin est mise en avant ;
  // l'exploration libre de toutes les zones reste accessible par un bouton dédié.
  const MAP_STATE = { open: false, level: "world", zoom: "world", countryId: "", regionId: "", adminId: "", aoc: "", zone: "", wineName: "", wine: null, wineAoc: "", wineRegionId: "", wineMode: false, explore: false, onPick: null };
  const WORLD = MAPS.world || { vb: "0 12 1000 400", land: "", byId: {}, center: {} };
  const ADMIN = MAPS.admin || {};
  const REGPOS = MAPS.regPos || {};
  const EUROPE_SMALL = ["belgique","luxembourg","suisse","autriche","slovenie","croatie","slovaquie","tchequie","hongrie","moldavie","serbie","macedoine","montenegro","liban","israel","chypre","georgie"];
  const EUROPE_IDS = ["france","italie","espagne","portugal","allemagne","autriche","suisse","belgique","luxembourg","royaume-uni","grece","hongrie","roumanie","bulgarie","croatie","slovenie","slovaquie","tchequie","moldavie","serbie","macedoine","ukraine","montenegro","chypre"];
  const EUROPE_NEAR = ["liban","israel","turquie","maroc","tunisie","georgie"];
  const SEP = '<span class="geo-sep">›</span>';

  // ---------- Découpage admin-1 (zones des pays) ----------
  function adminOf(countryId){ return ADMIN[countryId] || null; }
  function unitsOf(countryId){ const ad = adminOf(countryId); return ad && ad.units ? ad.units : []; }
  const UNIT_INDEX = {};
  function regionUnits(countryId, regionId){
    let m = UNIT_INDEX[countryId];
    if (!m){
      m = {};
      unitsOf(countryId).forEach(function(u){ (u.regions || []).forEach(function(rid){ (m[rid] = m[rid] || []).push(u); }); });
      UNIT_INDEX[countryId] = m;
    }
    return m[regionId] || [];
  }
  function hasRegion(countryId, regionId){ return regionUnits(countryId, regionId).length > 0; }
  function regPosOf(countryId, regionId){ const m = REGPOS[countryId]; const p = m && m[regionId]; return p && p.length === 2 ? p : null; }
  function vbSize(vb){ const p = String(vb || "").trim().split(/[\s,]+/); return { w: parseFloat(p[2]) || 1000, h: parseFloat(p[3]) || 1000 }; }

  function curCountry(){ return idx.byId[MAP_STATE.countryId] || null; }
  function curRegion(){ return idx.regionByKey[MAP_STATE.countryId + ":" + MAP_STATE.regionId] || null; }
  function isWineFocus(){ return !!MAP_STATE.wineMode && !MAP_STATE.explore; }
  function focusRegion(){ return isWineFocus() && MAP_STATE.regionId ? curRegion() : null; }
  function zoneMatch(z, aocNorm){
    if (!aocNorm) return false;
    try { return new RegExp(z.match).test(aocNorm); } catch(e){ return false; }
  }
  // première sous-région qui correspond à l'AOC (comme à l'affichage : une AOC n'appartient qu'à une zone)
  function activeZone(sub, aocNorm){
    if (!sub || !sub.zones || !aocNorm) return null;
    for (let i = 0; i < sub.zones.length; i++){ if (zoneMatch(sub.zones[i], aocNorm)) return sub.zones[i]; }
    return null;
  }
  function wineLevel(){
    if (!MAP_STATE.countryId) return "world";
    if (MAP_STATE.regionId){
      const sub = subFor(MAP_STATE.countryId, MAP_STATE.regionId);
      // région cartographiée par ses propres zones (contours réels) : on ouvre directement le niveau région
      if (sub && sub.vb) return "region";
      // région sans zone cartographiée (ajout perso, donnée manquante) : on ouvre directement le niveau région
      if (!hasRegion(MAP_STATE.countryId, MAP_STATE.regionId)) return "region";
    }
    return "country";
  }

  // Remet la carte et les listes en haut (ouverture, changement de niveau) : sur mobile, .origin-body est la zone qui défile.
  function resetOriginScroll(){
    const m = document.getElementById("originModal"); if (!m) return;
    [".origin-body", ".origin-side", ".origin-map"].forEach(function(sel){ const el = m.querySelector(sel); if (el) el.scrollTop = 0; });
  }
  function openOrigin(origin, opts){
    opts = opts || {};
    const o = resolveOrigin(origin || {});
    MAP_STATE.countryId = o.country ? o.country.id : ""; MAP_STATE.regionId = o.region ? o.region.id : "";
    MAP_STATE.wineRegionId = MAP_STATE.regionId; MAP_STATE.adminId = "";
    MAP_STATE.aoc = o.aoc || ""; MAP_STATE.wineAoc = o.aoc || "";
    MAP_STATE.wineName = opts.wineName || (origin && origin.name) || ""; MAP_STATE.wine = origin && origin.name ? origin : null;
    MAP_STATE.onPick = opts.onPick || null; MAP_STATE.zoom = "world"; MAP_STATE.zone = "";
    MAP_STATE.wineMode = !opts.onPick && !!(o.country || o.region);
    MAP_STATE.explore = false;
    MAP_STATE.level = MAP_STATE.wineMode ? wineLevel() : (MAP_STATE.regionId ? "region" : (MAP_STATE.countryId ? "country" : "world"));
    const m = document.getElementById("originModal"); if (!m) return;
    m.hidden = false; MAP_STATE.open = true;
    document.body.classList.add("no-scroll");
    resetOriginScroll();
    renderOrigin();
    const c = m.querySelector(".origin-close"); if (c) c.focus();
  }
  function closeOrigin(){
    const m = document.getElementById("originModal"); if (m) m.hidden = true;
    MAP_STATE.open = false; if (!document.querySelector(".fiche-modal:not([hidden]), .web-modal:not([hidden]), .wish-modal:not([hidden])")) document.body.classList.remove("no-scroll");
  }
  function goto(level, countryId, regionId, zone){
    if (level === "world"){ MAP_STATE.level = "world"; MAP_STATE.countryId = ""; MAP_STATE.regionId = ""; MAP_STATE.adminId = ""; MAP_STATE.zone = ""; }
    else if (level === "country"){
      const cid = countryId || MAP_STATE.countryId;
      if (cid !== MAP_STATE.countryId) MAP_STATE.adminId = "";
      MAP_STATE.level = "country"; MAP_STATE.countryId = cid; MAP_STATE.zone = "";
      if (isWineFocus()){ MAP_STATE.regionId = MAP_STATE.wineRegionId || ""; if (MAP_STATE.wineAoc) MAP_STATE.aoc = MAP_STATE.wineAoc; }
      else MAP_STATE.regionId = "";
    }
    else if (level === "region"){
      MAP_STATE.level = "region"; MAP_STATE.regionId = regionId || MAP_STATE.regionId || (isWineFocus() ? MAP_STATE.wineRegionId : "") || MAP_STATE.regionId; MAP_STATE.zone = zone || "";
    }
    resetOriginScroll();
    renderOrigin();
  }
  // Quitte le focus « vin » pour explorer toutes les zones du pays
  function exploreAll(){
    if (!MAP_STATE.wineMode) return;
    MAP_STATE.explore = true; MAP_STATE.regionId = ""; MAP_STATE.zone = ""; MAP_STATE.adminId = "";
    MAP_STATE.level = MAP_STATE.countryId ? "country" : "world";
    resetOriginScroll();
    renderOrigin();
  }
  // Revient sur la zone / l'AOC du vin
  function returnToWine(){
    if (!MAP_STATE.wineMode) return;
    MAP_STATE.explore = false; MAP_STATE.aoc = MAP_STATE.wineAoc; MAP_STATE.zone = ""; MAP_STATE.adminId = "";
    MAP_STATE.regionId = MAP_STATE.wineRegionId || "";
    MAP_STATE.level = wineLevel();
    resetOriginScroll();
    renderOrigin();
  }
  // Exploration : sélectionne une zone (unité admin-1) ; un second clic la désélectionne
  function selectAdmin(id){
    MAP_STATE.adminId = (MAP_STATE.adminId === id) ? "" : (id || "");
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
      h += '<button type="button" class="geo-crumb geo-crumb-anchor" data-geo-focus="1" title="Revenir à la zone de ce vin">🍷 ' + esc(MAP_STATE.wineName || "Mon vin") + '</button>';
      if (co) h += SEP + '<button type="button" class="geo-crumb' + (MAP_STATE.level === "region" ? "" : " on") + '" data-geo-level="country">' + esc(co.name) + '</button>';
      if (co && rg && MAP_STATE.level === "region") h += SEP + '<button type="button" class="geo-crumb on" data-geo-level="region">' + esc(rg.name) + '</button>';
      if (MAP_STATE.aoc) h += SEP + '<span class="geo-crumb-cur">' + esc(MAP_STATE.aoc) + '</span>';
      bc.innerHTML = h; return;
    }
    h += '<button type="button" class="geo-crumb' + (MAP_STATE.level === "world" ? " on" : "") + '" data-geo-level="world">🌍 Monde</button>';
    if (co || MAP_STATE.level !== "world") h += SEP + '<button type="button" class="geo-crumb' + (MAP_STATE.level === "country" ? " on" : "") + '" data-geo-level="country">' + esc(co ? co.name : "Pays") + '</button>';
    const su = (co && MAP_STATE.adminId && MAP_STATE.level !== "world") ? unitsOf(co.id).filter(function(u){ return u.id === MAP_STATE.adminId; })[0] || null : null;
    if (su) h += SEP + '<span class="geo-crumb geo-crumb-unit' + (MAP_STATE.level === "country" && !rg ? " on" : "") + '">' + esc(su.name) + '</span>';
    if (rg) h += SEP + '<button type="button" class="geo-crumb' + (MAP_STATE.level === "region" && !MAP_STATE.zone ? " on" : "") + '" data-geo-level="region">' + esc(rg.name) + '</button>';
    if (rg && MAP_STATE.aoc) h += SEP + '<span class="geo-crumb-cur">🍷 ' + esc(MAP_STATE.aoc) + '</span>';
    bc.innerHTML = h;
  }

  // Monde : vrais tracés des pays ; les 41 pays viticoles sont colorés et cliquables
  function renderMapWorld(){
    const W = WORLD, euro = MAP_STATE.zoom === "europe";
    const vb = (euro && W.vbEurope) ? W.vbEurope : W.vb;
    const sz = vbSize(vb);
    let s = '<svg class="geo-svg geo-world' + (euro ? " euro" : "") + '" viewBox="' + vb + '" role="img" aria-label="Carte du monde des pays producteurs">';
    s += '<path class="geo-land" d="' + W.land + '"/>';
    idx.countries.forEach(function(c){
      const d = W.byId[c.id]; if (!d) return;
      s += '<path class="geo-country' + (c.id === MAP_STATE.countryId ? " on" : "") + '" data-geo-country="' + c.id + '" d="' + d + '"><title>' + esc(c.name) + ' — ' + c.regions.length + ' région' + (c.regions.length > 1 ? "s" : "") + ', ' + c.nbAocs + ' AOC</title></path>';
    });
    const pinR = euro ? sz.w * 0.0065 : sz.w * 0.0038;
    const lblFs = euro ? sz.w * 0.0125 : sz.w * 0.011;
    idx.countries.forEach(function(c){
      const p = W.center[c.id]; if (!p) return;
      const small = EUROPE_SMALL.indexOf(c.id) >= 0;
      if (!euro && small) return;
      if (euro && !(EUROPE_IDS.indexOf(c.id) >= 0 || EUROPE_NEAR.indexOf(c.id) >= 0)) return;
      s += '<circle class="geo-pin' + (c.id === MAP_STATE.countryId ? " on" : "") + '" data-geo-country="' + c.id + '" cx="' + f1(p[0]) + '" cy="' + f1(p[1]) + '" r="' + f1(Math.max(1.2, pinR)) + '" style="stroke-width:' + f1(Math.max(0.5, pinR * 0.28)) + 'px"><title>' + esc(c.name) + '</title></circle>';
      if (euro) s += '<text class="geo-pin-lbl" x="' + f1(p[0] + Math.max(1.2, pinR) * 1.9) + '" y="' + f1(p[1] + lblFs * 0.34) + '" style="font-size:' + f1(lblFs) + 'px;stroke-width:' + f1(lblFs * 0.3) + 'px">' + esc(c.name) + '</text>';
    });
    s += '</svg>';
    s += '<div class="geo-zoom"><button type="button" class="geo-zoom-btn' + (!euro ? " on" : "") + '" data-geo-zoom="world">🌍 Monde</button><button type="button" class="geo-zoom-btn' + (euro ? " on" : "") + '" data-geo-zoom="europe">🇪🇺 Europe</button></div>';
    return s;
  }

  // Place les noms des zones viticoles sans chevauchement ; un nom qui ne tient pas est omis (il s'affiche au clic sur la zone)
  function placeUnitLabels(items, f, w, h){
    const lh = f * 1.5, pad = f * 0.28, placed = [];
    const overlap = function(a, b){ return !(a.x1 >= b.x2 || a.x2 <= b.x1 || a.y1 >= b.y2 || a.y2 <= b.y1); };
    return items.map(function(u){
      const lab = String(u.name || "");
      if (!lab) return null;
      const tw = Math.max(f * 0.8, lab.length * f * 0.68);
      const x = u.lx, y = u.ly, dy = f * 0.35;
      const cands = [
        ["middle", x, y + dy],
        ["middle", x, y - f * 0.3],
        ["middle", x, y + f * 1.3],
        ["start", x + f * 0.25, y + dy],
        ["end", x - f * 0.25, y + dy]
      ];
      let best = null, bestScore = Infinity;
      for (let i = 0; i < cands.length; i++){
        const c = cands[i];
        const x1 = c[0] === "start" ? c[1] : c[0] === "end" ? c[1] - tw : c[1] - tw / 2;
        const rc = { x1: x1 - pad, x2: x1 + tw + pad, y1: c[2] - lh + f * 0.3, y2: c[2] + f * 0.3 };
        let score = i * 0.4;
        for (let k = 0; k < placed.length; k++){ if (overlap(rc, placed[k])) score += 10; }
        if (rc.x1 < 0 || rc.x2 > w) score += 10;
        if (rc.y1 < 0 || rc.y2 > h) score += 10;
        if (score < bestScore){ bestScore = score; best = { anchor: c[0], x: c[1], y: c[2], label: lab, rc: rc }; }
        if (bestScore < 0.5) break;
      }
      if (!best || bestScore >= 10) return null;
      placed.push(best.rc);
      return { anchor: best.anchor, x: best.x, y: best.y, label: best.label };
    });
  }

  // Place les libellés des pastilles : sous, au-dessus, à droite, à gauche… sans se chevaucher ni passer sur un point
  function placeMarkerLabels(items, fs, w, h){
    const r = Math.max(3, fs * 0.34), lfs = fs * 0.9, lh = lfs * 1.45, pad = lfs * 0.22;
    const placed = items.map(function(it){ return { x1: it.x - r - pad, x2: it.x + r + pad, y1: it.y - r - pad, y2: it.y + r + pad }; });
    const overlap = function(a, b){ return !(a.x1 >= b.x2 || a.x2 <= b.x1 || a.y1 >= b.y2 || a.y2 <= b.y1); };
    const rectOf = function(anchor, x, y, tw){
      const x1 = anchor === "start" ? x : anchor === "end" ? x - tw : x - tw / 2;
      return { x1: x1 - pad, x2: x1 + tw + pad, y1: y - lh * 0.8, y2: y + lh * 0.2 };
    };
    return items.map(function(it, idx){
      const lab = it.label == null ? "" : String(it.label);
      if (!lab) return null;
      const tw = Math.max(lfs, lab.length * lfs * 0.57);
      const dx = r + lfs * 0.4, dy = r + lfs * 0.72;
      const cands = [
        ["middle", it.x, it.y + dy],
        ["middle", it.x, it.y - r - lfs * 0.3],
        ["start", it.x + dx, it.y + lfs * 0.28],
        ["end", it.x - dx, it.y + lfs * 0.28],
        ["start", it.x + r + lfs * 0.15, it.y + dy],
        ["end", it.x - r - lfs * 0.15, it.y + dy],
        ["start", it.x + r + lfs * 0.15, it.y - r - lfs * 0.3],
        ["end", it.x - r - lfs * 0.15, it.y - r - lfs * 0.3]
      ];
      let best = cands[0], bestScore = Infinity;
      for (let i = 0; i < cands.length; i++){
        const c = cands[i], rc = rectOf(c[0], c[1], c[2], tw);
        let score = i * 0.05;
        for (let k = 0; k < placed.length; k++){ if (k !== idx && overlap(rc, placed[k])) score += 10; }
        if (rc.x1 < 0 || rc.x2 > w) score += 12;
        if (rc.y1 < 0 || rc.y2 > h) score += 12;
        if (score < bestScore){ bestScore = score; best = c; }
        if (score < 0.5) break;
      }
      if (bestScore >= 10) return null; // pas de place libre : le point reste seul (infobulle + liste à droite)
      placed.push(rectOf(best[0], best[1], best[2], tw));
      return { anchor: best[0], x: best[1], y: best[2] };
    });
  }

  // Place les libellés des zones viticoles (polygones et marqueurs) sans chevauchement.
  // Renvoie un tableau parallèle à zones : { z, anchor, x, y, sel } pour chaque zone libellée, sinon null.
  // En mode focus, seul le libellé de la zone active est placé (jamais celui du catch-all « whole »).
  // Hors focus : la zone active ou sélectionnée d'abord (toujours libellée), puis les polygones dans
  // l'ordre du tableau, puis les marqueurs ; un libellé sans place libre est omis (infobulle + liste à droite).
  function placeZoneLabels(zones, act, focus, W, H){
    const f = 9, lh = f * 1.2, pad = 1.5;
    const placed = [], out = zones.map(function(){ return null; });
    const overlap = function(a, b){ return !(a.x1 >= b.x2 || a.x2 <= b.x1 || a.y1 >= b.y2 || a.y2 <= b.y1); };
    const isDot = function(z){ return !z.d && !z.whole; };
    const dotR = function(z){ return typeof z.r === "number" && z.r > 0 ? z.r : 4; };
    const rectOf = function(anchor, x, y, tw){
      const x1 = anchor === "start" ? x : anchor === "end" ? x - tw : x - tw / 2;
      return { x1: x1 - pad, x2: x1 + tw + pad, y1: y - lh * 0.8 - pad, y2: y + lh * 0.2 + pad };
    };
    // Candidats testés dans l'ordre : centré sur l'ancre, au-dessus, en dessous, à droite, à gauche,
    // puis les mêmes variantes décalées vers le haut / le bas. Pour un marqueur : sous le point,
    // au-dessus du point, à droite, à gauche, puis les variantes décalées.
    const candsOf = function(z){
      const x = z.lx, y = z.ly, d = f * 0.5;
      if (isDot(z)){
        const r = dotR(z), bas = y + r + f * 0.9, haut = y - r - f * 0.35, mid = y + f * 0.35;
        return [
          ["middle", x, bas], ["middle", x, haut],
          ["start", x + r + d, mid], ["end", x - r - d, mid],
          ["start", x + r + d, bas], ["end", x - r - d, bas],
          ["start", x + r + d, haut], ["end", x - r - d, haut]
        ];
      }
      return [
        ["middle", x, y + f * 0.35], ["middle", x, y - f * 0.75], ["middle", x, y + f * 1.35],
        ["start", x + d, y + f * 0.35], ["end", x - d, y + f * 0.35],
        ["start", x + d, y - f * 0.75], ["end", x - d, y - f * 0.75],
        ["start", x + d, y + f * 1.35], ["end", x - d, y + f * 1.35]
      ];
    };
    const place = function(z, i, prio){
      const lab = String(z.name || "").trim();
      if (!lab || z.whole || typeof z.lx !== "number" || typeof z.ly !== "number" || out[i]) return;
      const tw = Math.max(f, lab.length * f * 0.56);
      const cands = candsOf(z);
      let best = null, bestRc = null, bestScore = Infinity;
      for (let c = 0; c < cands.length; c++){
        const cand = cands[c], rc = rectOf(cand[0], cand[1], cand[2], tw);
        let score = c * 0.4;
        // le point du marqueur libellé ne compte pas comme chevauchement (les autres points, si)
        for (let k = 0; k < placed.length; k++){ if (placed[k].own !== z && overlap(rc, placed[k])) score += 10; }
        if (rc.x1 < 2 || rc.x2 > W - 2 || rc.y1 < 2 || rc.y2 > H - 2) score += 10;
        if (score < bestScore){ bestScore = score; best = cand; bestRc = rc; }
        if (score === c * 0.4) break; // ni chevauchement ni débordement : les candidats suivants feraient moins bien
      }
      if (!best) return;
      if (!prio && bestScore >= 10) return; // aucune place libre : le libellé est omis
      placed.push(bestRc);
      out[i] = { z: z, anchor: best[0], x: best[1], y: best[2], sel: MAP_STATE.zone === z.id };
    };
    // Les points des marqueurs sont réservés d'abord : aucun libellé ne doit venir les recouvrir
    zones.forEach(function(z){
      if (!isDot(z) || typeof z.lx !== "number" || typeof z.ly !== "number") return;
      const r = dotR(z);
      placed.push({ x1: z.lx - r, x2: z.lx + r, y1: z.ly - r, y2: z.ly + r, own: z });
    });
    // Mode focus : uniquement la zone active (le catch-all n'a pas de libellé : tout le contour est mis en avant)
    if (focus){
      const ai = act ? zones.indexOf(act) : -1;
      if (ai >= 0) place(zones[ai], ai, true);
      return out;
    }
    const done = {};
    // Priorité 1 : zone active ou sélectionnée, toujours libellée (meilleur candidat même en cas de chevauchement)
    zones.forEach(function(z, i){ if (z.whole || done[i]) return; if ((act && act.id === z.id) || MAP_STATE.zone === z.id){ done[i] = 1; place(z, i, true); } });
    // Priorité 2 : zones polygonales, dans l'ordre du tableau (déjà triées par aire décroissante)
    zones.forEach(function(z, i){ if (!z.d || done[i]) return; done[i] = 1; place(z, i, false); });
    // Priorité 3 : marqueurs
    zones.forEach(function(z, i){ if (!isDot(z) || done[i]) return; done[i] = 1; place(z, i, false); });
    return out;
  }

  // Pastille d'une région viticole (point cliquable + libellé) dans le viewBox admin du pays
  function markerSvg(rid, x, y, fs, cls, label, place){
    const r = Math.max(3, fs * 0.34), hit = Math.max(r * 2.2, fs * 1.05);
    const lab = label == null ? "" : String(label);
    let s = '<g class="geo-marker-g' + (cls ? " " + cls : "") + '">';
    s += '<circle class="geo-marker-hit" data-geo-region="' + esc(rid) + '" cx="' + f1(x) + '" cy="' + f1(y) + '" r="' + f1(hit) + '" tabindex="0" role="button" aria-label="' + esc(lab || rid) + '"><title>' + esc(lab || rid) + '</title></circle>';
    s += '<circle class="geo-marker" cx="' + f1(x) + '" cy="' + f1(y) + '" r="' + f1(r) + '"/>';
    if (lab && place !== false){
      const px = place ? place.x : x, py = place ? place.y : y + r + fs * 0.9, an = place ? place.anchor : "middle";
      s += '<text class="geo-marker-lbl" text-anchor="' + an + '" x="' + f1(px) + '" y="' + f1(py) + '" style="font-size:' + f1(fs * 0.9) + 'px;stroke-width:' + f1(fs * 0.28) + 'px">' + esc(lab) + '</text>';
    }
    s += '</g>';
    return s;
  }

  // Carte d'un pays : unités admin-1 réelles + régions viticoles (pastilles en exploration, point en focus)
  function renderMapCountry(){
    const co = curCountry(); if (!co) return "";
    const ad = adminOf(co.id);
    if (!ad || !ad.units || !ad.units.length) return '<p class="hint">Carte indisponible pour ce pays.</p>';
    const units = ad.units, w = ad.w || 1000, h = ad.h || 1000;
    const fr = isWineFocus() ? focusRegion() : null;
    const focus = !!fr;
    const focusIds = {};
    if (fr) regionUnits(co.id, fr.id).forEach(function(u){ focusIds[u.id] = 1; });
    const selUnit = (!focus && MAP_STATE.adminId) ? units.filter(function(u){ return u.id === MAP_STATE.adminId; })[0] || null : null;
    const fs = Math.max(9, Math.round(Math.min(w, h) / 34 * 10) / 10);
    let s = '<svg class="geo-svg geo-country-svg geo-admin-svg' + (focus ? " focus" : "") + '" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Carte des zones viticoles — ' + esc(co.name) + '">';
    let nWine = 0;
    units.forEach(function(u, i){
      const nReg = (u.regions || []).length;
      const nTxt = nReg ? " — " + nReg + " région" + (nReg > 1 ? "s" : "") + " viticole" + (nReg > 1 ? "s" : "") : " — aucune région viticole";
      let cls = "geo-unit", attrs = "";
      if (focus){
        if (focusIds[u.id]){ cls += " focus-on"; attrs = ' data-geo-region="' + esc(fr.id) + '" tabindex="0" role="button" aria-label="' + esc(fr.name) + ' — ' + esc(u.name) + '"'; }
        else cls += " ghost";
      } else {
        if (nReg){ nWine++; cls += " has-wine p" + (i % 6); } else cls += " nowine";
        if (selUnit){ if (u.id === selUnit.id) cls += " on"; else if (nReg) cls += " dim"; }
        attrs = ' data-geo-admin="' + esc(u.id) + '" tabindex="0" role="button" aria-label="' + esc(u.name) + nTxt + '"';
      }
      s += '<path class="' + cls + '" fill-rule="evenodd" d="' + u.d + '"' + attrs + '><title>' + esc(u.name) + nTxt + '</title></path>';
    });
    if (!focus){
      // Libellés des zones qui contiennent des régions viticoles (la zone sélectionnée est nommée sous la carte)
      if (!selUnit){
        const wineUnits = units.filter(function(u){ return (u.regions || []).length > 0; });
        const uf = fs * 0.9;
        placeUnitLabels(wineUnits, uf, w, h).forEach(function(p){
          if (!p) return;
          s += '<text class="geo-unit-lbl" text-anchor="' + p.anchor + '" x="' + f1(p.x) + '" y="' + f1(p.y) + '" style="font-size:' + f1(uf) + 'px;stroke-width:' + f1(uf * 0.28) + 'px">' + esc(p.label) + '</text>';
        });
      }
      if (selUnit && !(selUnit.regions || []).length) s += '<text class="geo-unit-lbl sel" text-anchor="middle" x="' + f1(selUnit.lx) + '" y="' + f1(selUnit.ly) + '" dy="0.34em" style="font-size:' + f1(fs) + 'px;stroke-width:' + f1(fs * 0.28) + 'px">' + esc(selUnit.name) + '</text>';
      // Pastilles des régions viticoles de la zone sélectionnée (libellés placés sans chevauchement)
      if (selUnit){
        const items = [];
        (selUnit.regions || []).forEach(function(rid){
          const r = idx.regionByKey[co.id + ":" + rid]; if (!r) return;
          const p = regPosOf(co.id, rid); if (!p) return;
          items.push({ rid: rid, x: p[0], y: p[1], label: r.name });
        });
        const mfs = fs * (items.length > 10 ? 0.74 : items.length > 5 ? 0.84 : 1);
        const places = placeMarkerLabels(items, mfs, w, h);
        items.forEach(function(it, i){ s += markerSvg(it.rid, it.x, it.y, mfs, "sel", it.label, places[i] || false); });
      }
    } else {
      // Zone du vin : point + nom de la région viticole du vin
      const fu = regionUnits(co.id, fr.id);
      const p = regPosOf(co.id, fr.id) || (fu[0] ? [fu[0].lx, fu[0].ly] : null);
      if (p){
        const r = Math.max(4, fs * 0.3);
        s += '<circle class="geo-focus-dot" cx="' + f1(p[0]) + '" cy="' + f1(p[1]) + '" r="' + f1(r) + '"/>';
        s += '<text class="geo-unit-lbl focus" text-anchor="middle" x="' + f1(p[0]) + '" y="' + f1(p[1] + r + fs * 0.95) + '" dy="0.34em" style="font-size:' + f1(fs * 1.05) + 'px;stroke-width:' + f1(fs * 0.32) + 'px">' + esc(fr.name) + '</text>';
      }
    }
    s += '</svg>';
    if (!focus){
      if (!nWine) s += '<p class="hint geo-nomap">Aucune zone viticole cartographiée : utilisez la liste à droite.</p>';
      else if (selUnit) s += '<p class="geo-map-note">📍 ' + esc(selUnit.name) + ((selUnit.regions || []).length ? ' — cliquez une pastille pour ouvrir la région.' : ' — aucune région viticole référencée ici.') + '</p>';
      else s += '<p class="geo-map-note">Cliquez une zone pour voir ses régions viticoles (pastilles), puis une pastille pour ouvrir la région.</p>';
    }
    return s;
  }
  // Niveau région : zones viticoles réelles (contours et polygones, ou marqueurs) ou appellation du vin
  function renderMapRegion(){
    const co = curCountry(), rg = curRegion(); if (!co || !rg) return "";
    const sub = subFor(co.id, rg.id);
    const focus = isWineFocus();
    const aocNorm = norm(MAP_STATE.aoc);
    if (sub && sub.vb){
      const zn = sub.zones || [], act = activeZone(sub, aocNorm);
      const vb = String(sub.vb).trim().split(/[ ,]+/);
      const W = parseFloat(vb[2]) || 340, H = parseFloat(vb[3]) || 290;
      let s = '<svg class="geo-svg geo-region-svg' + (focus ? " focus" : "") + '" viewBox="' + esc(sub.vb) + '" role="img" aria-label="Carte des zones viticoles — ' + esc(rg.name) + '">';
      s += '<rect class="geo-region-bg" x="4" y="4" width="' + f1(W - 8) + '" height="' + f1(H - 8) + '" rx="18"/>';
      // Contour réel de la région : mis en avant quand la zone active est le catch-all « toute la région »
      s += '<path class="geo-region-outline' + (act && act.whole ? " on" : "") + '" fill-rule="nonzero" d="' + (sub.outline || "") + '"/>';
      // État d'une zone (polygone ou marqueur) : mêmes classes qu'avant ; en mode focus, seule la zone
      // active reste cliquable et focusable, les autres sont éteintes et sans data-geo-zone
      const stateOf = function(z){
        const isAct = !!(act && act.id === z.id), sel = MAP_STATE.zone === z.id;
        let cls = "";
        if (focus) cls = isAct ? " on" + (sel ? " sel" : "") : " off";
        else cls = (sel ? " sel" : "") + (isAct ? " on" : "");
        const attrs = (!focus || isAct) ? ' data-geo-zone="' + esc(z.id) + '" tabindex="0" role="button" aria-label="' + esc(z.name) + '"' : "";
        return { cls: cls, attrs: attrs };
      };
      // 1) Zones polygonales (contours réels, déjà triées par aire décroissante)
      zn.forEach(function(z){
        if (!z.d) return;
        const st = stateOf(z);
        s += '<path class="geo-zone geo-zone-poly' + st.cls + '" fill-rule="nonzero" d="' + z.d + '"' + st.attrs + '><title>' + esc(z.name) + '</title></path>';
      });
      // 2) Marqueurs (pas de polygone disponible) par-dessus les polygones ; le cercle « hit » agrandit la zone cliquable
      zn.forEach(function(z){
        if (z.d || z.whole || typeof z.lx !== "number" || typeof z.ly !== "number") return;
        const st = stateOf(z), x = f1(z.lx), y = f1(z.ly), r = (typeof z.r === "number" && z.r > 0) ? z.r : 4;
        s += '<g class="geo-zone geo-zone-dot' + st.cls + '"' + st.attrs + '>'
          + '<circle class="geo-zone-hit" cx="' + x + '" cy="' + y + '" r="' + f1(r + 7) + '"/>'
          + '<circle class="geo-zone-dotc" cx="' + x + '" cy="' + y + '" r="' + f1(r) + '"/>'
          + '<title>' + esc(z.name) + '</title></g>';
      });
      // 3) Libellés placés en JS sans chevauchement (la zone catch-all « whole » n'est jamais dessinée ni libellée)
      placeZoneLabels(zn, act, focus, W, H).forEach(function(p){
        if (!p) return;
        const z = p.z, isAct = !!(act && act.id === z.id), dot = !z.d && !z.whole;
        s += '<text class="geo-zone-lbl' + (p.sel ? " sel" : "") + (isAct ? " on" : "") + (dot ? " dot" : "") + '" text-anchor="' + p.anchor + '" x="' + f1(p.x) + '" y="' + f1(p.y) + '" style="font-size:' + (isAct || p.sel ? 10 : 9) + 'px">' + esc(z.name) + '</text>';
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
        const zu = regionUnits(co.id, fr.id);
        if (zu.length){
          h += '<p class="geo-focus-admin">🗺️ Zone sur la carte : <b>' + zu.map(function(u){ return esc(u.name); }).join(", ") + '</b></p>';
        }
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
      h += '<h4>' + esc(co.name) + '</h4><p class="geo-region-desc">' + esc(co.desc) + '</p>';
      const units = unitsOf(co.id);
      const wineUnits = units.filter(function(u){ return (u.regions || []).length > 0; });
      const noWine = units.filter(function(u){ return !(u.regions || []).length; });
      const selU = MAP_STATE.adminId ? (units.filter(function(u){ return u.id === MAP_STATE.adminId; })[0] || null) : null;
      if (wineUnits.length){
        h += '<p class="hint">' + co.regions.length + ' région' + (co.regions.length > 1 ? "s" : "") + ' viticole' + (co.regions.length > 1 ? "s" : "") + ' · ' + co.nbAocs + ' AOC réparties dans ' + wineUnits.length + ' zone' + (wineUnits.length > 1 ? "s" : "") + '. Cliquez une zone sur la carte ou ci-dessous.</p>';
        h += '<div class="geo-admin-list" role="list">';
        wineUnits.forEach(function(u){
          const on = !!(selU && selU.id === u.id);
          const nReg = (u.regions || []).length;
          h += '<div class="geo-admin-block' + (on ? " on" : "") + '" role="listitem">';
          h += '<button type="button" class="geo-admin-row' + (on ? " on" : "") + '" data-geo-admin="' + esc(u.id) + '" aria-expanded="' + (on ? "true" : "false") + '"><span class="geo-admin-head"><b>' + esc(u.name) + '</b><span class="geo-admin-count">' + nReg + ' région' + (nReg > 1 ? "s" : "") + '</span></span><span class="geo-admin-caret" aria-hidden="true">' + (on ? "▾" : "▸") + '</span></button>';
          if (on){
            h += '<div class="geo-admin-regions">';
            (u.regions || []).forEach(function(rid){
              const r = idx.regionByKey[co.id + ":" + rid]; if (!r) return;
              h += '<button type="button" class="geo-region-chip" data-geo-region="' + esc(rid) + '">' + esc(r.name) + ' <small>' + r.aocs.length + ' AOC</small></button>';
            });
            h += '</div>';
          }
          h += '</div>';
        });
        h += '</div>';
        if (!selU){
          h += '<p class="hint geo-admin-hint">Sans zone sélectionnée, toutes les régions restent accessibles :</p><div class="geo-chip-cloud">';
          co.regions.forEach(function(r){
            h += '<button type="button" class="geo-region-chip' + (hasRegion(co.id, r.id) ? "" : " nomap") + '" data-geo-region="' + esc(r.id) + '">' + esc(r.name) + ' <small>' + r.aocs.length + ' AOC</small></button>';
          });
          h += '</div>';
        }
      } else {
        h += '<p class="hint">Aucune zone viticole cartographiée pour ce pays. Cliquez une région ci-dessous.</p><div class="geo-chip-cloud">';
        co.regions.forEach(function(r){
          h += '<button type="button" class="geo-region-chip nomap" data-geo-region="' + esc(r.id) + '">' + esc(r.name) + ' <small>' + r.aocs.length + ' AOC</small></button>';
        });
        h += '</div>';
      }
      const unmapped = co.regions.filter(function(r){ return !hasRegion(co.id, r.id); });
      if (wineUnits.length && unmapped.length){
        h += '<details class="geo-more"><summary>Régions hors carte (' + unmapped.length + ')</summary><div class="geo-chip-cloud">';
        unmapped.forEach(function(r){
          h += '<button type="button" class="geo-region-chip nomap" data-geo-region="' + esc(r.id) + '">' + esc(r.name) + '</button>';
        });
        h += '</div></details>';
      }
      if (noWine.length){
        h += '<details class="geo-more"><summary>Zones sans région viticole (' + noWine.length + ')</summary><div class="geo-admin-nowine">';
        noWine.forEach(function(u, i){ h += '<button type="button" class="geo-nowine-chip' + (selU && selU.id === u.id ? " on" : "") + '" data-geo-admin="' + esc(u.id) + '">' + esc(u.name) + '</button>' + (i < noWine.length - 1 ? " " : ""); });
        h += '</div></details>';
      }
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
        if (z) h += '<p class="geo-zone-desc">📍 <b>' + esc(z.name) + '</b>' + (z.desc ? ' — ' + esc(z.desc) : '') + '</p>';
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
      // Exploration libre (ouverte sans vin ni choix en cours) : la fenêtre s’appelle « Carte du monde »
      const libre = !MAP_STATE.wineMode && !MAP_STATE.onPick && !MAP_STATE.wineName;
      t.textContent = nm ? "🌍 " + (libre ? "Carte" : "Origine") + " — " + nm : (libre ? "🌍 Carte du monde" : "🌍 Origine du vin");
      const kick = m.querySelector(".origin-kicker"); if (kick) kick.textContent = libre ? "🌍 Carte du monde" : "🌍 Carte d’origine";
    }
    const vn = document.getElementById("originWine");
    if (vn) vn.textContent = MAP_STATE.wineName ? "🍷 " + MAP_STATE.wineName + (MAP_STATE.wineAoc ? " · " + MAP_STATE.wineAoc : "") : "";
    if (map) map.innerHTML = MAP_STATE.level === "world" ? renderMapWorld() : MAP_STATE.level === "country" ? renderMapCountry() : renderMapRegion();
    if (side) side.innerHTML = renderSide();
    const hint = document.getElementById("originHint");
    if (hint) hint.textContent = isWineFocus() ? "🍷 Seule la région de votre vin est mise en avant sur la carte. L’exploration libre reste accessible depuis le panneau de droite." : (MAP_STATE.onPick ? "🌍 Cliquez un pays, une zone puis une sous-région (ou une AOC), et validez avec « Choisir »." : "🌍 Monde → pays → zone → région → AOC : cliquez pour explorer, ou utilisez les listes à droite.");
    const at = document.getElementById("originAttrib");
    if (at) at.textContent = MAPS.attrib || "";
    if (pick) pick.hidden = !MAP_STATE.onPick || MAP_STATE.level === "world";
    if (pick) pick.textContent = MAP_STATE.level === "country" ? "✓ Choisir ce pays" : "✓ Choisir cette origine";
    m.classList.toggle("is-focus", isWineFocus());
  }

  // Interactions (délégation d'événements une seule fois)
  document.addEventListener("click", function(ev){
    const m = document.getElementById("originModal"); if (!m || m.hidden) return;
    const t = ev.target.closest ? ev.target.closest("[data-geo-level],[data-geo-country],[data-geo-admin],[data-geo-region],[data-geo-zone],[data-geo-aoc],[data-geo-zoom],[data-geo-focus],[data-geo-explore],#originPickBtn,.origin-close,.origin-scrim") : null;
    if (!t) return;
    if (t.classList.contains("origin-close") || t.classList.contains("origin-scrim")){ closeOrigin(); return; }
    if (t.id === "originPickBtn"){ pickOrigin(); return; }
    if (t.dataset.geoExplore){ exploreAll(); return; }
    if (t.dataset.geoFocus){ returnToWine(); return; }
    if (t.dataset.geoZoom){ MAP_STATE.zoom = t.dataset.geoZoom; renderOrigin(); return; }
    if (t.dataset.geoLevel){ if (t.dataset.geoLevel === "country" && MAP_STATE.countryId) goto("country", MAP_STATE.countryId); else if (t.dataset.geoLevel === "region" && MAP_STATE.regionId) goto("region", MAP_STATE.countryId, MAP_STATE.regionId); else goto("world"); return; }
    if (t.dataset.geoCountry){ goto("country", t.dataset.geoCountry); return; }
    if (t.dataset.geoAdmin !== undefined){ selectAdmin(t.dataset.geoAdmin); return; }
    if (t.dataset.geoRegion !== undefined && t.dataset.geoRegion !== ""){ goto("region", MAP_STATE.countryId, t.dataset.geoRegion); return; }
    if (t.dataset.geoZone !== undefined){ MAP_STATE.zone = t.dataset.geoZone || ""; renderOrigin(); return; }
    if (t.dataset.geoAoc !== undefined && t.dataset.geoAoc !== ""){ MAP_STATE.aoc = t.dataset.geoAoc; renderOrigin(); const row = document.querySelector("#originSide .geo-aoc-row.on"); if (row && row.scrollIntoView) row.scrollIntoView({ block: "nearest" }); return; }
  });
  // Clavier : Entrée / Espace sur les zones et pastilles SVG actives
  document.addEventListener("keydown", function(ev){
    if (ev.key === "Escape" && MAP_STATE.open){ closeOrigin(); return; }
    if (ev.key !== "Enter" && ev.key !== " ") return;
    const m = document.getElementById("originModal"); if (!m || m.hidden) return;
    const t = ev.target;
    if (t && t.closest && t.closest("#originModal") && t.matches && t.matches(".geo-unit[data-geo-region],.geo-unit[data-geo-admin],.geo-marker-hit[data-geo-region],.geo-zone[data-geo-zone]")){ ev.preventDefault(); t.dispatchEvent(new MouseEvent("click", { bubbles: true })); }
  });  // ---------- Export ----------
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
    adminOf: adminOf, unitsOf: unitsOf, regionUnits: regionUnits, hasRegion: hasRegion,
    attrib: function(){ return MAPS.attrib || ""; },
    openOrigin: openOrigin, closeOrigin: closeOrigin, goto: goto,
    state: MAP_STATE
  };
})();