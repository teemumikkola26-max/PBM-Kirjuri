/* =========================================================================
   plan.js – Pohjapiirros, kerrokset, tilat ja sijainnin valinta
   ========================================================================= */
(function () {
  "use strict";
  const { icon, esc, toast, sheet, confirmSheet, promptSheet, nro } = UI;
  const { S, Model } = App;

  const PDFJS = "lib/pdf.min.js";
  const PDFJS_WORKER = "lib/pdf.worker.min.js";
  const KERROSEHDOTUKSET = ["Kellari", "1. krs", "2. krs", "3. krs", "Ullakko", "Ryömintätila"];

  let currentFloor = null;
  let placingRoom = null; // tilan id, jota sijoitetaan pohjaan

  /* ---------- Pohjakuvan lisäys (kuva tai PDF) ---------- */
  async function pdfToBlob(file, sivu) {
    await UI.loadScript(PDFJS);
    const lib = window.pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    const pdf = await lib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
    let pageNo = 1;
    if (sivu && sivu >= 1 && sivu <= pdf.numPages) pageNo = sivu;          // sivu tiedossa (esim. Clauden paketista)
    else if (pdf.numPages > 1) {
      pageNo = await new Promise((resolve) => {
        const n = Math.min(pdf.numPages, 30);
        let btns = "";
        for (let i = 1; i <= n; i++) btns += '<button class="chip" data-p="' + i + '">Sivu ' + i + "</button>";
        sheet("<h3>Mikä sivu on tämän kerroksen pohjakuva?</h3><div class=\"chips\">" + btns + "</div>",
          (el, close) => el.querySelectorAll("[data-p]").forEach((b) => b.addEventListener("click", () => close(+b.dataset.p))),
          { onClose: (v) => resolve(v || 1) });
      });
    }
    const page = await pdf.getPage(pageNo);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(6, 3200 / Math.max(base.width, base.height));   // pienetkin tekstit luettaviksi
    const vp = page.getViewport({ scale });
    const c = document.createElement("canvas");
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    let tokens = [];
    try { if (window.PlanRooms) tokens = await PlanRooms.pdfTokens(page, vp); } catch (e) { console.warn("PDF-teksti", e); }
    const blob = await new Promise((r) => c.toBlob(r, "image/png"));
    return { blob, tokens, sivu: pageNo };
  }

  async function imageSize(blob) {
    const bmp = await createImageBitmap(blob);
    const s = { w: bmp.width, h: bmp.height };
    if (bmp.close) bmp.close();
    return s;
  }

  async function setPlan(kerros) {
    const files = await UI.pickFile("image/*,application/pdf", false);
    if (!files.length) return;
    return asetaPohja(kerros, files[0]);
  }
  /* Pohjakuva tiedostosta (myös lähtötietopaketin tuonnista). Tilojen tunnistus ajetaan perään:
     paketista tulleet tilat saavat sijaintinsa, kun tunnistettu nimi osuu olemassa olevaan tilaan. */
  async function asetaPohja(kerros, f, opt) {
    const o = typeof opt === "object" && opt ? opt : { eiTunnistusta: !!opt };
    const eiTunnistusta = !!o.eiTunnistusta;
    toast("Käsitellään pohjakuvaa…", 4000);
    try {
      let blob, tokens = [], sivu = null;
      const onPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
      if (onPdf) ({ blob, tokens, sivu } = await pdfToBlob(f, o.sivu));
      else blob = await Camera.shrink(f, 4096);   // pohjakuvassa pienet tekstit: tarkkuutta enemmän kuin havaintokuvissa
      const size = await imageSize(blob);
      const old = kerros.planId;
      kerros.planId = await DB.putFile(S.kohde.id, blob, { kind: "pohja", kerrosId: kerros.id });
      kerros.w = size.w; kerros.h = size.h;
      kerros.planTexts = tokens.length ? tokens : null;
      if (old) await DB.del("tiedostot", old);
      // Alkuperäinen PDF talteen: pohjakuvan PDF-vienti merkintöineen käyttää vektorisivua (PohjaPdf)
      const oldPdf = kerros.planPdfId;
      kerros.planPdfId = onPdf ? await DB.putFile(S.kohde.id, new Blob([await f.arrayBuffer()], { type: "application/pdf" }), { kind: "pohjapdf", kerrosId: kerros.id }) : null;
      kerros.planPdfSivu = onPdf ? sivu : null;
      if (oldPdf) await DB.del("tiedostot", oldPdf);
      await Model.saveKohde();
      toast("Pohjakuva lisätty");
      if (!eiTunnistusta) App.render();
      // K4.3: valokuvattu pohja voi olla väärin päin (Sodankylä: ylösalaisin, tilojen nimiä ei saatu luettua)
      let kaannetty = 0;
      if (!onPdf && !eiTunnistusta && !o.eiAsentoa && (!window.Asetukset || Asetukset.get("pohja.asento"))) { await Model.ensureUrls([kerros.planId]); kaannetty = await kysyAsento(kerros); if (kaannetty) App.render(); }
      if (kaannetty) { const ff = await DB.get("tiedostot", kerros.planId); blob = ff.blob; }
      if (!eiTunnistusta) await detectRooms(kerros, blob, false, !kaannetty && f.type && f.type.startsWith("image/") ? f : null);
      return true;
    } catch (e) {
      console.error(e);
      toast("Pohjakuvan lisäys epäonnistui: " + (e.message || e), 5000);
    }
  }

  /* ---------- Tilojen tunnistus pohjakuvasta ---------- */
  const normName = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  let detecting = false;

  async function detectRooms(kerros, blob, manual, original) {
    if (!window.PlanRooms || detecting || !kerros.planId) return;
    detecting = true;
    try {
      if (!blob) { const f = await DB.get("tiedostot", kerros.planId); blob = f && f.blob; }
      if (!blob) return;
      const hasText = kerros.planTexts && kerros.planTexts.length;
      toast(hasText ? "Tunnistetaan tiloja…" : "Luetaan tilojen nimiä kuvasta…", 60000);
      const res = await PlanRooms.detect({
        pdfTokens: kerros.planTexts, image: original || blob,
        progress: (p) => {
          const v = typeof p === "number" ? p : p && typeof p.progress === "number" ? p.progress : null;
          if (v != null) toast("Luetaan tilojen nimiä kuvasta… " + Math.round(v * 100) + " %", 60000);
        }
      });
      if (!res.tilat.length) { toast(manual ? "Pohjakuvasta ei löytynyt tilojen nimiä. Lisää tilat käsin." : "Tilojen nimiä ei tunnistettu – lisää tilat käsin", 4000); return; }
      const te = document.getElementById("toast"); if (te) te.classList.remove("on");
      await reviewRooms(kerros, res);
    } catch (e) {
      console.error(e);
      toast("Tilojen tunnistus epäonnistui: " + (e.message || e), 5000);
    } finally { detecting = false; }
  }

  /* ---------- Tunnistettujen tilojen lisäys ----------
     Varmat tunnistukset lisätään suoraan. Tarkistettavaksi näytetään vain epävarmat, ja
     kustakin näytetään pohjakuvan kohta, josta nimi luettiin: vertailu on silmäyksen asia.
     Suoraan lisätyt tilat ovat "tunnistettuja" siihen asti, kunnes ne vahvistuvat käytössä:
     kun tila valitaan havainnon sijainniksi tai sitä muokataan, tutkija on nähnyt sen nimen. */
  async function loadImg(url) { const im = new Image(); im.src = url; await im.decode(); return im; }
  /* Leike pohjakuvasta: rivin levyinen, väljä ympäristö ja luettu kohta kehystettynä.
     iso = napautettu: laajempi alue ja korkeampi kuva, jotta tilan rajat ja naapurit näkyvät. */
  function cropCanvas(img, r, kierto, iso) {
    const rot = kierto % 180 !== 0;
    const IW = img.naturalWidth, IH = img.naturalHeight;
    const th = Math.max(6, (r.h || 0.01) * (rot ? IW : IH));                // tekstin korkeus kuvapikseleinä
    const tok = r.tok || {};
    const tw = Math.max(th * 2, tok.w ? tok.w * (rot ? IH : IW) : th * 0.62 * Math.max(2, String(r.raaka || r.nimi || "").length));
    const outW = 640, outH = iso ? 480 : 200;
    let cw = Math.max(tw * 2.4, th * 16) * (iso ? 2.6 : 1);                  // näkyvä leveys (tekstin suunnassa)
    cw = Math.min(cw, rot ? IH : IW);
    const ch = cw * outH / outW;
    const sw = rot ? ch : cw, sh = rot ? cw : ch;
    const cx = r.x * IW, cy = r.y * IH;
    const c = document.createElement("canvas"); c.width = outW; c.height = outH;
    c.className = "rv-crop" + (iso ? " iso" : "");
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.save();
    g.translate(c.width / 2, c.height / 2); g.rotate((kierto || 0) * Math.PI / 180); g.scale(outW / cw, outW / cw);
    g.drawImage(img, cx - sw / 2, cy - sh / 2, sw, sh, -sw / 2, -sh / 2, sw, sh);
    g.restore();
    // Luettu kohta: kehys keskellä (piirretään kierron jälkeen, joten se on aina vaakasuunnassa)
    const k = outW / cw, bw = (tw + th * 0.8) * k, bh = th * 1.7 * k;
    g.strokeStyle = "#c8102e"; g.lineWidth = 3;
    g.strokeRect(c.width / 2 - bw / 2, c.height / 2 - bh / 2, bw, bh);
    return c;
  }

  function addRooms(kerros, list, lahde) {
    const existing = S.kohde.tilat.filter((t) => t.kerrosId === kerros.id);
    let nNew = 0, nUpd = 0;
    list.forEach((r) => {
      const nimi = (r.nimi || "").trim(), tunnus = (r.tunnus || "").trim();
      if (!nimi && !tunnus) return;
      const tunnistus = { lahde, raaka: r.raaka || "", avain: r.avain || "", vahvistettu: !!r.tarkistettu, aika: Date.now() };
      const pos = { x: r.x, y: r.y };
      const old = r.olemassa && existing.includes(r.olemassa) ? r.olemassa : null;
      if (old) {
        if (!(old.pos && old.tunnistus && old.tunnistus.lahde === "paketti")) old.pos = pos;   // Clauden merkitsemä sijainti säilyy
        if (!old.tunnus && tunnus) old.tunnus = tunnus; if (nimi && !(old.tunnistus && old.tunnistus.vahvistettu && old.nimi)) old.nimi = nimi;
        if (!old.tunnistus) old.tunnistus = Object.assign(tunnistus, { vahvistettu: true });   // tutkijan itse luoma tila
        nUpd++;
      } else {
        S.kohde.tilat.push({ id: DB.uid("t_"), tunnus, nimi, kerrosId: kerros.id, pos, merkinta: null, tunnistus });
        nNew++;
      }
    });
    return { nNew, nUpd };
  }

  // Sama tunnus kahdesti (esim. MH2 luettu kahdesti): molemmat tarkistukseen
  function merkitseKaksoset(rows) {
    const tun = {};
    rows.forEach((r) => { const t = normName(r.tunnus || ""); if (t) (tun[t] = tun[t] || []).push(r); });
    Object.values(tun).forEach((l) => { if (l.length > 1) l.forEach((r) => { r.varma = false; r.syy = "tunnus " + r.tunnus + " löytyi " + l.length + " kertaa – korjaa tai hylkää ylimääräinen"; }); });
  }

  async function reviewRooms(kerros, res) {
    await Model.ensureUrls([kerros.planId]);
    const existing = S.kohde.tilat.filter((t) => t.kerrosId === kerros.id);
    const match = (c) => existing.find((t) => (c.tunnus && normName(t.tunnus) === normName(c.tunnus)) ||
      (!t.tunnus && !c.tunnus && normName(t.nimi) === normName(c.nimi)) ||
      (!c.tunnus && normName(t.nimi) === normName(c.nimi) && !existing.some((o) => o !== t && normName(o.nimi) === normName(c.nimi))));
    const sorted = res.tilat.slice().sort((a, b) => (a.asunto || "").localeCompare(b.asunto || "", "fi", { numeric: true }) || (a.tunnus || "").localeCompare(b.tunnus || "", "fi", { numeric: true }));
    const rows = sorted.map((c, i) => Object.assign({}, c, { i, olemassa: match(c) }));
    merkitseKaksoset(rows);
    if (Asetukset.get("pohja.tilat") === "kaikki") rows.forEach((r) => { r.varma = false; });
    const auto = rows.filter((r) => r.varma), check = rows.filter((r) => !r.varma);
    const lahde = res.lahde === "pdf" ? "pohjakuva (PDF:n teksti)" : "pohjakuva (tekstintunnistus)";

    // Ei epävarmoja: lisätään suoraan
    if (!check.length) {
      const n = addRooms(kerros, auto, lahde);
      await Model.saveKohde();
      App.render();
      toast(roomsMsg(n) + " pohjakuvasta. Nimet vahvistuvat, kun käytät tiloja kentällä.", 4500);
      return;
    }

    let img = null;
    try { img = await loadImg(Model.url(kerros.planId)); } catch (e) { img = null; }
    const rowHtml = (r, on) =>
      '<div class="rvrow2' + (on === true ? " on" : on === false ? " off" : "") + '" data-ri="' + r.i + '">' +
      '<div class="rv-img" data-crop="' + r.i + '" role="button" aria-label="Suurenna kohta pohjakuvassa"></div>' +
      '<div class="rv-fields"><div class="rv-inp"><input type="text" data-t value="' + esc(r.tunnus) + '" placeholder="Tunnus" aria-label="Tunnus" class="rv-tun">' +
      '<input type="text" data-n value="' + esc(r.nimi) + '" aria-label="Nimi"></div>' +
      '<div class="rv-info">' + esc(r.olemassa ? "päivittää: " + Model.tilaNimi(r.olemassa) : r.syy || (r.paatelty ? "päätelty muista samanlaisista asunnoista" : r.raaka ? "luettu: " + r.raaka : "")) + "</div></div>" +
      '<div class="rv-yn"><button class="rv-y" data-y aria-label="Tila, lisätään">' + icon("ok") + '</button><button class="rv-x" data-x aria-label="Ei tila">' + icon("close") + "</button></div></div>";
    const state = {};                         // i -> true (lisätään) / false (ei)
    auto.forEach((r) => { state[r.i] = true; });
    check.forEach((r) => { state[r.i] = r.paatelty || r.pohjasta ? true : undefined; });

    sheet(
      "<h3>" + rows.length + " tilaa tunnistettu · " + esc(kerros.nimi) + "</h3>" +
      '<p><b>' + auto.length + "</b> lisätään suoraan. Tarkista <b>" + check.length + "</b> epävarmaa: onko kehystetty kohta tilan nimi, ja onko se luettu oikein? Napauta kuvaa nähdäksesi laajemmin.</p>" +
      (res.kierto ? '<p class="hint">Piirustus on kuvassa kiertyneenä (' + res.kierto + "°). Leikkeet näytetään oikein päin.</p>" : "") +
      '<div class="rvlist2" data-check>' + check.map((r) => rowHtml(r, state[r.i])).join("") + "</div>" +
      '<button class="link" data-showall style="margin:10px 0 2px">Näytä myös suoraan lisättävät (' + auto.length + ")</button>" +
      '<div class="rvlist2 hidden" data-auto></div>' +
      '<div class="row-btns" style="margin-top:12px"><button class="btn" data-close>Peruuta</button><button class="btn btn-primary" data-ok></button></div>',
      (el, close) => {
        const okBtn = el.querySelector("[data-ok]");
        const paintCrops = (root) => {
          if (!img) return;
          root.querySelectorAll("[data-crop]:empty").forEach((d) => d.appendChild(cropCanvas(img, rows[+d.dataset.crop], res.kierto || 0, false)));
        };
        const count = () => {
          const n = rows.filter((r) => state[r.i] === true).length, open = check.filter((r) => state[r.i] === undefined).length;
          okBtn.textContent = "Lisää " + n + " tilaa";
          okBtn.title = open ? open + " epävarmaa ratkaisematta: niitä ei lisätä" : "";
        };
        el.addEventListener("click", (e) => {
          const cr = e.target.closest("[data-crop]");
          if (cr && img) {                       // napautus: laajempi näkymä ja takaisin
            const iso = !cr.classList.contains("iso");
            cr.classList.toggle("iso", iso);
            cr.replaceChildren(cropCanvas(img, rows[+cr.dataset.crop], res.kierto || 0, iso));
            return;
          }
          const row = e.target.closest("[data-ri]");
          if (!row) return;
          const i = +row.dataset.ri;
          if (e.target.closest("[data-y]")) state[i] = true;
          else if (e.target.closest("[data-x]")) state[i] = false;
          else return;
          row.classList.toggle("on", state[i] === true); row.classList.toggle("off", state[i] === false);
          count();
        });
        el.addEventListener("input", (e) => {
          const row = e.target.closest("[data-ri]");
          if (row && e.target.matches("[data-n],[data-t]") && e.target.value.trim()) { state[+row.dataset.ri] = true; row.classList.add("on"); row.classList.remove("off"); count(); }
        });
        el.querySelector("[data-showall]").addEventListener("click", (e) => {
          const box = el.querySelector("[data-auto]");
          if (!box.innerHTML) { box.innerHTML = auto.map((r) => rowHtml(r, true)).join(""); paintCrops(box); }
          box.classList.toggle("hidden");
          e.target.textContent = box.classList.contains("hidden") ? "Näytä myös suoraan lisättävät (" + auto.length + ")" : "Piilota suoraan lisättävät";
        });
        paintCrops(el.querySelector("[data-check]"));
        count();
        okBtn.addEventListener("click", async () => {
          const add = [];
          rows.forEach((r) => {
            const row = el.querySelector('[data-ri="' + r.i + '"]');
            const nimi = row ? row.querySelector("[data-n]").value.trim() : r.nimi;
            const tunnus = row ? row.querySelector("[data-t]").value.trim() : r.tunnus;
            const shown = !!row, decided = state[r.i];
            const changed = nimi !== r.nimi;
            // Oppiminen: vain tutkijan nähtävillä olleista päätöksistä
            if (shown && r.avain) {
              if (decided === false) PlanRooms.reject(r.avain);
              else if (decided === true && changed && nimi) PlanRooms.learn(r.avain, nimi);
              else if (decided === true && !r.varma) PlanRooms.confirm(r.avain, nimi);
            }
            if (decided === true) add.push(Object.assign({}, r, { nimi, tunnus, tarkistettu: shown && (!r.varma || changed) }));
          });
          const n = addRooms(kerros, add, lahde);
          await Model.saveKohde();
          close(true);
          toast(roomsMsg(n) + ". Nimet vahvistuvat, kun käytät tiloja kentällä.", 4000);
          App.render();
        });
      }
    );
  }
  const roomsMsg = (n) => [n.nNew && n.nNew + " tilaa lisätty", n.nUpd && n.nUpd + " päivitetty"].filter(Boolean).join(", ") || "Ei muutoksia";

  /* Tunnistettu tila vahvistuu: tutkija valitsi sen, nimesi sen tai kuittasi sen */
  function confirmRoom(t, how) {
    if (!t || !t.tunnistus || t.tunnistus.vahvistettu) return false;
    t.tunnistus.vahvistettu = true; t.tunnistus.vahvistus = how; t.tunnistus.vahvistettuAika = Date.now();
    if (window.PlanRooms && t.tunnistus.avain) PlanRooms.confirm(t.tunnistus.avain, t.nimi);
    return true;
  }

  /* "Mikä tila tämä on?" – pohjakuvan kohta, jossa ei ole tunnistettua tilaa.
     Yleisimmät tilat yhdellä napautuksella, oma nimi tai lyhenne (VH2 -> Vaatehuone) tai lähin tila. */
  const YLEISET_TILAT = ["Olohuone", "Keittiö", "Makuuhuone", "Kylpyhuone", "Pesuhuone", "Sauna", "WC", "Eteinen", "Tuulikaappi", "Kodinhoitohuone", "Vaatehuone", "Varasto", "Tekninen tila", "Käytävä", "Porrashuone", "Toimisto", "Luokka", "Kellari", "Ullakko"];
  /* Etäisyys pohjakuvan suhteellisissa koordinaateissa (leveyden mittoina, kuvasuhde huomioiden) */
  /* K5.1: etäisyydet asetuksista (prosenttia pohjakuvan leveydestä) */
  const aset = (k, d) => { const v = window.Asetukset ? +Asetukset.get(k) : NaN; return isFinite(v) && v > 0 ? v / 100 : d; };
  const lahella = () => aset("pohja.lahella", 0.12);
  function etaisyys(kerrosId, a, b) {
    const kk = Model.kerros(kerrosId), r = kk && kk.w && kk.h ? kk.h / kk.w : 1;
    return Math.hypot(a.x - b.x, (a.y - b.y) * r);
  }
  /* Käsin lisätty tila (ei aluetta): kohdat merkin ympäriltä ja tilaan merkityistä kirjauksista kuuluvat siihen */
  function kasinTilaLahella(kerrosId, p) {
    const ehd = [];
    S.kohde.tilat.forEach((t) => {
      if (t.kerrosId !== kerrosId || (Array.isArray(t.alue) && t.alue.length > 2)) return;
      const pisteet = (t.pos ? [t.pos] : []).concat(S.havainnot.filter((h) => h.sijainti && h.sijainti.tilaId === t.id && h.sijainti.piste).map((h) => h.sijainti.piste));
      pisteet.forEach((q) => ehd.push({ t, d: etaisyys(kerrosId, q, p) }));
    });
    ehd.sort((a, b) => a.d - b.d);
    return ehd[0] && ehd[0].d < aset("pohja.osuma", 0.06) ? ehd[0].t : null;
  }
  /* Uusi tila tekstistä: "VH2", "A12 Luokka", "Luokka". Tunnus ja nimi erotetaan, lyhenne avataan sanastosta. */
  async function luoTila(txt, kerrosId, pos) {
    txt = String(txt || "").trim();
    if (!txt) return null;
    let tunnus = "", nimi = txt;
    const m = txt.match(/^([A-ZÅÄÖa-zåäö]{1,4}\s?\d{1,4}[a-zA-Z]?)(?:\s+(.+))?$/);
    if (m) {
      tunnus = m[1].toUpperCase().replace(/\s+/g, "");
      const ab = window.PlanRooms ? PlanRooms.matchAbbr(tunnus.replace(/\d+[A-Z]?$/, "")) : null;
      nimi = m[2] ? m[2].charAt(0).toUpperCase() + m[2].slice(1) : (ab && ab.nimi) || "";
    } else if (window.PlanRooms) {
      const ab = PlanRooms.matchAbbr(txt.toUpperCase());
      if (ab && ab.nimi) { tunnus = txt.toUpperCase(); nimi = ab.nimi; }
      else nimi = txt.charAt(0).toUpperCase() + txt.slice(1);
    }
    const kid = kerrosId || (S.kohde.kerrokset[0] && S.kohde.kerrokset[0].id) || null;
    /* K4.3 (Sodankylä 10.12.2026): sama nimi kolmesti → kolme tilaa. Lähellä oleva samanniminen tila käytetään,
       kauempana oleva saa numeron (Makuuhuone 2), jotta tilat erottuvat. */
    if (!tunnus) {
      const sama = S.kohde.tilat.filter((x) => x.kerrosId === kid && !x.tunnus && normName(x.nimi).replace(/\d+$/, "") === normName(nimi));
      const lahin = pos && sama.filter((x) => x.pos).map((x) => ({ x, d: etaisyys(kid, x.pos, pos) })).sort((a, b) => a.d - b.d)[0];
      const tapa = window.Asetukset ? Asetukset.get("pohja.samaNimi") : "lahin";
      if (tapa === "sama" && sama.length) return lahin ? lahin.x : sama[0];
      if (tapa !== "numeroi" && lahin && lahin.d < lahella()) return lahin.x;
      if (sama.length) { let n = sama.length + 1; while (S.kohde.tilat.some((x) => x.kerrosId === kid && normName(x.nimi) === normName(nimi + " " + n))) n++; nimi = nimi + " " + n; }
    }
    const t = { id: DB.uid("t_"), tunnus, nimi, kerrosId: kid, pos: pos ? { x: pos.x, y: pos.y } : null, merkinta: null,
      tunnistus: { lahde: "kasin", raaka: txt, vahvistettu: true, vahvistus: "lisatty", aika: Date.now() } };
    S.kohde.tilat.push(t);
    await Model.saveKohde();
    return t;
  }

  function kysyTila(p, kerrosId, lahimmat) {
    // K4.3: lähin jo lisätty tila ensin isona painikkeena (sama tila on tavallisin vastaus)
    const sama = (lahimmat || []).filter((t) => t.pos && etaisyys(kerrosId, t.pos, p) < lahella() * 1.6)[0];
    lahimmat = (lahimmat || []).filter((t) => t !== sama);
    return new Promise((resolve) => {
      let done = false;
      sheet("<h3>Mikä tila tämä on?</h3>" +
        (sama ? '<button class="tila-sama" data-t="' + sama.id + '">' + icon("ok") + "<span>Sama tila: <b>" + esc(Model.tilaNimi(sama)) + "</b><small>Merkitty tähän lähelle</small></span></button>" +
          '<span class="label" style="margin:12px 0 6px;display:block">Vai uusi tila?</span>' :
          '<p class="hint" style="margin:-4px 0 10px">Kohdassa ei ole tunnistettua tilaa. Tila lisätään pohjakuvaan tähän kohtaan.</p>') +
        '<div class="chips" style="margin-bottom:12px">' + YLEISET_TILAT.map((n) => '<button class="chip" data-n="' + esc(n) + '">' + esc(n) + "</button>").join("") + "</div>" +
        '<div style="display:flex;gap:8px"><input type="text" data-oma placeholder="Oma nimi tai tunnus, esim. VH2 tai A12 Luokka" autocomplete="off" style="flex:1;min-width:0"><button class="btn btn-primary" data-lisaa>Lisää</button></div>' +
        (lahimmat.length ? '<span class="label" style="margin-top:14px;display:block">Vai onko se jokin näistä?</span><div class="chips">' +
          lahimmat.map((t) => '<button class="chip" data-t="' + t.id + '">' + esc(Model.tilaNimi(t)) + "</button>").join("") + "</div>" : "") +
        '<div class="row-btns" style="margin-top:14px"><button class="btn" data-close>Vain kohta, tila myöhemmin</button></div>',
        (el, close) => {
          const luo = async (txt) => {
            const t = await luoTila(txt, kerrosId, p);
            if (!t) return;
            done = true; close(); resolve(t);
          };
          el.addEventListener("click", (e) => {
            const b = e.target.closest("button");
            if (!b) return;
            if (b.dataset.n) luo(b.dataset.n);
            else if (b.dataset.t) { done = true; close(); resolve(Model.tila(b.dataset.t)); }
            else if (b.dataset.lisaa != null) luo(el.querySelector("[data-oma]").value);
          });
          el.querySelector("[data-oma]").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); luo(e.target.value); } });
        },
        { onClose: () => { if (!done) resolve(null); } }
      );
    });
  }

  async function addFloor() {
    return new Promise((resolve) => {
      sheet("<h3>Uusi kerros</h3><div class=\"chips\" style=\"margin-bottom:14px\">" +
        KERROSEHDOTUKSET.map((n) => '<button class="chip" data-n="' + esc(n) + '">' + esc(n) + "</button>").join("") + "</div>" +
        '<label class="field"><span>Tai oma nimi</span><input type="text" data-in></label>' +
        '<div class="row-btns"><button class="btn" data-close>Peruuta</button><button class="btn btn-primary" data-ok>Lisää</button></div>',
        (el, close) => {
          const done = async (nimi) => {
            if (!nimi) { toast("Anna kerrokselle nimi"); return; }
            const k = { id: DB.uid("e_"), nimi, planId: null, w: 0, h: 0 };
            S.kohde.kerrokset.push(k);
            await Model.saveKohde();
            currentFloor = k.id;
            close(k);
          };
          el.querySelectorAll("[data-n]").forEach((b) => b.addEventListener("click", () => done(b.dataset.n)));
          el.querySelector("[data-ok]").addEventListener("click", () => done(el.querySelector("[data-in]").value.trim()));
        },
        { onClose: (v) => resolve(v || null) });
    });
  }

  async function roomSheet(t, kerrosId) {
    const isNew = !t || !!t.__new;
    if (t && t.__new) delete t.__new;
    return new Promise((resolve) => {
      t = t || { id: DB.uid("t_"), tunnus: "", nimi: "", kerrosId: kerrosId, pos: null, merkinta: null };
      sheet("<h3>" + (isNew ? "Uusi tila" : "Muokkaa tilaa") + "</h3>" +
        '<div class="grid2" style="grid-template-columns:1fr 2fr"><label class="field"><span>Tunnus</span><input type="text" data-f="tunnus" value="' + esc(t.tunnus) + '" placeholder="K03" autofocus></label>' +
        '<label class="field"><span>Nimi</span><input type="text" data-f="nimi" value="' + esc(t.nimi) + '" placeholder="Varasto"></label></div>' +
        '<label class="field"><span>Kerros</span><select data-f="kerros">' + S.kohde.kerrokset.map((e) => '<option value="' + e.id + '"' + (e.id === t.kerrosId ? " selected" : "") + ">" + esc(e.nimi) + "</option>").join("") + "</select></label>" +
        '<div class="row-btns"><button class="btn" data-close>Peruuta</button><button class="btn btn-primary" data-ok>Tallenna</button></div>',
        (el, close) => {
          el.querySelector("[data-ok]").addEventListener("click", async () => {
            const tunnus = el.querySelector('[data-f="tunnus"]').value.trim();
            const nimi = el.querySelector('[data-f="nimi"]').value.trim();
            if (!tunnus && !nimi) { toast("Anna tunnus tai nimi"); return; }
            const kid = el.querySelector('[data-f="kerros"]').value;
            if (kid !== t.kerrosId) t.pos = null;
            if (!isNew && t.tunnistus && nimi && nimi !== t.nimi && t.tunnistus.avain && window.PlanRooms) PlanRooms.learn(t.tunnistus.avain, nimi);
            if (!isNew && t.tunnistus && !t.tunnistus.vahvistettu) { t.tunnistus.vahvistettu = true; t.tunnistus.vahvistus = "muokattu"; t.tunnistus.vahvistettuAika = Date.now(); }
            t.tunnus = tunnus; t.nimi = nimi; t.kerrosId = kid;
            if (isNew) S.kohde.tilat.push(t);
            await Model.saveKohde();
            close(t);
          });
        },
        { onClose: (v) => resolve(v || null) });
    });
  }

  // Pohjakuvasta tunnistetun asunnon tunnus tilan tunnuksen alussa: "As3 MH1" -> "As3"
  const aptOf = (t) => { const m = String(t.tunnus || "").match(/^(\S+)\s+\S/); return m && t.tunnistus ? m[1] : ""; };

  function statusChip(st) {
    const d = M.TILASTATUS[st];
    return '<span class="st ' + d.cls + '">' + d.l + "</span>";
  }

  /* p = napautettu kohta (K3.16): kirjaus tulee siihen kohtaan, ei tilan keskelle */
  function roomActions(t, p) {
    const k = S.kohde;
    const st = Model.tilaStatus(t);
    const kerros = Model.kerros(t.kerrosId);
    const obs = S.havainnot.filter((h) => h.sijainti && h.sijainti.tilaId === t.id);
    const unconf = t.tunnistus && !t.tunnistus.vahvistettu;
    sheet("<h3>" + esc(Model.tilaNimi(t)) + "</h3>" +
      (unconf ? '<p class="hint" style="margin-top:-4px">Tunnistettu pohjakuvasta' + (t.tunnistus.raaka ? " (luettu: " + esc(t.tunnistus.raaka) + ")" : "") + ", nimeä ei ole vielä vahvistettu.</p>" : "") +
      "<p>" + statusChip(st) +
      (t.merkinta && t.merkinta.syy ? " " + esc(t.merkinta.syy) : "") + (obs.length ? " · " + obs.length + (obs.length === 1 ? " kirjaus" : " kirjausta") : "") + "</p>" +
      '<div style="display:flex;flex-direction:column;gap:8px">' +
      '<button class="btn btn-primary" data-a="kuva">' + icon("cam") + "Kuva + sanelu tässä tilassa</button>" +
      (!t.merkinta && obs.length ? '<button class="btn" data-a="ok">' + icon("ok") + 'Tila tarkastettu kokonaan</button>' : "") +
      (!obs.length && !t.merkinta ? '<button class="btn" data-a="ok">Tarkastettu, ei huomautettavaa</button><button class="btn" data-a="eip">Ei pääsyä + syy</button><button class="btn" data-a="raj">Ei kuulu tutkimukseen</button>' : "") +
      (t.merkinta ? '<button class="btn" data-a="clear">Poista merkintä (' + esc(M.TILASTATUS[t.merkinta.tila].l.toLowerCase()) + ")</button>" : "") +
      (kerros && kerros.planId ? '<button class="btn" data-a="place">' + icon("pin") + (t.pos ? "Siirrä merkki pohjakuvassa" : "Sijoita pohjakuvaan") + "</button>" : "") +
      (unconf ? '<button class="btn" data-a="conf">' + icon("ok") + "Nimi on oikein</button>" : "") +
      (aptOf(t) ? '<button class="btn" data-a="apt">' + icon("edit") + "Vaihda asunnon tunnus (" + esc(aptOf(t)) + ")</button>" : "") +
      '<button class="btn" data-a="edit">' + icon("edit") + "Muokkaa</button>" +
      (k.tilat.some((x) => x.id !== t.id && x.kerrosId === t.kerrosId) ? '<button class="btn" data-a="yhd">' + icon("list") + "Yhdistä toiseen tilaan</button>" : "") +
      (!obs.length ? '<button class="btn btn-danger" data-a="del">' + icon("trash") + "Poista tila</button>" : "") +
      "</div>",
      (el, close) => {
        const on = (a, fn) => { const b = el.querySelector('[data-a="' + a + '"]'); if (b) b.addEventListener("click", fn); };
        on("kuva", () => { close(); location.hash = "#/k/" + k.id + "/kuvaus?tila=" + t.id + (p ? "&kerros=" + t.kerrosId + "&px=" + p.x.toFixed(4) + "&py=" + p.y.toFixed(4) : ""); });
        on("ok", async () => { t.merkinta = { tila: "tarkastettu", aika: Date.now() }; await Model.saveKohde(); close(); App.render(); });
        on("eip", async () => {
          close();
          const syy = await promptSheet({ title: "Miksi tilaan ei päässyt?", label: "Syy (näkyy raportissa rajauksena)", required: true });
          if (syy == null) return;
          t.merkinta = { tila: "ei_paasya", syy, aika: Date.now() };
          await Model.saveKohde(); App.render();
        });
        on("raj", async () => { t.merkinta = { tila: "rajattu", syy: "Ei kuulu tutkimukseen", aika: Date.now() }; await Model.saveKohde(); close(); App.render(); });
        on("clear", async () => { t.merkinta = null; await Model.saveKohde(); close(); App.render(); });
        on("place", () => {
          close(); placingRoom = t.id; currentFloor = t.kerrosId;
          if (location.hash.indexOf("/pohja") < 0) location.hash = "#/k/" + k.id + "/pohja"; else App.render();
          toast("Napauta tilan kohtaa pohjakuvassa", 3000);
        });
        on("edit", async () => { close(); await roomSheet(t); App.render(); });
        on("apt", async () => {
          close();
          const old = aptOf(t);
          const nw = await promptSheet({ title: "Asunnon tunnus", label: "Kaikkien " + old + "-alkuisten tilojen tunnus vaihtuu (esim. C12)", value: old, required: true });
          if (!nw || nw === old) return;
          k.tilat.filter((x) => x.kerrosId === t.kerrosId && aptOf(x) === old).forEach((x) => { x.tunnus = nw + x.tunnus.slice(old.length); });
          await Model.saveKohde(); App.render(); toast("Asunnon tunnus vaihdettu");
        });
        on("yhd", async () => { close(); await yhdistaTila(t); });
        on("conf", async () => { confirmRoom(t, "kuitattu"); await Model.saveKohde(); close(); App.render(); toast("Vahvistettu"); });
        on("del", async () => {
          close();
          if (!(await confirmSheet({ title: "Poistetaanko tila " + Model.tilaNimi(t) + "?", ok: "Poista tila", danger: true }))) return;
          if (t.tunnistus && !t.tunnistus.vahvistettu && t.tunnistus.avain && window.PlanRooms) PlanRooms.reject(t.tunnistus.avain);   // väärä tunnistus
          k.tilat = k.tilat.filter((x) => x.id !== t.id);
          k.suunnitelma.forEach((p) => { if (p.tilaId === t.id) p.tilaId = null; });
          await Model.saveKohde(); App.render();
        });
      });
  }

  /* K4.3: kaksi tilaa yhdeksi (esim. vahingossa kahdesti lisätty Makuuhuone). Kaikki viittaukset siirtyvät kohteeseen. */
  function yhdistaTila(t) {
    const k = S.kohde;
    const muut = k.tilat.filter((x) => x.id !== t.id && x.kerrosId === t.kerrosId)
      .sort((a, b) => (normName(a.nimi).replace(/\d+$/, "") === normName(t.nimi).replace(/\d+$/, "") ? 0 : 1) - (normName(b.nimi).replace(/\d+$/, "") === normName(t.nimi).replace(/\d+$/, "") ? 0 : 1));
    return new Promise((resolve) => {
      sheet("<h3>Yhdistä " + esc(Model.tilaNimi(t)) + "</h3>" +
        '<p class="hint" style="margin:-4px 0 10px">Kirjaukset, yleiskuvat, muistiinpanot ja mittalaitteet siirtyvät valittuun tilaan, ja ' + esc(Model.tilaNimi(t)) + " poistetaan.</p>" +
        '<div class="chips">' + muut.map((x) => '<button class="chip" data-kohde="' + x.id + '">' + esc(Model.tilaNimi(x)) + "</button>").join("") + "</div>" +
        '<div class="row-btns" style="margin-top:14px"><button class="btn" data-close>Peruuta</button></div>',
        (el, close) => {
          el.addEventListener("click", async (e) => {
            const b = e.target.closest("[data-kohde]"); if (!b) return;
            const kohde = Model.tila(b.dataset.kohde); if (!kohde) return;
            const vaihda = (sij) => { if (sij && sij.tilaId === t.id) sij.tilaId = kohde.id; };
            for (const h of S.havainnot) { if (h.sijainti && h.sijainti.tilaId === t.id) { h.sijainti.tilaId = kohde.id; await Model.saveHavainto(h); } }
            (k.yleiskuvat || []).forEach((y) => vaihda(y.sijainti));
            (k.muistiinpanot || []).forEach((n) => vaihda(n.sijainti));
            (k.seuranta || []).forEach((x) => { vaihda(x.sijainti); if (x.verrattuna === t.id) x.verrattuna = kohde.id; });
            (k.lampokuvat || []).forEach((x) => { if (x.tilaId === t.id) x.tilaId = kohde.id; });
            k.suunnitelma.forEach((p) => { if (p.tilaId === t.id) p.tilaId = kohde.id; });
            (k.kerrokset || []).forEach((e2) => (e2.ovet || []).forEach((o) => { if (o.a === t.id) o.a = kohde.id; if (o.b === t.id) o.b = kohde.id; }));
            if (!kohde.merkinta && t.merkinta) kohde.merkinta = t.merkinta;
            k.tilat = k.tilat.filter((x) => x.id !== t.id);
            await Model.saveKohde();
            close(); App.render(); toast(Model.tilaNimi(t) + " yhdistetty: " + Model.tilaNimi(kohde)); resolve(kohde);
          });
        }, { onClose: () => resolve(null) });
    });
  }

  /* K4.3: pohjakuvan kääntö 90° askelin. Kuva käännetään ja kaikki kerroksen merkinnät (tilat, alueet, ovet,
     kirjausten ja mittalaitteiden kohdat, LK-merkinnät ja suunnat, pohjoinen) käännetään kuvan mukana. */
  async function kaannaPohja(kerros, aste) {
    aste = ((aste % 360) + 360) % 360;
    if (!aste || !kerros.planId) return false;
    const f = await DB.get("tiedostot", kerros.planId);
    if (!f || !f.blob) return false;
    const img = await createImageBitmap(f.blob);
    const c = document.createElement("canvas"), sivu = aste === 180 ? 0 : 1;
    c.width = sivu ? img.height : img.width; c.height = sivu ? img.width : img.height;
    const g = c.getContext("2d");
    g.translate(c.width / 2, c.height / 2); g.rotate(aste * Math.PI / 180); g.drawImage(img, -img.width / 2, -img.height / 2);
    const blob = await new Promise((r) => c.toBlob(r, f.blob.type === "image/png" ? "image/png" : "image/jpeg", 0.92));
    const T = (q) => { if (!q || q.x == null) return; const x = q.x, y = q.y;
      if (aste === 90) { q.x = 1 - y; q.y = x; } else if (aste === 180) { q.x = 1 - x; q.y = 1 - y; } else { q.x = y; q.y = 1 - x; } };
    const k = S.kohde, kid = kerros.id;
    k.tilat.filter((t) => t.kerrosId === kid).forEach((t) => { T(t.pos); (t.alue || []).forEach(T); });
    (kerros.ovet || []).forEach(T);
    for (const h of S.havainnot) { if (h.sijainti && h.sijainti.kerrosId === kid && h.sijainti.piste) { T(h.sijainti.piste); await Model.saveHavainto(h); } }
    (k.yleiskuvat || []).concat(k.muistiinpanot || [], k.seuranta || []).forEach((x) => { if (x.sijainti && x.sijainti.kerrosId === kid) T(x.sijainti.piste); });
    (k.lampokuvat || []).forEach((x) => { if (x.kerrosId === kid) { T(x.piste); if (typeof x.suunta === "number") x.suunta = (x.suunta + aste) % 360; } });
    if (typeof kerros.pohjoinen === "number") kerros.pohjoinen = (kerros.pohjoinen + aste) % 360;
    const vanha = kerros.planId;
    kerros.planId = await DB.putFile(k.id, blob, { kind: "pohja", kerrosId: kid });
    kerros.w = c.width; kerros.h = c.height;
    // PDF:n tekstikerros ja vektorisivu eivät enää vastaa kuvaa: pohjakuva on nyt kuva
    kerros.planTexts = null;
    if (kerros.planPdfId) { await DB.del("tiedostot", kerros.planPdfId); kerros.planPdfId = null; kerros.planPdfSivu = null; }
    await DB.del("tiedostot", vanha);
    tilaKartat.clear();
    await Model.saveKohde();
    return true;
  }
  /* Kysymys heti valokuvatun pohjan lisäyksen jälkeen: oikein päin? */
  function kysyAsento(kerros) {
    return new Promise((resolve) => {
      let kierto = 0;
      sheet("<h3>Onko pohjakuva oikein päin?</h3>" +
        '<p class="hint" style="margin:-4px 0 10px">Tekstien pitää olla luettavissa. Kääntäminen myöhemmin onnistuu Pohjakuva-sivulta.</p>' +
        '<div class="asento-kuva"><img data-img src="' + Model.url(kerros.planId) + '" alt="Pohjakuva"></div>' +
        '<div class="row-btns" style="margin-top:12px"><button class="btn" data-k="-90">↺ Vasemmalle</button><button class="btn" data-k="180">Ylösalaisin</button><button class="btn" data-k="90">↻ Oikealle</button></div>' +
        '<div class="row-btns" style="margin-top:8px"><button class="btn btn-primary" data-ok>Oikein päin</button></div>',
        (el, close) => {
          const img = el.querySelector("[data-img]");
          el.querySelectorAll("[data-k]").forEach((b) => b.addEventListener("click", () => { kierto = (kierto + Number(b.dataset.k) + 360) % 360; img.style.transform = "rotate(" + kierto + "deg)"; }));
          el.querySelector("[data-ok]").addEventListener("click", async () => {
            if (kierto) { toast("Käännetään…", 2000); await kaannaPohja(kerros, kierto); }
            close(kierto);
          });
        }, { onClose: (v) => resolve(v || 0) });
    });
  }
  /* Pohjakuvan kohta, jossa ei ole tilaa (K3.16, Teemu 7.12.2026: pohjakuvaan pitää voida merkitä ilman tiloja) */
  function kohtaToiminnot(kerros, p) {
    const k = S.kohde, xy = "&kerros=" + kerros.id + "&px=" + p.x.toFixed(4) + "&py=" + p.y.toFixed(4);
    const lahin = k.tilat.filter((t) => t.kerrosId === kerros.id && t.pos).map((t) => ({ t, d: Math.hypot(t.pos.x - p.x, t.pos.y - p.y) })).sort((a, b) => a.d - b.d).slice(0, 4).map((x) => x.t);
    sheet("<h3>Tähän kohtaan</h3>" + '<p class="hint" style="margin-top:-4px">Kohdassa ei ole tilaa.</p>' +
      '<div style="display:flex;flex-direction:column;gap:8px">' +
      '<button class="btn btn-primary" data-a="kuva">' + icon("cam") + "Kuva + sanelu tähän kohtaan</button>" +
      '<button class="btn" data-a="lk">' + icon("pin") + "Lämpökuva tästä kohdasta (LK)</button>" +
      '<button class="btn" data-a="tila">' + icon("plus") + "Lisää tila tähän</button>" +
      '<button class="btn" data-close>Peruuta</button></div>',
      (el, close) => {
        el.querySelector('[data-a="kuva"]').addEventListener("click", () => { close(); location.hash = "#/k/" + k.id + "/kuvaus?" + xy.slice(1); });
        el.querySelector('[data-a="lk"]').addEventListener("click", () => { close(); location.hash = "#/k/" + k.id + "/lampo?" + xy.slice(1); });
        el.querySelector('[data-a="tila"]').addEventListener("click", async () => { close(); const t = await kysyTila(p, kerros.id, lahin); if (t) { if (!t.pos) { t.pos = { x: p.x, y: p.y }; await Model.saveKohde(); } App.render(); } });
      });
  }

  function obsPopup(h) {
    sheet("<h3>" + nro(h) + " · " + esc(Model.sijaintiTeksti(h.sijainti)) + "</h3>" +
      "<p>" + esc(M.menetelma(h.menetelma).nimi + (h.tulos ? " · " + M.TULOKSET[h.tulos] : "")) + "</p>" +
      (h.sanelu ? '<p style="color:var(--ink)">' + esc(h.sanelu.length > 220 ? h.sanelu.slice(0, 220) + "…" : h.sanelu) + "</p>" : "") +
      '<div class="row-btns"><button class="btn" data-c>' + icon("cam") + 'Lisää kuva</button><button class="btn btn-primary" data-o>Avaa</button></div>',
      (el, close) => {
        el.querySelector("[data-o]").addEventListener("click", () => { close(); location.hash = "#/k/" + S.kohde.id + "/h/" + h.id; });
        el.querySelector("[data-c]").addEventListener("click", () => { close(); location.hash = "#/k/" + S.kohde.id + "/kuvaus/" + h.id; });
      });
  }

  /* Pohjapiirroksen merkit HTML:nä (prosentteina, skaalautuu kuvan mukana) */
  /* ---------- Pohjakuvan merkinnät (plan-markup.js) ----------
     Tallennus: kerros.merkinnat (muodot) viitekoossa MW × MH (leveys 1000), jolloin ne
     skaalautuvat pohjakuvan vaihtuessa ja PDF-viennissä sivun kokoon. */
  const MW = 1000;
  function mitat(kerros) { return { W: MW, H: Math.round(MW * (kerros.planSuhde || 0.7071)) }; }
  function merkinnatSvg(kerros) {
    const l = kerros.merkinnat || [];
    if (!l.length || !window.PlanMarkup) return "";
    const { W, H } = mitat(kerros);
    return '<div class="pm-esikatselu" aria-hidden="true">' + PlanMarkup.svgForPage(l, 1, W, H) + "</div>";
  }
  async function merkitse(kerros) {
    if (!kerros.planId || !window.PlanMarkup) return false;
    await Model.ensureUrls([kerros.planId]);
    const img = new Image();
    img.src = Model.url(kerros.planId);
    try { await img.decode(); } catch (e) { toast("Pohjakuvaa ei saatu avattua"); return false; }
    const suhde = img.naturalHeight / img.naturalWidth;
    if (Math.abs((kerros.planSuhde || 0) - suhde) > 0.001) kerros.planSuhde = Math.round(suhde * 10000) / 10000;
    const W = MW, H = Math.round(MW * kerros.planSuhde);
    // Kuva piirretään viitekokoon (W × H): sovitin skaalaa kuvan
    const sivu = PlanMarkup.kuvaSivu({ naturalWidth: W, naturalHeight: H, width: W, height: H });
    const piirra = sivu.render;
    sivu.render = ({ canvasContext, viewport }) => { canvasContext.fillStyle = "#fff"; canvasContext.fillRect(0, 0, viewport.width, viewport.height); canvasContext.drawImage(img, 0, 0, viewport.width, viewport.height); return { promise: Promise.resolve(), cancel() {} }; };
    void piirra;
    const markers = S.havainnot.filter((h) => h.sijainti && h.sijainti.kerrosId === kerros.id && h.sijainti.piste)
      .map((h) => ({ page: 1, x: h.sijainti.piste.x, y: h.sijainti.piste.y, label: UI.nroLyhyt(h), color: h.tulos === "poikkeama" ? "#c2410c" : h.tulos === "ok" ? "#2E9E44" : "#1E6FD9" }));
    let tallennettu = false;
    // Tekijäksi vain tunnussarja (esim. TT), ei nimeä: merkinnät päätyvät PDF:ään
    const u = window.Cloud && Cloud.user ? Cloud.user() : null;
    await PlanMarkup.open({
      getPage: async () => sivu, pageCount: 1, startPage: 1, shapes: kerros.merkinnat || [], markers,
      author: (u && u.sarja) || "", title: "Merkinnät · " + kerros.nimi,
      onSave: async (shapes) => { kerros.merkinnat = shapes; await Model.saveKohde(); tallennettu = true; }
    });
    if (tallennettu) toast("Merkinnät tallennettu");
    return tallennettu;
  }

  function pinsHtml(kerrosId, opts) {
    opts = opts || {};
    let out = "";
    if (!opts.noRooms) {
      const fr = S.kohde.tilat.filter((t) => t.kerrosId === kerrosId && t.pos), many = fr.length > 20;
      fr.forEach((t) => {
        const lbl = aptOf(t) ? t.tunnus.slice(aptOf(t).length).trim() : (t.tunnus || t.nimi);
        const st = M.TILASTATUS[Model.tilaStatus(t)];
        out += '<button class="pin room ' + st.cls + (many ? " sm" : "") + (opts.sel === t.id ? " sel" : "") + (t.tunnistus && !t.tunnistus.vahvistettu ? " unconf" : "") + '" data-room="' + t.id + '" style="left:' + (t.pos.x * 100) + "%;top:" + (t.pos.y * 100) + '%" aria-label="' + esc(Model.tilaNimi(t) + ", " + st.l) + '">' + esc(lbl) + "</button>";
      });
    }
    if (!opts.noObs) S.havainnot.filter((h) => h.sijainti && h.sijainti.piste && h.sijainti.kerrosId === kerrosId && h.id !== opts.except).forEach((h) => {
      const p = h.sijainti.piste;
      out += '<button class="pin ' + App.pinClass(h) + '" data-obs="' + h.id + '" style="left:' + (p.x * 100) + "%;top:" + (p.y * 100) + '%' + (opts.dim ? ";opacity:.45" : "") + '" aria-label="Havainto ' + nro(h) + '">' + UI.nroLyhyt(h) + "</button>";
    });
    // Kirjaukset ilman merkittyä kohtaa: arvioitu sijainti tilan kohdalla (katkoviiva = tarkistamatta)
    if (!opts.noArvio && !opts.noObs) {
      const tilassa = {};
      S.havainnot.filter((h) => h.sijainti && !h.sijainti.piste && h.sijainti.tilaId && h.sijainti.kerrosId === kerrosId && h.id !== opts.except).forEach((h) => {
        const t = Model.tila(h.sijainti.tilaId);
        if (!t || !t.pos) return;
        const i = tilassa[t.id] = (tilassa[t.id] || 0) + 1;
        const a = i * 1.1, r = 0.025 + 0.006 * i;
        const x = Math.min(0.99, Math.max(0.01, t.pos.x + Math.cos(a) * r)), y = Math.min(0.99, Math.max(0.01, t.pos.y + Math.sin(a) * r * 1.4));
        out += '<button class="pin arvio ' + App.pinClass(h) + '" data-obs="' + h.id + '" style="left:' + (x * 100) + "%;top:" + (y * 100) + '%' + (opts.dim ? ";opacity:.45" : "") + '" aria-label="Kirjaus ' + nro(h) + ', kohta arvioitu tilasta">' + UI.nroLyhyt(h) + "</button>";
      });
    }
    // K3.14: saman kohteen muiden tutkimusten kirjaukset harmaina (napautus: tiedot ja uusi kirjaus samaan kohtaan)
    if (!opts.dim && !opts.noMuut && (S.muutHavainnot || []).length) {
      const tilassa = {};
      S.muutHavainnot.filter((h) => h.sijainti && h.sijainti.kerrosId === kerrosId && (h.sijainti.piste || h.sijainti.tilaId)).forEach((h) => {
        let p = h.sijainti.piste;
        if (!p) {
          const t = Model.tila(h.sijainti.tilaId);
          if (!t || !t.pos) return;
          const i = tilassa[t.id] = (tilassa[t.id] || 0) + 1, a = i * 1.1 + 0.5, r = 0.03 + 0.006 * i;
          p = { x: Math.min(0.99, Math.max(0.01, t.pos.x + Math.cos(a) * r)), y: Math.min(0.99, Math.max(0.01, t.pos.y + Math.sin(a) * r * 1.4)) };
        }
        out += '<button class="pin muu" data-muu="' + h.id + '" style="left:' + (p.x * 100) + "%;top:" + (p.y * 100) + '%" aria-label="Aiemman tutkimuksen kirjaus ' + nro(h) + '">' + UI.nroLyhyt(h) + "</button>";
      });
    }
    // olosuhdeseurannan mittalaitteet
    if (window.Seuranta && !opts.noMir) out += Seuranta.pinsHtml(kerrosId, { dim: opts.dim, except: opts.mirExcept });
    // K3.16: lämpökuvauksen LK-merkinnät nuolineen
    if (window.Lampokuvat && !opts.noLk) out += Lampokuvat.pinsHtml(kerrosId, { dim: opts.dim });
    return out;
  }

  function relPos(e, img) {
    const r = img.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  }

  /* ---------- Näkymä ---------- */
  async function view(q) {
    if (q && q.kerros && Model.kerros(q.kerros)) currentFloor = q.kerros;
    const k = S.kohde;
    if (!currentFloor || !Model.kerros(currentFloor)) currentFloor = k.kerrokset[0] ? k.kerrokset[0].id : null;
    const kerros = Model.kerros(currentFloor);
    if (kerros && kerros.planId) await Model.ensureUrls([kerros.planId]);

    const tabs = k.kerrokset.map((e) => '<button class="chip" data-a="floor" data-id="' + e.id + '" aria-pressed="' + (e.id === currentFloor) + '">' + esc(e.nimi) + "</button>").join("") +
      '<button class="chip" data-a="addFloor">' + "+ Kerros</button>";

    let body = "";
    if (!kerros) {
      body = '<section class="card"><div class="empty">Lisää ensin kerros, esimerkiksi Kellari tai 1. krs. Kerrokseen voi liittää pohjakuvan (kuva tai PDF) ja tilat.<br><br>' +
        '<button class="btn btn-primary" data-a="addFloor">' + icon("plus") + "Lisää kerros</button></div></section>";
    } else {
      const rooms = k.tilat.filter((t) => t.kerrosId === kerros.id);
      body =
        (kerros.planId
          ? '<div class="plan-wrap' + (placingRoom ? " placing" : "") + '" data-plan><img src="' + Model.url(kerros.planId) + '" alt="Pohjapiirros: ' + esc(kerros.nimi) + '" draggable="false">' + merkinnatSvg(kerros) + pinsHtml(kerros.id) + "</div>" +
            '<div class="row-btns" style="margin-top:10px"><button class="btn" data-a="markup">' + icon("edit") + "Piirrä ja merkitse" + ((kerros.merkinnat || []).length ? " (" + kerros.merkinnat.length + ")" : "") + "</button>" +
            '<a class="btn" href="#/k/' + k.id + "/lampo?kerros=" + kerros.id + '">' + icon("pin") + "Lämpökuvat (LK)" + (window.Lampokuvat && Lampokuvat.list().filter((x) => x.kerrosId === kerros.id).length ? " · " + Lampokuvat.list().filter((x) => x.kerrosId === kerros.id).length : "") + "</a></div>" +
            (placingRoom ? '<div class="alert" style="margin-top:10px">' + icon("pin") + "<div>Napauta tilan " + esc(Model.tilaNimi(Model.tila(placingRoom))) + ' kohtaa. <button class="link" data-a="cancelPlace">Peruuta</button></div></div>' : "")
          : '<section class="card"><div class="empty">Ei pohjakuvaa.<br><br><button class="btn" data-a="setPlan">' + icon("image") + "Lisää pohjakuva (kuva tai PDF)</button></div></section>") +
        '<div class="legend">' + Object.keys(M.TILASTATUS).map((s) => '<div><span class="st ' + M.TILASTATUS[s].cls + '" style="width:22px;height:16px;padding:0;border-radius:3px"></span>' + M.TILASTATUS[s].l + "</div>").join("") + "</div>" +
        '<section class="card"><div class="card-h"><h2>Tilat · ' + esc(kerros.nimi) + '</h2><span class="meta">' + rooms.length + "</span></div>" +
        (rooms.some((t) => t.tunnistus && !t.tunnistus.vahvistettu) ? '<div class="card-b hint" style="padding-top:8px;margin:0">Katkoviivalla merkityt tilat on tunnistettu pohjakuvasta. Ne vahvistuvat, kun valitset tilan havainnon sijainniksi, muokkaat sitä tai kuittaat nimen. Vahvistamattomia: ' + rooms.filter((t) => t.tunnistus && !t.tunnistus.vahvistettu).length + ".</div>" : "") +
        (rooms.map((t) => '<button class="row" data-a="room" data-id="' + t.id + '"><div class="grow"><div class="t">' + esc(Model.tilaNimi(t)) + (t.tunnistus && !t.tunnistus.vahvistettu ? ' <span class="mp-tag">tunnistettu</span>' : "") + "</div>" +
          (t.merkinta && t.merkinta.syy ? '<div class="s">' + esc(t.merkinta.syy) + "</div>" : "") + "</div>" + statusChip(Model.tilaStatus(t)) + "</button>").join("") ||
          '<div class="empty">Ei tiloja. Lisää tilat, niin kattavuus näkyy ja Viimeistele kohde -tarkistus muistuttaa tutkimatta jääneistä.</div>') +
        '<div class="card-b" style="padding-top:10px"><button class="btn btn-block" data-a="addRoom">' + icon("plus") + "Lisää tila</button></div></section>" +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        (kerros.planId ? '<button class="btn btn-sm" data-a="detect">' + icon("list") + "Tunnista tilat pohjakuvasta</button>" : "") +
        (kerros.planId ? '<button class="btn btn-sm" data-a="pdf">' + icon("download") + "Lataa PDF merkinnöin</button>" : "") +
        (kerros.planId ? '<button class="btn btn-sm" data-a="setPlan">' + icon("image") + "Vaihda pohjakuva</button>" : "") +
        (kerros.planId ? '<button class="btn btn-sm" data-a="kaanna">↻ Käännä pohjakuvaa</button>' : "") +
        '<button class="btn btn-sm" data-a="renameFloor">' + icon("edit") + "Nimeä kerros</button>" +
        '<button class="btn btn-sm btn-danger" data-a="delFloor">' + icon("trash") + "Poista kerros</button></div>";
    }

    const root = document.getElementById("app");
    root.innerHTML = App.topbar({ title: "Pohjakuva", sub: k.nimi, back: "#/k/" + k.id }) +
      '<main class="view"><div class="floor-tabs chips scroll">' + tabs + "</div>" + body + "</main>" +
      App.fab("#/k/" + k.id + "/kuvaus" + (kerros ? "?kerros=" + kerros.id : "")) + App.bottomnav("pohja");

    if (kerros && kerros.planId) Zoom.attach(root.querySelector("[data-plan]"), "plan:" + kerros.id, { fullscreen: true, kerros: kerros.id });
    if (q && q.piirra && kerros && kerros.planId) {
      try { history.replaceState(null, "", "#/k/" + k.id + "/pohja?kerros=" + kerros.id); } catch (e) { /* ei historiaa */ }
      setTimeout(async () => { await merkitse(kerros); App.render(); }, 50);
    }

    root.onclick = async (e) => {
      const room = e.target.closest("[data-room]");
      const muu = e.target.closest("[data-muu]");
      if (muu) { const h = Model.havaintoKaikista(muu.dataset.muu); if (h && window.Tutkimukset) Tutkimukset.muuKirjaus(h); return; }
      const obs = e.target.closest("[data-obs]");
      const mir = e.target.closest("[data-mir]");
      const planEl = e.target.closest("[data-plan]");
      if (placingRoom && planEl) {
        const t = Model.tila(placingRoom);
        if (t) { t.pos = relPos(e, planEl.querySelector("img")); await Model.saveKohde(); }
        placingRoom = null; App.render(); return;
      }
      const lkPin = e.target.closest("[data-lk]");
      if (lkPin) { location.hash = "#/k/" + k.id + "/lampo?kerros=" + kerros.id + "&lk=" + lkPin.dataset.lk; return; }
      if (room) { roomActions(Model.tila(room.dataset.room)); return; }
      if (obs) { obsPopup(Model.havainto(obs.dataset.obs)); return; }
      if (mir) { location.hash = "#/k/" + k.id + "/seuranta/" + mir.dataset.mir; return; }
      // K3.11: napautus mihin tahansa kohtaan tilassa avaa tilan toiminnot (ei tarvitse osua tilan merkkiin)
      // K3.16: kohta ilman tilaa (pohja ilman tiloja, piha, julkisivu): kirjaus, lämpökuva tai uusi tila tähän
      if (planEl && kerros && !e.target.closest(".zctl, button, [data-a]")) {
        const img = planEl.querySelector("img"), p = relPos(e, img), t = tilaKohdassa(kerros.id, p, img);
        if (t) roomActions(t, p); else kohtaToiminnot(kerros, p);
        return;
      }
      const b = e.target.closest("[data-a]");
      if (!b) return;
      const a = b.dataset.a;
      if (a === "floor") { currentFloor = b.dataset.id; placingRoom = null; App.render(); }
      else if (a === "addFloor") { if (await addFloor()) App.render(); }
      else if (a === "pdf") { if (window.PohjaPdf) await PohjaPdf.lataa(kerros); }
      else if (a === "markup") { await merkitse(kerros); App.render(); }
      else if (a === "setPlan") {
        if (kerros.planId && !(await confirmSheet({ title: "Vaihdetaanko pohjakuva?", text: "Havaintojen ja tilojen merkit säilyvät samoissa suhteellisissa kohdissa. Tarkista ne vaihdon jälkeen.", ok: "Valitse uusi kuva" }))) return;
        setPlan(kerros);
      }
      else if (a === "detect") detectRooms(kerros, null, true);
      else if (a === "kaanna") { await Model.ensureUrls([kerros.planId]); if (await kysyAsento(kerros)) { App.render(); toast("Pohjakuva käännetty merkintöineen"); } }
      else if (a === "addRoom") { const t = await roomSheet(null, kerros.id); if (t) { App.render(); if (kerros.planId) { placingRoom = t.id; App.render(); toast("Napauta tilan kohtaa pohjakuvassa, tai peruuta", 3000); } } }
      else if (a === "room") roomActions(Model.tila(b.dataset.id));
      else if (a === "cancelPlace") { placingRoom = null; App.render(); }
      else if (a === "renameFloor") {
        const n = await promptSheet({ title: "Kerroksen nimi", value: kerros.nimi, required: true });
        if (n) { kerros.nimi = n; await Model.saveKohde(); App.render(); }
      }
      else if (a === "delFloor") {
        const used = S.havainnot.some((h) => h.sijainti && h.sijainti.kerrosId === kerros.id) || k.tilat.some((t) => t.kerrosId === kerros.id);
        if (used) { toast("Kerroksessa on tiloja tai havaintoja. Siirrä tai poista ne ensin.", 4000); return; }
        if (!(await confirmSheet({ title: "Poistetaanko " + kerros.nimi + "?", ok: "Poista kerros", danger: true }))) return;
        if (kerros.planId) await DB.del("tiedostot", kerros.planId);
        k.kerrokset = k.kerrokset.filter((x) => x.id !== kerros.id);
        currentFloor = null; await Model.saveKohde(); App.render();
      }
    };
    S.cleanup = () => { root.onclick = null; };
  }

  /* ---------- Sijainnin valinta (kamera ja havaintokortti) ---------- */
  /* ---------- Sijainnin valinta ----------
     Nopein tapa ensin: viimeksi käytetyt tilat ja haku (tunnus tai nimi), sitten pohjapiirros
     (tilan merkin napautus valitsee tilan ja kohdan). Rakenneosa on valinnainen. */
  const normS = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  function searchRooms(q, limit) {
    const words = normS(q).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const hits = [];
    S.kohde.tilat.forEach((t) => {
      const tun = normS(t.tunnus), nim = normS(t.nimi), ker = normS((Model.kerros(t.kerrosId) || {}).nimi);
      const hay = tun + " " + tun.replace(/\s+/g, "") + " " + nim + " " + ker;
      if (!words.every((w) => hay.includes(w))) return;
      const w0 = words[0];
      const score = (tun === w0 || tun.replace(/\s+/g, "") === w0 ? 0 : tun.startsWith(w0) ? 1 : nim.startsWith(w0) ? 2 : 3);
      hits.push({ t, score });
    });
    hits.sort((a, b) => a.score - b.score || (a.t.tunnus || a.t.nimi).localeCompare(b.t.tunnus || b.t.nimi, "fi", { numeric: true }));
    return hits.slice(0, limit || 8).map((x) => x.t);
  }
  function recentRooms(n) {
    const seen = new Set(), out = [];
    S.havainnot.slice().sort((a, b) => b.updated - a.updated).forEach((h) => {
      const id = h.sijainti && h.sijainti.tilaId;
      if (id && !seen.has(id) && Model.tila(id)) { seen.add(id); out.push(Model.tila(id)); }
    });
    return out.slice(0, n || 6);
  }

  /* Tila, jonka alueella piste on (x, y 0–1 pohjakuvassa). Alue tulee lähtötietopaketista (tilat[].alue). */
  function sisalla(v, x, y) {
    let ins = false;
    for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
      const a = v[i], b = v[j];
      if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) ins = !ins;
    }
    return ins;
  }
  function tilaPisteessa(kerrosId, p) {
    if (!p) return null;
    const hit = S.kohde.tilat.filter((t) => t.kerrosId === kerrosId && Array.isArray(t.alue) && t.alue.length > 2 && sisalla(t.alue, p.x, p.y));
    if (hit.length < 2) return hit[0] || null;
    // päällekkäiset alueet: pienin (esim. komero isomman tilan sisällä)
    const ala = (v) => Math.abs(v.reduce((s2, a, i) => { const b = v[(i + 1) % v.length]; return s2 + a.x * b.y - b.x * a.y; }, 0));
    return hit.sort((a, b) => ala(a.alue) - ala(b.alue))[0];
  }

  /* K3.11 (Teemu 3.12.2026): riittää, että napauttaa mitä tahansa kohtaa tilassa.
     Järjestys: 1) tilan alue lähtötiedoista, 2) pohjakuvasta: lähin tilan nimi,
     johon napautuskohdasta pääsee seiniä ylittämättä (leveyshaku kuvan vaaleita pikseleitä pitkin),
     3) tilan merkki. Toinen toimii myös ilman alueita (oma pohjakuva, tunnistetut tilat). Kuva käsitellään vain
     puhelimessa, ja vapaiden pikselien kartta pidetään muistissa pohjakuvan mukaan. */
  const tilaKartat = new Map();   // planId -> { avain, w, h, lab }
  function tilanKeskus(t) {
    if (t.pos) return t.pos;
    if (Array.isArray(t.alue) && t.alue.length > 2) return { x: t.alue.reduce((a, q) => a + q.x, 0) / t.alue.length, y: t.alue.reduce((a, q) => a + q.y, 0) / t.alue.length };
    return null;
  }
  /* Tilakartta: jokainen pohjakuvan vaalea pikseli saa sen tilan, jonka nimeen siitä pääsee lyhintä
     reittiä seiniä ylittämättä (leveyshaku kaikista tilojen nimistä yhtä aikaa). Ohuet viivat säilyvät,
     koska pienennyksessä ruutu on tumma, jos yksikin sen pikseli on tumma. */
  function tilaKartta(kerrosId, img, planId) {
    const tilat = S.kohde.tilat.filter((t) => t.kerrosId === kerrosId && tilanKeskus(t));
    if (!tilat.length || !img || !img.naturalWidth) return null;
    const avain = tilat.map((t) => { const c = tilanKeskus(t); return t.id + ":" + c.x.toFixed(4) + "," + c.y.toFixed(4); }).join("|");
    const vanha = planId && tilaKartat.get(planId);
    if (vanha && vanha.avain === avain) return vanha;
    const W0 = img.naturalWidth, H0 = img.naturalHeight, sk = Math.min(1, 3200 / Math.max(W0, H0));
    const cw = Math.max(1, Math.round(W0 * sk)), ch = Math.max(1, Math.round(H0 * sk));
    const f = Math.max(1, Math.ceil(Math.max(cw, ch) / 1600)), w = Math.floor(cw / f), h = Math.floor(ch / f);
    let d;
    try {
      const c = document.createElement("canvas"); c.width = cw; c.height = ch;
      const g = c.getContext("2d", { willReadFrequently: true }); g.fillStyle = "#fff"; g.fillRect(0, 0, cw, ch); g.drawImage(img, 0, 0, cw, ch);
      d = g.getImageData(0, 0, cw, ch).data;
    } catch (e) { return null; }
    const raja = sk < 1 ? 215 : 200;
    const vapaa = new Uint8Array(w * h).fill(1);
    for (let y = 0; y < h * f; y++) {
      const rivi = y * cw * 4, ty = ((y / f) | 0) * w;
      for (let x = 0; x < w * f; x++) {
        const j = rivi + x * 4;
        if (d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114 <= raja) vapaa[ty + ((x / f) | 0)] = 0;
      }
    }
    d = null;
    const lab = new Int16Array(w * h).fill(-1), jono = new Int32Array(w * h);
    let a = 0, b = 0;
    const R = Math.max(4, Math.round(Math.max(w, h) * 0.012));
    tilat.forEach((t, k) => {   // tilan nimi (tumma teksti) on aina tilan omaa aluetta
      const c = tilanKeskus(t), cx = Math.round(c.x * (w - 1)), cy = Math.round(c.y * (h - 1));
      for (let y = Math.max(0, cy - R); y <= Math.min(h - 1, cy + R); y++)
        for (let x = Math.max(0, cx - R); x <= Math.min(w - 1, cx + R); x++) {
          const i = y * w + x;
          if (lab[i] < 0 && (x - cx) * (x - cx) + (y - cy) * (y - cy) <= R * R) { lab[i] = k; jono[b++] = i; }
        }
    });
    while (a < b) {
      const i = jono[a++], x = i % w, k = lab[i];
      if (x > 0 && lab[i - 1] < 0 && vapaa[i - 1]) { lab[i - 1] = k; jono[b++] = i - 1; }
      if (x < w - 1 && lab[i + 1] < 0 && vapaa[i + 1]) { lab[i + 1] = k; jono[b++] = i + 1; }
      if (i >= w && lab[i - w] < 0 && vapaa[i - w]) { lab[i - w] = k; jono[b++] = i - w; }
      if (i + w < w * h && lab[i + w] < 0 && vapaa[i + w]) { lab[i + w] = k; jono[b++] = i + w; }
    }
    const kartta = { avain, w, h, lab, tilat };
    if (planId) tilaKartat.set(planId, kartta);
    return kartta;
  }
  function tilaKuvasta(kerrosId, p, img, planId) {
    const m = tilaKartta(kerrosId, img, planId);
    if (!m) return null;
    const { w, h, lab, tilat } = m, sx = Math.round(p.x * (w - 1)), sy = Math.round(p.y * (h - 1));
    if (lab[sy * w + sx] >= 0) return tilat[lab[sy * w + sx]];
    // Viivan päällä tai suljetun kalusteen sisällä: lähin tilaan kuuluva kohta (enintään 2 % kuvan leveydestä)
    const rmax = Math.max(6, Math.round(Math.max(w, h) * 0.02));
    let paras = null, pd = Infinity;
    for (let y = Math.max(0, sy - rmax); y <= Math.min(h - 1, sy + rmax); y++)
      for (let x = Math.max(0, sx - rmax); x <= Math.min(w - 1, sx + rmax); x++) {
        const k = lab[y * w + x];
        if (k < 0) continue;
        const dd = (x - sx) * (x - sx) + (y - sy) * (y - sy);
        if (dd < pd && dd <= rmax * rmax) { pd = dd; paras = k; }
      }
    return paras === null ? null : tilat[paras];
  }
  /* Lasketaan tilakartta valmiiksi, kun pohjakuva on näkyvissä, jotta ensimmäinen napautus on heti valmis */
  function esilaskeTilat(kerrosId, img) {
    const ker = Model.kerros(kerrosId);
    if (!img || !ker) return;
    const tee = () => setTimeout(() => { try { if (img.isConnected) tilaKartta(kerrosId, img, ker.planId); } catch (e) { /* napautus laskee uudelleen */ } }, 300);
    if (img.complete && img.naturalWidth) tee(); else img.addEventListener("load", tee, { once: true });
  }
  /* Tila napautuskohdassa. opts.pin = napautetun tilamerkin tila (merkki voi ulottua naapuritilan puolelle,
     joten tilan alue voittaa sen). img = näkyvä pohjakuva, planId välimuistia varten. */
  function tilaKohdassa(kerrosId, p, img, opts) {
    opts = opts || {};
    if (!p) return null;
    const alue = tilaPisteessa(kerrosId, p);
    if (alue) return alue;
    // Tilakartta ennen merkkiä: merkki on sormen kokoinen ja voi ulottua seinän yli naapuritilaan
    const ker = Model.kerros(kerrosId), kuvasta = tilaKuvasta(kerrosId, p, img, ker && ker.planId);
    if (kuvasta) return kuvasta;
    if (opts.pin) return Model.tila(opts.pin) || null;
    return kasinTilaLahella(kerrosId, p);   // K4.3: käsin lisätyn tilan ympäristö kuuluu tilaan
  }

  /* opts: noPart (ei rakenneosaa), title, hint, mirExcept (mittalaite, jonka vanha merkki piilotetaan) */
  function locationSheet(sij, onDone, opts) {
    opts = opts || {};
    const k = S.kohde;
    const s = JSON.parse(JSON.stringify(sij || {}));
    if (!s.kerrosId && k.kerrokset[0]) s.kerrosId = k.kerrokset[0].id;
    let showAll = false, query = "", zoomApi = null, focusNext = !!s.tilaId;

    const ref = sheet("<div data-body></div>", null, { onClose: () => { if (opts.onClose) opts.onClose(); } });
    const el = ref.el;
    const roomChip = (t) => '<button class="chip" data-t="' + t.id + '" aria-pressed="' + (t.id === s.tilaId) + '">' + esc(Model.tilaNimi(t)) +
      (t.kerrosId !== s.kerrosId && k.kerrokset.length > 1 ? ' <span class="mp-tag">' + esc((Model.kerros(t.kerrosId) || {}).nimi || "") + "</span>" : "") + "</button>";

    function paintResults() {
      const box = el.querySelector("[data-res]");
      if (!box) return;
      if (!query.trim()) { box.innerHTML = ""; return; }
      const res = searchRooms(query, 8);
      box.innerHTML = '<div class="chips" style="margin-top:8px">' + res.map(roomChip).join("") +
        '<button class="chip" data-a="addRoom">+ Uusi tila' + (res.length ? "" : " “" + esc(query.trim()) + "”") + "</button></div>";
    }

    async function paint() {
      const kerros = Model.kerros(s.kerrosId);
      if (kerros && kerros.planId) await Model.ensureUrls([kerros.planId]);
      const rooms = k.tilat.filter((t) => t.kerrosId === s.kerrosId);
      const cur = s.tilaId && Model.tila(s.tilaId);
      const recent = recentRooms(6).filter((t) => !cur || t.id !== cur.id).slice(0, 4);
      const seurOn = !!(window.Paikannus && opts.paikannus !== false && Paikannus.nakyma());
      const ehdotus = cur && opts.ehdotus && cur.id === (sij || {}).tilaId;
      /* Järjestys (v46): haku, pohjakuva ja seurannan piste, viimeksi käytetyt, kerros. Koko tilalista vasta pyynnöstä. */
      el.querySelector("[data-body]").innerHTML =
        '<div class="loc-head"><h3 style="margin:0">' + esc(opts.title || "Sijainti") + '</h3><span class="loc-cur' + (cur ? "" : " missing") + '">' + icon("pin") +
          esc(cur ? Model.tilaNimi(cur) : "Tila valitsematta") + (ehdotus ? ' <small class="loc-ehd">ehdotus</small>' : "") + "</span></div>" +
        '<label class="mp-search" style="margin:10px 0 0">' + icon("list") +
          '<input type="search" data-q value="' + esc(query) + '" placeholder="Hae tila: A101, wc, keittiö…" aria-label="Hae tila" autocomplete="off"></label>' +
        '<div data-res></div>' +
        (kerros && kerros.planId
          ? '<div class="sect"><span class="label">' + esc(opts.hint || "Napauta tilaa pohjakuvassa") + '</span>' + (seurOn ? '<div class="pf-info" data-pfinfo></div>' : "") +
              '<div class="plan-wrap placing" data-plan><img src="' + Model.url(kerros.planId) + '" alt="" draggable="false">' + (seurOn ? '<canvas class="pf-layer" data-pf></canvas>' : "") +
              pinsHtml(kerros.id, { dim: true, except: "__none__", sel: s.tilaId, mirExcept: opts.mirExcept }) +
              (s.piste && s.piste.x != null ? '<span class="pin newpin" style="left:' + (s.piste.x * 100) + "%;top:" + (s.piste.y * 100) + '%"></span>' : "") + "</div>" +
              (s.piste ? '<button class="link" data-a="clearPt">Poista merkitty kohta</button>' : "") + "</div>"
          : "") +
        (recent.length ? '<div class="sect"><span class="label">Viimeksi käytetyt</span><div class="chips">' + recent.map(roomChip).join("") + "</div></div>" : "") +
        (k.kerrokset.length > 1 || !k.kerrokset.length ? '<div class="sect"><span class="label">Kerros</span><div class="chips">' +
          k.kerrokset.map((e) => '<button class="chip" data-k="' + e.id + '" aria-pressed="' + (e.id === s.kerrosId) + '">' + esc(e.nimi) + "</button>").join("") +
          '<button class="chip" data-a="addFloor">+ Kerros</button></div></div>' : "") +
        (kerros && (showAll || !kerros.planId)
          ? '<div class="sect"><span class="label">Kaikki tilat' + (k.kerrokset.length > 1 ? " · " + esc(kerros.nimi) : "") + "</span><div class=\"chips\">" +
            rooms.map(roomChip).join("") + '<button class="chip" data-a="addRoom">+ Uusi tila</button></div></div>'
          : kerros ? '<button class="link" data-a="all" style="margin-top:10px">Näytä kaikki ' + rooms.length + " tilaa listana</button>" : "") +
        (opts.noPart ? "" : '<div class="sect"><span class="label">Rakenneosa (valinnainen)</span><div class="chips">' +
          M.RAKENNEOSAT.map((r) => '<button class="chip" data-r="' + esc(r) + '" aria-pressed="' + (r === s.rakenneosa) + '">' + esc(r) + "</button>").join("") + "</div></div>") +
        '<div class="row-btns"><button class="btn" data-a="cancel">Peruuta</button><button class="btn btn-primary" data-a="ok">Valmis</button></div>';
      paintResults();
      const qi = el.querySelector("[data-q]");
      qi.addEventListener("input", () => { query = qi.value; paintResults(); });
      zoomApi = kerros && kerros.planId ? Zoom.attach(el.querySelector("[data-plan]"), "loc:" + kerros.id, { kerros: kerros.id }) : null;
      if (zoomApi && focusNext && cur && cur.pos && cur.kerrosId === s.kerrosId) zoomApi.focus(cur.pos.x, cur.pos.y, 3);
      focusNext = false;
      piirraSeuranta();
    }

    /* Tilaseuranta reaaliajassa: partikkelipilvi (sininen) ja arvioitu sijainti pohjakuvalla, päivitys kerran sekunnissa */
    function piirraSeuranta() {
      const cv = el.querySelector("[data-pf]"), info = el.querySelector("[data-pfinfo]");
      if (!cv || !window.Paikannus) return;
      const n = Paikannus.nakyma(400), img = el.querySelector("[data-plan] img");
      if (info) {
        const tx = !n ? "Seuranta ei ole käynnissä" :
          "Seuranta" + (n.tila ? ": " + Model.tilaNimi(n.tila) + " (" + Math.round(n.p * 100) + " %)" : "") + " · " + n.askeleet + " askelta" + (n.data ? "" : " · ei anturidataa");
        info.innerHTML = '<span class="dot"></span>' + esc(tx); info.classList.toggle("off", !n || !n.data);
      }
      const w = img.clientWidth, hh = img.clientHeight, dpr = window.devicePixelRatio || 1;
      if (!w || !hh) return;
      if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hh * dpr); }
      const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, hh);
      if (!n || n.kerrosId !== s.kerrosId) return;
      c.fillStyle = "rgba(26,115,232,.35)";
      n.pts.forEach((p) => { c.beginPath(); c.arc(p[0] * w, p[1] * hh, 1.6, 0, 6.2832); c.fill(); });
      const ex = n.est.x * w, ey = n.est.y * hh;
      c.beginPath(); c.arc(ex, ey, 11, 0, 6.2832); c.fillStyle = "rgba(26,115,232,.18)"; c.fill();
      c.beginPath(); c.arc(ex, ey, 6, 0, 6.2832); c.fillStyle = "#1a73e8"; c.fill(); c.lineWidth = 2; c.strokeStyle = "#fff"; c.stroke();
    }
    const pfAjastin = setInterval(() => { if (!el.isConnected) { clearInterval(pfAjastin); return; } piirraSeuranta(); }, 1000);

    el.addEventListener("click", async (e) => {
      if (e.target.closest(".zctl")) return;
      const plan = e.target.closest("[data-plan]");
      if (plan) {
        const p = relPos(e, plan.querySelector("img"));
        s.piste = { x: p.x, y: p.y };
        // Tilan merkin napautus valitsee tilan; muuten lähin tilamerkki, jos tila on vielä valitsematta
        // Mikä tahansa kohta tilassa: alue, tilan merkki tai pohjakuvasta seiniä myöten lähin tilan nimi (K3.11)
        const rp = e.target.closest("[data-room]"), osui = tilaKohdassa(s.kerrosId, p, plan.querySelector("img"), { pin: rp && rp.dataset.room });
        if (osui) s.tilaId = osui.id;
        else {
          const kk = Model.kerros(s.kerrosId), near = k.tilat.filter((t) => t.kerrosId === s.kerrosId && t.pos)
            .map((t) => ({ t, d: Math.hypot(t.pos.x - p.x, (t.pos.y - p.y) * ((kk && kk.h && kk.w) ? kk.h / kk.w : 1)) })).sort((a, b) => a.d - b.d);
          if (!s.tilaId) {
            // Kohta tunnistamattomassa tilassa tai merkintöjen ulkopuolella: kysytään heti, mikä tila on
            paint();
            el.parentNode.style.display = "none";
            const t = await kysyTila(p, s.kerrosId, near.slice(0, 4).map((x) => x.t));
            el.parentNode.style.display = "";
            if (t) s.tilaId = t.id;
          }
        }
        paint(); return;
      }
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.k) {
        if (s.kerrosId !== b.dataset.k) { s.kerrosId = b.dataset.k; s.tilaId = null; s.piste = null; }
      } else if (b.dataset.t) {
        const t = Model.tila(b.dataset.t);
        if (s.tilaId === t.id) { s.tilaId = null; }
        else {
          if (t.kerrosId !== s.kerrosId) { s.kerrosId = t.kerrosId; s.piste = null; }
          else if (s.piste && s.tilaId && s.tilaId !== t.id) s.piste = null;   // K3.16: edellisen tilan kohta ei osu uuteen tilaan
          s.tilaId = t.id; focusNext = true; query = "";
        }
      } else if (b.dataset.r) {
        s.rakenneosa = s.rakenneosa === b.dataset.r ? null : b.dataset.r;
      } else if (b.dataset.a === "addFloor") {
        el.parentNode.style.display = "none";
        const f = await addFloor();
        el.parentNode.style.display = "";
        if (f) { s.kerrosId = f.id; s.tilaId = null; s.piste = null; }
      } else if (b.dataset.a === "addRoom") {
        el.parentNode.style.display = "none";
        const t = await roomSheet(query.trim() && !searchRooms(query, 1).length ? { id: DB.uid("t_"), tunnus: "", nimi: query.trim().charAt(0).toUpperCase() + query.trim().slice(1), kerrosId: s.kerrosId, pos: null, merkinta: null, __new: true } : null, s.kerrosId);
        el.parentNode.style.display = "";
        if (t) { s.tilaId = t.id; query = ""; }
      } else if (b.dataset.a === "all") { showAll = true; }
      else if (b.dataset.a === "clearPt") { s.piste = null; }
      else if (b.dataset.a === "cancel") { ref.close(); return; }
      else if (b.dataset.a === "ok") {
        // Tutkijan valitsema tila kiinnittää tilaseurannan (ei vanhojen havaintojen muokkauksessa)
        if (s.tilaId && (s.tilaId !== (sij || {}).tilaId || opts.ehdotus) && window.Paikannus && opts.paikannus !== false) Paikannus.kiinnita(s.tilaId);
        ref.close(); onDone(s); return;
      }
      paint();
    });
    paint();
  }

  /* K3.10: tutkimuksen rajaus. Valitaan tilat, jotka kuuluvat tutkimukseen; muut merkitään "Ei kuulu
     tutkimukseen" (raportissa rajauksena, Viimeistele ei kysy niitä). Toimii myös ilman lähtötietopakettia. */
  function rajaus() {
    const k = S.kohde;
    if (!k || !k.tilat.length) return Promise.resolve(false);
    const kerrokset = (k.kerrokset || []).map((e) => e.id).concat([null]);
    const ryhma = (kid) => k.tilat.filter((t) => (t.kerrosId || null) === kid || (kid === null && !Model.kerros(t.kerrosId)))
      .sort((a, b) => String(a.tunnus || a.nimi || "").localeCompare(String(b.tunnus || b.nimi || ""), "fi", { numeric: true }));
    const rivi = (t) => {
      const obs = S.havainnot.some((h) => h.sijainti && h.sijainti.tilaId === t.id);
      const st = Model.tilaStatus(t);
      return '<label class="raj-rivi"><input type="checkbox" data-t="' + t.id + '"' + (st !== "rajattu" ? " checked" : "") + (obs ? " disabled" : "") + ">" +
        "<span>" + esc(Model.tilaNimi(t)) + (obs ? ' <small class="hint">kirjauksia</small>' : st === "ei_paasya" ? ' <small class="hint">ei pääsyä</small>' : "") + "</span></label>";
    };
    return new Promise((resolve) => {
      sheet("<h3>Tutkimuksen rajaus</h3><p class=\"hint\" style=\"margin-top:-4px\">Valitse tilat, jotka kuuluvat tutkimukseen. Muut merkitään: ei kuulu tutkimukseen (raportissa rajauksena). Tila, jossa on kirjauksia, kuuluu aina tutkimukseen.</p>" +
        '<div class="row-btns" style="margin:0 0 8px"><button type="button" class="btn btn-sm" data-r="kaikki">Kaikki</button><button type="button" class="btn btn-sm" data-r="ei">Ei mitään</button></div>' +
        '<div class="raj-lista">' + kerrokset.map((kid) => {
          const ts = ryhma(kid); if (!ts.length) return "";
          const e = kid && Model.kerros(kid);
          return (kerrokset.length > 2 || !e ? '<div class="label" style="margin:10px 0 4px">' + esc(e ? e.nimi : "Muut tilat") + "</div>" : "") + ts.map(rivi).join("");
        }).join("") + "</div>" +
        '<div class="row-btns"><button type="button" class="btn" data-v="0">Peruuta</button><button type="button" class="btn btn-primary" data-v="1">Tallenna</button></div>',
        (el, close) => {
          el.querySelectorAll("[data-r]").forEach((b) => b.addEventListener("click", () => {
            el.querySelectorAll("input[data-t]:not([disabled])").forEach((i) => { i.checked = b.dataset.r === "kaikki"; });
          }));
          el.querySelectorAll("[data-v]").forEach((b) => b.addEventListener("click", async () => {
            if (b.dataset.v !== "1") return close(false);
            let pois = 0;
            el.querySelectorAll("input[data-t]").forEach((i) => {
              const t = Model.tila(i.dataset.t); if (!t) return;
              const rajattu = t.merkinta && t.merkinta.tila === "rajattu";
              if (!i.checked && !i.disabled) { if (!t.merkinta || rajattu) { t.merkinta = { tila: "rajattu", syy: "Ei kuulu tutkimukseen", aika: Date.now() }; pois++; } }
              else if (rajattu) t.merkinta = null;
            });
            await Model.saveKohde();
            close(true);
            toast(pois ? pois + (pois === 1 ? " tila rajattu pois tutkimuksesta" : " tilaa rajattu pois tutkimuksesta") : "Kaikki tilat kuuluvat tutkimukseen");
            App.render();
          }));
        },
        { onClose: (v) => resolve(v === true) });
    });
  }

  window.Plan = { kaannaPohja, kysyAsento, yhdistaTila, rajaus, merkitse, merkinnatSvg, MW, tilaPisteessa, tilaKohdassa, esilaskeTilat, sisalla, view, locationSheet, kysyTila, luoTila, asetaPohja, detectRooms, searchRooms, recentRooms, roomActions, pinsHtml, detectRooms, reviewRooms, confirmRoom };
})();
