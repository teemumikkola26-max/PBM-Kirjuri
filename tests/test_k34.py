"""K3.4: Tuo paketti suoraan tiedostovalinnasta, paine-eron mittaussuunta (seuranta ja kertamittaus),
tyyppikilpi laitetta koskevassa kirjauksessa. Ajo: python3 tests/test_k34.py [polku/lahtotiedot.zip]"""
import os as _os, sys as _sys; _sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__))); from k5yhteensopivuus import asenna
import asyncio, subprocess, sys, time, os
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T); OUT = T + "/kuvat"; os.makedirs(OUT, exist_ok=True)
ZIP = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/testi/lahtotiedot-HARJOITUS_PBM_1krs.zip"
P = 8798
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(P)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = f"http://localhost:{P}/index.html"; fails = []
def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, i)
    if not c: fails.append(n)

async def kirjaa(pg, kid, tila, teksti):
    await pg.goto(U + "#/k/" + kid + "/kuvaus?tila=" + tila); await pg.wait_for_timeout(1200)
    await pg.click("[data-c=shot]"); await pg.wait_for_timeout(900)
    await pg.fill("[data-text]", teksti); await pg.wait_for_timeout(300)
    await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(1100)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]); errs = []
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", permissions=["camera"])
        await ctx.add_init_script("try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks_tutkija','Testi Tutkija');localStorage.setItem('ks.kirjauksia','9');sessionStorage.setItem('x','1')}}catch(e){}")
        pg = await ctx.new_page(); asenna(pg); pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(U); await pg.wait_for_timeout(900)
        await pg.click('[data-act="newKohde"]'); await pg.wait_for_timeout(500)
        async with pg.expect_file_chooser() as fc:
            await pg.click('[data-uk="paketti"]')
        await (await fc.value).set_files(ZIP); await pg.wait_for_timeout(3000)
        txt = await pg.inner_text("body")
        check("Tuo paketti -> suoraan tarkistukseen", "Ota valitut käyttöön" in txt, txt[:120])
        await pg.screenshot(path=OUT + "/k34_01_paketti.png")
        await pg.click("text=Ota valitut käyttöön"); await pg.wait_for_timeout(2500)
        txt = await pg.inner_text("body")
        if "Liitä" in txt or "pohjakuv" in txt.lower():
            pass
        kid = await pg.evaluate("App.S.kohde && App.S.kohde.id")
        n = await pg.evaluate("App.S.kohde.tilat.length")
        check("paketti tuotu: 39 tilaa", n == 39, n)
        tid = lambda tu: pg.evaluate("App.S.kohde.tilat.find(t=>t.tunnus==='%s').id" % tu)
        t113, t112, t111, t108, t106 = [await tid(x) for x in ("113", "112", "111", "108", "106")]
        # Seuranta: paine-ero sanelusta
        await kirjaa(pg, kid, t111, "Olosuhdeseuranta, paine-ero, loggeri 5, eteiseen nähden.")
        sr = await pg.evaluate("(App.S.kohde.seuranta||[]).map(x=>[x.nro,x.suure,x.verrattuna,x.sijainti.tilaId,x.muistiinpano,JSON.stringify(Seuranta.suuntaSanelusta(x.muistiinpano,x.sijainti.tilaId))])")
        print(await pg.evaluate("App.S.kohde.tilat.filter(t=>['108','111'].includes(t.tunnus)).map(t=>[t.id,t.tunnus,t.nimi])"))
        check("seuranta paine-ero: suunta sanelusta", sr and sr[-1][1] == "paine" and sr[-1][2] == t108, sr)
        mid = await pg.evaluate("App.S.kohde.seuranta.slice(-1)[0].id")
        await pg.goto(U + "#/k/" + kid + "/seuranta/" + mid); await pg.wait_for_timeout(1200)
        txt = await pg.inner_text("body")
        check("laitesivu: selkokielinen lause", "Miinusmerkkinen lukema = tila 111" in txt and "108" in txt, txt[txt.find("Mitä mittari"):txt.find("Mitä mittari") + 300])
        await pg.screenshot(path=OUT + "/k34_02_seuranta_paine.png", full_page=True)
        await pg.click('[data-a="verr"]'); await pg.wait_for_timeout(500)
        check("verrattuna ulkoilma", await pg.evaluate("App.S.kohde.seuranta.slice(-1)[0].verrattuna") == "ulko")
        # Kertamittaus: Verrattuna sanelusta
        await kirjaa(pg, kid, t113 + "&menetelma=paine", "Paine-eromittaus, painesuhde plus 3,1 pascalia huoltokäytävään nähden.")
        h = await pg.evaluate("(()=>{const h=App.S.havainnot.slice().sort((a,b)=>b.created-a.created)[0];return [h.menetelma,h.kentat.paine,h.kentat.verrattuna,h.sanelu,App.S.havainnot.length]})()")
        check("kertamittaus: verrattuna sanelusta", h[0] == "paine" and h[2] and "112" in h[2], h)
        # Tyyppikilpi
        await kirjaa(pg, kid, t106 + "&menetelma=aisti", "Lämmönjakokeskus, venttiilin kohdalla vuotojälkiä.")
        au = await pg.evaluate("(()=>{const h=App.S.havainnot.slice().sort((a,b)=>b.created-a.created)[0];return [h.id,Check.havaintoAukot(h).map(x=>x.key)]})()")
        check("tyyppikilpi kysytään", "tyyppikilpi" in au[1], au[1])
        await pg.goto(U + "#/k/" + kid + "/h/" + au[0] + "?puutteet=1"); await pg.wait_for_timeout(1000)
        await pg.screenshot(path=OUT + "/k34_03_tyyppikilpi.png", full_page=True)
        au2 = await pg.evaluate("(()=>{const h=App.S.havainnot.find(x=>x.id==='%s');h.sanelu+=' Tyyppikilpi: merkki X, malli Y.';return Check.havaintoAukot(h).map(x=>x.key)})()" % au[0])
        check("merkki sanelussa -> ei kysytä", "tyyppikilpi" not in au2, au2)
        # Vienti: LUE_MINUT-rivit
        md = await pg.evaluate("(async()=>{const j=await Export.koonti?Export.koonti():null;return j})()")
        check("ei virheitä", not errs, errs)
        await b.close()
    srv.terminate()
    print("\nKAIKKI OK" if not fails else "\nFAILS " + str(fails))

asyncio.run(main())
