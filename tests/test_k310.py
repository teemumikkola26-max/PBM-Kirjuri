"""K3.10: kenttäkuvilla opetettu pohjaluokittelija, puhelimen oma oppiminen ja lisäkuvan rooli
(ensimmäinen kuva = menetelmä, myöhempi mittarikuva = mittaus samaan kirjaukseen).
Ajo: python3 tests/test_k310.py [lahtotiedot.zip]"""
import os as _os, sys as _sys; _sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__))); from k5yhteensopivuus import asenna
import asyncio, subprocess, sys, time, os, json, hashlib
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T); OUT = T + "/kuvat"; os.makedirs(OUT, exist_ok=True)
ZIP = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/testi/lahtotiedot-HARJOITUS_PBM_1krs.zip"
P = 8787
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(P)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
U = f"http://localhost:{P}/index.html"; fails = []
def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, i)
    if not c: fails.append(n)
UUSIN = "App.S.havainnot.filter(x=>!x.emo).sort((a,b)=>b.created-a.created)[0]"
FAKE = """() => { window.Dictation = class { constructor(o){this.o=o;this.active=false;this.mode='speech';}
  static supported(){return true} static available(){return true}
  start(){this.active=true;} stop(){ if(!this.active) return; this.active=false; this.o.onCommit(window.__sanelu||''); this.o.onState('stopped'); } } }"""
async def sanele(pg, teksti):
    await pg.evaluate(f"window.__sanelu={teksti!r}")
    bb = await pg.locator("[data-mic]").bounding_box()
    await pg.mouse.move(bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2); await pg.mouse.down(); await pg.wait_for_timeout(450); await pg.mouse.up(); await pg.wait_for_timeout(900)
