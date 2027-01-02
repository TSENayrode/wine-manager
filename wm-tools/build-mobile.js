#!/usr/bin/env node
/*
 * Wine Manager — assemble la version mobile 100 % statique dans dist-mobile/.
 * Usage : node wm-tools/build-mobile.js [--out <dossier>]
 * Node >= 18, aucune dépendance npm. Le dossier de sortie est recréé à chaque exécution.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const WEB_DIR = path.join(ROOT, "web");
const MOBILE_DIR = path.join(ROOT, "mobile");
const ASSETS_DIR = path.join(ROOT, "assets");
const CARGO_TOML = path.join(ROOT, "Cargo.toml");
const VERSION_MARKER = "__WM_VERSION__";

const WEB_FILES = ["index.html", "style.css", "app.js", "geo.js", "geo-data.js", "geo-maps.js", "fiche.js", "qr.js", "temp.js", "favicon.png"];
const REQUIRED_MOBILE_FILES = [
  "wm-web.js", "wm-static.js", "sw.js", "manifest.webmanifest",
  "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png"
];
const APP_SCRIPTS = ["geo-data.js", "geo-maps.js", "geo.js", "fiche.js", "qr.js", "temp.js", "app.js"];
const THEME_COLOR = "#5c1226";

function fail(msg) { throw new Error(msg); }

function readVersion() {
  const toml = fs.readFileSync(CARGO_TOML, "utf8");
  const pkg = toml.match(/\[package\]([\s\S]*?)(?:\n\[|$)/);
  if (!pkg) fail("Section [package] introuvable dans Cargo.toml.");
  const m = pkg[1].match(/^\s*version\s*=\s*"([^"]+)"/m);
  if (!m || !m[1].trim()) fail("Version introuvable dans la section [package] de Cargo.toml.");
  return m[1].trim();
}

function isInside(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function checkOutputDir(outDir) {
  const resolved = path.resolve(outDir);
  const parsed = path.parse(resolved);
  if (resolved === parsed.root) fail("Dossier de sortie refusé (racine du disque) : " + resolved);
  if (resolved === ROOT) fail("Dossier de sortie refusé : choisissez un sous-dossier (par défaut dist-mobile).");
  // La sortie ne doit être ni un dossier source, ni à l’intérieur d’un dossier source, ni contenir le dépôt.
  const forbidden = [WEB_DIR, MOBILE_DIR, ASSETS_DIR, path.join(ROOT, "src"), path.join(ROOT, "wm-tools"), path.join(ROOT, ".git")];
  for (const dir of forbidden) {
    if (resolved === path.resolve(dir) || isInside(resolved, dir)) {
      fail("Dossier de sortie refusé car il chevauche un dossier source : " + resolved);
    }
  }
  if (isInside(ROOT, resolved)) fail("Dossier de sortie refusé car il contient le dépôt : " + resolved);
  return resolved;
}

function parseArgs(argv) {
  let outDir = path.join(ROOT, "dist-mobile");
  let help = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") { help = true; continue; }
    if (arg === "--out") {
      if (i + 1 >= argv.length || !argv[i + 1] || argv[i + 1].startsWith("--")) fail("Option --out : indiquez un dossier de sortie.");
      outDir = path.resolve(process.cwd(), argv[++i]);
      continue;
    }
    if (arg.startsWith("--out=")) {
      const val = arg.slice("--out=".length);
      if (!val) fail("Option --out= : indiquez un dossier de sortie.");
      outDir = path.resolve(process.cwd(), val);
      continue;
    }
    fail("Option inconnue : " + arg + " (utilisez --help).");
  }
  return { help, outDir };
}

function usage() {
  return [
    "Wine Manager — build de la version mobile statique",
    "",
    "Usage : node wm-tools/build-mobile.js [--out <dossier>]",
    "",
    "Sans option, la sortie est dist-mobile/ à la racine du dépôt.",
    "Le dossier de sortie est entièrement recréé. Aucune dépendance npm n’est nécessaire."
  ].join("\n");
}

// Remplace toutes les occurrences d’un marqueur (sans regex, pour éviter tout souci d’échappement).
function replaceAll(text, search, replacement) {
  return text.split(search).join(replacement);
}

function copyWebFile(name, outDir) {
  let src = path.join(WEB_DIR, name);
  if (name === "favicon.png" && !fs.existsSync(src)) {
    // Le dépôt n’a pas de web/favicon.png : le serveur Rust sert assets/icon-256.png sous /favicon.png.
    src = path.join(ASSETS_DIR, "icon-256.png");
    if (!fs.existsSync(src)) fail("favicon introuvable : ni web/favicon.png ni assets/icon-256.png.");
  }
  if (!fs.existsSync(src)) fail("Fichier web manquant : " + path.relative(ROOT, src));
  fs.copyFileSync(src, path.join(outDir, name));
}

function copyMobileFiles(outDir) {
  const entries = fs.readdirSync(MOBILE_DIR, { withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.startsWith(".") && !e.name.endsWith("~"))
    .map((e) => e.name)
    .sort();
  for (const name of entries) fs.copyFileSync(path.join(MOBILE_DIR, name), path.join(outDir, name));
  for (const name of REQUIRED_MOBILE_FILES) {
    if (!entries.includes(name)) fail("Fichier mobile manquant : mobile/" + name);
  }
  return entries;
}

function buildIndexHtml(version) {
  let html = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");

  // 1) Références absolues /xxx -> relatives xxx (indispensable sous /wine-manager/ et en file://).
  const assetFiles = ["style.css", "favicon.png", "geo-data.js", "geo-maps.js", "geo.js", "fiche.js", "qr.js", "temp.js", "app.js"];
  for (const name of assetFiles) {
    const abs = '"/' + name + '"';
    const rel = '"' + name + '"';
    if (html.split(abs).length === 1) fail("Référence absolue introuvable dans web/index.html : " + abs);
    html = replaceAll(html, 'href=' + abs, 'href=' + rel);
    html = replaceAll(html, 'src=' + abs, 'src=' + rel);
  }
  const leftover = html.match(/(?:href|src)="\/(?!\/)/);
  if (leftover) fail("Référence absolue non gérée dans web/index.html : " + leftover[0]);

  // 2) Icône Apple (iPhone/iPad) : 180×180 opaque dédiée, sans coins transparents (iOS applique son masque).
  const appleRe = /<link rel="apple-touch-icon"[^>]*>/;
  const APPLE_ICON_TAG = '<link rel="apple-touch-icon" sizes="180x180" href="apple-touch-icon.png">';
  if (appleRe.test(html)) html = html.replace(appleRe, APPLE_ICON_TAG);

  // 3) Métadonnées PWA dans le <head>.
  const headTags = [
    '<link rel="manifest" href="manifest.webmanifest">',
    '<meta name="theme-color" content="' + THEME_COLOR + '">',
    '<meta name="mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-title" content="Wine Manager">',
    '<meta name="apple-mobile-web-app-status-bar-style" content="default">'
  ];
  if (!appleRe.test(html)) headTags.push(APPLE_ICON_TAG);
  if (html.indexOf("</head>") === -1) fail("Balise </head> introuvable dans web/index.html.");
  html = html.replace("</head>", headTags.join("\n") + "\n</head>");

  // 4) Recherche web Capacitor (wm-web.js) puis shim statique, chargés avant le premier script de l’application (geo-data.js).
  const firstScriptRe = /^([ \t]*)<script src="(?:geo-data|geo-maps|geo|fiche|qr|temp|app)\.js"><\/script>/m;
  const firstScript = html.match(firstScriptRe);
  if (!firstScript) fail("Impossible de localiser le premier script de l’application dans web/index.html.");
  const indent = firstScript[1];
  const webTag = indent + '<script src="wm-web.js"></script>\n';
  const shimTag = indent + '<script src="wm-static.js"></script>\n';
  html = html.replace(firstScriptRe, (match) => webTag + shimTag + match);

  // 5) Vérifications finales : ordre wm-web.js → wm-static.js → scripts de l’application.
  const idxWeb = html.indexOf('<script src="wm-web.js"></script>');
  const idxShim = html.indexOf('<script src="wm-static.js"></script>');
  const idxApp = html.indexOf('<script src="app.js"></script>');
  if (idxWeb === -1 || idxShim === -1 || idxApp === -1) fail("Balise script wm-web.js, wm-static.js ou app.js introuvable dans index.html généré.");
  if (!(idxWeb < idxShim && idxShim < idxApp)) fail("Ordre des scripts incorrect : wm-web.js puis wm-static.js doivent précéder app.js.");
  const firstAppRe = /<script src="(?:geo-data|geo-maps|geo|fiche|qr|temp|app)\.js"><\/script>/;
  const firstApp = html.match(firstAppRe);
  if (!firstApp || idxShim > html.indexOf(firstApp[0])) fail("wm-static.js doit être placé avant le premier script de l’application.");
  for (const name of ["manifest.webmanifest", "apple-touch-icon.png", '"theme-color"', '"apple-mobile-web-app-capable"', '"apple-mobile-web-app-title"']) {
    if (html.indexOf(name) === -1) fail("Élément PWA manquant dans index.html : " + name);
  }
  // Le marqueur de version n’est pas utilisé dans index.html aujourd’hui, mais on le remplace par prudence.
  html = replaceAll(html, VERSION_MARKER, version);
  // 6) Contournement du cache des anciens service workers : chaque asset local porte la version en paramètre
  //    (?v=0.10.6). Au premier lancement après l’installation d’une nouvelle APK, l’ancien service worker
  //    (cache-first sur les assets) ne retrouve plus ses anciennes URL en cache et sert les fichiers frais.
  const versioned = ["style.css", "favicon.png", "geo-data.js", "geo-maps.js", "geo.js", "fiche.js", "qr.js", "temp.js", "app.js", "wm-web.js", "wm-static.js"];
  for (const name of versioned) {
    html = replaceAll(html, 'href="' + name + '"', 'href="' + name + '?v=' + version + '"');
    html = replaceAll(html, 'src="' + name + '"', 'src="' + name + '?v=' + version + '"');
  }
  return html;
}

function injectVersion(outDir, fileName, version) {
  const file = path.join(outDir, fileName);
  if (!fs.existsSync(file)) fail("Fichier à versionner manquant : " + fileName);
  let text = fs.readFileSync(file, "utf8");
  const count = text.split(VERSION_MARKER).length - 1;
  if (count === 0) fail("Marqueur " + VERSION_MARKER + " introuvable dans " + fileName + ".");
  text = replaceAll(text, VERSION_MARKER, version);
  fs.writeFileSync(file, text, "utf8");
  return count;
}

function formatSize(bytes) {
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(2) + " Mo";
  if (bytes >= 1024) return (bytes / 1024).toFixed(1) + " Ko";
  return bytes + " o";
}

function listFiles(dir, base) {
  base = base || dir;
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...listFiles(full, base));
    else result.push({ path: path.relative(base, full).split(path.sep).join("/"), size: fs.statSync(full).size });
  }
  return result;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log(usage()); return; }
  const version = readVersion();
  const outDir = checkOutputDir(args.outDir);

  // Sortie recréée proprement pour ne jamais conserver de fichier obsolète.
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  // 1) Fichiers web (liste blanche : aucun fichier de test ou de développement n’est copié).
  for (const name of WEB_FILES) copyWebFile(name, outDir);

  // 2) Fichiers mobiles (shim, service worker, manifeste, icônes…).
  const mobileFiles = copyMobileFiles(outDir);

  // 3) index.html adapté au sous-chemin et au mode statique.
  fs.writeFileSync(path.join(outDir, "index.html"), buildIndexHtml(version), "utf8");

  // 4) Version injectée dans le shim et le service worker.
  const shimCount = injectVersion(outDir, "wm-static.js", version);
  const swCount = injectVersion(outDir, "sw.js", version);

  // 5) GitHub Pages : pas de traitement Jekyll (fichiers servis tels quels).
  fs.writeFileSync(path.join(outDir, ".nojekyll"), "", "utf8");

  // Vérifications : plus aucun marqueur, références relatives, shim avant app.js.
  const files = listFiles(outDir);
  for (const f of files) {
    if (!/\.(js|html|webmanifest|json)$/i.test(f.path)) continue;
    const text = fs.readFileSync(path.join(outDir, f.path), "utf8");
    if (text.indexOf(VERSION_MARKER) !== -1) fail("Marqueur de version non remplacé dans " + f.path);
  }
  const indexOut = fs.readFileSync(path.join(outDir, "index.html"), "utf8");
  if (/(?:href|src)="\/(?!\/)/.test(indexOut)) fail("Référence absolue restante dans index.html généré.");

  const total = files.reduce((sum, f) => sum + f.size, 0);
  const width = Math.max(24, ...files.map((f) => f.path.length + 3));
  let relOut = path.relative(ROOT, outDir).split(path.sep).join("/");
  if (!relOut || relOut.startsWith("..")) relOut = outDir;
  console.log("Wine Manager mobile v" + version + " → " + relOut + "/");
  for (const f of files) console.log("  " + (f.path + " ").padEnd(width, ".") + " " + formatSize(f.size).padStart(9));
  console.log("Total : " + files.length + " fichier" + (files.length > 1 ? "s" : "") + ", " + formatSize(total) + " (" + total + " octets)");
  console.log("Version " + version + " injectée dans wm-static.js (" + shimCount + ") et sw.js (" + swCount + ").");
}

try {
  main();
} catch (err) {
  console.error("Erreur de build mobile : " + (err && err.message ? err.message : String(err)));
  process.exit(1);
}
