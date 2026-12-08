"""K3.19 (Teemu 7.12.2026): lämpökuvaus tunnistetaan sanelusta tai tekstistä. Lämpökuvaus alkaa ulko- ja
sisäilman olosuhteiden ja ulkovaipan yli olevan paine-eron mittauksella: sanellut arvot ovat tutkimuksen
kuvausolosuhteet (LK-näkymä, vienti, muut lämpökuvauskirjaukset). Olosuhteet vaiheittain (normaali
käyttötilanne, alipaineistettuna), Sanelu-painikkeella pelkät olosuhteet ilman kirjausta.
Ajo: python3 tests/test_k319.py"""
import asyncio, subprocess, sys, time, os
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T); OUT = T + "/kuvat"; os.makedirs(OUT, exist_ok=True)
ZIP = "/home/claude/testi/lahtotiedot-HARJOITUS_PBM_1krs.zip"
P1 = 8793
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(P1)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.2)
fails = []
def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, i)
    if not c: fails.append(n)

ALKU = "try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks_tutkija','Teemu Testaaja');localStorage.setItem('ks.kirjauksia','9');sessionStorage.setItem('x','1')}}catch(e){}"

# Sanelu, odotettu menetelmä, odotetut olosuhteet (None = ei tarkisteta)
TAPAUKSET = [
    ("lämpökuvaus, ulkolämpötila miinus kahdeksan, sisälämpötila 21 astetta, suhteellinen kosteus 28 prosenttia, paine-ero ulkovaipan yli miinus viisi pascalia",
     "lampokuvaus", {"t_ulko": "-8", "t_sisa": "21", "rh": "28", "paine": "-5"}),
    ("Lämpökuvauksen olosuhteet: ulkona -8 °C, sisällä +21 °C, RH 28 %, alipaine 5 Pa ulkoilmaan nähden",
     "lampokuvaus", {"t_ulko": "-8", "t_sisa": "21", "rh": "28", "paine": "-5"}),
    ("ulko -8, sisä 21, kosteus 28, paine-ero -5", "lampokuvaus", {"t_ulko": "-8", "t_sisa": "21", "rh": "28", "paine": "-5"}),
    ("ulkolämpötila -8 astetta, sisälämpötila 21 astetta, ilman suhteellinen kosteus 28 %, paine-ero ulkoilmaan -5 Pa",
     "lampokuvaus", {"t_ulko": "-8", "t_sisa": "21", "rh": "28", "paine": "-5"}),
    ("aloitetaan lämpökuvaus. Ulkona pakkasta kahdeksan astetta, sisällä kaksikymmentäyksi astetta ja kosteus kaksikymmentäkahdeksan prosenttia. Rakennus on viisi pascalia alipaineinen ulkoilmaan nähden",
     "lampokuvaus", {"t_ulko": "-8", "t_sisa": "21", "rh": "28", "paine": "-5"}),
    ("termografia, T ulko -8, T sisä 21,0, RH 28, dp -5 Pa normaali käyttötilanne",
     "lampokuvaus", {"t_ulko": "-8", "t_sisa": "21,0", "rh": "28", "paine": "-5", "vaihe": "Normaali käyttötilanne"}),
    ("lämpökamera, ulkoilma -12 sisäilma 22, rh 25 prosenttia, alipaineistettu -10 Pa",
     "lampokuvaus", {"t_ulko": "-12", "t_sisa": "22", "rh": "25", "paine": "-10", "vaihe": "Alipaineistettuna"}),
    ("kahdeksan astetta pakkasta, sisällä 21 astetta, paine-ero -3 pascalia", "lampokuvaus", {"t_ulko": "-8", "t_sisa": "21", "paine": "-3"}),
    # Ei lämpökuvaus: vain sisäilman olosuhteet tai pelkkä paine-ero
    ("sisäilman lämpötila 21 ja kosteus 28 prosenttia", "sisailma", None),
    ("paine-ero tilaan 112 nähden -8 pascalia", "paine", None),
]

