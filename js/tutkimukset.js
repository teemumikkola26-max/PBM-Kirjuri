/* =========================================================================
   tutkimukset.js – useampi tutkimus samassa kohteessa (K3.14, Teemu 4.12.2026)

   Kohde on rakennus: lähtötiedot, pohjakuvat, tilat ja tilojen alueet ovat yhteisiä.
   Tutkimus on yksi toimeksianto, josta tehdään oma raportti (esim. rakenneavaukset
   tänään, kuitunäytteet ensi viikolla). Jokaisella tutkimuksella on oma raportti,
   päivä, tutkija, projektinumero, suunnitelma, mittalaitteet, yleiskuvat, muistiinpanot,
   katselmus ja tilojen merkinnät (ei pääsyä, ei kuulu tutkimukseen). Kirjaukset
   kuuluvat siihen tutkimukseen, jossa ne tehtiin; numerointi jatkuu koko kohteessa.

   Tallennusmuodot:
   - Yhteinen muoto (pilvi, vienti): kaikki taulukot sisältävät kaikkien tutkimusten
     rivit (rivillä tutkimusId; ilman tunnusta = ensimmäinen tutkimus), tilan merkinnät
     t.merkinta (ensimmäinen) ja t.merkinnat { tutkimusId: merkinta } (muut), tutkimuksen
     tiedot k.tutkimukset[i]. Pilvessä tutkimus on oma rivinsä (laji "tutkimus").
   - Puhelimen työmuoto: aktiivisen tutkimuksen tiedot ovat kohteen omissa kentissä
     (k.raportti, k.suunnitelma, t.merkinta …), jolloin muu sovellus toimii sellaisenaan;
     muiden tutkimusten rivit ovat k._muut-kentässä. k.tutkimusId = aktiivinen (vain puhelimessa).
   kokoa() palauttaa työmuodon yhteiseksi, jaa() tekee yhteisestä työmuodon. Molemmat
   ovat toistettavissa (kokoa(kokoa(k)) = kokoa(k)).
   ========================================================================= */
