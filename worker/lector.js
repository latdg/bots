// LECTOR DE PÀGINES — La TdG · 02.12.2026
// Worker de Cloudflare «latdg-lector». Llegeix directament (sense Jina) les webs
// de la llista i en torna l'HTML. Les altres webs les rebutja.
const PERMESOS = [
  "memora.es",
  "diaridegirona.cat",
  "tvcostabrava.com",
  "govern.cat",
  "labisbal.cat",
  "forallac.cat",
  "corca.cat",
  "cmss.cat",
  "ullastret.cat",
  "baixemporda.cat",
  "gavarres.cat",
  "gerio.cat",
  "forallac.eadministracio.cat",
  "baixemporda.eadministracio.cat",
  "laguait.cat"            // 14.12.2026: cercador de l'hemeroteca (Google no hi arriba)
];

function permesa(host) {
  host = host.replace(/^www\./, "");
  return PERMESOS.includes(host);
}

export default {
  async fetch(request) {
    const adreca = new URL(request.url).searchParams.get("url");
    let desti;
    try { desti = new URL(adreca); } catch (e) {
      return new Response("Falta ?url=", { status: 400 });
    }
    if (!permesa(desti.hostname)) {
      return new Response("Web no permesa", { status: 403 });
    }
    const r = await fetch(desti.toString(), {
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "ca-ES,ca;q=0.9,es;q=0.8"
      }
    });
    // 14.12.2026: es passa també el total de resultats de WordPress (cercador de l'hemeroteca)
    const capcaleres = { "Content-Type": "text/html; charset=utf-8" };
    const totalWp = r.headers.get("X-WP-Total");
    if (totalWp) capcaleres["X-WP-Total"] = totalWp;
    return new Response(await r.text(), {
      status: r.status,
      headers: capcaleres
    });
  }
};
