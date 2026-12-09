/* =========================================================================
   fieldfill.js – sanelusta suoraan menetelmän kenttiin

   Tutkija sanoo esimerkiksi:
     "RH-mittaus porareiästä, Vaisala HM40, tasaantumisaika kolme vuorokautta.
      30 millissä 78 prosenttia 21,5 astetta, rinnakkainen 79 prosenttia.
      70 millissä 84 prosenttia 21,3 astetta. Huoneilma 32 prosenttia 22 astetta."
   ja kentät täyttyvät: mittalaite, tasaantumisaika 72 h, mittausrivit
   syvyyksittäin ja ympäröivät olosuhteet.

   Periaatteet (samat kuin autofill.js):
     - Arvo merkitään sanelusta tunnistetuksi (h.auto["k:" + kenttä] = "sanelu"),
       ja se näkyy kortissa merkinnällä "sanelusta". ZIP-paketti kertoo sen.
     - Tutkijan itse kirjoittamaa tai muokkaamaa arvoa ei muuteta.
     - Sanelusta tehdyt taulukon rivit (row._sanelu) luodaan uudelleen, kun
       sanelu muuttuu. Kun tutkija muokkaa tai poistaa yhdenkin niistä,
       taulukko on hänen ja sanelu ei enää muuta sitä.
     - Kentät tunnistetaan avainsanoista ja yksiköistä, joten myös itse lisätyt
       menetelmät toimivat (kentän nimi ja yksikkö riittävät).
   ========================================================================= */
