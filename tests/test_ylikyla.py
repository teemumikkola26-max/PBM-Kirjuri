"""Kenttäpalaute 4.12.2026 (Ylikylän monitoimitalo, katselmus): sanelusta tunnistus.
- "käytävään päin … käytävään nähden" ei siirrä paine-eromittausta käytävään (vertailukohta)
- "4-10 paskalia" = paine-ero 4...10 Pa (puheentunnistuksen "paskalia")
- "absoluuttinen kosteus 2,06" sisäilman kertamittaukseen
Ajo: python3 tests/test_ylikyla.py"""
import asyncio, subprocess, sys, time, os
from playwright.async_api import async_playwright
JUURI = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); P = 8797
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(P)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
fails = []
def check(n, c, i=""):
    print(("OK   " if c else "FAIL ") + n, i)
    if not c: fails.append(n)
SANELUT = [
    ("paine", "Käytävään päin tilaan noin 13 Pascalia ylipaineen plus 13 Pascalia käytävään nähden"),
    ("paine", "Tilassa c224 ilmoitettu poikkeavaa hajua. Paineero ulkovaipan yli vaihtelee noin neljän ja kymmenen paskalin välillä ollen ylipaineinen. Tila on siis noin 4-10 paskalia ylipaineinen suhteessa ulkoilma. Ulkoilmaan nähden"),
    ("sisailma", "Sisäilman lämpötila noin 20 astetta plussalla suhteellinen kosteus 12 absoluuttinen kosteus 2,06 G"),
]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await (await b.new_context(service_workers="block")).new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.add_init_script("localStorage.setItem('ks_tutkija','T')")
        await pg.goto(f"http://localhost:{P}/index.html"); await pg.wait_for_timeout(900)
        r = await pg.evaluate("""async (sanelut) => { const k = App.Model.newKohde({ nimi: 'Y' }); k.kerrokset = [{ id: 'e1', nimi: 'Kerros 1' }];
          k.tilat = [{ id: 'tc', kerrosId: 'e1', tunnus: 'C224', nimi: 'Perusopetus' }, { id: 'tk', kerrosId: 'e1', tunnus: '', nimi: 'Käytävä' }];
          await DB.put('kohteet', k); location.hash = '#/k/' + k.id; await new Promise((r) => setTimeout(r, 600));
          const out = [];
          for (const [m, s] of sanelut) { const h = App.Model.newHavainto(App.S.kohde, { tilaId: 'tc', menetelma: m === 'sisailma' ? m : null }); h.sijainti.kerrosId = 'e1'; h.sanelu = s; Auto.markCarried(h); await Auto.apply(h);
            out.push({ m: h.menetelma, tila: h.sijainti.tilaId, k: h.kentat }); }
          return out; }""", SANELUT)
        check("vertailukohta ei ole kirjauksen tila (käytävään päin/nähden)", r[0]["tila"] == "tc" and r[0]["k"].get("verrattuna") == "Käytävä" and r[0]["k"].get("paine") == "13", r[0])
        check("paine-ero vaihteluvälinä, 'paskalia' = Pa", r[1]["k"].get("paine") == "4...10" and r[1]["k"].get("verrattuna") == "Ulkoilma", r[1])
        check("absoluuttinen kosteus sisäilman kertamittaukseen", r[2]["k"].get("t") == "20" and r[2]["k"].get("rh") == "12" and r[2]["k"].get("ah") == "2,06", r[2])
        check("ei JS-virheitä", not errs, errs[:3])
        await b.close()
asyncio.run(main()); srv.terminate()
print("KAIKKI OK" if not fails else "VIRHEITÄ: " + ", ".join(fails)); sys.exit(1 if fails else 0)
