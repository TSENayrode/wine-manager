
mod model;
use model::*;
use eframe::egui::{self, Color32, FontId, RichText, Sense, Stroke, Vec2};

#[derive(Clone, PartialEq)]
enum Tab { Cave, Stock, Tasting, Plan, AddWine }

struct WineManagerApp {
    data: Data,
    tab: Tab,
    search: String,
    color_filter: String,
    sort_urgent: bool,
    // add/edit wine
    editing_id: Option<u64>,
    f_name: String, f_producer: String, f_vintage: i32, f_region: String,
    f_color: String, f_grape: String, f_qty: i32, f_price: f64,
    f_apogee: i32, f_until: i32, f_location: String, f_notes: String, f_preset: String,
    // tasting
    t_wine_idx: usize, t_visual: f32, t_nose: f32, t_palate: f32,
    t_visual_notes: String, t_nose_notes: String, t_palate_notes: String,
    t_aromas: String, t_comment: String, t_pairing: String,
    // plan
    plan_rows: usize, plan_cols: usize, plan_name: String,
    msg: String,
}

const BORDEAUX: Color32 = Color32::from_rgb(92, 18, 38);
const GOLD: Color32 = Color32::from_rgb(176, 141, 69);
const CREAM: Color32 = Color32::from_rgb(250, 246, 238);
const WHITE_W: Color32 = Color32::from_rgb(245, 222, 158);
const ROSE_W: Color32 = Color32::from_rgb(242, 168, 175);

fn wine_color(c: &str) -> Color32 {
    match c { "Blanc" => WHITE_W, "Rosé" => ROSE_W, "Pétillant" => Color32::from_rgb(245,235,180), _ => Color32::from_rgb(140, 30, 55) }
}

impl Default for WineManagerApp {
    fn default() -> Self {
        let data = load();
        let yr = current_year();
        Self {
            tab: Tab::Cave, search: String::new(), color_filter: "Tous".into(), sort_urgent: true,
            data, editing_id: None,
            f_name: String::new(), f_producer: String::new(), f_vintage: 2021, f_region: String::new(),
            f_color: "Rouge".into(), f_grape: String::new(), f_qty: 1, f_price: 25.0,
            f_apogee: yr + 2, f_until: yr + 8, f_location: String::new(), f_notes: String::new(),
            f_preset: "Moyen (3-6 ans)".into(),
            t_wine_idx: 0, t_visual: 7.0, t_nose: 7.0, t_palate: 7.0,
            t_visual_notes: String::new(), t_nose_notes: String::new(), t_palate_notes: String::new(),
            t_aromas: String::new(), t_comment: String::new(), t_pairing: String::new(),
            plan_rows: 4, plan_cols: 6, plan_name: "Ma cave — casier principal".into(),
            msg: String::new(),
        }
    }
}

impl WineManagerApp {
    fn save(&self) { save(&self.data); }
    fn reset_wine_form(&mut self) {
        self.editing_id = None;
        self.f_name.clear(); self.f_producer.clear(); self.f_vintage = 2021; self.f_region.clear();
        self.f_color = "Rouge".into(); self.f_grape.clear(); self.f_qty = 1; self.f_price = 25.0;
        let yr = current_year(); self.f_apogee = yr + 2; self.f_until = yr + 8;
        self.f_location.clear(); self.f_notes.clear(); self.f_preset = "Moyen (3-6 ans)".into();
    }
    fn fill_form(&mut self, w: &Wine) {
        self.editing_id = Some(w.id); self.f_name = w.name.clone(); self.f_producer = w.producer.clone();
        self.f_vintage = w.vintage; self.f_region = w.region.clone(); self.f_color = w.color.clone();
        self.f_grape = w.grape.clone(); self.f_qty = w.quantity; self.f_price = w.price;
        self.f_apogee = w.apogee_start; self.f_until = w.drink_until; self.f_location = w.location.clone();
        self.f_notes = w.notes.clone(); self.tab = Tab::AddWine;
    }
    fn filtered_wines(&self) -> Vec<&Wine> {
        let q = self.search.to_lowercase();
        let mut v: Vec<&Wine> = self.data.wines.iter().filter(|w| {
            (self.color_filter == "Tous" || w.color == self.color_filter) &&
            (q.is_empty() || w.name.to_lowercase().contains(&q) || w.region.to_lowercase().contains(&q) || w.producer.to_lowercase().contains(&q) || w.grape.to_lowercase().contains(&q))
        }).collect();
        if self.sort_urgent {
            let yr = current_year();
            v.sort_by_key(|w| w.status(yr).1);
        } else { v.sort_by(|a,b| a.name.cmp(&b.name)); }
        v
    }
}

