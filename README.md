# Wine Manager — HTML/CSS + backend Rust

Application de cave à vin refaite en **interface web HTML/CSS/JS** (beaucoup plus fluide et facile à faire évoluer, responsive mobile), avec un **backend Rust minimal** qui sert la page et persiste les données en JSON.

## Lancer sur PC
1. Téléchargez **WineManager.zip** (ou l'exe seul) depuis la [release](https://github.com/TSENayrode/wine-manager/releases/tag/v0.2.0)
2. Dézippez et double-cliquez sur `WineManager.exe`
3. Le navigateur s'ouvre automatiquement sur http://127.0.0.1:7878/

> Laisser la fenêtre console ouverte pendant l'utilisation ; fermez-la pour arrêter. Les données sont dans `wine_manager_data.json` à côté de l'exe.

Ou depuis les sources :
```
cargo run --release
```

## Architecture
- `web/index.html`, `web/style.css`, `web/app.js` — tout le frontend (embarqué dans l'exe au build via `include_str!`)
- `src/server.rs` — serveur HTTP `tiny_http` + API JSON (`/api/state`, `/api/wines`, `/api/tastings`, `/api/plan`…)
- `src/model.rs` — modèle de données (vins, dégustations, plan de cave) inchangé

Pour le mobile : il suffit d'héberger `web/` + le même backend (ou d'envelopper la page dans une WebView) — l'UI est déjà responsive.

## Fonctionnalités
- **🏠 Ma cave** : alertes « à boire en priorité », statistiques, aperçu du casier, dernières dégustations
- **🍾 Stock & rappels** : recherche/filtre couleur, tri par urgence, fenêtre de conservation (début d'apogée → à boire avant), +/- de stock, « j'ai bu une bouteille »
- **👃 Dégustation** : notes Visuel / Nez / Bouche sur 10 (sliders + chips d'arômes), note globale pondérée 20/35/45, étoiles, historique
- **🗺️ Plan de cave** : grille personnalisable jusqu'à 12×12, clic pour ranger/libérer un vin
- **＋ Ajout de vin** : presets de garde (jeune, moyen, garde, grand cru) + ajustement manuel

Au premier lancement, 5 vins d'exemple et un plan 4×6 sont créés.

## Nouveautés v0.2.x — Plan libre & bouteilles par région
- **Plan entièrement libre** : un canevas carré vide où vous ajoutez vos étagères horizontales, vos colonnes verticales et vos casiers libres (1 bouteille). Glissez pour déplacer, tirez la poignée dorée pour redimensionner, cliquez une étagère pour la renommer, changer son nombre d'emplacements, son orientation, la dupliquer ou la supprimer. Cliquez un emplacement pour y ranger le vin sélectionné.
- **Bouteilles par région** : flûte alsacienne, bordelaise, bourgogne, champagne, provençale et flûte italienne — détection automatique depuis la région (Alsace, Bourgogne, Champagne, Provence, Italie…) ou choix manuel dans le formulaire du vin (« Forme de la bouteille »).
- **Alertes « À boire en priorité »** : vraie silhouette de bouteille selon la région du vin, avec le millésime.
- Les anciens plans en grille sont automatiquement convertis en étagères à la première ouverture.
