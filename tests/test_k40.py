"""K4.0: ensikertalaisen läpikäynnin korjaukset.
- luvut ilman yksikköä avainsanan jälkeen ("syvyys 40, RH 82, lämpötila 20")
- saneltu tunnus ("…, RH1", "RA 2") ennen juoksevaa numeroa; lukema "RH 82" ei ole tunnus
- kirjaus ei tee tilasta tarkastettua (Kirjauksia), Tarkastettu on kuittaus
- päätelty tulos ei kulje vientiin
- viimeistely: raportin perustiedot ja tilojen kuittaus
- kohdesivu: ei isoa Uusi kirjaus -painiketta, alapalkissa selitteet
- pohjakuvamerkintä Valmiin jälkeen (asetus pohja.merkitse)
Ajo: python3 tests/test_k40.py"""
import os as _os, sys as _sys; _sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__))); from k5yhteensopivuus import asenna
import asyncio, subprocess, sys, time, os
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T)
P = 8840
srv = subprocess.Popen([sys.executable, os.path.join(JUURI, "tools", "testipalvelin.py"), str(P)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = f"http://localhost:{P}/index.html"; fails = []
def check(n, c, i=""):
  print(("OK   " if c else "FAIL ") + n, i if not c else "")
  if not c: fails.append(n)
FAKE = """() => { window.Dictation = class { constructor(o){this.o=o;this.active=false;this.mode='speech';}
  static supported(){return true} static available(){return true}
  start(){this.active=true;} stop(){ if(!this.active) return; this.active=false; this.o.onCommit(window.__sanelu||''); this.o.onState('stopped'); } } }"""
TAPAUKSET = [
  # (menetelmä, sanelu, odotettu tunnus tai None = juokseva, rivit [(syvyys, rh, t)])
  ("", "RH-mittaus olohuoneen lattiaan, syvyys 40, RH 82, lämpötila 20, RH1", "RH1", [("40", "82", "20")]),
  ("", "RH1 porareikä keittiön lattiaan, syvyys 40 mm, RH 82 %, lämpötila 20 astetta", "RH1", [("40", "82", "20")]),
  ("rh", "mittauspiste RH3 syvyys 30 RH 75 lämpötila 21", "RH3", [("30", "75", "21")]),
  ("rh", "syvyys 4 cm RH 80 % 20 °C", None, [("40", "80", "20")]),
  ("rh", "RH-mittaus syvyys 40, RH 82, lämpötila 21.", None, [("40", "82", "21")]),
  ("rh", "syvyydeltä 40 RH 82 T 20 ja syvyydeltä 80 RH 85 T 19", None, [("40", "82", "20"), ("80", "85", "19")]),
  ("rh", "syvyys 30 mm 75 % RH 21 astetta, syvyys 60 mm 80 % 20 astetta", None, [("30", "75", "21"), ("60", "80", "20")]),
  ("rh", "syvyys 40 RH 82,5 T 20,1.", None, [("40", "82,5", "20,1")]),
  ("", "rakenneavaus RA 2 ulkoseinän alaosaan, mineraalivilla 100", "RA2", None),
  ("", "RH-mittaus 101 lattia syvyys 40 RH 82", None, [("40", "82", None)]),
]
async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]); errs = []
    ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", permissions=["camera"])
    await ctx.add_init_script("try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks.asetukset',JSON.stringify({'kuva.oppi':false}));sessionStorage.setItem('x','1')}}catch(e){}")
    pg = await ctx.new_page(); asenna(pg); pg.on("pageerror", lambda e: errs.append(str(e)))
    await pg.goto(U); await pg.wait_for_timeout(600); await pg.click("[data-login]"); await pg.wait_for_timeout(600)
    kid = await pg.evaluate("""async()=>{const k=App.Model.newKohde({nimi:'K4-talo'});k.raportti='tutkimusseloste';
      k.kerrokset=[{id:'e1',nimi:'1. krs'}];k.tilat=[{id:'t1',kerrosId:'e1',tunnus:'101',nimi:'Olohuone'},{id:'t2',kerrosId:'e1',tunnus:'102',nimi:'Keittiö'}];
      await DB.put('kohteet',k);location.hash='#/k/'+k.id;for(let i=0;i<30&&!(App.S.kohde&&App.S.kohde.id===k.id);i++)await new Promise(r=>setTimeout(r,100));return k.id}""")
    # 1–2: tunnistus
    res = await pg.evaluate("""(C)=>C.map(([m,t])=>{const h=App.Model.newHavainto(App.S.kohde,{menetelma:m||null});h.sanelu=t;Auto.apply(h);
      return {tun:h.kentat.tunnus||null, auto:!!(h.auto&&h.auto.tunnus), rows:(h.kentat.mittaukset||[]).map(r=>[r.syvyys||null,r.rh||null,r.t||null])}})""", [[m, t] for m, t, _, _ in TAPAUKSET])
    for (m, t, tun, rows), r in zip(TAPAUKSET, res):
      if tun: check("tunnus sanelusta: " + t[:40], r["tun"] == tun and not r["auto"], r)
      else: check("juokseva tunnus: " + t[:40], r["auto"], r)
      if rows is not None: check("mittausrivit: " + t[:40], [tuple(x) for x in r["rows"]] == rows, r["rows"])
    # 3: tila ja tulos
    st = await pg.evaluate("""async()=>{const M2=App.Model;const h=M2.newHavainto(App.S.kohde,{menetelma:'aisti'});h.sijainti={kerrosId:'e1',tilaId:'t1'};h.sanelu='tummuma';
      h.tulos='poikkeama';h.auto={tulos:'sanelu'};await M2.saveHavainto(h);
      const t1=M2.tila('t1'),t2=M2.tila('t2');const a=M2.tilaStatus(t1),b=M2.tilaStatus(t2);
      t1.merkinta={tila:'tarkastettu',aika:Date.now()};const c=M2.tilaStatus(t1);delete t1.merkinta;
      return {a,b,c,tulos:M2.tulos(h)}}""")
    check("kirjaus -> Kirjauksia", st["a"] == "kirjauksia", st)
    check("ei kirjauksia -> ei tutkittu", st["b"] == "ei_tutkittu", st)
    check("kuittaus -> Tarkastettu", st["c"] == "tarkastettu", st)
    check("päätelty tulos ei näy", st["tulos"] is None, st)
    # 4: viimeistely
    await pg.goto(U + "#/k/" + kid + "/lahto"); await pg.wait_for_timeout(1000)
    txt = await pg.inner_text("main")
    check("viimeistely: perustiedot", "Raportin perustiedot" in txt and "Osoite" in txt and "Yleiskuvat" in txt and "Pohjakuva" in txt, txt[:400])
    check("viimeistely: tilojen kuittaus", await pg.locator("[data-a=tilatOk]").count() == 1)
    await pg.click("[data-a=tilatOk]"); await pg.wait_for_timeout(600)
    check("kuittaus merkitsi tilan", await pg.evaluate("App.Model.tilaStatus(App.Model.tila('t1'))") == "tarkastettu")
    await pg.click("[data-a=perusOhi][data-id=osoite]"); await pg.wait_for_timeout(500)
    check("Ei tarvita poistaa perustiedon", "Osoite" not in (await pg.inner_text(".ct-ryhma")))
    # 5: kohdesivu
    await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(900)
    check("ei isoa Uusi kirjaus -painiketta", await pg.locator(".u-paa").count() == 0)
    nav = await pg.inner_text(".kalapalkki")
    check("alapalkki selitteineen", all(x in nav for x in ["Muistiinpano", "Uusi kirjaus", "Sanele", "kuva + sanelu"]), nav)
    # 6: pohjakuvamerkintä Valmiin jälkeen
    await pg.evaluate("""async()=>{const c=document.createElement('canvas');c.width=800;c.height=500;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,800,500);g.strokeRect(50,50,700,400);
      const pb=await new Promise(r=>c.toBlob(r,'image/png'));App.S.kohde.kerrokset[0].planId=await DB.putFile(App.S.kohde.id,pb,{kind:'pohja'});await App.Model.saveKohde();}""")
    await pg.evaluate(FAKE)
    await pg.goto(U + "#/k/" + kid + "/kuvaus?tila=t2&kerros=e1"); await pg.wait_for_timeout(1500)
    await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1200)
    await pg.evaluate("window.__sanelu='rakenneavaus RA3 keittiön ulkoseinän alaosaan'")
    bb = await pg.locator("[data-mic]").bounding_box()
    await pg.mouse.move(bb["x"] + 10, bb["y"] + 10); await pg.mouse.down(); await pg.wait_for_timeout(450); await pg.mouse.up(); await pg.wait_for_timeout(900)
    await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(1500)
    check("merkintä kysytään mittauspisteelle", "Merkitse kohta pohjakuvaan" in await pg.inner_text("body"))
    await pg.click("[data-plan] img"); await pg.wait_for_timeout(500); await pg.click("[data-a=ok]"); await pg.wait_for_timeout(800)
    pt = await pg.evaluate("(()=>{const h=App.S.havainnot.find(x=>x.kentat&&x.kentat.tunnus==='RA3');return h&&h.sijainti.piste})()")
    check("kohta tallentui", bool(pt), pt)
    await pg.evaluate("Asetukset.set('pohja.merkitse','ei')")
    await pg.goto(U + "#/k/" + kid + "/kuvaus?tila=t2&kerros=e1"); await pg.wait_for_timeout(1500)
    await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1200)
    await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(1500)
    check("asetus Ei kysytä", "Merkitse kohta pohjakuvaan" not in await pg.inner_text("body"))
    check("ei JS-virheitä", not errs, errs[:3])
    await b.close()
  srv.terminate(); print("FAILS", fails)
asyncio.run(main())
