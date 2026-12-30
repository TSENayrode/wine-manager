//! Import web : lecture d'une page produit (JSON-LD, Open Graph, microdonnées)
//! et recherche web (DuckDuckGo HTML, repli Bing). Aucune dépendance supplémentaire :
//! le téléchargement passe par curl.exe (ou PowerShell en repli), sans shell.

use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::process::Command;

const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const ACCEPT_LANGUAGE: &str = "fr-FR,fr;q=0.9,en;q=0.6";
const MAX_BYTES: usize = 1_048_576;
const MAX_TEXT_CHARS: usize = 4000;
const MAX_RESULTS: usize = 8;
const CURL_META_MARKER: &[u8] = b"\n__WM_META__";

#[derive(Debug)]
enum DownloadError {
    Http(u16),
    TooLarge,
    Network,
}

struct Downloaded {
    body: String,
    final_url: String,
}

// Réponse d'erreur, au même format que les autres routes de l'API ({ok:false, error}).
fn error_json(msg: &str) -> String {
    format!("{{\"ok\":false,\"error\":{}}}", json_escape(msg))
}

/// Échappe une chaîne en littéral JSON (guillemets compris).
fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{08}' => out.push_str("\\b"),
            '\u{0C}' => out.push_str("\\f"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

// ---------------------------------------------------------------------------
// API publique
// ---------------------------------------------------------------------------

/// Importe une page produit : body JSON { "url": "https://..." }.
pub fn fetch(body: &str) -> String {
    let v: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    let raw = v.get("url").and_then(|u| u.as_str()).unwrap_or("");
    let url = match normalize_url(raw) {
        Ok(u) => u,
        Err(msg) => return error_json(msg),
    };
    let page = match download(&url, 15) {
        Ok(p) => p,
        Err(e) => return error_json(&download_error_message(&e)),
    };
    if page.body.trim().is_empty() {
        return error_json("La page reçue est vide.");
    }
    extract_page(&url, &page)
}

/// Recherche web : body JSON { "q": "..." }.
pub fn search(body: &str) -> String {
    let v: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    let query = v.get("q").and_then(|q| q.as_str()).unwrap_or("").trim();
    if query.is_empty() {
        return error_json("Indiquez ce que vous cherchez.");
    }
    let encoded = url_encode(query);
    let mut results: Vec<SearchResult> = Vec::new();
    let mut engine = "duckduckgo";

    let ddg_url = format!("https://html.duckduckgo.com/html/?q={}", encoded);
    if let Ok(page) = download(&ddg_url, 12) {
        results = extract_duckduckgo_results(&page.body);
    }
    let mut brave_limited = false;
    if results.is_empty() {
        let brave_url = format!("https://search.brave.com/search?q={}", encoded);
        match download(&brave_url, 12) {
            Ok(page) => {
                let brave = extract_brave_results(&page.body);
                if !brave.is_empty() {
                    results = brave;
                    engine = "brave";
                }
            }
            Err(DownloadError::Http(429)) => brave_limited = true,
            Err(_) => {}
        }
    }
    if results.is_empty() {
        // Bing sert parfois des résultats sans rapport avec la requête : on ne
        // garde que ceux qui mentionnent au moins deux mots de la recherche.
        let bing_url = format!("https://www.bing.com/search?q={}", encoded);
        if let Ok(page) = download(&bing_url, 12) {
            let bing = filter_relevant_results(extract_bing_results(&page.body), query);
            if !bing.is_empty() {
                results = bing;
                engine = "bing";
            }
        }
    }
    if results.is_empty() {
        if brave_limited {
            return error_json("La recherche est momentanément limitée par le moteur (requêtes trop rapprochées). Réessayez dans une minute ou collez directement l’adresse de la page dans l’onglet « Adresse d’une page ».");
        }
        return error_json("La recherche web a échoué (vérifiez la connexion) ou aucun résultat pertinent n’a été trouvé. Essayez avec le nom du domaine et le millésime, ou collez l’adresse de la page.");
    }
    let items: Vec<Value> = results
        .iter()
        .map(|r| json!({ "title": r.title, "url": r.url, "snippet": r.snippet, "source": r.source }))
        .collect();
    json!({ "results": items, "engine": engine }).to_string()
}

// ---------------------------------------------------------------------------
// Téléchargement (curl.exe puis repli PowerShell)
// ---------------------------------------------------------------------------

fn download_error_message(e: &DownloadError) -> String {
    match e {
        DownloadError::Http(404) => "Page introuvable (404).".to_string(),
        DownloadError::Http(401) | DownloadError::Http(403) => {
            "Accès refusé par le site (403). Il bloque peut-être les requêtes automatiques.".to_string()
        }
        DownloadError::Http(429) => "Le site limite les requêtes (429). Réessayez dans un instant.".to_string(),
        DownloadError::Http(code) if *code >= 500 => {
            format!("Le site a renvoyé une erreur ({}). Réessayez plus tard.", code)
        }
        DownloadError::Http(code) if *code >= 400 => format!("Le site a renvoyé une erreur HTTP ({}).", code),
        DownloadError::Http(code) => format!("Le site a renvoyé une réponse inattendue ({}).", code),
        DownloadError::TooLarge => "La page est trop volumineuse (plus d’1 Mo).".to_string(),
        DownloadError::Network => {
            "Impossible de joindre ce site (vérifiez la connexion ou l’adresse).".to_string()
        }
    }
}

#[cfg(target_os = "windows")]
fn curl_program() -> &'static str { "curl.exe" }
#[cfg(not(target_os = "windows"))]
fn curl_program() -> &'static str { "curl" }

#[cfg(target_os = "windows")]
fn hide_window(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
}
#[cfg(not(target_os = "windows"))]
fn hide_window(_cmd: &mut Command) {}

fn download(url: &str, timeout_secs: u64) -> Result<Downloaded, DownloadError> {
    match curl_download(url, timeout_secs) {
        Ok(page) => Ok(page),
        // Page trop lourde : inutile de la retélécharger avec PowerShell.
        Err(DownloadError::TooLarge) => Err(DownloadError::TooLarge),
        // curl absent, en échec réseau ou refusé : on retente avec Invoke-WebRequest.
        Err(first_error) => match powershell_download(url, timeout_secs) {
            Ok(page) => Ok(page),
            Err(DownloadError::Http(code)) => Err(DownloadError::Http(code)),
            Err(_) => Err(first_error),
        },
    }
}

fn curl_download(url: &str, timeout_secs: u64) -> Result<Downloaded, DownloadError> {
    let write_out = "\\n__WM_META__%{http_code}\\n%{url_effective}\\n%{content_type}";
    let mut cmd = Command::new(curl_program());
    // Arguments séparés, jamais de shell : l'URL est passée après « -- ».
    cmd.arg("-L")
        .arg("--fail")
        .arg("--silent")
        .arg("--show-error")
        .arg("--max-time").arg(timeout_secs.to_string())
        .arg("--max-filesize").arg(MAX_BYTES.to_string())
        .arg("-A").arg(USER_AGENT)
        .arg("-H").arg(format!("Accept-Language: {}", ACCEPT_LANGUAGE))
        .arg("--write-out").arg(write_out)
        .arg("--").arg(url);
    hide_window(&mut cmd);
    let out = match cmd.output() {
        Ok(o) => o,
        Err(_) => return Err(DownloadError::Network),
    };

    let stdout = out.stdout;
    let marker_pos = rfind_bytes(&stdout, CURL_META_MARKER);
    let (body_bytes, meta): (&[u8], String) = match marker_pos {
        Some(pos) => (&stdout[..pos], String::from_utf8_lossy(&stdout[pos + CURL_META_MARKER.len()..]).into_owned()),
        None => (&stdout[..], String::new()),
    };
    let mut lines = meta.lines();
    let status = lines.next().and_then(|s| s.trim().parse::<u16>().ok());
    let effective = lines.next().unwrap_or("").trim().to_string();
    let content_type = lines.next().unwrap_or("").trim().to_string();

    if !out.status.success() {
        let code = out.status.code();
        let stderr = String::from_utf8_lossy(&out.stderr).to_ascii_lowercase();
        if code == Some(63) || stderr.contains("maximum file size") || stderr.contains("filesize") {
            return Err(DownloadError::TooLarge);
        }
        if let Some(s) = status {
            if s >= 400 {
                return Err(DownloadError::Http(s));
            }
        }
        return Err(DownloadError::Network);
    }
    if let Some(s) = status {
        if s >= 400 {
            return Err(DownloadError::Http(s));
        }
    }

    let body_bytes = &body_bytes[..body_bytes.len().min(MAX_BYTES)];
    let body = decode_html(body_bytes, &content_type);
    let _ = content_type;
    Ok(Downloaded {
        body,
        final_url: if effective.is_empty() { url.to_string() } else { effective },
    })
}

// Script ASCII pur (Windows PowerShell 5.1 le lit sans BOM). La page est renvoyée
// en base64 UTF-8 pour éviter tout problème d'encodage de la console.
const PS_DOWNLOAD_SCRIPT: &str = r#"$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
try {
  $r = Invoke-WebRequest -UseBasicParsing -Uri __URL__ -UserAgent __UA__ -Headers @{ 'Accept-Language' = 'fr-FR,fr;q=0.9,en;q=0.6' } -TimeoutSec __TIMEOUT__
  $code = 0
  try { $code = [int]$r.StatusCode } catch {}
  $final = ''
  try { $final = [string]$r.BaseResponse.ResponseUri.AbsoluteUri } catch {}
  if (-not $final) { try { $final = [string]$r.BaseResponse.RequestMessage.RequestUri.AbsoluteUri } catch {} }
  $ct = ''
  try { $ct = [string]$r.Headers['Content-Type'] } catch {}
  $ct = $ct -replace "[\r\n]+", ' '
  $final = $final -replace "[\r\n]+", ' '
  $content = $r.Content
  if ($content -is [byte[]]) { $html = [Text.Encoding]::UTF8.GetString($content) } else { $html = [string]$content }
  if ($html.Length -gt __MAX__) { $html = $html.Substring(0, __MAX__) }
  $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($html))
  [Console]::Out.Write("__WM_PS_OK__`n" + $code + "`n" + $final + "`n" + $ct + "`n" + $b64)
} catch {
  $resp = $_.Exception.Response
  if ($resp -ne $null) {
    $code = 0
    try { $code = [int]$resp.StatusCode } catch {}
    $final = ''
    try { $final = [string]$resp.ResponseUri.AbsoluteUri } catch {}
    $final = $final -replace "[\r\n]+", ' '
    [Console]::Out.Write("__WM_PS_HTTP__`n" + $code + "`n" + $final)
  } else {
    $msg = [string]$_.Exception.Message
    $msg = $msg -replace "[\r\n]+", ' '
    [Console]::Out.Write("__WM_PS_ERR__`n" + $msg)
  }
}"#;

fn build_ps_script(url: &str, timeout_secs: u64) -> String {
    // L'URL est remplacée en dernier : son contenu n'est jamais réinterprété.
    PS_DOWNLOAD_SCRIPT
        .replace("__TIMEOUT__", &timeout_secs.to_string())
        .replace("__MAX__", &MAX_BYTES.to_string())
        .replace("__UA__", &ps_quote(USER_AGENT))
        .replace("__URL__", &ps_quote(url))
}

// Chaîne littérale PowerShell : '...' avec les apostrophes doublées.
fn ps_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

