"""K3.7: selkeytetty kohdesivu ja kirjausnäkymä. Ajo: python3 tests/test_k37.py [lahtotiedot.zip]"""
import os as _os, sys as _sys; _sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__))); from k5yhteensopivuus import asenna
import asyncio, subprocess, sys, time, os
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T); OUT = T + "/kuvat"; os.makedirs(OUT, exist_ok=True)
ZIP = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/testi/lahtotiedot-HARJOITUS_PBM_1krs.zip"
P = 8791
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(P)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = f"http://localhost:{P}/index.html"; fails = []
def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, i)
    if not c: fails.append(n)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]); errs = []
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", permissions=["camera"])
        await ctx.add_init_script("try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks_tutkija','Testi Tutkija');sessionStorage.setItem('x','1')}}catch(e){}")
        pg = await ctx.new_page(); asenna(pg); pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(U); await pg.wait_for_timeout(900)
        await pg.click('[data-act="newKohde"]'); await pg.wait_for_timeout(500)
        async with pg.expect_file_chooser() as fc:
            await pg.click('[data-uk="paketti"]')
        await (await fc.value).set_files(ZIP); await pg.wait_for_timeout(3000)
        await pg.click("text=Ota valitut käyttöön"); await pg.wait_for_timeout(2500)
        kid = await pg.evaluate("App.S.kohde.id")
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1800)

        # Kohdesivu
        jarj = await pg.evaluate("[...document.querySelectorAll('main > *')].map(e=>e.className.split(' ').filter(c=>/^(u-|card)/.test(c)).join('.')).filter(Boolean)")
        check("järjestys: aloitusohje, Seuraavaksi, Ennen lähtöä, pohjakuva (K4: Uusi kirjaus alapalkissa)", jarj[:4] == ["u-seur", "card.u-ennen", "u-aloita", "card.u-pk"], jarj[:5])
        sub = await pg.inner_text(".tb-title .sub")
        check("raporttityyppi otsikon alla, ei pilleriä", "Tutkimusseloste" in sub and await pg.locator("[data-syncpill]").count() == 0 and await pg.locator(".rv-rivi").count() == 0, sub)
        check("ei tummaa Seuraavaksi-korttia, ei punaista nyt-merkkiä", await pg.locator(".next-card").count() == 0 and await pg.locator(".pl-m.nyt").count() == 0)
        ennen = await pg.inner_text(".u-ennen")
        check("Ennen lähtöä: kalusto ja lähtötiedot", "Mukaan kentälle" in ennen and "Lähtötiedot" in ennen and "4 huomiota" in ennen, ennen)
        check("seurantarivi vasta laitteilla", await pg.locator(".u-seurrivi").count() == 0)
        check("pohjakuva rajattu, vain koko näyttö -painike", await pg.locator("[data-uplan].u-rajattu").count() == 1 and await pg.locator("[data-uplan] .zctl button").count() == 1)
        lisaa = await pg.evaluate("document.querySelector('[data-act=raporttiVaihda]') && document.querySelector('[data-act=uPdf]') ? 1 : 0")
        check("raporttityypin vaihto ja PDF Lisää toimintoja -kohdassa", lisaa == 1)
        # Napautus rajatussa pohjakuvassa osuu oikeaan tilaan
        up = pg.locator("[data-uplan]"); await up.scroll_into_view_if_needed(); await pg.wait_for_timeout(300)
        t110 = await pg.evaluate("App.S.kohde.tilat.find(t=>t.tunnus==='110').id")
        xy = await pg.evaluate("""(id)=>{const t=App.S.kohde.tilat.find(x=>x.id===id);const r=document.querySelector('[data-uplan] .zinner').getBoundingClientRect();return [r.left+t.pos.x*r.width+14, r.top+t.pos.y*r.height+10]}""", t110)
        await pg.mouse.click(xy[0], xy[1]); await pg.wait_for_timeout(1000)
        check("napautus rajatussa pohjakuvassa -> oikea tila", ("tila=" + t110) in pg.url, pg.url)

        # Kirjausnäkymä
        await pg.goto(U + "#/k/" + kid + "/kuvaus?tila=" + t110 + "&menetelma=rh"); await pg.wait_for_timeout(1200)
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(800)
        await pg.fill("[data-text]", "RH-mittaus, mittauspiste RH3, porareikä, 30 mm 82 prosenttia 20,5 astetta."); await pg.wait_for_timeout(1300)
        await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(1200)
        hid = await pg.evaluate("App.S.havainnot.slice().sort((a,b)=>b.created-a.created)[0].id")
        await pg.goto(U + "#/k/" + kid + "/h/" + hid); await pg.wait_for_timeout(1500)
        poim = await pg.inner_text(".poimitut")
        check("lukema näkyy tunnistettuna", "30 mm" in poim and "82" in poim and "20,5" in poim, poim)
        check("mittaukset pääsivulla", await pg.locator(".mittaukset-kortti [data-row]").count() >= 1 or await pg.locator(".mittaukset-kortti").count() == 1)
        check("ensimmäinen puute auki, ei AI-kappaletta", await pg.locator(".aukko-ed").count() == 1 and "AI täydentää" not in await pg.inner_text("main"))
        check("Tee samassa kohdassa Kaikki tiedot -osiossa", await pg.locator("[data-lisa] .ali-valinnat").count() == 1 and await pg.locator("main > .card.ali").count() == 0)
        palkki = await pg.inner_text(".kirjaus-palkki")
        check("alapalkki: Lisää kuva, Sanele, Valmis", "Valmis" in palkki and "Sanele" in palkki and "Tallenna" not in palkki and "lisää" not in palkki.replace("Lisää", ""), palkki)
        await pg.click('[data-a="tulkintaauki"]'); await pg.wait_for_timeout(400)
        await pg.fill('textarea[data-t="tulkinta"]', "Todennäköisesti rakennekosteutta."); await pg.wait_for_timeout(800)
        await pg.click('[data-a="valmis"]'); await pg.wait_for_timeout(1000)
        tk = await pg.evaluate("App.Model.havainto('%s').tulkinta" % hid)
        check("+ Alustava tulkinta tallentuu", tk == "Todennäköisesti rakennekosteutta.", tk)
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1500)
        check("Ennen lähtöä poistuu ensimmäisen kirjauksen jälkeen", await pg.locator(".u-ennen").count() == 0)
        check("ei JS-virheitä", not errs, errs)
        await b.close()
    srv.terminate()
    print("\nKAIKKI OK" if not fails else "\nFAILS " + str(fails))

asyncio.run(main())