(function () {
  "use strict";
  const SKALAARIT = ["raportti", "perusOhi", "raporttiLahde", "oletusMenetelma", "pvm", "tutkimuspaiva", "projektinro", "tutkija", "tilaaja", "viety", "katselmus", "lampoOlot"];
  const TAULUT = ["suunnitelma", "seuranta", "yleiskuvat", "muistiinpanot", "lampokuvat"];   // K3.16: lämpökuvauksen LK-merkinnät
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const uid = () => (window.DB ? DB.uid("tk_") : "tk_" + Date.now().toString(36));

  /* Vanha kohde (ilman tutkimuksia): nykyiset tiedot ensimmäiseksi tutkimukseksi */
  function varmista(k) {
    if (!k) return k;
    if (!Array.isArray(k.tutkimukset) || !k.tutkimukset.length) {
      const t = { id: uid(), nimi: "", luotu: k.created || Date.now() };
      SKALAARIT.forEach((x) => { if (k[x] !== undefined) t[x] = clone(k[x]); });
      k.tutkimukset = [t];
      k.tutkimusId = t.id; k._sk = t.id;
    }
    if (!k.tutkimusId || !k.tutkimukset.some((t) => t.id === k.tutkimusId)) k.tutkimusId = k.tutkimukset[k.tutkimukset.length - 1].id;
    return k;
  }
  const ensimmainen = (k) => k.tutkimukset[0].id;
  const kuuluu = (x, tid, ens) => ((x && x.tutkimusId) || ens) === tid;

  /* Työmuoto -> yhteinen muoto (paikallaan) */
  function kokoa(k) {
    if (!k || !Array.isArray(k.tutkimukset) || !k.tutkimukset.length) return k;
    const ens = ensimmainen(k), tyomuoto = !!k._sk;
    // Aktiivisen tutkimuksen tiedot takaisin tutkimukselle
    if (k._sk) {
      const t = k.tutkimukset.find((x) => x.id === k._sk);
      if (t) SKALAARIT.forEach((x) => { if (k[x] === undefined || k[x] === null) delete t[x]; else t[x] = clone(k[x]); });
      delete k._sk;
    }
    // Kaikkien tutkimusten rivit samaan taulukkoon; rivi saa tutkimuksen tunnuksen
    const muut = k._muut || {};
    TAULUT.forEach((x) => {
      // Työmuodossa taulukossa ovat aktiivisen tutkimuksen rivit: uusi rivi saa tutkimuksen tunnuksen
      const akt = (k[x] || []).map((it) => { if (tyomuoto && it && !it.tutkimusId && k.tutkimusId && k.tutkimusId !== ens) it.tutkimusId = k.tutkimusId; return it; });
      k[x] = akt.concat(muut[x] || []);
    });
    delete k._muut;
    // Tilojen merkinnät
    (k.tilat || []).forEach((t) => {
      if (!("_mk" in t)) return;
      const cur = t._mk;
      t.merkinnat = t.merkinnat || {};
      if (t.merkinta) t.merkinnat[cur] = t.merkinta; else delete t.merkinnat[cur];
      if (t._ensim) t.merkinta = t._ensim; else delete t.merkinta;
      if (!Object.keys(t.merkinnat).length) delete t.merkinnat;
      delete t._mk; delete t._ensim;
    });
    return k;
  }

  /* Yhteinen muoto (tai työmuoto) -> aktiivisen tutkimuksen työmuoto (paikallaan) */
  function jaa(k) {
    if (!k) return k;
    kokoa(k);
    varmista(k);
    const ens = ensimmainen(k), tid = k.tutkimusId;
    const t = k.tutkimukset.find((x) => x.id === tid);
    SKALAARIT.forEach((x) => { if (t[x] === undefined) delete k[x]; else k[x] = clone(t[x]); });
    k._sk = tid;
    const muut = {};
    TAULUT.forEach((x) => {
      const kaikki = k[x] || [];
      k[x] = kaikki.filter((it) => kuuluu(it, tid, ens));
      const m = kaikki.filter((it) => !kuuluu(it, tid, ens));
      if (m.length) muut[x] = m;
    });
    if (Object.keys(muut).length) k._muut = muut;
    if (tid !== ens) (k.tilat || []).forEach((tt) => {
      tt._mk = tid; tt._ensim = tt.merkinta;
      const m = (tt.merkinnat || {})[tid];
      if (m) tt.merkinta = m; else delete tt.merkinta;
      if (tt._ensim === undefined) delete tt._ensim;
    });
    return k;
  }
  /* Yhteisen muodon kopio (pilveen ja vientiin); ei muuta työmuotoa */
  function kanoninen(k) {
    const c = kokoa(clone(k));
    delete c.tutkimusId;
    return c;
  }
  /* Kirjaukset: [aktiivisen tutkimuksen, muiden] */
  function jaaHavainnot(kaikki, k) {
    if (!k || !k.tutkimukset || !k.tutkimukset.length) return [kaikki, []];
    const ens = ensimmainen(k), tid = k.tutkimusId;
    return [kaikki.filter((h) => kuuluu(h, tid, ens)), kaikki.filter((h) => !kuuluu(h, tid, ens))];
  }

  /* ---------- Käyttö sovelluksessa ---------- */
  const S = () => App.S;
  const lista = (k) => ((k || S().kohde || {}).tutkimukset) || [];
  const aktiivinen = (k) => { k = k || S().kohde; return k ? lista(k).find((t) => t.id === k.tutkimusId) || null : null; };
  const raporttiNimi = (id) => { const r = window.Raportit && Raportit.hae(id); return r ? r.nimi : ""; };
  /* Tutkimuksen nimi: oma nimi tai raportti ja päivä */
  function nimi(t, k) {
    k = k || S().kohde;
    if (!t) return "";
    const akt = k && t.id === k.tutkimusId;
    const rap = akt ? k.raportti : t.raportti, p = akt ? k.pvm : t.pvm;
    return t.nimi || [raporttiNimi(rap) || "Tutkimus", p ? UI.pvm(p) : ""].filter(Boolean).join(" ");
  }
  const kaikkiHavainnot = () => S().havainnot.concat(S().muutHavainnot || []);
  const tutkimuksenHavainnot = (tid) => { const k = S().kohde, ens = ensimmainen(k); return kaikkiHavainnot().filter((h) => kuuluu(h, tid, ens)); };
  const monta = (k) => lista(k).length > 1;

  async function vaihda(id) {
    const k = S().kohde;
    if (!k || k.tutkimusId === id || !lista(k).some((t) => t.id === id)) return;
    const kaikki = kaikkiHavainnot();
    kokoa(k); k.tutkimusId = id; jaa(k);
    const [a, m] = jaaHavainnot(kaikki, k);
    S().havainnot = a; S().muutHavainnot = m;
    await App.Model.saveKohde();
  }

  /* Uusi tutkimus: raportti ja nimi. Kohteen tiedot (pohjat, tilat) ovat valmiina. */
  function uusi(onDone) {
    const k = S().kohde;
    let raportti = null, muutAuki = false;
    UI.sheet('<h3 style="margin:0 0 4px">Uusi tutkimus tähän kohteeseen</h3>' +
      '<p class="hint" style="margin:0 0 10px">Pohjakuvat ja tilat ovat valmiina. Aiempien tutkimusten kirjaukset näkyvät pohjakuvassa harmaina, ja niistä tehdään oma raporttinsa.</p>' +
      '<div class="uk-ots" style="margin-top:0">1. Mikä raportti tästä tutkimuksesta tehdään?</div><div data-l></div>' +
      '<label class="field" style="margin-top:12px"><span>2. Tutkimuksen nimi (valinnainen)</span><input type="text" data-nimi placeholder="esim. Kuitunäytteet" autocomplete="off"></label>' +
      '<div class="row-btns" style="margin-top:12px"><button class="btn" data-close>Peruuta</button><button class="btn btn-primary" data-luo disabled>Valitse raportti</button></div>',
    (el, close) => {
      const box = el.querySelector("[data-l]"), luo = el.querySelector("[data-luo]");
      const paint = () => { box.innerHTML = Raportit.listaHtml(raportti, muutAuki); luo.disabled = !raportti; luo.textContent = raportti ? "Aloita tutkimus" : "Valitse raportti"; };
      box.addEventListener("click", (e) => {
        if (e.target.closest("[data-rv-muut]")) { muutAuki = true; paint(); return; }
        const b = e.target.closest("[data-rv]");
        if (b) { raportti = b.dataset.rv; paint(); }
      });
      luo.addEventListener("click", async () => {
        if (!raportti) return;
        const kaikki = kaikkiHavainnot();
        kokoa(k);
        let tutkija = ""; try { tutkija = localStorage.getItem("ks_tutkija") || ""; } catch (e) { /* ohita */ }
        const u = window.Cloud && Cloud.user ? Cloud.user() : null;
        const t = { id: uid(), nimi: el.querySelector("[data-nimi]").value.trim(), luotu: Date.now(), pvm: new Date().toISOString().slice(0, 10), tutkija: (u && u.nimi) || tutkija || "" };
        k.tutkimukset.push(t);
        k.tutkimusId = t.id;
        jaa(k);
        Raportit.aseta(k, raportti, null);
        const [a, m] = jaaHavainnot(kaikki, k);
        S().havainnot = a; S().muutHavainnot = m;
        await App.Model.saveKohde();
        close();
        UI.toast("Uusi tutkimus: " + nimi(t, k), 3000);
        if (onDone) onDone();
      });
      paint();
    });
  }

  /* Tutkimuksen valinta (kohdesivun tutkimusrivi) */
  function valitse(onDone) {
    const k = S().kohde;
    const rivi = (t) => {
      const n = tutkimuksenHavainnot(t.id).length, akt = t.id === k.tutkimusId;
      const rap = akt ? k.raportti : t.raportti;
      return '<button type="button" class="tk-valinta" data-tk="' + t.id + '" aria-pressed="' + akt + '"><span class="tk-n">' + UI.esc(nimi(t, k)) + (akt ? " ✓" : "") +
        '</span><span class="tk-s">' + UI.esc([raporttiNimi(rap), n + (n === 1 ? " kirjaus" : " kirjausta")].filter(Boolean).join(" · ")) + "</span></button>";
    };
    UI.sheet('<h3 style="margin:0 0 4px">Tutkimukset</h3><p class="hint" style="margin:0 0 10px">Uudet kirjaukset, Viimeistele ja raportointipaketti koskevat valittua tutkimusta.</p>' +
      '<div class="tk-lista">' + lista(k).map(rivi).join("") + "</div>" +
      '<div class="row-btns" style="margin-top:12px"><button class="btn" data-uusi>' + UI.icon("plus") + "Uusi tutkimus</button>" +
      '<button class="btn" data-nimea>' + UI.icon("edit") + "Nimeä tämä</button></div>",
    (el, close) => {
      el.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-tk]");
        if (b) {
          if (b.dataset.tk !== k.tutkimusId) { await vaihda(b.dataset.tk); UI.toast("Tutkimus: " + nimi(aktiivinen(k), k)); }
          close(); if (onDone) onDone(); return;
        }
        if (e.target.closest("[data-uusi]")) { close(); setTimeout(() => uusi(onDone), 50); return; }
        if (e.target.closest("[data-nimea]")) {
          const t = aktiivinen(k);
          const v = await UI.promptSheet({ title: "Tutkimuksen nimi", label: "Näkyy kohdesivulla ja raportointipaketissa", value: t.nimi || nimi(t, k), ok: "Tallenna" });
          if (v === null || v === undefined) return;
          t.nimi = v.trim(); await App.Model.saveKohde(); close(); if (onDone) onDone();
        }
      });
    });
  }

  /* Kohdesivun rivi, kun tutkimuksia on useampi */
  function riviHtml(k) {
    if (!monta(k)) return "";
    const t = aktiivinen(k), i = lista(k).indexOf(t) + 1;
    return '<button class="tk-rivi" data-act="tutkimukset"><div class="grow"><div class="tk-k">Tutkimus ' + i + " / " + lista(k).length + '</div><div class="tk-n">' + UI.esc(nimi(t, k)) + "</div></div>" +
      '<span class="btn btn-sm">Vaihda</span></button>';
  }

  /* Aiemman tutkimuksen kirjaus pohjakuvassa (harmaa merkki) */
  function muuKirjaus(h) {
    const k = S().kohde, ens = ensimmainen(k), t = lista(k).find((x) => x.id === (h.tutkimusId || ens));
    const tl = h.sijainti && h.sijainti.tilaId && App.Model.tila(h.sijainti.tilaId);
    const tun = h.kentat && h.kentat.tunnus;
    const avaus = h.menetelma === "avaus";
    UI.sheet('<h3 style="margin:0 0 4px">' + UI.esc(UI.nroLyhyt(h) + " " + M.menetelma(h.menetelma).nimi + (tun ? " " + tun : "")) + "</h3>" +
      '<p class="hint" style="margin:0 0 10px">' + UI.esc(["Tutkimus: " + nimi(t, k), tl ? App.Model.tilaNimi(tl) : "", h.tulos ? M.TULOKSET[h.tulos] : ""].filter(Boolean).join(" · ")) + "</p>" +
      (h.sanelu ? '<p style="margin:0 0 12px">' + UI.esc(h.sanelu.slice(0, 240)) + "</p>" : "") +
      '<div class="row-btns" style="flex-direction:column">' +
      (avaus ? '<button class="btn btn-primary btn-block" data-a="nayte">' + UI.icon("cam") + "Näyte tästä avauksesta</button>" : "") +
      '<button class="btn btn-block" data-a="tahan">' + UI.icon("cam") + "Uusi kirjaus samaan kohtaan</button>" +
      '<button class="btn btn-block" data-a="avaa">Avaa kirjaus (vaihtaa tutkimukseen ' + UI.esc(nimi(t, k)) + ")</button></div>",
    (el, close) => el.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-a]");
      if (!b) return;
      close();
      const base = "#/k/" + k.id + "/kuvaus?paikka=" + encodeURIComponent(h.id);
      if (b.dataset.a === "nayte") location.hash = base + "&menetelma=nayte" + (tun ? "&avaus=" + encodeURIComponent(tun) : "");
      else if (b.dataset.a === "tahan") location.hash = base;
      else { await vaihda(t.id); location.hash = "#/k/" + k.id + "/h/" + h.id; }
    }));
  }

  window.Tutkimukset = { SKALAARIT, TAULUT, varmista, kokoa, jaa, kanoninen, jaaHavainnot, lista, aktiivinen, nimi, monta, vaihda, uusi, valitse, riviHtml, muuKirjaus, kaikkiHavainnot };
})();
