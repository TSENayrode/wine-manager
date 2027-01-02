#!/usr/bin/env node
/*
 * Wine Manager — prépare capacitor/www à partir de dist-mobile/.
 * Usage : node scripts/prepare-web.js [--no-build]
 *   1) exécute wm-tools/build-mobile.js (sauf --no-build) pour régénérer dist-mobile/ ;
 *   2) vérifie la présence des fichiers clés (dont wm-web.js) et l’ordre des scripts ;
 *   3) vide www/ puis copie dist-mobile/ dedans ;
 *   4) vérifie le résultat et affiche la version.
 * Node >= 18, aucune dépendance npm.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const CAP_DIR = path.resolve(__dirname, "..");
const ROOT = path.resolve(CAP_DIR, "..");
const DIST_DIR = path.join(ROOT, "dist-mobile");
const WWW_DIR = path.join(CAP_DIR, "www");
const BUILD_SCRIPT = path.join(ROOT, "wm-tools", "build-mobile.js");
const CARGO_TOML = path.join(ROOT, "Cargo.toml");
const REQUIRED = ["index.html", "app.js", "style.css", "geo-data.js", "geo-maps.js", "geo.js", "fiche.js", "qr.js", "temp.js", "favicon.png", "wm-web.js", "wm-static.js", "sw.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png"];

function fail(msg) { console.error("Erreur prepare-web : " + msg); process.exit(1); }

function readVersion() {
  const toml = fs.readFileSync(CARGO_TOML, "utf8");
  const pkg = toml.match(/\[package\]([\s\S]*?)(?:\n\[|$)/);
  const m = pkg && pkg[1].match(/^\s*version\s*=\s*"([^"]+)"/m);
  if (!m) fail("version introuvable dans Cargo.toml.");
  return m[1].trim();
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true }).sort(function (a, b) { return a.name.localeCompare(b.name); });
  let count = 0;
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name.endsWith("~")) continue;
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) count += copyDir(from, to);
    else if (entry.isFile()) { fs.copyFileSync(from, to); count++; }
  }
  return count;
}

function checkTree(dir, label) {
  for (const name of REQUIRED) {
    if (!fs.existsSync(path.join(dir, name))) fail(label + " : fichier manquant " + name);
  }
  const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  // Les balises script portent ?v=<version> (contournement du cache des anciens service workers) : le paramètre est facultatif ici.
  const posScript = function (src, name) {
    const re = new RegExp('<script src="' + name.replace(/\./g, "\\.") + '(?:\\?[^"]*)?"></script>');
    const m = src.match(re);
    return m ? m.index : -1;
  };
  const idxWeb = posScript(html, "wm-web.js");
  const idxShim = posScript(html, "wm-static.js");
  const idxApp = posScript(html, "app.js");
  if (idxWeb === -1 || idxShim === -1 || idxApp === -1) fail(label + " : balises script wm-web.js / wm-static.js / app.js introuvables dans index.html.");
  if (!(idxWeb < idxShim && idxShim < idxApp)) fail(label + " : ordre des scripts incorrect (attendu wm-web.js puis wm-static.js avant app.js).");
  const idxQr = posScript(html, "qr.js");
  const idxTemp = posScript(html, "temp.js");
  if (idxQr === -1 || idxTemp === -1) fail(label + " : balises script qr.js / temp.js introuvables dans index.html.");
  if (!(idxQr < idxTemp && idxTemp < idxApp)) fail(label + " : ordre des scripts incorrect (attendu qr.js puis temp.js avant app.js).");
  const sw = fs.readFileSync(path.join(dir, "sw.js"), "utf8");
  if (sw.indexOf('"wm-web.js"') === -1 || sw.indexOf('"wm-web.js"') > sw.indexOf('"wm-static.js"')) fail(label + " : sw.js doit lister wm-web.js dans APP_SHELL avant wm-static.js.");
  if (sw.indexOf("__WM_VERSION__") !== -1) fail(label + " : marqueur de version non remplacé dans sw.js.");
  const web = fs.readFileSync(path.join(dir, "wm-web.js"), "utf8");
  if (web.indexOf("window.WMWeb") === -1) fail(label + " : wm-web.js ne semble pas exposer window.WMWeb.");
}

function main() {
  const args = process.argv.slice(2);
  const noBuild = args.indexOf("--no-build") !== -1;
  for (const a of args) if (a !== "--no-build") fail("option inconnue : " + a);
  const version = readVersion();

  if (!noBuild) {
    if (!fs.existsSync(BUILD_SCRIPT)) fail("script de build introuvable : " + BUILD_SCRIPT);
    console.log("→ build mobile statique (wm-tools/build-mobile.js)");
    const res = spawnSync(process.execPath, [BUILD_SCRIPT], { cwd: ROOT, stdio: "inherit" });
    if (res.error) fail("exécution de build-mobile.js impossible : " + res.error.message);
    if (res.status !== 0) fail("build-mobile.js a échoué (code " + res.status + ").");
  }
  if (!fs.existsSync(DIST_DIR)) fail("dist-mobile/ introuvable : lancez node wm-tools/build-mobile.js.");
  checkTree(DIST_DIR, "dist-mobile");

  // www/ est entièrement recréé pour ne jamais embarquer de fichier obsolète.
  fs.rmSync(WWW_DIR, { recursive: true, force: true });
  fs.mkdirSync(WWW_DIR, { recursive: true });
  const count = copyDir(DIST_DIR, WWW_DIR);
  checkTree(WWW_DIR, "www");

  console.log("capacitor/www prêt : " + count + " fichier(s), Wine Manager v" + version + ".");
  console.log("Ordre des scripts : wm-web.js → wm-static.js → geo-data.js → geo-maps.js → geo.js → fiche.js → qr.js → temp.js → app.js");
}

try { main(); } catch (err) { fail(err && err.message ? err.message : String(err)); }
