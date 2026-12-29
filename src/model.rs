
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
    pub row: usize,
    pub col: usize,
    pub label: String,
    pub wine_id: Option<u64>,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct CavePlan {
    pub name: String,
    pub rows: usize,
    pub cols: usize,
    pub cells: Vec<Cell>,
}
impl CavePlan {
    pub fn new(name: &str, rows: usize, cols: usize) -> Self {
        let mut cells = Vec::new();
        let letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        for r in 0..rows {
            for c in 0..cols {
                let l = letters.chars().nth(r).unwrap_or('?');
                cells.push(Cell { row: r, col: c, label: format!("{}{}", l, c + 1), wine_id: None });
            }
        }
        Self { name: name.into(), rows, cols, cells }
    }
    pub fn resize(&mut self, rows: usize, cols: usize) {
        let old = std::mem::take(&mut self.cells);
        let mut fresh = CavePlan::new(&self.name.clone(), rows, cols);
        for cell in fresh.cells.iter_mut() {
            if let Some(o) = old.iter().find(|o| o.row == cell.row && o.col == cell.col) {
                cell.wine_id = o.wine_id;
                if !o.label.is_empty() { cell.label = o.label.clone(); }
            }
        }
        self.cells = fresh.cells;
        self.rows = rows; self.cols = cols;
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
        if let Ok(d) = serde_json::from_str::<Data>(&s) { return d; }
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
    let mut plan = CavePlan::new("Ma cave — casier principal", 4, 6);
    let wines = vec![
        Wine { id: 1, name: "Château Margaux".into(), producer: "Château Margaux".into(), vintage: 2015, region: "Margaux, Bordeaux".into(), color: "Rouge".into(), grape: "Cabernet Sauvignon, Merlot".into(), quantity: 3, price: 650.0, apogee_start: 2025, drink_until: 2035, location: "A1".into(), notes: "Grand cru classé. Carafer 1h avant dégustation.".into() },
        Wine { id: 2, name: "Bourgogne Pinot Noir".into(), producer: "Domaine inventé".into(), vintage: 2019, region: "Côte de Nuits".into(), color: "Rouge".into(), grape: "Pinot Noir".into(), quantity: 6, price: 45.0, apogee_start: 2023, drink_until: 2027, location: "B2".into(), notes: "À boire jeune, servir à 16°C.".into() },
        Wine { id: 3, name: "Sancerre Les Caillottes".into(), producer: "Domaine Vacheron (ex.)".into(), vintage: 2022, region: "Loire".into(), color: "Blanc".into(), grape: "Sauvignon Blanc".into(), quantity: 4, price: 28.0, apogee_start: 2024, drink_until: 2028, location: "C3".into(), notes: "Servir frais, idéal sur fruits de mer.".into() },
        Wine { id: 4, name: "Champagne Brut Réserve".into(), producer: "Coopérative (ex.)".into(), vintage: 2018, region: "Champagne".into(), color: "Pétillant".into(), grape: "Pinot Noir, Chardonnay".into(), quantity: 2, price: 55.0, apogee_start: 2022, drink_until: 2030, location: "D6".into(), notes: "Bulles fines. Lot dégusté le 31/12 visé.".into() },
        Wine { id: 5, name: "Spätburgunder QbA".into(), producer: "Test".into(), vintage: 2020, region: "Baden".into(), color: "Rouge".into(), grape: "Pinot Noir".into(), quantity: 1, price: 18.0, apogee_start: 2023, drink_until: 2026, location: "—".into(), notes: "Fin de fenêtre proche : à boire en priorité.".into() },
    ];
    for (idx, cell) in plan.cells.iter_mut().enumerate() {
        let wine_idx = match idx { 0 => Some(0), 7 => Some(1), 14 => Some(2), 23 => Some(3), _ => None };
        if let Some(wi) = wine_idx { cell.wine_id = Some(wines[wi].id); }
    }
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
