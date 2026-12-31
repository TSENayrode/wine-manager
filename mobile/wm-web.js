/*
 * Wine Manager — recherche web et import de page pour la version mobile (Capacitor ou navigateur).
 *
 * Exécute en JavaScript (sans serveur Rust) les mêmes opérations que src/web_import.rs : lecture
 * d’une page produit (JSON-LD, Open Graph, microdonnées), analysée avec DOMParser.
 *
 * Deux modes, le natif étant prioritaire :
 *  - application Capacitor (Android) : requêtes HTTP via le plugin natif CapacitorHttp, exposé
 *    soit dans window.Capacitor.Plugins, soit par le pont window.Capacitor.nativePromise (pas de
 *    CORS) ; recherche DuckDuckGo (repli Brave, puis Bing) ;
 *  - navigateur (PWA sans Capacitor, ou plateforme « web ») : repli sur le fetch natif du
 *    navigateur, capturé au chargement avant que wm-static.js ne remplace window.fetch ;
 *    recherche via l’API Wikipédia en français (CORS autorisé). L’import de page dépend alors
 *    du site consulté (CORS).
 *
 * Expose window.WMWeb = { available(), search(body), fetch(body) } ; search et fetch
 * renvoient une Promise d’objet JSON ({ results, engine } ou { ok:false, error }).
 * available() vaut false sans plugin natif ni fetch. À charger avant wm-static.js.
 */
