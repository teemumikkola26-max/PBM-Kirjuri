"""K4.1: kameran salama, zoom ja tarkennus. Ajo: python3 tests/test_k41.py"""
import asyncio, subprocess, sys, time, os
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T)
P = 8841
srv = subprocess.Popen([sys.executable, os.path.join(JUURI, "tools", "testipalvelin.py"), str(P)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = f"http://localhost:{P}/index.html"; fails = []
def check(n, c, i=""):
  print(("OK   " if c else "FAIL ") + n, i if not c else "")
  if not c: fails.append(n)
TUKI = """() => { // kamera, joka tukee salamaa, zoomia ja tarkennusta (kuten Android Chrome)
  const orig = MediaStreamTrack.prototype.getCapabilities, ap = MediaStreamTrack.prototype.applyConstraints, gs = MediaStreamTrack.prototype.getSettings;
  window.__c = [];
  MediaStreamTrack.prototype.getCapabilities = function(){ return Object.assign({}, orig.call(this), {torch:true, zoom:{min:1,max:8,step:0.1}, focusMode:['continuous','single-shot']}); };
  MediaStreamTrack.prototype.applyConstraints = function(c){ window.__c.push(JSON.stringify(c)); const a=(c.advanced||[])[0]||{}; if('zoom' in a) this.__z=a.zoom; return Promise.resolve(); };
  MediaStreamTrack.prototype.getSettings = function(){ return Object.assign({}, gs.call(this), {zoom:this.__z||1}); };
}"""
async def avaa(pg, kid):
    await pg.goto(U + "#/k/" + kid + "/kuvaus"); await pg.wait_for_timeout(2500)
async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]); errs = []
    ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", permissions=["camera"])
    await ctx.add_init_script("try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks.asetukset',JSON.stringify({'kuva.oppi':false}));sessionStorage.setItem('x','1')}}catch(e){}")
    pg = await ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    await pg.goto(U); await pg.wait_for_timeout(600); await pg.click("[data-login]"); await pg.wait_for_timeout(600)
    kid = await pg.evaluate("""async()=>{const k=App.Model.newKohde({nimi:'Kamera'});k.raportti='tutkimusseloste';await DB.put('kohteet',k);return k.id}""")
    # 1: tavallinen selainkamera ilman salamaa ja zoomia -> digitaalinen zoom, salama tarjoaa puhelimen kameran
    await avaa(pg, kid)
    check("salamapainike näkyy", await pg.is_visible("[data-c=valo]"))
    check("zoom näkyy 1×", (await pg.inner_text("[data-c=zoom]")).strip() == "1×")
    await pg.click("[data-c=zoom]"); await pg.wait_for_timeout(300)
    check("zoom 2× (digitaalinen)", (await pg.inner_text("[data-c=zoom]")).strip() == "2×" and "scale(2)" in await pg.evaluate("document.querySelector('.viewfinder video').style.transform"))
    dims = await pg.evaluate("""async()=>{const v=document.querySelector('.viewfinder video');const b=await Camera.capture(v);const i=await createImageBitmap(b);
      const r=await createImageBitmap(await new ImageCapture(Camera.track()).takePhoto());return [r.width,r.height,i.width,i.height]}""")
    check("digitaalinen zoom rajaa kuvan", abs(dims[2] - min(2048, dims[0] / 2) ) <= 2 and abs(dims[2] / dims[3] - dims[0] / dims[1]) < 0.02, dims)
    await pg.click("[data-c=zoom]"); await pg.click("[data-c=zoom]"); await pg.wait_for_timeout(300)
    check("zoom kiertää takaisin 1×", (await pg.inner_text("[data-c=zoom]")).strip() == "1×")
    await pg.click("[data-c=valo]"); await pg.wait_for_timeout(500)
    check("ei salamaa -> tarjoaa puhelimen kameran", "Avaa puhelimen kamera" in await pg.inner_text("body"))
    await pg.click("text=Sulje"); await pg.wait_for_timeout(300)
    bb = await pg.locator(".viewfinder").bounding_box()
    await pg.mouse.click(bb["x"] + bb["width"] * 0.7, bb["y"] + bb["height"] * 0.4); await pg.wait_for_timeout(100)
    check("napautus näyttää tarkennusrenkaan", await pg.evaluate("document.querySelector('[data-focus]').classList.contains('on')"))
    # 2: kamera tukee salamaa, zoomia ja tarkennusta
    await pg.add_init_script(f"({TUKI})()")
    await pg.reload(); await pg.wait_for_timeout(800); await avaa(pg, kid)
    await pg.click("[data-c=valo]"); await pg.wait_for_timeout(300)
    check("salama päälle", await pg.get_attribute("[data-c=valo]", "aria-pressed") == "true" and any('"torch":true' in c for c in await pg.evaluate("window.__c")))
    await pg.click("[data-c=zoom]"); await pg.wait_for_timeout(300)
    check("kameran oma zoom", any('"zoom":2' in c for c in await pg.evaluate("window.__c")) and not await pg.evaluate("document.querySelector('.viewfinder video').style.transform"))
    # nipistys
    await pg.evaluate("""()=>{const vf=document.querySelector('.viewfinder');const r=vf.getBoundingClientRect();const cx=r.left+r.width/2,cy=r.top+r.height/2;
      const ev=(t,id,x)=>vf.dispatchEvent(new PointerEvent(t,{pointerId:id,clientX:x,clientY:cy,bubbles:true,pointerType:'touch'}));
      ev('pointerdown',1,cx-40);ev('pointerdown',2,cx+40);ev('pointermove',1,cx-80);ev('pointermove',2,cx+80);}""")
    await pg.wait_for_timeout(300)
    await pg.evaluate("""()=>{const vf=document.querySelector('.viewfinder');['pointerup'].forEach(t=>{vf.dispatchEvent(new PointerEvent(t,{pointerId:1,bubbles:true}));vf.dispatchEvent(new PointerEvent(t,{pointerId:2,bubbles:true}))})}""")
    check("nipistys zoomaa (2× -> 4×)", (await pg.inner_text("[data-c=zoom]")).strip() == "4×", await pg.inner_text("[data-c=zoom]"))
    await pg.mouse.click(bb["x"] + bb["width"] * 0.5, bb["y"] + bb["height"] * 0.5); await pg.wait_for_timeout(300)
    c = await pg.evaluate("window.__c")
    check("tarkennus napautuskohtaan", any("pointsOfInterest" in x and "single-shot" in x for x in c), c[-2:])
    check("ei JS-virheitä", not errs, errs[:3])
    await b.close()
  srv.terminate(); print("FAILS", fails)
asyncio.run(main())
