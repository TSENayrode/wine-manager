#!/usr/bin/env node
/*
 * Wine Manager — personnalise le projet Android généré par « cap add android » :
 *   1) icône de lancement (logo Wine Manager) ;
 *   2) bouton retour du téléphone et mise à jour intégrée (MainActivity.java :
 *      window.wmRetour et pont window.WMUpdate qui télécharge l’APK et ouvre
 *      l’écran d’installation Android) ;
 *   3) manifeste : permission REQUEST_INSTALL_PACKAGES et FileProvider
 *      (res/xml/file_paths.xml, cache « maj/ ») pour partager l’APK téléchargée ;
 *   4) signature fixe (signing/wm-update.p12) : toutes les versions sont signées
 *      avec la même clé, Android accepte donc la mise à jour par-dessus sans
 *      désinstaller ni perdre les données ;
 *   5) zones de sécurité : barres système bordeaux (comme la couleur de thème de la
 *      PWA) et fond de fenêtre assorti (res/values/styles.xml). Avec
 *      « android.adjustMarginsForEdgeToEdge = auto » (capacitor.config.json),
 *      Android 15+ place la WebView sous les barres système en lui ajoutant des
 *      marges natives : l’heure, la batterie, l’encoche et la barre de gestes ne
 *      recouvrent plus l’interface.
 * Usage : node scripts/apply-android.js   (depuis capacitor/, après « cap sync android » et avant Gradle)
 *
 * Source : resources/mipmap-<densité>/{ic_launcher,ic_launcher_round,ic_launcher_foreground}.png
 * Cible  : android/app/src/main/res/mipmap-<densité>/ (mêmes fichiers), plus
 *          res/values/ic_launcher_background.xml (couleur #571226) et
 *          res/mipmap-anydpi-v26/ic_launcher{,_round}.xml (icône adaptative) ;
 *          native/MainActivity.java → android/app/src/main/java/<appId>/MainActivity.java ;
 *          AndroidManifest.xml (permission + FileProvider) et res/xml/file_paths.xml ;
 *          signing/wm-update.p12 → android/app/wm-update.p12 + signingConfigs dans build.gradle.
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

// 6) Manifeste : permission d’installer une APK + FileProvider pour partager l’APK téléchargée.
const filePathsPath = path.join(RES, "xml", "file_paths.xml");
if (!fs.existsSync(manifestPath)) stop("AndroidManifest.xml introuvable : " + manifestPath);
let manifestSrc = fs.readFileSync(manifestPath, "utf8");
let manifestModifie = false;
if (manifestSrc.indexOf("REQUEST_INSTALL_PACKAGES") === -1) {
  if (manifestSrc.indexOf("</manifest>") === -1) stop("AndroidManifest.xml sans balise </manifest>");
  manifestSrc = manifestSrc.replace("</manifest>", '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n</manifest>');
  manifestModifie = true;
}
if (manifestSrc.indexOf("androidx.core.content.FileProvider") === -1) {
  if (manifestSrc.indexOf("</application>") === -1) stop("AndroidManifest.xml sans balise </application>");
  const fournisseur = [
    '        <provider',
    '            android:name="androidx.core.content.FileProvider"',
    '            android:authorities="${applicationId}.fileprovider"',
    '            android:exported="false"',
    '            android:grantUriPermissions="true">',
    '            <meta-data',
    '                android:name="android.support.FILE_PROVIDER_PATHS"',
    '                android:resource="@xml/file_paths" />',
    '        </provider>',
    ''
  ].join("\n");
  const fermeApp = manifestSrc.indexOf("    </application>") !== -1 ? "    </application>" : "</application>";
  manifestSrc = manifestSrc.replace(fermeApp, fournisseur + fermeApp);
  manifestModifie = true;
}
if (manifestModifie) fs.writeFileSync(manifestPath, manifestSrc, "utf8");

// res/xml/file_paths.xml : le cache de l’application (dont maj/) doit être partageable via FileProvider.
fs.mkdirSync(path.dirname(filePathsPath), { recursive: true });
if (!fs.existsSync(filePathsPath)) {
  const chemins = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<paths xmlns:android="http://schemas.android.com/apk/res/android">',
    '    <cache-path name="wm_update" path="maj/" />',
    "</paths>",
    ""
  ].join("\n");
  fs.writeFileSync(filePathsPath, chemins, "utf8");
} else {
  const chemins = fs.readFileSync(filePathsPath, "utf8");
  if (chemins.indexOf("<cache-path") === -1) {
    if (chemins.indexOf("</paths>") === -1) stop("res/xml/file_paths.xml sans balise </paths>");
    fs.writeFileSync(filePathsPath, chemins.replace("</paths>", '    <cache-path name="wm_update" path="maj/" />\n</paths>'), "utf8");
  }
}
const manifestFinal = fs.readFileSync(manifestPath, "utf8");
if (manifestFinal.indexOf("REQUEST_INSTALL_PACKAGES") === -1) stop("permission REQUEST_INSTALL_PACKAGES absente du manifeste");
if (manifestFinal.indexOf("androidx.core.content.FileProvider") === -1) stop("FileProvider absent du manifeste");
if (!fs.existsSync(filePathsPath) || fs.readFileSync(filePathsPath, "utf8").indexOf("<cache-path") === -1) stop("res/xml/file_paths.xml sans cache-path");
console.log("Manifeste : permission REQUEST_INSTALL_PACKAGES, FileProvider " + appId + ".fileprovider, res/xml/file_paths.xml (cache maj/).");

// 7) Signature fixe : la même clé pour toutes les versions, sinon Android refuse la mise à jour par-dessus.
const p12Src = path.join(ROOT, "signing", "wm-update.p12");
const gradlePath = path.join(ROOT, "android", "app", "build.gradle");
if (!fs.existsSync(p12Src)) stop("fichier source manquant : " + p12Src);
const p12 = fs.readFileSync(p12Src);
if (p12.length < 100 || p12[0] !== 0x30) stop("signing/wm-update.p12 n’est pas un fichier PKCS12 valide");
fs.copyFileSync(p12Src, path.join(ROOT, "android", "app", "wm-update.p12"));
if (!fs.existsSync(gradlePath)) stop("build.gradle introuvable : " + gradlePath);
let gradle = fs.readFileSync(gradlePath, "utf8");
if (gradle.indexOf("wm-update.p12") === -1) {
  const blocAndroid = gradle.match(/android \{\r?\n/);
  if (!blocAndroid) stop("bloc « android { » introuvable dans android/app/build.gradle");
  const nl = gradle.indexOf("\r\n") !== -1 ? "\r\n" : "\n";
  const signature = [
    "    signingConfigs {",
    "        debug {",
    '            storeFile file("wm-update.p12")',
    '            storePassword "android"',
    '            keyAlias "wm-update"',
    '            keyPassword "android"',
    "        }",
    "    }",
    ""
  ].join(nl);
  const pos = blocAndroid.index + blocAndroid[0].length;
  gradle = gradle.slice(0, pos) + signature + gradle.slice(pos);
  fs.writeFileSync(gradlePath, gradle, "utf8");
}
const gradleFinal = fs.readFileSync(gradlePath, "utf8");
if (gradleFinal.indexOf('storeFile file("wm-update.p12")') === -1) stop("signingConfigs wm-update.p12 absent de build.gradle");
if (!/keyAlias "wm-update"/.test(gradleFinal)) stop("keyAlias wm-update absent de build.gradle");
console.log("Signature : clé fixe signing/wm-update.p12 copiée dans android/app/, signingConfigs.debug réglée (alias wm-update).");

// 8) Zones de sécurité Android : barres système bordeaux (même couleur que le theme-color de la PWA) et fond de fenêtre assorti.
//    Avec « android.adjustMarginsForEdgeToEdge = auto » (capacitor.config.json), Android 15+ applique des marges natives à la WebView
//    (systemBars + displayCutout) : le haut de l’interface n’est plus recouvert par l’heure, la batterie ou l’encoche, ni le bas par la barre de gestes.
//    La bande visible derrière les barres système prend la couleur de fond de fenêtre ci-dessous.
const stylesPath = path.join(RES, "values", "styles.xml");
if (!fs.existsSync(stylesPath)) stop("res/values/styles.xml introuvable : " + stylesPath);
const BARRE_COULEUR = "#5c1226";
const themeItems = [
  ["android:windowBackground", BARRE_COULEUR],
  ["android:statusBarColor", BARRE_COULEUR],
  ["android:windowLightStatusBar", "false"],
  ["android:windowLightNavigationBar", "false"]
];
const OUVERTURE_THEME = '<style name="AppTheme.NoActionBar"';
let styles = fs.readFileSync(stylesPath, "utf8");
const debutTheme = styles.indexOf(OUVERTURE_THEME);
if (debutTheme === -1) stop("style AppTheme.NoActionBar introuvable dans res/values/styles.xml");
const finTheme = styles.indexOf("</style>", debutTheme);
if (finTheme === -1) stop("balise </style> de AppTheme.NoActionBar introuvable dans res/values/styles.xml");
const blocTheme = styles.slice(debutTheme, finTheme);
const nlStyles = styles.indexOf("\r\n") !== -1 ? "\r\n" : "\n";
const ajouts = [];
for (const item of themeItems) {
  if (blocTheme.indexOf('<item name="' + item[0] + '">') === -1) ajouts.push('        <item name="' + item[0] + '">' + item[1] + "</item>");
}
let themeModifie = false;
if (ajouts.length) {
  // Insertion avant la ligne de fermeture </style> du thème (en gardant l’indentation existante).
  const debutLigne = styles.lastIndexOf("\n", finTheme) + 1;
  const indentation = /^[ \t]*$/.test(styles.slice(debutLigne, finTheme)) ? debutLigne : finTheme;
  styles = styles.slice(0, indentation) + ajouts.join(nlStyles) + nlStyles + styles.slice(indentation);
  fs.writeFileSync(stylesPath, styles, "utf8");
  themeModifie = true;
}
const stylesFinal = fs.readFileSync(stylesPath, "utf8");
const debutFinal = stylesFinal.indexOf(OUVERTURE_THEME);
const blocFinal = stylesFinal.slice(debutFinal, stylesFinal.indexOf("</style>", debutFinal));
for (const item of themeItems) {
  if (blocFinal.indexOf('name="' + item[0] + '">' + item[1] + "<") === -1) stop("réglage " + item[0] + " = " + item[1] + " absent de AppTheme.NoActionBar");
}
console.log("Zones de sécurité : " + (themeModifie ? "thème Android complété" : "thème Android déjà réglé") + " (barres " + BARRE_COULEUR + ", icônes claires, fond de fenêtre " + BARRE_COULEUR + ").");


console.log("apply-android : " + copied + " icônes copiées dans " + DENSITIES.length + " densités, fond " + BACKGROUND_COLOR + ", icônes adaptatives écrites (mipmap-anydpi-v26), MainActivity.java (retour + mise à jour APK) installé, permission d’installation + FileProvider + signature fixe prêts.");
