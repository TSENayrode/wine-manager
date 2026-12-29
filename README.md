# Wine Manager — Rust (PC test + base mobile)

Application de cave à vin en Rust avec **egui** (interface immédiate, facile à porter/desktop + web/mobile via eframe).

## Lancer la version PC
```
cargo run --release
```
Ou double-cliquer : `target/release/wine-manager.exe`

Les données sont sauvegardées automatiquement dans `wine_manager_data.json` (à côté de l'exe / du projet).

## Fonctionnalités
- **🏠 Ma cave** : vue d'ensemble, alertes rouges "à boire en priorité", statistiques (bouteilles, valeur, prêts / en garde), aperçu du casier, dernières dégustations.
- **🍾 Stock & rappels** : recherche + filtre couleur, tri par urgence. Chaque vin affiche quantité × prix, fenêtre début d'apogée → à boire avant, statut calculé (À garder / Dans sa fenêtre / À boire maintenant / Hors fenêtre), emplacement. Modifier / Déguster / Supprimer.
- **＋ Vin** : ajout/édition complète — nom, domaine, millésime, couleur, région, cépages, quantité, prix. **Estimation de conservation par presets** (À boire jeune, Léger, Moyen, Garde, Grand cru) qui pré-remplit la fenêtre, ajustable à la main. Emplacement + notes.
- **👃 Dégustation** : note détaillée **Visuel / Nez / Bouche sur 10** (sliders + chips aide-mémoire), arômes en saisie guidée (Cerise, Framboise, Violet, Vanille...), commentaire, accord mets & vins. **Note globale pondérée** Visuel 20% + Nez 35% + Bouche 45%, étoiles, historique horodaté.
- **🗺️ Plan de cave personnalisable** : grille redimensionnable (1–12 lignes × 1–12 colonnes) avec noms automatiques A1, A2... ou libres, nom de la cave modifiable. Cliquez une case pour y ranger le vin sélectionné (mise à jour auto de l'emplacement du vin et de la case), cliquez à nouveau pour libérer. Liste "Vin → emplacement".

## Vers le mobile
Le code est en egui pur : pour viser Android/iOS, réutiliser `src/model.rs` (sérialisation JSON inchangée) et brancher l'UI sur eframe mobile / ou porter vers Dioxus/Bevy UI. Les rappels actuels sont les alertes d'ouverture de l'app (bandeau rouge + tri urgence) ; des notifications système exigeraient l'intégration plateforme.

## Données d'exemple
Au premier lancement, 5 vins d'exemple (dont un en fin de fenêtre pour tester les rappels) et un plan 4×6 sont créés.
