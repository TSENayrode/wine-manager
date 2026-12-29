
use crate::model::*;
use eframe::egui::{self, Color32, FontId, RichText, Rounding, Sense, Stroke, Vec2};

pub const BORDEAUX: Color32 = Color32::from_rgb(92, 18, 38);
pub const BORDEAUX_LIGHT: Color32 = Color32::from_rgb(120, 28, 52);
pub const GOLD: Color32 = Color32::from_rgb(176, 141, 69);
pub const CREAM: Color32 = Color32::from_rgb(248, 243, 234);
pub const CARD_BORDER: Color32 = Color32::from_rgb(225, 215, 195);

pub fn wine_color(c: &str) -> Color32 {
    match c {
        "Blanc" => Color32::from_rgb(245, 222, 158),
        "Rosé" => Color32::from_rgb(238, 160, 170),
        "Pétillant" => Color32::from_rgb(245, 235, 180),
        _ => Color32::from_rgb(138, 28, 52),
    }
}
pub fn text_on(c: Color32, color_name: &str) -> Color32 {
    let _ = c;
    match color_name { "Blanc" | "Rosé" | "Pétillant" => Color32::from_rgb(60, 45, 20), _ => Color32::WHITE }
}

pub fn card() -> egui::Frame {
    egui::Frame::none()
        .fill(Color32::WHITE)
        .rounding(12.0)
        .inner_margin(egui::Margin::same(14.0))
        .stroke(Stroke::new(1.0, CARD_BORDER))
        .shadow(egui::Shadow { offset: Vec2::new(0.0, 2.0), blur: 8.0, spread: 0.0, color: Color32::from_black_alpha(18) })
}

pub fn alert_card() -> egui::Frame {
    egui::Frame::none()
        .fill(Color32::from_rgb(253, 238, 238))
        .rounding(12.0)
        .inner_margin(egui::Margin::same(14.0))
        .stroke(Stroke::new(1.5, Color32::from_rgb(220, 120, 120)))
}

pub fn primary_btn(text: &str) -> egui::Button<'static> {
    egui::Button::new(RichText::new(text.to_string()).strong().size(15.0).color(Color32::WHITE))
        .fill(BORDEAUX).rounding(10.0).min_size(Vec2::new(0.0, 42.0))
}
pub fn gold_btn(text: &str) -> egui::Button<'static> {
    egui::Button::new(RichText::new(text.to_string()).strong().size(15.0).color(Color32::WHITE))
        .fill(GOLD).rounding(10.0).min_size(Vec2::new(0.0, 42.0))
}
pub fn secondary_btn(text: &str) -> egui::Button<'static> {
    egui::Button::new(RichText::new(text.to_string()).size(14.0).color(BORDEAUX))
        .fill(Color32::from_rgb(243, 236, 222)).rounding(10.0).min_size(Vec2::new(0.0, 40.0))
        .stroke(Stroke::new(1.0, CARD_BORDER))
}

pub fn section_title(ui: &mut egui::Ui, text: &str) {
    ui.label(RichText::new(text).size(18.0).strong().color(BORDEAUX));
    ui.add_space(2.0);
}
pub fn hint(ui: &mut egui::Ui, text: &str) {
    ui.label(RichText::new(text).size(12.5).color(Color32::from_gray(110)));
}

pub fn bottle(ui: &mut egui::Ui, color_name: &str, vintage: i32, size: f32) {
    let (rect, _) = ui.allocate_exact_size(Vec2::new(size * 0.5, size), Sense::hover());
    let painter = ui.painter().clone();
    let c = wine_color(color_name);
    let chw = size * 0.14;
    painter.rect_filled(egui::Rect::from_min_max(egui::pos2(rect.center().x - chw / 2.0, rect.top()), egui::pos2(rect.center().x + chw / 2.0, rect.top() + size * 0.22)), 2.0, c);
    painter.rect_filled(egui::Rect::from_min_max(egui::pos2(rect.center().x - size * 0.24, rect.top() + size * 0.18), egui::pos2(rect.center().x + size * 0.24, rect.bottom())), 8.0, c);
    painter.rect_filled(egui::Rect::from_min_max(egui::pos2(rect.center().x - size * 0.24, rect.top() + size * 0.18), egui::pos2(rect.center().x + size * 0.24, rect.top() + size * 0.30)), 3.0, Color32::from_white_alpha(120));
    painter.text(egui::pos2(rect.center().x, rect.center().y + size * 0.12), egui::Align2::CENTER_CENTER, format!("{}", vintage), FontId::proportional(size * 0.22), text_on(c, color_name));
}

pub fn badge(ui: &mut egui::Ui, text: &str, bg: Color32, fg: Color32) {
    let resp = ui.add(egui::Label::new(RichText::new(text).size(12.0).strong().color(fg)));
    let rect = resp.rect.expand(6.0);
    let painter = ui.painter().clone();
    painter.rect(rect, Rounding::same(8.0), bg, Stroke::NONE);
    // redraw text on top (simpler: paint again)
    painter.text(resp.rect.center(), egui::Align2::CENTER_CENTER, text, FontId::proportional(12.0), fg);
}
