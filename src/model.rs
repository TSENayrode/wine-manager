
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use chrono::Datelike;

/// Compléments de la fiche technique d'un vin (modèle « Fiche technique » vierge).
/// Les champs déjà présents sur le vin (nom, millésime, couleur, pays, région, AOC, cépage, prix, notes)
/// ne sont pas dupliqués ici : la fiche imprimée les reprend.
#[derive(Clone, Serialize, Deserialize, Debug, Default)]
pub struct FicheTechnique {
    /// Complément d'info (VT, SGN, etc.)
    #[serde(default)] pub complement: String,
    /// % alcool (texte libre, ex. « 13,5 »)
    #[serde(default)] pub alcool: String,
    /// Contenance en cl (ex. « 75 »)
    #[serde(default)] pub contenance: String,
    /// Classification (Grand cru, 1er cru, DOCa…)
    #[serde(default)] pub classification: String,
    /// Propriété & propriétaire
    #[serde(default)] pub propriete: String,
    /// Type de sol
    #[serde(default)] pub sol: String,
    /// Type de vin (Bio, biodynamie, nature…)
    #[serde(default)] pub type_vin: String,
    /// Vinification
    #[serde(default)] pub vinification: String,
    /// Vieillissement (fût, etc.)
    #[serde(default)] pub vieillissement: String,
    /// Accord vins et mets
    #[serde(default)] pub accords: String,
    /// Saison
    #[serde(default)] pub saison: String,
    /// Histoire du vin
    #[serde(default)] pub histoire: String,
    /// Prix de vente estimé (TVAC)
    #[serde(default)] pub prix_vente: String,
    /// Durée de vie +/- (années)
    #[serde(default)] pub duree_vie: String,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct Wine {
    pub id: u64,
    pub name: String,
    pub producer: String,
    pub vintage: i32,
    pub region: String,
    /// Pays d'origine (ex. « France », « Italie ») — facultatif
    #[serde(default)]
    pub country: String,
    /// Appellation d'origine (AOC/AOP/DOC… ex. « Saint-Émilion grand cru ») — facultatif
    #[serde(default)]
    pub aoc: String,
    pub color: String,
    pub grape: String,
    pub quantity: i32,
    pub price: f64,
    pub apogee_start: i32,
    pub drink_until: i32,
    #[serde(default)]
    pub bottle_shape: String,
    pub location: String,
    pub notes: String,
    /// Lieu du dernier achat (cave, domaine, site marchand…)
    #[serde(default)]
    pub bought_where: String,
    /// Date du dernier achat (AAAA-MM-JJ, ou texte libre)
    #[serde(default)]
    pub bought_date: String,
    /// Compléments de la fiche technique (facultatif)
    #[serde(default)]
    pub fiche: FicheTechnique,
}