fn powershell_download(url: &str, timeout_secs: u64) -> Result<Downloaded, DownloadError> {
    let script = build_ps_script(url, timeout_secs);
    let mut cmd = Command::new("powershell.exe");
    cmd.arg("-NoProfile").arg("-ExecutionPolicy").arg("Bypass").arg("-Command").arg(&script);
    hide_window(&mut cmd);
    let out = match cmd.output() {
        Ok(o) => o,
        Err(_) => return Err(DownloadError::Network),
    };
    if !out.status.success() {
        return Err(DownloadError::Network);
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut lines = text.lines();
    match lines.next().unwrap_or("").trim() {
        "__WM_PS_OK__" => {
            let code = lines.next().and_then(|s| s.trim().parse::<u16>().ok()).unwrap_or(0);
            if code >= 400 {
                return Err(DownloadError::Http(code));
            }
            let final_url = lines.next().unwrap_or("").trim().to_string();
            let content_type = lines.next().unwrap_or("").trim().to_string();
            let b64: String = lines.collect::<Vec<_>>().join("");
            let bytes = base64_decode(&b64).ok_or(DownloadError::Network)?;
            let body = String::from_utf8_lossy(&bytes).into_owned();
            let _ = content_type;
            Ok(Downloaded {
                body: truncate_chars(&body, MAX_BYTES),
                final_url: if final_url.is_empty() { url.to_string() } else { final_url },
            })
        }
        "__WM_PS_HTTP__" => {
            let code = lines.next().and_then(|s| s.trim().parse::<u16>().ok()).unwrap_or(0);
            if code >= 400 { Err(DownloadError::Http(code)) } else { Err(DownloadError::Network) }
        }
        _ => Err(DownloadError::Network),
    }
}

fn base64_decode(s: &str) -> Option<Vec<u8>> {
    fn val(c: u8) -> Option<u8> {
        match c {
            b'A'..=b'Z' => Some(c - b'A'),
            b'a'..=b'z' => Some(c - b'a' + 26),
            b'0'..=b'9' => Some(c - b'0' + 52),
            b'+' | b'-' => Some(62),
            b'/' | b'_' => Some(63),
            _ => None,
        }
    }
    let mut out = Vec::with_capacity(s.len() * 3 / 4);
    let mut acc: u32 = 0;
    let mut bits = 0u32;
    for &c in s.as_bytes() {
        if c == b'=' || c == b'\n' || c == b'\r' || c == b' ' || c == b'\t' {
            continue;
        }
        let v = val(c)? as u32;
        acc = (acc << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    Some(out)
}

fn rfind_bytes(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack.windows(needle.len()).rposition(|w| w == needle)
}

// ---------------------------------------------------------------------------
// Extraction d'une page produit
// ---------------------------------------------------------------------------

fn extract_page(url: &str, page: &Downloaded) -> String {
    let html = page.body.as_str();
    let base = if page.final_url.trim().is_empty() { url } else { page.final_url.as_str() };
    let meta = extract_meta(html);
    let title = extract_title(html);
    let jsonld = extract_jsonld(html);
    let product = jsonld.iter().find(|o| o.get("@type").and_then(Value::as_str) == Some("Product"));

    let product_name = clean_label(product.and_then(|p| p.get("name")).and_then(Value::as_str).unwrap_or(""), 300);
    let og_title = clean_label(&meta_get(&meta, "og:title"), 300);
    let clean_title = clean_label(&title, 400);
    let wine_name = first_nonempty(&[product_name, og_title, clean_title.clone()]);

    let site = first_nonempty(&[
        clean_label(&meta_get(&meta, "og:site_name"), 200),
        clean_label(&meta_get(&meta, "application-name"), 200),
        host_display(base),
    ]);
    let description = first_nonempty(&[
        clean_label(&meta_get(&meta, "description"), 1200),
        clean_label(&meta_get(&meta, "og:description"), 1200),
        clean_label(&meta_get(&meta, "twitter:description"), 1200),
    ]);

    let product_image = clean_label(product.and_then(|p| p.get("image")).and_then(Value::as_str).unwrap_or(""), 2000);
    let image_raw = first_nonempty(&[
        clean_label(&meta_get(&meta, "og:image"), 2000),
        clean_label(&meta_get(&meta, "og:image:secure_url"), 2000),
        clean_label(&meta_get(&meta, "og:image:url"), 2000),
        clean_label(&meta_get(&meta, "twitter:image"), 2000),
        clean_label(&meta_get(&meta, "twitter:image:src"), 2000),
        product_image,
    ]);
    let image = if image_raw.is_empty() { String::new() } else { resolve_url(base, &image_raw) };

    let producer = match product {
        Some(p) => first_nonempty(&[
            clean_label(p.get("brand").and_then(Value::as_str).unwrap_or(""), 300),
            clean_label(p.get("manufacturer").and_then(Value::as_str).unwrap_or(""), 300),
            clean_label(&meta_get(&meta, "product:brand"), 300),
        ]),
        None => clean_label(&meta_get(&meta, "product:brand"), 300),
    };

    let vintage = find_vintage(&wine_name).or_else(|| find_vintage(&clean_title));
    let (price, currency) = extract_price_info(html, &meta, &jsonld);
    let text = truncate_chars(&strip_html(html), MAX_TEXT_CHARS);

    json!({
        "ok": true,
        "url": url,
        "final_url": base,
        "title": title,
        "site": site,
        "description": description,
        "image": image,
        "price": price,
        "currency": currency,
        "wine_name": wine_name,
        "producer": producer,
        "vintage": vintage,
        "text": text,
        "jsonld": jsonld,
    })
    .to_string()
}

fn meta_get(meta: &HashMap<String, String>, key: &str) -> String {
    meta.get(&key.to_ascii_lowercase()).map(|s| normalize_ws(s)).unwrap_or_default()
}

fn first_nonempty(items: &[String]) -> String {
    items
        .iter()
        .map(|s| s.trim())
        .find(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_default()
}

fn clean_label(s: &str, max_chars: usize) -> String {
    truncate_chars(&normalize_ws(s), max_chars)
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        s.to_string()
    } else {
        s.chars().take(max_chars).collect()
    }
}

// ---------------------------------------------------------------------------
// URL
// ---------------------------------------------------------------------------

/// Valide et normalise une URL http(s). Le schéma est mis en minuscules,
/// le reste de l'adresse est conservé tel quel.
fn normalize_url(raw: &str) -> Result<String, &'static str> {
    let s = raw.trim();
    if s.is_empty() {
        return Err("Indiquez l’adresse de la page à importer.");
    }
    let lower = s.to_ascii_lowercase();
    let scheme_len = if lower.starts_with("http://") {
        7
    } else if lower.starts_with("https://") {
        8
    } else {
        return Err("Seules les adresses http et https sont acceptées.");
    };
    let invalid = "Adresse web invalide (exemple : https://www.exemple.fr/vin).";
    if s.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(invalid);
    }
    let rest = &s[scheme_len..];
    let authority_end = rest.find(|c| matches!(c, '/' | '?' | '#')).unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    let host_port = authority.rsplit('@').next().unwrap_or(authority);
    let host = if host_port.starts_with('[') {
        match host_port.find(']') {
            Some(i) => &host_port[..=i],
            None => "",
        }
    } else {
        host_port.split(':').next().unwrap_or("")
    };
    if host.is_empty() {
        return Err(invalid);
    }
    Ok(format!("{}{}", &lower[..scheme_len], rest))
}

fn split_scheme(url: &str) -> Option<(String, &str)> {
    let idx = url.find("://")?;
    let scheme = &url[..idx];
    if scheme.is_empty()
        || !scheme
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'))
    {
        return None;
    }
    Some((scheme.to_ascii_lowercase(), &url[idx + 3..]))
}

/// Transforme une URL relative (og:image, lien) en URL absolue par rapport à la page.
fn resolve_url(base: &str, href: &str) -> String {
    let decoded = decode_entities(href.trim());
    let h = decoded.trim();
    if h.is_empty() {
        return String::new();
    }
    let lower = h.to_ascii_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        return h.to_string();
    }
    let (scheme, rest) = match split_scheme(base.trim()) {
        Some(x) => x,
        None => return h.to_string(),
    };
    if h.starts_with("//") {
        return format!("{}:{}", scheme, h);
    }
    let host_end = rest.find(|c| matches!(c, '/' | '?' | '#')).unwrap_or(rest.len());
    let authority = &rest[..host_end];
    if h.starts_with('/') {
        return format!("{}://{}{}", scheme, authority, h);
    }
    if h.starts_with('?') {
        let path_end = rest.find(|c| matches!(c, '?' | '#')).unwrap_or(rest.len());
        return format!("{}://{}{}{}", scheme, authority, &rest[host_end..path_end], h);
    }
    if h.starts_with('#') {
        let cut = rest.find('#').unwrap_or(rest.len());
        return format!("{}://{}{}", scheme, &rest[..cut], h);
    }
    let path_end = rest.find(|c| matches!(c, '?' | '#')).unwrap_or(rest.len());
    let path = &rest[..path_end];
    match path.rfind('/') {
        Some(i) if i >= host_end => format!("{}://{}{}", scheme, &path[..=i], h),
        _ => format!("{}://{}/{}", scheme, authority, h),
    }
}

fn host_from_url(url: &str) -> String {
    let (_, rest) = match split_scheme(url.trim()) {
        Some(x) => x,
        None => return String::new(),
    };
    let end = rest.find(|c| matches!(c, '/' | '?' | '#')).unwrap_or(rest.len());
    let authority = &rest[..end];
    let host_port = authority.rsplit('@').next().unwrap_or(authority);
    let host = if host_port.starts_with('[') {
        match host_port.find(']') {
            Some(i) => &host_port[..=i],
            None => host_port,
        }
    } else {
        host_port.split(':').next().unwrap_or(host_port)
    };
    host.trim_end_matches('.').to_ascii_lowercase()
}

fn host_display(url: &str) -> String {
    let host = host_from_url(url);
    host.strip_prefix("www.").unwrap_or(&host).to_string()
}

fn percent_decode(input: &str, plus_as_space: bool) -> String {
    fn hex(b: u8) -> Option<u8> {
        match b {
            b'0'..=b'9' => Some(b - b'0'),
            b'a'..=b'f' => Some(b - b'a' + 10),
            b'A'..=b'F' => Some(b - b'A' + 10),
            _ => None,
        }
    }
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                out.push(h * 16 + l);
                i += 3;
                continue;
            }
        }
        if bytes[i] == b'+' && plus_as_space {
            out.push(b' ');
        } else {
            out.push(bytes[i]);
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Encodage pour une query string (espaces en %20, UTF-8).
fn url_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 3);
    for b in s.as_bytes() {
        match *b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(*b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Encodage des pages et entités HTML
// ---------------------------------------------------------------------------

fn decode_html(bytes: &[u8], content_type: &str) -> String {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(&bytes[3..]).into_owned();
    }
    if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        let le = bytes[0] == 0xFF;
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| if le { u16::from_le_bytes([c[0], c[1]]) } else { u16::from_be_bytes([c[0], c[1]]) })
            .collect();
        return String::from_utf16_lossy(&units);
    }
    let header_cs = charset_from_content_type(content_type);
    let head_len = bytes.len().min(8192);
    let head = String::from_utf8_lossy(&bytes[..head_len]).to_ascii_lowercase();
    let meta_cs = charset_from_meta(&head);
    let cs = header_cs.or(meta_cs).unwrap_or_else(|| "utf-8".to_string());
    decode_with_charset(bytes, &cs)
}

fn charset_from_content_type(content_type: &str) -> Option<String> {
    charset_from_meta(&content_type.to_ascii_lowercase())
}

