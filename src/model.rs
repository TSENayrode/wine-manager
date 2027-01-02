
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

// ===================== Cave temporaire (journal d'opérations fusionnable) =====================

pub const TEMP_MAX_OPS: usize = 2000;
pub const TEMP_MAX_CELLARS: usize = 20;
pub const TEMP_LIMIT_MSG: &str = "Limite de 20 caves temporaires atteinte : terminez-en une avant d’en ajouter une nouvelle.";

/// Opération du journal d'une cave temporaire. Les champs facultatifs dépendent de `k` :
/// name → v ; add → w, n, p, y, c, r, q ; qty → w, d ; del → w.
/// Le journal est fusionnable : chaque opération a un identifiant unique, l'union se fait par id.
#[derive(Clone, Serialize, Deserialize, Debug, Default)]
pub struct TempOp {
    pub id: String,
    #[serde(default)] pub t: i64,
    #[serde(default)] pub k: String,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub v: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub w: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub n: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub p: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub y: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub c: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub r: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub q: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub d: Option<i64>,
}

/// Cave temporaire : nom personnalisable et stock indépendant de la cave principale.
#[derive(Clone, Serialize, Deserialize, Debug, Default)]
pub struct TempCellar {
    pub id: u64,
    #[serde(default)] pub ops: Vec<TempOp>,
}

/// Vin tel que calculé à partir du journal d'une cave temporaire.
#[derive(Clone, Serialize, Deserialize, Debug, Default)]
pub struct TempItem {
    pub w: String,
    pub n: String,
    pub p: String,
    pub y: i32,
    pub c: String,
    pub r: String,
    pub qty: i32,
    pub deleted: bool,
}

#[derive(Clone, Serialize, Deserialize, Debug, Default)]
pub struct Data {
    pub wines: Vec<Wine>,
    pub tastings: Vec<Tasting>,
    pub plan: CavePlanData,
    #[serde(default)]
    pub custom_aocs: Vec<CustomAoc>,
    #[serde(default)]
    pub temp_cellars: Vec<TempCellar>,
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
    Data { wines, tastings: vec![], plan: CavePlanData { plan }, custom_aocs: vec![], temp_cellars: vec![] }
}

// --------------------- Journal d'opérations d'une cave temporaire ---------------------
// Miroir exact de web/temp.js (normalizeOp, sortUniqueOps, derive) et mobile/wm-static.js.