impl Wine {
    pub fn status(&self, year: i32) -> (String, i32) {
        if year < self.apogee_start {
            let left = self.apogee_start - year;
            (format!("À garder — apogée dans {} an(s)", left), left * 10)
        } else if year <= self.drink_until {
            let left = self.drink_until - year;
            if left <= 1 { ("À boire maintenant — fin de fenêtre proche".into(), 100) }
            else { (format!("Dans sa fenêtre — encore {} an(s)", left), 50 - left) }
        } else {
            ("Hors fenêtre — à boire en priorité / vérifier".into(), 200)
        }
    }
    pub fn total_value(&self) -> f64 { self.price * self.quantity as f64 }
}

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct Tasting {
    pub id: u64,
    pub wine_id: u64,
    pub wine_name: String,
    pub date: String,
    pub visual: f32,
    pub visual_notes: String,
    pub nose: f32,
    pub nose_notes: String,
    pub aromas: Vec<String>,
    pub palate: f32,
    pub palate_notes: String,
    pub comment: String,
    pub pairing: String,
    /// Photo de la bouteille dégustée : nom de fichier dans le dossier `photos/` (vide = aucune photo)
    #[serde(default)] pub photo: String,
    /// Profil du vin (branches du curseur) : 0..10, `None` pour les anciennes fiches sans profil
    #[serde(default)] pub onctuosite: Option<f32>,
    #[serde(default)] pub fraicheur: Option<f32>,
    #[serde(default)] pub tanins: Option<f32>,
    /// Barème de notation : 0/1 = ancien (Visuel / Nez / Bouche sur 10), 2 = Bourse du Vin sur 20
    /// (Œil /3, Nez /7, Bouche /10). Les anciennes fiches sont converties au chargement.
    #[serde(default)] pub scale: u8,
}
impl Tasting {
    pub fn overall(&self) -> f32 {
        if self.scale >= 2 {
            (self.visual + self.nose + self.palate).clamp(0.0, 20.0)
        } else {
            (self.visual * 0.20 + self.nose * 0.35 + self.palate * 0.45).clamp(0.0, 10.0) * 2.0
        }
    }
}
/// Convertit les anciennes notes sur 10 vers le barème Bourse du Vin :
/// Œil sur 3, Nez sur 7, Bouche sur 10 (total sur 20), arrondi au demi-point.
fn migrate_tasting_scale(d: &mut Data) {
    let half = |x: f32| (x * 2.0).round() / 2.0;
    for t in d.tastings.iter_mut() {
        if t.scale < 2 {
            t.visual = half((t.visual.clamp(0.0, 10.0) * 0.3).clamp(0.0, 3.0));
            t.nose = half((t.nose.clamp(0.0, 10.0) * 0.7).clamp(0.0, 7.0));
            t.palate = half(t.palate.clamp(0.0, 10.0).clamp(0.0, 10.0));
            t.scale = 2;
        }
    }
}

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct Cell {
    #[serde(default)] pub row: usize,
    #[serde(default)] pub col: usize,
    #[serde(default)] pub label: String,
    #[serde(default)] pub wine_id: Option<u64>,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct Shelf {
    pub id: String,
    #[serde(default)] pub label: String,
    /// Type de vins rangés sur l'étagère (facultatif, ex. « Rouges de garde », « Blancs », « Champagnes »)
    #[serde(default)] pub kind: String,
    /// Orientation vue de dessus : "horizontal" (le long d'un mur du haut/bas) ou "vertical" (le long d'un mur gauche/droite)
    #[serde(default = "default_orientation")] pub orientation: String,
    /// Position en % dans le canevas carré (0..100) : x = gauche, y = haut
    #[serde(default)] pub x: f64,
    #[serde(default)] pub y: f64,
    /// Longueur en % (le long du mur / de l'axe de l'étagère)
    #[serde(default = "default_len")] pub length: f64,
    /// Nombre d'emplacements (places de bouteille) par étage
    #[serde(default = "default_slots")] pub slots: usize,
    /// Nombre d'étages de l'étagère
    #[serde(default = "default_tiers")] pub tiers: usize,
    /// Mur auquel l'étagère est adossée : "north", "east", "south", "west", id d'un mur perso, ou "" pour un îlot
    #[serde(default)] pub wall_id: String,
    /// Emplacements : index = étage * slots + position (wine_id ou null)
    #[serde(default)] pub slot_wine_ids: Vec<Option<u64>>,
}
fn default_orientation() -> String { "horizontal".to_string() }
fn default_len() -> f64 { 62.0 }
fn default_slots() -> usize { 4 }
fn default_tiers() -> usize { 1 }

