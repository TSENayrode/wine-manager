
use crate::model::*;
use std::io::Cursor;
use std::net::TcpListener;
use tiny_http::{Header, Method, Response, Server};

const INDEX_HTML: &str = include_str!("../web/index.html");
const STYLE_CSS: &str = include_str!("../web/style.css");
const APP_JS: &str = include_str!("../web/app.js");
const FAVICON_PNG: &[u8] = include_bytes!("../assets/icon-256.png");

pub fn serve() {
    let wines: Vec<Wine> = load().wines;
    let _ = wines;
    let listener = TcpListener::bind("127.0.0.1:7878").expect("Port 7878 déjà utilisé ? Fermez l'autre Wine Manager.");
    println!("🍷 Wine Manager sur http://127.0.0.1:7878/");
    println!("   Ctrl+C pour arrêter.");
    let server = Server::from_listener(listener, None).unwrap();

    for mut req in server.incoming_requests() {
        let url = req.url().to_string();
        let path = url.split('?').next().unwrap_or("/").to_string();
        let method = req.method().clone();
        let mut body = String::new();
        let _ = req.as_reader().read_to_string(&mut body);

        let resp: Response<Cursor<Vec<u8>>> = match (method, path.as_str()) {
            (Method::Get, "/") | (Method::Get, "/index.html") => html_resp(INDEX_HTML),
            (Method::Get, "/style.css") => css_resp(STYLE_CSS),
            (Method::Get, "/app.js") => js_resp(APP_JS),
            (Method::Get, "/favicon.png") => Response::from_data(FAVICON_PNG.to_vec()).with_header(header("image/png")),
            (Method::Get, "/api/wines") => json_resp(api_wines()),
            (Method::Get, "/api/tastings") => json_resp(api_tastings()),
            (Method::Get, "/api/plan") => json_resp(api_plan()),
            (Method::Get, "/api/state") => json_resp(api_state()),
            (Method::Post, "/api/wines") => json_resp(api_add_wine(&body)),
            (Method::Post, "/api/wines/update") => json_resp(api_update_wine(&body)),
            (Method::Post, "/api/wines/delete") => json_resp(api_delete(&body)),
            (Method::Post, "/api/wines/delta") => json_resp(api_delta(&body)),
            (Method::Post, "/api/tastings") => json_resp(api_add_tasting(&body)),
            (Method::Post, "/api/tastings/delete") => json_resp(api_delete_tasting(&body)),
            (Method::Post, "/api/plan/update") => json_resp(api_update_plan(&body)),
            _ => Response::from_string("Not found").with_status_code(404),
        };
        let _ = req.respond(resp);
    }
}

fn header(content_type: &str) -> Header {
    Header::from_bytes(&b"Content-Type"[..], content_type.as_bytes()).unwrap()
}
fn html_resp(s: &str) -> Response<Cursor<Vec<u8>>> {
    Response::from_data(s.as_bytes().to_vec()).with_header(header("text/html; charset=utf-8"))
}
fn css_resp(s: &str) -> Response<Cursor<Vec<u8>>> {
    Response::from_data(s.as_bytes().to_vec()).with_header(header("text/css; charset=utf-8"))
}
fn js_resp(s: &str) -> Response<Cursor<Vec<u8>>> {
    Response::from_data(s.as_bytes().to_vec()).with_header(header("application/javascript; charset=utf-8"))
}
fn json_resp(s: String) -> Response<Cursor<Vec<u8>>> {
    Response::from_data(s.into_bytes()).with_header(header("application/json; charset=utf-8"))
}

fn api_state() -> String {
    let mut d = load();
    d.plan.plan.migrate();
    serde_json::to_string(&serde_json::json!({
        "wines": d.wines, "tastings": d.tastings, "plan": d.plan.plan,
        "year": current_year(), "today": today(),
    })).unwrap_or_else(|_| "{}".into())
}
fn api_wines() -> String { let d = load(); serde_json::to_string(&d.wines).unwrap_or_else(|_| "[]".into()) }
fn api_tastings() -> String { let d = load(); serde_json::to_string(&d.tastings).unwrap_or_else(|_| "[]".into()) }
fn api_plan() -> String { let d = load(); serde_json::to_string(&d.plan.plan).unwrap_or_else(|_| "{}".into()) }