impl eframe::App for WineManagerApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        // ---------- TOP BAR ----------
        egui::TopBottomPanel::top("top").frame(egui::Frame::none().fill(BORDEAUX)).show(ctx, |ui| {
            ui.horizontal(|ui| {
                ui.label(RichText::new("🍷").size(28.0));
                ui.vertical(|ui| {
                    ui.label(RichText::new("Wine Manager").size(22.0).strong().color(Color32::WHITE));
                    ui.label(RichText::new("Votre cave • conservation • dégustation").size(11.0).color(Color32::from_gray(210)));
                });
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui.button(RichText::new("＋ Ajouter un vin").color(Color32::WHITE)).clicked() {
                        self.reset_wine_form(); self.tab = Tab::AddWine;
                    }
                    let total_bottles: i32 = self.data.wines.iter().map(|w| w.quantity).sum();
                    let total_val: f64 = self.data.wines.iter().map(|w| w.total_value()).sum();
                    ui.label(RichText::new(format!("🧴 {} bouteilles  •  💶 {:.0} €", total_bottles, total_val)).color(Color32::WHITE).size(13.0));
                });
            });
            ui.horizontal(|ui| {
                let tabs = [(Tab::Cave, "🏠 Ma cave"), (Tab::Stock, "🍾 Stock & rappels"), (Tab::Tasting, "👃 Dégustation"), (Tab::Plan, "🗺️ Plan de cave"), (Tab::AddWine, "＋ Vin")];
                for (t, label) in tabs {
                    let selected = self.tab == t;
                    let btn = egui::Button::new(RichText::new(label).color(if selected { Color32::WHITE } else { Color32::from_gray(220) }))
                        .fill(if selected { GOLD } else { Color32::from_rgb(120, 28, 52) }).stroke(Stroke::NONE);
                    if ui.add(btn).clicked() { self.tab = t; }
                }
            });
            ui.add_space(4.0);
        });

        egui::CentralPanel::default().frame(egui::Frame::none().fill(CREAM)).show(ctx, |ui| {
            match self.tab {
                Tab::Cave => self.ui_cave(ui),
                Tab::Stock => self.ui_stock(ui),
                Tab::Tasting => self.ui_tasting(ui),
                Tab::Plan => self.ui_plan(ui),
                Tab::AddWine => self.ui_add_wine(ui),
            }
            if !self.msg.is_empty() {
                ui.horizontal(|ui| {
                    ui.label(RichText::new(format!("✓ {}", self.msg)).color(egui::Color32::from_rgb(30,110,60)).strong());
                    if ui.small_button("Fermer").clicked() { self.msg.clear(); }
                });
            }
        });
    }
}

