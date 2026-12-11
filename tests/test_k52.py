"""K5.2: kenttäpalaute 11.12.2026.
1) Vahingossa otettu yleiskuva (myös useampi) muutetaan havainnoksi, näytteeksi tai lukemaksi
   kamerasta, Yleiskuvat-listasta (valinta) ja yksittäisen kuvan ikkunasta. Yleiskuvatila korostettu.
2) Menetelmän kaikki kentät näkyvät, kun tietoja täydennetään: näyteikkuna (VOC-ilmanäyte: putki,
   kenttänolla, pumppu, ajat), kameran kirjausikkuna ja kirjausnäkymä. Asetus kirjaus.kentat.
Ajo: python3 tests/test_k52.py"""
import asyncio, subprocess, sys, time, os
from playwright.async_api import async_playwright

T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T)
P = 8852
srv = subprocess.Popen([sys.executable, os.path.join(JUURI, "tools", "testipalvelin.py"), str(P)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = f"http://localhost:{P}/index.html"; fails = []; OUT = os.path.join(T, "kuvat"); os.makedirs(OUT, exist_ok=True)


def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, "" if c else i)
    if not c: fails.append(n)


async def uusi_kohde(pg, raportti):
    return await pg.evaluate("""async (r) => { const k = App.Model.newKohde({ nimi: 'K52 ' + r }); k.raportti = r; k.pilvi = false;
      k.kerrokset = [{ id: 'e1', nimi: '1. kerros' }]; k.tilat = [{ id: 't1', kerrosId: 'e1', tunnus: '101', nimi: 'Olohuone' }, { id: 't2', kerrosId: 'e1', tunnus: '102', nimi: 'Keittiö' }];
      await DB.put('kohteet', k); return k.id; }""", raportti)

# Yleiskuvat suoraan tietokantaan (kuvana pieni PNG); sarja = sarjatunnus tai null (vanha kuva)
LISAA_YK = """async ([n, sarja, vali]) => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; const g = c.getContext('2d');
  const out = []; const t0 = Date.now() - 3600000; for (let i = 0; i < n; i++) { g.fillStyle = ['#c33', '#3c3', '#33c', '#cc3'][i % 4]; g.fillRect(0, 0, 40, 30);
    const b = await new Promise((r) => c.toBlob(r, 'image/png')); const y = await Yleiskuvat.lisaa(b, { kerrosId: 'e1', tilaId: 't2' }, sarja); y.created = t0 + i * (vali || 1000) + (sarja ? sarja.length * 100000 : 0); out.push(y.id); }
  await App.Model.saveKohde(); return out; }"""


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]); errs = []
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", permissions=["camera"])
        await ctx.add_init_script("try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');sessionStorage.setItem('x','1')}}catch(e){}")
        pg = await ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(U); await pg.wait_for_timeout(600); await pg.click("[data-login]"); await pg.wait_for_timeout(600)
        check("versio K5.2", await pg.evaluate("APP_VERSION") == "K5.2")
        check("oletus: kaikki kentät näkyvissä", await pg.evaluate("Asetukset.get('kirjaus.kentat')") == "kaikki")

        # ---------- 1a. Yleiskuvat-lista: napautus valitsee koko sarjan -> havainto ----------
        kid = await uusi_kohde(pg, "katselmus")
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(900)
        s1 = await pg.evaluate(LISAA_YK, [3, "s_A", 1000])
        s2 = await pg.evaluate(LISAA_YK, [2, "s_BB", 1000])
        await pg.goto(U + "#/k/" + kid + "/yleiskuvat"); await pg.wait_for_timeout(900)
        await pg.click("[data-valitse]"); await pg.wait_for_timeout(400)
        await pg.click(f'[data-y="{s1[1]}"]'); await pg.wait_for_timeout(200)
        check("napautus valitsee koko sarjan (3)", (await pg.inner_text("[data-vn]")).strip() == "3")
        await pg.screenshot(path=OUT + "/k52_01_valinta.png")
        await pg.click('.yk-palkki [data-vm="hav"]'); await pg.wait_for_timeout(1300)
        r = await pg.evaluate("""(ids) => { const h = App.S.havainnot.find((x) => x.muunnettu); const yk = App.S.kohde.yleiskuvat.map((y) => y.id);
          return { hash: location.hash, n: h && h.kuvat.length, tila: h && h.sijainti.tilaId, ker: h && h.sijainti.kerrosId, jaljella: yk.length, pois: ids.every((i) => !yk.includes(i)), id: h && h.id }; }""", s1)
        check("sarja (3 kuvaa) yhdeksi havainnoksi, tila säilyi", r["n"] == 3 and r["tila"] == "t2" and r["ker"] == "e1" and r["pois"] and r["jaljella"] == 2, r)
        check("siirtyy kirjausnäkymään", ("/h/" + str(r["id"])) in r["hash"], r)
        f = await pg.evaluate("""async (id) => { const h = App.Model.havainto(id); const out = []; for (const k of h.kuvat) { const x = await DB.get('tiedostot', k); out.push([x.kind, x.havaintoId === id]); } return out; }""", r["id"])
        check("tiedostot: kind kuva ja havaintoId", all(x[0] == "kuva" and x[1] for x in f), f)
        hav1 = r["id"]

        # ---------- 1b. Kuvan ikkuna: koko sarja -> lukema; arvot kirjausnäkymässä ----------
        await pg.goto(U + "#/k/" + kid + "/yleiskuvat"); await pg.wait_for_timeout(900)
        await pg.click(f'[data-y="{s2[0]}"]'); await pg.wait_for_timeout(500)
        check("kuvan ikkunassa: siirrä koko sarja (2 kuvaa)", "koko sarja (2 kuvaa)" in (await pg.inner_text(".sheet")).lower() and await pg.locator('.sheet [data-mt]').count() == 3)
        await pg.screenshot(path=OUT + "/k52_02_muokkaa.png")
        await pg.click('.sheet [data-mt="lukema"]'); await pg.wait_for_timeout(1400)
        check("lukema: Lukemat-kortissa 2 kuvaa", await pg.locator(".lukemat-kortti [data-lki]").count() == 2)
        await pg.fill(".lukemat-kortti [data-lki] >> nth=0", "18,5"); await pg.select_option(".lukemat-kortti [data-lky] >> nth=0", "Pa"); await pg.wait_for_timeout(700)
        r = await pg.evaluate("(() => { const h = App.S.havainnot.find((x) => x.lukemat && x.lukemat.length); return h && h.lukemat[0]; })()")
        check("lukeman arvo ja yksikkö tallentuvat", r and r["arvo"] == "18.5" and r["yks"] == "Pa", r)
        await pg.screenshot(path=OUT + "/k52_03_lukema_kortti.png", full_page=True)

        # ---------- 1c. Vanhat kuvat ilman sarjaa: alle 3 min välein samaa sarjaa ----------
        v = await pg.evaluate(LISAA_YK, [3, None, 60000])
        w = await pg.evaluate(LISAA_YK, [1, None, 1000])
        await pg.evaluate("(id) => { const y = App.S.kohde.yleiskuvat.find((x) => x.id === id); y.created = Date.now(); }", w[0])
        r = await pg.evaluate("([a, b]) => [Yleiskuvat.sarja(a).length, Yleiskuvat.sarja(b).length]", [v[0], w[0]])
        check("vanhat kuvat: 3 kuvaa minuutin välein = sarja, erillinen kuva oma", r == [3, 1], r)

        # ---------- 1d. Kirjaus -> yleiskuviksi kirjausnäkymästä ----------
        await pg.goto(U + "#/k/" + kid + "/h/" + hav1); await pg.wait_for_timeout(1200)
        await pg.click('[data-a="kuvatyyppi"]'); await pg.wait_for_timeout(500)
        await pg.screenshot(path=OUT + "/k52_04_kirjaus_tyyppi.png")
        await pg.click('.sheet [data-kt="yk"]'); await pg.wait_for_timeout(1500)
        r = await pg.evaluate("""(id) => ({ h: !!App.Model.havainto(id), yk: App.S.kohde.yleiskuvat.length, hash: location.hash,
          sarjat: new Set(App.S.kohde.yleiskuvat.filter((y) => y.sarja && y.sarja !== 's_A').map((y) => y.sarja)).size })""", hav1)
        check("kirjaus (3 kuvaa) yleiskuviksi: kirjaus poistui, 3 + 4 yleiskuvaa", not r["h"] and r["yk"] == 7 and r["hash"].endswith("/yleiskuvat"), r)
        r = await pg.evaluate("""async (id) => { const y = App.S.kohde.yleiskuvat.slice(-3); const x = await DB.get('tiedostot', y[0].kuva); return [x.kind, !x.havaintoId, Yleiskuvat.sarja(y[0].id).length]; }""", hav1)
        check("tiedostot takaisin yleiskuviksi, yksi sarja", r == ["yleiskuva", True, 3], r)

        # ---------- 1e. Kirjauksen tyyppi paikallaan: näyte -> havainto -> lukema ----------
        r = await pg.evaluate("""async () => { const k = App.S.kohde; const h = App.S.havainnot.find((x) => x.lukemat && x.lukemat.length);
          await Yleiskuvat.vaihdaKirjaus(h, 'nayte'); const a = [h.menetelma, !!h.kentat.tunnus, h.lukemat.length];
          await Yleiskuvat.vaihdaKirjaus(h, 'hav'); const b = [h.menetelma === 'nayte', !!h.kentat.tunnus, h.kuvat.length];
          await Yleiskuvat.vaihdaKirjaus(h, 'lukema'); return [a, b, h.lukemat.length, h.lukemat[0].arvo]; }""")
        check("näytteeksi (tunnus, arvo säilyy), havainnoksi, lukemaksi", r[0] == ["nayte", True, 1] and r[1] == [False, False, 2] and r[2] == 2 and r[3] == "18.5", r)

        # ---------- 1f. Kamera: yleiskuvasarja -> havainto tyyppiä vaihtamalla ----------
        kc = await uusi_kohde(pg, "katselmus")
        await pg.goto(U + "#/k/" + kc + "/kuvaus"); await pg.wait_for_timeout(2200)
        await pg.click("[data-tyyppi=yk]"); await pg.wait_for_timeout(400)
        check("yleiskuvatila: YLEISKUVA-merkki näkyy", await pg.is_visible(".k-ykmerkki"))
        for _ in range(3): await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1100)
        await pg.wait_for_function("(App.S.kohde.yleiskuvat || []).length === 3", timeout=5000)
        check("ilmoitus: sarjassa 3, Vaihda tyyppi", "3 tässä sarjassa" in await pg.inner_text("#toast") and "Vaihda tyyppi" in await pg.inner_text("#toast .toast-act"))
        await pg.screenshot(path=OUT + "/k52_05_kamera_yk.png")
        await pg.click("[data-tyyppi=hav]"); await pg.wait_for_timeout(500)
        check("tyypin vaihdon jälkeen tarjous: siirretäänkö havainnoksi", "havainnoksi" in await pg.inner_text("#toast"), await pg.inner_text("#toast"))
        await pg.screenshot(path=OUT + "/k52_06_kamera_tarjous.png")
        await pg.click("#toast .toast-act"); await pg.wait_for_timeout(1500)
        r = await pg.evaluate("""(() => { const h = App.S.havainnot.find((x) => x.muunnettu); return { n: h && h.kuvat.length, yk: (App.S.kohde.yleiskuvat || []).length,
          mode: document.querySelector('[data-tyyppi][aria-selected=true]').dataset.tyyppi, hash: location.hash, id: h && h.id }; })()""")
        check("kamerassa: koko sarja (3) havainnoksi, kamera jatkaa siinä", r["n"] == 3 and r["yk"] == 0 and r["mode"] == "hav" and r["id"] in r["hash"], r)

        # ---------- 1g. Kamera: havainnon kuvat -> yleiskuviksi tyyppiä vaihtamalla, sarja jatkuu ----------
        await pg.click("[data-tyyppi=yk]"); await pg.wait_for_timeout(500)
        check("tarjous: siirretäänkö yleiskuviksi", "yleiskuviksi" in await pg.inner_text("#toast"), await pg.inner_text("#toast"))
        await pg.click("#toast .toast-act"); await pg.wait_for_timeout(1500)
        r = await pg.evaluate("(id) => ({ h: !!App.Model.havainto(id), yk: App.S.kohde.yleiskuvat.length, mode: document.querySelector('[data-tyyppi][aria-selected=true]').dataset.tyyppi })", r["id"])
        check("havainnon 3 kuvaa yleiskuviksi, kirjaus poistui", not r["h"] and r["yk"] == 3 and r["mode"] == "yk", r)
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1200)
        r = await pg.evaluate("new Set(App.S.kohde.yleiskuvat.map((y) => y.sarja)).size")
        check("seuraava yleiskuva jatkaa samaa sarjaa", r == 1, r)
        await pg.click("[data-c=ykmuuta]"); await pg.wait_for_timeout(700)
        check("Vaihda tyyppi -ikkuna: koko sarja (4) valittuna", await pg.locator('.sheet .yk-valitse [aria-pressed="true"]').count() == 4)
        await pg.click('.sheet [data-mt="hav"]'); await pg.wait_for_timeout(1300)

        # ---------- 1h. Kameran kirjausikkuna: Vaihda kuvatyyppi -> näyte ----------
        await pg.click("[data-c=kirjaus]"); await pg.wait_for_timeout(800)
        await pg.screenshot(path=OUT + "/k52_07_kirjausikkuna.png", full_page=True)
        await pg.click('.k-kirjaus [data-k5="tyyppi"]'); await pg.wait_for_timeout(500)
        await pg.click('.sheet [data-kt="nayte"]'); await pg.wait_for_timeout(1200)
        check("kirjaus näytteeksi: näyteikkuna aukeaa", await pg.locator(".k-nayte [data-nro]").count() == 1)
        await pg.click(".k-nayte [data-close]"); await pg.wait_for_timeout(900)
        r = await pg.evaluate("App.S.havainnot.filter((h) => h.menetelma === 'nayte' && h.kuvat.length === 4).length")
        check("4 kuvan kirjaus on nyt näyte", r == 1, r)

        # ---------- 2a. Näyteikkuna: VOC-ilmanäytteen kentät ----------
        await pg.click("[data-tyyppi=nayte]"); await pg.wait_for_timeout(300)
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1600)
        await pg.select_option(".k-nayte [data-tmuu]", "VOC, ilma (Tenax)"); await pg.wait_for_timeout(500)
        kent = await pg.eval_on_selector_all(".k-nayte [data-nkentat] [data-kfw]", "els => els.map(e => e.dataset.kfw)")
        check("VOC-ilmanäyte: putki, kenttänolla, pumppu, alku ja loppu näkyvät", all(x in kent for x in ["putki", "kn", "pumppu", "alku", "loppu"]), kent)
        check("näyteikkunassa muistutus", "Putken numero" in await pg.inner_text(".k-nayte"))
        await pg.screenshot(path=OUT + "/k52_08_nayte_voc.png", full_page=True)
        await pg.fill('.k-nayte [data-kf="putki"]', "T12345"); await pg.fill('.k-nayte [data-kf="pumppu"]', "VC2")
        await pg.click('.k-nayte [data-nyt="alku"]'); await pg.wait_for_timeout(200)
        await pg.fill('.k-nayte [data-kf="loppu"]', "23:59"); await pg.dispatch_event('.k-nayte [data-kf="loppu"]', "change"); await pg.wait_for_timeout(600)
        check("puuttuva pakollinen merkitty", await pg.locator('.k-nayte [data-kfw="kn"].puuttuu').count() == 1 and await pg.locator('.k-nayte [data-kfw="putki"].puuttuu').count() == 0)
        await pg.click(".k-nayte [data-close]"); await pg.wait_for_timeout(900)
        r = await pg.evaluate("(() => { const c = App.S.havainnot.find((h) => h.kentat.tyyppi === 'VOC, ilma (Tenax)'); return c && { k: c.kentat, id: c.id, muisti: App.Model.muistiGet('nayte.pumppu') }; })()")
        check("näytteen kentät tallentuivat (putki, pumppu, alku)", r and r["k"].get("putki") == "T12345" and r["k"].get("pumppu") == "VC2" and len(r["k"].get("alku", "")) == 5, r)
        check("näytteenottoaika laskettu alku–loppu", r and str(r["k"].get("kesto", "")) != "", r and r["k"])
        vid = r["id"]

        # ---------- 2b. Kirjausnäkymä: kentät pääsivulla, puuttuvat punaisella ----------
        await pg.goto(U + "#/k/" + kc + "/h/" + vid); await pg.wait_for_timeout(1300)
        check("kenttäkortti pääsivulla", await pg.locator(".kentat-kortti").count() == 1 and await pg.locator('details[data-lisa] [data-fk]').count() == 0)
        check("putken numero näkyvissä kortissa", await pg.input_value('.kentat-kortti [data-fk="putki"]') == "T12345")
        check("valinnainen kenttä (IV) näkyy ilman lisäämistä", await pg.locator('.kentat-kortti [data-fk="iv"]').count() >= 1 and await pg.locator('[data-a="addfield"]').count() == 0)
        check("kenttänolla puuttuu: merkitty kortissa", await pg.locator('.kentat-kortti .field.need [data-fk="kn"]').count() == 1)
        aukot = await pg.eval_on_selector_all(".aukko .t", "els => els.map(e => e.innerText)")
        check("kenttää ei toisteta puutelistassa", not any("kenttänolla" in x.lower() for x in aukot), aukot)
        await pg.screenshot(path=OUT + "/k52_09_kirjaus_voc.png", full_page=True)
        await pg.fill('.kentat-kortti [data-fk="kn"]', "T999"); await pg.wait_for_timeout(800)
        check("täytetty kenttä ei enää punainen", await pg.locator('.kentat-kortti .field.need [data-fk="kn"]').count() == 0)

        # ---------- 2c. Asetus: pakolliset / lisatiedot ----------
        await pg.evaluate("Asetukset.set('kirjaus.kentat', 'pakolliset')")
        await pg.goto(U + "#/k/" + kc); await pg.wait_for_timeout(300); await pg.goto(U + "#/k/" + kc + "/h/" + vid); await pg.wait_for_timeout(1200)
        check("pakolliset: valinnainen lisättävissä", await pg.locator('[data-a="addfield"][data-k="lab"]').count() == 1)
        await pg.evaluate("Asetukset.set('kirjaus.kentat', 'lisatiedot')")
        await pg.goto(U + "#/k/" + kc); await pg.wait_for_timeout(300); await pg.goto(U + "#/k/" + kc + "/h/" + vid); await pg.wait_for_timeout(1200)
        check("lisatiedot: kentät Kaikki tiedot -osiossa (K5.1)", await pg.locator(".kentat-kortti").count() == 0 and await pg.locator('details[data-lisa] [data-fk="putki"]').count() == 1)
        await pg.evaluate("Asetukset.palauta('kirjaus.kentat')")

        # ---------- 2d. Kameran kirjausikkuna: myös valinnaiset kentät ----------
        await pg.goto(U + "#/k/" + kc + "/kuvaus"); await pg.wait_for_timeout(2000)
        await pg.click("[data-tyyppi=hav]"); await pg.wait_for_timeout(300)
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1300)
        await pg.evaluate("""(() => { })()""")
        await pg.click("[data-c=kirjaus]"); await pg.wait_for_timeout(800)
        await pg.click('.k-kirjaus [data-men="avaus"]') if await pg.locator('.k-kirjaus [data-men="avaus"]').count() else None
        await pg.wait_for_timeout(500)
        kk = await pg.eval_on_selector_all(".k-kirjaus [data-kfw]", "els => els.map(e => e.dataset.kfw)")
        check("kirjausikkuna: rakenneavauksen tunnus ja kerrokset näkyvät", "tunnus" in kk and "kerrokset" in kk, kk)
        await pg.screenshot(path=OUT + "/k52_10_kirjausikkuna_kentat.png", full_page=True)

        check("ei JS-virheitä", not errs, errs[:3])
        await b.close()
    srv.terminate()
    print("\nFAILS", fails)
    sys.exit(1 if fails else 0)

asyncio.run(main())
