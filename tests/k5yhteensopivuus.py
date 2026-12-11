"""K5.0: vanhojen testien yhteensopivuus uuden kameran kanssa.
K5:n kamerassa kirjoitus- ja Valmis-toiminnot ovat palkissa ja kirjauksen ikkunassa. Vanhat testit kirjoittavat suoraan
kameran tekstikenttään ([data-text]) ja painavat Valmis ([data-c=valmis]); molemmat ovat yhä olemassa piilotettuina, ja
tämä apu ohjaa niihin. Uuden käyttöliittymän testit ovat test_k50.py:ssä."""

PIILO = {"[data-c=valmis]", '[data-c="valmis"]', "[data-c=galleria]"}
VAIHDA = {"[data-mode=yk]": "[data-tyyppi=yk]", '[data-mode="yk"]': "[data-tyyppi=yk]",
          "[data-mode=laite]": "[data-tyyppi=laite]", '[data-mode="laite"]': "[data-tyyppi=laite]"}


def asenna(pg):
    fill0, click0 = pg.fill, pg.click

    async def fill(sel, val, **kw):
        if sel == "[data-text]":
            return await pg.evaluate("""(v) => { const t = document.querySelector('[data-text]'); t.value = v;
              t.dispatchEvent(new Event('input', { bubbles: true })); }""", val)
        return await fill0(sel, val, **kw)

    async def click(sel, **kw):
        sel = VAIHDA.get(sel, sel)
        if sel in PIILO:
            await pg.wait_for_selector(sel, state="attached", timeout=kw.get("timeout", 30000))
            return await pg.evaluate("(s) => document.querySelector(s).click()", sel)
        return await click0(sel, **kw)

    pg.fill, pg.click = fill, click
    return pg
