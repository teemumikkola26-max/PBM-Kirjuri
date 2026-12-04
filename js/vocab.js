/* =========================================================================
   vocab.js – muokattava sanasto

   Sanelun ja pohjakuvien tulkinnan sanalistat ovat tutkijan muokattavissa
   (Sanasto-sivu). Jokainen moduuli määrittelee listansa oletusarvoineen
   (Vocab.define), ja käyttää niitä Vocab.list-kutsulla. Muokattu lista
   tallennetaan laitteelle (asetukset/sanasto) ja korvaa oletuksen.
   Sanasto kulkee Vie menetelmät -tiedostossa, joten tiimi voi jakaa sen.
   K3.12: yhteiset opit. Oma muutos oletukseen (lisätyt ja poistetut rivit) jaetaan tiimille,
   ja muiden lisäykset tulevat omaan listaan. Muiden poistot koskevat vain listaa, jota et ole
   itse muokannut (oma muokattu lista voittaa). Piilotetut opit eivät vaikuta (Yhteiset opit).

   Listatyypit:
     words  yksi sana tai sanan alku riville ("kondens" osuu sanoihin
            kondenssi, kondensoitunut)
     map    "sana = arvo" riville ("pko = pintakosteus", "MH = Makuuhuone")
   Rivi, joka alkaa #-merkillä, on kommentti.
   ========================================================================= */
(function () {
  "use strict";
  const defs = new Map();       // key -> { title, help, type, defaults, group, options }
  let user = {};                // key -> [rivit]
  const listeners = [];
  const cache = new Map();

  function define(key, d) { defs.set(key, d); cache.delete(key); }
  const clean = (lines) => lines.map((l) => String(l).trim()).filter((l) => l && !l.startsWith("#"));
  function parse(d, lines) {
    if (d.type === "map") {
      return clean(lines).map((l) => {
        const i = l.indexOf("=");
        return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : null;
      }).filter((x) => x && x[0] && x[1]);
    }
    return clean(lines);
  }
  const toLines = (d, arr) => d.type === "map" ? arr.map((x) => x[0] + " = " + x[1]) : arr.slice();

  let cacheOpit = -1;
  const avainSana = (d, x) => String(d.type === "map" ? x[0] : x).toLowerCase();
  function list(key) {
    const ov = window.Opit ? Opit.versio : 0;
    if (ov !== cacheOpit) { cache.clear(); cacheOpit = ov; }
    if (cache.has(key)) return cache.get(key);
    const d = defs.get(key);
    if (!d) return [];
    let v = user[key] ? parse(d, user[key]) : d.defaults.slice();
    const muut = tiimilta(key);
    if (muut.length) {
      v = v.slice();
      muut.forEach((r) => {
        const lisa = parse(d, r.data.lisatyt || []), pois = parse(d, r.data.poistetut || []);
        lisa.forEach((x) => { if (!v.some((y) => avainSana(d, y) === avainSana(d, x))) v.push(x); });
        if (!user[key]) pois.forEach((x) => { const i = v.findIndex((y) => avainSana(d, y) === avainSana(d, x)); if (i >= 0) v.splice(i, 1); });
      });
    }
    cache.set(key, v);
    return v;
  }
  /* Muiden sanastomuutokset tälle listalle (vanhin ensin) */
  function tiimilta(key) {
    if (!window.Opit || !Opit.paalla()) return [];
    return Opit.muidenOpit("sanasto").filter((r) => r.data && r.data.key === key).sort((a, b) => (a.data.aika || 0) - (b.data.aika || 0));
  }
  /* Oma muutos oletukseen yhteisiin oppeihin */
  function jaa(key) {
    if (!window.Opit) return;
    const d = defs.get(key);
    if (!d) return;
    const oma = user[key] ? clean(user[key]) : null;
    if (!oma) { Opit.poista("sanasto", key).catch(() => {}); return; }
    const oletus = clean(toLines(d, d.defaults)), n = (l) => l.replace(/\s*=\s*/, " = ").toLowerCase();
    const on = new Set(oma.map(n)), ov = new Set(oletus.map(n));
    const lisatyt = oma.filter((l) => !ov.has(n(l))), poistetut = oletus.filter((l) => !on.has(n(l)));
    if (!lisatyt.length && !poistetut.length) { Opit.poista("sanasto", key).catch(() => {}); return; }
    Opit.lisaa("sanasto", key, { key, otsikko: d.title || key, lisatyt, poistetut }).catch(() => {});
  }
  function lines(key) { const d = defs.get(key); return user[key] ? user[key].slice() : toLines(d, d.defaults); }
  function edited(key) { return !!user[key]; }
  function changed() { cache.clear(); listeners.forEach((f) => { try { f(); } catch (e) { console.warn(e); } }); }

  async function load() {
    try { const r = await DB.get("asetukset", "sanasto"); user = (r && r.listat) || {}; } catch (e) { user = {}; }
    changed();
    // K3.12: ennen yhteisiä oppeja muokatut listat jaetaan kerran
    if (window.Opit && Opit.paalla()) for (const k of Object.keys(user)) { try { if (defs.has(k) && !(await Opit.oma("sanasto", k))) jaa(k); } catch (e) { /* ohita */ } }
  }
  async function save() { await DB.put("asetukset", { id: "sanasto", listat: user, muokattu: Date.now() }); }
  async function set(key, text) {
    const d = defs.get(key);
    const ls = String(text).split("\n");
    // sama kuin oletus -> ei tallenneta muokkauksena
    if (clean(ls).join("\n") === clean(toLines(d, d.defaults)).join("\n")) delete user[key];
    else user[key] = ls;
    changed(); await save(); jaa(key);
  }
  async function reset(key) { delete user[key]; changed(); await save(); jaa(key); }
  function onChange(f) { listeners.push(f); }
  function all() { return Array.from(defs.entries()).map(([key, d]) => Object.assign({ key }, d)); }
  function exportAll() { return JSON.parse(JSON.stringify(user)); }
  async function importAll(x) {
    if (!x) return;
    Object.keys(x).forEach((k) => { if (Array.isArray(x[k])) user[k] = x[k].slice(); });
    changed(); await save();
    Object.keys(x).forEach((k) => { if (defs.has(k)) jaa(k); });
  }

  // Tiimin sanastomuutokset tulivat tai piilotettiin: listojen käyttäjät rakentavat tulkintansa uudelleen
  let tiimiAllekirjoitus = "";
  if (window.Opit) Opit.onChange(() => {
    const a = Opit.muidenOpit("sanasto").map((r) => r.id + "@" + r.data.aika).sort().join("|");
    if (a !== tiimiAllekirjoitus) { tiimiAllekirjoitus = a; changed(); }
  });
  window.Vocab = { define, list, lines, edited, set, reset, load, onChange, all, exportAll, importAll, parse, tiimilta };
})();
