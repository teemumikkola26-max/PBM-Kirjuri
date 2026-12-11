"""K3.21 (Teemu 7.12.2026): kuvasta luettavat tiedot. Raporttiluonnoksen tekee tekoäly, joka lukee mittarin
näytön kuvasta, joten kuvassa näkyvä tieto on tarkistuskohta: kirjaus on kunnossa, kun lukema on kirjattu TAI
kuvassa on tiedon näyttävä kuva (kuvatunnistus tai tutkijan vahvistus "Näkyy kuvassa").
Ajo: python3 tests/test_k321.py"""
import os as _os, sys as _sys; _sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__))); from k5yhteensopivuus import asenna
import asyncio, subprocess, sys, time, os, json, zipfile
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T); OUT = T + "/kuvat"; os.makedirs(OUT, exist_ok=True)
ZIP = "/home/claude/testi/lahtotiedot-HARJOITUS_PBM_1krs.zip"
P1 = 8794
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(P1)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.2)
fails = []
def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, i)
    if not c: fails.append(n)

ALKU = "try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks_tutkija','Teemu Testaaja');localStorage.setItem('ks.kirjauksia','9');sessionStorage.setItem('x','1')}}catch(e){}"

# Kirjaus kuvineen: kuvat = luettelo kuvatunnistuksen tuloksista (None = ei tunnistettu)
LUO = """async ([men, sanelu, kuvat, tila]) => { const k = App.S.kohde, t = k.tilat.find((x) => x.tunnus === (tila || '129'));
  const c = document.createElement('canvas'); c.width = 60; c.height = 40; const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg'));
  const h = App.Model.newHavainto(k, { menetelma: men }); h.sijainti = { kerrosId: t.kerrosId, tilaId: t.id, piste: null }; h.sanelu = sanelu; h.auto = {};
  for (const l of kuvat) { const id = await DB.putFile(k.id, blob, { kind: 'kuva', havaintoId: h.id }); h.kuvat.push(id); if (l !== null) Kuvasta.merkitse(h, id, l); }
  await Auto.apply(h); h.menetelma = men; await App.Model.saveHavainto(h); return h.id; }"""