fn charset_from_meta(lower: &str) -> Option<String> {
    let mut from = 0;
    while let Some(rel) = lower[from..].find("charset=") {
        let start = from + rel + "charset=".len();
        let rest = lower[start..].trim_start_matches(|c: char| c.is_whitespace() || c == '"' || c == '\'');
        let end = rest
            .find(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')))
            .unwrap_or(rest.len());
        let cs = &rest[..end];
        if !cs.is_empty() {
            return Some(cs.to_string());
        }
        from = start;
        if from >= lower.len() {
            break;
        }
    }
    None
}

fn decode_with_charset(bytes: &[u8], cs: &str) -> String {
    match cs.trim().to_ascii_lowercase().as_str() {
        "utf-8" | "utf8" | "unicode-1-1-utf-8" => String::from_utf8_lossy(bytes).into_owned(),
        "iso-8859-1" | "iso8859-1" | "iso_8859-1" | "latin1" | "latin-1" | "l1"
        | "windows-1252" | "cp1252" | "x-cp1252" | "us-ascii" | "ascii" => decode_cp1252(bytes),
        "utf-16" | "utf-16le" => {
            let units: Vec<u16> = bytes.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
            String::from_utf16_lossy(&units)
        }
        "utf-16be" => {
            let units: Vec<u16> = bytes.chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
            String::from_utf16_lossy(&units)
        }
        _ => String::from_utf8_lossy(bytes).into_owned(),
    }
}

fn decode_cp1252(bytes: &[u8]) -> String {
    bytes.iter().map(|&b| cp1252_char(b)).collect()
}

fn cp1252_char(b: u8) -> char {
    match b {
        0x80 => '\u{20AC}', 0x82 => '\u{201A}', 0x83 => '\u{0192}', 0x84 => '\u{201E}',
        0x85 => '\u{2026}', 0x86 => '\u{2020}', 0x87 => '\u{2021}', 0x88 => '\u{02C6}',
        0x89 => '\u{2030}', 0x8A => '\u{0160}', 0x8B => '\u{2039}', 0x8C => '\u{0152}',
        0x8E => '\u{017D}', 0x91 => '\u{2018}', 0x92 => '\u{2019}', 0x93 => '\u{201C}',
        0x94 => '\u{201D}', 0x95 => '\u{2022}', 0x96 => '\u{2013}', 0x97 => '\u{2014}',
        0x98 => '\u{02DC}', 0x99 => '\u{2122}', 0x9A => '\u{0161}', 0x9B => '\u{203A}',
        0x9C => '\u{0153}', 0x9E => '\u{017E}', 0x9F => '\u{0178}',
        _ => char::from(b),
    }
}

fn decode_entities(s: &str) -> String {
    if !s.contains('&') {
        return s.to_string();
    }
    let bytes = s.as_bytes();
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while i < s.len() {
        if bytes[i] == b'&' {
            if let Some(rel) = s[i..].find(';') {
                let semi = i + rel;
                let ent = &s[i + 1..semi];
                if ent.len() >= 2
                    && ent.len() <= 32
                    && !ent.contains(|c: char| c.is_whitespace() || c == '&' || c == '<' || c == '>')
                {
                    let decoded: Option<String> = if let Some(num) = ent.strip_prefix('#') {
                        let n = if let Some(hex) = num.strip_prefix('x').or_else(|| num.strip_prefix('X')) {
                            u32::from_str_radix(hex, 16).ok()
                        } else {
                            num.parse::<u32>().ok()
                        };
                        n.and_then(numeric_entity_char).map(|c| c.to_string())
                    } else {
                        named_entity(ent).map(|c| c.to_string())
                    };
                    if let Some(d) = decoded {
                        out.push_str(&d);
                        i = semi + 1;
                        continue;
                    }
                }
            }
        }
        let ch = s[i..].chars().next().unwrap_or('\u{FFFD}');
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn numeric_entity_char(n: u32) -> Option<char> {
    if n == 0 {
        return Some('\u{FFFD}');
    }
    if (0x80..=0x9F).contains(&n) {
        return Some(cp1252_char(n as u8));
    }
    char::from_u32(n)
}

fn named_entity(name: &str) -> Option<&'static str> {
    match name {
        "amp" => Some("&"),
        "lt" => Some("<"),
        "gt" => Some(">"),
        "quot" => Some("\""),
        "apos" => Some("'"),
        "nbsp" | "ensp" | "emsp" | "thinsp" => Some("\u{a0}"),
        "ndash" => Some("\u{2013}"),
        "mdash" => Some("\u{2014}"),
        "hellip" => Some("\u{2026}"),
        "lsquo" => Some("\u{2018}"),
        "rsquo" => Some("\u{2019}"),
        "ldquo" => Some("\u{201C}"),
        "rdquo" => Some("\u{201D}"),
        "laquo" => Some("\u{AB}"),
        "raquo" => Some("\u{BB}"),
        "copy" => Some("\u{A9}"),
        "reg" => Some("\u{AE}"),
        "trade" => Some("\u{2122}"),
        "euro" => Some("\u{20AC}"),
        "pound" => Some("\u{A3}"),
        "yen" => Some("\u{A5}"),
        "cent" => Some("\u{A2}"),
        "deg" => Some("\u{B0}"),
        "middot" => Some("\u{B7}"),
        "bull" => Some("\u{2022}"),
        "times" => Some("\u{D7}"),
        "divide" => Some("\u{F7}"),
        "plusmn" => Some("\u{B1}"),
        "frac12" => Some("\u{BD}"),
        "frac14" => Some("\u{BC}"),
        "frac34" => Some("\u{BE}"),
        "sup2" => Some("\u{B2}"),
        "sup3" => Some("\u{B3}"),
        "micro" => Some("\u{B5}"),
        "sect" => Some("\u{A7}"),
        "para" => Some("\u{B6}"),
        "dagger" => Some("\u{2020}"),
        "Dagger" => Some("\u{2021}"),
        "permil" => Some("\u{2030}"),
        "OElig" => Some("\u{152}"),
        "oelig" => Some("\u{153}"),
        "Scaron" => Some("\u{160}"),
        "scaron" => Some("\u{161}"),
        "Yuml" => Some("\u{178}"),
        "Zcaron" => Some("\u{17D}"),
        "zcaron" => Some("\u{17E}"),
        "fnof" => Some("\u{192}"),
        "circ" => Some("\u{2C6}"),
        "tilde" => Some("\u{2DC}"),
        "Agrave" => Some("\u{C0}"), "Aacute" => Some("\u{C1}"), "Acirc" => Some("\u{C2}"),
        "Atilde" => Some("\u{C3}"), "Auml" => Some("\u{C4}"), "Aring" => Some("\u{C5}"),
        "AElig" => Some("\u{C6}"), "Ccedil" => Some("\u{C7}"), "Egrave" => Some("\u{C8}"),
        "Eacute" => Some("\u{C9}"), "Ecirc" => Some("\u{CA}"), "Euml" => Some("\u{CB}"),
        "Igrave" => Some("\u{CC}"), "Iacute" => Some("\u{CD}"), "Icirc" => Some("\u{CE}"),
        "Iuml" => Some("\u{CF}"), "ETH" => Some("\u{D0}"), "Ntilde" => Some("\u{D1}"),
        "Ograve" => Some("\u{D2}"), "Oacute" => Some("\u{D3}"), "Ocirc" => Some("\u{D4}"),
        "Otilde" => Some("\u{D5}"), "Ouml" => Some("\u{D6}"), "Oslash" => Some("\u{D8}"),
        "Ugrave" => Some("\u{D9}"), "Uacute" => Some("\u{DA}"), "Ucirc" => Some("\u{DB}"),
        "Uuml" => Some("\u{DC}"), "Yacute" => Some("\u{DD}"), "THORN" => Some("\u{DE}"),
        "szlig" => Some("\u{DF}"),
        "agrave" => Some("\u{E0}"), "aacute" => Some("\u{E1}"), "acirc" => Some("\u{E2}"),
        "atilde" => Some("\u{E3}"), "auml" => Some("\u{E4}"), "aring" => Some("\u{E5}"),
        "aelig" => Some("\u{E6}"), "ccedil" => Some("\u{E7}"), "egrave" => Some("\u{E8}"),
        "eacute" => Some("\u{E9}"), "ecirc" => Some("\u{EA}"), "euml" => Some("\u{EB}"),
        "igrave" => Some("\u{EC}"), "iacute" => Some("\u{ED}"), "icirc" => Some("\u{EE}"),
        "iuml" => Some("\u{EF}"), "eth" => Some("\u{F0}"), "ntilde" => Some("\u{F1}"),
        "ograve" => Some("\u{F2}"), "oacute" => Some("\u{F3}"), "ocirc" => Some("\u{F4}"),
        "otilde" => Some("\u{F5}"), "ouml" => Some("\u{F6}"), "oslash" => Some("\u{F8}"),
        "ugrave" => Some("\u{F9}"), "uacute" => Some("\u{FA}"), "ucirc" => Some("\u{FB}"),
        "uuml" => Some("\u{FC}"), "yacute" => Some("\u{FD}"), "yuml" => Some("\u{FF}"),
        "thorn" => Some("\u{FE}"), "Alpha" => Some("\u{391}"), "Beta" => Some("\u{392}"),
        "Gamma" => Some("\u{393}"), "Delta" => Some("\u{394}"), "Omega" => Some("\u{3A9}"),
        "alpha" => Some("\u{3B1}"), "beta" => Some("\u{3B2}"), "gamma" => Some("\u{3B3}"),
        "delta" => Some("\u{3B4}"), "omega" => Some("\u{3C9}"),
        _ => None,
    }
}

fn normalize_ws(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut pending_space = false;
    for ch in s.chars() {
        if ch.is_whitespace() || ch == '\u{200B}' || ch == '\u{FEFF}' {
            if !out.is_empty() {
                pending_space = true;
            }
        } else {
            if pending_space {
                out.push(' ');
                pending_space = false;
            }
            out.push(ch);
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Analyse HTML (balises, attributs, texte visible)
// ---------------------------------------------------------------------------

fn find_ci(haystack: &str, needle: &str, from: usize) -> Option<usize> {
    let h = haystack.as_bytes();
    let n = needle.as_bytes();
    if n.is_empty() {
        return if from <= h.len() { Some(from) } else { None };
    }
    if from >= h.len() || h.len() - from < n.len() {
        return None;
    }
    let first = n[0].to_ascii_lowercase();
    let last_start = h.len() - n.len();
    let mut i = from;
    while i <= last_start {
        if h[i].to_ascii_lowercase() == first
            && h[i..i + n.len()]
                .iter()
                .zip(n.iter())
                .all(|(a, b)| a.to_ascii_lowercase() == b.to_ascii_lowercase())
        {
            return Some(i);
        }
        i += 1;
    }
    None
}

fn tag_name_at(html: &str, lt: usize) -> Option<(String, usize)> {
    let b = html.as_bytes();
    if lt >= b.len() || b[lt] != b'<' || lt + 1 >= b.len() || !b[lt + 1].is_ascii_alphabetic() {
        return None;
    }
    let mut i = lt + 1;
    while i < b.len() && (b[i].is_ascii_alphanumeric() || matches!(b[i], b'-' | b':' | b'_')) {
        i += 1;
    }
    Some((html[lt + 1..i].to_ascii_lowercase(), i))
}

// Indice du « > » fermant la balise, en respectant les valeurs entre guillemets.
fn find_tag_end(html: &str, lt: usize) -> Option<usize> {
    let b = html.as_bytes();
    let mut quote: Option<u8> = None;
    let mut i = lt + 1;
    while i < b.len() {
        let c = b[i];
        match quote {
            Some(q) if c == q => quote = None,
            Some(_) => {}
            None if c == b'"' || c == b'\'' => quote = Some(c),
            None if c == b'>' => return Some(i),
            _ => {}
        }
        i += 1;
    }
    None
}

fn name_boundary(html: &str, after: usize) -> bool {
    match html.as_bytes().get(after) {
        None => true,
        Some(b) => b.is_ascii_whitespace() || matches!(b, b'>' | b'/'),
    }
}

fn parse_tag_attrs(tag: &str) -> Vec<(String, String)> {
    let b = tag.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    if b.first() == Some(&b'<') {
        i = 1;
        while i < b.len() && !b[i].is_ascii_whitespace() && !matches!(b[i], b'>' | b'/') {
            i += 1;
        }
    }
    while i < b.len() {
        while i < b.len() && (b[i].is_ascii_whitespace() || b[i] == b'/') {
            i += 1;
        }
        if i >= b.len() || b[i] == b'>' {
            break;
        }
        let name_start = i;
        while i < b.len() && !b[i].is_ascii_whitespace() && !matches!(b[i], b'=' | b'>' | b'/') {
            i += 1;
        }
        if i == name_start {
            i += 1;
            continue;
        }
        let name = tag[name_start..i].to_ascii_lowercase();
        while i < b.len() && b[i].is_ascii_whitespace() {
            i += 1;
        }
        let mut value = String::new();
        if i < b.len() && b[i] == b'=' {
            i += 1;
            while i < b.len() && b[i].is_ascii_whitespace() {
                i += 1;
            }
            if i < b.len() && (b[i] == b'"' || b[i] == b'\'') {
                let q = b[i];
                i += 1;
                let vs = i;
                while i < b.len() && b[i] != q {
                    i += 1;
                }
                value = decode_entities(&tag[vs..i]);
                if i < b.len() {
                    i += 1;
                }
            } else {
                let vs = i;
                while i < b.len() && !b[i].is_ascii_whitespace() && b[i] != b'>' {
                    i += 1;
                }
                value = decode_entities(&tag[vs..i]);
            }
        }
        out.push((name, value));
    }
    out
}

fn attr_value<'a>(attrs: &'a [(String, String)], key: &str) -> Option<&'a str> {
    attrs
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(key))
        .map(|(_, v)| v.as_str())
}

fn has_class(attrs: &[(String, String)], class: &str) -> bool {
    attr_value(attrs, "class")
        .map(|c| c.split_whitespace().any(|w| w.eq_ignore_ascii_case(class)))
        .unwrap_or(false)
}

fn is_block_tag(name: &str) -> bool {
    matches!(
        name,
        "p" | "div" | "section" | "article" | "main" | "header" | "footer" | "nav" | "aside"
            | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "ul" | "ol" | "li" | "dl" | "dt" | "dd"
            | "table" | "thead" | "tbody" | "tfoot" | "tr" | "td" | "th" | "caption"
            | "blockquote" | "pre" | "figure" | "figcaption" | "form" | "fieldset" | "legend"
            | "address" | "details" | "summary" | "option" | "select" | "textarea"
            | "br" | "hr"
    )
}

fn push_separator(out: &mut String) {
    if !out.is_empty() {
        out.push(' ');
    }
}

/// Texte visible : retire commentaires, script/style/noscript/svg/template/head,
/// toutes les balises, décode les entités et normalise les espaces.
fn strip_html(html: &str) -> String {
    let b = html.as_bytes();
    let mut out = String::with_capacity(html.len().min(65_536));
    let mut i = 0;
    while i < html.len() {
        if b[i] == b'<' {
            if html[i..].starts_with("<!--") {
                match html[i + 4..].find("-->") {
                    Some(rel) => {
                        i = i + 4 + rel + 3;
                        push_separator(&mut out);
                        continue;
                    }
                    None => break,
                }
            }
            if let Some((name, _)) = tag_name_at(html, i) {
                if let Some(gt) = find_tag_end(html, i) {
                    if matches!(name.as_str(), "script" | "style" | "noscript" | "svg" | "template" | "head") {
                        let close_needle = format!("</{}", name);
                        match find_ci(html, &close_needle, gt + 1) {
                            Some(rel) => match find_tag_end(html, rel) {
                                Some(cgt) => i = cgt + 1,
                                None => i = html.len(),
                            },
                            None => {
                                if name == "head" {
                                    // Page mal formée : on ignore seulement la balise ouvrante.
                                    i = gt + 1;
                                } else {
                                    i = html.len();
                                }
                            }
                        }
                        push_separator(&mut out);
                        continue;
                    }
                    if is_block_tag(&name) {
                        push_separator(&mut out);
                    }
                    i = gt + 1;
                    continue;
                }
            }
            // Balise fermante : </p>, </div>... (les balises de bloc séparent les mots).
            if b.get(i + 1) == Some(&b'/') {
                if let Some(gt) = find_tag_end(html, i) {
                    let name: String = html[i + 2..gt]
                        .trim_start()
                        .chars()
                        .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | ':' | '_'))
                        .collect::<String>()
                        .to_ascii_lowercase();
                    if is_block_tag(&name) {
                        push_separator(&mut out);
                    }
                    i = gt + 1;
                    continue;
                }
            }
            if html[i..].starts_with("<!") || html[i..].starts_with("<?") {
                match find_tag_end(html, i) {
                    Some(gt) => {
                        i = gt + 1;
                        continue;
                    }
                    None => break,
                }
            }
        }
        let ch = html[i..].chars().next().unwrap_or('\u{FFFD}');
        out.push(ch);
        i += ch.len_utf8();
    }
    normalize_ws(&decode_entities(&out))
}

