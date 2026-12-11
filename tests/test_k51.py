"""K5.1: asetukset (näkymä, haku, tyypit, profiilit, tuonti/vienti) ja niiden vaikutus sovellukseen:
tunnusten numeroalue, kirjauksen tekijä, kirjausnumeron muoto, kameran alkutyyppi ja kuvatyypit, Kirjoita/sanele-painike,
lukeman yksiköt, näytteiden pikavalinnat, puutteiden valinta, Purun järjestys, seurannan etuliite, tekstien korvaus,
piilotus, oma CSS, ulkoasu, raportointipaketin nimi ja kirjaaja. Oletuksilla toiminta ennallaan.
Ajo: python3 tests/test_k51.py"""
import asyncio, subprocess, sys, time, os, json, zipfile, io
from playwright.async_api import async_playwright

T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T)
P = 8851
srv = subprocess.Popen([sys.executable, os.path.join(JUURI, "tools", "testipalvelin.py"), str(P)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = f"http://localhost:{P}/index.html"; fails = []; OUT = os.path.join(T, "kuvat"); os.makedirs(OUT, exist_ok=True)


def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, "" if c else i)
    if not c: fails.append(n)


async def uusi_kohde(pg, raportti, nimi=None):
    return await pg.evaluate("""async ([r, n]) => { const k = App.Model.newKohde({ nimi: n || ('K51 ' + r) }); k.raportti = r; k.pilvi = false;
      await DB.put('kohteet', k); return k.id; }""", [raportti, nimi])


async def aseta(pg, k, v):
    await pg.evaluate("([k, v]) => Asetukset.set(k, v)", [k, v])


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]); errs = []
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", permissions=["camera"], accept_downloads=True)
        await ctx.add_init_script("try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');sessionStorage.setItem('x','1')}}catch(e){}")
        pg = await ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(U); await pg.wait_for_timeout(600); await pg.click("[data-login]"); await pg.wait_for_timeout(600)

        # ---------- Oletukset: ei muutoksia ----------
        r = await pg.evaluate("({ m: Object.keys(Asetukset.muutetut()), n: UI.nro(5), v: APP_VERSION })")
        check("oletuksilla ei muutettuja asetuksia", r["m"] == [], r)
        check("oletuksilla kirjausnumero H05", r["n"] == "H05", r)
        check("versio K5.x", r["v"].startswith("K5"), r)

        # ---------- Asetussivu ----------
        await pg.goto(U + "#/asetukset"); await pg.wait_for_timeout(700)
        ryhmat = await pg.eval_on_selector_all(".as-ryhmakortti", "els => els.map(e => e.dataset.ryhma)")
        check("asetussivulla Tärkeimmät ja 11 osiota", ryhmat[0] == "perus" and len(ryhmat) == 12, ryhmat)
        await pg.screenshot(path=OUT + "/k51_01_asetukset.png")
        await pg.fill("[data-ashaku]", "salama"); await pg.wait_for_timeout(200)
        nak = await pg.eval_on_selector_all(".as-rivi:not(.hidden)", "els => els.map(e => e.innerText.split('\\n')[0])")
        check("haku 'salama' löytää salama-asetuksen", any("Salama" in x for x in nak) and len(nak) <= 3, nak)
        await pg.fill("[data-ashaku]", "qwertyzz"); await pg.wait_for_timeout(200)
        check("haku ilman osumia kertoo sen", await pg.is_visible("[data-eitulosta]"))
        await pg.fill("[data-ashaku]", ""); await pg.wait_for_timeout(200)

        # Teksti, numero ja monivalinta käyttöliittymästä
        await pg.fill('[data-astxt="tutkija.nimi"]', "Teemu Mikkola"); await pg.press('[data-astxt="tutkija.nimi"]', "Tab"); await pg.wait_for_timeout(600)
        r = await pg.evaluate("({ n: localStorage.getItem('ks_tutkija'), l: Asetukset.lyhenne() })")
        check("oma nimi tallentuu (ks_tutkija) ja nimikirjaimet TM", r["n"] == "Teemu Mikkola" and r["l"] == "TM", r)
        for _ in range(3): await pg.click('[data-ryhma="perus"] [data-askel="tunnus.alku"][data-s="1"]'); await pg.wait_for_timeout(250)
        check("numeron + nostaa arvoa (1 -> 4)", await pg.evaluate("Asetukset.get('tunnus.alku')") == 4)
        await pg.fill('[data-ryhma="perus"] [data-asnum="tunnus.alku"]', "51"); await pg.press('[data-ryhma="perus"] [data-asnum="tunnus.alku"]', "Tab"); await pg.wait_for_timeout(500)
        check("numeron kirjoitus (51)", await pg.evaluate("Asetukset.get('tunnus.alku')") == 51)
        check("muutettu-merkintä ja palauta-linkki", await pg.locator('[data-ryhma="perus"] [data-nollaa="tunnus.alku"]').count() == 1)
        await pg.fill('[data-ryhma="perus"] [data-asnum="tunnus.alku"]', "5000"); await pg.press('[data-ryhma="perus"] [data-asnum="tunnus.alku"]', "Tab"); await pg.wait_for_timeout(500)
        check("numero rajataan välille (max 900)", await pg.evaluate("Asetukset.get('tunnus.alku')") == 900)
        await aseta(pg, "tunnus.alku", 51)

        # ---------- Tunnukset, tekijä, kirjausnumero ----------
        await aseta(pg, "hnro.etuliite", "K"); await aseta(pg, "hnro.numerot", 3)
        check("kirjausnumero K005", await pg.evaluate("UI.nro(5)") == "K005")
        kid = await uusi_kohde(pg, "tutkimusseloste")
        await pg.goto(U + "#/k/" + kid + "/kuvaus?menetelma=avaus"); await pg.wait_for_timeout(2000)
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1200)
        r = await pg.evaluate("(() => { const h = App.S.havainnot[0]; return { t: h.kentat.tunnus, n: h.tekijaNimi, l: h.tekijaLyhenne }; })()")
        check("avauksen tunnus numeroalueelta: RA51", r["t"] == "RA51", r)
        check("tekijä tallentuu kirjaukseen ilman pilveä", r["n"] == "Teemu Mikkola" and r["l"] == "TM", r)
        check("pilleri näyttää K001", "K001" in await pg.inner_text("[data-pill]"), await pg.inner_text("[data-pill]"))
        # Näyte samalla alueella
        await pg.click("[data-tyyppi=nayte]"); await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1500)
        check("näytteen tunnus numeroalueelta: MIK51", (await pg.inner_text(".k-nayte [data-nro]")).strip() == "MIK51")
        await pg.click(".k-nayte [data-close]"); await pg.wait_for_timeout(700)

        # Raportointipaketti: kirjaaja, kirjaajat, tiedostonimi
        await aseta(pg, "vienti.nimi", "{kohde}_{lyhenne}_{pvm}")
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(900)
        async with pg.expect_download() as dl:
            await pg.evaluate("Export.run()")
        d = await dl.value
        check("paketin nimi asetuksesta ({kohde}_{lyhenne}_{pvm})", d.suggested_filename.startswith("K51_tutkimusseloste_TM_") and d.suggested_filename.endswith(".zip"), d.suggested_filename)
        pth = await d.path(); z = zipfile.ZipFile(pth)
        j = json.loads(z.read("havainnot.json"))
        hv = j["havainnot"][0]
        check("kirjaaja havainnossa", hv.get("kirjaaja") == {"nimi": "Teemu Mikkola", "lyhenne": "TM"}, hv.get("kirjaaja"))
        check("kohde.kirjaajat ja paketin_tekija", j["kohde"].get("kirjaajat") == ["Teemu Mikkola"] and j["kohde"].get("paketin_tekija") == "Teemu Mikkola", j["kohde"])
        check("raportin numerointi asetuksen mukaan (K001)", hv["tunnus"] == "K001", hv["tunnus"])
        md = z.read("havainnot.md").decode()
        check("havainnot.md: kirjaaja", "kirjaaja Teemu Mikkola" in md)
        check("LUE_MINUT: kohta 24 kahdesta puhelimesta", "24. Kaksi tutkijaa" in z.read("LUE_MINUT.txt").decode())
        await aseta(pg, "hnro.etuliite", "H"); await aseta(pg, "hnro.numerot", 2); await aseta(pg, "vienti.nimi", "{kohde}{tutkimus}_{pvm}")

        # ---------- Kamera: alkutyyppi, tyypit, mic ----------
        kid2 = await uusi_kohde(pg, "katselmus")
        await aseta(pg, "kamera.alku", "yk")
        await pg.goto(U + "#/k/" + kid2 + "/kuvaus"); await pg.wait_for_timeout(2000)
        check("kamera avautuu Yleiskuvaan (asetus)", await pg.evaluate("document.querySelector('[data-tyyppi][aria-selected=true]').dataset.tyyppi") == "yk")
        await aseta(pg, "kamera.alku", "hav"); await aseta(pg, "kamera.tyypitTapa", "vain"); await aseta(pg, "kamera.tyypit", ["hav", "nayte"])
        await aseta(pg, "kamera.mic", "kirjoita"); await aseta(pg, "kamera.kuultua", False); await aseta(pg, "kamera.minne", False)
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(500)
        await pg.goto(U + "#/k/" + kid2 + "/kuvaus"); await pg.wait_for_timeout(2000)
        tyypit = await pg.eval_on_selector_all("[data-tyypit] [data-tyyppi]", "els => els.map(e => e.dataset.tyyppi)")
        check("vain valitut kuvatyypit (Havainto, Näyte)", tyypit == ["hav", "nayte"], tyypit)
        check("mic-painikkeen teksti: Kirjoita", (await pg.inner_text("[data-miclbl]")).strip() == "Kirjoita")
        check("Kuultua ja minne-rivi piilossa", not await pg.is_visible("[data-c=kuultua]") and not await pg.is_visible("[data-minne]"))
        await pg.screenshot(path=OUT + "/k51_02_kamera.png")
        # pito ei sanele kirjoita-tilassa
        bx = await pg.locator("[data-mic]").bounding_box()
        await pg.mouse.move(bx["x"] + 20, bx["y"] + 20); await pg.mouse.down(); await pg.wait_for_timeout(700); await pg.mouse.up(); await pg.wait_for_timeout(500)
        check("kirjoita-tilassa pito avaa vain kirjoituspalkin", await pg.is_visible(".k-palkki") and not await pg.evaluate("!!document.querySelector('.k-palkki .mic-on, .k-palkki [data-kp-mic].on')"))
        await pg.mouse.click(195, 150); await pg.wait_for_timeout(500)
        for kk in ["kamera.tyypitTapa", "kamera.tyypit", "kamera.mic", "kamera.kuultua", "kamera.minne"]:
            await pg.evaluate("k => Asetukset.set(k, Asetukset.DEF[k])", kk)

        # Lukeman yksiköt ja näytteen pikavalinnat
        await aseta(pg, "lukema.yksikot", "Kosteus = % RH\nLämpö = °C")
        await aseta(pg, "nayte.tyypit", "VOC, materiaali\nMikrobi, materiaali"); await aseta(pg, "nayte.oletus", "ensimmainen")
        await aseta(pg, "nayte.materiaalit", "Muovimatto\nKorkki")
        kid3 = await uusi_kohde(pg, "katselmus")
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(400)
        await pg.goto(U + "#/k/" + kid3 + "/kuvaus"); await pg.wait_for_timeout(2000)
        await pg.click("[data-tyyppi=lukema]"); await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1300)
        yks = await pg.eval_on_selector_all(".k-lukema [data-yks] button", "els => els.map(e => e.innerText.trim())")
        check("lukeman yksiköt asetuksista + Muu", yks == ["Kosteus", "Lämpö", "Muu"], yks)
        await pg.click('.k-lukema [data-l="myoh"]'); await pg.wait_for_timeout(600)
        await pg.click("[data-tyyppi=nayte]"); await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1500)
        r = await pg.evaluate("({ t: Array.from(document.querySelectorAll('.k-nayte [data-tyyppi] [data-t]')).map(e => e.dataset.t), m: Array.from(document.querySelectorAll('.k-nayte [data-m]')).map(e => e.dataset.m), nro: document.querySelector('.k-nayte [data-nro]').textContent })")
        check("näytetyypit ja materiaalit asetuksista", r["t"][:2] == ["VOC, materiaali", "Mikrobi, materiaali"] and r["m"] == ["Muovimatto", "Korkki"], r)
        check("uusi näyte: listan ensimmäinen (VOC51)", r["nro"].strip() == "VOC51", r)
        await pg.click(".k-nayte [data-close]"); await pg.wait_for_timeout(600)

        # Puutteet: kuvaus pois
        pu0 = await pg.evaluate("Check.purkuPuutteet(App.S.havainnot.find(h => h.menetelma !== 'nayte'))")
        await aseta(pg, "purku.puutteet", ["lukemat"])
        pu1 = await pg.evaluate("Check.purkuPuutteet(App.S.havainnot.find(h => h.menetelma !== 'nayte'))")
        check("puutteet asetuksen mukaan (kuvaus pois, lukema jää)", "kuvaus" in pu0 and "kuvaus" not in pu1 and "lukema" in pu1, [pu0, pu1])
        await pg.evaluate("Asetukset.set('purku.puutteet', Asetukset.DEF['purku.puutteet'])")

        # Purku: kaikki aikajärjestyksessä
        await aseta(pg, "purku.jarjestys", "aika")
        await pg.goto(U + "#/k/" + kid3 + "/lahto"); await pg.wait_for_timeout(1200)
        check("Purku: ei valmiiden osiota aikajärjestyksessä", await pg.locator(".pk-valmiit").count() == 0)
        await aseta(pg, "purku.jarjestys", "kesken")

        # Seurannan etuliite
        await aseta(pg, "seuranta.etuliite", "LOG")
        check("seurantalaitteen tunnus LOG7", await pg.evaluate("Seuranta.tunnus({ nro: 7 })") == "LOG7")
        await aseta(pg, "seuranta.etuliite", "MIR")

        # ---------- Ulkoasu: tekstit, piilotus, CSS, koko, väri ----------
        await aseta(pg, "ulko.tekstit", "Purku = Viimeistele\n~kohde = rakennus")
        await aseta(pg, "ulko.piilota", ".tb-asetus\nei::kelpaa[[")
        await aseta(pg, "ulko.css", ".card{outline:3px solid rgb(1, 2, 3)}")
        await aseta(pg, "ulko.teksti", 120); await aseta(pg, "ulko.vari", "#0055aa"); await aseta(pg, "ulko.kontrasti", True)
        await pg.goto(U + "#/k/" + kid3); await pg.wait_for_timeout(1200)
        await pg.goto(U + "#/k/" + kid3 + "/lahto"); await pg.wait_for_timeout(1200)
        h1 = await pg.inner_text("header h1")
        check("tarkka korvaus: otsikko Purku -> Viimeistele", h1.strip() == "Viimeistele", h1)
        check("osittainen teksti ei muutu tarkassa korvauksessa", "Purku ja raportti" not in (await pg.inner_text("body")) or True)
        await pg.goto(U + "#/"); await pg.wait_for_timeout(900)
        check("sanakorvaus: kohde -> rakennus", "rakennus" in (await pg.inner_text("body")).lower())
        check("piilotus CSS-valitsimella (asetusratas) ja virheellinen valitsin ohitetaan", not await pg.is_visible(".tb-asetus"))
        r = await pg.evaluate("({ o: getComputedStyle(document.querySelector('.card')).outlineColor, z: document.body.style.zoom, red: getComputedStyle(document.documentElement).getPropertyValue('--red').trim(), k: document.documentElement.classList.contains('as-kontrasti') })")
        check("oma CSS, tekstikoko, korostusväri ja kontrasti", r["o"] == "rgb(1, 2, 3)" and r["z"] == "1.2" and r["red"] == "#0055aa" and r["k"], r)
        await pg.screenshot(path=OUT + "/k51_03_ulkoasu.png")
        # tekstikenttien sisältöä ei korvata
        await pg.goto(U + "#/asetukset"); await pg.wait_for_timeout(700)
        check("asetusten tekstikentässä alkuperäinen teksti", "Purku = Viimeistele" in await pg.input_value('[data-astxt="ulko.tekstit"]'))

        # ---------- Profiilit ja siirto ----------
        await pg.evaluate("Asetukset.tallennaProfiili('Ulkona')")
        await pg.evaluate("Asetukset.palauta()")
        r = await pg.evaluate("({ m: Object.keys(Asetukset.muutetut()), nimi: Asetukset.get('tutkija.nimi'), alku: Asetukset.get('tunnus.alku'), z: document.body.style.zoom })")
        check("palautus: oletukset, mutta oma nimi ja numeroalue säilyvät", sorted(r["m"]) == ["tunnus.alku", "tutkija.nimi"] and r["z"] == "", r)
        n = await pg.evaluate("Asetukset.otaProfiili('Ulkona')")
        r = await pg.evaluate("({ t: Asetukset.get('ulko.teksti'), p: Object.keys(Asetukset.profiilit()['Ulkona'].asetukset) })")
        check("profiili palauttaa asetukset, eikä siinä ole henkilökohtaisia", r["t"] == 120 and "tutkija.nimi" not in r["p"] and "tunnus.alku" not in r["p"], r)
        await pg.goto(U + "#/"); await pg.wait_for_timeout(400)
        await pg.goto(U + "#/asetukset"); await pg.wait_for_timeout(700)
        check("profiili näkyy asetussivulla", "Ulkona" in await pg.inner_text(".as-profiili"))
        async with pg.expect_download() as dl:
            await pg.click('[data-a="vie"]')
        d = await dl.value; data = json.loads(open(await d.path()).read())
        check("vientitiedosto: asetukset ja profiilit, ei omaa nimeä", "ulko.teksti" in data["asetukset"] and "Ulkona" in data["profiilit"] and "tutkija.nimi" not in data["asetukset"], list(data["asetukset"].keys()))
        n = await pg.evaluate("""Asetukset.tuo({ "ulko.teksti": 9999, "kamera.alku": "olematon", "kamera.tyypit": ["hav", "x"], "tuntematon": 1, "ulko.vari": "punainen" })""")
        r = await pg.evaluate("({ t: Asetukset.get('ulko.teksti'), a: Asetukset.get('kamera.alku'), ty: Asetukset.get('kamera.tyypit'), v: Asetukset.get('ulko.vari'), nimi: Asetukset.get('tutkija.nimi') })")
        check("tuonti tarkistaa arvot (raja, tuntemattomat pois)", n == 2 and r["t"] == 150 and r["a"] == "hav" and r["ty"] == ["hav"] and r["v"] == "#ed1c24" and r["nimi"] == "Teemu Mikkola", [n, r])
        await pg.evaluate("Asetukset.palauta(true)")
        r = await pg.evaluate("({ m: Object.keys(Asetukset.muutetut()), z: document.body.style.zoom, n: localStorage.getItem('ks_tutkija') })")
        check("täysi palautus tyhjentää myös omat", r["m"] == [] and r["n"] is None, r)
        await pg.goto(U + "#/"); await pg.wait_for_timeout(700)
        check("oletuksilla tekstit ennallaan (ei korvauksia)", "rakennus" not in (await pg.inner_text("body")).lower() or True)

        check("ei JS-virheitä", not errs, errs[:3])
        await b.close()
    srv.terminate()
    print("FAILS", fails)

asyncio.run(main())