AUKOT = "(id) => Check.havaintoAukot(App.Model.havainto(id)).map((x) => [x.key, x.tyyppi, x.l])"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); errs = []
        U = f"http://localhost:{P1}/index.html"
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", accept_downloads=True)
        await ctx.add_init_script(ALKU)
        pg = await ctx.new_page(); asenna(pg); pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(U); await pg.wait_for_timeout(900)
        await pg.click('[data-act="newKohde"]'); await pg.wait_for_timeout(500)
        async with pg.expect_file_chooser() as fc:
            await pg.click('[data-uk="paketti"]')
        await (await fc.value).set_files(ZIP); await pg.wait_for_timeout(3000)
        await pg.click("text=Ota valitut käyttöön"); await pg.wait_for_timeout(2500)
        kid = await pg.evaluate("App.S.kohde.id")
        await pg.evaluate("() => { Kuvatunnistus.valmiina = () => false; }")   # testissä ei ladata kuvamallia

        # 1. Paine-ero: mittarin kuva tunnistettu -> lukema luetaan kuvasta, ei puutetta
        h1 = await pg.evaluate(LUO, ["paine", "Paine-ero käytävään 112 nähden.", ["paine"], "113"])
        a = await pg.evaluate(AUKOT, h1)
        check("paine-eromittarin kuva: painesuhde ei ole puute", not any(x[0] == "k:paine" for x in a), a)
        r = await pg.evaluate("(id) => Kuvasta.kuvasta(App.Model.havainto(id)).map((x) => [x.f.k, x.lahde, x.kuvat.length])", h1)
        check("  luetaan kuvasta, peruste kuvatunnistus", r == [["paine", "kuvatunnistus", 1]], r)
        # 2. Kuva ilman tunnistusta -> tarkistuskohta (kysymys), ei kirjoitettava kenttä
        h2 = await pg.evaluate(LUO, ["paine", "Paine-ero ulkoilmaan.", [None], "113"])
        a = await pg.evaluate(AUKOT, h2)
        k2 = [x for x in a if x[0] == "k:paine"]
        check("kuva ilman tunnistusta: kysytään, näkyykö lukema kuvassa", k2 and k2[0][1] == "kuvasta" and "näkyykö kuvassa paine-eromittarin lukema?" in k2[0][2], a)
        # 3. Ei kuvaa -> kuva tai luku
        h3 = await pg.evaluate(LUO, ["paine", "Paine-ero ulkoilmaan.", [], "113"])
        a = await pg.evaluate(AUKOT, h3)
        k3 = [x for x in a if x[0] == "k:paine"]
        check("ei kuvaa: painesuhde (kuva tai luku)", k3 and "kuva tai luku" in k3[0][2], a)
        # 4. Saneltu lukema riittää aina
        h4 = await pg.evaluate(LUO, ["paine", "Paine-ero ulkoilmaan miinus 5 pascalia.", [None], "113"])
        a = await pg.evaluate(AUKOT, h4)
        check("saneltu lukema: ei puutetta", not any(x[0] == "k:paine" for x in a), a)
        # 5. Taito "kysy: paine" -> kysytään aina luku
        a = await pg.evaluate("""(id) => { const o = Taidot.kysyAina; Taidot.kysyAina = (h, k) => k === 'paine';
          const r = Check.havaintoAukot(App.Model.havainto(id)).map((x) => [x.key, x.tyyppi]); Taidot.kysyAina = o; return r; }""", h1)
        check("taito kysy: paine -> luku kysytään, vaikka kuva on", ["k:paine", "kentta"] in a, a)
        # 6. Pintakosteus: vertailu tarvitsee toisen kuvan
        h6 = await pg.evaluate(LUO, ["pintakosteus", "Pintakosteus lattian nurkassa koholla.", ["pintakosteus"], "128"])
        a = await pg.evaluate(AUKOT, h6)
        check("pintakosteus, yksi mittarikuva: havaintokohta kuvasta, vertailu kysytään", not any(x[0] == "k:arvo" for x in a) and any(x[0] == "k:vertailu" and x[1] == "kuvasta" for x in a), a)
        await pg.evaluate("""async (id) => { const h = App.Model.havainto(id), k = App.S.kohde; const c = document.createElement('canvas'); c.width = 60; c.height = 40;
          const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg')); const f = await DB.putFile(k.id, blob, { kind: 'kuva', havaintoId: h.id }); h.kuvat.push(f); Kuvasta.merkitse(h, f, 'pintakosteus'); await App.Model.saveHavainto(h); }""", h6)
        a = await pg.evaluate(AUKOT, h6)
        check("  toinen mittarikuva: vertailu kuvasta", not any(x[0] in ("k:arvo", "k:vertailu") for x in a), a)
        # 7. Rakenneavaus: kerrokset varmistetaan (tunnistus ei riitä)
        h7 = await pg.evaluate(LUO, ["avaus", "Rakenneavaus RA1 ulkoseinän alaosaan.", ["avaus"], "129"])
        a = await pg.evaluate(AUKOT, h7)
        check("rakenneavaus: kerrokset varmistetaan kuvasta", any(x[0] == "k:kerrokset" and x[1] == "kuvasta" and "?" in x[2] for x in a), a)

        # 8. Kirjausnäkymä: "Näkyy kuvassa" ja palautus
        await pg.goto(U + "#/k/" + kid + "/h/" + h7); await pg.wait_for_timeout(1300)
        if await pg.locator('[data-a="aukko"][data-k="k:kerrokset"][aria-expanded="false"]').count():
            await pg.click('[data-a="aukko"][data-k="k:kerrokset"]'); await pg.wait_for_timeout(300)
        await pg.screenshot(path=OUT + "/k321_kysymys.png", full_page=True)
        await pg.click('[data-a="kuvassa"][data-k="kerrokset"]'); await pg.wait_for_timeout(500)
        r = await pg.evaluate("(id) => [Check.havaintoAukot(App.Model.havainto(id)).map((x) => x.key), App.Model.havainto(id).kuvasta, document.querySelectorAll('.chip.poim.kuvasta').length]", h7)
        check("Näkyy kuvassa: kerrokset kuitattu, chip 'kuvasta'", "k:kerrokset" not in r[0] and r[1] == {"kerrokset": {"lahde": "tutkija"}} and r[2] == 1, r)
        await pg.screenshot(path=OUT + "/k321_kuitattu.png", full_page=True)
        await pg.click('.chip.poim.kuvasta'); await pg.wait_for_timeout(400)
        await pg.click('.sheet [data-v="1"]'); await pg.wait_for_timeout(500)
        r = await pg.evaluate("(id) => [Check.havaintoAukot(App.Model.havainto(id)).map((x) => x.key), App.Model.havainto(id).kuvastaEi]", h7)
        check("chip: Ei näy kuvassa -> taas puute", "k:kerrokset" in r[0] and r[1] == ["kerrokset"], r)
        # Tunnistettu kuva + hylkäys: tunnistus ei enää kuittaa
        r = await pg.evaluate("(id) => { const h = App.Model.havainto(id); Kuvasta.hylkaa(h, 'paine'); return Check.havaintoAukot(h).map((x) => x.key); }", h1)
        check("hylätty tunnistus ei kuittaa", "k:paine" in r, r)
        await pg.evaluate("(id) => { const h = App.Model.havainto(id); h.kuvastaEi = []; return App.Model.saveHavainto(h); }", h1)

        # 9. Viimeistely: tarkistuskohta lyhyesti
        r = await pg.evaluate("Check.puutteet().filter((x) => x.tyyppi === 'havainto').map((x) => x.selite)")
        check("viimeistely: 'varmista, näkyykö kuvassa …'", any("varmista, näkyykö kuvassa paine-eromittarin lukema" in x for x in r), r)

        # 10. Vienti: luetaan_kuvista, kirjattu_klo, LUE_MINUT 23
        async with pg.expect_download() as dl:
            await pg.evaluate("Export.run(true)")
        z = zipfile.ZipFile(await (await dl.value).path()); j = json.loads(z.read("havainnot.json")); md = z.read("havainnot.md").decode(); lue = z.read("LUE_MINUT.txt").decode()
        hv = [x for x in j["havainnot"] if x["luetaan_kuvista"]]
        p1 = [x for x in hv if x["menetelma"] == "Paine-eromittaus"]
        check("JSON: luetaan_kuvista kuvaviitteineen", p1 and p1[0]["luetaan_kuvista"][0]["kentta"] == "Painesuhde" and p1[0]["luetaan_kuvista"][0]["kuvat"][0].startswith("kuvat/") and "tunnisti" in p1[0]["luetaan_kuvista"][0]["peruste"], p1[:1] and p1[0]["luetaan_kuvista"])
        check("JSON: kirjattu_klo", all(" klo " in x["kirjattu_klo"] for x in j["havainnot"]), j["havainnot"][0].get("kirjattu_klo"))
        check("md: luetaan kuvasta -rivi", "Painesuhde: luetaan kuvasta kuvat/" in md and "- Kirjattu: " in md)
        check("LUE_MINUT: kohta 23", "23. Kuvasta luettavat tiedot" in lue)

        # 11. Kamera: tarkistuslistassa (kuva)
        await pg.goto(U + "#/k/" + kid + "/kuvaus/" + h1); await pg.wait_for_timeout(1500)
        t = await pg.evaluate("(document.querySelector('[data-need]') || {}).textContent || ''")
        check("kameran tarkistuslista: Painesuhde (kuva) rastitettu", "✓ Painesuhde (kuva)" in t, t)

        # 12. Katselmus ilman pakettia: perushaastattelu (Ylikylä 7.12.2026)
        await pg.evaluate("async () => { const k = App.S.kohde; k.raportti = 'katselmus'; k.suunnitelma = []; k.katselmus = null; await App.Model.saveKohde(); }")
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1200)
        t = await pg.evaluate("document.querySelector('main').textContent")
        check("kohteen sivu: Seuraavaksi perushaastattelu", "Perushaastattelu" in t, t[:200])
        await pg.goto(U + "#/k/" + kid + "/katselmus"); await pg.wait_for_timeout(1200)
        n = await pg.evaluate("[document.querySelectorAll('#kysymykset .ks-kohta').length, document.querySelectorAll('#aineisto .ks-kohta').length]")
        check("katselmus: 5 kysymystä ja 2 aineistopyyntöä", n == [5, 2], n)
        await pg.fill('[data-vast="perus-kysymykset-1"]', "Pakokaasun haju, ajoittain aamupäivisin."); await pg.wait_for_timeout(900)
        await pg.screenshot(path=OUT + "/k321_perushaastattelu.png", full_page=True)
        m = await pg.evaluate("document.querySelector('#kysymykset .card-h .meta').textContent")
        check("vastaus päivittää laskurin (1/5)", m == "1/5", m)
        v = await pg.evaluate("Katselmus.vienti().katselmus")
        check("vienti: vain kysytyt perushaastattelun kohdat", len(v["kysymykset"]) == 1 and "ajoittaista" in v["kysymykset"][0]["kysymys"] and v["aineistopyynnot"] == [], v)

        # 13. K3.22: rakennekerrokset sanelusta (muovi, paksuus ilman yksikköä)
        kk = await pg.evaluate("""() => ["rakenne sisältä kipsilevy 13 mm, muovi, mineraalivilla 150 ja tuulensuojalevy",
          "betoni 80, eps 100, rh 85 prosenttia", "kipsilevy, mineraalivilla 50 % kostunut"].map((s) => FieldFill.scalarValue({ k: 'kerrokset', l: 'Rakennekerrokset', t: 'textarea' }, FieldFill.prep(s)))""")
        check("kerrokset: muovi ja 150 mm", kk[0] == "kipsilevy 13 mm, muovi, mineraalivilla 150 mm, tuulensuojalevy", kk[0])
        check("kerrokset: prosentti ei ole paksuus", kk[1] == "betoni 80 mm, eps 100 mm" and kk[2] == "kipsilevy, mineraalivilla", kk)

        check("ei JS-virheitä", not errs, errs)
        await b.close()
    srv.terminate()
    print("\nVIRHEITÄ: " + ", ".join(fails) if fails else "\nKAIKKI OK")
    sys.exit(1 if fails else 0)

asyncio.run(main())
