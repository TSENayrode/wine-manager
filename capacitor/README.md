# Wine Manager — version Android (Capacitor)

Ce dossier enveloppe la version mobile statique de Wine Manager (`dist-mobile/`, produite par `wm-tools/build-mobile.js`) dans une application Android native via **Capacitor 7**. L’APK généré est un APK **debug** signé avec une **clé fixe du projet** (`signing/wm-update.p12`) : il s’installe sur un téléphone (autoriser les sources inconnues) et chaque nouvelle version peut être installée par-dessus la précédente sans perdre les données. Il n’est pas destiné au Play Store.

La recherche web et l’import de page fonctionnent dans l’APK : `mobile/wm-web.js` (chargé avant `wm-static.js`) les exécute dans la WebView avec le plugin natif **CapacitorHttp** (`CapacitorHttp.enabled = true` dans `capacitor.config.json`), sans serveur Rust et sans blocage CORS.

## Mise à jour intégrée depuis l’application

Dans l’APK (v0.10.4 et suivantes), le bouton **« Installer la mise à jour »** des Paramètres télécharge la nouvelle APK depuis GitHub puis ouvre l’écran d’installation d’Android :

- `web/app.js` détecte l’APK (`estApkAndroid()` : application Capacitor + pont `window.WMUpdate.installer`), choisit l’asset `WineManager-android.apk` de la dernière release et appelle `window.WMUpdate.installer(url, version)`.
- `native/MainActivity.java` expose l’interface JavaScript `WMUpdate` (`@JavascriptInterface`). Elle télécharge l’APK dans `getCacheDir()/maj/WineManager-<version>.apk` sur un thread séparé, envoie la progression à `window.wmMajApkEtat({ etat: "telechargement", pct, recu, total })`, puis ouvre l’écran d’installation Android (`Intent.ACTION_VIEW` avec `FileProvider`, type `application/vnd.android.package-archive`). Si Android demande d’abord l’autorisation d’installer des applications inconnues (`REQUEST_INSTALL_PACKAGES`, API 26+), l’état `permission` est envoyé et l’écran de réglage de Wine Manager s’ouvre ; l’utilisateur revient dans l’application puis relance l’installation.
- États envoyés : `telechargement`, `permission`, `installation`, `attente` (téléchargement déjà en cours), `erreur` (`code` : `adresse`, `dossier`, `http`, `incomplet`, `telechargement`, `installation`).
- Dans l’APK, `mobile/wm-static.js` (`apkNatif()`) ne masque pas le bouton et ne remplace pas le statut de `app.js` (contrairement à la PWA, où la mise à jour passe par GitHub Releases).

**Clé de signature** : `signing/wm-update.p12` (PKCS12, RSA 2048, `CN=Wine Manager Update`, alias `wm-update`, mot de passe `android`) est copiée par `scripts/apply-android.js` dans `android/app/wm-update.p12` et déclarée dans `signingConfigs.debug` de `android/app/build.gradle`. Toutes les versions publiées à partir de la v0.10.4 partagent ainsi la même signature : Android accepte la mise à jour par-dessus et les données de l’application sont conservées. Les APK v0.10.3 et antérieures étaient signées avec des clés debug différentes (régénérées à chaque compilation CI) : une **désinstallation unique** est nécessaire pour passer à la v0.10.4 (les données de l’application sont alors perdues, comme lors de toute désinstallation), après quoi les mises à jour intégrées fonctionnent. Ne changez pas cette clé sans prévenir les utilisateurs.

## Zones de sécurité (encoche, heure, batterie, barre de gestes)

- **Android 15 et plus (bord-à-bord imposé)** : `capacitor.config.json` contient `"android": { "adjustMarginsForEdgeToEdge": "auto" }`. Sur Android 15+, Capacitor (`CapacitorWebView.edgeToEdgeHandler`) applique à la WebView des **marges natives** égales aux zones système et à l’encoche (`systemBars() | displayCutout()`) : la barre du haut n’est plus recouverte par l’heure, la batterie ou la caméra, et la barre de navigation basse n’est plus sous la barre de gestes. Sur Android 14 et antérieurs, rien ne change (les barres système sont déjà hors de la WebView). Les WebView Android ne renseignent pas `env(safe-area-inset-*)` : ces marges natives sont donc la solution fiable, le CSS `env()` restant utilisé par la PWA et Safari.
- **Barres système bordeaux** : l’étape 8 de `scripts/apply-android.js` complète le thème `AppTheme.NoActionBar` dans `android/app/src/main/res/values/styles.xml` : `android:windowBackground` et `android:statusBarColor` valent `#5c1226` (même couleur que le `theme-color` de la PWA), avec `android:windowLightStatusBar` et `android:windowLightNavigationBar` à `false` (icônes claires). La bande visible derrière les barres système prend ainsi la couleur bordeaux de Wine Manager, quel que soit le mode clair ou sombre du téléphone.

