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
    let mode = q.yk ? "yk" : q.laite ? "laite" : "hav";
    let ykSarja = null;   // K5.2: tämän Yleiskuva-jakson sarjatunnus   // hav = havainto, yk = yleiskuva, laite = olosuhdeseurannan mittalaite (K3.9)
    // K5.1: kuvatyyppi kameran avautuessa (asetus), kun kameraa ei avattu tiettyyn kirjaukseen tai kohtaan
    if (mode === "hav" && !havaintoId && !q.menetelma && !q.kohta && !q.rivi && !q.kaosa && !q.akkosa) {
      const alku = Asetukset.get("kamera.alku");
      let ed = "hav"; try { ed = localStorage.getItem("ks.k5.alku") || "hav"; } catch (e) { /* ohita */ }
      if (alku === "yk" || (alku === "edellinen" && ed === "yk")) mode = "yk";
    }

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

    /* ---------- K5: kuvatyypit ----------
       Kamera näyttää vain raporttityypin ja suunnitelman tarvitsemat tyypit; muut Muu-painikkeen takana.
       Tyyppi kertoo, minne kuva menee (rivi kuvatyyppien alla). Lukema ja Näyte palaavat kuvan jälkeen Havaintoon. */
    const TYYPIT = {
      yk: { l: "Yleiskuva", ic: "image", c: "#9fb8e8", selite: "Tila tai julkisivu kokonaisuutena. Ei kuulu mihinkään kirjaukseen, menee raportin yleiskuviin." },
      hav: { l: "Havainto", ic: "cam", c: "#ffffff", selite: "Kuva siitä, mitä tutkit: vaurio, rakenne, avaus. Liitetään nykyiseen kirjaukseen." },
      lukema: { l: "Lukema", ic: "mittari", c: "#f2b84b", selite: "Kuvaa mittarin näyttö. Kirjuri kysyy lukeman heti tai myöhemmin." },
      nayte: { l: "Näyte", ic: "nayte", c: "#7cc4a0", selite: "Kuvaa näytepussi tai näytteenottokohta. Saat näytenumeron, jonka kirjoitat pussiin." },
      laite: { l: "Seuranta", ic: "pin", c: "#c9a7ef", selite: "Olosuhdeseurannan mittalaite sijoituspaikallaan. Menee olosuhdeseurantaan, ei kirjauksiin." },
      piirustus: { l: "Piirustus", ic: "list", c: "#d9d4c7", selite: "Paperipiirustus tai muu asiakirja. Menee lähtötietoihin, ei kirjauksiin. Kuvaa suoraan ylhäältä." }
    };
    const JARJ = ["yk", "hav", "lukema", "nayte", "laite", "piirustus"];
    const lomakeM = !arvioTila() && k.oletusMenetelma && M.menetelma(k.oletusMenetelma).lomake ? k.oletusMenetelma : null;
    function tyypitNakyvissa() {
      const r = k.raportti || "tutkimusseloste", suun = (k.suunnitelma || []).filter((p) => !p.pois).map((p) => p.menetelma);
      const mitt = (id) => { const m = M.menetelma(id); return m && (m.kentat || []).some((f) => f.mittaus); };
      const on = { yk: true, hav: true };
      on.lukema = arvioTila() ? r === "asuntokauppa" : !["haittaaine", "kuntoarvio"].includes(r) || suun.some(mitt);
      on.nayte = ["katselmus", "tutkimusseloste", "haittaaine"].includes(r) || suun.some((id) => id === "nayte") || (k.suunnitelma || []).some((p) => p.naytteet);
      on.laite = suun.some((id) => M.menetelma(id).seuranta) || (k.seuranta || []).some((x) => !x.loppu);
      (k.kuvatyypit || []).forEach((t) => { on[t] = true; });
      // K5.1: asetus Näkyvät kuvatyypit
      const tapa = Asetukset.get("kamera.tyypitTapa"), valitut = Asetukset.get("kamera.tyypit") || [];
      if (tapa === "lisaa") valitut.forEach((t) => { on[t] = true; });
      if (tapa === "vain") { JARJ.forEach((t) => { on[t] = valitut.includes(t) || (k.kuvatyypit || []).includes(t); }); }
      if (!on[mode] && TYYPIT[mode]) on[mode] = true;
      return JARJ.filter((t) => on[t]);
    }

    document.getElementById("app").innerHTML =
      '<div class="cam k5">' +
      '<div class="viewfinder"><video autoplay playsinline muted></video><div class="flash"></div>' +
      '<div class="vf-msg" data-vfmsg>Käynnistetään kameraa…</div>' +
      '<div class="vf-focus" data-focus></div>' +
      '<div class="k-ykmerkki" aria-hidden="true">YLEISKUVA<small>ei kirjaukseen</small></div>' +
      '<div class="cam-top">' +
      '<button class="cam-paluu" data-c="close" aria-label="Tallenna ja palaa kohteeseen">' + icon("back") + "</button>" +
      '<button class="loc-chip" data-c="loc">' + icon("pin") + '<span class="txt"><b data-loc></b><small data-locsub></small></span></button>' +
      '<button class="cam-kuultua" data-c="kuultua" aria-label="Kuultua: tilaajan kertoma">' + icon("puhe") + "<span>Kuultua</span></button>" +
      "</div>" +
      '<div class="cam-rivi2"><button class="k-pilleri" data-c="kirjaus"><span data-pill></span></button>' +
      '<button class="vf-prev hidden" data-c="prev"></button>' +
      '<button class="cam-round cam-valo" data-c="valo" aria-label="Valo" aria-pressed="false">' + icon("flash") + "</button></div>" +
      '<div class="dict-live hidden" data-live aria-live="polite"><div class="dl-h"><span class="rec"></span><span data-lst>Sanelu</span></div><div class="dl-t" data-prev></div></div>' +
      '<div class="k-vihje" data-mhint></div>' +
      '<div class="cp-ehd hidden" data-ehd></div>' +
      '<div class="k-pino" data-thumbs></div>' +
      '<div class="k-zoom" data-zoomw><div class="k-viivain" data-viivain></div><button class="vf-zoom" data-c="zoom" aria-label="Zoomaa: napauta tai vedä sivulle">1×</button></div>' +
      // Vanhat kentät piilossa (tila, tarkistuslista ja menetelmä näkyvät kirjauksen ikkunassa)
      '<div class="k-piilo" aria-hidden="true"><div class="vf-count"><span data-count></span></div><button class="vf-method meta-chip" data-c="more" tabindex="-1"><span data-mname></span></button>' +
      '<p data-ykinfo></p><p data-laiteinfo></p><p class="cp-muista" data-muista></p><div data-opas></div><button class="cp-need" data-c="need" data-need tabindex="-1"></button>' +
      '<button class="card-link" data-c="card" tabindex="-1"><span data-cl></span></button><textarea data-text tabindex="-1"></textarea><button data-c="valmis" tabindex="-1"></button></div>' +
      "</div>" +
      '<div class="cam-bottom k5-ala">' +
      '<div class="k-tyypit" role="tablist" data-tyypit></div>' +
      '<div class="k-minne" data-minne></div>' +
      '<div class="k-napit">' +
      '<button class="cam-side mic" data-mic aria-label="Kirjoita tai sanele: napauta kirjoittaaksesi, pidä pohjassa sanellaksesi"><span class="c" data-micic>' + icon("mic") + '</span><span data-miclbl>Kirjoita / sanele</span></button>' +
      '<button class="shutter" data-c="shot" aria-label="Ota kuva"><span></span></button>' +
      '<button class="cam-side k-uusi" data-c="uusi"><span class="c" data-uusiic>' + icon("plus") + '</span><span data-uusil>Uusi kirjaus</span></button>' +
      "</div></div></div>";

    const root = document.querySelector(".cam");
    root.classList.toggle("yk-korostus", Asetukset.get("kamera.ykKorostus") !== false);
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
        $("[data-mname]").textContent = "Olosuhdeseuranta · " + (nr ? Seuranta.tunnus({ nro: nr }) : "uusi mittalaite");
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
      const nayta = Asetukset.get("kamera.opas") && mode === "hav" && n < 5 && !(h.sanelu || "").trim() && !(() => { try { return dict.active; } catch (e) { return false; } })();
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
      const ehOn = Asetukset.get("kamera.ehdotukset");   // K5.1
      const eh = ehOn && mode === "hav" && window.Auto && Auto.ehdotus ? Auto.ehdotus(h) : [];
      const laite = Asetukset.get("kamera.mittalaite") && mode === "hav" && laiteVihje.has(h.id) && (!h.menetelma || Auto.oletusMenetelma(h));
      const lv = ehOn && mode === "hav" && lisaVihje.get(h.id);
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
      paintPill(); paintMinne();
    }
    /* K5: kirjauksen pilleri (vasen yläkulma): numero, kuvat, puutteet. Napautus avaa kirjauksen ikkunan. */
    const nimiK = () => (arvioTila() ? "Havainto" : "Kirjaus");
    function puutteetNyt() { return window.Check && Check.purkuPuutteet ? Check.purkuPuutteet(h) : []; }
    function paintPill() {
      const el = $("[data-pill]"); if (!el) return;
      const pill = $(".k-pilleri");
      if (["yk", "laite", "piirustus"].includes(mode)) {
        const n = mode === "yk" ? (k.yleiskuvat || []).length : mode === "laite" ? (k.seuranta || []).length : KaLahto.siirra(k).length;
        el.innerHTML = esc(TYYPIT[mode].l === "Seuranta" ? "Olosuhdeseuranta" : TYYPIT[mode].l === "Piirustus" ? "Piirustukset" : "Yleiskuvat") + " · <b>" + n + "</b>" +
          (mode === "yk" && n ? ' · <span class="k-tayd">Muuta ›</span>' : "");
        pill.classList.remove("valmis", "puuttuu"); pill.disabled = !(mode === "yk" && n); return;
      }
      pill.disabled = false;
      if (lomakeM === "vss" && h.menetelma === "vss") {
        const rivit = M.kentat(h).filter((f) => f.okv), tehty = rivit.filter((f) => h.kentat[f.k]).length;
        el.innerHTML = "VSS-tarkastus · <b>" + tehty + "/" + rivit.length + "</b> riviä · <span class=\"k-tayd\">Lista ›</span>";
        pill.classList.toggle("valmis", tehty === rivit.length); return;
      }
      const sis = hasContent(), pu = sis ? puutteetNyt() : [];
      const m = h.menetelma && h.menetelma !== "aisti" && !arvioTila() ? M.menetelma(h.menetelma).lyhyt || M.menetelma(h.menetelma).nimi : "";
      el.innerHTML = (h.nro && sis ? nimiK() + " <b>" + nro(h) + "</b>" : (arvioTila() ? "Uusi havainto" : "Uusi kirjaus")) + (m ? " · " + esc(m) : "") + " · " + h.kuvat.length + (h.kuvat.length === 1 ? " kuva" : " kuvaa") +
        (!sis ? "" : h.valmis && !pu.length ? ' · <span class="k-tayd">✓ valmis</span>' : ' · <span class="k-tayd">Täydennä ›</span>');
      pill.classList.toggle("valmis", !!(sis && h.valmis && !pu.length));
    }
    function paintMinne() {
      const el = $("[data-minne]"); if (!el) return;
      const t = h.sijainti.tilaId && Model.tila(h.sijainti.tilaId), tila = t ? Model.tilaNimi(t) : "tila valitsematta";
      const kn = h.nro ? nro(h) : "";
      const riviF = q.rivi && h.menetelma && M.kentat(h).find((f) => f.k === q.rivi);
      const txt = {
        yk: "Menee <b>yleiskuviin</b> · " + esc(tila),
        hav: riviF ? "Menee riviin <b>" + esc(riviF.l) + "</b>" : "Menee " + (hasContent() && kn ? (arvioTila() ? "havaintoon" : "kirjaukseen") + " <b>" + esc(kn) + "</b>" : (arvioTila() ? "<b>uuteen havaintoon</b>" : "<b>uuteen kirjaukseen</b>")) + " · " + esc(tila),
        lukema: "Lukema " + (arvioTila() ? "havaintoon" : "kirjaukseen") + " <b>" + esc(kn) + "</b> · kysytään arvo",
        nayte: "Näyte " + (h.kuvat.length || (h.sanelu || "").trim() ? "kirjaukseen <b>" + esc(kn) + "</b>" : "<b>omaksi kirjaukseksi</b>") + " · saat näytenumeron",
        laite: "Menee <b>olosuhdeseurantaan</b> · " + esc(tila),
        piirustus: "Menee <b>lähtötietoihin</b> · ei kirjaukseen"
      }[mode] || "";
      el.innerHTML = txt;
      root.style.setProperty("--kc", (TYYPIT[mode] || TYYPIT.hav).c);
    }
    function paintTyypit() {
      const el = $("[data-tyypit]"); if (!el) return;
      const nak = tyypitNakyvissa(), piilo = JARJ.filter((t) => !nak.includes(t));
      el.innerHTML = nak.map((t) => '<button role="tab" data-tyyppi="' + t + '" aria-selected="' + (t === mode) + '">' + icon(TYYPIT[t].ic) + esc(TYYPIT[t].l) + "</button>").join("") +
        (piilo.length ? '<button data-c="muut" class="k-muu">' + icon("plus") + "Muu</button>" : '<button data-c="muut" class="k-muu">' + icon("plus") + "Muu</button>");
      const sel = el.querySelector('[aria-selected="true"]'); if (sel && sel.scrollIntoView) try { sel.scrollIntoView({ inline: "center", block: "nearest" }); } catch (e) { /* ohita */ }
      // Oikean alakulman painike: lomakeraportissa tarkastuslista, kuntoarviossa uusi havainto
      const vss = lomakeM === "vss";
      $("[data-uusil]").textContent = vss ? "Tarkastuslista" : arvioTila() ? "Uusi havainto" : "Uusi kirjaus";
      $("[data-uusiic]").innerHTML = icon(vss ? "list" : "plus");
    }
    let vihjeAjastin = null;
    function naytaTyyppiVihje(t) {
      let n = 0; try { n = +localStorage.getItem("ks.k5.vihje." + t) || 0; localStorage.setItem("ks.k5.vihje." + t, String(n + 1)); } catch (e) { /* ohita */ }
      if (n >= (+Asetukset.get("kamera.vihjeet"))) return;   // selitys näytetään (oletus viidesti) tyyppiä kohden; K5.1 asetus
      const el = $("[data-mhint]"); if (!el) return;
      el.innerHTML = "<b>" + esc(TYYPIT[t].l === "Seuranta" ? "Seurantalaite" : TYYPIT[t].l === "Piirustus" ? "Piirustus tai asiakirja" : TYYPIT[t].l) + "</b>" + esc(TYYPIT[t].selite);
      el.classList.add("on"); clearTimeout(vihjeAjastin); vihjeAjastin = setTimeout(() => el.classList.remove("on"), 3200);
    }
    async function paintThumbs() {
      if (mode === "yk") return paintYk();
      const last = h.kuvat.slice(-1);
      await Model.ensureUrls(last);
      $("[data-thumbs]").innerHTML = (last.length ? '<button class="k-th" data-c="kirjaus" aria-label="Kirjauksen kuvat"><img src="' + Model.url(last[0]) + '" alt=""><span class="k-badge">' + h.kuvat.length + "</span></button>" : "") +
        '<button class="k-galleria" data-c="galleria" aria-label="Lisää kuvia puhelimen galleriasta">' + icon("image") + "</button>";
      paintStatus();
    }
    function paintAll() { ta.value = h.sanelu || ""; paintLoc(); paintMethods(); paintTulos(); paintThumbs(); paintMode(); paintTyypit(); try { paintMic(); } catch (e) { /* ennen sanelun alustusta */ } }
    /* Tila: Havainto / Yleiskuva */
    function paintMode() {
      const yk = mode === "yk";
      root.classList.toggle("mode-yk", yk);
      root.querySelectorAll("[data-tyyppi]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tyyppi === mode)));
      ["lukema", "nayte", "piirustus"].forEach((t) => root.classList.toggle("mode-" + t, mode === t));
      $("[data-ykinfo]").classList.toggle("hidden", !yk);
      $("[data-laiteinfo]").classList.toggle("hidden", mode !== "laite");
      root.classList.toggle("mode-laite", mode === "laite");
      if (yk) paintYk(); else paintThumbs0();
    }
    async function paintYk() {
      const l = (S.kohde.yleiskuvat || []);
      const last = l.slice(-1).map((y) => y.kuva);
      await Model.ensureUrls(last);
      $("[data-thumbs]").innerHTML = (last.length ? '<button class="k-th" data-c="ykmuuta" aria-label="Yleiskuvat: muuta kirjaukseksi"><img src="' + Model.url(last[0]) + '" alt=""><span class="k-badge">' + l.length + "</span></button>" : "") +
        '<button class="k-galleria" data-c="galleria" aria-label="Lisää yleiskuvia galleriasta">' + icon("image") + "</button>";
      $("[data-count]").textContent = "Yleiskuvat · " + l.length;
      paintPill(); paintMinne();
      $("[data-c=prev]").classList.add("hidden");
    }
    function paintThumbs0() { if (mode !== "yk") paintThumbs(); }
    // Piirustus- ja seurantatilassa kirjauksen kuvia ei näytetä pinossa
    const kirjausTila = () => ["hav", "lukema", "nayte"].includes(mode);
    async function setMode(m, hiljaa) {
      if (m === mode) return;
      const ennen = mode, sarjaEnnen = ykSarja;
      const kirjausEnnen = saved && h.kuvat.length && ["hav", "lukema", "nayte"].includes(mode) && Date.now() - (h.created || 0) < 20 * 60000 ? h : null;
      if (ennen === "yk") ykSarja = null;          // uusi Yleiskuva-jakso = uusi sarja
      // Yleiskuva ja seurantalaite eivät kuulu kirjaukseen: kesken oleva kirjaus tallennetaan ja seuraava alkaa tyhjänä
      if (m === "yk" || m === "laite") { await flush(); if (saved) { prevId = h.id; h = newObservation({ menetelma: m === "laite" ? null : h.menetelma, eiMenetelmaa: m === "laite", kaOsa: h.kaOsa, akkOsa: h.akkOsa, kaCarry: true, tilaId: h.sijainti.tilaId, kerrosId: h.sijainti.kerrosId }); saved = false; syncUrl(); } }
      if (mode === "laite" && !saved) h.menetelma = h.menetelma || (Auto.paalla("menetelma") ? "aisti" : null);
      mode = m;
      if (m === "hav" || m === "yk") { try { localStorage.setItem("ks.k5.alku", m); } catch (e) { /* ohita */ } }
      ehdotaTila();
      try { history.replaceState(null, "", "#/k/" + k.id + "/kuvaus" + (saved ? "/" + h.id : "") + (mode === "yk" ? "?yk=1" : mode === "laite" ? "?laite=1" : "")); } catch (e) { /* ei historiaa */ }
      paintAll(); paintStatus();
      if (!hiljaa) naytaTyyppiVihje(m);
      if (!hiljaa && Asetukset.get("kamera.ykMuuta") !== false) tarjoaSiirto(ennen, m, sarjaEnnen, kirjausEnnen);
    }
    /* K5.2: kuvatyypin vaihdon jälkeen tarjotaan äsken otetun sarjan siirtoa uuteen tyyppiin
       (kenttäpalaute: yleiskuvina kuvattu sarja olisi pitänyt olla havainto, tai päinvastoin) */
    function tarjoaSiirto(ennen, m, sarjaId, kirjaus) {
      const KIRJ = ["hav", "lukema", "nayte"];
      if (ennen === "yk" && KIRJ.includes(m) && sarjaId) {
        const ids = Yleiskuvat.lista().filter((y) => y.sarja === sarjaId).map((y) => y.id);
        if (!ids.length) return;
        toast("Äsken " + ids.length + (ids.length === 1 ? " yleiskuva" : " yleiskuvaa") + ". Siirretäänkö " + Yleiskuvat.tyyppiNimi(m) + "?", 7000,
          { label: "Siirrä", fn: async () => { await pendingShots; const c = await Yleiskuvat.muunna(ids, m); if (c) ykSiirretty(c, m); } });
      } else if (KIRJ.includes(ennen) && m === "yk" && kirjaus && Model.havainto(kirjaus.id)) {
        const n = kirjaus.kuvat.length;
        toast("Kirjauksessa " + nro(kirjaus) + " " + n + (n === 1 ? " kuva" : " kuvaa") + ". Siirretäänkö yleiskuviksi?", 7000,
          { label: "Siirrä", fn: () => kirjausYleiskuviksi(Model.havainto(kirjaus.id)) } );
      }
    }
    async function kirjausYleiskuviksi(x) {
      if (!x || !(await Yleiskuvat.varmistaYleiskuviksi(x))) return;
      ykJalkeen(x, await Yleiskuvat.yleiskuviksi(x));
    }
    function ykJalkeen(x, r) {
      if (prevId === x.id) prevId = null;
      if (h.id === x.id) { h = newObservation({ menetelma: x.menetelma, tilaId: x.sijainti.tilaId, kerrosId: x.sijainti.kerrosId }); saved = false; }
      ykSarja = r.sarja;                            // seuraavat yleiskuvat jatkavat samaa sarjaa
      if (mode !== "yk") { mode = "yk"; try { localStorage.setItem("ks.k5.alku", "yk"); } catch (e) { /* ohita */ } }
      try { history.replaceState(null, "", "#/k/" + k.id + "/kuvaus?yk=1"); } catch (e) { /* ohita */ }
      paintAll(); paintStatus();
      toast(r.n + (r.n === 1 ? " kuva" : " kuvaa") + " siirretty yleiskuviksi", 2400);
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
    /* K5: sanelu menee joko kirjauksen kuvaukseen (oma) tai Kuultua-palkkiin (tilaajan kertoma) */
    let sanelunKohde = "oma", palkki = null;   // palkki = { tyyppi, el, ta, close }
    const dict = new Dictation({
      onCommit: (text) => {
        if (sanelunKohde === "kuult") {
          if (palkki && palkki.tyyppi === "kuult") { palkki.ta.value = DictButton.appendText(palkki.ta.value, text); }
          return;
        }
        // K5.1: puhekomennot voi kytkeä pois asetuksista
        const kom = Asetukset.get("sanelu.komennot") ? Komennot.tulkitse(text) : { teksti: String(text || "").trim(), seuraava: false, kumoa: false, yleiskuva: false };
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
          if (palkki && palkki.tyyppi === "oma") palkki.ta.value = ta.value;
          persist();
          autoP = runAuto();
        }
        if (kom.toiminto === "kunnossa") { const n = Taidot.kunnossa(h); paintStatus(); if (saved) persist(); toast(n + " kohtaa merkitty kunnossa"); }
        else if (kom.toiminto && /^tulos:/.test(kom.toiminto)) { h.tulos = kom.toiminto.slice(6); Auto.manual(h, "tulos"); paintStatus(); if (saved) persist(); }
        else if (kom.toiminto && /^menetelma:/.test(kom.toiminto)) { selectMethod(kom.toiminto.slice(10)); }
        if (kom.seuraava) autoP.then(() => next());
      },
      onPreview: (t) => { $("[data-prev]").textContent = t || "Puhu nyt…"; if (palkki) { const pv = palkki.el.querySelector("[data-pv]"); if (pv) pv.textContent = t || "Puhu nyt…"; } },
      onState: (st, msg) => {
        paintOpas();
        const on = st === "listening" || st === "recording";
        live.classList.toggle("hidden", !on || !!palkki);
        if (palkki) { const pv = palkki.el.querySelector("[data-pv]"), mb = palkki.el.querySelector("[data-pmic]"); if (pv) pv.classList.toggle("hidden", !on); if (mb) mb.classList.toggle("rec", on); }
        $("[data-lst]").textContent = st === "recording" ? "Äänitetään" : dict.locked ? "Sanelu (napauta mikrofonia lopettaaksesi)" : "Sanelu: vapauta kun valmis";
        if (on) $("[data-prev]").textContent = msg || "Puhu nyt…";
        if ((st === "error" || st === "empty") && msg) toast(msg, 4000);
        paintMic();
      },
      onAudio: async (blob) => {
        const id = await DB.putFile(k.id, blob, { kind: "aanite", havaintoId: h.id });
        h.aanitteet = (h.aanitteet || []).concat(id);
        await saveNow(); paintStatus();
        toast("Äänite tallennettu havaintoon");
      }
    });
    function paintMic() {
      const on = dict.active && !palkki;
      $("[data-micic]").innerHTML = on ? icon("stop") : icon("mic");
      $("[data-mic]").classList.toggle("mic-on", on);
      const tapa = Asetukset.get("kamera.mic");
      $("[data-miclbl]").textContent = on ? "Vapauta: valmis" : tapa === "kirjoita" ? "Kirjoita" : tapa === "sanele" ? "Sanele" : "Kirjoita / sanele";
    }
    /* Vasen alakulma: napautus avaa kirjoituspalkin (näppäimistö), pohjassa pito sanelee heti palkkiin */
    (function () {
      const b = $("[data-mic]"); let ajastin = null, pito = false, pid = null;
      b.addEventListener("contextmenu", (e) => e.preventDefault());
      b.addEventListener("pointerdown", (e) => {
        if (e.button > 0) return; e.preventDefault(); pito = false; pid = e.pointerId;
        try { b.setPointerCapture(pid); } catch (err) { /* ohita */ }
        const tapa = Asetukset.get("kamera.mic");   // K5.1
        if (tapa === "kirjoita") return;
        ajastin = setTimeout(() => { pito = true; DictButton.buzz(15); avaaPalkki("oma", true); }, +Asetukset.get("kamera.pito") || 380);
      });
      const vapaa = (e) => {
        if (pid === null || (e && e.pointerId !== pid)) return; pid = null;
        clearTimeout(ajastin);
        // Pito = radiopuhelin: vapautus lopettaa sanelun, tallentaa ja sulkee palkin, jotta kuvaamista voi jatkaa heti
        if (pito) { if (dict.active) dict.stop(); pito = false; if (palkki) palkki.close("pito"); return; }
        avaaPalkki("oma", Asetukset.get("kamera.mic") === "sanele");
      };
      b.addEventListener("pointerup", vapaa); b.addEventListener("pointercancel", () => { clearTimeout(ajastin); pid = null; });
      b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); avaaPalkki("oma", Asetukset.get("kamera.mic") === "sanele"); } });
    })();
    /* Kirjoitus- ja sanelupalkki alareunassa. Napautus kuvaan (taustaan) sulkee ja tallentaa: mitään ei menetetä. */
    function avaaPalkki(tyyppi, saneleHeti) {
      if (palkki) return;
      const kuult = tyyppi === "kuult";
      const t = h.sijainti.tilaId && Model.tila(h.sijainti.tilaId);
      sanelunKohde = tyyppi;
      const ref = UI.sheet('<div class="k-palkki">' +
        '<div class="kp-otsikko"><span>' + (kuult ? "Tallentuu " + (t ? "tilaan " + esc(Model.tilaNimi(t)) : "kohteeseen") : "Kuvaus " + (arvioTila() ? "havaintoon " : "kirjaukseen ") + esc(h.nro ? nro(h) : "") + (t ? " · " + esc(Model.tilaNimi(t)) : "")) + "</span>" +
        (kuult ? '<span class="kp-tag">TILAAJA KERTOI</span>' : "") + "</div>" +
        '<div class="kp-rivi"><textarea data-pta rows="3" placeholder="' + (kuult ? "Mitä tilaaja kertoi…" : "Kirjoita havainto…") + '"></textarea>' +
        '<div class="kp-napit"><button class="kp-mic" data-pmic aria-label="Sanele">' + icon("mic") + '</button><button class="kp-ok" data-pok aria-label="Tallenna">' + icon("ok") + "</button></div></div>" +
        '<div class="kp-esikatselu hidden" data-pv></div>' +
        '<p class="kp-ohje">Kirjoita tai paina mikrofonia ja puhu. Napautus kuvaan sulkee ja tallentaa.</p></div>',
        (el, close) => {
          const pta = el.querySelector("[data-pta]");
          palkki = { tyyppi, el, ta: pta, close };
          pta.value = kuult ? "" : ta.value; palkki.alku = pta.value.trim();
          pta.addEventListener("input", () => { if (!kuult) { ta.value = pta.value; h.sanelu = pta.value; persist(); autoSoon(); } });
          pta.addEventListener("pointerdown", () => { if (dict.active) dict.stop(); });
          const mb = el.querySelector("[data-pmic]");
          mb.addEventListener("click", () => { if (dict.active) dict.stop(); else { dict.start(); dict.locked = true; } });
          el.querySelector("[data-pok]").addEventListener("click", () => close("ok"));
          if (saneleHeti) { dict.start(); } else setTimeout(() => pta.focus(), 60);
        }, { onClose: () => suljePalkki() });
      ref.el.parentNode.classList.add("k-palkki-bg");
      paintMic();
    }
    async function suljePalkki() {
      if (!palkki) return;
      const p0 = palkki;
      if (dict.active) dict.stop();
      for (let i = 0; i < 30 && dict.rec; i++) await new Promise((r) => setTimeout(r, 50));
      const teksti = p0.ta.value.trim();
      palkki = null; sanelunKohde = "oma"; paintMic();
      if (p0.tyyppi === "kuult") {
        if (!teksti) return;
        const n = { id: DB.uid("m_"), teksti, lahde: "tilaaja", sijainti: { kerrosId: h.sijainti.kerrosId || null, tilaId: h.sijainti.tilaId || null }, luotu: Date.now(), muokattu: Date.now() };
        k.muistiinpanot = (k.muistiinpanot || []).concat(n);
        await Model.saveKohde();
        toast("Tallennettu: tilaaja kertoi", 2200);
        return;
      }
      ta.value = p0.ta.value; h.sanelu = ta.value;
      if (hasContent()) { autoSoon.cancel(); await saveNow(); autoP = runAuto(); }
      paintStatus();
      if (teksti && teksti !== p0.alku) toast("Kuvaus tallennettu " + (arvioTila() ? "havaintoon " : "kirjaukseen ") + (h.nro ? nro(h) : ""), 2000);
    }

    /* ---------- Kuvat ---------- */
    async function addPhoto(blob, lahde) {
      const id = await DB.putFile(k.id, blob, Object.assign({ kind: "kuva", havaintoId: h.id }, lahde ? { lahde } : {}));
      const kohdeH = h;
      h.kuvat.push(id);
      if (q.rivi && h.menetelma && M.kentat(h).some((f) => f.k === q.rivi)) { h.riviKuvat = h.riviKuvat || {}; (h.riviKuvat[q.rivi] = h.riviKuvat[q.rivi] || []).push(id); }
      hyvaksyEhdotus();
      await saveNow();
      paintThumbs();
      roomFromPhoto(h, blob);
      nayttoVihje(kohdeH, blob);
      kuvaVihje(kohdeH, blob, id);
      if (lahde !== "lukema" && lahde !== "nayte" && lahde !== "laite") toast("Kuva " + h.kuvat.length + " tallennettu", 2500, { label: "Kumoa", fn: () => kumoaKuva(id, kohdeH) });
      return id;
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
      if (!ykSarja) ykSarja = DB.uid("s_");
      await Yleiskuvat.lisaa(blob, h.sijainti, ykSarja);
      paintYk();
      // K5.2: vahingossa otettu sarja on heti siirrettävissä toiseen kuvatyyppiin
      const n = Yleiskuvat.lista().filter((y) => y.sarja === ykSarja).length;
      if (Asetukset.get("kamera.ykMuuta") !== false) toast("Yleiskuva " + n + " tässä sarjassa", 2200, { label: "Vaihda tyyppi", fn: () => ykMuutaIkkuna() });
    }
    /* K5.2: yleiskuva(t) kirjaukseksi kamerassa: valitaan viimeisimmistä, ja kamera jatkaa uudessa kirjauksessa */
    function ykSiirretty(c, tyyppi) { return ykMuutaValmis(c, tyyppi); }
    function ykMuutaIkkuna() {
      const nyt = ykSarja ? Yleiskuvat.lista().filter((y) => y.sarja === ykSarja).map((y) => y.id) : null;
      Yleiskuvat.muutaIkkuna({ valitut: nyt, valmis: (c, tyyppi) => ykMuutaValmis(c, tyyppi) });
    }
    async function ykMuutaValmis(c, tyyppi) {
      ykSarja = null;
      mode = "hav";
      try { localStorage.setItem("ks.k5.alku", "hav"); } catch (e) { /* ohita */ }
      await switchTo(c.id);
      paintStatus();
      Yleiskuvat.muutettuToast(c, c.kuvat.length, tyyppi);
      if (tyyppi === "nayte") nayteIkkuna(c);
      else if (tyyppi === "lukema" && c.kuvat.length) lukemaIkkuna(c.kuvat[0]);
    }
    /* ---------- K5: kuvatyyppien ikkunat ---------- */
    // Ikkunan sulkeminen poistaa sen historiamerkinnän viiveellä: osoitteen vaihto vasta sen jälkeen (muuten näkymä piirtyy uudelleen)
    const suljettu = () => new Promise((r) => setTimeout(r, 80));
    async function addPiirustus(blob) {
      const n = await KaLahto.tallennaKuvina([new File([blob], "", { type: blob.type || "image/jpeg" })]);
      toast("Piirustus tallennettu lähtötietoihin (" + KaLahto.siirra(k).filter((x) => x.tapa === "kuva").length + ")", 2400);
      paintPill();
      return n;
    }
    // K5.1: yksiköt asetuksista (painikkeen teksti = yksikkö); Muu aina viimeisenä
    const YKS = (() => { const l = Asetukset.pari("lukema.yksikot").filter((x) => x[0].toLowerCase() !== "muu"); return (l.length ? l : [["RH %", "% RH"], ["°C", "°C"], ["Puu %", "paino-%"], ["Pa", "Pa"], ["Digit", "digit"]]).concat([["Muu", ""]]); })();
    // Pelkkä yksikkö riittää menetelmäksi, kun kirjauksen menetelmä on vielä oletus (aistinvarainen)
    const YKS_MENETELMA = { "Pa": ["paine", "paine"], "paino-%": ["puukosteus", "arvo"], "digit": ["pintakosteus", "arvo"] };
    function lukemaKentat() {
      const kuvassa = (f) => window.Kuvasta && Kuvasta.tila(h, f) === "kuva";
      return h.menetelma && !Auto.oletusMenetelma(h) ? M.kentat(h).filter((f) => f.t === "num" && f.mittaus && !kuvassa(f)) : [];
    }
    function lukemaIkkuna(kuvaId) {
      const kentat = lukemaKentat();
      let vaihto = 0; try { vaihto = Asetukset.get("lukema.oletus") === "ensimmainen" ? 0 : +localStorage.getItem("ks.k5.yks") || 0; } catch (e) { /* ohita */ }
      if (!(vaihto < YKS.length)) vaihto = 0;
      let valinta = kentat.length ? "k:" + (kentat.find((f) => h.kentat[f.k] == null || h.kentat[f.k] === "") || kentat[0]).k : "y:" + vaihto, arvo = "";
      const nykyinen = () => (h.lukemat || []).filter((l) => l.kuva === kuvaId).slice(-1)[0];
      Model.ensureUrls([kuvaId]);
      const ref = UI.sheet('<div class="k-lukema"><div class="kl-ots"><img src="' + Model.url(kuvaId) + '" alt=""><div><h3>Lukema kuvasta</h3><p class="hint">Näppäile nyt tai jätä myöhemmäksi. Kuva säilyy, ja lukeman voi lukea siitä Purussa.</p></div></div>' +
        '<div class="chips" data-yks></div><div class="kl-arvo" data-arvo></div><div class="kl-pad" data-pad></div>' +
        '<div class="row-btns"><button class="btn" data-l="myoh">Myöhemmin</button><button class="btn" data-l="toinen">+ Toinen arvo</button><button class="btn btn-primary" data-l="ok">Tallenna</button></div></div>',
        (el, close) => {
          const yk = () => { if (valinta[0] === "k") { const f = kentat.find((x) => "k:" + x.k === valinta); return { l: f.l, u: f.u || "", f }; } const y = YKS[+valinta.slice(2)] || YKS[0]; return { l: y[0], u: y[1] }; };
          const piirra = () => {
            el.querySelector("[data-yks]").innerHTML = (kentat.length ? kentat.map((f) => ["k:" + f.k, f.l + (f.u ? " · " + f.u : "")]) : YKS.map((y, i) => ["y:" + i, y[0]]))
              .map(([v, l]) => '<button class="chip" data-v="' + esc(v) + '" aria-pressed="' + (v === valinta) + '">' + esc(l) + "</button>").join("");
            el.querySelector("[data-arvo]").innerHTML = esc(arvo || "–") + " <small>" + esc(yk().u) + "</small>";
          };
          el.querySelector("[data-pad]").innerHTML = ["7", "8", "9", "⌫", "4", "5", "6", "−", "1", "2", "3", ",", "0"].map((x) => '<button data-p="' + x + '"' + (x === "0" ? ' class="w2"' : "") + ">" + x + "</button>").join("") + '<button class="w2 ok" data-p="ok" aria-label="Tallenna">✓</button>';
          const tallenna = () => {
            const l = nykyinen(); if (!l) return;
            if (!arvo) return;
            const y = yk(), v = arvo.replace("−", "-").replace(",", ".");
            l.arvo = v; l.yks = y.u || null;
            if (y.f) { l.kentta = y.f.k; if (h.kentat[y.f.k] == null || h.kentat[y.f.k] === "") { h.kentat[y.f.k] = v; Auto.manual(h, "k:" + y.f.k); } }
            else {
              try { localStorage.setItem("ks.k5.yks", valinta.slice(2)); } catch (e) { /* ohita */ }
              const mm = YKS_MENETELMA[y.u];
              if (mm && (!h.menetelma || Auto.oletusMenetelma(h)) && M.MENETELMAT.some((x) => x.id === mm[0] && !x.piilotettu)) {
                selectMethod(mm[0], true);
                const f = M.kentat(h).find((x) => x.k === mm[1]) || M.kentat(h).find((x) => x.t === "num" && (x.kentat ? false : true) && (h.kentat[x.k] == null || h.kentat[x.k] === ""));
                if (f && (h.kentat[f.k] == null || h.kentat[f.k] === "")) { h.kentat[f.k] = v; l.kentta = f.k; Auto.manual(h, "k:" + f.k); }
                else if (mm[0] === "pintakosteus" && h.kentat.vertailu == null) { h.kentat.vertailu = v; l.kentta = "vertailu"; }
              }
            }
            M.laske(h);
          };
          el.addEventListener("click", (e) => {
            const c = e.target.closest("[data-v]"); if (c) { valinta = c.dataset.v; piirra(); return; }
            const pb = e.target.closest("[data-p]");
            if (pb) { const x = pb.dataset.p; if (x === "ok") { tallenna(); close("ok"); return; } if (x === "⌫") arvo = arvo.slice(0, -1); else if (x === "−") arvo = arvo.startsWith("−") ? arvo.slice(1) : "−" + arvo; else if (arvo.length < 7 && !(x === "," && arvo.includes(","))) arvo += x; piirra(); return; }
            const lb = e.target.closest("[data-l]"); if (!lb) return;
            if (lb.dataset.l === "ok") { tallenna(); close("ok"); }
            else if (lb.dataset.l === "myoh") close("myoh");
            else if (lb.dataset.l === "toinen") {
              if (!arvo) return; tallenna();
              h.lukemat.push({ kuva: kuvaId, arvo: null, yks: null, aika: Date.now() });
              arvo = ""; const i = kentat.findIndex((f) => "k:" + f.k === valinta);
              valinta = kentat.length ? "k:" + kentat[Math.min(kentat.length - 1, i + 1)].k : valinta[0] === "y" && valinta === "y:0" ? "y:1" : valinta;
              piirra(); toast("Tallennettu, näppäile toinen arvo", 1600);
            }
          });
          piirra();
        }, { onClose: async (v) => {
          // Toinen arvo jäi tyhjäksi: tyhjä rivi pois, jos kuvalla on jo arvo
          const sama = (h.lukemat || []).filter((l) => l.kuva === kuvaId);
          if (sama.length > 1) h.lukemat = h.lukemat.filter((l) => l.kuva !== kuvaId || l.arvo != null);
          await saveNow();
          await suljettu();
          const l = nykyinen();
          toast(l && l.arvo != null ? "Lukema " + l.arvo.replace(".", ",") + (l.yks ? " " + l.yks : "") + " tallennettu" : "Lukema jäi täydennettäväksi", 2200);
          setMode("hav", true); paintStatus();
        } });
      return ref;
    }
    // K5.1: pikavalinnat asetuksista
    const NAYTETYYPIT = (() => { const l = Asetukset.lista("nayte.tyypit"); return l.length ? l : ["Mikrobi, materiaali"]; })();
    const MATERIAALIT = Asetukset.lista("nayte.materiaalit");
    async function addNayte(blob) {
      let c;
      if (!hasContent()) {
        selectMethod("nayte", true); c = h;
        await addPhoto(blob, "nayte");
      } else {
        await saveNow();
        c = Model.newHavainto(k, { menetelma: "nayte" });
        c.emo = h.id; c.sijainti = JSON.parse(JSON.stringify(h.sijainti));
        if (h.kaOsa) c.kaOsa = h.kaOsa;
        if (h.menetelma === "avaus" && h.kentat.tunnus) c.kentat.avaus = h.kentat.tunnus;
        const id = await DB.putFile(k.id, blob, { kind: "kuva", havaintoId: c.id, lahde: "nayte" });
        c.kuvat = [id];
        applyMemory(c);
      }
      if (!c.kentat.tyyppi) { c.kentat.tyyppi = (Asetukset.get("nayte.oletus") === "edellinen" && k.viimeisinNayte) || NAYTETYYPIT[0]; Auto.manual(c, "k:tyyppi"); }
      if (c.kentat.tunnus && !(c.auto && c.auto.tunnus)) { /* tutkijan oma numero säilyy */ } else { c.kentat.tunnus = ""; c.auto = Object.assign({}, c.auto, { tunnus: true }); }
      Auto.autoTunnus(c);
      await Model.saveHavainto(c);
      paintThumbs();
      nayteIkkuna(c);
    }
    /* ---------- K5.2: menetelmän kentät ikkunoissa (näyte, kirjaus) ----------
       Asetus kirjaus.kentat: kaikki (oletus) / pakolliset / lisatiedot (K5.1: vain enintään 6 pakollista).
       Kenttätestin palaute 11.12.2026: VOC-ilmanäytteen putken numero ym. jäivät huomaamatta piilossa. */
    const KENTTA_T = ["num", "text", "select", "time", "date", "textarea", "multi"];
    function ikkunaKentat(c, ohita) {
      const tapa = Asetukset.get("kirjaus.kentat") || "kaikki";
      const kuvassa = (f) => window.Kuvasta && Kuvasta.tila(c, f) === "kuva";
      const tayt = (f) => c.kentat[f.k] != null && String(c.kentat[f.k]).trim() !== "";
      if (tapa === "lisatiedot") return M.kentat(c).filter((f) => f.req && ["num", "text", "select"].includes(f.t) && !kuvassa(f) && !f.okv && !(ohita || []).includes(f.k)).slice(0, 6);
      return M.kentat(c).filter((f) => KENTTA_T.includes(f.t) && !f.okv && !f.taulukko && !(ohita || []).includes(f.k) && !kuvassa(f) && (tapa === "kaikki" || f.req || tayt(f)));
    }
    function kenttaLomake(c, kentat) {
      if (!kentat.length) return "";
      const v = (f) => c.kentat[f.k] == null ? "" : String(c.kentat[f.k]);
      return '<div class="kk-kentat">' + kentat.map((f) => {
        const lbl = "<span>" + esc(f.l) + (f.u ? " (" + esc(f.u) + ")" : "") + (f.req ? ' <span class="req" aria-label="pakollinen">*</span>' : "") + "</span>";
        const cls = "field" + (f.req && !v(f).trim() ? " puuttuu" : "") + (["textarea", "multi"].includes(f.t) || (f.t !== "num" && f.t !== "time" && f.l.length > 26) ? " leveä" : "");
        const ph = f.ph ? ' placeholder="' + esc(f.ph) + '"' : "";
        if (f.t === "multi") {
          const sel = v(f).split(/\s*;\s*/).filter(Boolean);
          return '<div class="' + cls + ' chipfield" data-kfw="' + f.k + '">' + lbl + '<div class="chips">' + (f.o || []).concat(sel.filter((x) => !(f.o || []).includes(x))).map((o) =>
            '<button type="button" class="chip" data-kmulti="' + f.k + '" data-v="' + esc(o) + '" aria-pressed="' + sel.includes(o) + '">' + esc(o) + "</button>").join("") + "</div></div>";
        }
        let inp;
        if (f.t === "select") inp = '<select data-kf="' + f.k + '"><option value=""></option>' + (f.o || []).concat(v(f) && !(f.o || []).includes(v(f)) ? [v(f)] : []).map((o) => "<option" + (o === v(f) ? " selected" : "") + ">" + esc(o) + "</option>").join("") + "</select>";
        else if (f.t === "textarea") inp = '<textarea data-kf="' + f.k + '" rows="2"' + ph + ">" + esc(v(f)) + "</textarea>";
        else if (f.t === "time") inp = '<span class="kk-aika"><input type="time" data-kf="' + f.k + '" value="' + esc(v(f)) + '"><button type="button" class="chip" data-nyt="' + f.k + '">Nyt</button></span>';
        else if (f.t === "date") inp = '<input type="date" data-kf="' + f.k + '" value="' + esc(v(f)) + '">';
        else inp = '<input data-kf="' + f.k + '" ' + (f.t === "num" ? 'inputmode="decimal"' : 'type="text"') + ph + ' value="' + esc(v(f)) + '">';
        return '<label class="' + cls + '" data-kfw="' + f.k + '">' + lbl + inp + "</label>";
      }).join("") + "</div>";
    }
    // Arvo talteen; muistettava arvo (pumppu, kenttänolla) muistiin; lasketut kentät (näytteenottoaika alku–loppu) päivittyvät
    function kenttaKasittely(el, getC, tallenna) {
      const aseta = (k, v) => {
        const c = getC();
        c.kentat[k] = v; Auto.manual(c, "k:" + k);
        const f = M.kentta(c, k);
        if (f && f.muista && String(v).trim()) Model.muistiSet(M.muistiAvain(c, f), v);
        const mu = M.laske(c);
        mu.forEach((x) => { const i = el.querySelector('[data-kf="' + x + '"]'); if (i && i !== document.activeElement) i.value = c.kentat[x] == null ? "" : c.kentat[x]; });
        el.querySelectorAll("[data-kfw]").forEach((w) => { const ff = M.kentta(c, w.dataset.kfw); w.classList.toggle("puuttuu", !!(ff && ff.req && !String(c.kentat[ff.k] == null ? "" : c.kentat[ff.k]).trim())); });
        tallenna();
      };
      el.addEventListener("input", (e) => { const t = e.target; if (t.matches("input[data-kf], textarea[data-kf]")) aseta(t.dataset.kf, t.value); });
      el.addEventListener("change", (e) => { const t = e.target; if (t.matches("select[data-kf], input[type=time][data-kf], input[type=date][data-kf]")) aseta(t.dataset.kf, t.value); });
      el.addEventListener("click", (e) => {
        const n = e.target.closest("[data-nyt]");
        if (n) { const d = new Date(), v = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); const i = el.querySelector('[data-kf="' + n.dataset.nyt + '"]'); if (i) i.value = v; aseta(n.dataset.nyt, v); return; }
        const m = e.target.closest("[data-kmulti]");
        if (m) {
          const c = getC(), k = m.dataset.kmulti;
          const sel = String(c.kentat[k] || "").split(/\s*;\s*/).filter(Boolean);
          const i = sel.indexOf(m.dataset.v); if (i >= 0) sel.splice(i, 1); else sel.push(m.dataset.v);
          m.setAttribute("aria-pressed", String(i < 0));
          aseta(k, sel.join("; "));
        }
      });
    }
    function nayteIkkuna(c) {
      UI.sheet('<div class="k-nayte"><p class="hint" style="text-align:center;margin:0">Kirjoita pussiin</p><div class="kn-nro" data-nro></div>' +
        '<p class="hint" style="text-align:center;margin:0 0 6px" data-kn-paikka></p>' +
        '<span class="label">Näytetyyppi</span><div class="chips" data-tyyppi></div>' +
        '<div data-matbox><span class="label" style="margin-top:12px;display:block">Materiaali</span><div class="chips" data-mat></div>' +
        '<input type="text" data-matin placeholder="Muu materiaali" style="margin-top:8px;width:100%"></div>' +
        '<div data-nkentat></div>' +
        '<div class="row-btns" style="margin-top:14px"><button class="btn btn-primary" data-close>Valmis</button></div></div>',
        (el) => {
          const tyypit = NAYTETYYPIT.includes(c.kentat.tyyppi) ? NAYTETYYPIT : NAYTETYYPIT.concat(c.kentat.tyyppi ? [c.kentat.tyyppi] : []);
          const kaikki = ((M.kentat(c).find((f) => f.k === "tyyppi") || {}).o || []).filter((o) => !tyypit.includes(o));
          const piirra = () => {
            el.querySelector("[data-nro]").textContent = c.kentat.tunnus || "–";
            const t = Model.tila(c.sijainti.tilaId);
            el.querySelector("[data-kn-paikka]").textContent = (c.emo ? "Osa kirjausta " + nro(Model.havainto(c.emo) || {}) + " · " : "") + (t ? Model.tilaNimi(t) : "");
            el.querySelector("[data-tyyppi]").innerHTML = tyypit.map((o) => '<button class="chip" data-t="' + esc(o) + '" aria-pressed="' + (o === c.kentat.tyyppi) + '">' + esc(o.replace(", materiaali", "")) + "</button>").join("") +
              (kaikki.length ? '<select data-tmuu class="chip-select"><option value="">Muu…</option>' + kaikki.map((o) => "<option>" + esc(o) + "</option>").join("") + "</select>" : "");
            const matF = M.kentat(c).find((f) => f.k === "materiaali");
            el.querySelector("[data-matbox]").classList.toggle("hidden", !matF);
            el.querySelector("[data-mat]").innerHTML = MATERIAALIT.map((o) => '<button class="chip" data-m="' + esc(o) + '" aria-pressed="' + (o === c.kentat.materiaali) + '">' + esc(o) + "</button>").join("");
            // K5.2: näytetyypin kentät (esim. VOC-ilmanäyte: putki, kenttänolla, pumppu, ajat) näkyvät heti
            const kentat = ikkunaKentat(c, ["tyyppi", "tunnus", "materiaali"]), vihje = M.vihje(c);
            el.querySelector("[data-nkentat]").innerHTML = (kentat.length ? '<span class="label" style="margin-top:12px;display:block">Näytteen tiedot</span>' + kenttaLomake(c, kentat) : "") +
              (vihje ? '<p class="kk-muistutus"><b>Muista:</b> ' + esc(vihje) + "</p>" : "");
          };
          const tyyppi = async (v) => { c.kentat.tyyppi = v; Auto.manual(c, "k:tyyppi"); k.viimeisinNayte = v; if (c.auto && c.auto.tunnus) Auto.autoTunnus(c); M.taytaMuisti(c, Model); M.laske(c); await Model.saveHavainto(c); Model.saveKohde(); piirra(); };
          kenttaKasittely(el.querySelector("[data-nkentat]"), () => c, UI.debounce(() => Model.saveHavainto(c), 400));
          el.addEventListener("click", async (e) => {
            const t = e.target.closest("[data-t]"); if (t) { await tyyppi(t.dataset.t); return; }
            const m = e.target.closest("[data-m]"); if (m) { c.kentat.materiaali = m.dataset.m; Auto.manual(c, "k:materiaali"); el.querySelector("[data-matin]").value = ""; await Model.saveHavainto(c); piirra(); }
          });
          el.addEventListener("change", (e) => { if (e.target.matches("[data-tmuu]") && e.target.value) tyyppi(e.target.value); });
          el.querySelector("[data-matin]").addEventListener("input", (e) => { c.kentat.materiaali = e.target.value; Auto.manual(c, "k:materiaali"); Model.saveHavainto(c); });
          piirra();
        }, { onClose: async () => { await suljettu(); await Model.saveHavainto(c); toast("Näyte " + (c.kentat.tunnus || "") + " kirjattu" + (c.emo ? " kirjaukseen " + nro(Model.havainto(c.emo) || {}) : ""), 2400); setMode("hav", true); paintStatus(); } });
    }
    // "Mittalaite?"-ehdotus: juuri otettu kuva on seurantalaite. Kuva irrotetaan kirjauksesta (tai koko kirjaus muuttuu laitteeksi,
    // jos siinä ei ole muuta) ja numero kysytään. Sen jälkeen jatketaan havaintojen kuvaamista.
    async function mittalaiteKuvasta() {
      await flush();
      const kuva = h.kuvat[h.kuvat.length - 1];
      if (!kuva) { setMode("laite"); return; }
      if (h.kuvat.length > 1 || (h.sanelu || "").trim()) {
        h.kuvat = h.kuvat.slice(0, -1); h.lukemat = (h.lukemat || []).filter((l) => l.kuva !== kuva);
        await Model.saveHavainto(h); prevId = h.id;
        h = newObservation({ eiMenetelmaa: true, tilaId: h.sijainti.tilaId, kerrosId: h.sijainti.kerrosId }); h.kuvat = [kuva]; saved = false;
        await saveNow();
        try { const rec = await DB.get("tiedostot", kuva); if (rec) { rec.havaintoId = h.id; await DB.put("tiedostot", rec); } } catch (e) { /* ohita */ }
      }
      mode = "laite"; paintAll(); paintStatus();
      laiteIkkuna(kuva, "hav");
    }
    function laiteIkkuna(kuvaId, palaa) {
      const muut = (k.seuranta || []);
      const omat = k.tilat.filter((t) => t.kerrosId === h.sijainti.kerrosId && t.id !== h.sijainti.tilaId).slice(0, 8);
      const tila = { nro: "", suure: "olosuhteet", verr: null };
      Model.ensureUrls([kuvaId]);
      UI.sheet('<div class="k-laite"><div class="kl-ots"><img src="' + Model.url(kuvaId) + '" alt=""><div><h3>Seurantalaite</h3><p class="hint">Laitteen oma numero, esim. 12 → MIR12.</p></div></div>' +
        '<div class="mir-in" style="margin:8px 0"><b>' + esc(Seuranta.tunnus({ nro: 1 }).replace(/1$/, "")) + '</b><input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="2" data-nro placeholder="nro" autocomplete="off"></div><p class="hint" data-viesti style="margin:0 0 8px"></p>' +
        '<span class="label">Mittaa</span><div class="chips" data-suure><button class="chip" data-s="olosuhteet" aria-pressed="true">Olosuhteet (T, RH, CO₂)</button><button class="chip" data-s="paine" aria-pressed="false">Paine-ero</button></div>' +
        '<div data-verrbox class="hidden"><span class="label" style="margin-top:12px;display:block">Paine-ero verrattuna</span><div class="chips" data-verr>' +
        '<button class="chip" data-r="ulko">Ulkoilma</button>' + omat.map((t) => '<button class="chip" data-r="' + t.id + '">' + esc(Model.tilaNimi(t)) + "</button>").join("") + "</div></div>" +
        '<div class="row-btns" style="margin-top:14px"><button class="btn btn-primary" data-close>Valmis</button></div></div>',
        (el) => {
          const inp = el.querySelector("[data-nro]");
          setTimeout(() => inp.focus(), 80);
          inp.addEventListener("input", () => {
            const v = inp.value.replace(/\D/g, ""); inp.value = v; tila.nro = v;
            const varattu = v && muut.some((x) => x.nro === +v && !x.loppu);
            el.querySelector("[data-viesti]").textContent = varattu ? Seuranta.tunnus({ nro: v }) + " on jo kirjattu. Tarkista numero." : "";
          });
          el.addEventListener("click", (e) => {
            const sb = e.target.closest("[data-s]");
            if (sb) { tila.suure = sb.dataset.s; el.querySelectorAll("[data-s]").forEach((x) => x.setAttribute("aria-pressed", String(x === sb))); el.querySelector("[data-verrbox]").classList.toggle("hidden", tila.suure !== "paine"); return; }
            const rb = e.target.closest("[data-r]");
            if (rb) { tila.verr = rb.dataset.r; el.querySelectorAll("[data-r]").forEach((x) => x.setAttribute("aria-pressed", String(x === rb))); }
          });
        }, { onClose: async () => {
          await suljettu(); await saveNow();
          const x = await Seuranta.kirjauksesta(h);
          x.nro = tila.nro && !muut.some((y) => y !== x && y.nro === +tila.nro && !y.loppu) ? +tila.nro : x.nro || null;
          x.suure = tila.suure; if (tila.suure === "paine" && tila.verr) x.verrattuna = tila.verr; else delete x.verrattuna;
          await Model.saveKohde();
          if (window.Kuvatunnistus) Kuvatunnistus.opiKirjauksesta(Object.assign({}, h, { kuvat: x.kuvat }), "seuranta");
          toast((Seuranta.tunnus(x) || "Mittalaite") + " lisätty olosuhdeseurantaan", 2400);
          h = newObservation({ eiMenetelmaa: palaa !== "hav", tilaId: x.sijainti.tilaId, kerrosId: x.sijainti.kerrosId }); saved = false; syncUrl();
          if (palaa) { mode = "laite"; await setMode(palaa, true); } else paintAll();
        } });
    }
    /* Kirjauksen ikkuna: kuvat, menetelmä, lukemat, pakolliset tiedot ja kuvaus. Sama sisältö kuin Purussa. */
    async function kirjausIkkuna() {
      if (["yk", "laite", "piirustus"].includes(mode)) return;
      if (lomakeM === "vss" && h.menetelma === "vss") { finish(true); return; }
      if (!hasContent()) { toast("Ota ensin kuva tai kirjoita kuvaus", 2200); return; }
      await pendingShots; await saveNow(); try { await autoP; } catch (e) { /* ohita */ }
      await Model.ensureUrls(h.kuvat);
      const ref = UI.sheet('<div class="k-kirjaus" data-kk></div>', (el, close) => {
        const kuvassa = (f) => window.Kuvasta && Kuvasta.tila(h, f) === "kuva";
        const piirra = () => {
          const pu = puutteetNyt();
          const m = h.menetelma ? M.menetelma(h.menetelma) : null;
          let ehd = (Auto.ehdotus(h) || []).map((x) => x.id);
          if (window.MethodPicker) MethodPicker.ehdotukset(h.menetelma, h.id).forEach((x) => ehd.push(x.id));
          (h.lukemat || []).forEach((l) => { const mm = YKS_MENETELMA[l.yks]; if (mm) ehd.unshift(mm[0]); if (l.yks === "% RH") ehd.unshift("rh", "hetkkost", "sisailma"); });
          ehd = [h.menetelma].concat(ehd, ["aisti", "avaus"]).filter((x, i, a) => x && a.indexOf(x) === i && M.MENETELMAT.some((y) => y.id === x && !y.piilotettu)).slice(0, 6);
          const kentat = ikkunaKentat(h);
          const lukemat = (h.lukemat || []);
          el.querySelector("[data-kk]").innerHTML =
            '<div class="kk-ots"><h3>' + nimiK() + " " + esc(h.nro ? nro(h) : "") + '</h3><span class="kk-tila' + (pu.length ? "" : " ok") + '">' + (pu.length ? "Puuttuu: " + esc(pu.join(", ")) : "Valmis") + "</span></div>" +
            '<p class="hint" style="margin:0 0 6px">' + esc(Model.sijaintiTeksti(h.sijainti) || "Tila valitsematta") + " · " + h.kuvat.length + (h.kuvat.length === 1 ? " kuva" : " kuvaa") + "</p>" +
            '<div class="kk-kuvat">' + h.kuvat.map((id) => { const l = lukemat.find((x) => x.kuva === id); return '<span class="kk-kuva"><img src="' + Model.url(id) + '" alt="">' + (l ? '<span class="kk-tg' + (l.arvo != null ? "" : " puuttuu") + '">' + esc(l.arvo != null ? String(l.arvo).replace(".", ",") + (l.yks ? " " + l.yks : "") : "lukema?") + "</span>" : "") + "</span>"; }).join("") + "</div>" +
            (arvioTila() ? "" : '<span class="label">Menetelmä</span><div class="chips">' + ehd.map((id) => '<button class="chip" data-men="' + id + '" aria-pressed="' + (id === h.menetelma && !Auto.oletusMenetelma(h)) + '">' + esc(M.menetelma(id).nimi) + "</button>").join("") +
              '<button class="chip chip-muu" data-k5="muumen">Muu…</button></div>') +
            (lukemat.some((l) => l.arvo == null) ? '<span class="label" style="margin-top:12px;display:block">Lukemat</span>' + lukemat.map((l, i) => l.arvo != null ? "" :
              '<div class="kk-lukema"><img src="' + Model.url(l.kuva) + '" alt=""><span class="kk-puuttuu">Puuttuu</span><input inputmode="decimal" data-li="' + i + '" placeholder="arvo"><select data-ly="' + i + '">' +
              YKS.filter((y) => y[1]).map((y) => "<option" + (y[1] === (l.yks || "") ? " selected" : "") + ' value="' + esc(y[1]) + '">' + esc(y[1]) + "</option>").join("") + '</select><button class="chip" data-eil="' + i + '">Ei näy</button></div>').join("") : "") +
            (kentat.length ? '<span class="label" style="margin-top:12px;display:block">' + esc(m ? m.nimi : "Tiedot") + "</span>" + kenttaLomake(h, kentat) : "") +
            (m && M.vihje(h) ? '<p class="kk-muistutus"><b>Muista:</b> ' + esc(M.vihje(h)) + "</p>" : "") +
            '<span class="label" style="margin-top:12px;display:block">Kuvaus</span><textarea data-kuvaus rows="3" placeholder="Kirjoita tai sanele">' + esc(h.sanelu || "") + "</textarea>" +
            '<div class="kk-rivi"><button class="btn btn-sm" data-k5="sanele">' + icon("mic") + "Sanele</button>" +
            (!(h.sanelu || "").trim() && Asetukset.get("purku.riittaa") ? '<button class="btn btn-sm" data-k5="riittaa" aria-pressed="' + !!h.kuvaRiittaa + '">' + (h.kuvaRiittaa ? "✓ Kuvat riittävät" : "Kuvat riittävät") + "</button>" : "") +
            '<button class="btn btn-sm" data-k5="tyyppi">Vaihda kuvatyyppi</button>' +
            '<button class="btn btn-sm" data-k5="kaikki">Kaikki tiedot ›</button></div>' +
            '<div class="row-btns" style="margin-top:12px"><button class="btn" data-k5="jatka">Jatka kuvaamista</button><button class="btn ' + (pu.length ? "btn-dark" : "btn-ok") + '" data-k5="valmis">' + (pu.length ? "Tallenna · uusi" : "Valmis · uusi") + " " + (arvioTila() ? "havainto" : "kirjaus") + "</button></div>";
        };
        el.addEventListener("click", async (e) => {
          const mb = e.target.closest("[data-men]"); if (mb) { selectMethod(mb.dataset.men, true); await saveNow(); piirra(); return; }
          const eb = e.target.closest("[data-eil]"); if (eb) { const l = h.lukemat[+eb.dataset.eil]; l.eiLuettavissa = true; l.arvo = null; await saveNow(); piirra(); return; }
          const b = e.target.closest("[data-k5]"); if (!b) return;
          const a = b.dataset.k5;
          if (a === "jatka") close();
          else if (a === "kaikki") { close("kaikki"); await suljettu(); finish(true); }
          else if (a === "tyyppi") {
            // K5.2: koko kirjauksen kuvatyyppi (yleiskuva, havainto, lukema, näyte)
            close("tyyppi"); await suljettu(); await saveNow();
            const x = h;
            Yleiskuvat.kirjausIkkuna(x, async (r, tyyppi) => {
              if (tyyppi === "yk") { ykJalkeen(x, r); return; }
              Yleiskuvat.muutettuToast(x, x.kuvat.length, tyyppi);
              paintAll(); paintStatus();
              if (tyyppi === "nayte") nayteIkkuna(x);
              else if (tyyppi === "lukema") { const l = (x.lukemat || []).find((y) => y.arvo == null && !y.eiLuettavissa); if (l) lukemaIkkuna(l.kuva); }
            });
          }
          else if (a === "sanele") { close(); avaaPalkki("oma", true); }
          else if (a === "riittaa") { h.kuvaRiittaa = !h.kuvaRiittaa; await saveNow(); piirra(); }
          else if (a === "muumen") { close(); await suljettu(); pikavalinta(false, true); }
          else if (a === "valmis") { if (!puutteetNyt().length) h.valmis = Date.now(); close("uusi"); await suljettu(); uusiKirjaus(); }
        });
        el.addEventListener("input", (e) => {
          const t = e.target;
          if (t.matches("[data-kuvaus]")) { ta.value = t.value; h.sanelu = t.value; persist(); autoSoon(); }
          else if (t.matches("[data-li]")) { const l = h.lukemat[+t.dataset.li]; l.arvo = t.value.trim() ? t.value.trim().replace(",", ".") : null; l.yks = el.querySelector('[data-ly="' + t.dataset.li + '"]').value || null; persist(); }
        });
        el.addEventListener("change", (e) => {
          const t = e.target;
          if (t.matches("[data-ly]")) { const l = h.lukemat[+t.dataset.ly]; l.yks = t.value || null; persist(); }
          else if (t.matches("[data-li]")) piirra();
        });
        kenttaKasittely(el, () => h, persist);
        piirra();
      }, { onClose: () => { persist.flush && persist.flush(); paintStatus(); } });
      ref.el.classList.add("k-kirjaus-arkki");
    }
    function muutIkkuna() {
      const nak = tyypitNakyvissa(), piilo = JARJ.filter((t) => !nak.includes(t));
      UI.sheet("<h3>Muut kuvatyypit</h3>" +
        '<p class="hint" style="margin:-4px 0 10px">Näitä ei yleensä tarvita tässä raporttityypissä. Valittu tyyppi jää näkyviin tämän kohteen ajaksi.</p>' +
        '<div class="k-muut">' + piilo.map((t) => '<button data-mt="' + t + '">' + icon(TYYPIT[t].ic) + "<span><b>" + esc(t === "laite" ? "Seurantalaite" : t === "piirustus" ? "Piirustus tai asiakirja" : TYYPIT[t].l) + "</b><small>" + esc(TYYPIT[t].selite) + "</small></span></button>").join("") +
        '<button data-mg="1">' + icon("image") + "<span><b>Galleriasta</b><small>Kuvia puhelimen kuvagalleriasta " + (mode === "yk" ? "yleiskuviin" : "tähän kirjaukseen") + ".</small></span></button>" +
        '<button data-mo="1">' + icon("info") + "<span><b>Ohje</b><small>Näin kamera toimii.</small></span></button></div>",
        (el, close) => {
          el.addEventListener("click", async (e) => {
            const b = e.target.closest("button"); if (!b) return;
            close(); await suljettu();
            if (b.dataset.mt) { k.kuvatyypit = Array.from(new Set((k.kuvatyypit || []).concat(b.dataset.mt))); await Model.saveKohde(); setMode(b.dataset.mt); paintTyypit(); }
            else if (b.dataset.mg) galleriasta();
            else if (b.dataset.mo) naytaOhje(true);
          });
        });
    }
    async function galleriasta() {
      const files = await UI.pickFile(mode === "piirustus" ? "image/*,application/pdf" : "image/*", true);
      if (!files.length) return;
      if (mode === "piirustus") { await KaLahto.tallennaKuvina(files); toast(files.length + " tiedostoa lähtötietoihin"); paintPill(); return; }
      for (const f of files) {
        const blob = await Camera.shrink(f);
        if (mode === "yk") await addYleiskuva(blob); else await addPhoto(blob, "galleria");
      }
      if (files.length > 1) toast(files.length + " kuvaa lisätty galleriasta");
    }
    /* Uusi kirjaus: tallennus, tarvittaessa kohta pohjakuvaan (asetus), ja seuraava kirjaus samaan tilaan */
    async function uusiKirjaus() {
      if (!hasContent()) { toast("Kirjauksessa ei ole vielä kuvia", 2000); return; }
      await flush();
      if (kysyMerkinta(h)) {
        await new Promise((res) => {
          let tehty = false;
          Plan.locationSheet(h.sijainti, async (sij) => { tehty = true; h.sijainti = sij; Auto.manual(h, "tila"); await Model.saveHavainto(h); res(); },
            { title: "Merkitse kohta pohjakuvaan", hint: "Napauta kirjauksen " + nro(h) + " kohtaa", noPart: true, paikannus: false, onClose: () => { if (!tehty) res(); } });
        });
      }
      next();
    }
    /* K5: zoom vetämällä (viivain) – napautus vaihtaa 1× → 2× → 4× */
    let zoomVeto = false;
    function kytkeZoomVeto() {
      const b = $("[data-c=zoom]"), w = $("[data-zoomw]"), viiv = $("[data-viivain]");
      let x0 = null, z0 = 1, liikkui = false, odottava = null, kesken = false, pid = null;
      const PX = +Asetukset.get("kamera.zoomVeto") || 70;   // K5.1
      const aseta = (z) => { odottava = z; if (kesken) return; kesken = true; requestAnimationFrame(async () => { const zz = odottava; odottava = null; naytaZoom(await Camera.zoom(zz)); piirraViivain(); kesken = false; if (odottava != null) aseta(odottava); }); };
      function piirraViivain() {
        const r = Camera.zoomRajat(), nyt = Camera.zoomNyt(), W = 260; let html = '<span class="kv-k"></span>';
        for (let z = Math.ceil(r.min * 5) / 5; z <= r.max + 0.001; z += 0.2) {
          const x = W / 2 + (z - nyt) * PX; if (x < -4 || x > W + 4) continue;
          const iso = Math.abs(z - Math.round(z)) < 0.01;
          html += '<span class="kv-t' + (iso ? " iso" : "") + '" style="left:' + x.toFixed(1) + 'px"></span>' + (iso ? '<span class="kv-l" style="left:' + x.toFixed(1) + 'px">' + Math.round(z) + "×</span>" : "");
        }
        viiv.innerHTML = html;
      }
      b.addEventListener("pointerdown", (e) => { x0 = e.clientX; z0 = Camera.zoomNyt(); liikkui = false; pid = e.pointerId; try { b.setPointerCapture(pid); } catch (err) { /* ohita */ } });
      b.addEventListener("pointermove", (e) => {
        if (x0 == null || e.pointerId !== pid) return;
        const dx = x0 - e.clientX;
        if (!liikkui && Math.abs(dx) > 6) { liikkui = true; w.classList.add("veto"); $("[data-mhint]").classList.remove("on"); piirraViivain(); }
        if (liikkui) { const r = Camera.zoomRajat(); aseta(Math.min(r.max, Math.max(r.min, z0 + dx / PX))); }
      });
      const loppu = () => { if (x0 == null) return; x0 = null; if (liikkui) { zoomVeto = true; setTimeout(() => { zoomVeto = false; }, 50); setTimeout(() => w.classList.remove("veto"), 400); } };
      b.addEventListener("pointerup", loppu); b.addEventListener("pointercancel", loppu);
    }
    function shoot() {
      pendingShots = pendingShots.then(shootNow).catch(() => {});
      return pendingShots;
    }
    async function puhelimenKamera() {
      const files = await UI.pickFile("image/*", true, "environment");
      for (const f of files) await kasitteleKuva(mode === "piirustus" ? f : await Camera.shrink(f));
    }
    /* K5: kuva kuvatyypin mukaan oikeaan paikkaan */
    async function kasitteleKuva(blob, lahde) {
      if (mode === "yk") return addYleiskuva(blob);
      if (mode === "piirustus") return addPiirustus(blob);
      if (mode === "laite") { const id = await addPhoto(blob, "laite"); return laiteIkkuna(id); }
      if (mode === "lukema") { const id = await addPhoto(blob, "lukema"); h.lukemat = (h.lukemat || []).concat({ kuva: id, arvo: null, yks: null, aika: Date.now() }); await saveNow(); return lukemaIkkuna(id); }
      if (mode === "nayte") return addNayte(blob);
      return addPhoto(blob, lahde);
    }
    /* K4.1: zoom (nipistys ja painike) ja tarkennus napautuskohtaan */
    function naytaZoom(z) {
      const b = $("[data-c=zoom]"); if (!b) return;
      b.textContent = (Math.round(z * 10) / 10).toString().replace(".", ",") + "×";
      b.classList.toggle("on", z > 1.05);
    }
    function kytkeEleet() {
      const vf = $(".viewfinder"), rengas = $("[data-focus]");
      const osoittimet = new Map();
      let nipistys = null, kesken = false, odottava = null;
      const etaisyys = () => { const [a, b] = [...osoittimet.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
      const asetaZoom = (z) => {
        odottava = z; if (kesken) return;
        kesken = true;
        requestAnimationFrame(async () => { const zz = odottava; odottava = null; naytaZoom(await Camera.zoom(zz)); kesken = false; if (odottava != null) asetaZoom(odottava); });
      };
      vf.addEventListener("pointerdown", (e) => {
        if (e.target.closest("button,.dict-live,.vf-thumbs,.vf-left")) return;
        osoittimet.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: Date.now() });
        if (osoittimet.size === 2) nipistys = { d: etaisyys(), z: Camera.zoomNyt() };
      });
      vf.addEventListener("pointermove", (e) => {
        const p = osoittimet.get(e.pointerId); if (!p) return;
        p.x = e.clientX; p.y = e.clientY;
        if (nipistys && osoittimet.size === 2) { e.preventDefault(); asetaZoom(nipistys.z * etaisyys() / Math.max(20, nipistys.d)); }
      });
      const loppu = async (e) => {
        const p = osoittimet.get(e.pointerId); if (!p) return;
        osoittimet.delete(e.pointerId);
        if (nipistys) { if (!osoittimet.size) nipistys = null; return; }
        if (e.type !== "pointerup" || Math.hypot(p.x - p.x0, p.y - p.y0) > 12 || Date.now() - p.t > 600 || !Camera.stream) return;
        // Napautus: tarkennus. Kuvan koordinaatit: object-fit: cover ja digitaalinen zoom huomioiden
        const r = vf.getBoundingClientRect(), vw = video.videoWidth || r.width, vh = video.videoHeight || r.height;
        const k = Math.max(r.width / vw, r.height / vh) * (Camera.digi || 1);
        const x = (e.clientX - r.left - r.width / 2) / (vw * k) + 0.5, y = (e.clientY - r.top - r.height / 2) / (vh * k) + 0.5;
        rengas.style.left = (e.clientX - r.left) + "px"; rengas.style.top = (e.clientY - r.top) + "px";
        rengas.classList.remove("on", "ok"); void rengas.offsetWidth; rengas.classList.add("on");
        if (await Camera.tarkenna(x, y)) rengas.classList.add("ok");
        setTimeout(() => rengas.classList.remove("on", "ok"), 1200);
      };
      vf.addEventListener("pointerup", loppu);
      vf.addEventListener("pointercancel", loppu);
      vf.style.touchAction = "none";
    }

    async function shootNow() {
      if (!Camera.stream) { await puhelimenKamera(); return; }
      const fl = $(".flash");
      fl.classList.add("on");
      setTimeout(() => fl.classList.remove("on"), 60);
      UI.buzz(12);
      try { await kasitteleKuva(await Camera.capture(video, mode === "piirustus" ? 4096 : undefined)); }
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
      const miss = Check.purkuPuutteet ? Check.purkuPuutteet(h) : Check.havaintoPuutteet(h).filter((x) => x !== "kuva tai sanelu");
      toast(nimiK() + " " + nro(h) + (miss.length ? " tallennettu · täydennä Purussa: " + miss.slice(0, 2).join(", ") + (miss.length > 2 ? "…" : "") : h.valmis ? " valmis" : " tallennettu"), 2600);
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
      const md = e.target.closest("[data-tyyppi]");
      if (md) { setMode(md.dataset.tyyppi); return; }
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
      if (c === "ykmuuta" || (c === "kirjaus" && mode === "yk")) { await pendingShots; ykMuutaIkkuna(); return; }
      if (["yk", "laite", "piirustus"].includes(mode) && (c === "next" || c === "card" || c === "need" || c === "switch" || c === "prev" || c === "more" || c === "kirjaus")) return;
      if (c === "kirjaus") { kirjausIkkuna(); return; }
      if (c === "kuultua") { avaaPalkki("kuult", false); return; }
      if (c === "muut") { muutIkkuna(); return; }
      if (c === "uusi") { if (lomakeM === "vss") finish(true); else uusiKirjaus(); return; }
      if (c === "shot") shoot();
      else if (c === "next") next();
      else if (c === "prev") { if (prevId) switchTo(prevId); }
      else if (c === "switch") {
        await pendingShots;
        ObsList.pick({ title: "Kuvat havaintoon", tilaId: h.sijainti.tilaId, exclude: h.id, allowNew: saved,
          current: h.id, onSelect: (id) => { if (id !== h.id) switchTo(id); } });
      }
      else if (c === "card" || c === "need") finish(true);
      else if (c === "laite") { laiteVihje.delete(h.id); mittalaiteKuvasta(); }
      else if (c === "lisa") lisaaRooli();
      else if (c === "lisapois") { lisaVihje.delete(h.id); paintEhd(); }
      else if (c === "ehd") { selectMethod(b.dataset.em, true); paintMethods(); paintStatus(); if (saved) persist(); }
      else if (c === "close") valmis(true);
      else if (c === "valmis") valmis();
      else if (c === "ohje") naytaOhje(true);
      else if (c === "valo") {
        const on = b.getAttribute("aria-pressed") !== "true";
        if (Camera.voiValaista() && await Camera.valo(on)) { b.setAttribute("aria-pressed", String(on)); try { localStorage.setItem("ks.k5.valo", on ? "1" : "0"); } catch (e) { /* ohita */ } }
        else if (await UI.confirmSheet({ title: "Salama ei ole käytettävissä", text: "Tämä puhelin ei anna selaimen käyttää salamaa. Puhelimen omassa kamerassa salama, zoom ja tarkennus toimivat, ja kuva tallentuu tähän kirjaukseen.", ok: "Avaa puhelimen kamera", cancel: "Sulje" })) puhelimenKamera();
      }
      else if (c === "galleria") galleriasta();
      else if (c === "zoom") {
        if (zoomVeto) return;
        const r = Camera.zoomRajat(), nyt = Camera.zoomNyt();
        const askeleet = [1, 2, 4].filter((z) => z >= r.min - 0.01 && z <= r.max + 0.01);
        const seur = askeleet.find((z) => z > nyt + 0.05) || askeleet[0] || 1;
        naytaZoom(await Camera.zoom(seur));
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
        "<li><b>Ota kuva.</b> Mitään ei tarvitse valita ensin. Kuvatyypin alla lukee aina, minne kuva menee.</li>" +
        "<li><b>Kirjoita / sanele</b> (vasen alakulma): napauta ja kirjoita, tai pidä pohjassa ja puhu. Vapautus tallentaa kuvauksen, ja kuvaamista voi jatkaa heti.</li>" +
        "<li><b>Uusi kirjaus</b> (oikea alakulma) tallentaa ja aloittaa seuraavan. Kiireessä täydennät myöhemmin Purussa.</li></ol>" +
        '<details class="cg-lisaa"><summary>Lisää vinkkejä</summary><ul>' +
        "<li><b>Lukema</b>: kuvaa mittarin näyttö, lukema näppäillään heti tai myöhemmin. <b>Näyte</b> antaa numeron pussiin. Molemmat palaavat kuvan jälkeen Havaintoon.</li>" +
        "<li><b>Kirjaus-painike</b> (ylhäällä vasemmalla) avaa kirjauksen: menetelmä, lukemat ja kuvaus. Siitä voi kuitata kirjauksen valmiiksi.</li>" +
        "<li><b>Kuultua</b> (ylhäällä oikealla): tilaajan kertoma talteen, raportissa muodossa ”saadun tiedon mukaan”.</li>" +
        "<li><b>Zoom</b>: napauta 1× → 2× → 4×, vedä painiketta sivulle tai nipistä kuvaa. Napauta kuvaa tarkentaaksesi. <b>Valo</b> on salamakuvakkeessa.</li>" +
        "<li><b>Muu</b> kuvatyyppien lopussa: seurantalaite, piirustus, galleria ja tämä ohje.</li>" +
        "<li>Napautus kuvaan sulkee minkä tahansa ikkunan, eikä mitään menetetä.</li></ul></details>" +
        '<button class="btn btn-primary" data-ok>Selvä</button></div>';
      root.appendChild(g);
      g.querySelector("[data-ok]").addEventListener("click", () => { try { localStorage.setItem("ks.ohje.kuvaus", "1"); } catch (e) { /* ohita */ } g.remove(); });
    }

    try {
      await Camera.start(video);
      $("[data-vfmsg]").classList.add("hidden");
      // K4.1: salama ja zoom aina näkyvissä; jos puhelin ei tue salamaa selaimessa, painike tarjoaa puhelimen kameran
      $("[data-c=valo]").classList.remove("hidden");
      $("[data-c=valo]").classList.toggle("ei-tuettu", !Camera.voiValaista());
      $("[data-c=zoom]").classList.remove("hidden");
      naytaZoom(Camera.zoomNyt());
      kytkeEleet(); kytkeZoomVeto();
      // K5.1: salama kuten viimeksi
      if (Asetukset.get("kamera.salama") === "muista" && Camera.voiValaista()) {
        let ed = "0"; try { ed = localStorage.getItem("ks.k5.valo") || "0"; } catch (e) { /* ohita */ }
        if (ed === "1" && await Camera.valo(true)) $("[data-c=valo]").setAttribute("aria-pressed", "true");
      }
    } catch (e) {
      $("[data-vfmsg]").innerHTML = "<div>Selaimen kameraa ei saatu käyttöön.<br>Ota kuva avaa puhelimen kamerasovelluksen.</div>";
      $("[data-c=zoom]").classList.add("hidden");
    }

    const ehdAjastin = setInterval(() => {
      if (!alive || document.visibilityState !== "visible") return;
      if (ehdotaTila()) { paintLoc(); paintStatus(); } else paintEhd();
    }, 2000);
    S.cleanup = () => { clearInterval(ehdAjastin); alive = false; if (window.Sync) Sync.kesken = null; release(); dict.stop(); Camera.stop(); h.sanelu = ta.value; persist.flush(); };
  }

  window.Capture = { view };
})();