pub fn now_ms() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}
/// Identifiant d'opération ou de vin temporaire : 1 à 64 caractères [A-Za-z0-9_-].
pub fn temp_valid_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}
/// Couleur normalisée (une des 5 couleurs de la cave, sinon Rouge).
pub fn temp_color(c: &str) -> String {
    match c.trim() {
        "Rouge" => "Rouge".into(),
        "Blanc" => "Blanc".into(),
        "Rosé" => "Rosé".into(),
        "Orange" => "Orange".into(),
        "Pétillant" => "Pétillant".into(),
        _ => "Rouge".into(),
    }
}
fn temp_clean(s: &str, max: usize) -> String {
    let t: String = s.trim().chars().take(max).collect();
    t.trim().to_string()
}
/// Entier strict (nombre JSON uniquement), tronqué vers zéro comme Math.trunc côté JavaScript.
pub fn temp_int(v: Option<&serde_json::Value>) -> Option<i64> {
    let v = v?;
    if let Some(i) = v.as_i64() { return Some(i); }
    if let Some(u) = v.as_u64() { return Some(u.min(i64::MAX as u64) as i64); }
    if let Some(f) = v.as_f64() { if f.is_finite() { return Some(f.trunc() as i64); } }
    None
}
/// Valide et normalise une opération brute venue d'un partage ou d'une requête.
pub fn normalize_temp_op(v: &serde_json::Value) -> Option<TempOp> {
    if !v.is_object() { return None; }
    let str_of = |key: &str| v.get(key).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let id = str_of("id").trim().to_string();
    if !temp_valid_id(&id) { return None; }
    let k = str_of("k");
    let t = temp_int(v.get("t")).unwrap_or(0).max(0);
    let mut op = TempOp { id, t, k: k.clone(), ..Default::default() };
    match k.as_str() {
        "name" => {
            let val = temp_clean(&str_of("v"), 80);
            if val.is_empty() { return None; }
            op.v = Some(val);
        }
        "add" => {
            let w = str_of("w").trim().to_string();
            if !temp_valid_id(&w) { return None; }
            let n = temp_clean(&str_of("n"), 120);
            if n.is_empty() { return None; }
            op.w = Some(w);
            op.n = Some(n);
            let p = temp_clean(&str_of("p"), 120);
            if !p.is_empty() { op.p = Some(p); }
            let y = temp_int(v.get("y")).unwrap_or(0).clamp(0, 9999);
            if y > 0 { op.y = Some(y); }
            op.c = Some(temp_color(&str_of("c")));
            let r = temp_clean(&str_of("r"), 120);
            if !r.is_empty() { op.r = Some(r); }
            op.q = Some(temp_int(v.get("q")).unwrap_or(1).clamp(0, 9999));
        }
        "qty" => {
            let w = str_of("w").trim().to_string();
            if !temp_valid_id(&w) { return None; }
            let d = temp_int(v.get("d"))?.clamp(-9999, 9999);
            if d == 0 { return None; }
            op.w = Some(w);
            op.d = Some(d);
        }
        "del" => {
            let w = str_of("w").trim().to_string();
            if !temp_valid_id(&w) { return None; }
            op.w = Some(w);
        }
        _ => return None,
    }
    Some(op)
}
/// Trie par (temps, id) puis déduplique par id (première occurrence conservée).
pub fn temp_sort_unique(mut ops: Vec<TempOp>) -> Vec<TempOp> {
    ops.retain(|o| !o.id.is_empty());
    ops.sort_by(|a, b| a.t.cmp(&b.t).then_with(|| a.id.cmp(&b.id)));
    let mut seen = std::collections::HashSet::new();
    ops.retain(|o| seen.insert(o.id.clone()));
    ops
}
/// Contenu d'une cave temporaire : nom effectif (dernière opération « name ») et vins avec leur stock.
pub fn temp_derive(ops: &[TempOp]) -> (String, Vec<TempItem>) {
    let sorted = temp_sort_unique(ops.to_vec());
    let mut name = String::new();
    let mut items: Vec<TempItem> = Vec::new();
    for op in &sorted {
        match op.k.as_str() {
            "name" => { if let Some(v) = &op.v { if !v.is_empty() { name = v.clone(); } } }
            "add" => {
                let w = op.w.clone().unwrap_or_default();
                let n = op.n.clone().unwrap_or_default();
                if !temp_valid_id(&w) || n.is_empty() || items.iter().any(|it| it.w == w) { continue; }
                items.push(TempItem {
                    w, n,
                    p: op.p.clone().unwrap_or_default(),
                    y: op.y.unwrap_or(0).clamp(0, 9999) as i32,
                    c: temp_color(op.c.as_deref().unwrap_or("")),
                    r: op.r.clone().unwrap_or_default(),
                    qty: op.q.unwrap_or(1).clamp(0, 9999) as i32,
                    deleted: false,
                });
            }
            "qty" => {
                if let Some(w) = &op.w {
                    if let Some(it) = items.iter_mut().find(|it| &it.w == w) {
                        if !it.deleted { it.qty = (it.qty + op.d.unwrap_or(0).clamp(-9999, 9999) as i32).max(0); }
                    }
                }
            }
            "del" => {
                if let Some(w) = &op.w {
                    if let Some(it) = items.iter_mut().find(|it| &it.w == w) { it.deleted = true; }
                }
            }
            _ => {}
        }
    }
    if name.is_empty() { name = "Cave temporaire".into(); }
    (name, items)
}
/// Vins encore en stock (non supprimés et quantité > 0).
pub fn temp_visible(ops: &[TempOp]) -> Vec<TempItem> {
    temp_derive(ops).1.into_iter().filter(|it| !it.deleted && it.qty > 0).collect()
}
/// Normalisation d'un nom de vin pour la fusion dans la cave principale :
/// minuscules, accents français repliés, espaces multiples réduits.
pub fn temp_fold(s: &str) -> String {
    let mut out = String::new();
    for ch in s.trim().to_lowercase().chars() {
        match ch {
            'à' | 'â' | 'ä' | 'á' | 'ã' | 'å' => out.push('a'),
            'é' | 'è' | 'ê' | 'ë' => out.push('e'),
            'î' | 'ï' | 'í' | 'ì' => out.push('i'),
            'ô' | 'ö' | 'ó' | 'ò' | 'õ' => out.push('o'),
            'ù' | 'û' | 'ü' | 'ú' => out.push('u'),
            'ç' => out.push('c'),
            'ÿ' | 'ý' => out.push('y'),
            'ñ' => out.push('n'),
            'œ' => out.push_str("oe"),
            'æ' => out.push_str("ae"),
            other => out.push(other),
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}
/// Fin de cave « ajouter à la cave principale » : prend pour chaque vin sélectionné au plus
/// le stock restant, fusionne avec un vin existant (nom normalisé + millésime + couleur) ou le crée,
/// puis retire la cave temporaire. Retourne (bouteilles ajoutées, vins créés, vins fusionnés).
pub fn temp_finish_add(d: &mut Data, cellar_id: u64, selection: &[(String, i64)]) -> Result<(i32, i32, i32), String> {
    let Some(idx) = d.temp_cellars.iter().position(|c| same_id(c.id, cellar_id)) else {
        return Err("Cave temporaire introuvable.".into());
    };
    let visible = temp_visible(&d.temp_cellars[idx].ops);
    let mut takes: Vec<(TempItem, i32)> = Vec::new();
    let mut total = 0i32;
    for (w, qty) in selection {
        let Some(it) = visible.iter().find(|it| &it.w == w) else { continue; };
        let already: i32 = takes.iter().filter(|(t, _)| &t.w == w).map(|(_, q)| *q).sum();
        let remaining = it.qty - already;
        if remaining <= 0 { continue; }
        let take = (*qty).clamp(0, remaining as i64) as i32;
        if take <= 0 { continue; }
        takes.push((it.clone(), take));
        total += take;
    }
    if total <= 0 {
        return Err("Sélectionnez au moins une bouteille à ajouter à votre cave principale.".into());
    }
    let year = current_year();
    let mut created = 0i32;
    let mut merged = 0i32;
    for (it, take) in takes {
        let key_name = temp_fold(&it.n);
        let key_color = temp_color(&it.c);
        if let Some(wine) = d.wines.iter_mut().find(|w| temp_fold(&w.name) == key_name && w.vintage == it.y && temp_color(&w.color) == key_color) {
            wine.quantity += take;
            merged += 1;
            continue;
        }
        let light = matches!(key_color.as_str(), "Blanc" | "Rosé" | "Orange");
        let base = if it.y > 0 { it.y } else { year };
        d.wines.push(Wine {
            id: next_id(),
            name: it.n.clone(),
            producer: it.p.clone(),
            vintage: it.y,
            region: it.r.clone(),
            country: String::new(),
            aoc: String::new(),
            color: key_color,
            grape: String::new(),
            quantity: take,
            price: 0.0,
            apogee_start: base + if light { 1 } else { 2 },
            drink_until: base + if light { 4 } else { 8 },
            bottle_shape: String::new(),
            location: String::new(),
            notes: String::new(),
            bought_where: String::new(),
            bought_date: String::new(),
            fiche: FicheTechnique::default(),
        });
        created += 1;
    }
    d.temp_cellars.remove(idx);
    Ok((total, created, merged))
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


#[cfg(test)]
mod temp_tests {
    use super::*;
    use serde_json::json;

    fn op(v: serde_json::Value) -> TempOp { normalize_temp_op(&v).expect("op valide") }

    #[test]
    fn temp_normalize_rejects_invalid() {
        assert!(normalize_temp_op(&json!({"id": "a", "t": 1, "k": "inconnu"})).is_none());
        assert!(normalize_temp_op(&json!({"id": "id avec espace", "t": 1, "k": "del", "w": "w1"})).is_none());
        assert!(normalize_temp_op(&json!({"id": "a", "k": "name", "v": "   "})).is_none());
        assert!(normalize_temp_op(&json!({"id": "a", "k": "add", "w": "w1", "n": ""})).is_none());
        assert!(normalize_temp_op(&json!({"id": "a", "k": "qty", "w": "w1", "d": 0})).is_none());
        assert!(normalize_temp_op(&json!({"id": "a", "k": "qty", "w": "w1"})).is_none());
        assert!(normalize_temp_op(&json!("texte")).is_none());
    }

    #[test]
    fn temp_normalize_defaults_and_limits() {
        let n = op(json!({"id": " n1 ", "t": -5, "k": "name", "v": "  Vacances été 2027  "}));
        assert_eq!((n.id.as_str(), n.t, n.v.as_deref()), ("n1", 0, Some("Vacances été 2027")));
        let a = op(json!({"id": "a1", "t": 12.9, "k": "add", "w": "w1", "n": "Château Test", "c": "bleu", "q": 50000, "y": 0}));
        assert_eq!((a.t, a.c.as_deref(), a.q, a.y, a.p.as_deref()), (12, Some("Rouge"), Some(9999), None, None));
        let a2 = op(json!({"id": "a2", "k": "add", "w": "w2", "n": "Blanc", "c": "Blanc"}));
        assert_eq!((a2.q, a2.y), (Some(1), None));
        let q = op(json!({"id": "q1", "k": "qty", "w": "w1", "d": -3}));
        assert_eq!((q.d, q.w.as_deref()), (Some(-3), Some("w1")));
        assert_eq!(normalize_temp_op(&json!({"id": "q2", "k": "qty", "w": "w1", "d": -99999})).unwrap().d, Some(-9999));
    }

    #[test]
    fn temp_derive_journal() {
        let ops = vec![
            op(json!({"id": "n1", "t": 1, "k": "name", "v": "Premier nom"})),
            op(json!({"id": "n2", "t": 9, "k": "name", "v": "Vacances été 2027"})),
            op(json!({"id": "a1", "t": 2, "k": "add", "w": "w1", "n": "Château A", "p": "Domaine", "y": 2019, "c": "Rouge", "r": "Bordeaux", "q": 3})),
            op(json!({"id": "a2", "t": 3, "k": "add", "w": "w2", "n": "Blanc B", "c": "Blanc", "q": 1})),
            // doublon d'opération (même id) : ignoré
            op(json!({"id": "a1", "t": 20, "k": "add", "w": "w9", "n": "Fantôme"})),
            // add d'un vin déjà connu : ignoré
            op(json!({"id": "a3", "t": 4, "k": "add", "w": "w1", "n": "Autre nom", "q": 50})),
            op(json!({"id": "q1", "t": 5, "k": "qty", "w": "w1", "d": -1})),
            op(json!({"id": "q2", "t": 6, "k": "qty", "w": "w1", "d": -10})), // plancher à 0
            op(json!({"id": "q3", "t": 7, "k": "qty", "w": "w1", "d": 4})),  // 0 + 4 = 4
            op(json!({"id": "q4", "t": 8, "k": "qty", "w": "w2", "d": -1})), // w2 à 0 → invisible
            op(json!({"id": "d1", "t": 10, "k": "del", "w": "w2"})),
            op(json!({"id": "d2", "t": 11, "k": "del", "w": "inconnu"})),
        ];
        // ordre volontairement mélangé
        let mut shuffled = ops.clone();
        shuffled.reverse();
        let (name, items) = temp_derive(&shuffled);
        assert_eq!(name, "Vacances été 2027");
        assert_eq!(items.len(), 2);
        assert_eq!((items[0].w.as_str(), items[0].qty, items[0].y, items[0].deleted), ("w1", 4, 2019, false));
        assert_eq!((items[1].w.as_str(), items[1].qty, items[1].deleted), ("w2", 0, true));
        let vis = temp_visible(&shuffled);
        assert_eq!(vis.len(), 1);
        assert_eq!(vis[0].n, "Château A");
        // nom par défaut
        let (dname, _) = temp_derive(&[]);
        assert_eq!(dname, "Cave temporaire");
    }

    #[test]
    fn temp_fold_accents() {
        assert_eq!(temp_fold("  Château  ÉTÉ  Rosé "), "chateau ete rose");
        assert_eq!(temp_fold("Côtes-du-Rhône"), "cotes-du-rhone");
        assert_eq!(temp_fold("Cœur d’Or"), "coeur d’or");
    }

    #[test]
    fn temp_finish_add_partial_and_full() {
        let mut d = Data::default();
        d.wines.push(Wine { id: 7, name: "Château Été".into(), producer: String::new(), vintage: 2020, region: String::new(), country: String::new(), aoc: String::new(), color: "Rouge".into(), grape: String::new(), quantity: 2, price: 0.0, apogee_start: 2022, drink_until: 2028, bottle_shape: String::new(), location: String::new(), notes: String::new(), bought_where: String::new(), bought_date: String::new(), fiche: FicheTechnique::default() });
        let cid = 42u64;
        d.temp_cellars.push(TempCellar { id: cid, ops: vec![
            op(json!({"id": "n1", "t": 1, "k": "name", "v": "Vacances"})),
            op(json!({"id": "a1", "t": 2, "k": "add", "w": "w1", "n": "Château Ete", "y": 2020, "c": "Rouge", "q": 3})),
            op(json!({"id": "a2", "t": 3, "k": "add", "w": "w2", "n": "Riesling", "p": "Domaine", "y": 2022, "c": "Blanc", "r": "Alsace", "q": 2})),
            op(json!({"id": "a3", "t": 4, "k": "add", "w": "w3", "n": "Vin supprimé", "q": 5})),
            op(json!({"id": "d3", "t": 5, "k": "del", "w": "w3"})),
        ]});
        // sélection partielle : 2 bouteilles du rouge existant (fusion), 1 seul riesling sur 2 (création),
        // un vin supprimé et une quantité hors stock sont ignorés/plafonnés
        let sel = vec![("w1".to_string(), 5), ("w2".to_string(), 1), ("w3".to_string(), 5), ("inconnu".to_string(), 1)];
        let (added, created, merged) = temp_finish_add(&mut d, cid, &sel).unwrap();
        assert_eq!((added, created, merged), (4, 1, 1));
        assert!(d.temp_cellars.is_empty());
        let w1 = d.wines.iter().find(|w| w.id == 7).unwrap();
        assert_eq!(w1.quantity, 5); // 2 + 3 (tout le stock restant, plafonné)
        let w2 = d.wines.iter().find(|w| w.name == "Riesling").unwrap();
        assert_eq!((w2.quantity, w2.vintage, w2.color.as_str(), w2.producer.as_str(), w2.region.as_str()), (1, 2022, "Blanc", "Domaine", "Alsace"));
        assert_eq!((w2.apogee_start, w2.drink_until, w2.price), (2023, 2026, 0.0));
    }

    #[test]
    fn temp_finish_add_errors_and_delete() {
        let mut d = Data::default();
        let cid = 99u64;
        d.temp_cellars.push(TempCellar { id: cid, ops: vec![op(json!({"id": "a1", "t": 1, "k": "add", "w": "w1", "n": "Vin", "q": 2}))] });
        assert!(temp_finish_add(&mut d, cid, &[]).is_err());
        assert!(temp_finish_add(&mut d, 1234, &[("w1".to_string(), 1)]).is_err());
        assert_eq!(d.temp_cellars.len(), 1);
        let (added, created, merged) = temp_finish_add(&mut d, cid, &[("w1".to_string(), 10)]).unwrap();
        assert_eq!((added, created, merged), (2, 1, 0));
        let w = &d.wines[0];
        let y = current_year();
        assert_eq!((w.quantity, w.apogee_start, w.drink_until), (2, y + 2, y + 8));
        assert!(d.temp_cellars.is_empty());
        assert!(temp_finish_add(&mut d, cid, &[("w1".to_string(), 1)]).is_err());
    }
}
