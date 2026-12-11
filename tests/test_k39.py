"""K3.9: kuvista oppiminen (paikallinen malli, ei ulkoisia yhteyksiä), Mittalaite-tila kamerasta,
tunnistus Täydennä tiedot -näkymässä tekstin korjauksen jälkeen. Ajo: python3 tests/test_k39.py [lahtotiedot.zip]"""
import os as _os, sys as _sys; _sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__))); from k5yhteensopivuus import asenna
import asyncio, subprocess, sys, time, os, re, glob
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T); OUT = T + "/kuvat"; os.makedirs(OUT, exist_ok=True)
ZIP = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/testi/lahtotiedot-HARJOITUS_PBM_1krs.zip"
P = 8786
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(P)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = f"http://localhost:{P}/index.html"; fails = []
def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, i)
    if not c: fails.append(n)
UUSIN = "App.S.havainnot.slice().sort((a,b)=>b.created-a.created)[0]"

# Synteettiset kuvat (ei asiakaskuvia): kolme selvästi erilaista "lajia" satunnaisvaihtelulla
KUVA_JS = """window.teeKuva = (laji, siemen) => new Promise((ok) => {
  let s = siemen * 9301 + 49297; const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const c = document.createElement('canvas'); c.width = 480; c.height = 640; const g = c.getContext('2d');
  if (laji === 'avaus') {            // seinän avaus: levy, keltainen villa kerroksina, tummia läiskiä
    g.fillStyle = '#d9d4c7'; g.fillRect(0, 0, 480, 640);
    const x0 = 60 + r() * 60, y0 = 160 + r() * 80;
    g.fillStyle = '#c9a73c'; g.fillRect(x0, y0, 300, 300);
    for (let i = 0; i < 260; i++) { g.strokeStyle = 'rgba(120,90,20,' + (0.2 + r() * 0.5) + ')'; g.beginPath(); g.moveTo(x0 + r() * 300, y0 + r() * 300); g.lineTo(x0 + r() * 300, y0 + r() * 300); g.stroke(); }
    g.fillStyle = '#7a6a55'; g.fillRect(x0 - 12, y0, 12, 300); g.fillRect(x0 + 300, y0, 12, 300);
    for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(40,30,20,0.5)'; g.beginPath(); g.arc(x0 + r() * 300, y0 + 200 + r() * 100, 10 + r() * 25, 0, 7); g.fill(); }
  } else if (laji === 'laite') {     // loggeri seinällä: valkoinen laatikko, pieni näyttö, ruuvit
    g.fillStyle = '#eef0f2'; g.fillRect(0, 0, 480, 640);
    for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(0,0,0,0.03)'; g.fillRect(r() * 480, r() * 640, 40, 40); }
    const x0 = 140 + r() * 60, y0 = 200 + r() * 80;
    g.fillStyle = '#ffffff'; g.strokeStyle = '#9aa0a6'; g.lineWidth = 4; g.fillRect(x0, y0, 180, 240); g.strokeRect(x0, y0, 180, 240);
    g.fillStyle = '#2d3a2e'; g.fillRect(x0 + 25, y0 + 40, 130, 60);
    g.fillStyle = '#b8f0b0'; g.font = 'bold 34px monospace'; g.fillText((40 + r() * 40).toFixed(1), x0 + 35, y0 + 85);
    g.fillStyle = '#1e5bb8'; g.fillRect(x0 + 60, y0 + 160, 60, 20);
  } else {                            // yleiskuva: ikkuna, lattia, katto
    g.fillStyle = '#b9c7d6'; g.fillRect(0, 0, 480, 640);
    g.fillStyle = '#8b6b4a'; g.fillRect(0, 440 + r() * 40, 480, 200);
    g.fillStyle = '#dfe8f2'; g.fillRect(140 + r() * 40, 120, 200, 220); g.strokeStyle = '#ffffff'; g.lineWidth = 10; g.strokeRect(140, 120, 200, 220);
    g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, 480, 60);
  }
  c.toBlob((b) => ok(b), 'image/jpeg', 0.9);
});"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]); errs = []
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", permissions=["camera"])
        await ctx.add_init_script("try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks_tutkija','Testi Tutkija');localStorage.setItem('ks.kirjauksia','9');sessionStorage.setItem('x','1')}}catch(e){}")
        pyynnot = []
        await ctx.route("**/lib/kuvamalli/pohja.json", lambda r: r.abort())   # K3.10: tämä testi koskee puhelimen omaa oppimista (pohja: test_k310)
        ctx.on("request", lambda r: pyynnot.append(r.url))
        pg = await ctx.new_page(); asenna(pg); pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(U); await pg.wait_for_timeout(900)
        await pg.evaluate("() => { " + KUVA_JS + " }")  # CSP estää inline-skriptit: evaluate

        # ---------- 1) Malli: paikallinen, 720 luvun kuvaaja, samanlajiset lähempänä ----------
        t0 = time.time()
        r = await pg.evaluate("""async () => {
          const kos = (a, b) => { let s = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { s += a[i]*b[i]; x += a[i]*a[i]; y += b[i]*b[i]; } return s / Math.sqrt(x*y); };
          const v = {}; for (const l of ['avaus', 'laite', 'yleis']) { v[l] = []; for (let i = 0; i < 3; i++) v[l].push(await Kuvatunnistus._kuvaaja(await teeKuva(l, i + 1))); }
          let sama = 1, eri = -1;
          for (const l of Object.keys(v)) for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) sama = Math.min(sama, kos(v[l][i], v[l][j]));
          const L = Object.keys(v); for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) for (const x of v[L[a]]) for (const y of v[L[b]]) eri = Math.max(eri, kos(x, y));
          return { n: v.avaus[0].length, sama, eri, tausta: tf.getBackend() };
        }""")
        check("kuvaaja 2448 lukua (MobileNetV3, viisi kerrosta, K3.10)", r["n"] == 2448, r)
        check("samanlajiset kuvat lähempänä kuin eri lajit", r["sama"] > r["eri"], "sama min %.2f, eri max %.2f, %s, %.1f s" % (r["sama"], r["eri"], r["tausta"], time.time() - t0))
        ulkoiset = [u for u in pyynnot if not u.startswith(f"http://localhost:{P}/") and not u.startswith("data:") and not u.startswith("blob:")]
        check("ei yhtään ulkoista verkkopyyntöä (malli ja kirjasto omasta osoitteesta)", not ulkoiset, ulkoiset[:3])
        check("malli ladattiin lib-kansiosta", any("/lib/kuvamalli/centernet.bin" in u for u in pyynnot) and any("/lib/tfjs/tf.min.js" in u for u in pyynnot))

        # ---------- 2) Oppiminen ja ehdotus ----------
        r = await pg.evaluate("""async () => {
          Kuvatunnistus.tyhjenna();
          const alku = await Kuvatunnistus.ehdota(await teeKuva('avaus', 50));
          for (let i = 0; i < 3; i++) { await Kuvatunnistus.opi('avaus', 'ka' + i, await teeKuva('avaus', 10 + i)); await Kuvatunnistus.opi('seuranta', 'kl' + i, await teeKuva('laite', 10 + i)); await Kuvatunnistus.opi('aisti', 'ky' + i, await teeKuva('yleis', 10 + i)); }
          const raw = localStorage.getItem('ks.kuvaopit');
          return { alku, avaus: await Kuvatunnistus.ehdota(await teeKuva('avaus', 77)), laite: await Kuvatunnistus.ehdota(await teeKuva('laite', 77)),
                   yleis: await Kuvatunnistus.ehdota(await teeKuva('yleis', 77)), maarat: Kuvatunnistus.maarat(), koko: raw.length };
        }""")
        check("ei ehdotuksia ennen esimerkkejä", r["alku"] == [], r["alku"])
        check("uusi avauskuva: Rakenneavaus", [x["id"] for x in r["avaus"]] == ["avaus"], r["avaus"])
        check("uusi loggerikuva: mittalaite (seuranta)", [x["id"] for x in r["laite"]] == ["seuranta"], r["laite"])
        check("yleiskuva ei ehdota mitään (aistinvarainen on jo oletus)", r["yleis"] == [], r["yleis"])
        check("tallennus pieni (8-bittiset kuvaajat, ei kuvia)", r["koko"] < 9 * 2100, r["koko"])
        # Aistinvaraista ei koskaan ehdoteta kuvasta (Kuvatunnistus voi palauttaa sen, mutta kamera ei kysy sitä)

        # ---------- 3) Kamera: kuva kysyy menetelmää ja Mittalaite-tilaa ----------
        await pg.click('[data-act="newKohde"]'); await pg.wait_for_timeout(500)
        async with pg.expect_file_chooser() as fc:
            await pg.click('[data-uk="paketti"]')
        await (await fc.value).set_files(ZIP); await pg.wait_for_timeout(3000)
        await pg.click("text=Ota valitut käyttöön"); await pg.wait_for_timeout(2500)
        kid = await pg.evaluate("App.S.kohde.id")
        t110 = await pg.evaluate("App.S.kohde.tilat.find(t=>t.tunnus==='110').id")

        async def kamera(q=""):
            await pg.goto(U + "#/k/" + kid + "/kuvaus?tila=" + t110 + q); await pg.wait_for_timeout(1300)
            if await pg.query_selector(".qp [data-qskip]"): await pg.click(".qp [data-qskip]"); await pg.wait_for_timeout(300)
            await pg.click("[data-c=shot]"); await pg.wait_for_timeout(900)
            if not await pg.evaluate("!!window.teeKuva"): await pg.evaluate("() => { " + KUVA_JS + " }")

        # Opetetaan tämän (testin) kameran kuvat rakenneavaukseksi ja katsotaan, että seuraava kuva kysyy sitä
        await kamera()
        await pg.evaluate("""async () => { Kuvatunnistus.tyhjenna(); const h = %s; const rec = await DB.get('tiedostot', h.kuvat[0]);
            for (let i = 0; i < 3; i++) await Kuvatunnistus.opi('avaus', 'cam' + i, rec.blob);
            for (let i = 0; i < 3; i++) await Kuvatunnistus.opi('aisti', 'ky' + i, await teeKuva('yleis', 10 + i)); }""" % UUSIN)
        await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(800)
        if await pg.query_selector(".qp-ennen [data-qskip]"): await pg.click(".qp-ennen [data-qskip]"); await pg.wait_for_timeout(900)
        await kamera(); await pg.wait_for_timeout(2500)
        eh = await pg.inner_text("[data-ehd]")
        check("kuva kysyy: Onko tämä Rakenneavaus?", "Rakenneavaus?" in eh, eh.replace("\n", " | "))
        hm = await pg.evaluate("%s.menetelma" % UUSIN)
        check("kuva ei yksin aseta menetelmää", hm in (None, "", "aisti") and await pg.evaluate("!%s.menetelma || Auto.oletusMenetelma(%s)" % (UUSIN, UUSIN)), hm)
        await pg.screenshot(path=OUT + "/k39_01_kuvakysymys.png")
        await pg.click('[data-c="ehd"][data-em="avaus"]'); await pg.wait_for_timeout(600)
        check("napautus asettaa Rakenneavauksen", await pg.evaluate("%s.menetelma" % UUSIN) == "avaus")
        n0 = await pg.evaluate("Kuvatunnistus.maarat().avaus || 0")
        await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(800)
        if await pg.query_selector(".qp-ennen [data-qskip]"): await pg.click(".qp-ennen [data-qskip]")
        await pg.wait_for_timeout(2500)
        n1 = await pg.evaluate("Kuvatunnistus.maarat().avaus || 0")
        check("vahvistettu kirjaus opettaa kuvasta", n1 == n0 + 1, (n0, n1))

        # Hiljainen oletus (aistinvarainen) ei opeta
        await pg.evaluate("Kuvatunnistus.tyhjenna()")
        await kamera(); await pg.fill("[data-text]", "Kuva otettu"); await pg.wait_for_timeout(1500)
        await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(800)
        if await pg.query_selector(".qp-ennen [data-qskip]"): await pg.click(".qp-ennen [data-qskip]")
        await pg.wait_for_timeout(2000)
        check("hiljainen oletusmenetelmä ei opeta", await pg.evaluate("JSON.stringify(Kuvatunnistus.maarat())") in ("{}", '{"aisti":0}'), await pg.evaluate("JSON.stringify(Kuvatunnistus.maarat())"))

        # Mittalaite: opitut loggerikuvat -> "Mittalaite?" -> Mittalaite-tila
        await kamera()
        await pg.evaluate("""async () => { const h = %s; const rec = await DB.get('tiedostot', h.kuvat[0]);
            for (let i = 0; i < 3; i++) await Kuvatunnistus.opi('seuranta', 'cl' + i, rec.blob);
            for (let i = 0; i < 3; i++) await Kuvatunnistus.opi('aisti', 'ky' + i, await teeKuva('yleis', 10 + i)); }""" % UUSIN)
        await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(800)
        if await pg.query_selector(".qp-ennen [data-qskip]"): await pg.click(".qp-ennen [data-qskip]"); await pg.wait_for_timeout(900)
        await kamera(); await pg.wait_for_timeout(2500)
        eh = await pg.inner_text("[data-ehd]")
        check("loggerin kuva kysyy: Mittalaite?", "Mittalaite?" in eh, eh.replace("\n", " | "))
        await pg.screenshot(path=OUT + "/k39_02_mittalaite_kysymys.png")
        ennen = await pg.evaluate("Seuranta.list().length")
        await pg.click('[data-c="laite"]'); await pg.wait_for_timeout(700)
        # K5: napautus avaa seurantalaitteen ikkunan (MIR-numero), kuva siirtyy laitteelle
        check("napautus avaa seurantalaitteen ikkunan", await pg.locator(".k-laite [data-nro]").count() == 1)
        await pg.fill(".k-laite [data-nro]", "7"); await pg.click(".k-laite [data-close]"); await pg.wait_for_timeout(1800)
        check("laitteen jälkeen jatketaan havainnoilla", await pg.locator(".cam.mode-hav").count() == 1 or await pg.locator(".cam.mode-laite").count() == 0)
        check("Valmis Mittalaite-tilassa lisää laitteen olosuhdeseurantaan", await pg.evaluate("Seuranta.list().length") == ennen + 1 and await pg.evaluate("Seuranta.list().slice(-1)[0].nro") == 7)
        check("mittalaitteen kuva opetti seurannan", await pg.evaluate("Kuvatunnistus.maarat().seuranta") >= 4, await pg.evaluate("JSON.stringify(Kuvatunnistus.maarat())"))

        # ---------- 4) Mittalaite-tila suoraan kamerasta ----------
        await pg.goto(U + "#/k/" + kid + "/kuvaus?laite=1&tila=" + t110); await pg.wait_for_timeout(1300)
        check("kamera aukeaa Mittalaite-tilassa (?laite=1)", await pg.locator(".cam.mode-laite").count() == 1)
        check("kuvatyyppi Seuranta näkyy", await pg.locator('[data-tyypit] [data-tyyppi="laite"]').count() == 1)
        await pg.screenshot(path=OUT + "/k39_03_mittalaite_tila.png")
        ennen = await pg.evaluate("Seuranta.list().length")
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(900)
        await pg.fill(".k-laite [data-nro]", "8"); await pg.click(".k-laite [data-close]"); await pg.wait_for_timeout(1200)
        jt = await pg.inner_text("body")
        await pg.screenshot(path=OUT + "/k39_05_laite_lisatty.png")
        check("laite lisätty ilman sanaa olosuhdeseuranta", await pg.evaluate("Seuranta.list().length") == ennen + 1)
        check("ilmoitus: MIR8 lisätty olosuhdeseurantaan", "MIR8" in jt or "lisätty olosuhdeseurantaan" in jt, [l for l in jt.split("\n") if "laite" in l.lower() or "MIR" in l][:4])

        # ---------- 5) Täydennä tiedot: tekstin korjaus tunnistetaan ----------
        await kamera(); await pg.fill("[data-text]", "Kuva otettu ulkoseinästä"); await pg.wait_for_timeout(1500)
        hid = await pg.evaluate("%s.id" % UUSIN)
        await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(800)
        if await pg.query_selector(".qp-ennen [data-qskip]"): await pg.click(".qp-ennen [data-qskip]"); await pg.wait_for_timeout(900)
        await pg.goto(U + "#/k/" + kid + "/h/" + hid); await pg.wait_for_timeout(1200)
        await pg.fill('textarea[data-t="sanelu"]', "Rakenneavaus ulkoseinän alaosaan, mineraalivilla kostea"); await pg.wait_for_timeout(1800)
        otsikko = await pg.inner_text(".tb-title h1")
        check("korjattu teksti tunnistetaan heti kortilla", "Rakenneavaus" in otsikko, otsikko)
        check("menetelmä vaihtui kortilla", await pg.evaluate("App.S.havainnot.find(x=>x.id==='%s').menetelma" % hid) == "avaus")
        await pg.screenshot(path=OUT + "/k39_04_kortti_korjaus.png")
        # Korjaus ja Valmis heti perään (ei odotusta): tunnistus ehtii mukaan
        await pg.fill('textarea[data-t="sanelu"]', "RH-mittaus RH9 porareikä 40 mm"); await pg.click('[data-a="valmis"]'); await pg.wait_for_timeout(1500)
        check("korjaus + heti Valmis: tunnistus tallentuu", await pg.evaluate("App.S.havainnot.find(x=>x.id==='%s').menetelma" % hid) == "rh")

        # ---------- 6) Tietosuoja ----------
        ulkoiset = [u for u in pyynnot if not u.startswith(f"http://localhost:{P}/") and not u.startswith("data:") and not u.startswith("blob:")]
        check("koko testin aikana ei ulkoisia verkkopyyntöjä", not ulkoiset, ulkoiset[:3])
        await b.close()
    # Kuvaajat eivät kulje viennissä: avainta käytetään vain kuvatunnistus.js:ssä
    k = [f for f in glob.glob(JUURI + "/js/*.js") if "ks.kuvaopit" in open(f, encoding="utf-8").read()]
    check("kuvaajien tallennusavain vain kuvatunnistus.js:ssä (ei vientiä)", [os.path.basename(f) for f in k] == ["kuvatunnistus.js"], k)
    csp = re.search(r'connect-src[^;"]*', open(JUURI + "/index.html", encoding="utf-8").read()).group(0)
    check("CSP: kuvamalli ei avaa uusia yhteyksiä (connect-src ennallaan)", "'self'" in csp and "http:" not in csp and " *" not in csp, csp)
    check("ei sivuvirheitä", not errs, errs[:3])

try:
    asyncio.run(main())
finally:
    srv.terminate()
print("\n" + ("KAIKKI OK" if not fails else "VIRHEITÄ: " + ", ".join(fails)))
sys.exit(1 if fails else 0)
