"""K3.5: kohdesivun pohjakuva zoomautuu kahdella sormella (kosketus), napautus valitsee huoneen myös zoomattuna,
yhden sormen veto zoomaamattomana vierittää sivua. Ajo: python3 tests/test_k35.py [polku/lahtotiedot.zip]"""
import asyncio, subprocess, sys, time, os
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T); OUT = T + "/kuvat"; os.makedirs(OUT, exist_ok=True)
ZIP = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/testi/lahtotiedot-HARJOITUS_PBM_1krs.zip"
P = 8797
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(P)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = f"http://localhost:{P}/index.html"; fails = []
def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, i)
    if not c: fails.append(n)

async def touch(cdp, typ, pts):
    await cdp.send("Input.dispatchTouchEvent", {"type": typ, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(pts)]})

async def pinch(pg, cdp, cx, cy, d0, d1, steps=10):
    await touch(cdp, "touchStart", [(cx - d0 / 2, cy), (cx + d0 / 2, cy)])
    for s in range(1, steps + 1):
        d = d0 + (d1 - d0) * s / steps
        await touch(cdp, "touchMove", [(cx - d / 2, cy), (cx + d / 2, cy)]); await pg.wait_for_timeout(16)
    await touch(cdp, "touchEnd", []); await pg.wait_for_timeout(500)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); errs = []
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=2, service_workers="block")
        await ctx.add_init_script("try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks_tutkija','Testi Tutkija');localStorage.setItem('ks.kirjauksia','9');sessionStorage.setItem('x','1')}}catch(e){}")
        pg = await ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        cdp = await ctx.new_cdp_session(pg)
        await pg.goto(U); await pg.wait_for_timeout(900)
        await pg.click('[data-act="newKohde"]'); await pg.wait_for_timeout(500)
        async with pg.expect_file_chooser() as fc:
            await pg.click('[data-uk="paketti"]')
        await (await fc.value).set_files(ZIP); await pg.wait_for_timeout(3000)
        await pg.click("text=Ota valitut käyttöön"); await pg.wait_for_timeout(2500)
        kid = await pg.evaluate("App.S.kohde.id")
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1500)
        up = pg.locator("[data-uplan]")
        check("kohdesivun pohjakuva zoomattava", await up.evaluate("e=>e.classList.contains('zoomable') && !!e.querySelector('.zctl')"))
        await up.scroll_into_view_if_needed(); await pg.wait_for_timeout(300)
        bb = await up.bounding_box()
        cx, cy = bb["x"] + bb["width"] * 0.5, bb["y"] + bb["height"] * 0.5
        h0 = await pg.evaluate("location.hash")
        await pinch(pg, cdp, cx, cy, 60, 220)
        z = await up.evaluate("e=>parseFloat(getComputedStyle(e).getPropertyValue('--z'))")
        check("kahden sormen levitys zoomaa", z > 2.5, z)
        check("nipistys ei avannut kirjausta", await pg.evaluate("location.hash") == h0)
        await pg.screenshot(path=OUT + "/k35_01_zoomattu.png")
        # Napautus zoomattuna: osuuko oikeaan tilaan
        tilaId = await pg.evaluate("App.S.kohde.tilat.find(t=>t.tunnus==='129').id")
        r = await pg.evaluate("""(id)=>{const t=App.Model? null:null; const tt=App.S.kohde.tilat.find(x=>x.id===id); const i=document.querySelector('[data-uplan] .zinner').getBoundingClientRect(); return [i.left+tt.pos.x*i.width, i.top+tt.pos.y*i.height, i.left, i.right]}""", tilaId)
        # Siirretään näkymää yhdellä sormella, jotta 129 on näkyvissä
        vb = await up.bounding_box()
        if not (vb["x"] + 10 < r[0] < vb["x"] + vb["width"] - 50 and vb["y"] + 10 < r[1] < vb["y"] + vb["height"] - 10):
            dx = (vb["x"] + vb["width"] / 2) - r[0]; dy = (vb["y"] + vb["height"] / 2) - r[1]
            sx, sy = vb["x"] + vb["width"] / 2, vb["y"] + vb["height"] / 2
            await touch(cdp, "touchStart", [(sx, sy)])
            for s in range(1, 11): await touch(cdp, "touchMove", [(sx + dx * s / 10, sy + dy * s / 10)]); await pg.wait_for_timeout(16)
            await touch(cdp, "touchEnd", []); await pg.wait_for_timeout(600)
            check("yhden sormen veto zoomattuna ei avaa kirjausta", await pg.evaluate("location.hash") == h0)
            r = await pg.evaluate("""(id)=>{const tt=App.S.kohde.tilat.find(x=>x.id===id); const i=document.querySelector('[data-uplan] .zinner').getBoundingClientRect(); return [i.left+tt.pos.x*i.width, i.top+tt.pos.y*i.height]}""", tilaId)
        await pg.touchscreen.tap(r[0], r[1]); await pg.wait_for_timeout(1200)
        hh = await pg.evaluate("location.hash")
        check("napautus zoomattuna valitsee oikean tilan", ("tila=" + tilaId) in hh, hh)
        # Paluu: loitonnus kahdella sormella
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1500)
        up = pg.locator("[data-uplan]"); await up.scroll_into_view_if_needed(); bb = await up.bounding_box()
        cx, cy = bb["x"] + bb["width"] * 0.5, bb["y"] + bb["height"] * 0.5
        await pinch(pg, cdp, cx, cy, 240, 40)
        z = await up.evaluate("e=>parseFloat(getComputedStyle(e).getPropertyValue('--z'))")
        check("kahden sormen nipistys loitontaa", z < 1.05, z)
        # Zoomaamattomana yhden sormen veto jää selaimelle (sivun vieritys): touch-action sallii, eikä kosketusta estetä.
        # (Headless-Chromium ei vieritä emuloidulla kosketuksella, joten vieritystä ei mitata suoraan.)
        ta = await up.evaluate("e=>getComputedStyle(e).touchAction")
        check("zoomaamattomana touch-action sallii vierityksen", "pan-y" in ta, ta)
        dp = await up.evaluate("""e=>{const r=e.getBoundingClientRect();const t=new Touch({identifier:9,target:e,clientX:r.left+20,clientY:r.top+20});
          const s=new TouchEvent('touchstart',{touches:[t],targetTouches:[t],changedTouches:[t],cancelable:true,bubbles:true});e.dispatchEvent(s);
          const m=new TouchEvent('touchmove',{touches:[t],targetTouches:[t],changedTouches:[t],cancelable:true,bubbles:true});e.dispatchEvent(m);
          e.dispatchEvent(new TouchEvent('touchend',{touches:[],changedTouches:[t],bubbles:true}));return [s.defaultPrevented,m.defaultPrevented]}""")
        check("yhden sormen kosketusta ei estetä (sivu vierii)", dp == [False, False], dp)
        check("ei JS-virheitä", not errs, errs)
        await b.close()
    srv.terminate()
    print("\nKAIKKI OK" if not fails else "\nFAILS " + str(fails))

asyncio.run(main())
