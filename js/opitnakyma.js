/* =========================================================================
   opitnakyma.js – Yhteiset opit (#/opit, K3.12)

   Kuka on opettanut mitä, tarkistettavat opit ja piilotukset. Mitään ei poisteta:
   piilotus on tiimin yhteinen merkintä, jonka voi palauttaa. Omat opit voi aina
   piilottaa; muiden oppeja hallitsee pääkäyttäjä (KS_CONFIG.paakayttajat, tyhjä = kaikki).
   ========================================================================= */
(function () {
  "use strict";
  const { esc, icon, toast, confirmSheet } = UI;
  const LAJI = { kuva: "Kuvat", sana: "Sanelut", tila: "Tilalyhenteet", taito: "Taidot", sanasto: "Sanasto" };
  const pvm = (t) => (t ? new Date(t).toLocaleDateString("fi-FI", { day: "numeric", month: "numeric", year: "numeric" }) : "");
  const menNimi = (id) => (id === "seuranta" ? "Mittalaite (olosuhdeseuranta)" : (M.menetelma(id) || {}).nimi || id);
  const urlit = [];

  function kuvaus(r) {
    const d = r.data || {};
    if (r.laji === "kuva") return menNimi(d.m);
    if (r.laji === "sana") return menNimi(d.m) + (d.w >= 2 ? " (valittu itse)" : "");
    if (r.laji === "tila") return d.k + " = " + (d.nimi || "ei tila") + " · " + (d.ok || 0) + " vahvistusta" + (d.ei ? ", " + d.ei + " hylkäystä" : "");
    if (r.laji === "taito") {
      const t = d.taito || {}, nimi = t.id === (window.Taidot && Taidot.OMAT) ? "Omat opit (lyhenteet ja puhekomennot)" : t.nimi || "Nimetön taito";
      let kuv = []; try { kuv = window.Taidot ? Taidot.kuvaus(Taidot.tyhja(t)).slice(1, 3) : []; } catch (e) { /* ohita */ }
      return nimi + (t.paalla === false ? " (tekijä kytki pois)" : "") + (kuv.length ? " · " + kuv.join(" · ") : "");
    }
    if (r.laji === "sanasto") {
      const l = (d.lisatyt || []).slice(0, 4).join(", "), p = (d.poistetut || []).slice(0, 3).join(", ");
      return (d.otsikko || d.key) + ": " + [l && "+ " + l + ((d.lisatyt || []).length > 4 ? " …" : ""), p && "− " + p + ((d.poistetut || []).length > 3 ? " …" : "")].filter(Boolean).join(" ");
    }
    return "";
  }
  function lahde(r) {
    const d = r.data || {};
    return [d.kuka, pvm(d.aika), d.kohde, d.nro ? "H" + String(d.nro).padStart(2, "0") : ""].filter(Boolean).join(" · ");
  }

  /* Pikkukuva: puhelimesta tai pilvestä (kuva on kohteen kansiossa) */
  async function pikkukuva(el, r) {
    const d = r.data || {};
    try {
      let f = d.kuvaId ? await DB.get("tiedostot", d.kuvaId) : null;
      if (!(f && f.blob) && d.kohdeId && window.Cloud && Cloud.kirjautunut && Cloud.palvelu && navigator.onLine) {
        const b = await Cloud.palvelu.haeTiedosto(d.kohdeId, d.kansio || null, d.kuvaId + ".jpg");
        if (b) f = { blob: b };
      }
      if (!(f && f.blob)) { el.textContent = "ei kuvaa"; return; }
      const u = URL.createObjectURL(f.blob); urlit.push(u);
      el.innerHTML = '<img src="' + u + '" alt="">';
    } catch (e) { el.textContent = "ei kuvaa"; }
  }

  async function view(q) {
    q = q || {};
    await Opit.lataa();
    const root = document.getElementById("app");
    const laji = LAJI[q.laji] ? q.laji : "kuva";
    const yv = Opit.yhteenveto(), tark = Opit.tarkistettavat(), kaikki = Opit.kaikki();
    const tekijat = Object.values(yv.tekijat).sort((a, b) => b.viimeksi - a.viimeksi);
    const yht = yv.kuva + yv.sana + yv.tila + yv.taito + yv.sanasto;
    const pilvi = window.Cloud && Cloud.enabled;
    const avain = (r) => r.laji + ":" + r.id;

    // Tila ja siirto
    let html = '<section class="card"><div class="card-b">' +
      '<p style="margin:0 0 8px">Kaikki opettavat samaa Kirjuria: kuvat, sanelut ja tilalyhenteet vahvistetuista kirjauksista sekä taidot ja sanasto. Väärin opetetun voi piilottaa, ja piilotuksen voi perua.</p>' +
      (!Opit.paalla() ? '<div class="alert">' + icon("alert") + "<div>Yhteiset opit ovat pois päältä tässä puhelimessa (Asetukset → Lisäasetukset). Omia oppeja ei jaeta, eikä muiden oppeja käytetä.</div></div>" : "") +
      (pilvi ? '<p class="hint" style="margin:0">Opit kulkevat tiimille SharePointin kautta' + (Opit.kaikki().length ? "" : " heti, kun ensimmäinen kirjaus vahvistetaan") + ".</p>"
        : '<p class="hint" style="margin:0 0 10px">Pilvi ei ole vielä käytössä, joten opit siirretään tiedostona: vie omat ja muiden opit tiedostoon ja tuo ne toiseen puhelimeen.</p>' +
          '<div class="row-btns"><button class="btn" data-a="vie">' + icon("upload") + "Vie opit</button><button class=\"btn\" data-a=\"tuo\">" + icon("list") + "Tuo opit</button></div>") +
      (Opit.paakayttaja() ? "" : '<p class="hint" style="margin:10px 0 0">Voit piilottaa omia oppejasi. Muiden oppeja hallitsee pääkäyttäjä.</p>') +
      "</div></section>";

    // Tarkistettavat
    const tarkRivit = kaikki.filter((r) => tark.has(avain(r)));
    if (tarkRivit.length) {
      html += '<section class="card"><div class="card-h"><h2>Tarkistettavat</h2><span class="meta">' + tarkRivit.length + "</span></div><div class=\"card-b\">" +
        '<p class="hint" style="margin:0 0 10px">Kuva muistuttaa selvästi muiden toisella menetelmällä opettamia kuvia. Sitä ei käytetä muissa puhelimissa, ennen kuin joku hyväksyy sen.</p>' +
        tarkRivit.map((r) => '<div class="op-rivi"><div class="op-kuva" data-kuva="' + esc(avain(r)) + '"></div><div class="grow"><div class="t">' + esc(kuvaus(r)) + '</div><div class="s">' + esc(lahde(r)) + "</div></div>" +
          (Opit.saaHallita(r) || Opit.paakayttaja() ? '<div class="op-nap"><button class="btn btn-sm" data-hyv="' + esc(avain(r)) + '">Hyväksy</button><button class="btn btn-sm" data-piilo="' + esc(avain(r)) + '">Piilota</button></div>' : "") + "</div>").join("") +
        "</div></section>";
    }

    // Tutkijat
    html += '<section class="card"><div class="card-h"><h2>Opettajat</h2><span class="meta">' + tekijat.length + "</span></div><div class=\"card-b\">" +
      (tekijat.length ? tekijat.map((t) => {
        const oma = t.kukaId === Opit.mina().kukaId;
        return '<div class="op-rivi"><div class="grow"><div class="t">' + esc(t.kuka || "Tuntematon") + (oma ? " (sinä)" : "") + '</div><div class="s">' +
          esc([t.kuva && t.kuva + " kuvaa", t.sana && t.sana + " sanelua", t.tila && t.tila + " tilalyhennettä", t.taito && t.taito + " taitoa", t.sanasto && t.sanasto + " sanastomuutosta"].filter(Boolean).join(" · ") + " · viimeksi " + pvm(t.viimeksi)) + "</div></div>" +
          (oma || Opit.paakayttaja() ? '<button class="btn btn-sm" data-tekija="' + esc(t.kukaId) + '">Piilota…</button>' : "") + "</div>";
      }).join("") : '<p class="hint" style="margin:0">Ei vielä oppeja. Kirjuri oppii, kun kirjaus vahvistetaan.</p>') +
      "</div></section>";

    // Opit lajeittain
    const lista = kaikki.filter((r) => r.laji === laji && !r.deleted && r.data).sort((a, b) => (b.data.aika || 0) - (a.data.aika || 0));
    html += '<section class="card"><div class="card-h"><h2>Opit</h2><span class="meta">' + yht + " oppia" + (yv.piilotettuja ? " · " + yv.piilotettuja + " piilotettu" : "") + "</span></div><div class=\"card-b\">" +
      '<div class="op-seg">' + Object.entries(LAJI).map(([k, n]) => '<button data-laji="' + k + '" aria-pressed="' + (k === laji) + '">' + n + " " + (yv[k] || 0) + "</button>").join("") + "</div>" +
      (lista.length ? lista.slice(0, 60).map((r) => {
        const p = Opit.piilotettu(r), t = tark.has(avain(r));
        const voi = Opit.saaHallita(r);
        return '<div class="op-rivi' + (p ? " op-pois" : "") + '">' + (r.laji === "kuva" ? '<div class="op-kuva" data-kuva="' + esc(avain(r)) + '"></div>' : "") +
          '<div class="grow"><div class="t">' + esc(kuvaus(r)) + (t ? ' <span class="op-merkki">tarkistettava</span>' : "") + '</div><div class="s">' + esc(lahde(r)) +
          (p ? "<br>Piilotettu " + esc(pvm(p.data.aika)) + " (" + esc(p.data.kuka || "") + ")" + (p.data.syy ? ": " + esc(p.data.syy) : "") : "") + "</div></div>" +
          (r.laji === "sana" && r.data.kohdeId && r.data.havaintoId ? '<button class="btn btn-sm" data-avaa="' + esc(r.data.kohdeId + "|" + r.data.havaintoId) + '">Kirjaus</button>' : "") +
          (p ? ((p.data.kohde && p.data.kohde.oppi) && (Opit.paakayttaja() || p.data.kukaId === Opit.mina().kukaId) ? '<button class="btn btn-sm" data-palauta="' + esc(p.id) + '">Palauta</button>' : "")
             : voi ? '<button class="btn btn-sm" data-piilo="' + esc(avain(r)) + '">Piilota</button>' : "") + "</div>";
      }).join("") + (lista.length > 60 ? '<p class="hint">Näytetään 60 uusinta.</p>' : "") : '<p class="hint" style="margin:0">Ei oppeja.</p>') +
      "</div></section>";

    // Tutkijan oppien piilotukset (yhden opin piilotus palautetaan opin rivillä)
    const pt = Opit.piilotukset().filter((p) => p.data.kohde && p.data.kohde.kukaId);
    if (pt.length) {
      html += '<section class="card"><div class="card-h"><h2>Piilotetut opettajan opit</h2></div><div class="card-b">' +
        pt.map((p) => { const k = p.data.kohde, n = (yv.tekijat[k.kukaId] || {}).kuka || (kaikki.find((r) => r.data && r.data.kukaId === k.kukaId) || { data: {} }).data.kuka || "Tuntematon";
          return '<div class="op-rivi"><div class="grow"><div class="t">' + esc(n) + ": " + esc(k.alku ? "opit " + pvm(k.alku) + " alkaen" : "kaikki opit") + '</div><div class="s">Piilotti ' + esc(p.data.kuka || "") + " " + esc(pvm(p.data.aika)) + (p.data.syy ? ": " + esc(p.data.syy) : "") + "</div></div>" +
            (Opit.paakayttaja() || p.data.kukaId === Opit.mina().kukaId ? '<button class="btn btn-sm" data-palauta="' + esc(p.id) + '">Palauta</button>' : "") + "</div>"; }).join("") +
        "</div></section>";
    }

    root.innerHTML = App.topbar({ title: "Yhteiset opit", sub: yht + " oppia · " + tekijat.length + " opettajaa", back: App.paluu("#/asetukset") }) + '<main class="view no-nav">' + html + "</main>";
    root.querySelectorAll("[data-kuva]").forEach((el) => { const r = kaikki.find((x) => avain(x) === el.dataset.kuva); if (r) pikkukuva(el, r); });

    const uudelleen = () => { const y = window.scrollY; view(q).then(() => window.scrollTo(0, y)); };
    root.onclick = async (e) => {
      const b = e.target.closest("button,[data-laji]");
      if (!b) return;
      if (b.dataset.laji) { location.hash = "#/opit?laji=" + b.dataset.laji; return; }
      if (b.dataset.hyv) { await Opit.hyvaksy(b.dataset.hyv); toast("Hyväksytty käyttöön"); uudelleen(); return; }
      if (b.dataset.piilo) {
        const r = kaikki.find((x) => avain(x) === b.dataset.piilo);
        const syy = await UI.promptSheet({ title: "Piilotetaanko oppi?", text: kuvaus(r) + " · " + lahde(r) + ". Oppia ei käytetä kenenkään puhelimessa. Piilotuksen voi perua.", label: "Syy (valinnainen)", value: "", ok: "Piilota" });
        if (syy === null || syy === undefined) return;
        await Opit.piilota({ oppi: b.dataset.piilo }, syy); toast("Oppi piilotettu"); uudelleen(); return;
      }
      if (b.dataset.palauta) { await Opit.palauta(b.dataset.palauta); toast("Palautettu käyttöön"); uudelleen(); return; }
      if (b.dataset.tekija) {
        const t = yv.tekijat[b.dataset.tekija] || {};
        UI.sheet("<h3>Piilota opettajan " + esc(t.kuka || "") + " opit</h3><p>Opit eivät ole käytössä missään puhelimessa, ennen kuin piilotus perutaan.</p>" +
          '<label class="field"><span>Mistä päivästä alkaen (tyhjä = kaikki)</span><input type="date" data-alku></label>' +
          '<label class="field"><span>Syy (valinnainen)</span><input type="text" data-syy></label>' +
          '<div class="row-btns"><button class="btn" data-v="0">Peruuta</button><button class="btn btn-primary" data-v="1">Piilota</button></div>',
        (el, close) => el.querySelectorAll("[data-v]").forEach((x) => x.addEventListener("click", async () => {
          if (x.dataset.v !== "1") return close();
          const a = el.querySelector("[data-alku]").value, syy = el.querySelector("[data-syy]").value.trim();
          await Opit.piilota(Object.assign({ kukaId: b.dataset.tekija }, a ? { alku: new Date(a + "T00:00").getTime() } : {}), syy);
          close(); toast("Opit piilotettu"); uudelleen();
        })));
        return;
      }
      if (b.dataset.avaa) {
        const [kid, hid] = b.dataset.avaa.split("|");
        if (await DB.get("kohteet", kid)) location.hash = "#/k/" + kid + "/h/" + hid; else toast("Kohde ei ole tässä puhelimessa", 3000);
        return;
      }
      if (b.dataset.a === "vie") {
        const json = JSON.stringify(await Opit.vie());
        const name = "kirjuri-opit_" + new Date().toISOString().slice(0, 10) + ".json";
        const file = new File([json], name, { type: "application/json" });
        if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
          try { await navigator.share({ files: [file], title: name }); return; } catch (err) { if (err && err.name === "AbortError") return; }
        }
        const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = name;
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        toast("Opit tallennettu: " + name, 3000);
        return;
      }
      if (b.dataset.a === "tuo") {
        const f = (await UI.pickFile(".json,application/json", false))[0];
        if (!f) return;
        try {
          const n = await Opit.tuo(JSON.parse(await f.text()));
          toast(n ? n + " oppia tuotu" : "Ei uusia oppeja", 3000); uudelleen();
        } catch (err) { toast(err.message || "Tiedostoa ei voitu lukea", 4000); }
      }
    };
    App.S.cleanup = () => { root.onclick = null; urlit.splice(0).forEach((u) => URL.revokeObjectURL(u)); };
  }

  window.OpitNakyma = { view };
})();
