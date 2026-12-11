"""K5.0: uusi kamera (kuvatyypit, minne kuva menee, Lukema, Näyte, Seurantalaite, Piirustus, Kirjoita/sanele, Kuultua,
kirjauksen ikkuna, zoomin veto), Purku (kortit, jako, Kumoa, yhdistä takaisin, kuvat riittävät, valmis) ja K4.3-korjaukset
(sama tila, saman nimen numerointi, käsin lisätyn tilan säde, tilojen yhdistäminen, pohjakuvan kääntö, VSS-rivin kuvat).
Ajo: python3 tests/test_k50.py"""
import asyncio, subprocess, sys, time, os, json, zipfile
from playwright.async_api import async_playwright
from PIL import Image, ImageDraw

T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T)
P = 8850
srv = subprocess.Popen([sys.executable, os.path.join(JUURI, "tools", "testipalvelin.py"), str(P)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = f"http://localhost:{P}/index.html"; fails = []; OUT = os.path.join(T, "kuvat"); os.makedirs(OUT, exist_ok=True)
POHJA = "/tmp/k50_pohja.png"
im = Image.new("RGB", (1000, 700), "white"); d = ImageDraw.Draw(im)
d.rectangle((50, 50, 950, 650), outline="black", width=6); d.line((500, 50, 500, 650), fill="black", width=6); d.text((80, 80), "YLHAALLA", fill="black")
im.save(POHJA)


def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, "" if c else i)
    if not c: fails.append(n)


async def uusi_kohde(pg, raportti, menetelma=None):
    return await pg.evaluate("""async ([r, m]) => { const k = App.Model.newKohde({ nimi: 'K5 ' + r }); k.raportti = r; if (m) k.oletusMenetelma = m;
      await DB.put('kohteet', k); return k.id; }""", [raportti, menetelma])


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]); errs = []
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", permissions=["camera"], accept_downloads=True)
        await ctx.add_init_script("try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');sessionStorage.setItem('x','1')}}catch(e){}")
        pg = await ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(U); await pg.wait_for_timeout(600); await pg.click("[data-login]"); await pg.wait_for_timeout(600)

        # ---------- Kamera: katselmus ----------
        kid = await uusi_kohde(pg, "katselmus")
        await pg.goto(U + "#/k/" + kid + "/kuvaus"); await pg.wait_for_timeout(2200)
        tyypit = await pg.eval_on_selector_all("[data-tyypit] [data-tyyppi]", "els => els.map(e => e.dataset.tyyppi)")
        check("katselmus: Yleiskuva, Havainto, Lukema, Näyte", tyypit == ["yk", "hav", "lukema", "nayte"], tyypit)
        check("Muu-painike näkyy", await pg.is_visible("[data-c=muut]"))
        check("minne: uuteen kirjaukseen", "uuteen kirjaukseen" in await pg.inner_text("[data-minne]"))
        check("vanhoja elementtejä ei näy (tekstikenttä, Täydennä tiedot)", not await pg.is_visible("[data-text]") and not await pg.is_visible(".card-link"))
        await pg.screenshot(path=OUT + "/k50_01_kamera.png")
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1000)
        check("minne: kirjaukseen H01", "kirjaukseen H01" in await pg.inner_text("[data-minne]"), await pg.inner_text("[data-minne]"))
        check("pilleri: Kirjaus H01 · 1 kuva · Täydennä", "H01" in await pg.inner_text("[data-pill]") and "Täydennä" in await pg.inner_text("[data-pill]"))

        # Lukema
        await pg.click("[data-tyyppi=lukema]"); await pg.wait_for_timeout(300)
        check("tyypin selitys näkyy", "mittarin näyttö" in await pg.inner_text("[data-mhint]"))
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1300)
        check("lukemaikkuna aukeaa", await pg.is_visible(".k-lukema"))
        for key in ["8", "8", ",", "8"]: await pg.click(f'.k-lukema [data-p="{key}"]')
        await pg.screenshot(path=OUT + "/k50_02_lukema.png")
        await pg.click('.k-lukema [data-l="ok"]'); await pg.wait_for_timeout(700)
        r = await pg.evaluate("(() => { const h = App.S.havainnot[0]; return { l: h.lukemat, mode: document.querySelector('[data-tyyppi][aria-selected=true]').dataset.tyyppi }; })()")
        check("lukema tallentui (88.8 % RH)", r["l"] and r["l"][0]["arvo"] == "88.8" and r["l"][0]["yks"] == "% RH", r)
        check("lukeman jälkeen takaisin Havaintoon", r["mode"] == "hav", r)

        # Lukema myöhemmin → puute
        await pg.click("[data-tyyppi=lukema]"); await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1200)
        await pg.click('.k-lukema [data-l="myoh"]'); await pg.wait_for_timeout(600)
        pu = await pg.evaluate("Check.purkuPuutteet(App.S.havainnot[0])")
        check("tyhjä lukema ja kuvaus ovat puutteita", "lukema" in pu and "kuvaus" in pu, pu)

        # Näyte
        await pg.click("[data-tyyppi=nayte]"); await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1500)
        check("näyteikkuna: MIK1", (await pg.inner_text(".k-nayte [data-nro]")).strip() == "MIK1")
        await pg.click('.k-nayte [data-m="Mineraalivilla"]'); await pg.wait_for_timeout(200)
        await pg.click(".k-nayte [data-close]"); await pg.wait_for_timeout(700)
        r = await pg.evaluate("(() => { const c = App.S.havainnot.find(h => h.menetelma === 'nayte'); return c && { emo: c.emo === App.S.havainnot[0].id, t: c.kentat.tunnus, m: c.kentat.materiaali }; })()")
        check("näyte kirjauksen alikirjaukseksi (emo, MIK1, mineraalivilla)", r and r["emo"] and r["t"] == "MIK1" and r["m"] == "Mineraalivilla", r)

        # Kirjoita / sanele: napautus avaa palkin, napautus kuvaan sulkee ja tallentaa
        await pg.click("[data-mic]"); await pg.wait_for_timeout(500)
        check("kirjoituspalkki aukeaa", await pg.is_visible(".k-palkki"))
        await pg.fill(".k-palkki [data-pta]", "Väliseinän alajuoksu tummunut.")
        await pg.screenshot(path=OUT + "/k50_03_palkki.png")
        await pg.mouse.click(200, 120); await pg.wait_for_timeout(900)
        check("napautus kuvaan sulkee palkin", not await pg.is_visible(".k-palkki"))
        check("kuvaus tallentui", await pg.evaluate("App.S.havainnot[0].sanelu") == "Väliseinän alajuoksu tummunut.")

        # Kuultua
        await pg.click("[data-c=kuultua]"); await pg.wait_for_timeout(400)
        check("Kuultua: TILAAJA KERTOI -merkki", "TILAAJA KERTOI" in await pg.inner_text(".k-palkki"))
        await pg.fill(".k-palkki [data-pta]", "Seinät avattiin tiistaina."); await pg.click(".k-palkki [data-pok]"); await pg.wait_for_timeout(700)
        mp = await pg.evaluate("App.S.kohde.muistiinpanot")
        check("Kuultua tallentui muistiinpanoksi (lahde tilaaja)", mp and mp[0]["lahde"] == "tilaaja" and "tiistaina" in mp[0]["teksti"], mp)

        # Kirjauksen ikkuna
        await pg.click("[data-c=kirjaus]"); await pg.wait_for_timeout(800)
        txt = await pg.inner_text(".k-kirjaus")
        check("kirjauksen ikkuna: menetelmäehdotus RH-mittaus lukemasta", "RH-mittaus" in txt or "Rakenteen RH" in txt, txt[:300])
        check("kirjauksen ikkuna: puuttuva lukema näkyy", "Puuttuu" in txt)
        await pg.screenshot(path=OUT + "/k50_04_kirjaus.png")
        await pg.click('.k-kirjaus [data-eil="1"]'); await pg.wait_for_timeout(300)
        await pg.mouse.click(200, 100); await pg.wait_for_timeout(500)

        # Zoomin veto
        bx = await pg.locator("[data-c=zoom]").bounding_box()
        z0 = await pg.evaluate("Camera.zoomNyt()")
        await pg.mouse.move(bx["x"] + 24, bx["y"] + 24); await pg.mouse.down(); await pg.mouse.move(bx["x"] - 60, bx["y"] + 24, steps=8)
        veto = await pg.evaluate("document.querySelector('[data-zoomw]').classList.contains('veto')")
        await pg.mouse.up(); await pg.wait_for_timeout(400)
        z1 = await pg.evaluate("Camera.zoomNyt()")
        check("zoomin veto: viivain näkyy ja zoom kasvaa", veto and z1 > z0 + 0.5, [veto, z0, z1])

        # Uusi kirjaus
        await pg.click("[data-c=uusi]"); await pg.wait_for_timeout(1500)
        check("Uusi kirjaus: uusi tyhjä kirjaus", "Uusi kirjaus" in await pg.inner_text("[data-pill]"), await pg.inner_text("[data-pill]"))

        # Seurantalaite (Muu)
        await pg.click("[data-c=muut]"); await pg.wait_for_timeout(400)
        check("Muu: seurantalaite ja piirustus", "Seurantalaite" in await pg.inner_text(".k-muut") and "Piirustus" in await pg.inner_text(".k-muut"))
        await pg.click('.k-muut [data-mt="laite"]'); await pg.wait_for_timeout(500)
        check("minne: olosuhdeseurantaan", "olosuhdeseurantaan" in await pg.inner_text("[data-minne]"))
        n0 = await pg.evaluate("App.S.havainnot.length")
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1300)
        await pg.fill(".k-laite [data-nro]", "12"); await pg.click('.k-laite [data-s="paine"]'); await pg.click('.k-laite [data-r="ulko"]')
        await pg.click(".k-laite [data-close]"); await pg.wait_for_timeout(1000)
        r = await pg.evaluate("({ s: App.S.kohde.seuranta, n: App.S.havainnot.length, t: App.S.kohde.kuvatyypit })")
        check("seurantalaite: MIR12, paine-ero ulkoilmaan, ei kirjausta", r["s"] and r["s"][0]["nro"] == 12 and r["s"][0]["suure"] == "paine" and r["s"][0]["verrattuna"] == "ulko" and r["n"] == n0, r)
        check("valittu tyyppi jää näkyviin kohteelle", "laite" in (r["t"] or []), r["t"])

        # Piirustus
        await pg.click("[data-c=muut]"); await pg.wait_for_timeout(400); await pg.click('.k-muut [data-mt="piirustus"]'); await pg.wait_for_timeout(400)
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1400)
        lt = await pg.evaluate("(App.S.kohde.lahtotiedot || []).map(x => x.tapa)")
        check("piirustus lähtötietoihin", lt == ["kuva"], lt)
        await pg.click("[data-tyyppi=hav]"); await pg.wait_for_timeout(300)

        # Takaisin kohteeseen ja Purku
        await pg.click("[data-c=close]"); await pg.wait_for_timeout(1000)
        await pg.goto(U + "#/k/" + kid + "/lahto"); await pg.wait_for_timeout(1500)
        txt = await pg.inner_text("main")
        check("Purku: otsikot", "Tilaaja kertoi" in txt and "Olosuhdeseuranta" in txt and "Kirjaukset" in txt, txt[:300])
        await pg.screenshot(path=OUT + "/k50_05_purku.png", full_page=True)
        h1 = await pg.evaluate("App.S.havainnot[0].id")
        n0 = await pg.evaluate("App.S.havainnot.length")
        await pg.click(f'[data-pk="menu"][data-id="{h1}"]'); await pg.wait_for_timeout(300)
        await pg.click('.pk-valikko [data-v="jaa"]'); await pg.wait_for_timeout(500)
        check("jakotila: ohje näkyy", await pg.is_visible(".pk-jako"))
        await pg.click(f'.pk-kortti[data-hid="{h1}"] [data-pk="kuva"][data-i="1"]'); await pg.wait_for_timeout(900)
        r = await pg.evaluate("(id) => { const h = App.Model.havainto(id); return { n: App.S.havainnot.length, k: h.kuvat.length, pari: !!h.jaettu }; }", h1)
        check("jako: kaksi kirjausta, ensimmäisessä 1 kuva", r["n"] == n0 + 1 and r["k"] == 1 and r["pari"], r)
        check("Kumoa näkyy", await pg.is_visible("[data-pkkumoa].on"))
        await pg.screenshot(path=OUT + "/k50_06_jaettu.png")
        await pg.click('[data-pk="kumoa"]'); await pg.wait_for_timeout(900)
        r = await pg.evaluate("(id) => { const h = App.Model.havainto(id); return { n: App.S.havainnot.length, k: h.kuvat.length, pari: !!h.jaettu }; }", h1)
        check("Kumoa palauttaa", r["n"] == n0 and r["k"] == 3 and not r["pari"], r)
        # jako ja yhdistä takaisin
        await pg.click(f'[data-pk="menu"][data-id="{h1}"]'); await pg.wait_for_timeout(300); await pg.click('.pk-valikko [data-v="jaa"]'); await pg.wait_for_timeout(400)
        await pg.click(f'.pk-kortti[data-hid="{h1}"] [data-pk="kuva"][data-i="2"]'); await pg.wait_for_timeout(900)
        await pg.click(f'.pk-kortti[data-hid="{h1}"] [data-pk="yhdista"]'); await pg.wait_for_timeout(900)
        r = await pg.evaluate("(id) => { const h = App.Model.havainto(id); return { n: App.S.havainnot.length, k: h.kuvat.length, l: h.lukemat.length }; }", h1)
        check("Yhdistä takaisin", r["n"] == n0 and r["k"] == 3 and r["l"] == 2, r)
        # Valmis: tila puuttuu vielä → merkitse valmiiksi valikosta
        await pg.click(f'[data-pk="menu"][data-id="{h1}"]'); await pg.wait_for_timeout(300); await pg.click('.pk-valikko [data-v="valmis"]'); await pg.wait_for_timeout(700)
        check("merkitse valmiiksi asettaa valmis-tiedon", await pg.evaluate("(id) => !!App.Model.havainto(id).valmis", h1))

        # Vienti: lukemat, tilaaja kertoi, tila
        async with pg.expect_download() as dl:
            await pg.evaluate("Export.run(true)")
        z = zipfile.ZipFile(await (await dl.value).path()); j = json.loads(z.read("havainnot.json")); md = z.read("havainnot.md").decode()
        h0 = j["havainnot"][0]
        check("vienti: lukemat_kuvista", len(h0.get("lukemat_kuvista", [])) == 2 and h0["lukemat_kuvista"][0]["arvo"] == "88.8", h0.get("lukemat_kuvista"))
        check("vienti: tilaaja kertoi", any(m.get("lahde") == "tilaaja kertoi" for m in (j.get("muistiinpanot") or [])) and "TILAAJA KERTOI" in md, j.get("muistiinpanot"))
        check("vienti: kirjaus_tila", h0.get("kirjaus_tila") in ("valmis", "täydennettävä"), h0.get("kirjaus_tila"))
        check("vienti: piirustus lahtotiedot-kansiossa", any(n.startswith("lahtotiedot/") for n in z.namelist()), [n for n in z.namelist() if "lahto" in n])

        # ---------- VSS: tyypit ja rivin kuvat ----------
        kv = await uusi_kohde(pg, "vss", "vss")
        await pg.goto(U + "#/k/" + kv + "/kuvaus"); await pg.wait_for_timeout(2000)
        tyypit = await pg.eval_on_selector_all("[data-tyypit] [data-tyyppi]", "els => els.map(e => e.dataset.tyyppi)")
        check("VSS: ei Näyte-tyyppiä", tyypit == ["yk", "hav", "lukema"], tyypit)
        check("VSS: oikealla Tarkastuslista", "Tarkastuslista" in await pg.inner_text("[data-uusil]"))
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(900)
        await pg.wait_for_function("App.S.havainnot.length > 0", timeout=5000)
        hv = await pg.evaluate("App.S.havainnot[0].id")
        await pg.click("[data-c=uusi]"); await pg.wait_for_timeout(1300)
        check("Tarkastuslista avaa lomakkeen", "/h/" + hv in await pg.evaluate("location.hash"))
        await pg.evaluate("document.querySelector('[data-lisa]').open = true"); await pg.wait_for_timeout(300)
        await pg.click('[data-lisa] [data-a="rivikuva"][data-k="vss03"]'); await pg.wait_for_timeout(1800)
        check("rivin kamera: minne riviin Ovet ja luukut", "Ovet ja luukut" in await pg.inner_text("[data-minne]"), await pg.inner_text("[data-minne]"))
        await pg.click("[data-c=shot]"); await pg.wait_for_timeout(900)
        rk = await pg.evaluate("App.S.havainnot[0].riviKuvat")
        check("rivin kuva tallentui riville", rk and len(rk.get("vss03", [])) == 1, rk)
        await pg.click("[data-c=uusi]"); await pg.wait_for_timeout(1300)
        rv = await pg.evaluate("[location.hash, Array.from(document.querySelectorAll('[data-rivin=vss03]')).map(x => x.textContent)]")
        check("lomakkeen rivillä kuvamäärä", rv[1] and all(x.strip() == "1" for x in rv[1]), rv)

        # ---------- K4.3: tilat ----------
        kt = await uusi_kohde(pg, "katselmus")
        await pg.goto(U + "#/k/" + kt); await pg.wait_for_timeout(900)
        await pg.evaluate("""async (src) => { const bin = atob(src.split(',')[1]); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); const b = new Blob([u8], { type: 'image/png' }); const k = App.S.kohde; const e = { id: DB.uid('e_'), nimi: '1. krs', planId: null, w: 0, h: 0 }; k.kerrokset.push(e);
          await App.Model.saveKohde(); await Plan.asetaPohja(e, new File([b], 'pohja.png', { type: 'image/png' }), { eiTunnistusta: true }); }""", "data:image/png;base64," + __import__("base64").b64encode(open(POHJA, "rb").read()).decode())
        await pg.wait_for_timeout(500)
        r = await pg.evaluate("""async () => { const e = App.S.kohde.kerrokset[0];
          const a = await Plan.luoTila('Makuuhuone', e.id, { x: 0.3, y: 0.3 });
          const b = await Plan.luoTila('Makuuhuone', e.id, { x: 0.32, y: 0.33 });
          const c = await Plan.luoTila('Makuuhuone', e.id, { x: 0.8, y: 0.7 });
          const osu = Plan.tilaKohdassa(e.id, { x: 0.33, y: 0.31 }, null, {});
          return { sama: a.id === b.id, c: c.nimi, osu: osu && osu.id === a.id, n: App.S.kohde.tilat.length }; }""")
        check("sama nimi lähellä: sama tila", r["sama"], r)
        check("sama nimi kauempana: Makuuhuone 2", r["c"] == "Makuuhuone 2", r)
        check("käsin lisätyn tilan ympäristö osuu tilaan", r["osu"], r)
        # Yhdistä toiseen tilaan
        await pg.evaluate("""async () => { const t = App.S.kohde.tilat; const h = App.Model.newHavainto(App.S.kohde, { menetelma: 'aisti' }); h.sijainti.tilaId = t[1].id; h.sijainti.kerrosId = t[1].kerrosId; h.sanelu = 'x'; await App.Model.saveHavainto(h); }""")
        await pg.evaluate("Plan.roomActions(App.S.kohde.tilat[1])"); await pg.wait_for_timeout(400)
        await pg.click('.sheet [data-a="yhd"]'); await pg.wait_for_timeout(400)
        await pg.click(".sheet [data-kohde]"); await pg.wait_for_timeout(600)
        r = await pg.evaluate("({ n: App.S.kohde.tilat.length, t: App.S.havainnot[0].sijainti.tilaId === App.S.kohde.tilat[0].id })")
        check("tilojen yhdistäminen: tila poistui, kirjaus siirtyi", r["n"] == 1 and r["t"], r)
        # Pohjakuvan kääntö 180°
        r = await pg.evaluate("""async () => { const e = App.S.kohde.kerrokset[0], t = App.S.kohde.tilat[0], h = App.S.havainnot[0]; h.sijainti.piste = { x: 0.2, y: 0.25 };
          const ennen = { x: t.pos.x, y: t.pos.y }; await Plan.kaannaPohja(e, 180); return { ennen, nyt: t.pos, p: h.sijainti.piste, w: e.w, h: e.h }; }""")
        check("kääntö 180°: tila ja kirjauksen kohta kääntyvät", abs(r["nyt"]["x"] - (1 - r["ennen"]["x"])) < 1e-6 and abs(r["p"]["x"] - 0.8) < 1e-6 and abs(r["p"]["y"] - 0.75) < 1e-6, r)
        r = await pg.evaluate("""async () => { const e = App.S.kohde.kerrokset[0], h = App.S.havainnot[0]; await Plan.kaannaPohja(e, 90); return { p: h.sijainti.piste, w: e.w, h: e.h }; }""")
        check("kääntö 90°: kuvasuhde vaihtuu ja kohta (1-y, x)", r["w"] == 700 and r["h"] == 1000 and abs(r["p"]["x"] - 0.25) < 1e-6 and abs(r["p"]["y"] - 0.8) < 1e-6, r)
        # kysyTila: sama tila ensin
        await pg.goto(U + "#/k/" + kt + "/kuvaus"); await pg.wait_for_timeout(1800)
        await pg.evaluate("(() => { const t = App.S.kohde.tilat[0]; Plan.kysyTila({ x: t.pos.x + 0.02, y: t.pos.y }, t.kerrosId, [t]); })()"); await pg.wait_for_timeout(400)
        check("kysyTila: Sama tila -painike ensin", await pg.is_visible(".tila-sama") and "Makuuhuone" in await pg.inner_text(".tila-sama"))
        await pg.screenshot(path=OUT + "/k50_07_samatila.png")

        check("ei JS-virheitä", not errs, errs[:4])
        await b.close()
    srv.terminate(); print("FAILS", fails)

asyncio.run(main())
