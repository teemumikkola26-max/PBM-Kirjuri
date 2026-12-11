/* =========================================================================
   purku.js – K5: Purku (entinen Viimeistely)

   Teemu 10.12.2026 (Sodankylä): kohteessa on kiire ja tilaaja kyselee koko ajan, joten kirjauksiin jää
   pelkkiä kuvia. Kirjauksen voi edelleen tehdä valmiiksi kentällä, mutta kesken jääneet täydennetään
   jälkikäteen tässä näkymässä (autossa tai toimistolla):
     - kirjaukset kortteina: kuvat, menetelmä (ehdotus lukemista), puuttuvat lukemat, kuvaus
     - ⋯-valikko: jaa kahdeksi, yhdistä edelliseen / takaisin, avaa koko kirjaus, valmis
     - Kumoa jokaisen jaon, yhdistämisen ja valmiiksi merkinnän jälkeen (6 s)
     - Tilaaja kertoi (Kuultua) ja olosuhdeseurannan laitteet omina kortteinaan
   Muut tarkistukset (perustiedot, suunnitelma, tilat, kuntoarvio …) tulevat Check-moduulista.
   ========================================================================= */
(function () {
  "use strict";
  const { icon, esc, toast, nro } = UI;
  const { S, Model } = App;

  let jakoId = null;          // kirjaus, jota jaetaan (napautetaan kuvaa, josta uusi alkaa)
  let kumoa = null;           // { teksti, havainnot: [kopio], olemassa: Set, aika }
  let kumoaAjastin = null;
  const auki = new Set();
  const aset = (k, d) => (window.Asetukset ? Asetukset.get(k) : d);   // K5.1     // valmiit kortit, jotka on avattu muokattaviksi tässä näkymässä

  const YKS = ["% RH", "°C", "paino-%", "Pa", "digit"];
  const YKS_MENETELMA = { "Pa": "paine", "paino-%": "puukosteus", "digit": "pintakosteus" };
  const klo = (t) => { const d = new Date(t); return d.getHours() + "." + String(d.getMinutes()).padStart(2, "0"); };
  const valmis = (h) => !!h.valmis && !Check.purkuPuutteet(h).length;

  async function valmistele() {
    const ids = [];
    S.havainnot.forEach((h) => h.kuvat.forEach((id) => ids.push(id)));
    (S.kohde.seuranta || []).forEach((x) => (x.kuvat || []).slice(0, 1).forEach((id) => ids.push(id)));
    await Model.ensureUrls(ids);
  }

  /* ---------- Piirto ---------- */
  function menetelmaEhdotukset(h) {
    let e = [];
    (h.lukemat || []).forEach((l) => { if (YKS_MENETELMA[l.yks]) e.push(YKS_MENETELMA[l.yks]); if (l.yks === "% RH") e.push("rh", "hetkkost", "sisailma"); });
    if (window.Auto && Auto.ehdotus) Auto.ehdotus(h).forEach((x) => e.push(x.id));
    e = [h.menetelma].concat(e, ["aisti", "avaus"]);
    return e.filter((x, i, a) => x && a.indexOf(x) === i && M.MENETELMAT.some((m) => m.id === x && !m.piilotettu)).slice(0, 5);
  }
  function kortti(h) {
    const pu = Check.purkuPuutteet(h), ok = valmis(h), t = Model.tila(h.sijainti.tilaId);
    const arvio = !!(h.kaOsa || h.akkOsa);
    const kompakti = ok && !auki.has(h.id) && jakoId !== h.id;
    const lukemat = h.lukemat || [];
    const emo = h.emo && Model.havainto(h.emo);
    const pari = h.jaettu && Model.havainto(h.jaettu.pari);
    const kuvat = h.kuvat.map((id, i) => {
      const l = lukemat.find((x) => x.kuva === id);
      const tag = l ? '<span class="pk-tg' + (l.arvo != null && l.arvo !== "" ? "" : l.eiLuettavissa ? " ei" : " puuttuu") + '">' + esc(l.arvo != null && l.arvo !== "" ? String(l.arvo).replace(".", ",") + (l.yks ? " " + l.yks : "") : l.eiLuettavissa ? "ei näy" : "lukema?") + "</span>" : "";
      return '<button class="pk-kuva" data-pk="kuva" data-id="' + h.id + '" data-i="' + i + '"' + (jakoId === h.id && i === 0 ? " disabled" : "") + '><img src="' + Model.url(id) + '" alt="Kuva ' + (i + 1) + '">' + tag + "</button>";
    }).join("");
    const m = h.menetelma ? M.menetelma(h.menetelma) : null;
    let html = '<article class="pk-kortti' + (ok ? " valmis" : "") + (jakoId === h.id ? " jako" : "") + (kompakti ? " kompakti" : "") + '" data-hid="' + h.id + '">' +
      '<div class="pk-hd"><span class="pk-nro">' + esc(nro(h)) + "</span>" +
      '<div class="pk-ti"><b>' + esc(t ? Model.tilaNimi(t) : "Tila valitsematta") + "</b><small>" + esc([klo(h.created), h.kuvat.length + (h.kuvat.length === 1 ? " kuva" : " kuvaa"), m && h.menetelma !== "aisti" ? m.nimi + (h.kentat && h.kentat.tunnus ? " " + h.kentat.tunnus : "") : "", emo ? "osa kirjausta " + nro(emo) : ""].filter(Boolean).join(" · ")) + "</small></div>" +
      '<span class="pk-st' + (ok ? " ok" : "") + '">' + (ok ? "Valmis" : pu.length ? pu.length + " puuttuu" : "Kuittaa") + "</span>" +
      '<button class="pk-more" data-pk="menu" data-id="' + h.id + '" aria-label="Lisää toimintoja">⋯</button></div>';
    if (jakoId === h.id) html += '<div class="pk-jako"><span>Napauta kuvaa, josta uusi kirjaus alkaa.</span><button class="btn btn-sm" data-pk="jakoperu">Peru</button></div>';
    html += '<div class="pk-kuvat">' + kuvat + "</div>";
    if (pari) html += '<div class="pk-pari">Jaettu kirjauksen ' + esc(nro(pari)) + ' kanssa<button class="btn btn-sm" data-pk="yhdista" data-id="' + h.id + '">Yhdistä takaisin</button></div>';
    if (kompakti) {
      if ((h.sanelu || "").trim()) html += '<p class="pk-kuvaus">' + esc(String(h.sanelu).slice(0, 160)) + (String(h.sanelu).length > 160 ? "…" : "") + "</p>";
      return html + "</article>";
    }
    if (!arvio && m && !m.lomake) {
      const eh = menetelmaEhdotukset(h);
      const valittu = h.menetelma && !(h.auto && h.auto.menetelma === true && eh.length > 1 && h.menetelma === "aisti" && eh.some((x) => x !== "aisti"));
      html += '<div class="pk-men"><span class="label">Menetelmä' + (!valittu ? " · valitse" : "") + '</span><div class="chips">' +
        eh.map((id) => '<button class="chip" data-pk="men" data-id="' + h.id + '" data-v="' + id + '" aria-pressed="' + (id === h.menetelma && valittu) + '">' + esc(M.menetelma(id).nimi) + "</button>").join("") +
        '<button class="chip chip-muu" data-pk="avaa" data-id="' + h.id + '">Muu…</button></div></div>';
    }
    if ((h.sanelu || "").trim()) html += '<p class="pk-kuvaus">' + esc(h.sanelu) + "</p>";
    else if (h.kuvaRiittaa) html += '<p class="pk-kuvaus hint">Kuvat riittävät (ei sanelua).</p>';
    if (!ok) {
      html += '<div class="pk-napit"><button class="btn" data-pk="kuvaus" data-id="' + h.id + '">' + icon("mic") + ((h.sanelu || "").trim() ? "Lisää kuvaukseen" : "Kirjoita / sanele") + "</button>" +
        (pu.includes("kuvaus") && aset("purku.riittaa", true) ? '<button class="btn" data-pk="riittaa" data-id="' + h.id + '">Kuvat riittävät</button>' : "") +
        (pu.length ? '<button class="btn" data-pk="avaa" data-id="' + h.id + '">Avaa ›</button>' : '<button class="btn btn-ok" data-pk="valmis" data-id="' + h.id + '">' + icon("ok") + "Valmis</button>") + "</div>";
      if (pu.length) html += '<p class="pk-puute">Puuttuu: ' + esc(pu.join(", ")) + "</p>";
    } else if (auki.has(h.id)) html += '<div class="pk-napit"><button class="btn" data-pk="avaa" data-id="' + h.id + '">Avaa koko kirjaus ›</button><button class="btn" data-pk="sulje" data-id="' + h.id + '">Sulje</button></div>';
    return html + "</article>";
  }

  function seurantaKortti() {
    const l = (S.kohde.seuranta || []);
    if (!l.length || !window.Seuranta) return "";
    return '<section class="pk-osio"><h2>Olosuhdeseuranta <span class="meta">' + l.length + " laitetta · ei kirjauksia</span></h2>" +
      l.map((x) => {
        const t = Model.tila(x.sijainti && x.sijainti.tilaId), pu = Seuranta.puutteet(x);
        return '<a class="pk-laite" href="#/k/' + S.kohde.id + "/seuranta/" + x.id + '">' + (x.kuvat && x.kuvat[0] ? '<img src="' + Model.url(x.kuvat[0]) + '" alt="">' : '<span class="pk-laite-ei">' + icon("pin") + "</span>") +
          '<span class="grow"><b>' + esc(Seuranta.tunnus(x) || "Tunnus puuttuu") + "</b> · " + esc(t ? Model.tilaNimi(t) : "tila puuttuu") + "<small>" + esc(Seuranta.onPaine(x) ? "Paine-ero" + (x.verrattuna ? " · " + Seuranta.verrNimi(x) : "") : "Olosuhteet") + "</small></span>" +
          '<span class="pk-st' + (pu.length ? "" : " ok") + '">' + (pu.length ? esc(pu.slice(0, 2).join(", ")) : "OK") + "</span></a>";
      }).join("") + "</section>";
  }
  function kuultuKortti() {
    const l = (S.kohde.muistiinpanot || []).filter((n) => n.lahde === "tilaaja").sort((a, b) => a.luotu - b.luotu);
    if (!l.length) return "";
    return '<section class="pk-kuultu"><h2>Tilaaja kertoi <span class="meta">' + l.length + "</span></h2>" +
      l.map((n) => { const t = Model.tila(n.sijainti && n.sijainti.tilaId); return "<p>" + esc(n.teksti) + " <small>· " + esc([t ? Model.tilaNimi(t) : "", klo(n.luotu)].filter(Boolean).join(" ")) + "</small></p>"; }).join("") +
      '<a class="link" href="#/k/' + S.kohde.id + '/muistio">Muokkaa muistiinpanoissa</a></section>';
  }
  function html() {
    const hs = S.havainnot.slice().sort((a, b) => (a.created || 0) - (b.created || 0));
    const kesken = hs.filter((h) => !valmis(h) || auki.has(h.id) || jakoId === h.id), valmiit = hs.filter((h) => valmis(h) && !auki.has(h.id) && jakoId !== h.id);
    // K5.1: järjestys ja valmiiden näkyminen asetuksista
    const jarj = aset("purku.jarjestys", "kesken"), nayta = aset("purku.valmiit", "erillaan");
    const valmiitHtml = !valmiit.length ? "" : nayta === "piilossa" ? '<p class="hint" style="margin:8px 2px">Valmiita kirjauksia ' + valmiit.length + " (piilotettu asetuksista).</p>"
      : '<details class="pk-valmiit"' + (kesken.length && nayta !== "auki" ? "" : " open") + "><summary>Valmiit kirjaukset (" + valmiit.length + ")</summary>" + valmiit.map(kortti).join("") + "</details>";
    return kuultuKortti() + seurantaKortti() +
      (hs.length ? '<section class="pk-osio"><h2>Kirjaukset <span class="meta">' + kesken.length + " täydennettävää · " + valmiit.length + " valmiina</span></h2>" +
        (jarj === "aika" ? hs.map(kortti).join("")
          : (kesken.length ? kesken.map(kortti).join("") : '<div class="done-ok">' + icon("ok") + "Kaikki kirjaukset valmiina.</div>") + valmiitHtml) +
        "</section>" : "") +
      '<div class="pk-kumoa" data-pkkumoa><span data-pkkt></span><button data-pk="kumoa">Kumoa</button></div>';
  }
  const lkm = () => { const n = S.havainnot.length, v = S.havainnot.filter(valmis).length; return { n, v }; };

  /* ---------- Kumoa ---------- */
  function muista(teksti, ids) {
    kumoa = { teksti, havainnot: ids.map((id) => Model.havainto(id)).filter(Boolean).map((h) => JSON.parse(JSON.stringify(h))), olemassa: new Set(S.havainnot.map((h) => h.id)) };
  }
  function naytaKumoa(root) {
    const el = root.querySelector("[data-pkkumoa]"); if (!el || !kumoa) return;
    el.querySelector("[data-pkkt]").textContent = kumoa.teksti;
    el.classList.add("on");
    clearTimeout(kumoaAjastin); kumoaAjastin = setTimeout(() => { el.classList.remove("on"); kumoa = null; }, (+aset("purku.kumoa", 6) || 6) * 1000);
  }
  async function kuvienOmistaja(h) {
    for (const id of h.kuvat) { try { const r = await DB.get("tiedostot", id); if (r && r.havaintoId !== h.id) { r.havaintoId = h.id; await DB.put("tiedostot", r); } } catch (e) { /* ohita */ } }
  }
  async function suoritaKumoa() {
    if (!kumoa) return;
    const k0 = kumoa; kumoa = null;
    for (const h of S.havainnot.slice()) if (!k0.olemassa.has(h.id)) { await DB.del("havainnot", h.id); S.havainnot = S.havainnot.filter((x) => x.id !== h.id); }
    for (const kopio of k0.havainnot) {
      const i = S.havainnot.findIndex((x) => x.id === kopio.id);
      if (i >= 0) S.havainnot[i] = kopio; else S.havainnot.push(kopio);
      await Model.saveHavainto(kopio); await kuvienOmistaja(kopio);
    }
    jakoId = null;
    toast("Kumottu", 1600);
  }

  /* ---------- Jako ja yhdistäminen ---------- */
  async function jaa(h, i) {
    if (i <= 0 || i >= h.kuvat.length) return;
    muista("Jaettu kahdeksi kirjaukseksi", [h.id]);
    const u = Model.newHavainto(S.kohde, {});
    u.menetelma = Auto.paalla("menetelma") ? "aisti" : null;
    if (u.menetelma) u.auto = Object.assign({}, u.auto, { menetelma: true });
    u.sijainti = JSON.parse(JSON.stringify(h.sijainti)); if (u.sijainti) u.sijainti.piste = null;
    u.created = (h.created || Date.now()) + 1;   // raportin numerointi seuraa luontiaikaa: jaettu osa heti alkuperäisen perään
    if (h.kaOsa) u.kaOsa = h.kaOsa; if (h.akkOsa) u.akkOsa = h.akkOsa;
    u.kuvat = h.kuvat.slice(i); h.kuvat = h.kuvat.slice(0, i);
    u.lukemat = (h.lukemat || []).filter((l) => u.kuvat.includes(l.kuva));
    h.lukemat = (h.lukemat || []).filter((l) => h.kuvat.includes(l.kuva));
    u.jaettu = { pari: h.id }; h.jaettu = { pari: u.id };
    h.valmis = null;
    await Model.saveHavainto(h); await Model.saveHavainto(u); await kuvienOmistaja(u);
    jakoId = null;
    kumoa.teksti = "Jaettu: " + nro(h) + " ja " + nro(u);
  }
  async function yhdista(h) {
    const hs = S.havainnot.slice().sort((a, b) => (a.created || 0) - (b.created || 0));
    let a, b;
    const pari = h.jaettu && Model.havainto(h.jaettu.pari);
    if (pari) { [a, b] = (pari.created || 0) <= (h.created || 0) ? [pari, h] : [h, pari]; }
    else { const i = hs.indexOf(h); if (i <= 0) return; a = hs[i - 1]; b = h; }
    muista(pari ? "Yhdistetty takaisin " + nro(a) : nro(b) + " yhdistetty kirjaukseen " + nro(a), [a.id, b.id]);
    a.kuvat = a.kuvat.concat(b.kuvat);
    a.lukemat = (a.lukemat || []).concat(b.lukemat || []);
    a.aanitteet = (a.aanitteet || []).concat(b.aanitteet || []);
    a.sanelu = [a.sanelu, b.sanelu].map((x) => String(x || "").trim()).filter(Boolean).join(" ");
    if (b.riviKuvat) { a.riviKuvat = a.riviKuvat || {}; Object.keys(b.riviKuvat).forEach((k) => { a.riviKuvat[k] = (a.riviKuvat[k] || []).concat(b.riviKuvat[k]); }); }
    S.havainnot.filter((x) => x.emo === b.id).forEach((x) => { x.emo = a.id; Model.saveHavainto(x); });
    if (a.jaettu && a.jaettu.pari === b.id) delete a.jaettu;
    a.valmis = null;
    await Model.saveHavainto(a); await kuvienOmistaja(a);
    await DB.del("havainnot", b.id);
    S.havainnot = S.havainnot.filter((x) => x.id !== b.id);
  }

  /* ---------- Ikkunat ---------- */
  function valikko(h, paivita) {
    const hs = S.havainnot.slice().sort((a, b) => (a.created || 0) - (b.created || 0)), i = hs.indexOf(h), ed = i > 0 ? hs[i - 1] : null;
    const pari = h.jaettu && Model.havainto(h.jaettu.pari);
    UI.sheet("<h3>" + (h.kaOsa || h.akkOsa ? "Havainto " : "Kirjaus ") + esc(nro(h)) + '</h3><div class="pk-valikko">' +
      (h.kuvat.length > 1 ? '<button data-v="jaa">✂<span><b>Jaa kahdeksi kirjaukseksi</b><small>Valitse kuva, josta uusi kirjaus alkaa</small></span></button>' : "") +
      (pari ? '<button data-v="yhdista">⤺<span><b>Yhdistä takaisin</b><small>Peruu jaon: ' + esc(nro(h)) + " ja " + esc(nro(pari)) + "</small></span></button>"
        : ed ? '<button data-v="yhdista">⤒<span><b>Yhdistä edelliseen (' + esc(nro(ed)) + ")</b><small>Kuvat ja kuvaus siirtyvät edelliseen kirjaukseen</small></span></button>" : "") +
      '<button data-v="avaa">›<span><b>Avaa koko kirjaus</b><small>Kaikki kentät, sijainti ja kuvat</small></span></button>' +
      (valmis(h) ? '<button data-v="muokkaa">✎<span><b>Avaa muokattavaksi</b><small>Näyttää kirjauksen kokonaan</small></span></button>'
        : '<button data-v="valmis">✓<span><b>Merkitse valmiiksi</b><small>' + (Check.purkuPuutteet(h).length ? "Puutteet jäävät raportointipakettiin avoimiksi" : "Kirjaus on kunnossa") + "</small></span></button>") +
      "</div>",
      (el, close) => {
        el.addEventListener("click", async (e) => {
          const b = e.target.closest("[data-v]"); if (!b) return;
          close(); await new Promise((r) => setTimeout(r, 80));
          const v = b.dataset.v;
          if (v === "jaa") { jakoId = h.id; paivita(); toast("Napauta kuvaa, josta uusi kirjaus alkaa", 2600); }
          else if (v === "yhdista") { await yhdista(h); paivita(true); }
          else if (v === "avaa") location.hash = "#/k/" + S.kohde.id + "/h/" + h.id + "?puutteet=1";
          else if (v === "muokkaa") { auki.add(h.id); paivita(); }
          else if (v === "valmis") { muista("Kirjaus " + nro(h) + " merkitty valmiiksi", [h.id]); h.valmis = Date.now(); if (Check.purkuPuutteet(h).includes("kuvaus")) h.kuvaRiittaa = true; await Model.saveHavainto(h); paivita(true); }
        });
      });
  }
  /* Kuvaus kirjoittamalla tai sanelemalla: sama palkki kuin kamerassa */
  function kuvausIkkuna(h, paivita) {
    let dict = null, taRef = null;
    const ref = UI.sheet('<div class="k-palkki"><div class="kp-otsikko"><span>Kuvaus kirjaukseen ' + esc(nro(h)) + "</span></div>" +
      '<div class="pk-palkki-kuvat">' + h.kuvat.slice(0, 6).map((id) => '<img src="' + Model.url(id) + '" alt="">').join("") + "</div>" +
      '<div class="kp-rivi"><textarea data-pta rows="4" placeholder="Kirjoita havainto…">' + esc(h.sanelu || "") + "</textarea>" +
      '<div class="kp-napit"><button class="kp-mic" data-pmic aria-label="Sanele">' + icon("mic") + '</button><button class="kp-ok" data-pok aria-label="Tallenna">' + icon("ok") + "</button></div></div>" +
      '<div class="kp-esikatselu hidden" data-pv></div><p class="kp-ohje">Kirjoita tai paina mikrofonia ja puhu. Napautus taustaan sulkee ja tallentaa.</p></div>',
      (el, close) => {
        const ta = el.querySelector("[data-pta]"), pv = el.querySelector("[data-pv]"), mb = el.querySelector("[data-pmic]");
        dict = new Dictation({
          onCommit: (t) => { ta.value = DictButton.appendText(ta.value, t); },
          onPreview: (t) => { pv.textContent = t || "Puhu nyt…"; },
          onState: (st, msg) => { const on = st === "listening" || st === "recording"; pv.classList.toggle("hidden", !on); mb.classList.toggle("rec", on); if ((st === "error" || st === "empty") && msg) toast(msg, 4000); },
          onAudio: async (blob) => { const id = await DB.putFile(S.kohde.id, blob, { kind: "aanite", havaintoId: h.id }); h.aanitteet = (h.aanitteet || []).concat(id); await Model.saveHavainto(h); toast("Äänite tallennettu"); }
        });
        mb.addEventListener("click", () => { if (dict.active) dict.stop(); else { dict.start(); dict.locked = true; } });
        ta.addEventListener("pointerdown", () => { if (dict.active) dict.stop(); });
        el.querySelector("[data-pok]").addEventListener("click", () => close());
        setTimeout(() => ta.focus(), 60);
        taRef = ta;
      }, { onClose: async () => {
        if (dict && dict.active) dict.stop();
        for (let i = 0; i < 30 && dict && dict.rec; i++) await new Promise((r) => setTimeout(r, 50));
        const v = taRef ? taRef.value : h.sanelu;
        if (v != null && v !== h.sanelu) { h.sanelu = v; try { await Auto.apply(h); } catch (e) { /* ohita */ } await Model.saveHavainto(h); }
        paivita();
      } });
    ref.el.parentNode.classList.add("k-palkki-bg");
  }
  function lukemaIkkuna(h, i, paivita) {
    const id = h.kuvat[i];
    let l = (h.lukemat || []).find((x) => x.kuva === id);
    if (!l) { h.lukemat = (h.lukemat || []).concat({ kuva: id, arvo: null, yks: null, aika: Date.now() }); l = h.lukemat[h.lukemat.length - 1]; }
    UI.sheet('<h3>Lukema kuvasta</h3><div class="pk-lukema-kuva"><img src="' + Model.url(id) + '" alt=""></div>' +
      '<div style="display:flex;gap:8px;margin-top:10px"><input data-la inputmode="decimal" placeholder="esim. 88,8" value="' + esc(l.arvo != null ? String(l.arvo).replace(".", ",") : "") + '" style="flex:1;min-width:0;font-size:20px;font-weight:700">' +
      '<select data-ly>' + YKS.map((y) => "<option" + (y === l.yks ? " selected" : "") + ">" + esc(y) + "</option>").join("") + "</select></div>" +
      '<div class="row-btns" style="margin-top:12px">' + (aset("lukema.eiNay", true) ? '<button class="btn" data-ei>Ei näy kuvassa</button>' : "") + '<button class="btn btn-primary" data-ok>Tallenna</button></div>',
      (el, close) => {
        setTimeout(() => el.querySelector("[data-la]").focus(), 60);
        el.querySelector("[data-ok]").addEventListener("click", async () => {
          const v = el.querySelector("[data-la]").value.trim().replace(",", ".");
          if (v) { l.arvo = v; l.yks = el.querySelector("[data-ly]").value; l.eiLuettavissa = false; await Model.saveHavainto(h); }
          close(); paivita();
        });
        if (el.querySelector("[data-ei]")) el.querySelector("[data-ei]").addEventListener("click", async () => { l.eiLuettavissa = true; l.arvo = null; await Model.saveHavainto(h); close(); paivita(); });
      });
  }
  async function asetaMenetelma(h, id) {
    if (h.menetelma === id) { Auto.manual(h, "menetelma"); await Model.saveHavainto(h); return; }
    h.menetelma = id; h.vahvistettu = false;
    M.taytaMuisti(h, Model); M.laske(h);
    Auto.manual(h, "menetelma"); Auto.autoKohta(h); Auto.autoTunnus(h);
    // Lukema siirtyy menetelmän kenttään, jos kenttä on tyhjä (esim. Pa → paine-eron painesuhde)
    (h.lukemat || []).forEach((l) => {
      if (l.arvo == null || l.kentta) return;
      const f = M.kentat(h).find((x) => x.t === "num" && x.mittaus && (x.u || "") === (l.yks || "") && (h.kentat[x.k] == null || h.kentat[x.k] === ""))
        || M.kentat(h).find((x) => x.t === "num" && x.mittaus && (h.kentat[x.k] == null || h.kentat[x.k] === ""));
      if (f) { h.kentat[f.k] = l.arvo; l.kentta = f.k; Auto.manual(h, "k:" + f.k); }
    });
    if (window.FieldFill) FieldFill.apply(h);
    await Model.saveHavainto(h);
  }

  /* Klikkaukset Purku-näkymässä. Palauttaa true, jos käsiteltiin. */
  async function click(e, root, render) {
    const b = e.target.closest("[data-pk]");
    if (!b) return false;
    const a = b.dataset.pk, h = b.dataset.id && Model.havainto(b.dataset.id);
    const paivita = (kumottava) => { render(); if (kumottava) setTimeout(() => naytaKumoa(document.getElementById("app")), 30); };
    if (a === "kumoa") { await suoritaKumoa(); render(); return true; }
    if (a === "jakoperu") { jakoId = null; render(); return true; }
    if (!h) return true;
    if (a === "kuva") {
      const i = +b.dataset.i;
      if (jakoId === h.id) { if (i > 0) { await jaa(h, i); paivita(true); } return true; }
      const l = (h.lukemat || []).find((x) => x.kuva === h.kuvat[i]);
      if (l && (l.arvo == null || l.arvo === "")) { lukemaIkkuna(h, i, render); return true; }
      if (window.Viewer && Viewer.open) Viewer.open(h.kuvat, i); else location.hash = "#/k/" + S.kohde.id + "/h/" + h.id;
      return true;
    }
    if (a === "menu") { valikko(h, paivita); return true; }
    if (a === "men") { await asetaMenetelma(h, b.dataset.v); render(); return true; }
    if (a === "avaa") { location.hash = "#/k/" + S.kohde.id + "/h/" + h.id + "?puutteet=1"; return true; }
    if (a === "kuvaus") { kuvausIkkuna(h, render); return true; }
    if (a === "riittaa") { muista("Kuvat riittävät: " + nro(h), [h.id]); h.kuvaRiittaa = true; await Model.saveHavainto(h); paivita(true); return true; }
    if (a === "valmis") { muista("Kirjaus " + nro(h) + " valmis", [h.id]); h.valmis = Date.now(); auki.delete(h.id); await Model.saveHavainto(h); paivita(true); return true; }
    if (a === "sulje") { auki.delete(h.id); render(); return true; }
    if (a === "yhdista") { await yhdista(h); paivita(true); return true; }
    return true;
  }

  window.Purku = { valmistele, html, click, lkm, valmis };
})();
