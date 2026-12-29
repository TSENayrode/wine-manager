
mod model;
mod ui;
use ui::*;
use model::*;
use eframe::egui::{self, Color32, RichText, Vec2};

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
        // ---------- SIDEBAR ----------
        egui::SidePanel::left("sidebar")
            .resizable(false)
            .default_width(215.0)
            .frame(egui::Frame::none().fill(BORDEAUX).inner_margin(egui::Margin::same(14.0)))
            .show(ctx, |ui| {
                ui.vertical(|ui| {
                    ui.label(RichText::new("🍷").size(34.0));
                    ui.label(RichText::new("Wine Manager").size(22.0).strong().color(Color32::WHITE));
                    ui.label(RichText::new("Votre cave, en toute simplicité").size(11.5).color(Color32::from_gray(205)));
                    ui.add_space(10.0);

                    let total_bottles: i32 = self.data.wines.iter().map(|w| w.quantity).sum();
                    let total_val: f64 = self.data.wines.iter().map(|w| w.total_value()).sum();
                    egui::Frame::none().fill(BORDEAUX_LIGHT).rounding(10.0).inner_margin(egui::Margin::same(10.0)).show(ui, |ui| {
                        ui.vertical(|ui| {
                            ui.label(RichText::new(format!("🧴 {} bouteilles", total_bottles)).color(Color32::WHITE).size(15.0).strong());
                            ui.label(RichText::new(format!("💶 {:.0} € de cave", total_val)).color(Color32::from_rgb(240,220,170)).size(13.0));
                        });
                    });
                    ui.add_space(12.0);

                    let yr = current_year();
                    let urgent_count = self.data.wines.iter().filter(|w| yr > w.drink_until || (yr >= w.apogee_start && w.drink_until - yr <= 1)).count();
                    let stock_label = format!("Stock{}", if urgent_count > 0 { format!("  ⚠ {}", urgent_count) } else { String::new() });
                    let nav: Vec<(Tab, &str, &str)> = vec![
                        (Tab::Cave, "🏠", "Ma cave"),
                        (Tab::Stock, "🍾", &stock_label),
                        (Tab::Tasting, "👃", "Déguster"),
                        (Tab::Plan, "🗺️", "Plan de cave"),
                        (Tab::AddWine, "＋", "Ajouter un vin"),
                    ];
                    for (t, icon, label) in nav {
                        let selected = self.tab == t;
                        let bg = if selected { GOLD } else { BORDEAUX_LIGHT };
                        let btn = egui::Button::new(RichText::new(format!("{}  {}", icon, label)).size(16.0).strong().color(Color32::WHITE))
                            .fill(bg).rounding(11.0).min_size(Vec2::new(180.0, 46.0));
                        if ui.add(btn).clicked() {
                            if t == Tab::AddWine && self.editing_id.is_none() { self.reset_wine_form(); }
                            self.tab = t;
                        }
                        ui.add_space(4.0);
                    }

                    ui.add_space(10.0);
                    ui.separator();
                    ui.label(RichText::new("💡 Astuces").size(13.0).strong().color(Color32::from_rgb(240,220,170)));
                    ui.label(RichText::new("• Le badge ⚠ = vins à boire vite\n• Tout est sauvegardé automatiquement").size(11.5).color(Color32::from_gray(210)));
                    ui.with_layout(egui::Layout::bottom_up(egui::Align::Center), |ui| {
                        ui.label(RichText::new("Wine Manager v0.1.0").size(11.0).color(Color32::from_gray(170)));
                    });
                });
            });

        // ---------- HEADER (page title) ----------
        egui::TopBottomPanel::top("header").frame(egui::Frame::none().fill(Color32::WHITE).inner_margin(egui::Margin::symmetric(16.0, 10.0))).show(ctx, |ui| {
            ui.horizontal(|ui| {
                let (title, sub) = match self.tab {
                    Tab::Cave => ("Ma cave", "Vue d'ensemble, alertes et dernières dégustations"),
                    Tab::Stock => ("Stock & rappels", "Ce que vous avez, ce qui attend, ce qu'il faut boire vite"),
                    Tab::Tasting => ("Dégustation", "Notez visuel, nez et bouche — arômes et accord mets"),
                    Tab::Plan => ("Plan de cave", "Retrouvez chaque vin dans votre casier"),
                    Tab::AddWine => (if self.editing_id.is_some() { "Modifier un vin" } else { "Ajouter un vin" }, "Fiche complète + estimation de garde"),
                };
                ui.vertical(|ui| {
                    ui.label(RichText::new(title).size(24.0).strong().color(BORDEAUX));
                    ui.label(RichText::new(sub).size(13.0).color(Color32::from_gray(110)));
                });
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui.add(gold_btn("＋ Ajouter un vin")).clicked() { self.reset_wine_form(); self.tab = Tab::AddWine; }
                });
            });
        });

        egui::CentralPanel::default().frame(egui::Frame::none().fill(CREAM).inner_margin(egui::Margin::same(16.0))).show(ctx, |ui| {
            match self.tab {
                Tab::Cave => self.ui_cave(ui),
                Tab::Stock => self.ui_stock(ui),
                Tab::Tasting => self.ui_tasting(ui),
                Tab::Plan => self.ui_plan(ui),
                Tab::AddWine => self.ui_add_wine(ui),
            }
            if !self.msg.is_empty() {
                let msg = self.msg.clone();
                egui::Frame::none().fill(Color32::from_rgb(232, 245, 233)).rounding(10.0).inner_margin(egui::Margin::same(10.0)).stroke(egui::Stroke::new(1.0, Color32::from_rgb(140, 200, 150))).show(ui, |ui| {
                    ui.horizontal(|ui| {
                        ui.label(RichText::new(format!("✓ {}", msg)).color(egui::Color32::from_rgb(30,110,60)).strong().size(15.0));
                        if ui.small_button("Fermer").clicked() { self.msg.clear(); }
                    });
                });
            }
        });
    }
}

