/* =========================================================================
   seuranta.js – olosuhdeseuranta (#/k/<kohde>/seuranta)

   Olosuhdeseuranta on kohteen yhteinen mittaus: mittalaitteet jätetään
   tiloihin noin kahdeksi viikoksi. Jokaisesta laitteesta kirjataan vain
     - tunnus MIR1–MIR99 (laitteen oma numero, syötetään käsin)
     - tila ja merkintä pohjakuvaan
     - kuva sijoittelusta (poishakua varten, ei raporttiin)
   Mittausdata tulee raportille mittalaitteiden pilvipalvelusta.

   Laite: { id, nro, suure: "olosuhteet"|"paine", verrattuna: "ulko"|tilaId|null,
            sijainti: { kerrosId, tilaId, piste }, kuvat: [], created, updated }
   Paine-erossa (K3.4) mitattava tila on mittarin oma tila (sijainti.tilaId) ja
   verrattuna joko ulkoilma tai viereinen tila. Näkymä kertoo suunnan selkokielisenä lauseena.
   Tallennetaan kohteeseen (kohde.seuranta), joten varmuuskopio ja palautus
   toimivat kuten muillakin kohteen tiedoilla.
   ========================================================================= */
(function () {
  "use strict";
  const { icon, esc, toast, confirmSheet } = UI;
  const { S, Model } = App;
  const PREFIX_OLETUS = "MIR";
  const pf = () => (window.Asetukset && String(Asetukset.get("seuranta.etuliite") || "").trim()) || PREFIX_OLETUS;   // K5.1
  const MAXNRO = 99;

  const list = () => (S.kohde.seuranta = S.kohde.seuranta || []);
  const laite = (id) => list().find((x) => x.id === id) || null;
  const tunnus = (x) => (x && x.nro ? pf() + x.nro : "");
  const sorted = () => list().slice().sort((a, b) => (a.nro || 999) - (b.nro || 999) || a.created - b.created);
  const tyhja = (x) => !x.nro && !x.kuvat.length && !x.sijainti.tilaId && !x.sijainti.piste;

  /* Paine-eron mittaussuunta (K3.4) */
  const onPaine = (x) => x && x.suure === "paine";
  const verrNimi = (x) => !x || !x.verrattuna ? "" : x.verrattuna === "ulko" ? "ulkoilma" : Model.tilaNimi(Model.tila(x.verrattuna)) || "";
  function suuntaLause(x) {
    if (!onPaine(x)) return "";
    const t = Model.tila(x.sijainti.tilaId), a = t ? Model.tilaNimi(t) : "mittarin tila";
    if (!x.verrattuna) return "Valitse, mihin mittarin tilan painetta verrataan.";
    const b = x.verrattuna === "ulko" ? "ulkoilmaan" : "tilaan " + verrNimi(x);
    return "Mittari kertoo, onko tila " + a + " yli- vai alipaineinen verrattuna " + b + ". Miinusmerkkinen lukema = tila " + a + " on alipaineinen.";
  }
  /* Raporttiin valmis rivi: "MIR10: paine-ero, tila 10 Jauhatus verrattuna tilaan 9 Halli" */
  function suuntaRivi(x) {
    if (!onPaine(x)) return "";
    const t = Model.tila(x.sijainti.tilaId);
    return (tunnus(x) || "Mittari") + ": paine-ero, tila " + (t ? Model.tilaNimi(t) : "–") + " verrattuna " + (x.verrattuna === "ulko" ? "ulkoilmaan" : x.verrattuna ? "tilaan " + verrNimi(x) : "– (puuttuu)");
  }

  /* Mitä laitteesta puuttuu (näkyy listassa ja lähtötarkistuksessa) */
  function puutteet(x) {
    const out = [];
    if (onPaine(x) && !x.verrattuna) out.push("mihin painetta verrataan");
    if (!x.nro) out.push("tunnus");
    if (!x.sijainti.tilaId) out.push("tila");
    if (!x.sijainti.piste) out.push("merkintä pohjakuvaan");
    if (!x.kuvat.length) out.push("kuva");
    return out;
  }

  /* Pohjakuvan merkit (plan.js:n pinsHtml lisää nämä) */
  function pinsHtml(kerrosId, opts) {
    opts = opts || {};
    if (!S.kohde) return "";
    return list().filter((x) => x.sijainti.piste && x.sijainti.kerrosId === kerrosId && x.id !== opts.except && x.nro).map((x) => {
      const p = x.sijainti.piste;
      let nuoli = "";
      if (onPaine(x) && x.verrattuna && x.verrattuna !== "ulko") {
        const vt = Model.tila(x.verrattuna);
        if (vt && vt.pos && vt.kerrosId === kerrosId) {
          const ang = Math.atan2(vt.pos.y - p.y, vt.pos.x - p.x) * 180 / Math.PI;
          nuoli = '<span class="mir-nuoli" style="left:' + (p.x * 100) + "%;top:" + (p.y * 100) + "%;transform:translate(-50%,-50%) rotate(" + ang.toFixed(0) + 'deg) translateX(30px)" aria-hidden="true">➜</span>';
        }
      }
      return nuoli + '<button class="pin mir' + (opts.sel === x.id ? " sel" : "") + '" data-mir="' + x.id + '" style="left:' + (p.x * 100) + "%;top:" + (p.y * 100) + "%" +
        (opts.dim ? ";opacity:.5" : "") + '" aria-label="Mittalaite ' + tunnus(x) + (onPaine(x) ? ", paine-ero verrattuna: " + verrNimi(x) : "") + '">' + tunnus(x) + (onPaine(x) && x.verrattuna === "ulko" ? " ↗ulko" : "") + "</button>";
    }).join("");
  }

  /* Kortti kohteen etusivulle */
  /* K3.7: kohdesivulla yksi rivi, kun laitteita on asennettu */
  function kohdeRivi() {
    const k = S.kohde, all = sorted().filter((x) => !tyhja(x));
    if (!all.length) return "";
    const kaynnissa = all.filter((x) => !x.loppu), vajaat = all.filter((x) => puutteet(x).length).length;
    const kuvaus = (x) => tunnus(x) + (x.sijainti.tilaId && Model.tila(x.sijainti.tilaId) ? " " + (Model.tila(x.sijainti.tilaId).tunnus || Model.tilaNimi(Model.tila(x.sijainti.tilaId))) : "") +
      (onPaine(x) && x.verrattuna ? " → " + (x.verrattuna === "ulko" ? "ulko" : ((Model.tila(x.verrattuna) || {}).tunnus || "")) : "");
    const sub = (kaynnissa.length ? kaynnissa.length + (kaynnissa.length === 1 ? " laite käynnissä: " : " laitetta käynnissä: ") + kaynnissa.slice(0, 3).map(kuvaus).join(", ") + (kaynnissa.length > 3 ? " …" : "") : "Kaikki laitteet noudettu") +
      (vajaat ? " · tietoja puuttuu " + vajaat : "");
    return '<a class="row u-seurrivi" href="#/k/' + k.id + '/seuranta" style="text-decoration:none;color:inherit">' + '<span class="u-seur-ik" aria-hidden="true"></span>' +
      '<div class="grow"><div class="t">Olosuhdeseuranta</div><div class="s">' + esc(sub) + "</div></div>" + icon("back", "flip") + "</a>";
  }
  function kohdeCard() {
    const k = S.kohde, all = list().filter((x) => !tyhja(x));
    const vajaat = all.filter((x) => puutteet(x).length).length;
    const inPlan = k.suunnitelma.some((p) => M.menetelma(p.menetelma).seuranta);
    if (!all.length && !inPlan) {
      return '<a class="row seur-link" href="#/k/' + k.id + '/seuranta" style="text-decoration:none;color:inherit;margin:-4px 0 12px;border-radius:12px">' +
        icon("pin") + '<div class="grow"><div class="t">Olosuhdeseuranta</div><div class="s">Mittalaitteiden sijainnit ja tunnukset</div></div>' + icon("back", "flip") + "</a>";
    }
    const kaynnissa = all.filter((x) => !x.loppu).length;
    return '<section class="card"><div class="card-h"><h2>Olosuhdeseuranta</h2><a class="link" href="#/k/' + k.id + '/seuranta">' +
      (all.length ? (kaynnissa ? "Seurannassa " + kaynnissa + (kaynnissa === 1 ? " laite" : " laitetta") : "Kaikki noudettu") : "Avaa") + "</a></div>" +
      '<div class="card-b">' +
      (all.length ? '<div class="chips" style="margin-bottom:10px">' + sorted().filter((x) => !tyhja(x)).map((x) =>
        '<a class="chip" href="#/k/' + k.id + "/seuranta/" + x.id + '" style="text-decoration:none">' + esc(tunnus(x) || "Ei tunnusta") + (x.loppu ? " · noudettu" : "") +
        (x.sijainti.tilaId ? ' <span class="mp-tag">' + esc(Model.tilaNimi(Model.tila(x.sijainti.tilaId))) + "</span>" : "") +
        (puutteet(x).length ? ' <span class="warn-dot" title="Tietoja puuttuu">!</span>' : "") + "</a>").join("") + "</div>" : "") +
      (vajaat ? '<p class="hint" style="margin:0 0 10px">' + vajaat + " mittalaitteelta puuttuu tietoja.</p>" : "") +
      '<a class="btn btn-sm" href="#/k/' + k.id + '/seuranta/uusi">' + icon("plus") + "Lisää mittalaite</a></div></section>";
  }

  /* ---------- Näkymä: lista ja pohjakuvat ---------- */
  async function viewList() {
    const k = S.kohde;
    S.kohde.seuranta = list().filter((x) => !tyhja(x));
    const all = sorted();
    await Model.ensureUrls(all.map((x) => x.kuvat[0]).concat(k.kerrokset.map((e) => e.planId)));
    const floors = k.kerrokset.filter((e) => e.planId && all.some((x) => x.sijainti.kerrosId === e.id && x.sijainti.piste));

    const row = (x) => {
      const t = Model.tila(x.sijainti.tilaId), e = Model.kerros(x.sijainti.kerrosId), miss = puutteet(x), u = Model.url(x.kuvat[0]);
      return '<a class="row" href="#/k/' + k.id + "/seuranta/" + x.id + '" style="text-decoration:none;color:inherit">' +
        '<span class="seur-thumb">' + (u ? '<img src="' + u + '" alt="">' : icon("cam")) + "</span>" +
        '<div class="grow"><div class="t">' + esc(tunnus(x) || "Tunnus puuttuu") + "</div>" +
        '<div class="s">' + esc([e && k.kerrokset.length > 1 ? e.nimi : "", t ? Model.tilaNimi(t) : "Tila puuttuu", onPaine(x) ? "paine-ero" + (x.verrattuna ? " verrattuna: " + verrNimi(x) : "") : ""].filter(Boolean).join(" · ")) + "</div>" +
        (miss.length ? '<div class="s" style="color:var(--note-line)">Puuttuu: ' + esc(miss.join(", ")) + "</div>" : "") + "</div>" +
        icon("back", "flip") + "</a>";
    };

    const root = document.getElementById("app");
    root.innerHTML = App.topbar({ title: "Olosuhdeseuranta", sub: all.length + " mittalaitetta · " + k.nimi, back: "#/k/" + k.id }) +
      '<main class="view">' +
      floors.map((e) => '<section class="card"><div class="card-h"><h2>' + esc(e.nimi) + '</h2><span class="meta">' +
        all.filter((x) => x.sijainti.kerrosId === e.id).length + "</span></div>" +
        '<div class="card-b"><div class="plan-wrap" data-plan="' + e.id + '"><img src="' + Model.url(e.planId) + '" alt="Pohjapiirros: ' + esc(e.nimi) + '" draggable="false">' +
        pinsHtml(e.id) + "</div></div></section>").join("") +
      '<section class="card"><div class="card-h"><h2>Mittalaitteet</h2><span class="meta">' + all.length + "</span></div>" +
      (all.map(row).join("") || '<div class="empty">Ei vielä mittalaitteita. Lisää laite: tunnus, kuva sijoittelusta ja kohta pohjakuvassa.</div>') +
      "</section>" +
      '<p class="hint" style="margin:0 2px 90px">Kirjaa laitteen tunnus (' + pf() + "1–" + pf() + MAXNRO + "), tila, merkintä pohjakuvaan ja kuva sijoittelusta. Kuvat ovat poishakua varten, eivätkä ne mene raportille. Mittausdata tulee mittalaitteiden pilvipalvelusta.</p>" +
      "</main>" +
      '<a class="fab" href="#/k/' + k.id + '/seuranta/uusi">' + icon("plus") + "Lisää mittalaite</a>" + App.bottomnav("kohde");

    floors.forEach((e) => Zoom.attach(root.querySelector('[data-plan="' + e.id + '"]'), "seur:" + e.id, { fullscreen: true, kerros: e.id }));
    root.onclick = (ev) => {
      const pin = ev.target.closest("[data-mir]");
      if (pin) location.hash = "#/k/" + k.id + "/seuranta/" + pin.dataset.mir;
    };
    S.cleanup = () => { root.onclick = null; };
  }

  /* ---------- Näkymä: yksi mittalaite ----------
     Tallentuu heti (kuten havainnot). Täysin tyhjä uusi laite poistetaan, kun näkymästä poistutaan. */
  async function viewLaite(id) {
    const k = S.kohde;
    let x = id === "uusi" ? null : laite(id);
    if (!x) {
      if (id !== "uusi") { location.hash = "#/k/" + k.id + "/seuranta"; return; }
      const prev = sorted().filter((y) => y.sijainti.kerrosId).sort((a, b) => b.updated - a.updated)[0];
      x = { id: DB.uid("mir_"), nro: null, sijainti: { kerrosId: prev ? prev.sijainti.kerrosId : (k.kerrokset[0] ? k.kerrokset[0].id : null), tilaId: null, piste: null }, kuvat: [], created: Date.now(), updated: Date.now() };
      list().push(x);
      history.replaceState(null, "", "#/k/" + k.id + "/seuranta/" + x.id);
    }
    const save = async () => { x.updated = Date.now(); await Model.saveKohde(); };
    const root = document.getElementById("app");

    async function paint(focusNro) {
      const e = Model.kerros(x.sijainti.kerrosId), t = Model.tila(x.sijainti.tilaId);
      await Model.ensureUrls(x.kuvat.concat(e && e.planId ? [e.planId] : []));
      const miss = puutteet(x);
      root.innerHTML = App.topbar({ title: tunnus(x) || "Uusi mittalaite", sub: "Olosuhdeseuranta", back: "#/k/" + k.id + "/seuranta" }) +
        '<main class="view no-nav">' +
        '<section class="card"><div class="card-b" style="padding-top:14px">' +
          '<label class="field" style="margin:0"><span>Mittalaitteen tunnus</span>' +
          '<div class="mir-in"><b>' + pf() + '</b><input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" data-nro value="' + (x.nro || "") + '" placeholder="1–' + MAXNRO + '" aria-label="Tunnuksen numero" autocomplete="off"></div></label>' +
          '<div class="hint" data-nromsg style="margin:6px 0 0"></div>' +
        "</div></section>" +
        '<section class="card"><div class="card-h"><h2>Kuva sijoittelusta</h2><span class="meta">' + x.kuvat.length + "</span></div><div class=\"card-b\">" +
          (x.kuvat.length ? '<div class="seur-kuvat">' + x.kuvat.map((f) => '<span class="seur-kuva"><img src="' + Model.url(f) + '" alt="" data-view="' + f + '"><button class="icon-btn" data-delimg="' + f + '" aria-label="Poista kuva">' + icon("trash") + "</button></span>").join("") + "</div>" : "") +
          '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn' + (x.kuvat.length ? "" : " btn-primary") + '" data-a="kuva">' + icon("cam") + (x.kuvat.length ? "Lisää kuva" : "Ota kuva") + "</button>" +
          '<button class="btn btn-sm" data-a="galleria">' + icon("image") + "Galleriasta</button></div>" +
          '<p class="hint" style="margin:8px 0 0">Kuva auttaa poishakijaa löytämään laitteen. Kuvat eivät mene raportille.</p>' +
        "</div></section>" +
        '<section class="card"><div class="card-h"><h2>Sijainti</h2></div><div class="card-b">' +
          '<button class="seur-loc' + (t ? "" : " missing") + '" data-a="sijainti">' + icon("pin") + '<span class="grow" style="text-align:left"><b>' + esc(t ? Model.tilaNimi(t) : "Valitse tila ja kohta") + "</b>" +
            (e ? '<span class="sub">' + esc(e.nimi + (x.sijainti.piste ? " · merkitty pohjakuvaan" : " · kohta merkitsemättä")) + "</span>" : "") + "</span></button>" +
          (e && e.planId && x.sijainti.piste ? '<div class="plan-wrap seur-mini" data-mini><img src="' + Model.url(e.planId) + '" alt="" draggable="false">' +
            pinsHtml(e.id, { except: x.id, dim: true }) + '<span class="pin mir sel" style="left:' + (x.sijainti.piste.x * 100) + "%;top:" + (x.sijainti.piste.y * 100) + '%">' + esc(tunnus(x) || pf()) + "</span></div>" : "") +
        "</div></section>" +
        '<section class="card"><div class="card-h"><h2>Mitä mittari mittaa?</h2></div><div class="card-b">' +
          '<div class="chips"><button class="chip" data-a="suure" data-v="olosuhteet" aria-pressed="' + !onPaine(x) + '">Olosuhteet (T, RH, CO2)</button>' +
          '<button class="chip" data-a="suure" data-v="paine" aria-pressed="' + onPaine(x) + '">Paine-ero</button></div>' +
          (onPaine(x) ? '<p style="margin:12px 0 4px"><span class="label">Tila, jonka painetta mitataan</span><br><b>' + esc(t ? Model.tilaNimi(t) : "Valitse ensin sijainti") + "</b> <span class=\"u\">(mittari on tässä tilassa)</span></p>" +
            '<span class="label">Verrattuna</span><div class="chips" style="margin-top:4px"><button class="chip" data-a="verr" data-v="ulko" aria-pressed="' + (x.verrattuna === "ulko") + '">Ulkoilma</button>' +
            (x.verrattuna && x.verrattuna !== "ulko" ? '<button class="chip" aria-pressed="true" data-a="verrtila">' + esc(verrNimi(x)) + "</button>" : "") +
            '<button class="chip" data-a="verrtila">' + icon("pin") + (x.verrattuna && x.verrattuna !== "ulko" ? "Vaihda tila" : "Viereinen tila pohjakuvalta") + "</button></div>" +
            '<p class="hint" style="margin:10px 0 0">' + esc(suuntaLause(x)) + "</p>" : "") +
        "</div></section>" +
        '<section class="card"><div class="card-h"><h2>Seurantajakso</h2></div><div class="card-b">' +
          '<p style="margin:0 0 10px">' + esc(x.loppu ? UI.pvm(x.alku || x.created) + "–" + UI.pvm(x.loppu) + " · laite noudettu" : "Alkaen " + UI.pvm(x.alku || x.created) + " · käynnissä") + "</p>" +
          (x.loppu ? '<button class="btn btn-sm" data-a="jatkuu">Peru: seuranta jatkuu</button>' : '<button class="btn btn-primary" data-a="paattyi">' + icon("check") + "Seuranta päättyi – laite noudettu</button>") +
        "</div></section>" +
        (miss.length ? '<div class="alert info">' + icon("alert") + "<div>Puuttuu: " + esc(miss.join(", ")) + ".</div></div>" : "") +
        '<div class="row-btns" style="margin-top:4px"><a class="btn" href="#/k/' + k.id + '/seuranta">Valmis</a>' +
          '<button class="btn btn-primary" data-a="seuraava">' + icon("plus") + "Seuraava laite</button></div>" +
        '<div style="height:12px"></div><button class="btn btn-danger btn-block" data-a="poista">' + icon("trash") + "Poista mittalaite</button>" +
        "</main>";
      const mini = root.querySelector("[data-mini]");
      if (mini) { const z = Zoom.attach(mini, "seurmini:" + x.id, { kerros: x.sijainti.kerrosId }); if (z) z.focus(x.sijainti.piste.x, x.sijainti.piste.y, 2.5); }
      const ni = root.querySelector("[data-nro]");
      checkNro(ni.value);
      if (focusNro) setTimeout(() => ni.focus(), 50);
    }

    // Tunnus: numero 1–99, ei samaa kahdesti samassa kohteessa
    function checkNro(v) {
      const msg = root.querySelector("[data-nromsg]");
      const n = parseInt(v, 10);
      if (!v) { msg.textContent = "Laitteen oma numero, esim. 12 → " + pf() + "12."; msg.style.color = ""; return null; }
      if (!/^\d{1,2}$/.test(v) || n < 1 || n > MAXNRO) { msg.textContent = "Numero väliltä 1–" + MAXNRO + "."; msg.style.color = "var(--note-line)"; return false; }
      const dup = list().find((y) => y.nro === n && y.id !== x.id);
      if (dup) {
        const dt = Model.tila(dup.sijainti.tilaId);
        msg.textContent = pf() + n + " on jo kirjattu" + (dt ? " (" + Model.tilaNimi(dt) + ")" : "") + ". Tarkista numero.";
        msg.style.color = "var(--note-line)"; return false;
      }
      msg.textContent = ""; msg.style.color = ""; return n;
    }

    async function addPhotos(files) {
      for (const f of files) {
        const blob = await Camera.shrink(f);
        x.kuvat.push(await DB.putFile(k.id, blob, { seuranta: x.id }));
      }
      await save(); paint();
    }

    root.oninput = async (ev) => {
      const ni = ev.target.closest("[data-nro]");
      if (!ni) return;
      ni.value = ni.value.replace(/\D/g, "").slice(0, 2);
      const n = checkNro(ni.value);
      x.nro = n || null;
      root.querySelector(".tb-title h1").textContent = tunnus(x) || "Uusi mittalaite";
      await save();
    };
    root.onclick = async (ev) => {
      const del = ev.target.closest("[data-delimg]");
      if (del) {
        if (!(await confirmSheet({ title: "Poistetaanko kuva?", ok: "Poista", danger: true }))) return;
        await DB.del("tiedostot", del.dataset.delimg);
        x.kuvat = x.kuvat.filter((f) => f !== del.dataset.delimg); await save(); paint(); return;
      }
      const img = ev.target.closest("[data-view]");
      if (img) { UI.sheet('<img src="' + img.src + '" alt="" style="width:100%;border-radius:10px"><div class="row-btns"><button class="btn" data-close>Sulje</button></div>'); return; }
      const b = ev.target.closest("[data-a]");
      if (!b) return;
      const a = b.dataset.a;
      if (a === "kuva") addPhotos(await UI.pickFile("image/*", false, "environment"));
      else if (a === "galleria") addPhotos(await UI.pickFile("image/*", true));
      else if (a === "sijainti") {
        Plan.locationSheet(x.sijainti, async (s) => {
          x.sijainti = { kerrosId: s.kerrosId || null, tilaId: s.tilaId || null, piste: s.piste || null };
          await save(); paint();
        }, { noPart: true, title: "Mittalaitteen sijainti", mirExcept: x.id, hint: "Napauta laitteen kohtaa pohjakuvassa" });
      } else if (a === "suure") { x.suure = b.dataset.v === "paine" ? "paine" : "olosuhteet"; if (x.suure !== "paine") delete x.verrattuna; await save(); paint();
      } else if (a === "verr") { x.verrattuna = "ulko"; await save(); paint();
      } else if (a === "verrtila") {
        Plan.locationSheet({ kerrosId: x.sijainti.kerrosId, tilaId: null, piste: null }, async (s2) => {
          if (s2.tilaId && s2.tilaId === x.sijainti.tilaId) { toast("Valitse viereinen tila, ei mittarin omaa tilaa.", 2600); return; }
          if (s2.tilaId) { x.verrattuna = s2.tilaId; await save(); paint(); }
        }, { noPart: true, title: "Mihin tilaan verrataan?", mirExcept: x.id, hint: "Napauta viereistä tilaa pohjakuvassa" });
      } else if (a === "paattyi") { x.loppu = Date.now(); await save(); toast((tunnus(x) || "Laite") + ": seuranta päättyi"); paint();
      } else if (a === "jatkuu") { delete x.loppu; await save(); paint();
      } else if (a === "seuraava") {
        if (x.nro == null && root.querySelector("[data-nro]").value) { toast("Tarkista tunnus ennen seuraavaa laitetta.", 2600); return; }
        location.hash = "#/k/" + k.id + "/seuranta/uusi";
      } else if (a === "poista") {
        if (!tyhja(x) && !(await confirmSheet({ title: "Poistetaanko " + (tunnus(x) || "mittalaite") + "?", text: "Laitteen kuvat ja sijainti poistetaan.", ok: "Poista", danger: true }))) return;
        for (const f of x.kuvat) await DB.del("tiedostot", f);
        S.kohde.seuranta = list().filter((y) => y.id !== x.id);
        await Model.saveKohde();
        location.hash = "#/k/" + k.id + "/seuranta";
      }
    };
    S.cleanup = () => {
      root.oninput = root.onclick = null;
      if (tyhja(x)) { S.kohde.seuranta = list().filter((y) => y.id !== x.id); Model.saveKohde(); }
    };
    await paint(!x.nro);
  }

  async function view(id) {
    if (id) await viewLaite(id); else await viewList();
  }

  /* K3.3: olosuhdeseuranta tavallisena kirjauksena. Sanelu "olosuhdeseuranta, loggeri 3, korkeus 1,1 metriä"
     tekee kirjauksesta mittalaitteen: tunnus sanelusta, tila ja kohta kirjauksesta, kuvat sijoittelusta. */
  const SANAT = /olosuhdeseuran|olosuhdemittari|dataloggeri|loggeri|paine-?erologgeri|\bmir ?\d/i;
  /* "paine-ero, loggeri 30, märkälaboratorio ulkoilmaan nähden" / "jauhatus halliin nähden" */
  function suuntaSanelusta(teksti, omaTila, pakota) {
    const t = String(teksti || "").toLowerCase();
    const out = { paine: !!pakota || /paine-?\s?ero|paineero|painesuhde/.test(t) };
    if (!out.paine) return out;
    const norm = (v) => String(v || "").toLowerCase().replace(/[^a-zåäö0-9]/g, "");
    /* seg = sanat, joissa verrattava tila on; nimiSana = taivutettu tilan nimi ("eteiseen", "huoltokäytävään") */
    const etsi = (seg, nimiSana) => {
      if (/ulko/.test(nimiSana || "")) return "ulko";
      const sanat = seg.split(/\s+/).map(norm).filter(Boolean), vika = norm(nimiSana);
      let paras = null, pisteet = 0;
      (S.kohde.tilat || []).forEach((tt) => {
        if (tt.id === omaTila) return;
        const tu = norm(tt.tunnus), ni = norm(tt.nimi);
        let p = 0;
        if (tu && sanat.includes(tu)) p = 3;
        let yht = 0; while (yht < ni.length && yht < vika.length && ni[yht] === vika[yht]) yht++;   // taivutus: eteinen → eteiseen
        if (ni.length >= 3 && yht >= Math.min(ni.length, Math.max(4, ni.length - 3))) p = Math.max(p, 2);
        if (p > pisteet) { pisteet = p; paras = tt.id; }
      });
      return paras;
    };
    // K3.19: "paine-ero ulkovaipan yli", "ulkoilmaan", "ulos"
    if (/(ulko)?vaipan yli|ulkoilmaa(n)?(?![a-zåäö])|(^|\s)ulos(?![a-zåäö])|sisältä ulos/.test(t)) { out.verrattuna = "ulko"; return out; }
    // "eteiseen nähden", "tilaan 112 verrattuna"
    const m = t.match(/([^,.;]{0,60}?)\s+(?:nähden|verrattuna)(?![a-zåäö])/);
    if (m) { const sanat = m[1].trim().split(/\s+/); const v = etsi(m[1], sanat[sanat.length - 1]); if (v) { out.verrattuna = v; return out; } }
    // K3.18: "verrattuna huoltokäytävään 112", "suhteessa ulkoilmaan"
    const m2 = t.match(/(?:verrattuna|suhteessa)\s+([^,.;]{0,40})/);
    if (m2) { const sanat = m2[1].trim().split(/\s+/); const v = etsi(sanat.slice(0, 3).join(" "), sanat[0]); if (v) out.verrattuna = v; }
    return out;
  }
  const onSeuranta = (teksti) => SANAT.test(String(teksti || ""));
  async function kirjauksesta(h) {
    const m = String(h.sanelu || "").match(/(?:mir|loggeri|laite|mittari)\s*(?:nro\.?\s*)?(\d{1,2})/i);
    let nro = m ? +m[1] : null;
    if (nro && list().some((y) => y.nro === nro)) nro = null;      // sama tunnus jo käytössä: tutkija korjaa
    const x = { id: DB.uid("mir_"), nro, sijainti: JSON.parse(JSON.stringify(h.sijainti || {})), kuvat: (h.kuvat || []).slice(), muistiinpano: h.sanelu || "",
      alku: Date.now(), created: Date.now(), updated: Date.now(), havainnosta: h.id };
    const sp = suuntaSanelusta(h.sanelu, x.sijainti.tilaId);
    if (sp.paine) { x.suure = "paine"; if (sp.verrattuna) x.verrattuna = sp.verrattuna; }
    list().push(x);
    await Model.saveKohde();
    // Kirjaus siirtyy laitteeksi: havainto poistetaan, kuvat jäävät laitteelle
    await DB.del("havainnot", h.id);
    S.havainnot = S.havainnot.filter((y) => y.id !== h.id);
    if (S.kohde.pilvi && window.Sync) Sync.soon();
    return x;
  }
  window.Seuranta = { view, pinsHtml, kohdeCard, kohdeRivi, puutteet, tunnus, list, sorted, get PREFIX() { return pf(); }, onSeuranta, kirjauksesta, suuntaLause, suuntaRivi, suuntaSanelusta, onPaine, verrNimi };
})();