FAKE = """() => { window.Dictation = class { constructor(o){this.o=o;this.active=false;this.mode='speech';}
  static supported(){return true} static available(){return true}
  start(){this.active=true;} stop(){ if(!this.active) return; this.active=false; this.o.onPreview(''); this.o.onCommit(window.__sanelu||''); this.o.onState('stopped'); } } }"""

async def saneluPaneeli(pg, teksti):
    await pg.evaluate(FAKE); await pg.evaluate("(t) => { window.__sanelu = t; }", teksti)
    btn = pg.locator("[data-sanelu]"); bb = await btn.bounding_box()
    await pg.mouse.move(bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2); await pg.mouse.down(); await pg.wait_for_timeout(700); await pg.mouse.up(); await pg.wait_for_timeout(800)
    return await pg.evaluate("Sanelu._tila()")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); errs = []
        U = f"http://localhost:{P1}/index.html"
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
        await ctx.add_init_script(ALKU)
        pg = await ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(U); await pg.wait_for_timeout(900)
        await pg.click('[data-act="newKohde"]'); await pg.wait_for_timeout(500)
        async with pg.expect_file_chooser() as fc:
            await pg.click('[data-uk="paketti"]')
        await (await fc.value).set_files(ZIP); await pg.wait_for_timeout(3000)
        await pg.click("text=Ota valitut käyttöön"); await pg.wait_for_timeout(2500)
        kid = await pg.evaluate("App.S.kohde.id")

        # --- Vaiheen korjaus ennen kuvausta: arvot siirtyvät valittuun vaiheeseen ---
        await pg.goto(U + "#/k/" + kid + "/lampo"); await pg.wait_for_timeout(1200)
        await pg.fill("[data-olotxt]", "ulko -8 sisä 21"); await pg.dispatch_event("[data-olotxt]", "change"); await pg.wait_for_timeout(400)
        await pg.click('[data-vaihe="Alipaineistettuna"]'); await pg.wait_for_timeout(400)
        r = await pg.evaluate("JSON.parse(JSON.stringify(App.S.kohde.lampoOlot))")
        check("vaihe ennen kuvausta: valinta korjaa vaiheen, arvot siirtyvät", r.get("vaihe") == "Alipaineistettuna" and r.get("t_ulko") == -8 and list(r["vaiheet"].keys()) == ["Alipaineistettuna"], r)
        await pg.evaluate("async () => { App.S.kohde.lampoOlot = null; await App.Model.saveKohde(); }")
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(800)

        # --- Tunnistus ja kentät sanelusta (esikatselu ei muuta kuvausolosuhteita) ---
        for s, odotettu, olot in TAPAUKSET:
            r = await pg.evaluate("""async (s) => { const k = App.S.kohde, t = k.tilat.find((x) => x.tunnus === '129');
              const h = App.Model.newHavainto(k, {}); h.sijainti.tilaId = t.id; h.sijainti.kerrosId = t.kerrosId; h.menetelma = null; h.auto = {}; h.sanelu = s;
              const ch = await Auto.apply(h); return { m: h.menetelma, k: h.kentat, olot: k.lampoOlot || null, ch: ch.map((c) => c.kentta) }; }""", s)
            ok = r["m"] == odotettu and (olot is None or all(r["k"].get(x) == v for x, v in olot.items()))
            check("tunnistus: " + s[:60], ok, (r["m"], r["k"]))
            if odotettu == "lampokuvaus":
                check("  esikatselu ei muuta kuvausolosuhteita, mutta kertoo ne", r["olot"] is None and "kuvausolosuhteet" in r["ch"], (r["olot"], r["ch"]))
        r = await pg.evaluate("""async () => { const k = App.S.kohde; const h = App.Model.newHavainto(k, {}); h.menetelma = null; h.auto = {};
          h.sanelu = 'paine-ero ulkovaipan yli -5 Pa'; await Auto.apply(h); return [h.menetelma, h.kentat.verrattuna]; }""")
        check("paine-ero ulkovaipan yli: verrattuna ulkoilma", r == ["paine", "Ulkoilma"], r)
        r = await pg.evaluate("Komennot.menetelma('ulkona -8, sisällä 21, RH 28, paine-ero -5')")
        check("Sanelu-painike: olosuhteet sanelun alussa = lämpökuvauskirjaus", r == "lampokuvaus", r)

        # --- Tallennus: sanellut olosuhteet tutkimuksen kuvausolosuhteiksi ---
        r = await pg.evaluate("""async () => { const k = App.S.kohde, t = k.tilat.find((x) => x.tunnus === '129');
          const h = App.Model.newHavainto(k, {}); h.sijainti.tilaId = t.id; h.sijainti.kerrosId = t.kerrosId; h.menetelma = null; h.auto = {};
          h.sanelu = 'ulkona -8, sisällä 21, RH 28 %, paine-ero ulkovaipan yli -5 Pa'; await Auto.apply(h); await App.Model.saveHavainto(h);
          window.__lk1 = h.id; return Object.assign({}, k.lampoOlot); }""")
        check("tallennus: kuvausolosuhteet sanelusta", r.get("t_ulko") == -8 and r.get("t_sisa") == 21 and r.get("rh") == 28 and r.get("paine") == -5 and r.get("_lahde"), r)
        r = await pg.evaluate("""async () => { const k = App.S.kohde, t = k.tilat.find((x) => x.tunnus === '131');
          const h = App.Model.newHavainto(k, { menetelma: 'lampokuvaus' }); h.sijainti.tilaId = t.id; h.sijainti.kerrosId = t.kerrosId; h.sanelu = 'LK3 viilentymä ikkunan alla';
          await Auto.apply(h); await App.Model.saveHavainto(h); return { k: h.kentat, o: Object.assign({}, k.lampoOlot) }; }""")
        check("seuraava lämpökuvauskirjaus saa olosuhteet, eikä muuta niitä", r["k"].get("t_ulko") == -8 and r["k"].get("paine") == -5 and r["k"].get("lk") == "LK3" and r["o"].get("t_ulko") == -8, r)
        # Käsin korjattu arvo kirjauksessa, josta olosuhteet saneltiin
        r = await pg.evaluate("""async () => { const k = App.S.kohde, h = App.S.havainnot.find((x) => x.id === window.__lk1);
          h.kentat.t_ulko = '-9,5'; Auto.manual(h, 'k:t_ulko'); await App.Model.saveHavainto(h); return Object.assign({}, k.lampoOlot); }""")
        check("käsin korjattu ulkolämpötila päivittää kuvausolosuhteet", r.get("t_ulko") == -9.5, r)
        # Uusi sanelu toisessa vaiheessa (alipaineistettuna) päivittää olosuhteet
        r = await pg.evaluate("""async () => { const k = App.S.kohde; const h = App.Model.newHavainto(k, {}); h.menetelma = null; h.auto = {};
          h.sanelu = 'lämpökuvaus alipaineistettuna, ulko -9, sisä 21, paine-ero -20 Pa'; await Auto.apply(h); await App.Model.saveHavainto(h);
          return Object.assign({}, k.lampoOlot); }""")
        check("uusi sanelu alipaineistettuna: oma vaihe, normaalin vaiheen olosuhteet säilyvät", r.get("paine") == -20 and r.get("vaihe") == "Alipaineistettuna" and r.get("t_ulko") == -9 and r.get("rh") is None
              and r["vaiheet"]["Normaali käyttötilanne"].get("t_ulko") == -9.5 and r["vaiheet"]["Normaali käyttötilanne"].get("paine") == -5, r)
        r = await pg.evaluate("Lampokuvat.olotPuuttuu()")
        check("viimeistely: puuttuva arvo vaiheen nimellä", r == ["alipaineistettuna: sisäilman rh"], r)
        r = await pg.evaluate("""async () => { const k = App.S.kohde; const h = App.Model.newHavainto(k, { menetelma: 'lampokuvaus' }); h.sanelu = 'LK7 viilentymä katon rajassa';
          await Auto.apply(h); return h.kentat; }""")
        check("kirjaus saa nykyisen vaiheen olosuhteet ja vaiheen", r.get("paine") == -20 and r.get("vaihe") == "Alipaineistettuna", r)
        r = await pg.evaluate("""async () => { const k = App.S.kohde; const h = App.Model.newHavainto(k, { menetelma: 'lampokuvaus' }); h.sanelu = 'LK2 normaali käyttötilanne, viilentymä';
          await Auto.apply(h); return h.kentat; }""")
        check("kirjaus, jossa sanotaan vaihe, saa sen vaiheen olosuhteet", r.get("paine") == -5 and r.get("t_ulko") == -9.5 and r.get("vaihe") == "Normaali käyttötilanne", r)

        # --- LK-näkymä: olosuhteet näkyvät, ja ne voi kirjoittaa tai sanella yhdelle riville ---
        await pg.goto(U + "#/k/" + kid + "/lampo"); await pg.wait_for_timeout(1200)
        r = await pg.evaluate("['t_ulko','t_sisa','rh','paine'].map((k) => document.querySelector('[data-olo=\"' + k + '\"]').value)")
        check("LK-näkymä näyttää nykyisen vaiheen olosuhteet", r == ["-9", "21", "", "-20"], r)
        r = await pg.inner_text("[data-olokopio]")
        check("LK-näkymä tarjoaa toisen vaiheen puuttuvat arvot (ei paine-eroa)", "normaalissa käyttötilanteessa" in r and "RH 28 %" in r and "Pa" not in r, r)
        await pg.click("[data-olokopio]"); await pg.wait_for_timeout(400)
        r = await pg.evaluate("[App.S.kohde.lampoOlot.rh, document.querySelector('[data-olokopio]').hidden, Lampokuvat.olotPuuttuu()]")
        check("kopiointi täyttää puuttuvan RH:n", r == [28, True, []], r)
        r = await pg.evaluate("(() => { const v = Lampokuvat.vienti(); return v ? v.olosuhteet_vaiheittain : 'ei LK'; })()")
        await pg.screenshot(path=OUT + "/k319_lk_vaiheet.png", full_page=True)
        await pg.fill("[data-olotxt]", "ulko -10 sisä 22,5 rh 30 % normaali käyttötilanne paine -4 pa"); await pg.dispatch_event("[data-olotxt]", "change"); await pg.wait_for_timeout(500)
        r = await pg.evaluate("[Object.assign({}, App.S.kohde.lampoOlot), ['t_ulko','t_sisa','rh','paine'].map((k) => document.querySelector('[data-olo=\"' + k + '\"]').value), document.querySelector('[data-vaihe][aria-pressed=\"true\"]').dataset.vaihe, document.querySelector('[data-olotxt]').value]")
        check("LK-näkymä: olosuhteet yhdeltä riviltä", r[0].get("t_ulko") == -10 and r[0].get("t_sisa") == 22.5 and r[0].get("rh") == 30 and r[0].get("paine") == -4 and r[1] == ["-10", "22,5", "30", "-4"] and r[2] == "Normaali käyttötilanne" and r[3] == "" and "_lahde" not in r[0], r)
        await pg.screenshot(path=OUT + "/k319_lk_olot.png", full_page=True)
        await pg.fill("[data-olotxt]", "ei lukuja"); await pg.dispatch_event("[data-olotxt]", "change"); await pg.wait_for_timeout(300)
        r = await pg.evaluate("App.S.kohde.lampoOlot.t_ulko")
        check("LK-näkymä: tunnistamaton rivi ei muuta olosuhteita", r == -10, r)
        # Kirjaus, josta olosuhteet saneltiin, ei enää ohjaa käsin kirjattuja olosuhteita
        r = await pg.evaluate("""async () => { const k = App.S.kohde, h = App.S.havainnot.find((x) => x.id === window.__lk1);
          h.kentat.t_sisa = '19'; Auto.manual(h, 'k:t_sisa'); await App.Model.saveHavainto(h); return k.lampoOlot.t_sisa; }""")
        check("LK-näkymässä kirjatut olosuhteet voittavat vanhan kirjauksen muokkauksen", r == 22.5, r)

        # --- Sanelu-painike: pelkät olosuhteet tallentuvat kuvausolosuhteiksi ilman kirjausta ---
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(900)
        n0 = await pg.evaluate("App.S.havainnot.length")
        st = await saneluPaneeli(pg, "lämpökuvaus alipaineistettuna, ulkona miinus yksitoista, sisällä 21, kosteus 27 prosenttia, paine-ero miinus 18 pascalia")
        check("Sanelu-paneeli: tallentuu kuvausolosuhteiksi", st and st["laji"] == "olosuhteet", st)
        await pg.screenshot(path=OUT + "/k319_sanelu_olot.png")
        await pg.click('[data-sn="tallenna"]'); await pg.wait_for_timeout(700)
        r = await pg.evaluate("[App.S.havainnot.length, JSON.parse(JSON.stringify(App.S.kohde.lampoOlot))]")
        check("  ei kirjausta, olosuhteet alipaineistettuna päivittyivät", r[0] == n0 and r[1]["vaihe"] == "Alipaineistettuna" and r[1]["t_ulko"] == -11 and r[1]["paine"] == -18 and r[1]["vaiheet"]["Normaali käyttötilanne"]["t_ulko"] == -10, r)
        st = await saneluPaneeli(pg, "lämpökuvaus ulkona -11 sisällä 21, ikkunan alla viilentymä ja kosteusjälki karmissa")
        check("Sanelu-paneeli: olosuhteet ja havainto = kirjaus", st and st["laji"] == "kirjaus" and st["menetelma"] == "lampokuvaus", st)
        await pg.click('[data-sn="laji"]'); await pg.wait_for_timeout(300)
        st = await pg.evaluate("Sanelu._tila()")
        check("  laji vaihdettavissa muistiinpanoksi", st["laji"] == "muistiinpano", st)
        await pg.click('[data-sn="peru"]'); await pg.wait_for_timeout(300)
        st = await saneluPaneeli(pg, "ulko -11, sisä 21, RH 27, dp -18")
        await pg.click('[data-sn="laji"]'); await pg.wait_for_timeout(300)
        st2 = await pg.evaluate("Sanelu._tila()")
        check("Sanelu-paneeli: olosuhteet voi tallentaa myös kirjauksena", st["laji"] == "olosuhteet" and st2["laji"] == "kirjaus", (st, st2))
        await pg.click('[data-sn="peru"]'); await pg.wait_for_timeout(300)

        # --- Vienti vaiheittain ---
        r = await pg.evaluate("""async () => { const k = App.S.kohde, t = k.tilat.find((x) => x.tunnus === '129');
          k.lampokuvat = [{ id: 'lk_a', nro: 1, kerrosId: t.kerrosId, piste: { x: 0.3, y: 0.3 }, suunta: 90, tilaId: t.id, vaihe: 'Normaali käyttötilanne', created: Date.now(), updated: Date.now() },
                          { id: 'lk_b', nro: 2, kerrosId: t.kerrosId, piste: { x: 0.35, y: 0.3 }, suunta: 0, tilaId: t.id, vaihe: 'Alipaineistettuna', created: Date.now(), updated: Date.now() }];
          await App.Model.saveKohde(); return Lampokuvat.vienti(); }""")
        vv = r.get("olosuhteet_vaiheittain") or []
        check("vienti: olosuhteet vaiheittain", len(vv) == 2 and vv[0]["vaihe"] == "Normaali käyttötilanne" and vv[0]["ulkolampotila_C"] == -10 and vv[1]["painesuhde_Pa"] == -18 and r["olosuhteet"]["vaihe"] == "Alipaineistettuna", vv)

        check("ei JS-virheitä", not errs, errs)
        await b.close()
    srv.terminate()
    print("\nVIRHEITÄ: " + ", ".join(fails) if fails else "\nKAIKKI OK")
    sys.exit(1 if fails else 0)

asyncio.run(main())