impl WineManagerApp {
    fn ui_cave(&mut self, ui: &mut egui::Ui) {
        let yr = current_year();
        egui::ScrollArea::vertical().show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.label(RichText::new("Bonsoir 🍷").size(20.0).color(BORDEAUX));
                ui.label(RichText::new(format!("— {}", yr)).size(20.0).color(Color32::from_gray(120)));
            });
            crate::ui::hint(ui, "Ce qui est prêt à boire, ce qui attend sagement, et ce qu’il faut ouvrir en priorité.");
            ui.add_space(8.0);

            let urgent: Vec<Wine> = self.data.wines.iter().filter(|w| yr > w.drink_until || (yr >= w.apogee_start && w.drink_until - yr <= 1)).cloned().collect();
            let ready_cnt = self.data.wines.iter().filter(|w| yr >= w.apogee_start && yr <= w.drink_until && w.drink_until - yr > 1).count();
            let waiting_cnt = self.data.wines.iter().filter(|w| yr < w.apogee_start).count();

            // Alertes en premier (si urgency)
            if !urgent.is_empty() {
                crate::ui::alert_card().show(ui, |ui| {
                    ui.label(RichText::new("🚨 À boire en priorité").strong().size(17.0).color(Color32::from_rgb(170,30,30)));
                    crate::ui::hint(ui, "Ces vins sortent de leur fenêtre idéale — ouvrez-les avant qu’ils ne soient trop tard.");
                    ui.add_space(4.0);
                    for w in &urgent {
                        ui.horizontal(|ui| {
                            crate::ui::bottle(ui, &w.color, w.vintage, 54.0);
                            ui.vertical(|ui| {
                                ui.label(RichText::new(format!("{} {}", w.name, w.vintage)).strong().size(15.0));
                                ui.label(RichText::new(format!("📍 {} • {} bouteille(s) • fenêtre {} → {}", w.location, w.quantity, w.apogee_start, w.drink_until)).size(12.5).color(Color32::from_gray(90)));
                            });
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui.add(crate::ui::primary_btn("👃 Noter")).clicked() {
                                    if let Some(i) = self.data.wines.iter().position(|x| x.id == w.id) { self.t_wine_idx = i; }
                                    self.taste_reset(); self.tab = Tab::Tasting;
                                }
                            });
                        });
                        ui.separator();
                    }
                });
                ui.add_space(8.0);
            } else {
                crate::ui::card().show(ui, |ui| {
                    ui.horizontal(|ui| {
                        ui.label(RichText::new("✅ Aucune urgence").strong().size(16.0).color(egui::Color32::from_rgb(30,110,60)));
                        ui.label(RichText::new("Tous vos vins sont encore dans les temps.").size(13.0));
                    });
                });
                ui.add_space(8.0);
            }

            // Stats en grandes cartes
            let total_bottles: i32 = self.data.wines.iter().map(|w| w.quantity).sum();
            let total_val: f64 = self.data.wines.iter().map(|w| w.total_value()).sum();
            ui.horizontal(|ui| {
                for (icon, val, label, col) in [
                    ("🧴", total_bottles.to_string(), "bouteilles en cave", BORDEAUX),
                    ("✅", ready_cnt.to_string(), "prêts à boire", egui::Color32::from_rgb(30,110,60)),
                    ("⏳", waiting_cnt.to_string(), "en garde (à attendre)", GOLD),
                    ("⭐", self.data.tastings.len().to_string(), "dégustations notées", egui::Color32::from_rgb(90,70,180)),
                    ("💶", format!("{:.0} €", total_val), "valeur estimée", BORDEAUX),
                ] {
                    crate::ui::card().show(ui, |ui| {
                        ui.vertical(|ui| {
                            ui.label(RichText::new(icon).size(18.0));
                            ui.label(RichText::new(val).size(24.0).strong().color(col));
                            ui.label(RichText::new(label).size(12.0).color(Color32::from_gray(110)));
                        });
                    });
                }
            });
            ui.add_space(10.0);

            // Aperçu cave
            crate::ui::section_title(ui, "🧺 Votre cave en un coup d’œil");
            crate::ui::hint(ui, "Cliquez sur une case pour ouvrir le plan complet et retrouver le vin.");
            ui.add_space(4.0);
            let plan = self.data.plan.plan.clone();
            let wines_map: Vec<(u64,String)> = self.data.wines.iter().map(|w| (w.id, format!("{} {}", w.name, w.vintage))).collect();
            egui::Grid::new("cave_preview").spacing(Vec2::new(6.0,6.0)).show(ui, |ui| {
                for cell in &plan.cells {
                    let name_opt = cell.wine_id.and_then(|id| wines_map.iter().find(|(i,_)| *i==id).map(|(_,n)| n.clone()));
                    let wcol = self.data.wines.iter().find(|w| Some(w.id)==cell.wine_id).map(|w| w.color.clone());
                    let (bg, txt_col) = match &wcol {
                        Some(cn) => (wine_color(cn), text_on(wine_color(cn), cn)),
                        None => (Color32::from_rgb(238,231,214), Color32::from_gray(130)),
                    };
                    let txt = if let Some(n) = &name_opt { format!("{}\n{}", cell.label, n) } else { format!("{}\n· libre", cell.label) };
                    let btn = egui::Button::new(RichText::new(txt).size(11.0).strong().color(txt_col)).fill(bg).rounding(10.0).min_size(Vec2::new(108.0, 48.0));
                    if ui.add(btn).clicked() { self.tab = Tab::Plan; }
                    if cell.col == plan.cols - 1 { ui.end_row(); }
                }
            });
            ui.add_space(6.0);
            if ui.add(crate::ui::secondary_btn("🗺️ Ouvrir le plan complet")).clicked() { self.tab = Tab::Plan; }
            ui.add_space(10.0);

            // Dernières dégustations
            if !self.data.tastings.is_empty() {
                crate::ui::section_title(ui, "⭐ Dernières dégustations");
                let mut ts: Vec<Tasting> = self.data.tastings.clone();
                ts.reverse();
                for t in ts.iter().take(4) {
                    crate::ui::card().show(ui, |ui| {
                        ui.horizontal(|ui| {
                            egui::Frame::none().fill(BORDEAUX).rounding(10.0).inner_margin(egui::Margin::same(8.0)).show(ui, |ui| {
                                ui.vertical_centered(|ui| {
                                    ui.label(RichText::new(format!("{:.1}", t.overall())).size(20.0).strong().color(Color32::WHITE));
                                    ui.label(RichText::new("/10").size(11.0).color(Color32::from_gray(220)));
                                });
                            });
                            ui.vertical(|ui| {
                                ui.label(RichText::new(format!("{} — le {}", t.wine_name, t.date)).strong().size(15.0));
                                ui.label(RichText::new(format!("👁️ Visuel {:.0}  •  👃 Nez {:.0}  •  👅 Bouche {:.0}", t.visual, t.nose, t.palate)).size(13.0));
                                if !t.comment.is_empty() { ui.label(RichText::new(&t.comment).italics().size(12.5)); }
                            });
                        });
                    });
                    ui.add_space(4.0);
                }
            } else {
                crate::ui::card().show(ui, |ui| {
                    ui.horizontal(|ui| {
                        ui.label(RichText::new("👃").size(24.0));
                        ui.vertical(|ui| {
                            ui.label(RichText::new("Aucune dégustation pour le moment").strong());
                            crate::ui::hint(ui, "Ouvrez une bouteille, puis notez visuel, nez et bouche dans l’onglet Déguster.");
                        });
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if ui.add(crate::ui::primary_btn("👃 Déguster")).clicked() { self.tab = Tab::Tasting; }
                        });
                    });
                });
            }
        });
    }

    fn taste_reset(&mut self) {
        self.t_visual = 7.0; self.t_nose = 7.0; self.t_palate = 7.0;
        self.t_visual_notes.clear(); self.t_nose_notes.clear(); self.t_palate_notes.clear();
        self.t_aromas.clear(); self.t_comment.clear(); self.t_pairing.clear();
    }

    fn ui_stock(&mut self, ui: &mut egui::Ui) {
        // Barre de recherche claire
        crate::ui::card().show(ui, |ui| {
            ui.horizontal_wrapped(|ui| {
                ui.label(RichText::new("🔎").size(18.0));
                ui.add(egui::TextEdit::singleline(&mut self.search).hint_text("Rechercher un vin, une région, un cépage…").desired_width(260.0));
                ui.label(RichText::new("Couleur :").strong());
                egui::ComboBox::from_id_salt("color_filter").selected_text(self.color_filter.clone()).show_ui(ui, |ui| {
                    for c in ["Tous","Rouge","Blanc","Rosé","Pétillant"] { ui.selectable_value(&mut self.color_filter, c.to_string(), c); }
                });
                ui.checkbox(&mut self.sort_urgent, "Urgents d’abord");
                ui.label(RichText::new(format!("{} vin(s)", self.filtered_wines().len())).color(Color32::GRAY));
            });
            crate::ui::hint(ui, "Tri par urgence : hors fenêtre en premier, puis fin de fenêtre proche, puis garde.");
        });
        ui.add_space(8.0);

        let filtered: Vec<u64> = self.filtered_wines().iter().map(|w| w.id).collect();
        let yr = current_year();
        let mut to_edit: Option<u64> = None;
        let mut to_delete: Option<u64> = None;
        let mut to_taste: Option<usize> = None;
        let mut delta: Option<(u64, i32)> = None;
        let mut drink_one: Option<u64> = None;

        egui::ScrollArea::vertical().show(ui, |ui| {
            for id in &filtered {
                let w = match self.data.wines.iter().find(|w| w.id == *id) { Some(w) => w.clone(), None => continue };
                let (status, _) = w.status(yr);
                let urgent = yr > w.drink_until || (yr >= w.apogee_start && w.drink_until - yr <= 1);
                let frame = if urgent { crate::ui::alert_card() } else { crate::ui::card() };
                frame.show(ui, |ui| {
                    ui.horizontal(|ui| {
                        crate::ui::bottle(ui, &w.color, w.vintage, 76.0);
                        ui.add_space(6.0);
                        ui.vertical(|ui| {
                            ui.horizontal(|ui| {
                                ui.label(RichText::new(format!("{} {}", w.name, w.vintage)).strong().size(18.0).color(BORDEAUX));
                                crate::ui::badge(ui, &w.color, wine_color(&w.color), text_on(wine_color(&w.color), &w.color));
                                if urgent { crate::ui::badge(ui, "⚠ À boire vite", Color32::from_rgb(200, 40, 40), Color32::WHITE); }
                            });
                            ui.label(RichText::new(format!("{} • {} • {}", w.producer, w.region, w.grape)).size(13.5).color(Color32::from_gray(90)));
                            ui.label(RichText::new(status).strong().size(14.0).color(if urgent { Color32::from_rgb(190,30,30) } else { egui::Color32::from_rgb(30,110,60) }));
                            ui.label(RichText::new(format!("Fenêtre idéale : {} → {}  •  📍 {}", w.apogee_start, w.drink_until, w.location)).size(13.0));
                            if !w.notes.is_empty() { ui.label(RichText::new(&w.notes).italics().size(12.5).color(Color32::from_gray(110))); }

                            ui.add_space(4.0);
                            ui.horizontal(|ui| {
                                ui.label(RichText::new("Stock :").strong().size(14.0));
                                if ui.add(egui::Button::new(RichText::new("−").size(18.0).strong()).min_size(Vec2::new(36.0,36.0)).rounding(8.0)).clicked() { delta = Some((w.id, -1)); }
                                ui.label(RichText::new(format!("{} bouteille(s)", w.quantity)).size(16.0).strong());
                                if ui.add(egui::Button::new(RichText::new("＋").size(18.0).strong()).min_size(Vec2::new(36.0,36.0)).rounding(8.0).fill(BORDEAUX)).clicked() { delta = Some((w.id, 1)); }
                                ui.label(RichText::new(format!("• {:.0} € × {} = {:.0} €", w.price, w.quantity, w.total_value())).size(13.5).color(Color32::from_gray(90)));
                                if ui.add(crate::ui::secondary_btn("🍷 J’ai bu une bouteille")).clicked() { drink_one = Some(w.id); }
                            });

                            ui.add_space(4.0);
                            ui.horizontal(|ui| {
                                if ui.add(crate::ui::primary_btn("👃 Déguster / noter")).clicked() {
                                    if let Some(i) = self.data.wines.iter().position(|x| x.id == w.id) { to_taste = Some(i); }
                                }
                                if ui.add(crate::ui::secondary_btn("✏️ Modifier")).clicked() { to_edit = Some(w.id); }
                                if ui.add(crate::ui::secondary_btn("🗺️ Dans le plan")).clicked() { self.tab = Tab::Plan; }
                                if ui.add(egui::Button::new(RichText::new("🗑️ Supprimer").size(14.0).color(Color32::from_rgb(170,40,40))).fill(Color32::from_rgb(253,238,238)).rounding(10.0).min_size(Vec2::new(0.0,40.0)).stroke(egui::Stroke::new(1.0, Color32::from_rgb(230,170,170)))).clicked() { to_delete = Some(w.id); }
                            });
                        });
                    });
                });
                ui.add_space(6.0);
            }
            if self.data.wines.is_empty() {
                crate::ui::card().show(ui, |ui| {
                    ui.vertical_centered(|ui| {
                        ui.label(RichText::new("🍷").size(36.0));
                        ui.label(RichText::new("Votre cave est vide pour le moment.").strong().size(16.0));
                        crate::ui::hint(ui, "Ajoutez votre premier vin pour commencer à suivre sa garde et vos dégustations.");
                        if ui.add(crate::ui::primary_btn("＋ Ajouter un vin")).clicked() { self.reset_wine_form(); self.tab = Tab::AddWine; }
                    });
                });
            }
        });

        if let Some(id) = to_edit { if let Some(w) = self.data.wines.iter().find(|w| w.id == id).cloned() { self.fill_form(&w); } }
        if let Some(i) = to_taste { self.t_wine_idx = i; self.taste_reset(); self.tab = Tab::Tasting; }
        if let Some(id) = to_delete {
            self.data.wines.retain(|w| w.id != id);
            for c in self.data.plan.plan.cells.iter_mut() { if c.wine_id == Some(id) { c.wine_id = None; } }
            self.msg = "Vin supprimé.".into(); self.save();
        }
        if let Some((id, d)) = delta {
            if let Some(w) = self.data.wines.iter_mut().find(|w| w.id == id) {
                w.quantity = (w.quantity + d).max(0);
            }
            self.save();
        }
        if let Some(id) = drink_one {
            if let Some(w) = self.data.wines.iter_mut().find(|w| w.id == id) {
                w.quantity = (w.quantity - 1).max(0);
                if w.quantity == 0 { self.msg = "Dernière bouteille bue — pensez à noter la dégustation ! 🍷".into(); }
                else { self.msg = "Bouteille dégustée, stock mis à jour.".into(); }
            }
            self.save();
        }
    }

    fn ui_add_wine(&mut self, ui: &mut egui::Ui) {
        ui.heading(RichText::new(if self.editing_id.is_some() { "✏️ Modifier le vin" } else { "🍷 Ajouter un vin à la cave" }).color(BORDEAUX));
        egui::ScrollArea::vertical().show(ui, |ui| {
            crate::ui::card().show(ui, |ui| {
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
            crate::ui::card().show(ui, |ui| {
                Self::score_row(ui, "👁️ Visuel", &mut self.t_visual, &mut self.t_visual_notes);
            });
            ui.add_space(6.0);
            crate::ui::card().show(ui, |ui| {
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
            crate::ui::card().show(ui, |ui| {
                Self::score_row(ui, "👅 Bouche", &mut self.t_palate, &mut self.t_palate_notes);
            });
            ui.add_space(6.0);
            crate::ui::card().show(ui, |ui| {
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
                    crate::ui::card().show(ui, |ui| {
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
        crate::ui::card().show(ui, |ui| {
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
