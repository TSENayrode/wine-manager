#!/usr/bin/env node
/*
 * Wine Manager — personnalise le projet Android généré par « cap add android » :
 *   1) icône de lancement (logo Wine Manager) ;
 *   2) bouton retour du téléphone (MainActivity.java qui appelle window.wmRetour).
 * Usage : node scripts/apply-android.js   (depuis capacitor/, après « cap sync android » et avant Gradle)
 *
 * Source : resources/mipmap-<densité>/{ic_launcher,ic_launcher_round,ic_launcher_foreground}.png
 * Cible  : android/app/src/main/res/mipmap-<densité>/ (mêmes fichiers), plus
 *          res/values/ic_launcher_background.xml (couleur #571226) et
 *          res/mipmap-anydpi-v26/ic_launcher{,_round}.xml (icône adaptative) ;
 *          native/MainActivity.java → android/app/src/main/java/<appId>/MainActivity.java.
 * Script idempotent, sans dépendance npm (Node >= 18).
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "resources");
const RES = path.join(ROOT, "android", "app", "src", "main", "res");
const DENSITIES = ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"];
const ICON_FILES = ["ic_launcher.png", "ic_launcher_round.png", "ic_launcher_foreground.png"];
const BACKGROUND_COLOR = "#571226";

function stop(message) {
  console.error("apply-android : " + message);
  process.exit(1);
}

if (!fs.existsSync(SRC)) stop("dossier resources/ introuvable : " + SRC);
if (!fs.existsSync(RES)) stop("projet Android introuvable (" + RES + ") : lancez « npx cap add android » d’abord.");

// 1) Icônes PNG par densité.
let copied = 0;
for (const d of DENSITIES) {
  const srcDir = path.join(SRC, "mipmap-" + d);
  const dstDir = path.join(RES, "mipmap-" + d);
  for (const name of ICON_FILES) {
    const from = path.join(srcDir, name);
    if (!fs.existsSync(from)) stop("fichier source manquant : " + from);
    fs.mkdirSync(dstDir, { recursive: true });
    fs.copyFileSync(from, path.join(dstDir, name));
    copied++;
  }
}

// 2) Couleur de fond de l’icône adaptative.
const valuesDir = path.join(RES, "values");
fs.mkdirSync(valuesDir, { recursive: true });
const bgXml = [
  '<?xml version="1.0" encoding="utf-8"?>',
  "<resources>",
  '    <color name="ic_launcher_background">' + BACKGROUND_COLOR + "</color>",
  "</resources>",
  ""
].join("\n");
fs.writeFileSync(path.join(valuesDir, "ic_launcher_background.xml"), bgXml, "utf8");

// 3) Icônes adaptatives (API 26+) : fond uni bordeaux + avant-plan transparent.
const anyDir = path.join(RES, "mipmap-anydpi-v26");
fs.mkdirSync(anyDir, { recursive: true });
const adaptiveXml = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">',
  '    <background android:drawable="@color/ic_launcher_background" />',
  '    <foreground android:drawable="@mipmap/ic_launcher_foreground" />',
  "</adaptive-icon>",
  ""
].join("\n");
for (const name of ["ic_launcher.xml", "ic_launcher_round.xml"]) {
  fs.writeFileSync(path.join(anyDir, name), adaptiveXml, "utf8");
}

// 4) Contrôle du manifeste : le lanceur doit référencer @mipmap/ic_launcher.
const manifestPath = path.join(ROOT, "android", "app", "src", "main", "AndroidManifest.xml");
if (fs.existsSync(manifestPath)) {
  const manifest = fs.readFileSync(manifestPath, "utf8");
  const icon = (manifest.match(/android:icon="([^"]+)"/) || [])[1] || "";
  const round = (manifest.match(/android:roundIcon="([^"]+)"/) || [])[1] || "";
  if (icon && icon !== "@mipmap/ic_launcher") stop("AndroidManifest.xml utilise android:icon=\"" + icon + "\" au lieu de @mipmap/ic_launcher");
  if (round && round !== "@mipmap/ic_launcher_round") stop("AndroidManifest.xml utilise android:roundIcon=\"" + round + "\" au lieu de @mipmap/ic_launcher_round");
  console.log("Manifeste : icône " + (icon || "(non trouvée)") + ", icône ronde " + (round || "(non trouvée)"));
}

// 5) Activité principale : bouton retour du téléphone → ferme la fenêtre ouverte (window.wmRetour).
const configPath = path.join(ROOT, "capacitor.config.json");
const appId = fs.existsSync(configPath) ? (JSON.parse(fs.readFileSync(configPath, "utf8")).appId || "") : "";
const nativePath = path.join(ROOT, "native", "MainActivity.java");
if (!appId) stop("appId introuvable dans capacitor.config.json");
if (!fs.existsSync(nativePath)) stop("fichier source manquant : " + nativePath);
const javaSrc = fs.readFileSync(nativePath, "utf8");
if (javaSrc.indexOf("package " + appId + ";") !== 0) stop("native/MainActivity.java n’a pas le package " + appId);
const mainJava = path.join(ROOT, "android", "app", "src", "main", "java", ...appId.split("."), "MainActivity.java");
if (!fs.existsSync(mainJava)) stop("MainActivity.java introuvable : " + mainJava);
fs.copyFileSync(nativePath, mainJava);
const javaDst = fs.readFileSync(mainJava, "utf8");
if (javaDst.indexOf("window.wmRetour") === -1) stop("MainActivity.java installé sans appel à window.wmRetour");
if (fs.existsSync(manifestPath)) {
  const manifest2 = fs.readFileSync(manifestPath, "utf8");
  if (!/android:name="\.MainActivity"/.test(manifest2) && !manifest2.includes(appId + ".MainActivity")) stop("AndroidManifest.xml ne déclare pas .MainActivity");
}

console.log("apply-android : " + copied + " icônes copiées dans " + DENSITIES.length + " densités, fond " + BACKGROUND_COLOR + ", icônes adaptatives écrites (mipmap-anydpi-v26), MainActivity.java (bouton retour) installé.");
