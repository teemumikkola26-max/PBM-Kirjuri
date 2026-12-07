/* =========================================================================
   lampokuvat.js – lämpökuvauksen LK-merkinnät (#/k/<kohde>/lampo), K3.16

   Teemu 7.12.2026: lämpökuvat otetaan lämpökameralla. Kirjuriin tehdään vain
   merkintä pohjakuvaan: mistä kuva otettiin ja nuoli kuvaussuuntaan (LK1, LK2 …).
   Napautus 1 = kohta, napautus 2 = suunta. Kuvausolosuhteet kirjataan kerran.

   LK: { id, nro, kerrosId, piste: { x, y }, suunta: astetta myötäpäivään pohjakuvan
         yläreunasta tai null, tilaId, kamera: lämpökameran kuvan nimi tai numero,
         huomio, vaihe, tutkimusId, created, updated }
   Tallennus: kohde.lampokuvat (tutkimuksen taulukko, pilvessä rivilaji "lk"),
   olosuhteet kohde.lampoOlot { t_sisa, t_ulko, paine, rh, vaihe } (tutkimuksen tieto).
   Numerointi jatkuu koko kohteessa (kaikki tutkimukset), kuten kirjauksissa.
   ========================================================================= */
(function () {
  "use strict";
  const { icon, esc, toast, sheet, confirmSheet } = UI;
  const { S, Model } = App;
  const VAIHEET = ["Normaali käyttötilanne", "Alipaineistettuna"];
  const OLOT = [
    { k: "t_sisa", l: "Sisälämpötila", u: "°C" },
    { k: "t_ulko", l: "Ulkolämpötila", u: "°C" },
    { k: "paine", l: "Painesuhde", u: "Pa" },
    { k: "rh", l: "Sisäilman RH", u: "%" }
  ];

  const list = () => (S.kohde.lampokuvat = S.kohde.lampokuvat || []);
  const kaikki = () => list().concat((S.kohde._muut && S.kohde._muut.lampokuvat) || []);
  const lk = (id) => list().find((x) => x.id === id) || null;
  const tunnus = (x) => (x && x.nro ? "LK" + x.nro : "LK");
  const sorted = () => list().slice().sort((a, b) => (a.nro || 0) - (b.nro || 0));
  const seuraavaNro = () => kaikki().reduce((m, x) => Math.max(m, x.nro || 0), 0) + 1;
  const tyhja = (v) => v === undefined || v === null || v === "";

  /* ---------- Kuvausolosuhteet ---------- */
  /* Olosuhteet: LK-näkymässä kirjatut, puuttuvat lämpökuvauskirjauksesta (vanha tapa) */
  function olot() {
    const o = Object.assign({}, S.kohde.lampoOlot || {});
    const hs = S.havainnot.filter((h) => h.menetelma === "lampokuvaus").sort((a, b) => b.updated - a.updated);
    OLOT.map((f) => f.k).concat(["vaihe"]).forEach((x) => {
      if (!tyhja(o[x])) return;
      const h = hs.find((y) => !tyhja(y.kentat[x]));
      if (h) o[x] = h.kentat[x];
    });
    return o;
  }
  const vaihe = () => olot().vaihe || VAIHEET[0];
  function olotPuuttuu() {
    const o = olot();
    return OLOT.filter((f) => tyhja(o[f.k])).map((f) => f.l.toLowerCase()).concat(tyhja(o.vaihe) ? ["kuvauksen vaihe"] : []);
  }

  /* ---------- Suunta ---------- */
  const ILMANSUUNNAT = ["pohjoiseen", "koilliseen", "itään", "kaakkoon", "etelään", "lounaaseen", "länteen", "luoteeseen"];
  function ilmansuunta(x) {
    const ker = Model.kerros(x.kerrosId);
    if (x.suunta == null || !ker || typeof ker.pohjoinen !== "number") return "";
    const a = ((x.suunta - ker.pohjoinen) % 360 + 360) % 360;
    return ILMANSUUNNAT[Math.round(a / 45) % 8];
  }
  function suuntaTeksti(x) {
    if (x.suunta == null) return "suunta puuttuu";
    return ilmansuunta(x) || "suunta merkitty";
  }

  /* Lämpökameran kuvan numero: edellisen LK:n numero + 1 (IR_0123 -> IR_0124) */
  function seuraavaKamera() {
    const ed = sorted().filter((x) => x.kamera).pop();
    if (!ed) return "";
    const m = String(ed.kamera).match(/^(.*?)(\d+)(\D*)$/);
    if (!m) return "";
    const n = String(parseInt(m[2], 10) + 1).padStart(m[2].length, "0");
    return m[1] + n + m[3];
  }

  /* ---------- Samasta kohdasta otetut kuvat (K3.16, Teemu 7.12.2026) ----------
     Kuvat, joiden kohta on sama (enintään 0,6 % kuvan leveydestä), näytetään yhtenä merkkinä
     "LK1...LK5"; jokaisella kuvalla on oma nuoli ja nuolen kärjessä numero. */
  const LAHELLA = 0.006;
  function ryhmat(kerrosId) {
    const out = [];
    sorted().filter((x) => x.kerrosId === kerrosId && x.piste).forEach((x) => {
      const g = out.find((r) => Math.hypot(r.piste.x - x.piste.x, r.piste.y - x.piste.y) <= LAHELLA);
      if (g) g.lkt.push(x); else out.push({ piste: x.piste, lkt: [x] });
    });
    return out;
  }
  const ryhmaJossa = (x) => (x && x.piste ? ryhmat(x.kerrosId).find((g) => g.lkt.includes(x)) : null);
  /* LK1, LK2, LK3, LK4, LK5 -> "LK1...LK5"; kaksi peräkkäistä "LK1, LK2"; aukot erikseen "LK1...LK3, LK7" */
  function tunnusRyhma(lkt) {
    const n = lkt.map((x) => x.nro).filter(Boolean).sort((a, b) => a - b), osat = [];
    for (let i = 0; i < n.length; ) {
      let j = i;
      while (j + 1 < n.length && n[j + 1] === n[j] + 1) j++;
      if (j - i >= 2) osat.push("LK" + n[i] + "..." + "LK" + n[j]);
      else for (let q = i; q <= j; q++) osat.push("LK" + n[q]);
      i = j + 1;
    }
    return osat.join(", ");
  }

  /* ---------- Pohjakuvan merkit ---------- */
  function pinsHtml(kerrosId, opts) {
    opts = opts || {};
    if (!S.kohde) return "";
    return ryhmat(kerrosId).map((g) => {
      const p = g.piste, pos = "left:" + (p.x * 100) + "%;top:" + (p.y * 100) + "%", monta = g.lkt.length > 1;
      const nuolet = g.lkt.filter((x) => x.suunta != null).map((x) => '<span class="lk-nuoli' + (opts.dim ? " dim" : "") + (opts.sel === x.id ? " sel" : "") + '" style="' + pos + ";--r:" + Math.round(x.suunta) + 'deg" aria-hidden="true">' +
        (monta ? '<i class="lk-nro">' + x.nro + "</i>" : "") + "</span>").join("");
      const lbl = monta ? tunnusRyhma(g.lkt) : tunnus(g.lkt[0]);
      return nuolet + '<button class="pin lk' + (g.lkt.some((x) => x.id === opts.sel) ? " sel" : "") + (g.lkt.some((x) => x.suunta == null) ? " eisuuntaa" : "") + '" data-lk="' + g.lkt[0].id + '"' +
        (monta ? ' data-lkryhma="' + g.lkt.map((x) => x.id).join(",") + '"' : "") + ' style="' + pos + (opts.dim ? ";opacity:.5" : "") +
        '" aria-label="Lämpökuva' + (monta ? "t " : " ") + esc(lbl) + '">' + esc(lbl) + "</button>";
    }).join("");
  }

  /* Kohdesivun rivi, kun LK-merkintöjä on */
  function kohdeRivi() {
    const k = S.kohde, n = list().length;
    if (!n) return "";
    const puute = olotPuuttuu().length || list().some((x) => x.suunta == null);
    return '<a class="row u-seurrivi" href="#/k/' + k.id + '/lampo" style="text-decoration:none;color:inherit">' + icon("pin") +
      '<div class="grow"><div class="t">Lämpökuvaus</div><div class="s">' + esc(n + " LK-merkintää" + (puute ? " · tietoja puuttuu" : "")) + "</div></div>" + icon("back", "flip") + "</a>";
  }

  /* Viimeistelyn puutteet: olosuhteet ja suunnat */
  function puutteet() {
    if (!S.kohde || !list().length) return [];
    const out = [], o = olotPuuttuu(), ilman = sorted().filter((x) => x.suunta == null).map(tunnus);
    if (o.length) out.push({ tyyppi: "lampo", id: "olot", otsikko: "Lämpökuvaus", selite: "Kuvausolosuhteista puuttuu: " + o.join(", ") + ".", toimintoTeksti: "Täydennä" });
    if (ilman.length) out.push({ tyyppi: "lampo", id: "suunta", otsikko: "Lämpökuvaus", selite: "Kuvaussuunta puuttuu: " + ilman.join(", ") + ".", toimintoTeksti: "Täydennä" });
    return out;
  }

  /* Lämpökuvauskirjaus: olosuhteet LK-näkymästä ja LK-tunnukset sanelusta ("LK3 viilentymä ikkunan alla") */
  function taytaHavainto(h) {
    const ch = [];
    if (!h || h.menetelma !== "lampokuvaus" || !S.kohde) return ch;
    h.auto = h.auto || {};
    const o = S.kohde.lampoOlot || {};
    OLOT.map((f) => f.k).concat(["vaihe"]).forEach((x) => {
      if (!tyhja(o[x]) && (tyhja(h.kentat[x]) || h.auto["k:" + x] === "olot") && h.kentat[x] !== o[x]) {
        h.kentat[x] = o[x]; h.auto["k:" + x] = "olot";
        ch.push({ kentta: (OLOT.find((f) => f.k === x) || { l: "Kuvauksen vaihe" }).l.toLowerCase(), arvo: String(o[x]) + " (kuvausolosuhteet)" });
      }
    });
    const nrot = [];
    String(h.sanelu || "").replace(/\b(?:l\s?k|äl+ä?\s?koo)\s?(\d{1,3})\b/gi, (m, n) => { if (!nrot.includes(+n)) nrot.push(+n); return m; });
    const loydetyt = nrot.map((n) => kaikki().find((x) => x.nro === n)).filter(Boolean);
    if (loydetyt.length && (tyhja(h.kentat.lk) || h.auto["k:lk"])) {
      const v = loydetyt.map(tunnus).join(", ");
      if (v !== h.kentat.lk) { h.kentat.lk = v; h.auto["k:lk"] = "sanelu"; ch.push({ kentta: "lämpökuvat", arvo: v }); }
      // Sijainti ensimmäisestä LK:sta, jos kirjauksella ei ole omaa tilaa
      const x = loydetyt[0];
      if (x.tilaId && (!h.sijainti.tilaId || h.auto.tila === true || h.auto.tila === "seuranta")) {
        h.sijainti.tilaId = x.tilaId; h.sijainti.kerrosId = x.kerrosId; h.sijainti.piste = x.piste ? { x: x.piste.x, y: x.piste.y } : null;
        h.auto.tila = "sanelu"; ch.push({ kentta: "tila", arvo: Model.tilaNimi(Model.tila(x.tilaId)) + " (" + tunnus(x) + ")" });
      }
    }
    return ch;
  }

  /* ---------- Vienti ---------- */
  function vienti() {
    if (!S.kohde || !list().length) return null;
    const o = olot(), luku = (v) => (tyhja(v) ? null : Number(String(v).replace(",", ".")));
    return {
      selite: "LK-merkintä on kohta, josta lämpökuva otettiin, ja nuoli kuvaussuuntaan. Lämpökuvat ovat lämpökameran tiedostoissa (kameran_kuva). Merkinnät näkyvät pohjapiirrosten PNG- ja PDF-tiedostoissa.",
      olosuhteet: { sisalampotila_C: luku(o.t_sisa), ulkolampotila_C: luku(o.t_ulko), painesuhde_Pa: luku(o.paine), suhteellinen_kosteus_pros: luku(o.rh), vaihe: o.vaihe || null },
      kuvat: sorted().map((x) => {
        const t = Model.tila(x.tilaId), e = Model.kerros(x.kerrosId);
        return { tunnus: tunnus(x), kerros: e ? e.nimi : null, tila: t ? Model.tilaNimi(t) : null,
          kuvaussuunta: x.suunta == null ? null : (ilmansuunta(x) || null), suunta_astetta_pohjakuvassa: x.suunta == null ? null : Math.round(x.suunta),
          kameran_kuva: x.kamera || null, huomio: x.huomio || null, vaihe: x.vaihe || o.vaihe || null,
          samasta_kohdasta: (() => { const g = ryhmaJossa(x); return g && g.lkt.length > 1 ? tunnusRyhma(g.lkt) : null; })(),
          pohjapiirros: x.piste ? { x_pros: Math.round(x.piste.x * 1000) / 10, y_pros: Math.round(x.piste.y * 1000) / 10 } : null,
          merkitty: new Date(x.created).toISOString() };
      })
    };
  }
  /* Nuoli kuvaan (vienti.js:n PNG): alku- ja loppupiste pikseleinä */
  function nuoliPisteet(x, W, H, pituus, rako) {
    const a = (x.suunta || 0) * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a);
    const px = x.piste.x * W, py = x.piste.y * H;
    return [px + dx * rako, py + dy * rako, px + dx * (rako + pituus), py + dy * (rako + pituus)];
  }

  /* ---------- Näkymä ---------- */
  let tila = { vaihe: "kohta", id: null };      // kohta | suunta | siirto
  let viimeisin = null;                          // edellinen merkintä: "Samasta kohdasta" ottaa sen kohdan
  let kerrosId = null;

  async function view(q) {
    q = q || {};
    const k = S.kohde;
    const pohjat = k.kerrokset.filter((e) => e.planId);
    if (q.kerros && pohjat.some((e) => e.id === q.kerros)) kerrosId = q.kerros;
    if (!kerrosId || !pohjat.some((e) => e.id === kerrosId)) {
      const ed = sorted().filter((x) => pohjat.some((e) => e.id === x.kerrosId)).pop();
      kerrosId = ed ? ed.kerrosId : (S.uKerros && pohjat.some((e) => e.id === S.uKerros) ? S.uKerros : pohjat[0] ? pohjat[0].id : null);
    }
    if (tila.id && !lk(tila.id)) tila = { vaihe: "kohta", id: null };
    const ker = kerrosId && Model.kerros(kerrosId);
    if (ker) await Model.ensureUrls([ker.planId]);
    const root = document.getElementById("app");
    const p = k.suunnitelma.find((x) => x.menetelma === "lampokuvaus" && !x.pois);
    root.innerHTML = App.topbar({ title: "Lämpökuvaus", sub: k.nimi, back: "#/k/" + k.id }) +
      '<main class="view lk-view">' +
      (pohjat.length > 1 ? '<div class="floor-tabs chips scroll">' + pohjat.map((e) => '<button class="chip" data-lkker="' + e.id + '" aria-pressed="' + (e.id === kerrosId) + '">' + esc(e.nimi) +
        (list().some((x) => x.kerrosId === e.id) ? " · " + list().filter((x) => x.kerrosId === e.id).length : "") + "</button>").join("") + "</div>" : "") +
      (ker ? '<div class="lk-yla" data-lkyla><div class="lk-ohje" data-lkohje></div></div><div class="plan-wrap u-plan lk-plan" data-lkplan><img src="' + Model.url(ker.planId) + '" alt="Pohjapiirros: ' + esc(ker.nimi) + '" draggable="false">' +
          '<div class="lk-taso" data-lktaso></div></div>'
        : '<section class="card"><div class="empty">Lisää ensin pohjakuva. LK-merkinnät tehdään pohjakuvaan.<br><br><a class="btn" href="#/k/' + k.id + '/pohja">' + icon("plan") + "Pohjakuva</a></div></section>") +
      '<section class="card"><div class="card-h"><h2>Kuvausolosuhteet</h2><span class="meta" data-olotmeta></span></div><div class="card-b lk-olot">' +
        OLOT.map((f) => '<label class="lk-ol"><span>' + esc(f.l) + '</span><span class="lk-in"><input type="text" inputmode="decimal" data-olo="' + f.k + '" value="' + esc(tyhja((k.lampoOlot || {})[f.k]) ? "" : String(k.lampoOlot[f.k]).replace(".", ",")) +
          '" placeholder="' + esc(tyhja(olot()[f.k]) ? "" : String(olot()[f.k]).replace(".", ",")) + '" autocomplete="off"><i>' + f.u + "</i></span></label>").join("") +
        '<div class="lk-vaihe chips">' + VAIHEET.map((v) => '<button class="chip" data-vaihe="' + esc(v) + '" aria-pressed="' + (vaihe() === v) + '">' + esc(v) + "</button>").join("") + "</div>" +
        '<p class="hint" style="margin:8px 0 0">Kirjataan kerran. Uudet LK-merkinnät saavat valitun vaiheen.</p></div></section>' +
      '<section class="card"><div class="card-h"><h2>Lämpökuvat</h2><span class="meta" data-lkn></span></div><div data-lklista></div>' +
        '<div class="card-b" style="padding-top:10px"><a class="btn btn-block" href="#/k/' + k.id + "/kuvaus?menetelma=lampokuvaus" + (p ? "&kohta=" + p.id : "") + (ker ? "&kerros=" + ker.id : "") + '">' +
        icon("cam") + "Kirjaus havainnosta (kuva + sanelu)</a></div></section>" +
      "</main>" + App.bottomnav("kohde");

    const wrap = root.querySelector("[data-lkplan]");
    let img = null;
    if (wrap) {
      const uz = Zoom.attach(wrap, "lk:" + ker.id, { fullscreen: true });
      img = wrap.querySelector("img");
      if (App.rajaaPohja) App.rajaaPohja(wrap, ker, uz);   // piirustusalue isommaksi kuten kohdesivulla
      // Ohje ja zoomauspainikkeet pohjakuvan yläpuolella (eivät peitä kuvan kulmia); koko näytössä kuvan päällä
      const yla = root.querySelector("[data-lkyla]"), koti = yla.parentNode, zc = wrap.querySelector(".zctl");
      if (zc) yla.appendChild(zc);
      const paikka = () => { const full = wrap.classList.contains("zfull"); if (full && yla.parentNode !== wrap) wrap.appendChild(yla); else if (!full && yla.parentNode === wrap) koti.insertBefore(yla, wrap); };
      new MutationObserver(paikka).observe(wrap, { attributes: true, attributeFilter: ["class"] });
      if (window.Plan && Plan.esilaskeTilat) Plan.esilaskeTilat(ker.id, img);
    }

    const save = async (x) => { if (x) x.updated = Date.now(); await Model.saveKohde(); };
    const relPos = (e) => { const r = img.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };

    function paint() {
      if (wrap) {
        wrap.querySelector("[data-lktaso]").innerHTML = (window.Plan ? Plan.pinsHtml(ker.id, { noObs: true, noArvio: true, noMuut: true, noMir: true, noLk: true }) : "") + pinsHtml(ker.id, { sel: tila.id });
        const x = tila.id && lk(tila.id), o = root.querySelector("[data-lkohje]");
        const kam = tila.vaihe === "kohta" ? seuraavaKamera() : "", ed = viimeisin && lk(viimeisin);
        o.innerHTML = tila.vaihe === "suunta" && x ? "<b>" + tunnus(x) + "</b> Napauta suunta, johon kuvasit." + '<span class="lk-ohje-n"><button data-lka="ohita">Ohita</button><button data-lka="kumoa">Kumoa ' + tunnus(x) + "</button></span>"
          : tila.vaihe === "siirto" && x ? "<b>" + tunnus(x) + "</b> Napauta uusi kohta." + '<span class="lk-ohje-n"><button data-lka="peru">Peruuta</button></span>'
          : "Napauta kohta, josta kuvaat: <b>LK" + seuraavaNro() + "</b>" + (kam ? " · kamera " + esc(kam) : "") +
            (ed && ed.kerrosId === ker.id ? '<span class="lk-ohje-n"><button data-lka="sama">Samasta kohdasta kuin ' + esc(tunnus(ed)) + "</button></span>" : "");
        o.classList.toggle("odottaa", tila.vaihe !== "kohta");
      }
      const all = sorted();
      root.querySelector("[data-lkn]").textContent = all.length;
      root.querySelector("[data-lklista]").innerHTML = all.map((x) => {
        const t = Model.tila(x.tilaId), e = Model.kerros(x.kerrosId);
        return '<button class="row" data-lkrivi="' + x.id + '" style="width:100%;text-align:left;background:none;border:0;font:inherit;color:inherit">' +
          '<span class="pin lk lk-rivi">' + tunnus(x) + '</span><div class="grow"><div class="t">' + esc([pohjat.length > 1 && e ? e.nimi : "", t ? Model.tilaNimi(t) : "Tila ei tiedossa"].filter(Boolean).join(" · ")) + "</div>" +
          '<div class="s' + (x.suunta == null ? " lk-puute" : "") + '">' + (x.suunta != null ? '<span class="lk-suunta" style="--r:' + Math.round(x.suunta) + 'deg" aria-hidden="true">↑</span> ' : "") + esc([suuntaTeksti(x), (() => { const g = ryhmaJossa(x); return g && g.lkt.length > 1 ? "kohta " + tunnusRyhma(g.lkt) : ""; })(), x.kamera ? "kamera " + x.kamera : "", x.vaihe && x.vaihe !== VAIHEET[0] ? x.vaihe.toLowerCase() : "", x.huomio || ""].filter(Boolean).join(" · ")) + "</div></div>" +
          icon("back", "flip") + "</button>";
      }).join("") || '<div class="empty">Ei vielä merkintöjä. Napauta pohjakuvassa kohta, josta kuvaat, ja sitten kuvaussuunta.</div>';
      const puuttuu = olotPuuttuu();
      root.querySelector("[data-olotmeta]").textContent = puuttuu.length ? "puuttuu " + puuttuu.length : "kirjattu";
    }

    // Pohjakuva näkyviin, kun seuraava napautus tehdään kuvaan (esim. listasta avatun merkinnän suunta)
    const nayta = () => { if (wrap) { const r = wrap.getBoundingClientRect(); if (r.top < 60 || r.bottom > innerHeight - 80) wrap.scrollIntoView({ block: "center", behavior: "smooth" }); } };
    async function uusi(pt, tilaId) {
      const t = tilaId ? Model.tila(tilaId) : window.Plan ? Plan.tilaKohdassa(ker.id, pt, img) : null;
      const x = { id: DB.uid("lk_"), nro: seuraavaNro(), kerrosId: ker.id, piste: { x: pt.x, y: pt.y }, suunta: null, tilaId: t ? t.id : null,
        kamera: seuraavaKamera(), huomio: "", vaihe: vaihe(), tutkimusId: k.tutkimusId || null, created: Date.now(), updated: Date.now() };
      list().push(x);
      tila = { vaihe: "suunta", id: x.id }; viimeisin = x.id;
      await save(x); paint();
    }
    async function asetaSuunta(x, pt) {
      const W = img.naturalWidth || 1000, H = img.naturalHeight || 700;
      const dx = (pt.x - x.piste.x) * W, dy = (pt.y - x.piste.y) * H;
      if (Math.hypot(dx / W, dy / W) < 0.012) { toast("Napauta hieman kauemmas kohdasta"); return; }
      x.suunta = Math.round(((Math.atan2(dx, -dy) * 180 / Math.PI) + 360) % 360);
      tila = { vaihe: "kohta", id: null };
      await save(x); paint();
    }

    function lkSheet(x) {
      const t = Model.tila(x.tilaId);
      let lomake = null;
      sheet("<h3>" + tunnus(x) + "</h3>" +
        '<p class="hint" style="margin-top:-4px">' + esc([t ? Model.tilaNimi(t) : "Tila ei tiedossa", suuntaTeksti(x)].join(" · ")) + "</p>" +
        '<label class="field"><span>Lämpökameran kuva (valinnainen)</span><input type="text" data-kamera value="' + esc(x.kamera || "") + '" placeholder="esim. IR_0123" autocomplete="off"></label>' +
        '<label class="field"><span>Huomio (valinnainen)</span><input type="text" data-huomio value="' + esc(x.huomio || "") + '" placeholder="esim. viilentymä ikkunan alanurkassa" autocomplete="off"></label>' +
        '<div class="chips" style="margin:4px 0 12px">' + VAIHEET.map((v) => '<button class="chip" data-v="' + esc(v) + '" aria-pressed="' + ((x.vaihe || VAIHEET[0]) === v) + '">' + esc(v) + "</button>").join("") + "</div>" +
        '<div style="display:flex;flex-direction:column;gap:8px">' +
        '<button class="btn" data-a="suunta">' + icon("move") + (x.suunta == null ? "Merkitse suunta" : "Muuta suuntaa") + "</button>" +
        '<button class="btn" data-a="sama">' + icon("plus") + "Uusi lämpökuva samasta kohdasta</button>" +
        '<button class="btn" data-a="siirra">' + icon("pin") + "Siirrä kohtaa</button>" +
        '<button class="btn btn-danger" data-a="poista">' + icon("trash") + "Poista " + tunnus(x) + "</button>" +
        '<button class="btn btn-primary" data-a="ok">Valmis</button></div>',
        (el, close) => {
          lomake = el;
          let v = x.vaihe || VAIHEET[0];
          const talteen = async () => { x.kamera = el.querySelector("[data-kamera]").value.trim(); x.huomio = el.querySelector("[data-huomio]").value.trim(); x.vaihe = v; await save(x); };
          el.addEventListener("click", async (e) => {
            const b = e.target.closest("button");
            if (!b) return;
            if (b.dataset.v) { v = b.dataset.v; el.querySelectorAll("[data-v]").forEach((c) => c.setAttribute("aria-pressed", c.dataset.v === v)); return; }
            const a = b.dataset.a;
            if (a === "ok") { await talteen(); close(); paint(); }
            else if (a === "suunta") { await talteen(); close(); tila = { vaihe: "suunta", id: x.id }; paint(); nayta(); }
            else if (a === "sama") { await talteen(); close(); await uusi({ x: x.piste.x, y: x.piste.y }, x.tilaId); nayta(); }
            else if (a === "siirra") { await talteen(); close(); tila = { vaihe: "siirto", id: x.id }; paint(); nayta(); }
            else if (a === "poista") {
              close();
              if (!(await confirmSheet({ title: "Poistetaanko " + tunnus(x) + "?", text: "Muiden merkintöjen numerot eivät muutu.", ok: "Poista", danger: true }))) return;
              S.kohde.lampokuvat = list().filter((y) => y.id !== x.id);
              if (tila.id === x.id) tila = { vaihe: "kohta", id: null };
              await save(); paint();
            }
          });
        }, { onClose: () => {   // suljettu taustasta tai takaisin-eleellä: kirjoitettu teksti talteen
          if (!lomake || !lk(x.id)) return;
          const kam = lomake.querySelector("[data-kamera]").value.trim(), hu = lomake.querySelector("[data-huomio]").value.trim();
          if (kam !== (x.kamera || "") || hu !== (x.huomio || "")) { x.kamera = kam; x.huomio = hu; save(x).then(paint); }
        } });
    }

    /* Merkki: yksi kuva -> sen tiedot; useampi kuva samasta kohdasta -> valinta */
    function avaa(x) {
      const g = ryhmaJossa(x);
      if (!g || g.lkt.length < 2) { lkSheet(x); return; }
      sheet("<h3>" + esc(tunnusRyhma(g.lkt)) + "</h3>" + '<p class="hint" style="margin-top:-4px">Samasta kohdasta' + (Model.tila(x.tilaId) ? " · " + esc(Model.tilaNimi(Model.tila(x.tilaId))) : "") + "</p>" +
        '<div style="display:flex;flex-direction:column;gap:8px">' + g.lkt.map((y) => '<button class="btn" data-ry="' + y.id + '" style="justify-content:flex-start">' +
          '<span class="pin lk lk-rivi">' + tunnus(y) + "</span>" + esc([suuntaTeksti(y), y.kamera ? "kamera " + y.kamera : ""].filter(Boolean).join(" · ")) + "</button>").join("") +
        '<button class="btn btn-primary" data-ry="uusi">' + icon("plus") + "Uusi lämpökuva samasta kohdasta</button></div>",
        (el, close) => el.addEventListener("click", async (e) => {
          const b = e.target.closest("[data-ry]");
          if (!b) return;
          close();
          if (b.dataset.ry === "uusi") { await uusi({ x: g.piste.x, y: g.piste.y }, x.tilaId); nayta(); }
          else if (lk(b.dataset.ry)) lkSheet(lk(b.dataset.ry));
        }));
    }

    root.onclick = async (e) => {
      const kb = e.target.closest("[data-lkker]");
      if (kb) { kerrosId = kb.dataset.lkker; tila = { vaihe: "kohta", id: null }; App.render(); return; }
      const ob = e.target.closest("[data-lka]");
      if (ob) {
        const x = tila.id && lk(tila.id);
        if (ob.dataset.lka === "ohita" || ob.dataset.lka === "peru") tila = { vaihe: "kohta", id: null };
        else if (ob.dataset.lka === "kumoa" && x) {
          S.kohde.lampokuvat = list().filter((y) => y.id !== x.id); tila = { vaihe: "kohta", id: null };
          const g = ryhmat(x.kerrosId).find((r) => Math.hypot(r.piste.x - x.piste.x, r.piste.y - x.piste.y) <= LAHELLA);
          viimeisin = g ? g.lkt[g.lkt.length - 1].id : null;
          await save(); toast(tunnus(x) + " poistettu");
        }
        else if (ob.dataset.lka === "sama") { const ed = viimeisin && lk(viimeisin); if (ed) { await uusi({ x: ed.piste.x, y: ed.piste.y }, ed.tilaId); return; } }
        paint(); return;
      }
      const vb = e.target.closest("[data-vaihe]");
      if (vb) { k.lampoOlot = Object.assign({}, k.lampoOlot || {}, { vaihe: vb.dataset.vaihe }); await save(); root.querySelectorAll("[data-vaihe]").forEach((c) => c.setAttribute("aria-pressed", c.dataset.vaihe === vb.dataset.vaihe)); paint(); return; }
      const rivi = e.target.closest("[data-lkrivi]");
      if (rivi) {
        const x = lk(rivi.dataset.lkrivi);
        if (x && x.kerrosId !== kerrosId) location.hash = "#/k/" + k.id + "/lampo?kerros=" + x.kerrosId + "&lk=" + x.id;   // toinen kerros: näkymä avaa merkinnän
        else if (x) lkSheet(x);
        return;
      }
      if (!wrap || !e.target.closest("[data-lkplan]") || e.target.closest(".zctl, .lk-yla")) return;
      const pt = relPos(e), pin = e.target.closest("[data-lk]"), x = tila.id && lk(tila.id);
      if (tila.vaihe === "suunta" && x) {
        if (pin && (pin.dataset.lkryhma || pin.dataset.lk).split(",").includes(x.id)) { tila = { vaihe: "kohta", id: null }; paint(); return; }   // sama merkki: ohita suunta
        await asetaSuunta(x, pt); return;
      }
      if (tila.vaihe === "siirto" && x) {
        const t = window.Plan ? Plan.tilaKohdassa(ker.id, pt, img) : null;
        x.piste = { x: pt.x, y: pt.y }; x.tilaId = t ? t.id : null;
        tila = { vaihe: "suunta", id: x.id }; await save(x); paint(); return;
      }
      if (pin) { const y = lk(pin.dataset.lk); if (y) avaa(y); return; }
      await uusi(pt);
    };
    root.querySelectorAll("[data-olo]").forEach((inp) => inp.addEventListener("change", async () => {
      const v = inp.value.trim().replace(",", ".");
      if (v && !/^[-+]?\d+(\.\d+)?$/.test(v)) { toast("Anna luku, esim. 21,5"); return; }
      k.lampoOlot = Object.assign({}, k.lampoOlot || {});
      if (v) k.lampoOlot[inp.dataset.olo] = Number(v); else delete k.lampoOlot[inp.dataset.olo];
      await save(); paint();
    }));
    paint();

    // Toisesta näkymästä: kohta (px, py) tai merkintä (lk)
    if (wrap && q.px != null && q.py != null && !isNaN(+q.px)) {
      try { history.replaceState(null, "", "#/k/" + k.id + "/lampo?kerros=" + ker.id); } catch (err) { /* ei historiaa */ }
      const go = () => uusi({ x: +q.px, y: +q.py });
      if (img.complete && img.naturalWidth) go(); else img.addEventListener("load", go, { once: true });
    } else if (q.lk && lk(q.lk)) {
      try { history.replaceState(null, "", "#/k/" + k.id + "/lampo?kerros=" + ker.id); } catch (err) { /* ei historiaa */ }
      avaa(lk(q.lk));
    }
    S.cleanup = () => { root.onclick = null; };
  }

  window.Lampokuvat = { view, pinsHtml, ryhmat, tunnusRyhma, kohdeRivi, puutteet, taytaHavainto, vienti, olot, olotPuuttuu, tunnus, sorted, list, nuoliPisteet, ilmansuunta, suuntaTeksti, seuraavaNro, VAIHEET };
})();