(function () {
  "use strict";

  // Fetch natif du navigateur, capturé avant le remplacement de window.fetch par wm-static.js.
  var fetchNatif = (typeof window.fetch === "function") ? window.fetch.bind(window) : null;

  var USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
  var ACCEPT_LANGUAGE = "fr-FR,fr;q=0.9,en;q=0.6";
  var ACCEPT_HTML = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
  var MAX_BYTES = 1048576;
  var MAX_TEXT_CHARS = 4000;
  var MAX_RESULTS = 8;
  var MAX_JSONLD = 30;
  var TIMEOUT_PAGE_MS = 15000;
  var TIMEOUT_SEARCH_MS = 12000;
  // Délai de grâce si le plugin natif ne règle jamais sa promesse (timeouts natifs dépassés).
  var MARGE_TIMEOUT_MS = 5000;

  var MSG_INDISPO = "La recherche web et l’import de page ne sont pas disponibles dans ce navigateur. Vérifiez votre connexion, puis rechargez la page.";
  var MSG_IOS = "La recherche web et l’import de page ne sont pas disponibles sur iPhone et iPad.";
  // iPhone / iPad (Safari ou PWA) : sans le plugin natif Capacitor, les requêtes vers d’autres sites sont
  // bloquées par le navigateur (CORS) ; la recherche web et l’import y sont donc désactivés (voir app.js).
  function estIOS() {
    try {
      var ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
      if (/iPhone|iPad|iPod/i.test(ua)) return true;
      if (/Macintosh/i.test(ua) && Number(navigator.maxTouchPoints) > 1) return true;
    } catch (e) {}
    return false;
  }
  var MSG_ECHEC_WIKIPEDIA = "La recherche n’a pas abouti (vérifiez la connexion). Vous pouvez aussi coller directement l’adresse de la page dans l’onglet « Adresse d’une page ».";
  var MSG_RESEAU_NAVIGATEUR = "Impossible de lire cette page depuis le navigateur (le site bloque peut-être les requêtes extérieures). L’application Android Wine Manager peut importer n’importe quelle page.";
  var MSG_REQUETE_VIDE = "Indiquez ce que vous cherchez.";
  var MSG_MOTEUR_LIMITE = "La recherche est momentanément limitée par le moteur (requêtes trop rapprochées). Réessayez dans une minute ou collez directement l’adresse de la page dans l’onglet « Adresse d’une page ».";
  var MSG_ECHEC_RECHERCHE = "La recherche web a échoué (vérifiez la connexion) ou aucun résultat pertinent n’a été trouvé. Essayez avec le nom du domaine et le millésime, ou collez l’adresse de la page.";

  var BLOCK_SELECTOR = "p, div, section, article, main, header, footer, nav, aside, h1, h2, h3, h4, h5, h6, ul, ol, li, dl, dt, dd, table, thead, tbody, tfoot, tr, td, th, caption, blockquote, pre, figure, figcaption, form, fieldset, legend, address, details, summary, option, select, textarea, br, hr";
  var JUNK_SELECTOR = "script, style, noscript, svg, template";

  var hasOwn = Object.prototype.hasOwnProperty;
  function has(o, k) { return !!o && hasOwn.call(o, k); }

  // ---------------------------------------------------------------------------
  // Capacitor : plugin HTTP natif
  // ---------------------------------------------------------------------------
  function pluginHttp() {
    try {
      var cap = window.Capacitor;
      if (!cap) return null;
      var plateforme = "";
      try {
        if (typeof cap.getPlatform === "function") plateforme = String(cap.getPlatform() || "");
        else if (typeof cap.platform === "string") plateforme = cap.platform;
      } catch (e) { plateforme = ""; }
      var p = plateforme.trim().toLowerCase();
      if (p === "web") return null;
      if (!p) {
        // Plateforme inconnue : on se fie aux indicateurs natifs quand ils existent.
        if (typeof cap.isNativePlatform === "function") { try { if (!cap.isNativePlatform()) return null; } catch (e) {} }
        else if (cap.isNative === false) return null;
      }
      var plugins = cap.Plugins || (cap.plugins) || null;
      var http = plugins && plugins.CapacitorHttp;
      if (http && typeof http.request === "function") return http;
      // APK Capacitor 7 : le plugin n’est pas listé dans Plugins (capacitor.plugins.json vide) mais
      // reste enregistré côté Java et joignable par le pont nativePromise.
      if (typeof cap.nativePromise === "function") {
        return {
          request: function (params) { return cap.nativePromise("CapacitorHttp", "request", params); }
        };
      }
    } catch (e) {}
    return null;
  }

  function available() { return !!(pluginHttp() || fetchNatif) && (!!pluginHttp() || !estIOS()); }

  // ---------------------------------------------------------------------------
  // Petits utilitaires texte
  // ---------------------------------------------------------------------------
  function normalizeWs(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[\s\u200B\uFEFF]+/g, " ").trim();
  }
  function truncateChars(s, max) {
    var chars = Array.from(String(s === null || s === undefined ? "" : s));
    return chars.length <= max ? chars.join("") : chars.slice(0, max).join("");
  }
  function cleanLabel(s, max) { return truncateChars(normalizeWs(s), max); }
  function asciiLower(s) { return String(s === null || s === undefined ? "" : s).replace(/[A-Z]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 32); }); }
  function firstNonempty(items) {
    for (var i = 0; i < items.length; i++) {
      var s = String(items[i] === null || items[i] === undefined ? "" : items[i]).trim();
      if (s) return s;
    }
    return "";
  }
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
  function urlEncode(s) {
    var out = "";
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) {
        var c2 = s.charCodeAt(i + 1);
        if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
          var cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
          out += "%" + hex2(0xF0 | (cp >> 18)) + "%" + hex2(0x80 | ((cp >> 12) & 63)) + "%" + hex2(0x80 | ((cp >> 6) & 63)) + "%" + hex2(0x80 | (cp & 63));
          i += 1;
          continue;
        }
      }
      if (c >= 0xD800 && c <= 0xDFFF) c = 0xFFFD; // demi-paire isolée
      if ((c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A) || (c >= 0x30 && c <= 0x39) || c === 0x2D || c === 0x5F || c === 0x2E || c === 0x7E) {
        out += String.fromCharCode(c);
      } else if (c < 0x80) {
        out += "%" + hex2(c);
      } else if (c < 0x800) {
        out += "%" + hex2(0xC0 | (c >> 6)) + "%" + hex2(0x80 | (c & 63));
      } else {
        out += "%" + hex2(0xE0 | (c >> 12)) + "%" + hex2(0x80 | ((c >> 6) & 63)) + "%" + hex2(0x80 | (c & 63));
      }
    }
    return out;
  }
  function hex2(n) { var s = n.toString(16).toUpperCase(); return s.length < 2 ? "0" + s : s; }
  function hexVal(ch) {
    var c = ch.charCodeAt(0);
    if (c >= 48 && c <= 57) return c - 48;
    if (c >= 65 && c <= 70) return c - 55;
    if (c >= 97 && c <= 102) return c - 87;
    return -1;
  }
  // Décodage pourcentage (UTF-8, tolérant : les séquences invalides restent telles quelles).
  function percentDecode(input, plusAsSpace) {
    var s = String(input === null || input === undefined ? "" : input);
    var out = "";
    var octets = [];
    function vider() {
      if (!octets.length) return;
      try {
        out += new TextDecoder("utf-8").decode(new Uint8Array(octets));
      } catch (e) {
        for (var j = 0; j < octets.length; j++) out += String.fromCharCode(octets[j]);
      }
      octets = [];
    }
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === "%" && i + 2 < s.length) {
        var h = hexVal(s.charAt(i + 1)), l = hexVal(s.charAt(i + 2));
        if (h >= 0 && l >= 0) { octets.push(h * 16 + l); i += 2; continue; }
      }
      vider();
      out += (ch === "+" && plusAsSpace) ? " " : ch;
    }
    vider();
    return out;
  }
  function base64Decode(s) {
    var b64 = String(s === null || s === undefined ? "" : s).replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "");
    if (!b64) return null;
    while (b64.length % 4) b64 += "=";
    try {
      var bin = atob(b64);
      var bytes = [];
      for (var i = 0; i < bin.length; i++) bytes.push(bin.charCodeAt(i));
      try { return new TextDecoder("utf-8").decode(new Uint8Array(bytes)); } catch (e) { return bin; }
    } catch (e) { return null; }
  }
  // Décode les entités HTML d’une chaîne (contenu JSON-LD ou fragment) via un textarea inerte.
  function decodeEntities(s) {
    if (!s || String(s).indexOf("&") === -1) return String(s === null || s === undefined ? "" : s);
    try {
      var d = document.implementation.createHTMLDocument("");
      var ta = d.createElement("textarea");
      ta.innerHTML = String(s);
      return ta.value;
    } catch (e) { return String(s); }
  }
  function indexOfCI(haystack, needle, from) {
    var h = String(haystack === null || haystack === undefined ? "" : haystack);
    return asciiLower(h).indexOf(asciiLower(needle), from || 0);
  }

  // ---------------------------------------------------------------------------
  // URL (mêmes règles que web_import.rs)
  // ---------------------------------------------------------------------------
  function splitScheme(url) {
    var idx = url.indexOf("://");
    if (idx <= 0) return null;
    var scheme = url.slice(0, idx);
    if (!/^[A-Za-z0-9+.\-]+$/.test(scheme)) return null;
    return { scheme: scheme.toLowerCase(), rest: url.slice(idx + 3) };
  }
  function hostFromUrl(url) {
    var sp = splitScheme(String(url === null || url === undefined ? "" : url).trim());
    if (!sp) return "";
    var rest = sp.rest;
    var end = rest.search(/[\/?#]/);
    if (end === -1) end = rest.length;
    var authority = rest.slice(0, end);
    var at = authority.lastIndexOf("@");
    var hostPort = at === -1 ? authority : authority.slice(at + 1);
    var host;
    if (hostPort.charAt(0) === "[") {
      var i = hostPort.indexOf("]");
      host = i === -1 ? hostPort : hostPort.slice(0, i + 1);
    } else {
      var c = hostPort.indexOf(":");
      host = c === -1 ? hostPort : hostPort.slice(0, c);
    }
    return host.replace(/\.+$/, "").toLowerCase();
  }
  function hostDisplay(url) {
    var h = hostFromUrl(url);
    return h.indexOf("www.") === 0 ? h.slice(4) : h;
  }
  // Valide et normalise une URL http(s) : schéma en minuscules, reste conservé tel quel.
  function normalizeUrl(raw) {
    var s = String(raw === null || raw === undefined ? "" : raw).trim();
    if (!s) return { error: "Indiquez l’adresse de la page à importer." };
    var lower = asciiLower(s);
    var schemeLen;
    if (lower.slice(0, 7) === "http://") schemeLen = 7;
    else if (lower.slice(0, 8) === "https://") schemeLen = 8;
    else return { error: "Seules les adresses http et https sont acceptées." };
    var invalid = "Adresse web invalide (exemple : https://www.exemple.fr/vin).";
    if (/[\s\u0000-\u001F\u007F-\u009F]/.test(s)) return { error: invalid };
    var rest = s.slice(schemeLen);
    var authEnd = rest.search(/[\/?#]/);
    if (authEnd === -1) authEnd = rest.length;
    var authority = rest.slice(0, authEnd);
    var at = authority.lastIndexOf("@");
    var hostPort = at === -1 ? authority : authority.slice(at + 1);
    var host;
    if (hostPort.charAt(0) === "[") {
      var i = hostPort.indexOf("]");
      host = i === -1 ? "" : hostPort.slice(0, i + 1);
    } else {
      var c = hostPort.indexOf(":");
      host = c === -1 ? hostPort : hostPort.slice(0, c);
    }
    if (!host) return { error: invalid };
    return { url: lower.slice(0, schemeLen) + rest };
  }
  // URL relative (image, lien) → URL absolue par rapport à la page.
  function resolveUrl(base, href) {
    var h = String(href === null || href === undefined ? "" : href).trim();
    if (!h) return "";
    var lower = asciiLower(h);
    if (lower.slice(0, 7) === "http://" || lower.slice(0, 8) === "https://") return h;
    var sp = splitScheme(String(base === null || base === undefined ? "" : base).trim());
    if (!sp) return h;
    if (h.slice(0, 2) === "//") return sp.scheme + ":" + h;
    var rest = sp.rest;
    var hostEnd = rest.search(/[\/?#]/);
    if (hostEnd === -1) hostEnd = rest.length;
    var authority = rest.slice(0, hostEnd);
    if (h.charAt(0) === "/") return sp.scheme + "://" + authority + h;
    if (h.charAt(0) === "?") {
      var pathEnd = rest.search(/[?#]/);
      if (pathEnd === -1) pathEnd = rest.length;
      return sp.scheme + "://" + authority + rest.slice(hostEnd, pathEnd) + h;
    }
    if (h.charAt(0) === "#") {
      var cut = rest.indexOf("#");
      if (cut === -1) cut = rest.length;
      return sp.scheme + "://" + rest.slice(0, cut) + h;
    }
    var pEnd = rest.search(/[?#]/);
    if (pEnd === -1) pEnd = rest.length;
    var path = rest.slice(0, pEnd);
    var slash = path.lastIndexOf("/");
    if (slash !== -1 && slash >= hostEnd) return sp.scheme + "://" + path.slice(0, slash + 1) + h;
    return sp.scheme + "://" + authority + "/" + h;
  }
  function queryParam(url, key) {
    var q = url.indexOf("?");
    if (q === -1) return null;
    var parts = url.slice(q + 1).split("&");
    for (var i = 0; i < parts.length; i++) {
      var eq = parts[i].indexOf("=");
      if (eq === -1) continue;
      if (asciiLower(parts[i].slice(0, eq)) === asciiLower(key)) return percentDecode(parts[i].slice(eq + 1), true);
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Couche HTTP : CapacitorHttp ou fetch natif du navigateur
  // → { ok, body, finalUrl } ou { ok:false, kind, status }
  // ---------------------------------------------------------------------------
  function withTimeoutGuard(promise, ms) {
    if (typeof setTimeout !== "function") return promise;
    return new Promise(function (resolve) {
      var fini = false;
      var timer = setTimeout(function () {
        if (fini) return;
        fini = true;
        resolve({ ok: false, kind: "network" });
      }, ms);
      promise.then(function (v) {
        if (fini) return;
        fini = true;
        clearTimeout(timer);
        resolve(v);
      }, function () {
        if (fini) return;
        fini = true;
        clearTimeout(timer);
        resolve({ ok: false, kind: "network" });
      });
    });
  }

  function download(url, timeoutMs) {
    var http = pluginHttp();
    if (http) return telechargerNatif(http, url, timeoutMs);
    if (fetchNatif) return telechargerNavigateur(url, timeoutMs);
    return Promise.resolve({ ok: false, kind: "network" });
  }

  // Voie native (CapacitorHttp) : params compatibles avec HttpRequestHandler.java.
  function telechargerNatif(http, url, timeoutMs) {
    var params = {
      url: url,
      method: "GET",
      headers: { "User-Agent": USER_AGENT, "Accept": ACCEPT_HTML, "Accept-Language": ACCEPT_LANGUAGE },
      responseType: "text",
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs
    };
    var started;
    try { started = http.request(params); } catch (e) { return Promise.resolve({ ok: false, kind: "network" }); }
    var p = Promise.resolve(started).then(function (res) {
      if (!res || typeof res !== "object") return { ok: false, kind: "network" };
      var status = Number(res.status);
      if (!isFinite(status) || status <= 0) return { ok: false, kind: "network" };
      if (status < 200 || status >= 300) return { ok: false, kind: "http", status: Math.floor(status) };
      var data = res.data;
      if (typeof data !== "string") {
        if (data === null || data === undefined) data = "";
        else if (typeof data === "object") { try { data = JSON.stringify(data); } catch (e) { data = String(data); } }
        else data = String(data);
      }
      if (utf8Length(data) > MAX_BYTES) return { ok: false, kind: "tooLarge" };
      var finalUrl = url;
      if (typeof res.url === "string" && /^https?:\/\//i.test(res.url.trim())) finalUrl = res.url.trim();
      return { ok: true, body: data, finalUrl: finalUrl };
    }, function () { return { ok: false, kind: "network" }; });
    return withTimeoutGuard(p, timeoutMs + MARGE_TIMEOUT_MS);
  }

  // Voie navigateur : fetch natif capturé au chargement (CORS du site requis, aucun relais).
  // Un seul minuteur, toujours annulé avant de rendre la main.
  function telechargerNavigateur(url, timeoutMs) {
    var options = {
      method: "GET",
      headers: { "Accept": ACCEPT_HTML, "Accept-Language": ACCEPT_LANGUAGE },
      redirect: "follow"
    };
    var controleur = null;
    if (typeof AbortController === "function") {
      try { controleur = new AbortController(); options.signal = controleur.signal; } catch (e) { controleur = null; }
    }
    return new Promise(function (resolve) {
      var fini = false;
      var minuteur = null;
      function terminer(valeur) {
        if (fini) return;
        fini = true;
        if (minuteur !== null && typeof clearTimeout === "function") clearTimeout(minuteur);
        minuteur = null;
        resolve(valeur);
      }
      if (typeof setTimeout === "function") {
        minuteur = setTimeout(function () {
          if (fini) return;
          try { if (controleur) controleur.abort(); } catch (e) {}
          terminer({ ok: false, kind: "network" });
        }, timeoutMs);
      }
      var depart;
      try { depart = fetchNatif(url, options); } catch (e) { terminer({ ok: false, kind: "network" }); return; }
      Promise.resolve(depart).then(function (res) {
        if (fini) return;
        if (!res || typeof res !== "object") { terminer({ ok: false, kind: "network" }); return; }
        var status = Number(res.status);
        if (!isFinite(status) || status <= 0) { terminer({ ok: false, kind: "network" }); return; }
        if (status < 200 || status >= 300) { terminer({ ok: false, kind: "http", status: Math.floor(status) }); return; }
        var finalUrl = url;
        try {
          if (typeof res.url === "string" && /^https?:\/\//i.test(res.url.trim())) finalUrl = res.url.trim();
        } catch (e) {}
        var lecture;
        try { lecture = res.text(); } catch (e) { terminer({ ok: false, kind: "network" }); return; }
        Promise.resolve(lecture).then(function (texte) {
          if (fini) return;
          var data = typeof texte === "string" ? texte : String(texte === null || texte === undefined ? "" : texte);
          if (utf8Length(data) > MAX_BYTES) { terminer({ ok: false, kind: "tooLarge" }); return; }
          terminer({ ok: true, body: data, finalUrl: finalUrl });
        }, function () { terminer({ ok: false, kind: "network" }); });
      }, function () { terminer({ ok: false, kind: "network" }); });
    });
  }

  function downloadErrorMessage(e) {
    if (e && e.kind === "http") {
      var code = e.status;
      if (code === 404) return "Page introuvable (404).";
      if (code === 401 || code === 403) return "Accès refusé par le site (403). Il bloque peut-être les requêtes automatiques.";
      if (code === 429) return "Le site limite les requêtes (429). Réessayez dans un instant.";
      if (code >= 500) return "Le site a renvoyé une erreur (" + code + "). Réessayez plus tard.";
      if (code >= 400) return "Le site a renvoyé une erreur HTTP (" + code + ").";
      return "Le site a renvoyé une réponse inattendue (" + code + ").";
    }
    if (e && e.kind === "tooLarge") return "La page est trop volumineuse (plus d’1 Mo).";
    if (!pluginHttp()) return MSG_RESEAU_NAVIGATEUR;
    return "Impossible de joindre ce site (vérifiez la connexion ou l’adresse).";
  }

  // ---------------------------------------------------------------------------
  // Analyse HTML (DOMParser)
  // ---------------------------------------------------------------------------
  function analyseHtml(html) {
    if (typeof DOMParser !== "function") throw new Error("DOMParser indisponible");
    return new DOMParser().parseFromString(String(html === null || html === undefined ? "" : html), "text/html");
  }
  function nomBalise(el) { return String((el && (el.tagName || el.nodeName)) || "").toLowerCase(); }
  function aClasse(el, cls) {
    if (!el) return false;
    try {
      if (el.classList && typeof el.classList.contains === "function") return el.classList.contains(cls);
    } catch (e) {}
    var c = el.getAttribute ? el.getAttribute("class") : "";
    return (" " + String(c || "").replace(/\s+/g, " ") + " ").indexOf(" " + cls + " ") !== -1;
  }
  function retirerInutiles(racine) {
    var junk = racine.querySelectorAll(JUNK_SELECTOR);
    for (var i = 0; i < junk.length; i++) { if (junk[i].parentNode) junk[i].parentNode.removeChild(junk[i]); }
  }
  function separerBlocs(racine) {
    var blocs = racine.querySelectorAll(BLOCK_SELECTOR);
    var d = racine.ownerDocument || racine;
    for (var i = 0; i < blocs.length; i++) {
      var el = blocs[i];
      if (el.parentNode) el.parentNode.insertBefore(d.createTextNode(" "), el.nextSibling);
    }
  }
  // Texte visible d’un élément ou d’un corps de document : sans script/style/svg…, blocs séparés par des espaces.
  function texteVisibleDe(racine) {
    if (!racine) return "";
    var clone;
    try { clone = racine.cloneNode(true); } catch (e) { clone = racine; }
    retirerInutiles(clone);
    separerBlocs(clone);
    return normalizeWs(clone.textContent || "");
  }
  function stripHtmlString(fragment) {
    var s = String(fragment === null || fragment === undefined ? "" : fragment);
    if (!s) return "";
    if (s.indexOf("<") === -1) return normalizeWs(s);
    try {
      var doc = analyseHtml(s);
      return texteVisibleDe(doc.body);
    } catch (e) {
      return normalizeWs(s.replace(/<[^>]*>/g, " "));
    }
  }
  function cleanFragment(fragment, max) { return truncateChars(stripHtmlString(fragment), max); }

  // ---------------------------------------------------------------------------
  // Page produit : titre, meta, JSON-LD, prix, millésime, texte
  // ---------------------------------------------------------------------------
  function extractTitle(doc) {
    var el = null;
    try { el = doc.querySelector("title"); } catch (e) { el = null; }
    if (!el) return "";
    // Le parseur HTML ne lit pas les balises à l’intérieur de <title> : on les retire comme le Rust.
    var brut = String(el.textContent || "").replace(/<[^>]*>/g, "");
    return cleanLabel(brut, 400);
  }

  // Attributs meta indexés par name / property / itemprop (minuscules). La première valeur non vide l’emporte.
  function extractMeta(doc) {
    var map = {};
    var metas = doc.querySelectorAll("meta");
    for (var i = 0; i < metas.length; i++) {
      var el = metas[i];
      var cle = "";
      if (el.hasAttribute("name")) cle = el.getAttribute("name");
      else if (el.hasAttribute("property")) cle = el.getAttribute("property");
      else if (el.hasAttribute("itemprop")) cle = el.getAttribute("itemprop");
      cle = String(cle === null || cle === undefined ? "" : cle).trim().toLowerCase();
      var contenu = el.hasAttribute("content") ? String(el.getAttribute("content") === null ? "" : el.getAttribute("content")).trim() : "";
      if (cle && contenu && !has(map, cle)) map[cle] = contenu;
    }
    return map;
  }
  function metaGet(meta, key) {
    var v = meta[asciiLower(key)];
    return v === undefined ? "" : normalizeWs(v);
  }

  // Repli microdonnées : premier élément itemprop="prop" (attribut content, sinon texte interne).
  function extractItemprop(doc, prop) {
    var els;
    try { els = doc.querySelectorAll("[itemprop]"); } catch (e) { return null; }
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var v = String(el.getAttribute("itemprop") || "");
      var mots = v.split(/\s+/);
      var ok = false;
      for (var j = 0; j < mots.length; j++) { if (asciiLower(mots[j]) === asciiLower(prop)) { ok = true; break; } }
      if (!ok) continue;
      if (el.hasAttribute("content")) {
        var c = String(el.getAttribute("content") || "").trim();
        if (c) return c;
      }
      if (nomBalise(el) === "meta") continue;
      var interne = cleanLabel(texteVisibleDe(el), 120);
      if (interne) return interne;
    }
    return null;
  }

  // --- JSON-LD -----------------------------------------------------------------
  function typesJsonld(map) {
    var brut = [];
    var t = map["@type"];
    if (typeof t === "string") brut = [t];
    else if (Array.isArray(t)) { for (var i = 0; i < t.length; i++) if (typeof t[i] === "string") brut.push(t[i]); }
    var out = [];
    for (var k = 0; k < brut.length; k++) {
      var s = brut[k].trim();
      var parts = s.split(/[\/:?#]/);
      var court = parts[parts.length - 1] || s;
      out.push(asciiLower(court));
    }
    return out;
  }
  function scalarString(v) {
    if (typeof v === "string") { var t = v.trim(); return t ? t : null; }
    if (typeof v === "number" && isFinite(v)) return String(v);
    if (typeof v === "boolean") return v ? "true" : "false";
    return null;
  }
  function entityName(v) {
    if (typeof v === "string") { var t = v.trim(); return t ? cleanLabel(t, 300) : null; }
    if (Array.isArray(v)) { for (var i = 0; i < v.length; i++) { var r = entityName(v[i]); if (r) return r; } return null; }
    if (v && typeof v === "object") { var s = scalarString(v.name); return s ? cleanLabel(s, 300) : null; }
    return null;
  }
  function imageUrl(v) {
    if (typeof v === "string") { var t = v.trim(); return t ? t : null; }
    if (Array.isArray(v)) { for (var i = 0; i < v.length; i++) { var r = imageUrl(v[i]); if (r) return r; } return null; }
    if (v && typeof v === "object") { var s = scalarString(v.url); if (s) return s; return scalarString(v.contentUrl); }
    return null;
  }
  function simplifyRating(map) {
    var o = { "@type": "AggregateRating" };
    var keys = ["ratingValue", "reviewCount", "ratingCount", "bestRating", "worstRating"];
    for (var i = 0; i < keys.length; i++) { var s = scalarString(map[keys[i]]); if (s !== null) o[keys[i]] = s; }
    return o;
  }
  function simplifyOffer(map, defaultKind) {
    var typeName = "Offer";
    var brut = map["@type"];
    if (typeof brut === "string" && asciiLower(brut).slice(-14) === "aggregateoffer") typeName = "AggregateOffer";
    else if (defaultKind === "AggregateOffer") typeName = "AggregateOffer";
    var o = { "@type": typeName };
    var prix = ["price", "lowPrice", "highPrice"];
    for (var i = 0; i < prix.length; i++) {
      var raw = scalarString(map[prix[i]]);
      if (raw === null) continue;
      var cleaned = cleanPrice(raw);
      if (cleaned === null) cleaned = raw.trim();
      if (cleaned) o[prix[i]] = cleaned;
    }
    var cur = scalarString(map.priceCurrency);
    if (cur !== null) { cur = cleanCurrency(cur); if (cur) o.priceCurrency = cur; }
    var av = scalarString(map.availability);
    if (av !== null) {
      var parts = av.split("/");
      var court = String(parts[parts.length - 1] || "").trim();
      if (court) o.availability = court;
    }
    var autres = ["url", "validFrom", "priceValidUntil"];
    for (var j = 0; j < autres.length; j++) { var v = scalarString(map[autres[j]]); if (v !== null) o[autres[j]] = v; }
    var vendeur = entityName(map.seller);
    if (vendeur !== null) o.seller = vendeur;
    return o;
  }
  function simplifyOffers(value) {
    var out = [];
    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i++) {
        if (value[i] && typeof value[i] === "object" && !Array.isArray(value[i])) out.push(simplifyOffer(value[i], "Offer"));
      }
      return out;
    }
    if (value && typeof value === "object") {
      if (Array.isArray(value.offers)) {
        for (var j = 0; j < value.offers.length; j++) {
          var inner = value.offers[j];
          if (inner && typeof inner === "object" && !Array.isArray(inner)) out.push(simplifyOffer(inner, "Offer"));
        }
      } else {
        var types = typesJsonld(value);
        var kind = "Offer";
        for (var k = 0; k < types.length; k++) { if (types[k] === "aggregateoffer") { kind = "AggregateOffer"; break; } }
        out.push(simplifyOffer(value, kind));
      }
    }
    return out;
  }
  function simplifyProduct(map) {
    var o = { "@type": "Product" };
    var keys = ["name", "description", "sku", "mpn", "gtin13", "gtin12", "gtin", "category", "url"];
    for (var i = 0; i < keys.length; i++) {
      var v = scalarString(map[keys[i]]);
      if (v !== null) o[keys[i]] = truncateChars(v, 1000);
    }
    var img = imageUrl(map.image);
    if (img !== null) o.image = img;
    var b = entityName(map.brand);
    if (b !== null) o.brand = b;
    var m = entityName(map.manufacturer);
    if (m !== null) o.manufacturer = m;
    if (has(map, "offers")) {
      var liste = simplifyOffers(map.offers);
      if (liste.length) o.offers = liste;
    }
    if (map.aggregateRating && typeof map.aggregateRating === "object" && !Array.isArray(map.aggregateRating)) {
      o.aggregateRating = simplifyRating(map.aggregateRating);
    }
    return o;
  }
  function simplifyBreadcrumb(map) {
    var o = { "@type": "BreadcrumbList" };
    var items = [];
    if (Array.isArray(map.itemListElement)) items = map.itemListElement;
    else if (map.itemListElement && typeof map.itemListElement === "object") items = [map.itemListElement];
    var crumbs = [];
    for (var i = 0; i < items.length && crumbs.length < 20; i++) {
      var m = items[i];
      if (!m || typeof m !== "object" || Array.isArray(m)) continue;
      var c = { "@type": "ListItem" };
      if (has(m, "position")) {
        try { c.position = JSON.parse(JSON.stringify(m.position)); } catch (e) {}
        if (c.position === undefined) c.position = m.position;
      }
      var nom = scalarString(m.name);
      if (nom === null && m.item && typeof m.item === "object" && !Array.isArray(m.item)) nom = scalarString(m.item.name);
      if (nom !== null) c.name = nom;
      var url = null;
      if (typeof m.item === "string") url = m.item;
      else if (m.item && typeof m.item === "object" && !Array.isArray(m.item)) {
        url = scalarString(m.item.url);
        if (url === null) url = scalarString(m.item["@id"]);
      }
      if (url !== null) c.item = url;
      crumbs.push(c);
    }
    if (crumbs.length) o.itemListElement = crumbs;
    return o;
  }
  function simplifyJsonldNode(map, kind) {
    if (kind === "Product") return simplifyProduct(map);
    if (kind === "BreadcrumbList") return simplifyBreadcrumb(map);
    if (kind === "AggregateRating") return simplifyRating(map);
    return simplifyOffer(map, kind);
  }
  function collectJsonld(value, out) {
    if (out.length >= MAX_JSONLD) return;
    if (Array.isArray(value)) {
      for (var i = 0; i < value.length && out.length < MAX_JSONLD; i++) collectJsonld(value[i], out);
      return;
    }
    if (!value || typeof value !== "object") return;
    var types = typesJsonld(value);
    var kind = null;
    for (var t = 0; t < types.length; t++) {
      var ty = types[t];
      if (ty === "product") { kind = "Product"; break; }
      if (ty === "breadcrumblist") { kind = "BreadcrumbList"; break; }
      if (ty === "aggregateoffer") { kind = "AggregateOffer"; break; }
      if (ty === "offer") { kind = "Offer"; break; }
      if (ty === "aggregaterating") { kind = "AggregateRating"; break; }
    }
    if (kind) { out.push(simplifyJsonldNode(value, kind)); return; }
    // Types englobants (WebPage, ItemList, @graph…) : on descend.
    var keys = Object.keys(value);
    for (var k = 0; k < keys.length && out.length < MAX_JSONLD; k++) {
      if (keys[k] === "@context") continue;
      collectJsonld(value[keys[k]], out);
    }
  }
  function extractJsonld(doc) {
    var out = [];
    var scripts;
    try { scripts = doc.querySelectorAll("script[type]"); } catch (e) { return out; }
    for (var i = 0; i < scripts.length && out.length < MAX_JSONLD; i++) {
      var el = scripts[i];
      var type = String(el.getAttribute("type") || "").split(";")[0].trim().toLowerCase();
      if (type !== "application/ld+json") continue;
      var raw = String(el.textContent || "").replace(/^\uFEFF/, "").trim();
      if (raw.indexOf("<!--") === 0) raw = raw.slice(4).trim();
      if (raw.slice(-3) === "-->") raw = raw.slice(0, -3).trim();
      raw = raw.split("<![CDATA[").join("").split("]]>").join("").trim();
      if (!raw) continue;
      var value = null;
      try { value = JSON.parse(raw); } catch (e) {
        try { value = JSON.parse(decodeEntities(raw).trim()); } catch (e2) { value = null; }
      }
      if (value !== null) collectJsonld(value, out);
    }
    return out.slice(0, MAX_JSONLD);
  }

  // --- Prix, devise, millésime ---------------------------------------------------
  function cleanPrice(raw) {
    var s = String(raw === null || raw === undefined ? "" : raw).replace(/[^0-9.,]/g, "");
    if (!/[0-9]/.test(s)) return null;
    var lastDot = s.lastIndexOf("."), lastComma = s.lastIndexOf(",");
    if (lastDot !== -1 && lastComma !== -1) {
      if (lastComma > lastDot) {
        s = s.slice(0, lastDot) + s.slice(lastDot + 1);
        s = s.replace(/,/g, ".");
      } else {
        s = s.slice(0, lastComma) + s.slice(lastComma + 1);
      }
    } else if (lastComma !== -1) {
      var decimals = s.length - lastComma - 1;
      var commas = s.split(",").length - 1;
      if (commas === 1 && decimals >= 1 && decimals <= 2) s = s.replace(/,/g, ".");
      else s = s.replace(/,/g, "");
    } else if (lastDot !== -1) {
      var dec = s.length - lastDot - 1;
      var dots = s.split(".").length - 1;
      if (dots > 1 || dec < 1 || dec > 2) s = s.replace(/\./g, "");
    }
    if (s.charAt(0) === ".") s = "0" + s;
    while (s.charAt(s.length - 1) === ".") s = s.slice(0, -1);
    if (!s || !/[0-9]/.test(s)) return null;
    return truncateChars(s, 24);
  }
  var CODES_DEVISE = ["EUR", "USD", "GBP", "CHF", "CAD", "AUD", "JPY", "CNY", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF", "RON", "BGN", "HRK"];
  function guessCurrency(raw) {
    var s = String(raw === null || raw === undefined ? "" : raw);
    var upper = s.toUpperCase();
    for (var i = 0; i < CODES_DEVISE.length; i++) { if (upper.indexOf(CODES_DEVISE[i]) !== -1) return CODES_DEVISE[i]; }
    if (s.indexOf("€") !== -1 || upper.indexOf("EURO") !== -1) return "EUR";
    if (s.indexOf("£") !== -1) return "GBP";
    if (s.indexOf("$") !== -1) return "USD";
    return "";
  }
  function cleanCurrency(raw) {
    var t = String(raw === null || raw === undefined ? "" : raw).trim();
    if (!t) return "";
    var g = guessCurrency(t);
    if (g) return g;
    return truncateChars(t.toUpperCase(), 8);
  }
  function extractPriceInfo(doc, meta, jsonld) {
    var priceRaw = "", price = "";
    var clesMeta = ["product:price:amount", "og:price:amount", "price"];
    for (var i = 0; i < clesMeta.length; i++) {
      if (has(meta, clesMeta[i])) {
        var p = cleanPrice(meta[clesMeta[i]]);
        if (p !== null) { priceRaw = meta[clesMeta[i]]; price = p; break; }
      }
    }
    if (!price) {
      var brut = extractItemprop(doc, "price");
      if (brut !== null) {
        var p2 = cleanPrice(brut);
        if (p2 !== null) { priceRaw = brut; price = p2; }
      }
    }
    // Devise : meta explicite, puis microdonnées, puis offre JSON-LD, puis symbole du prix.
    var currency = "";
    var clesDevise = ["product:price:currency", "og:price:currency", "pricecurrency"];
    for (var j = 0; j < clesDevise.length; j++) {
      if (has(meta, clesDevise[j])) {
        var c = cleanCurrency(meta[clesDevise[j]]);
        if (c) { currency = c; break; }
      }
    }
    if (!currency) {
      var c2 = extractItemprop(doc, "priceCurrency");
      if (c2 !== null) currency = cleanCurrency(c2);
    }
    // Offres JSON-LD (offres imbriquées dans Product, ou objets Offer autonomes).
    var offerPriceRaw = "", offerCurrency = "";
    for (var k = 0; k < jsonld.length; k++) {
      var obj = jsonld[k];
      if (!obj || typeof obj !== "object") continue;
      var type = obj["@type"];
      var offres = [];
      if (type === "Product") { if (Array.isArray(obj.offers)) offres = obj.offers; }
      else if (type === "Offer" || type === "AggregateOffer") offres = [obj];
      for (var m = 0; m < offres.length; m++) {
        var offre = offres[m];
        if (!offre || typeof offre !== "object") continue;
        if (!offerPriceRaw) {
          var clesPrix = ["price", "lowPrice", "highPrice"];
          for (var n = 0; n < clesPrix.length; n++) {
            var raw = offre[clesPrix[n]];
            if (typeof raw === "string" && cleanPrice(raw) !== null) { offerPriceRaw = raw; break; }
          }
        }
        if (!offerCurrency && typeof offre.priceCurrency === "string") offerCurrency = cleanCurrency(offre.priceCurrency);
      }
    }
    if (!price) {
      var p3 = cleanPrice(offerPriceRaw);
      if (p3 !== null) { priceRaw = offerPriceRaw; price = p3; }
    }
    if (!currency) currency = offerCurrency;
    if (!currency && priceRaw) currency = guessCurrency(priceRaw);
    return { price: price, currency: currency };
  }
  // Première année à 4 chiffres entre 1900 et 2100 (jamais dans un nombre plus long).
  function findVintage(text) {
    var s = String(text === null || text === undefined ? "" : text);
    var re = /[0-9]+/g, m;
    while ((m = re.exec(s)) !== null) {
      if (m[0].length === 4) {
        var an = parseInt(m[0], 10);
        if (an >= 1900 && an <= 2100) return an;
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Import de page : équivalent de extract_page (src/web_import.rs)
  // ---------------------------------------------------------------------------
  function extractPage(url, html, finalUrl) {
    var base = finalUrl && String(finalUrl).trim() ? String(finalUrl).trim() : url;
    var doc = analyseHtml(html);
    var meta = extractMeta(doc);
    var title = extractTitle(doc);
    var jsonld = extractJsonld(doc);
    var product = null;
    for (var i = 0; i < jsonld.length; i++) {
      if (jsonld[i] && jsonld[i]["@type"] === "Product") { product = jsonld[i]; break; }
    }

    var productName = cleanLabel(product && typeof product.name === "string" ? product.name : "", 300);
    var ogTitle = cleanLabel(metaGet(meta, "og:title"), 300);
    var cleanTitle = cleanLabel(title, 400);
    var wineName = firstNonempty([productName, ogTitle, cleanTitle]);

    var site = firstNonempty([
      cleanLabel(metaGet(meta, "og:site_name"), 200),
      cleanLabel(metaGet(meta, "application-name"), 200),
      hostDisplay(base)
    ]);
    var description = firstNonempty([
      cleanLabel(metaGet(meta, "description"), 1200),
      cleanLabel(metaGet(meta, "og:description"), 1200),
      cleanLabel(metaGet(meta, "twitter:description"), 1200)
    ]);

    var productImage = cleanLabel(product && typeof product.image === "string" ? product.image : "", 2000);
    var imageRaw = firstNonempty([
      cleanLabel(metaGet(meta, "og:image"), 2000),
      cleanLabel(metaGet(meta, "og:image:secure_url"), 2000),
      cleanLabel(metaGet(meta, "og:image:url"), 2000),
      cleanLabel(metaGet(meta, "twitter:image"), 2000),
      cleanLabel(metaGet(meta, "twitter:image:src"), 2000),
      productImage
    ]);
    var image = imageRaw ? resolveUrl(base, imageRaw) : "";

    var producer;
    if (product) {
      producer = firstNonempty([
        cleanLabel(typeof product.brand === "string" ? product.brand : "", 300),
        cleanLabel(typeof product.manufacturer === "string" ? product.manufacturer : "", 300),
        cleanLabel(metaGet(meta, "product:brand"), 300)
      ]);
    } else {
      producer = cleanLabel(metaGet(meta, "product:brand"), 300);
    }

    var vintage = findVintage(wineName);
    if (vintage === null) vintage = findVintage(cleanTitle);
    var prix = extractPriceInfo(doc, meta, jsonld);
    var text = truncateChars(texteVisibleDe(doc.body), MAX_TEXT_CHARS);

    return {
      ok: true,
      url: url,
      final_url: base,
      title: title,
      site: site,
      description: description,
      image: image,
      price: prix.price,
      currency: prix.currency,
      wine_name: wineName,
      producer: producer,
      vintage: vintage,
      text: text,
      jsonld: jsonld
    };
  }

  // ---------------------------------------------------------------------------
  // Recherche native : DuckDuckGo HTML, repli Brave, repli Bing (pertinence filtrée)
  // (en navigateur, voir rechercherWikipedia plus bas)
  // ---------------------------------------------------------------------------
  function uddgTarget(url) {
    var idx = url.indexOf("uddg=");
    if (idx === -1) return null;
    var after = url.slice(idx + 5);
    var end = after.indexOf("&");
    if (end !== -1) after = after.slice(0, end);
    var target = percentDecode(after, true).trim();
    if (target.slice(0, 7) === "http://" || target.slice(0, 8) === "https://") return target;
    return null;
  }
  // URL réelle d’un lien DuckDuckGo (/l/?uddg=…) ou d’un lien direct ; None pour pubs et liens internes.
  function decodeDuckDuckGoUrl(href) {
    var h = String(href === null || href === undefined ? "" : href).trim();
    if (!h) return null;
    if (h.indexOf("/l/?") === 0 || h.indexOf("/l?") === 0 || h.indexOf("l/?") === 0) return uddgTarget(h);
    var candidate = h.slice(0, 2) === "//" ? "https:" + h : h;
    var lower = asciiLower(candidate);
    if (!(lower.slice(0, 7) === "http://" || lower.slice(0, 8) === "https://")) return null;
    var host = hostFromUrl(candidate);
    if (host === "duckduckgo.com" || /\.duckduckgo\.com$/.test(host)) {
      if (candidate.indexOf("/l/?") !== -1 || candidate.indexOf("/l?") !== -1) return uddgTarget(candidate);
      return null;
    }
    return candidate;
  }
  function extractDuckDuckGoResults(html) {
    var doc = analyseHtml(html);
    var out = [], seen = {}, courant = null;
    var nodes = doc.querySelectorAll("a.result__a, .result__snippet");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (nomBalise(el) === "a" && aClasse(el, "result__a")) {
        courant = null;
        if (out.length >= MAX_RESULTS) break;
        var titre = cleanFragment(el.textContent, 300);
        var href = el.getAttribute("href") || "";
        if (!titre) continue;
        var url = decodeDuckDuckGoUrl(href);
        if (!url || has(seen, url)) continue;
        seen[url] = true;
        courant = { title: titre, url: url, snippet: "", source: hostDisplay(url) };
        out.push(courant);
      } else if (aClasse(el, "result__snippet")) {
        if (courant && !courant.snippet) courant.snippet = cleanFragment(el.textContent, 600);
      }
    }
    return out;
  }

  function decodeBingUrl(href) {
    var h = String(href === null || href === undefined ? "" : href).trim();
    if (!h) return null;
    var candidate;
    if (h.slice(0, 2) === "//") candidate = "https:" + h;
    else if (h.indexOf("/ck/a") === 0) candidate = "https://www.bing.com" + h;
    else candidate = h;
    var lower = asciiLower(candidate);
    if (!(lower.slice(0, 7) === "http://" || lower.slice(0, 8) === "https://")) return null;
    var host = hostFromUrl(candidate);
    if (host === "bing.com" || /\.bing\.com$/.test(host)) {
      if (candidate.indexOf("/ck/a") !== -1) {
        var u = queryParam(candidate, "u");
        if (u !== null) {
          var raw = u.indexOf("a1") === 0 ? u.slice(2) : u;
          var cible = base64Decode(raw);
          if (cible !== null) {
            cible = cible.trim();
            if (cible.slice(0, 7) === "http://" || cible.slice(0, 8) === "https://") return cible;
          }
        }
      }
      return null;
    }
    return candidate;
  }
  // Premier <a> après la balise ouvrante de repere (parcours profondeur d’abord, ordre du document).
  function premierLienApres(racine, repere) {
    var trouve = null, passe = false;
    function parcourir(noeud) {
      for (var c = noeud.firstChild; c && !trouve; c = c.nextSibling) {
        if (c === repere) passe = true;
        if (passe && c.nodeType === 1 && nomBalise(c) === "a") { trouve = c; return; }
        if (c.nodeType === 1 && c.firstChild) parcourir(c);
      }
    }
    parcourir(racine);
    return trouve;
  }
  // Éléments situés après repere dans le document (le sous-arbre de repere est ignoré).
  function elementsApres(racine, repere) {
    var liste = [], passe = false;
    function parcourir(noeud) {
      for (var c = noeud.firstChild; c; c = c.nextSibling) {
        if (c === repere) { passe = true; continue; }
        if (passe && c.nodeType === 1) liste.push(c);
        if (c.nodeType === 1 && c.firstChild) parcourir(c);
      }
    }
    parcourir(racine);
    return liste;
  }
  function extractBingResults(html) {
    var doc = analyseHtml(html);
    var out = [], seen = {};
    var blocs = doc.querySelectorAll("li.b_algo");
    for (var i = 0; i < blocs.length && out.length < MAX_RESULTS; i++) {
      var bloc = blocs[i];
      var h2 = null;
      try { h2 = bloc.querySelector("h2"); } catch (e) { h2 = null; }
      if (!h2) continue;
      var a = premierLienApres(bloc, h2);
      if (!a) continue;
      var titre = cleanFragment(a.textContent, 300);
      var url = decodeBingUrl(a.getAttribute("href") || "");
      if (!url || !titre || has(seen, url)) continue;
      var apres = elementsApres(bloc, a);
      var snippet = "";
      for (var k = 0; k < apres.length; k++) {
        if (nomBalise(apres[k]) === "p") { var t = cleanFragment(apres[k].textContent, 600); if (t) { snippet = t; break; } }
      }
      if (!snippet) {
        for (var m = 0; m < apres.length; m++) {
          if (aClasse(apres[m], "b_caption")) { snippet = cleanFragment(apres[m].textContent, 600); break; }
        }
      }
      seen[url] = true;
      out.push({ title: titre, url: url, snippet: snippet, source: hostDisplay(url) });
    }
    return out;
  }

  // --- Brave : données JS embarquées (web:{type:"search",…,results:[…]}) -------------
  // Lit une chaîne JS entre guillemets doubles (échappements \" \\ \/ \n \uXXXX).
  function readJsString(s, start) {
    if (s.charAt(start) !== '"') return null;
    var out = "", i = start + 1;
    while (i < s.length) {
      var c = s.charAt(i);
      if (c === '"') return { value: out, end: i + 1 };
      if (c === "\\") {
        i += 1;
        if (i >= s.length) return null;
        var e = s.charAt(i);
        if (e === "n") out += "\n";
        else if (e === "r") out += "\r";
        else if (e === "t") out += "\t";
        else if (e === "b") out += "\b";
        else if (e === "f") out += "\f";
        else if (e === "u") {
          var code = 0, ok = true;
          for (var k = 0; k < 4; k++) {
            i += 1;
            if (i >= s.length) return null;
            var h = hexVal(s.charAt(i));
            if (h < 0) { ok = false; break; }
            code = code * 16 + h;
          }
          if (!ok) { out += "u"; continue; }
          if (code >= 0xD800 && code < 0xDC00) {
            // Paire de substitution \uD83C\uDF77 → 🍷
            var low = 0, paire = false;
            if (s.charAt(i + 1) === "\\" && s.charAt(i + 2) === "u") {
              var ok2 = true;
              for (var k2 = 0; k2 < 4; k2++) {
                var d = hexVal(s.charAt(i + 3 + k2));
                if (d < 0) { ok2 = false; break; }
                low = low * 16 + d;
              }
              if (ok2 && low >= 0xDC00 && low < 0xE000) {
                i += 6;
                var cp = 0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00);
                out += String.fromCodePoint(cp);
                paire = true;
              }
            }
            if (!paire) out += "\uFFFD";
          } else {
            out += (code >= 0xD800 && code < 0xE000) ? "\uFFFD" : String.fromCharCode(code);
          }
        } else out += e;
      } else {
        out += c;
      }
      i += 1;
    }
    return null;
  }
  // Valeur texte d’un champ JS cle:"…" (ignore full_title quand on cherche title).
  function jsTextField(block, key) {
    var pat = key + ':"';
    var from = 0;
    while (true) {
      var pos = block.indexOf(pat, from);
      if (pos === -1) return null;
      var avant = pos > 0 ? block.charAt(pos - 1) : "";
      if (avant === "" || avant === "{" || avant === "," || avant === " ") {
        var r = readJsString(block, pos + pat.length - 1);
        return r ? r.value : null;
      }
      from = pos + pat.length;
    }
  }
  // Brave masque les URL derrière /go/v1/<jeton> : on reconstruit l’adresse depuis meta_url.
  function braveUrlFromMeta(block) {
    var m = block.indexOf("meta_url:{");
    if (m === -1) return null;
    var rest = block.slice(m + "meta_url:{".length);
    var end = rest.indexOf("}");
    if (end === -1) return null;
    var meta = rest.slice(0, end);
    var scheme = jsTextField(meta, "scheme");
    if (scheme === null) scheme = "https";
    var host = jsTextField(meta, "hostname");
    if (host === null || !host.trim()) return null;
    var url = scheme + "://" + host.trim() + "/";
    var path = jsTextField(meta, "path");
    if (path !== null) {
      var parts = path.split("›");
      var gardees = [];
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i].trim().replace(/ /g, "%20");
        if (p) gardees.push(p);
      }
      url += gardees.join("/");
    }
    if (url.slice(0, 7) === "http://" || url.slice(0, 8) === "https://") return url;
    return null;
  }
  function extractBraveResults(html) {
    var out = [];
    var s = String(html === null || html === undefined ? "" : html);
    var start = indexOfCI(s, 'web:{type:"search"', 0);
    if (start === -1) return out;
    var rest = s.slice(start);
    var resPos = rest.indexOf("results:[");
    if (resPos === -1) return out;
    var arr = rest.slice(resPos + "results:[".length);
    // Fin du tableau results : crochets équilibrés, chaînes JS ignorées.
    var depth = 1, end = arr.length, i = 0;
    while (i < arr.length) {
      var c = arr.charAt(i);
      if (c === '"') {
        i += 1;
        while (i < arr.length) {
          var c2 = arr.charAt(i);
          if (c2 === "\\") i += 2;
          else if (c2 === '"') { i += 1; break; }
          else i += 1;
        }
        continue;
      }
      if (c === "[" || c === "{") depth += 1;
      else if (c === "]" || c === "}") { depth -= 1; if (depth === 0) { end = i; break; } }
      i += 1;
    }
    var inner = arr.slice(0, end);
    var from = 0;
    while (out.length < MAX_RESULTS) {
      var rel = inner.indexOf('{title:"', from);
      if (rel === -1) break;
      var bstart = rel;
      var after = bstart + '{title:"'.length;
      var relNext = inner.indexOf('{title:"', after);
      var bend = relNext === -1 ? inner.length : relNext;
      from = after;
      var block = inner.slice(bstart, bend);
      if (block.indexOf('type:"search_result"') === -1 || block.indexOf('subtype:"generic"') === -1) continue;
      var url = braveUrlFromMeta(block);
      if (!url) continue;
      var deja = false;
      for (var d = 0; d < out.length; d++) { if (out[d].url === url) { deja = true; break; } }
      if (deja) continue;
      var titre = jsTextField(block, "title");
      if (titre === null) continue;
      titre = cleanLabel(titre, 200);
      if (!titre) continue;
      var desc = jsTextField(block, "description");
      var snippet = desc === null ? "" : cleanFragment(desc, 320);
      out.push({ title: titre, url: url, snippet: snippet, source: hostDisplay(url) });
    }
    return out;
  }

  // --- Pertinence des résultats Bing ---------------------------------------------
  // Minuscules et suppression des accents pour comparer requête et résultats.
  function foldText(s) {
    var out = "";
    var str = String(s === null || s === undefined ? "" : s).toLowerCase();
    for (var i = 0; i < str.length; i++) {
      var c = str.charAt(i);
      if ("àáâãäå".indexOf(c) !== -1) out += "a";
      else if (c === "ç") out += "c";
      else if ("èéêë".indexOf(c) !== -1) out += "e";
      else if ("ìíîï".indexOf(c) !== -1) out += "i";
      else if (c === "ñ") out += "n";
      else if ("òóôõö".indexOf(c) !== -1) out += "o";
      else if ("ùúûü".indexOf(c) !== -1) out += "u";
      else if ("ýÿ".indexOf(c) !== -1) out += "y";
      else if (c === "œ") out += "oe";
      else if (c === "æ") out += "ae";
      else if (c === "ß") out += "ss";
      else out += c;
    }
    return out;
  }
  var MOTS_VIDES = ["les", "des", "une", "pour", "avec", "dans", "sur", "par", "aux", "est", "que", "qui", "prix", "achat", "vente", "acheter", "meilleur", "meilleure", "moins", "cher"];
  // Mots significatifs de la requête (3 lettres minimum, petits mots ignorés).
  function queryTerms(query) {
    var folded = foldText(query);
    // Séparateurs : tout ce qui n’est ni chiffre ni lettre latine (évite les classes \p{…} Unicode, absentes des vieux WebView).
    var mots = folded.split(/[^0-9A-Za-z\u00C0-\u024F\u1E00-\u1EFF]+/);
    var terms = [];
    for (var i = 0; i < mots.length; i++) {
      var w = mots[i];
      if (Array.from(w).length >= 3 && MOTS_VIDES.indexOf(w) === -1 && terms.indexOf(w) === -1) terms.push(w);
    }
    return terms;
  }
  // Garde les résultats qui mentionnent au moins deux mots de la requête (un seul s’il n’y en a qu’un).
  function filterRelevantResults(results, query) {
    var terms = queryTerms(query);
    if (!terms.length) return results;
    var need = terms.length === 1 ? 1 : 2;
    var out = [];
    for (var i = 0; i < results.length; i++) {
      var r = results[i];
      var hay = foldText(r.title + " " + r.snippet + " " + r.url);
      var n = 0;
      for (var j = 0; j < terms.length; j++) { if (hay.indexOf(terms[j]) !== -1) n += 1; }
      if (n >= need) out.push(r);
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // API publique
  // ---------------------------------------------------------------------------
  function corpsObjet(body) {
    if (typeof body === "string") {
      try {
        var v = JSON.parse(body);
        return v && typeof v === "object" && !Array.isArray(v) ? v : {};
      } catch (e) { return {}; }
    }
    return body && typeof body === "object" && !Array.isArray(body) ? body : {};
  }

  // Recherche en mode navigateur (sans plugin natif) : API Wikipédia fr, accessible en CORS.
  // Aucun appel à DuckDuckGo, Brave ou Bing dans ce mode (ils refusent les requêtes du navigateur).
  function rechercherWikipedia(query) {
    var url = "https://fr.wikipedia.org/w/api.php?action=query&list=search&srsearch=" + urlEncode(query) + "&srlimit=8&srnamespace=0&format=json&origin=*";
    function echec() { return { ok: false, error: MSG_ECHEC_WIKIPEDIA }; }
    return download(url, TIMEOUT_SEARCH_MS).then(function (page) {
      if (!page.ok) return echec();
      var donnees = null;
      try { donnees = JSON.parse(page.body); } catch (e) { donnees = null; }
      var bruts = donnees && donnees.query && Array.isArray(donnees.query.search) ? donnees.query.search : null;
      if (!bruts) return echec();
      var items = [];
      for (var i = 0; i < bruts.length && items.length < MAX_RESULTS; i++) {
        var r = bruts[i];
        if (!r || typeof r !== "object" || typeof r.title !== "string") continue;
        var titre = cleanLabel(r.title, 300);
        if (!titre) continue;
        var snippet = truncateChars(normalizeWs(decodeEntities(stripHtmlString(r.snippet))), 600);
        items.push({
          title: titre,
          url: "https://fr.wikipedia.org/wiki/" + encodeURIComponent(r.title.replace(/ /g, "_")),
          snippet: snippet,
          source: "fr.wikipedia.org"
        });
      }
      if (!items.length) return echec();
      return { results: items, engine: "wikipedia" };
    }, function () { return echec(); });
  }

  // Recherche web : body { q }. Renvoie { results, engine } ou { ok:false, error }.
  function search(body) {
    var http = pluginHttp();
    if (!http && estIOS()) return Promise.resolve({ ok: false, error: MSG_IOS });
    if (!http && !fetchNatif) return Promise.resolve({ ok: false, error: MSG_INDISPO });
    var v = corpsObjet(body);
    var query = typeof v.q === "string" ? v.q.trim() : "";
    if (!query) return Promise.resolve({ ok: false, error: MSG_REQUETE_VIDE });
    if (!http) return rechercherWikipedia(query);
    var encoded = urlEncode(query);
    var results = [], engine = "duckduckgo", braveLimite = false;

    function etapeDuckDuckGo() {
      return download("https://html.duckduckgo.com/html/?q=" + encoded, TIMEOUT_SEARCH_MS).then(function (page) {
        if (page.ok) {
          try { results = extractDuckDuckGoResults(page.body); } catch (e) { results = []; }
        }
        if (results.length) return;
        return etapeBrave();
      });
    }
    function etapeBrave() {
      return download("https://search.brave.com/search?q=" + encoded, TIMEOUT_SEARCH_MS).then(function (page) {
        if (page.ok) {
          var brave = [];
          try { brave = extractBraveResults(page.body); } catch (e) { brave = []; }
          if (brave.length) { results = brave; engine = "brave"; }
        } else if (page.kind === "http" && page.status === 429) {
          braveLimite = true;
        }
        if (results.length) return;
        return etapeBing();
      });
    }
    function etapeBing() {
      return download("https://www.bing.com/search?q=" + encoded, TIMEOUT_SEARCH_MS).then(function (page) {
        if (!page.ok) return;
        var bing = [];
        try { bing = filterRelevantResults(extractBingResults(page.body), query); } catch (e) { bing = []; }
        if (bing.length) { results = bing; engine = "bing"; }
      });
    }

    return etapeDuckDuckGo().then(function () {
      if (!results.length) return { ok: false, error: braveLimite ? MSG_MOTEUR_LIMITE : MSG_ECHEC_RECHERCHE };
      var items = [];
      for (var i = 0; i < results.length && i < MAX_RESULTS; i++) {
        items.push({ title: results[i].title, url: results[i].url, snippet: results[i].snippet, source: results[i].source });
      }
      return { results: items, engine: engine };
    }, function () {
      return { ok: false, error: MSG_ECHEC_RECHERCHE };
    });
  }

  // Import de page : body { url }. Renvoie { ok:true, …champs extraits } ou { ok:false, error }.
  function fetchPage(body) {
    if (!pluginHttp() && estIOS()) return Promise.resolve({ ok: false, error: MSG_IOS });
    if (!pluginHttp() && !fetchNatif) return Promise.resolve({ ok: false, error: MSG_INDISPO });
    var v = corpsObjet(body);
    var raw = typeof v.url === "string" ? v.url : "";
    var norm = normalizeUrl(raw);
    if (norm.error) return Promise.resolve({ ok: false, error: norm.error });
    var url = norm.url;
    return download(url, TIMEOUT_PAGE_MS).then(function (page) {
      if (!page.ok) return { ok: false, error: downloadErrorMessage(page) };
      if (!String(page.body || "").trim()) return { ok: false, error: "La page reçue est vide." };
      try {
        return extractPage(url, page.body, page.finalUrl);
      } catch (e) {
        return { ok: false, error: "Impossible d’analyser le contenu de cette page." };
      }
    }, function () {
      return { ok: false, error: "Impossible de joindre ce site (vérifiez la connexion ou l’adresse)." };
    });
  }

  window.WMWeb = { available: available, search: search, fetch: fetchPage };
})();
