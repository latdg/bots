// Fa les peticions HTTP de UrlFetchApp (s'executa en un procés a part perquè
// UrlFetchApp és síncron). Llegeix un JSON per l'entrada estàndard:
//   [{url, method, headers, bodyB64, followRedirects, validateCerts}]
// i escriu: [{ok, error, status, headers, bodyB64, url}]
import { Agent, setGlobalDispatcher } from "undici";

const entrada = JSON.parse(await new Promise(r => {
  let s = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", d => (s += d));
  process.stdin.on("end", () => r(s));
}));

// Com Google: espera prou a connectar i no obre massa connexions alhora al mateix servidor
// (amb 9 consultes simultànies, les dades obertes de la Generalitat tallaven la connexió).
setGlobalDispatcher(new Agent({ connect: { timeout: 60000 }, connections: 4 }));
const insegur = new Agent({ connect: { rejectUnauthorized: false, timeout: 60000 }, connections: 4 });
// 02.12.2026: Ràdio Capital tarda 15-25 s per article i el guió n'obre uns 70;
// amb 4 connexions no hi arribaven a temps. Per a aquestes webs lentes, 12.
const WEBS_LENTES = /(^|\.)radiocapital\.cat$/i;
const lentes = new Agent({ connect: { timeout: 60000 }, connections: 12 });
function dispatcher(p, url) {
  if (p.validateCerts === false) return insegur;
  try { if (WEBS_LENTES.test(new URL(url).hostname)) return lentes; } catch (e) {}
  return undefined;
}
const TEMPS_MS = 180000;   // algunes consultes de dades obertes triguen més d'un minut

async function una(p) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TEMPS_MS);
  try {
    let url = p.url;
    let method = (p.method || "GET").toUpperCase();
    let body = p.bodyB64 != null ? Buffer.from(p.bodyB64, "base64") : undefined;
    let r;
    // Les redireccions es fan a mà per poder deixar-les de seguir (followRedirects: false).
    for (let salts = 0; salts < 10; salts++) {
      r = await fetch(url, {
        method, headers: p.headers || {}, body: ["GET", "HEAD"].includes(method) ? undefined : body,
        redirect: "manual", signal: ctrl.signal, dispatcher: dispatcher(p, url)
      });
      const loc = r.headers.get("location");
      if (p.followRedirects === false || ![301, 302, 303, 307, 308].includes(r.status) || !loc) break;
      url = new URL(loc, url).toString();
      if (r.status === 303 || ((r.status === 301 || r.status === 302) && method === "POST")) {
        method = "GET";
        body = undefined;
      }
    }
    const buf = Buffer.from(await r.arrayBuffer());
    const headers = {};
    r.headers.forEach((v, k) => {
      // Noms com els dona Apps Script (Content-Type, Set-Cookie...).
      const nom = k.replace(/(^|-)([a-z])/g, (m, a, b) => a + b.toUpperCase());
      headers[nom] = headers[nom] !== undefined ? [].concat(headers[nom], v) : v;
    });
    return { ok: true, status: r.status, headers, bodyB64: buf.toString("base64"), url };
  } catch (e) {
    return { ok: false, error: String(e && e.cause ? e.cause.code || e.cause.message || e.message : e) };
  } finally {
    clearTimeout(t);
  }
}

// Fins a 3 intents més si la connexió falla (no si el servidor respon amb un
// error). 21.10.2026: les dades obertes de la Generalitat tallen (ECONNRESET)
// algunes de les consultes simultànies de la contractació; un sol reintent no
// n'hi havia prou.
// 28.12.2026: els fitxers de dades de GitHub (raw.githubusercontent.com) de
// vegades tornen un 503 passatger (recordatori del sots-25, butlletins): les
// lectures (GET) que hi tornen 429 o 5xx també es repeteixen.
const GITHUB_RAW = /^https:\/\/raw\.githubusercontent\.com\//i;
function passatgerGitHub(p, r) {
  return r.ok && (r.status === 429 || r.status >= 500) &&
    (p.method || "GET").toUpperCase() === "GET" && GITHUB_RAW.test(p.url);
}
async function ambReintent(p) {
  let r = await una(p);
  for (const espera of [3000, 8000, 15000]) {
    const tallada = !r.ok && /CONNECT_TIMEOUT|ECONNRESET|ETIMEDOUT|EAI_AGAIN|SOCKET|aborted|other side closed/i.test(r.error);
    if (!tallada && !passatgerGitHub(p, r)) return r;
    await new Promise(res => setTimeout(res, espera + Math.random() * 2000));
    r = await una(p);
  }
  return r;
}

// 02.12.2026: límit per a tot el paquet. shim.js mata aquest procés als 400 s i
// abans es perdien totes les respostes (p. ex. els 70 articles de Ràdio Capital
// quan la web va lenta). Ara, als 330 s es tornen les que ja han arribat i les
// que falten surten com a HTTP 504 (amb muteHttpExceptions, el codi les descarta).
const LIMIT_PAQUET_MS = 330000;
const limit = new Promise(res => setTimeout(res, LIMIT_PAQUET_MS, "límit"));
const fetes = new Array(entrada.length).fill(null);
await Promise.race([
  Promise.all(entrada.map((p, i) => ambReintent(p).then(r => { fetes[i] = r; }))),
  limit
]);
const sortida = fetes.map((r, i) => r || {
  ok: true, status: 504, headers: { "Content-Type": "text/plain" },
  bodyB64: Buffer.from("Temps esgotat (límit del paquet de peticions)").toString("base64"), url: entrada[i].url
});
process.stdout.write(JSON.stringify(sortida), () => process.exit(0));
