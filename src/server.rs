
use crate::model::*;
use crate::web_import;
use std::fs;
use std::io::Cursor;
use std::net::TcpListener;
use tiny_http::{Header, Method, Response, Server};

const INDEX_HTML: &str = include_str!("../web/index.html");
const STYLE_CSS: &str = include_str!("../web/style.css");
const APP_JS: &str = include_str!("../web/app.js");
const GEO_DATA_JS: &str = include_str!("../web/geo-data.js");
const GEO_MAPS_JS: &str = include_str!("../web/geo-maps.js");
const GEO_JS: &str = include_str!("../web/geo.js");
const FICHE_JS: &str = include_str!("../web/fiche.js");
const TEMP_JS: &str = include_str!("../web/temp.js");
const QR_JS: &str = include_str!("../web/qr.js");
const FAVICON_PNG: &[u8] = include_bytes!("../assets/icon-256.png");
const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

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
            (Method::Get, "/geo-data.js") => js_resp(GEO_DATA_JS),
            (Method::Get, "/geo-maps.js") => js_resp(GEO_MAPS_JS),
            (Method::Get, "/geo.js") => js_resp(GEO_JS),
            (Method::Get, "/fiche.js") => js_resp(FICHE_JS),
            (Method::Get, "/temp.js") => js_resp(TEMP_JS),
            (Method::Get, "/qr.js") => js_resp(QR_JS),
            (Method::Get, "/favicon.png") => Response::from_data(FAVICON_PNG.to_vec()).with_header(header("image/png")),
            (Method::Get, "/api/wines") => json_resp(api_wines()),
            (Method::Get, "/api/tastings") => json_resp(api_tastings()),
            (Method::Get, "/api/plan") => json_resp(api_plan()),
            (Method::Get, "/api/state") => json_resp(api_state()),
            (Method::Get, "/api/version") => json_resp(api_version()),
            (Method::Post, "/api/wines") => json_resp(api_add_wine(&body)),
            (Method::Post, "/api/wines/update") => json_resp(api_update_wine(&body)),
            (Method::Post, "/api/wines/delete") => json_resp(api_delete(&body)),
            (Method::Post, "/api/wines/delta") => json_resp(api_delta(&body)),
            (Method::Post, "/api/wines/fiche") => json_resp(api_wine_fiche(&body)),
            (Method::Post, "/api/web/search") => json_resp(web_import::search(&body)),
            (Method::Post, "/api/web/fetch") => json_resp(web_import::fetch(&body)),
            (Method::Post, "/api/aocs") => json_resp(api_add_aoc(&body)),
            (Method::Post, "/api/aocs/delete") => json_resp(api_delete_aoc(&body)),
            (Method::Post, "/api/tastings") => json_resp(api_add_tasting(&body)),
            (Method::Post, "/api/tastings/delete") => json_resp(api_delete_tasting(&body)),
            (Method::Post, "/api/tastings/photo") => json_resp(api_save_tasting_photo(&body)),
            (Method::Post, "/api/tastings/photo/delete") => json_resp(api_delete_tasting_photo(&body)),
            (Method::Get, p) if p.starts_with("/photos/") => photo_resp(&p["/photos/".len()..]),
            (Method::Post, "/api/plan/update") => json_resp(api_update_plan(&body)),
            (Method::Post, "/api/update/install") => json_resp(api_update_install(&body)),
            (Method::Post, "/api/temp/create") => json_resp(api_temp_create(&body)),
            (Method::Post, "/api/temp/op") => json_resp(api_temp_op(&body)),
            (Method::Post, "/api/temp/import") => json_resp(api_temp_import(&body)),
            (Method::Post, "/api/temp/finish") => json_resp(api_temp_finish(&body)),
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
        "custom_aocs": d.custom_aocs,
        "temp_cellars": d.temp_cellars,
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
        country: short_text(&v["country"], 60),
        aoc: short_text(&v["aoc"], 90),
        color: v["color"].as_str().unwrap_or("Rouge").to_string(),
        grape: v["grape"].as_str().unwrap_or("").to_string(),
        quantity: v["quantity"].as_i64().unwrap_or(1) as i32,
        price: v["price"].as_f64().unwrap_or(0.0),
        apogee_start: v["apogee_start"].as_i64().unwrap_or((current_year() + 2) as i64) as i32,
        drink_until: v["drink_until"].as_i64().unwrap_or((current_year() + 8) as i64) as i32,
        bottle_shape: v["bottle_shape"].as_str().unwrap_or("").to_string(),
        location: v["location"].as_str().unwrap_or("").to_string(),
        notes: v["notes"].as_str().unwrap_or("").to_string(),
        bought_where: short_text(&v["bought_where"], 120),
        bought_date: short_text(&v["bought_date"], 10),
        fiche: FicheTechnique::default(),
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
        if v.get("country").is_some() { w.country = short_text(&v["country"], 60); }
        if v.get("aoc").is_some() { w.aoc = short_text(&v["aoc"], 90); }
        w.color = v["color"].as_str().unwrap_or(&w.color.clone()).to_string();
        w.grape = v["grape"].as_str().unwrap_or(&w.grape.clone()).to_string();
        w.quantity = v["quantity"].as_i64().unwrap_or(w.quantity as i64) as i32;
        w.price = v["price"].as_f64().unwrap_or(w.price);
        w.apogee_start = v["apogee_start"].as_i64().unwrap_or(w.apogee_start as i64) as i32;
        w.drink_until = v["drink_until"].as_i64().unwrap_or(w.drink_until as i64) as i32;
        w.bottle_shape = v["bottle_shape"].as_str().unwrap_or(&w.bottle_shape.clone()).to_string();
        w.location = v["location"].as_str().unwrap_or(&w.location.clone()).to_string();
        w.notes = v["notes"].as_str().unwrap_or(&w.notes.clone()).to_string();
        if v.get("bought_where").is_some() { w.bought_where = short_text(&v["bought_where"], 120); }
        if v.get("bought_date").is_some() { w.bought_date = short_text(&v["bought_date"], 10); }
    }
    save(&d);
    ok("Vin modifié ✓")
}
/// Enregistre les compléments de la fiche technique d'un vin (champs texte du modèle « Fiche technique »).
fn api_wine_fiche(body: &str) -> String {
    let v = parse_body(body);
    let id = v["id"].as_u64().unwrap_or(0);
    let f = &v["fiche"];
    let long = |k: &str, max: usize, cur: &str| -> String {
        if f.get(k).is_some() { short_text(&f[k], max) } else { cur.to_string() }
    };
    let mut d = load();
    let Some(w) = d.wines.iter_mut().find(|w| same_id(w.id, id)) else { return err("Vin introuvable."); };
    let cur = w.fiche.clone();
    w.fiche = FicheTechnique {
        complement: long("complement", 80, &cur.complement),
        alcool: long("alcool", 12, &cur.alcool),
        contenance: long("contenance", 12, &cur.contenance),
        classification: long("classification", 100, &cur.classification),
        propriete: long("propriete", 160, &cur.propriete),
        sol: long("sol", 160, &cur.sol),
        type_vin: long("type_vin", 80, &cur.type_vin),
        vinification: long("vinification", 400, &cur.vinification),
        vieillissement: long("vieillissement", 300, &cur.vieillissement),
        accords: long("accords", 300, &cur.accords),
        saison: long("saison", 120, &cur.saison),
        histoire: long("histoire", 2000, &cur.histoire),
        prix_vente: long("prix_vente", 20, &cur.prix_vente),
        duree_vie: long("duree_vie", 20, &cur.duree_vie),
    };
    let wine = w.clone();
    save(&d);
    serde_json::json!({"ok": true, "wine": wine}).to_string()
}
/// Ajoute une appellation personnalisée (choisie ensuite dans le sélecteur d'origine, comme les AOC intégrées).
fn api_add_aoc(body: &str) -> String {
    let v = parse_body(body);
    let name = short_text(&v["name"], 80);
    if name.is_empty() { return err("Le nom de l’AOC est obligatoire."); }
    let mut d = load();
    if d.custom_aocs.iter().any(|a| a.name.eq_ignore_ascii_case(&name)) { return err("Cette AOC est déjà dans votre liste."); }
    let aoc = CustomAoc {
        id: next_id(),
        name,
        country: short_text(&v["country"], 60),
        region: short_text(&v["region"], 60),
        level: short_text(&v["level"], 30),
        desc: short_text(&v["desc"], 300),
    };
    d.custom_aocs.push(aoc.clone());
    save(&d);
    serde_json::json!({"ok": true, "aoc": aoc}).to_string()
}
fn api_delete_aoc(body: &str) -> String {
    let v = parse_body(body);
    let id = v["id"].as_u64().unwrap_or(0);
    let mut d = load();
    d.custom_aocs.retain(|a| a.id != id);
    save(&d);
    ok("AOC supprimée ✓")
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
    if let Some(w) = d.wines.iter_mut().find(|w| same_id(w.id, id)) {
        w.quantity = (w.quantity + delta).max(0);
        // Lors d'un rachat (ou d'un ajout de bouteille), on peut préciser le prix, le lieu et la date du dernier achat
        if let Some(p) = v["price"].as_f64() { if p.is_finite() { w.price = p.max(0.0); } }
        if v.get("bought_where").is_some() { w.bought_where = short_text(&v["bought_where"], 120); }
        if v.get("bought_date").is_some() { w.bought_date = short_text(&v["bought_date"], 10); }
    }
    save(&d);
    ok("Stock mis à jour ✓")
}
/// Texte court nettoyé (espaces retirés aux extrémités, longueur limitée en caractères)
fn short_text(v: &serde_json::Value, max_chars: usize) -> String {
    v.as_str().unwrap_or("").trim().chars().take(max_chars).collect::<String>().trim().to_string()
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
    // Les tanins ne sont enregistrés que pour les vins rouges (les blancs, rosés, oranges et pétillants n'en ont pas)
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

// ===================== Cave temporaire : cave éphémère partageable (lien / QR) =====================
// Journal d'opérations fusionnable : `op` ajoute une opération, `import` fait l'union par id d'opération,
// `finish` supprime la cave ou reverse tout ou partie du stock restant dans la cave principale.

fn api_temp_create(body: &str) -> String {
    let v = parse_body(body);
    let mut d = load();
    let name = short_text(&v["name"], 80);
    if name.is_empty() { return err("Le nom de la cave temporaire est obligatoire."); }
    if d.temp_cellars.len() >= TEMP_MAX_CELLARS { return err(TEMP_LIMIT_MSG); }
    let id = next_id();
    let cellar = TempCellar {
        id,
        ops: vec![TempOp { id: next_id().to_string(), t: now_ms(), k: "name".into(), v: Some(name), ..Default::default() }],
    };
    d.temp_cellars.push(cellar.clone());
    save(&d);
    serde_json::json!({"ok": true, "cellar": cellar}).to_string()
}

fn api_temp_op(body: &str) -> String {
    let v = parse_body(body);
    let id = v["id"].as_u64().unwrap_or(0);
    let mut d = load();
    let Some(idx) = d.temp_cellars.iter().position(|c| same_id(c.id, id)) else { return err("Cave temporaire introuvable."); };
    let Some(op) = normalize_temp_op(&v["op"]) else { return err("Opération invalide."); };
    // Un identifiant d'opération déjà connu est ignoré (idempotence des réimports)
    if !d.temp_cellars[idx].ops.iter().any(|o| o.id == op.id) {
        if d.temp_cellars[idx].ops.len() >= TEMP_MAX_OPS { return err("Limite de 2000 opérations atteinte pour cette cave temporaire."); }
        d.temp_cellars[idx].ops.push(op);
        d.temp_cellars[idx].ops = temp_sort_unique(std::mem::take(&mut d.temp_cellars[idx].ops));
        save(&d);
    }
    let cellar = d.temp_cellars[idx].clone();
    serde_json::json!({"ok": true, "cellar": cellar}).to_string()
}

fn api_temp_import(body: &str) -> String {
    let v = parse_body(body);
    let c = &v["cellar"];
    let id = c["id"].as_u64().unwrap_or(0);
    if id == 0 || id > 9_007_199_254_740_991 { return err("Lien ou code de partage invalide."); }
    let Some(arr) = c["ops"].as_array() else { return err("Ce partage ne contient aucune donnée."); };
    let mut ops: Vec<TempOp> = Vec::new();
    for raw in arr { if let Some(op) = normalize_temp_op(raw) { ops.push(op); } }
    let ops = temp_sort_unique(ops);
    if ops.is_empty() { return err("Ce partage ne contient aucune donnée."); }
    if ops.len() > TEMP_MAX_OPS { return err("Ce partage est trop volumineux (2000 opérations maximum)."); }
    let mut d = load();
    if let Some(idx) = d.temp_cellars.iter().position(|c| same_id(c.id, id)) {
        let existing: std::collections::HashSet<String> = d.temp_cellars[idx].ops.iter().map(|o| o.id.clone()).collect();
        let room = TEMP_MAX_OPS.saturating_sub(d.temp_cellars[idx].ops.len());
        let mut fresh: Vec<TempOp> = ops.into_iter().filter(|o| !existing.contains(&o.id)).collect();
        fresh.truncate(room);
        let added = fresh.len();
        if added > 0 {
            d.temp_cellars[idx].ops.extend(fresh);
            d.temp_cellars[idx].ops = temp_sort_unique(std::mem::take(&mut d.temp_cellars[idx].ops));
            save(&d);
        }
        let cellar = d.temp_cellars[idx].clone();
        return serde_json::json!({"ok": true, "cellar": cellar, "added": added, "merged": true}).to_string();
    }
    if d.temp_cellars.len() >= TEMP_MAX_CELLARS { return err(TEMP_LIMIT_MSG); }
    let added = ops.len();
    let cellar = TempCellar { id, ops };
    d.temp_cellars.push(cellar.clone());
    save(&d);
    serde_json::json!({"ok": true, "cellar": cellar, "added": added, "merged": false}).to_string()
}

fn api_temp_finish(body: &str) -> String {
    let v = parse_body(body);
    let id = v["id"].as_u64().unwrap_or(0);
    let action = v["action"].as_str().unwrap_or("");
    let mut d = load();
    let Some(idx) = d.temp_cellars.iter().position(|c| same_id(c.id, id)) else { return err("Cave temporaire introuvable."); };
    if action == "delete" {
        d.temp_cellars.remove(idx);
        save(&d);
        return serde_json::json!({"ok": true, "deleted": true}).to_string();
    }
    if action != "add" { return err("Action inconnue."); }
    let mut selection: Vec<(String, i64)> = Vec::new();
    if let Some(items) = v["items"].as_array() {
        for it in items {
            let w = it["w"].as_str().unwrap_or("").to_string();
            let Some(q) = temp_int(Some(&it["qty"])) else { continue; };
            if w.is_empty() || q <= 0 { continue; }
            selection.push((w, q));
        }
    }
    match temp_finish_add(&mut d, id, &selection) {
        Ok((added, created, merged)) => {
            save(&d);
            serde_json::json!({"ok": true, "added": added, "wines_created": created, "wines_merged": merged}).to_string()
        }
        Err(e) => err(&e),
    }
}

fn ok(msg: &str) -> String { serde_json::json!({"ok": true, "message": msg}).to_string() }
fn err(msg: &str) -> String { serde_json::json!({"ok": false, "error": msg}).to_string() }
fn ok_data(w: &Wine) -> String { serde_json::json!({"ok": true, "wine": w}).to_string() }

// ================= Version & mise à jour intégrée =================
fn api_version() -> String {
    serde_json::json!({
        "version": APP_VERSION,
        "os": std::env::consts::OS,
        "can_update": cfg!(target_os = "windows")
    })
    .to_string()
}

// Le tag de release sert à construire une URL de téléchargement : on n'accepte que des caractères sûrs
fn update_tag_ok(tag: &str) -> bool {
    !tag.is_empty()
        && tag.len() <= 64
        && !tag.contains("..")
        && tag.chars().next().map(|c| c.is_ascii_alphanumeric()).unwrap_or(false)
        && tag.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

// Chaîne littérale PowerShell : '...' avec les apostrophes doublées
fn ps_quote(s: &str) -> String { format!("'{}'", s.replace('\'', "''")) }

// Lance un programme sans faire clignoter de fenêtre de console
#[cfg(target_os = "windows")]
fn hide_window(cmd: &mut std::process::Command) {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000);
}
#[cfg(not(target_os = "windows"))]
fn hide_window(_cmd: &mut std::process::Command) {}

// Vérifie que le fichier téléchargé est bien un exécutable Windows plausible (en-tête MZ + taille)
fn verify_update_file(path: &std::path::Path) -> Result<u64, String> {
    use std::io::Read;
    let len = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    if len < 300_000 { return Err(format!("fichier reçu incomplet ({} octets)", len)); }
    let mut head = [0u8; 2];
    let ok = fs::File::open(path).and_then(|mut f| f.read_exact(&mut head)).is_ok() && &head == b"MZ";
    if !ok { return Err("le fichier reçu n’est pas un programme Windows valide".to_string()); }
    Ok(len)
}


// Assistant PowerShell lancé après l'arrêt du serveur : attend la fin du processus, remplace l'exe, puis relance.
// Le script est volontairement en ASCII pur (Windows PowerShell 5.1 lit sans BOM en ANSI).
const UPDATE_HELPER_PS1: &str = r#"# Wine Manager - assistant de mise a jour (genere automatiquement)
$ErrorActionPreference = 'SilentlyContinue'
$exe = __EXE__
$new = __NEW__
$work = __WORKDIR__
$log = __LOG__
$oldPid = __PID__
function Write-Log([string]$m) {
  try { Add-Content -LiteralPath $log -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $m) -Encoding UTF8 } catch {}
}
Write-Log "[update] Assistant demarre (processus a attendre : $oldPid)"
try {
  $p = Get-Process -Id $oldPid -ErrorAction SilentlyContinue
  if ($p) { [void]$p.WaitForExit(40000) }
} catch {}
Start-Sleep -Milliseconds 400
$done = $false
for ($i = 0; $i -lt 40; $i++) {
  if (-not (Test-Path -LiteralPath $new)) { break }
  try { Remove-Item -LiteralPath $exe -Force -ErrorAction SilentlyContinue } catch {}
  try { Move-Item -LiteralPath $new -Destination $exe -Force -ErrorAction Stop } catch {}
  if (-not (Test-Path -LiteralPath $new)) { $done = $true; break }
  Start-Sleep -Milliseconds 500
}
if ($done) {
  Write-Log "[update] Nouvelle version installee : $exe"
  try {
    if ($work -and (Test-Path -LiteralPath $work)) { Start-Process -FilePath $exe -WorkingDirectory $work }
    else { Start-Process -FilePath $exe }
    Write-Log "[update] Wine Manager relance."
  } catch { Write-Log ("[update] Echec du redemarrage : " + $_.Exception.Message) }
} else {
  Write-Log "[update] Echec : impossible de remplacer le programme (fichier verrouille ou telechargement absent)."
}
try { Remove-Item -LiteralPath $PSCommandPath -Force } catch {}
"#;

