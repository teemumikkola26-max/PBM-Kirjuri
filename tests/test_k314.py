"""K3.14: useampi tutkimus samassa kohteessa (Teemu 4.12.2026): esim. rakenneavaukset tänään ja
kuitunäytteet ensi viikolla, kummastakin oma raportti. Osa 1 puhelimessa, osa 2 kaksi puhelinta pilven kautta.
Ajo: python3 tests/test_k314.py"""
import asyncio, subprocess, sys, time, os, json, zipfile, io
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T); OUT = T + "/kuvat"; os.makedirs(OUT, exist_ok=True)
ZIP = "/home/claude/testi/lahtotiedot-HARJOITUS_PBM_1krs.zip"
P1, P2 = 8783, 8784
srv1 = subprocess.Popen([sys.executable, "-m", "http.server", str(P1)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
srv2 = subprocess.Popen([sys.executable, os.path.join(JUURI, "tools", "testipalvelin.py"), str(P2)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.2)
fails = []
def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, i)
    if not c: fails.append(n)

ALKU = "try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks_tutkija','Teemu Testaaja');localStorage.setItem('ks.kirjauksia','9');sessionStorage.setItem('x','1')}}catch(e){}"
KIRJAA = """async ([m, tunnus, tulos]) => { const k = App.S.kohde, t = k.tilat.find((x) => x.tunnus === tunnus);
  const h = App.Model.newHavainto(k, { menetelma: m, tilaId: t.id }); h.sijainti.kerrosId = t.kerrosId; if (tulos) h.tulos = tulos;
  Auto.autoTunnus(h); await App.Model.saveHavainto(h); return { id: h.id, tunnus: h.kentat.tunnus || null, nro: h.nro, tid: h.tutkimusId }; }"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); errs = []
        U = f"http://localhost:{P1}/index.html"
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", accept_downloads=True)
        await ctx.add_init_script(ALKU)
        pg = await ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(U); await pg.wait_for_timeout(900)
        await pg.click('[data-act="newKohde"]'); await pg.wait_for_timeout(500)
        async with pg.expect_file_chooser() as fc:
            await pg.click('[data-uk="paketti"]')
        await (await fc.value).set_files(ZIP); await pg.wait_for_timeout(3000)
        await pg.click("text=Ota valitut käyttöön"); await pg.wait_for_timeout(2500)
        kid = await pg.evaluate("App.S.kohde.id")
        rap1 = await pg.evaluate("App.S.kohde.raportti")

        # --- Tutkimus 1: rakenneavaus ja aistinvarainen, tila 131 rajattu pois ---
        ra1 = await pg.evaluate(KIRJAA, ["avaus", "129", None])
        await pg.evaluate(KIRJAA, ["aisti", "129", "ok"])
        t131 = await pg.evaluate("""async () => { const k = App.S.kohde, t = k.tilat.find((x) => x.tunnus === '131');
          t.merkinta = { tila: 'rajattu', syy: 'Ei kuulu tutkimukseen', aika: Date.now() }; k.projektinro = 'P-111'; await App.Model.saveKohde(); return t.id; }""")
        check("tutkimus 1: rakenneavaus RA1", ra1["tunnus"] == "RA1", ra1)
        await pg.goto(U + "#/x"); await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1000)
        check("yksi tutkimus: kohdesivulla ei tutkimusriviä", await pg.locator(".tk-rivi").count() == 0)

        # --- Uusi tutkimus: kuitunäytteet ---
        await pg.evaluate("document.querySelectorAll('details').forEach((d) => d.open = true)")
        await pg.click('[data-act="uusiTutkimus"]'); await pg.wait_for_timeout(500)
        await pg.screenshot(path=OUT + "/k314_01_uusi_tutkimus.png")
        await pg.click(".sheet [data-rv-muut]"); await pg.click('.sheet [data-rv="haittaaine"]')
        await pg.fill(".sheet [data-nimi]", "Kuitunäytteet"); await pg.click(".sheet [data-luo]"); await pg.wait_for_timeout(900)
        r = await pg.evaluate("""(t131) => { const k = App.S.kohde; return { n: App.S.havainnot.length, muut: App.S.muutHavainnot.length, rap: k.raportti, olet: k.oletusMenetelma,
          pnro: k.projektinro || null, tila131: App.Model.tilaStatus(App.Model.tila(t131)), tk: k.tutkimukset.length, rivi: (document.querySelector('.tk-rivi') || {}).textContent || '',
          harmaat: document.querySelectorAll('.u-plan .pin.muu').length }; }""", t131)
        await pg.screenshot(path=OUT + "/k314_02_kohdesivu.png")
        check("uusi tutkimus: omat kirjaukset tyhjät, aiemmat taustalla", r["n"] == 0 and r["muut"] == 2 and r["tk"] == 2, r)
        check("uusi tutkimus: oma raportti ja menetelmä", r["rap"] == "haittaaine" and r["olet"] == "nayte", r)
        check("uusi tutkimus: projektinumero ja tilojen rajaus eivät periydy", r["pnro"] is None and r["tila131"] == "ei_tutkittu", r)
        check("kohdesivu: Tutkimus 2 / 2 · Kuitunäytteet", "Tutkimus 2 / 2" in r["rivi"] and "Kuitunäytteet" in r["rivi"], r["rivi"])
        check("pohjakuvassa aiemman tutkimuksen kirjaukset harmaina", r["harmaat"] == 2, r)

        # Harmaa merkki: näyte tästä avauksesta
        await pg.evaluate("(id) => document.querySelector('.u-plan [data-muu=\"' + id + '\"]').click()", ra1["id"])
        await pg.wait_for_timeout(400)
        txt = await pg.inner_text(".sheet")
        check("harmaan merkin tiedot: tutkimus ja tunnus", "RA1" in txt and "Näyte tästä avauksesta" in txt, txt[:200])
        await pg.click('.sheet [data-a="nayte"]'); await pg.wait_for_timeout(1200)
        h = await pg.evaluate("location.hash")
        check("näyte avauksesta: kamera samaan kohtaan, avauksen tunnus mukaan", "menetelma=nayte" in h and "avaus=RA1" in h and "paikka=" + ra1["id"] in h, h)

        # Tutkimus 2: kirjaukset, tunnukset ja numerot jatkuvat
        ra2 = await pg.evaluate(KIRJAA, ["avaus", "118", None])
        tid2 = await pg.evaluate("App.S.kohde.tutkimusId")
        check("tunnukset ja numerot jatkuvat koko kohteessa (RA2, 3.)", ra2["tunnus"] == "RA2" and ra2["nro"] == 3 and ra2["tid"] == tid2, ra2)

        # Raportointipaketti tutkimuksesta 2
        await pg.goto(U + "#/x"); await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(900)
        async with pg.expect_download() as dl:
            await pg.evaluate("Export.run(true)")
        d = await dl.value
        zp = await d.path(); nimi = d.suggested_filename
        z = zipfile.ZipFile(zp); j = json.loads(z.read("havainnot.json")); md = z.read("havainnot.md").decode()
        check("paketin nimessä tutkimus", "Kuitunaytteet" in nimi or "Kuitun" in nimi, nimi)
        check("paketissa vain tämän tutkimuksen kirjaukset, numero jatkuu (H03)", [x["tunnus"] for x in j["havainnot"]] == ["H03"], [x["tunnus"] for x in j["havainnot"]])
        mt = j.get("muut_tutkimukset") or []
        check("paketissa muut tutkimukset taustana (H01, H02, RA1)", len(mt) == 1 and [x["tunnus"] for x in mt[0]["kirjaukset"]] == ["H01", "H02"] and mt[0]["kirjaukset"][0]["mittauspisteen_tunnus"] == "RA1", mt)
        check("md: tutkimus ja muut tutkimukset", "Tutkimus: Kuitunäytteet" in md and "Saman kohteen muut tutkimukset" in md, "")
        check("LUE_MINUT kertoo useasta tutkimuksesta", "useampi tutkimus" in z.read("LUE_MINUT.txt").decode())

        # Takaisin tutkimukseen 1
        await pg.click(".tk-rivi"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=OUT + "/k314_03_tutkimukset.png")
        await pg.click(".sheet [data-tk]:not([aria-pressed=true])"); await pg.wait_for_timeout(900)
        r = await pg.evaluate("(t131) => { const k = App.S.kohde; return { n: App.S.havainnot.length, muut: App.S.muutHavainnot.length, rap: k.raportti, pnro: k.projektinro, tila131: App.Model.tilaStatus(App.Model.tila(t131)) }; }", t131)
        check("vaihto takaisin: tutkimuksen 1 tiedot palaavat", r["n"] == 2 and r["muut"] == 1 and r["rap"] == rap1 and r["pnro"] == "P-111" and r["tila131"] == "rajattu", r)
        # Säilyy uudelleenkäynnistyksessä
        await pg.reload(); await pg.wait_for_timeout(1500)
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1000)
        r = await pg.evaluate("() => ({ n: App.S.havainnot.length, rap: App.S.kohde.raportti, tk: App.S.kohde.tutkimukset.length })")
        check("tallentuu: aktiivinen tutkimus ja tiedot säilyvät", r["n"] == 2 and r["rap"] == rap1 and r["tk"] == 2, r)
        # Yhteinen muoto (pilvi): kummankin tutkimuksen tiedot tallessa
        r = await pg.evaluate("""(t131) => { const c = Tutkimukset.kanoninen(App.S.kohde); const t = c.tilat.find((x) => x.id === t131);
          return { r1: c.tutkimukset[0].raportti, p1: c.tutkimukset[0].projektinro, r2: c.tutkimukset[1].raportti, raj: t.merkinta && t.merkinta.tila, ei_muut: !c._muut }; }""", t131)
        check("yhteinen muoto: molempien tutkimusten tiedot", r["r1"] == rap1 and r["p1"] == "P-111" and r["r2"] == "haittaaine" and r["raj"] == "rajattu" and r["ei_muut"], r)

        # --- Osa 2: pilvi, kaksi puhelinta ---
        U2 = f"http://localhost:{P2}/index.html"
        async def laite():
            c = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
            await c.add_init_script(ALKU)
            q = await c.new_page(); q.on("pageerror", lambda e: errs.append("pilvi: " + str(e)))
            await q.goto(U2); await q.wait_for_timeout(800); await q.click("[data-login]"); await q.wait_for_timeout(800)
            return q
        A = await laite()
        kid2 = await A.evaluate("""async () => { const k = App.Model.newKohde({ nimi: 'Monitutkimus' }); k.pilvi = true; Raportit.aseta(k, 'tutkimusseloste'); k.tilat = [{ id: 't1', tunnus: '101', nimi: 'Luokka' }];
          await DB.put('kohteet', k); location.hash = '#/k/' + k.id; await new Promise((r) => setTimeout(r, 500));
          const h = App.Model.newHavainto(App.S.kohde, { menetelma: 'avaus', tilaId: 't1' }); Auto.autoTunnus(h); await App.Model.saveHavainto(h);
          await Sync.run('testi'); return k.id; }""")
        await A.evaluate("document.querySelectorAll('details').forEach((d) => d.open = true)")
        await A.click('[data-act="uusiTutkimus"]'); await A.wait_for_timeout(400)
        await A.click(".sheet [data-rv-muut]"); await A.click('.sheet [data-rv="haittaaine"]'); await A.click(".sheet [data-luo]"); await A.wait_for_timeout(700)
        await A.evaluate("""async () => { const h = App.Model.newHavainto(App.S.kohde, { menetelma: 'nayte', tilaId: 't1' }); await App.Model.saveHavainto(h); await Sync.run('t'); }""")
        await A.wait_for_timeout(500)
        B = await laite(); await B.wait_for_timeout(1200)
        await B.click("[data-hae]"); await B.wait_for_timeout(2500)
        r = await B.evaluate("() => ({ tk: App.S.kohde.tutkimukset.length, n: App.S.havainnot.length, muut: App.S.muutHavainnot.length, rap: App.S.kohde.raportti })")
        check("pilvi: toinen puhelin saa molemmat tutkimukset (avautuu uusin)", r["tk"] == 2 and r["n"] == 1 and r["muut"] == 1 and r["rap"] == "haittaaine", r)
        # B vaihtaa tutkimukseen 1 ja kirjaa; A pysyy tutkimuksessa 2
        await B.evaluate("""async () => { await Tutkimukset.vaihda(App.S.kohde.tutkimukset[0].id); const h = App.Model.newHavainto(App.S.kohde, { menetelma: 'aisti', tilaId: 't1' }); h.tulos = 'ok'; await App.Model.saveHavainto(h); await Sync.run('t'); }""")
        await B.wait_for_timeout(500)
        await A.evaluate("Sync.run('t')"); await A.wait_for_timeout(1000)
        r = await A.evaluate("() => ({ akt: App.S.kohde.tutkimusId === App.S.kohde.tutkimukset[1].id, n: App.S.havainnot.length, muut: App.S.muutHavainnot.length, rap: App.S.kohde.raportti })")
        check("pilvi: toisen puhelimen tutkimusvalinta ei vaihda omaa, uusi kirjaus taustalle", r["akt"] and r["n"] == 1 and r["muut"] == 2 and r["rap"] == "haittaaine", r)
        r = await B.evaluate("() => ({ rap: App.S.kohde.raportti, n: App.S.havainnot.length })")
        check("pilvi: tutkimuksen 1 raportti säilyy toisessa puhelimessa", r["rap"] == "tutkimusseloste" and r["n"] == 2, r)
        check("ei JS-virheitä", not errs, errs[:3])
        await b.close()

asyncio.run(main()); srv1.terminate(); srv2.terminate()
print("KAIKKI OK" if not fails else "VIRHEITÄ: " + ", ".join(fails)); sys.exit(1 if fails else 0)
