
use crate::model::*;
use std::fs;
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
            (Method::Post, "/api/tastings/photo") => json_resp(api_save_tasting_photo(&body)),
            (Method::Post, "/api/tastings/photo/delete") => json_resp(api_delete_tasting_photo(&body)),
            (Method::Get, p) if p.starts_with("/photos/") => photo_resp(&p["/photos/".len()..]),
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
    if let Some(w) = d.wines.iter_mut().find(|w| same_id(w.id, id)) {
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
    if let Some(w) = d.wines.iter_mut().find(|w| same_id(w.id, id)) { w.quantity = (w.quantity + delta).max(0); }
    save(&d);
    ok("Stock mis à jour ✓")
}
fn branch_value(v: &serde_json::Value, key: &str) -> Option<f32> {
    v[key].as_f64().filter(|x| x.is_finite()).map(|x| (x as f32).clamp(0.0, 10.0))
}
fn api_add_tasting(body: &str) -> String {
    let v = parse_body(body);
    let mut d = load();
    let wine_id = v["wine_id"].as_u64().unwrap_or(0);
    let wine_name = v["wine_name"].as_str().unwrap_or("").to_string();
    let aromas_str = v["aromas"].as_str().unwrap_or("");
    let aromas: Vec<String> = aromas_str.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
    let id = next_id();
    // Barème Bourse du Vin : Œil /3, Nez /7, Bouche /10 (total sur 20)
    let score = |key: &str, default: f32, max: f32| -> f32 {
        (v[key].as_f64().unwrap_or(default as f64) as f32).clamp(0.0, max)
    };
    // Les tanins ne sont enregistrés que pour les vins rouges (les blancs, rosés et pétillants n'en ont pas)
    let is_red = d.wines.iter().find(|w| same_id(w.id, wine_id)).map(|w| w.color == "Rouge").unwrap_or(true);
    let t = Tasting {
        id, wine_id, wine_name, date: today(),
        visual: score("visual", 1.5, 3.0), visual_notes: v["visual_notes"].as_str().unwrap_or("").to_string(),
        nose: score("nose", 3.5, 7.0), nose_notes: v["nose_notes"].as_str().unwrap_or("").to_string(),
        aromas,
        palate: score("palate", 5.0, 10.0), palate_notes: v["palate_notes"].as_str().unwrap_or("").to_string(),
        comment: v["comment"].as_str().unwrap_or("").to_string(), pairing: v["pairing"].as_str().unwrap_or("").to_string(),
        photo: String::new(),
        onctuosite: branch_value(&v, "onctuosite"),
        fraicheur: branch_value(&v, "fraicheur"),
        tanins: if is_red { branch_value(&v, "tanins") } else { None },
        scale: 2,
    };
    d.tastings.push(t);
    save(&d);
    serde_json::json!({"ok": true, "message": "Dégustation enregistrée ✓", "id": id}).to_string()
}
fn api_delete_tasting(body: &str) -> String {
    let v = parse_body(body);
    let id = v["id"].as_u64().unwrap_or(0);
    let mut d = load();
    for t in d.tastings.iter().filter(|t| same_id(t.id, id)) {
        if !t.photo.is_empty() { let _ = fs::remove_file(photos_dir().join(&t.photo)); }
    }
    d.tastings.retain(|t| t.id != id);
    save(&d);
    ok("Dégustation supprimée ✓")
}

// ---- Photos des fiches de dégustation (stockées dans photos/ à côté des données) ----
fn api_save_tasting_photo(body: &str) -> String {
    if body.len() > 9_000_000 { return err("Photo trop lourde (6 Mo max)."); }
    let v = parse_body(body);
    let tid = v["tasting_id"].as_u64().unwrap_or(0);
    let data = v["data"].as_str().unwrap_or("");
    let (ext, b64) = if let Some(r) = data.strip_prefix("data:image/jpeg;base64,") { ("jpg", r) }
        else if let Some(r) = data.strip_prefix("data:image/png;base64,") { ("png", r) }
        else if let Some(r) = data.strip_prefix("data:image/webp;base64,") { ("webp", r) }
        else { return err("Format d'image non reconnu (JPEG, PNG ou WebP)."); };
    let Some(bytes) = base64_decode(b64) else { return err("Image illisible."); };
    if bytes.len() < 64 { return err("Image vide."); }
    let mut d = load();
    let Some(idx) = d.tastings.iter().position(|t| same_id(t.id, tid)) else { return err("Dégustation introuvable."); };
    let dir = photos_dir();
    if fs::create_dir_all(&dir).is_err() { return err("Impossible de créer le dossier des photos."); }
    let fname = format!("tasting-{}-{}.{}", tid, next_id(), ext);
    if fs::write(dir.join(&fname), &bytes).is_err() { return err("Impossible d'enregistrer la photo."); }
    let old = std::mem::replace(&mut d.tastings[idx].photo, fname.clone());
    save(&d);
    if !old.is_empty() && old != fname { let _ = fs::remove_file(dir.join(&old)); }
    serde_json::json!({"ok": true, "message": "Photo enregistrée ✓", "photo": fname}).to_string()
}
fn api_delete_tasting_photo(body: &str) -> String {
    let v = parse_body(body);
    let tid = v["tasting_id"].as_u64().unwrap_or(0);
    let mut d = load();
    let Some(idx) = d.tastings.iter().position(|t| same_id(t.id, tid)) else { return err("Dégustation introuvable."); };
    let old = std::mem::take(&mut d.tastings[idx].photo);
    save(&d);
    if !old.is_empty() { let _ = fs::remove_file(photos_dir().join(&old)); }
    ok("Photo retirée ✓")
}
fn photo_resp(name: &str) -> Response<Cursor<Vec<u8>>> {
    let safe = !name.is_empty() && name.len() < 120 && !name.contains("..")
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.');
    if safe {
        if let Ok(bytes) = fs::read(photos_dir().join(name)) {
            let ct = if name.ends_with(".png") { "image/png" } else if name.ends_with(".webp") { "image/webp" } else { "image/jpeg" };
            return Response::from_data(bytes)
                .with_header(header(ct))
                .with_header(Header::from_bytes(&b"Cache-Control"[..], &b"no-cache"[..]).unwrap());
        }
    }
    Response::from_string("Not found").with_status_code(404)
}
fn base64_decode(s: &str) -> Option<Vec<u8>> {
    fn val(c: u8) -> Option<u8> {
        match c { b'A'..=b'Z' => Some(c - b'A'), b'a'..=b'z' => Some(c - b'a' + 26), b'0'..=b'9' => Some(c - b'0' + 52), b'+' => Some(62), b'/' => Some(63), _ => None }
    }
    let mut out = Vec::with_capacity(s.len() * 3 / 4);
    let mut acc: u32 = 0; let mut bits = 0u32;
    for &c in s.as_bytes() {
        if c == b'=' || c == b'\n' || c == b'\r' || c == b' ' { continue; }
        let v = val(c)? as u32;
        acc = (acc << 6) | v; bits += 6;
        if bits >= 8 { bits -= 8; out.push((acc >> bits) as u8); acc &= (1 << bits) - 1; }
    }
    Some(out)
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
                if let Some(w) = d.wines.iter_mut().find(|w| same_id(w.id, *wid)) { w.location = loc; }
            }
        }
        let cells = d.plan.plan.cells.clone();
        for cell in &cells {
            if let Some(wid) = cell.wine_id {
                now_placed.push(wid);
                if let Some(w) = d.wines.iter_mut().find(|w| same_id(w.id, wid)) { w.location = cell.label.clone(); }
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
