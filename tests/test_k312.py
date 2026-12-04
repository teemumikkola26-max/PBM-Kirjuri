"""K3.12: yhteiset opit (Teemu 4.12.2026). Kaikki opettavat samaa Kirjuria, ja opit ovat hallittavissa.
Osa 1 ilman pilveä (kolme puhelinta, siirto tiedostona), osa 2 SharePoint-testipalvelimen kautta.
Ajo: python3 tests/test_k312.py"""
import asyncio, subprocess, sys, time, os, json
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T); OUT = T + "/kuvat"; os.makedirs(OUT, exist_ok=True)
P1, P2 = 8781, 8782
srv1 = subprocess.Popen([sys.executable, "-m", "http.server", str(P1)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
srv2 = subprocess.Popen([sys.executable, os.path.join(JUURI, "tools", "testipalvelin.py"), str(P2)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.2)
fails = []
def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, i)
    if not c: fails.append(n)

APU = """() => {
  window.vek = (seed, base, kohina) => { let x = seed; const r = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648 - 0.5; };
    const v = new Float32Array(2448); for (let i = 0; i < 2448; i++) v[i] = base ? base[i] + (kohina || 0.08) * r() : r(); return v; };
  window.opeta = (id, m, v) => Opit.lisaa('kuva', id, { m, e: Kuvatunnistus._pakkaa(v.subarray(Kuvatunnistus.OMA_ALKU)), kuvaId: id });
}"""

async def puhelin(b, url, nimi, errs, kirjaudu=False):
    ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
    await ctx.add_init_script("try{if(!sessionStorage.getItem('x')){localStorage.clear();localStorage.setItem('ks.ohje.kuvaus','1');localStorage.setItem('ks_tutkija'," + json.dumps(nimi) + ");sessionStorage.setItem('x','1')}}catch(e){}")
    pg = await ctx.new_page(); pg.on("pageerror", lambda e: errs.append(nimi + ": " + str(e)))
    await pg.goto(url); await pg.wait_for_timeout(900)
    if kirjaudu: await pg.click("[data-login]"); await pg.wait_for_timeout(900)
    await pg.evaluate(APU)
    return pg

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); errs = []
        U = f"http://localhost:{P1}/index.html"
        A = await puhelin(b, U, "Anna", errs); B = await puhelin(b, U, "Ville", errs); C = await puhelin(b, U, "Cecilia", errs)

        # --- Ville opettaa: rakenneavauksen kuva, sanelut ja tilalyhenne ---
        await B.evaluate("""async () => {
          window.V = vek(1); await opeta('kV1', 'avaus', V);
          const s = { puukosteus: ['puupiikki hirsi painoprosenttia', 'puupiikillä mitattu painoprosenttia alajuoksu', 'puupiikki lukema painoprosenttia runkotolppa', 'hirsi puupiikki painoprosenttia kuiva'],
                      pintakosteus: ['pintakosteudenosoitin vertailu lukema', 'pintakosteudenosoittimella lattia vertailu', 'osoitin lukema vertailulukema koholla', 'pintakosteudenosoitin seinän alaosa vertailu'] };
          let i = 0; for (const [m, l] of Object.entries(s)) for (const t of l) await Learn.learn({ id: 'hB' + (i++), menetelma: m, sanelu: t, auto: {} });
          PlanRooms.learn('QX', 'Saunatila'); PlanRooms.learn('QX', 'Saunatila');
          await new Promise((r) => setTimeout(r, 300)); }""")
        nB = await B.evaluate("Opit.kaikki().length")
        check("Villen puhelimessa 10 omaa oppia (1 kuva, 8 sanelua, 1 tilalyhenne)", nB == 10, nB)
        check("oma oppi ei ole 'muiden oppi' omassa puhelimessa", await B.evaluate("Opit.muidenOpit('kuva').length") == 0)
        eri = await B.evaluate("Learn.jaettavat({ sanelu: 'Asukas Matti Virtanen kertoi. Pintakosteus koholla Keittiön lattiassa.' })")
        check("sanelun opista jätetään erisnimet pois", not any(x.startswith(("matti", "virtan", "keitti")) for x in eri) and "pintak" in eri, eri[:8])

        # --- Anna tuo Villen opit (ilman pilveä: tiedosto) ---
        vienti = await B.evaluate("Opit.vie()")
        n = await A.evaluate("(o) => Opit.tuo(o)", vienti)
        check("Anna toi Villen opit tiedostosta", n == 10, n)
        r = await A.evaluate("() => Kuvatunnistus._omaArvio(vek(7, vek(1), 0.08))")
        check("Villen kuvaoppi toimii Annan puhelimessa", r and r["id"] == "avaus", r)
        r = await A.evaluate("() => Learn.predict({ sanelu: 'puupiikki painoprosenttia' })")
        check("Villen saneluopit toimivat Annan puhelimessa", r and r["id"] == "puukosteus", r)
        r = await A.evaluate("() => PlanRooms.matchAbbr('QX')")
        check("Villen tilalyhenne toimii Annan puhelimessa", r and r["nimi"] == "Saunatila", r)

        # --- Hallinta: yksi oppi piiloon ja takaisin ---
        key = await A.evaluate("Opit.muidenOpit('kuva')[0].laji + ':' + Opit.muidenOpit('kuva')[0].id")
        pid = await A.evaluate("(k) => Opit.piilota({ oppi: k }, 'väärä kuva')", key)
        r = await A.evaluate("() => Kuvatunnistus._omaArvio(vek(7, vek(1), 0.08))")
        check("piilotettu kuvaoppi ei ole käytössä", r is None, r)
        await A.evaluate("(id) => Opit.palauta(id)", pid)
        r = await A.evaluate("() => Kuvatunnistus._omaArvio(vek(7, vek(1), 0.08))")
        check("piilotuksen peruminen palauttaa opin", r and r["id"] == "avaus", r)
        # Opettajan opit aikaväliltä
        vid = await A.evaluate("Opit.muidenOpit('sana')[0].data.kukaId")
        pid2 = await A.evaluate("(k) => Opit.piilota({ kukaId: k }, 'testi')", vid)
        r = await A.evaluate("() => ({ k: Kuvatunnistus._omaArvio(vek(7, vek(1), 0.08)), s: Learn.predict({ sanelu: 'puupiikki painoprosenttia' }), t: PlanRooms.matchAbbr('QX') })")
        check("opettajan kaikki opit piiloon kerralla", r["k"] is None and r["s"] is None and not (r["t"] and r["t"]["nimi"] == "Saunatila"), r)
        pid3 = await A.evaluate("(k) => Opit.piilota({ kukaId: k, alku: Date.now() + 86400000 }, 'huomisesta')", vid)
        await A.evaluate("(id) => Opit.palauta(id)", pid2)
        r = await A.evaluate("() => Learn.predict({ sanelu: 'puupiikki painoprosenttia' })")
        check("aikavälin piilotus ei koske aiempia oppeja", r and r["id"] == "puukosteus", r)
        await A.evaluate("(id) => Opit.palauta(id)", pid3)

        # --- Ristiriita: Cecilia opettaa saman kuvan kahdesti puun kosteudeksi ---
        await C.evaluate("async () => { await opeta('kC1', 'puukosteus', vek(11, vek(1), 0.05)); await opeta('kC2', 'puukosteus', vek(12, vek(1), 0.05)); }")
        n = await A.evaluate("(o) => Opit.tuo(o)", await C.evaluate("Opit.vie()"))
        r = await A.evaluate("() => ({ t: Array.from(Opit.tarkistettavat()), k: Opit.muidenOpit('kuva').map((r) => r.data.m) })")
        check("ristiriitainen oppi tarkistettavaksi eikä käyttöön", len(r["t"]) == 1 and r["t"][0] == key and "avaus" not in r["k"], r)
        await A.goto(U + "#/opit"); await A.wait_for_timeout(900)
        txt = await A.inner_text("main")
        await A.screenshot(path=OUT + "/k312_01_opit.png", full_page=True)
        check("näkymä: tarkistettavat ja opettajat", "Tarkistettavat" in txt and "Ville" in txt and "Cecilia" in txt, txt[:300])
        await A.click('[data-hyv="' + key + '"]'); await A.wait_for_timeout(600)
        r = await A.evaluate("() => ({ t: Opit.tarkistettavat().size, k: Opit.muidenOpit('kuva').map((r) => r.data.m) })")
        check("hyväksytty oppi käyttöön", r["t"] == 0 and "avaus" in r["k"], r)
        # Piilotus näkymästä
        await A.click('[data-laji="sana"]'); await A.wait_for_timeout(600)
        await A.click('main [data-piilo]'); await A.wait_for_timeout(400)
        await A.fill(".sheet [data-in]", "väärä menetelmä"); await A.click(".sheet [data-ok]"); await A.wait_for_timeout(700)
        r = await A.evaluate("() => ({ pois: document.querySelectorAll('.op-pois').length, palauta: document.querySelectorAll('main [data-palauta]').length, n: Opit.muidenOpit('sana').length })")
        check("näkymä: opin piilotus ja palautuspainike", r["pois"] == 1 and r["palauta"] == 1 and r["n"] == 7, r)
        await A.click("main [data-palauta]"); await A.wait_for_timeout(600)
        check("näkymä: palautus", await A.evaluate("Opit.muidenOpit('sana').length") == 8)

        # --- Pääkäyttäjä: muu kuin pääkäyttäjä ei voi piilottaa muiden oppeja ---
        await A.evaluate("KS_CONFIG.paakayttajat = ['paakayttaja@pbm.fi']")
        await A.evaluate("(k) => Opit.piilota({ oppi: k }, 'ei oikeutta')", key)
        r = await A.evaluate("(k) => ({ piilo: !!Opit.piilotettu(Opit.kaikki().find((r) => r.laji + ':' + r.id === k)), tark: Opit.tarkistettavat().has(k) })", key)
        check("piilotus ilman pääkäyttäjän oikeutta ei ole voimassa", r["piilo"] is False, r)
        check("hyväksyntä ilman pääkäyttäjän oikeutta ei ole voimassa (oppi taas tarkistettava)", r["tark"] is True, r)
        await A.goto(U + "#/x"); await A.goto(U + "#/opit?laji=kuva"); await A.wait_for_timeout(800)
        r = await A.evaluate("() => ({ piilo: document.querySelectorAll('main [data-piilo]').length, teksti: document.querySelector('main').innerText.includes('Muiden oppeja hallitsee pääkäyttäjä') })")
        check("näkymä: ilman oikeutta ei piilotuspainikkeita muiden opeille", r["piilo"] == 0 and r["teksti"], r)
        await A.evaluate("KS_CONFIG.paakayttajat = []")

        # --- Korjattu kirjaus korvaa oman opin ---
        await A.evaluate("async () => { await opeta('kA1', 'avaus', vek(21)); await opeta('kA1', 'pintakosteus', vek(21)); }")
        r = await A.evaluate("() => Opit.kaikki().filter((r) => r.laji === 'kuva' && r.id.endsWith('_kA1')).map((r) => r.data.m)")
        check("korjattu menetelmä korvaa oman opin (yksi rivi)", r == ["pintakosteus"], r)
        # Tyhjennä omat kuvaopit
        await A.evaluate("Kuvatunnistus.tyhjenna()"); await A.wait_for_timeout(300)
        r = await A.evaluate("() => Opit.kaikki().filter((r) => r.laji === 'kuva' && r.id.endsWith('_kA1'))[0].deleted")
        check("omien kuvaoppien tyhjennys poistaa ne myös yhteisistä", r is True, r)
        # Asetus pois: ei jaeta eikä käytetä
        await A.evaluate("Asetukset.set('opit.jaa', false)")
        r = await A.evaluate("async () => ({ lisa: await Opit.lisaa('kuva', 'kA2', { m: 'avaus' }), muut: Opit.muidenOpit('kuva').length, arvio: Kuvatunnistus._omaArvio(vek(7, vek(1), 0.08)) })")
        check("Yhteiset opit pois: ei jaeta eikä käytetä", r["lisa"] is None and r["muut"] == 0 and r["arvio"] is None, r)
        await A.evaluate("Asetukset.set('opit.jaa', true)")

        # --- Osa 1b: taidot ja sanasto yhteisinä oppeina ---
        F = await puhelin(b, U, "Veera", errs); G = await puhelin(b, U, "Gustav", errs)
        kentta = await F.evaluate("""async () => {
          const f = { k: 'tuote' }, v = 'Testieriste X';
          await Taidot.tallenna(Taidot.tyhja({ nimi: 'Puun kosteus Veeran tapa', oletukset: [{ m: 'kalvopaksuus', k: f.k, v }], lyhenteet: [{ sana: 'hirsk', tarkoittaa: 'hirsikehikko' }] }));
          const om = Taidot.hae(Taidot.OMAT); om.lyhenteet = [{ sana: 'ppk', tarkoittaa: 'puupiikki' }]; om.oletukset = [{ m: 'kalvopaksuus', k: f.k, v: 'HENKILOKOHTAINEN' }]; await Taidot.tallenna(om);
          await Vocab.set('poikkeama', Vocab.lines('poikkeama').concat(['kurahtanut']).join(String.fromCharCode(10)));
          await new Promise((r) => setTimeout(r, 300)); return { k: f.k, v }; }""")
        r = await F.evaluate("() => Opit.kaikki().filter((r) => !r.deleted).map((r) => r.laji)")
        check("Veeran taidot ja sanasto yhteisissä opeissa", r.count("taito") == 2 and r.count("sanasto") == 1, r)
        n = await G.evaluate("(o) => Opit.tuo(o)", await F.evaluate("Opit.vie()"))
        r = await G.evaluate("""(kk) => { const tt = Taidot.tiimin(); const om = tt.find((t) => t.tiimi.alkup === Taidot.OMAT);
          const h = { id: 'hG', menetelma: 'kalvopaksuus', kentat: {}, auto: {} }; Taidot.oletukset(h);
          return { n: tt.length, omOletukset: om ? om.oletukset.length : -1, laaj: Taidot.laajenna('ppk ja hirsk'), arvo: h.kentat[kk.k], sana: Vocab.list('poikkeama').includes('kurahtanut') }; }""", kentta)
        check("tiimin taidot käytössä toisessa puhelimessa", r["n"] == 2 and r["laaj"] == "puupiikki ja hirsikehikko" and r["arvo"] == kentta["v"], r)
        check("Omat opit -taidosta ei jaeta henkilökohtaisia oletusarvoja", r["omOletukset"] == 0, r)
        check("tiimin sanastolisäys käytössä", r["sana"] is True, r)
        await G.goto(U + "#/taidot"); await G.wait_for_timeout(700)
        txt = await G.inner_text("main")
        await G.screenshot(path=OUT + "/k312_02_taidot.png", full_page=True)
        check("Taidot-näkymä: Tiimin taidot ja tekijä", "Tiimin taidot" in txt and "Veera" in txt, txt[-500:])
        await G.click('[data-a="tiimipaalla"] + span'); await G.wait_for_timeout(500)
        r = await G.evaluate("() => Taidot.laajenna('ppk ja hirsk')")
        check("tiimin taidon voi kytkeä pois omasta käytöstä", r in ("ppk ja hirsikehikko", "puupiikki ja hirsk"), r)
        tid = await G.evaluate("Taidot.tiimin().find((t) => t.tiimi.alkup !== Taidot.OMAT).id")
        await G.goto(U + "#/taidot/" + tid); await G.wait_for_timeout(600)
        await G.click('[data-a="kopioi"]'); await G.wait_for_timeout(700)
        r = await G.evaluate("(id) => ({ oma: Taidot.lista().some((t) => t.nimi === 'Puun kosteus Veeran tapa (kopio)'), tiimiPois: !Taidot.tiimin().find((t) => t.id === id).paalla, hash: location.hash })", tid)
        check("tiimin taidon kopio omaksi (alkuperäinen pois omasta käytöstä)", r["oma"] and r["tiimiPois"] and "/taidot/t_" in r["hash"], r)
        await G.goto(U + "#/sanasto"); await G.wait_for_timeout(700)
        txt = await G.evaluate("document.querySelector('main').textContent")   # listat ovat taitettuina
        check("Sanasto-näkymä: tiimin muutos näkyy", "Tiimiltä käytössä" in txt and "kurahtanut" in txt, "")
        sk = await G.evaluate("Opit.muidenOpit('sanasto')[0].laji + ':' + Opit.muidenOpit('sanasto')[0].id")
        await G.evaluate("(k) => Opit.piilota({ oppi: k }, 'väärä sana')", sk)
        r = await G.evaluate("() => Vocab.list('poikkeama').includes('kurahtanut')")
        check("piilotettu sanastomuutos ei ole käytössä", r is False, r)

        # --- Osa 2: pilvi. Kaksi puhelinta samalla tunnuksella (sama tutkija, eri puhelin) ---
        U2 = f"http://localhost:{P2}/index.html"
        D = await puhelin(b, U2, "Pilvi1", errs, kirjaudu=True); E = await puhelin(b, U2, "Pilvi2", errs, kirjaudu=True)
        await D.evaluate("async () => { await opeta('kD1', 'avaus', vek(31)); await Sync.run('testi'); }"); await D.wait_for_timeout(800)
        await E.evaluate("Sync.run('testi')"); await E.wait_for_timeout(1200)
        r = await E.evaluate("() => ({ n: Opit.muidenOpit('kuva').length, a: Kuvatunnistus._omaArvio(vek(8, vek(31), 0.08)) })")
        check("pilvi: toisen puhelimen oppi tuli SharePointin kautta ja on käytössä", r["n"] == 1 and r["a"] and r["a"]["id"] == "avaus", r)
        kD = await E.evaluate("Opit.muidenOpit('kuva')[0].laji + ':' + Opit.muidenOpit('kuva')[0].id")
        await E.evaluate("async (k) => { await Opit.piilota({ oppi: k }, 'pilvitesti'); await Sync.run('t'); }", kD); await E.wait_for_timeout(800)
        await D.evaluate("Sync.run('t')"); await D.wait_for_timeout(1200)
        r = await D.evaluate("() => Opit.piilotukset().length")
        check("pilvi: piilotus kulkee kaikille", r == 1, r)
        check("ei JS-virheitä", not errs, errs[:3])
        await b.close()

asyncio.run(main()); srv1.terminate(); srv2.terminate()
print("KAIKKI OK" if not fails else "VIRHEITÄ: " + ", ".join(fails)); sys.exit(1 if fails else 0)
