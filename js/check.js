/* =========================================================================
   check.js – Lähtötarkistus
   Kokoaa puutteet tutkimussuunnitelmaa, tiloja ja havaintojen pakollisia
   tietoja vasten. Vienti avautuu, kun puutteet on tehty tai perusteltu.
   ========================================================================= */
(function () {
  "use strict";
  const { icon, esc, promptSheet, confirmSheet, nro, toast } = UI;
  const { S, Model } = App;

  function tyhja(v) { return v == null || String(v).trim() === ""; }

  /* Palauttaa listan: { tyyppi, id, otsikko, selite, toiminto, toimintoTeksti } */
  function puutteet() {
    const k = S.kohde;
    if (!k) return [];
    const out = [];

    k.suunnitelma.forEach((p) => {
      if (Model.kohtaValmis(p)) return;
      const tehty = Model.kohtaTehty(p);
      out.push({
        tyyppi: "kohta", id: p.id, otsikko: Model.kohtaNimi(p),
        selite: "Suunnitelmassa " + (p.maara || 1) + ", tehty " + tehty + "." + (p.naytteet ? " Näytteitä " + p.naytteet + ", otettu " + Model.kohtaNaytteet(p) + "." : ""),
        toimintoTeksti: "Tee nyt"
      });
    });

    k.tilat.forEach((t) => {
      if (Model.tilaStatus(t) !== "ei_tutkittu") return;
      const kerros = Model.kerros(t.kerrosId);
      out.push({
        tyyppi: "tila", id: t.id, otsikko: "Tila " + Model.tilaNimi(t),
        selite: (kerros ? kerros.nimi + ". " : "") + "Ei havaintoja eikä merkintää.",
        toimintoTeksti: "Tarkasta"
      });
    });

    S.havainnot.forEach((h) => {
      const m = M.menetelma(h.menetelma);
      // K3.21: tarkistuskohta lyhyesti ("kuva: paine-eromittarin lukema, varmista")
      const puuttuu = purkuPuutteet(h);
      if (!puuttuu.length) return;
      out.push({
        tyyppi: "havainto", id: h.id, otsikko: nro(h) + " · " + [h.menetelma ? m.nimi + (h.kentat && h.kentat.tunnus ? " " + h.kentat.tunnus : "") : "", Model.sijaintiTeksti(h.sijainti)].filter(Boolean).join(" · "),
        selite: "Puuttuu: " + puuttuu.join(", ") + ".",
        toimintoTeksti: "Täydennä"
      });
    });

    // K4: raportin perustiedot raporttityypin mukaan (tutkija voi kuitata: Ei tarvita)
    perusPuutteet(k).forEach((x) => out.push(x));

    if (window.Kuntoarvio) Kuntoarvio.puutteet().forEach((x) => out.push(x));
    if (window.AKK) AKK.puutteet().forEach((x) => out.push(x));
    if (window.Lampokuvat) Lampokuvat.puutteet().forEach((x) => out.push(x));
    (k.seuranta || []).forEach((x) => {
      const puuttuu = Seuranta.puutteet(x);
      if (!puuttuu.length || puuttuu.length === 4) return;   // täysin tyhjä luonnos ei ole puute
      const t = Model.tila(x.sijainti.tilaId);
      out.push({
        tyyppi: "seuranta", id: x.id, otsikko: (Seuranta.tunnus(x) || "Mittalaite") + (t ? " · " + Model.tilaNimi(t) : ""),
        selite: "Puuttuu: " + puuttuu.join(", ") + ".",
        toimintoTeksti: "Täydennä"
      });
    });
    return out;
  }

  /* K4: raportin perustiedot. Raporttityypin mukaan: yleiskuvat ja pohjakuva laajoissa raporteissa. */
  const YLEISKUVAT = ["katselmus", "tutkimusseloste", "kuntoarvio", "asuntokauppa", "markatila", "haittaaine"];
  const POHJAKUVA = ["katselmus", "tutkimusseloste", "rh", "merkkiaine", "markatila", "haittaaine"];
  function perusPuutteet(k) {
    const out = [], ohi = new Set(k.perusOhi || []);
    const lisaa = (id, otsikko, selite, href) => { if (!ohi.has(id)) out.push({ tyyppi: "perus", id, otsikko, selite, href, toimintoTeksti: "Lisää" }); };
    if (tyhja(k.osoite)) lisaa("osoite", "Osoite", "Raportin yleistietoihin.", "#/k/" + k.id + "/tiedot");
    if (tyhja(k.projektinro)) lisaa("projektinro", "Projektinumero", "Raportin yleistietoihin ja tiedostonimeen.", "#/k/" + k.id + "/tiedot");
    const r = k.raportti || "tutkimusseloste";
    if (YLEISKUVAT.includes(r) && !(k.yleiskuvat || []).length) lisaa("yleiskuvat", "Yleiskuvat", "Julkisivut ja kohteen yleiskuva raportin alkuun.", "#/k/" + k.id + "/kuvaus?yk=1");
    if (POHJAKUVA.includes(r) && !(k.kerrokset || []).some((e) => e.planId)) lisaa("pohjakuva", "Pohjakuva", "Mittauspisteiden ja havaintojen sijainnit raporttiin.", "#/k/" + k.id + "/pohja");
    return out;
  }

  /* Yhden havainnon puuttuvat tiedot rakenteisena: { key, l, tyyppi, f? }.
     "Ei tiedossa" -kuitatut (h.eiTiedossa) eivät ole puutteita. */
  const LAITE = /lämmitin|lämminilmakehit|pelletti(uuni|poltin|kattila)|\buuni|kattila(?!huone)|poltin|ilmanvaihtokone|iv-kone|ilmanvaihtolaite|ilmanvaihtoyksikkö|lämmönjakokeskus|lämmönvaihdin|kuivain|ilmankuivain|ilmanpuhdistin|ilmalämpöpumppu|maalämpöpumppu|kiertovesipumppu|vedenlämmitin|lämminvesivaraaja|\bvaraaja|kiuas|kanavapuhallin|huippuimuri/i;
  function havaintoAukot(h) {
    const k = S.kohde || { suunnitelma: [] };
    const m = M.menetelma(h.menetelma);
    const ohi = new Set(h.eiTiedossa || []);
    const out = [];
    const lisaa = (key, l, tyyppi, f) => { if (!ohi.has(key)) out.push({ key, l, tyyppi, f }); };
    if (!h.kuvat.length && !h.sanelu && !(h.aanitteet || []).length) lisaa("kuva", "kuva tai sanelu", "kuva");
    // K3.16: kerroksessa ei ole tiloja ja kohta on merkitty pohjakuvaan: kohta riittää sijainniksi
    const vainKohta = h.sijainti && h.sijainti.piste && h.sijainti.kerrosId && !(k.tilat || []).some((t) => t.kerrosId === h.sijainti.kerrosId);
    if ((!h.sijainti || !h.sijainti.tilaId) && !vainKohta) lisaa("tila", "tila", "tila");
    if (!h.menetelma) lisaa("menetelma", "menetelmä", "menetelma");
    // K3.6: tulosta (Poikkeama / Ei huomautettavaa) ei enää kysytä
    M.kentat(h).forEach((f) => {
      if (f.t === "table") {
        const rows = M.rivit(h, f);
        if (f.req && !rows.length) { lisaa("k:" + f.k, f.l.toLowerCase(), "taulukko", f); return; }
        const pcols = (f.sarakkeet || []).filter((c) => c.req && !c.ryhma);
        const vajaat = rows.filter((r) => pcols.some((c) => tyhja(r[c.k])) && Meter.rowState(r) !== "reading").length;
        if (vajaat) lisaa("k:" + f.k + ":vajaat", "puuttuvia lukemia (" + vajaat + " riviä)", "taulukko", f);
        const g = M.ryhmaSarake(f);
        if (g && rows.some((r) => tyhja(r[g.k]))) lisaa("k:" + f.k + ":ryhma", g.l.toLowerCase() + " puuttuu riviltä", "taulukko", f);
        Meter.rowIssues(h, f).forEach((x, i) => lisaa("k:" + f.k + ":r" + i, x, "taulukko", f));
        return;
      }
      // K3.21: kuvassa näkyvä tieto (mittarin lukema, purkin numero) on tarkistuskohta, ei kirjoitettava kenttä
      const kt = f.req && window.Kuvasta ? Kuvasta.tila(h, f) : null;
      if (kt === "kuva") return;
      if (kt) { lisaa("k:" + f.k, Kuvasta.teksti(h, f, kt), "kuvasta", f); return; }
      if (f.req && tyhja(h.kentat[f.k])) lisaa("k:" + f.k, f.l.toLowerCase(), "kentta", f);
    });
    if (m.id === "avaus" && !h.kuvat.length) lisaa("avauskuva", "kuva avauksesta", "kuva");
    // K3.4: laitetta koskeva kirjaus -> tyyppikilpi (merkki, malli, valmistusvuosi); kohteen C opetus
    if (LAITE.test(h.sanelu || "") && !h.tyyppikilpi && !/tyyppikil|merkki|valmistaja/i.test(h.sanelu || "")) lisaa("tyyppikilpi", "laitteen tyyppikilpi (merkki ja malli)", "tyyppikilpi");
    // Kuntoarvio ja AKK: havainto kuuluu osioon (sanelusta), ei suunnitelman kohtaan
    const akk = window.AKK && AKK.aktiivinen(), ka = window.Kuntoarvio && Kuntoarvio.aktiivinen();
    if (akk && !h.akkOsa) lisaa("akkOsa", "kuntotarkastuksen osio", "osio");
    else if (ka && !akk && !h.kaOsa) lisaa("kaOsa", "kuntoarvion rakennusosa", "osio");
    if (k.suunnitelma.length && !h.suunnitelmaId && !akk && !ka) lisaa("kohta", "suunnitelman kohta", "kohta");
    if (window.Taidot) Taidot.aukot(h, out, lisaa);          // käyttäjän taidot: kysy / älä kysy
    return out;
  }
  function havaintoPuutteet(h) { return havaintoAukot(h).map((x) => x.l); }

  /* K5 (Purku): kirjauksen puutteet kentällä ja Purussa. Pakolliset tiedot kuten ennen, lisäksi
     - kuvaus: havaintokirjauksessa (aistinvarainen, avaus, menetelmä puuttuu) on oltava sanelu tai kuittaus "Kuvat riittävät"
       (Sodankylä 10.12.2026: kiireessä kirjauksiin jäi pelkkiä kuvia, eikä mikään muistuttanut)
     - lukemat: Lukema-kuvat, joista arvoa ei ole näppäilty eikä kuitattu "ei näy kuvassa" */
  const KUVAUS_MENETELMAT = ["aisti", "avaus", "muu"];
  function purkuPuutteet(h) {
    if (!h) return [];
    const out = havaintoAukot(h).map((x) => x.tyyppi === "kuvasta" && /\?$/.test(x.l) ? "varmista, " + x.l.charAt(0).toLowerCase() + x.l.slice(1, -1) : x.l);
    const kuvaus = !(h.sanelu || "").trim() && !(h.aanitteet || []).length && !h.kuvaRiittaa && h.kuvat.length;
    const m = M.menetelma(h.menetelma);
    if (kuvaus && (!h.menetelma || KUVAUS_MENETELMAT.includes(h.menetelma) || h.kaOsa || h.akkOsa) && !(m && m.lomake)) out.unshift("kuvaus");
    const lk = (h.lukemat || []).filter((l) => (l.arvo == null || l.arvo === "") && !l.eiLuettavissa).length;
    if (lk) out.push(lk === 1 ? "lukema" : lk + " lukemaa");
    // K5.1: mitkä asiat lasketaan puutteiksi (asetukset)
    const sal = window.Asetukset ? Asetukset.get("purku.puutteet") : null;
    if (sal && sal.length < 7) {
      const luokka = {};
      havaintoAukot(h).forEach((x) => { const l = x.tyyppi === "kuvasta" && /\?$/.test(x.l) ? "varmista, " + x.l.charAt(0).toLowerCase() + x.l.slice(1, -1) : x.l;
        luokka[l] = ["tila", "menetelma", "kuvasta", "tyyppikilpi"].includes(x.tyyppi) ? x.tyyppi : "kentat"; });
      luokka.kuvaus = "kuvaus";
      return out.filter((x, i, a) => a.indexOf(x) === i).filter((x) => sal.includes(luokka[x] || (/lukema/.test(x) ? "lukemat" : "kentat")));
    }
    return out.filter((x, i, a) => a.indexOf(x) === i);
  }

  function yhteenveto(list) {
    const n = (t) => list.filter((x) => x.tyyppi === t).length;
    const parts = [];
    if (n("kohta")) parts.push(n("kohta") + " suunnitelman kohtaa tekemättä");
    if (n("tila")) parts.push(n("tila") + (n("tila") === 1 ? " tila" : " tilaa") + " tutkimatta");
    if (n("perus")) parts.push("raportin perustiedoista puuttuu " + n("perus"));
    if (n("havainto")) parts.push(n("havainto") + (n("havainto") === 1 ? " kirjauksesta" : " kirjauksesta") + " puuttuu tietoja");
    if (n("kuntoarvio")) parts.push("kuntoarvio kesken");
    if (n("akk")) parts.push("kuntotarkastus kesken");
    if (n("seuranta")) parts.push(n("seuranta") + (n("seuranta") === 1 ? " mittalaitteelta" : " mittalaitteelta") + " puuttuu tietoja");
    if (n("lampo")) parts.push("lämpökuvauksesta puuttuu tietoja");
    return parts.join(", ") + ".";
  }

  async function view() {
    const k = S.kohde;
    const list = puutteet();
    if (window.Purku) await Purku.valmistele();
    const cnt = { tarkastettu: 0, kirjauksia: 0, poikkeama: 0, ei_paasya: 0, rajattu: 0, ei_tutkittu: 0 };
    k.tilat.forEach((t) => { cnt[Model.tilaStatus(t)]++; });
    const rajattu = cnt.ei_paasya + cnt.rajattu + k.suunnitelma.filter((p) => p.pois).length;
    const tile = (n, l, cls) => '<div class="ct ' + cls + '"><b>' + n + "</b><span>" + l + "</span></div>";

    // Ryhmät kortteina; pitkät ryhmät (esim. 20 tilaa) taitettuina yhteenvedoksi
    const groups = [
      ["perus", "Raportin perustiedot", (n) => n + " puuttuu"],
      ["kohta", "Suunnitelma", (n) => n + " kesken"],
      // K5: kirjaukset Purku-kortteina (purku.js)
      ["tila", "Tilat", (n) => n + " tutkimatta"],
      ["seuranta", "Olosuhdeseuranta", (n) => n + " puutteellinen"],
      ["lampo", "Lämpökuvaus", () => "täydennettävää"],
      ["kuntoarvio", "Kuntoarvio", () => "kesken"],
      ["akk", "Kuntotarkastus", () => "kesken"]
    ];
    let body = "";
    groups.forEach(([t, title, sel]) => {
      if (t === "kohta" && window.Purku) body += Purku.html();   // perustietojen jälkeen: Tilaaja kertoi, seuranta, kirjaukset
      const items = list.filter((x) => x.tyyppi === t);
      if (!items.length) return;
      const auki = t === "perus" || items.length <= 3 && t !== "tila" || (t === "tila" && items.length <= 2);
      body += '<details class="card vocab ct-ryhma"' + (auki ? " open" : "") + '><summary class="card-h"><h2>' + esc(title) + '</h2><span class="meta">' + esc(sel(items.length)) + "</span></summary><div class=\"card-b\">";
      if (t === "tila" && items.length > 1) body += '<button class="btn btn-sm btn-block" data-a="rajAll" style="margin-bottom:6px">Kaikki ' + items.length + " tilaa: ei kuulu tutkimukseen</button>" +
        '<button class="btn btn-sm btn-block" data-a="eipAll" style="margin-bottom:10px">Kaikki ' + items.length + " tilaa: ei pääsyä + yhteinen syy</button>";
      items.forEach((x) => {
        const hv = t === "havainto" ? Model.havainto(x.id) : null;
        const needTulos = false;   // K3.6: tulosvalinta poistettu
        const img = hv && hv.kuvat[0] ? '<img class="todo-img" src="' + Model.url(hv.kuvat[0]) + '" alt="">' : "";
        body += '<div class="todo"><div class="tt">' + img + '<div><div class="t">' + esc(x.otsikko) + '</div><div class="s">' + esc(x.selite) + "</div></div></div>" +
          '<div class="acts">' +
          (needTulos ? '<button class="btn btn-sm" data-a="qtulos" data-v="poikkeama" data-id="' + x.id + '">Poikkeama</button><button class="btn btn-sm" data-a="qtulos" data-v="ok" data-id="' + x.id + '">Ei huomautettavaa</button>' : "") +
          '<button class="btn btn-sm btn-dark" data-a="do" data-t="' + t + '" data-id="' + x.id + '">' + esc(x.toimintoTeksti) + "</button>" +
          (t === "kohta" ? '<button class="btn btn-sm" data-a="pois" data-id="' + x.id + '">Jätä pois + syy</button>' : "") +
          (t === "perus" ? '<button class="btn btn-sm" data-a="perusOhi" data-id="' + x.id + '">Ei tarvita</button>' : "") +
          (t === "tila" ? '<button class="btn btn-sm" data-a="raj" data-id="' + x.id + '">Ei kuulu tutkimukseen</button><button class="btn btn-sm" data-a="eip" data-id="' + x.id + '">Ei pääsyä + syy</button>' : "") +
          (t === "akk" ? '<button class="btn btn-sm btn-primary" data-a="akkLoput">Merkitse loput kunnossa</button>' : "") +
          "</div></div>";
      });
      body += "</div></details>";
    });

    const root = document.getElementById("app");
    const pk = window.Purku ? Purku.lkm() : { n: S.havainnot.length, v: 0 };
    root.innerHTML = App.topbar({ title: "Purku", sub: k.nimi + " · täydennä ja vie raportointiin", back: "#/k/" + k.id }) +
      '<main class="view purku">' +
      '<div class="pk-edistys"><div class="pk-palkki"><i style="width:' + (pk.n ? Math.round(pk.v / pk.n * 100) : 0) + '%"></i></div><span>' + pk.v + " / " + pk.n + " kirjausta valmiina</span></div>" +
      '<div class="ct-tiles">' + tile(pk.n, pk.n === 1 ? "kirjaus" : "kirjausta", "ok") + tile(list.length, "täydennettävää", list.length ? "warn" : "ok") + tile(rajattu, "rajattu", "skip") + "</div>" +
      ((k.seuranta || []).filter((x) => x.nro && !x.loppu).length ? '<div class="alert info">' + icon("alert") + "<div><b>Seurannassa " + (k.seuranta || []).filter((x) => x.nro && !x.loppu).length +
        " mittalaitetta:</b> " + esc((k.seuranta || []).filter((x) => x.nro && !x.loppu).map((x) => Seuranta.tunnus(x)).join(", ")) + ". Muista noutaa laitteet ja merkitä Seuranta päättyi.</div></div>" : "") +
      (!k.suunnitelma.length ? '<div class="alert info">' + icon("alert") + "<div>Tutkimussuunnitelmaa ei ole kirjattu, joten tarkistus kattaa vain tilat ja kirjaukset.</div></div>" : "") +
      (list.length || S.havainnot.length ? body : '<div class="done-ok">' + icon("ok") + "Ei puutteita. Aineisto on valmis vietäväksi.</div>") +
      (!list.length && S.havainnot.length ? '<div class="done-ok">' + icon("ok") + "Ei puutteita. Aineisto on valmis vietäväksi.</div>" : "") +
      (cnt.kirjauksia ? '<section class="card"><div class="card-b"><p style="margin:0 0 10px"><b>' + cnt.kirjauksia + (cnt.kirjauksia === 1 ? " tilassa" : " tilassa") + " on kirjauksia.</b> Raportissa tila näkyy tarkastettuna vain, jos merkitset sen. Kirjaus yhdestä kohdasta ei tarkoita, että koko tila on tutkittu.</p>" +
        '<button class="btn btn-sm btn-block" data-a="tilatOk">' + icon("ok") + "Merkitse ne tarkastetuiksi kokonaan</button></div></section>" : "") +
      '<div style="margin-top:18px"><button class="btn btn-primary btn-block" data-a="' + (list.length ? "exportAnyway" : "export") + '">' + icon("download") + "Vie aineisto raportointiin</button>" +
      '<p class="hint" style="text-align:center">Kuvat, sanelut ja vahvistetut tiedot ZIP-pakettina raportointiin.' + (list.length ? " Avoimet kohdat (" + list.length + ") listataan pakettiin." : "") + "</p>" +
      '<a class="btn btn-block" href="#/k/' + k.id + '/word" style="margin-top:10px">' + icon("list") + "Word-raportti yrityksen pohjasta</a>" +
      "</div></main>" + App.bottomnav("lahto");

    const uudelleen = async () => { const y = window.scrollY; await view(); window.scrollTo(0, y); };
    root.onclick = async (e) => {
      if (window.Purku && await Purku.click(e, root, uudelleen)) return;
      const b = e.target.closest("[data-a]");
      if (!b) return;
      const a = b.dataset.a, id = b.dataset.id;
      if (a === "qtulos") {
        const hv = Model.havainto(id);
        hv.tulos = b.dataset.v; Auto.manual(hv, "tulos");
        await Model.saveHavainto(hv); App.render(); return;
      }
      if (a === "do") {
        if (b.dataset.t === "perus") { const x = list.find((y) => y.tyyppi === "perus" && y.id === id); if (x) location.hash = x.href; }
        else if (b.dataset.t === "kohta") App.kohtaActions(Model.kohta(id));
        else if (b.dataset.t === "tila") Plan.roomActions(Model.tila(id));
        else if (b.dataset.t === "kuntoarvio") location.hash = "#/k/" + k.id + "/kuntoarvio";
        else if (b.dataset.t === "akk") location.hash = "#/k/" + k.id + "/akk";
        else if (b.dataset.t === "seuranta") location.hash = "#/k/" + k.id + "/seuranta/" + id;
        else if (b.dataset.t === "lampo") location.hash = "#/k/" + k.id + "/lampo";
        else location.hash = "#/k/" + k.id + "/h/" + id + "?puutteet=1";
      } else if (a === "akkLoput") {
        // K3.3: kuittaus yhteenvetona; osio ilman havaintoja ja merkintöjä on kunnossa (ei huomautettavaa)
        const n = AKK.OSIOT.filter((d) => !AKK.kayty(d.id));
        n.forEach((d) => { AKK.tila(d.id).kayty = true; });
        await Model.saveKohde(); toast(n.length + (n.length === 1 ? " osio merkitty" : " osiota merkitty") + " kunnossa"); App.render();
      } else if (a === "perusOhi") {
        k.perusOhi = (k.perusOhi || []).concat(id);
        await Model.saveKohde(); App.render();
      } else if (a === "tilatOk") {
        const tt = k.tilat.filter((t) => Model.tilaStatus(t) === "kirjauksia");
        tt.forEach((t) => { t.merkinta = { tila: "tarkastettu", aika: Date.now() }; });
        await Model.saveKohde(); toast(tt.length + (tt.length === 1 ? " tila merkitty" : " tilaa merkitty") + " tarkastetuksi"); App.render();
      } else if (a === "pois") {
        const syy = await promptSheet({ title: "Miksi kohta jätetään pois?", label: "Syy (näkyy raportissa rajauksena)", required: true, multiline: true });
        if (syy == null) return;
        Model.kohta(id).pois = { syy, aika: Date.now() };
        await Model.saveKohde(); App.render();
      } else if (a === "raj") {
        Model.tila(id).merkinta = { tila: "rajattu", syy: "Ei kuulu tutkimukseen", aika: Date.now() };
        await Model.saveKohde(); App.render();
      } else if (a === "rajAll") {
        const ids = list.filter((x) => x.tyyppi === "tila").map((x) => x.id);
        if (!(await confirmSheet({ title: "Rajataanko " + ids.length + " tilaa pois?", text: "Tilat merkitään: ei kuulu tutkimukseen. Raportissa ne näkyvät rajauksena. Merkinnän voi poistaa tilan valikosta tai Tutkimuksen rajaus -näkymästä.", ok: "Rajaa pois" }))) return;
        ids.forEach((tid) => { const tt = Model.tila(tid); if (tt) tt.merkinta = { tila: "rajattu", syy: "Ei kuulu tutkimukseen", aika: Date.now() }; });
        await Model.saveKohde(); App.render();
      } else if (a === "eip") {
        const syy = await promptSheet({ title: "Miksi tilaan ei päässyt?", label: "Syy (näkyy raportissa rajauksena)", required: true });
        if (syy == null) return;
        Model.tila(id).merkinta = { tila: "ei_paasya", syy, aika: Date.now() };
        await Model.saveKohde(); App.render();
      } else if (a === "eipAll") {
        const ids = list.filter((x) => x.tyyppi === "tila").map((x) => x.id);
        const syy = await promptSheet({ title: "Tutkimatta jääneet tilat (" + ids.length + ")", label: "Syy (näkyy raportissa rajauksena), esim. Ei kuulu tutkimukseen", required: true });
        if (syy == null) return;
        ids.forEach((tid) => { const tt = Model.tila(tid); if (tt) tt.merkinta = { tila: "ei_paasya", syy, aika: Date.now() }; });
        await Model.saveKohde(); App.render();
      } else if (a === "export") {
        await Export.run(false);
      } else if (a === "exportAnyway") {
        if (!(await confirmSheet({ title: "Viedäänkö keskeneräisenä?", text: "Avoimet kohdat (" + list.length + ") listataan pakettiin raportoinnissa täydennettäviksi tai rajauksiksi.", ok: "Vie keskeneräisenä" }))) return;
        await Export.run(true);
      }
    };
    S.cleanup = () => { root.onclick = null; };
  }

  window.Check = { puutteet, havaintoPuutteet, havaintoAukot, purkuPuutteet, yhteenveto, view };
})();