fn extract_title(html: &str) -> String {
    let mut from = 0;
    while let Some(rel) = find_ci(html, "<title", from) {
        let after = rel + 6;
        if !name_boundary(html, after) {
            from = after;
            continue;
        }
        if let Some(gt) = find_tag_end(html, rel) {
            let close = find_ci(html, "</title", gt + 1).unwrap_or(html.len());
            return clean_label(&strip_html(&html[gt + 1..close]), 400);
        }
        break;
    }
    String::new()
}

/// Attributs meta indexés par name / property / itemprop (en minuscules).
/// La première valeur non vide l'emporte (ex. og:image avant og:image:width).
fn extract_meta(html: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut from = 0;
    while let Some(rel) = find_ci(html, "<meta", from) {
        let after = rel + 5;
        if !name_boundary(html, after) {
            from = after;
            continue;
        }
        let gt = match find_tag_end(html, rel) {
            Some(g) => g,
            None => break,
        };
        from = gt + 1;
        let attrs = parse_tag_attrs(&html[rel..=gt]);
        let key = attr_value(&attrs, "name")
            .or_else(|| attr_value(&attrs, "property"))
            .or_else(|| attr_value(&attrs, "itemprop"))
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        let content = attr_value(&attrs, "content").unwrap_or("").trim().to_string();
        if !key.is_empty() && !content.is_empty() {
            map.entry(key).or_insert(content);
        }
    }
    map
}

/// Cherche un élément portant itemprop (meta content, span/div avec content
/// ou texte interne). Sert de repli pour les prix en microdonnées.
fn extract_itemprop(html: &str, prop: &str) -> Option<String> {
    let mut from = 0;
    while let Some(rel) = find_ci(html, "<", from) {
        from = rel + 1;
        if html[rel..].starts_with("<!--") {
            match html[rel + 4..].find("-->") {
                Some(r) => {
                    from = rel + 4 + r + 3;
                    continue;
                }
                None => break,
            }
        }
        let (name, _) = match tag_name_at(html, rel) {
            Some(x) => x,
            None => continue,
        };
        let gt = match find_tag_end(html, rel) {
            Some(g) => g,
            None => break,
        };
        from = gt + 1;
        let attrs = parse_tag_attrs(&html[rel..=gt]);
        let matches = attr_value(&attrs, "itemprop")
            .map(|v| v.split_whitespace().any(|p| p.eq_ignore_ascii_case(prop)))
            .unwrap_or(false);
        if !matches {
            continue;
        }
        if let Some(c) = attr_value(&attrs, "content") {
            let c = c.trim();
            if !c.is_empty() {
                return Some(c.to_string());
            }
        }
        if name == "meta" {
            continue;
        }
        let close = find_ci(html, &format!("</{}", name), gt + 1).unwrap_or(html.len());
        let inner = clean_label(&strip_html(&html[gt + 1..close]), 120);
        if !inner.is_empty() {
            return Some(inner);
        }
    }
    None
}

// ---------------------------------------------------------------------------
// JSON-LD (Product, Offer, BreadcrumbList, AggregateRating)
// ---------------------------------------------------------------------------

fn extract_jsonld(html: &str) -> Vec<Value> {
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(rel) = find_ci(html, "<script", from) {
        let after = rel + 7;
        if !name_boundary(html, after) {
            from = after;
            continue;
        }
        let gt = match find_tag_end(html, rel) {
            Some(g) => g,
            None => break,
        };
        let attrs = parse_tag_attrs(&html[rel..=gt]);
        let is_jsonld = attr_value(&attrs, "type")
            .map(|t| {
                t.split(';')
                    .next()
                    .unwrap_or("")
                    .trim()
                    .eq_ignore_ascii_case("application/ld+json")
            })
            .unwrap_or(false);
        let close = match find_ci(html, "</script", gt + 1) {
            Some(c) => c,
            None => html.len(),
        };
        from = match find_tag_end(html, close) {
            Some(cgt) => cgt + 1,
            None => html.len(),
        };
        if !is_jsonld {
            continue;
        }
        let mut raw = html[gt + 1..close].trim().trim_start_matches('\u{FEFF}');
        if let Some(stripped) = raw.strip_prefix("<!--") {
            raw = stripped.trim();
        }
        if let Some(stripped) = raw.strip_suffix("-->") {
            raw = stripped.trim();
        }
        let cleaned = raw.replace("<![CDATA[", "").replace("]]>", "");
        let raw_trim = cleaned.trim();
        let parsed = serde_json::from_str::<Value>(raw_trim)
            .or_else(|_| serde_json::from_str::<Value>(decode_entities(raw_trim).trim()));
        if let Ok(value) = parsed {
            collect_jsonld(&value, &mut out);
        }
        if out.len() >= 30 {
            break;
        }
    }
    out.truncate(30);
    out
}

fn jsonld_types(map: &Map<String, Value>) -> Vec<String> {
    let raw: Vec<&str> = match map.get("@type") {
        Some(Value::String(s)) => vec![s.as_str()],
        Some(Value::Array(items)) => items.iter().filter_map(Value::as_str).collect(),
        _ => Vec::new(),
    };
    raw.into_iter()
        .map(|t| {
            let t = t.trim();
            let short = t.rsplit(|c| c == '/' || c == ':' || c == '#').next().unwrap_or(t);
            short.to_ascii_lowercase()
        })
        .collect()
}

fn collect_jsonld(value: &Value, out: &mut Vec<Value>) {
    if out.len() >= 30 {
        return;
    }
    match value {
        Value::Array(items) => {
            for item in items {
                collect_jsonld(item, out);
                if out.len() >= 30 {
                    break;
                }
            }
        }
        Value::Object(map) => {
            let types = jsonld_types(map);
            let kind = types.iter().find_map(|t| match t.as_str() {
                "product" => Some("Product"),
                "breadcrumblist" => Some("BreadcrumbList"),
                "aggregateoffer" => Some("AggregateOffer"),
                "offer" => Some("Offer"),
                "aggregaterating" => Some("AggregateRating"),
                _ => None,
            });
            if let Some(kind) = kind {
                out.push(simplify_jsonld_node(map, kind));
                return;
            }
            // Types englobants (WebPage, ItemList, @graph...) : on descend.
            for (k, v) in map {
                if k == "@context" {
                    continue;
                }
                collect_jsonld(v, out);
                if out.len() >= 30 {
                    break;
                }
            }
        }
        _ => {}
    }
}

fn simplify_jsonld_node(map: &Map<String, Value>, kind: &str) -> Value {
    match kind {
        "Product" => simplify_product(map),
        "BreadcrumbList" => simplify_breadcrumb(map),
        "AggregateRating" => simplify_rating(map),
        _ => simplify_offer(map, kind),
    }
}

fn simplify_product(map: &Map<String, Value>) -> Value {
    let mut o = Map::new();
    o.insert("@type".into(), json!("Product"));
    for key in ["name", "description", "sku", "mpn", "gtin13", "gtin12", "gtin", "category", "url"] {
        if let Some(v) = scalar_string(map.get(key)) {
            o.insert(key.into(), Value::String(truncate_chars(&v, 1000)));
        }
    }
    if let Some(img) = image_url(map.get("image")) {
        o.insert("image".into(), Value::String(img));
    }
    if let Some(b) = entity_name(map.get("brand")) {
        o.insert("brand".into(), Value::String(b));
    }
    if let Some(m) = entity_name(map.get("manufacturer")) {
        o.insert("manufacturer".into(), Value::String(m));
    }
    if let Some(offers) = map.get("offers") {
        let list = simplify_offers(offers);
        if !list.is_empty() {
            o.insert("offers".into(), Value::Array(list));
        }
    }
    if let Some(rating) = map.get("aggregateRating").and_then(Value::as_object) {
        o.insert("aggregateRating".into(), simplify_rating(rating));
    }
    Value::Object(o)
}

fn simplify_offers(value: &Value) -> Vec<Value> {
    let mut out = Vec::new();
    match value {
        Value::Array(items) => {
            for item in items {
                if let Some(m) = item.as_object() {
                    out.push(simplify_offer(m, "Offer"));
                }
            }
        }
        Value::Object(m) => {
            if let Some(Value::Array(items)) = m.get("offers") {
                for item in items {
                    if let Some(inner) = item.as_object() {
                        out.push(simplify_offer(inner, "Offer"));
                    }
                }
            } else {
                let kind = if jsonld_types(m).iter().any(|t| t == "aggregateoffer") { "AggregateOffer" } else { "Offer" };
                out.push(simplify_offer(m, kind));
            }
        }
        _ => {}
    }
    out
}

fn simplify_offer(map: &Map<String, Value>, default_kind: &str) -> Value {
    let mut o = Map::new();
    let type_name = match map.get("@type") {
        Some(Value::String(s)) if s.to_ascii_lowercase().ends_with("aggregateoffer") => "AggregateOffer",
        _ if default_kind == "AggregateOffer" => "AggregateOffer",
        _ => "Offer",
    };
    o.insert("@type".into(), json!(type_name));
    for key in ["price", "lowPrice", "highPrice"] {
        if let Some(raw) = scalar_string(map.get(key)) {
            let cleaned = clean_price(&raw).unwrap_or_else(|| raw.trim().to_string());
            if !cleaned.is_empty() {
                o.insert(key.into(), Value::String(cleaned));
            }
        }
    }
    if let Some(cur) = scalar_string(map.get("priceCurrency")) {
        let cur = clean_currency(&cur);
        if !cur.is_empty() {
            o.insert("priceCurrency".into(), Value::String(cur));
        }
    }
    if let Some(av) = scalar_string(map.get("availability")) {
        let short = av.rsplit('/').next().unwrap_or(&av).trim().to_string();
        if !short.is_empty() {
            o.insert("availability".into(), Value::String(short));
        }
    }
    for key in ["url", "validFrom", "priceValidUntil"] {
        if let Some(v) = scalar_string(map.get(key)) {
            o.insert(key.into(), Value::String(v));
        }
    }
    if let Some(seller) = entity_name(map.get("seller")) {
        o.insert("seller".into(), Value::String(seller));
    }
    Value::Object(o)
}

fn simplify_rating(map: &Map<String, Value>) -> Value {
    let mut o = Map::new();
    o.insert("@type".into(), json!("AggregateRating"));
    for key in ["ratingValue", "reviewCount", "ratingCount", "bestRating", "worstRating"] {
        if let Some(v) = scalar_string(map.get(key)) {
            o.insert(key.into(), Value::String(v));
        }
    }
    Value::Object(o)
}

fn simplify_breadcrumb(map: &Map<String, Value>) -> Value {
    let mut o = Map::new();
    o.insert("@type".into(), json!("BreadcrumbList"));
    let mut crumbs = Vec::new();
    let items: Vec<&Value> = match map.get("itemListElement") {
        Some(Value::Array(items)) => items.iter().collect(),
        Some(v) if v.is_object() => vec![v],
        _ => Vec::new(),
    };
    for item in items {
        let m = match item.as_object() {
            Some(m) => m,
            None => continue,
        };
        let mut c = Map::new();
        c.insert("@type".into(), json!("ListItem"));
        if let Some(pos) = m.get("position") {
            c.insert("position".into(), pos.clone());
        }
        let name = scalar_string(m.get("name")).or_else(|| {
            m.get("item").and_then(|i| i.as_object()).and_then(|im| scalar_string(im.get("name")))
        });
        if let Some(n) = name {
            c.insert("name".into(), Value::String(n));
        }
        let url = match m.get("item") {
            Some(Value::String(s)) => Some(s.clone()),
            Some(Value::Object(im)) => scalar_string(im.get("url")).or_else(|| scalar_string(im.get("@id"))),
            _ => None,
        };
        if let Some(u) = url {
            c.insert("item".into(), Value::String(u));
        }
        crumbs.push(Value::Object(c));
        if crumbs.len() >= 20 {
            break;
        }
    }
    if !crumbs.is_empty() {
        o.insert("itemListElement".into(), Value::Array(crumbs));
    }
    Value::Object(o)
}

