// ============================================================================
// fiche.js — Fiche technique d’un vin : PDF A4 généré côté client + impression
// API : window.Fiche.rows(wine), buildPdf(wine), download(wine), print(wine), escapeHtml(s)
// Aucune bibliothèque externe. Chaînes concaténées uniquement (pas de template literal).
// ============================================================================
(function(root){
  "use strict";

  const PAGE_W = 595;
  const PAGE_H = 842;
  const MARGIN_X = 40;
  const MARGIN_TOP = 44;
  const BOTTOM_LIMIT = 64;
  const TABLE_X = MARGIN_X;
  const TABLE_W = PAGE_W - MARGIN_X * 2;
  const LABEL_W = 196;
  const VALUE_W = TABLE_W - LABEL_W;
  const CELL_PAD_X = 6;
  const CELL_PAD_Y = 5;
  const FONT_SIZE = 9;
  const LINE_H = 12;
  const FONT_NORMAL = "F1";
  const FONT_BOLD = "F2";
  const COLOR_ACCENT = "0.42 0.12 0.16";
  const COLOR_TEXT = "0.12 0.12 0.12";
  const COLOR_LABEL = "0.20 0.16 0.15";
  const COLOR_MUTED = "0.42 0.40 0.38";
  const COLOR_GRID = "0.76 0.73 0.70";
  const COLOR_LABEL_BG = "0.96 0.95 0.93";

  // ---------- Utilitaires texte ----------
  function toText(v){
    if (v === null || typeof v === "undefined") return "";
    return String(v);
  }

  function clean(v){
    return toText(v).replace(/\r\n?/g, "\n").replace(/^\s+|\s+$/g, "");
  }

  function escapeHtml(s){
    return toText(s).replace(/[&<>"']/g, function(c){
      if (c === "&") return "&amp;";
      if (c === "<") return "&lt;";
      if (c === ">") return "&gt;";
      if (c === '"') return "&quot;";
      return "&#39;";
    });
  }

  function fmtPrice(v){
    const raw = toText(v).replace(/^\s+|\s+$/g, "");
    if (!raw) return "";
    const n = typeof v === "number" ? v : Number(raw.replace(/\s+/g, "").replace(",", "."));
    if (!isFinite(n) || n <= 0) return "";
    const cents = Math.round(n * 100);
    let s = "";
    if (cents % 100 === 0) s = String(cents / 100);
    else s = (cents / 100).toFixed(2).replace(".", ",");
    return s + " €";
  }

  // ---------- Lignes de la fiche (22 lignes, ordre imposé) ----------
  function rows(wine){
    const w = (wine && typeof wine === "object") ? wine : {};
    const f = (w.fiche && typeof w.fiche === "object") ? w.fiche : {};
    const nom = clean(w.name);
    const aoc = clean(w.aoc);
    const title = aoc ? (nom ? nom + " — " + aoc : aoc) : nom;
    return [
      { key: "name", label: "Nom du vin & Appellation", value: title },
      { key: "complement", label: "Complément d’info (VT, SGN…)", value: clean(f.complement) },
      { key: "vintage", label: "Millésime", value: clean(w.vintage) },
      { key: "color", label: "Couleur", value: clean(w.color) },
      { key: "alcool", label: "% alcool", value: clean(f.alcool) },
      { key: "contenance", label: "Contenance (cl)", value: clean(f.contenance) },
      { key: "country", label: "Pays", value: clean(w.country) },
      { key: "region", label: "Régions & Sous-région", value: clean(w.region) },
      { key: "classification", label: "Classification", value: clean(f.classification) },
      { key: "propriete", label: "Propriété & propriétaire", value: clean(f.propriete) },
      { key: "grape", label: "Cépage(s) + %", value: clean(w.grape) },
      { key: "sol", label: "Type de sol", value: clean(f.sol) },
      { key: "type_vin", label: "Type de vin (Bio, Bio dynamie, Nature…)", value: clean(f.type_vin) },
      { key: "vinification", label: "Vinification", value: clean(f.vinification) },
      { key: "vieillissement", label: "Vieillissement (fût, etc.)", value: clean(f.vieillissement) },
      { key: "accords", label: "Accord vins et mets", value: clean(f.accords) },
      { key: "saison", label: "Saison", value: clean(f.saison) },
      { key: "histoire", label: "Histoire du vin :", value: clean(f.histoire) },
      { key: "prix_achat", label: "Prix d’achat (HTVA)", value: fmtPrice(w.price) },
      { key: "prix_vente", label: "Prix de vente estimé (TVAC)", value: clean(f.prix_vente) },
      { key: "duree_vie", label: "Durée de vie +/-(années)", value: clean(f.duree_vie) },
      { key: "notes", label: "Notes :", value: clean(w.notes) }
    ];
  }

  // ---------- Encodage WinAnsi / cp1252 ----------
  const CP1252_EXTRA = {
    0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85,
    0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A,
    0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92,
    0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
    0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C,
    0x017E: 0x9E, 0x0178: 0x9F
  };

  function cp1252Code(unit){
    if (unit === 9) return 32;
    if (unit >= 32 && unit <= 126) return unit;
    if (unit >= 160 && unit <= 255) return unit;
    if (Object.prototype.hasOwnProperty.call(CP1252_EXTRA, unit)) return CP1252_EXTRA[unit];
    return 63;
  }

  // Renvoie une chaîne dont chaque code de caractère (0-255) est un octet cp1252.
  function encodeWinAnsi(text){
    const s = toText(text);
    let out = "";
    for (let i = 0; i < s.length; i++){
      const u = s.charCodeAt(i);
      if (u >= 0xD800 && u <= 0xDBFF){
        out += "?";
        if (i + 1 < s.length && s.charCodeAt(i + 1) >= 0xDC00 && s.charCodeAt(i + 1) <= 0xDFFF) i++;
        continue;
      }
      if (u >= 0xDC00 && u <= 0xDFFF){ out += "?"; continue; }
      out += String.fromCharCode(cp1252Code(u));
    }
    return out;
  }

  // ---------- Métriques Helvetica / Helvetica-Bold (largeurs AFM, base 1000) ----------
  const WIDTHS_NORMAL = {};
  const WIDTHS_BOLD = {};
  (function initWidths(){
    const normal = [
      278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
      556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
      1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
      667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
      333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
      556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584
    ];
    const bold = [
      278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
      556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
      975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
      667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
      333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
      611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584
    ];
    for (let i = 0; i < normal.length; i++){ WIDTHS_NORMAL[32 + i] = normal[i]; WIDTHS_BOLD[32 + i] = bold[i]; }
  })();

  function widthOfCode(code, bold){
    const table = bold ? WIDTHS_BOLD : WIDTHS_NORMAL;
    if (typeof table[code] !== "undefined") return table[code];
    if (code >= 0xC0 && code <= 0xFF){
      let base = 0;
      if (code <= 0xC5) base = 65;
      else if (code === 0xC6) return 1000;
      else if (code === 0xC7) base = 67;
      else if (code <= 0xCB) base = 69;
      else if (code <= 0xCF) base = 73;
      else if (code === 0xD0) return bold ? 722 : 722;
      else if (code === 0xD1) base = 78;
      else if (code <= 0xD6) base = 79;
      else if (code === 0xD7) return 584;
      else if (code === 0xD8) base = 79;
      else if (code <= 0xDC) base = 85;
      else if (code === 0xDD) base = 89;
      else if (code === 0xDE) return bold ? 611 : 667;
      else if (code === 0xDF) base = 115;
      else if (code === 0xE0 || code <= 0xE5) base = 97;
      else if (code === 0xE6) return 889;
      else if (code === 0xE7) base = 99;
      else if (code <= 0xEB) base = 101;
      else if (code <= 0xEF) base = 105;
      else if (code === 0xF0) return bold ? 611 : 556;
      else if (code === 0xF1) base = 110;
      else if (code <= 0xF6) base = 111;
      else if (code === 0xF7) return 584;
      else if (code === 0xF8) base = 111;
      else if (code <= 0xFC) base = 117;
      else if (code === 0xFD || code === 0xFF) base = 121;
      else if (code === 0xFE) return bold ? 611 : 556;
      if (base) return table[base];
    }
    switch (code){
      case 0x80: return 556;
      case 0x82: return 222;
      case 0x83: return bold ? 611 : 556;
      case 0x84: return bold ? 500 : 444;
      case 0x85: return 1000;
      case 0x88: return 333;
      case 0x89: return 1000;
      case 0x8A: return bold ? 667 : 667;
      case 0x8B: return 333;
      case 0x8C: return 1000;
      case 0x8E: return 611;
      case 0x91:
      case 0x92: return bold ? 278 : 222;
      case 0x93:
      case 0x94: return bold ? 500 : 333;
      case 0x95: return 350;
      case 0x96: return 556;
      case 0x97: return 1000;
      case 0x98: return 333;
      case 0x99: return 1000;
      case 0x9A: return bold ? 556 : 500;
      case 0x9B: return 333;
      case 0x9C: return 944;
      case 0x9E: return 500;
      case 0x9F: return 667;
      default: break;
    }
    return bold ? 611 : 556;
  }

  function measureString(enc, bold, size){
    let total = 0;
    for (let i = 0; i < enc.length; i++) total += widthOfCode(enc.charCodeAt(i), bold);
    return total * size / 1000;
  }

  function fmtNum(n){
    const v = Math.round(n * 100) / 100;
    return String(v === 0 ? 0 : v);
  }

  // Découpe un texte en lignes déjà encodées cp1252, selon la largeur utile.
  function wrapEncoded(text, bold, size, maxWidth){
    const raw = toText(text).replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(/\u00A0/g, " ");
    const paragraphs = raw.split("\n");
    const out = [];
    for (let p = 0; p < paragraphs.length; p++){
      const enc = encodeWinAnsi(paragraphs[p]);
      const words = enc.split(" ");
      let line = "";
      let hasLine = false;
      let wi = 0;
      while (wi < words.length){
        const word = words[wi];
        if (word === ""){ wi++; continue; }
        if (!hasLine){
          if (measureString(word, bold, size) <= maxWidth){
            line = word;
            hasLine = true;
          } else {
            let part = "";
            for (let ci = 0; ci < word.length; ci++){
              const ch = word.charAt(ci);
              if (part === "" || measureString(part + ch, bold, size) <= maxWidth) part += ch;
              else { out.push(part); part = ch; }
            }
            line = part;
            hasLine = true;
          }
        } else {
          const candidate = line + " " + word;
          if (measureString(candidate, bold, size) <= maxWidth){
            line = candidate;
          } else {
            out.push(line);
            line = "";
            hasLine = false;
            continue;
          }
        }
        wi++;
      }
      if (hasLine) out.push(line);
      else out.push("");
    }
    if (!out.length) out.push("");
    return out;
  }

  // ---------- Opérateurs PDF ----------
  function pdfEscape(enc){
    let out = "";
    for (let i = 0; i < enc.length; i++){
      const ch = enc.charAt(i);
      if (ch === "\\") out += "\\\\";
      else if (ch === "(") out += "\\(";
      else if (ch === ")") out += "\\)";
      else out += ch;
    }
    return out;
  }

  function opText(enc, x, y, bold, size, color){
    return "BT " + color + " rg /" + (bold ? FONT_BOLD : FONT_NORMAL) + " " + fmtNum(size) + " Tf 1 0 0 1 " + fmtNum(x) + " " + fmtNum(y) + " Tm (" + pdfEscape(enc) + ") Tj ET\n";
  }

  function opLine(x1, y1, x2, y2, color, width){
    return color + " RG " + fmtNum(width) + " w " + fmtNum(x1) + " " + fmtNum(y1) + " m " + fmtNum(x2) + " " + fmtNum(y2) + " l S\n";
  }

  function rowGraphics(top, height){
    const bottom = top - height;
    let s = "";
    s += COLOR_LABEL_BG + " rg " + fmtNum(TABLE_X) + " " + fmtNum(bottom) + " " + fmtNum(LABEL_W) + " " + fmtNum(height) + " re f\n";
    s += "1 1 1 rg " + fmtNum(TABLE_X + LABEL_W) + " " + fmtNum(bottom) + " " + fmtNum(VALUE_W) + " " + fmtNum(height) + " re f\n";
    s += opLine(TABLE_X, top, TABLE_X + TABLE_W, top, COLOR_GRID, 0.5);
    s += opLine(TABLE_X, bottom, TABLE_X + TABLE_W, bottom, COLOR_GRID, 0.5);
    s += opLine(TABLE_X, bottom, TABLE_X, top, COLOR_GRID, 0.5);
    s += opLine(TABLE_X + TABLE_W, bottom, TABLE_X + TABLE_W, top, COLOR_GRID, 0.5);
    s += opLine(TABLE_X + LABEL_W, bottom, TABLE_X + LABEL_W, top, COLOR_GRID, 0.5);
    return s;
  }

  // ---------- Construction du PDF ----------
  function textToBytes(s){
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 255;
    return out;
  }

  function concatBytes(chunks){
    let total = 0;
    for (let i = 0; i < chunks.length; i++) total += chunks[i].length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (let i = 0; i < chunks.length; i++){ out.set(chunks[i], pos); pos += chunks[i].length; }
    return out;
  }

  function pad10(n){
    let s = String(n);
    while (s.length < 10) s = "0" + s;
    return s;
  }

  function buildPdf(wine){
    const w = (wine && typeof wine === "object") ? wine : {};
    const data = rows(w);
    const name = clean(w.name) || "Vin";
    const vintage = clean(w.vintage);
    const subtitle = name + (vintage ? " — " + vintage : "");
    const pages = [];
    let page = null;
    let y = 0;

    function newPage(first){
      page = { ops: "" };
      pages.push(page);
      if (first){
        page.ops += opText(encodeWinAnsi("Fiche technique"), TABLE_X, PAGE_H - 58, true, 18, COLOR_ACCENT);
        const subLines = wrapEncoded(subtitle, false, 11, TABLE_W);
        let sy = PAGE_H - 82;
        for (let i = 0; i < subLines.length; i++){
          page.ops += opText(subLines[i], TABLE_X, sy, false, 11, COLOR_LABEL);
          sy -= 15;
        }
        const lastBaseline = sy + 15;
        y = lastBaseline - 24;
        page.ops += opLine(TABLE_X, lastBaseline - 8, TABLE_X + TABLE_W, lastBaseline - 8, COLOR_ACCENT, 1.1);
      } else {
        const runLines = wrapEncoded("Fiche technique — " + name + " (suite)", true, 9, TABLE_W);
        let ry = PAGE_H - 46;
        for (let i = 0; i < runLines.length; i++){
          page.ops += opText(runLines[i], TABLE_X, ry, true, 9, COLOR_ACCENT);
          ry -= 12;
        }
        const lastBaseline = ry + 12;
        y = lastBaseline - 16;
        page.ops += opLine(TABLE_X, lastBaseline - 7, TABLE_X + TABLE_W, lastBaseline - 7, COLOR_ACCENT, 0.8);
      }
    }

    newPage(true);
    const labelMax = LABEL_W - CELL_PAD_X * 2;
    const valueMax = VALUE_W - CELL_PAD_X * 2;

    for (let i = 0; i < data.length; i++){
      const row = data[i];
      const labelLines = wrapEncoded(row.label, true, FONT_SIZE, labelMax);
      const valueLines = wrapEncoded(row.value, false, FONT_SIZE, valueMax);
      const nLines = Math.max(labelLines.length, valueLines.length);
      const rowH = nLines * LINE_H + CELL_PAD_Y * 2;
      if (y - rowH < BOTTOM_LIMIT){
        newPage(false);
      }
      const top = y;
      page.ops += rowGraphics(top, rowH);
      const baseline0 = top - CELL_PAD_Y - FONT_SIZE;
      for (let li = 0; li < labelLines.length; li++){
        page.ops += opText(labelLines[li], TABLE_X + CELL_PAD_X, baseline0 - li * LINE_H, true, FONT_SIZE, COLOR_LABEL);
      }
      for (let vi = 0; vi < valueLines.length; vi++){
        page.ops += opText(valueLines[vi], TABLE_X + LABEL_W + CELL_PAD_X, baseline0 - vi * LINE_H, false, FONT_SIZE, COLOR_TEXT);
      }
      y -= rowH;
    }

    // Pied de page (après pagination pour connaître le total)
    const totalPages = pages.length;
    for (let pi = 0; pi < totalPages; pi++){
      const pg = pages[pi];
      pg.ops += opLine(TABLE_X, 44, TABLE_X + TABLE_W, 44, COLOR_GRID, 0.5);
      pg.ops += opText(encodeWinAnsi("Wine Manager — Fiche technique"), TABLE_X, 30, false, 8, COLOR_MUTED);
      const pn = encodeWinAnsi("Page " + (pi + 1) + " / " + totalPages);
      const pw = measureString(pn, false, 8);
      pg.ops += opText(pn, TABLE_X + TABLE_W - pw, 30, false, 8, COLOR_MUTED);
    }

    // Objets PDF : 1 catalogue, 2 pages, puis (page + contenu) par page, puis les 2 polices.
    const nPages = pages.length;
    const fontNormalObj = 3 + nPages * 2;
    const fontBoldObj = fontNormalObj + 1;
    const totalObjs = fontBoldObj;
    const objects = [];

    objects[1] = textToBytes("<< /Type /Catalog /Pages 2 0 R >>");
    const kids = [];
    for (let i = 0; i < nPages; i++) kids.push((3 + i * 2) + " 0 R");
    objects[2] = textToBytes("<< /Type /Pages /Count " + nPages + " /Kids [" + kids.join(" ") + "] >>");

    for (let i = 0; i < nPages; i++){
      const pageObj = 3 + i * 2;
      const contentObj = pageObj + 1;
      const pageDict = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + PAGE_W + " " + PAGE_H + "] /Resources << /Font << /F1 " + fontNormalObj + " 0 R /F2 " + fontBoldObj + " 0 R >> >> /Contents " + contentObj + " 0 R >>";
      objects[pageObj] = textToBytes(pageDict);
      const streamBytes = textToBytes(pages[i].ops);
      const prefix = textToBytes(contentObj + " 0 obj\n<< /Length " + streamBytes.length + " >>\nstream\n");
      const suffix = textToBytes("endstream\nendobj\n");
      objects[contentObj] = concatBytes([prefix, streamBytes, suffix]);
    }

    objects[fontNormalObj] = textToBytes("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    objects[fontBoldObj] = textToBytes("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");

    const chunks = [];
    chunks.push(textToBytes("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n"));
    const offsets = [0];
    let cursor = chunks[0].length;
    for (let n = 1; n <= totalObjs; n++){
      const objBytes = concatBytes([
        textToBytes(n + " 0 obj\n"),
        objects[n],
        textToBytes("\nendobj\n")
      ]);
      offsets[n] = cursor;
      chunks.push(objBytes);
      cursor += objBytes.length;
    }

    const xrefOffset = cursor;
    let xref = "xref\n0 " + (totalObjs + 1) + "\n0000000000 65535 f \n";
    for (let n = 1; n <= totalObjs; n++) xref += pad10(offsets[n]) + " 00000 n \n";
    chunks.push(textToBytes(xref));
    const trailer = "trailer\n<< /Size " + (totalObjs + 1) + " /Root 1 0 R >>\nstartxref\n" + xrefOffset + "\n%%EOF";
    chunks.push(textToBytes(trailer));
    return concatBytes(chunks);
  }

  // ---------- Téléchargement ----------
  function slugify(s){
    let t = toText(s);
    t = t.replace(/œ/g, "oe").replace(/Œ/g, "oe").replace(/æ/g, "ae").replace(/Æ/g, "ae").replace(/ß/g, "ss");
    t = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    t = t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (t.length > 70) t = t.slice(0, 70).replace(/-+$/g, "");
    return t || "vin";
  }

  function download(wine){
    const pdf = buildPdf(wine);
    const w = (wine && typeof wine === "object") ? wine : {};
    const blob = new Blob([pdf], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "fiche-technique-" + slugify(w.name) + ".pdf";
    a.style.display = "none";
    (document.body || document.documentElement).appendChild(a);
    a.click();
    setTimeout(function(){
      try { if (a.parentNode) a.parentNode.removeChild(a); } catch (e) {}
      try { URL.revokeObjectURL(url); } catch (e) {}
    }, 1000);
    return pdf;
  }

  // ---------- Impression (HTML autonome + iframe caché) ----------
  function buildPrintHtml(wine){
    const w = (wine && typeof wine === "object") ? wine : {};
    const data = rows(w);
    const name = clean(w.name) || "Vin";
    const vintage = clean(w.vintage);
    const subtitle = name + (vintage ? " — " + vintage : "");
    let trs = "";
    for (let i = 0; i < data.length; i++){
      const valueHtml = escapeHtml(data[i].value).replace(/\n/g, "<br>");
      trs += '<tr><th scope="row">' + escapeHtml(data[i].label) + '</th><td>' + valueHtml + '</td></tr>';
    }
    let html = "";
    html += '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">';
    html += '<title>' + escapeHtml("Fiche technique — " + subtitle) + '</title>';
    html += '<style>';
    html += '@page{size:A4;margin:14mm}';
    html += '*{box-sizing:border-box}';
    html += 'html,body{margin:0;padding:0}';
    html += 'body{font-family:Helvetica,Arial,sans-serif;color:#1f1a18;font-size:10pt;line-height:1.35;-webkit-print-color-adjust:exact;print-color-adjust:exact}';
    html += '.doc{width:100%}';
    html += 'h1{margin:0 0 2mm;font-size:19pt;line-height:1.15;color:#6b1f2a;letter-spacing:.2pt}';
    html += '.sub{margin:0 0 4mm;padding-bottom:3mm;font-size:11.5pt;font-weight:bold;color:#332a26;border-bottom:1.2pt solid #6b1f2a}';
    html += 'table{width:100%;border-collapse:collapse;table-layout:fixed}';
    html += 'th,td{padding:2.2mm 2.4mm;border:0.5pt solid #c2bab4;vertical-align:top;text-align:left;word-wrap:break-word;overflow-wrap:anywhere}';
    html += 'th{width:38%;background:#f5f2ef;font-size:9.3pt;font-weight:bold;color:#332a26}';
    html += 'td{width:62%;font-size:9.6pt;color:#1f1a18}';
    html += 'tr{page-break-inside:avoid;break-inside:avoid}';
    html += '</style></head><body><div class="doc">';
    html += '<h1>Fiche technique</h1>';
    html += '<p class="sub">' + escapeHtml(subtitle) + '</p>';
    html += '<table><colgroup><col style="width:38%"><col style="width:62%"></colgroup><tbody>' + trs + '</tbody></table>';
    html += '</div></body></html>';
    return html;
  }

  function print(wine){
    const html = buildPrintHtml(wine);
    let iframe = null;
    let finished = false;
    let fallbackTimer = null;

    function cleanup(){
      if (iframe){
        try { if (iframe.parentNode) iframe.parentNode.removeChild(iframe); } catch (e) {}
        iframe = null;
      }
    }

    function fallback(){
      if (finished) return;
      finished = true;
      if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
      cleanup();
      try {
        const win = window.open("", "_blank", "width=900,height=700");
        if (!win) return;
        win.document.open();
        win.document.write(html);
        win.document.close();
        win.focus();
        setTimeout(function(){ try { win.print(); } catch (e) {} }, 350);
      } catch (e) {}
    }

    try {
      iframe = document.createElement("iframe");
      iframe.setAttribute("aria-hidden", "true");
      iframe.setAttribute("tabindex", "-1");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      iframe.style.visibility = "hidden";
      iframe.onload = function(){
        if (finished) return;
        try {
          const cw = iframe.contentWindow;
          if (!cw || typeof cw.print !== "function") throw new Error("iframe indisponible");
          finished = true;
          if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
          cw.focus();
          cw.print();
          setTimeout(cleanup, 15000);
        } catch (e) {
          fallback();
        }
      };
      iframe.onerror = fallback;
      iframe.srcdoc = html;
      (document.body || document.documentElement).appendChild(iframe);
      fallbackTimer = setTimeout(function(){
        if (finished) return;
        try {
          const cw = iframe && iframe.contentWindow;
          const cd = cw && cw.document;
          if (cw && cd && cd.readyState === "complete" && cd.body && cd.body.childNodes.length){
            finished = true;
            if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
            cw.focus();
            cw.print();
            setTimeout(cleanup, 15000);
          } else {
            fallback();
          }
        } catch (e) { fallback(); }
      }, 1500);
    } catch (e) {
      fallback();
    }
  }

  root.Fiche = {
    rows: rows,
    buildPdf: buildPdf,
    download: download,
    print: print,
    escapeHtml: escapeHtml
  };
})(typeof window !== "undefined" ? window : this);