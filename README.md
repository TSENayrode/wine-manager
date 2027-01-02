# Wine Manager — HTML/CSS + backend Rust

Application de cave à vin refaite en **interface web HTML/CSS/JS** (beaucoup plus fluide et facile à faire évoluer, responsive mobile), avec un **backend Rust minimal** qui sert la page et persiste les données en JSON.

## Lancer sur PC
1. Téléchargez **WineManager.zip** (ou l'exe seul) depuis la [release](https://github.com/TSENayrode/wine-manager/releases/tag/v0.11.0)
2. Dézippez et double-cliquez sur `WineManager.exe`
3. Le navigateur s'ouvre automatiquement sur http://127.0.0.1:7878/

> Laisser la fenêtre console ouverte pendant l'utilisation ; fermez-la pour arrêter. Les données sont dans `wine_manager_data.json` et les photos de dégustation dans le dossier `photos/`, à côté de l'exe.

Ou depuis les sources :
```
cargo run --release
```

## Architecture
- `web/index.html`, `web/style.css`, `web/app.js` — tout le frontend (embarqué dans l'exe au build via `include_str!`), avec `web/geo.js` + `web/geo-data.js` / `web/geo-maps.js` (carte d'origine : 41 pays, 424 régions, 1 245 AOC, 1 131 zones administratives réelles issues des fonds Simplemaps / Natural Earth, et 47 sous-régions viticoles dessinées avec leurs contours réels, leurs zones et leurs AOC) et `web/fiche.js` (aperçu, PDF et impression de la fiche technique)
- `mobile/` — version mobile statique (sans serveur) : `wm-static.js` (stockage navigateur à la place de l'API Rust), `wm-web.js` (recherche web et import de page via le plugin natif CapacitorHttp dans l'APK Android, désactivés sur iPhone/iPad), `sw.js` et `manifest.webmanifest` (PWA), icônes dont `apple-touch-icon.png` (icône Apple 180×180 opaque) ; assemblée dans `dist-mobile/` par `wm-tools/build-mobile.js` et testée par `wm-tools/test-static.js`
- `capacitor/` — enveloppe Android (Capacitor 7) de la version mobile statique, avec l’icône de lanceur (`resources/`), le bouton retour du téléphone (`native/MainActivity.java`) et la mise à jour de l’APK depuis les Paramètres (pont `window.WMUpdate`), plus la clé de signature fixe `signing/wm-update.p12` ; le tout appliqué par `scripts/apply-android.js` et assemblé en APK par `.github/workflows/android.yml`
- `.github/workflows/pages.yml` — GitHub Action : tests, construction de la version mobile et publication sur GitHub Pages
- `src/server.rs` — serveur HTTP `tiny_http` + API JSON (`/api/state`, `/api/wines`, `/api/wines/fiche`, `/api/aocs`, `/api/web/search`, `/api/web/fetch`, `/api/tastings`, `/api/plan/update`, `/api/version`, `/api/update/install`…)
- `src/model.rs` — modèle de données : vins (pays, AOC, fiche technique), appellations personnalisées, dégustations (profil, photo), plan de cave (murs ajoutés + étagères à étages nommées et typées), avec migration automatique des anciens plans
- `src/web_import.rs` — import web : recherche (DuckDuckGo, Brave, Bing en secours), téléchargement des pages et extraction (titre, description, prix, millésime, JSON-LD)
- `docs/fiche-technique-vierge.pdf` — modèle de fiche technique vierge
- `photos/` — dossier créé à côté du fichier de données pour les photos des fiches de dégustation (fichiers JPEG)

## Sur mobile
- La même application s'adapte aux téléphones (≤ 720 px) : **barre de navigation basse** (Ma cave, Stock, ＋ Ajouter, Déguster, Plus), **vignettes de stock compactes** qui ouvrent une **feuille d'options du vin**, **filtres repliables** et **carte d'origine en plein écran**.
- Il suffit d'héberger `web/` + le même backend (ou d'envelopper la page dans une WebView) et d'ouvrir l'adresse depuis le téléphone sur le réseau local.
- **Version mobile sans installation** : une version 100 % statique (sans serveur Rust) est publiée sur <https://tsenayrode.github.io/wine-manager/> et proposée en `WineManager-mobile.zip` dans chaque release — voir « Version mobile (sans installation) » ci-dessous.
- **Gestes et bouton retour** : sur téléphone (Android ou iPhone), le bouton ou geste retour referme la fenêtre ouverte au lieu de quitter la page ; sans fenêtre ouverte, il reprend son rôle habituel.

## 📱 Version mobile (sans installation, sur GitHub Pages)

En plus du programme Windows, Wine Manager existe en **version mobile 100 % statique** : c’est la même interface que l’application de bureau, mais elle fonctionne directement dans le navigateur, sans serveur Rust à installer. Toutes vos données (vins, dégustations, photos, plan de cave, AOC personnalisées) sont enregistrées dans le stockage local du navigateur.

### Ouvrir la version mobile

