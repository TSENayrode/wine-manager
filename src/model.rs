
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use chrono::Datelike;

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct Wine {
    pub id: u64,
    pub name: String,
    pub producer: String,
    pub vintage: i32,
    pub region: String,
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
}
impl Tasting {
    pub fn overall(&self) -> f32 {
        (self.visual * 0.20 + self.nose * 0.35 + self.palate * 0.45).clamp(0.0, 10.0)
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
    /// Orientation: "horizontal" (étagère) ou "vertical" (colonne de casiers)
    #[serde(default = "default_orientation")] pub orientation: String,
    /// Position en % dans le canevas carré (0..100)
    #[serde(default)] pub x: f64,
    #[serde(default)] pub y: f64,
    /// Longueur en % (largeur si horizontal, hauteur si vertical)
    #[serde(default = "default_len")] pub length: f64,
    /// Nombre d'emplacements (bouteilles) dans cette étagère
    #[serde(default = "default_slots")] pub slots: usize,
    /// Emplacement par index : wine_id ou null
    #[serde(default)] pub slot_wine_ids: Vec<Option<u64>>,
}
fn default_orientation() -> String { "horizontal".to_string() }
fn default_len() -> f64 { 62.0 }
fn default_slots() -> usize { 4 }

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct CavePlan {
    pub name: String,
    // --- champs hérités (anciennes grilles) : conservés pour compatibilité des JSON existants ---
    #[serde(default)] pub rows: usize,
    #[serde(default)] pub cols: usize,
    #[serde(default)] pub cells: Vec<Cell>,
    // --- nouveau plan libre ---
    #[serde(default)] pub shelves: Vec<Shelf>,
}
impl CavePlan {
    pub fn new(name: &str, _rows: usize, _cols: usize) -> Self {
        Self { name: name.into(), rows: 0, cols: 0, cells: Vec::new(), shelves: Vec::new() }
    }
    /// Convertit une ancienne grille en étagères (une par ligne) si besoin.
    pub fn migrate(&mut self) {
        if !self.shelves.is_empty() || self.cells.is_empty() { return; }
        let max_row = self.cells.iter().map(|c| c.row).max().unwrap_or(0);
        let mut shelves = Vec::new();
        for r in 0..=max_row {
            let mut row_cells: Vec<&Cell> = self.cells.iter().filter(|c| c.row == r).collect();
            row_cells.sort_by_key(|c| c.col);
            if row_cells.is_empty() { continue; }
            let n = row_cells.len();
            let slot_wine_ids = row_cells.iter().map(|c| c.wine_id).collect();
            shelves.push(Shelf {
                id: format!("shelf-{}", r + 1),
                label: format!("Étagère {}", r + 1),
                orientation: "horizontal".to_string(),
                x: 8.0,
                y: 8.0 + (r as f64) * 22.0,
                length: 84.0,
                slots: n,
                slot_wine_ids,
            });
        }
        self.shelves = shelves;
        self.cells = Vec::new();
        self.rows = 0; self.cols = 0;
    }
}

#[derive(Clone, Serialize, Deserialize, Debug, Default)]
pub struct Data {
    pub wines: Vec<Wine>,
    pub tastings: Vec<Tasting>,
    pub plan: CavePlanData,
}
#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct CavePlanData { pub plan: CavePlan }
impl Default for CavePlanData {
    fn default() -> Self { Self { plan: CavePlan::new("Ma cave — casier principal", 4, 6) } }
}

pub fn data_path() -> PathBuf { PathBuf::from("wine_manager_data.json") }
pub fn load() -> Data {
    if let Ok(s) = fs::read_to_string(data_path()) {
        if let Ok(mut d) = serde_json::from_str::<Data>(&s) { d.plan.plan.migrate(); return d; }
    }
    sample()
}
pub fn save(data: &Data) {
    if let Ok(s) = serde_json::to_string_pretty(data) { let _ = fs::write(data_path(), s); }
}
pub fn current_year() -> i32 { chrono::Local::now().year() }
pub fn today() -> String { chrono::Local::now().format("%Y-%m-%d").to_string() }
pub fn next_id() -> u64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(1)
}

pub fn sample() -> Data {
    let mut plan = CavePlan::new("Ma cave — plan libre", 0, 0);
    plan.shelves = vec![
        Shelf { id: "shelf-1".into(), label: "Étagère du haut".into(), orientation: "horizontal".into(), x: 8.0, y: 10.0, length: 84.0, slots: 4, slot_wine_ids: vec![Some(1), Some(2), None, None] },
        Shelf { id: "shelf-2".into(), label: "Étagère du bas".into(), orientation: "horizontal".into(), x: 8.0, y: 52.0, length: 84.0, slots: 4, slot_wine_ids: vec![Some(3), None, Some(4), None] },
    ];
    let wines = vec![
        Wine { id: 1, name: "Château Exemple Rouge".into(), producer: "Domaine Exemple".into(), vintage: 2018, region: "Bordeaux".into(), color: "Rouge".into(), grape: "Cabernet Sauvignon".into(), quantity: 3, price: 24.0, apogee_start: 2024, drink_until: 2030, bottle_shape: "bordelaise".into(), location: "Étagère du haut · emplacement 1".into(), notes: "Exemple — remplacez par vos vins.".into() },
        Wine { id: 2, name: "Pinot Noir Exemple".into(), producer: "Domaine Exemple".into(), vintage: 2020, region: "Bourgogne".into(), color: "Rouge".into(), grape: "Pinot Noir".into(), quantity: 2, price: 38.0, apogee_start: 2024, drink_until: 2028, bottle_shape: "bourgogne".into(), location: "Étagère du haut · emplacement 2".into(), notes: String::new() },
        Wine { id: 3, name: "Côtes du Rhône Exemple".into(), producer: "Domaine Exemple".into(), vintage: 2019, region: "Rhône".into(), color: "Rouge".into(), grape: "Grenache, Syrah".into(), quantity: 4, price: 18.0, apogee_start: 2023, drink_until: 2027, bottle_shape: "bordelaise".into(), location: "Étagère du bas · emplacement 1".into(), notes: String::new() },
        Wine { id: 4, name: "Brut Exemple".into(), producer: "Maison Exemple".into(), vintage: 2019, region: "Champagne".into(), color: "Pétillant".into(), grape: "Pinot Noir, Chardonnay".into(), quantity: 1, price: 45.0, apogee_start: 2022, drink_until: 2028, bottle_shape: "champagne".into(), location: "Étagère du bas · emplacement 3".into(), notes: String::new() },
        Wine { id: 5, name: "Riesling Exemple".into(), producer: "Domaine Exemple".into(), vintage: 2021, region: "Alsace".into(), color: "Blanc".into(), grape: "Riesling".into(), quantity: 2, price: 16.0, apogee_start: 2024, drink_until: 2029, bottle_shape: "alsace".into(), location: String::new(), notes: "Flûte alsacienne — non rangé au départ.".into() },
    ];
    Data { wines, tastings: vec![], plan: CavePlanData { plan } }
}

pub fn suggest_garde(color: &str, preset: &str) -> i32 {
    match preset {
        "Léger (à boire jeune)" => 2,
        "Moyen (3-6 ans)" => 5,
        "Garde (8-12 ans)" => 10,
        "Grand cru (15-25 ans)" => 20,
        _ => if color == "Blanc" || color == "Rosé" { 3 } else { 8 },
    }
}