fn scalar_string(v: Option<&Value>) -> Option<String> {
    match v? {
        Value::String(s) => {
            let t = s.trim();
            if t.is_empty() { None } else { Some(t.to_string()) }
        }
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(b.to_string()),
        _ => None,
    }
}

fn entity_name(v: Option<&Value>) -> Option<String> {
    match v? {
        Value::String(s) => {
            let t = s.trim();
            if t.is_empty() { None } else { Some(clean_label(t, 300)) }
        }
        Value::Object(m) => scalar_string(m.get("name")).map(|s| clean_label(&s, 300)),
        Value::Array(items) => items.iter().find_map(|i| entity_name(Some(i))),
        _ => None,
    }
}

fn image_url(v: Option<&Value>) -> Option<String> {
    match v? {
        Value::String(s) => {
            let t = s.trim();
            if t.is_empty() { None } else { Some(t.to_string()) }
        }
        Value::Object(m) => scalar_string(m.get("url")).or_else(|| scalar_string(m.get("contentUrl"))),
        Value::Array(items) => items.iter().find_map(|i| image_url(Some(i))),
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// Prix, devise, millésime
// ---------------------------------------------------------------------------

/// Nettoie un prix (« 12,50 € », « 1 234,56 EUR », 12.5) en nombre décimal
/// à point, sans symbole ni devise. Renvoie None s'il n'y a aucun chiffre.
fn clean_price(raw: &str) -> Option<String> {
    let mut s: String = raw
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '.' || *c == ',')
        .collect();
    if !s.chars().any(|c| c.is_ascii_digit()) {
        return None;
    }
    let last_dot = s.rfind('.');
    let last_comma = s.rfind(',');
    match (last_dot, last_comma) {
        (Some(d), Some(c)) => {
            if c > d {
                s.remove(d);
                s = s.replace(',', ".");
            } else {
                s.remove(c);
            }
        }
        (None, Some(c)) => {
            let decimals = s.len() - c - 1;
            let commas = s.matches(',').count();
            if commas == 1 && (1..=2).contains(&decimals) {
                s = s.replace(',', ".");
            } else {
                s = s.replace(',', "");
            }
        }
        (Some(d), None) => {
            let decimals = s.len() - d - 1;
            let dots = s.matches('.').count();
            if dots > 1 || !(1..=2).contains(&decimals) {
                s = s.replace('.', "");
            }
        }
        (None, None) => {}
    }
    if s.starts_with('.') {
        s.insert(0, '0');
    }
    while s.ends_with('.') {
        s.pop();
    }
    if s.is_empty() || !s.chars().any(|c| c.is_ascii_digit()) {
        return None;
    }
    Some(truncate_chars(&s, 24))
}

fn guess_currency(raw: &str) -> String {
    let upper = raw.to_ascii_uppercase();
    for code in ["EUR", "USD", "GBP", "CHF", "CAD", "AUD", "JPY", "CNY", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF", "RON", "BGN", "HRK"] {
        if upper.contains(code) {
            return code.to_string();
        }
    }
    if raw.contains('€') || upper.contains("EURO") {
        "EUR".to_string()
    } else if raw.contains('£') {
        "GBP".to_string()
    } else if raw.contains('$') {
        "USD".to_string()
    } else {
        String::new()
    }
}

fn clean_currency(raw: &str) -> String {
    let t = raw.trim();
    if t.is_empty() {
        return String::new();
    }
    let guessed = guess_currency(t);
    if !guessed.is_empty() {
        guessed
    } else {
        truncate_chars(&t.to_ascii_uppercase(), 8)
    }
}

fn extract_price_info(html: &str, meta: &HashMap<String, String>, jsonld: &[Value]) -> (String, String) {
    let mut price_raw = String::new();
    let mut price = String::new();
    for key in ["product:price:amount", "og:price:amount", "price"] {
        if let Some(raw) = meta.get(key) {
            if let Some(p) = clean_price(raw) {
                price_raw = raw.clone();
                price = p;
                break;
            }
        }
    }
    if price.is_empty() {
        if let Some(raw) = extract_itemprop(html, "price") {
            if let Some(p) = clean_price(&raw) {
                price_raw = raw;
                price = p;
            }
        }
    }

    // Devise : meta explicite, puis offre JSON-LD, puis symbole du prix.
    let mut currency = String::new();
    for key in ["product:price:currency", "og:price:currency", "pricecurrency"] {
        if let Some(c) = meta.get(key) {
            let c = clean_currency(c);
            if !c.is_empty() {
                currency = c;
                break;
            }
        }
    }
    if currency.is_empty() {
        if let Some(c) = extract_itemprop(html, "priceCurrency") {
            currency = clean_currency(&c);
        }
    }

    // Offres JSON-LD (offres imbriquées dans Product, ou objets Offer autonomes).
    let mut offer_price_raw = String::new();
    let mut offer_currency = String::new();
    for obj in jsonld {
        let offers: Vec<&Value> = match obj.get("@type").and_then(Value::as_str) {
            Some("Product") => obj.get("offers").and_then(Value::as_array).map(|a| a.iter().collect()).unwrap_or_default(),
            Some("Offer") | Some("AggregateOffer") => vec![obj],
            _ => Vec::new(),
        };
        for offer in offers {
            if offer_price_raw.is_empty() {
                for key in ["price", "lowPrice", "highPrice"] {
                    if let Some(raw) = offer.get(key).and_then(Value::as_str) {
                        if clean_price(raw).is_some() {
                            offer_price_raw = raw.to_string();
                            break;
                        }
                    }
                }
            }
            if offer_currency.is_empty() {
                if let Some(c) = offer.get("priceCurrency").and_then(Value::as_str) {
                    offer_currency = clean_currency(c);
                }
            }
        }
    }
    if price.is_empty() {
        if let Some(p) = clean_price(&offer_price_raw) {
            price_raw = offer_price_raw;
            price = p;
        }
    }
    if currency.is_empty() {
        currency = offer_currency;
    }
    if currency.is_empty() && !price_raw.is_empty() {
        currency = guess_currency(&price_raw);
    }
    (price, currency)
}

/// Première année à 4 chiffres entre 1900 et 2100 (jamais dans un nombre plus long).
fn find_vintage(text: &str) -> Option<u16> {
    let b = text.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if b[i].is_ascii_digit() {
            let start = i;
            while i < b.len() && b[i].is_ascii_digit() {
                i += 1;
            }
            if i - start == 4 {
                if let Ok(year) = text[start..i].parse::<u16>() {
                    if (1900..=2100).contains(&year) {
                        return Some(year);
                    }
                }
            }
        } else {
            i += 1;
        }
    }
    None
}

// ---------------------------------------------------------------------------
// Recherche web (DuckDuckGo HTML, repli Bing)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq)]
struct SearchResult {
    title: String,
    url: String,
    snippet: String,
    source: String,
}

fn clean_fragment(fragment: &str, max_chars: usize) -> String {
    clean_label(&strip_html(fragment), max_chars)
}

// Première balise ouvrante entre from et end (commentaires ignorés).
fn next_opening_tag(html: &str, from: usize, end: usize) -> Option<(usize, usize, String, Vec<(String, String)>)> {
    let end = end.min(html.len());
    let mut pos = from;
    while pos < end {
        let lt = find_ci(html, "<", pos)?;
        if lt >= end {
            break;
        }
        if html[lt..].starts_with("<!--") {
            match html[lt + 4..].find("-->") {
                Some(rel) => {
                    pos = lt + 4 + rel + 3;
                    continue;
                }
                None => break,
            }
        }
        let (name, _) = match tag_name_at(html, lt) {
            Some(x) => x,
            None => {
                pos = lt + 1;
                continue;
            }
        };
        let gt = match find_tag_end(html, lt) {
            Some(g) => g,
            None => break,
        };
        if gt >= end {
            break;
        }
        let attrs = parse_tag_attrs(&html[lt..=gt]);
        return Some((lt, gt, name, attrs));
    }
    None
}

fn find_opening_by_class(
    html: &str,
    from: usize,
    end: usize,
    tag: Option<&str>,
    class: &str,
) -> Option<(usize, usize, Vec<(String, String)>)> {
    let mut pos = from;
    let end = end.min(html.len());
    while let Some((lt, gt, name, attrs)) = next_opening_tag(html, pos, end) {
        pos = gt + 1;
        if tag.map(|t| t == name).unwrap_or(true) && has_class(&attrs, class) {
            return Some((lt, gt, attrs));
        }
    }
    None
}

fn find_element_by_class(html: &str, from: usize, end: usize, class: &str) -> Option<(String, usize, usize)> {
    let mut pos = from;
    let end = end.min(html.len());
    while let Some((_, gt, name, attrs)) = next_opening_tag(html, pos, end) {
        pos = gt + 1;
        if has_class(&attrs, class) {
            let close = find_ci(html, &format!("</{}", name), gt + 1).map(|c| c.min(end)).unwrap_or(end);
            return Some((name, gt + 1, close));
        }
    }
    None
}

fn query_param(url: &str, key: &str) -> Option<String> {
    let query = url.split_once('?')?.1;
    for part in query.split('&') {
        if let Some((k, v)) = part.split_once('=') {
            if k.eq_ignore_ascii_case(key) {
                return Some(percent_decode(v, true));
            }
        }
    }
    None
}

fn uddg_target(url: &str) -> Option<String> {
    let idx = url.find("uddg=")?;
    let after = &url[idx + 5..];
    let end = after.find('&').unwrap_or(after.len());
    let target = percent_decode(&after[..end], true);
    let target = target.trim();
    if target.starts_with("http://") || target.starts_with("https://") {
        Some(target.to_string())
    } else {
        None
    }
}

/// Extrait l'URL réelle d'un lien DuckDuckGo (/l/?uddg=...) ou d'un lien direct.
/// Renvoie None pour les publicités et liens internes à DuckDuckGo.
fn decode_duckduckgo_url(href: &str) -> Option<String> {
    let decoded = decode_entities(href.trim());
    let h = decoded.trim();
    if h.is_empty() {
        return None;
    }
    if h.starts_with("/l/?") || h.starts_with("/l?") || h.starts_with("l/?") {
        return uddg_target(h);
    }
    let candidate = if h.starts_with("//") { format!("https:{}", h) } else { h.to_string() };
    let lower = candidate.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return None;
    }
    let host = host_from_url(&candidate);
    if host == "duckduckgo.com" || host.ends_with(".duckduckgo.com") {
        if candidate.contains("/l/?") || candidate.contains("/l?") {
            return uddg_target(&candidate);
        }
        return None;
    }
    Some(candidate)
}

fn extract_duckduckgo_results(html: &str) -> Vec<SearchResult> {
    let mut out = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut pos = 0;
    while out.len() < MAX_RESULTS {
        let (lt, gt, attrs) = match find_opening_by_class(html, pos, html.len(), Some("a"), "result__a") {
            Some(x) => x,
            None => break,
        };
        let _ = lt;
        let close = match find_ci(html, "</a", gt + 1) {
            Some(c) => c,
            None => break,
        };
        let close_end = find_tag_end(html, close).map(|g| g + 1).unwrap_or(html.len());
        let title = clean_fragment(&html[gt + 1..close], 300);
        let href = attr_value(&attrs, "href").unwrap_or("").to_string();
        let next_start = find_opening_by_class(html, close_end, html.len(), Some("a"), "result__a")
            .map(|(l, _, _)| l)
            .unwrap_or(html.len());
        let snippet = match find_element_by_class(html, close_end, next_start, "result__snippet") {
            Some((_, inner_start, inner_end)) => clean_fragment(&html[inner_start..inner_end], 600),
            None => String::new(),
        };
        pos = next_start.max(close_end);
        if title.is_empty() {
            continue;
        }
        if let Some(url) = decode_duckduckgo_url(&href) {
            if seen.insert(url.clone()) {
                out.push(SearchResult { title, url: url.clone(), snippet, source: host_display(&url) });
            }
        }
    }
    out
}

fn decode_bing_url(href: &str) -> Option<String> {
    let decoded = decode_entities(href.trim());
    let h = decoded.trim();
    if h.is_empty() {
        return None;
    }
    let candidate = if h.starts_with("//") {
        format!("https:{}", h)
    } else if h.starts_with("/ck/a") {
        format!("https://www.bing.com{}", h)
    } else {
        h.to_string()
    };
    let lower = candidate.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return None;
    }
    let host = host_from_url(&candidate);
    if host == "bing.com" || host.ends_with(".bing.com") {
        if candidate.contains("/ck/a") {
            if let Some(u) = query_param(&candidate, "u") {
                let raw = u.strip_prefix("a1").unwrap_or(&u);
                if let Some(bytes) = base64_decode(raw) {
                    let target = String::from_utf8_lossy(&bytes).trim().to_string();
                    if target.starts_with("http://") || target.starts_with("https://") {
                        return Some(target);
                    }
                }
            }
        }
        return None;
    }
    Some(candidate)
}