fn update_helper_script(exe: &str, new_path: &str, workdir: &str, log: &str, pid: u32) -> String {
    UPDATE_HELPER_PS1
        .replace("__EXE__", &ps_quote(exe))
        .replace("__NEW__", &ps_quote(new_path))
        .replace("__WORKDIR__", &ps_quote(workdir))
        .replace("__LOG__", &ps_quote(log))
        .replace("__PID__", &pid.to_string())
}

fn api_update_install(body: &str) -> String {
    if !cfg!(target_os = "windows") {
        return err("La mise à jour automatique n’est disponible que sur Windows. Téléchargez la nouvelle version sur github.com/TSENayrode/wine-manager/releases.");
    }
    let v: serde_json::Value = serde_json::from_str(body).unwrap_or(serde_json::Value::Null);
    let tag = v.get("tag").and_then(|t| t.as_str()).unwrap_or("").trim().to_string();
    if !update_tag_ok(&tag) { return err("Version à installer invalide."); }
    let exe = match std::env::current_exe() {
        Ok(p) => p,
        Err(_) => return err("Impossible de localiser le programme Wine Manager."),
    };
    let exe_s = exe.to_string_lossy().to_string();
    let work = std::env::current_dir().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
    let new_path = std::path::PathBuf::from(format!("{}.new", exe_s));
    let new_s = new_path.to_string_lossy().to_string();
    let url = format!("https://github.com/TSENayrode/wine-manager/releases/download/{}/WineManager.exe", tag);
    let _ = fs::remove_file(&new_path);

    // 1) curl.exe (fourni avec Windows 10/11)
    let mut dl_ok = false;
    {
        let mut c = std::process::Command::new("curl.exe");
        c.arg("-L").arg("--fail").arg("--silent").arg("--show-error")
            .arg("--max-time").arg("240")
            .arg("-o").arg(&new_path).arg(&url);
        hide_window(&mut c);
        if let Ok(out) = c.output() { dl_ok = out.status.success() && new_path.exists(); }
    }
    // 2) repli : PowerShell Invoke-WebRequest
    if !dl_ok {
        let _ = fs::remove_file(&new_path);
        let ps_dl = "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}; Invoke-WebRequest -UseBasicParsing -Uri __URL__ -OutFile __OUT__ -TimeoutSec 240"
            .replace("__URL__", &ps_quote(&url))
            .replace("__OUT__", &ps_quote(&new_s));
        let mut c = std::process::Command::new("powershell.exe");
        c.arg("-NoProfile").arg("-ExecutionPolicy").arg("Bypass").arg("-Command").arg(&ps_dl);
        hide_window(&mut c);
        if let Ok(out) = c.output() { dl_ok = out.status.success() && new_path.exists(); }
    }
    // 3) contrôle du fichier reçu
    let size = match verify_update_file(&new_path) {
        Ok(n) => n,
        Err(msg) => {
            let _ = fs::remove_file(&new_path);
            return err(&format!("Téléchargement de la version {} impossible : {}. Vérifiez votre connexion Internet puis réessayez.", tag, msg));
        }
    };

    // 4) écriture de l'assistant + lancement détaché
    let helper = std::env::temp_dir().join("wine-manager-update.ps1");
    let log = exe.parent().map(|d| d.join("wine-manager-update.log").to_string_lossy().to_string()).unwrap_or_default();
    let script = update_helper_script(&exe_s, &new_s, &work, &log, std::process::id());
    if fs::write(&helper, script).is_err() {
        let _ = fs::remove_file(&new_path);
        return err("Impossible d’écrire le script de mise à jour dans le dossier temporaire.");
    }
    let mut c = std::process::Command::new("powershell.exe");
    c.arg("-NoProfile").arg("-ExecutionPolicy").arg("Bypass").arg("-WindowStyle").arg("Hidden").arg("-File").arg(&helper);
    hide_window(&mut c);
    c.stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    if c.spawn().is_err() {
        let _ = fs::remove_file(&new_path);
        return err("Impossible de lancer l’assistant de mise à jour (powershell.exe introuvable ?).");
    }

    // 5) réponse au navigateur puis arrêt : l'assistant remplace l'exe et le relance
    std::thread::spawn(|| {
        std::thread::sleep(std::time::Duration::from_millis(900));
        std::process::exit(0);
    });
    serde_json::json!({"ok": true, "restarting": true, "tag": tag, "size": size}).to_string()
}

