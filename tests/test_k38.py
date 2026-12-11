"""K3.8: menetelmän tunnistus pisteyttämällä, vahvistuskysymys ja tarkistuslista kamerassa,
ehdotukset Valmis-kyselyssä, mittarinäyttö vihjeenä. Ajo: python3 tests/test_k38.py [lahtotiedot.zip]"""
import os as _os, sys as _sys; _sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__))); from k5yhteensopivuus import asenna
import asyncio, subprocess, sys, time, os
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T); OUT = T + "/kuvat"; os.makedirs(OUT, exist_ok=True)
ZIP = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/testi/lahtotiedot-HARJOITUS_PBM_1krs.zip"
P = 8785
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

        async def kamera(teksti, tila=t126):
            await pg.goto(U + "#/k/" + kid + "/kuvaus?tila=" + tila); await pg.wait_for_timeout(1200)
            if await pg.query_selector(".qp [data-qskip]"): await pg.click(".qp [data-qskip]"); await pg.wait_for_timeout(300)
            await pg.click("[data-c=shot]"); await pg.wait_for_timeout(800)
            await pg.fill("[data-text]", teksti); await pg.wait_for_timeout(1600)

        # 0) Suunnitelma tekee saman vihjeen varmaksi tilassa, jossa kohta on avoinna
        r = await pg.evaluate("""(()=>{const A=Auto._detect;const t=A.norm('Lattialla koholla, vertailu 18');
            const h126={sijainti:{tilaId:App.S.kohde.tilat.find(x=>x.tunnus==='126').id}}, h110={sijainti:{tilaId:App.S.kohde.tilat.find(x=>x.tunnus==='110').id}};
            return [A.arvioMenetelma(t,{suunnitelma:Auto.suunnitelmaVihje(h126)}).varma, A.arvioMenetelma(t,{suunnitelma:Auto.suunnitelmaVihje(h110)}).varma]})()""")
        check("suunnitelma tilassa tekee vihjeestä varman (126), muualla kysytään (110)", r == [True, False], r)
        # 1) Äännetty lyhenne asettaa menetelmän
        await kamera("Ärrä hoo mittaus lattia, mittauspiste RH5")
        m = await pg.evaluate("%s.menetelma" % UUSIN)
        check("äännetty lyhenne: ärrä hoo = RH-mittaus", m == "rh", m)
        lista = await pg.inner_text("[data-need]")
        check("tarkistuslista heti menetelmän jälkeen", "kirjaa" in lista and "○" in lista and "✓" in lista, lista.replace("\n", " | "))
        await pg.screenshot(path=OUT + "/k38_01_tarkistuslista.png")
        await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(1200)

        # 2) Epävarma: kysytään yhdellä napautuksella
        t110 = await tid("110")   # suunnitelmassa ei pintakosteutta tässä tilassa -> epävarma
        await kamera("Lattialla koholla, vertailu 18", t110)
        eh = await pg.inner_text("[data-ehd]")
        check("epävarma tunnistus kysytään (menetelmä vain oletus)", "Pintakosteuskartoitus?" in eh and await pg.evaluate("Auto.oletusMenetelma(%s) || !%s.menetelma" % (UUSIN, UUSIN)), eh.replace("\n", " | "))
        await pg.screenshot(path=OUT + "/k38_02_kysymys.png")
        await pg.click('[data-c="ehd"].eka'); await pg.wait_for_timeout(700)
        h = await pg.evaluate("(()=>{const h=%s;return [h.menetelma,h.auto&&h.auto.menetelma]})()" % UUSIN)
        check("napautus asettaa menetelmän (tutkijan valinta)", h[0] == "pintakosteus" and not h[1], h)
        check("kysymys poistuu", await pg.locator("[data-ehd].hidden").count() == 1)
        await pg.fill("[data-text]", "Lattialla koholla, havaintokohdan lukema 92, vertailukohdan lukema 18"); await pg.wait_for_timeout(1800)
        lista = await pg.inner_text("[data-need]")
        check("tarkistuslista rastittuu sanelun mukaan", "kaikki kirjattu" in lista or lista.count("✓") >= 2, lista.replace("\n", " | "))
        await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(1200)

        # 3) Valmis-kysely: todennäköinen ensin
        await kamera("Lukema 85 prosenttia, vertailu käytävästä", t110)
        await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(800)
        eka = await pg.inner_text(".qp-ennen [data-qm] >> nth=0")
        check("Valmis-kysely: todennäköinen ensin", "Pintakosteus" in eka and "todennäköinen" in eka, eka.replace("\n", " "))
        check("Valmis-kysely: Tarkista menetelmä, kun oletus jäi voimaan", "tarkista menetelmä" in (await pg.inner_text(".qp-ennen")).lower())
        await pg.click(".qp-ennen [data-qskip]"); await pg.wait_for_timeout(1000)

        # 4) Mittarinäyttö vihjeenä (lukemat kuvasta)
        r = await pg.evaluate("""async ()=>{const h={id:'x1',sanelu:'',kentat:{},auto:{},sijainti:{tilaId:null},kuvat:[]};
            Auto.asetaNaytto(h,{RH:85.6,T:18.4}); await Auto.apply(h); return Auto.ehdotus(h).map(x=>x.id)}""")
        check("mittarinäyttö kuvassa ehdottaa RH-mittausta", r[:1] == ["rh"], r)
        # 5) Suunnitelma tilassa: sama vihje, eri tila -> eri ehdotus järjestys
        r = await pg.evaluate("""(()=>{const A=Auto._detect;const t110=App.S.kohde.tilat.find(t=>t.tunnus==='110').id;
            const s=Auto.suunnitelmaVihje({sijainti:{tilaId:t110}});return s.filter(x=>x.tilassa).map(x=>x.id)})()""")
        check("suunnitelman avoimet kohdat tilassa 110", "rh" in r and "sisailma" in r, r)
        check("ei JS-virheitä", not errs, errs)
        await b.close()
    srv.terminate()
    print("\nKAIKKI OK" if not fails else "\nFAILS " + str(fails))

asyncio.run(main())
