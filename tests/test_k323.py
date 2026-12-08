"""K3.23 (Teemu 8.12.2026): vaiheistettu tutkimussuunnitelma. Lähtötietopaketin kohta voi kuulua myöhempään
vaiheeseen ("vaihe": 2, "ehto"): se odottaa eikä ole kesken, puute, kalustoa eikä tunnistuksen vihje, kunnes
siihen kirjataan. Lisäksi haastattelukysymykset tutkimuksen paketissa (Haastattelu ja aineisto).
Testipaketti tehdään tässä (ei asiakastietoja). Ajo: python3 tests/test_k323.py"""
import asyncio, subprocess, sys, time, os, json, zipfile, tempfile
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T); OUT = T + "/kuvat"; os.makedirs(OUT, exist_ok=True)
P1 = 8795
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(P1)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.2)
fails = []
def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, i)
    if not c: fails.append(n)
L = lambda o: {"tiedosto": "Tarjous.pdf", "sivu": 2, "ote": o}
PAKETTI = {"muoto": "kuva-sanelu-lahtotiedot", "versio": 1, "kohde": {"nimi": "HARJOITUS vaiheistettu"},
  "raportti": {"arvo": "tutkimusseloste", "varmuus": "varma", "lahde": L("tutkimukset")},
  "suunnitelma": [
    {"menetelma": "aisti", "kuvaus": "sokkeli ja halkeamat", "vaihe": 1, "lahde": L("aisti")},
    {"menetelma": "pintakosteus", "kuvaus": "lattiat", "lahde": L("pk")},
    {"menetelma": "rh", "maara": 3, "kuvaus": "alustäyttö ja betonilaatta", "vaihe": 2, "ehto": "toteutetaan, jos alkututkimus tukee tutkimustarvetta", "lahde": L("rh")},
    {"menetelma": "avaus", "maara": 4, "naytteet": 4, "kuvaus": "seinien alaosat", "vaihe": 2, "ehto": "toteutetaan, jos alkututkimus tukee tutkimustarvetta", "lahde": L("ra")}],
  "katselmus": {"kysymykset": [{"teksti": "Missä ikkunoissa on toimintahäiriöitä?", "peruste": "s. 2"}],
                "aineistopyynnot": [{"teksti": "Viemärikuvauksen raportti", "peruste": "s. 2"}]}}
ZIP = tempfile.mktemp(suffix=".zip")
with zipfile.ZipFile(ZIP, "w") as z: z.writestr("paketti.json", json.dumps(PAKETTI, ensure_ascii=False))
ALKU = "try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks_tutkija','Teemu Testaaja');localStorage.setItem('ks.kirjauksia','9');sessionStorage.setItem('x','1')}}catch(e){}"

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
        await (await fc.value).set_files(ZIP); await pg.wait_for_timeout(2500)
        t = await pg.evaluate("document.body.textContent")
        check("esikatselu: vaihe 2 näkyy otsikossa", "Vaihe 2, tarvittaessa: Rakenteen RH-mittaus" in t, "")
        await pg.click("text=Ota valitut käyttöön"); await pg.wait_for_timeout(2500)
        kid = await pg.evaluate("App.S.kohde.id")
        s = await pg.evaluate("App.S.kohde.suunnitelma.map((p) => [p.menetelma, p.vaihe || 1, !!p.odottaa, App.Model.kohtaValmis(p)])")
        check("vaihe 2 kohdat odottavat, vaihe 1 kesken", s == [["aisti", 1, False, False], ["pintakosteus", 1, False, False], ["rh", 2, True, True], ["avaus", 2, True, True]], s)
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1300)
        t = await pg.evaluate("document.querySelector('main').innerText")
        check("kohdesivu: Vaihe 2, tarvittaessa -otsikko ja ehto", "VAIHE 2, TARVITTAESSA" in t.upper() and "alkututkimus tukee" in t, t[:400])
        check("kohdesivu: Haastattelu ja aineisto", "Haastattelu ja aineisto" in t, "")
        await pg.screenshot(path=OUT + "/k323_kohdesivu.png", full_page=True)
        r = await pg.evaluate("Check.puutteet().filter((x) => x.tyyppi === 'kohta').map((x) => x.otsikko)")
        check("viimeistely: vain vaiheen 1 kohdat", len(r) == 2 and not any("RH" in x or "avaus" in x.lower() for x in r), r)
        r = await pg.evaluate("Kalusto && Kalusto.menetelmat ? Kalusto.menetelmat() : null")
        if r is not None: check("kalusto: ei vaiheen 2 menetelmiä", "rh" not in r and "avaus" not in r, r)
        # Kirjaus vaiheen 2 menetelmällä aloittaa kohdan
        await pg.evaluate("""async () => { const k = App.S.kohde, t = k.tilat[0];
          const h = App.Model.newHavainto(k, { menetelma: 'rh' }); h.sanelu = 'RH1 porareikä laatasta'; h.auto = {};
          await Auto.apply(h); h.menetelma = 'rh'; await App.Model.saveHavainto(h); }""")
        s = await pg.evaluate("App.S.kohde.suunnitelma.filter((p) => p.menetelma === 'rh').map((p) => [App.Model.kohtaOdottaa(p), App.Model.kohtaTehty(p)])")
        check("kirjaus aloittaa vaiheen 2 kohdan", s == [[False, 1]], s)
        r = await pg.evaluate("Check.puutteet().filter((x) => x.tyyppi === 'kohta').map((x) => x.otsikko)")
        check("  aloitettu kohta näkyy viimeistelyssä", len(r) == 3, r)
        # Vienti
        async with pg.expect_download() as dl:
            await pg.evaluate("Export.run(true)")
        z = zipfile.ZipFile(await (await dl.value).path()); j = json.loads(z.read("havainnot.json")); md = z.read("havainnot.md").decode(); lue = z.read("LUE_MINUT.txt").decode()
        ts = j["tutkimussuunnitelma"]
        check("JSON: vaihe, ehto, aloitettu", [(x.get("vaihe"), x.get("aloitettu")) for x in ts] == [(None, None), (None, None), (2, True), (2, False)], [(x.get("vaihe"), x.get("aloitettu")) for x in ts])
        check("md: Vaihe 2, ei aloitettu", "Vaihe 2, ei aloitettu (toteutetaan, jos alkututkimus tukee tutkimustarvetta)" in md)
        check("LUE_MINUT: myöhemmän vaiheen kohdat", "Myöhemmän vaiheen kohdat" in lue)
        check("haastattelu vientiin", "katselmus" in j and j["katselmus"]["aineistopyynnot"][0]["pyynto"] == "Viemärikuvauksen raportti", j.get("katselmus"))
        check("ei JS-virheitä", not errs, errs)
        await b.close()
    srv.terminate()
    print("\nVIRHEITÄ: " + ", ".join(fails) if fails else "\nKAIKKI OK")
    sys.exit(1 if fails else 0)
asyncio.run(main())
