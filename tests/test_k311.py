"""K3.11: kohdesivun pohjakuvassa riittää napauttaa mitä tahansa kohtaa tilassa (Teemu 3.12.2026).
Tila päätellään 1) lähtötietojen alueesta, 2) tilan merkistä tai 3) pohjakuvasta: lähin tilan nimi,
johon pääsee seiniä ylittämättä. Kolmas toimii myös ilman alueita. Lisäksi koko näytön painikkeen
palkki ei saa peittää pohjakuvan oikeaa reunaa.
Ajo: python3 tests/test_k311.py [lahtotiedot.zip]"""
import asyncio, subprocess, sys, time, os
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T); OUT = T + "/kuvat"; os.makedirs(OUT, exist_ok=True)
ZIP = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/testi/lahtotiedot-HARJOITUS_PBM_1krs.zip"
P = 8788
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(P)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = f"http://localhost:{P}/index.html"; fails = []
def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, i)
    if not c: fails.append(n)
# Kohtia tiloissa kaukana tilan nimestä (0–1 pohjakuvan koordinaateissa, luettu piirustuksesta)
KOHDAT = [("129", 0.328, 0.265), ("131", 0.444, 0.199), ("118", 0.225, 0.437), ("116", 0.1656, 0.517),
          ("107", 0.484, 0.510), ("110", 0.406, 0.517), ("132", 0.500, 0.199)]

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); errs = []
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", has_touch=True)
        await ctx.add_init_script("try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks_tutkija','Testi Tutkija');localStorage.setItem('ks.kirjauksia','9');sessionStorage.setItem('x','1')}}catch(e){}")
        pg = await ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(U); await pg.wait_for_timeout(900)
        await pg.click('[data-act="newKohde"]'); await pg.wait_for_timeout(500)
        async with pg.expect_file_chooser() as fc:
            await pg.click('[data-uk="paketti"]')
        await (await fc.value).set_files(ZIP); await pg.wait_for_timeout(3000)
        await pg.click("text=Ota valitut käyttöön"); await pg.wait_for_timeout(2500)
        kid = await pg.evaluate("App.S.kohde.id")
        ids = await pg.evaluate("Object.fromEntries(App.S.kohde.tilat.map(t => [t.tunnus, t.id]))")

        async def kohdesivu():
            await pg.goto(U + "#/x"); await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1100)
            await pg.locator("[data-uplan]").scroll_into_view_if_needed(); await pg.wait_for_timeout(300)
        async def napauta(x, y):
            r = await pg.evaluate("() => { const up = document.querySelector('[data-uplan]'), b = (up.querySelector('.zinner') || up).getBoundingClientRect(), u = up.getBoundingClientRect(); return { b: [b.left, b.top, b.width, b.height], u: [u.left, u.top, u.width, u.height] }; }")
            bx, by, bw, bh = r["b"]; ux, uy, uw, uh = r["u"]; X = bx + x * bw; Y = by + y * bh
            if not (ux < X < ux + uw and uy < Y < uy + uh): return "näkymän ulkopuolella"
            await pg.mouse.click(X, Y); await pg.wait_for_timeout(700)
            return await pg.evaluate("location.hash")

        await kohdesivu()
        await pg.screenshot(path=OUT + "/k311_01_kohdesivu.png")
        r = await pg.evaluate("""() => { const up = document.querySelector('[data-uplan]'), u = up.getBoundingClientRect(), zc = document.querySelector('.u-pk .zctl'), z = zc.getBoundingClientRect();
          return { otsikossa: !!zc.closest('.u-pk-ots'), paalla: z.bottom > u.top + 1 && z.top < u.bottom }; }""")
        check("koko näytön painike otsikkorivillä, ei pohjakuvan päällä", r["otsikossa"] and not r["paalla"], r)
        await pg.click('.u-pk [data-z="full"]'); await pg.wait_for_timeout(500)
        r = await pg.evaluate("() => { const up = document.querySelector('[data-uplan]'); return { full: up.classList.contains('zfull'), kuvalla: !!up.querySelector('.zctl') }; }")
        await pg.screenshot(path=OUT + "/k311_02_kokonaytto.png")
        check("koko näytössä painike kuvan päällä (sulkeminen)", r["full"] and r["kuvalla"], r)
        await pg.click('[data-uplan] [data-z="full"]'); await pg.wait_for_timeout(500)
        r = await pg.evaluate("() => ({ full: document.querySelector('[data-uplan]').classList.contains('zfull'), otsikossa: !!document.querySelector('.u-pk-ots .zctl') })")
        check("koko näytön sulkeminen palauttaa painikkeen otsikkoriville", not r["full"] and r["otsikossa"], r)

        for vaihe in ("alueilla", "ilman alueita"):
            if vaihe == "ilman alueita":   # esim. oma pohjakuva, jonka tilat on tunnistettu sovelluksessa
                await pg.evaluate("async () => { const k = App.S.kohde; k.tilat.forEach(t => { delete t.alue; }); await DB.put('kohteet', k); }")
            oikein, vaarin = 0, []
            for tunnus, x, y in KOHDAT:
                await kohdesivu()
                h = await napauta(x, y)
                if ("tila=" + ids[tunnus]) in h: oikein += 1
                else: vaarin.append((tunnus, h[-60:]))
            check(f"{vaihe}: napautus mihin tahansa kohtaan tilaa avaa kirjauksen siihen tilaan", oikein == len(KOHDAT), (oikein, vaarin))

        # Pohjakuvanäkymä: napautus tilan sisällä avaa tilan toiminnot
        await pg.goto(U + "#/k/" + kid + "/pohja"); await pg.wait_for_timeout(1200)
        r = await pg.evaluate("() => { const i = document.querySelector('[data-plan] img').getBoundingClientRect(); return [i.left, i.top, i.width, i.height]; }")
        await pg.mouse.click(r[0] + 0.328 * r[2], r[1] + 0.265 * r[3]); await pg.wait_for_timeout(600)
        otsikko = await pg.evaluate("(document.querySelector('.sheet h3') || {}).textContent || ''")
        check("pohjakuvanäkymä: napautus tilassa avaa tilan toiminnot", "129" in otsikko, otsikko)

        # Rakennuksen ulkopuolella: ei siirrytä pohjakuvanäkymään, vaan kerrotaan
        await kohdesivu()
        h = await napauta(0.03, 0.04)
        body = await pg.inner_text("body")
        check("rakennuksen ulkopuolella: ei kirjausta eikä siirtymää", h.endswith("#/k/" + kid) and "Napauta huoneen sisälle" in body, h)
        check("ei virheitä", not errs, errs[:3])
        await b.close()

asyncio.run(main()); srv.terminate()
print("KAIKKI OK" if not fails else "VIRHEITÄ: " + ", ".join(fails)); sys.exit(1 if fails else 0)