/// Mur ajouté par l'utilisateur (cloison / mur intérieur). Les 4 murs de la pièce sont implicites.
#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct Wall {
    pub id: String,
    #[serde(default)] pub label: String,
    /// "horizontal" (le long de l'axe gauche→droite) ou "vertical" (axe haut→bas)
    #[serde(default = "default_orientation")] pub orientation: String,
    #[serde(default)] pub x: f64,
    #[serde(default)] pub y: f64,
    #[serde(default = "default_len")] pub length: f64,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct CavePlan {
    pub name: String,
    // --- champs hérités (anciennes grilles) : conservés pour compatibilité des JSON existants ---
    #[serde(default)] pub rows: usize,
    #[serde(default)] pub cols: usize,
    #[serde(default)] pub cells: Vec<Cell>,
    // --- plan libre : étagères + murs intérieurs ajoutés ---
    #[serde(default)] pub shelves: Vec<Shelf>,
    #[serde(default)] pub walls: Vec<Wall>,
}
impl CavePlan {
    pub fn new(name: &str, _rows: usize, _cols: usize) -> Self {
        Self { name: name.into(), rows: 0, cols: 0, cells: Vec::new(), shelves: Vec::new(), walls: Vec::new() }
    }
    /// Convertit une ancienne grille en étagères et normalise murs / étages / emplacements.
    pub fn migrate(&mut self) {
        // 1) Ancienne grille (cells/rows/cols) -> étagères (une par ligne), en îlots libres
        if self.shelves.is_empty() && !self.cells.is_empty() {
            let max_row = self.cells.iter().map(|c| c.row).max().unwrap_or(0);
            let mut shelves = Vec::new();
            for r in 0..=max_row {
                let mut row_cells: Vec<&Cell> = self.cells.iter().filter(|c| c.row == r).collect();
                row_cells.sort_by_key(|c| c.col);
                if row_cells.is_empty() { continue; }
                shelves.push(Shelf {
                    id: format!("shelf-{}", r + 1),
                    label: format!("Étagère {}", r + 1),
                    kind: String::new(),
                    orientation: "horizontal".to_string(),
                    x: 8.0, y: (8 + r * 20).min(70) as f64, length: 84.0,
                    slots: row_cells.len(), tiers: 1, wall_id: String::new(),
                    slot_wine_ids: row_cells.iter().map(|c| c.wine_id).collect(),
                });
            }
            self.shelves = shelves;
        }
        self.cells = Vec::new();
        self.rows = 0; self.cols = 0;

        // 2) Normalisation des murs intérieurs ajoutés
        let mut seen = std::collections::HashSet::new();
        self.walls.retain(|w| !w.id.is_empty() && seen.insert(w.id.clone()));
        for w in self.walls.iter_mut() {
            if w.label.trim().is_empty() { w.label = "Mur".to_string(); }
            if w.orientation != "vertical" { w.orientation = "horizontal".to_string(); }
            w.length = w.length.clamp(8.0, 96.0);
            w.x = w.x.clamp(0.0, 96.0);
            w.y = w.y.clamp(0.0, 96.0);
        }

        // 3) Normalisation des étagères : étages, places, mur, orientation
        let walls = self.walls.clone();
        for sh in self.shelves.iter_mut() {
            if sh.id.is_empty() { sh.id = format!("shelf-{}", next_id()); }
            if sh.label.trim().is_empty() { sh.label = "Étagère".to_string(); }
            sh.slots = sh.slots.clamp(1, 12);
            sh.tiers = sh.tiers.clamp(1, 8);
            sh.length = sh.length.clamp(8.0, 98.0);
            sh.x = sh.x.clamp(0.0, 98.0);
            sh.y = sh.y.clamp(0.0, 98.0);
            match sh.wall_id.as_str() {
                "north" | "south" => sh.orientation = "horizontal".to_string(),
                "east" | "west" => sh.orientation = "vertical".to_string(),
                "" => { if sh.orientation != "vertical" { sh.orientation = "horizontal".to_string(); } }
                other => {
                    if let Some(w) = walls.iter().find(|w| w.id == other) { sh.orientation = w.orientation.clone(); }
                    else { sh.wall_id = String::new(); }
                }
            }
            let n = sh.slots * sh.tiers;
            sh.slot_wine_ids.resize(n, None);
            sh.slot_wine_ids.truncate(n);
        }
    }
}