fn extract_bing_snippet(block: &str, after: usize) -> String {
    let mut pos = after;
    while let Some(lt) = find_ci(block, "<p", pos) {
        let boundary = name_boundary(block, lt + 2);
        if !boundary {
            pos = lt + 2;
            continue;
        }
        if let Some(gt) = find_tag_end(block, lt) {
            let close = find_ci(block, "</p", gt + 1).unwrap_or(block.len());
            let text = clean_fragment(&block[gt + 1..close], 600);
            if !text.is_empty() {
                return text;
            }
            pos = close + 2;
        } else {
            break;
        }
    }
    if let Some((_, inner_start, inner_end)) = find_element_by_class(block, after, block.len(), "b_caption") {
        return clean_fragment(&block[inner_start..inner_end], 600);
    }
    String::new()
}

fn extract_bing_results(html: &str) -> Vec<SearchResult> {
    let mut out = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut pos = 0;
    while out.len() < MAX_RESULTS {
        let (_, gt, _) = match find_opening_by_class(html, pos, html.len(), Some("li"), "b_algo") {
            Some(x) => x,
            None => break,
        };
        let next = find_opening_by_class(html, gt + 1, html.len(), Some("li"), "b_algo")
            .map(|(l, _, _)| l)
            .unwrap_or(html.len());
        let block = &html[gt + 1..next];
        pos = next.max(gt + 1);

        let h2 = match find_ci(block, "<h2", 0) {
            Some(x) if name_boundary(block, x + 3) => x,
            _ => continue,
        };
        let a = match find_ci(block, "<a", h2) {
            Some(x) if name_boundary(block, x + 2) => x,
            _ => continue,
        };
        let a_gt = match find_tag_end(block, a) {
            Some(g) => g,
            None => continue,
        };
        let a_close = match find_ci(block, "</a", a_gt + 1) {
            Some(c) => c,
            None => continue,
        };
        let attrs = parse_tag_attrs(&block[a..=a_gt]);
        let title = clean_fragment(&block[a_gt + 1..a_close], 300);
        let href = attr_value(&attrs, "href").unwrap_or("");
        let url = match decode_bing_url(href) {
            Some(u) => u,
            None => continue,
        };
        if title.is_empty() {
            continue;
        }
        let snippet = extract_bing_snippet(block, a_close);
        if seen.insert(url.clone()) {
            out.push(SearchResult { title, url: url.clone(), snippet, source: host_display(&url) });
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Recherche Brave (secours quand DuckDuckGo renvoie un défi anti-robot)
// ---------------------------------------------------------------------------

// Lit une chaîne JS entre guillemets doubles (échappements \" \\ \/ \n \uXXXX).
// Renvoie le texte décodé et la position (en octets) juste après le guillemet fermant.
fn read_js_string(s: &str) -> Option<(String, usize)> {
    let mut chars = s.char_indices();
    let (_, first) = chars.next()?;
    if first != '"' {
        return None;
    }
    let mut out = String::new();
    while let Some((i, c)) = chars.next() {
        match c {
            '"' => return Some((out, i + 1)),
            '\\' => {
                let (_, e) = chars.next()?;
                match e {
                    'n' => out.push('\n'),
                    'r' => out.push('\r'),
                    't' => out.push('\t'),
                    'b' => out.push('\u{8}'),
                    'f' => out.push('\u{c}'),
                    'u' => {
                        let mut code: u32 = 0;
                        for _ in 0..4 {
                            let (_, h) = chars.next()?;
                            code = code * 16 + h.to_digit(16)?;
                        }
                        if (0xD800..0xDC00).contains(&code) {
                            let mut look = chars.clone();
                            let mut paired = false;
                            if let (Some((_, '\\')), Some((_, 'u'))) = (look.next(), look.next()) {
                                let mut low: u32 = 0;
                                let mut ok = true;
                                for _ in 0..4 {
                                    match look.next().and_then(|(_, h)| h.to_digit(16)) {
                                        Some(d) => low = low * 16 + d,
                                        None => {
                                            ok = false;
                                            break;
                                        }
                                    }
                                }
                                if ok && (0xDC00..0xE000).contains(&low) {
                                    chars = look;
                                    let cp = 0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00);
                                    out.push(char::from_u32(cp).unwrap_or('\u{FFFD}'));
                                    paired = true;
                                }
                            }
                            if !paired {
                                out.push('\u{FFFD}');
                            }
                        } else {
                            out.push(char::from_u32(code).unwrap_or('\u{FFFD}'));
                        }
                    }
                    other => out.push(other),
                }
            }
            other => out.push(other),
        }
    }
    None
}

// Valeur texte d'un champ JS `clé:"..."` (ignore `full_title` quand on cherche `title`).
fn js_text_field(block: &str, key: &str) -> Option<String> {
    let pat = format!("{}:\"", key);
    let mut from = 0;
    while let Some(rel) = block[from..].find(&pat) {
        let pos = from + rel;
        let before_ok = match block[..pos].chars().next_back() {
            None => true,
            Some(c) => matches!(c, '{' | ',' | ' '),
        };
        if before_ok {
            let quote = pos + pat.len() - 1;
            return read_js_string(&block[quote..]).map(|(v, _)| v);
        }
        from = pos + pat.len();
    }
    None
}

// Brave masque les URL derrière /go/v1/<jeton> (redirection résolue en JavaScript) :
// on reconstruit l'adresse depuis le fil d'Ariane `meta_url`.
fn brave_url_from_meta(block: &str) -> Option<String> {
    let m = block.find("meta_url:{")?;
    let rest = &block[m + "meta_url:{".len()..];
    let end = rest.find('}')?;
    let meta = &rest[..end];
    let scheme = js_text_field(meta, "scheme").unwrap_or_else(|| "https".to_string());
    let host = match js_text_field(meta, "hostname") {
        Some(h) if !h.trim().is_empty() => h.trim().to_string(),
        _ => return None,
    };
    let mut url = format!("{}://{}/", scheme, host);
    if let Some(path) = js_text_field(meta, "path") {
        let parts: Vec<String> = path
            .split('›')
            .map(|p| p.trim().replace(' ', "%20"))
            .filter(|p| !p.is_empty())
            .collect();
        url.push_str(&parts.join("/"));
    }
    if url.starts_with("http://") || url.starts_with("https://") {
        Some(url)
    } else {
        None
    }
}

// Résultats Brave Search à partir des données JS embarquées dans la page :
// web:{type:"search",...,results:[{title:"...",description:"...",profile:{...},
//   type:"search_result",subtype:"generic",meta_url:{scheme:"https",hostname:"...",path:"› a › b"}}]}
fn extract_brave_results(html: &str) -> Vec<SearchResult> {
    let mut out: Vec<SearchResult> = Vec::new();
    let start = match find_ci(html, "web:{type:\"search\"", 0) {
        Some(i) => i,
        None => return out,
    };
    let rest = &html[start..];
    let res_pos = match rest.find("results:[") {
        Some(i) => i + "results:[".len(),
        None => return out,
    };
    let arr = &rest[res_pos..];
    // Fin du tableau `results` : crochets équilibrés, chaînes JS ignorées.
    let mut depth: i32 = 1;
    let mut end = arr.len();
    let mut it = arr.char_indices();
    while let Some((i, c)) = it.next() {
        match c {
            '"' => {
                while let Some((_, c2)) = it.next() {
                    if c2 == '\\' {
                        it.next();
                    } else if c2 == '"' {
                        break;
                    }
                }
            }
            '[' | '{' => depth += 1,
            ']' | '}' => {
                depth -= 1;
                if depth == 0 {
                    end = i;
                    break;
                }
            }
            _ => {}
        }
    }
    let inner = &arr[..end];
    let mut from = 0;
    while let Some(rel) = inner[from..].find("{title:\"") {
        let bstart = from + rel;
        let after = bstart + "{title:\"".len();
        let bend = inner[after..].find("{title:\"").map(|x| after + x).unwrap_or(inner.len());
        from = after;
        let block = &inner[bstart..bend];
        if !block.contains("type:\"search_result\"") || !block.contains("subtype:\"generic\"") {
            continue;
        }
        let url = match brave_url_from_meta(block) {
            Some(u) => u,
            None => continue,
        };
        if out.iter().any(|r| r.url == url) {
            continue;
        }
        let title = match js_text_field(block, "title") {
            Some(t) => clean_label(&t, 200),
            None => continue,
        };
        if title.is_empty() {
            continue;
        }
        let snippet = js_text_field(block, "description")
            .map(|d| clean_fragment(&d, 320))
            .unwrap_or_default();
        out.push(SearchResult {
            title,
            source: host_display(&url),
            url,
            snippet,
        });
        if out.len() >= MAX_RESULTS {
            break;
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Pertinence des résultats Bing
// ---------------------------------------------------------------------------

// Minuscules et suppression des accents pour comparer requête et résultats.
fn fold_text(s: &str) -> String {
    let mut out = String::new();
    for c in s.chars() {
        let l = c.to_lowercase().next().unwrap_or(c);
        match l {
            'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => out.push('a'),
            'ç' => out.push('c'),
            'è' | 'é' | 'ê' | 'ë' => out.push('e'),
            'ì' | 'í' | 'î' | 'ï' => out.push('i'),
            'ñ' => out.push('n'),
            'ò' | 'ó' | 'ô' | 'õ' | 'ö' => out.push('o'),
            'ù' | 'ú' | 'û' | 'ü' => out.push('u'),
            'ý' | 'ÿ' => out.push('y'),
            'œ' => out.push_str("oe"),
            'æ' => out.push_str("ae"),
            'ß' => out.push_str("ss"),
            other => out.push(other),
        }
    }
    out
}

// Mots significatifs de la requête (3 lettres minimum, petits mots ignorés).
fn query_terms(query: &str) -> Vec<String> {
    const STOPWORDS: &[&str] = &[
        "les", "des", "une", "pour", "avec", "dans", "sur", "par", "aux", "est", "que", "qui",
        "prix", "achat", "vente", "acheter", "meilleur", "meilleure", "moins", "cher",
    ];
    let folded = fold_text(query);
    let mut terms: Vec<String> = Vec::new();
    for w in folded.split(|c: char| !c.is_alphanumeric()) {
        if w.chars().count() >= 3
            && !STOPWORDS.contains(&w)
            && !terms.iter().any(|t| t == w)
        {
            terms.push(w.to_string());
        }
    }
    terms
}

// Garde les résultats qui mentionnent au moins deux mots de la requête
// (un seul si la requête n'en compte qu'un).
fn filter_relevant_results(results: Vec<SearchResult>, query: &str) -> Vec<SearchResult> {
    let terms = query_terms(query);
    if terms.is_empty() {
        return results;
    }
    let need = if terms.len() == 1 { 1 } else { 2 };
    results
        .into_iter()
        .filter(|r| {
            let hay = fold_text(&format!("{} {} {}", r.title, r.snippet, r.url));
            terms.iter().filter(|t| hay.contains(t.as_str())).count() >= need
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    #[test]
    fn titre_avec_entites_et_espaces() {
        let html = "<html><head><title> Château &amp; Domaine  2020 </title></head><body></body></html>";
        assert_eq!(extract_title(html), "Château & Domaine 2020");
        assert_eq!(extract_title("<TITLE>Vin <b>rouge</b></TITLE>"), "Vin rouge");
        assert_eq!(extract_title("<html><body>sans titre</body></html>"), "");
    }

    #[test]
    fn meta_dans_tous_les_ordres() {
        let html = r#"<html><head>
            <meta property="og:title" content="Château Margaux 2015">
            <meta content="12,50&nbsp;&euro;" itemprop="price">
            <meta name="description" content="Grand &laquo; vin &raquo;">
            <meta content="https://cdn.example.com/img.jpg" property="og:image">
            <meta property="og:image" content="https://cdn.example.com/autre.jpg">
            <meta name="description" content="doublon ignoré">
        </head></html>"#;
        let m = extract_meta(html);
        assert_eq!(m.get("og:title").map(String::as_str), Some("Château Margaux 2015"));
        assert_eq!(m.get("price").map(String::as_str), Some("12,50\u{a0}€"));
        assert_eq!(m.get("description").map(String::as_str), Some("Grand « vin »"));
        assert_eq!(m.get("og:image").map(String::as_str), Some("https://cdn.example.com/img.jpg"));
        assert_eq!(meta_get(&m, "description"), "Grand « vin »");
    }

    #[test]
    fn texte_visible_nettoye() {
        let html = r#"<html><head><title>Titre caché</title><style>p{color:red}</style></head>
            <body><!-- cache --><h1>Château &amp; Co</h1>
            <p>Vin <strong>rouge</strong> 2020<br>Bordeaux</p>
            <script>alert('x')</script><noscript>JavaScript</noscript>
            <svg><text>image vectorielle</text></svg>
            <div>Prix&nbsp;: 12&nbsp;&euro;</div></body></html>"#;
        let text = strip_html(html);
        assert!(!text.contains("Titre caché"));
        assert!(!text.contains("color:red"));
        assert!(!text.contains("alert"));
        assert!(!text.contains("JavaScript"));
        assert!(!text.contains("image vectorielle"));
        assert!(!text.contains("cache"));
        assert!(text.contains("Château & Co"));
        assert!(text.contains("Vin rouge 2020 Bordeaux"));
        assert!(text.contains("Prix : 12 €"));
        assert!(!text.contains("  "));
    }

    #[test]
    fn jsonld_product_offer_breadcrumb_rating() {
        let html = r#"<html><head>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@graph":[
          {"@type":"WebPage","name":"Page"},
          {"@type":"Product","name":"Château Test 2019",
           "brand":{"@type":"Brand","name":"Château Test"},
           "image":["https://exemple.fr/img.jpg"],
           "offers":{"@type":"Offer","price":"24,90","priceCurrency":"eur","availability":"https://schema.org/InStock"}},
          {"@type":"Offer","price":9.5,"priceCurrency":"EUR"},
          {"@type":"BreadcrumbList","itemListElement":[
             {"@type":"ListItem","position":1,"name":"Accueil","item":"https://exemple.fr/"},
             {"@type":"ListItem","position":2,"item":{"@id":"https://exemple.fr/vin"}}]},
          {"@type":"AggregateRating","ratingValue":"4.5","reviewCount":12}
        ]}
        </script>
        <script type="application/ld+json">{ pas du json }</script>
        </head></html>"#;
        let j = extract_jsonld(html);
        let types: Vec<&str> = j.iter().filter_map(|o| o["@type"].as_str()).collect();
        assert_eq!(types, vec!["Product", "Offer", "BreadcrumbList", "AggregateRating"]);
        assert_eq!(j[0]["name"], "Château Test 2019");
        assert_eq!(j[0]["brand"], "Château Test");
        assert_eq!(j[0]["image"], "https://exemple.fr/img.jpg");
        assert_eq!(j[0]["offers"][0]["price"], "24.90");
        assert_eq!(j[0]["offers"][0]["priceCurrency"], "EUR");
        assert_eq!(j[0]["offers"][0]["availability"], "InStock");
        assert_eq!(j[1]["price"], "9.5");
        assert_eq!(j[2]["itemListElement"][0]["name"], "Accueil");
        assert_eq!(j[2]["itemListElement"][1]["item"], "https://exemple.fr/vin");
        assert_eq!(j[3]["ratingValue"], "4.5");
        assert_eq!(j[3]["reviewCount"], "12");
    }

    #[test]
    fn decode_url_duckduckgo() {
        let href = "//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.example.fr%2Fvin%3Fa%3D1%26b%3D2&rut=abc";
        assert_eq!(decode_duckduckgo_url(href).as_deref(), Some("https://www.example.fr/vin?a=1&b=2"));
        assert_eq!(decode_duckduckgo_url("/l/?uddg=https%3A%2F%2Fexample.com%2Fa%2Bb").as_deref(), Some("https://example.com/a+b"));
        assert_eq!(decode_duckduckgo_url("https://example.com/vin").as_deref(), Some("https://example.com/vin"));
        assert_eq!(decode_duckduckgo_url("//duckduckgo.com/y.js?ad_domain=example.com"), None);
        assert_eq!(decode_duckduckgo_url("javascript:alert(1)"), None);
        assert_eq!(decode_duckduckgo_url(""), None);
    }

    #[test]
    fn resultats_duckduckgo() {
        let html = r#"
        <div class="result results_links"><h2 class="result__title">
          <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.chateau-margaux.com%2Ffr%2Fvin%2F2015&amp;rut=x">Château <b>Margaux</b> 2015</a>
          </h2><a class="result__snippet" href="//duckduckgo.com/l/?uddg=x">Grand vin <b>rouge</b> &amp; racé.</a></div>
        <div class="result"><h2><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.idealwine.com%2Fvin%2F123">Idealwine</a></h2>
          <div class="result__snippet">Prix &nbsp;: 650 &euro;</div></div>"#;
        let r = extract_duckduckgo_results(html);
        assert_eq!(r.len(), 2);
        assert_eq!(r[0].title, "Château Margaux 2015");
        assert_eq!(r[0].url, "https://www.chateau-margaux.com/fr/vin/2015");
        assert_eq!(r[0].snippet, "Grand vin rouge & racé.");
        assert_eq!(r[0].source, "chateau-margaux.com");
        assert_eq!(r[1].title, "Idealwine");
        assert_eq!(r[1].snippet, "Prix : 650 €");
        assert_eq!(r[1].source, "idealwine.com");
    }

    #[test]
    fn resultats_duckduckgo_limites_a_huit() {
        let mut html = String::new();
        for i in 0..10 {
            html.push_str(&format!(
                "<a class=\"result__a\" href=\"https://exemple.fr/{}\">Résultat {}</a><div class=\"result__snippet\">Snippet {}</div>",
                i, i, i
            ));
        }
        let r = extract_duckduckgo_results(&html);
        assert_eq!(r.len(), MAX_RESULTS);
        assert_eq!(r[7].url, "https://exemple.fr/7");
    }

    #[test]
    fn resultats_bing_et_lien_de_redirection() {
        let html = r#"<ol id="b_results">
          <li class="b_algo"><h2><a href="https://www.chateau-margaux.com/fr/2015">Château Margaux 2015 : prix</a></h2>
            <div class="b_caption"><p class="b_lineclamp2">Premier <strong>grand cru</strong> &amp; prestige.</p></div></li>
          <li class="b_algo b_vtl_deeplinks"><h2><a href="https://www.idealwine.com/vin/123">Idealwine</a></h2>
            <div class="b_caption"><p>Prix &nbsp;: 650 &euro;</p></div></li>
        </ol>"#;
        let r = extract_bing_results(html);
        // Le premier bloc contient un <li> interne ? Non : les deux seuls <li> sont les blocs b_algo.
        assert_eq!(r.len(), 2);
        assert_eq!(r[0].title, "Château Margaux 2015 : prix");
        assert_eq!(r[0].url, "https://www.chateau-margaux.com/fr/2015");
        assert_eq!(r[0].snippet, "Premier grand cru & prestige.");
        assert_eq!(r[0].source, "chateau-margaux.com");
        assert_eq!(r[1].snippet, "Prix : 650 €");

        let redirect = "https://www.bing.com/ck/a?!&&p=abc&u=a1aHR0cHM6Ly9leGFtcGxlLmNvbS92aW4&ntb=1";
        assert_eq!(decode_bing_url(redirect).as_deref(), Some("https://example.com/vin"));
        assert_eq!(decode_bing_url("https://www.bing.com/images/search?q=vin"), None);
    }

    #[test]
    fn detection_millesime() {
        assert_eq!(find_vintage("Château Margaux 2015"), Some(2015));
        assert_eq!(find_vintage("Bordeaux 1899 2020"), Some(2020));
        assert_eq!(find_vintage("Cuvée 2021-2022"), Some(2021));
        assert_eq!(find_vintage("Vin 1900"), Some(1900));
        assert_eq!(find_vintage("Vin 2100"), Some(2100));
        assert_eq!(find_vintage("Vin 1899"), None);
        assert_eq!(find_vintage("Vin 2101"), None);
        assert_eq!(find_vintage("Vin 12345"), None);
        assert_eq!(find_vintage("Vin 20150"), None);
        assert_eq!(find_vintage("Vin sans année"), None);
    }

    #[test]
    fn validation_url() {
        assert_eq!(normalize_url("  HTTPS://Example.com/Vin?x=1  ").unwrap(), "https://Example.com/Vin?x=1");
        assert_eq!(normalize_url("http://example.com").unwrap(), "http://example.com");
        assert_eq!(normalize_url("https://www.exemple.fr:8443/vin").unwrap(), "https://www.exemple.fr:8443/vin");
        assert_eq!(normalize_url(""), Err("Indiquez l’adresse de la page à importer."));
        assert_eq!(normalize_url("   "), Err("Indiquez l’adresse de la page à importer."));
        assert_eq!(normalize_url("ftp://example.com/vin"), Err("Seules les adresses http et https sont acceptées."));
        assert_eq!(normalize_url("javascript:alert(1)"), Err("Seules les adresses http et https sont acceptées."));
        assert_eq!(normalize_url("example.com/vin"), Err("Seules les adresses http et https sont acceptées."));
        assert_eq!(normalize_url("file:///C:/vin.html"), Err("Seules les adresses http et https sont acceptées."));
        assert!(normalize_url("https://").is_err());
        assert!(normalize_url("http:///chemin").is_err());
        assert!(normalize_url("https://exa mple.com").is_err());
        assert!(normalize_url("https://exemple.fr/\nvin").is_err());
    }

    #[test]
    fn resolutions_durl_et_domaine() {
        let base = "https://www.exemple.fr/vins/test.html";
        assert_eq!(resolve_url(base, "/img/a.jpg"), "https://www.exemple.fr/img/a.jpg");
        assert_eq!(resolve_url(base, "img/a.jpg"), "https://www.exemple.fr/vins/img/a.jpg");
        assert_eq!(resolve_url(base, "//cdn.exemple.fr/a.jpg"), "https://cdn.exemple.fr/a.jpg");
        assert_eq!(resolve_url(base, "https://autre.fr/a.jpg"), "https://autre.fr/a.jpg");
        assert_eq!(resolve_url("https://www.exemple.fr", "a.jpg"), "https://www.exemple.fr/a.jpg");
        assert_eq!(resolve_url(base, "https://autre.fr/a.jpg?x=1&amp;y=2"), "https://autre.fr/a.jpg?x=1&y=2");
        assert_eq!(host_display("https://www.Exemple.fr:8443/vin"), "exemple.fr");
        assert_eq!(host_display("https://user:pass@sub.exemple.fr/vin"), "sub.exemple.fr");
        assert_eq!(host_display("pas une url"), "");
    }

    #[test]
    fn prix_devise_et_entites() {
        assert_eq!(clean_price("12,50 €").as_deref(), Some("12.50"));
        assert_eq!(clean_price("1 234,56 EUR").as_deref(), Some("1234.56"));
        assert_eq!(clean_price("1,234.56").as_deref(), Some("1234.56"));
        assert_eq!(clean_price("1.234,56").as_deref(), Some("1234.56"));
        assert_eq!(clean_price("24.90").as_deref(), Some("24.90"));
        assert_eq!(clean_price(".50").as_deref(), Some("0.50"));
        assert_eq!(clean_price("12.").as_deref(), Some("12"));
        assert_eq!(clean_price("1,234").as_deref(), Some("1234"));
        assert_eq!(clean_price("gratuit"), None);
        assert_eq!(guess_currency("12,50 €"), "EUR");
        assert_eq!(guess_currency("£20"), "GBP");
        assert_eq!(guess_currency("20 USD"), "USD");
        assert_eq!(clean_currency("eur"), "EUR");

        assert_eq!(decode_entities("&amp; &lt; &#233; &#x20AC; &eacute; &nbsp; &inconnu; &amp;lt;"), "& < é € é \u{a0} &inconnu; &lt;");
        assert_eq!(decode_entities("&#0;"), "\u{FFFD}");
        assert_eq!(decode_entities("L&#8217;été"), "L’été");
    }

    #[test]
    fn decodage_charset() {
        let cp1252 = [b'P', b'r', b'i', b'x', b' ', 0x80, b' ', 0xE9];
        assert_eq!(decode_html(&cp1252, "text/html; charset=windows-1252"), "Prix € é");
        let html = b"<html><head><meta charset=\"windows-1252\"></head><body>Prix \x80</body></html>";
        assert_eq!(decode_html(html, "text/html"), "<html><head><meta charset=\"windows-1252\"></head><body>Prix €</body></html>");
        let utf8 = "Château".as_bytes();
        assert_eq!(decode_html(utf8, "text/html; charset=UTF-8"), "Château");
        assert_eq!(decode_html(&[0xFF, b'A'], "text/html"), "\u{FFFD}A");
        assert_eq!(charset_from_content_type("text/html; charset=\"ISO-8859-1\""), Some("iso-8859-1".to_string()));
    }

    #[test]
    fn encodage_url_et_echappement_json() {
        assert_eq!(url_encode("château 2015 & vin"), "ch%C3%A2teau%202015%20%26%20vin");
        assert_eq!(url_encode("a-b_c.d~"), "a-b_c.d~");
        assert_eq!(percent_decode("ch%C3%A2teau+rouge%20%26", true), "château rouge &");
        assert_eq!(json_escape("a\"b\\c\n\t\u{0001}é"), r#""a\"b\\c\n\t\u0001é""#);
        assert_eq!(error_json("Page introuvable (404)."), r#"{"ok":false,"error":"Page introuvable (404)."}"#);
        assert_eq!(error_json("a\"b"), r#"{"ok":false,"error":"a\"b"}"#);
    }

    #[test]
    fn page_produit_complete() {
        let html = r#"<!doctype html><html><head>
            <title>Château Test 2019 | Caviste</title>
            <meta property="og:site_name" content="Caviste &amp; Co">
            <meta property="og:title" content="Château Test 2019">
            <meta name="description" content="Un grand vin.">
            <meta property="og:image" content="/img/vin.jpg">
            <meta property="product:price:amount" content="24,90">
            <meta property="product:price:currency" content="EUR">
            <script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Château Test 2019","brand":{"@type":"Brand","name":"Château Test"},"offers":{"@type":"Offer","price":"24,90","priceCurrency":"EUR"}}</script>
            </head><body><h1>Château Test 2019</h1><p>Un vin élégant.</p><script>ignore()</script></body></html>"#;
        let page = Downloaded {
            body: html.to_string(),
            final_url: "https://www.caviste.fr/vins/test".to_string(),
        };
        let v: Value = serde_json::from_str(&extract_page("https://www.caviste.fr/vins/test", &page)).unwrap();
        assert_eq!(v["ok"], true);
        assert_eq!(v["url"], "https://www.caviste.fr/vins/test");
        assert_eq!(v["final_url"], "https://www.caviste.fr/vins/test");
        assert_eq!(v["title"], "Château Test 2019 | Caviste");
        assert_eq!(v["wine_name"], "Château Test 2019");
        assert_eq!(v["producer"], "Château Test");
        assert_eq!(v["vintage"], 2019);
        assert_eq!(v["price"], "24.90");
        assert_eq!(v["currency"], "EUR");
        assert_eq!(v["image"], "https://www.caviste.fr/img/vin.jpg");
        assert_eq!(v["site"], "Caviste & Co");
        assert_eq!(v["description"], "Un grand vin.");
        assert_eq!(v["jsonld"].as_array().unwrap().len(), 1);
        let text = v["text"].as_str().unwrap();
        assert!(text.contains("Un vin élégant."));
        assert!(!text.contains("ignore()"));
        assert!(!text.contains("Château Test 2019 | Caviste"));
    }

    #[test]
    fn page_sans_jsonld_utilise_og_et_titre() {
        let html = r#"<html><head><title>Domaine Exemple 2021 - Vin rouge</title>
            <meta property="og:title" content="Domaine Exemple 2021">
            <meta property="og:description" content="Description OG">
            <meta property="og:image" content="https://cdn.exemple.fr/bouteille.png">
            <meta property="og:price:amount" content="15.00">
            <meta property="og:price:currency" content="EUR">
            </head><body><p>Texte</p></body></html>"#;
        let page = Downloaded {
            body: html.to_string(),
            final_url: "https://www.exemple.fr/vin".to_string(),
        };
        let v: Value = serde_json::from_str(&extract_page("https://www.exemple.fr/vin", &page)).unwrap();
        assert_eq!(v["wine_name"], "Domaine Exemple 2021");
        assert_eq!(v["title"], "Domaine Exemple 2021 - Vin rouge");
        assert_eq!(v["producer"], "");
        assert_eq!(v["vintage"], 2021);
        assert_eq!(v["description"], "Description OG");
        assert_eq!(v["site"], "exemple.fr");
        assert_eq!(v["jsonld"].as_array().unwrap().len(), 0);
        let _ = &v["text"];
    }

    #[test]
    fn prix_en_microdonnees_et_offre_jsonld() {
        let html = r#"<html><body>
            <span itemprop="price" content="18,50">18,50 &euro;</span>
            <meta itemprop="priceCurrency" content="EUR">
            <p>Vin</p></body></html>"#;
        let meta = extract_meta(html);
        let (price, currency) = extract_price_info(html, &meta, &[]);
        assert_eq!(price, "18.50");
        assert_eq!(currency, "EUR");

        let jsonld = vec![json!({
            "@type": "Product", "name": "Vin",
            "offers": [{"@type": "Offer", "price": "31.20", "priceCurrency": "EUR"}]
        })];
        let meta_vide = HashMap::new();
        let (price, currency) = extract_price_info("<html></html>", &meta_vide, &jsonld);
        assert_eq!(price, "31.20");
        assert_eq!(currency, "EUR");
    }

    #[test]
    fn script_powershell_quote_et_remplace() {
        assert_eq!(ps_quote("l'été"), "'l''été'");
        let url = "https://exemple.fr/vin?q=l'été&x=__TIMEOUT__";
        let script = build_ps_script(url, 15);
        assert!(script.contains("-TimeoutSec 15"));
        assert!(script.contains("-Uri 'https://exemple.fr/vin?q=l''été&x=__TIMEOUT__'"));
        assert!(script.contains("-UserAgent 'Mozilla/5.0"));
        assert!(!script.contains("__URL__"));
        assert!(!script.contains("__UA__"));
        assert!(!script.contains("__MAX__"));
    }

    #[test]
    fn erreurs_api_sans_panique() {
        assert_eq!(
            fetch(r#"{"url":"ftp://exemple.fr/vin"}"#),
            r#"{"ok":false,"error":"Seules les adresses http et https sont acceptées."}"#
        );
        assert_eq!(
            fetch(r#"{"url":"   "}"#),
            r#"{"ok":false,"error":"Indiquez l’adresse de la page à importer."}"#
        );
        let v: Value = serde_json::from_str(&fetch("")).unwrap();
        assert!(v["error"].as_str().unwrap().starts_with("Indiquez"));
        assert_eq!(
            search(r#"{"q":"   "}"#),
            r#"{"ok":false,"error":"Indiquez ce que vous cherchez."}"#
        );
        let v: Value = serde_json::from_str(&search("")).unwrap();
        assert_eq!(v["error"], "Indiquez ce que vous cherchez.");
    }

    #[test]
    fn messages_derreur_reseau_et_http() {
        assert_eq!(download_error_message(&DownloadError::Http(404)), "Page introuvable (404).");
        assert_eq!(
            download_error_message(&DownloadError::Network),
            "Impossible de joindre ce site (vérifiez la connexion ou l’adresse)."
        );
        assert!(download_error_message(&DownloadError::Http(403)).contains("403"));
        assert!(download_error_message(&DownloadError::Http(503)).contains("503"));
        assert!(download_error_message(&DownloadError::TooLarge).contains("trop volumineuse"));
    }

    // Tests réseau réels, ignorés par défaut : cargo test -- --ignored
    #[test]
    #[ignore]
    fn appel_reel_fetch() {
        let v: Value = serde_json::from_str(&fetch(r#"{"url":"https://example.com/"}"#)).unwrap();
        assert_eq!(v["ok"], true, "réponse : {}", v);
        assert_eq!(v["title"], "Example Domain");
        assert_eq!(v["site"], "example.com");
        assert!(v["text"].as_str().unwrap().contains("documentation examples"));
    }

    #[test]
    #[ignore]
    fn appel_reel_fetch_404() {
        let v: Value = serde_json::from_str(&fetch(r#"{"url":"https://example.com/page-inexistante-wm-404"}"#)).unwrap();
        assert_eq!(v["error"], "Page introuvable (404).");
    }

    #[test]
    #[ignore]
    fn appel_reel_repli_powershell() {
        let page = powershell_download("https://example.com/", 15).expect("repli PowerShell");
        assert!(page.body.contains("Example Domain"));
        assert_eq!(page.final_url, "https://example.com/");
    }

    #[test]
    #[ignore]
    fn appel_reel_search() {
        let v: Value = serde_json::from_str(&search(r#"{"q":"château margaux 2015 prix"}"#)).unwrap();
        let results = v["results"].as_array().expect("tableau de résultats");
        assert!(!results.is_empty(), "réponse : {}", v);
        assert!(results.len() <= MAX_RESULTS);
        assert!(matches!(v["engine"].as_str(), Some("duckduckgo") | Some("brave") | Some("bing")));
        assert!(results[0]["url"].as_str().unwrap().starts_with("http"));
    }

    #[test]
    fn chaines_js_brave_echappees() {
        let raw = r#""a \"b\" \\ \u003Cc> \u00e9 \/""#;
        let (s, end) = read_js_string(raw).expect("chaîne lue");
        assert_eq!(s, "a \"b\" \\ <c> é /");
        assert_eq!(end, raw.len());
        // Paire de substitution (emoji) : \uD83C\uDF77 = 🍷
        let (e, _) = read_js_string(r#""\uD83C\uDF77""#).unwrap();
        assert_eq!(e, "🍷");
        assert_eq!(read_js_string("void 0"), None);
        assert_eq!(read_js_string("\"incomplète"), None);
    }

    #[test]
    fn champs_js_brave_title_ignore_full_title() {
        let block = r#"title:"Titre \"guillemets\"",full_title:void 0,description:"Desc",full_title:"x""#;
        assert_eq!(js_text_field(block, "title").as_deref(), Some("Titre \"guillemets\""));
        assert_eq!(js_text_field(block, "description").as_deref(), Some("Desc"));
        assert_eq!(js_text_field(block, "absent"), None);
    }

    #[test]
    fn resultats_brave_reconstruits_depuis_meta_url() {
        let html = r#"<html><script>window.__data={a:1},web:{type:"search",choice:void 0,results:[{title:"Best local price for 2015 Château Margaux",url:"/go/v1/abc",full_title:void 0,description:"Avg \u003Cstrong>2 000 €\u003C/strong> pour ce vin.",page_age:void 0,profile:{name:"Wine-Searcher",long_name:"wine-searcher.com"},language:"en",type:"search_result",subtype:"generic",is_live:false,meta_url:{scheme:"https",netloc:"wine-searcher.com",hostname:"www.wine-searcher.com",favicon:c,path:"› find  › margaux+medoc+france  › 2015"}},{title:"Cote Château Margaux 2015",url:"/go/v1/def",description:"Cote",profile:{name:"Idealwine",long_name:"idealwine.com"},type:"search_result",subtype:"generic",meta_url:{scheme:"https",netloc:"idealwine.com",hostname:"www.idealwine.com",favicon:c,path:"› fr › prix-vin › 466-2015-Bouteille"}},{title:"Vidéo sans rapport",url:"/go/v1/ghi",description:"x",type:"search_result",subtype:"video",meta_url:{scheme:"https",netloc:"youtube.com",hostname:"www.youtube.com",favicon:c,path:"watch"}},{title:"Sans adresse",url:"/go/v1/jkl",description:"y",type:"search_result",subtype:"generic",meta_url:{scheme:"https",hostname:"",path:"a"}},{title:"Best local price for 2015 Château Margaux",url:"/go/v1/mno",description:"doublon",type:"search_result",subtype:"generic",meta_url:{scheme:"https",netloc:"wine-searcher.com",hostname:"www.wine-searcher.com",favicon:c,path:"› find  › margaux+medoc+france  › 2015"}}]},autres:{results:[{title:"Hors sujet",url:"/go/v1/pqr",type:"search_result",subtype:"generic",meta_url:{scheme:"https",hostname:"exemple.fr",path:"x"}}]}};</script></html>"#;
        let r = extract_brave_results(html);
        assert_eq!(r.len(), 2, "résultats : {:?}", r);
        assert_eq!(r[0].title, "Best local price for 2015 Château Margaux");
        assert_eq!(r[0].url, "https://www.wine-searcher.com/find/margaux+medoc+france/2015");
        assert_eq!(r[0].source, "wine-searcher.com");
        assert_eq!(r[0].snippet, "Avg 2 000 € pour ce vin.");
        assert_eq!(r[1].url, "https://www.idealwine.com/fr/prix-vin/466-2015-Bouteille");
        assert_eq!(r[1].source, "idealwine.com");
    }

    #[test]
    fn brave_page_sans_resultats_ou_ddn() {
        assert!(extract_brave_results("").is_empty());
        assert!(extract_brave_results("<html><body>captcha</body></html>").is_empty());
        // Défi anti-robot DuckDuckGo : aucun résultat exploitable.
        assert!(extract_duckduckgo_results("<html><form id=\"challenge-form\"></form></html>").is_empty());
    }

    #[test]
    fn filtrage_de_pertinence_bing() {
        let mk = |title: &str, snippet: &str, url: &str| SearchResult {
            title: title.to_string(),
            snippet: snippet.to_string(),
            url: url.to_string(),
            source: String::new(),
        };
        let res = vec![
            mk("Pont de Khazad-dûm | Wiki Le Seigneur des Anneaux", "pont de pierre", "https://lotr.fandom.com/fr/wiki/Pont"),
            mk("Château — Wikipédia", "", "https://fr.wikipedia.org/wiki/Château"),
            mk("Château Margaux 2015, Margaux | millesima.fr", "Vin rouge", "https://www.millesima.fr/chateau-margaux-2015"),
            mk("ACHAT DE VIN - rouge, blanc, rosé", "", "https://www.vinatis.com/"),
        ];
        let kept = filter_relevant_results(res.clone(), "Château Margaux 2015 prix");
        assert_eq!(kept.len(), 1, "gardés : {:?}", kept);
        assert!(kept[0].url.contains("millesima"));
        let kept = filter_relevant_results(res.clone(), "vin rouge");
        assert_eq!(kept.len(), 2, "gardés : {:?}", kept);
        let kept = filter_relevant_results(res.clone(), "vin");
        assert_eq!(kept.len(), 2, "gardés : {:?}", kept);
        // Requête sans mot significatif : rien n'est écarté.
        assert_eq!(filter_relevant_results(res.clone(), "le la de").len(), 4);
        assert_eq!(query_terms("Château-Margaux, 2015 ! prix"), vec!["chateau", "margaux", "2015"]);
    }
}