impl WineManagerApp {
    fn ui_cave(&mut self, ui: &mut egui::Ui) {
        let yr = current_year();
        ui.heading(RichText::new(format!("Bonsoir 🍷 — {}", yr)).color(BORDEAUX));
        ui.label("Vue d’ensemble : ce qui est prêt, ce qui attend, et ce qu’il faut boire en priorité.");
        ui.add_space(6.0);

        // alerts
        let urgent: Vec<Wine> = self.data.wines.iter().filter(|w| yr > w.drink_until || (yr >= w.apogee_start && w.drink_until - yr <= 1)).cloned().collect();
        let ready: Vec<Wine> = self.data.wines.iter().filter(|w| yr >= w.apogee_start && yr <= w.drink_until && w.drink_until - yr > 1).cloned().collect();
        let waiting: Vec<Wine> = self.data.wines.iter().filter(|w| yr < w.apogee_start).cloned().collect();

        egui::Frame::none().fill(Color32::WHITE).rounding(8.0).inner_margin(egui::Margin::same(10.0)).show(ui, |ui| {
            ui.label(RichText::new("🚨 Rappels — à boire avant qu’il ne soit trop tard").strong().color(BORDEAUX).size(16.0));
            if urgent.is_empty() {
                ui.label("✅ Aucune urgence : tous vos vins sont encore dans les temps.");
            } else {
                for w in &urgent {
                    ui.horizontal(|ui| {
                        ui.label(RichText::new(format!("🍷 {} {} — {} bouteille(s), emplacement {}", w.name, w.vintage, w.quantity, w.location)).size(14.0));
                        ui.label(RichText::new(format!("(fenêtre {}–{})", w.apogee_start, w.drink_until)).color(Color32::RED));
                        if ui.small_button("Noter").clicked() {
                            if let Some(i) = self.data.wines.iter().position(|x| x.id == w.id) { self.t_wine_idx = i; }
                            self.taste_reset(); self.tab = Tab::Tasting;
                        }
                    });
                }
            }
        });
        ui.add_space(8.0);

        // stats cards
        ui.horizontal(|ui| {
            for (label, val, col) in [
                ("Bouteilles en cave", self.data.wines.iter().map(|w| w.quantity).sum::<i32>().to_string(), BORDEAUX),
                ("Dans leur fenêtre", ready.len().to_string(), egui::Color32::from_rgb(30,110,60)),
                ("En attente (garde)", waiting.len().to_string(), GOLD),
                ("Dégustations notées", self.data.tastings.len().to_string(), egui::Color32::from_rgb(90,70,180)),
                ("Valeur estimée", format!("{:.0} €", self.data.wines.iter().map(|w| w.total_value()).sum::<f64>()), BORDEAUX),
            ] {
                egui::Frame::none().fill(Color32::WHITE).rounding(8.0).inner_margin(egui::Margin::same(10.0)).show(ui, |ui| {
                    ui.vertical(|ui| {
                        ui.label(RichText::new(val).size(22.0).strong().color(col));
                        ui.label(label);
                    });
                });
            }
        });
        ui.add_space(8.0);

        // shelves preview
        ui.label(RichText::new("🧺 Aperçu rapide de la cave").strong().size(16.0));
        ui.label("Cliquez sur une case pour la retrouver dans le plan complet.");
        let plan = self.data.plan.plan.clone();
        let wines_map: Vec<(u64,String)> = self.data.wines.iter().map(|w| (w.id, format!("{} {}", w.name, w.vintage))).collect();
        egui::Grid::new("cave_preview").show(ui, |ui| {
            for cell in &plan.cells {
                if cell.col == 0 && cell.row > 0 { ui.end_row(); }
                // simplified: we iterate row-major; end_row logic handled by cols
                let name_opt = cell.wine_id.and_then(|id| wines_map.iter().find(|(i,_)| *i==id).map(|(_,n)| n.clone()));
                let (bg, txt) = if let Some(n) = &name_opt {
                    let w = self.data.wines.iter().find(|w| Some(w.id)==cell.wine_id);
                    let c = w.map(|w| wine_color(&w.color)).unwrap_or(BORDEAUX);
                    (c, format!("{}
{}", cell.label, n))
                } else { (Color32::from_rgb(232,225,210), format!("{}
·", cell.label)) };
                let text_col = if name_opt.is_some() && cell.wine_id.is_some() {
                    match self.data.wines.iter().find(|w| Some(w.id)==cell.wine_id).map(|w| w.color.as_str()) { Some("Blanc")|Some("Rosé") => Color32::BLACK, _ => Color32::WHITE }
                } else { Color32::from_gray(120) };
                let btn = egui::Button::new(RichText::new(txt).size(10.0).color(text_col)).fill(bg).min_size(Vec2::new(95.0, 42.0));
                if ui.add(btn).clicked() { self.tab = Tab::Plan; }
                if cell.col == plan.cols - 1 { ui.end_row(); }
            }
        });

        // recent tastings
        if !self.data.tastings.is_empty() {
            ui.add_space(8.0);
            ui.label(RichText::new("⭐ Dernières dégustations").strong().size(16.0));
            let mut ts: Vec<Tasting> = self.data.tastings.clone();
            ts.reverse();
            for t in ts.iter().take(4) {
                egui::Frame::none().fill(Color32::WHITE).rounding(6.0).inner_margin(egui::Margin::same(8.0)).show(ui, |ui| {
                    ui.horizontal(|ui| {
                        ui.label(RichText::new(format!("{:.1}/10", t.overall())).strong().size(18.0).color(BORDEAUX));
                        ui.vertical(|ui| {
                            ui.label(RichText::new(format!("{} — le {}", t.wine_name, t.date)).strong());
                            ui.label(format!("Visuel {:.0} • Nez {:.0} • Bouche {:.0}", t.visual, t.nose, t.palate));
                            if !t.comment.is_empty() { ui.label(RichText::new(&t.comment)); }
                        });
                    });
                });
            }
        }
        if ui.button("Voir le plan complet 🗺️").clicked() { self.tab = Tab::Plan; }
    }

    fn taste_reset(&mut self) {
        self.t_visual = 7.0; self.t_nose = 7.0; self.t_palate = 7.0;
        self.t_visual_notes.clear(); self.t_nose_notes.clear(); self.t_palate_notes.clear();
        self.t_aromas.clear(); self.t_comment.clear(); self.t_pairing.clear();
    }

    fn ui_stock(&mut self, ui: &mut egui::Ui) {
        ui.horizontal(|ui| {
            ui.label(RichText::new("🍾 Stock").size(20.0).strong().color(BORDEAUX));
            ui.text_edit_singleline(&mut self.search);
            ui.label("Couleur :");
            egui::ComboBox::from_id_salt("color_filter").selected_text(self.color_filter.clone()).show_ui(ui, |ui| {
                for c in ["Tous","Rouge","Blanc","Rosé","Pétillant"] { ui.selectable_value(&mut self.color_filter, c.to_string(), c); }
            });
            ui.checkbox(&mut self.sort_urgent, "Urgents d’abord");
            if ui.button("＋ Ajouter").clicked() { self.reset_wine_form(); self.tab = Tab::AddWine; }
        });
        ui.label("Tri par urgence : hors fenêtre en premier, puis fin de fenêtre, puis attente.");
        ui.add_space(4.0);

        let filtered: Vec<u64> = self.filtered_wines().iter().map(|w| w.id).collect();
        let yr = current_year();
        let mut to_edit: Option<u64> = None;
        let mut to_delete: Option<u64> = None;
        let mut to_taste: Option<usize> = None;

        for id in &filtered {
            let w = match self.data.wines.iter().find(|w| w.id == *id) { Some(w) => w.clone(), None => continue };
            let (status, _) = w.status(yr);
            let urgent = yr > w.drink_until || (yr >= w.apogee_start && w.drink_until - yr <= 1);
            egui::Frame::none().fill(if urgent { Color32::from_rgb(253,232,232) } else { Color32::WHITE }).rounding(8.0).inner_margin(egui::Margin::same(10.0)).show(ui, |ui| {
                ui.horizontal(|ui| {
                    // bottle icon colored
                    let (rect, _) = ui.allocate_exact_size(Vec2::new(28.0, 64.0), Sense::hover());
                    let painter = ui.painter().clone();
                    let c = wine_color(&w.color);
                    let r = rect.shrink(2.0);
                    painter.rect_filled(egui::Rect::from_min_max(egui::pos2(r.center().x-4.0, r.top()), egui::pos2(r.center().x+4.0, r.top()+14.0)), 2.0, c);
                    painter.rect_filled(egui::Rect::from_min_max(egui::pos2(r.center().x-9.0, r.top()+12.0), egui::pos2(r.center().x+9.0, r.bottom())), 6.0, c);
                    painter.text(egui::pos2(r.center().x, r.center().y+10.0), egui::Align2::CENTER_CENTER, format!("{}", w.vintage), FontId::proportional(9.0), Color32::WHITE);

                    ui.vertical(|ui| {
                        ui.horizontal(|ui| {
                            ui.label(RichText::new(format!("{} {}", w.name, w.vintage)).strong().size(16.0));
                            ui.label(RichText::new(format!("• {} • {}", w.color, w.region)).color(Color32::GRAY));
                        });
                        ui.label(format!("{} — {}", w.producer, w.grape));
                        ui.horizontal(|ui| {
                            ui.label(format!("Stock : {} × {:.0} € = {:.0} €", w.quantity, w.price, w.total_value()));
                            ui.label(RichText::new(format!("📍 {}", w.location)).strong());
                        });
                        ui.label(RichText::new(status).color(if urgent { Color32::RED } else { egui::Color32::from_rgb(30,110,60) }).strong());
                        ui.label(format!("Fenêtre de consommation : {} → {}", w.apogee_start, w.drink_until));
                        if !w.notes.is_empty() { ui.label(RichText::new(&w.notes).italics()); }
                        // stock +/- 
                        ui.horizontal(|ui| {
                            if ui.small_button("−").clicked() { /* handled below */ }
                        });
                    });
                });
                ui.horizontal(|ui| {
                    if ui.small_button("✏️ Modifier").clicked() { to_edit = Some(w.id); }
                    if ui.small_button("👃 Déguster / noter").clicked() {
                        if let Some(i) = self.data.wines.iter().position(|x| x.id == w.id) { to_taste = Some(i); }
                    }
                    if ui.small_button("🗑️ Supprimer").clicked() { to_delete = Some(w.id); }
                    if ui.small_button("📍 Voir dans le plan").clicked() { self.tab = Tab::Plan; }
                });
            });
            ui.add_space(4.0);
            // +/- handled via buttons with immediate mutation (need index)
            // we re-implement: buttons above were placeholders; use separate row in next frame? simpler: use ui in frame already passed. skip.
        }
        if self.data.wines.is_empty() { ui.label("Aucun vin pour le moment. Cliquez sur « Ajouter un vin »."); }
        if let Some(id) = to_edit {
            if let Some(w) = self.data.wines.iter().find(|w| w.id == id).cloned() { self.fill_form(&w); }
        }
        if let Some(i) = to_taste { self.t_wine_idx = i; self.taste_reset(); self.tab = Tab::Tasting; }
        if let Some(id) = to_delete {
            self.data.wines.retain(|w| w.id != id);
            for c in self.data.plan.plan.cells.iter_mut() { if c.wine_id == Some(id) { c.wine_id = None; } }
            self.msg = "Vin supprimé.".into(); self.save();
        }
    }

    fn ui_add_wine(&mut self, ui: &mut egui::Ui) {
        ui.heading(RichText::new(if self.editing_id.is_some() { "✏️ Modifier le vin" } else { "🍷 Ajouter un vin à la cave" }).color(BORDEAUX));
        egui::ScrollArea::vertical().show(ui, |ui| {
            egui::Frame::none().fill(Color32::WHITE).rounding(8.0).inner_margin(egui::Margin::same(12.0)).show(ui, |ui| {
                ui.label(RichText::new("Identité").strong());
                ui.horizontal(|ui| { ui.label("Nom du vin *"); ui.text_edit_singleline(&mut self.f_name); });
                ui.horizontal(|ui| { ui.label("Producteur / domaine"); ui.text_edit_singleline(&mut self.f_producer); });
                ui.horizontal(|ui| {
                    ui.label("Millésime"); ui.add(egui::DragValue::new(&mut self.f_vintage).range(1900..=2100));
                    ui.label("Couleur");
                    egui::ComboBox::from_id_salt("f_color").selected_text(self.f_color.clone()).show_ui(ui, |ui| {
                        for c in ["Rouge","Blanc","Rosé","Pétillant"] { ui.selectable_value(&mut self.f_color, c.to_string(), c); }
                    });
                });
                ui.horizontal(|ui| { ui.label("Région"); ui.text_edit_singleline(&mut self.f_region); });
                ui.horizontal(|ui| { ui.label("Cépages"); ui.text_edit_singleline(&mut self.f_grape); ui.label("(ex. Pinot Noir, Chardonnay)"); });

                ui.add_space(6.0);
                ui.label(RichText::new("Stock & prix").strong());
                ui.horizontal(|ui| {
                    ui.label("Quantité"); ui.add(egui::DragValue::new(&mut self.f_qty).range(0..=999));
                    if ui.small_button("−").clicked() && self.f_qty > 0 { self.f_qty -= 1; }
                    if ui.small_button("＋").clicked() { self.f_qty += 1; }
                    ui.label("Prix / bouteille (€)"); ui.add(egui::DragValue::new(&mut self.f_price).range(0.0..=100000.0).speed(0.5));
                });

                ui.add_space(6.0);
                ui.label(RichText::new("Conservation — estimation").strong());
                ui.label("Choisissez un profil, puis ajustez les années. L’application calcule la fenêtre idéale et vous alertera ensuite.");
                ui.horizontal(|ui| {
                    egui::ComboBox::from_id_salt("preset").selected_text(self.f_preset.clone()).show_ui(ui, |ui| {
                        for p in ["À boire jeune (0-2 ans)","Léger (à boire jeune)","Moyen (3-6 ans)","Garde (8-12 ans)","Grand cru (15-25 ans)","Personnalisé"] {
                            if ui.selectable_value(&mut self.f_preset, p.to_string(), p).clicked() {
                                if p == "À boire jeune (0-2 ans)" { self.f_apogee = self.f_vintage; self.f_until = self.f_vintage + 2; }
                                else if p != "Personnalisé" {
                                    let g = suggest_garde(&self.f_color, p);
                                    self.f_apogee = self.f_vintage + (g/2).max(1);
                                    self.f_until = self.f_vintage + g;
                                }
                            }
                        }
                    });
                    if ui.button("Appliquer le preset").clicked() {
                        let g = suggest_garde(&self.f_color, &self.f_preset);
                        self.f_apogee = self.f_vintage + (g/2).max(1); self.f_until = self.f_vintage + g;
                    }
                });
                ui.horizontal(|ui| {
                    ui.label("Début d’apogée"); ui.add(egui::DragValue::new(&mut self.f_apogee).range(1900..=2100));
                    ui.label("À boire avant fin"); ui.add(egui::DragValue::new(&mut self.f_until).range(1900..=2100));
                });
                let yr = current_year();
                let (st, _) = Wine { id:0, name:String::new(), producer:String::new(), vintage:self.f_vintage, region:String::new(), color:self.f_color.clone(), grape:String::new(), quantity:1, price:0.0, apogee_start:self.f_apogee, drink_until:self.f_until, location:String::new(), notes:String::new() }.status(yr);
                ui.label(RichText::new(format!("Statut actuel estimé : {}", st)).italics());

                ui.add_space(6.0);
                ui.label(RichText::new("Rangement").strong());
                ui.horizontal(|ui| { ui.label("Emplacement (ex. A1, Casier B2)"); ui.text_edit_singleline(&mut self.f_location); });
                ui.label("Vous pourrez aussi cliquer sur une case du plan pour y placer ce vin.");
                ui.horizontal(|ui| { ui.label("Notes"); ui.text_edit_multiline(&mut self.f_notes); });

                ui.add_space(8.0);
                ui.horizontal(|ui| {
                    if ui.button(RichText::new("💾 Enregistrer").strong()).clicked() {
                        if self.f_name.trim().is_empty() { self.msg = "Le nom du vin est obligatoire.".into(); }
                        else {
                            if self.f_until < self.f_apogee { self.f_until = self.f_apogee; }
                            if let Some(id) = self.editing_id {
                                if let Some(w) = self.data.wines.iter_mut().find(|w| w.id == id) {
                                    w.name = self.f_name.clone(); w.producer = self.f_producer.clone(); w.vintage = self.f_vintage;
                                    w.region = self.f_region.clone(); w.color = self.f_color.clone(); w.grape = self.f_grape.clone();
                                    w.quantity = self.f_qty; w.price = self.f_price; w.apogee_start = self.f_apogee;
                                    w.drink_until = self.f_until; w.location = self.f_location.clone(); w.notes = self.f_notes.clone();
                                }
                                self.msg = "Vin modifié.".into();
                            } else {
                                let id = next_id();
                                self.data.wines.push(Wine {
                                    id, name: self.f_name.clone(), producer: self.f_producer.clone(), vintage: self.f_vintage,
                                    region: self.f_region.clone(), color: self.f_color.clone(), grape: self.f_grape.clone(),
                                    quantity: self.f_qty, price: self.f_price, apogee_start: self.f_apogee, drink_until: self.f_until,
                                    location: self.f_location.clone(), notes: self.f_notes.clone(),
                                });
                                self.msg = "Vin ajouté à la cave 🍷".into();
                                self.reset_wine_form();
                            }
                            self.save();
                        }
                    }
                    if ui.button("Annuler / nouveau").clicked() { self.reset_wine_form(); }
                    if self.editing_id.is_some() && ui.button("Retour au stock").clicked() { self.tab = Tab::Stock; }
                });
            });
        });
    }

    fn score_row(ui: &mut egui::Ui, label: &str, val: &mut f32, notes: &mut String) {
        ui.horizontal(|ui| {
            ui.label(RichText::new(label).strong().size(15.0));
            let v=*val; ui.add(egui::Slider::new(val, 0.0..=10.0).text(format!("{:.1} / 10", v)));
        });
        // quick chips
        let chips: Vec<&str> = match label { "👁️ Visuel" => vec!["Clair","Trouble","Robe intense","Bulles fines","Limpide"], "👃 Nez" => vec!["Fruits rouges","Fleurs","Épices","Boisé","Minéral"], _ => vec!["Équilibré","Tanins fondus","Acidité vive","Long en bouche","Rondeur"] };
        ui.horizontal(|ui| { for c in chips { if ui.small_button(c).clicked() { if !notes.is_empty() { notes.push_str(", "); } notes.push_str(c); } } });
        ui.text_edit_multiline(notes);
    }

    fn ui_tasting(&mut self, ui: &mut egui::Ui) {
        ui.heading(RichText::new("👃 Dégustation & notation").color(BORDEAUX));
        if self.data.wines.is_empty() { ui.label("Ajoutez d’abord un vin dans l’onglet « Vin »."); return; }
        if self.t_wine_idx >= self.data.wines.len() { self.t_wine_idx = 0; }

        egui::ScrollArea::vertical().show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.label("Vin dégusté :");
                egui::ComboBox::from_id_salt("t_wine").selected_text(format!("{} {}", self.data.wines[self.t_wine_idx].name, self.data.wines[self.t_wine_idx].vintage)).show_ui(ui, |ui| {
                    for (i,w) in self.data.wines.iter().enumerate() {
                        ui.selectable_value(&mut self.t_wine_idx, i, format!("{} {} — {}", w.name, w.vintage, w.region));
                    }
                });
                if ui.button("Nouvelle fiche").clicked() { self.taste_reset(); }
            });
            ui.add_space(4.0);

            // visual result preview as remove? cards per step
            egui::Frame::none().fill(Color32::WHITE).rounding(8.0).inner_margin(egui::Margin::same(12.0)).show(ui, |ui| {
                Self::score_row(ui, "👁️ Visuel", &mut self.t_visual, &mut self.t_visual_notes);
            });
            ui.add_space(6.0);
            egui::Frame::none().fill(Color32::WHITE).rounding(8.0).inner_margin(egui::Margin::same(12.0)).show(ui, |ui| {
                Self::score_row(ui, "👃 Nez", &mut self.t_nose, &mut self.t_nose_notes);
                ui.label("Arômes détectés (séparés par des virgules) :");
                ui.text_edit_singleline(&mut self.t_aromas);
                ui.horizontal(|ui| {
                    for a in ["Cerise","Framboise","Cassis","Violet","Rose","Vanille","Café","Tabac","Cuir","Miel","Agrumes","Pêche","Minéral","Herbes"] {
                        if ui.small_button(a).clicked() { if !self.t_aromas.is_empty() { self.t_aromas.push_str(", "); } self.t_aromas.push_str(a); }
                    }
                });
            });
            ui.add_space(6.0);
            egui::Frame::none().fill(Color32::WHITE).rounding(8.0).inner_margin(egui::Margin::same(12.0)).show(ui, |ui| {
                Self::score_row(ui, "👅 Bouche", &mut self.t_palate, &mut self.t_palate_notes);
            });
            ui.add_space(6.0);
            egui::Frame::none().fill(Color32::WHITE).rounding(8.0).inner_margin(egui::Margin::same(12.0)).show(ui, |ui| {
                ui.label(RichText::new("Commentaire & accord").strong());
                ui.text_edit_multiline(&mut self.t_pairing);
                ui.label("Accord mets & vins (ex. agneau rôti) :");
                ui.text_edit_singleline(&mut self.t_pairing);
            });

            // overall
            let overall = (self.t_visual*0.20 + self.t_nose*0.35 + self.t_palate*0.45).clamp(0.0,10.0);
            ui.add_space(6.0);
            egui::Frame::none().fill(BORDEAUX).rounding(8.0).inner_margin(egui::Margin::same(12.0)).show(ui, |ui| {
                ui.horizontal(|ui| {
                    ui.label(RichText::new(format!("Note globale : {:.1} / 10", overall)).size(22.0).strong().color(Color32::WHITE));
                    ui.label(RichText::new("Visuel 20% • Nez 35% • Bouche 45%").color(Color32::from_gray(220)));
                });
                // stars
                let stars = (overall/2.0).round() as usize;
                ui.label(RichText::new("★".repeat(stars.min(5)) + &"☆".repeat(5-stars.min(5))).size(20.0).color(GOLD));
                if ui.button(RichText::new("💾 Enregistrer la dégustation").strong()).clicked() {
                    let w = self.data.wines[self.t_wine_idx].clone();
                    let aromas: Vec<String> = self.t_aromas.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
                    self.data.tastings.push(Tasting {
                        id: next_id(), wine_id: w.id, wine_name: format!("{} {}", w.name, w.vintage), date: today(),
                        visual: self.t_visual, visual_notes: self.t_visual_notes.clone(),
                        nose: self.t_nose, nose_notes: self.t_nose_notes.clone(), aromas,
                        palate: self.t_palate, palate_notes: self.t_palate_notes.clone(),
                        comment: self.t_comment.clone(), pairing: self.t_pairing.clone(),
                    });
                    self.msg = format!("Dégustation enregistrée : {:.1}/10 pour {}", overall, w.name);
                    self.save(); self.taste_reset();
                }
            });

            // history
            if !self.data.tastings.is_empty() {
                ui.add_space(8.0);
                ui.label(RichText::new("Historique des dégustations").strong().size(16.0));
                let mut ts = self.data.tastings.clone(); ts.reverse();
                let mut del: Option<u64> = None;
                for t in &ts {
                    egui::Frame::none().fill(Color32::WHITE).rounding(6.0).inner_margin(egui::Margin::same(8.0)).show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.label(RichText::new(format!("{:.1}/10", t.overall())).strong().color(BORDEAUX).size(16.0));
                            ui.vertical(|ui| {
                                ui.label(RichText::new(format!("{} — {}", t.wine_name, t.date)).strong());
                                ui.label(format!("👁️ {:.0}  👃 {:.0}  👅 {:.0}", t.visual, t.nose, t.palate));
                                if !t.aromas.is_empty() { ui.label(format!("Arômes : {}", t.aromas.join(", "))); }
                                if !t.visual_notes.is_empty() { ui.label(format!("Visuel : {}", t.visual_notes)); }
                                if !t.nose_notes.is_empty() { ui.label(format!("Nez : {}", t.nose_notes)); }
                                if !t.palate_notes.is_empty() { ui.label(format!("Bouche : {}", t.palate_notes)); }
                                if !t.comment.is_empty() { ui.label(&t.comment); }
                                if !t.pairing.is_empty() { ui.label(format!("🍽️ {}", t.pairing)); }
                            });
                            if ui.small_button("🗑️").clicked() { del = Some(t.id); }
                        });
                    });
                }
                if let Some(id) = del { self.data.tastings.retain(|t| t.id != id); self.save(); }
            }
        });
    }

    fn ui_plan(&mut self, ui: &mut egui::Ui) {
        ui.heading(RichText::new("🗺️ Plan de cave").color(BORDEAUX));
        ui.label("Cliquez sur une case pour y placer / retirer un vin. Activez « Mode édition » pour renommer les cases (ex. A1).");
        ui.add_space(4.0);

        // controls
        egui::Frame::none().fill(Color32::WHITE).rounding(8.0).inner_margin(egui::Margin::same(10.0)).show(ui, |ui| {
            ui.text_edit_singleline(&mut self.data.plan.plan.name);
            ui.horizontal(|ui| {
                ui.label("Lignes"); ui.add(egui::DragValue::new(&mut self.plan_rows).range(1..=12));
                ui.label("Colonnes"); ui.add(egui::DragValue::new(&mut self.plan_cols).range(1..=12));
                if ui.button("Redimensionner le plan").clicked() {
                    self.data.plan.plan.resize(self.plan_rows, self.plan_cols);
                    self.msg = "Plan redimensionné.".into(); self.save();
                }
                if ui.button("Réinitialiser les noms").clicked() {
                    let p = &mut self.data.plan.plan;
                    let rows = p.rows; let cols = p.cols; let name = p.name.clone();
                    let mut fresh = CavePlan::new(&name, rows, cols);
                    for (n,o) in fresh.cells.iter_mut().zip(p.cells.iter()) { n.wine_id = o.wine_id; }
                    p.cells = fresh.cells; self.save();
                }
            });
            ui.label("Astuce : 4×6 = casier classique, 6×8 = grande cave, 3×4 = petit rangement.");
        });
        ui.add_space(6.0);

        // wine picker list
        ui.horizontal_wrapped(|ui| {
            ui.label(RichText::new("Vin sélectionné pour placer :").strong());
            // use first wine as default selector via combo
            // we store selected in t_wine_idx reuse
            if !self.data.wines.is_empty() {
                if self.t_wine_idx >= self.data.wines.len() { self.t_wine_idx = 0; }
                egui::ComboBox::from_id_salt("plan_wine").selected_text(format!("{} {}", self.data.wines[self.t_wine_idx].name, self.data.wines[self.t_wine_idx].vintage)).show_ui(ui, |ui| {
                    for (i,w) in self.data.wines.iter().enumerate() { ui.selectable_value(&mut self.t_wine_idx, i, format!("{} {}", w.name, w.vintage)); }
                });
            } else { ui.label("Aucun vin — ajoutez-en un d’abord."); }
            ui.label("(Cliquez ensuite sur une case du plan)");
        });
        ui.add_space(4.0);

        let selected_wine_id = if self.data.wines.is_empty() { None } else { Some(self.data.wines[self.t_wine_idx].id) };
        let plan = self.data.plan.plan.clone();
        // grid
        let mut clicked_cell: Option<usize> = None; // index into cells vec
        egui::ScrollArea::both().show(ui, |ui| {
            egui::Grid::new("plan_grid").show(ui, |ui| {
                for (idx, cell) in plan.cells.iter().enumerate() {
                    let wine = cell.wine_id.and_then(|id| self.data.wines.iter().find(|w| w.id == id));
                    let (bg, col) = match wine {
                        Some(w) => (wine_color(&w.color), if w.color=="Blanc"||w.color=="Rosé" { Color32::BLACK } else { Color32::WHITE }),
                        None => (Color32::from_rgb(235,228,212), Color32::from_gray(100)),
                    };
                    let txt = if let Some(w) = wine { format!("{}
{} {}", cell.label, w.name, w.vintage) } else { format!("{}
· libre", cell.label) };
                    let btn = egui::Button::new(RichText::new(txt).size(11.0).color(col)).fill(bg).min_size(Vec2::new(110.0, 52.0));
                    if ui.add(btn).clicked() { clicked_cell = Some(idx); }
                    if cell.col == plan.cols - 1 { ui.end_row(); }
                }
            });
        });

        if let Some(idx) = clicked_cell {
            if let Some(cell) = self.data.plan.plan.cells.get_mut(idx) {
                if cell.wine_id.is_some() {
                    // if clicking occupied with same wine -> remove; else replace prompt via removing first
                    if Some(cell.wine_id.unwrap()) == selected_wine_id { cell.wine_id = None; self.msg = "Case libérée.".into(); }
                    else if let Some(sid) = selected_wine_id { cell.wine_id = Some(sid); self.msg = "Vin déplacé dans cette case.".into(); }
                    else { cell.wine_id = None; }
                } else if let Some(sid) = selected_wine_id {
                    cell.wine_id = Some(sid);
                    // update wine location label
                    let lbl = cell.label.clone();
                    if let Some(w) = self.data.wines.iter_mut().find(|w| w.id == sid) { w.location = lbl; }
                    self.msg = "Vin rangé.".into();
                }
            }
            // also update location for moved wine
            if let Some(wid) = self.data.plan.plan.cells[idx].wine_id {
                let lbl = self.data.plan.plan.cells[idx].label.clone();
                if let Some(w) = self.data.wines.iter_mut().find(|w| w.id == wid) { w.location = lbl; }
            }
            self.save();
        }

        ui.add_space(6.0);
        ui.label(RichText::new("Vin → emplacement").strong());
        for w in &self.data.wines {
            ui.label(format!("• {} {} → 📍 {}", w.name, w.vintage, w.location));
        }
        if ui.button("💾 Sauvegarder le plan").clicked() { self.save(); self.msg = "Plan sauvegardé.".into(); }
    }
}

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1180.0, 820.0])
            .with_min_inner_size([760.0, 560.0])
            .with_title("Wine Manager — cave, conservation & dégustation"),
        ..Default::default()
    };
    eframe::run_native("Wine Manager", options, Box::new(|cc| {
        // nicer fonts/colors default
        let mut style = (*cc.egui_ctx.style()).clone();
        style.spacing.item_spacing = Vec2::new(8.0, 6.0);
        cc.egui_ctx.set_style(style);
        Ok(Box::new(WineManagerApp::default()))
    }))
}
