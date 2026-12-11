"""K3.6: Valmis kysyy puuttuvan menetelmän ja tilan (ohitettavissa), kohdesivun vierityskohta säilyy,
kirjauksen poisto, sumea menetelmätunnistus, tasaantumisaika minuuteista, mitat eivät ole tiloja,
tulosvalinta poistettu, RH-lukemat havaintokuvasta. Ajo: python3 tests/test_k36.py [lahtotiedot.zip]"""
import os as _os, sys as _sys; _sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__))); from k5yhteensopivuus import asenna
import asyncio, subprocess, sys, time, os, base64
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T); OUT = T + "/kuvat"; os.makedirs(OUT, exist_ok=True)
ZIP = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/testi/lahtotiedot-HARJOITUS_PBM_1krs.zip"
HM = base64.b64encode(open(T + "/data/hm40_synteettinen.png", "rb").read()).decode()
P = 8793
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(P)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = f"http://localhost:{P}/index.html"; fails = []
def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, i)
    if not c: fails.append(n)
UUSIN = "App.S.havainnot.slice().sort((a,b)=>b.created-a.created)[0]"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]); errs = []
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", permissions=["camera"])
        # Kuvista oppiminen pois: testin kamerakuvat ovat identtisiä, ja oma oppiminen tunnistaisi ne (kuvat: test_k39, test_k310)
        await ctx.add_init_script("try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks_tutkija','Testi Tutkija');localStorage.setItem('ks.kirjauksia','9');localStorage.setItem('ks.asetukset',JSON.stringify({'kuva.oppi':false}));sessionStorage.setItem('x','1')}}catch(e){}")
        pg = await ctx.new_page(); asenna(pg); pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(U); await pg.wait_for_timeout(900)
        await pg.click('[data-act="newKohde"]'); await pg.wait_for_timeout(500)
        async with pg.expect_file_chooser() as fc:
            await pg.click('[data-uk="paketti"]')
        await (await fc.value).set_files(ZIP); await pg.wait_for_timeout(3000)
        await pg.click("text=Ota valitut käyttöön"); await pg.wait_for_timeout(2500)
        kid = await pg.evaluate("App.S.kohde.id")
        tid = lambda tu: pg.evaluate("App.S.kohde.tilat.find(t=>t.tunnus==='%s').id" % tu)
        t126 = await tid("126")

        # 1) Valmis kysyy puuttuvat
        await pg.goto(U + "#/k/" + kid + "/kuvaus"); await pg.wait_for_timeout(1300)
        qp = await pg.query_selector(".qp")
        if qp: await pg.click("[data-qskip]"); await pg.wait_for_timeout(300)
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(900)
        # K3.8: tunnistus on oletuksena päällä; epävarma sanelu -> "Tarkista menetelmä" + puuttuva tila
        await pg.fill("[data-text]", "Lukema 85 prosenttia, vertailu 18."); await pg.wait_for_timeout(1600)
        await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(800)
        txt = await pg.inner_text("body")
        check("Valmis: kysely näkyy", await pg.query_selector(".qp-ennen") is not None and ("menetelmä puuttuu" in txt.lower() or "tarkista menetelmä" in txt.lower()) and "tila puuttuu" in txt.lower(), txt[-300:])
        await pg.screenshot(path=OUT + "/k36_01_valmis_kysyy.png")
        await pg.click('.qp-ennen [data-qm="pintakosteus"]'); await pg.wait_for_timeout(500)
        check("menetelmän valinnan jälkeen tila yhä kysytään", await pg.query_selector(".qp-ennen") is not None and await pg.query_selector('.qp-ennen [data-sec="m"]') is None)
        await pg.click("[data-qskip]"); await pg.wait_for_timeout(1200)
        h = await pg.evaluate("(()=>{const h=%s;return [h.menetelma,h.sijainti.tilaId,location.hash]})()" % UUSIN)
        check("Tallenna ilman: tallennettu ja kohteeseen", h[0] == "pintakosteus" and not h[1] and h[2] == "#/k/" + kid, h)
        # Kun kaikki on, ei kysytä
        await pg.goto(U + "#/k/" + kid + "/kuvaus?tila=" + t126 + "&menetelma=aisti"); await pg.wait_for_timeout(1200)
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(800)
        await pg.fill("[data-text]", "Kaakeleissa halkeama."); await pg.wait_for_timeout(300)
        await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(1200)
        check("tila ja menetelmä valittu: ei kyselyä", await pg.evaluate("location.hash") == "#/k/" + kid)

        # 2) Vierityskohta säilyy suunnitelman kohdan avauksessa
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1500)
        rows = pg.locator('[data-act="uKohta"]')
        r = rows.nth(5); await r.scroll_into_view_if_needed(); await pg.wait_for_timeout(300)
        y0 = await pg.evaluate("scrollY")
        await r.click(); await pg.wait_for_timeout(900)
        y1 = await pg.evaluate("scrollY")
        check("suunnitelman kohdan avaus ei hyppää ylös", y0 > 300 and abs(y1 - y0) < 5, (y0, y1))

        # 3) Kirjauksen poisto
        hid = await pg.evaluate("%s.id" % UUSIN)
        n0 = await pg.evaluate("App.S.havainnot.length")
        await pg.goto(U + "#/k/" + kid + "/h/" + hid); await pg.wait_for_timeout(1200)
        await pg.click("[data-lisa] summary"); await pg.wait_for_timeout(300)
        await pg.click('[data-a="del"]'); await pg.wait_for_timeout(500)
        await pg.click("text=Poista havainto"); await pg.wait_for_timeout(1500)
        n1 = await pg.evaluate("App.S.havainnot.length")
        await pg.reload(); await pg.wait_for_timeout(1800)
        db = await pg.evaluate("DB.get('havainnot','%s').then(x=>!!x)" % hid)
        check("Poista kirjaus poistaa (myös laitteelta)", n1 == n0 - 1 and not db, (n0, n1, db))

        # 4) Sanelu: sumea menetelmä, minuutit, mitat
        r = await pg.evaluate("""()=>{const D=Auto._detect;return ["rh-mittaas 126 lattia","pintakosteis lattia","näyttö näyttää 82 prosenttia"].map(x=>D.detectMethod(D.norm(x)))}""")
        check("sumea menetelmä: yhden kirjaimen virhe", r[0] == "rh" and r[1] == "pintakosteus" and r[2] is None, r)
        await pg.goto(U + "#/k/" + kid + "/kuvaus?tila=" + t126 + "&menetelma=rh"); await pg.wait_for_timeout(1200)
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(800)
        await pg.fill("[data-text]", "RH-mittaus, mittauspiste RH5, tasaantumisaika 20 min, mittaussyvyys 125 mm."); await pg.wait_for_timeout(1500)
        await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(1300)
        h = await pg.evaluate("(()=>{const h=%s;return [h.kentat.tasaantuminen,h.sijainti.tilaId,h.id]})()" % UUSIN)
        check("tasaantumisaika 20 min = 0,33 h", h[0] == "0,33", h[0])
        check("125 mm ei vaihda tilaa 125:ksi", h[1] == t126, h[1])
        nr = await pg.evaluate("""(()=>{const D=Auto._detect;const t=D.detectRoom(D.norm('pintakosteus lattia, laatta 125 mm, lukema 1,25'),null);return t})()""")
        check("mitat eivät ole tilatunnuksia", nr is None or not nr.get("id") or nr.get("id") not in [await tid("125")], nr)

        # 5) Tulosvalinta poistettu
        await pg.goto(U + "#/k/" + kid + "/h/" + h[2]); await pg.wait_for_timeout(1200)
        body = await pg.inner_text("body")
        check("Poikkeama / Ei huomautettavaa poistettu kirjauksesta", "Ei huomautettavaa" not in body and await pg.query_selector('[data-a="tulos"]') is None)
        await pg.goto(U + "#/k/" + kid + "/lahto"); await pg.wait_for_timeout(1200)
        body = await pg.inner_text("body")
        check("Poikkeama / Ei huomautettavaa poistettu viimeistelystä", "Ei huomautettavaa" not in body and "tulos" not in body.lower().replace("tulosta", ""), "")

        # 6) RH-lukemat havaintokuvasta, syvyys sanelusta
        await pg.goto(U + "#/k/" + kid + "/kuvaus?tila=" + t126 + "&menetelma=rh"); await pg.wait_for_timeout(1200)
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(800)
        await pg.fill("[data-text]", "RH-mittaus, mittauspiste RH6, mittaussyvyys 40 mm."); await pg.wait_for_timeout(1200)
        hid = await pg.evaluate("%s.id" % UUSIN)
        await pg.evaluate("""async (b64)=>{const h=App.Model.havainto('%s');const bin=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
            const id=await DB.putFile(App.S.kohde.id,new Blob([bin],{type:'image/png'}),{kind:'kuva',havaintoId:h.id});h.kuvat.push(id);await App.Model.saveHavainto(h);}""" % hid, HM)
        await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(500)
        rows = None
        for _ in range(60):
            rows = await pg.evaluate("(App.Model.havainto('%s').kentat.mittaukset||[]).map(r=>[r.syvyys,r.rh,r.t,r._ocr&&r._ocr.state])" % hid)
            if rows and rows[0][3] == "done": break
            await pg.wait_for_timeout(1000)
        check("RH-lukema havaintokuvasta, syvyys sanelusta", rows and rows[0][:3] == ["40", "85,6", "18,4"], rows)
        check("tavallinen kuva ei tee riviä", rows is not None and len(rows) == 1, rows)
        await pg.goto(U + "#/k/" + kid + "/h/" + hid); await pg.wait_for_timeout(1500)
        await pg.screenshot(path=OUT + "/k36_02_rh_kuvasta.png", full_page=True)
        check("ei JS-virheitä", not errs, errs)
        await b.close()
    srv.terminate()
    print("\nKAIKKI OK" if not fails else "\nFAILS " + str(fails))

asyncio.run(main())