## Compiler via GitHub Actions (recommandé, rien à installer)

1. Poussez vos modifications sur `main` (ou ouvrez l’onglet **Actions** du dépôt).
2. Onglet **Actions** → workflow **« Compiler l’APK Android (Capacitor) »** → **Run workflow** si besoin.
3. À la fin du job, téléchargez l’artefact **`WineManager-android-apk`** (contient `app-debug.apk`).
4. Transférez l’APK sur le téléphone et installez-le (autorisez l’installation depuis cette source).

## Compiler localement (Android Studio / JDK 21 / SDK Android)

Prérequis : Node.js ≥ 20, JDK 21, Android SDK (platforms 35+ et build-tools, variables `ANDROID_HOME` / `JAVA_HOME` réglées).

```powershell
cd capacitor
npm.cmd install                 # une seule fois (ou npm install)
node scripts/prepare-web.js     # régénère dist-mobile/ puis copie vers capacitor/www
npx.cmd cap add android         # une seule fois : crée android/ (non versionné)
npx.cmd cap sync android        # après chaque changement de www ou de plugin
npm.cmd run build:apk           # équivaut à gradlew assembleDebug dans android/
```

L’APK se trouve dans `android/app/build/outputs/apk/debug/app-debug.apk`. Sous Windows, `npm run build:apk` lance `gradlew.bat` ; sous Linux/macOS, `cd android && ./gradlew assembleDebug`.

## Fichiers

- `capacitor.config.json` : identifiant `com.tsenayrode.winemanager`, nom « Wine Manager », `webDir: "www"`, schéma `https`, plugin `CapacitorHttp` activé, `android.adjustMarginsForEdgeToEdge: "auto"` (marges natives sous les barres système sur Android 15+).
- `scripts/prepare-web.js` : exécute `wm-tools/build-mobile.js`, vérifie `wm-web.js`, l’ordre des scripts (`wm-web.js` → `wm-static.js` → application) et `APP_SHELL`, puis remplace `www/` par une copie propre de `dist-mobile/`.
- `scripts/build-apk.js` : lance Gradle (`assembleDebug --no-daemon`) dans `android/`.
- `resources/mipmap-*` : icônes de lancement pré-générées (logo Wine Manager : `ic_launcher.png` carrée arrondie, `ic_launcher_round.png` ronde, `ic_launcher_foreground.png` transparente pour l’icône adaptative, 5 densités).
- `native/MainActivity.java` : activité principale (remplace le gabarit Capacitor). Le bouton retour du téléphone appelle `window.wmRetour()` (défini dans `web/app.js`) qui referme la fenêtre superposée ouverte ; s’il n’y en a pas, l’application se ferme normalement. Expose aussi le pont `window.WMUpdate` qui télécharge la nouvelle APK et ouvre l’écran d’installation Android.
- `signing/wm-update.p12` : clé de signature fixe du projet (alias `wm-update`, mot de passe `android`), utilisée pour toutes les versions à partir de la v0.10.4 afin que les mises à jour s’installent par-dessus sans désinstaller.
- `scripts/apply-android.js` : après `cap add android` / `cap sync android`, copie les icônes dans `android/app/src/main/res/`, écrit le fond bordeaux (`#571226`), les icônes adaptatives `mipmap-anydpi-v26/ic_launcher{,_round}.xml`, installe `native/MainActivity.java` dans `android/app/src/main/java/com/tsenayrode/winemanager/`, ajoute au manifeste la permission `REQUEST_INSTALL_PACKAGES` et le `FileProvider` (`res/xml/file_paths.xml`, cache `maj/`), copie `signing/wm-update.p12` dans `android/app/`, règle `signingConfigs.debug` dans `android/app/build.gradle` et complète le thème `AppTheme.NoActionBar` de `res/values/styles.xml` (barres système et fond de fenêtre `#5c1226`, icônes claires) pour les zones de sécurité. Appelé par la CI avant Gradle ; à lancer aussi localement avant `npm run build:apk`.
- `www/` et `android/` sont générés et ignorés par git (`.gitignore`). Le workflow `.github/workflows/android.yml` crée `android/` à chaque compilation.

## Note

Les données (vins, dégustations, photos) restent dans le stockage local de la WebView, comme pour la version mobile du navigateur ; elles ne sont pas partagées avec la version Windows. La mise à jour intégrée (bouton « Installer la mise à jour » des Paramètres) les conserve : le package et la clé de signature ne changent pas.
