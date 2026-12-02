"""Menetelmän tunnistuksen mittaus (K3.8). Aineisto: tests/data/sanelut.json.
Tulos: oikein (asetettu varmana), kysytty (oikea kahden ehdotuksen joukossa), väärin (väärä asetettu varmana),
tyhjä (ei mitään). Tavoite: oikein + kysytty >= 95 %, väärin <= 2 %.
Ajo: python3 tests/test_tunnistus.py [-v]"""
import asyncio, subprocess, sys, time, os, json
from collections import defaultdict
from playwright.async_api import async_playwright
T = os.path.dirname(os.path.abspath(__file__)); JUURI = os.path.dirname(T)
TIED = next((a for a in sys.argv[1:] if a.endswith(".json")), T + "/data/sanelut.json")
D = json.load(open(TIED, encoding="utf-8"))["sanelut"]
P = 8786
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(P)], cwd=JUURI, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
JS = """(D)=>D.map(([o,g,t])=>{
  const A=Auto._detect;
  if (window.Seuranta && Seuranta.onSeuranta(t)) return [o,g,t,{id:'seuranta',varma:true,ehdokkaat:[]}];
  const r = A.arvioMenetelma ? A.arvioMenetelma(A.norm(t), null) : {id:A.detectMethod(A.norm(t)), varma:true, ehdokkaat:[]};
  return [o,g,t,r];
})"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page()
        await pg.goto(f"http://localhost:{P}/index.html"); await pg.wait_for_timeout(1500)
        res = await pg.evaluate(JS, D); await b.close()
    srv.terminate()
    tot = defaultdict(int); ryh = defaultdict(lambda: defaultdict(int)); virheet = []
    for o, g, t, r in res:
        eh = [e["id"] for e in (r.get("ehdokkaat") or [])][:2]
        if r.get("varma") and r.get("id"):
            k = "oikein" if r["id"] == o else "väärin"
        elif o and o in eh: k = "kysytty"
        elif o is None: k = "oikein" if not eh else "kysytty"
        else: k = "tyhjä" if not eh else "väärä ehdotus"
        tot[k] += 1; ryh[g][k] += 1
        if k not in ("oikein",): virheet.append((k, g, t, o, r.get("id"), eh))
    n = len(res)
    for g in sorted(ryh): print(g, dict(ryh[g]))
    hyva = tot["oikein"] + tot["kysytty"]
    print(f"\nYHTEENSÄ {n}: oikein {tot['oikein']}, kysytty {tot['kysytty']}, väärin {tot['väärin']}, väärä ehdotus {tot['väärä ehdotus']}, tyhjä {tot['tyhjä']}")
    print(f"oikein tai kysytty {100*hyva/n:.1f} %  (tavoite >= 95 %), väärin {100*tot['väärin']/n:.1f} %  (tavoite <= 2 %)")
    if "-v" in sys.argv or True:
        for k, g, t, o, i, eh in virheet:
            if k != "kysytty" or "-v" in sys.argv: print(f"  {k:13} [{g}] {t!r}: odotettu {o}, saatiin {i} {eh}")
    ok = hyva / n >= 0.95 and tot["väärin"] / n <= 0.02
    print("\nKAIKKI OK" if ok else "\nFAILS ['tavoite ei täyty']")
asyncio.run(main())
