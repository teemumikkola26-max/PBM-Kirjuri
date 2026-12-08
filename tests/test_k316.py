"""K3.16 (Teemu 7.12.2026): lämpökuvauksen LK-merkinnät pohjakuvaan (napautus kohta + napautus suunta),
kuvausolosuhteet kerran, vienti, sekä pohjakuvan napautus ilman tiloja.
Ajo: python3 tests/test_k316.py"""
import asyncio, subprocess, sys, time, os, json, zipfile, math
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T); OUT = T + "/kuvat"; os.makedirs(OUT, exist_ok=True)
ZIP = "/home/claude/testi/lahtotiedot-HARJOITUS_PBM_1krs.zip"
P1 = 8786
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(P1)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.2)
fails = []
def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, i)
    if not c: fails.append(n)

ALKU = "try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks_tutkija','Teemu Testaaja');localStorage.setItem('ks.kirjauksia','9');sessionStorage.setItem('x','1')}}catch(e){}"

async def napauta(pg, sel, x, y):
    # Kohta näkyviin näytön keskelle (kuten tutkija vierittäisi), sitten napautus
    await pg.evaluate("([s, x, y]) => { const i = document.querySelector(s + ' img'), b = i.getBoundingClientRect(); window.scrollBy(0, b.top + y * b.height - innerHeight / 2); }", [sel, x, y])
    await pg.wait_for_timeout(150)
    r = await pg.evaluate("(s) => { const i = document.querySelector(s + ' img'); const b = i.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; }", sel)
    await pg.mouse.click(r[0] + x * r[2], r[1] + y * r[3])
    await pg.wait_for_timeout(350)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); errs = []
        U = f"http://localhost:{P1}/index.html"
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", accept_downloads=True)
        await ctx.add_init_script(ALKU)
        pg = await ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(U); await pg.wait_for_timeout(900)
        await pg.click('[data-act="newKohde"]'); await pg.wait_for_timeout(500)
        async with pg.expect_file_chooser() as fc:
            await pg.click('[data-uk="paketti"]')
        await (await fc.value).set_files(ZIP); await pg.wait_for_timeout(3000)
        await pg.click("text=Ota valitut käyttöön"); await pg.wait_for_timeout(2500)
        kid = await pg.evaluate("App.S.kohde.id")
        t129 = await pg.evaluate("(() => { const t = App.S.kohde.tilat.find((x) => x.tunnus === '129'); return { id: t.id, pos: t.pos }; })()")

        # --- Menetelmä: kenttä Lämpökuvat; vanha tallennettu menetelmälista päivittyy (myös K3.15:n absoluuttinen kosteus) ---
        r = await pg.evaluate("""async () => {
          const lista = JSON.parse(JSON.stringify(M.MENETELMAT));
          const lk = lista.find((m) => m.id === 'lampokuvaus'); lk.versio = 2; lk.kentat = lk.kentat.filter((f) => f.k !== 'lk');
          const si = lista.find((m) => m.id === 'sisailma'); delete si.versio; si.kentat = si.kentat.filter((f) => f.k !== 'ah');
          await DB.put('asetukset', { id: 'menetelmat', lista, muokattu: Date.now(), oletusversio: 99 });
          await M.load();
          return { lk: M.MENETELMAT.find((m) => m.id === 'lampokuvaus').kentat.some((f) => f.k === 'lk'), ah: M.MENETELMAT.find((m) => m.id === 'sisailma').kentat.some((f) => f.k === 'ah') }; }""")
        check("menetelmäpäivitys: Lämpökuvat-kenttä ja absoluuttinen kosteus aiempaan asennukseen", r["lk"] and r["ah"], r)

        # --- LK-näkymä: napautus kohta, napautus suunta ---
        await pg.goto(U + "#/k/" + kid + "/lampo"); await pg.wait_for_timeout(1200)
        ohje = await pg.inner_text(".lk-ohje")
        check("LK-näkymä: ohje ja seuraava tunnus LK1", "LK1" in ohje and "Napauta kohta" in ohje, ohje)
        px, py = t129["pos"]["x"] + 0.01, t129["pos"]["y"] + 0.02
        await napauta(pg, "[data-lkplan]", px, py)
        if not await pg.evaluate("(App.S.kohde.lampokuvat || []).length"):
            await pg.screenshot(path=OUT + "/k316_virhe.png"); print("VIRHEET", errs, await pg.evaluate("[location.hash, document.elementFromPoint(200,300) && document.elementFromPoint(200,300).outerHTML.slice(0,200)]"))
        r = await pg.evaluate("(() => { const k = App.S.kohde, x = k.lampokuvat[0]; return { n: k.lampokuvat.length, nro: x.nro, tila: x.tilaId, suunta: x.suunta, ohje: document.querySelector('.lk-ohje').textContent }; })()")
        check("1. napautus: LK1 tilaan 129, odottaa suuntaa", r["n"] == 1 and r["nro"] == 1 and r["tila"] == t129["id"] and r["suunta"] is None and "suunta" in r["ohje"], r)
        await pg.screenshot(path=OUT + "/k316_01_suunta.png")
        await napauta(pg, "[data-lkplan]", px + 0.12, py)
        s1 = await pg.evaluate("App.S.kohde.lampokuvat[0].suunta")
        check("2. napautus oikealle: suunta noin 90°", s1 is not None and abs(s1 - 90) <= 3, s1)
        # LK2: suunta ohitetaan
        await napauta(pg, "[data-lkplan]", px - 0.05, py + 0.15)
        await pg.click('[data-lka="ohita"]'); await pg.wait_for_timeout(300)
        r = await pg.evaluate("App.S.kohde.lampokuvat.map((x) => [x.nro, x.suunta])")
        check("LK2 ilman suuntaa (Ohita)", r == [[1, s1], [2, None]], r)
        # LK2:n tiedot: kameran kuva
        await pg.click('[data-lkrivi]:nth-of-type(2)'); await pg.wait_for_timeout(400)
        await pg.fill(".sheet [data-kamera]", "IR_0100"); await pg.fill(".sheet [data-huomio]", "viilentymä ikkunan alla")
        await pg.click('.sheet [data-a="sama"]'); await pg.wait_for_timeout(500)
        r = await pg.evaluate("(() => { const l = App.S.kohde.lampokuvat; return { n: l.length, k2: l[1].kamera, h2: l[1].huomio, k3: l[2].kamera, sama: l[2].piste.x === l[1].piste.x && l[2].piste.y === l[1].piste.y, nro3: l[2].nro }; })()")
        check("uusi lämpökuva samasta kohdasta: LK3, kameran numero +1", r["n"] == 3 and r["k2"] == "IR_0100" and r["k3"] == "IR_0101" and r["sama"] and r["nro3"] == 3, r)
        await napauta(pg, "[data-lkplan]", px - 0.05, py + 0.03)
        s3 = await pg.evaluate("App.S.kohde.lampokuvat[2].suunta")
        check("LK3 suunta ylös (noin 0°)", s3 is not None and (s3 <= 3 or s3 >= 357), s3)
        # Kumoa: LK4 lisätään ja poistetaan
        await napauta(pg, "[data-lkplan]", 0.5, 0.6)
        await pg.click('[data-lka="kumoa"]'); await pg.wait_for_timeout(300)
        check("Kumoa poistaa juuri lisätyn (LK4)", await pg.evaluate("App.S.kohde.lampokuvat.length") == 3)
        # Olosuhteet ja vaihe
        # K3.19: vaihe ensin (LK1–LK3 kuvattiin normaalissa käyttötilanteessa, joten alipaineistettuna on uusi vaihe)
        await pg.click('[data-vaihe="Alipaineistettuna"]'); await pg.wait_for_timeout(300)
        for k_, v in [("t_sisa", "21,5"), ("t_ulko", "-5"), ("paine", "-3"), ("rh", "30")]:
            await pg.fill(f'[data-olo="{k_}"]', v); await pg.dispatch_event(f'[data-olo="{k_}"]', "change"); await pg.wait_for_timeout(150)
        r = await pg.evaluate("App.S.kohde.lampoOlot")
        check("kuvausolosuhteet tallessa luvuin", {x: r.get(x) for x in ["t_sisa", "t_ulko", "paine", "rh", "vaihe"]} == {"t_sisa": 21.5, "t_ulko": -5, "paine": -3, "rh": 30, "vaihe": "Alipaineistettuna"}
              and r["vaiheet"]["Alipaineistettuna"] == {"t_sisa": 21.5, "t_ulko": -5, "paine": -3, "rh": 30}, r)
        await pg.screenshot(path=OUT + "/k316_02_lk_nakyma.png", full_page=True)
        # Koko näyttö: ohje ja painikkeet kuvan päällä, napautus toimii
        await pg.evaluate("window.scrollTo(0, 0)"); await pg.click('.lk-yla [data-z="full"]'); await pg.wait_for_timeout(500)
        r = await pg.evaluate("[!!document.querySelector('[data-lkplan].zfull'), !!document.querySelector('[data-lkplan] .lk-yla .lk-ohje')]")
        await napauta(pg, "[data-lkplan]", 0.55, 0.62)
        await pg.screenshot(path=OUT + "/k316_06_koko_naytto.png")
        n_koko = await pg.evaluate("App.S.kohde.lampokuvat.length")
        await pg.click('[data-lka="kumoa"]'); await pg.wait_for_timeout(300)
        await pg.click('.lk-yla [data-z="full"]'); await pg.wait_for_timeout(400)
        r2 = await pg.evaluate("[!!document.querySelector('[data-lkplan].zfull'), !!document.querySelector('main > .lk-yla .zctl'), App.S.kohde.lampokuvat.length]")
        check("koko näyttö: ohje kuvan päällä, napautus lisää, sulkeminen palauttaa", r == [True, True] and n_koko == 4 and r2 == [False, True, 3], (r, n_koko, r2))
        n_nuoli = await pg.locator("[data-lkplan] .lk-nuoli").count()
        check("pohjakuvassa nuolet LK1 ja LK3", n_nuoli == 2, n_nuoli)

        # --- Lämpökuvauskirjaus: olosuhteet ja LK-tunnus sanelusta ---
        r = await pg.evaluate("""async () => { const k = App.S.kohde, h = App.Model.newHavainto(k, { menetelma: 'lampokuvaus' });
          h.sijainti.tilaId = null; h.sanelu = 'LK 2 viilentymä ikkunan alanurkassa'; const ch = await Auto.apply(h);
          return { k: h.kentat, tila: h.sijainti.tilaId, lk2tila: k.lampokuvat[1].tilaId, ch: ch.map((c) => c.kentta) }; }""")
        check("lämpökuvauskirjaus: olosuhteet LK-näkymästä", r["k"].get("t_sisa") == 21.5 and r["k"].get("vaihe") == "Alipaineistettuna" and r["k"].get("rh") == 30, r["k"])
        check("lämpökuvauskirjaus: LK2 sanelusta ja sijainti LK2:sta", r["k"].get("lk") == "LK2" and r["tila"] == r["lk2tila"], r)

        # --- Kohdesivu: LK-merkit näkyvät, napautus avaa merkinnän ---
        await pg.goto(U + "#/x"); await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1200)
        r = await pg.evaluate("[...document.querySelectorAll('.u-plan .pin.lk')].map((b) => b.textContent)")
        check("kohdesivun pohjakuvassa LK-merkit, samasta kohdasta yhtenä (LK2, LK3)", sorted(r) == ["LK1", "LK2, LK3"], r)
        await pg.evaluate("document.querySelectorAll('.u-plan .pin.lk')[0].click()"); await pg.wait_for_timeout(900)
        r = await pg.evaluate("[location.hash, (document.querySelector('.sheet h3') || {}).textContent]")
        check("LK-merkin napautus kohdesivulla avaa merkinnän", "/lampo" in r[0] and r[1] and r[1].startswith("LK"), r)
        await pg.keyboard.press("Escape"); await pg.goto(U + "#/x"); await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1200)
        # Tilan napautus: kirjaus tilaan ja napautettuun kohtaan
        await pg.evaluate("document.querySelector('.u-plan').scrollIntoView()"); await pg.wait_for_timeout(300)
        kohta = await pg.evaluate("""(id) => { const k = App.S.kohde, t = App.Model.tila(id), muut = k.lampokuvat.map((x) => x.piste).concat(k.tilat.filter((x) => x.pos).map((x) => x.pos));
          let paras = null, pd = -1;
          for (let x = 0; x <= 1; x += 0.004) for (let y = 0; y <= 1; y += 0.004) {
            if (!Plan.sisalla(t.alue, x, y)) continue;
            const d = Math.min(...muut.map((q) => Math.hypot(q.x - x, q.y - y))); if (d > pd) { pd = d; paras = [x, y]; } }
          return paras; }""", t129["id"])
        await napauta(pg, ".u-plan", kohta[0], kohta[1])
        await pg.wait_for_timeout(700)
        h = await pg.evaluate("location.hash")
        check("kohdesivu: tilan napautus -> kirjaus tilaan ja kohtaan", "tila=" + t129["id"] in h and "px=" in h and "py=" in h, h)

        # --- Pohjakuva ilman tiloja ---
        ker2 = await pg.evaluate("""async () => { const k = App.S.kohde, e1 = k.kerrokset[0];
          const e = { id: DB.uid('e_'), nimi: '2. krs', planId: e1.planId, planSuhde: e1.planSuhde }; k.kerrokset.push(e); await App.Model.saveKohde(); return e.id; }""")
        await pg.goto(U + "#/x"); await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1000)
        await pg.click(f'[data-act="uKerros"][data-id="{ker2}"]'); await pg.wait_for_timeout(900)
        await pg.evaluate("document.querySelector('.u-plan').scrollIntoView()"); await pg.wait_for_timeout(300)
        await napauta(pg, ".u-plan", 0.4, 0.5)
        await pg.wait_for_timeout(1500)
        r = await pg.evaluate("[location.hash, (document.querySelector('[data-loc]') || {}).textContent || '', (document.querySelector('.loc-chip') || { classList: { contains: () => null } }).classList.contains('missing')]")
        await pg.screenshot(path=OUT + "/k316_03_kohta_ilman_tilaa.png")
        check("ilman tiloja: napautus aloittaa kirjauksen kohtaan", "kerros=" + ker2 in r[0] and "px=0.4" in r[0] and "tila=" not in r[0], r[0])
        check("kamera: sijainti 'Kohta pohjakuvassa', ei puutteena", r[1].startswith("Kohta pohjakuvassa") and r[2] is False, r)
        r = await pg.evaluate("""(ker2) => { const k = App.S.kohde, h = App.Model.newHavainto(k, { menetelma: 'aisti' }); h.sijainti = { kerrosId: ker2, tilaId: null, rakenneosa: null, piste: { x: .4, y: .5 } }; h.sanelu = 'testi';
          const h2 = App.Model.newHavainto(k, { menetelma: 'aisti' }); h2.sijainti = { kerrosId: k.kerrokset[0].id, tilaId: null, rakenneosa: null, piste: { x: .4, y: .5 } }; h2.sanelu = 'testi';
          return [Check.havaintoPuutteet(h), Check.havaintoPuutteet(h2), App.Model.sijaintiTeksti(h.sijainti)]; }""", ker2)
        check("tarkistus: tila ei puute kerroksessa ilman tiloja, on puute kerroksessa, jossa tiloja on", "tila" not in r[0] and "tila" in r[1], r)
        check("sijaintiteksti: kohta pohjakuvassa", "kohta pohjakuvassa" in r[2], r[2])
        # Pohjakuva-näkymä: kohta ilman tilaa -> toiminnot
        await pg.goto(U + "#/k/" + kid + "/pohja?kerros=" + ker2); await pg.wait_for_timeout(1200)
        await napauta(pg, "[data-plan]", 0.6, 0.55)
        txt = await pg.inner_text(".sheet") if await pg.locator(".sheet").count() else ""
        check("Pohjakuva: kohta ilman tilaa avaa toiminnot", "Kuva + sanelu tähän kohtaan" in txt and "Lämpökuva tästä kohdasta" in txt and "Lisää tila tähän" in txt, txt[:160])
        await pg.screenshot(path=OUT + "/k316_04_pohja_kohta.png")
        await pg.click('.sheet [data-a="lk"]'); await pg.wait_for_timeout(1500)
        r = await pg.evaluate("(() => { const l = App.S.kohde.lampokuvat, x = l[l.length - 1]; return { n: l.length, nro: x.nro, ker: x.kerrosId, x: x.piste.x, tila: x.tilaId, ohje: document.querySelector('.lk-ohje').textContent, hash: location.hash }; })()")
        check("Lämpökuva tästä kohdasta: LK4 kerrokseen 2 ilman tilaa, odottaa suuntaa", r["n"] == 4 and r["nro"] == 4 and r["ker"] == ker2 and abs(r["x"] - 0.6) < 0.01 and r["tila"] is None and "LK4" in r["ohje"] and "px=" not in r["hash"], r)
        await napauta(pg, "[data-lkplan]", 0.6, 0.75)
        s4 = await pg.evaluate("App.S.kohde.lampokuvat[3].suunta")
        check("LK4 suunta alas (noin 180°)", s4 is not None and abs(s4 - 180) <= 3, s4)

        # --- Viimeistely: LK2 ilman suuntaa ---
        r = await pg.evaluate("Check.puutteet().filter((x) => x.tyyppi === 'lampo').map((x) => x.selite)")
        check("viimeistely: LK2:n suunta puuttuu", any("LK2" in x and "suunta" in x.lower() for x in r), r)

        # --- Vienti ---
        await pg.goto(U + "#/x"); await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(900)
        async with pg.expect_download() as dl:
            await pg.evaluate("Export.run(true)")
        d = await dl.value
        z = zipfile.ZipFile(await d.path()); j = json.loads(z.read("havainnot.json")); md = z.read("havainnot.md").decode(); lue = z.read("LUE_MINUT.txt").decode()
        lk = j.get("lampokuvaus") or {}
        check("JSON: lampokuvaus, 4 kuvaa ja olosuhteet", len(lk.get("kuvat", [])) == 4 and lk["olosuhteet"]["sisalampotila_C"] == 21.5 and lk["olosuhteet"]["vaihe"] == "Alipaineistettuna", lk.get("olosuhteet"))
        lk2 = [x for x in lk.get("kuvat", []) if x["tunnus"] == "LK2"]
        check("JSON: LK2 kameran kuva, huomio, ei suuntaa", lk2 and lk2[0]["kameran_kuva"] == "IR_0100" and lk2[0]["huomio"] == "viilentymä ikkunan alla" and lk2[0]["suunta_astetta_pohjakuvassa"] is None, lk2)
        check("md: lämpökuvauksen taulukko", "## Lämpökuvaus" in md and "| LK3 |" in md, "")
        check("LUE_MINUT: kohta 22 lämpökuvauksesta", "22. Lämpökuvaus" in lue, "")
        nimet = z.namelist()
        check("pohjapiirrokset PNG ja PDF mukana", any(n.endswith(".png") and n.startswith("pohjapiirrokset/") for n in nimet) and any(n.endswith("_merkinnat.pdf") for n in nimet), [n for n in nimet if n.startswith("pohjapiirrokset/")])
        import pypdf, io
        an = [a.get_object() for pdf in [n for n in nimet if n.endswith("_merkinnat.pdf")] for a in (pypdf.PdfReader(io.BytesIO(z.read(pdf))).pages[0].get("/Annots") or [])]
        teksti = " ".join(str(a.get("/Contents", "")) + " " + str(a.get("/Subj", "")) for a in an)
        viivat = [a for a in an if a.get("/Subtype") == "/Line"]
        check("PDF: LK-tunnukset ja nuolet (4 tunnusta, 3 nuolta) merkintöinä", all(("LK%d" % i) in teksti for i in range(1, 5)) and len(viivat) >= 3, (len(an), len(viivat)))
        png = [n for n in nimet if n.startswith("pohjapiirrokset/") and n.endswith(".png") and "alkuperainen" not in n][0]
        open(OUT + "/k316_05_pohja_vienti.png", "wb").write(z.read(png))

        # --- Tutkimukset ja pilvi ---
        r = await pg.evaluate("""async () => { const k = App.S.kohde, kan = Tutkimukset.kanoninen(k);
          const rows = Sync._test.toRows(kan, [], []), lk = Object.keys(rows).filter((x) => x.startsWith('lk:')).length;
          const tk = Object.keys(rows).filter((x) => x.startsWith('tutkimus:')).map((x) => rows[x].lampoOlot).filter(Boolean).length;
          const kohdeRivi = rows['kohde:' + k.id]; const uusi = { id: k.id, tutkimukset: [] }; const hv = [];
          Object.keys(rows).forEach((key) => { const [laji, id] = key.split(':'); Sync._test.applyRow(uusi, hv, laji, id, rows[key]); });
          return { lk, tk, kohde: !!(kohdeRivi.lampokuvat || kohdeRivi.lampoOlot), palautus: (uusi.lampokuvat || []).length }; }""")
        check("pilvi: LK-merkinnät omina riveinä, olosuhteet tutkimusrivillä", r["lk"] == 4 and r["tk"] == 1 and not r["kohde"] and r["palautus"] == 4, r)
        r = await pg.evaluate("""async () => { const k = App.S.kohde, ens = k.tutkimusId;
          const t2 = { id: DB.uid('tk_'), nimi: 'Lisätutkimus', luotu: Date.now() };
          Tutkimukset.kokoa(k); k.tutkimukset.push(t2); k.tutkimusId = t2.id; Tutkimukset.jaa(k); await App.Model.saveKohde();
          const a = { n: (k.lampokuvat || []).length, seur: Lampokuvat.seuraavaNro(), olot: !!k.lampoOlot };
          Tutkimukset.kokoa(k); k.tutkimusId = ens; Tutkimukset.jaa(k); await App.Model.saveKohde();
          return Object.assign(a, { takaisin: k.lampokuvat.length }); }""")
        check("uusi tutkimus: omat LK-merkinnät tyhjät, numerointi jatkuu (LK5)", r["n"] == 0 and r["seur"] == 5 and not r["olot"] and r["takaisin"] == 4, r)

        # --- Samasta kohdasta useampi kuva: LK5...LK7 yhtenä merkkinä, numerot nuolten kärjissä ---
        ker1 = await pg.evaluate("App.S.kohde.kerrokset[0].id")
        await pg.goto(U + "#/x"); await pg.goto(U + "#/k/" + kid + "/lampo?kerros=" + ker1); await pg.wait_for_timeout(1200)
        await napauta(pg, "[data-lkplan]", 0.42, 0.62); await napauta(pg, "[data-lkplan]", 0.42, 0.50)
        for (dx, dy) in [(0.08, 0.62), (0.42, 0.74)]:
            await pg.click('[data-lka="sama"]'); await pg.wait_for_timeout(400)
            await napauta(pg, "[data-lkplan]", dx if dx != 0.08 else 0.50, dy)
        r = await pg.evaluate("""(() => { const l = App.S.kohde.lampokuvat.filter((x) => x.nro >= 5);
          return { nrot: l.map((x) => x.nro), suunnat: l.map((x) => x.suunta), sama: l.every((x) => x.piste.x === l[0].piste.x && x.piste.y === l[0].piste.y),
            merkit: [...document.querySelectorAll('[data-lkplan] .pin.lk')].map((b) => b.textContent), karjet: [...document.querySelectorAll('[data-lkplan] .lk-nro')].map((i) => i.textContent) }; })()""")
        await pg.screenshot(path=OUT + "/k316_07_samasta_kohdasta.png")
        check("samasta kohdasta: LK5, LK6, LK7 samaan kohtaan, kukin oma suunta", r["nrot"] == [5, 6, 7] and r["sama"] and None not in r["suunnat"] and len(set(r["suunnat"])) == 3, r)
        check("pohjakuvassa yksi merkki LK5...LK7 ja numerot nuolten kärjissä", "LK5...LK7" in r["merkit"] and sorted(r["karjet"])[-3:] == ["5", "6", "7"] and "LK2, LK3" in r["merkit"], r)
        await pg.click('[data-lkplan] [data-lkryhma*=","]:not([data-lkryhma=""])' if False else '[data-lkplan] .pin.lk >> text=LK5...LK7'); await pg.wait_for_timeout(400)
        txt = await pg.inner_text(".sheet")
        check("ryhmän napautus: valinta kuvista ja uusi samasta kohdasta", "LK5...LK7" in txt and "LK6" in txt and "Uusi lämpökuva samasta kohdasta" in txt, txt[:200])
        await pg.click('.sheet [data-ry="uusi"]'); await pg.wait_for_timeout(400)
        r = await pg.evaluate("(() => { const l = App.S.kohde.lampokuvat, x = l[l.length - 1]; return [x.nro, (document.querySelector('.lk-ohje') || {}).textContent]; })()")
        check("ryhmästä uusi: LK8 odottaa suuntaa", r[0] == 8 and "LK8" in r[1], r)
        await pg.click('[data-lka="kumoa"]'); await pg.wait_for_timeout(300)
        async with pg.expect_download() as dl:
            await pg.evaluate("Export.run(true)")
        z = zipfile.ZipFile(await (await dl.value).path()); j = json.loads(z.read("havainnot.json")); md = z.read("havainnot.md").decode()
        sk = {x["tunnus"]: x["samasta_kohdasta"] for x in j["lampokuvaus"]["kuvat"]}
        check("vienti: samasta_kohdasta LK5...LK7 ja LK2, LK3", sk.get("LK6") == "LK5...LK7" and sk.get("LK2") == "LK2, LK3" and sk.get("LK1") is None, sk)
        check("md: kuvauskohta-sarake", "| Kuvauskohta |" in md and "LK5...LK7" in md, "")
        an = [a.get_object() for pdf in [n for n in z.namelist() if n.endswith("_merkinnat.pdf")] for a in (pypdf.PdfReader(io.BytesIO(z.read(pdf))).pages[0].get("/Annots") or [])]
        teksti = " ".join(str(a.get("/Contents", "")) for a in an)
        check("PDF: ryhmän tunnus ja numerot nuolten kärjissä", "LK5...LK7" in teksti and all(" %d" % n in " " + teksti or ("%d" % n) in [str(a.get("/Contents", "")) for a in an] for n in (5, 6, 7)), teksti[:200])
        png = [n for n in z.namelist() if n.startswith("pohjapiirrokset/") and n.endswith(".png") and "alkuperainen" not in n][0]
        open(OUT + "/k316_08_ryhma_vienti.png", "wb").write(z.read(png))

        check("ei JS-virheitä", not errs, errs[:3])
        await b.close()
    srv.terminate()
    print("\nKAIKKI OK" if not fails else "\nVIRHEITÄ: " + ", ".join(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