ODOTUS = {"avaus": "avaus", "puupiikki": "puukosteus", "mak": "merkkiaine", "siipipyora": "ilmamaara", "pko": "pintakosteus", "paine": "paine"}

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]); errs = []
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", permissions=["camera"])
        await ctx.add_init_script("try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks_tutkija','Testi Tutkija');localStorage.setItem('ks.kirjauksia','9');sessionStorage.setItem('x','1')}}catch(e){}")
        pyynnot = []; ctx.on("request", lambda r: pyynnot.append(r.url))
        pg = await ctx.new_page(); asenna(pg); pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(U); await pg.wait_for_timeout(900)

        # ---------- 1) Pohja ----------
        pj = json.load(open(JUURI + "/lib/kuvamalli/pohja.json"))
        check("pohjassa 15 luokkaa ja 2448 painokerrointa luokkaa kohden", len(pj["luokat"]) == 15 and pj["dim"] == 2448)
        check("pohja pieni (vain painokertoimet, ei kuvia)", os.path.getsize(JUURI + "/lib/kuvamalli/pohja.json") < 260000)
        check("jokainen luokka vastaa menetelmää", all(pj["menetelma"].get(l) for l in pj["luokat"]))
        sha = hashlib.sha256(open(JUURI + "/lib/kuvamalli/pohja.json", "rb").read()).hexdigest()
        check("pohjan tarkistussumma kirjattu VERSIONS.txt:iin", sha in open(JUURI + "/lib/VERSIONS.txt").read())

        r = await pg.evaluate("""async (od) => {
          Kuvatunnistus.tyhjenna(); const t = {};
          for (const l of Object.keys(od)) { const blob = await (await fetch('tests/data/kuvat/' + l + '.jpg')).blob(); const [e] = await Kuvatunnistus.ehdota(blob); t[l] = e || null; }
          return t; }""", ODOTUS)
        for l, m in ODOTUS.items():
            e = r[l]
            check("kenttäkuva %s: %s (pohja)" % (l, m), e and e["id"] == m and e["lahde"] == "pohja" and e["p"] >= 0.8, e)

        # Kuva, joka ei muistuta mitään luokkaa (kameran testikuva, tyhjä seinä), ei saa ehdotusta
        r = await pg.evaluate("""async () => {
          const s = await navigator.mediaDevices.getUserMedia({ video: true }); const v = document.createElement('video'); v.srcObject = s; v.muted = true; await v.play(); await new Promise(r => setTimeout(r, 400));
          const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); s.getTracks().forEach(t => t.stop());
          const kamera = await Kuvatunnistus.ehdota(await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9)));
          const d = document.createElement('canvas'); d.width = 640; d.height = 480; const g = d.getContext('2d'); g.fillStyle = '#d8d2c4'; g.fillRect(0, 0, 640, 480); g.fillStyle = '#8b6b4a'; g.fillRect(0, 380, 640, 100);
          const seina = await Kuvatunnistus.ehdota(await new Promise(r => d.toBlob(r, 'image/jpeg', 0.9)));
          return { kamera, seina }; }""")
        check("muu kuva (kameran testikuva, seinä) ei saa ehdotusta", r["kamera"] == [] and r["seina"] == [], r)

        # Oma oppiminen voittaa pohjan, kun kuva muistuttaa selvästi vahvistettua
        r = await pg.evaluate("""async () => {
          const blob = await (await fetch('tests/data/kuvat/avaus.jpg')).blob();
          await Kuvatunnistus.opi('nayte', 'testi1', blob);          // tutkija vahvisti tämän näytteenotoksi
          const [e] = await Kuvatunnistus.ehdota(blob); Kuvatunnistus.tyhjenna(); return e; }""")
        check("oma vahvistus voittaa pohjan (sama kohde)", r and r["id"] == "nayte" and r["lahde"] == "oma", r)
        ulkoiset = [u for u in pyynnot if not u.startswith(f"http://localhost:{P}/") and not u.startswith(("data:", "blob:"))]
        check("ei ulkoisia verkkopyyntöjä", not ulkoiset, ulkoiset[:3])

        # ---------- 2) Kamera: ensimmäinen kuva = menetelmä, toinen = mittaus samaan kirjaukseen ----------
        await pg.click('[data-act="newKohde"]'); await pg.wait_for_timeout(500)
        async with pg.expect_file_chooser() as fc:
            await pg.click('[data-uk="paketti"]')
        await (await fc.value).set_files(ZIP); await pg.wait_for_timeout(3000)
        await pg.click("text=Ota valitut käyttöön"); await pg.wait_for_timeout(2500)
        kid = await pg.evaluate("App.S.kohde.id")
        t129 = await pg.evaluate("App.S.kohde.tilat.find(t=>t.tunnus==='129').id")
        # Kuvatunnistuksen tulos määrätään testissä (kameran testikuva on keinotekoinen); itse tunnistus testattiin yllä
        await pg.evaluate("() => { window.__ehd = []; Kuvatunnistus.ehdota = async () => (window.__ehd.shift() || []); }")
        async def ehd(m):
            await pg.evaluate("(m) => { window.__ehd.push(m ? [{ id: m, p: 0.9, lahde: 'pohja' }] : []); }", m)
        async def kuva(m):
            await ehd(m); await pg.click("[data-c=shot]"); await pg.wait_for_timeout(1400)

        await pg.evaluate(FAKE)   # sanelu ilman mikrofonia (sama kuin test_kamera)
        await pg.goto(U + "#/k/" + kid + "/kuvaus?tila=" + t129); await pg.wait_for_timeout(1300)
        if await pg.query_selector(".qp [data-qskip]"): await pg.click(".qp [data-qskip]"); await pg.wait_for_timeout(300)
        await kuva("avaus")
        eh = await pg.inner_text("[data-ehd]"); m1 = await pg.evaluate(UUSIN + ".menetelma")
        # Kuva yksin kysyy; kuva + tutkimussuunnitelman kohta yhdessä voivat riittää (tila 129: suunnitelmassa avaus)
        check("1. kuva: rakenneavaus kysytään tai asetetaan (kuva + suunnitelma)", "Rakenneavaus?" in eh or m1 == "avaus", (eh.replace("\n", " | "), m1))
        if m1 != "avaus": await pg.click('[data-c="ehd"][data-em="avaus"]'); await pg.wait_for_timeout(600)
        await pg.fill("[data-text]", "Rakenneavaus RA1 ulkoseinän alaosa"); await pg.wait_for_timeout(1200)
        hid = await pg.evaluate(UUSIN + ".id")
        check("kirjaus on rakenneavaus", await pg.evaluate(UUSIN + ".menetelma") == "avaus")

        await kuva("puukosteus")
        eh = await pg.inner_text("[data-ehd]")
        check("2. kuva: Puun kosteusmittaus tähän kirjaukseen?", "Puun kosteusmittaus tähän kirjaukseen?" in eh and "Kuva 2" in eh, eh.replace("\n", " | "))
        await pg.screenshot(path=OUT + "/k310_01_lisakuva.png")
        await pg.click('[data-c="lisa"]'); await pg.wait_for_timeout(700)
        # K3.21: mittarin kuva riittää, lukema luetaan kuvasta raporttiin (ei syöttöikkunaa)
        check("lukema luetaan kuvasta: ei syöttöikkunaa", await pg.locator('.sheet input[data-k="arvo"]').count() == 0)
        await pg.screenshot(path=OUT + "/k310_02_lukema.png")
        r = await pg.evaluate("""async (hid) => { const e = App.S.havainnot.find(x => x.id === hid), c = App.S.havainnot.find(x => x.emo === hid && x.menetelma === 'puukosteus');
          const f = c && await DB.get('tiedostot', c.kuvat[0]);
          return { emoKuvat: e.kuvat.length, c: c && { kuvat: c.kuvat.length, arvo: c.kentat.arvo, kuvasta: Kuvasta.tila(c, M.kentat(c).find((y) => y.k === 'arvo')), tila: c.sijainti.tilaId, nro: c.nro }, emoTila: e.sijainti.tilaId, tiedosto: f && f.havaintoId === (c && c.id) }; }""", hid)
        check("alikirjaus Puun kosteusmittaus tehtiin samaan kohtaan", r["c"] and r["c"]["tila"] == r["emoTila"] and r["c"]["nro"], r)
        check("mittarikuva siirtyi alikirjaukseen", r["emoKuvat"] == 1 and r["c"] and r["c"]["kuvat"] == 1 and r["tiedosto"], r)
        check("lukema luetaan kuvasta (ei puutetta)", r["c"] and r["c"]["arvo"] is None and r["c"]["kuvasta"] == "kuva", r)
        check("ilmoitus kertoo lisäyksestä", "lisätty kirjaukseen" in await pg.inner_text("body"))

        await kuva("nayte")
        await pg.click('[data-c="lisa"]'); await pg.wait_for_timeout(900)
        r = await pg.evaluate("(hid) => { const e = App.S.havainnot.find(x => x.id === hid), c = App.S.havainnot.find(x => x.emo === hid && x.menetelma === 'nayte'); return { avaus: c && c.kentat.avaus, tunnus: e.kentat.tunnus, sheet: !!document.querySelector('.sheet input[data-k]') }; }", hid)
        check("näytepussi: näyte liitettiin avaukseen (avauksen tunnus)", r["avaus"] and r["avaus"] == r["tunnus"] and not r["sheet"], r)

        await kuva("pintakosteus")
        await pg.click('[data-c="lisapois"]'); await pg.wait_for_timeout(500)
        r = await pg.evaluate("(hid) => ({ kuvat: App.S.havainnot.find(x => x.id === hid).kuvat.length, lapset: App.S.havainnot.filter(x => x.emo === hid).length, ehd: document.querySelector('[data-ehd]').innerText })", hid)
        check("Ei: kuva jää kirjaukseen, ei alikirjausta", r["kuvat"] == 2 and r["lapset"] == 2 and "tähän kirjaukseen" not in r["ehd"], r)

        # Lukema sanelemalla: Myöhemmin, sitten "puun kosteus 24" menee juuri lisättyyn mittaukseen
        await kuva("puukosteus")
        await pg.click('[data-c="lisa"]'); await pg.wait_for_timeout(700)
        if await pg.locator('.sheet [data-v="0"]').count(): await pg.click('.sheet [data-v="0"]'); await pg.wait_for_timeout(700)
        await sanele(pg, "puun kosteus 24")
        r = await pg.evaluate("""(hid) => { const e = App.S.havainnot.find(x => x.id === hid), cs = App.S.havainnot.filter(x => x.emo === hid && x.menetelma === 'puukosteus').sort((a, b) => b.created - a.created);
          return { arvo: cs[0] && cs[0].kentat.arvo, csanelu: cs[0] && cs[0].sanelu, emoSanelu: e.sanelu, body: document.body.innerText }; }""", hid)
        check("sanottu lukema meni lisättyyn mittaukseen (24)", r["arvo"] == "24" and "24" not in (r["emoSanelu"] or ""), {k: r[k] for k in ("arvo", "csanelu", "emoSanelu")})
        check("ilmoitus kertoo, mihin lukema meni", "→" in r["body"] and "Puun kosteusmittaus" in r["body"])
        await pg.wait_for_timeout(600)
        await sanele(pg, "ulkoseinän alaosassa tummumaa")
        r = await pg.evaluate("(hid) => { const e = App.S.havainnot.find(x => x.id === hid), c = App.S.havainnot.filter(x => x.emo === hid && x.menetelma === 'puukosteus').sort((a, b) => b.created - a.created)[0]; return { emo: e.sanelu, c: c.sanelu }; }", hid)
        check("kun lukema on saatu, seuraava sanelu menee taas kirjaukseen", "tummumaa" in (r["emo"] or "") and "tummumaa" not in (r["c"] or ""), r)

        await kuva("vetokoe")
        check("muu menetelmä myöhemmässä kuvassa ei kysy mitään", "tähän kirjaukseen" not in await pg.inner_text("[data-ehd]"))
        await pg.click("[data-c=valmis]"); await pg.wait_for_timeout(800)
        if await pg.query_selector(".qp-ennen [data-qskip]"): await pg.click(".qp-ennen [data-qskip]"); await pg.wait_for_timeout(800)

        # ---------- 3) Painesuhde mittarista merkkiainekokeeseen (kenttä, ei alikirjausta) ----------
        await pg.goto(U + "#/k/" + kid + "/kuvaus?menetelma=merkkiaine&tila=" + t129); await pg.wait_for_timeout(1300)
        if await pg.query_selector(".qp [data-qskip]"): await pg.click(".qp [data-qskip]"); await pg.wait_for_timeout(300)
        await kuva(None); await kuva("paine")
        # K3.21: painemittarin kuva merkkiainekokeessa: painesuhde luetaan kuvasta, ei kysytä
        eh = await pg.inner_text("[data-ehd]")
        check("merkkiainekoe + painemittari: ei kysytä lukemaa", "mittarista?" not in eh and await pg.locator('.sheet input[data-k="paine"]').count() == 0, eh.replace("\n", " | "))
        r = await pg.evaluate("() => { const h = " + UUSIN + "; return { m: h.menetelma, paine: h.kentat.paine || null, kuvat: h.kuvat.length, kuvasta: Kuvasta.kuvasta(h).map((x) => x.f.k), lapset: App.S.havainnot.filter(x => x.emo === h.id).length }; }")
        check("painesuhde luetaan kuvasta, kuva jäi kokeeseen", r["m"] == "merkkiaine" and r["paine"] is None and r["kuvasta"] == ["paine"] and r["kuvat"] == 2 and r["lapset"] == 0, r)

        # ---------- 4) Kortti näyttää lapset ----------
        await pg.goto(U + "#/k/" + kid + "/h/" + hid); await pg.wait_for_timeout(1200)
        body = await pg.inner_text("body")
        check("avauksen kortilla näkyy lisätty puun kosteusmittaus", "Puun kosteusmittaus" in body, "")
        await pg.screenshot(path=OUT + "/k310_03_kortti.png", full_page=True)

        # ---------- 5) Tutkimuksen rajaus ----------
        await pg.goto(U + "#/k/" + kid); await pg.wait_for_timeout(1200)
        check("kohdesivulla Tutkimuksen rajaus", await pg.locator('[data-act="rajaus"]').count() == 1)
        await pg.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")
        await pg.click('[data-act="rajaus"]'); await pg.wait_for_timeout(600)
        await pg.screenshot(path=OUT + "/k310_04_rajaus.png")
        r = await pg.evaluate("(t) => ({ n: document.querySelectorAll('.sheet input[data-t]').length, kirj: document.querySelector('.sheet input[data-t=\"' + t + '\"]').disabled })", t129)
        tilat = await pg.evaluate("App.S.kohde.tilat.length")
        check("rajauksessa kaikki tilat, kirjauksellinen tila lukittu", r["n"] == tilat and r["kirj"], r)
        await pg.click('.sheet [data-r="ei"]')
        t2 = await pg.evaluate("(t) => App.S.kohde.tilat.find(x => x.id !== t).id", t129)
        await pg.check('.sheet input[data-t="' + t2 + '"]')
        await pg.click('.sheet [data-v="1"]'); await pg.wait_for_timeout(900)
        r = await pg.evaluate("(a) => { const st = App.S.kohde.tilat.map(t => App.Model.tilaStatus(t)); return { raj: st.filter(x => x === 'rajattu').length, t129: App.Model.tilaStatus(App.Model.tila(a[0])), t2: App.Model.tilaStatus(App.Model.tila(a[1])), n: st.length }; }", [t129, t2])
        check("rajaus: valitsematta jääneet tilat 'Ei kuulu tutkimukseen'", r["raj"] == r["n"] - 2 and r["t129"] == "kirjauksia" and r["t2"] == "ei_tutkittu", r)
        rivi = await pg.evaluate("document.querySelector('[data-act=rajaus]').textContent")   # rivi on taitetun osion sisällä
        check("kohdesivu: 2 / N tilaa tutkimuksessa", ("2 / %d tilaa tutkimuksessa" % tilat) in rivi, rivi)
        await pg.goto(U + "#/k/" + kid + "/lahto"); await pg.wait_for_timeout(1200)
        r = await pg.evaluate("() => ({ tilat: document.querySelectorAll('[data-a=raj]').length, raj: document.querySelector('.ct.skip b').textContent })")
        check("Viimeistele: vain tutkimukseen kuuluva tutkimaton tila kysytään", r["tilat"] == 1 and int(r["raj"]) >= tilat - 2, r)
        await pg.click('[data-a="raj"]'); await pg.wait_for_timeout(800)
        check("Viimeistele: Ei kuulu tutkimukseen -painike", await pg.evaluate("(t) => App.Model.tilaStatus(App.Model.tila(t))", t2) == "rajattu")
        await pg.screenshot(path=OUT + "/k310_05_viimeistele.png", full_page=True)
        await pg.evaluate("() => { Plan.rajaus(); }")   # lupaus ratkeaa vasta, kun ikkuna suljetaan; await pg.wait_for_timeout(500)
        await pg.click('.sheet [data-r="kaikki"]'); await pg.click('.sheet [data-v="1"]'); await pg.wait_for_timeout(900)
        r = await pg.evaluate("() => App.S.kohde.tilat.filter(t => App.Model.tilaStatus(t) === 'rajattu').length")
        check("rajauksen voi perua (Kaikki)", r == 0, r)
        await pg.goto(U + "#/k/" + kid + "/lahto"); await pg.wait_for_timeout(1200)
        if await pg.locator('[data-a="rajAll"]').count():
            await pg.click('details.ct-ryhma:has([data-a="rajAll"]) summary'); await pg.wait_for_timeout(300)   # pitkä tilaluettelo on taitettu
            await pg.click('[data-a="rajAll"]'); await pg.wait_for_timeout(400); await pg.click('.sheet [data-v="1"]'); await pg.wait_for_timeout(900)
        r = await pg.evaluate("() => ({ tilat: document.querySelectorAll('[data-a=raj]').length, ei: App.S.kohde.tilat.filter(t => App.Model.tilaStatus(t) === 'ei_tutkittu').length })")
        check("Viimeistele: kaikki tutkimattomat kerralla pois tutkimuksesta", r["tilat"] == 0 and r["ei"] == 0, r)
        j = await pg.evaluate("() => App.S.kohde.tilat.filter(t => App.Model.tilaStatus(t) === 'rajattu').map(t => M.TILASTATUS[App.Model.tilaStatus(t)].l)[0]")
        check("raporttipaketissa tila: Ei kuulu tutkimukseen", j == "Ei kuulu tutkimukseen", j)

        ulkoiset = [u for u in pyynnot if not u.startswith(f"http://localhost:{P}/") and not u.startswith(("data:", "blob:"))]
        check("koko testin aikana ei ulkoisia verkkopyyntöjä", not ulkoiset, ulkoiset[:3])
        check("ei sivuvirheitä", not errs, errs[:3])
        await b.close()

try:
    asyncio.run(main())
finally:
    srv.terminate()
print("\n" + ("KAIKKI OK" if not fails else "VIRHEITÄ: " + ", ".join(fails)))
sys.exit(1 if fails else 0)
