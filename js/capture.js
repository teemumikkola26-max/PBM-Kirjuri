/* =========================================================================
   capture.js – Kuva + sanelu -näkymä

   Tavallinen havainto kirjataan loppuun tästä näkymästä:
     kuva(t) -> sanele (pidä mikrofonia pohjassa) tai kirjoita -> menetelmä
     -> tulos -> Seuraava. Sijainti ja menetelmä säilyvät seuraavaan.
   Havaintokortille (Kortti) mennään, kun menetelmällä on täytettäviä kenttiä.
   Kaikki tallentuu heti: sovelluksen voi sulkea milloin tahansa.
   ========================================================================= */
(function () {
  "use strict";
  const { icon, esc, toast, nro } = UI;
  const { S, Model } = App;

  async function view(havaintoId, q) {
    const k = S.kohde;
    let h = havaintoId ? Model.havainto(havaintoId) : null;
    let saved = !!h;
    let prevId = null;   // edellinen havainto: pikapainike "← H05" lisäkuvia varten
    let mode = q.yk ? "yk" : q.laite ? "laite" : "hav";   // hav = havainto, yk = yleiskuva, laite = olosuhdeseurannan mittalaite (K3.9)

    function applyMemory(hv) { M.taytaMuisti(hv, Model); M.laske(hv); }
    /* Kuntoarvio tai asuntokaupan kuntotarkastus: kamera ottaa kuvia ilman menetelmän tai osion
       valintaa. Sanelu ohjaa havainnon oikeaan osioon (Auto), ja AI-vienti viimeistelee. */
    const arvioTila = () => !!((window.AKK && AKK.aktiivinen()) || (window.Kuntoarvio && Kuntoarvio.aktiivinen()));

    const periytyva = new WeakMap();   // havainto -> edellisen havainnon tila ja menetelmä
    function newObservation(preset) {
      const n = Model.newHavainto(k, preset || {});
      if (preset && preset.tilaId) {
        const t = Model.tila(preset.tilaId);
        if (t) n.sijainti.kerrosId = t.kerrosId;
        n.sijainti.rakenneosa = null;
      }
      if (preset && preset.kerrosId && n.sijainti.tilaId) {
        const t = Model.tila(n.sijainti.tilaId);
        if (!t || t.kerrosId !== preset.kerrosId) { n.sijainti.tilaId = null; n.sijainti.piste = null; }
      }
      // Oletus: aistinvarainen tarkastelu (yleisin havainto). Sanelu tai napautus vaihtaa sen.
      // (Kun menetelmä valitaan itse, se kysytään pikavalinnalla eikä oletusta aseteta.)
      if (preset && preset.eiMenetelmaa && !Auto.paalla("menetelma")) n.menetelma = null;
      // Yhden menetelmän raportti (K3.3, esim. VSS-tarkastus): menetelmä tulee raportista, kamera ei kysy
      if (!n.menetelma && k.oletusMenetelma && !arvioTila() && M.MENETELMAT.some((m) => m.id === k.oletusMenetelma)) n.menetelma = k.oletusMenetelma;
      if (!n.menetelma && (Auto.paalla("menetelma") || arvioTila()) && M.MENETELMAT.some((m) => m.id === "aisti" && !m.piilotettu)) n.menetelma = "aisti";
      if (n.menetelma) applyMemory(n);
      // Tila ei siirry uudelle menetelmälle: edellisen havainnon tila säilyy vain, kun menetelmä on sama
      // (esim. RH-pisteiden sarja Seuraava-painikkeella). Jos menetelmä valitaan vasta pikavalinnassa,
      // tila palautetaan, kun valitaan sama menetelmä kuin edellä.
      if (n.sijainti.tilaId && !(preset && preset.tilaId)) {
        const edM = (k.viimeisin || {}).menetelma || null;
        const peri = { tilaId: n.sijainti.tilaId, rakenneosa: n.sijainti.rakenneosa, menetelma: edM };
        if (!n.menetelma || n.menetelma !== edM) { n.sijainti.tilaId = null; n.sijainti.rakenneosa = null; n.sijainti.piste = null; }
        if (edM) periytyva.set(n, peri);
      }
      Auto.markCarried(n);          // edellisestä tuotu konteksti saa vaihtua sanelun mukaan
      if (preset && preset.kaCarry && n.kaOsa) n.auto.kaOsa = true;     // kuntoarvion osa jatkuu, sanelu voi vaihtaa
      if (preset && preset.kaCarry && n.akkOsa) n.auto.akkOsa = true;   // kuntotarkastuksen osio samoin
      Auto.autoKohta(n); Auto.autoTunnus(n);
      return n;
    }

    // Uusi havainto alkaa aistinvaraisesta tarkastelusta (ellei avattu tietylle suunnitelman kohdalle).
    // Seuraava-painike sen sijaan jatkaa samalla menetelmällä (esim. RH-pisteiden sarja).
    if (!h) {
      h = newObservation({ menetelma: q.menetelma, suunnitelmaId: q.kohta, tilaId: q.tila, kerrosId: q.kerros, kaOsa: q.kaosa, akkOsa: q.akkosa });
      if (q.avaus && h.menetelma === "nayte") h.kentat.avaus = q.avaus;      // näyte rakenneavauksesta
      // K3.16: pohjakuvan napautuskohta (kohdesivu, pohjakuva): kirjaus tähän kohtaan, myös ilman tilaa
      if (q.px != null && q.py != null && !isNaN(+q.px) && !isNaN(+q.py) && q.kerros) {
        h.sijainti.kerrosId = q.kerros; h.sijainti.tilaId = q.tila || null;
        h.sijainti.piste = { x: Math.min(1, Math.max(0, +q.px)), y: Math.min(1, Math.max(0, +q.py)) };
        h.auto = Object.assign({}, h.auto); delete h.auto.tila; h.auto.piste = "napautus";
      }
      // K3.14: aiemman tutkimuksen kirjauksen kohta (pohjakuvan harmaa merkki): sama sijainti, ei linkkiä toiseen raporttiin
      const paikka = q.paikka && Model.havaintoKaikista && Model.havaintoKaikista(q.paikka);
      if (paikka && paikka.sijainti) { h.sijainti = JSON.parse(JSON.stringify(paikka.sijainti)); h.auto = Object.assign({}, h.auto); delete h.auto.tila; }
      // Alimenetelmä: koko sijainti (myös pohjakuvan piste ja rakenneosa) toiselta havainnolta
      const emo = q.emo && Model.havainto(q.emo);
      if (emo) { h.emo = emo.id; h.sijainti = JSON.parse(JSON.stringify(emo.sijainti)); if (!h.suunnitelmaId && emo.kaOsa) h.kaOsa = emo.kaOsa; }
    }
    if (!saved) ehdotaTila();

    document.getElementById("app").innerHTML =
      '<div class="cam">' +
      '<div class="cam-top">' +
      '<button class="cam-paluu" data-c="close" aria-label="Tallenna ja palaa kohteeseen">' + icon("back") + "<span>Kohde</span></button>" +
      '<button class="loc-chip" data-c="loc">' + icon("pin") + '<span class="txt"><b data-loc></b><small data-locsub></small></span><span class="ch">Vaihda</span></button>' +
      '<button class="cam-round hidden" data-c="valo" aria-label="Salama" aria-pressed="false">' + icon("flash") + "</button>" +
      '<button class="cam-round" data-c="ohje" aria-label="Ohje">?</button>' +
      "</div>" +
      '<div class="viewfinder"><video autoplay playsinline muted></video><div class="flash"></div>' +
      '<div class="vf-msg" data-vfmsg>Käynnistetään kameraa…</div>' +
      '<div class="vf-left"><div class="vf-count"><span data-count></span></div>' +
      '<button class="vf-prev hidden" data-c="prev"></button></div><div class="vf-thumbs" data-thumbs></div>' +
      // Menetelmä yhtenä merkkinä kuvan päällä: napautus avaa pikavalinnan
      '<button class="vf-method meta-chip" data-c="more" aria-label="Vaihda menetelmä"><span data-mname></span>' + icon("back", "down") + "</button>" +
      '<div class="dict-live hidden" data-live aria-live="polite"><div class="dl-h"><span class="rec"></span><span data-lst>Sanelu</span></div><div class="dl-t" data-prev></div></div>' +
      "</div>" +
      '<div class="cam-panel">' +
      '<div class="cam-mode" role="tablist"><button role="tab" data-mode="hav">' + icon("cam") + 'Havainto</button><button role="tab" data-mode="yk">' + icon("image") + 'Yleiskuva</button><button role="tab" data-mode="laite">' + icon("pin") + "Mittalaite</button></div>" +
      '<p class="yk-info hidden" data-ykinfo>Yleiskuva tallentuu heti kohteen yleiskuviin valitun tilan kanssa. Ei sanelua eikä havaintoa.</p>' +
      '<p class="yk-info hidden" data-laiteinfo>Olosuhdeseuranta: kuvaa laite sijoituspaikallaan ja sanele tunnus, esim. ”loggeri 3, korkeus 1,1 m” tai ”paine-erologgeri 5, eteiseen nähden”. Valmis lisää mittalaitteen.</p>' +
      '<textarea data-text rows="2" aria-label="Havainto" placeholder="Kirjoita havainto tai pidä mikrofonia pohjassa"></textarea>' +
      '<div class="cp-ehd hidden" data-ehd></div>' +
      '<button class="cp-need hidden" data-c="need" data-need></button>' +
      '<p class="cp-muista hidden" data-muista></p>' +
      '<div class="cp-opas hidden" data-opas></div>' +
      '<div class="cp-meta">' +
      '<button class="card-link" data-c="card"><span data-cl>Täydennä tiedot</span>' + icon("back", "flip") + "</button></div>" +
      "</div>" +
      '<div class="cam-bottom">' +
      // K3.3: kolme painiketta – Sanele, Ota kuva, Valmis. Valmis tallentaa ja vie kohteeseen; Seuraava on ilmoituksessa
      // ja puhekomentona (”seuraava”).
      '<button class="cam-side mic" data-mic aria-label="Sanele"><span class="c" data-micic>' + icon("mic") + '</span><span data-miclbl>Sanele</span></button>' +
      '<span class="cam-shot"><button class="shutter" data-c="shot" aria-label="Ota kuva"><span></span></button><span class="cam-shot-l">Ota kuva</span></span>' +
      '<button class="cam-side cam-valmis" data-c="valmis" aria-label="Valmis: tallenna ja palaa kohteeseen"><span class="c">' + icon("check") + '</span><span data-vlbl>Valmis</span></button>' +
      "</div></div>";

    const root = document.querySelector(".cam");
    const video = root.querySelector("video");
    const $ = (s) => root.querySelector(s);
    const ta = $("[data-text]");

    /* ---------- Piirto ---------- */
    const SRC = { sanelu: "sanelusta", kuva: "kuvasta", opittu: "opittu", seuranta: "ehdotus" };
    /* Tilaseurannan todennäköisin tila valmiiksi, kun tilaa ei ole valittu. Merkitään ehdotukseksi
       (auto.tila = "seuranta"): se päivittyy liikkuessa, kunnes tutkija valitsee tilan tai ottaa kuvan.
       Ehdotus ei kiinnitä seurantaa; vain tutkijan oma valinta kiinnittää. */
    function ehdotaTila() {
      if (!window.Paikannus) return false;
      if (h.auto && h.auto.piste === "napautus") return false;   // tutkija napautti kohdan pohjakuvasta
      const a = h.auto && h.auto.tila;
      if (h.sijainti.tilaId && a !== "seuranta") return false;
      if (a === "seuranta" && mode === "hav" && h.kuvat.length) return false;
      const e = Paikannus.ehdotukset(1)[0];
      if (!e || e.tila.id === h.sijainti.tilaId) return false;
      h.sijainti.tilaId = e.tila.id; h.sijainti.kerrosId = e.tila.kerrosId; h.sijainti.piste = null;
      h.auto = h.auto || {}; h.auto.tila = "seuranta";
      Auto.autoKohta(h);
      return true;
    }
    /* Kuva otettiin ehdotetussa tilassa eikä tilaa vaihdettu: ehdotus hyväksytty, seuranta kiinnittyy siihen.
       Merkintä "hyvaksytty": ehdotus-merkki poistuu, mutta sanelussa sanottu tila voi vielä korjata sen. */
    function hyvaksyEhdotus() {
      if (!(h.auto && h.auto.tila === "seuranta" && h.sijainti.tilaId)) return;
      if (window.Paikannus) Paikannus.kiinnita(h.sijainti.tilaId);
      h.auto.tila = "hyvaksytty"; h.kiinnitetty = h.sijainti.tilaId;
      paintLoc();
    }
    function paintLoc() {
      const t = h.sijainti.tilaId && Model.tila(h.sijainti.tilaId);
      const ker = Model.kerros(h.sijainti.kerrosId);
      const src = h.auto && h.auto.tila;
      // K3.16: kohta pohjakuvassa ilman tilaa (kerroksessa ei tiloja): sijainti on kunnossa
      const vainKohta = !t && h.sijainti.piste && !S.kohde.tilat.some((x) => x.kerrosId === h.sijainti.kerrosId);
      $("[data-loc]").innerHTML = t ? esc(Model.tilaNimi(t)) + (SRC[src] ? ' <span class="mp-tag">' + SRC[src] + "</span>" : src === true ? ' <span class="mp-tag">edellinen</span>' : "") : h.sijainti.piste ? "Kohta pohjakuvassa" : "Valitse tila";
      $("[data-locsub]").textContent = [S.kohde.kerrokset.length > 1 && ker ? ker.nimi : "", h.sijainti.rakenneosa, h.sijainti.piste && t ? "kohta merkitty" : !t && h.sijainti.piste && !vainKohta ? "tila valitsematta" : ""].filter(Boolean).join(" · ");
      $(".loc-chip").classList.toggle("missing", !t && !vainKohta);
      paintEhd();
      paintReq();
    }
    function paintEhd() { /* v46: seurannan ehdotus näkyy vain yläreunan tilapainikkeessa */ }
    function paintMethods() {
      const m = h.menetelma ? M.menetelma(h.menetelma) : null;
      const src = h.auto && h.auto.menetelma;
      // Suunnitelman eteneminen merkissä, esim. "RH · 3/6"
      const p = m && (h.suunnitelmaId ? Model.kohta(h.suunnitelmaId) : S.kohde.suunnitelma.find((x) => x.menetelma === h.menetelma && !x.pois));
      const nayteAvauksessa = p && p.menetelma === "avaus" && h.menetelma === "nayte";
      paintMuista();
      if (mode === "laite") {
        const nr = (String(h.sanelu || "").match(/(?:mir|loggeri|laite|mittari)\s*(?:nro\.?\s*)?(\d{1,2})/i) || [])[1];
        $("[data-mname]").textContent = "Olosuhdeseuranta · " + (nr ? "MIR" + nr : "uusi mittalaite");
        $(".meta-chip").classList.remove("missing"); $(".meta-chip").classList.add("autoset");
        return;
      }
      if (arvioTila() && (!m || m.id === "aisti")) {
        const os = osioNimi();
        $("[data-mname]").textContent = os ? os + (h.auto && h.auto.akkOsa === "sanelu" || h.auto && h.auto.kaOsa === "sanelu" ? " · sanelusta" : "") : (window.AKK && AKK.aktiivinen() ? "Osio sanelusta" : "Rakennusosa sanelusta");
        $(".meta-chip").classList.remove("missing");
        $(".meta-chip").classList.toggle("autoset", !!os);
        return;
      }
      $("[data-mname]").textContent = m ? m.nimi + (nayteAvauksessa ? " · " + Model.kohtaNaytteet(p) + "/" + p.naytteet : p && p.maara > 1 ? " · " + Model.kohtaTehty(p) + "/" + p.maara : "") : "Valitse menetelmä";
      $(".meta-chip").classList.toggle("missing", !m);
      $(".meta-chip").classList.toggle("autoset", !!SRC[src]);
      $(".meta-chip").title = m ? m.nimi + (SRC[src] ? " (" + SRC[src] + ")" : "") : "";
    }
    function osioNimi() {
      if (h.akkOsa && window.AKK) { const d = AKK.OSIOT.find((x) => x.id === h.akkOsa); if (d) return d.luku + " " + d.nimi; }
      if (h.kaOsa && window.KAData) { const d = KAData.OSAT.find((x) => x.id === h.kaOsa); if (d) return d.nimi; }
      return "";
    }
    /* Muista-rivi: menetelmäohjeen muistutus (esim. RH: tasaantumisaika, syvyys) */
    function paintMuista() {
      const el = $("[data-muista]"); if (!el) return;
      const v = h.menetelma && mode === "hav" && !M.kentat(h).some((f) => f.req) ? M.vihje(h) : "";   // K3.8: tarkistuslista korvaa
      el.classList.toggle("hidden", !v);
      el.innerHTML = v ? "<b>Muista:</b> " + esc(v) : "";
    }
    function paintTulos() { /* tulos valitaan havaintokortissa tai sanelusta (v46: ei painikkeita kamerassa) */ }
    // Vähimmäistiedot näkyvät kameranäkymässä: vihreä = kunnossa
    function paintReq() {
      const ok = { kuva: h.kuvat.length > 0, hav: !!((h.sanelu || "").trim() || (h.aanitteet || []).length), tila: !!h.sijainti.tilaId };
      root.querySelectorAll("[data-rq]").forEach((x) => { x.classList.toggle("ok", ok[x.dataset.rq]); });
    }

    /* Sanelusta tunnistetut tiedot: menetelmä, tila, rakenneosa, tulos */
    async function runAuto() {
      const before = h.menetelma;
      const changes = await Auto.apply(h);
      if (root.isConnected) paintEhd();   // K3.8: kysymys päivittyy, vaikka mikään ei muuttunut
      if (!changes.length) return;
      if (h.menetelma !== before) applyMemory(h);
      paintLoc(); paintMethods(); paintTulos(); paintStatus();
      const shown = changes.filter((c) => ["menetelmä", "tila", "rakenneosa", "rakennusosa", "kenttä", "taulukko"].includes(c.kentta));
      if (shown.length && root.isConnected) toast("Sanelusta: " + shown.slice(0, 3).map((c) => c.arvo).join(", ") + (shown.length > 3 ? " ja " + (shown.length - 3) + " muuta" : ""), 3000);
      if (saved) persist();
    }
    const autoSoon = UI.debounce(runAuto, 900);
    let autoP = Promise.resolve();
    let alive = true;   // näkymä auki; myöhässä tuleva sanelu tallentuu silti havaintoon
    /* Opas uudelle käyttäjälle (ensimmäiset kirjaukset): mitä tehdä seuraavaksi, ilman valintoja */
    function paintOpas() {
      const el = $("[data-opas]"); if (!el) return;
      let n = 0; try { n = +localStorage.getItem("ks.kirjauksia") || 0; } catch (e) { /* ohita */ }
      const nayta = mode === "hav" && n < 5 && !(h.sanelu || "").trim() && !(() => { try { return dict.active; } catch (e) { return false; } })();
      el.classList.toggle("hidden", !nayta);
      if (!nayta) return;
      el.innerHTML = !h.kuvat.length
        ? '<b>1. Ota kuva.</b> Menetelmää tai tilaa ei tarvitse valita ensin.'
        : !(h.sanelu || "").trim() ? '<b>2. Sanele</b> ja kerro, mitä teet ja näet, esim. ”Rakenneavaus ulkoseinän alaosaan, eriste kostea”.'
        : '<b>3. Paina Valmis.</b> Kirjaus tallentuu.';
    }
    /* K3.8: epävarma tunnistus kysytään yhdellä napautuksella ("RH-mittaus?") */
    function paintEhd() {
      const el = $("[data-ehd]"); if (!el) return;
      const eh = mode === "hav" && window.Auto && Auto.ehdotus ? Auto.ehdotus(h) : [];
      const laite = mode === "hav" && laiteVihje.has(h.id) && (!h.menetelma || Auto.oletusMenetelma(h));
      const lv = mode === "hav" && lisaVihje.get(h.id);
      if (lv && h.kuvat.includes(lv.kuva) && lisaRooli(h, lv.id)) {
        const r = lisaRooli(h, lv.id);
        const teksti = r.tyyppi === "kentta" ? M.kentat(h).find((f) => f.k === r.k).l + " mittarista?" : M.menetelma(lv.id).nimi + " tähän kirjaukseen?";
        el.classList.remove("hidden");
        el.innerHTML = '<span class="ehd-k">Kuva ' + (h.kuvat.indexOf(lv.kuva) + 1) + ":</span>" +
          '<button class="ehd-b eka" data-c="lisa">' + esc(teksti) + '</button><button class="ehd-muu" data-c="lisapois">Ei</button>';
        return;
      }
      const n = eh.length + (laite ? 1 : 0);
      el.classList.toggle("hidden", !n);
      el.innerHTML = n ? '<span class="ehd-k">Onko tämä</span>' + (laite ? '<button class="ehd-b eka" data-c="laite">Mittalaite?</button>' : "") +
        eh.map((x, i) => '<button class="ehd-b' + (i || laite ? "" : " eka") + '" data-c="ehd" data-em="' + esc(x.id) + '">' + esc(M.menetelma(x.id).nimi) + "?</button>").join("") +
        '<button class="ehd-muu" data-c="more">Muu</button>' : "";
    }
    function paintStatus() {
      paintOpas();
      if (mode === "yk") { paintReq(); return; }
      // Havainnon numero ja kuvamäärä vasta, kun havainnossa on jotain (ei "Uusi havainto" -valikkoa tyhjänä)
      const n = h.nro ? nro(h) : "";
      $("[data-count]").textContent = [n, h.kuvat.length ? h.kuvat.length + (h.kuvat.length === 1 ? " kuva" : " kuvaa") : ""].filter(Boolean).join(" · ");
      $(".vf-count").classList.toggle("hidden", !$("[data-count]").textContent);
      const prev = prevId && !hasContent() && Model.havainto(prevId);
      const pb = $("[data-c=prev]");
      pb.classList.toggle("hidden", !prev);
      if (prev) pb.textContent = "← Lisää kuvia: " + nro(prev);
      // Lisätiedot: vain menetelmän omat kentät (kuva, havainto, tila, menetelmä ja tulos näkyvät jo tässä)
      const miss = Check.havaintoPuutteet(h).filter((x) => !["kuva tai sanelu", "tila", "tulos", "menetelmä", "suunnitelman kohta"].includes(x));
      const fields = M.menetelma(h.menetelma).kentat.length;
      const warn = miss.length > 0 && hasContent();
      $("[data-cl]").innerHTML = "Täydennä tiedot" + (warn ? ' <span class="cl-n" aria-label="' + miss.length + ' puuttuu">' + miss.length + "</span>" : "");
      $(".card-link").classList.toggle("warn", warn);
      $(".card-link").setAttribute("aria-label", "Avaa havaintokortti" + (warn ? ", puuttuu: " + miss.join(", ") : "") + (fields ? ", " + fields + " kenttää" : ""));
      // Menetelmän vähimmäistiedot: mitä puuttuu ja mitä sanoa
      const m = M.menetelma(h.menetelma);
      const kuvassa = (f) => window.Kuvasta && Kuvasta.tila(h, f) === "kuva";   // K3.21
      const needF = M.kentat(h).filter((f) => f.req && !kuvassa(f) && (f.t === "table" ? !M.rivit(h, f).length : h.kentat[f.k] == null || String(h.kentat[f.k]).trim() === ""));
      /* K3.8: heti kun menetelmä on tiedossa, tarkistuslista siitä mitä kirjata. Kohta rastittuu, kun se on sanottu. */
      const nb = $("[data-need]");
      const reqF = h.menetelma && mode === "hav" ? M.kentat(h).filter((f) => f.req) : [];
      nb.classList.toggle("hidden", !reqF.length);
      if (reqF.length) {
        if (needF.length && hasContent()) { const n = $("[data-cl] .cl-n"); if (n) n.remove(); }   // puute näkyy jo listassa
        const ok = (f) => !needF.includes(f);
        // K4: kirjattu arvo näkyviin (tunnus, tapa), jotta väärä tai juokseva arvo huomataan heti
        const arvoTeksti = (f) => {
          if (!ok(f) || f.t === "table" || kuvassa(f)) return "";
          const v = String(h.kentat[f.k] == null ? "" : h.kentat[f.k]);
          if (!v || v.length > 18) return "";
          const a = h.auto || {};
          const lahde = f.k === "tunnus" && a.tunnus ? " juokseva" : a["k:" + f.k] === "muisti" ? " muistettu" : "";
          return ": <b>" + esc(v) + "</b>" + (lahde ? '<small class="cl-lahde">' + lahde + "</small>" : "");
        };
        nb.classList.toggle("valmis", !needF.length);
        nb.innerHTML = '<span><b>' + esc(m.nimi) + (needF.length ? " · kirjaa" : " · kaikki kirjattu ✓") + "</b>" +
          '<span class="cl-lista">' + reqF.map((f) => '<span class="cl-k' + (ok(f) ? " ok" : "") + '">' + (ok(f) ? "✓" : "○") + " " + esc(f.l) + (kuvassa(f) ? " (kuva)" : "") + arvoTeksti(f) + "</span>").join("") + "</span>" +
          (needF.length ? (window.Kuvasta && Kuvasta.onKuvasta(h, needF[0])
            ? '<small>Kuvaa ' + esc(Kuvasta.asetus(h, needF[0]).mita) + " tai sano luku</small>"
            : '<small>Sano esim. ”' + esc(window.FieldFill ? FieldFill.hint(needF[0]) : "") + "”</small>") : "") + "</span>";
      }
      paintEhd();
      paintReq();
    }
    async function paintThumbs() {
      if (mode === "yk") return paintYk();
      const last = h.kuvat.slice(-3);
      await Model.ensureUrls(last);
      $("[data-thumbs]").innerHTML = last.map((id) => '<img src="' + Model.url(id) + '" alt="">').join("");
      paintStatus();
    }
    function paintAll() { ta.value = h.sanelu || ""; paintLoc(); paintMethods(); paintTulos(); paintThumbs(); paintMode(); }
    /* Tila: Havainto / Yleiskuva */
    function paintMode() {
      const yk = mode === "yk";
      root.classList.toggle("mode-yk", yk);
      root.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === mode)));
      $("[data-ykinfo]").classList.toggle("hidden", !yk);
      $("[data-laiteinfo]").classList.toggle("hidden", mode !== "laite");
      root.classList.toggle("mode-laite", mode === "laite");
      if (yk) paintYk(); else paintThumbs0();
    }
    async function paintYk() {
      const l = (S.kohde.yleiskuvat || []);
      const last = l.slice(-3).map((y) => y.kuva);
      await Model.ensureUrls(last);
      $("[data-thumbs]").innerHTML = last.map((id) => '<img src="' + Model.url(id) + '" alt="">').join("");
      $("[data-count]").textContent = "Yleiskuvat · " + l.length;
      $("[data-c=prev]").classList.add("hidden");
    }
    function paintThumbs0() { if (mode !== "yk") paintThumbs(); }
    async function setMode(m) {
      if (m === mode) return;
      if (m === "yk") { await flush(); if (saved) { prevId = h.id; h = newObservation({ menetelma: h.menetelma, kaOsa: h.kaOsa, akkOsa: h.akkOsa, kaCarry: true, tilaId: h.sijainti.tilaId, kerrosId: h.sijainti.kerrosId }); saved = false; syncUrl(); } }
      mode = m;
      ehdotaTila();
      try { history.replaceState(null, "", "#/k/" + k.id + "/kuvaus" + (saved ? "/" + h.id : "") + (mode === "yk" ? "?yk=1" : mode === "laite" ? "?laite=1" : "")); } catch (e) { /* ei historiaa */ }
      paintAll(); paintStatus();
    }

    /* ---------- Tallennus ---------- */
    const hasContent = () => h.kuvat.length || (h.sanelu || "").trim() || (h.aanitteet || []).length;
    async function saveNow() {
      if (!hasContent()) return false;
      await Model.saveHavainto(h);
      saved = true;
      syncUrl();
      return true;
    }
    // Osoite kertoo kirjattavan havainnon: takaisin havaintokortilta palaa samaan havaintoon.
    // (Ei, kun ikkuna on auki: sen historiamerkintää ei korvata.)
    function syncUrl() {
      if (window.Sync && alive) Sync.kesken = h.id;
      const want = "#/k/" + k.id + "/kuvaus" + (saved ? "/" + h.id : "") + (mode === "laite" ? "?laite=1" : "");
      if (!alive || location.hash === want || (history.state && history.state.ksSheet)) return;
      try { history.replaceState(null, "", want); } catch (e) { /* ei historiaa */ }
    }
    const persist = UI.debounce(async () => { await saveNow(); paintStatus(); }, 500);
    function rememberContext() {
      S.kohde.viimeisin = { kerrosId: h.sijainti.kerrosId, tilaId: h.sijainti.tilaId, rakenneosa: h.sijainti.rakenneosa, menetelma: h.menetelma || (S.kohde.viimeisin || {}).menetelma };
      return Model.saveKohde();
    }

    /* ---------- Sanelu (pidä pohjassa) ---------- */
    const live = $("[data-live]");
    const dict = new Dictation({
      onCommit: (text) => {
        const kom = Komennot.tulkitse(text);
        if (kom.kumoa) { kumoaKuva(); return; }
        if (kom.yleiskuva) { setMode("yk"); return; }
        if (kom.teksti && lukemaLapselle(kom.teksti)) { /* K3.10: lukema meni juuri lisättyyn mittaukseen */ }
        else if (kom.teksti) {
          // Menetelmä sanelun alussa on komento: vaihtaa menetelmän (myös, jos tunnistus tekstistä on pois)
          const cmd = !arvioTila() || !(h.menetelma && h.menetelma !== "aisti") ? Komennot.menetelma(kom.teksti) : null;
          if (cmd && cmd !== h.menetelma) {
            selectMethod(cmd); h.auto = Object.assign({}, h.auto, { menetelma: "sanelu" }); paintMethods();
          }
          ta.value = DictButton.appendText(ta.value, kom.teksti);
          h.sanelu = ta.value;
          persist();
          autoP = runAuto();
        }
        if (kom.toiminto === "kunnossa") { const n = Taidot.kunnossa(h); paintStatus(); if (saved) persist(); toast(n + " kohtaa merkitty kunnossa"); }
        else if (kom.toiminto && /^tulos:/.test(kom.toiminto)) { h.tulos = kom.toiminto.slice(6); Auto.manual(h, "tulos"); paintStatus(); if (saved) persist(); }
        else if (kom.toiminto && /^menetelma:/.test(kom.toiminto)) { selectMethod(kom.toiminto.slice(10)); }
        if (kom.seuraava) autoP.then(() => next());
      },
      onPreview: (t) => { $("[data-prev]").textContent = t || "Puhu nyt…"; },
      onState: (st, msg) => {
        paintOpas();
        const on = st === "listening" || st === "recording";
        live.classList.toggle("hidden", !on);
        $("[data-lst]").textContent = st === "recording" ? "Äänitetään" : dict.locked ? "Sanelu (napauta mikrofonia lopettaaksesi)" : "Sanelu: vapauta kun valmis";
        if (on) $("[data-prev]").textContent = msg || "Puhu nyt…";
        if ((st === "error" || st === "empty") && msg) toast(msg, 4000);
        micBtn.paint();
      },
      onAudio: async (blob) => {
        const id = await DB.putFile(k.id, blob, { kind: "aanite", havaintoId: h.id });
        h.aanitteet = (h.aanitteet || []).concat(id);
        await saveNow(); paintStatus();
        toast("Äänite tallennettu havaintoon");
      }
    });
    const micBtn = DictButton.bind($("[data-mic]"), dict, {
      labelEl: $("[data-miclbl]"), idle: "Sanele",
      onChange: (st) => {
        $("[data-micic]").innerHTML = st === "idle" ? icon("mic") : icon("stop");
        $("[data-mic]").classList.toggle("mic-on", st !== "idle");
        if (st !== "idle") $("[data-lst]").textContent = st === "locked" ? "Sanelu lukittu: napauta mikrofonia lopettaaksesi" : "Sanelu: vapauta kun valmis";
      }
    });

    /* ---------- Kuvat ---------- */
    async function addPhoto(blob) {
      const id = await DB.putFile(k.id, blob, { kind: "kuva", havaintoId: h.id });
      const kohdeH = h;
      h.kuvat.push(id);
      hyvaksyEhdotus();
      await saveNow();
      paintThumbs();
      roomFromPhoto(h, blob);
      nayttoVihje(kohdeH, blob);
      kuvaVihje(kohdeH, blob, id);
      toast("Kuva " + h.kuvat.length + " tallennettu", 2500, { label: "Kumoa", fn: () => kumoaKuva(id, kohdeH) });
    }
    /* K3.8: jos menetelmää ei vielä tiedetä, kuvasta etsitään mittarin näyttö taustalla. Löydetyt lukemat ovat
       menetelmävihje (RH- ja lämpötilanäyttö: RH-mittaus tai sisäilma), joka näkyy kysymyksenä. Ei verkkoa. */
    let nayttoKesken = false;
    async function nayttoVihje(x, blob) {
      if (nayttoKesken || x.menetelma || mode !== "hav" || !window.Meter || !Meter.naytonArvot || !Auto.asetaNaytto) return;
      nayttoKesken = true;
      try {
        const v = await Meter.naytonArvot(blob);
        if (v && !x.menetelma) { Auto.asetaNaytto(x, v); await Auto.apply(x); if (x === h && alive) { paintMethods(); paintStatus(); } }
      } catch (e) { /* vihje ei ole pakollinen */ } finally { nayttoKesken = false; }
    }
    /* K3.9–K3.10: menetelmä kuvasta. Ensimmäinen kuva: "Onko tämä Rakenneavaus?" (tai Mittalaite).
       Myöhempi kuva samaan kirjaukseen: mittari tai näyte ehdotetaan tämän kirjauksen mittaukseksi
       ("Puun kosteus tähän avaukseen?"). Napautus tekee alikirjauksen (samassa kohdassa) tai täyttää
       kentän (esim. merkkiainekokeen painesuhde). Kuva ei yksin aseta mitään. */
    const laiteVihje = new Set();
    const lisaVihje = new Map();   // h.id -> { id: menetelmä, kuva, p }
    const ALIKSI = ["puukosteus", "pintakosteus", "hetkkost", "sisailma", "nayte", "pid", "paine"];
    function lisaRooli(x, id) {
      if (!x || !x.menetelma || id === x.menetelma) return null;
      if (id === "paine" && M.kentat(x).some((f) => f.k === "paine")) return { tyyppi: "kentta", k: "paine" };
      if (ALIKSI.includes(id) && M.MENETELMAT.some((m) => m.id === id && !m.piilotettu)) return { tyyppi: "ali" };
      return null;
    }
    async function kuvaVihje(x, blob, kuvaId) {
      if (mode !== "hav" || !window.Kuvatunnistus || !Kuvatunnistus.valmiina()) return;
      // Vaihe: "menetelma" (ensimmäinen kuva tai menetelmä vielä oletus: aistinvarainen) tai "lisa" (myöhempi kuva
      // kirjaukseen, jonka menetelmä on jo tiedossa: sanottu, valittu, suunnitelmasta tai edellisestä kirjauksesta)
      const vaihe = () => {
        const i = x.kuvat.indexOf(kuvaId), olet = !x.menetelma || Auto.oletusMenetelma(x);
        return olet && (i === 0 || !x.menetelma || x.menetelma === "aisti") ? "menetelma" : i >= 1 ? "lisa" : null;
      };
      // K3.21: menetelmä tiedossa ja sillä on kuvassa näkyviä tietoja: kuva tunnistetaan myös niitä varten
      const kuvastaVarten = () => window.Kuvasta && Kuvasta.tarvitsee(x);
      if (!vaihe() && !kuvastaVarten()) return;
      try {
        const [e] = await Kuvatunnistus.ehdota(blob);
        if (window.Kuvasta && Kuvasta.merkitse(x, kuvaId, e ? e.id : "")) { Model.saveHavainto(x).catch(() => {}); if (x === h && alive) paintStatus(); }
        if (!vaihe()) return;
        if (!e || !M.MENETELMAT.some((m) => m.id === e.id && !m.piilotettu) && e.id !== "seuranta") return;
        if (vaihe() === "menetelma") {
          if (e.id === "seuranta") laiteVihje.add(x.id);
          else { Auto.asetaKuva(x, e); await Auto.apply(x); }
        } else if (vaihe() === "lisa" && lisaRooli(x, e.id)) {
          // K3.21: mittarin kuva kirjauksen omaan tietoon (esim. merkkiainekokeen painesuhde): luetaan kuvasta, ei kysytä
          const r = lisaRooli(x, e.id), f = r.tyyppi === "kentta" && M.kentat(x).find((y) => y.k === r.k);
          if (f && window.Kuvasta && Kuvasta.tila(x, f) === "kuva") { if (x === h && alive) { paintStatus(); toast(f.l + ": luetaan kuvasta", 2500); } return; }
          lisaVihje.set(x.id, { id: e.id, kuva: kuvaId, p: e.p });
        } else return;
        if (x === h && alive) { paintMethods(); paintStatus(); paintEhd(); }
      } catch (err) { /* vihje ei ole pakollinen */ }
    }
    /* Lukemat heti (numeronäppäimistö), "Myöhemmin" jättää ne Täydennä tiedot -kohtaan */
    function arvoSheet(x, kentat, otsikko) {
      if (!kentat.length) return Promise.resolve(null);
      return new Promise((resolve) => {
        UI.sheet("<h3>" + esc(otsikko) + "</h3>" + kentat.map((f) =>
          '<label class="field"><span>' + esc(f.l) + (f.u ? " (" + esc(f.u) + ")" : "") + "</span>" +
          (f.t === "select" ? '<select data-k="' + esc(f.k) + '"><option value=""></option>' + (f.o || []).map((o) => '<option>' + esc(o) + "</option>").join("") + "</select>"
            : '<input data-k="' + esc(f.k) + '" ' + (f.t === "num" ? 'inputmode="decimal"' : 'type="text"') + ' value="' + esc(x.kentat[f.k] || "") + '">') + "</label>").join("") +
          '<div class="row-btns"><button type="button" class="btn" data-v="0">Myöhemmin</button><button type="button" class="btn btn-primary" data-v="1">Tallenna</button></div>',
          (el, close) => {
            const eka = el.querySelector("input,select"); if (eka) setTimeout(() => eka.focus(), 50);
            el.querySelectorAll("[data-v]").forEach((b) => b.addEventListener("click", () => {
              if (b.dataset.v !== "1") return close(null);
              const v = {}; el.querySelectorAll("[data-k]").forEach((i) => { if (i.value.trim()) v[i.dataset.k] = i.value.trim(); });
              close(v);
            }));
          },
          { onClose: (v) => resolve(v && typeof v === "object" ? v : null) });
      });
    }
    /* K3.10: mittarikuvan jälkeen saneltu lukema ("26 painoprosenttia", "pintakosteus 92 vertailu 18") kuuluu juuri
       lisätylle mittaukselle, ei pääkirjaukselle. Ohjataan, kun lukema täyttää mittauksen puuttuvan pakollisen kentän
       eikä sanelu nimeä toista menetelmää. */
    let viimeLapsi = null;   // { id, aika }
    function lukemaLapselle(teksti) {
      if (!viimeLapsi || Date.now() - viimeLapsi.aika > 5 * 60 * 1000 || !window.FieldFill) return false;
      const c = Model.havainto(viimeLapsi.id);
      if (!c || c.emo !== h.id) return false;
      const puuttuu = M.kentat(c).filter((f) => f.req && f.t === "num" && (c.kentat[f.k] == null || c.kentat[f.k] === ""));
      if (!puuttuu.length) return false;
      const am = Auto._detect && Auto._detect.arvioMenetelma ? Auto._detect.arvioMenetelma(teksti, {}) : null;
      const nimetty = am && am.varma ? am.id : null;
      if (nimetty && nimetty !== c.menetelma) return false;
      const koe = JSON.parse(JSON.stringify(c)); koe.sanelu = teksti; koe.auto = {};
      FieldFill.apply(koe);
      if (!puuttuu.some((f) => koe.kentat[f.k] != null && koe.kentat[f.k] !== "")) return false;
      c.sanelu = DictButton.appendText(c.sanelu || "", teksti);
      FieldFill.apply(c); M.laske(c);
      Model.saveHavainto(c).catch(() => {});
      const arvot = puuttuu.filter((f) => c.kentat[f.k] != null && c.kentat[f.k] !== "").map((f) => f.l + " " + c.kentat[f.k] + (f.u ? " " + f.u : ""));
      toast(arvot.join(", ") + " → " + nro(c) + " " + M.menetelma(c.menetelma).nimi, 4000);
      return true;
    }
    async function lisaaRooli() {
      const v = lisaVihje.get(h.id); lisaVihje.delete(h.id);
      const emo = h, r = v && lisaRooli(emo, v.id);
      if (!r) { paintEhd(); return; }
      if (r.tyyppi === "kentta") {
        const f = M.kentat(emo).find((x) => x.k === r.k);
        const a = await arvoSheet(emo, [f], f.l + " mittarista");
        if (a && a[r.k] != null) { emo.kentat[r.k] = a[r.k]; if (emo.auto) delete emo.auto[r.k]; await saveNow(); paintStatus(); }
        paintEhd();
        return;
      }
      const i = emo.kuvat.indexOf(v.kuva);
      if (i < 0) { paintEhd(); return; }
      emo.kuvat.splice(i, 1);
      const c = Model.newHavainto(k, { menetelma: v.id });
      c.emo = emo.id; c.sijainti = JSON.parse(JSON.stringify(emo.sijainti));
      if (emo.kaOsa) c.kaOsa = emo.kaOsa;
      if (v.id === "nayte" && emo.menetelma === "avaus" && emo.kentat.tunnus) c.kentat.avaus = emo.kentat.tunnus;
      c.kuvat = [v.kuva];
      if (window.Kuvasta) Kuvasta.merkitse(c, v.kuva, v.id);   // K3.21: mittarin kuva: lukema luetaan kuvasta
      applyMemory(c);
      if (Auto.autoKohta) Auto.autoKohta(c);
      if (Auto.autoTunnus) Auto.autoTunnus(c);
      try { const rec = await DB.get("tiedostot", v.kuva); if (rec) { rec.havaintoId = c.id; await DB.put("tiedostot", rec); } } catch (e) { /* ohita */ }
      await Model.saveHavainto(c);
      await saveNow();
      paintThumbs(); paintStatus(); paintEhd();
      if (window.Kuvatunnistus) Kuvatunnistus.opi(v.id, v.kuva).catch(() => {});
      const nimi = M.menetelma(v.id).nimi;
      const kentat = v.id === "nayte" ? [] : M.kentat(c).filter((f) => f.req && ["num", "text", "select"].includes(f.t) && !c.kentat[f.k] && !(window.Kuvasta && Kuvasta.tila(c, f) === "kuva")).slice(0, 4);
      const a = await arvoSheet(c, kentat, nimi + " " + nro(c));
      if (a) { Object.assign(c.kentat, a); M.laske(c); await Model.saveHavainto(c); }
      viimeLapsi = { id: c.id, aika: Date.now() };
      toast(nro(c) + " " + nimi + " lisätty kirjaukseen " + nro(emo), 4000, { label: "Avaa", fn: () => { location.hash = "#/k/" + k.id + "/h/" + c.id; } });
    }
    /* Viimeisin (tai annettu) kuva pois: Kumoa-painike tai sanelu "kumoa" */
    async function kumoaKuva(id, x) {
      await pendingShots;
      x = x || h;
      const i = id ? x.kuvat.indexOf(id) : x.kuvat.length - 1;
      if (i < 0) { toast("Ei poistettavaa kuvaa"); return; }
      const fid = x.kuvat.splice(i, 1)[0];
      if (window.Taidot) Taidot.mittari("kumoa", 1);
      await DB.del("tiedostot", fid);
      const tyhja = !x.kuvat.length && !(x.sanelu || "").trim() && !(x.aanitteet || []).length;
      if (!tyhja) await Model.saveHavainto(x);
      else if (x !== h || saved) { await Model.deleteHavainto(x); if (x === h) saved = false; }
      if (x === h) { paintThumbs(); paintStatus(); }
      toast("Kuva poistettu");
    }
    /* Tila kuvasta: jos kuvassa on kohteen tilan tunnus (ovikyltti, pohjakuvan numero), tila
       asetetaan siitä. Ei koske tutkijan itse valitsemaa tilaa. Luku tehdään taustalla. */
    let photoRoomQ = Promise.resolve();
    const numbered = () => S.kohde.tilat.filter((t) => /\d/.test(t.tunnus || "")).length >= 2;
    function roomFromPhoto(target, blob) {
      if (!window.PlanRooms || !numbered()) return;
      const canSet = () => !target.sijainti.tilaId || (target.auto && target.auto.tila && target.auto.tila !== "kuva");
      if (!canSet()) return;
      photoRoomQ = photoRoomQ.then(async () => {
        if (!canSet()) return;
        let r = null;
        try { r = await PlanRooms.roomFromPhoto(blob, S.kohde.tilat); } catch (e) { return; }
        if (!r || !canSet() || r.id === target.sijainti.tilaId) return;
        if (target.sijainti.kerrosId !== r.kerrosId || target.sijainti.tilaId) target.sijainti.piste = null;
        target.sijainti.tilaId = r.id; target.sijainti.kerrosId = r.kerrosId;
        target.auto = Object.assign({}, target.auto, { tila: "kuva" });
        Auto.autoKohta(target);
        await Model.saveHavainto(target);
        if (target === h) { paintLoc(); paintStatus(); }
        UI.buzz(15);
        toast("Tila kuvasta: " + Model.tilaNimi(r), 2600);
      }).catch(() => {});
    }
    // Kuvan käsittely ja tallennus kestää hetken: siirtymät odottavat, ettei kuva jää välistä.
    let pendingShots = Promise.resolve();
    async function addYleiskuva(blob) {
      // Yleiskuvissa tila seuraa edelleen liikkumista: ehdotus kiinnittää seurannan, mutta jää ehdotukseksi
      if (window.Paikannus && h.auto && h.auto.tila === "seuranta" && h.sijainti.tilaId) Paikannus.kiinnita(h.sijainti.tilaId);
      await Yleiskuvat.lisaa(blob, h.sijainti);
      paintYk();
    }
    function shoot() {
      pendingShots = pendingShots.then(shootNow).catch(() => {});
      return pendingShots;
    }
    async function shootNow() {
      if (!Camera.stream) {
        const files = await UI.pickFile("image/*", true, "environment");
        for (const f of files) await (mode === "yk" ? addYleiskuva : addPhoto)(await Camera.shrink(f));
        return;
      }
      const fl = $(".flash");
      fl.classList.add("on");
      setTimeout(() => fl.classList.remove("on"), 60);
      UI.buzz(12);
      try { await (mode === "yk" ? addYleiskuva : addPhoto)(await Camera.capture(video)); }
      catch (e) { toast(e.message || "Kuvan otto epäonnistui"); }
    }

    /* ---------- Siirtymät ---------- */
    async function flush() {
      await pendingShots;
      // Odotetaan sanelun teksti (tunnistus antaa sen pienellä viiveellä lopetuksen jälkeen)
      if (dict.active) dict.stop();
      for (let i = 0; i < 40 && dict.rec; i++) await new Promise((r) => setTimeout(r, 50));
      h.sanelu = ta.value;
      // Tunnistus valmiiksi ennen siirtymää: kirjoitettu tai juuri saneltu teksti täyttää kentät aina
      autoSoon.cancel();
      try { await autoP; await runAuto(); } catch (e) { console.warn(e); }
      persist.cancel();
      await saveNow();
      if (saved) {
        await rememberContext();
        if (window.Taidot) Taidot.havaitse(h);
        try { localStorage.setItem("ks.kirjauksia", String((+localStorage.getItem("ks.kirjauksia") || 0) + 1)); } catch (e) { /* ohita */ }
        await Learn.learn(h);          // havainto valmis: malli oppii sanelun ja menetelmän yhteyden
        if (window.Kuvatunnistus && mode === "hav") Kuvatunnistus.opiKirjauksesta(h);   // K3.9: ja kuvan ulkonäön (taustalla)
        await Model.saveHavainto(h);
      }
    }
    async function finish(toCard) {
      await flush();
      // Kortti avautuu myös tyhjälle havainnolle: tiedot voi täyttää kortilla
      if (toCard && !saved) { await Model.saveHavainto(h); saved = true; await rememberContext(); }
      if (toCard && saved) location.hash = "#/k/" + k.id + "/h/" + h.id;
      else location.hash = "#/k/" + k.id;
    }
    function kysyMerkinta(h) {
      if (arvioTila() || mode !== "hav" || (h.sijainti && h.sijainti.piste)) return false;
      const tapa = window.Asetukset ? Asetukset.get("pohja.merkitse") : "mittaus";
      if (tapa === "ei") return false;
      const ke = Model.kerros((h.sijainti && h.sijainti.kerrosId) || (k.kerrokset[0] && k.kerrokset[0].id));
      if (!ke || !ke.planId) return false;
      if (tapa === "aina") return true;
      const m = h.menetelma && M.menetelma(h.menetelma);
      return !!(m && m.taso === "kohta" && !["aisti", "lampokuvaus", "muu"].includes(m.id));
    }
    /* Valmis (K3.3): tallenna ja palaa kohteeseen. Kohdesivu kertoo "Kirjaus tallennettu" ja tarjoaa Seuraavan
       (sama menetelmä, tila ja osio). Tyhjä havainto: vain paluu. */
    async function valmis(ohita) {
      await flush();
      if (window.Meter && h.menetelma === "rh") Meter.kuvista(h);   // K3.6: mittarin näyttö havaintokuvista taustalla
      if (saved && !arvioTila() && window.Seuranta && (mode === "laite" || Seuranta.onSeuranta(h.sanelu))) {   // K3.9: Mittalaite-tila kamerasta
        // Olosuhdeseuranta tavallisena kirjauksena (K3.3): kirjaus muuttuu mittalaitteeksi
        if (window.Kuvatunnistus) Kuvatunnistus.opiKirjauksesta(h, "seuranta");   // K3.9: miltä mittalaite näyttää
        const x = await Seuranta.kirjauksesta(h);
        App.S.jalkiToast = { msg: "Mittalaite " + (Seuranta.tunnus(x) || "(tunnus puuttuu)") + " lisätty olosuhdeseurantaan", act: mode === "laite" ? { label: "+ Seuraava laite", href: "#/k/" + k.id + "/kuvaus?laite=1" + (x.sijainti && x.sijainti.kerrosId ? "&kerros=" + x.sijainti.kerrosId : "") } : { label: "Avaa", href: "#/k/" + k.id + "/seuranta/" + x.id } };
        location.hash = "#/k/" + k.id; return;
      }
      // K3.6: puuttuva menetelmä tai tila kysytään ennen poistumista; Tallenna ilman ohittaa
      // K3.8: myös oletusmenetelmä (aistinvarainen), jos sanelu viittaa johonkin muuhun
      const tarkistaM = Auto.oletusMenetelma(h) && Auto.ehdotus(h).length > 0;
      if (saved && !ohita && !arvioTila() && mode === "hav" && (!h.menetelma || tarkistaM || (!h.sijainti.tilaId && k.tilat.length))) {
        pikavalinta(false, false, () => valmis(true)); return;
      }
      if (saved) {
        const q = ["menetelma=" + (h.menetelma || ""), h.sijainti && h.sijainti.tilaId ? "tila=" + h.sijainti.tilaId : "", h.sijainti && h.sijainti.kerrosId ? "kerros=" + h.sijainti.kerrosId : "",
          h.kaOsa ? "kaosa=" + h.kaOsa : "", h.akkOsa ? "akkosa=" + h.akkOsa : "", h.suunnitelmaId ? "kohta=" + h.suunnitelmaId : ""].filter((x) => x && !/=$/.test(x)).join("&");
        App.S.jalkiToast = { msg: (arvioTila() ? "Havainto " : "Kirjaus ") + UI.nro(h) + " tallennettu", act: { label: "+ Seuraava", href: "#/k/" + k.id + "/kuvaus" + (q ? "?" + q : "") } };
        // K4: kohta pohjakuvaan heti (asetus; oletus: mittauspisteet), kun pohjakuva on eikä kohtaa ole merkitty
        if (kysyMerkinta(h)) App.S.jalkiMerkinta = h.id;
      }
      location.hash = "#/k/" + k.id;
    }
    async function next() {
      await flush();
      if (window.Meter && h.menetelma === "rh") Meter.kuvista(h);
      if (!saved) { toast("Ota kuva tai kirjoita havainto ensin"); return; }
      const miss = Check.havaintoPuutteet(h).filter((x) => x !== "kuva tai sanelu");
      toast(nro(h) + " tallennettu" + (miss.length ? " · täydennä myöhemmin: " + miss.slice(0, 2).join(", ") + (miss.length > 2 ? "…" : "") : ""), 2600);
      // Uusi havainto samaan paikkaan samalla menetelmällä
      prevId = h.id;
      h = newObservation(Asetukset.get("pv.sama") ? { menetelma: h.menetelma, kaOsa: h.kaOsa, akkOsa: h.akkOsa, kaCarry: true } : { kaOsa: h.kaOsa, akkOsa: h.akkOsa, kaCarry: true, eiMenetelmaa: true });
      saved = false;
      syncUrl();
      paintAll();
      ta.blur();
      if (Asetukset.get("pv.milloin") === "aina" && !arvioTila()) pikavalinta(false);
    }

    /* Vaihto toiseen havaintoon kesken kuvauksen (lisäkuvat aiempaan havaintoon) */
    async function switchTo(id) {
      await flush();
      const from = saved ? h.id : null;
      if (id) {
        const target = Model.havainto(id);
        if (!target) return;
        h = target; saved = true;
        prevId = from && from !== id ? from : null;
        toast("Kuvat menevät nyt havaintoon " + nro(h), 2200);
      } else {
        prevId = from;
        h = newObservation({ menetelma: h.menetelma, kaOsa: h.kaOsa, akkOsa: h.akkOsa, kaCarry: true });
        saved = false;
      }
      try { history.replaceState(null, "", "#/k/" + k.id + "/kuvaus" + (saved ? "/" + h.id : "")); } catch (e) { /* ei historiaa */ }
      paintAll();
    }

    function selectMethod(id, vahvista) {
      if (vahvista && window.Taidot && id !== h.menetelma) Taidot.korjattuMenetelma(h.sanelu || ta.value, id);
      if (h.menetelma === id) { if (vahvista) { Auto.manual(h, "menetelma"); if (S.kohde) S.kohde.viimeisin = Object.assign({}, S.kohde.viimeisin || {}, { menetelma: id }); } return; }
      if (vahvista && S.kohde) S.kohde.viimeisin = Object.assign({}, S.kohde.viimeisin || {}, { menetelma: id });
      h.menetelma = id;
      h.vahvistettu = false;
      const peri = periytyva.get(h);
      if (peri) {
        if (id === peri.menetelma && !h.sijainti.tilaId) {            // sama menetelmä kuin edellä: tila jatkuu
          h.sijainti.tilaId = peri.tilaId; h.sijainti.rakenneosa = peri.rakenneosa;
          h.auto = Object.assign({}, h.auto, { tila: true }); if (peri.rakenneosa) h.auto.rakenneosa = true;
        } else if (id !== peri.menetelma && h.sijainti.tilaId === peri.tilaId && h.auto && h.auto.tila === true) {   // vaihtui: periytynyt tila pois
          h.sijainti.tilaId = null; h.sijainti.rakenneosa = null; h.sijainti.piste = null;
          delete h.auto.tila; delete h.auto.rakenneosa;
        }
        if (typeof paintLoc === "function") paintLoc();
      }
      applyMemory(h);
      const cur = Model.kohta(h.suunnitelmaId);
      if (cur && !Model.kohtaSopii(cur, id)) { h.suunnitelmaId = null; h.auto = Object.assign({}, h.auto, { kohta: true }); }
      Auto.manual(h, "menetelma");
      Auto.autoKohta(h); Auto.autoTunnus(h);
      if (window.FieldFill) FieldFill.apply(h);
      paintMethods(); paintTulos(); paintStatus();
      if (saved) persist();
    }

    ta.addEventListener("input", () => { h.sanelu = ta.value; persist(); autoSoon(); });

    root.addEventListener("click", async (e) => {
      const md = e.target.closest("[data-mode]");
      if (md) { setMode(md.dataset.mode); return; }
      const eh = e.target.closest("[data-ehdt]");
      if (eh) {
        const t = Model.tila(eh.dataset.ehdt); if (!t) return;
        Paikannus.kiinnita(t.id);
        h.sijainti.tilaId = t.id; h.sijainti.kerrosId = t.kerrosId; h.sijainti.piste = null;
        Auto.manual(h, "tila"); Auto.autoKohta(h); if (window.FieldFill) FieldFill.apply(h);
        paintLoc(); paintStatus(); if (saved) persist();
        return;
      }
      const m = e.target.closest("[data-m]");
      if (m) { selectMethod(m.dataset.m); return; }
      const t = e.target.closest("[data-t]");
      if (t) { h.tulos = h.tulos === t.dataset.t ? null : t.dataset.t; Auto.manual(h, "tulos"); paintTulos(); paintStatus(); if (saved) persist(); return; }
      const b = e.target.closest("[data-c]");
      if (!b) return;
      const c = b.dataset.c;
      if (mode === "yk" && (c === "next" || c === "card" || c === "need" || c === "switch" || c === "prev" || c === "more")) return;
      if (c === "shot") shoot();
      else if (c === "next") next();
      else if (c === "prev") { if (prevId) switchTo(prevId); }
      else if (c === "switch") {
        await pendingShots;
        ObsList.pick({ title: "Kuvat havaintoon", tilaId: h.sijainti.tilaId, exclude: h.id, allowNew: saved,
          current: h.id, onSelect: (id) => { if (id !== h.id) switchTo(id); } });
      }
      else if (c === "card" || c === "need") finish(true);
      else if (c === "laite") { laiteVihje.delete(h.id); setMode("laite"); }
      else if (c === "lisa") lisaaRooli();
      else if (c === "lisapois") { lisaVihje.delete(h.id); paintEhd(); }
      else if (c === "ehd") { selectMethod(b.dataset.em, true); paintMethods(); paintStatus(); if (saved) persist(); }
      else if (c === "close") finish(false);
      else if (c === "valmis") valmis();
      else if (c === "ohje") naytaOhje(true);
      else if (c === "valo") {
        const on = b.getAttribute("aria-pressed") !== "true";
        if (await Camera.valo(on)) b.setAttribute("aria-pressed", String(on));
      }
      else if (c === "more") pikavalinta(false, true);
      else if (c === "loc") {
        Plan.locationSheet(h.sijainti, async (s) => {
          h.sijainti = s; Auto.manual(h, "tila"); Auto.manual(h, "rakenneosa"); Auto.autoKohta(h);
          if (window.FieldFill) FieldFill.apply(h);          // esim. märkätilan tyyppi ja asunto tilasta
          paintLoc(); paintStatus();
          if (saved) await Model.saveHavainto(h);
        }, { ehdotus: !!(h.auto && h.auto.tila === "seuranta"), noPart: true, title: "Valitse tila" });
      }
    });

    paintAll();
    const release = Asetukset.get("kamera.valve") ? UI.keepAwake() : () => {};
    naytaOhje();
    // Uusi havainto: pikavalinta, jos menetelmä (tai tila) valitaan itse. Ei, kun jatketaan
    // olemassa olevaa havaintoa tai kuvaus avattiin tietylle suunnitelman kohdalle.
    if (mode === "hav" && !saved && !q.menetelma && !k.oletusMenetelma && !q.kohta && !q.kaosa && !q.akkosa && !arvioTila() && Asetukset.get("pv.milloin") !== "ei") pikavalinta(true);

    /* Pikavalinta: tila (jos valitaan itse) ja menetelmä yhdellä näytöllä. Menetelmän napautus sulkee.
       Molemmissa on hakukenttä: kirjoitus rajaa listaa, ja jos osumaa ei ole, sama kenttä lisää uuden. */
    function pikavalinta(alku, pakota, ennen) {
      const pvT = Asetukset.get("pv.tila");
      // ennen = Valmis-painikkeen jatko (K3.6): kysytään vain puuttuvat, sulkeminen jatkaa tallennukseen
      const tarkistaM = !!ennen && Auto.oletusMenetelma(h) && Auto.ehdotus(h).length > 0;
      let kysyM = ennen ? !h.menetelma || tarkistaM : (!Auto.paalla("menetelma") || !!pakota);
      const kysyT = ennen ? !h.sijainti.tilaId && k.tilat.length > 0 : !pakota && !Auto.paalla("tila") && pvT !== "ei" && (pvT === "aina" || !h.sijainti.tilaId || (h.auto && h.auto.tila === "seuranta"));
      if (!kysyM && !kysyT) return;
      const vanha = root.querySelector(".qp"); if (vanha) vanha.remove();
      const g = document.createElement("div");
      g.className = "qp" + (ennen ? " qp-ennen" : "");
      const norm = (x) => String(x || "").toLowerCase().replace(/\s+/g, " ").trim();
      /* Yksinkertainen pikavalinta: ensin Havainto / Yleiskuva, sitten tila (2–4 ehdotusta) ja menetelmä
         (suunnitelman kohdat). Haku ja kaikki vaihtoehdot avautuvat vasta "Hae…"-painikkeesta. */
      let tHaku = false, mHaku = false;
      g.innerHTML = '<div class="qp-box">' +

        (ennen ? '<div class="qp-ennen-ots">Ennen tallennusta</div>' : "") +
        (kysyT ? '<div data-sec="t"><div class="qp-h">' + (ennen ? "Tila puuttuu" : "Tila") + '</div><div class="qp-trow" data-qtl></div></div>' : "") +
        (kysyM ? '<div data-sec="m"><div class="qp-h">' + (ennen ? (tarkistaM ? "Tarkista menetelmä" : "Menetelmä puuttuu") : pakota && h.menetelma ? "Vaihda menetelmä" : "Mitä kirjaat?") + '</div><p class="qp-vihje">' + (ennen ? (tarkistaM ? "Nyt valittuna " + M.menetelma(h.menetelma).nimi.toLowerCase() + ". Sanelu viittaa myös alla olevaan." : "Sanelusta ei tunnistettu menetelmää. Valitse se tai tallenna ilman.") : "Valinta ei ole pakollinen: menetelmän voi myös sanoa sanelun alussa.") + '</p><div class="qp-find" data-qmf hidden><input type="search" data-qms placeholder="Menetelmän nimi, esim. RH tai näyte" autocomplete="off" enterkeyhint="done"></div>' +
          '<div data-qml></div></div>' : '<button class="btn btn-primary" data-qok style="width:100%;margin-top:12px">Valmis</button>') +
        '<button class="qp-skip" data-qskip>' + (ennen ? "Tallenna ilman" : "Sulje") + "</button></div>";
      const tIn = g.querySelector("[data-qts]"), mIn = g.querySelector("[data-qms]");

      /* Tila yhtenä rivinä: seurannan ehdotus (tai valittu tila) ja Vaihda. Vaihda avaa sijainnin valinnan
         (haku, pohjakuva ja seurannan piste, viimeksi käytetyt). Ehdotus hyväksytään ottamalla kuva. */
      function paintT() {
        if (!kysyT) return;
        const t = h.sijainti.tilaId && Model.tila(h.sijainti.tilaId), ehdotus = t && h.auto && h.auto.tila === "seuranta";
        g.querySelector("[data-qtl]").innerHTML =
          '<span class="qp-tnimi' + (t ? "" : " tyhja") + '">' + icon("pin") + (t ? esc(Model.tilaNimi(t)) + (ehdotus ? " <small>ehdotus</small>" : "") : "Ei valittu") + "</span>" +
          '<button class="qp-vaihda" data-qtvaihda>' + (t ? "Vaihda" : "Valitse tila") + "</button>";
      }
      function paintM() {
        if (!kysyM) return;
        const q = norm(mIn.value);
        const all = M.havaintoMenetelmat();
        let html;
        if (mHaku) {
          const hits = q ? all.filter((m) => norm(m.nimi).includes(q) || norm(m.lyhyt).includes(q) || (m.sanat || []).some((w) => norm(w).includes(q))) : all;
          const exact = all.some((m) => norm(m.nimi) === q);
          html = '<div class="qp-grid qp-small">' + hits.map((m) => '<button class="qp-m" data-qm="' + esc(m.id) + '">' + esc(m.nimi) + "</button>").join("") +
            (q && !exact ? '<button class="qp-m qp-more" data-qmnew>+ Uusi menetelmä ”' + esc(mIn.value.trim()) + "”</button>" : "") + "</div>";
        } else {
          // Suunnitelman kohdat ja edellinen menetelmä; aistinvarainen aina mukana. Muut haun takana.
          let sugg = Asetukset.get("pv.suunnitelma") ? MethodPicker.ehdotukset(h.menetelma, h.id).slice(0, 5) : [];
          // K3.8: tunnistuksen epävarmat ehdotukset ensin ("todennäköinen")
          const tun = window.Auto && Auto.ehdotus ? Auto.ehdotus(h) : [];
          tun.slice().reverse().forEach((x) => { sugg = sugg.filter((y) => y.id !== x.id); sugg.unshift({ id: x.id, nimi: M.menetelma(x.id).nimi, tag: "todennäköinen" }); });
          // Yleisimmät menetelmät aina näkyvissä (uusi käyttäjä löytää esim. rakenneavauksen ilman hakua)
          ["aisti", "avaus", "rh", "pintakosteus", "nayte", "merkkiaine"].forEach((id) => {
            if (sugg.length < 8 && !sugg.some((x) => x.id === id) && all.some((m) => m.id === id)) sugg.push({ id, nimi: M.menetelma(id).nimi });
          });
          html = '<div class="qp-grid">' +
            sugg.map((x, i) => '<button class="qp-m' + (i === 0 && x.id === h.menetelma ? " qp-first" : "") + '" data-qm="' + esc(x.id) + '">' + esc(x.nimi) +
              (x.id === h.menetelma && !alku ? "<small>sama kuin edellä</small>" : x.tag ? "<small>" + esc(x.tag) + "</small>" : "") + "</button>").join("") +
            '<button class="qp-m qp-more" data-qmhaku>' + icon("list") + " Kaikki menetelmät / haku</button></div>";
        }
        g.querySelector("[data-qml]").innerHTML = html;
      }
      paintT(); paintM();
      root.appendChild(g);
      /* Haku: laatikko nousee ylös ja muut osiot piiloon, jotta näppäimistö ei peitä tuloksia */
      const vv = window.visualViewport;
      const sovita = () => { if (vv) g.style.setProperty("--qp-vh", Math.max(200, vv.height - 12) + "px"); };
      function hakuTila(osio) {
        g.classList.add("qp-typing"); g.dataset.haku = osio; sovita();
        if (vv) vv.addEventListener("resize", sovita);
      }
      function hakuPois() { g.classList.remove("qp-typing"); delete g.dataset.haku; if (vv) vv.removeEventListener("resize", sovita); }
      let suljettu = false;
      const sulje = () => { if (suljettu) return; suljettu = true; hakuPois(); g.remove(); paintAll(); if (ennen) ennen(); };
      function asetaTila(t) {
        if (window.Paikannus) Paikannus.kiinnita(t.id);
        h.sijainti.tilaId = t.id; h.sijainti.kerrosId = t.kerrosId; h.sijainti.piste = null;
        Auto.manual(h, "tila"); Auto.autoKohta(h); if (window.FieldFill) FieldFill.apply(h);
        paintLoc(); paintStatus();
        if (tIn) { tIn.value = ""; tIn.blur(); }
        hakuPois(); tHaku = false; const tf = g.querySelector("[data-qtf]"); if (tf) tf.hidden = true;
        if (!kysyM) { sulje(); return; }
        paintT();
      }
      async function uusiTila() {
        const t = await Plan.luoTila(tIn.value, h.sijainti.kerrosId, null);
        if (t) { toast("Tila lisätty: " + Model.tilaNimi(t)); asetaTila(t); }
      }
      async function uusiMenetelma() {
        const m = await MethodPicker.luo(mIn.value);
        if (m) { toast("Menetelmä lisätty. Kenttiä voi lisätä Menetelmät-sivulla.", 3000); selectMethod(m.id, true); sulje(); }
      }
      if (tIn) {
        tIn.addEventListener("focus", () => hakuTila("t"));
        tIn.addEventListener("input", paintT);
        tIn.addEventListener("keydown", (e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          const eka = g.querySelector("[data-qtl] [data-qt]:not([data-qt='__muu'])");
          if (norm(tIn.value) && eka) asetaTila(Model.tila(eka.dataset.qt)); else if (norm(tIn.value)) uusiTila();
        });
      }
      if (mIn) {
        mIn.addEventListener("focus", () => hakuTila("m"));
        mIn.addEventListener("input", paintM);
        mIn.addEventListener("keydown", (e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          const eka = g.querySelector("[data-qml] [data-qm]");
          if (norm(mIn.value) && eka) { selectMethod(eka.dataset.qm, true); sulje(); } else if (norm(mIn.value)) uusiMenetelma();
        });
      }
      g.addEventListener("click", (e) => {
        // Napautus laatikon ulkopuolelle (kameranäkymään) = Valitse myöhemmin
        if (e.target === g) { sulje(); return; }
        if (e.target.closest("[data-qtnew]")) { uusiTila(); return; }
        if (e.target.closest("[data-qmnew]")) { uusiMenetelma(); return; }
        if (e.target.closest("[data-qyk]")) { g.remove(); setMode("yk"); return; }
        if (e.target.closest("[data-qhav]")) return;
        if (e.target.closest("[data-qtvaihda]")) {
          Plan.locationSheet(h.sijainti, (sij) => {
            h.sijainti = sij; Auto.manual(h, "tila"); Auto.autoKohta(h); if (window.FieldFill) FieldFill.apply(h);
            paintLoc(); paintStatus(); paintT(); if (!kysyM && h.sijainti.tilaId) sulje();
          }, { ehdotus: !!(h.auto && h.auto.tila === "seuranta"), noPart: true, title: "Valitse tila" });
          return;
        }
        if (e.target.closest("[data-qmhaku]")) { mHaku = true; g.querySelector("[data-qmf]").hidden = false; paintM(); mIn.focus(); return; }
        const tb = e.target.closest("[data-qt]");
        if (tb) {
          if (tb.dataset.qt === "__muu") {
            Plan.locationSheet(h.sijainti, (sij) => { h.sijainti = sij; Auto.manual(h, "tila"); Auto.autoKohta(h); paintLoc(); paintStatus(); paintT(); if (!kysyM && h.sijainti.tilaId) sulje(); },
              { ehdotus: !!(h.auto && h.auto.tila === "seuranta") });
            return;
          }
          const t = Model.tila(tb.dataset.qt);
          if (t) asetaTila(t);
          return;
        }
        const mb = e.target.closest("[data-qm]");
        if (mb) {
          selectMethod(mb.dataset.qm, true);
          if (ennen && kysyT && !h.sijainti.tilaId) { kysyM = false; const ms = g.querySelector('[data-sec="m"]'); if (ms) ms.remove(); return; }   // tila vielä puuttuu
          sulje(); return;
        }
        if (e.target.closest("[data-qskip],[data-qok]")) sulje();
      });
    }

    /* Ensikäytön ohje: näytetään kerran, ohjeen saa uudelleen ?-painikkeesta */
    function naytaOhje(force) {
      let nahty = false;
      try { nahty = localStorage.getItem("ks.ohje.kuvaus") === "1"; } catch (e) { /* ohita */ }
      if (nahty && !force) return;
      const g = document.createElement("div");
      g.className = "cam-guide";
      // K4: kolme kohtaa; muut vinkit avattavina (ensikertalainen pääsee alkuun lukematta niitä)
      g.innerHTML = '<div class="cg-box"><h3>Näin kirjaat</h3><ol>' +
        "<li><b>Ota kuva.</b> Kuvia voi ottaa useita.</li>" +
        "<li><b>Sanele:</b> pidä mikrofonia pohjassa ja kerro, mitä teet ja näet, esim. ”Rakenneavaus RA1 keittiön ulkoseinän alaosaan, kipsilevy 13, mineraalivilla 100”. Menetelmä, tila ja lukemat tunnistetaan puheesta.</li>" +
        "<li><b>Valmis</b> tallentaa. Kamerassa näkyy, mitä raportti vielä tarvitsee.</li></ol>" +
        '<details class="cg-lisaa"><summary>Lisää vinkkejä</summary><ul>' +
        "<li>Menetelmän ja tilan voi valita myös itse kuvan päältä ja yläreunasta.</li>" +
        "<li>Lyhyt napautus mikrofoniin pitää sanelun päällä, kunnes napautat uudelleen. Tauot eivät katkaise sanelua.</li>" +
        "<li>Puhekomennot: ”seuraava” tallentaa ja aloittaa uuden, ”kumoa” poistaa viimeisen kuvan, ”yleiskuva” vaihtaa yleiskuviin.</li>" +
        "<li><b>Täydennä tiedot</b> avaa kirjauksen kaikki kentät.</li>" +
        "<li><b>Yleiskuva</b>-välilehdellä otat kuvia ilman kirjausta (julkisivut, tilat).</li></ul></details>" +
        '<button class="btn btn-primary" data-ok>Selvä</button></div>';
      root.appendChild(g);
      g.querySelector("[data-ok]").addEventListener("click", () => { try { localStorage.setItem("ks.ohje.kuvaus", "1"); } catch (e) { /* ohita */ } g.remove(); });
    }

    try {
      await Camera.start(video);
      $("[data-vfmsg]").classList.add("hidden");
      if (Camera.voiValaista()) $("[data-c=valo]").classList.remove("hidden");
    } catch (e) {
      $("[data-vfmsg]").innerHTML = "<div>Selaimen kameraa ei saatu käyttöön.<br>Ota kuva avaa puhelimen kamerasovelluksen.</div>";
    }

    const ehdAjastin = setInterval(() => {
      if (!alive || document.visibilityState !== "visible") return;
      if (ehdotaTila()) { paintLoc(); paintStatus(); } else paintEhd();
    }, 2000);
    S.cleanup = () => { clearInterval(ehdAjastin); alive = false; if (window.Sync) Sync.kesken = null; release(); dict.stop(); Camera.stop(); h.sanelu = ta.value; persist.flush(); };
  }

  window.Capture = { view };
})();