- **En ligne (recommandé)** : <https://tsenayrode.github.io/wine-manager/>. Cette adresse est publiée automatiquement par GitHub Actions à chaque mise à jour de l’application.
- **Depuis les releases** : téléchargez **`WineManager-mobile.zip`** dans la dernière [release GitHub](https://github.com/TSENayrode/wine-manager/releases/latest), décompressez-le, puis ouvrez `index.html` dans votre navigateur. Le zip contient tout le nécessaire (aucune dépendance, aucun serveur) ; vous pouvez aussi héberger son contenu sur n’importe quel hébergement de fichiers statiques.

> La version mobile démarre avec une cave vide (aucune donnée de démonstration). Les données de la version Windows (`wine_manager_data.json` et dossier `photos/`) ne sont pas reprises automatiquement.

### Installer sur l’écran d’accueil

La version mobile est une **application web installable (PWA)** : une fois ajoutée à l’écran d’accueil, elle s’ouvre en plein écran comme une application et fonctionne **hors-ligne** après le premier chargement complet.

- **Android (Chrome, Edge…)** : ouvrez <https://tsenayrode.github.io/wine-manager/>, puis menu **⋮ → Installer l’application** (ou **Ajouter à l’écran d’accueil**).
- **iPhone / iPad (Safari)** : ouvrez la même adresse, touchez **Partager → Sur l’écran d’accueil**, puis **Ajouter** — l’icône Apple 180×180 (arche et bouteilles) est fournie par la page.
- **Ordinateur (Chrome, Edge)** : l’icône d’installation apparaît à droite de la barre d’adresse (ou menu **⋮ → Installer Wine Manager**).

L’installation sur l’écran d’accueil et le mode hors-ligne nécessitent que la page soit servie en **https** (c’est le cas de GitHub Pages). Ouvert directement depuis le zip en `file://`, le fichier `index.html` fonctionne, mais sans installation ni cache hors-ligne.

> **Sur iPhone et iPad**, la recherche et l’import depuis le web ne sont pas proposés (voir « Limites à connaître ») : la carte « Importer depuis le web » l’explique et renvoie vers le formulaire ou l’application Android.

### Ce que vous pouvez faire

Tout le cœur de Wine Manager est disponible : ajout, modification et suppression de vins, stock, fiche technique, dégustations avec photo, plan de cave, AOC personnalisées, thèmes, carte d’origine et visite guidée. Les photos sont redimensionnées par l’application puis stockées dans le navigateur.

### Limites à connaître

- **Données locales au navigateur** : les données restent sur l’appareil et dans le navigateur utilisés. Elles ne sont **pas synchronisées** entre appareils ni avec la version Windows, et il n’existe pas encore d’export/import entre les deux versions. Utilisez toujours le même navigateur et le même appareil pour les retrouver.
- **Effacement possible** : supprimer les données de navigation du site, désinstaller l’application ou changer d’appareil efface la cave mobile. Pensez à ne pas effacer les données du site si vous y tenez.
- **Espace de stockage limité** : le stockage local du navigateur offre généralement quelques mégaoctets (souvent 5 à 10 Mo selon le navigateur). Les photos de dégustation occupent l’essentiel de cet espace ; si la limite est atteinte, Wine Manager affiche un message clair et n’enregistre pas la modification. Supprimez d’anciennes photos ou fiches pour libérer de la place.
- **Recherche et import web désactivés sur iPhone et iPad** : dans Safari et la PWA iOS, ces fonctions sont masquées, car le navigateur bloque la lecture des autres sites (CORS) ; la carte « Importer depuis le web » de l’onglet Ajouter indique « Indisponible sur iPhone et iPad » et renvoie vers le formulaire ou l’APK Android. Elles restent disponibles sur ordinateur, sur Android (navigateur ou APK) et dans une éventuelle application native iOS. La détection reconnaît aussi l’iPad qui se présente comme un Mac tactile.
- **Recherche et import web** : dans l’application Android (APK), la recherche (DuckDuckGo, puis Brave et Bing en secours) et l’import de n’importe quelle page fonctionnent grâce au plugin natif CapacitorHttp, joint par le pont `nativePromise` — voir « Version Android (Capacitor) » ci-dessous. Dans le navigateur, la PWA ou GitHub Pages, la recherche passe par l’API publique de Wikipédia en français ; l’import d’une adresse utilise `fetch` directement et fonctionne pour les sites qui autorisent les requêtes extérieures (CORS). Si le site bloque la lecture depuis le navigateur, un message clair l’explique et rappelle que l’application Android peut importer n’importe quelle page. Depuis la version navigateur/PWA, l’APK Android se télécharge en un clic : un bandeau doré dans la fenêtre « Importer depuis le web » et une carte « Application Android » dans Paramètres renvoient vers <https://github.com/TSENayrode/wine-manager/releases/latest/download/WineManager-android.apk>. La cave de l’application Android est séparée de celle du navigateur : les deux ne se synchronisent pas.
- **Mises à jour manuelles** : la version mobile ne s’installe pas toute seule. Le bouton **Vérifier les mises à jour** des Paramètres indique si une version plus récente existe et renvoie vers [GitHub Releases](https://github.com/TSENayrode/wine-manager/releases/latest) ; il suffit ensuite de recharger la page (GitHub Pages sert la nouvelle version) ou de télécharger le nouveau zip. Vos données restent dans le navigateur tant que vous utilisez la même adresse et le même navigateur.

### Pour les mainteneurs

La version mobile est assemblée dans `dist-mobile/` par `node wm-tools/build-mobile.js` (Node 18 ou plus, sans dépendance npm) à partir de `web/` et `mobile/`. Le workflow `.github/workflows/pages.yml` lance les tests (`node wm-tools/test-static.js`), la construit, puis la déploie sur GitHub Pages. Dans **Settings → Pages**, la source doit être réglée sur **GitHub Actions**. `dist-mobile/` est un dossier généré, à ne pas commiter (déjà dans le `.gitignore`).

## 📲 Version Android (Capacitor)

Wine Manager existe aussi en **application Android installable (APK)**, construite avec Capacitor 7 à partir de la même version mobile statique (`dist-mobile/`).

- **Obtenir l’APK** : l’APK ne se compile pas dans ce dépôt à la main, mais automatiquement par **GitHub Actions**. Ouvrez l’onglet **Actions** du dépôt → workflow **« Compiler l’APK Android (Capacitor) »** (lancé à chaque push sur `main` ou via **Run workflow**) → à la fin, téléchargez l’artefact **`WineManager-android-apk`** et installez `app-debug.apk` sur le téléphone (APK debug, à autoriser depuis une source inconnue).
- **Télécharger l’APK en un clic depuis le navigateur/PWA** : la fenêtre « Importer depuis le web » affiche un bandeau doré avec le bouton **« ⬇️ Télécharger l’APK Android »**, et Paramètres une carte **« Application Android »** avec le même bouton et un lien vers toutes les versions. Les deux pointent vers le lien direct stable <https://github.com/TSENayrode/wine-manager/releases/latest/download/WineManager-android.apk>. La cave de l’application Android est séparée de celle du navigateur : les deux ne se synchronisent pas.
- **Mise à jour de l’APK depuis les Paramètres** (v0.10.4 et suivantes) : le bouton **« Installer la mise à jour »** télécharge la nouvelle APK depuis GitHub (progression affichée), puis Android ouvre son écran d’installation. Si Android demande d’abord d’autoriser l’installation d’applications inconnues pour Wine Manager, l’application ouvre le réglage correspondant ; il suffit de l’activer, de revenir et de relancer. La version installée est remplacée par-dessus, **sans perdre les vins, dégustations ni photos**, car toutes les versions à partir de la v0.10.4 sont signées avec la même clé fixe (`capacitor/signing/wm-update.p12`). **Les APK v0.10.3 et antérieures étaient signées avec des clés différentes : pour passer à la v0.10.4, désinstallez une fois l’ancienne application avant d’installer la nouvelle (les données de l’application sont alors effacées) ; les mises à jour suivantes s’installent normalement par-dessus.**
- **Mises à jour fiables dans l’APK (v0.10.6 et suivantes)** : l’APK ne passe plus par le service worker (les fichiers sont déjà embarqués et le service worker gardait en cache l’ancienne réponse de l’API GitHub, d’où le faux « à jour ») ; il est désinscrit et ses caches sont supprimés au premier lancement de la v0.10.6. Côté Android, l’application revérifie à chaque retour au premier plan (`onResume`), l’APK téléchargée est contrôlée (taille et en-tête ZIP) avant d’être proposée à l’installation, et `versionCode` / `versionName` suivent la version de `Cargo.toml`. **Si l’APK v0.10.4 ou v0.10.5 installée reste bloquée sur « à jour »**, installez une dernière fois la v0.10.6 à la main : <https://github.com/TSENayrode/wine-manager/releases/latest/download/WineManager-android.apk> (les données sont conservées, même signature) ; les mises à jour suivantes se font depuis les Paramètres.
- **Zones de sécurité (v0.10.5 et suivantes)** : sur Android 15 et plus (bord-à-bord imposé), l’APK applique des marges natives sous la barre d’état (heure, batterie, caméra/encoche) et la barre de navigation (gestes) ; la bande derrière les barres système est bordeaux `#5c1226` avec des icônes claires, dans la même couleur que la PWA. Plus d’interface cachée par l’heure, la batterie ou l’encoche. Sur Android 14 et antérieurs, rien ne change.
- **Icône et bouton retour** : l’APK porte le nouveau logo Wine Manager (icône adaptative, ronde et carrée sur toutes les densités d’écran) et son bouton (ou geste) retour referme la fenêtre ouverte au lieu de quitter l’application ; sans fenêtre ouverte, il garde le comportement Android habituel.
- **Recherche web et import de page dans l’APK** : ils fonctionnent sans serveur Rust grâce au plugin natif **CapacitorHttp** (requêtes HTTP effectuées côté Android, sans blocage CORS). Comme Capacitor 7 ne liste pas ce plugin dans `Capacitor.Plugins`, `mobile/wm-web.js` l’appelle par le pont natif `Capacitor.nativePromise("CapacitorHttp", "request", …)`. Dans le navigateur ou la PWA, la recherche passe par l’API publique de Wikipédia en français et l’import par `fetch` direct lorsque le site autorise les requêtes extérieures (CORS).
- **Pour les mainteneurs** : le projet Capacitor est dans `capacitor/` (`npm install`, `node scripts/prepare-web.js`, `npx cap add android`, `npx cap sync android`, `node scripts/apply-android.js`, puis `./gradlew assembleDebug`). `scripts/apply-android.js` installe l’icône de lanceur (`resources/mipmap-*`, fond adaptatif `#571226`), l’activité `native/MainActivity.java` (bouton retour + pont `window.WMUpdate`), la permission `REQUEST_INSTALL_PACKAGES` et le `FileProvider` dans le manifeste, et la signature fixe `signing/wm-update.p12` dans `android/app/` et `build.gradle` ; la CI l’exécute avant Gradle. Voir `capacitor/README.md`. `capacitor/www` et `capacitor/android` sont générés et ignorés par git.

## Fonctionnalités
- **🏠 Ma cave** : salutation et résumé de la cave, tuiles cliquables (à boire vite, prêts à boire, à noter, hors stock), répartition par couleur, fenêtre de garde, mini-plan de la cave, colonnes « Prêts à boire » / « Reste à noter », dernières dégustations
- **🍾 Stock & rappels** : onglets « En stock » / « Hors stock », filtre « Reste à noter », bouton « Situer » (retrouve la bouteille dans le plan), bouton **« 📖 Notes (N) »** sur les vins déjà dégustés (résumé de leurs dégustations en fenêtre, avec accès direct à l'onglet Déguster), recherche/filtre couleur, tri par urgence, fenêtre de conservation (début d'apogée → à boire avant), +/- de stock, « j'ai bu une bouteille ». Pour un vin **hors stock** : ligne **« Dernier achat : prix · lieu · date »** et rachat qui enregistre le nouveau prix, le lieu et la date du jour
- **🧭 Selon mes envies** : quiz (couleur, arômes, style, accord) qui conseille le vin **déjà noté** le plus proche avec un % de correspondance, le détail par critère et les actions voir la fiche / situer / noter
- **🎨 Thèmes** : cinq ambiances visuelles dans Paramètres (Bordeaux classique, Or & Ivoire, Rosé & Olivier, Forêt & Cuivre, Nuit & Champagne sombre), mémorisées sur l'ordinateur
- **🍊 Cinq couleurs de vin** : Rouge, Blanc, Rosé, **Orange** (vin orange, macération) et Pétillant — dans le formulaire, les filtres, le stock, le plan de cave, les étagères, le quiz « Selon mes envies » et la détection automatique à l’import web
- **⬆️ Mise à jour intégrée** : vérifie la dernière version publiée sur GitHub et, si besoin, la télécharge, remplace le programme et redémarre l'application (bouton dans la barre latérale ou dans Paramètres) ; dans l’application Android, le même bouton télécharge la nouvelle APK et ouvre l’écran d’installation Android sans perdre les données
- **🎓 Guide de démarrage** : visite guidée en 11 étapes (bienvenue, accueil, stock, carte d'un vin, dégustation, ajout d'un vin, plan de cave, « Selon mes envies », thèmes et mises à jour) qui met l'élément concerné en surbrillance et affiche le bon onglet derrière ; proposée une seule fois au premier lancement, relançable à tout moment par « 🎓 Guide de démarrage » dans le menu ou dans Paramètres
- **👃 Dégustation** : l'onglet s'ouvre sur **vos notes déjà prises**, toutes dépliées et rangées par vin ; bouton **« Nouvelle dégustation »** qui propose d'abord un **nouveau vin** (ajouté à la cave) ou un **vin en stock**, la fiche de saisie passe alors au-dessus des notes et se referme après enregistrement ; note **sur 20** au barème Bourse du Vin (Œil /3, Nez /7, Bouche /10, sliders + chips d'arômes), **schéma de profil gradué** (un seul curseur Onctuosité ↔ Fraîcheur pour les blancs, rosés et pétillants ; même curseur + branche Tanins pour les rouges), **photo de la bouteille** et **fiches rangées par vin** avec recherche (voir ci-dessous)
- **🗺️ Plan de cave** : vue de dessus + vue de face par mur, murs ajoutés, îlots centraux, étagères à étages réglables ; cases cliquables (plusieurs à la fois) puis choix du vin dans un panneau flottant avec recherche ; un même vin peut occuper plusieurs cases ; aperçu de la cave cliquable et en lecture seule sur l'Accueil (voir ci-dessous)
- **＋ Ajout de vin** : presets de garde (jeune, moyen, garde, grand cru) + ajustement manuel, et champs facultatifs **lieu d'achat** / **date du dernier achat**
- **📈 Courbe de garde éditable** : dans la feuille « Options du vin », la courbe de garde (jeunesse, maturation, apogée, déclin) est tracée à partir du millésime, du début d'apogée et de la fin de garde ; un repère « Aujourd'hui » situe le vin, et « ✏️ Ajuster l'estimation de garde » permet de modifier ces années directement (la courbe et le statut du vin se mettent à jour). Un bouton **« 📖 Étapes de vie du vin — sur quoi se basent ces dates ? »** ouvre un panneau qui détaille les cinq étapes (millésime, jeunesse, maturation, apogée, déclin), la courbe et les sources des dates : trois repères de la fiche, profil de garde choisi à l’ajout, ajout rapide depuis Déguster, valeurs par défaut, ajustements manuels ; la région, le cépage et l’appellation ne modifient pas l’estimation
- **🏷️ Étagères nommées et typées** : nom modifiable et **type de vins** facultatif (Rouges, Blancs, Rosés, Oranges, Pétillants, Mixtes, Champagnes ou texte libre) affichés sur l'étagère dans les deux vues du plan, avec les couleurs réellement rangées (voir ci-dessous)
- **🌍 Origine, régions et appellations** : champs **Pays / Région / AOC** avec listes d'aide, détection automatique, **carte d'origine** en SVG fondée sur les vraies zones administratives (Simplemaps / Natural Earth) recentrée sur la région du vin, exploration libre par zone puis par pastille, **section « Carte du monde »** accessible sans passer par un vin (menu latéral sur ordinateur, bouton « Carte » de la barre basse sur mobile) pour explorer tous les pays, régions et AOC, et appellations personnalisées (voir ci-dessous)
- **📱 Mobile** : navigation basse, vignettes de stock cliquables → feuille d'options du vin, filtres repliables, carte d'origine plein écran (voir ci-dessous)
- **🌐 Import depuis le web** : depuis « Ajouter un vin », recherche par nom ou adresse d'une page produit → **aperçu éditable** → ajout à la cave ou ouverture dans le formulaire (voir ci-dessous)
- **🧳 Cave temporaire** : une cave à part avec son propre stock (ex. « Vacances été 2027 »), à gérer à plusieurs grâce à un partage par lien ou QR code (aucun serveur, aucune inscription) ; à la fin, tout ou partie du stock restant rejoint votre cave principale, ou la cave est simplement supprimée (voir ci-dessous)
- **📋 Fiche technique** : depuis chaque carte de vin, 22 lignes (alcool, contenance, classification, sol, vinification, vieillissement, accords, histoire, prix…), **PDF** et **impression** (voir ci-dessous)

Au premier lancement, 5 vins d'exemple et un plan de démonstration (deux étagères sur deux murs) sont créés, et la **visite guidée** se lance automatiquement pour présenter l'application (elle ne se repropose plus ensuite, mais reste accessible via le menu ou Paramètres).

## Nouveautés v0.11.0 — Cave temporaire : stock à part, partage par lien ou QR code, gestion à plusieurs

### 🧳 Une cave éphémère, indépendante de votre cave principale
- **Nouvel onglet 🧳 Cave temporaire** (menu latéral sur ordinateur, accessible aussi par `#temp`) : créez autant de caves temporaires que nécessaire (20 au maximum) et donnez-leur un nom libre, par exemple « Vacances été 2027 », « Anniversaire de Léa » ou « Séjour au ski ».
- **Stock séparé** : ajoutez-y des vins (nom, producteur, millésime, couleur, région, quantité), ajustez les quantités avec + / − ou retirez un vin. Rien ne touche votre cave principale avant la fin.
- **Renommage** : chaque cave temporaire se renomme à tout moment.

### 🔗 Partage sans serveur ni inscription
- **Bouton « 🔗 Partager (lien + QR) »** : chaque cave temporaire produit un **lien** et un **QR code** autonomes (les données sont encodées dans le lien, compressées quand le navigateur le permet). Le QR code est généré hors ligne, sans service extérieur.
- **Gérer à plusieurs** : chaque personne ouvre le lien (ou colle le code / scanne le QR) et importe la cave dans son propre Wine Manager. Chacun ajoute des vins, modifie les quantités ou retire ce qu’il a pris.
- **Fusion sans perte** : en réimportant le lien d’un autre participant (ou le sien), Wine Manager fusionne les modifications de chacun sans rien écraser — chaque modification porte un identifiant propre et n’est comptée qu’une fois. Il n’y a pas de synchronisation en temps réel : on réimporte le lien pour rassembler les modifications.
- **Lien public** : quand l’application est servie sur votre propre adresse (hébergement, GitHub Pages…), le lien pointe vers cette adresse ; ouverte en local, elle produit un lien vers la version publique <https://tsenayrode.github.io/wine-manager/> pour qu’il s’ouvre sur n’importe quel appareil.

### 🏁 Fin de la cave temporaire
- **Tout ou partie du stock restant vers la cave principale** : la fenêtre « Terminer la cave » liste les vins encore en stock ; cochez ceux à garder et choisissez la quantité (ou « Tout sélectionner »). Les vins sont ajoutés à votre cave principale : un vin déjà présent (même nom aux accents près, même millésime, même couleur) voit sa quantité augmenter, sinon il est créé avec une estimation de garde par défaut. Le stock non repris est abandonné.
- **Ou simplement supprimer** : la cave temporaire est retirée, sans rien changer à votre cave principale.

### 📱 Disponibilité
- Même fonctionnalité dans l’application Windows, la version mobile statique (PWA, hors ligne) et l’APK Android.
- Les caves temporaires sont enregistrées avec vos données habituelles (stockage local du navigateur ou de l’application) et partagent les mêmes limites : 2 000 modifications par cave temporaire.

### ✅ Vérifications
- 30 tests statiques OK (dont shim mobile, partage/dérivation, QR code, limites et fin de cave), cargo test OK, test de l’exécutable Windows OK.

## Nouveautés v0.10.8 — Section « Carte du monde » accessible sans vin

### 🌍 Nouvelle section Carte
- **Ordinateur** : nouvelle entrée **🌍 Carte du monde** dans le menu latéral (entre « Plan de cave » et « Ajouter un vin ») : elle ouvre directement la carte du monde, sans passer par un vin ni changer d’onglet.
- **Mobile** : nouveau bouton **🌍 Carte** dans la barre de navigation basse (désormais 6 boutons) et même entrée dans le tiroir « ☰ Plus ».
- **Exploration libre** : la fenêtre s’appelle « Carte du monde » et permet de parcourir monde → pays → zone → région → AOC (carte cliquable + listes), sans bouton « Choisir » ; fermeture par ✕, voile, touche Échap ou bouton retour Android.
- **Affichage** : le défilement repart en haut à chaque changement de niveau ; sur mobile, l’en-tête, le fil d’Ariane et le pied restent fixes (correctif v0.10.7 conservé).
- **Correctif bureau** : quand la liste des pays était longue, le fil d’Ariane de la carte d’origine était écrasé sur quelques pixels ; il reste désormais entièrement visible.
- **Navigateur (PWA) et APK** : même fonctionnalité (CSS, `geo.js` et `app.js` partagés).

### ✅ Tests
- Nouveau scénario statique dans `wm-tools/test-static.js` (27 scénarios) : entrées du menu et de la barre basse, absence de `data-tab`, ouverture en exploration libre, titre « Carte du monde », règles CSS.
- Chrome headless 390×844, 360×640 et 1280×800 : ouverture depuis le menu, le bouton « Carte » et le tiroir « Plus », parcours monde → France → Champagne → AOC, fermeture par Échap / ✕ / voile, console vide.

## Nouveautés v0.10.7 — Carte d’origine sur mobile : les listes ne sont plus recouvertes

### 🗺️ Affichage mobile corrigé
- **Cause** : sur téléphone, la carte d’origine faisait défiler toute la fenêtre ; le pied placé en `sticky` en bas (mention d’aide, bouton « Choisir », crédit des fonds de carte « © Simplemaps.com — Natural Earth ») restait figé dans le premier écran et passait **au-dessus** des listes de pays, de régions et d’AOC, puis disparaissait dès qu’on faisait défiler.
- **Correctif** : sur mobile (≤ 820 px), l’en-tête, le fil d’Ariane et le pied restent fixes ; seule la zone carte + listes défile, avec un défilement interne et un fond opaque sous le pied. Le crédit et le bouton « Choisir » ne recouvrent plus aucune ligne, et le bouton reste toujours à portée de pouce.
- **Défilement remis en haut** à l’ouverture de la carte et à chaque changement de niveau (monde → pays → région), pour ne pas ouvrir une nouvelle liste au milieu.
- **Bureau inchangé** : grille carte + panneau latéral défilant, pied en bas de la fenêtre.
- **Navigateur (PWA)** : même correctif (le CSS et `geo.js` sont partagés).

### ✅ Tests
- Nouveaux contrôles statiques dans `wm-tools/test-static.js` (structure mobile : fenêtre sans défilement global, zone centrale défilante, pied hors recouvrement, remise en haut du défilement).
- Chrome headless 390×844, 360×640 et 1280×800 : pied fixe mesuré avant/après défilement, aucune ligne atteinte sous le pied, bouton « Choisir » cliquable (choix France), console vide.

## Nouveautés v0.10.6 — Mises à jour réparées (APK) et panneau « Étapes de vie du vin »

### 🔄 Pourquoi l’APK restait « à jour en 0.10.4 »
- **Cause racine** : dans l’APK, CapacitorHttp relaient les requêtes vers l’API GitHub en URL de même origine (`https://localhost/_capacitor_http_interceptor_?u=…`) ; le service worker de l’application, enregistré jusque-là dans la WebView, interceptait cette URL et la servait **cache-first** : la première réponse (v0.10.4) était resservie indéfiniment, même avec `cache: "no-store"`. S’y ajoutait un statut de mise à jour figé jusqu’au redémarrage.
- **Service worker assaini** : `mobile/sw.js` n’intercepte plus jamais `/api/`, `/_capacitor_`, les URL avec `?u=`, une autre origine ni ce qui n’appartient pas à l’app-shell (liste blanche tolérant le sous-chemin `/wine-manager/`) ; la page et les assets passent **par le réseau d’abord**, le cache ne sert qu’au hors-ligne ; les navigations seules mettent `index.html` en cache ; le préchargement force le réseau (`cache: "reload"`).
- **Plus de service worker dans l’APK** : `mobile/wm-static.js` ne l’enregistre plus dans l’application native (pont `WMUpdate` ou `Capacitor.isNativePlatform()`), désinscrit celui des anciennes versions et supprime les caches `wm-mobile-*` ; la PWA navigateur le garde.
- **Assets versionnés** : `wm-tools/build-mobile.js` ajoute `?v=0.10.6` aux scripts et au CSS de `index.html` ; au premier lancement de la nouvelle APK, l’ancien service worker ne retrouve plus ses URL en cache et sert les fichiers frais, qui désinscrivent le service worker.
- **Vérification robuste** : `web/app.js` interroge l’API GitHub avec un paramètre anti-cache `?t=` et un délai maximal de 15 s, compare strictement les versions (tag numérique, illisible = erreur), ne bloque jamais une vérification en cours, ne dit plus « à jour » si l’asset attendu manque, affiche toujours les erreurs avec l’heure réelle du contrôle, passe en statut **manuel avec lien GitHub Releases** quand la mise à jour intégrée n’est pas disponible (PWA, serveur non Windows) et revérifie à l’ouverture des Paramètres (60 s), au retour sur l’onglet et à chaque reprise de l’application (`onResume` → `window.wmVerifierMaj`).
- **Côté Android** : l’APK téléchargée est validée (taille, total annoncé, en-tête ZIP `PK\x03\x04`), un fichier partiel est supprimé, une APK déjà valide en cache est réutilisée après l’autorisation d’installation ; `versionCode` / `versionName` sont calculés depuis `Cargo.toml` (0.10.6 → 1006) avec un garde-fou sur le `WM_VERSION` embarqué.
- **À faire une seule fois** si l’APK v0.10.4 ou v0.10.5 est encore bloquée : installer la v0.10.6 à la main depuis <https://github.com/TSENayrode/wine-manager/releases/latest/download/WineManager-android.apk> (même signature, données conservées) ; ensuite les mises à jour se font depuis les Paramètres.

### 📖 Estimation de garde : « Étapes de vie du vin — sur quoi se basent ces dates ? »
- **Nouveau panneau** : dans « Options du vin » → « ✏️ Ajuster l’estimation de garde », un bouton ouvre une fenêtre dédiée (courbe de garde, situation actuelle, cinq étapes 🍇 Millésime, 🌱 Jeunesse, 🫧 Maturation, ✨ Apogée, 🍂 Déclin avec leurs années et la durée, étape en cours marquée « Aujourd’hui », cas du millésime à venir).
- **Bases des dates** : trois repères enregistrés (millésime, début d’apogée, fin de garde) ; profil choisi à l’ajout (À boire jeune +0/+2, Léger +1/+2, Moyen +2/+5, Garde +4/+10, Grand cru +8/+20) ; ajout rapide depuis Déguster (blanc, rosé, orange : année + 1 / + 4 ; rouge, pétillant : + 2 / + 8) ; valeurs par défaut sans précision (année en cours + 2 / + 8 côté PC, millésime + 2 / + 8 côté mobile) ; ajustements manuels (l’origine n’est pas conservée) ; ni la région, ni le cépage, ni l’appellation ne modifient l’estimation.
- **Courbe expliquée** : départ à 42 % au millésime, creux à 30 % à 30 % du temps avant l’apogée, maturité à 62 % du chemin (arrondie à l’année supérieure), plateau 100 % → 93 % pendant l’apogée, déclin jusqu’à environ 5 % à fin de garde + max(2 ans, 45 % de la durée d’apogée), avec rappel qu’il s’agit d’une estimation indicative.

### ✅ Tests
- **26 tests statiques** : `wm-tools/test-static.js` ajoute le service worker (URL Capacitor ignorées, liste blanche, réseau d’abord, `cache: "reload"`), son absence dans l’APK et la purge des caches, la mise à jour robuste (`?t=`, délai 15 s, `compareVersions` strict, asset manquant, statut manuel, `onResume`, intégrité APK, `versionCode`/`versionName`, workflows) et le panneau « Étapes de vie du vin » (HTML, JS, CSS, textes).
- **Chrome headless** : en 390×844 et 1280×800, ouverture du panneau depuis la feuille Options, cinq étapes, bases affichées, défilement, fermeture par voile, Échap et bouton retour, console vide.

## Nouveautés v0.10.5 — Zones de sécurité mobiles (encoche, heure, batterie, barre de gestes)

### 📱 PWA et navigateur : plus rien sous l’heure, la batterie ou la barre de gestes
- **Marges de sécurité partout** : sur iPhone à encoche ou Dynamic Island et sur Android bord-à-bord, la page réserve les zones système avec `env(safe-area-inset-*)` (variables `--safe-top`, `--safe-right`, `--safe-bottom`, `--safe-left` de `web/style.css`, `viewport-fit=cover`). La barre du haut descend sous l’heure et la batterie tout en gardant son fond jusqu’au bord, la barre de navigation basse remonte au-dessus de la barre de gestes, et le contenu ne passe plus sous l’encoche en paysage.
- **Fenêtres et panneaux** : « Nouvelle dégustation », « Selon mes envies » (et sa variante Notes/Rachat), « Import web », « Fiche technique », « Carte d’origine » (plein écran sur téléphone), feuille « Options du vin », visionneuse photo et son bouton fermer, panneau de choix du vin du plan de cave, toast et visite guidée tiennent compte des quatre zones ; les règles compactes des petits écrans (≤ 520 px) ne les écrasent plus. Sur PC, l’affichage est identique à avant (zones à 0).
- **Côté technique** : les quatre `env(safe-area-inset-*)` ne sont définis qu’une seule fois (ligne des variables `--safe-*`), toutes les règles passent par `var(--safe-*)` ; hauteurs en `100dvh` pour suivre la barre d’adresse mobile.

### 📲 APK Android : marges natives et barres système bordeaux
- **Android 15 et plus** : `capacitor/capacitor.config.json` active `"android": { "adjustMarginsForEdgeToEdge": "auto" }` ; Capacitor applique alors à la WebView des marges natives égales aux barres système et à l’encoche (les WebView Android ne renseignent pas `env(safe-area-inset-*)`). Sur Android 14 et antérieurs, rien ne change.
- **Barres système assorties** : l’étape 8 de `capacitor/scripts/apply-android.js` complète le thème `AppTheme.NoActionBar` de `android/app/src/main/res/values/styles.xml` : fond de fenêtre et couleur de la barre d’état `#5c1226` (celle du `theme-color` de la PWA), icônes claires (`windowLightStatusBar` et `windowLightNavigationBar` à `false`), en mode clair comme en mode sombre.

### ✅ Tests
- **23 tests statiques** : `wm-tools/test-static.js` vérifie en plus `viewport-fit=cover`, les variables `--safe-*` (définies une seule fois), les marges de la barre du haut, de la barre latérale, du contenu et de la navigation basse (PC, tablette, téléphone), celles de chaque fenêtre et panneau (y compris les surcharges compactes ≤ 520 px et la variante Notes/Rachat), `adjustMarginsForEdgeToEdge`, le thème Android bordeaux et l’ordre CI (thème appliqué avant Gradle).
- **Chrome headless** : vue téléphone 390×844 en PWA (portrait 47/34 px, Dynamic Island 59/34 px, paysage à encoche 44/44/21 px) — barre du haut, contenu, navigation basse, modales, feuille, visionneuse et visite guidée mesurées avec les zones simulées, aucun débordement horizontal, aucune erreur console — et vue PC 1280×800 identique à l’origine.

## Nouveautés v0.10.4 — Mise à jour de l’APK depuis les Paramètres

### 📲 « Installer la mise à jour » dans l’application Android
- **Téléchargement intégré** : dans l’APK, le bouton **« Installer la mise à jour »** des Paramètres (et de la barre latérale) ne renvoie plus vers GitHub : Wine Manager télécharge lui-même la nouvelle APK depuis la dernière release (`WineManager-android.apk`), avec la progression (pourcentage et Mo), puis Android ouvre son écran d’installation.
- **Autorisation d’installer des applications inconnues** : si elle n’est pas encore accordée (Android 8 et plus), l’application explique la marche à suivre et ouvre le réglage « Installer des applications inconnues » de Wine Manager ; il suffit de l’activer, de revenir et de relancer l’installation (l’APK est déjà téléchargée).
- **Données conservées** : la nouvelle version s’installe par-dessus l’ancienne, sans désinstaller ; vins, dégustations, photos et plan de cave restent dans l’application.
- **Côté technique** : `capacitor/native/MainActivity.java` expose un pont JavaScript `window.WMUpdate` (téléchargement dans le cache avec `HttpURLConnection`, suivi de redirections, puis `FileProvider` + `Intent.ACTION_VIEW`), `web/app.js` choisit l’asset Android de la release et affiche progression, autorisation, installation ou erreur, et `mobile/wm-static.js` laisse le bouton actif dans l’APK (la PWA garde son lien vers GitHub Releases).

### 🔑 Signature fixe : une seule désinstallation pour les anciennes versions
- Les APK jusqu’à la v0.10.3 étaient signées avec une clé debug différente à chaque compilation de la CI : Android refusait d’installer une nouvelle version par-dessus l’ancienne. Toutes les versions à partir de la **v0.10.4** sont signées avec une **clé fixe du projet** (`capacitor/signing/wm-update.p12`), copiée dans le projet Android et déclarée dans `android/app/build.gradle` par `scripts/apply-android.js`.
- **À faire une seule fois** si vous avez installé une APK v0.10.3 ou antérieure : désinstallez l’ancienne application, puis installez l’APK v0.10.4 (l’ancienne cave Android est perdue lors de la désinstallation). Les mises à jour v0.10.4 et suivantes s’installent ensuite directement depuis les Paramètres, sans désinstallation.

### ✅ Tests
- **22 tests statiques** : `wm-tools/test-static.js` vérifie en plus le pont `WMUpdate` (`MainActivity.java`, `app.js`), la permission et le `FileProvider`, la clé `wm-update.p12` et la signature dans `apply-android.js`, ainsi que le maintien du bouton « Installer la mise à jour » dans l’APK (et son masquage en PWA).
- **Chrome headless** : parcours APK simulé (pont `WMUpdate` factice + réponse GitHub factice : bouton visible, appel `WMUpdate.installer(url, version)` avec l’asset `WineManager-android.apk`, états téléchargement 42 %, autorisation, installation, attente, erreurs avec détail échappé), PWA Android inchangée (bouton masqué, lien Releases, carte APK visible) et application PC (asset `WineManager.exe`, message habituel), sans erreur console.

## Nouveautés v0.10.3 — Nouveau logo, bouton retour du téléphone, PWA iPhone et couleur Orange

### 🍷 Logo premium et minimaliste
- **Nouveau dessin** : une arche de cave, six bouteilles rangées de face en pyramide (3-2-1) et une bouteille debout, en SVG (`assets/wine-cave-icon.svg`) avec des variantes simplifiées pour les petites tailles.
- **Partout** : icône de l’exe Windows (16 à 512 px) et favicon, icônes PWA (192, 512, maskable) et **icône de lanceur de l’APK Android** (toutes densités, versions normale, ronde et avant-plan adaptatif, fond `#571226`).

### 📱 Bouton retour du téléphone (Android)
- Dans l’application Android, le **bouton ou le geste retour** referme la fenêtre ouverte (Options du vin, fiche technique, carte d’origine, import web, photo, souhait, notes, rachat, dégustation, visite guidée) au lieu de quitter l’application ; sans fenêtre ouverte, Android reprend son comportement habituel.
- Le retour referme toujours la fenêtre **du dessus** ; dans la PWA et le navigateur, le geste retour de la page se comporte de la même façon.
- Côté natif : `capacitor/native/MainActivity.java` appelle `window.wmRetour()` dans la WebView ; `capacitor/scripts/apply-android.js` (exécuté par la CI avant Gradle) installe l’icône et cette activité.

### 🍎 PWA iPhone et iPad
- **Installation sur l’écran d’accueil** (Safari → Partager → Sur l’écran d’accueil) avec une **icône Apple 180×180 opaque** dédiée (`apple-touch-icon.png`), précachée pour le hors-ligne, et les métadonnées iOS (nom, plein écran, barre d’état, thème, manifeste avec identifiant stable).
- **Recherche et import web désactivés sur iPhone et iPad** : la carte « Importer depuis le web » indique « Indisponible sur iPhone et iPad » et renvoie vers le formulaire ou l’application Android ; l’ouverture de l’import, la recherche et la lecture d’une adresse sont bloquées avec un message clair. Ils restent disponibles sur Android, ordinateur et dans l’APK. La détection reconnaît aussi l’iPadOS qui se présente comme un Mac tactile.

### 🍊 Couleur Orange
- La couleur **Orange** (vin orange, macération) est proposée partout : formulaire, filtres, stock, plan de cave, types d’étagères, quiz « Selon mes envies », carte d’origine et détection automatique à l’import web.

### 📱 Aperçu d’import web sur mobile
- Les boutons « Ajouter à ma cave » et « Ouvrir dans le formulaire » ne débordent plus sur les informations du vin dans l’aperçu, sur téléphone (≤ 760 px).

### ✅ Tests
- **21 tests statiques** : `wm-tools/test-static.js` vérifie en plus le bouton retour (API `wmRetour`, pile d’historique, 10 fenêtres, `MainActivity.java`, `apply-android.js` avant Gradle) et la PWA iPhone (icône Apple 180×180 opaque, balises, précache, manifeste, détection iOS et réponses de `WMWeb`).

## Nouveautés v0.10.2 — Téléchargement facile de l’application Android

### ⬇️ Un lien direct vers l’APK depuis le navigateur/PWA
- **Bandeau dans la fenêtre « Importer depuis le web »** : un bandeau doré « Recherche web complète sur Android » rappelle que l’application Android importe n’importe quelle page produit, avec un bouton **« ⬇️ Télécharger l’APK Android »** qui lance le téléchargement de l’APK.
- **Carte « Application Android » dans Paramètres** : elle explique la recherche web complète de l’APK (DuckDuckGo, puis Brave et Bing en secours) et l’import de n’importe quelle page, rappelle les limites du navigateur (recherche via Wikipédia et sites autorisant la lecture directe) et que la cave de l’application Android est séparée de celle du navigateur (aucune synchronisation). Elle propose les boutons **« ⬇️ Télécharger l’APK Android »** (lien direct stable `https://github.com/TSENayrode/wine-manager/releases/latest/download/WineManager-android.apk`) et **« Toutes les versions »**.
- **Uniquement dans la version navigateur/PWA** : le bandeau et la carte sont masqués sur PC et dans l’application Android elle-même. En mode navigateur, l’aide sous la recherche indique désormais que la recherche interroge **Wikipédia**.

### ✅ Tests
- **18 tests statiques** : `wm-tools/test-static.js` vérifie en plus le bandeau, la carte, les deux liens directs vers l’APK et leur affichage réservé à la version navigateur/PWA.

## Nouveautés v0.10.1 — Recherche et import web réparés sur mobile, barre du haut allégée sur téléphone

### 🌐 Recherche et import web dans l’APK Android
- **Cause du message « Indisponible en version mobile (sans serveur local)… »** : Capacitor 7 n’expose pas `Capacitor.Plugins.CapacitorHttp` (aucun plugin JS n’est listé dans l’APK), alors que le plugin reste enregistré côté Android.
- **Correctif** : `mobile/wm-web.js` passe désormais par le pont natif `Capacitor.nativePromise("CapacitorHttp", "request", …)` quand `Capacitor.Plugins.CapacitorHttp` est absent. La recherche (DuckDuckGo → Brave → Bing en secours) et l’import de n’importe quelle page fonctionnent désormais dans l’APK.

### 🧭 Version navigateur, PWA et GitHub Pages
- **Plus de renvoi vers la version Windows** : le message « Indisponible en version mobile (sans serveur local) » a disparu.
- **Recherche** : elle passe par l’API publique de Wikipédia en français, qui autorise les requêtes depuis le navigateur (CORS). Si le réseau ou l’API ne répond pas, un message dédié invite à vérifier la connexion ou à coller directement l’adresse de la page.
- **Import d’une adresse** : `fetch` est appelé directement depuis le navigateur. Il fonctionne pour les sites qui autorisent les requêtes extérieures (CORS) ; si le site bloque la lecture depuis le navigateur, un message clair l’explique et rappelle que l’application Android peut importer n’importe quelle page.

### 📱 Téléphone (≤ 720 px) : barre du haut allégée
- La barre du haut ne garde que le **titre et le sous-titre** : les boutons **☰** (menu) et **＋** (ajouter) y sont masqués, car ils doublonnaient la barre de navigation basse (onglets Ma cave, Stock, Ajouter, Déguster, Plus).
- Sur tablette et ordinateur (> 720 px), rien ne change : les deux boutons restent affichés.

### ✅ Compatibilité
- Aucun changement de format des données : les fichiers `wine_manager_data.json` existants s’ouvrent tels quels (même compatibilité que la v0.10.0).

## Nouveautés v0.10.0 — Version Android (Capacitor), recherche web dans l’APK, courbe de garde sur les cartes, 47 sous-régions viticoles

### 📲 Version Android (Capacitor)
- Wine Manager dispose désormais d’une **application Android** : le dossier `capacitor/` enveloppe la version mobile statique (`dist-mobile/`) dans une WebView Capacitor 7, et le workflow GitHub Actions `.github/workflows/android.yml` compile automatiquement un **APK de test (debug)** à chaque push sur `main` (ou via **Run workflow**). L’APK est à récupérer dans l’artefact **`WineManager-android-apk`** de l’onglet Actions (voir « Version Android (Capacitor) » ci-dessus).
- **Recherche web et import de page fonctionnels dans l’APK** : ils passent par le plugin natif **CapacitorHttp** (`mobile/wm-web.js`) — requêtes HTTP effectuées côté Android, sans blocage CORS — avec les mêmes moteurs que la version Windows (DuckDuckGo, puis Brave et Bing en secours) et la même extraction (titre, description, prix, millésime, JSON-LD).
- **La version web statique reste sans recherche serveur** : dans le navigateur ou la PWA (sans le plugin Capacitor), rien ne change, ces fonctions affichent toujours le message d’indisponibilité habituel (corrigé en v0.10.1 : voir ci-dessous).

### 📈 Courbe de garde visible sur chaque carte du Stock
- **Sur ordinateur**, chaque carte de vin du Stock affiche désormais la **courbe de garde** (jeunesse, maturation, apogée, déclin, repère « Aujourd’hui ») dans un **aperçu cliquable** : apogée, phase en cours et « Voir / ajuster › ». Un bouton **« 📈 Courbe de garde »** est aussi ajouté aux actions de la carte. Les deux ouvrent la feuille Options du vin directement sur la carte **Courbe de garde**.
- **Sur mobile** (≤ 720 px), chaque vignette compacte gagne une **mini-courbe** (« 📈 Courbe · apogée … ») : le toucher ouvre la feuille Options avec la courbe complète.
- Le **réglage de l’estimation** reste dans la feuille Options du vin : « ✏️ Ajuster l’estimation de garde » (millésime, début d’apogée, fin de garde).
- Dans l’**aperçu de la cave de l’Accueil**, chaque vin de l’étagère sélectionnée porte une icône 📈 qui signale que sa courbe de garde est consultable.

### 🍇 Cartes viticoles : 47 sous-régions
- Le nombre de sous-régions viticoles cartographiées passe de 44 à **47** :
  - **Vallée du Rhône** : la zone régionale **Côtes du Rhône** (`cotes-du-rhone`) est désormais distincte de **Rhône septentrional** et **Rhône méridional** ; un vin dont l’AOC est « Côtes du Rhône » allume la zone régionale, et non plus une zone générique.
  - **Espagne** : trois nouvelles cartes, **Catalogne** (polygones des zones viticoles : Montsant, Terra Alta, Conca de Barberà, Priorat…), **Castille-et-León** (13 marqueurs : Ribera del Duero, Rueda, Toro, Bierzo…) et **Galice** (2 polygones et 3 marqueurs : Rías Baixas, Ribeiro, Ribeira Sacra, Monterrei…).
  - **Marqueurs ajoutés** en Italie (Émilie-Romagne, Trentin, Frioul, Marches, Campanie, Basilicate), en Espagne (Navarre), au Portugal (Setúbal) et en Allemagne (Moselle).
- **Ce qui reste sans carte détaillée** : ces 47 sous-régions sont celles pour lesquelles nous disposons de sources géographiques réelles et vérifiables. Les autres régions viticoles (la majorité des 377 restantes) n’ont **pas** de carte viticole détaillée : elles conservent la **carte administrative du pays** et la **liste de leurs AOC**.

### ✅ Compatibilité
- Aucun changement de format des données : les fichiers `wine_manager_data.json` existants s’ouvrent tels quels (même compatibilité que la v0.9.0).
- L’exe Windows, la version mobile publiée sur GitHub Pages et le nouvel APK Android embarquent ces changements.

## Nouveautés v0.9.0 — Cartes régionales réelles, courbe de garde éditable, aperçu de la cave en lecture seule

### 🍇 Cartes viticoles : de vrais contours et de vraies zones
- Les cartes de **44 sous-régions viticoles** (France, Italie, Espagne, Portugal, Allemagne) ne sont plus schématiques : chaque carte dessine le **contour réel de la région viticole** (Bordeaux, Bourgogne, Champagne, Vallée du Rhône, Alsace, Piémont, Toscane, Priorat, Rioja, Alentejo, Mosel…) et ses **zones réelles** : polygones pour les sous-régions (Saint-Émilion, Médoc, Barolo, Chianti Classico, Priorat…), marqueurs et libellés pour les terroirs plus restreints.
- **Pour un vin** : la zone de son AOC (ou de son appellation régionale) est mise en couleur, avec son nom ; quand l'AOC couvre toute la région (Côtes du Rhône, Bourgogne régionale, Champagne, Alsace…), c'est le contour de la région qui s'allume.
- Les **libellés sont placés automatiquement sans chevauchement** : sur les cartes denses, les noms secondaires s'effacent et réapparaissent au clic ou dans la liste de droite.
- Les autres régions viticoles sans carte détaillée conservent la carte administrative du pays et la liste de leurs AOC. Le **fil d'Ariane** défile horizontalement sur mobile au lieu de déborder.

### 📈 Courbe de garde éditable
- La feuille **Options du vin** affiche la **courbe de garde** : jeunesse, maturation, apogée en dôme, puis déclin raide ; le repère « Aujourd'hui » et la phase en cours situent le vin d'un coup d'œil.
- Le panneau **« ✏️ Ajuster l'estimation de garde »** permet de modifier le millésime, le début d'apogée et la fin de garde (avec contrôle des années) : la courbe, la fenêtre de garde et le statut du vin se mettent à jour partout.

### 🏠 Accueil : aperçu de la cave en lecture seule
- Dans la carte **« Votre cave en un coup d'œil »**, un clic sur une étagère du mini-plan affiche les **vins qui y sont rangés** sous la carte, sans quitter l'Accueil ni ouvrir le plan ; un clic sur un vin ouvre ses données.
- Un bouton **« ⚙️ Configurer le plan de la cave »** mène directement au plan pour modifier les meubles.

### 🎚️ Profil du vin : un seul curseur
- Le profil de dégustation tient sur **un seul curseur** Onctuosité ↔ Fraîcheur (un vin ne peut pas être les deux à la fois) ; les rouges gardent la branche **Tanins**. L'axe est gradué et coloré (doré côté onctuosité, turquoise côté fraîcheur), utilisable à la souris, au doigt et au clavier ; les valeurs enregistrées et « Selon mes envies » restent compatibles.

### ✅ Compatibilité
- Aucun changement de format des données : les fichiers `wine_manager_data.json` existants s'ouvrent tels quels.
- Les cartes régionales détaillées sont incluses dans l'exe et dans la version mobile (publiée automatiquement sur GitHub Pages).

## Nouveautés v0.8.0 — Cartes réelles Simplemaps, version mobile publiée, plan de cave plus direct

### 🗺️ Cartes d'origine : les vraies découpes administratives
- Les cartes des 41 pays sont dessinées à partir des **fonds Simplemaps / Natural Earth** (régions, départements, États, comtés…) : **1 131 zones réelles**, noms en français, libellés placés automatiquement sans chevauchement (un nom trop à l'étroit s'affiche au clic sur la zone ou dans la liste).
- **Pour un vin** : la carte du pays met en couleur la zone qui contient sa région viticole, avec la pastille et le nom de la région, et le panneau latéral indique « 🗺️ Zone sur la carte : … » (ex. Bordeaux → Nouvelle-Aquitaine).
- **Explorer librement** : la liste de droite regroupe les régions par zone ; un clic sur une zone (sur la carte ou dans la liste) affiche ses **pastilles de régions viticoles** — un clic sur une pastille ouvre la région —, les appellations de la zone, et replie « Régions hors carte » et « Zones sans région viticole ».
- Carte du monde : pays cliquables, bouton **Europe** pour un zoom lisible sur les pays viticoles (libellés affichés).
- Attribution affichée sous la carte : « Fonds de carte : © Simplemaps.com — Natural Earth (Royaume-Uni, Australie, Canada) ».

### 📱 Version mobile publiée sur GitHub Pages
- **<https://tsenayrode.github.io/wine-manager/>** : la même application, en version 100 % statique (sans serveur Rust), installable sur l'écran d'accueil et disponible **hors-ligne** après le premier chargement. Les données restent dans le navigateur de l'appareil.
- Une **GitHub Action** (`.github/workflows/pages.yml`) teste, construit et publie cette version à chaque mise à jour.
- **`WineManager-mobile.zip`** est joint à la release : décompressez-le et ouvrez `index.html` pour l'utiliser sans installation (voir « Version mobile (sans installation) »).
- La recherche et l'import web, qui ont besoin du serveur local, indiquent clairement qu'ils ne sont pas disponibles dans cette version.

### 🗄️ Plan de cave : cliquer les cases, puis choisir le vin
- **Plus de vin à sélectionner avant** : on clique une ou plusieurs **cases** de la vue de face (Maj+clic pour une plage sur la même étagère, bouton **☑** pour toute l'étagère), un panneau flottant s'ouvre avec une recherche et la liste des vins, et un clic sur un vin remplit toutes les cases cochées.
- On peut ranger **le même vin sur plusieurs cases** d'une étagère (la légende et les listes regroupent les doublons avec « ×N ») ; le bouton **Vider** libère les cases sélectionnées.
- **Aperçu de la cave sur l'Accueil cliquable** : un clic sur une étagère ouvre le plan directement sur elle, avec un repère visuel ; un clic sur une pastille de vin ouvre sa fiche. Une légende et un état vide plus clairs accompagnent le mini-plan.
- Le bouton « Situer » surligne désormais **tous** les emplacements d'un vin.

### 🔄 Compatibilité
- Aucun changement de format des données : les fichiers `wine_manager_data.json` existants s'ouvrent tels quels.
- Les cartes ne chargent plus les anciennes données de régions schématiques : `web/geo-maps.js` contient maintenant les fonds administratifs et leurs positions.

## Nouveautés v0.7.0 — Carte d'origine ciblée sur le vin, mobile allégé

### 🗺️ Carte d'origine : les régions viticoles du vin, en SVG
- La carte d'un pays est dessinée avec de **vraies zones viticoles SVG** : contour du pays, cellules de régions découpées par ce contour (41 pays, plus de 400 zones), libellé sur la zone concernée.
- **Pour un vin, la carte ne propose que sa région** : elle est mise en couleur sur le pays, les autres régions restent en repère très pâle et ne sont plus cliquables (fini les zones qui submergent la carte).
- En ouvrant la région, seule la **sous-région de votre AOC** est active (Médoc, Graves… pour Bordeaux) ; l'appellation du vin est affichée en avant et les autres AOC sont repliées derrière « Voir les N autres AOC de … ».
- Le panneau latéral et le fil d'Ariane suivent le vin : **« 🍷 Mon vin › France › Bordeaux › Margaux »**, description de la région, bouton « Voir la région ».
- **Explorer librement** reste accessible à tout moment (« Explorer librement les N régions de … », « Explorer toutes les AOC de … »), avec un bouton « Revenir à la région de mon vin ». La fenêtre de choix d'origine du formulaire garde son fonctionnement (Monde → pays → région → AOC).

### 📱 Mobile : moins d'informations à l'écran, des vignettes cliquables
- **Barre de navigation basse** : Ma cave, Stock (avec la pastille des vins urgents), ＋ Ajouter, Déguster et **Plus** (ouvre le menu latéral, refermé en touchant le voile).
- **Stock en vignettes compactes** : nom, couleur et statut, puis une flèche **« Options »** (ou un simple appui sur la vignette) ouvre la **feuille d'options du vin** : fenêtre idéale, emplacement, valeur en cave, meilleure note, dernière dégustation, notes, quantité − / ＋, « J'ai bu une bouteille » (ou « J'ai racheté une bouteille » hors stock), puis **Déguster / noter, Notes, Situer, Origine, Fiche technique, Modifier, Supprimer**.
- **Filtres repliables** : bouton **« 🎛 Filtres (N) »** qui déplie couleur, tri « Urgents d'abord » et « Reste à noter » ; le compteur de vins reste visible.
- **Carte d'origine en plein écran** : carte limitée à 38 % de la hauteur, fil d'Ariane et listes tactiles, bouton de validation collé en bas.
- Bouton « ＋ » de la barre du haut réduit à une icône sur téléphone ; aucun débordement horizontal sur les six onglets.

## Nouveautés v0.6.0 — Origine, import web, fiches techniques et étagères typées

### 🏷️ Étagères nommées et typées
- Chaque étagère (et îlot) porte un **nom** modifiable et un **type de vins** facultatif : Rouges, Blancs, Rosés, Pétillants, Mixtes, Champagnes (suggestions en un clic) ou texte libre (« Rouges de garde », « À boire vite »…).
- Le nom, le type choisi et les **couleurs réellement rangées** s'affichent sur l'étagère dans la **vue de dessus** comme dans la **vue de face**.

### 🌍 Origine, régions et appellations
- **Carte d'origine** schématique : Monde → pays → région → AOC (41 pays, 410 régions, 876 appellations), avec un sélecteur pour retrouver un pays, une région ou une AOC.
- Champs **Pays**, **Région** et **AOC** dans le formulaire du vin, avec listes d'aide en cascade (pays → régions → AOC), reconnaissance de l'appellation saisie (« appellation reconnue ✓ ») et détection automatique depuis le nom du vin ou la saisie rapide.
- **Appellations personnalisées** : une AOC inconnue peut être ajoutée à votre liste (pays, région, niveau), puis supprimée ; elle apparaît ensuite dans la carte et les listes.
- Chaque carte de vin en stock affiche son origine (« Bordeaux › Saint-Émilion grand cru ») avec un bouton 🌍 pour revoir la carte, et un bouton 📋 pour la fiche technique.

### 🌐 Import depuis le web
- Dans « Ajouter un vin », bouton **« Importer depuis une page web »** : recherche par nom (DuckDuckGo, puis Brave et Bing en secours) ou collage direct de l'adresse d'une page produit.
- La page est analysée (titre, description, image, prix, millésime, producteur, données structurées) et proposée dans un **aperçu éditable** : nom, producteur, millésime, couleur devinée, prix (si affiché en euros), quantité, pays / région / AOC détectés, cépage et description.
- Deux sorties : **« Ajouter à ma cave »** (la description devient l'histoire de la fiche technique) ou **« Ouvrir dans le formulaire »** pour compléter avant d'enregistrer.
- Les sites qui bloquent les requêtes automatiques (403/429) affichent un message clair ; si la recherche est momentanément limitée par le moteur, l'onglet « Coller une adresse (URL) » reste disponible.

### 📋 Fiche technique
- Nouvelle fenêtre **« Fiche technique »** depuis chaque carte de vin : aperçu sur 22 lignes (nom, appellation, millésime, couleur, % alcool, contenance, pays, régions, classification, propriété, cépage(s), sol, type de vin, vinification, vieillissement, accords, saison, histoire, prix d'achat, prix de vente estimé, durée de vie, notes) et 14 champs à compléter (alcool, contenance, classification, propriété, sol, type de vin, vinification, vieillissement, accords, saison, histoire, prix de vente, durée de vie, complément).
- **Téléchargement PDF** (A4, prêt à imprimer) et **impression** directe ; les compléments sont enregistrés avec le vin et repris dans l'aperçu, le PDF et l'impression.

## Nouveautés v0.5.0 — Visite guidée pour les nouveaux

- **Un tutoriel en 11 étapes** qui présente chaque fonctionnalité : bienvenue, accueil (*Ma cave en un coup d'œil*), tuiles de l'accueil, onglets du Stock, carte d'un vin, notes de dégustation, ajout d'un vin, plan de cave, « Selon mes envies », thèmes et mises à jour, puis « À vous de jouer ».
- À chaque étape, **l'élément concerné est mis en surbrillance** (projecteur doré autour de la zone, le reste de l'écran est assombri) et **l'onglet correspondant s'affiche derrière** ; la carte explique l'élément en quelques points, avec une astuce quand c'est utile.
- Navigation avec **Précédent / Suivant**, les **flèches du clavier** (← / →), les points d'étape ; fermeture par **Échap**, la croix ou un clic sur le fond.
- **Proposée une seule fois**, automatiquement, au premier lancement ; refermée, elle est marquée comme vue (mémorisé sur l'ordinateur).
- **Relançable à tout moment** : bouton **« 🎓 Guide de démarrage »** dans le menu latéral, ou carte « Guide de démarrage » dans les Paramètres avec « Revoir la visite guidée ».
- Sur mobile (écran étroit), la carte se place en bas de l'écran et le projecteur s'efface quand la cible est trop grande ou passée derrière la carte. Fonctionne avec les cinq thèmes.

## Nouveautés v0.4.0 — Vos notes d'abord, notes depuis le stock, dernier achat

### 📖 Déguster : vos notes d'abord
- En arrivant sur l'onglet **Déguster**, vous voyez d'abord **toutes les notes déjà prises**, chaque vin déplié (la recherche et « Tout replier » restent disponibles).
- Le bouton **« ＋ Nouvelle dégustation »** est dans l'en-tête des notes. Pendant une dégustation, la barre et la fiche de saisie passent **au-dessus des notes** pour rester visibles ; après « Enregistrer », la fiche se referme et vous revenez sur la liste, la nouvelle note dépliée en tête de son vin.

### 📖 Notes d'un vin depuis le Stock
- Chaque vin déjà dégusté porte un bouton **« 📖 Notes (N) »** dans le Stock (en stock comme hors stock).
- Il ouvre une fenêtre avec le **résumé** : nombre de dégustations, meilleure note, dernière note, stock actuel, puis chaque dégustation (date, note /20, Œil / Nez / Bouche, profil, arômes, commentaire, accord, photo agrandissable).
- Le bouton **« Ouvrir dans Déguster »** amène directement sur la fiche complète du vin dans l'historique.

### 🛒 Hors stock : prix et lieu du dernier achat
- Deux nouveaux champs facultatifs sur chaque vin : **lieu d'achat** et **date du dernier achat**, à remplir à l'ajout ou dans « Modifier ».
- Quand un vin n'est plus en stock, sa carte affiche **« Dernier achat : prix · lieu · date »** (ou invite à compléter si le lieu ou le prix manque).
- **« J'ai racheté une bouteille »** ouvre une petite fenêtre préremplie (prix, lieu, date du jour) : la bouteille revient en stock et ces informations deviennent le « dernier achat » retenu pour la prochaine fois où le stock tombe à zéro.

## Nouveautés v0.3.0 — Accueil repensé, stock scindé, « Selon mes envies », thèmes et mise à jour intégrée

### 🏠 « Ma cave » plus claire et parlante
- Un bandeau d'accueil qui résume la cave en une phrase (bouteilles, valeur, vins à ouvrir en priorité, vins à noter) avec des **chips cliquables**.
- Quatre **tuiles** : « à boire vite », « prêts à boire », « à noter », « hors stock » — un clic ouvre l'onglet Stock avec le bon filtre.
- Une carte **« Votre cave en un coup d'œil »** : répartition par couleur, fenêtre de garde (à boire vite / dans la fenêtre / à garder) et **mini-plan** cliquable.
- Deux colonnes **« Prêts à boire »** (avec boutons Situer / Noter) et **« Reste à noter »**, puis la carte **« Selon mes envies »** et les dernières dégustations.

### 🍾 Stock : « En stock » / « Hors stock », « Situer » et « Reste à noter »
- Deux onglets : **En stock** (quantité > 0) et **Hors stock** (vins déjà goûtés dont le stock est épuisé, avec « J'ai racheté une bouteille »).
- Un filtre **« Reste à noter »** n'affiche que les vins en stock jamais dégustés.
- Le bouton **« Situer »** bascule sur le Plan de cave, ouvre le bon mur et la bonne étagère, puis **surligne l'étagère, l'emplacement et le mini-plan** avec un bandeau récapitulatif. Si le vin n'est pas rangé, le bandeau indique son emplacement noté dans la fiche et propose « Je veux le ranger » (le vin est présélectionné dans « Vin à placer »).

### 🧭 « Selon mes envies »
- Un questionnaire en 4 étapes : **couleur**, **familles d'arômes** (11 familles, plusieurs choix), **style** (léger, souple, ample, puissant, peu importe) et **accord** (8 propositions ou texte libre).
- Seuls les **vins déjà notés** sont comparés. Le score additionne les arômes (45 %), le style (25 %), l'accord (15 %) et la note (15 %).
- La meilleure proposition est détaillée : **% de correspondance**, raisons, quatre barres par critère (arômes, style, accord, note) et actions **Voir la fiche / Situer / Noter**. Les autres vins au-dessus de 25 % s'affichent en dessous.

### 🎨 Thèmes visuels (Paramètres)
- Cinq thèmes : **Bordeaux classique** (par défaut), **Or & Ivoire**, **Rosé & Olivier**, **Forêt & Cuivre** et **Nuit & Champagne** (thème sombre).
- Le choix est mémorisé sur l'ordinateur et appliqué dès l'ouverture. Le plan de cave et la vue de face restent sur fond papier clair pour rester lisibles dans tous les thèmes.

### ⬆️ Mise à jour depuis l'application
- Au démarrage et depuis **Paramètres → Mises à jour** (ou le bouton de la barre latérale quand une version est disponible), Wine Manager interroge la dernière release GitHub.
- Si une version plus récente existe, **« Installer la mise à jour »** télécharge `WineManager.exe`, remplace l'ancien programme, redémarre Wine Manager et conserve vos données (`wine_manager_data.json` et `photos/`). Un journal `wine-manager-update.log` est écrit à côté du programme en cas de souci.

## Nouveautés v0.2 — Dégustation repensée : note sur 20, schémas gradués et choix du vin

### 🍷 « Nouvelle dégustation » : le vin d'abord
- La fiche de dégustation est masquée tant qu'aucun vin n'est choisi ; l'historique des fiches reste visible en dessous. Un petit bouton **« Nouvelle dégustation »** ouvre une fenêtre de choix.
- **Nouveau vin** (onglet par défaut) : nom, millésime, couleur, région, producteur, bouteilles en stock. Le vin est **enregistré dans la cave** (il apparaît aussitôt dans Stock, dans le plan et dans les alertes), puis la fiche de dégustation s'ouvre sur ce vin. Garde et prix se complètent ensuite dans Stock ou « Ajouter un vin ».
- **Vin en stock** : liste triée des vins de la cave avec recherche (nom, millésime, région, couleur, producteur, cépage) ; un clic ouvre la dégustation de ce vin.
- Depuis l'historique, **« Changer de vin »** rouvre la fenêtre directement sur l'onglet « Vin en stock ». Les boutons « Déguster » de Ma cave et du Stock ouvrent la fiche du vin concerné.

### 🎯 Barème Bourse du Vin : une note sur 20
- **Œil** : 0 à 3 (pas de 0,25) · **Nez** : 0 à 7 (pas de 0,5) · **Bouche** : 0 à 10 (pas de 0,5). La note globale est la **somme des trois** (sur 20) : 3 + 7 + 10 = 20, comme à la Bourse du Vin (bourseduvin.be).
- Les valeurs par défaut (1,5 / 3,5 / 5) donnent 10/20. Les étoiles correspondent à la note divisée par 4 (20/20 = 5 étoiles). Le détail Œil + Nez + Bouche s'affiche sous la note, dans les fiches et sur l'accueil ; les totaux gardent leur précision (ex. 15,75/20).
- **Anciennes fiches** (Visuel / Nez / Bouche sur 10, note pondérée 20/35/45) : converties automatiquement au chargement (×0,3 pour l'Œil, ×0,7 pour le Nez, Bouche inchangée, arrondi au demi-point le plus proche). Exemple : 7/7/7 sur 10 → 2,0/5,0/7,0 = **14,0/20**. Un indicateur de barème est enregistré avec chaque fiche.

### 📐 Schéma de profil gradué (Onctuosité ↔ Fraîcheur, Tanins)
- **Un seul curseur par axe** : un vin ne peut pas être à la fois onctueux et frais. L'axe horizontal gradué tous les 0,5 va de l'**Onctuosité maximale à gauche** (0) à la **Fraîcheur maximale à droite** (10) ; le centre (5) est l'équilibre. La poignée unique affiche « O » (dorée) à gauche, « = » au centre et « F » (turquoise) à droite ; l'axe est dégradé du doré au turquoise.
- **Vins blancs, rosés et pétillants** : ce seul axe horizontal.
- **Vins rouges** : le même axe horizontal pour l'équilibre, plus une **branche Tanins** qui descend du centre (0 sur le centre, 10 en bas, bordeaux) avec sa propre poignée « T ».
- Les deux valeurs enregistrées restent **complémentaires** : `onctuosite = 10 − fraicheur` (le format des données, l'historique, le mobile et « Selon mes envies » ne changent pas). « Selon mes envies » compare désormais la fraîcheur cible (et les tanins pour un rouge).
- À la souris ou au doigt : glissez la poignée, ou touchez l'axe / la branche pour y amener la poignée (en mode rouge, l'axe le plus proche du toucher est choisi). Au clavier : flèches (pas de 0,5 ; sur l'axe, → / ↑ = plus de fraîcheur, ← / ↓ = plus d'onctuosité ; sur les tanins, ↓ / → = plus de tanins), Page haut / bas (±1), Début / Fin (0 ou 10) ; la poignée garde le focus.
- Les valeurs s'affichent en pastilles sous le schéma et sur chaque fiche ; les tanins ne sont enregistrés que pour les vins rouges.

### 📈 Courbe de garde (feuille « Options du vin »)
- Sous « Fenêtre idéale », chaque vin affiche sa **courbe de garde** : **jeunesse** (autour de 0,42) avec une **légère baisse**, **maturation** qui monte progressivement, **apogée arrondie** en léger dôme jusqu'à la fin de la fenêtre (`apogee_start` → `drink_until`, zone ombrée), puis **chute raide** jusqu'à l'axe après la fin de la fenêtre.
- Un repère vertical « Aujourd'hui » et un point sur la courbe situent l'année en cours ; les phases (Jeunesse, Maturation, Apogée, Déclin) sont légendées sous l'axe.
- La courbe est indicative et purement visuelle : aucune donnée n'est modifiée ni ajoutée au format enregistré.

### 🔄 Compatibilité
- Les fiches créées avant ce changement restent lisibles : notes converties au barème sur 20, photo et profil conservés ; on peut toujours ajouter, changer ou retirer une photo après coup.

## Fiches de dégustation par vin & photo de la bouteille (v0.2.0)

### 📖 Fiches rangées par vin
- L'historique de l'onglet **Déguster** regroupe les dégustations **par vin** : une ligne par vin (photo ou initiale colorée, nombre de dégustations, date de la dernière, meilleure note). Le groupe du vin sélectionné s'ouvre automatiquement, sinon le plus récent.
- Un clic sur la ligne replie ou déplie le groupe ; le bouton **« Tout replier / Tout déplier »** agit sur tous les vins.
- Chaque fiche est compacte : date, note globale sur 20, notes Œil / Nez / Bouche, pastilles de profil, commentaire et photo. Le détail (arômes, notes de dégustation, accord mets & vins) se déplie avec **« ▾ Plus de détails »**.
- Le champ **« 🔍 Retrouver un vin »** filtre par nom de vin, millésime, arôme, commentaire ou accord, sans tenir compte des accents ni des majuscules.

### 📷 Photo de la bouteille
- **Avant l'enregistrement** : bouton « Ajouter une photo » dans la carte du vin (aperçu miniature, ✕ pour retirer) — la photo est jointe à la fiche au moment d'enregistrer.
- **Sur une fiche existante** : « Changer la photo » ou « Retirer la photo » depuis l'historique. La vignette du groupe reprend la photo la plus récente du vin.
- Un clic sur la photo l'ouvre en grand : fond assombri, fermeture par ✕, clic à côté ou touche Échap.
- Les images sont redimensionnées dans le navigateur (1000 px maximum, JPEG) puis stockées comme fichiers dans le dossier `photos/`, à côté de `wine_manager_data.json` (rien n'est encodé dans le JSON). Supprimer une fiche ou retirer la photo efface le fichier.

### 🎚️ Profil du vin : schémas gradués
- L'étape **« Profil du vin »** utilise les schémas gradués décrits plus haut (curseur unique sur axe, plus la branche Tanins pour les rouges) ; les valeurs enregistrées (0 à 10) et les pastilles sur les fiches ne changent pas.

### 🔄 Compatibilité
- Les anciennes fiches sans photo ni profil restent lisibles et s'affichent normalement (sans pastilles de profil) ; on peut leur ajouter une photo après coup.
- Les nouveaux identifiants (vins, dégustations) tiennent dans la précision des nombres JavaScript, et les anciens identifiants restent reconnus.

## Plan libre à deux vues & bouteilles par région

### 🗺️ Vue de dessus (aménager la cave)
- La cave est une pièce carrée vue du plafond, entourée des **4 murs** : Mur du fond, Mur de droite, Mur de l'entrée, Mur de gauche.
- Bouton **« Ajouter un mur »** : place une cloison intérieure (horizontale ou verticale) que vous glissez, allongez avec sa poignée dorée, renommez, retournez ou supprimez. Les étagères qui y étaient adossées deviennent des îlots si vous le supprimez.
- Boutons **« Ajouter une étagère »** (se pose sur le mur affiché dans la vue de face, à la première place libre) et **« Ajouter un îlot central »** (au milieu de la pièce).
- **Glissez une étagère** pour la déplacer : près d'un mur (les 4 murs ou un mur ajouté) elle s'y **adosse automatiquement** et s'oriente selon le mur ; au centre elle devient un **îlot**. Si vous la déposez sur une autre étagère du même mur, elle se décale vers l'emplacement libre le plus proche. La poignée dorée règle sa longueur.
- Un clic sélectionne l'étagère et bascule la vue de face sur son mur (ou sur « Îlots »).

### 🪟 Vue de face (voir et remplir un mur)
- Des **onglets** permettent de choisir le mur ou l'armoire que l'on regarde : les 4 murs de la pièce, chaque mur ajouté et **🏝️ Îlots** (meubles centraux).
- Chaque meuble est dessiné **à sa position réelle le long du mur**, avec ses **étages** et ses **places par étage**.
- Choisissez un vin dans **« Vin à placer »** puis cliquez un emplacement pour l'y ranger (il est retiré de son ancien emplacement) ; recliquez-le pour le retirer. Un vin ne peut être rangé qu'à un seul endroit ; son emplacement s'affiche partout (« Mur du fond — Étagère du fond · étage 3 · place 3 »).

### ⚙️ Régler une étagère
- **Étages** (1 à 8) et **Places par étage** (1 à 12) avec les boutons − / ＋ : la capacité totale est recalculée et les vins déjà rangés sont conservés étage par étage.
- Nom, **mur d'accrochage** (y compris îlot libre), longueur, duplication, suppression.
- Le panneau **« Où est chaque vin ? »** liste la localisation de chaque bouteille.

### 🍾 Bouteilles par région
- Silhouettes dessinées en SVG : **flûte alsacienne** (fine et élancée), bordelaise, bourgogne, champagne, provençale et flûte italienne — détection automatique depuis la région (Alsace, Bourgogne, Champagne, Provence, Italie…) ou choix manuel dans le formulaire du vin (« Forme de la bouteille »).
- Utilisées dans les alertes « À boire en priorité », le stock, les dégustations et les emplacements du plan.

### 🔄 Compatibilité
- Les anciens plans en grille (`rows/cols/cells`) sont automatiquement convertis en étagères (îlots) à la première ouverture, sans perdre les vins rangés.
- Les anciens fichiers `wine_manager_data.json` (sans murs ni étages) sont lus sans erreur : les étagères reçoivent 1 étage par défaut et gardent leurs emplacements.

## Crédits et licences
- **Fonds de carte** : © [Simplemaps.com](https://simplemaps.com/resources/svg-maps) — Natural Earth (Royaume-Uni, Australie, Canada). Les tracés ont été simplifiés et transformés pour la carte d'origine de Wine Manager ; les données complètes restent disponibles sur simplemaps.com.
- **Régions viticoles et appellations** (`web/geo-data.js`, `WM_GEO_SUBS`) : données rédigées pour Wine Manager, fournies à titre indicatif.
- Le reste du code et des textes de Wine Manager est publié dans ce dépôt.
