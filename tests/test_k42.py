"""K4.2: kuvat puhelimen galleriasta kamerasta ja kohdesivun Lisää toimintoja -valikosta. Ajo: python3 tests/test_k42.py"""
import os as _os, sys as _sys; _sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__))); from k5yhteensopivuus import asenna
import asyncio, subprocess, sys, time, os
from playwright.async_api import async_playwright
from PIL import Image
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T)
P = 8842
srv = subprocess.Popen([sys.executable, os.path.join(JUURI, "tools", "testipalvelin.py"), str(P)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = f"http://localhost:{P}/index.html"; fails = []; OUT = os.path.join(T, "kuvat"); os.makedirs(OUT, exist_ok=True)
G = ["/tmp/k42_g1.jpg", "/tmp/k42_g2.jpg"]
Image.new("RGB", (1200, 900), (120, 140, 160)).save(G[0]); Image.new("RGB", (900, 1200), (160, 120, 90)).save(G[1])
def check(n, c, i=""):
  print(("OK   " if c else "FAIL ") + n, i if not c else "")
  if not c: fails.append(n)
async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]); errs = []
    ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", permissions=["camera"])
    await ctx.add_init_script("try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks.asetukset',JSON.stringify({'kuva.oppi':false}));sessionStorage.setItem('x','1')}}catch(e){}")
    pg = await ctx.new_page(); asenna(pg); pg.on("pageerror", lambda e: errs.append(str(e)))
    await pg.goto(U); await pg.wait_for_timeout(600); await pg.click("[data-login]"); await pg.wait_for_timeout(600)
    kid = await pg.evaluate("""async()=>{const k=App.Model.newKohde({nimi:'Galleria'});k.raportti='tutkimusseloste';await DB.put('kohteet',k);return k.id}""")
    await pg.goto(U + "#/k/" + kid + "/kuvaus"); await pg.wait_for_timeout(2200)
    check("Galleriasta-painike suljimen alla", await pg.is_visible("[data-c=galleria]"))
    await pg.screenshot(path=OUT + "/k42_kamera.png")
    async with pg.expect_file_chooser() as fc:
      await pg.click("[data-c=galleria]")
    ch = await fc.value
    check("galleria: ei capture-määrettä, useita kuvia", ch.is_multiple() and not await ch.element.get_attribute("capture"))
    await ch.set_files(G); await pg.wait_for_timeout(1800)
    n = await pg.evaluate("(()=>{const h=App.S.havainnot[0]||null;return h?h.kuvat.length:0})()")
    check("2 kuvaa kirjaukseen", n == 2, n)
    lahde = await pg.evaluate("(async()=>{const h=App.S.havainnot[0];const f=await DB.get('tiedostot',h.kuvat[0]);return f&&f.lahde})()")
    check("lähde merkitty galleriaksi", lahde == "galleria", lahde)
    # yleiskuva-tila
    await pg.click("[data-mode=yk]"); await pg.wait_for_timeout(300)
    async with pg.expect_file_chooser() as fc:
      await pg.click("[data-c=galleria]")
    await (await fc.value).set_files(G[:1]); await pg.wait_for_timeout(1200)
    yk = await pg.evaluate("(App.S.kohde.yleiskuvat||[]).length")
    check("yleiskuva galleriasta", yk == 1, yk)
    # kohdesivu: Lisää toimintoja
    await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1000)
    await pg.click(".card.vocab summary"); await pg.wait_for_timeout(300)
    check("Lisää toimintoja: Kuvia galleriasta", await pg.locator("[data-act=galleria]").count() == 1)
    await pg.screenshot(path=OUT + "/k42_lisaa.png", full_page=True)
    async with pg.expect_file_chooser() as fc:
      await pg.click("[data-act=galleria]")
    await (await fc.value).set_files(G); await pg.wait_for_timeout(1500)
    check("liittämisikkuna aukeaa", "Liitä 2 kuvaa" in await pg.inner_text("body"))
    check("ei JS-virheitä", not errs, errs[:3])
    await b.close()
  srv.terminate(); print("FAILS", fails)
asyncio.run(main())
