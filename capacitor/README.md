# Wine Manager — version Android (Capacitor)

Ce dossier enveloppe la version mobile statique de Wine Manager (`dist-mobile/`, produite par `wm-tools/build-mobile.js`) dans une application Android native via **Capacitor 7**. L’APK généré est un APK **debug** signé avec la clé debug Android : il s’installe sur un téléphone (autoriser les sources inconnues), mais n’est pas destiné au Play Store.

La recherche web et l’import de page fonctionnent dans l’APK : `mobile/wm-web.js` (chargé avant `wm-static.js`) les exécute dans la WebView avec le plugin natif **CapacitorHttp** (`CapacitorHttp.enabled = true` dans `capacitor.config.json`), sans serveur Rust et sans blocage CORS.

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

- `capacitor.config.json` : identifiant `com.tsenayrode.winemanager`, nom « Wine Manager », `webDir: "www"`, schéma `https`, plugin `CapacitorHttp` activé.
- `scripts/prepare-web.js` : exécute `wm-tools/build-mobile.js`, vérifie `wm-web.js`, l’ordre des scripts (`wm-web.js` → `wm-static.js` → application) et `APP_SHELL`, puis remplace `www/` par une copie propre de `dist-mobile/`.
- `scripts/build-apk.js` : lance Gradle (`assembleDebug --no-daemon`) dans `android/`.
- `resources/mipmap-*` : icônes de lancement pré-générées (logo Wine Manager : `ic_launcher.png` carrée arrondie, `ic_launcher_round.png` ronde, `ic_launcher_foreground.png` transparente pour l’icône adaptative, 5 densités).
- `native/MainActivity.java` : activité principale (remplace le gabarit Capacitor). Le bouton retour du téléphone appelle `window.wmRetour()` (défini dans `web/app.js`) qui referme la fenêtre superposée ouverte ; s’il n’y en a pas, l’application se ferme normalement.
- `scripts/apply-android.js` : après `cap add android` / `cap sync android`, copie les icônes dans `android/app/src/main/res/`, écrit le fond bordeaux (`#571226`), les icônes adaptatives `mipmap-anydpi-v26/ic_launcher{,_round}.xml` et installe `native/MainActivity.java` dans `android/app/src/main/java/com/tsenayrode/winemanager/`. Appelé par la CI avant Gradle ; à lancer aussi localement avant `npm run build:apk`.
- `www/` et `android/` sont générés et ignorés par git (`.gitignore`). Le workflow `.github/workflows/android.yml` crée `android/` à chaque compilation.

## Note

Les données (vins, dégustations, photos) restent dans le stockage local de la WebView, comme pour la version mobile du navigateur ; elles ne sont pas partagées avec la version Windows.
