# =============================================================================
# FRE D'AVISOS — La TdG · 22.12.2026
# Si en una passada el bot d'alertes vol publicar més de 5 avisos, no en publica
# cap i els deixa a la propietat AVISOS_RETINGUTS (Código.js del projecte
# alertes; branca privada estat-bots). Aquí s'envien en un sol missatge al xat
# privat de l'Ignasi, amb tres botons: publicar-los en un sol missatge,
# publicar-los un per un o descartar-los. Si no es toca cap botó, no surt res.
# =============================================================================
import json

import requests

REPO, BRANCA, CAMI = "latdg/apps-script", "estat-bots", "alertes/estat.json"
MAXIM = 3900        # Telegram admet 4.096 caràcters per missatge


def talla(text, maxim=3300):
    return text if len(text) <= maxim else text[:maxim].rsplit("\n", 1)[0] + "\n[…] (n'hi ha més)"


def agrupa(avisos, camp, maxim=MAXIM):
    """Tots els avisos en un sol text; només en fa més d'un si no hi caben."""
    blocs = [""]
    for a in avisos:
        t = a[camp]
        if blocs[-1] and len(blocs[-1]) + len(t) + 2 > maxim:
            blocs.append("")
        blocs[-1] += ("\n\n" if blocs[-1] else "") + t
    return blocs


def text_avis(lot):
    n = len(lot["avisos"])
    return (f"🛑 FRE D'AVISOS: el bot d'alertes volia publicar {n} avisos de cop ({lot['hora']}). "
            "No n'ha sortit cap. Què en faig?\n\n" + talla("\n\n".join(a["text"] for a in lot["avisos"])))


def lots_nous(estat_alertes, vistos):
    lots = json.loads((estat_alertes.get("props") or {}).get("AVISOS_RETINGUTS") or "[]")
    return [x for x in lots if x["id"] not in vistos and x.get("avisos")]


def ronda(bot):
    r = bot.ghe.s.get(f"https://api.github.com/repos/{REPO}/git/ref/heads/{BRANCA}", timeout=30)
    r.raise_for_status()
    sha = r.json()["object"]["sha"]
    if getattr(bot, "sha_alertes", None) == sha:
        return
    dades, _ = bot.ghe.llegeix(REPO, CAMI, BRANCA)
    vistos = bot.estat.setdefault("retinguts", {})
    for lot in lots_nous(dades or {}, vistos):
        b = lambda text, op: [{"text": text, "callback_data": bot.accio(op=op, lot=lot["id"])}]
        bot.tg.envia(text_avis(lot), botons=[b("✅ Publica'ls en un sol missatge", "ret_un"),
                                             b("📨 Publica'ls un per un", "ret_tots"),
                                             b("✖️ Descarta'ls", "ret_no")])
        vistos[lot["id"]] = {"avisos": lot["avisos"]}
        for vell in sorted(vistos)[:-20]:
            del vistos[vell]
        bot.desa_estat()
    bot.sha_alertes = sha


def publica(props, html, whatsapp):
    """Un missatge als canals públics del bot d'alertes. Torna (telegram, whatsapp)."""
    def prova(url, **k):
        try:
            return requests.post(url, timeout=40, **k).ok
        except requests.RequestException:
            return False
    tg = prova(f"https://api.telegram.org/bot{props['TELEGRAM_BOT_TOKEN'].strip()}/sendMessage",
               json={"chat_id": props["TELEGRAM_CHAT_ID"].strip(), "text": html, "parse_mode": "HTML",
                     "disable_web_page_preview": True})
    wa = prova("https://gate.whapi.cloud/messages/text", headers={"Authorization": "Bearer " + props["WHAPI_TOKEN"].strip()},
               json={"to": props["WHAPI_DESTINATARI"].strip(), "body": whatsapp})
    return tg, wa


def boto(bot, acc, missatge_id, text_original):
    lot = bot.estat.get("retinguts", {}).get(acc["lot"])
    if not lot or lot.get("fet"):
        return bot.tg.envia("Aquests avisos ja estan resolts.")
    if acc["op"] == "ret_no":
        lot["fet"] = True
        return bot.tg.edita(missatge_id, text_original + "\n\n✖️ Descartats: no s'ha publicat res.")
    dades, _ = bot.ghe.llegeix(REPO, CAMI, BRANCA)
    props = dades["props"]
    if acc["op"] == "ret_un":
        # Els dos canals es parteixen igual: el text amb format HTML és el més llarg.
        parelles, i = [], 0
        for html in agrupa(lot["avisos"], "html"):
            n = 0
            while i + n < len(lot["avisos"]) and "\n\n".join(a["html"] for a in lot["avisos"][i:i + n + 1]) in html:
                n += 1
            parelles.append((html, "\n\n".join(a["whatsapp"] for a in lot["avisos"][i:i + n])))
            i += n
    else:
        parelles = [(a["html"], a["whatsapp"]) for a in lot["avisos"]]
    lot["fet"] = True          # abans d'enviar: mai no es publica dues vegades
    bot.desa_estat()
    r = [publica(props, h, w) for h, w in parelles]
    tg, wa = sum(x[0] for x in r), sum(x[1] for x in r)
    return bot.tg.edita(missatge_id, text_original + f"\n\n✅ Publicat: Telegram {tg} de {len(r)}, WhatsApp {wa} de {len(r)}.")


def proves():
    av = [{"text": f"avís {i}", "html": f"<b>avís {i}</b>" + "x" * 1000, "whatsapp": f"*avís {i}*"} for i in range(7)]
    estat = {"props": {"AVISOS_RETINGUTS": json.dumps([{"id": "1", "hora": "22.12.2026 18.13 h", "avisos": av}])}}
    assert len(lots_nous(estat, {})) == 1 and not lots_nous(estat, {"1": {}}) and not lots_nous({}, {})
    assert [len(x) <= MAXIM for x in agrupa(av, "html")] == [True, True, True]
    assert len(text_avis({"hora": "x", "avisos": av * 200})) < 4096

    class R:
        def raise_for_status(self): pass
        def json(self): return {"object": {"sha": "s"}}

    class Fals:
        def __init__(self):
            self.estat, self.env, self.ed, self.n = {}, [], [], 0
            self.tg = self.ghe = self.s = self
        def get(self, *a, **k): return R()
        def llegeix(self, *a): return estat, "x"
        def envia(self, t, botons=None): self.env.append((t, botons))
        def edita(self, i, t): self.ed.append(t)
        def desa_estat(self): pass
        def accio(self, **d): self.n += 1; return "a:%d" % self.n
    b = Fals()
    ronda(b); ronda(b)
    assert len(b.env) == 1 and len(b.env[0][1]) == 3
    enviats = []
    global publica
    original, publica = publica, lambda p, h, w: (enviats.append((h, w)) or (True, True))
    try:
        boto(b, {"op": "ret_un", "lot": "1"}, 1, "T")
        boto(b, {"op": "ret_tots", "lot": "1"}, 1, "T")
    finally:
        publica = original
    assert len(enviats) == 3 and sum(w.count("avís") for _, w in enviats) == 7 and sum(h.count("avís") for h, _ in enviats) == 7
    assert "Telegram 3 de 3" in b.ed[0]