fn parse_body(body: &str) -> serde_json::Value {
    serde_json::from_str(body).unwrap_or(serde_json::json!({}))
}

fn api_add_wine(body: &str) -> String {
    let v = parse_body(body);
    let mut d = load();
    let id = next_id();
    let wine = Wine {
        id,
        name: v["name"].as_str().unwrap_or("").to_string(),
        producer: v["producer"].as_str().unwrap_or("").to_string(),
        vintage: v["vintage"].as_i64().unwrap_or(2021) as i32,
        region: v["region"].as_str().unwrap_or("").to_string(),
        color: v["color"].as_str().unwrap_or("Rouge").to_string(),
        grape: v["grape"].as_str().unwrap_or("").to_string(),
        quantity: v["quantity"].as_i64().unwrap_or(1) as i32,
        price: v["price"].as_f64().unwrap_or(0.0),
        apogee_start: v["apogee_start"].as_i64().unwrap_or((current_year() + 2) as i64) as i32,
        drink_until: v["drink_until"].as_i64().unwrap_or((current_year() + 8) as i64) as i32,
        bottle_shape: v["bottle_shape"].as_str().unwrap_or("").to_string(),
        location: v["location"].as_str().unwrap_or("").to_string(),
        notes: v["notes"].as_str().unwrap_or("").to_string(),
    };
    if wine.name.trim().is_empty() { return err("Le nom du vin est obligatoire."); }
    d.wines.push(wine);
    save(&d);
    ok_data(&d.wines.last().cloned().unwrap())
}
fn api_update_wine(body: &str) -> String {
    let v = parse_body(body);
    let id = v["id"].as_u64().unwrap_or(0);
    let mut d = load();
    if let Some(w) = d.wines.iter_mut().find(|w| w.id == id) {
        w.name = v["name"].as_str().unwrap_or(&w.name.clone()).to_string();
        w.producer = v["producer"].as_str().unwrap_or(&w.producer.clone()).to_string();
        w.vintage = v["vintage"].as_i64().unwrap_or(w.vintage as i64) as i32;
        w.region = v["region"].as_str().unwrap_or(&w.region.clone()).to_string();
        w.color = v["color"].as_str().unwrap_or(&w.color.clone()).to_string();
        w.grape = v["grape"].as_str().unwrap_or(&w.grape.clone()).to_string();
        w.quantity = v["quantity"].as_i64().unwrap_or(w.quantity as i64) as i32;
        w.price = v["price"].as_f64().unwrap_or(w.price);
        w.apogee_start = v["apogee_start"].as_i64().unwrap_or(w.apogee_start as i64) as i32;
        w.drink_until = v["drink_until"].as_i64().unwrap_or(w.drink_until as i64) as i32;
        w.bottle_shape = v["bottle_shape"].as_str().unwrap_or(&w.bottle_shape.clone()).to_string();
        w.location = v["location"].as_str().unwrap_or(&w.location.clone()).to_string();
        w.notes = v["notes"].as_str().unwrap_or(&w.notes.clone()).to_string();
    }
    save(&d);
    ok("Vin modifié ✓")
}
fn api_delete(body: &str) -> String {
    let v = parse_body(body);
    let id = v["id"].as_u64().unwrap_or(0);
    let mut d = load();
    d.wines.retain(|w| w.id != id);
    for c in d.plan.plan.cells.iter_mut() { if c.wine_id == Some(id) { c.wine_id = None; } }
    for sh in d.plan.plan.shelves.iter_mut() { for sid in sh.slot_wine_ids.iter_mut() { if *sid == Some(id) { *sid = None; } } }
    save(&d);
    ok("Vin supprimé ✓")
}
fn api_delta(body: &str) -> String {
    let v = parse_body(body);
    let id = v["id"].as_u64().unwrap_or(0);
    let delta = v["delta"].as_i64().unwrap_or(0) as i32;
    let mut d = load();
    if let Some(w) = d.wines.iter_mut().find(|w| w.id == id) { w.quantity = (w.quantity + delta).max(0); }
    save(&d);
    ok("Stock mis à jour ✓")
}
fn api_add_tasting(body: &str) -> String {
    let v = parse_body(body);
    let mut d = load();
    let wine_id = v["wine_id"].as_u64().unwrap_or(0);
    let wine_name = v["wine_name"].as_str().unwrap_or("").to_string();
    let aromas_str = v["aromas"].as_str().unwrap_or("");
    let aromas: Vec<String> = aromas_str.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
    let t = Tasting {
        id: next_id(), wine_id, wine_name, date: today(),
        visual: v["visual"].as_f64().unwrap_or(7.0) as f32, visual_notes: v["visual_notes"].as_str().unwrap_or("").to_string(),
        nose: v["nose"].as_f64().unwrap_or(7.0) as f32, nose_notes: v["nose_notes"].as_str().unwrap_or("").to_string(),
        aromas,
        palate: v["palate"].as_f64().unwrap_or(7.0) as f32, palate_notes: v["palate_notes"].as_str().unwrap_or("").to_string(),
        comment: v["comment"].as_str().unwrap_or("").to_string(), pairing: v["pairing"].as_str().unwrap_or("").to_string(),
    };
    d.tastings.push(t);
    save(&d);
    ok("Dégustation enregistrée ✓")
}
fn api_delete_tasting(body: &str) -> String {
    let v = parse_body(body);
    let id = v["id"].as_u64().unwrap_or(0);
    let mut d = load();
    d.tastings.retain(|t| t.id != id);
    save(&d);
    ok("Dégustation supprimée ✓")
}
fn api_update_plan(body: &str) -> String {
    let v = parse_body(body);
    let mut d = load();
    if let Ok(mut plan) = serde_json::from_value::<CavePlan>(v["plan"].clone()) {
        plan.migrate();
        // vins rangés dans l'ancien plan : ceux qui ne le sont plus perdent leur emplacement
        let mut prev_placed: Vec<u64> = Vec::new();
        for sh in &d.plan.plan.shelves { for wid in sh.slot_wine_ids.iter().flatten() { prev_placed.push(*wid); } }
        for c in &d.plan.plan.cells { if let Some(wid) = c.wine_id { prev_placed.push(wid); } }
        d.plan.plan = plan;
        // sync wine locations from shelves (mur + étagère + étage + place) + legacy cells
        let shelves = d.plan.plan.shelves.clone();
        let mut now_placed: Vec<u64> = Vec::new();
        for sh in &shelves {
            for (i, wid_opt) in sh.slot_wine_ids.iter().enumerate() {
                let Some(wid) = wid_opt else { continue };
                now_placed.push(*wid);
                let loc = shelf_slot_location(&d.plan.plan, sh, i);
                if let Some(w) = d.wines.iter_mut().find(|w| w.id == *wid) { w.location = loc; }
            }
        }
        let cells = d.plan.plan.cells.clone();
        for cell in &cells {
            if let Some(wid) = cell.wine_id {
                now_placed.push(wid);
                if let Some(w) = d.wines.iter_mut().find(|w| w.id == wid) { w.location = cell.label.clone(); }
            }
        }
        for w in d.wines.iter_mut() {
            if prev_placed.contains(&w.id) && !now_placed.contains(&w.id) { w.location.clear(); }
        }
        save(&d);
        ok("Plan sauvegardé ✓")
    } else { err("Plan invalide.") }
}

fn ok(msg: &str) -> String { serde_json::json!({"ok": true, "message": msg}).to_string() }
fn err(msg: &str) -> String { serde_json::json!({"ok": false, "error": msg}).to_string() }
fn ok_data(w: &Wine) -> String { serde_json::json!({"ok": true, "wine": w}).to_string() }
