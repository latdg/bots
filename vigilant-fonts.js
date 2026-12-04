// =============================================================================
// VIGILANT DE FONTS — La TdG · 02.12.2026
// Revisa els registres dels bots (estat/registre.txt) i de la preparació del
// guió (estat/LaTdG/registre-guio.txt) des de la revisió anterior i, si alguna
// font ha fallat repetidament, envia un avís al bot privat d'infos.
// Si tot va bé, no envia res. El crida bucle.sh a les 7 h i a les 19 h.
//
//   node vigilant-fonts.js <carpeta estat> [--prova]
//   --prova: no envia res, només ho mostra (i no desa l'hora de la revisió).
// =============================================================================
const fs = require("fs");
const path = require("path");

const ESTAT = process.argv[2] || "estat";
const PROVA = process.argv.includes("--prova");
const MINIM = 3;                 // errors d'una mateixa font perquè surti a l'avís
const MINIM_ARTICLES = 10;       // per a errors d'articles solts (n'hi ha sempre algun)
const FINESTRA_MAX_H = 14;       // com a molt, s'hi miren les últimes 14 hores
const FITXER_MARCA = path.join(ESTAT, "vigilant-fonts.txt");

const ERROR = /HTTP:? [45]\d\d|Error |❌|UND_ERR|Address unavailable|error HTTP/;

function llegeix(f) {
  try { return fs.readFileSync(f, "utf8").split("\n"); } catch (e) { return []; }
}

// «##### 2/12/2026 12:15:21 · real #####» -> Date (hora de Madrid)
function dataCapcalera(l) {
  const m = l.match(/^#####\s+(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}T${m[4].padStart(2, "0")}:${m[5]}:${m[6]}`;
  // Desplaçament de Madrid per a aquella data (hivern +01:00, estiu +02:00).
  const prova = new Date(iso + "Z");
  const desp = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Madrid", timeZoneName: "longOffset" })
    .formatToParts(prova).find(p => p.type === "timeZoneName").value.replace("GMT", "") || "+00:00";
  return new Date(iso + desp);
}

// Nom de la font a partir de la línia del registre.
function font(text) {
  let t = text.replace(/^\[[\d:]+\]\s*/, "").replace(/^[❌⚠️\s]+/u, "");
  const url = (t.match(/https?:\/\/([^\/\s]+)/) || [])[1];
  if (/^(Jina )?HTTP/.test(t) && url) return "Web " + url.replace(/^www\./, "");
  t = t.replace(/\[[^\]]*\]/g, "").replace(/https?:\/\/\S+/g, "");
  const m = t.match(/^Error webs municipals \(([^)]+)\)/);
  if (m) return m[1];
  // 04.12.2026: «DOGC GLOBAL [terme] pàgina 1 HTTP 503» -> «DOGC GLOBAL» (la línia no porta dos punts).
  t = t.split(/\s+(?:pàgina \d+|HTTP)\b/)[0];
  return t.split(/:|\s\(|\s\|/)[0].replace(/\s+Jina(\s+HTTP)?$/, "").replace(/\s+/g, " ").trim() || "Altres";
}

function codi(text) {
  const m = text.match(/HTTP:? ?(\d{3})/) || text.match(/(UND_ERR_[A-Z_]+|Address unavailable|No s'ha pogut [^.]+)/);
  return m ? m[1] : "error";
}

const ara = new Date();
let desDe = new Date(ara.getTime() - FINESTRA_MAX_H * 3600 * 1000);
const marca = Number((llegeix(FITXER_MARCA)[0] || "").trim());
if (marca && marca > desDe.getTime()) desDe = new Date(marca);
// Els errors d'abans del canvi de Jina al Worker (02.12.2026, ~14 h) ja són coneguts.
const INICI = new Date("2026-12-02T14:00:00+01:00");
if (desDe < INICI) desDe = INICI;

const grups = {};
for (const fitxer of [path.join(ESTAT, "registre.txt"), path.join(ESTAT, "LaTdG", "registre-guio.txt")]) {
  let dins = false;
  for (const l of llegeix(fitxer)) {
    if (l.startsWith("#####")) {
      const d = dataCapcalera(l);
      dins = !!d && d > desDe && !/· PROVA/.test(l);
      continue;
    }
    if (!dins || !ERROR.test(l)) continue;
    if (/Govern: font Jina ->/.test(l)) continue;   // resum de la línia anterior (no és un altre error)
    const nom = font(l);
    const g = grups[nom] || (grups[nom] = { n: 0, codis: {}, article: /article|descartat/i.test(l) });
    g.n++;
    const c = codi(l);
    g.codis[c] = (g.codis[c] || 0) + 1;
  }
}

const avisos = Object.entries(grups)
  .filter(([, g]) => g.n >= (g.article ? MINIM_ARTICLES : MINIM))
  .sort((a, b) => b[1].n - a[1].n)
  .slice(0, 12)
  .map(([nom, g]) => {
    const codis = Object.entries(g.codis).sort((a, b) => b[1] - a[1]).map(([c]) => c).slice(0, 2).join(", ");
    return `• ${nom}: ${g.n} error${g.n === 1 ? "" : "s"} (${codis})`;
  });

const hora = d => d.toLocaleString("ca-ES", { timeZone: "Europe/Madrid", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
  .replace(/\//g, ".").replace(",", " a les").replace(":", ".");

if (!PROVA) fs.writeFileSync(FITXER_MARCA, String(ara.getTime()));

if (!avisos.length) {
  console.log(`🩺 Vigilant de fonts: cap font amb errors repetits des del ${hora(desDe)}.`);
  process.exit(0);
}

const text = `⚠️ Fonts amb errors repetits des del ${hora(desDe)} h:\n\n${avisos.join("\n")}\n\n` +
  "Detall: registre dels bots (branca estat-bots de latdg/apps-script).";

if (PROVA) { console.log(text); process.exit(0); }

let props = {};
let mode = "";
try {
  const e = JSON.parse(fs.readFileSync(path.join(ESTAT, "props.json"), "utf8"));
  props = e.props || {};
  mode = e.mode;
} catch (e) {}
if (mode !== "real" || !props.TELEGRAM_BOT_TOKEN_INFOS || !props.TELEGRAM_CHAT_ID_INFOS) {
  console.log("🩺 Vigilant de fonts (mode prova, no s'envia):\n" + text);
  process.exit(0);
}

fetch(`https://api.telegram.org/bot${props.TELEGRAM_BOT_TOKEN_INFOS}/sendMessage`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ chat_id: props.TELEGRAM_CHAT_ID_INFOS, text, disable_web_page_preview: true })
}).then(r => console.log(r.ok ? `🩺 Vigilant de fonts: avís enviat (${avisos.length} font/s).` : `⚠️ Vigilant de fonts: Telegram ha respost ${r.status}.`))
  .catch(e => console.log("⚠️ Vigilant de fonts: no s'ha pogut enviar l'avís: " + e));
