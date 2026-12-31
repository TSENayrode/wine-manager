/*
 * Wine Manager — service worker de la version mobile statique.
 * App-shell mis en cache pour un fonctionnement hors-ligne après le premier chargement.
 * Stratégie : network-first pour la page (index.html), cache-first pour les assets.
 * Les URL contenant /api/ ne sont JAMAIS interceptées (elles sont gérées par wm-static.js).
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
      return cache.addAll(APP_SHELL);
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

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;

  var url;
  try { url = new URL(request.url); } catch (e) { return; }

  // Règle absolue : aucune URL contenant /api/ n’est interceptée par le service worker.
  if (url.pathname.indexOf("/api/") !== -1 || url.href.indexOf("/api/") !== -1) return;
  // Les ressources d’un autre domaine (ex. API GitHub des releases) passent directement par le réseau.
  if (url.origin !== self.location.origin) return;

  // Page HTML : network-first, repli sur la coquille en cache hors-ligne.
  if (isNavigation(request, url)) {
    event.respondWith(
      fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) { cache.put("index.html", copy); });
        }
        return response;
      }).catch(function () {
        return caches.match("index.html").then(function (cached) {
          return cached || caches.match("./");
        });
      })
    );
    return;
  }

  // Assets : cache-first, puis réseau (mis en cache pour les prochains chargements hors-ligne).
  event.respondWith(
    caches.match(request).then(function (cached) {
      if (cached) return cached;
      return fetch(request).then(function (response) {
        if (response && response.ok && response.type === "basic") {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      });
    })
  );
});
