/* =========================================================================
   app.js – tila, malli, reititys ja perusnäkymät (kohteet, kohde, tiedot,
   tutkimussuunnitelma). Muut näkymät: capture.js, card.js, plan.js,
   check.js. Vienti: export.js.
   ========================================================================= */
(function () {
  "use strict";
  const { icon, esc, toast, sheet, confirmSheet, promptSheet, pvm, nro } = UI;

  /* ---------------- Tila ---------------- */
  const S = {
    kohde: null,
    havainnot: [],
    muutHavainnot: [],  // K3.14: saman kohteen muiden tutkimusten kirjaukset (pohjakuvassa harmaina)
    urls: new Map(),   // tiedoston id -> objectURL
    cleanup: null      // näkymän purkufunktio (kamera, sanelu)
  };

  const app = () => document.getElementById("app");

  /* ---------------- Malli ---------------- */
  const Model = {
    newKohde(o) {
      return {
        id: DB.uid("k_"), created: Date.now(), updated: Date.now(),
        nimi: o.nimi || "", osoite: "", projektinro: "", tutkija: o.tutkija || "",
        pvm: new Date().toISOString().slice(0, 10),
        kerrokset: [], tilat: [], suunnitelma: [],
        muisti: {}, viimeisin: null, seuraavaNro: 1,
        luoja: (window.Cloud && Cloud.user() && Cloud.user().id) || null,   // kohdenäkymä: omat kohteet ensin
        pilvi: !!(window.Cloud && Cloud.kirjautunut)      // kirjautuneena kohde synkronoidaan pilveen
      };
    },
    newHavainto(kohde, preset) {
      preset = preset || {};
      const last = kohde.viimeisin || {};
      return {
        id: DB.uid("h_"), kohdeId: kohde.id, tutkimusId: kohde.tutkimusId || null, nro: null, created: Date.now(), updated: Date.now(),
        kuvat: [], aanitteet: [], sanelu: "", tulkinta: "",
        tulos: null, menetelma: preset.menetelma || null, kentat: {}, vahvistettu: false,
        sijainti: {
          kerrosId: preset.kerrosId || last.kerrosId || null,
          tilaId: preset.tilaId || last.tilaId || null,
          rakenneosa: preset.rakenneosa != null ? preset.rakenneosa : (last.rakenneosa || null),
          piste: null
        },
        suunnitelmaId: preset.suunnitelmaId || null,
        kaOsa: preset.kaOsa || null,
        akkOsa: preset.akkOsa || null
      };
    },
    async saveKohde() {
      if (!S.kohde) return;                 // näkymä vaihtui ennen tallennusta (kohde suljettu)
      S.kohde.updated = Date.now();
      await DB.put("kohteet", S.kohde);
      if (S.kohde && S.kohde.pilvi && window.Sync) Sync.soon();
    },
    async saveHavainto(h) {
      if (!S.kohde || S.kohde.id !== h.kohdeId) { h.updated = Date.now(); await DB.put("havainnot", h); return; }   // kohde jo suljettu: tallennus laitteelle
      if (!h.nro) {
        const u = S.kohde.pilvi && window.Cloud ? Cloud.user() : null;
        if (u && u.sarja) {
          // Pilvikohteessa tutkijakohtainen kenttäsarja (TM-05): kaksi offline-tutkijaa ei saa samaa numeroa.
          // Raportille (ZIP) havainnot numeroidaan uudelleen juoksevasti H01, H02 …
          h.sarja = u.sarja; h.tekija = u.id; h.tekijaNimi = u.nimi || u.email;
          h.nro = S.havainnot.filter((x) => x.sarja === u.sarja).reduce((mx, x) => Math.max(mx, x.nro || 0), 0) + 1;
        } else {
          h.nro = S.kohde.seuraavaNro || 1;
          S.kohde.seuraavaNro = h.nro + 1;
          await Model.saveKohde();
          // K5.1: ilman pilveä tekijä asetuksista, jotta kahden puhelimen kirjaukset voi yhdistää jälkikäteen
          const nimi = window.Asetukset ? String(Asetukset.get("tutkija.nimi") || "").trim() : "";
          if (nimi && Asetukset.get("tutkija.kirjaaja") && !h.tekijaNimi) { h.tekijaNimi = nimi; h.tekijaLyhenne = Asetukset.lyhenne(); }
        }
      }
      h.updated = Date.now();
      // Mittausarvot ovat vahvistettuja, kun yhtään kameralukua ei ole kesken, epäonnistunut
      // tai tarkistamatta. Itse kirjoitetut arvot ovat tutkijan omia, eikä niitä tarvitse kuitata.
      if (window.Meter) {
        const open = M.menetelma(h.menetelma).kentat.filter((f) => f.t === "table")
          .some((f) => M.rivit(h, f).some((r) => ["reading", "flagged", "error", "interrupted"].includes(Meter.rowState(r))));
        h.vahvistettu = !open;
      }
      await DB.put("havainnot", h);
      const i = S.havainnot.findIndex((x) => x.id === h.id);
      if (i >= 0) S.havainnot[i] = h; else S.havainnot.push(h);
      if (window.Lampokuvat && h.menetelma === "lampokuvaus") await Lampokuvat.olotHavainnosta(h);   // K3.19: sanellut kuvausolosuhteet
      // Tilaseuranta: sanelussa sanottu tila on tutkijan oma valinta (uusi havainto, ei vanhan muokkaus)
      if (window.Paikannus && h.auto && h.auto.tila === "sanelu" && h.sijainti.tilaId && h.kiinnitetty !== h.sijainti.tilaId && Date.now() - (h.created || 0) < 10 * 60000) {
        h.kiinnitetty = h.sijainti.tilaId; Paikannus.kiinnita(h.sijainti.tilaId);
      }
      // Pohjakuvasta tunnistettu tila vahvistuu, kun se on havainnon sijaintina (tutkija on paikalla ja näkee nimen)
      const tt = h.sijainti && h.sijainti.tilaId && Model.tila(h.sijainti.tilaId);
      if (tt && window.Plan && Plan.confirmRoom(tt, "havainto")) await Model.saveKohde();
      S.havainnot.sort((a, b) => (a.created || 0) - (b.created || 0));
      if (S.kohde && S.kohde.pilvi && window.Sync) Sync.soon();
    },
    async deleteHavainto(h) {
      if (S.kohde && S.kohde.pilvi && window.Sync) setTimeout(() => Sync.soon(), 0);
      // Piirrettyjen kuvien alkuperäiset (h.piirrokset[id].orig) poistetaan samalla
      const alkup = Object.values(h.piirrokset || {}).map((p) => p && p.orig).filter(Boolean);
      for (const f of h.kuvat.concat(h.aanitteet || [], alkup)) await DB.del("tiedostot", f);
      for (const v of Object.values(h.kentat || {})) {
        if (!Array.isArray(v)) continue;
        for (const r of v) if (r && r._ocr) { if (r._ocr.kuva) await DB.del("tiedostot", r._ocr.kuva); if (r._ocr.rajaus) await DB.del("tiedostot", r._ocr.rajaus); }
      }
      await DB.del("havainnot", h.id);
      S.havainnot = S.havainnot.filter((x) => x.id !== h.id);
    },
    /* Muistetut arvot (esim. mittalaite): ensin tämä kohde, sitten tämä laite (edelliset kohteet). */
    muistiGet(key) {
      const v = S.kohde && S.kohde.muisti ? S.kohde.muisti[key] : null;
      if (v) return v;
      try { return localStorage.getItem("ks_muisti_" + key) || null; } catch (e) { return null; }
    },
    muistiSet(key, val) {
      if (S.kohde) { S.kohde.muisti[key] = val; Model.saveKohde(); }
      try { if (val) localStorage.setItem("ks_muisti_" + key, val); } catch (e) { /* ohita */ }
    },
    kerros(id) { return S.kohde.kerrokset.find((k) => k.id === id) || null; },
    tila(id) { return S.kohde.tilat.find((t) => t.id === id) || null; },
    kohta(id) { return S.kohde.suunnitelma.find((p) => p.id === id) || null; },
    havainto(id) { return S.havainnot.find((h) => h.id === id) || null; },
    /* Kirjaus mistä tahansa kohteen tutkimuksesta (K3.14) */
    havaintoKaikista(id) { return S.havainnot.concat(S.muutHavainnot || []).find((h) => h.id === id) || null; },

    /* Tilan nimi: tunnus ja nimi. Lähtötietojen paikkanimi "Tila 118" jätetään pois (toistaisi numeron). */
    tilaNimi(t) {
      if (!t) return "";
      const n = String(t.nimi || "").trim(), tu = String(t.tunnus || "").trim();
      const turha = !n || n.toLowerCase() === tu.toLowerCase() || n.toLowerCase() === ("tila " + tu).toLowerCase();
      return [tu, turha ? "" : n].filter(Boolean).join(" ") || n;
    },

    sijaintiTeksti(s) {
      if (!s) return "";
      const k = Model.kerros(s.kerrosId), t = Model.tila(s.tilaId);
      const useita = S.kohde && S.kohde.kerrokset.length > 1;      // yksi kerros: kerrosta ei toisteta
      return [useita && k && k.nimi, Model.tilaNimi(t) || (s.piste ? "kohta pohjakuvassa" : ""), s.rakenneosa].filter(Boolean).join(" · ");
    },

    /* K4: tulos näkyy vain, kun tutkija on valinnut sen (tai kuntotarkastuksen ja kuntoarvion osioissa).
       Sanelusta tai tarkistuslistasta päätelty tulos ei kulje raporttiin tutkijan nimissä. */
    tulos(h) {
      if (!h || !h.tulos) return null;
      const ka = (window.AKK && AKK.aktiivinen()) || (window.Kuntoarvio && Kuntoarvio.aktiivinen());
      return ka || !(h.auto && h.auto.tulos) ? h.tulos : null;
    },

    tilaStatus(t) {
      const obs = S.havainnot.filter((h) => h.sijainti && h.sijainti.tilaId === t.id);
      if (obs.some((h) => Model.tulos(h) === "poikkeama")) return "poikkeama";
      // K4: kirjaus ei tee tilasta tarkastettua; Tarkastettu on tutkijan kuittaus
      if (t.merkinta && t.merkinta.tila === "tarkastettu") return "tarkastettu";
      if (obs.length) return "kirjauksia";
      if (t.merkinta && t.merkinta.tila === "ei_paasya") return "ei_paasya";
      if (t.merkinta && t.merkinta.tila === "rajattu") return "rajattu";   // tutkimuksen rajaus (K3.10)
      return "ei_tutkittu";
    },

    kohtaTehty(p) {
      // Olosuhdeseurannassa tehty = kirjatut mittalaitteet
      if (M.menetelma(p.menetelma).akk) { const e = window.AKK ? AKK.edistyminen() : { n: 0, all: 1 }; return e.n >= e.all ? (p.maara || 1) : 0; }
      if (M.menetelma(p.menetelma).kuntoarvio) { const e = window.Kuntoarvio && S.kohde.kuntoarvio ? Kuntoarvio.edistyminen() : { n: 0, all: 1 }; return e.n >= e.all ? (p.maara || 1) : 0; }
      // Usea seurantakohta (esim. paine-erot ja T/RH/CO2): laitteet jaetaan kohdille järjestyksessä
      if (M.menetelma(p.menetelma).seuranta) {
        let n = (S.kohde.seuranta || []).filter((x) => x.nro).length;
        const all = S.kohde.suunnitelma.filter((q) => M.menetelma(q.menetelma).seuranta && !q.pois);
        if (p.pois || all.length < 2) return n;
        for (const q of all) { const t = Math.min(n, q.maara || 1); if (q === p) return t; n -= t; }
        return 0;
      }
      let linked = S.havainnot.filter((h) => h.suunnitelmaId === p.id);
      // K3.16: lämpökuvauksessa tehty = LK-merkinnät (ja kohtaan liitetyt kirjaukset)
      if (p.menetelma === "lampokuvaus") return linked.length + (S.kohde.lampokuvat || []).length;
      // Rakenneavauksen kohtaan liitetyt näytteet lasketaan erikseen (kohtaNaytteet)
      if (p.menetelma === "avaus") linked = linked.filter((h) => h.menetelma !== "nayte");
      // Märkätilakartoitus lasketaan asunnoittain (yhdessä asunnossa useita märkätiloja)
      if (M.menetelma(p.menetelma).laskenta === "asunto") return new Set(linked.map((h) => String(h.kentat.asunto || h.id).toUpperCase())).size;
      return linked.length;
    },
    kohtaValmis(p) { return !!p.pois || Model.kohtaOdottaa(p) || (Model.kohtaTehty(p) >= (p.maara || 1) && Model.kohtaNaytteet(p) >= (p.naytteet || 0)); },
    /* K3.23: myöhemmän vaiheen ehdollinen kohta, jota ei ole aloitettu (ensimmäinen kirjaus aloittaa sen) */
    kohtaOdottaa(p) { return !!(p && p.odottaa && !p.pois && !S.havainnot.some((h) => h.suunnitelmaId === p.id)); },
    /* Rakenneavaus + näytteet samassa kohdassa: "rakenneavaus 4 kpl, näyte jokaisesta" */
    kohtaNaytteet(p) { return p.naytteet ? S.havainnot.filter((h) => h.suunnitelmaId === p.id && h.menetelma === "nayte").length : 0; },
    kohtaSopii(p, mid) { return !!p && (p.menetelma === mid || (mid === "nayte" && p.menetelma === "avaus" && (p.naytteet || 0) > 0)); },
    kohtaMaaraTeksti(p) {
      return Model.kohtaTehty(p) + "/" + (p.maara || 1) + (p.naytteet ? " · näytteet " + Model.kohtaNaytteet(p) + "/" + p.naytteet : "");
    },

    kohtaNimi(p) {
      const m = M.menetelma(p.menetelma);
      return m.nimi + (p.kuvaus ? ": " + p.kuvaus : "");
    },

    edistyminen() {
      // K3.23: odottavat myöhemmän vaiheen kohdat lasketaan erikseen (eivät ole tehtyjä eivätkä avoimia)
      const odottaa = S.kohde.suunnitelma.filter(Model.kohtaOdottaa).length;
      const all = S.kohde.suunnitelma.length - odottaa;
      const done = S.kohde.suunnitelma.filter((p) => Model.kohtaValmis(p) && !Model.kohtaOdottaa(p)).length;
      return { all, done, odottaa };
    },

    url(fileId) {
      if (!fileId) return "";
      return S.urls.get(fileId) || "";
    },
    async ensureUrls(ids) {
      const need = ids.filter((id) => id && !S.urls.has(id));
      for (const id of need) {
        let f = await DB.get("tiedostot", id);
        // Toisen tutkijan kuva: haetaan pilvestä ja tallennetaan laitteelle
        if (!f && S.kohde && S.kohde.pilvi && window.Sync) f = await Sync.haeTiedosto(S.kohde.id, id).catch(() => null);
        if (f && f.blob) S.urls.set(id, URL.createObjectURL(f.blob));
      }
    },
    resetUrls() {
      S.urls.forEach((u) => URL.revokeObjectURL(u));
      S.urls.clear();
    }
  };

  async function loadKohde(id) {
    if (S.kohde && S.kohde.id === id) return true;
    const k = await DB.get("kohteet", id);
    if (!k) return false;
    Model.resetUrls();
    // K3.14: kohteessa voi olla useampi tutkimus; näkyvissä on aktiivisen tutkimuksen työmuoto
    if (window.Tutkimukset) Tutkimukset.jaa(k);
    S.kohde = k;
    const kaikki = (await DB.byKohde("havainnot", id)).sort((a, b) => (a.created || 0) - (b.created || 0));
    // Vanhat näytetyyppien nimet ja merkkiainekokeen tulos uusiin (versio 41)
    for (const h of kaikki) if (M.muunnaVanha(h)) await DB.put("havainnot", h);
    [S.havainnot, S.muutHavainnot] = window.Tutkimukset ? Tutkimukset.jaaHavainnot(kaikki, k) : [kaikki, []];
    if (window.Paikannus) Paikannus.kohdeAuki(S.kohde);
    if (k.pilvi) { k.avattu = Date.now(); DB.put("kohteet", k); }      // vain laitteella: siivous vanhoista kohteista
    return true;
  }

  /* ---------------- Yhteiset osat ---------------- */
  /* Paluupainikkeessa lukee, minne pääsee (K3.3): ← Kohteet, ← Kohde, ← Kirjaus */
  function paluuTeksti(b) {
    if (!b || b === "#/" || b === "#") return "Kohteet";
    if (/^#\/k\/[^/?]+$/.test(b)) return "Kohde";
    if (/^#\/k\/[^/]+\/h\/[^/?]+$/.test(b)) return "Kirjaus";
    const nim = { kuntoarvio: "Kuntoarvio", akk: "Kuntotarkastus", seuranta: "Seuranta", lahtotiedot: "Lähtötiedot", pohja: "Pohjakuva", lahto: "Purku", havainnot: "Kirjaukset", asetukset: "Asetukset", menetelmat: "Menetelmät", taidot: "Taidot" };
    const m = b.match(/^#\/(?:k\/[^/]+\/)?([a-z]+)/);
    return (m && nim[m[1]]) || "Takaisin";
  }
  function topbar(o) {
    return '<header class="topbar' + (o.wrap ? " tb-wrap" : "") + '">' +
      (o.back ? '<a class="tb-back tb-back-t" href="' + o.back + '">' + icon("back") + "<span>" + esc(o.backLabel || paluuTeksti(o.back)) + "</span></a>"
              : '<img class="tb-logo" src="pbm-logo.png" alt="">') +
      '<div class="tb-title"><h1>' + esc(o.title) + "</h1>" + (o.sub ? '<span class="sub">' + esc(o.sub) + "</span>" : "") + "</div>" +
      (o.right || "") + "</header>";
  }

  function uusiTeksti() { return (window.Kuntoarvio && Kuntoarvio.aktiivinen()) || (window.AKK && AKK.aktiivinen()) ? "Uusi havainto" : "Uusi kirjaus"; }
  /* Alapalkki (Teemu 25.11.2026): Muistio – Kamera – Sanelu. Sanelu: pidä pohjassa (sanelu.js). */
  function bottomnav(active) {
    const k = S.kohde.id;
    const kam = S.kamera || "#/k/" + k + "/kuvaus";
    return '<nav class="kalapalkki">' +
      // K4: kolme selkeää tapaa aloittaa, jokaisessa lyhyt selite (Teemu 9.12.2026: iso painike pois, alapalkki aina peukalon alla)
      '<a class="ka-btn" href="#/k/' + k + '/muistio"' + (active === "muistio" ? ' aria-current="page"' : "") + ">" + icon("edit") + "<span>Muistiinpano</span><small>ilman kuvaa</small></a>" +
      '<a class="ka-btn ka-kamera" href="' + kam + '">' + icon("cam") + "<span>" + uusiTeksti() + "</span><small>kuva + sanelu</small></a>" +
      '<button class="ka-btn ka-sanelu" type="button" data-sanelu aria-label="Sanele: pidä pohjassa tai napauta">' + icon("mic") + "<span>Sanele</span><small>pidä pohjassa</small></button>" +
      "</nav>";
  }

  /* Kameran osoite alapalkkiin (esim. pohjakuvasta: valittu kerros). Erillistä kelluvaa painiketta ei enää ole. */
  function fab(href) { S.kamera = href; return ""; }

  function pinClass(h) {
    const tl = Model.tulos(h);
    return tl === "poikkeama" ? "p-note" : tl === "ok" ? "p-ok" : "p-n";
  }

  /* Varmuuskopion tila: onko kohteessa muutoksia viimeisen ZIP-viennin jälkeen */
  function vientiTila(k, hav) {
    const muutos = Math.max(k.updated || 0, ...(hav || []).map((h) => h.updated || 0));
    if (k.pilvi) return { msg: "" };      // pilvikohde: tiedot ovat pilvessä (synkronoinnin tila kohteessa)
    const tyhja = !(hav || []).length && !(k.seuranta || []).length && !(k.yleiskuvat || []).length;
    if (tyhja) return { msg: "" };
    if (!k.viety) return { msg: "Ei vielä viety: tiedot vain tällä laitteella", cls: "warn" };
    if (muutos > k.viety + 3000) return { msg: "Muutoksia viennin " + UI.pvm(k.viety) + " jälkeen: vie uusi paketti", cls: "warn" };
    return { msg: "Viety " + UI.pvm(k.viety), cls: "ok" };
  }

  /* Oma kohde: tutkijan luoma tai kirjaama (pilvi), tai kohteen Tutkija-kentässä on tämän laitteen tutkijan nimi.
     Toisen tutkijan kohteet (esim. tiimiin lisätty) näkyvät listan lopussa. */
  function minaTunnisteet() {
    const u = window.Cloud && Cloud.user ? Cloud.user() : null;
    let nimi = ""; try { nimi = localStorage.getItem("ks_tutkija") || ""; } catch (e) { /* ohita */ }
    const nimet = [nimi, u && u.nimi, u && u.email && u.email.split("@")[0]].filter(Boolean).map((x) => x.trim().toLowerCase()).filter((x) => x.length >= 2);
    return { id: u && u.id, nimet };
  }
  function onOma(k, hav) {
    const me = minaTunnisteet();
    if (!me.id && !me.nimet.length) return true;
    if (me.id && (k.luoja === me.id || (hav || []).some((h) => h.tekija === me.id))) return true;
    const t = String(k.tutkija || "").toLowerCase();
    if (!t) return !k.pilvi;               // oma laitekohde ilman tutkijan nimeä
    return me.nimet.some((n) => t.includes(n) || n.includes(t));
  }

  /* K4: asennus aloitusnäyttöön. Linkin saanut tutkija näkee ohjeen, kunnes sovellus on asennettu. */
  let asennusKehote = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); asennusKehote = e; const b = document.querySelector("[data-act=asenna]"); if (b) b.classList.remove("hidden"); });
  window.addEventListener("appinstalled", () => { asennusKehote = null; const c = document.querySelector(".asennus"); if (c) c.remove(); });
  function asennettu() { try { return matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; } catch (e) { return false; } }
  function asennusKortti() {
    if (asennettu()) return "";
    let piilossa = false; try { piilossa = localStorage.getItem("ks.asennus.ohita") === "1"; } catch (e) { /* ohita */ }
    if (piilossa) return "";
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent), samsung = /SamsungBrowser/i.test(navigator.userAgent);
    const ohje = ios ? "Safarissa: Jaa-painike → <b>Lisää Koti-valikkoon</b>."
      : samsung ? "Avaa tämä osoite <b>Chromessa</b> (Samsung Internet ei asenna oikein) ja valitse ⋮ → <b>Asenna sovellus</b>."
      : "Chromessa: ⋮ → <b>Asenna sovellus</b> (tai <i>Lisää aloitusnäyttöön</i>).";
    return '<section class="card asennus"><div class="card-b"><div class="u-rivi"><h2 class="grow">Asenna Kirjuri puhelimeen</h2><button class="link" data-act="asennusOhita">Myöhemmin</button></div>' +
      '<p style="margin:6px 0 10px">Asennettuna Kirjuri aukeaa omana sovelluksenaan ja toimii myös ilman verkkoa. ' + ohje + "</p>" +
      '<button class="btn btn-primary btn-block' + (asennusKehote ? "" : " hidden") + '" data-act="asenna">' + icon("download") + "Asenna nyt</button></div></section>";
  }

  /* ---------------- Näkymä: kohteet ---------------- */
  async function viewHome(seq) {
    S.kohde = null;
    if (window.Paikannus) Paikannus.pysayta();
    Model.resetUrls();
    const kohteet = (await DB.all("kohteet")).sort((a, b) => b.updated - a.updated);
    const est = await DB.usage();
    const omat = [], muut = [];
    const rivi = (k, hav) => {
      const st = vientiTila(k, hav);
      return '<a class="row" href="#/k/' + k.id + '" data-haku="' + esc([k.nimi, k.osoite, k.projektinro, k.tutkija].filter(Boolean).join(" ").toLowerCase()) + '" style="text-decoration:none;color:inherit"><div class="grow"><div class="t">' + esc(k.nimi || "Nimetön kohde") +
        '</div><div class="s">' + esc([k.osoite, k.pvm ? UI.pvm(k.pvm) : "", hav.length + (hav.length === 1 ? " kirjaus" : " kirjausta"), k.pilvi ? "pilvessä" : ""].filter(Boolean).join(" · ")) + "</div>" +
        (st.msg ? '<div class="s vienti ' + st.cls + '">' + esc(st.msg) + "</div>" : "") + "</div>" + icon("back", "flip") + "</a>";
    };
    for (const k of kohteet) {
      const hav = await DB.byKohde("havainnot", k.id);
      (onOma(k, hav) ? omat : muut).push(rivi(k, hav));
    }
    // Ilman tunnistetta (ei tutkijan nimeä eikä kirjautumista) kaikki kohteet ovat yhdessä listassa
    if (!omat.length) { omat.push(...muut); muut.length = 0; }
    const haku = kohteet.length > 6 ? '<label class="field" style="margin:0 0 10px"><input type="search" data-haku-input placeholder="Hae kohdetta nimellä, osoitteella tai numerolla"></label>' : "";
    const rows = omat.join(""), muutRows = muut.join("");
    // Nopeassa siirtymässä uudempi näkymä on jo piirretty: vanha etusivu ei saa peittää sitä
    if (seq && seq !== renderSeq) return;
    // Etusivu = Omat kohteet (K3.3). Tili, tietosuoja ja työkalut ovat Asetuksissa (rattaan takana ja sivun lopussa).
    app().innerHTML = topbar({ title: "Omat kohteet", sub: "Kirjuri", right: '<a class="tb-asetus" href="#/asetukset" aria-label="Asetukset">' + icon("gear") + "</a>" }) +
      '<main class="view no-nav">' +
      (Dictation.supported() || (Dictation.tila && Dictation.tila().MODE === "laite") ? "" : '<div class="alert info">' + icon("alert") + "<div>Tämä selain ei tue puheentunnistusta. Sanelut tallennetaan äänitteinä, ja tekstin voi kirjoittaa tai sanella näppäimistön mikrofonilla.</div></div>") +
      '<button class="btn btn-primary btn-block uk-iso" data-act="newKohde">' + icon("plus") + "Uusi kohde</button>" +
      asennusKortti() +
      (kohteet.length ? haku + '<section class="card"><div class="card-h"><h2>' + (muut.length ? "Omat kohteet" : "Kohteet") + '</h2><span class="meta">' + omat.length + "</span></div>" + rows + "</section>" +
          (muut.length ? '<details class="card vocab" data-muut><summary class="card-h"><h2>Muiden kohteet</h2><span class="meta">' + muut.length + "</span></summary>" + muutRows + "</details>" : "")
        : '<section class="card"><div class="card-h"><h2>Näin pääset alkuun</h2></div><div class="card-b"><ol class="start-steps">' +
          "<li><b>Uusi kohde.</b> Valitse raportti ja anna kohteelle nimi. Lähtötietopaketin, pohjakuvan ja tarjouksen voi tuoda, jos ne ovat valmiina.</li>" +
          "<li><b>Uusi kirjaus.</b> Ota kuva ja kerro, mitä teet ja näet: ”RH-mittaus olohuoneen lattiaan, syvyys 40, RH 82, lämpötila 20”. Menetelmä, tila ja lukemat tunnistetaan puheesta, ja sovellus kertoo, mitä raportti vielä tarvitsee.</li>" +
          "<li><b>Purku ja raportti.</b> Täydennä kesken jääneet kirjaukset (esim. autossa) ja vie aineisto ZIP-pakettina raportointiin.</li></ol>" +
          '<p class="hint" style="margin:8px 0 0">Tiedot tallentuvat vain tähän puhelimeen, kunnes viet ne. Vie paketti jokaisen kenttäpäivän päätteeksi.</p></div></section>') +
      (window.Cloud && Cloud.enabled ? "<div data-pilvikohteet></div>" : "") +
      '<details class="card vocab"><summary class="card-h"><h2>Asetukset, tili ja työkalut</h2></summary><div class="card-b">' +
      (window.CloudUI ? CloudUI.accountHtml() : "") +
      '<a class="btn btn-block" href="#/asetukset">' + icon("edit") + "Asetukset</a>" +
      '<div style="height:10px"></div><a class="btn btn-block" href="#/taidot">' + icon("edit") + "Taidot ja opit" + (window.Taidot && Taidot.ehdotukset().length ? " (" + Taidot.ehdotukset().length + " uutta)" : "") + "</a>" +
      '<div style="height:10px"></div><a class="btn btn-block" href="#/menetelmat">' + icon("list") + "Menetelmät</a>" +
      '<div style="height:10px"></div><a class="btn btn-block" href="#/sanasto">' + icon("edit") + "Sanasto</a>" +
      '<div style="height:10px"></div><button class="btn btn-block" data-act="restore">' + icon("upload") + "Palauta varmuuskopio tai tuo kenttälomakkeesta (ZIP)</button>" +
      '<p class="hint">' + (window.Cloud && Cloud.enabled ? "Kirjaukset tallentuvat ensin tähän puhelimeen ja siirtyvät organisaation pilveen (vain kohteen tiimi näkee ne). ZIP-paketti viedään raportointia varten." : "Tiedot tallentuvat vain tälle laitteelle. Vie kohde ZIP-pakettina raportointia ja varmuuskopiota varten.") +
      (est && est.usage ? " Käytössä " + (est.usage / 1048576).toFixed(0) + " Mt." : "") + "</p>" + '<div data-puhe></div>' + "</div></details>" +
      '<p class="hint" style="text-align:center;margin-top:18px">Versio ' + esc(window.APP_VERSION) + '</p>' +
      "</main>";
    const hk = app().querySelector("[data-haku-input]");
    if (hk) hk.oninput = () => {
      const q = hk.value.trim().toLowerCase();
      app().querySelectorAll("a.row[data-haku]").forEach((a) => { a.style.display = !q || a.dataset.haku.includes(q) ? "" : "none"; });
      const d = app().querySelector("[data-muut]"); if (d && q) d.open = true;
    };
    if (window.CloudUI) CloudUI.bindHome(app());
    // K4: kohteesta poistuttaessa muistutus, jos kirjauksia ei ole viety (tiedot vain tässä puhelimessa)
    const ed = S.edellinenKohde; S.edellinenKohde = null;
    if (ed) {
      const kk = kohteet.find((x) => x.id === ed);
      if (kk && !kk.pilvi) {
        const hv = await DB.byKohde("havainnot", kk.id), st = vientiTila(kk, hv);
        if (st.cls === "warn" && hv.length) setTimeout(() => toast((kk.nimi || "Kohde") + ": kirjaukset ovat vain tässä puhelimessa", 6000, { label: "Vie nyt", fn: () => { location.hash = "#/k/" + kk.id + "/lahto"; } }), 400);
      }
    }
    if (window.Dictation && Dictation.puheKortti) Dictation.puheKortti(app().querySelector("[data-puhe]"));
  }

  /* ---------------- Näkymä: kohde ---------------- */
  /* Seuraavaksi tehtävä suunnitelman kohta: edellisen havainnon kohta, jos kesken; muuten ensimmäinen kesken oleva. */
  function seuraavaKohta() {
    const k = S.kohde;
    const kesken = k.suunnitelma.filter((p) => !Model.kohtaValmis(p));
    if (!kesken.length) return null;
    const ed = S.havainnot.slice().sort((a, b) => b.updated - a.updated)[0];
    const edP = ed && kesken.find((p) => p.id === ed.suunnitelmaId || (!ed.suunnitelmaId && p.menetelma === ed.menetelma));
    return edP || kesken[0];
  }
  const kohtaHref = (p) => {
    const m = M.menetelma(p.menetelma), k = S.kohde.id;
    if (m.kuntoarvio) return "#/k/" + k + "/kuntoarvio";
    if (m.akk) return "#/k/" + k + "/akk";
    if (m.seuranta) return "#/k/" + k + "/kuvaus?laite=1";   // K3.9: mittalaite suoraan kamerasta
    if (p.menetelma === "lampokuvaus") return "#/k/" + k + "/lampo";   // K3.16: LK-merkinnät pohjakuvaan
    // Avaukset tehty, näytteitä puuttuu: suoraan näytteenottoon
    if (p.naytteet && Model.kohtaTehty(p) >= (p.maara || 1)) return "#/k/" + k + "/kuvaus?kohta=" + p.id + "&menetelma=nayte";
    return "#/k/" + k + "/kuvaus?kohta=" + p.id;
  };

  /* Kirjaus kohdesivun listassa: kuva, otsikko, sanelun alku, puutteet */
  function kirjausRivi(h) {
    const k = S.kohde, m = h.menetelma ? M.menetelma(h.menetelma) : null;
    const t = h.sijainti && h.sijainti.tilaId ? Model.tila(h.sijainti.tilaId) : null;
    const tun = h.kentat && h.kentat.tunnus;
    const u = Model.url(h.kuvat[0]);
    const puut = Check.havaintoPuutteet(h);
    const ots = nro(h) + " " + (m ? m.nimi : "Menetelmä puuttuu") + (tun ? " " + tun : "") + (t ? " · " + Model.tilaNimi(t) : "");
    const ala = [h.sanelu ? (h.sanelu.length > 80 ? h.sanelu.slice(0, 80) + "…" : h.sanelu) : (h.aanitteet && h.aanitteet.length ? "Sanelu äänitteenä" : ""), h.kuvat.length ? h.kuvat.length + " kuva" + (h.kuvat.length > 1 ? "a" : "") : "ei kuvia"].filter(Boolean).join(" · ");
    return '<a class="kr' + (puut.length ? " puute" : "") + '" href="#/k/' + k.id + "/h/" + h.id + '"><span class="kr-kuva">' + (u ? '<img src="' + u + '" alt="">' : icon("mic")) + "</span>" +
      '<span class="kr-teksti"><span class="kr-ots">' + esc(ots) + '</span><span class="kr-ala">' + esc(ala) + "</span>" +
      (puut.length ? '<span class="kr-puute">Raporttia varten vielä: ' + esc(puut.slice(0, 3).join(", ")) + "</span>" : "") + "</span></a>";
  }

  /* Lisää toimintoja -rivit (harvemmin tarvittavat) */
  function lisaaRivit(k) {
    const docs = KaLahto.siirra(k).length;
    const ykN = (k.yleiskuvat || []).length, seurN = (k.seuranta || []).length;
    const kaPlan = k.suunnitelma.some((p) => M.menetelma(p.menetelma).kuntoarvio), seurPlan = k.suunnitelma.some((p) => M.menetelma(p.menetelma).seuranta);
    const lisaNappi = (act, ic, t, sub) => '<button class="row" data-act="' + act + '" style="width:100%;text-align:left;background:none;border:0;font:inherit;color:inherit;cursor:pointer">' + icon(ic) + '<div class="grow"><div class="t">' + esc(t) + '</div>' +
      (sub ? '<div class="s">' + esc(sub) + "</div>" : "") + "</div>" + icon("back", "flip") + "</button>";
    const lisaRivi = (href, ic, t, sub) => '<a class="row" href="' + href + '" style="text-decoration:none;color:inherit">' + icon(ic) + '<div class="grow"><div class="t">' + esc(t) + '</div>' +
      (sub ? '<div class="s">' + esc(sub) + "</div>" : "") + "</div>" + icon("back", "flip") + "</a>";
    return lisaRivi("#/k/" + k.id + "/havainnot", "list", "Kaikki kirjaukset", S.havainnot.length + " kirjausta · haku ja tiloittain") +
      (S.havainnot.length && k.suunnitelma.length ? lisaRivi("#/k/" + k.id + "/kalusto", "check", "Kalusto mukaan", (() => { const e = Kalusto.laske(); return e.n + " / " + e.all + " pakattu"; })()) : "") +
      // K4: ei-käytettävissä-rivi pois (ei toimintoa); nimi Tilaehdotus, jotta se ei sekoitu olosuhdeseurantaan

      (window.Paikannus && Paikannus.saatavilla(k) ? (() => {
        const t = Paikannus.tilanne(), o = Paikannus.osumat();
        return '<button class="row" data-act="paikannus" style="width:100%;text-align:left;background:none;border:0">' + icon("pin") + '<div class="grow"><div class="t">Tilaehdotus askelista: ' + (k.paikannus ? "päällä" : "pois") + '</div><div class="s">' +
          esc(k.paikannus ? (t.virhe ? t.virhe : !t.on ? "Napauta käynnistääksesi anturit" : t.alussa ? "Alkaa ensimmäisestä tilavalinnasta" : "Ehdottaa tiloja kirjauksessa") +
            (o.n ? " · osumat " + (o.top1 || 0) + "/" + o.n + " ensimmäisenä, " + (o.top3 || 0) + "/" + o.n + " kolmen joukossa" : "")
            : "Ehdottaa kirjauksessa todennäköisimmän tilan askelten ja kompassin perusteella. Näyttö pysyy päällä; taskussa näyttö pimenee.") + "</div></div>" +
          '<span class="chip" aria-pressed="' + !!k.paikannus + '" style="pointer-events:none">' + (k.paikannus ? "Päällä" : "Pois") + "</span></button>" +
          (Paikannus.lokiPituus() ? '<button class="row" data-act="paikannusLoki" style="width:100%;text-align:left;background:none;border:0">' + icon("download") +
            '<div class="grow"><div class="t">Vie seurannan loki</div><div class="s">Tiedosto seurannan säätöä varten · ' + Paikannus.lokiPituus() + " riviä · ei kuvia, sanelua eikä nimiä</div></div></button>" : "");
      })() : "") +
      lisaNappi("galleria", "image", "Kuvia galleriasta", "Puhelimen omalla kameralla otetut kuvat kirjauksiin ottoajan mukaan") +
      lisaNappi("piirustukset", "list", "Piirustukset ja asiakirjat", (() => { const n = KaLahto.siirra(k).filter((x) => x.tapa === "kuva").length; return n ? n + " kuvattu kohteessa · kuvaa lisää" : "Kuvaa paperipiirustus kohteessa tai lisää galleriasta"; })()) +
      lisaRivi("#/k/" + k.id + "/yleiskuvat", "image", "Yleiskuvat", ykN ? ykN + " kuvaa" : "Julkisivut ja tilat ilman havaintoa") +
      (seurPlan ? "" : lisaRivi("#/k/" + k.id + "/seuranta", "pin", "Olosuhdeseuranta", seurN ? seurN + " mittalaitetta" : "Mittalaitteiden sijainnit")) +
      (k.suunnitelma.some((p) => p.menetelma === "lampokuvaus") ? "" : lisaRivi("#/k/" + k.id + "/lampo", "pin", "Lämpökuvaus", (k.lampokuvat || []).length ? k.lampokuvat.length + " LK-merkintää" : "LK-merkinnät pohjakuvaan: kohta ja kuvaussuunta")) +
      (kaPlan || k.raportti !== "kuntoarvio" ? "" : lisaRivi("#/k/" + k.id + "/kuntoarvio", "list", "Kuntoarvio", "Rakennusosat, kuntoluokat ja käyttöiät")) +
      (k.suunnitelma.some((p) => M.menetelma(p.menetelma).akk) || k.raportti !== "asuntokauppa" ? "" : lisaRivi("#/k/" + k.id + "/akk", "list", "Asuntokaupan kuntotarkastus", window.AKK && k.akk ? (() => { const e = AKK.edistyminen(); return e.n + " / " + e.all + " osiota käyty"; })() : "Osiot, poikkeamat ja rajaukset")) +
      lisaRivi("#/k/" + k.id + "/suunnitelma", "edit", "Muokkaa suunnitelmaa", "") +
      (k.tilat.length ? '<button class="row" data-act="rajaus" style="width:100%;text-align:left;background:none;border:0;font:inherit;color:inherit">' + icon("check") + '<div class="grow"><div class="t">Tutkimuksen rajaus</div><div class="s">' +
        esc((() => { const n = k.tilat.filter((t) => Model.tilaStatus(t) === "rajattu").length; return n ? (k.tilat.length - n) + " / " + k.tilat.length + " tilaa tutkimuksessa" : "Valitse tutkittavat tilat"; })()) + "</div></div>" + icon("back", "flip") + "</button>" : "") +
      lisaRivi("#/k/" + k.id + "/lahtotiedot", "download", "Lähtötiedot", docs ? docs + " tiedostoa" : "Lähtötietopaketti, tarjous, pohjakuvat, asiakirjat");
  }

  /* K3.7: lähtötietojen huomiot ja aiemmat tutkimukset yhtenä avattavana rivinä */
  function lahtoHuomiotHtml(k) {
    const hu = k.huomiot || [], aiemmat = window.Katselmus ? Katselmus.aiemmat() : [];
    if (!hu.length && !aiemmat.length) return "";
    const rap = new Set(aiemmat.map((x) => [x.raportti, x.pvm].filter(Boolean).join(" ") || "Aiempi tutkimus")).size;
    const sub = [hu.length ? hu.length + (hu.length === 1 ? " huomio" : " huomiota") : "", rap ? rap + (rap === 1 ? " aiempi raportti" : " aiempaa raporttia") : ""].filter(Boolean).join(" · ");
    return '<details class="u-lt-huom"><summary class="row">' + icon("alert") + '<div class="grow"><div class="t">Lähtötiedot</div><div class="s">' + esc(sub) + "</div></div>" + icon("back", "down") + "</summary>" +
      '<div class="u-lt-sis">' + (hu.length ? '<h3 class="as-ryhma">Huomioitavaa</h3><ul class="aiemmat-l">' + hu.map((h) => "<li>" + esc(h.teksti) + "</li>").join("") + "</ul>" : "") +
      (aiemmat.length ? Katselmus.aiemmatKorttiHtml().replace("<details", '<details open').replace('class="card vocab"', 'class="vocab u-lt-aiemmat"') : "") + "</div></details>";
  }
  /* K3.7: pohjakuva rajataan piirustusalueeseen tilojen sijaintien perusteella (nimiö ja tyhjä reuna pois).
     Rajaus on pelkkä näkymä: kuva, merkit ja napautuksen koordinaatit pysyvät koko kuvan mukaisina. */
  function rajaaPohja(up, ker, uz) {
    const ps = S.kohde.tilat.filter((t) => t.kerrosId === ker.id && t.pos).map((t) => t.pos);
    if (ps.length < 3) return;
    const img = up.querySelector("img"), inner = up.querySelector(".zinner") || up;
    const aseta = () => {
      const w = img.naturalWidth, h = img.naturalHeight;
      if (!w || !h) return;
      const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
      const x0 = Math.max(0, Math.min(...xs) - 0.06), x1 = Math.min(1, Math.max(...xs) + 0.06);
      const y0 = Math.max(0, Math.min(...ys) - 0.07), y1 = Math.min(1, Math.max(...ys) + 0.07);
      if ((x1 - x0) * (y1 - y0) > 0.8) return;      // rajaus ei juuri muuttaisi mitään
      const lev = 1 / (x1 - x0);
      up.style.aspectRatio = ((x1 - x0) * w) + " / " + ((y1 - y0) * h);
      inner.style.width = (lev * 100) + "%";
      inner.style.marginLeft = (-x0 * lev * 100) + "%";
      inner.style.marginTop = (-y0 * lev * (h / w) * 100) + "%";   // marginaali-% lasketaan leveydestä
      up.classList.add("u-rajattu");
      if (uz && uz.state.z <= 1.01) uz.reset();
    };
    if (img.complete && img.naturalWidth) aseta(); else img.addEventListener("load", aseta, { once: true });
  }

  /* ---------------- Näkymä: kohdesivu ----------------
     Kenttälomakkeen selkeys: yksi sivu ylhäältä alas (kohde, seuraavaksi, suunnitelma ja sen
     kirjaukset, muistiinpanot, pohjakuva ja liitteet, Viimeistele, lisää toimintoja).
     Alapalkissa Muistio – Kamera – Sanelu. */
  async function viewKohde() {
    const k = S.kohde;
    S.edellinenKohde = k.id;
    const pr = Model.edistyminen();
    await Model.ensureUrls(S.havainnot.map((h) => h.kuvat[0]).filter(Boolean));
    const lt = k.lahtoTila || {}, docs = KaLahto.siirra(k).length;
    const eiLahtotietoja = !Object.keys(lt).length && !docs && !k.suunnitelma.length && !S.havainnot.length;
    const tutkija = (window.Cloud && Cloud.user() && Cloud.user().nimi) || k.tutkija || "";

    // Seuraavaksi-kortti
    const nx = seuraavaKohta();
    let seur = "";
    if (eiLahtotietoja) {
      // K4: katselmuksessa perushaastattelu näkyy heti myös ilman lähtötietoja
      seur = (!k.suunnitelma.length && Katselmus.seuraavaHtml() || "") + '<a class="row u-lt" href="#/k/' + k.id + '/lahtotiedot">' + icon("download") + '<div class="grow"><div class="t">Lähtötiedot</div><div class="s">Lähtötietopaketti, tarjous, pohjakuvat tai asiakirjat. Voit aloittaa kirjaukset myös ilman.</div></div>' + icon("back", "flip") + "</a>";
    } else if (!k.suunnitelma.length && Katselmus.seuraavaHtml()) {
      seur = Katselmus.seuraavaHtml();
    } else if (nx) {
      const m = M.menetelma(nx.menetelma), tehty = Model.kohtaTehty(nx), maara = nx.maara || 1;
      const st = window.Paikannus && Paikannus.ehdotukset ? Paikannus.ehdotukset(1)[0] : null;
      // K3.7: yksi rivi Uuden kirjauksen alla; Kirjaa avaa kameran suoraan tähän kohtaan
      seur = '<a class="u-seur" href="' + kohtaHref(nx) + '"><span class="grow"><span class="u-seur-k">Seuraavaksi suunnitelmasta</span>' +
        '<span class="u-seur-t">' + esc(m.nimi + " · " + tehty + "/" + maara) + "</span>" + (st ? '<span class="u-seur-s">Olet: ' + esc(Model.tilaNimi(st.tila)) + "</span>" : "") + "</span>" +
        '<span class="u-seur-a">' + (m.kuntoarvio || m.akk || m.id === "lampokuvaus" ? "Avaa" : "Kirjaa") + icon("back", "flip") + "</span></a>";
    }

    // Suunnitelma: kohdat ja niiden kirjaukset (avattavat)
    const auki = S.uAuki || null;
    const kohdanKirjaukset = (p) => S.havainnot.filter((h) => h.suunnitelmaId === p.id);
    let plan = "";
    const odottavat = k.suunnitelma.filter((p) => Model.kohtaOdottaa(p));
    let vaiheOts = false;
    for (const p of k.suunnitelma.filter((p) => !Model.kohtaOdottaa(p)).concat(odottavat)) {
      if (!vaiheOts && Model.kohtaOdottaa(p)) {   // K3.23
        vaiheOts = true;
        plan += '<div class="pl-vaihe">Vaihe ' + (p.vaihe || 2) + ", tarvittaessa" + (p.odottaa.ehto ? '<span>' + esc(p.odottaa.ehto) + "</span>" : "") + "</div>";
      }
      const valmis = Model.kohtaValmis(p), m = M.menetelma(p.menetelma);
      const hs = kohdanKirjaukset(p);
      const puute = hs.filter((h) => Check.havaintoPuutteet(h).length).length;
      const odottaa = Model.kohtaOdottaa(p);
      const tila = p.pois ? "pois" : odottaa ? "odottaa" : puute ? "puute" : valmis ? "valmis" : "kesken";   // K3.7: punainen vain puutteelle
      const merkki = tila === "valmis" ? '<span class="pl-m ok">' + icon("check") + "</span>" : tila === "puute" ? '<span class="pl-m puute">!</span>' : tila === "pois" || tila === "odottaa" ? '<span class="pl-m pois">–</span>' : '<span class="pl-m ' + tila + '"></span>';
      const maaraTxt = m.kuntoarvio && window.Kuntoarvio && Kuntoarvio.aktiivinen() ? (() => { const e = Kuntoarvio.edistyminen(); return e.n + "/" + e.all; })()
        : m.akk && window.AKK && !p.pois ? (() => { const e = AKK.edistyminen(); return e.n + "/" + e.all; })() : p.pois ? "pois" : odottaa ? "vaihe " + (p.vaihe || 2) : Model.kohtaTehty(p) + "/" + (p.maara || 1);
      const nayt = p.naytteet && !p.pois ? "näytteet " + Model.kohtaNaytteet(p) + "/" + p.naytteet : "";
      const ala = p.pois ? "Ei tehdä: " + p.pois.syy : odottaa ? [p.kuvaus || "", nayt].filter(Boolean).join(" · ") : puute ? "Raporttia varten vielä " + puute : [p.kuvaus || "", nayt].filter(Boolean).join(" · ");
      const onAuki = auki === p.id;
      plan += '<div class="pl-kohta' + (onAuki ? " auki" : "") + '"><button class="row pl-row ' + tila + '" data-act="uKohta" data-id="' + p.id + '">' + merkki +
        '<div class="grow"><div class="t">' + esc(m.nimi) + "</div>" + (ala ? '<div class="s">' + esc(ala) + "</div>" : "") + "</div>" +
        '<span class="count">' + esc(maaraTxt) + "</span>" + icon("back", onAuki ? "up" : "down") + "</button>" +
        (onAuki ? '<div class="pl-sis">' + hs.map(kirjausRivi).join("") +
          '<div class="pl-napit"><a class="btn btn-sm" href="' + kohtaHref(p) + '">' + icon(m.kuntoarvio || m.akk ? "list" : m.id === "lampokuvaus" ? "pin" : "cam") + (m.kuntoarvio || m.akk ? "Avaa" : m.seuranta ? "Asenna mittalaite" : m.id === "lampokuvaus" ? "Merkitse lämpökuvat" : "Kirjaus tähän") + "</a>" +
          '<button class="btn btn-sm" data-act="kohtaMenu" data-id="' + p.id + '">Toiminnot…</button></div></div>' : "") + "</div>";
    }
    const planIds = new Set(k.suunnitelma.map((p) => p.id));
    const muut = S.havainnot.filter((h) => !h.suunnitelmaId || !planIds.has(h.suunnitelmaId));
    const muutAuki = auki === "muut" || !k.suunnitelma.length;
    const muutHtml = muut.length ? '<div class="pl-kohta' + (muutAuki ? " auki" : "") + '">' +
      (k.suunnitelma.length ? '<button class="row pl-row" data-act="uKohta" data-id="muut"><span class="pl-m"></span><div class="grow"><div class="t">' + (k.suunnitelma.length ? "Suunnitelman ulkopuoliset" : "Kirjaukset") + "</div></div>" +
        '<span class="count">' + muut.length + "</span>" + icon("back", muutAuki ? "up" : "down") + "</button>" : "") +
      (muutAuki ? '<div class="pl-sis' + (k.suunnitelma.length ? "" : " pl-sis-tasa") + '">' + muut.map(kirjausRivi).join("") + "</div>" : "") + "</div>" : "";

    const puuteN = S.havainnot.filter((h) => (Check.purkuPuutteet ? Check.purkuPuutteet(h) : Check.havaintoPuutteet(h)).length).length;
    const pros = pr.all ? Math.round(pr.done / pr.all * 100) : 0;
    const suunnitelma = k.suunnitelma.length
      ? '<section class="card u-suun"><div class="card-b"><div class="u-rivi"><h2 class="grow">Tutkimussuunnitelma</h2><span class="u-luku">' + pr.done + "/" + pr.all + "</span></div>" +
        '<div class="u-palkki"><span style="width:' + pros + '%"></span></div>' +
        '<div class="u-sub">' + pr.done + " tehty · " + (pr.all - pr.done) + " avoinna" + (pr.odottaa ? " · " + pr.odottaa + " tarvittaessa" : "") + (puuteN ? " · raporttia varten vielä " + puuteN : "") + "</div></div>" +
        plan + muutHtml + "</section>"
      : (muut.length ? '<section class="card u-suun"><div class="card-b"><div class="u-rivi"><h2 class="grow">Kirjaukset</h2><span class="u-luku">' + muut.length + "</span></div></div>" + muutHtml + "</section>" : "");

    // Muistiinpanot
    const ns = (k.muistiinpanot || []).slice().sort((a, b) => b.luotu - a.luotu);
    const klo = (t) => { const d = new Date(t); return d.getHours() + "." + String(d.getMinutes()).padStart(2, "0"); };
    const muistio = ns.length ? '<section class="card"><div class="card-b"><div class="u-rivi"><h2 class="grow">Muistiinpanot</h2><span class="u-luku">' + ns.length + "</span></div>" +
      ns.slice(0, 3).map((n) => { const t = n.sijainti && n.sijainti.tilaId && Model.tila(n.sijainti.tilaId); return '<a class="u-muist" href="#/k/' + k.id + '/muistio"><span class="u-sub">' + esc(klo(n.luotu) + (t ? " · " + Model.tilaNimi(t) : " · yleinen")) + "</span><span>" + esc(n.teksti.length > 120 ? n.teksti.slice(0, 120) + "…" : n.teksti) + "</span></a>"; }).join("") +
      (ns.length > 3 ? '<a class="link" href="#/k/' + k.id + '/muistio">Kaikki ' + ns.length + "</a>" : "") + "</div></section>" : "";

    // Pohjakuva kerrosvälilehtineen (K3.3): huoneen napautus aloittaa kirjauksen siihen huoneeseen
    const pohjat = k.kerrokset.filter((e) => e.planId);
    if (!S.uKerros || !pohjat.some((e) => e.id === S.uKerros)) S.uKerros = pohjat[0] ? pohjat[0].id : null;
    const ker = S.uKerros && Model.kerros(S.uKerros);
    if (ker) await Model.ensureUrls([ker.planId]);
    const kerrosN = (e) => S.havainnot.filter((h) => h.sijainti && h.sijainti.kerrosId === e.id).length;
    const arvio = (window.Kuntoarvio && Kuntoarvio.aktiivinen()) || (window.AKK && AKK.aktiivinen());
    const pohja = '<section class="card u-pk"><div class="card-b"><h2 class="u-pk-ots">Pohjakuva' + (ker && pohjat.length === 1 && ker.nimi ? ' <span class="u-pk-ker">· ' + esc(ker.nimi) + "</span>" : "") + "</h2>" +
      (pohjat.length > 1 ? '<div class="u-tabs" role="tablist">' + pohjat.map((e) => { const n = kerrosN(e); return '<button class="u-tab" role="tab" data-act="uKerros" data-id="' + e.id + '" aria-selected="' + (e.id === S.uKerros) + '">' + esc(e.nimi) + (n ? " · " + n : "") + "</button>"; }).join("") + "</div>" : "") +
      (ker ? '<div class="plan-wrap u-plan" data-uplan><img src="' + Model.url(ker.planId) + '" alt="Pohjakuva ' + esc(ker.nimi) + '" draggable="false"' + (kuvaSuhde[ker.planId] ? ' style="aspect-ratio:' + kuvaSuhde[ker.planId] + '"' : "") + '>' + (window.Plan ? Plan.pinsHtml(ker.id) : "") + "</div>" +
          '<p class="u-sub u-pk-vihje">' + (arvio ? "Napauta huonetta, jos havainto koskee tiettyä huonetta. Zoomaa kahdella sormella." : "Napauta kohtaa, niin kirjaus tulee siihen. Zoomaa kahdella sormella.") + "</p>"
        : '<div class="u-eipohjaa"><p class="u-sub">Ei pohjakuvaa. Pohjakuvaan voi merkitä, missä kirjaukset on tehty.</p><a class="btn btn-sm" href="#/k/' + k.id + '/pohja">' + icon("plan") + "Lisää pohjakuva</a></div>") +
      "</div></section>";

    // Kalustolista ennen ensimmäistä kirjausta (myöhemmin Lisää toimintoja -kohdassa)
    let kal = "";
    if (!S.havainnot.length && window.Kalusto) {
      const e = Kalusto.laske();
      if (e.all) kal = '<a class="row u-kal" href="#/k/' + k.id + '/kalusto">' + icon("check") + '<div class="grow"><div class="t">Mukaan kentälle</div><div class="s">Pakattu ' + e.n + " / " + e.all + (e.n >= e.all ? " ✓" : "") + "</div></div>" + icon("back", "flip") + "</a>";
    }
    // K3.7: lähtötietojen huomiot ja aiemmat tutkimukset yhtenä avattavana rivinä
    const ltRivi = lahtoHuomiotHtml(k);
    const ennen = !S.havainnot.length && (kal || ltRivi) ? '<section class="card u-ennen"><h2 class="u-ennen-ots">Ennen lähtöä</h2>' + kal + ltRivi + "</section>" : "";
    const rap = window.Raportit ? Raportit.hae(k.raportti) : null;
    const ohje = window.Kuntoarvio && Kuntoarvio.aktiivinen() ? "Uusi havainto" : window.AKK && AKK.aktiivinen() ? "Uusi havainto" : "Uusi kirjaus";
    /* K3.7: selkeytetty kohdesivu (Teemu 1.12.2026): Uusi kirjaus ja seuraava kohta ylimpänä, ennen lähtöä
       tarvittava yhdessä kortissa, pohjakuva rajattuna piirustukseen, harvoin tarvittavat Lisää toimintoja -kohdassa. */
    const seurLaitteet = window.Seuranta ? Seuranta.list().filter((x) => x.sijainti && (x.sijainti.tilaId || x.sijainti.piste)) : [];
    app().innerHTML = topbar({
      title: k.nimi || "Nimetön kohde", sub: [rap ? rap.nimi : "", tutkija, k.pvm ? pvm(k.pvm) : ""].filter(Boolean).join(" · "), back: "#/", wrap: true,
      right: window.CloudUI && window.Cloud && Cloud.enabled ? CloudUI.pilleri(k) : ""
    }) +
      '<main class="view kohde-uusi">' + KaLahto.tilaHtml() +
      (window.Tutkimukset ? Tutkimukset.riviHtml(k) : "") +
      (rap ? "" : Raportit.riviHtml(k)) +
      seur + ennen +
      // K4: iso Uusi kirjaus -painike pois; ennen ensimmäistä kirjausta lyhyt ohje alapalkin painikkeeseen
      (!S.havainnot.length ? '<div class="u-aloita">' + icon("cam") + '<div><b>Kirjaa alhaalta: ' + ohje + '.</b> Ota kuva ja kerro, mitä näet. Menetelmä ja tila tunnistetaan puheesta.</div></div>' : "") +
      pohja + (window.Osiot ? Osiot.html(k) : "") +
      (window.Seuranta && seurLaitteet.length ? Seuranta.kohdeRivi() : "") +
      (window.Lampokuvat && !k.suunnitelma.some((p) => p.menetelma === "lampokuvaus") ? Lampokuvat.kohdeRivi() : "") +
      Katselmus.korttiHtml() +
      suunnitelma + muistio +
      '<a class="u-viim" href="#/k/' + k.id + '/lahto"><div class="grow"><div class="t">Purku ja raportti</div>' +
        '<div class="s">' + esc(puuteN ? "Täydennettävää " + puuteN + (puuteN === 1 ? " kirjauksessa" : " kirjauksessa") + " · tee autossa tai toimistolla" : S.havainnot.length ? "Kirjaukset valmiina · raportointipaketti" : "Kun kirjaukset on tehty") + "</div></div>" + icon("back", "flip") + "</a>" +
      '<details class="card vocab"><summary class="card-h"><h2>Lisää toimintoja</h2><span class="meta">Kohteen tiedot, lähtötiedot, yleiskuvat …</span></summary><div class="card-b" style="padding-top:0">' +
        '<a class="row" href="#/k/' + k.id + '/tiedot" style="text-decoration:none;color:inherit">' + icon("edit") + '<div class="grow"><div class="t">Kohteen tiedot</div><div class="s">' + esc([k.osoite, k.projektinro].filter(Boolean).join(" · ") || "Nimi, osoite, projektinumero, vienti") + "</div></div>" + icon("back", "flip") + "</a>" +
        (rap ? '<button class="row" data-act="raporttiVaihda" style="width:100%;text-align:left;background:none;border:0">' + icon("list") + '<div class="grow"><div class="t">Raporttityyppi</div><div class="s">' + esc(rap.nimi) + " · vaihda</div></div>" + icon("back", "flip") + "</button>" : "") +
        (window.Tutkimukset ? '<button class="row" data-act="uusiTutkimus" style="width:100%;text-align:left;background:none;border:0">' + icon("plus") + '<div class="grow"><div class="t">Uusi tutkimus tähän kohteeseen</div><div class="s">Oma raportti, esim. lisätutkimus tai näytteenotto myöhemmin</div></div>' + icon("back", "flip") + "</button>" : "") +
        (S.havainnot.length ? ltRivi : "") +
        (ker ? '<a class="row" href="#/k/' + k.id + "/pohja?kerros=" + ker.id + '" style="text-decoration:none;color:inherit">' + icon("plan") + '<div class="grow"><div class="t">Pohjakuvan merkinnät</div><div class="s">Avaa ja merkitse, tilat ja sijainnit</div></div>' + icon("back", "flip") + "</a>" +
          '<button class="row" data-act="uPdf" style="width:100%;text-align:left;background:none;border:0">' + icon("download") + '<div class="grow"><div class="t">Vie pohjakuva PDF:nä</div><div class="s">Kirjaukset ja merkinnät</div></div></button>' : "") +
        lisaaRivit(k) + "</div></details>" +
      "</main>" + bottomnav("kohde");
    const mainEl = app().querySelector("main");
    if (mainEl && window.Osiot) mainEl.addEventListener("click", (e) => { if (e.target.closest(".os-kortti")) Osiot.klikki(e, renderPaikallaan); });
    const up = app().querySelector("[data-uplan]");
    if (up && ker) up.addEventListener("click", (e) => {
      const o = e.target.closest("[data-obs]");
      if (o) { location.hash = "#/k/" + k.id + "/h/" + o.dataset.obs; return; }
      const mu = e.target.closest("[data-muu]");
      if (mu) { if (uz && uz.state.full) uz.reset(); const h = Model.havaintoKaikista(mu.dataset.muu); if (h) Tutkimukset.muuKirjaus(h); return; }
      if (e.target.closest(".zctl")) return;
      const lkp = e.target.closest("[data-lk]");
      if (lkp) { if (uz && uz.state.full) uz.reset(); location.hash = "#/k/" + k.id + "/lampo?kerros=" + ker.id + "&lk=" + lkp.dataset.lk; return; }
      const r = e.target.closest("[data-room]");
      // Mikä tahansa kohta tilassa (K3.11): alue, tilan merkki tai pohjakuvasta seiniä myöten lähin tilan nimi.
      // Zoomattuna piste lasketaan kuvan todellisesta alasta (.zinner).
      const b = (up.querySelector(".zinner") || up).getBoundingClientRect();
      const p = { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) };
      const t = Plan.tilaKohdassa(ker.id, p, up.querySelector("img"), { pin: r && r.dataset.room });
      if (uz && uz.state.full) uz.reset();
      // K3.16: kirjaus napautettuun kohtaan; ilman tilaa (pohja ilman tiloja, piha) kohta riittää
      location.hash = "#/k/" + k.id + "/kuvaus?" + (t ? "tila=" + t.id + "&" : "") + "kerros=" + ker.id + "&px=" + p.x.toFixed(4) + "&py=" + p.y.toFixed(4);
    });
    // Kahden sormen zoomaus ja loitonnus, +/−, koko kuva ja koko näyttö (K3.5)
    const uz = up && ker && window.Zoom ? Zoom.attach(up, "u:" + ker.id, { fullscreen: true, vainKokoNaytto: true, kerros: ker.id }) : null;
    if (up && ker) rajaaPohja(up, ker, uz);
    // K3.11: koko näytön painike otsikkoriville, jotta se ei peitä kulman tiloja; koko näytössä se palaa kuvan päälle
    const zc = up && up.querySelector(".zctl"), pkOts = app().querySelector(".u-pk-ots");
    if (zc && pkOts) {
      const paikka = () => { const full = up.classList.contains("zfull"); if (full && zc.parentNode !== up) up.appendChild(zc); else if (!full && zc.parentNode !== pkOts) pkOts.appendChild(zc); };
      paikka(); new MutationObserver(paikka).observe(up, { attributes: true, attributeFilter: ["class"] });
    }
    if (up && ker && window.Plan && Plan.esilaskeTilat) Plan.esilaskeTilat(ker.id, up.querySelector("img"));   // K3.7: piirustusalue isommaksi (nimiö ja tyhjä reuna pois)
    // Kuvasuhde muistiin, jotta seuraava piirto varaa pohjakuvalle tilan heti (vierityskohta ei hyppää)
    const uimg = up && up.querySelector("img");
    if (uimg && ker) { const talteen = () => { if (uimg.naturalWidth) kuvaSuhde[ker.planId] = uimg.naturalWidth + "/" + uimg.naturalHeight; }; if (uimg.complete) talteen(); else uimg.addEventListener("load", talteen, { once: true }); }
    // Kamerasta Valmis (K3.3): "Kirjaus tallennettu" ja + Seuraava
    if (S.jalkiMerkinta && window.Plan) {
      const hm = Model.havainto(S.jalkiMerkinta); S.jalkiMerkinta = null;
      if (hm) setTimeout(() => {
        const mm = hm.menetelma ? M.menetelma(hm.menetelma) : null;
        const sij = Object.assign({}, hm.sijainti || {});
        if (!sij.kerrosId && k.kerrokset[0]) sij.kerrosId = k.kerrokset[0].id;
        Plan.locationSheet(sij, async (s2) => { hm.sijainti = s2; Auto.manual(hm, "tila"); await Model.saveHavainto(hm); renderPaikallaan(); },
          { title: "Merkitse kohta pohjakuvaan", hint: "Napauta kohtaa, jossa " + ((hm.kentat && hm.kentat.tunnus) || nro(hm)) + " tehtiin", noPart: true, paikannus: false });
      }, 300);
    }
    if (S.jalkiToast) {
      const jt = S.jalkiToast; S.jalkiToast = null;
      setTimeout(() => toast(jt.msg, 4500, jt.act ? { label: jt.act.label, fn: () => { location.hash = jt.act.href; } } : null), 450);
    }
    const kuuntele = () => { if (location.hash === "#/k/" + k.id) render(); };
    document.addEventListener("ks-lahto", kuuntele);
    S.cleanup = () => document.removeEventListener("ks-lahto", kuuntele);
  }

  /* ---------------- Näkymä: kaikki havainnot ----------------
     Haku (tunnus, tila, menetelmä, sanelu), ryhmittely tiloittain ja
     kamerapainike jokaisella rivillä: lisäkuvat aiempaan havaintoon. */
  let hvState = { q: "", f: "kaikki" };
  async function viewHavainnot() {
    const k = S.kohde;
    await Model.ensureUrls(S.havainnot.map((h) => h.kuvat[0]));
    const nMiss = S.havainnot.filter((h) => Check.havaintoPuutteet(h).length).length;
    app().innerHTML = topbar({ title: "Havainnot", sub: k.nimi, back: "#/k/" + k.id }) +
      '<main class="view"><div class="hv-tools"><label class="mp-search">' + icon("list") +
      '<input type="search" data-hq value="' + esc(hvState.q) + '" placeholder="Hae: H05, M3, keittiö, lattia…" aria-label="Hae havaintoja" autocomplete="off"></label></div>' +
      '<div class="hv-filter chips"><button class="chip" data-hf="kaikki">Kaikki ' + S.havainnot.length + '</button>' +
      '<button class="chip" data-hf="puute">Puutteelliset ' + nMiss + '</button><button class="chip" data-hf="tilat">Tiloittain</button>' +
      '<button class="chip" data-act="galleria">' + icon("image") + "Liitä kuvia galleriasta</button></div>" +
      '<section class="card"><div class="card-b" data-hlist></div></section></main>' +
      bottomnav("havainnot");
    const listEl = app().querySelector("[data-hlist]"), q = app().querySelector("[data-hq]");
    const paint = () => {
      app().querySelectorAll("[data-hf]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.hf === hvState.f)));
      let list = S.havainnot.slice();
      if (hvState.f === "puute") list = list.filter((h) => Check.havaintoPuutteet(h).length);
      list = ObsList.filter(list, hvState.q);
      let html = "";
      if (hvState.f === "tilat") {
        const groups = new Map();
        list.forEach((h) => { const id = (h.sijainti && h.sijainti.tilaId) || ""; if (!groups.has(id)) groups.set(id, []); groups.get(id).push(h); });
        const keys = Array.from(groups.keys()).sort((a, b) => (a ? Model.tilaNimi(Model.tila(a)) : "\uffff").localeCompare(b ? Model.tilaNimi(Model.tila(b)) : "\uffff", "fi", { numeric: true }));
        keys.forEach((id) => {
          const t = id && Model.tila(id);
          html += '<div class="ohead">' + esc(t ? Model.tilaNimi(t) : "Ei tilaa") + " · " + groups.get(id).length + "</div>";
          html += groups.get(id).map((h) => ObsList.rowHtml(h, { camera: true })).join("");
        });
      } else html = list.slice().reverse().map((h) => ObsList.rowHtml(h, { camera: true })).join("");
      listEl.innerHTML = html ? '<div class="olist" style="max-height:none">' + html + "</div>" : '<div class="empty">' + (S.havainnot.length ? "Ei osumia." : "Ei havaintoja.") + "</div>";
    };
    q.addEventListener("input", () => { hvState.q = q.value; paint(); });
    app().querySelectorAll("[data-hf]").forEach((b) => b.addEventListener("click", () => { hvState.f = b.dataset.hf; paint(); }));
    listEl.addEventListener("click", (e) => {
      const cam = e.target.closest("[data-ocam]");
      if (cam) { location.hash = "#/k/" + k.id + "/kuvaus/" + cam.dataset.ocam; return; }
      const o = e.target.closest("[data-oid]");
      if (o) location.hash = "#/k/" + k.id + "/h/" + o.dataset.oid;
    });
    paint();
  }

  /* ---------------- Näkymä: kohteen tiedot ---------------- */
  function viewTiedot() {
    const k = S.kohde;
    const f = (key, label, type) => '<label class="field"><span>' + label + '</span><input type="' + (type || "text") + '" data-k="' + key + '" value="' + esc(k[key]) + '"></label>';
    app().innerHTML = topbar({ title: "Kohteen tiedot", sub: k.nimi, back: "#/k/" + k.id }) +
      '<main class="view no-nav"><section class="card"><div class="card-b" style="padding-top:14px">' +
      f("nimi", "Kohteen nimi") + f("osoite", "Osoite") +
      // K3.14: useammassa tutkimuksessa projektinumero, tutkija ja päivä ovat tutkimuksen omia
      (window.Tutkimukset && Tutkimukset.monta(k)
        ? '</div></section><section class="card"><div class="card-h"><h2>Tutkimus: ' + esc(Tutkimukset.nimi(Tutkimukset.aktiivinen(k), k)) + '</h2></div><div class="card-b">'
        : "") +
      f("projektinro", "Projektinumero") + f("tutkija", "Tutkija") + f("pvm", "Tutkimuspäivä", "date") +
      '<p class="hint">Jos aineisto käytetään julkaistavassa työssä, anonymisoi kohteen nimi ja osoite ennen vientiä.</p>' +
      "</div></section>" +
      (window.CloudUI ? CloudUI.tiimiHtml(k) : "") +
      '<section class="card"><div class="card-h"><h2>Vienti ja varmuuskopio</h2></div><div class="card-b">' +
      (vientiTila(k, S.havainnot).msg ? '<p class="hint vienti ' + vientiTila(k, S.havainnot).cls + '" style="margin:0 0 10px">' + esc(vientiTila(k, S.havainnot).msg) + "</p>" : "") +
      '<button class="btn btn-block" data-act="export">' + icon("download") + "Vie ZIP-paketti" + (window.Tutkimukset && Tutkimukset.monta(k) ? " (tämä tutkimus)" : "") + "</button>" +
      '<p class="hint">Paketti sisältää kuvat, sanelut, jäsennellyt tiedot ja pohjakuvat merkintöineen. Samalla paketilla kohteen voi palauttaa toiselle laitteelle.</p>' +
      "</div></section>" +
      '<button class="btn btn-danger btn-block" data-act="deleteKohde">' + icon("trash") + "Poista kohde tältä laitteelta</button>" +
      "</main>";
    const save = UI.debounce(() => Model.saveKohde(), 400);
    app().querySelectorAll("[data-k]").forEach((inp) => inp.addEventListener("input", () => { k[inp.dataset.k] = inp.value; save(); }));
    if (window.CloudUI) CloudUI.bindTiimi(app(), k);
  }

  /* ---------------- Näkymä: tutkimussuunnitelma ---------------- */
  function viewSuunnitelma() {
    const k = S.kohde;
    let rows = "";
    k.suunnitelma.forEach((p) => {
      rows += '<div class="row pl-ed"><button class="grow pl-ed-t" data-act="editKohta" data-id="' + p.id + '" aria-label="Muokkaa kohtaa"><div class="t">' + esc(M.menetelma(p.menetelma).nimi) + "</div>" +
        '<div class="s">' + esc([p.kuvaus, Model.tilaNimi(Model.tila(p.tilaId)), p.naytteet ? "näytteet " + p.naytteet : ""].filter(Boolean).join(" · ") || "Lisää tarkennus napauttamalla") + "</div></button>" +
        '<div class="maara" aria-label="Määrä"><button data-act="maara" data-id="' + p.id + '" data-d="-1" aria-label="Vähennä">−</button><b>' + (p.maara || 1) + '</b><button data-act="maara" data-id="' + p.id + '" data-d="1" aria-label="Lisää">+</button></div>' +
        '<button class="icon-btn" data-act="delKohta" data-id="' + p.id + '" aria-label="Poista kohta">' + icon("trash") + "</button></div>";
    });
    app().innerHTML = topbar({ title: "Tutkimussuunnitelma", sub: k.nimi, back: "#/k/" + k.id }) +
      '<main class="view no-nav"><section class="card">' + (rows || '<div class="empty">Ei vielä tutkimuksia. Lisää menetelmät alta.</div>') + "</section>" +
      '<button class="btn btn-primary btn-block" data-act="addKohta">' + icon("plus") + "Lisää menetelmiä</button>" +
      '<div style="height:10px"></div><button class="btn btn-block" data-act="pdfKohdat">' + icon("upload") + "Tuo tarjouksesta tai suunnitelmasta (PDF)</button>" +
      '<p class="hint">Valitse kerralla kaikki tutkimuksen menetelmät. Määrä (esim. mittauspisteet tai avaukset) muutetaan − / + -painikkeilla, ja tarkennuksen saa napauttamalla menetelmän nimeä.</p></main>';
  }

  /* Usean menetelmän valinta kerralla: haku + valintalista. Valitut lisätään suunnitelmaan määrällä 1. */
  function menetelmaValinta() {
    const valitut = new Set();
    const lista = M.MENETELMAT.filter((m) => !m.piilotettu);
    const norm = (x) => String(x || "").toLowerCase();
    sheet(
      "<h3>Lisää menetelmiä</h3>" +
      '<label class="mp-search" style="margin:0 0 8px">' + icon("list") + '<input type="search" data-q placeholder="Hae menetelmää, esim. RH, näyte, radon" autocomplete="off"></label>' +
      '<div class="mv-lista" data-l></div>' +
      '<div class="row-btns" style="position:sticky;bottom:0;background:var(--raised);padding-top:8px"><button class="btn" data-close>Peruuta</button><button class="btn btn-primary" data-ok disabled>Lisää valitut</button></div>',
      (el, close) => {
        const q = el.querySelector("[data-q]"), box = el.querySelector("[data-l]"), ok = el.querySelector("[data-ok]");
        const onSuunnitelmassa = (id) => S.kohde.suunnitelma.filter((p) => p.menetelma === id).length;
        function paint() {
          const w = norm(q.value).trim();
          const hits = lista.filter((m) => !w || norm(m.nimi).includes(w) || norm(m.lyhyt).includes(w) || Auto.methodWords(m).some((x) => norm(x).includes(w)));
          box.innerHTML = hits.map((m) => '<label class="ka-chk mv-r"><input type="checkbox" data-m="' + m.id + '"' + (valitut.has(m.id) ? " checked" : "") + "><span>" + esc(m.nimi) +
            (onSuunnitelmassa(m.id) ? ' <small class="hint">jo suunnitelmassa</small>' : "") + "</span></label>").join("") || '<p class="hint">Ei osumia.</p>';
          ok.disabled = !valitut.size;
          ok.textContent = valitut.size ? "Lisää valitut (" + valitut.size + ")" : "Lisää valitut";
        }
        q.addEventListener("input", paint);
        box.addEventListener("change", (e) => { const c = e.target.closest("[data-m]"); if (!c) return; if (c.checked) valitut.add(c.dataset.m); else valitut.delete(c.dataset.m); paint(); });
        ok.addEventListener("click", async () => {
          lista.filter((m) => valitut.has(m.id)).forEach((m) => S.kohde.suunnitelma.push({ id: DB.uid("p_"), menetelma: m.id, kuvaus: "", maara: 1, tilaId: null, pois: null }));
          await Model.saveKohde(); close(); toast(valitut.size + (valitut.size === 1 ? " menetelmä lisätty" : " menetelmää lisätty")); render();
        });
        paint();
        setTimeout(() => q.focus(), 50);
      }
    );
  }

  function kohtaSheet(p) {
    const isNew = !p;
    p = p || { id: DB.uid("p_"), menetelma: "aisti", kuvaus: "", maara: 1, tilaId: null, pois: null };
    const opts = M.MENETELMAT.filter((m) => !m.piilotettu || m.id === p.menetelma).map((m) => '<option value="' + m.id + '"' + (m.id === p.menetelma ? " selected" : "") + ">" + esc(m.nimi) + "</option>").join("");
    sheet(
      "<h3>" + (isNew ? "Uusi suunnitelman kohta" : "Muokkaa kohtaa") + "</h3>" +
      '<label class="field"><span>Menetelmä</span><select data-f="menetelma">' + opts + "</select></label>" +
      '<label class="field"><span>Tarkennus ja sijainti</span><input type="text" data-f="kuvaus" value="' + esc(p.kuvaus) + '" placeholder="esim. kellarin ulkoseinät"></label>' +
      '<label class="field"><span>Määrä</span><input type="number" min="1" inputmode="numeric" data-f="maara" value="' + (p.maara || 1) + '"></label>' +
      '<label class="field" data-nayt' + (p.menetelma === "avaus" ? "" : " hidden") + '><span>Näytteitä avauksista yhteensä</span><input type="number" min="0" inputmode="numeric" data-f="naytteet" value="' + (p.naytteet || 0) + '">' +
        '<small class="hint">Esim. 1 näyte per avaus = sama kuin avausten määrä. Näytteet kirjataan samaan kohtaan.</small></label>' +
      '<div class="row-btns">' + (isNew ? '<button class="btn" data-more>Lisää ja lisää seuraava</button>' : '<button class="btn" data-close>Peruuta</button>') +
      '<button class="btn btn-primary" data-ok>Tallenna</button></div>',
      (el, close) => {
        const read = () => {
          p.menetelma = el.querySelector('[data-f="menetelma"]').value;
          p.kuvaus = el.querySelector('[data-f="kuvaus"]').value.trim();
          p.maara = Math.max(1, parseInt(el.querySelector('[data-f="maara"]').value, 10) || 1);
          const nv = p.menetelma === "avaus" ? Math.max(0, parseInt(el.querySelector('[data-f="naytteet"]').value, 10) || 0) : 0;
          if (nv) p.naytteet = nv; else delete p.naytteet;
        };
        el.querySelector('[data-f="menetelma"]').addEventListener("change", (e) => { el.querySelector("[data-nayt]").hidden = e.target.value !== "avaus"; });
        const commit = async () => {
          read();
          if (isNew) S.kohde.suunnitelma.push(p);
          await Model.saveKohde();
        };
        el.querySelector("[data-ok]").addEventListener("click", async () => { await commit(); close(); render(); });
        const more = el.querySelector("[data-more]");
        if (more) more.addEventListener("click", async () => {
          await commit(); close(); toast("Kohta lisätty"); render();
          setTimeout(() => kohtaSheet(null), 60);
        });
      }
    );
  }

  /* ---------------- Toiminnot (klikit) ---------------- */
  const A = {
    /* Uusi kohde alkaa tutkimussuunnitelmasta: nimi, osoite, projektinumero ja tutkimukset luetaan
       PDF:stä. Ilman suunnitelmaa kohteelle annetaan vain nimi. */
    /* Uusi kohde: nimi (valinnainen) ja tutkija, sitten Lähtötiedot-vaihe, jossa kaikki tuontitavat. */
    /* Uusi kohde (K3.3): oma näkymä, jossa raportti ja nimi; lähtötiedot myöhemmin tai paketista */
    newKohde() { location.hash = "#/uusi"; },
    async asenna() { if (!asennusKehote) return; asennusKehote.prompt(); try { await asennusKehote.userChoice; } catch (e) { /* ohita */ } asennusKehote = null; render(); },
    asennusOhita() { try { localStorage.setItem("ks.asennus.ohita", "1"); } catch (e) { /* ohita */ } const c = document.querySelector(".asennus"); if (c) c.remove(); },
    raporttiVaihda() { Raportit.vaihda(S.kohde, () => render()); },
    tutkimukset() { Tutkimukset.valitse(() => render()); },
    uusiTutkimus() { Tutkimukset.uusi(() => render()); },
    lahtoOdottaa() { KaLahto.tarkistaOdottavat(() => render()); },
    async restore() {
      const files = await UI.pickFile(".zip,application/zip", false);
      if (!files.length) return;
      try {
        const id = await Export.restore(files[0]);
        toast("Kohde palautettu");
        location.hash = "#/k/" + id;
      } catch (e) { toast(e.message || "Palautus epäonnistui", 4000); }
    },
    openH(el) { location.hash = "#/k/" + S.kohde.id + "/h/" + el.dataset.id; },
    async paikannus() {
      const k = S.kohde, t = Paikannus.tilanne();
      // Päällä mutta anturit eivät käy (esim. iPhone vaatii napautuksen): käynnistetään, ei sammuteta
      if (k.paikannus && !t.on) { const ok = await Paikannus.kaynnista(); toast(ok ? "Tilaehdotus käynnissä" : "Anturit eivät käynnisty: " + Paikannus.tilanne().virhe, 3500); render(); return; }
      const ok = await Paikannus.asetaPaalle(!k.paikannus);
      toast(k.paikannus ? (ok ? "Tilaehdotus päällä. Valitse tila ensimmäisessä kirjauksessa, niin ehdotus alkaa siitä." : "Anturit eivät käynnisty: " + Paikannus.tilanne().virhe) : "Tilaehdotus pois", 4000);
      render();
    },
    /* Seurannan loki: jako (puhelin), lataus tai leikepöytä. Jakona .txt, koska Android ei jaa .json-tiedostoja. */
    paikannusLoki() {
      const k = S.kohde, data = JSON.stringify(Paikannus.vieLoki());
      const base = "tilaseuranta_" + (k.nimi || "kohde").replace(/[^A-Za-z0-9ÅÄÖåäö_-]+/g, "_").slice(0, 40) + "_" + new Date().toISOString().slice(0, 10);
      const file = new File([data], base + ".txt", { type: "text/plain" });
      const voiJakaa = !!(navigator.canShare && navigator.share && navigator.canShare({ files: [file] }));
      sheet('<h3 style="margin:0 0 6px">Vie seurannan loki</h3><p class="hint" style="margin:0 0 14px">Lokissa on askeleet, suunnat ja tilavalinnat (' + Paikannus.lokiPituus() +
        " riviä). Ei kuvia, sanelua eikä nimiä. Lähetä tiedosto seurannan säätöä varten.</p>" +
        (voiJakaa ? '<button class="btn btn-primary btn-block" data-x="jaa" style="margin-bottom:8px">' + icon("upload") + "Jaa tiedosto (sähköposti, Drive…)</button>" : "") +
        '<button class="btn btn-block' + (voiJakaa ? "" : " btn-primary") + '" data-x="lataa" style="margin-bottom:8px">' + icon("download") + "Tallenna laitteelle</button>" +
        '<button class="btn btn-block" data-x="kopioi" style="margin-bottom:8px">' + icon("copy") + "Kopioi leikepöydälle</button>" +
        '<button class="btn btn-block" data-close>Peruuta</button>', (el, close) => {
        el.addEventListener("click", async (e) => {
          const b = e.target.closest("[data-x]"); if (!b) return;
          const x = b.dataset.x;
          try {
            if (x === "jaa") { await navigator.share({ files: [file], title: file.name }); close(); toast("Loki jaettu", 2500); return; }
            if (x === "kopioi") { await navigator.clipboard.writeText(data); close(); toast("Loki kopioitu leikepöydälle. Liitä se sähköpostiin tai viestiin.", 4000); return; }
            const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
            const a = document.createElement("a"); a.href = url; a.download = base + ".json"; document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
            close(); toast("Loki tallennettu: " + base + ".json", 4000);
          } catch (err) {
            if (err && err.name === "AbortError") return;      // jako peruttiin
            toast("Ei onnistunut (" + (err && err.message || err) + "). Kokeile toista tapaa.", 4500);
          }
        });
      });
    },
    galleria() { Gallery.importPhotos(() => render()); },
    /* K4.3: piirustukset ja asiakirjat kohteessa: kuvaa tai lisää galleriasta, tallentuu lähtötietoihin ilman lukua */
    piirustukset() {
      const k = S.kohde, n = KaLahto.siirra(k).length;
      sheet("<h3>Piirustukset ja asiakirjat</h3>" +
        '<p class="hint" style="margin:-4px 0 12px">Paperipiirustukset ja muut asiakirjat kohteessa. Tallentuvat lähtötietoihin ja kulkevat raportointipaketissa kansiossa lahtotiedot/.' + (n ? " Nyt " + n + " tiedostoa." : "") + "</p>" +
        '<div style="display:flex;flex-direction:column;gap:8px">' +
        '<button class="btn btn-primary" data-p="kamera">' + icon("cam") + "Kuvaa piirustus</button>" +
        '<button class="btn" data-p="galleria">' + icon("image") + "Galleriasta tai tiedostosta</button>" +
        '<a class="btn" href="#/k/' + k.id + '/lahtotiedot">' + icon("list") + "Kaikki lähtötiedot</a>" +
        '<button class="btn" data-close>Sulje</button></div>',
        (el, close) => {
          el.querySelectorAll("[data-p]").forEach((b) => b.addEventListener("click", async () => {
            const kamera = b.dataset.p === "kamera";
            const files = await UI.pickFile(kamera ? "image/*" : "image/*,application/pdf", true, kamera ? "environment" : undefined);
            if (!files.length) return;
            const valmiit = [];
            for (const f of files) valmiit.push(f.type === "application/pdf" ? f : new File([await Camera.shrink(f, 4096)], f.name || "", { type: "image/jpeg" }));
            await KaLahto.tallennaKuvina(valmiit);
            close(); render();
            toast(valmiit.length === 1 ? "Piirustus tallennettu lähtötietoihin" : valmiit.length + " tiedostoa tallennettu lähtötietoihin");
          }));
        });
    },
    addKohta() { menetelmaValinta(); },
    async maara(el) { const p = Model.kohta(el.dataset.id); if (!p) return; p.maara = Math.max(1, (p.maara || 1) + Number(el.dataset.d)); await Model.saveKohde(); renderPaikallaan(); },
    pdfKohdat() { PlanImport.importPdf(); },
    editKohta(el) { kohtaSheet(Model.kohta(el.dataset.id)); },
    async delKohta(el) {
      const p = Model.kohta(el.dataset.id);
      if (!(await confirmSheet({ title: "Poistetaanko kohta?", text: Model.kohtaNimi(p) + ". Kohtaan liitetyt havainnot säilyvät.", ok: "Poista kohta", danger: true }))) return;
      S.kohde.suunnitelma = S.kohde.suunnitelma.filter((x) => x.id !== p.id);
      S.havainnot.forEach((h) => { if (h.suunnitelmaId === p.id) { h.suunnitelmaId = null; DB.put("havainnot", h); } });
      await Model.saveKohde(); renderPaikallaan();
    },
    kohtaMenu(el) { App.kohtaActions(Model.kohta(el.dataset.id)); },
    uKohta(el) { S.uAuki = S.uAuki === el.dataset.id ? null : el.dataset.id; renderPaikallaan(); },
    uKerros(el) { S.uKerros = el.dataset.id; renderPaikallaan(); },
    async rajaus() { await Plan.rajaus(); },
    async uPdf() { const e = Model.kerros(S.uKerros); if (e && window.PohjaPdf) await PohjaPdf.lataa(e); },
    async export() { await Export.run(false); },
    async deleteKohde() {
      if (!(await confirmSheet({ title: "Poistetaanko kohde?", text: "Kaikki kohteen havainnot, kuvat ja sanelut poistetaan tältä laitteelta. Vie ZIP-paketti ensin, jos tarvitset aineistoa.", ok: "Poista kohde", danger: true }))) return;
      if (!(await confirmSheet({ title: "Vahvista poisto", text: "Poistoa ei voi perua.", ok: "Poista lopullisesti", danger: true }))) return;
      await DB.deleteKohde(S.kohde.id);
      S.kohde = null;
      location.hash = "#/";
    }
  };

  /* Suunnitelman kohdan toiminnot (kohdenäkymä ja lähtötarkistus) */
  function kohtaActions(p) {
    const k = S.kohde;
    const linked = S.havainnot.filter((h) => h.suunnitelmaId === p.id);
    const seur = M.menetelma(p.menetelma).seuranta, kam = M.menetelma(p.menetelma).kuntoarvio;
    sheet(
      "<h3>" + esc(Model.kohtaNimi(p)) + "</h3>" +
      "<p>" + (p.pois ? "Jätetään pois: " + esc(p.pois.syy) : "Tehty " + Model.kohtaMaaraTeksti(p).replace("/", " / ")) + "</p>" +
      '<div style="display:flex;flex-direction:column;gap:8px">' +
      (kam ? '<button class="btn btn-primary" data-a="ka">' + icon("list") + "Avaa kuntoarvio</button>" : seur ? '<button class="btn btn-primary" data-a="seur">' + icon("pin") + "Olosuhdeseuranta: mittalaitteet</button>"
            : '<button class="btn btn-primary" data-a="kuva">' + icon("cam") + "Kuva + sanelu tähän kohtaan</button>" + (p.naytteet ? '<button class="btn" data-a="nayte">' + icon("cam") + "Näyte avauksesta tähän kohtaan</button>" : "")) +
      linked.map((h) => '<button class="btn" data-h="' + h.id + '">' + nro(h) + " · " + esc(Model.sijaintiTeksti(h.sijainti) || "Sijainti puuttuu") + "</button>").join("") +
      (p.pois ? '<button class="btn" data-a="palauta">Palauta tehtäväksi</button>' : '<button class="btn" data-a="pois">Jätetään pois + syy</button>') +
      '<button class="btn" data-close>Sulje</button></div>',
      (el, close) => {
        const kv = el.querySelector('[data-a="kuva"]');
        if (kv) kv.addEventListener("click", () => {
          close(); location.hash = "#/k/" + k.id + "/kuvaus?menetelma=" + p.menetelma + "&kohta=" + p.id;
        });
        const nv = el.querySelector('[data-a="nayte"]');
        if (nv) nv.addEventListener("click", () => { close(); location.hash = "#/k/" + k.id + "/kuvaus?menetelma=nayte&kohta=" + p.id; });
        const sv = el.querySelector('[data-a="seur"]');
        if (sv) sv.addEventListener("click", () => { close(); location.hash = "#/k/" + k.id + "/seuranta"; });
        const kv2 = el.querySelector('[data-a="ka"]');
        if (kv2) kv2.addEventListener("click", () => { close(); location.hash = "#/k/" + k.id + "/kuntoarvio"; });
        el.querySelectorAll("[data-h]").forEach((b) => b.addEventListener("click", () => { close(); location.hash = "#/k/" + k.id + "/h/" + b.dataset.h; }));
        const pois = el.querySelector('[data-a="pois"]');
        if (pois) pois.addEventListener("click", async () => {
          close();
          const syy = await promptSheet({ title: "Miksi kohta jätetään pois?", label: "Syy (näkyy raportissa rajauksena)", required: true, multiline: true });
          if (syy == null) return;
          p.pois = { syy, aika: Date.now() };
          await Model.saveKohde(); render();
        });
        const pal = el.querySelector('[data-a="palauta"]');
        if (pal) pal.addEventListener("click", async () => { p.pois = null; await Model.saveKohde(); close(); render(); });
      }
    );
  }

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el || !app().contains(el)) return;
    const fn = A[el.dataset.act] || (App.actions && App.actions[el.dataset.act]);
    if (fn) { e.preventDefault(); fn(el, e); }
  });

  /* ---------------- Reititys ---------------- */
  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, "");
    const [path, qs] = raw.split("?");
    const parts = path.split("/").filter(Boolean);
    const q = {};
    (qs || "").split("&").filter(Boolean).forEach((kv) => { const [a, b] = kv.split("="); q[decodeURIComponent(a)] = decodeURIComponent(b || ""); });
    return { parts, q };
  }

  let renderSeq = 0;
  /* Saman näkymän päivitys niin, että vierityskohta säilyy (K3.6): esim. suunnitelman kohdan avaus kohdesivulla.
     Pohjakuva latautuu vasta piirron jälkeen, joten kohta palautetaan myös kuvien latauduttua (1,5 s ajan). */
  const kuvaSuhde = {};   // pohjakuvan leveys/korkeus planId:n mukaan
  async function renderPaikallaan() {
    const y = window.scrollY, h0 = location.hash, t0 = Date.now();
    await render();
    if (location.hash !== h0) return;
    const aseta = () => { if (location.hash === h0 && Date.now() - t0 < 1500 && Math.abs(window.scrollY - y) > 2) window.scrollTo(0, y); };
    window.scrollTo(0, y);
    app().querySelectorAll("img").forEach((i) => { if (!i.complete) i.addEventListener("load", aseta, { once: true }); });
  }
  async function render() {
    const seq = ++renderSeq;
    const t = document.getElementById("toast");
    if (t && /virhe|ei löytynyt|keskeytyi|estettiin|vaatii/i.test(t.textContent)) t.classList.remove("on");
    S.kamera = null;
    if (S.cleanup) { try { S.cleanup(); } catch (e) { /* ohita */ } S.cleanup = null; }
    const { parts, q } = parseHash();
    try {
      if (window.CloudUI && CloudUI.tarvitaanKirjautuminen()) { CloudUI.loginView(); return; }
      if (parts[0] === "sanasto") { await VocabView.view(); return; }
      if (parts[0] === "asetukset") { await Asetukset.view(); return; }
      if (parts[0] === "taidot") { if (parts[1]) await TaidotNakyma.muokkaa(decodeURIComponent(parts[1])); else await TaidotNakyma.view(); return; }
      if (parts[0] === "jaa") { await Jaa.view(); return; }
      if (parts[0] === "opit") { await OpitNakyma.view(q); return; }
      if (parts[0] === "uusi") { await Raportit.uusiView(); return; }
      if (parts[0] === "menetelmat") {
        if (parts[1]) await Editor.viewMethod(decodeURIComponent(parts[1])); else await Editor.viewList();
        return;
      }
      if (parts[0] !== "k" || !parts[1]) { await viewHome(seq); return; }
      const ok = await loadKohde(parts[1]);
      if (seq !== renderSeq) return;
      if (!ok) { location.hash = "#/"; return; }
      const sub = parts[2] || "";
      window.scrollTo(0, 0);
      if (sub === "") await viewKohde();
      else if (sub === "tiedot") viewTiedot();
      else if (sub === "suunnitelma") viewSuunnitelma();
      else if (sub === "havainnot") await viewHavainnot();
      else if (sub === "kuvaus") await Capture.view(parts[3] || null, q);
      else if (sub === "h") await Card.view(parts[3]);
      else if (sub === "pohja") await Plan.view(q);
      else if (sub === "lahto") await Check.view();
      else if (sub === "seuranta") await Seuranta.view(parts[3] || null);
      else if (sub === "lampo") await Lampokuvat.view(q);
      else if (sub === "kuntoarvio") await Kuntoarvio.view(parts[3] || null);
      else if (sub === "akk") await AKK.view(parts[3] || null);
      else if (sub === "tiiviys") await Tiiviys.view(parts[3]);
      else if (sub === "muistio") await Muistio.view();
      else if (sub === "yleiskuvat") await Yleiskuvat.view();
      else if (sub === "kalusto") await Kalusto.view();
      else if (sub === "lahtotiedot") await Lahtotiedot.view(parts[3] || null, q);
      else if (sub === "katselmus") await Katselmus.view();
      else if (sub === "word") await Raporttipohjat.view();
      else await viewKohde();
    } catch (err) {
      console.error(err);
      app().innerHTML = topbar({ title: "Virhe", back: "#/" }) + '<main class="view no-nav"><div class="alert">' + icon("alert") + "<div>" + esc(err.message || String(err)) + "</div></div></main>";
    }
  }

  /* Paluuosoite menetelmäeditorista: näkymä, josta editoriin tultiin. */
  let paluuHash = null;
  function paluu(oletus) { return paluuHash || oletus; }

  const App = { S, Model, render, topbar, bottomnav, fab, pinClass, kohtaActions, paluu, loadKohde, rajaaPohja, actions: {} };
  window.App = App;

  window.addEventListener("hashchange", (e) => {
    const from = (e.oldURL || "").split("#")[1] || "/";
    const asetus = (h) => /^\/?(menetelmat|sanasto)/.test(h);
    if (/^#\/(menetelmat|sanasto)/.test(location.hash) && !asetus(from)) paluuHash = "#" + from;
    UI.closeAllSheets();
    UI.hideToast(500);
    render();
  });
  /* Käynnistyksen vaihe talteen: jos välilehti kaatuu, seuraava käynnistys kertoo, missä vaiheessa */
  const vaihe = (v) => { try { if (v) localStorage.setItem("ks.boot", v); else localStorage.removeItem("ks.boot"); } catch (e) { /* ohita */ } };
  let edellinenKaatui = null;
  try { edellinenKaatui = localStorage.getItem("ks.boot"); } catch (e) { /* ohita */ }
  window.addEventListener("DOMContentLoaded", async () => {
    vaihe("menetelmät"); await M.load();
    vaihe("oppiminen"); await Learn.load(); if (window.Opit) await Opit.lataa();
    vaihe("taidot"); if (window.Taidot) { try { await Taidot.lataa(); Taidot.kytke(); } catch (e) { console.warn("Taidot", e); } }
    vaihe("sanasto"); await Vocab.load();
    vaihe("pilvi");
    if (window.Cloud) { try { await Cloud.init(); } catch (e) { console.warn("Pilvi", e); } }
    vaihe("näkymä");
    render();
    if (edellinenKaatui) setTimeout(() => UI.toast("Edellinen käynnistys keskeytyi (vaihe: " + edellinenKaatui + "). Ilmoita tästä ylläpitäjälle, jos toistuu.", 6000), 800);
    setTimeout(() => vaihe(null), 6000);
    if (window.Sync && Cloud.enabled) { Sync.start(); Sync.siivoa(false).catch(() => {}); }
    // K3.12: ennen yhteisiä oppeja opitut jaetaan kerran (taustalla, ei hidasta käynnistystä)
    setTimeout(async () => {
      try {
        if (!window.Opit || !Opit.paalla() || localStorage.getItem("ks.opit.siirretty") === "1") return;
        if (window.Kuvatunnistus) await Kuvatunnistus.jaaVanhat();
        await Learn.jaaVanhat();
        if (window.PlanRooms) await PlanRooms.jaaVanhat();
        localStorage.setItem("ks.opit.siirretty", "1");
      } catch (e) { console.warn("Opit", e); }
    }, 4000);
    if ("serviceWorker" in navigator && location.protocol !== "file:") {
      navigator.serviceWorker.register("sw.js").then((reg) => {
        // Tarkistetaan päivitys myös, kun sovellus palaa näkyviin (esim. kotinäytöltä avattuna).
        document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });
      }).catch(() => {});
      // Kun uusi versio otetaan käyttöön, ladataan sivu uudelleen. Kesken olevaa kuvausta tai
      // kirjausta ei keskeytetä: lataus tehdään vasta, kun käyttäjä palaa etusivulle tai kohteeseen.
      let pending = false;
      const safe = () => { const h = location.hash.replace(/^#\/?/, ""); return h === "" || /^k\/[^/]+$/.test(h); };
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!hadController) return; // ensimmäinen asennus, ei vanhaa versiota
        if (safe() && !document.querySelector(".cam")) location.reload();
        else { pending = true; UI.toast("Uusi versio ladattu. Se otetaan käyttöön, kun palaat kohteeseen.", 4000); }
      });
      window.addEventListener("hashchange", () => { if (pending && safe()) location.reload(); });
    }
  });
})();