(function () {
  "use strict";

  /* ---------- Numerot puheesta ---------- */
  const ONES = { nolla: 0, yksi: 1, kaksi: 2, kolme: 3, neljä: 4, viisi: 5, kuusi: 6, seitsemän: 7, kahdeksan: 8, yhdeksän: 9 };
  const ONE_RE = "(nolla|yksi|kaksi|kolme|neljä|viisi|kuusi|seitsemän|kahdeksan|yhdeksän)";
  function wordNum(w) {
    // kaksikymmentäkolme, satakaksikymmentä, viisitoista, kymmenen
    let m, n = 0, s = w;
    if ((m = s.match(new RegExp("^" + ONE_RE + "?sataa?"))) ) { n += 100 * (m[1] ? ONES[m[1]] : 1); s = s.slice(m[0].length); }
    if ((m = s.match(new RegExp("^" + ONE_RE + "kymmentä")))) { n += 10 * ONES[m[1]]; s = s.slice(m[0].length); }
    else if ((m = s.match(new RegExp("^" + ONE_RE + "toista$")))) { n += 10 + ONES[m[1]]; s = ""; }
    else if (s.startsWith("kymmenen")) { n += 10; s = s.slice(8); }
    if (s && ONES[s] != null) { n += ONES[s]; s = ""; }
    return s ? null : (w === "nolla" ? 0 : n || null);
  }
  function prep(text) {
    let t = " " + String(text || "").toLowerCase().replace(/[–—]/g, "-") + " ";
    t = t.replace(/[a-zåäö]+/g, (w) => { const v = wordNum(w); return v != null ? String(v) : w; });
    t = t.replace(/(\d+) ?pilkku ?(\d+)/g, "$1,$2");          // "21 pilkku 5" -> 21,5
    t = t.replace(/(\d+) ?ja puoli/g, (m0, a) => a + ",5");
    t = t.replace(/\bpuoli\b/g, "0,5");
    t = t.replace(/(miinus|pakkasta) ?(\d)/g, "-$2");
    return t;
  }
  const NUM = "(-?\\d+(?:[,.]\\d+)?)";
  const toNum = (s) => s.replace(".", ",");

  /* ---------- Yksiköt ---------- */
  const UNIT_RE = {
    "%": "(?:%|prosentti[a]?|prosentin|prosentissa|rh(?!\\s?-?\\d))",   // K4: "30 RH 75": RH on seuraavan luvun avainsana
    "°C": "(?:°c|°|astetta|aste|asteen|celsiusta)",
    "mm": "(?:mm|millimetri[äa]?|millimetrin|millimetrissä|milli[äa]?|millin|millissä|milliä)",
    "cm": "(?:cm|senttimetri[äa]?|senttiä|sentin|sentissä)",
    "Pa": "(?:pa|pascali[a]?|pascalin|paskali[a]?|paskalin)",   // puheentunnistus kirjoittaa usein "paskalia"
    "g/m³": "(?:g\\/m3|g\\/m³|grammaa?(?: kuutiossa| kuutiometrissä| kuutioon| per kuutio)?)",
    "h": "(?:h|tunti[a]?|tunnin|tuntia)",
    "vrk": "(?:vrk|vuorokau[a-zä]*|päivä[äa]?|päivää)",
    "min": "(?:min|minuutti[a]?|minuutin|minuuttia|minsa?a?)",
    "m": "(?:m|metri[äa]?|metrin)"
  };

  /* K4: kirjauksen tunnus ilman avainsanaa. vali = välilyönti sallittu ("RA 2"), kiinni = vain yhteen kirjoitettu ("RH1"). */
  const TUNNUS_ETU = {
    rh: { vali: [], kiinni: ["rh", "m", "p"] },
    avaus: { vali: ["ra"], kiinni: [] },
    merkkiaine: { vali: ["mak"], kiinni: [] },
    viilto: { vali: ["vm"], kiinni: [] },
    hetkkost: { vali: ["hm"], kiinni: ["rh"] },
    vetokoe: { vali: ["mp", "vk"], kiinni: [] },
    nayte: { vali: ["mik"], kiinni: [] },
  };

  /* ---------- Sanasto ---------- */
  const DEVICES_DEF = [
    "GANN Hydromette BL-E", "GANN BL Compact RH-T Flex", "GANN BL Compact", "Hydrotest LG3", "Protimeter Digital mini", "FLIR E75", "TSI DP-Calc", "DP-Calc", "Inficon Sensistor XRS9012", "Sensistor XRS9012", "Sensistor", "MIRAN DLS",
    "vaisala hm40", "vaisala hm42", "vaisala hm45", "vaisala hmp40s", "vaisala hmp40", "vaisala hm70", "vaisala shm40", "vaisala",
    "gann hydromette bl compact", "gann hydromette rt 600", "gann hydromette", "gann rtu 600", "gann", "hydromette",
    "tramex cme5", "tramex cme4", "tramex", "protimeter mms3", "protimeter mms2", "protimeter", "trotec t660", "trotec t610", "trotec",
    "testo 605", "testo 635", "testo 610", "testo 440", "testo 510", "testo", "flir e8", "flir e6", "flir e96", "flir t540", "flir c5", "flir",
    "hikmicro", "seek thermal", "fluke ti", "fluke", "humidcheck", "rotronic", "hioki", "kimo", "tsi", "swema", "ttm", "brennenstuhl"
  ];
  const MATERIALS_DEF = [
    "puhallusvilla", "tuulensuojavilla", "runkovilla", "harvalaudoitus", "aluskate", "pintalaatta", "kaksoislaatta", "lankkulattia", "silikoni", "mikrotiivistesauma", "saumalaasti", "kumibitumi", "solumuovi", "turve", "olkisavi",
    "mineraalivilla", "lasivilla", "kivivilla", "eristevilla", "puukuitueriste", "puukuitulevy", "huokoinen puukuitulevy", "tuulensuojalevy", "kuitulevy",
    "sahanpuru", "kutterinlastu", "purueriste", "kevytsora", "styrox", "eps", "xps", "polyuretaani", "pur", "korkki",
    "kipsilevy", "lastulevy", "muovi", "vaneri", "osb", "lauta", "puu", "rakennuspaperi", "bitumihuopa", "bitumi", "kattohuopa", "muovikalvo", "höyrynsulku", "filtti",
    "betoni", "pintabetoni", "kevytbetoni", "siporex", "tiili", "harkko", "laasti", "tasoite", "pintatasoite", "rappaus", "kalkkirappaus",
    "muovimatto", "linoleum", "parketti", "laminaatti", "lautalattia", "kokolattiamatto", "korkkimatto", "laatta", "klinkkeri", "vedeneriste", "mattoliima", "liima",
    "tapetti", "maali", "kuitulevy", "hiekka", "sora", "täyttösora", "salaojasora", "maa"
  ];
  const lower = (a) => a.map((x) => String(x).toLowerCase().trim()).filter(Boolean);
  const byLen = (a) => a.slice().sort((x, y) => y.length - x.length);
  let DEVICES = [], MATERIALS = [], AINEET = [];
  const AINEET_DEF = [["typpived", "Typpivety"], ["typpivety", "Typpivety"], ["forming", "Formingkaasu"], ["helium", "Helium"], ["rikkiheksafluorid", "Rikkiheksafluoridi (SF6)"], ["sf6", "Rikkiheksafluoridi (SF6)"], ["merkkisav", "Merkkisavu"], ["savu", "Merkkisavu"]];
  Vocab.define("laitteet", { group: "Sanelu: menetelmän kentät", title: "Mittalaitteet", type: "words", defaults: DEVICES_DEF,
    help: "Laitenimet, jotka tunnistetaan sanelusta Mittalaite-kenttään. Pidempi nimi voittaa (\"gann hydromette bl-e\" ennen \"gann\")." });
  Vocab.define("materiaalit", { group: "Sanelu: menetelmän kentät", title: "Materiaalit", type: "words", defaults: MATERIALS_DEF,
    help: "Materiaalit Materiaali- ja Rakennekerrokset-kenttiin. Sana on sanan alku: \"betoni\" osuu sanaan betonilaatta." });
  Vocab.define("merkkiaineet", { group: "Sanelu: menetelmän kentät", title: "Merkkiaineet", type: "map", defaults: AINEET_DEF,
    help: "sana = merkkiaine, joka kirjataan Merkkiaine-kenttään." });
  function rebuild() {
    // Laitenimi kirjataan sanaston kirjoitusasussa (GANN Hydromette BL-E); pienillä kirjoitettu muotoillaan
    DEVICES = byLen(Vocab.list("laitteet").map((x) => String(x).trim()).filter(Boolean));
    MATERIALS = lower(Vocab.list("materiaalit"));
    AINEET = Vocab.list("merkkiaineet").map(([w, v]) => [w.toLowerCase(), v]);
  }
  rebuild();
  Vocab.onChange(rebuild);
  // Kenttäkohtaiset avainsanat (kentän tunnus -> sanat). Itse lisätyt kentät saavat sanansa nimestään.
  const FIELD_WORDS = {
    laite: ["mittalaite", "mittari", "mittarilla", "laite", "laitteella", "kamera", "kameralla", "mitattiin laitteella"],
    tasaantuminen: ["tasaantumisaika", "tasaantumis", "tasaantui", "tasaantunut", "tasaantuneet", "tasaantua", "tasaantumisen"],
    arvo: ["pko-arvo", "pko", "pintakosteusarvo", "lukema", "lukemat", "arvo", "näyttää", "näytti", "havaintokohda", "havaintokohdassa", "mittauskohda"],
    vertailu: ["vertailu", "vertailuarvo", "vertailukoh", "vertailupiste", "referenssi", "kuivalla kohdalla", "kuivassa kohdassa", "kuivan kohdan"],
    t_sisa: ["sisälämpötila", "sisälämpö", "sisällä", "sisäilma", "sisätila"],
    t_ulko: ["ulkolämpötila", "ulkolämpö", "ulkona", "ulkoilma"],
    paine: ["painesuhde", "paine-ero", "paine ero", "paineero", "alipaine", "ylipaine", "paine"],
    aine: ["merkkiaineena", "merkkiaineella", "merkkiaineeksi", "merkkikaasuna", "merkkikaasulla"],
    injektointi: ["injektointikohta", "injektoitiin", "injektointi", "syöttökohta", "syötettiin rakenteeseen"],
    materiaali: ["materiaali", "materiaalista", "materiaalina", "näytemateriaali"],
    jakso: ["jakso", "tarkastelujakso", "mittausjakso"],
    kerrokset: ["rakennekerrokset", "kerrokset", "rakenne sisältä", "sisältä ulos", "rakenteen kerrokset"]
  };
  const SELECT_WORDS = {
    tyyppi: [["mikrobi", "Mikrobi, materiaali"], ["home", "Mikrobi, materiaali"], ["kuitu", "Kuitu"], ["mineraalikuitu", "Kuitu"],
      ["asbesti", "Haitta-aine"], ["pah", "Haitta-aine"], ["pcb", "Haitta-aine"], ["lyijy", "Haitta-aine"], ["haitta-aine", "Haitta-aine"], ["voc", "VOC"], ["emissio", "VOC"]],
    tulos: [["ei merkkiainevuoto", "Ei vuotoa"], ["ei havaittu merkkiainevuoto", "Ei vuotoa"], ["merkkiainevuotoja ei", "Ei vuotoa"], ["merkkiainevuoto", "Vuotoa havaittu"], ["ei vuotoa", "Ei vuotoa"], ["vuotoa ei", "Ei vuotoa"], ["ei havaittu vuoto", "Ei vuotoa"], ["vuotoa havaittiin", "Vuotoa havaittu"], ["vuoto havaittiin", "Vuotoa havaittu"], ["vuotaa", "Vuotoa havaittu"], ["vuotoa", "Vuotoa havaittu"]],
    asteikko: [["vertailuarvo", "Vertailuarvo"], ["vertailuasteikko", "Vertailuarvo"], ["puun kosteus", "% (puu)"], ["puuprosentti", "% (puu)"], ["laitteen asteikko", "Laitteen asteikko"], ["yksikköä", "Laitteen asteikko"], ["digit", "Laitteen asteikko"]]
  };
  const AMBIENT = /(?:^|\s)(olosuhte|olosuhde|huoneilma|sisäilma|ympäröivä|ympäristö|huoneen ilma|tilan ilma|vertailuolosuh)/;

  const stemOf = (label) => String(label || "").toLowerCase().split(/[\s,/()]+/).filter((w) => w.length >= 3)[0] || "";
  // Kentän tunnistussanat: menetelmäeditorissa kentälle annetut, oletukset tai kentän nimen alku
  const wordsFor = (f) => {
    if (Array.isArray(f.sanat) && f.sanat.length) return lower(f.sanat);
    return (FIELD_WORDS[f.k] || []).concat(stemOf(f.l) && !FIELD_WORDS[f.k] ? [stemOf(f.l).slice(0, Math.max(4, stemOf(f.l).length - 2))] : []);
  };
  const wre = (w) => "(?:^|[\\s,.;:])" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[a-zåäö-]*";

  /* Numero avainsanan jälkeen (enintään muutama sana välissä), valinnaisella yksiköllä */
  function numAfter(t, words, unit) {
    const u = unit && UNIT_RE[unit] ? "(?:\\s?(" + UNIT_RE[unit] + "|" + (unit === "h" ? UNIT_RE.vrk + "|" + UNIT_RE.min : "x") + "))?" : "(?:\\s?([a-zåäö%°]+))?";
    for (const w of words) {
      const re = new RegExp(wre(w) + "(?:\\s+[a-zåäö]+){0,3}?\\s+(?:on\\s+|oli\\s+|noin\\s+|n\\.\\s?)?" + NUM + u, "u");
      const m = t.match(re);
      if (m) return { v: m[1], u: m[2] || "" };
    }
    return null;
  }
  function phraseAfter(t, words, maxWords) {
    for (const w of words) {
      const re = new RegExp(wre(w) + "(?:na|lla|ksi)?\\s*(?:on|oli|:)?\\s+([^.;,\\n]{2,80})", "u");
      const m = t.match(re);
      if (m) {
        const ph = m[1].trim().split(/\s+/).slice(0, maxWords || 4).join(" ");
        if (ph && !/^\d/.test(ph)) return ph;
      }
    }
    return null;
  }
  const titleDevice = (s) => s.split(" ").map((w) => /\d/.test(w) || w.length <= 3 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

  /* Tarkistuslistan valinta: haetaan lauseenosasta, jossa kentän sana on ("saumoissa rakoja",
     "kaadot riittävät", "ei tulvakynnystä"). Näin yhdessä sanelussa voi kuitata monta kohtaa. */
  function selectInClauses(f, t) {
    const ws = f.kaikkialla ? [] : wordsFor(f);       // kaikkialla: valinnan sana riittää (esim. "mikrobi-ilmanäyte")
    const clauses = String(t).split(/[.,;:!?]|\s(?:ja|sekä|mutta)\s/);
    for (const c of clauses) {
      const cc = " " + c.trim() + " ";
      // "ylipainemitta&nestemää": kaikkien osien pitää olla lauseessa
      if (ws.length && !ws.some((w) => w.split("&").every((p) => new RegExp(wre(p.trim()), "u").test(cc)))) continue;
      for (const [w, o] of f.ow) if ((f.o || []).includes(o) && new RegExp(wre(w), "u").test(cc)) return o;
    }
    return null;
  }
  /* Märkätilan tyyppi tilan nimestä: "KH", "Kylpyhuone", "S", "Sauna", "WC", "K" */
  const TILA_KOODIT = { ph: "Pesuhuone", kh: "Pesuhuone", pesuhuone: "Pesuhuone", kylpyhuone: "Pesuhuone", s: "Sauna", sauna: "Sauna", löylyhuone: "Sauna",
    wc: "Erillinen WC", "erillinen wc": "Erillinen WC", k: "Keittiö", kt: "Keittiö", ke: "Keittiö", keittiö: "Keittiö", keittokomero: "Keittiö", tupakeittiö: "Keittiö", avokeittiö: "Keittiö" };
  function fromRoom(f, h, Model) {
    const r = h.sijainti && h.sijainti.tilaId && Model.tila(h.sijainti.tilaId);
    if (!r) return null;
    for (const n of [r.nimi, String(r.tunnus || "").split(/\s+/).pop()]) {
      const v = TILA_KOODIT[String(n || "").toLowerCase().replace(/\d+$/, "").trim()];
      if (v && (f.o || []).includes(v)) return v;
    }
    return f.ow ? selectInClauses(Object.assign({}, f, { sanat: [] }), " " + String(r.nimi || "").toLowerCase() + " ") : null;
  }
  /* Asunnon tunnus: sanelusta ("asunto B 12", "huoneistossa 5") tai tilan tunnuksen alusta ("A1 KH") */
  function asunto(h, t, Model) {
    const m = String(t).match(/(?:^|\s)(?:asun[a-zåäö]*|huoneisto[a-zåäö]*|as\.?)\s+([a-zåäö]{0,2})\s?(\d{1,3})(?![0-9])/u);
    if (m) return (m[1] + m[2]).toUpperCase();
    const r = h.sijainti && h.sijainti.tilaId && Model.tila(h.sijainti.tilaId);
    const a = r && String(r.tunnus || "").match(/^([A-ZÅÄÖ]{1,2}\s?\d{1,3})\s+\S/u);
    return a ? a[1].replace(/\s+/g, "") : null;
  }

  /* ---------- Yksittäiset kentät ---------- */
  function scalarValue(f, t, h0) {
    if (f.t === "calc") return null;
    // Kellonaika: "aloitusaika 9.15", "pumppu käynnistettiin kello 9 15"
    if (f.t === "time") {
      for (const w of wordsFor(f)) {
        const m = t.match(new RegExp(wre(w) + "(?:\\s+[a-zåäö]+){0,3}?\\s+(?:klo\\.?\\s*|kello\\s*)?(\\d{1,2})(?:[.:,]|\\s)(\\d{2})(?!\\d)", "u"));
        if (m && +m[1] < 24 && +m[2] < 60) return m[1].padStart(2, "0") + ":" + m[2];
      }
      return null;
    }
    // Monivalinta: kaikki mainitut vaihtoehdot ("M2- ja DG18-maljat")
    if (f.t === "multi") {
      const found = [];
      (f.ow || (f.o || []).map((o) => [o.toLowerCase(), o])).forEach(([w, o]) => { if ((f.o || []).includes(o) && !found.includes(o) && new RegExp(wre(w), "u").test(t)) found.push(o); });
      return found.length ? found.sort((a, b) => f.o.indexOf(a) - f.o.indexOf(b)).join("; ") : null;
    }
    // Tunniste numeroineen: "näyteputki 12345", "pumppu VC2", "kenttänolla 12346"
    if (f.koodi) {
      for (const w of wordsFor(f)) {
        const m = t.match(new RegExp(wre(w) + "(?:\\s+(?:on|oli|numero|numerolla|nro|tunnus|koodi))*\\s+([a-zåäö]{0,4}-?\\d[a-zåäö0-9-]*(?:\\s\\d{3}(?![0-9,]))*)", "u"));
        if (m) return m[1].replace(/\s/g, "").toUpperCase();   // K3.18: "103 868 683" -> 103868683
      }
      return null;
    }
    if (f.t === "num") {
      // Paine-ero vaihteluvälinä ("4-10 pascalia", "4…10 Pa"), myös ilman avainsanaa juuri ennen lukua
      // (Teemu 4.12.2026: "tila on noin 4-10 paskalia ylipaineinen"). Yksittäinen Pa-lukema ilman avainsanaa vain, jos se on ainoa.
      if (f.u === "Pa" && f.k === "paine") {
        const yks = "\\s?(?:" + UNIT_RE.Pa + ")(?![a-zåäö])";
        // K3.18: "112 miinus 8 pascalia" (prep: "112 -8") ei ole väli: viiva kiinni luvussa ja välilyönti ennen on etumerkki
        const rv = t.match(new RegExp(NUM + "(?:\\s?(?:\\.\\.\\.|…|ja)\\s?|[-–]|\\s[-–]\\s)" + NUM + yks, "u"));
        // K3.18: "alipaineinen" ilman etumerkkiä = miinusmerkkinen painesuhde (mitattava tila on alipaineinen)
        const ali = /alipain/.test(t) && !/ylipain/.test(t);
        const etu = (v) => (ali && !/^-/.test(v) && v !== "0" ? "-" + v : v);
        if (rv) return etu(toNum(rv[1])) + "..." + etu(toNum(rv[2]));
        // Pa-yksikköinen luku ennen avainsanahakua: "paine-ero laboratorio 113 … miinus 8 pascalia" ei ole 113
        const kaikki = Array.from(t.matchAll(new RegExp("(?:^|\\s)" + NUM + yks, "gu"))).map((x) => toNum(x[1]));
        if (new Set(kaikki).size === 1) return etu(kaikki[0]);
        const r0 = numAfter(t, wordsFor(f), f.u);
        // K3.21: "paine-ero käytävään 112 nähden": ilman yksikköä luku ennen sanaa nähden/verrattuna on vertailutila, ei lukema
        const vertailutila = (v) => new RegExp("(?:^|\\s)" + v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s+(?:nähden|verrattuna)(?![a-zåäö])", "u").test(t);
        if (r0 && !r0.u && vertailutila(r0.v)) {
          const j = t.match(new RegExp("(?:nähden|verrattuna)\\s+(?:on\\s+|oli\\s+|noin\\s+)+" + NUM + "(?!\\s?(?:[a-zåäö]))", "u"));   // "… 112 nähden on miinus 3"
          return j ? etu(toNum(j[1])) : null;
        }
        if (r0 && !(r0.u && !new RegExp("^" + UNIT_RE.Pa).test(r0.u) && kaikki.length)) return etu(toNum(r0.v));
      }
      let r = numAfter(t, wordsFor(f), f.u);
      // pintakosteuden lukema ilman avainsanaa: "120 yksikköä" (vertailukohta mainitaan erikseen)
      if (!r && f.k === "arvo") { const y = t.match(new RegExp(NUM + "\\s?(?:yksikkö|digit)", "u")); if (y) r = { v: y[1], u: "" }; }
      if (!r) return null;
      let v = r.v;
      if (f.u === "h" && /^(vrk|vuorokau|päiv)/.test(r.u)) v = toNum(String(Math.round(parseFloat(v.replace(",", ".")) * 24 * 10) / 10));
      // K3.6: minuutit tunneiksi ("tasaantumisaika 20 min" = 0,33 h, ei 20 h)
      if (f.u === "h" && /^min/.test(r.u)) v = String(Math.round(parseFloat(v.replace(",", ".")) / 60 * 100) / 100).replace(".", ",");
      if (f.u === "mm" && /^(cm|sentti|senti)/.test(r.u)) v = toNum(String(parseFloat(v.replace(",", ".")) * 10));
      return toNum(v);
    }
    if (f.t === "select" && f.ow) return selectInClauses(f, t);
    if (f.t === "select") {
      const list = SELECT_WORDS[f.k] || (f.o || []).map((o) => [o.toLowerCase(), o]);
      for (const [w, o] of list) if ((f.o || []).includes(o) && new RegExp(wre(w), "u").test(t)) return o;
      return null;
    }
    if (f.k === "laite") {
      const D = DEVICES.find((x) => new RegExp(wre(x.toLowerCase()) + (/\d$/.test(x) ? "(?![0-9])" : ""), "u").test(t));
      if (D) {
        const d = D.toLowerCase(), own = D !== d;
        // tarkenna mallilla, jos sanelussa on laitenimen perässä malli (esim. "testo 635-2")
        const m = t.match(new RegExp(wre(d) + "(?:\\s?([a-z]{0,3}-?\\d{2,4}[a-z0-9-]*))?", "u"));
        const model = m && m[1] && !d.match(/\d/) ? " " + m[1].toUpperCase() : "";
        return ((own ? D : titleDevice(d)) + model).trim();
      }
      const ph = phraseAfter(t, wordsFor(f), 3);
      return ph ? titleDevice(ph) : null;
    }
    if (f.k === "materiaali") {
      const mm = MATERIALS.map((x) => ({ x, i: t.search(new RegExp(wre(x) + "(?![a-zåäö])", "u")) })).filter((o) => o.i >= 0).sort((a, b) => a.i - b.i || b.x.length - a.x.length)[0];
      if (mm) return mm.x.charAt(0).toUpperCase() + mm.x.slice(1);
      return phraseAfter(t, wordsFor(f), 3);
    }
    if (f.k === "aine") {
      const k = AINEET.find(([x]) => new RegExp(wre(x), "u").test(t));
      if (k) return k[1];
      return phraseAfter(t, wordsFor(f), 2);
    }
    if (f.k === "kerrokset") {
      // materiaalit järjestyksessä paksuuksineen: "muovimatto, tasoite 5 mm, betoni 80 mm"
      const found = [];
      const re = new RegExp("(?:(\\d+(?:,\\d+)?)\\s?" + UNIT_RE.mm + "\\s+)?(" + MATERIALS.slice().sort((a, b) => b.length - a.length).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")[a-zåäö]*(?:\\s+(\\d{1,3}(?:,\\d+)?)(?:\\s?" + UNIT_RE.mm + "|(?![\\d%°]|\\s?(?:%|°|astee|astet|prosent|pa(?![a-zåäö])|pascal|cm|metri|kpl|kappale))))?", "gu");   // K3.21: "mineraalivilla 150" = 150 mm
      let m;
      while ((m = re.exec(t))) {
        const th = m[1] || m[3];
        const name = m[2];
        if (found.length && found[found.length - 1].startsWith(name)) continue;
        found.push(name + (th ? " " + th + " mm" : ""));
      }
      if (found.length >= 2) return found.join(", ");
      return phraseAfter(t, wordsFor(f), 12);
    }
    if (f.k === "tunnus") {
      const m = t.match(/(?:mittaus)?pis[a-zäö]*\s+([a-zåäö]{1,3}\s?\d{1,3})\b|(?:avau[a-zäö]*|näyt[a-zäö]*|koe|kokeen)\s+([a-zåäö]{1,3}\s?\d{1,3})\b/u);
      let v = m && (m[1] || m[2]);
      // K4: tunnus ilman avainsanaa ("…, RH1", "RA2 avattiin …"): menetelmän tyypilliset etuliitteet.
      // "RH" ja "M" vain ilman väliä, koska "RH 82" on lukema. Tilan tunnus ei ole kirjauksen tunnus.
      if (!v && h0 && TUNNUS_ETU[h0.menetelma]) {
        const tilat = new Set((((window.App && App.S && App.S.kohde) || {}).tilat || []).map((x) => String(x.tunnus || "").toLowerCase().replace(/\s/g, "")));
        const etu = TUNNUS_ETU[h0.menetelma];
        const osat = [];
        osat.push(etu.vali.length ? "(?:^|[\\s,.;:(])(" + etu.vali.join("|") + ")[\\s-]?(\\d{1,2})(?![\\d,.]\\d|\\s?(?:mm|cm|%|°|astet|prosent|mill|pa(?![a-zåäö])|pascal|paskal))(?![a-zåäö0-9])" : "(x)(x)(?!)");
        osat.push(etu.kiinni.length ? "(?:^|[\\s,.;:(])(" + etu.kiinni.join("|") + ")-?(\\d{1,2})(?![a-zåäö0-9]|[,.]\\d)" : "(x)(x)(?!)");
        const re = new RegExp(osat.join("|"), "gu");
        let mm;
        while ((mm = re.exec(t))) {
          const c = ((mm[1] || mm[3]) + (mm[2] || mm[4])).toLowerCase();
          if (!tilat.has(c)) { v = c; break; }
        }
      }
      return v && /[a-zåäö]/.test(v) ? v.replace(/\s/g, "").toUpperCase() : null;
    }
    // K3.16: lämpökuvauksen LK-tunnukset täyttää Lampokuvat.taytaHavainto (ei vapaata tekstiä kenttään)
    if (f.k === "lk") return null;
    // K3.18: tiiveysmittauksen alue: "koko 1. kerros", "koko rakennus", "asunto B12"
    if (f.k === "alue") {
      const m = t.match(/(?:^|\s)((?:koko\s+)?(?:\d+\.?\s?(?:kerros|krs)|kellari|ullakko|rakennus|talo|asunto(?:\s+[a-zåäö]?\d+)?|huoneisto(?:\s+[a-zåäö]?\d+)?|porras\s?[a-zåäö]))(?![a-zåäö])/u);
      if (m) return m[1].replace(/\s+/g, " ").replace(/^(\w)/u, (c) => c.toUpperCase()).replace(/(\d)\s?krs/u, "$1. kerros").replace(/(\d)\s?kerros/u, "$1. kerros").replace(/\.\./g, ".");
    }
    if (f.t === "text" || f.t === "textarea") return phraseAfter(t, wordsFor(f), f.t === "textarea" ? 15 : 4);
    return null;
  }

  /* K3.18: päivämäärä sanelusta ("mittaus alkoi tänään", "haetaan 21.12.") */
  function dateValue(f, t) {
    const pv = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    for (const w of wordsFor(f)) {
      const m = t.match(new RegExp(wre(w) + "(?:\\s+[a-zåäö]+){0,2}?\\s+(tänään|eilen|toissapäivänä|huomenna|(\\d{1,2})\\.\\s?(\\d{1,2})\\.?(?:\\s?(\\d{2,4}))?)", "u"));
      if (!m) continue;
      const d = new Date(); d.setHours(12, 0, 0, 0);
      if (m[1] === "eilen") d.setDate(d.getDate() - 1);
      else if (m[1] === "toissapäivänä") d.setDate(d.getDate() - 2);
      else if (m[1] === "huomenna") d.setDate(d.getDate() + 1);
      else if (m[2]) {
        const pp = +m[2], kk = +m[3]; if (!(pp >= 1 && pp <= 31 && kk >= 1 && kk <= 12)) continue;
        let v = m[4] ? +m[4] : d.getFullYear(); if (v < 100) v += 2000;
        d.setFullYear(v, kk - 1, pp);
      }
      return pv(d);
    }
    return null;
  }

  /* K3.18: luku ilman avainsanaa pakolliseen mittauskenttään ("pintakosteus nurkassa 83,7, vertailu 22",
     "piikkimittarilla alajuoksu 21,1"). Vain luvut, joita mikään muu kenttä ei käyttänyt; ei tilojen
     numeroita, tunnuksia, päivämääriä eikä muiden yksiköiden lukuja (mm, min, m²). Ensimmäinen vapaa luku
     menee ensimmäiseen tyhjään pakolliseen mittauskenttään. */
  const MUU_YKSIKKO = /^(mm|millimetri|milli|cm|sentti|min|minuutti|h|tunti|tunnin|vrk|vuoroka|päivä|m2|m²|m3|m³|neliö|kuutio|metri|kerros|krs|asunto|astetta|aste)/;
  // Tunnetut yksiköt: luku, jonka perässä on toisen kentän yksikkö, ei käy tähän kenttään
  const YKSIKOT = [["Pa", /^(pa|pascal|paskal)/], ["ppb", /^ppb/], ["ppm", /^ppm/], ["l/s", /^(l\/s|l s|litraa)/], ["%", /^(%|prosent|rh)/], ["°C", /^(°|aste|celsius)/],
    ["N", /^(n|newton)$/], ["MPa", /^(mpa|n\/mm)/], ["m/s", /^m\/s/], ["paino-%", /^(paino|p-%)/], ["m³/h", /^(m3\/h|m³\/h|kuutiota tunnissa)/]];
  const yksikkoOf = (u) => { const x = YKSIKOT.find(([, re]) => re.test(u)); return x ? x[0] : null; };
  function vapaatLuvut(t, h, Model, kentta) {
    const tilat = new Set(((Model && App.S && App.S.kohde && App.S.kohde.tilat) || []).map((x) => String(x.tunnus || "").toLowerCase()).filter((x) => /^\d+$/.test(x)));
    const out = [];
    const re = /(?:^|\s)(-?\d+(?:,\d+)?)(?=[\s%°,;:!?]|\.(?!\d)|$)(?:\s?([a-zåäö%°/²³0-9-]+))?/gu;
    let m;
    while ((m = re.exec(t))) {
      const v = m[1], u = (m[2] || "").toLowerCase(), ed = t.slice(Math.max(0, m.index - 14), m.index);
      if (u && MUU_YKSIKKO.test(u)) continue;
      const yk = u && yksikkoOf(u);
      if (yk && kentta && kentta.u && yk !== kentta.u && !(yk === "%" && /%/.test(kentta.u))) continue;
      if (tilat.has(v) && !u) continue;
      if (/(tila|tilaan|tilassa|huone|huoneessa|käytävä\S*|tunnus|piste|nro|numero)\s*$/u.test(ed)) continue;
      if (/(^|\s)(lk|ra|tv|pv|mp|mak|mir|m|äl+ä?\s?koo)\s?$/u.test(ed)) continue;   // K3.18: tunnusten numerot (LK 2, RA 1, TV 1)
      out.push(v);
    }
    return out;
  }

  /* ---------- Taulukot (esim. RH-mittaukset syvyyksittäin) ---------- */
  function tableRows(f, t, ambientTable) {
    const cols = f.sarakkeet || [];
    const g = cols.find((c) => c.ryhma);
    const byUnit = {};
    cols.forEach((c) => { if (c.u && c.t === "num" && !c.ryhma) byUnit[c.u] = c; });
    if (!Object.keys(byUnit).length) return [];
    // Tapahtumat tekstissä järjestyksessä
    const ev = [];
    const push = (re, type, conv) => { let m; const r = new RegExp(re, "gu"); while ((m = r.exec(t))) ev.push({ i: m.index, type, v: conv ? conv(m) : m[1] }); };
    if (g || f.__ambSplit) {
      const gu = (g && UNIT_RE[g.u]) || UNIT_RE.mm;
      push("(?:syvyy[a-zäö]*\\s+)?" + NUM + "\\s?" + gu + "(?![a-zåäö])", "g", (m) => m[1]);
      if (!g || g.u === "mm") push(NUM + "\\s?" + UNIT_RE.cm + "(?![a-zåäö])", "g", (m) => toNum(String(parseFloat(m[1].replace(",", ".")) * 10)));
      // K4: syvyys ilman yksikköä avainsanan jälkeen ("syvyys 40", "mittaussyvyys on 40"): yksikkö = ryhmän yksikkö (mm)
      push("(?:mittaussyvyy|syvyy|syvyydel|syvyydeltä)[a-zäö]*\\s+(?:on\\s+|oli\\s+|noin\\s+)?" + NUM + "(?![,.]?\\d)(?!\\s?(?:" + gu + "|" + UNIT_RE.cm + "|" + UNIT_RE["%"] + "|" + UNIT_RE["°C"] + "|" + UNIT_RE.m + ")(?![a-zåäö]))", "g", (m) => m[1]);
    }
    if (byUnit["%"]) {
      push(NUM + "\\s?" + UNIT_RE["%"] + "(?![a-zåäö])", "%");
      push("(?:^|\\s)(?:rh|suhteellinen kosteus|suhteellisen kosteuden)\\s+(?:on\\s+|oli\\s+)?" + NUM + "(?!\\d|[,.]\\d)(?!\\s?(?:" + UNIT_RE["°C"] + "|" + UNIT_RE.mm + "))", "%");
    }
    if (byUnit["°C"]) {
      push(NUM + "\\s?" + UNIT_RE["°C"] + "(?![a-zåäö])", "°C");
      push("(?:^|\\s)(?:lämpötila|lämpö|t)\\s+(?:on\\s+|oli\\s+)?" + NUM + "(?!\\d|[,.]\\d)(?!\\s?(?:" + UNIT_RE["%"] + "|" + UNIT_RE.mm + "))", "°C");
    }
    if (byUnit["g/m³"]) {
      push(NUM + "\\s?" + UNIT_RE["g/m³"] + "(?![a-zåäö])", "g/m³");
      push("(?:absoluuttinen kosteus|absoluuttista kosteutta|vesihöyrypitoisuus)\\s+(?:on\\s+|oli\\s+)?" + NUM, "g/m³");
    }
    // Olosuhteet erotetaan: olosuhdesanan ("huoneilma") jälkeiset arvot kuuluvat olosuhdetaulukkoon
    // seuraavaan syvyyteen asti
    const ambAt = [];
    { const r = new RegExp(AMBIENT.source, "gu"); let m; while ((m = r.exec(t))) ambAt.push(m.index); }
    ev.sort((a, b) => a.i - b.i);
    // sama kohta kahdesti (kaksi lauseketta osui samaan lukuun): pois
    const uniq = ev.filter((e, k) => !ev.some((o, j) => j < k && o.type === e.type && Math.abs(o.i - e.i) < 14 && o.v === e.v));
    const isAmb = (e) => {
      const a = ambAt.filter((x) => x < e.i).pop();
      if (a == null) return false;
      const d = uniq.filter((o) => o.type === "g" && o.i < e.i).map((o) => o.i).pop();
      return d == null || a > d;
    };
    const splitAmb = !!(f.__ambSplit);
    const mine = uniq.filter((e) => e.type === "g" ? !ambientTable : (splitAmb ? (ambientTable ? isAmb(e) : !isAmb(e)) : true));
    const rows = [];
    let cur = null, depth = null;
    mine.forEach((e) => {
      if (e.type === "g") { depth = e.v; cur = null; return; }
      const c = byUnit[e.type];
      if (!c) return;
      if (!cur || cur[c.k] != null) { cur = {}; if (g && depth != null) cur[g.k] = depth; rows.push(cur); }
      cur[c.k] = toNum(e.v);
    });
    return rows.filter((r) => Object.keys(byUnit).some((u) => r[byUnit[u].k] != null) && (!g || r[g.k] != null || ambientTable));
  }
  const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };

  /* ---------- K3.19: lämpökuvauksen kuvausolosuhteet ----------
     Teemu 7.12.2026: lämpökuvaus alkaa ulko- ja sisäilman olosuhteiden ja vaipan yli olevan paine-eron
     mittauksella. Sanelu tai teksti vapaassa muodossa: "ulkona -8, sisällä 21, RH 28 %, paine-ero -5 Pa",
     "ulkolämpötila miinus kahdeksan", "T ulko -8", "kahdeksan astetta pakkasta", "5 Pa alipaineinen".
     t = prep()-käsitelty teksti. Palauttaa { t_ulko, t_sisa, rh, paine } (merkkijonot pilkulla), vain löydetyt. */
  function lampoOlot(t) {
    const out = {};
    const N = "([-+]?\\d+(?:[,.]\\d+)?)";
    const VALI = "(?:\\s*[:=]|\\s+(?:on|oli|noin|n\\.|nyt|mitattu|mitattiin|lämpötila|lämpötilan|ilman|t))*\\s*(?:plus\\s?|\\+)?";
    const ASTE = "(?:\\s?(°c|°|astetta|aste|celsiusta)(?:\\s+(pakkasta|lämmintä|plussaa))?)?";
    const luku = (v) => { const x = parseFloat(String(v).replace(",", ".")); return isNaN(x) ? null : x; };
    const aseta = (k, v, min, max) => { const x = luku(v); if (x == null || x < min || x > max || out[k] != null) return; out[k] = String(v).replace(".", ",").replace(/^\+/, ""); };
    const etsi = (avain, k, min, max) => {
      const re = new RegExp("(?:^|[\\s,.;(])(?:" + avain + ")(?![a-zåäö])" + VALI + N + ASTE, "gu");
      let m;
      while ((m = re.exec(t))) {
        let v = m[1];
        if (m[3] === "pakkasta" && !/^-/.test(v)) v = "-" + v.replace(/^\+/, "");
        aseta(k, v, min, max);
        if (out[k] != null) return;
      }
    };
    etsi("ulkolämpötila|ulkoilman lämpötila|ulkoilmassa|ulkoilma|ulkona|ulkoa|ulko|ulkol\\.?|t[ _.-]?ulko|tulko|tu", "t_ulko", -50, 45);
    etsi("sisälämpötila|sisäilman lämpötila|huonelämpötila|huoneen lämpötila|huoneilman lämpötila|sisäilmassa|sisäilma|sisällä|sisätilassa|sisätiloissa|sisä|sisäl\\.?|t[ _.-]?sisä|tsisä|ts", "t_sisa", -10, 45);
    // "kahdeksan astetta pakkasta" ilman ulko-sanaa
    if (out.t_ulko == null) { const m = t.match(new RegExp("(?:^|\\s)" + N + "\\s?(?:°c|°|astetta|aste)\\s+pakkasta")); if (m) aseta("t_ulko", /^-/.test(m[1]) ? m[1] : "-" + m[1].replace(/^\+/, ""), -50, 45); }
    // Suhteellinen kosteus: "RH 28", "kosteus 28 %", "28 % RH", "28 prosentin kosteus"
    {
      const re = new RegExp("(?:^|[\\s,.;(])(?:sisäilman suhteellinen kosteus|sisäilman kosteus|suhteellinen ilmankosteus|suhteellinen kosteus|ilmankosteus|kosteus|rh)(?![a-zåäö])" + VALI + N + "(?!\\s?(?:g|gramma|paino|p-%))", "u");
      const m = t.match(re) || t.match(new RegExp("(?:^|\\s)" + N + "\\s?(?:%|prosentti\\S*)\\s+(?:rh|suhteellinen|kosteus|ilmankosteus)", "u"));
      if (m) aseta("rh", m[1], 1, 100);
    }
    // Paine-ero ulkovaipan yli
    {
      const ali = /alipain/.test(t) && !/ylipain/.test(t);
      const re = new RegExp("(?:^|[\\s,.;(])(?:paine-?\\s?ero|paine-?\\s?suhde|painetaso|alipaine|ylipaine|paine|dp|δp|delta p)(?![a-zåäö])(?:\\s*[:=]|\\s+(?:on|oli|noin|ulkovaipan yli|vaipan yli|ulkoilmaan(?: nähden)?|ulos|ulkoa|sisältä ulos|nähden|mitattu))*\\s*" + N + "(?=\\s?(?:pa|pascal|$|[\\s,.;]))", "u");
      let m = t.match(re);
      if (!m) m = t.match(new RegExp("(?:^|\\s)" + N + "\\s?(?:pa|pascalia|pascal)(?![a-zåäö])", "u"));
      if (m) { let v = m[1].replace(/^\+/, ""); if (ali && !/^-/.test(v) && luku(v) !== 0) v = "-" + v; aseta("paine", v, -500, 500); }
    }
    return out;
  }
  const LAMPO_OLOT = ["t_sisa", "t_ulko", "paine", "rh"];

  /* ---------- Kaikki kentät ---------- */
  function apply(h) {
    const Model = (window.App && App.Model) || window.Model;
    const m = M.menetelma(h.menetelma);
    if (!m || !m.kentat.length) return [];
    const paalla = !window.Auto || Auto.paalla("kentat");
    const hasText = paalla && !!(h.sanelu || "").trim();
    // Ilman sanelua täytetään vain tilasta pääteltävät (märkätilan tyyppi, asunto)
    if (!hasText && !m.kentat.some((f) => f.tilasta || f.k === "asunto")) return [];
    const t = prep(paalla ? h.sanelu || "" : "");
    h.auto = h.auto || {};
    const changes = [];
    const lo = m.id === "lampokuvaus" && hasText ? lampoOlot(t) : null;   // K3.19
    // Taulukot: ensimmäinen ryhmitelty taulukko saa mittausrivit, ryhmittelemätön olosuhteet
    const tables = m.kentat.filter((f) => f.t === "table");
    const main = tables.find((f) => (f.sarakkeet || []).some((c) => c.ryhma)) || tables[0];
    tables.forEach((f) => {
      const rows = M.rivit(h, f);
      const dictated = rows.filter((r) => r._sanelu);
      const own = h.auto["t:" + f.k] === "sanelu" || !dictated.length;
      if (!own) return;
      const ambient = f !== main && !(f.sarakkeet || []).some((c) => c.ryhma);
      const split = tables.length > 1;
      const parsed = tableRows(Object.assign({}, f, { __ambSplit: split }), t, ambient && split);
      const key = (r) => (f.sarakkeet || []).filter((c) => c.t !== "date").map((c) => r[c.k] == null ? "" : String(r[c.k])).join("|");
      if (dictated.map(key).join(";") === parsed.map(key).join(";")) return;
      const keep = rows.filter((r) => !r._sanelu);
      const fresh = parsed.map((r) => {
        const old = dictated.find((d) => key(d) === key(r));
        const row = Object.assign({ id: old ? old.id : DB.uid("r_"), _sanelu: true }, r);
        (f.sarakkeet || []).filter((c) => c.t === "date").forEach((c) => { row[c.k] = old && old[c.k] ? old[c.k] : today(); });
        return row;
      });
      h.kentat[f.k] = keep.concat(fresh);
      if (fresh.length) h.auto["t:" + f.k] = "sanelu"; else delete h.auto["t:" + f.k];
      if (fresh.length !== dictated.length || fresh.length) changes.push({ kentta: "taulukko", arvo: f.l + ": " + fresh.length + (fresh.length === 1 ? " lukema" : " lukemaa") });
    });
    // Yksittäiset kentät
    m.kentat.forEach((f) => {
      if (f.t === "table") return;
      if (!M.nakyy(h, f)) return;
      if (f.t === "date") {   // K3.18: päivä sanelusta, vain tyhjään tai aiemmin sanelusta täytettyyn
        if (!hasText || (h.kentat[f.k] && h.auto["k:" + f.k] !== "sanelu")) return;
        const d = dateValue(f, t);
        if (d && d !== h.kentat[f.k]) { h.kentat[f.k] = d; h.auto["k:" + f.k] = "sanelu"; changes.push({ kentta: "kenttä", arvo: f.l + ": " + d.split("-").reverse().join(".") }); }
        return;
      }
      if (!hasText && !f.tilasta && f.k !== "asunto") return;
      const cur = h.kentat[f.k], isAuto = h.auto["k:" + f.k] === "sanelu" || (f.k === "tunnus" && h.auto.tunnus);
      if (cur && !isAuto && !["muisti", "laskettu"].includes(h.auto["k:" + f.k])) {
        // muistettu arvo (esim. edellisen havainnon laite) saa vaihtua, jos sanelussa sanotaan toinen
        const mem = f.muista && Model.muistiGet(M.muistiAvain(h, f));
        if (!(mem && cur === mem)) return;
      }
      let v = lo && LAMPO_OLOT.includes(f.k) ? lo[f.k] : f.k === "asunto" ? asunto(h, t, Model) : f.k === "verrattuna" ? verrattuna(h, Model) : scalarValue(f, t, h);
      if ((v == null || v === "") && f.tilasta) v = fromRoom(f, h, Model);
      if (v == null || v === "" || v === cur) return;
      h.kentat[f.k] = v;
      h.auto["k:" + f.k] = "sanelu";
      if (f.k === "tunnus") delete h.auto.tunnus;
      if (f.muista) Model.muistiSet(M.muistiAvain(h, f), v);
      if (f.mittaus) h.vahvistettu = false;
      changes.push({ kentta: "kenttä", arvo: f.l + ": " + v + (f.u && f.t === "num" ? " " + f.u : "") });
    });
    // K3.18: tiiveysmittaus: q50 ja n50 vuotoilmavirrasta ("vuotoilmavirta 4975 m3/h 50 pascalissa")
    if (hasText && m.id === "tiiviys") {
      const vm = t.match(/(?:vuotoilmavirta|vuotovirta|ilmavirta|vuotoilmamäärä|ilmamäärä)\S*(?:\s+[a-zåäö]+){0,2}?\s+(\d+(?:,\d+)?)/u);
      const num = (x) => parseFloat(String(x || "").replace(",", "."));
      const V = vm ? num(vm[1]) : NaN;
      [["q50", "vaippa"], ["n50", "tilavuus"]].forEach(([k, jako]) => {
        const j = num(h.kentat[jako]);
        if (!(V > 0 && j > 0) || (h.kentat[k] && h.auto["k:" + k] !== "laskettu")) return;
        const v = String(Math.round(V / j * 100) / 100).replace(".", ",");
        if (v === h.kentat[k]) return;
        h.kentat[k] = v; h.auto["k:" + k] = "laskettu"; h.vahvistettu = false;
        changes.push({ kentta: "kenttä", arvo: (k === "q50" ? "q50" : "n50") + ": " + v + " (laskettu vuotoilmavirrasta)" });
      });
    }
    // K3.18: luku ilman avainsanaa ensimmäiseen tyhjään pakolliseen mittauskenttään
    if (hasText && !["tiiviys", "vetokoe", "rh", "paine", "radon_purkki", "lampokuvaus"].includes(m.id)) {
      const kaytetyt = new Set(Object.values(h.kentat).filter((v) => typeof v === "string" || typeof v === "number").map((v) => String(v).replace(".", ",")));
      const tyhja = M.kentat(h).find((f) => f.t === "num" && f.req && M.nakyy(h, f) && (h.kentat[f.k] == null || h.kentat[f.k] === ""));
      if (tyhja) {
        const v = vapaatLuvut(t, h, Model, tyhja).find((x) => !kaytetyt.has(x));
        if (v != null) {
          h.kentat[tyhja.k] = v; h.auto["k:" + tyhja.k] = "sanelu";
          if (tyhja.mittaus) h.vahvistettu = false;
          changes.push({ kentta: "kenttä", arvo: tyhja.l + ": " + v + (tyhja.u ? " " + tyhja.u : "") });
        }
      }
    }
    // Näytetyypin muistetut arvot (pumppu, kenttänolla) ja lasketut arvot (näytteenottoaika, vetolujuus)
    M.taytaMuisti(h, Model);
    M.laske(h).forEach((k) => { const f = M.kentta(h, k); if (f) changes.push({ kentta: "kenttä", arvo: f.l + ": " + h.kentat[k] + (f.u ? " " + f.u : "") }); });
    // Tarkistuslistan puute (esim. saumoissa rakoja) on poikkeama, ellei tutkija ole itse valinnut tulosta
    const dev = M.kentat(h).find((f) => f.okv && h.kentat[f.k] && h.kentat[f.k] !== f.okv);
    if (dev && h.tulos !== "poikkeama" && (!h.tulos || (h.auto && h.auto.tulos))) {
      h.tulos = "poikkeama"; h.auto.tulos = "sanelu";
      changes.push({ kentta: "tulos", arvo: "Poikkeama (" + dev.l.toLowerCase() + ")" });
    }
    return changes;
  }

  /* Paine-eron kertamittaus (K3.4): "113 huoltokäytävään nähden" tai "ulkoilmaan nähden" -> Verrattuna */
  function verrattuna(h, Model) {
    if (!window.Seuranta) return null;
    const sp = Seuranta.suuntaSanelusta(h.sanelu, h.sijainti && h.sijainti.tilaId, true);
    if (!sp.verrattuna) return null;
    return sp.verrattuna === "ulko" ? "Ulkoilma" : Model.tilaNimi(Model.tila(sp.verrattuna));
  }

  /* Esimerkkilause puuttuvalle tiedolle: tutkija näkee, mitä sanoa */
  const HINTS = {
    laite: "mittalaite Vaisala HM40", tasaantuminen: "tasaantumisaika 3 vrk", mittaukset: "30 millissä 78 prosenttia 21 astetta",
    olosuhteet: "huoneilma 30 prosenttia 22 astetta", arvo: "lukema 45", vertailu: "vertailu 20", asteikko: "vertailuarvo",
    kerrokset: "kerrokset muovimatto, tasoite, betoni 80 mm", tyyppi: "mikrobinäyte", materiaali: "materiaali mineraalivilla",
    aine: "merkkiaine typpivety", injektointi: "injektointi lattian alta", tulos: "vuotoa havaittiin / ei vuotoa", luokka: "pistemäinen ilmavuoto",
    t_sisa: "sisälämpötila 21 astetta", t_ulko: "ulkona miinus 5 astetta", paine: "paine-ero miinus 5 pascalia", verrattuna: "ulkoilmaan nähden", jakso: "jakso 7 vrk", tunnus: "piste M3"
  };
  function hint(f) {
    if (HINTS[f.k] && !f.koodi && f.t !== "time") return HINTS[f.k];
    const w = (Array.isArray(f.sanat) && f.sanat[0]) || f.l.toLowerCase();
    if (f.t === "time") return w + " 9.15";
    if (f.koodi) return w + " 12345";
    if (f.t === "multi" && f.o && f.o.length) return f.o.slice(0, 2).join(" ja ");
    if (f.t === "select" && f.o && f.o.length) return f.o.slice(0, 2).join(" / ").toLowerCase();
    return f.l.toLowerCase() + (f.t === "num" ? " 12" + (f.u ? " " + f.u : "") : " …");
  }

  window.FieldFill = { apply, prep, lampoOlot, tableRows, scalarValue, hint, wordsFor, FIELD_WORDS, get DEVICES() { return DEVICES; }, get MATERIALS() { return MATERIALS; } };
})();