/// Les 4 murs de la pièce (implicites, dessinés autour du canevas).
pub fn builtin_walls() -> Vec<Wall> {
    vec![
        Wall { id: "north".into(), label: "Mur du fond".into(), orientation: "horizontal".into(), x: 0.0, y: 0.0, length: 100.0 },
        Wall { id: "east".into(), label: "Mur de droite".into(), orientation: "vertical".into(), x: 100.0, y: 0.0, length: 100.0 },
        Wall { id: "south".into(), label: "Mur de l'entrée".into(), orientation: "horizontal".into(), x: 0.0, y: 100.0, length: 100.0 },
        Wall { id: "west".into(), label: "Mur de gauche".into(), orientation: "vertical".into(), x: 0.0, y: 0.0, length: 100.0 },
    ]
}
pub fn all_walls(plan: &CavePlan) -> Vec<Wall> {
    let mut v = builtin_walls();
    v.extend(plan.walls.iter().cloned());
    v
}
pub fn wall_label(plan: &CavePlan, wall_id: &str) -> String {
    if wall_id.is_empty() { return "Îlot libre".into(); }
    all_walls(plan).into_iter().find(|w| w.id == wall_id).map(|w| w.label).unwrap_or_else(|| "Îlot libre".into())
}
/// Texte d'emplacement d'un vin dans une étagère : "Mur du fond — Étagère X · étage 2 · place 3".
pub fn shelf_slot_location(plan: &CavePlan, shelf: &Shelf, index: usize) -> String {
    let slots = shelf.slots.max(1);
    let tier = index / slots + 1;
    let col = index % slots + 1;
    let prefix = if shelf.wall_id.is_empty() { String::new() } else { format!("{} — ", wall_label(plan, &shelf.wall_id)) };
    format!("{}{} · étage {} · place {}", prefix, shelf.label, tier, col)
}

/// Appellation ajoutée par l'utilisateur (en plus du référentiel intégré geo-data.js)
#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct CustomAoc {
    pub id: u64,
    pub name: String,
    #[serde(default)] pub country: String,
    #[serde(default)] pub region: String,
    #[serde(default)] pub level: String,
    #[serde(default)] pub desc: String,
}

#[derive(Clone, Serialize, Deserialize, Debug, Default)]
pub struct Data {
    pub wines: Vec<Wine>,
    pub tastings: Vec<Tasting>,
    pub plan: CavePlanData,
    #[serde(default)]
    pub custom_aocs: Vec<CustomAoc>,
}
#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct CavePlanData { pub plan: CavePlan }
impl Default for CavePlanData {
    fn default() -> Self { Self { plan: CavePlan::new("Ma cave — casier principal", 4, 6) } }
}

pub fn data_path() -> PathBuf { PathBuf::from("wine_manager_data.json") }
/// Dossier des photos de dégustation, à côté du fichier de données.
pub fn photos_dir() -> PathBuf { PathBuf::from("photos") }
pub fn load() -> Data {
    if let Ok(s) = fs::read_to_string(data_path()) {
        if let Ok(mut d) = serde_json::from_str::<Data>(&s) { d.plan.plan.migrate(); migrate_tasting_scale(&mut d); return d; }
    }
    sample()
}
pub fn save(data: &Data) {
    if let Ok(s) = serde_json::to_string_pretty(data) { let _ = fs::write(data_path(), s); }
}
pub fn current_year() -> i32 { chrono::Local::now().year() }
pub fn today() -> String { chrono::Local::now().format("%Y-%m-%d").to_string() }
/// Identifiant unique qui reste exact en JavaScript (<= 2^53) : microsecondes depuis 1970,
/// rendues strictement croissantes même si deux créations tombent dans la même microseconde.
pub fn next_id() -> u64 {
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};
    static LAST: AtomicU64 = AtomicU64::new(0);
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_micros() as u64).unwrap_or(1);
    let mut prev = LAST.load(Ordering::Relaxed);
    loop {
        let next = if now > prev { now } else { prev + 1 };
        match LAST.compare_exchange_weak(prev, next, Ordering::Relaxed, Ordering::Relaxed) {
            Ok(_) => return next,
            Err(p) => prev = p,
        }
    }
}
/// Compare deux identifiants en tolérant les anciens ids en nanosecondes
/// que JavaScript avait arrondis à la double précision.
pub fn same_id(a: u64, b: u64) -> bool { a == b || (a as f64) == (b as f64) }

