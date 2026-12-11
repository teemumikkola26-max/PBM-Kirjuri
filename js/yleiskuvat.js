/* =========================================================================
   yleiskuvat.js – kohteen yleiskuvat

   Yleiskuva on kuva ilman sanelua tai havaintoa (julkisivut, tilat, piha …).
   Ne otetaan kameranäkymässä Yleiskuva-tilassa: jokainen laukaisu tallentuu
   heti nykyisen tilan kanssa. Raporttipaketissa kansio yleiskuvat/.
   Tallennus: kohde.yleiskuvat = [{ id, kuva, sijainti: {kerrosId, tilaId}, created, kuvateksti }]
   ========================================================================= */
(function () {
  "use strict";
  const { icon, esc, toast, sheet } = UI;
  const { S, Model } = App;

  const lista = () => (S.kohde && S.kohde.yleiskuvat) || [];

  // sarja: kameran yhdellä Yleiskuva-jaksolla otetut kuvat (K5.2), vaihdetaan tarvittaessa yhdessä toiseen kuvatyyppiin
  async function lisaa(blob, sijainti, sarja) {
    const k = S.kohde;
    const kuva = await DB.putFile(k.id, blob, { kind: "yleiskuva" });
    k.yleiskuvat = k.yleiskuvat || [];
    const y = { id: DB.uid("y_"), kuva, sijainti: { kerrosId: (sijainti && sijainti.kerrosId) || null, tilaId: (sijainti && sijainti.tilaId) || null }, created: Date.now(), kuvateksti: "" };
    if (sarja) y.sarja = sarja;
    k.yleiskuvat.push(y);
    await Model.saveKohde();
    return y;
  }

  /* Raportin järjestys: kerros, tila, ottoaika. Tunnus YK01 … */
  function jarjestetty() {
    const k = S.kohde;
    const ki = (id) => k.kerrokset.findIndex((e) => e.id === id);
    const ti = (id) => k.tilat.findIndex((t) => t.id === id);
    return lista().slice().sort((a, b) => ki(a.sijainti.kerrosId) - ki(b.sijainti.kerrosId) || (a.sijainti.tilaId ? 0 : 1) - (b.sijainti.tilaId ? 0 : 1) || ti(a.sijainti.tilaId) - ti(b.sijainti.tilaId) || a.created - b.created);
  }
  const tunnus = (i) => "YK" + String(i + 1).padStart(2, "0");

  function kohdeCard() {
    const k = S.kohde, n = lista().length;
    return '<a class="row seur-link" href="#/k/' + k.id + '/yleiskuvat" style="text-decoration:none;color:inherit;margin:-4px 0 12px;border-radius:12px">' +
      icon("image") + '<div class="grow"><div class="t">Yleiskuvat' + (n ? " (" + n + ")" : "") + '</div><div class="s">' +
      (n ? "Kuvat ilman havaintoa raporttia varten" : "Julkisivut, tilat ja piha ilman sanelua") + "</div></div>" + icon("back", "flip") + "</a>";
  }

  /* K5.2: kuvatyypin vaihto koko sarjalle. Kenttäpalaute 11.12.2026: vahingossa kuvattiin yleiskuvina
     sarja, jonka piti olla havainto (tai päinvastoin), eikä sitä saanut helposti siirrettyä.
     Yleiskuvasarja -> havainto / näyte / lukema (yksi kirjaus), kirjaus -> yleiskuvat tai toinen tyyppi.
     Kuvat siirtyvät samana tiedostona; tila, ottoaika ja teksti säilyvät. */
  const TYYPIT = [["hav", "Havainto"], ["nayte", "Näyte"], ["lukema", "Lukema"]];
  const KAIKKI_TYYPIT = [["yk", "Yleiskuva"]].concat(TYYPIT);
  const SARJAVALI = 3 * 60000;   // vanhat kuvat ilman sarjatunnusta: alle 3 min välein otetut ovat samaa sarjaa
  /* Kuvan sarja: sama sarjatunnus, tai (vanhat kuvat) peräkkäiset alle 3 min välein samassa tilassa */
  function sarja(id) {
    const l = lista().slice().sort((a, b) => a.created - b.created);
    const i = l.findIndex((y) => y.id === id);
    if (i < 0) return [];
    const y = l[i];
    if (y.sarja) return l.filter((x) => x.sarja === y.sarja).map((x) => x.id);
    const sama = (a, b) => !a.sarja && !b.sarja && Math.abs(a.created - b.created) <= SARJAVALI && (a.sijainti.tilaId || null) === (b.sijainti.tilaId || null);
    let a = i, b = i;
    while (a > 0 && sama(l[a - 1], l[a])) a--;
    while (b < l.length - 1 && sama(l[b], l[b + 1])) b++;
    return l.slice(a, b + 1).map((x) => x.id);
  }
  function oletusMenetelma(k) {
    const M = window.M;
    const arvio = (window.AKK && AKK.aktiivinen()) || (window.Kuntoarvio && Kuntoarvio.aktiivinen());
    if (k.oletusMenetelma && !arvio && M.MENETELMAT.some((m) => m.id === k.oletusMenetelma)) return k.oletusMenetelma;
    if ((arvio || (window.Auto && Auto.paalla("menetelma"))) && M.MENETELMAT.some((m) => m.id === "aisti" && !m.piilotettu)) return "aisti";
    return null;
  }
  function naytteeksi(h, k) {
    h.menetelma = "nayte"; h.kentat = {};
    const pika = window.Asetukset ? Asetukset.lista("nayte.tyypit") : [];
    h.kentat.tyyppi = (window.Asetukset && Asetukset.get("nayte.oletus") === "edellinen" && k.viimeisinNayte) || pika[0] || "Mikrobi, materiaali";
    if (window.Auto) { Auto.manual(h, "k:tyyppi"); Auto.manual(h, "menetelma"); }
    h.kentat.tunnus = ""; h.auto = Object.assign({}, h.auto, { tunnus: true });
  }
  function viimeistele(h) {
    const M = window.M;
    if (h.menetelma) { M.taytaMuisti(h, Model); M.laske(h); }
    if (window.Auto && h.menetelma === "nayte") Auto.autoTunnus(h);
  }
  async function siirraTiedostot(kuvat, meta) {
    for (const id of kuvat) {
      try {
        const rec = await DB.get("tiedostot", id);
        if (!rec) continue;
        delete rec.havaintoId; delete rec.lahde;
        Object.assign(rec, meta);
        await DB.put("tiedostot", rec);
      } catch (e) { /* ohita */ }
    }
  }
  /* Yleiskuvat (sarja) -> yksi kirjaus */
  async function muunna(ids, tyyppi) {
    const k = S.kohde;
    const val = lista().filter((y) => ids.includes(y.id)).sort((a, b) => a.created - b.created);
    if (!val.length) return null;
    const eka = val[0];
    const h = Model.newHavainto(k, {});
    const t = eka.sijainti.tilaId && Model.tila(eka.sijainti.tilaId);
    h.sijainti = { kerrosId: eka.sijainti.kerrosId || (t ? t.kerrosId : null), tilaId: t ? t.id : null, rakenneosa: null, piste: null };
    h.created = eka.created || Date.now();
    h.kuvat = val.map((y) => y.kuva);
    h.muunnettu = { yleiskuvista: Date.now() };
    const teksti = val.map((y) => (y.kuvateksti || "").trim()).filter(Boolean).join(". ");
    if (teksti) h.sanelu = teksti;
    if (tyyppi === "nayte") naytteeksi(h, k);
    else {
      h.menetelma = oletusMenetelma(k);
      if (tyyppi === "lukema") h.lukemat = val.map((y) => ({ kuva: y.kuva, arvo: null, yks: null, aika: y.created || Date.now() }));
    }
    viimeistele(h);
    await siirraTiedostot(h.kuvat, Object.assign({ kind: "kuva", havaintoId: h.id }, tyyppi !== "hav" ? { lahde: tyyppi } : {}));
    k.yleiskuvat = lista().filter((y) => !ids.includes(y.id));
    await Model.saveKohde();
    await Model.saveHavainto(h);
    return h;
  }
  /* Kirjauksen nykyinen kuvatyyppi */
  const kirjauksenTyyppi = (h) => h.menetelma === "nayte" ? "nayte" : (h.lukemat || []).length ? "lukema" : "hav";
  /* Kirjaus -> yleiskuvat: kaikki kirjauksen kuvat yhdeksi yleiskuvasarjaksi, kirjaus poistuu.
     Kuvaus siirtyy ensimmäisen kuvan kuvatekstiksi. Palauttaa sarjan tunnuksen. */
  async function yleiskuviksi(h) {
    const k = S.kohde;
    k.yleiskuvat = k.yleiskuvat || [];
    const sarjaId = DB.uid("s_"), uudet = [];
    for (let i = 0; i < h.kuvat.length; i++) {
      const kuva = h.kuvat[i];
      let created = h.created || Date.now();
      try { const rec = await DB.get("tiedostot", kuva); if (rec && rec.created) created = rec.created; } catch (e) { /* ohita */ }
      uudet.push({ id: DB.uid("y_"), kuva, sijainti: { kerrosId: h.sijainti.kerrosId || null, tilaId: h.sijainti.tilaId || null }, created, kuvateksti: i === 0 ? String(h.sanelu || "").trim().slice(0, 300) : "", sarja: sarjaId });
    }
    await siirraTiedostot(h.kuvat, { kind: "yleiskuva" });
    k.yleiskuvat = k.yleiskuvat.concat(uudet);
    // Kirjauksen näytteet jäävät omiksi kirjauksikseen
    for (const c of S.havainnot.filter((x) => x.emo === h.id)) { c.emo = null; await Model.saveHavainto(c); }
    await Model.saveKohde();
    await Model.deleteHavainto(Object.assign({}, h, { kuvat: [], piirrokset: {} }));
    return { sarja: sarjaId, n: uudet.length };
  }
  /* Kirjaus -> toinen kirjaustyyppi paikallaan (havainto, näyte, lukema) */
  async function vaihdaKirjaus(h, tyyppi) {
    if (tyyppi === "yk") return yleiskuviksi(h);
    const k = S.kohde, oli = kirjauksenTyyppi(h);
    if (tyyppi === oli && !(tyyppi === "lukema" && (h.lukemat || []).length < h.kuvat.length)) return h;
    if (tyyppi === "nayte") naytteeksi(h, k);
    else if (oli === "nayte") { h.menetelma = oletusMenetelma(k); h.kentat = {}; if (h.auto) { delete h.auto.tunnus; delete h.auto.menetelma; } }
    if (tyyppi === "lukema") {
      const ennen = h.lukemat || [];
      h.lukemat = h.kuvat.map((kuva) => ennen.find((l) => l.kuva === kuva) || { kuva, arvo: null, yks: null, aika: Date.now() });
    } else h.lukemat = (h.lukemat || []).filter((l) => l.arvo != null && l.arvo !== "");   // näppäillyt arvot säilyvät
    h.muunnettu = Object.assign({}, h.muunnettu, { tyyppi: oli + ">" + tyyppi, aika: Date.now() });
    viimeistele(h);
    await siirraTiedostot(h.kuvat, Object.assign({ kind: "kuva", havaintoId: h.id }, tyyppi !== "hav" ? { lahde: tyyppi } : {}));
    await Model.saveHavainto(h);
    return h;
  }
  // Ennen yleiskuviksi muuttamista: ääniteet ja kenttien arvot eivät siirry
  async function varmistaYleiskuviksi(h) {
    const kentat = Object.keys(h.kentat || {}).filter((x) => !["tunnus", "tyyppi"].includes(x) && h.kentat[x] != null && String(h.kentat[x]).trim() !== "");
    const menee = [(h.aanitteet || []).length ? "äänitteet" : "", kentat.length ? "kenttien arvot (" + kentat.length + ")" : "", (h.lukemat || []).some((l) => l.arvo != null) ? "lukemat" : ""].filter(Boolean);
    if (!menee.length) return true;
    return UI.confirmSheet({ title: "Muutetaanko yleiskuviksi?", text: "Kuvat ja kuvaus säilyvät. Nämä poistuvat: " + menee.join(", ") + ".", ok: "Muuta yleiskuviksi", danger: true });
  }
  const tyyppiNimi = (t) => ({ yk: "yleiskuviksi", hav: "havainnoksi", nayte: "näytteeksi", lukema: "lukemaksi" }[t] || "kirjaukseksi");
  const muutaNapit = (attr, ilman) => '<div class="yk-muuta">' + KAIKKI_TYYPIT.filter(([t]) => t !== (ilman || "yk")).map(([t, l]) => '<button class="btn" ' + attr + '="' + t + '">' + esc(l) + "</button>").join("") + "</div>";
  /* Valintaikkuna yleiskuvista: koko viimeisin sarja valmiiksi valittuna (opt.valitut korvaa) */
  function muutaIkkuna(opt) {
    opt = opt || {};
    const kaikki = lista().slice().sort((a, b) => b.created - a.created);
    if (!kaikki.length) { toast("Ei yleiskuvia", 1800); return; }
    const valitut = new Set(opt.valitut && opt.valitut.length ? opt.valitut : sarja(kaikki[0].id));
    const l = kaikki.slice(0, Math.max(opt.max || 12, valitut.size + 4));
    Model.ensureUrls(l.map((y) => y.kuva)).then(() => {
      sheet('<h3>Vaihda kuvatyyppi</h3><p class="hint" style="margin:-4px 0 10px">Viimeisin yleiskuvasarja on valittuna. Valitut kuvat siirtyvät yhteen kirjaukseen.</p>' +
        '<div class="yk-valitse">' + l.map((y) => '<button class="yk-item" data-v="' + y.id + '" aria-pressed="' + valitut.has(y.id) + '"><img src="' + Model.url(y.kuva) + '" alt=""><span class="yk-ok">✓</span></button>').join("") + "</div>" +
        '<span class="label" style="margin-top:12px;display:block">Valitut (<span data-n>' + valitut.size + "</span>) siirretään</span>" + muutaNapit("data-mt") +
        (opt.kaikki !== false ? '<button class="btn btn-block" data-kaikki style="margin-top:10px">Kaikki yleiskuvat ›</button>' : ""),
      (el, close) => {
        el.addEventListener("click", async (e) => {
          const v = e.target.closest("[data-v]");
          if (v) { if (valitut.has(v.dataset.v)) valitut.delete(v.dataset.v); else valitut.add(v.dataset.v); v.setAttribute("aria-pressed", String(valitut.has(v.dataset.v))); el.querySelector("[data-n]").textContent = valitut.size; return; }
          if (e.target.closest("[data-kaikki]")) { close(); setTimeout(() => { location.hash = "#/k/" + S.kohde.id + "/yleiskuvat"; }, 90); return; }
          const b = e.target.closest("[data-mt]");
          if (!b) return;
          if (!valitut.size) { toast("Valitse ainakin yksi kuva", 1800); return; }
          const tyyppi = b.dataset.mt;
          b.disabled = true;
          const h = await muunna([...valitut], tyyppi);
          close("muutettu");
          if (h && opt.valmis) setTimeout(() => opt.valmis(h, tyyppi), 90);
        });
      });
    });
  }
  /* Kirjauksen kuvatyypin vaihto (kirjausnäkymä, kameran kirjausikkuna). valmis(tulos, tyyppi) */
  function kirjausIkkuna(h, valmis) {
    const nyt = kirjauksenTyyppi(h);
    sheet("<h3>Vaihda kuvatyyppi</h3>" +
      '<p class="hint" style="margin:-4px 0 10px">Kirjauksen ' + esc(UI.nro(h)) + " kaikki " + h.kuvat.length + (h.kuvat.length === 1 ? " kuva siirtyy" : " kuvaa siirtyvät") + " yhdessä. Nyt: " + esc((KAIKKI_TYYPIT.find((x) => x[0] === nyt) || [])[1] || "") + ".</p>" +
      muutaNapit("data-kt", nyt),
    (el, close) => {
      el.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-kt]"); if (!b) return;
        const tyyppi = b.dataset.kt;
        b.disabled = true;
        close("muutettu");
        await new Promise((r) => setTimeout(r, 90));
        if (tyyppi === "yk" && !(await varmistaYleiskuviksi(h))) return;
        const r = await vaihdaKirjaus(h, tyyppi);
        if (valmis) valmis(r, tyyppi);
      });
    });
  }
  async function muutettuToast(h, n, tyyppi) {
    toast((n === 1 ? "Kuva" : n + " kuvaa") + " siirretty " + tyyppiNimi(tyyppi) + (h && h.id ? " " + UI.nro(h) : ""), 2600);
  }

  async function view() {
    const k = S.kohde;
    const l = jarjestetty();
    await Model.ensureUrls(l.map((y) => y.kuva));
    const root = document.getElementById("app");
    const valinta = view.valinta || null;          // K5.2: valintatila (Set) tai null
    const ryhmat = [];
    l.forEach((y, i) => {
      const t = y.sijainti.tilaId && Model.tila(y.sijainti.tilaId);
      const nimi = t ? Model.tilaNimi(t) : "Tila ei tiedossa";
      let g = ryhmat[ryhmat.length - 1];
      if (!g || g.nimi !== nimi) ryhmat.push(g = { nimi, kuvat: [] });
      g.kuvat.push({ y, i });
    });
    root.innerHTML = App.topbar({ title: "Yleiskuvat", sub: l.length + " kuvaa · " + k.nimi, back: "#/k/" + k.id }) +
      '<main class="view' + (valinta ? " yk-valintatila" : "") + '">' +
      (valinta ? '<p class="hint" style="margin:0 0 12px">Napauta sarjaa: kaikki samalla kertaa otetut kuvat valitaan. Valitut siirtyvät yhteen kirjaukseen.</p>'
        : '<div class="row-btns" style="margin-bottom:14px"><a class="btn btn-primary" href="#/k/' + k.id + '/kuvaus?yk=1">' + icon("cam") + "Ota yleiskuvia</a>" +
          (l.length ? '<button class="btn" data-valitse>Vaihda kuvatyyppi</button>' : "") + "</div>") +
      (l.length ? ryhmat.map((g) => '<section class="card"><div class="card-h"><h2>' + esc(g.nimi) + '</h2><span class="meta">' + g.kuvat.length + "</span></div>" +
        '<div class="card-b yk-grid">' + g.kuvat.map(({ y, i }) => '<button class="yk-item" data-y="' + y.id + '"' + (valinta ? ' aria-pressed="' + valinta.has(y.id) + '"' : "") + '><img src="' + Model.url(y.kuva) + '" alt=""><span class="no">' + tunnus(i) + "</span>" +
          (valinta ? '<span class="yk-ok">✓</span>' : "") +
          (y.kuvateksti ? '<span class="yk-cap">' + esc(y.kuvateksti) + "</span>" : "") + "</button>").join("") + "</div></section>").join("")
        : '<section class="card"><div class="empty">Ei vielä yleiskuvia. Yleiskuvat ovat kuvia ilman havaintoa, esim. julkisivut ja tilojen yleisnäkymät. Ne tulevat raporttipakettiin omaan kansioonsa.</div></section>') +
      "</main>" +
      (valinta ? '<div class="actionbar yk-palkki"><span class="yk-pn"><b data-vn>' + valinta.size + "</b> valittu</span>" + muutaNapit("data-vm") + '<button class="btn" data-peru>Peru</button></div>'
        : App.fab("#/k/" + k.id + "/kuvaus?yk=1") + App.bottomnav("kohde"));
    root.onclick = async (e) => {
      if (e.target.closest("[data-valitse]")) { view.valinta = new Set(); view(); return; }
      if (e.target.closest("[data-peru]")) { view.valinta = null; view(); return; }
      const vm = e.target.closest("[data-vm]");
      if (vm && valinta) {
        if (!valinta.size) { toast("Valitse ainakin yksi kuva", 1800); return; }
        vm.disabled = true;
        const n = valinta.size, tyyppi = vm.dataset.vm;
        const h = await muunna([...valinta], tyyppi);
        view.valinta = null;
        if (h) { muutettuToast(h, n, tyyppi); location.hash = "#/k/" + k.id + "/h/" + h.id; }
        return;
      }
      const b = e.target.closest("[data-y]");
      if (!b) return;
      if (valinta) {
        // Napautus valitsee koko sarjan (kuvat, jotka otettiin samalla kertaa)
        const sj = sarja(b.dataset.y), pois = valinta.has(b.dataset.y);
        sj.forEach((id) => { if (pois) valinta.delete(id); else valinta.add(id); const el = root.querySelector('[data-y="' + id + '"]'); if (el) el.setAttribute("aria-pressed", String(!pois)); });
        const vn = root.querySelector("[data-vn]"); if (vn) vn.textContent = valinta.size;
        return;
      }
      muokkaa(b.dataset.y);
    };
    S.cleanup = () => { root.onclick = null; view.valinta = null; };
  }

  function muokkaa(id) {
    const y = lista().find((x) => x.id === id);
    if (!y) return;
    const t = () => { const tt = y.sijainti.tilaId && Model.tila(y.sijainti.tilaId); return tt ? Model.tilaNimi(tt) : "Valitse tila"; };
    let muutettu = null;
    sheet('<img src="' + Model.url(y.kuva) + '" alt="" style="width:100%;border-radius:12px;max-height:46vh;object-fit:contain;background:#000">' +
      '<button class="row" data-tila style="margin:10px 0">' + icon("pin") + '<div class="grow"><div class="t" data-tn>' + esc(t()) + '</div></div><span class="link">vaihda</span></button>' +
      '<label class="field"><span>Kuvateksti (valinnainen)</span><input type="text" data-cap value="' + esc(y.kuvateksti || "") + '" placeholder="esim. Julkisivu etelään"></label>' +
      '<span class="label" style="display:block;margin:4px 0 0">Väärä kuvatyyppi? Siirrä koko sarja (' + sarja(y.id).length + (sarja(y.id).length === 1 ? " kuva" : " kuvaa") + ")</span>" + muutaNapit("data-mt") +
      '<div class="row-btns" style="margin-top:12px"><button class="btn" data-del>' + icon("trash") + "Poista</button><button class=\"btn btn-primary\" data-close>Valmis</button></div>",
    (el, close) => {
      const cap = el.querySelector("[data-cap]");
      cap.addEventListener("input", () => { y.kuvateksti = cap.value.trim(); });
      el.querySelector("[data-tila]").addEventListener("click", () => {
        Plan.locationSheet({ kerrosId: y.sijainti.kerrosId, tilaId: y.sijainti.tilaId, rakenneosa: null, piste: null }, async (s) => {
          y.sijainti = { kerrosId: s.kerrosId || null, tilaId: s.tilaId || null };
          await Model.saveKohde();
          el.querySelector("[data-tn]").textContent = t();
        });
      });
      el.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-mt]"); if (!b) return;
        b.disabled = true;
        y.kuvateksti = cap.value.trim();
        const ids = sarja(y.id);
        muutettu = await muunna(ids, b.dataset.mt);
        if (muutettu) muutettuToast(muutettu, ids.length, b.dataset.mt);
        close("muutettu");
      });
      el.querySelector("[data-del]").addEventListener("click", async () => {
        if (!confirm("Poistetaanko yleiskuva?")) return;
        S.kohde.yleiskuvat = lista().filter((x) => x !== y);
        await Model.saveKohde();
        try { await DB.del("tiedostot", y.kuva); } catch (e) { /* ohita */ }
        close();
      });
    }, { onClose: async () => {
      if (muutettu) { const kid = S.kohde.id, hid = muutettu.id; setTimeout(() => { location.hash = "#/k/" + kid + "/h/" + hid; }, 90); return; }
      await Model.saveKohde(); if (/\/yleiskuvat$/.test(location.hash)) view();
    } });
  }

  window.Yleiskuvat = { lisaa, lista, jarjestetty, tunnus, kohdeCard, view, sarja, muunna, muutaIkkuna, muutettuToast, kirjauksenTyyppi, yleiskuviksi, vaihdaKirjaus, varmistaYleiskuviksi, kirjausIkkuna, tyyppiNimi };
})();
