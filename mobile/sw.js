/*
 * Wine Manager — service worker de la version mobile statique (PWA navigateur).
 * App-shell mis en cache pour un fonctionnement hors-ligne après le premier chargement.
 * Stratégie : network-first pour la page (index.html) ET pour les assets de l’app-shell,
 * avec repli sur le cache hors-ligne. Seuls les fichiers listés dans APP_SHELL sont gérés.
 * Les URL contenant /api/, les URL internes de Capacitor (/_capacitor_…, ?u=) et les
 * autres domaines ne sont JAMAIS interceptées : elles passent directement par le réseau.
 * Ce service worker n’est pas enregistré dans l’APK Android (voir wm-static.js).
 */
"use strict";

// Le script de build remplace ce marqueur par la version de Cargo.toml.
var CACHE_PREFIX = "wm-mobile-";
var CACHE_NAME = CACHE_PREFIX + "__WM_VERSION__";
var APP_SHELL = [
  "./",
  "index.html",
  "style.css",
  "app.js",
  "geo-data.js",
  "geo-maps.js",
  "geo.js",
  "fiche.js",
  "qr.js",
  "temp.js",
  "favicon.png",
  "wm-web.js",
  "wm-static.js",
  "manifest.webmanifest",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "apple-touch-icon.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      // cache: "reload" force la lecture réseau : jamais l’ancien contenu du cache HTTP.
      return cache.addAll(APP_SHELL.map(function (u) {
        return new Request(u, { cache: "reload" });
      }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME) return caches.delete(key);
        return Promise.resolve(false);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function isNavigation(request, url) {
  if (request.mode === "navigate") return true;
  if (url.pathname.charAt(url.pathname.length - 1) === "/") return true;
  return /\/index\.html$/.test(url.pathname);
}

// Vrai si l’URL correspond à un fichier de l’app-shell (liste blanche, sous-chemin /wine-manager/ accepté).
function dansAppShell(url) {
  var p = url.pathname;
  for (var i = 0; i < APP_SHELL.length; i++) {
    var nom = APP_SHELL[i];
    if (nom === "./") continue;
    if (p === nom || p.slice(-(nom.length + 1)) === "/" + nom) return true;
  }
  return false;
}

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;

  var url;
  try { url = new URL(request.url); } catch (e) { return; }

  // Règle absolue : aucune URL contenant /api/ n’est interceptée par le service worker.
  if (url.pathname.indexOf("/api/") !== -1 || url.href.indexOf("/api/") !== -1) return;
  // URL internes de Capacitor (proxy HTTP natif /_capacitor_http_interceptor_?u=…, plugins) :
  // jamais servies ni mises en cache par le service worker.
  if (url.pathname.indexOf("/_capacitor_") !== -1 || url.href.indexOf("_capacitor_") !== -1 || url.searchParams.has("u")) return;
  // Les ressources d’un autre domaine (ex. API GitHub des releases) passent directement par le réseau.
  if (url.origin !== self.location.origin) return;

  // Page HTML : network-first, repli sur la coquille en cache hors-ligne.
  if (isNavigation(request, url)) {
    event.respondWith(
      fetch(request).then(function (response) {
        if (response && response.ok && response.type === "basic") {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) { cache.put("index.html", copy); });
        }
        return response;
      }).catch(function () {
        return caches.match("index.html", { ignoreSearch: true }).then(function (cached) {
          return cached || caches.match("./");
        });
      })
    );
    return;
  }

  // Hors app-shell (fichier inconnu, requête d’extension…) : aucune interception.
  if (!dansAppShell(url)) return;

  // Assets de l’app-shell : network-first (contenu frais dès qu’Internet répond),
  // repli sur le cache pour le hors-ligne.
  event.respondWith(
    fetch(request).then(function (response) {
      if (response && response.ok && response.type === "basic") {
        var copy = response.clone();
        caches.open(CACHE_NAME).then(function (cache) { cache.put(request, copy); });
      }
      return response;
    }).catch(function () {
      return caches.match(request, { ignoreSearch: true });
    })
  );
});