pub fn sample() -> Data {
    let mut plan = CavePlan::new("Ma cave", 0, 0);
    plan.shelves = vec![
        Shelf { id: "shelf-1".into(), label: "Étagère du fond".into(), kind: String::new(), orientation: "horizontal".into(), x: 8.0, y: 3.0, length: 46.0, slots: 4, tiers: 3, wall_id: "north".into(),
            slot_wine_ids: vec![Some(1), None, None, None,  None, Some(2), None, None,  None, None, Some(5), None] },
        Shelf { id: "shelf-2".into(), label: "Casier de droite".into(), kind: String::new(), orientation: "vertical".into(), x: 88.0, y: 12.0, length: 34.0, slots: 3, tiers: 2, wall_id: "east".into(),
            slot_wine_ids: vec![Some(3), None, Some(4),  None, None, None] },
    ];
    let wines = vec![
        Wine { id: 1, name: "Château Exemple Rouge".into(), producer: "Domaine Exemple".into(), vintage: 2018, region: "Bordeaux".into(), country: "France".into(), aoc: "Saint-Émilion grand cru".into(), color: "Rouge".into(), grape: "Cabernet Sauvignon".into(), quantity: 3, price: 24.0, apogee_start: 2024, drink_until: 2030, bottle_shape: "bordelaise".into(), location: "Mur du fond — Étagère du fond · étage 1 · place 1".into(), notes: "Exemple — remplacez par vos vins.".into(), bought_where: "Cave du quartier (exemple)".into(), bought_date: "2025-11-08".into(), fiche: FicheTechnique::default() },
        Wine { id: 2, name: "Pinot Noir Exemple".into(), producer: "Domaine Exemple".into(), vintage: 2020, region: "Bourgogne".into(), country: "France".into(), aoc: "Bourgogne".into(), color: "Rouge".into(), grape: "Pinot Noir".into(), quantity: 2, price: 38.0, apogee_start: 2024, drink_until: 2028, bottle_shape: "bourgogne".into(), location: "Mur du fond — Étagère du fond · étage 2 · place 2".into(), notes: String::new(), bought_where: String::new(), bought_date: String::new(), fiche: FicheTechnique::default() },
        Wine { id: 3, name: "Côtes du Rhône Exemple".into(), producer: "Domaine Exemple".into(), vintage: 2019, region: "Rhône".into(), country: "France".into(), aoc: "Côtes du Rhône".into(), color: "Rouge".into(), grape: "Grenache, Syrah".into(), quantity: 4, price: 18.0, apogee_start: 2023, drink_until: 2027, bottle_shape: "bordelaise".into(), location: "Mur de droite — Casier de droite · étage 1 · place 1".into(), notes: String::new(), bought_where: String::new(), bought_date: String::new(), fiche: FicheTechnique::default() },
        Wine { id: 4, name: "Brut Exemple".into(), producer: "Maison Exemple".into(), vintage: 2019, region: "Champagne".into(), country: "France".into(), aoc: "Champagne".into(), color: "Pétillant".into(), grape: "Pinot Noir, Chardonnay".into(), quantity: 1, price: 45.0, apogee_start: 2022, drink_until: 2028, bottle_shape: "champagne".into(), location: "Mur de droite — Casier de droite · étage 1 · place 3".into(), notes: String::new(), bought_where: "Site du producteur (exemple)".into(), bought_date: "2025-06-21".into(), fiche: FicheTechnique::default() },
        Wine { id: 5, name: "Riesling Exemple".into(), producer: "Domaine Exemple".into(), vintage: 2021, region: "Alsace".into(), country: "France".into(), aoc: "Alsace".into(), color: "Blanc".into(), grape: "Riesling".into(), quantity: 2, price: 16.0, apogee_start: 2024, drink_until: 2029, bottle_shape: "alsace".into(), location: "Mur du fond — Étagère du fond · étage 3 · place 3".into(), notes: "Flûte alsacienne — exemple de forme de bouteille.".into(), bought_where: String::new(), bought_date: String::new(), fiche: FicheTechnique::default() },
    ];
    Data { wines, tastings: vec![], plan: CavePlanData { plan }, custom_aocs: vec![] }
}

pub fn suggest_garde(color: &str, preset: &str) -> i32 {
    match preset {
        "Léger (à boire jeune)" => 2,
        "Moyen (3-6 ans)" => 5,
        "Garde (8-12 ans)" => 10,
        "Grand cru (15-25 ans)" => 20,
        _ => if color == "Blanc" || color == "Rosé" || color == "Orange" { 3 } else { 8 },
    }
}
