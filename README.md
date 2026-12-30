# Wine Manager — HTML/CSS + backend Rust

Application de cave à vin refaite en **interface web HTML/CSS/JS** (beaucoup plus fluide et facile à faire évoluer, responsive mobile), avec un **backend Rust minimal** qui sert la page et persiste les données en JSON.

## Lancer sur PC
1. Téléchargez **WineManager.zip** (ou l'exe seul) depuis la [release](https://github.com/TSENayrode/wine-manager/releases/tag/v0.2.0)
2. Dézippez et double-cliquez sur `WineManager.exe`
3. Le navigateur s'ouvre automatiquement sur http://127.0.0.1:7878/

> Laisser la fenêtre console ouverte pendant l'utilisation ; fermez-la pour arrêter. Les données sont dans `wine_manager_data.json` et les photos de dégustation dans le dossier `photos/`, à côté de l'exe.

Ou depuis les sources :
```
cargo run --release
```

## Architecture
- `web/index.html`, `web/style.css`, `web/app.js` — tout le frontend (embarqué dans l'exe au build via `include_str!`)
- `src/server.rs` — serveur HTTP `tiny_http` + API JSON (`/api/state`, `/api/wines`, `/api/tastings`, `/api/plan/update`…)
- `src/model.rs` — modèle de données : vins, dégustations (profil, photo), plan de cave (murs ajoutés + étagères à étages), avec migration automatique des anciens plans
- `photos/` — dossier créé à côté du fichier de données pour les photos des fiches de dégustation (fichiers JPEG)

Pour le mobile : il suffit d'héberger `web/` + le même backend (ou d'envelopper la page dans une WebView) — l'UI est déjà responsive.

## Fonctionnalités
- **🏠 Ma cave** : alertes « à boire en priorité », statistiques, aperçu du plan, dernières dégustations
- **🍾 Stock & rappels** : recherche/filtre couleur, tri par urgence, fenêtre de conservation (début d'apogée → à boire avant), +/- de stock, « j'ai bu une bouteille »
- **👃 Dégustation** : notes Visuel / Nez / Bouche sur 10 (sliders + chips d'arômes), **profil à branches** (Onctuosité ↔ Fraîcheur, + Tanins pour les rouges), **photo de la bouteille**, note globale pondérée 20/35/45 et **fiches rangées par vin** avec recherche (voir ci-dessous)
- **🗺️ Plan de cave** : vue de dessus + vue de face par mur, murs ajoutés, îlots centraux, étagères à étages réglables (voir ci-dessous)
- **＋ Ajout de vin** : presets de garde (jeune, moyen, garde, grand cru) + ajustement manuel

Au premier lancement, 5 vins d'exemple et un plan de démonstration (deux étagères sur deux murs) sont créés.

## Nouveautés — Fiches de dégustation par vin, photo & profil à branches

### 📖 Fiches rangées par vin
- L'historique de l'onglet **Déguster** regroupe les dégustations **par vin** : une ligne par vin (photo ou initiale colorée, nombre de dégustations, date de la dernière, meilleure note). Le groupe du vin sélectionné s'ouvre automatiquement, sinon le plus récent.
- Un clic sur la ligne replie ou déplie le groupe ; le bouton **« Tout replier / Tout déplier »** agit sur tous les vins.
- Chaque fiche est compacte : date, note globale, notes Visuel / Nez / Bouche, pastilles de profil, commentaire et photo. Le détail (arômes, notes de dégustation, accord mets & vins) se déplie avec **« ▾ Plus de détails »**.
- Le champ **« 🔍 Retrouver un vin »** filtre par nom de vin, millésime, arôme, commentaire ou accord, sans tenir compte des accents ni des majuscules.

### 📷 Photo de la bouteille
- **Avant l'enregistrement** : bouton « Ajouter une photo » dans la carte du vin (aperçu miniature, ✕ pour retirer) — la photo est jointe à la fiche au moment d'enregistrer.
- **Sur une fiche existante** : « Changer la photo » ou « Retirer la photo » depuis l'historique. La vignette du groupe reprend la photo la plus récente du vin.
- Un clic sur la photo l'ouvre en grand : fond assombri, fermeture par ✕, clic à côté ou touche Échap.
- Les images sont redimensionnées dans le navigateur (1000 px maximum, JPEG) puis stockées comme fichiers dans le dossier `photos/`, à côté de `wine_manager_data.json` (rien n'est encodé dans le JSON). Supprimer une fiche ou retirer la photo efface le fichier.

### 🎚️ Profil du vin : curseurs à branches
- Nouvelle étape **« Profil du vin »** dans la fiche : un rail horizontal portant deux branches — **Onctuosité** (poignée dorée « O », sous le rail) et **Fraîcheur** (poignée turquoise « F », au-dessus) — chacune de 0 à 10.
- Pour les vins **rouges**, une troisième branche **Tanins** (poignée bordeaux « T », rail « Tanins souples → Tanins présents ») s'ajoute ; elle est masquée pour les blancs, rosés et pétillants.
- À la souris ou au doigt : glissez une poignée, ou touchez le rail pour que la poignée la plus proche suive le geste. Au clavier : flèches (pas de 0,5), Début / Fin (0 ou 10), Page haut / bas.
- Les valeurs enregistrées (0 à 10) s'affichent en pastilles sur chaque fiche ; les tanins ne sont pas enregistrés pour les vins non rouges. La note globale reste calculée sur Visuel 20 % / Nez 35 % / Bouche 45 %.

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
