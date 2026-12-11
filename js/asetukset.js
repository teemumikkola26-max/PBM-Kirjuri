/* =========================================================================
   asetukset.js – Kirjurin asetukset (K5.1)

   Kaikki säädettävä yhdessä paikassa, jotta sovelluksen toimintaa voi muuttaa
   ilman ohjelmakoodin muutoksia. Oletukset vastaavat sovelluksen normaalia
   toimintaa: asetus muuttaa jotain vain, kun sen arvo poikkeaa oletuksesta.

   Tallennus: localStorage "ks.asetukset" (vain oletuksesta poikkeavat arvot).
   Profiilit: "ks.asetusprofiilit" ({ nimi: { asetukset, luotu } }).
   Henkilökohtaiset asetukset (oma: true) eivät siirry profiileihin eivätkä
   jaettaviin tiedostoihin, jotta toisen tutkijan nimi tai numeroalue ei kopioidu.

   Tyypit: bool, valinta (o = [[arvo, teksti]]), numero (min, max, askel, yks),
   teksti, lista (rivi per arvo), monivalinta (o), vari (#rrggbb), css (teksti).
   ========================================================================= */
(function () {
  "use strict";
  const KEY = "ks.asetukset", PKEY = "ks.asetusprofiilit";

  const KUVATYYPIT = [["yk", "Yleiskuva"], ["hav", "Havainto"], ["lukema", "Lukema"], ["nayte", "Näyte"], ["laite", "Seuranta"], ["piirustus", "Piirustus"]];
  const PUUTTEET = [["kuvaus", "Kuvaus puuttuu"], ["lukemat", "Lukema kuvasta lukematta"], ["tila", "Tila puuttuu"], ["menetelma", "Menetelmä puuttuu"],
    ["kentat", "Menetelmän pakolliset tiedot"], ["kuvasta", "Varmistettava kuva (näkyykö lukema kuvassa)"], ["tyyppikilpi", "Laitteen tyyppikilpi"]];

  const SCHEMA = [
    /* ---------------- Tutkija ja tunnukset ---------------- */
    { ryhma: "Tutkija ja tunnukset", id: "tutkija", ohje: "Kun kaksi tutkijaa kirjaa samaan kohteeseen eri puhelimilla, anna kummallekin oma nimi ja oma numeroalue. Kirjaukset voidaan silloin yhdistää jälkikäteen." },
    { k: "tutkija.nimi", t: "teksti", d: "", oma: true, varasto: "ks_tutkija", nimi: "Oma nimi", ohje: "Tulee uusien kohteiden tutkijaksi ja kirjausten tekijäksi.", paikka: "esim. Teemu Mikkola" },
    { k: "tutkija.lyhenne", t: "teksti", d: "", oma: true, nimi: "Nimikirjaimet", ohje: "Lyhyt tunnus kirjausten tekijäksi, esim. TM. Tyhjä: nimikirjaimet nimestä.", paikka: "esim. TM" },
    { k: "tutkija.kirjaaja", t: "bool", d: true, nimi: "Tallenna tekijä jokaiseen kirjaukseen", ohje: "Raportointipaketissa näkyy, kuka kirjauksen teki. Vaatii oman nimen." },
    { k: "tunnus.alku", t: "numero", d: 1, min: 1, max: 900, askel: 1, oma: true, nimi: "Tunnukset alkavat numerosta", ohje: "Koskee mittauspisteiden ja näytteiden tunnuksia (RA, RH, MIK …). Toisen tutkijan puhelimessa esim. 51: RA51, RH51, MIK51. Saneltu tunnus menee aina edelle." },
    { k: "hnro.etuliite", t: "teksti", d: "H", nimi: "Kirjausnumeron etuliite", ohje: "Kirjaukset H01, H02 … Esim. K: K01, K02.", paikka: "H", maxPituus: 4 },
    { k: "hnro.numerot", t: "numero", d: 2, min: 1, max: 4, askel: 1, nimi: "Kirjausnumeron numeroita", ohje: "2: H01 · 3: H001." },
    { k: "seuranta.etuliite", t: "teksti", d: "MIR", nimi: "Seurantalaitteen tunnuksen etuliite", ohje: "Seurantalaitteen oma numero etuliitteineen, esim. MIR10.", paikka: "MIR", maxPituus: 5 },

    /* ---------------- Täytetään sanelusta ---------------- */
    { ryhma: "Täytetään sanelusta ja kuvasta", id: "tunnistus", ohje: "Valitse, mitkä tiedot sovellus päättelee sanelusta ja kuvista. Muut valitset itse. Sanelu tallentuu aina tekstinä." },
    { k: "af.menetelma", t: "bool", d: true, nimi: "Menetelmä", ohje: "Menetelmä tunnistetaan sanelusta, kuvasta ja suunnitelmasta. Epävarma kysytään (”RH-mittaus?”). Pois: menetelmä valitaan pikavalinnasta." },
    { k: "af.ennuste", t: "bool", d: true, nimi: "Menetelmä opitusta mallista", ohje: "Kun avainsanat eivät tunnista menetelmää, käytetään aiemmista kirjauksista opittua mallia. Vain, jos Menetelmä on päällä." },
    { k: "af.tila", t: "bool", d: true, nimi: "Tila", ohje: "Pois: tila valitaan itse." },
    { k: "af.rakenneosa", t: "bool", d: true, nimi: "Rakenneosa (lattia, seinä, katto …)" },
    { k: "af.kentat", t: "bool", d: true, nimi: "Mittausarvot ja kentät", ohje: "Lukemat, mittalaite, materiaali, näytetyyppi jne." },
    { k: "af.kaosa", t: "bool", d: true, nimi: "Kuntoarvion rakennusosa" },
    { k: "af.tunnus", t: "bool", d: true, nimi: "Tunnusten numerointi (MIK1, RH2 …)", ohje: "Pois: tunnus kirjoitetaan itse." },
    { k: "kuva.oppi", t: "bool", d: true, nimi: "Kuvista oppiminen", ohje: "Sovellus oppii valmiista kirjauksista, miltä menetelmän kuva näyttää, ja kysyy uuden kuvan kohdalla ”Onko tämä …?”. Kuvasta tallennetaan vain tunnusluvut, ei kuvaa." },
    { k: "opit.jaa", t: "bool", d: true, nimi: "Yhteiset opit", ohje: "Omat opit (kuvat, sanelut, tilalyhenteet, taidot ja sanasto) jaetaan tiimille ja muiden opit ovat käytössä tässä puhelimessa." },

    /* ---------------- Kamera ---------------- */
    { ryhma: "Kamera", id: "kamera" },
    { k: "kamera.alku", t: "valinta", d: "hav", nimi: "Kuvatyyppi kameran avautuessa", o: [["hav", "Havainto"], ["yk", "Yleiskuva"], ["edellinen", "Viimeksi käytetty (havainto tai yleiskuva)"]] },
    { k: "kamera.tyypitTapa", t: "valinta", d: "auto", nimi: "Näkyvät kuvatyypit", ohje: "Piilotetut tyypit löytyvät aina Muu-painikkeen takaa.",
      o: [["auto", "Raportin ja suunnitelman mukaan"], ["lisaa", "Raportin mukaan + alla valitut aina"], ["vain", "Vain alla valitut"]] },
    { k: "kamera.tyypit", t: "monivalinta", d: ["yk", "hav"], o: KUVATYYPIT, nimi: "Valitut kuvatyypit", ohje: "Käytössä, kun Näkyvät kuvatyypit on ”+ alla valitut” tai ”Vain alla valitut”." },
    { k: "kamera.mic", t: "valinta", d: "palkki", nimi: "Kirjoita / sanele -painike", o: [["palkki", "Napautus avaa kirjoituspalkin, pito sanelee"], ["sanele", "Napautus aloittaa sanelun heti"], ["kirjoita", "Vain kirjoitus (ei sanelua pitämällä)"]] },
    { k: "kamera.pito", t: "numero", d: 380, min: 150, max: 1200, askel: 10, yks: "ms", nimi: "Pito ennen sanelun alkua", ohje: "Kuinka kauan painiketta pidetään, ennen kuin sanelu alkaa." },
    { k: "kamera.koko", t: "valinta", d: "2048", nimi: "Kuvan koko (pidempi sivu)", o: [["1600", "1600 px (pienet tiedostot)"], ["2048", "2048 px"], ["3000", "3000 px"], ["4096", "4096 px (tarkka, isot tiedostot)"]] },
    { k: "kamera.laatu", t: "valinta", d: "0.85", nimi: "JPEG-laatu", o: [["0.75", "75 %"], ["0.85", "85 %"], ["0.92", "92 %"], ["0.97", "97 %"]] },
    { k: "kamera.salama", t: "valinta", d: "pois", nimi: "Salama kameran avautuessa", o: [["pois", "Pois"], ["muista", "Kuten viimeksi"]] },
    { k: "kamera.zoomVeto", t: "numero", d: 70, min: 30, max: 200, askel: 5, yks: "px", nimi: "Zoomin vetoherkkyys", ohje: "Kuinka pitkä veto muuttaa zoomia yhden kertoimen. Pienempi = herkempi." },
    { k: "kamera.valve", t: "bool", d: true, nimi: "Näyttö pysyy päällä kuvatessa" },
    { k: "kamera.kuultua", t: "bool", d: true, nimi: "Kuultua-painike", ohje: "Tilaajan kertoman tallennus muistiinpanoksi." },
    { k: "kamera.minne", t: "bool", d: true, nimi: "Rivi ”minne kuva menee” suljimen yllä" },
    { k: "kamera.ehdotukset", t: "bool", d: true, nimi: "Menetelmäehdotukset kuvan päällä", ohje: "Esim. ”RH-mittaus?” tai ”Lukema mittarista?”. Pois: ehdotuksia ei näytetä." },
    { k: "kamera.mittalaite", t: "bool", d: true, nimi: "”Mittalaite?”-ehdotus", ohje: "Kun kuva näyttää seurantalaitteelta." },
    { k: "kamera.vihjeet", t: "numero", d: 5, min: 0, max: 30, askel: 1, yks: "kertaa", nimi: "Kuvatyypin selitys", ohje: "Kuinka monta kertaa tyypin lyhyt selitys näytetään. 0 = ei koskaan." },
    { k: "kamera.ykKorostus", t: "bool", d: true, nimi: "Yleiskuvatila korostettuna", ohje: "Sininen reunus ja YLEISKUVA-merkki, jotta yleiskuvaa ei ota vahingossa havainnon sijaan." },
    { k: "kamera.ykMuuta", t: "bool", d: true, nimi: "”Muuta”-painike yleiskuvan jälkeen", ohje: "Ilmoitus jokaisen yleiskuvan jälkeen. Napautus muuttaa kuvan havainnoksi, näytteeksi tai lukemaksi." },
    { k: "kamera.opas", t: "bool", d: true, nimi: "Aloittelijan opastus", ohje: "Ensimmäisissä kirjauksissa kuvan päällä näkyvät ohjeet 1. Ota kuva, 2. Sanele …" },

    /* ---------------- Lukemat ja näytteet ---------------- */
    { ryhma: "Lukemat, näytteet ja seuranta", id: "lukemat", ohje: "Listoissa yksi vaihtoehto riviä kohden." },
    { k: "lukema.yksikot", t: "lista", d: "RH % = % RH\n°C = °C\nPuu % = paino-%\nPa = Pa\nDigit = digit", nimi: "Lukeman yksiköt", ohje: "Muoto: painikkeen teksti = yksikkö. Muu-vaihtoehto lisätään aina loppuun." },
    { k: "lukema.oletus", t: "valinta", d: "muista", nimi: "Lukeman oletusyksikkö", o: [["muista", "Viimeksi käytetty"], ["ensimmainen", "Listan ensimmäinen"]] },
    { k: "lukema.eiNay", t: "bool", d: true, nimi: "”Ei näy kuvassa” -painike Purussa" },
    { k: "nayte.tyypit", t: "lista", d: "Mikrobi, materiaali\nVOC, materiaali\nAsbesti, materiaali\nPAH, materiaali", nimi: "Näytetyyppien pikavalinnat", ohje: "Muut menetelmän näytetyypit ovat Muu-valikossa. Tunnuksen etuliite (MIK, VOC …) tulee näytetyypistä." },
    { k: "nayte.oletus", t: "valinta", d: "edellinen", nimi: "Uuden näytteen tyyppi", o: [["edellinen", "Viimeksi käytetty"], ["ensimmainen", "Listan ensimmäinen"]] },
    { k: "nayte.materiaalit", t: "lista", d: "Mineraalivilla\nPuu\nLastulevy\nTäyte / hiekka\nMuovimatto\nTasoite", nimi: "Materiaalien pikavalinnat" },

    /* ---------------- Sanelu ---------------- */
    { ryhma: "Sanelu", id: "sanelu" },
    { k: "sanelu.kieli", t: "valinta", d: "fi-FI", nimi: "Puheentunnistuksen kieli", o: [["fi-FI", "Suomi"], ["sv-FI", "Ruotsi (Suomi)"], ["sv-SE", "Ruotsi"], ["en-GB", "Englanti (UK)"], ["en-US", "Englanti (US)"]], ohje: "Tunnistus sanelusta toimii parhaiten suomeksi." },
    { k: "sanelu.komennot", t: "bool", d: true, nimi: "Puhekomennot", ohje: "Esim. ”seuraava” sanelun lopussa aloittaa uuden kirjauksen ja pelkkä ”kumoa” kumoaa. Komentoja muokataan Taidoissa." },
    { k: "sanelu.tapa", t: "valinta", d: "pida", nimi: "Mikrofonipainike muissa näkymissä", o: [["pida", "Pidä pohjassa (lyhyt napautus lukitsee)"], ["napauta", "Napauta: päälle / pois"]] },
    { k: "sanelu.puhe", t: "valinta", d: "oletus", nimi: "Puheentunnistus", o: [["oletus", "Ylläpitäjän asetus"], ["palvelin", "Selaimen palvelu (ääni verkkoon)"], ["laite", "Vain puhelimessa (ääni ei lähde)"]], ohje: "Muutos tulee voimaan, kun sovellus avataan uudelleen." },
    { k: "sanelu.varina", t: "bool", d: true, nimi: "Värinä sanelun alkaessa ja päättyessä" },

    /* ---------------- Pikavalinta ---------------- */
    { ryhma: "Pikavalinta", id: "pikavalinta", ohje: "Ikkuna uuden havainnon alussa. Näkyy, kun menetelmä tai tila valitaan itse." },
    { k: "pv.milloin", t: "valinta", d: "ei", nimi: "Milloin pikavalinta avautuu", o: [["aina", "Jokaiselle uudelle havainnolle"], ["alussa", "Vain kun kuvaus avataan"], ["ei", "Ei koskaan (valinta paneelista)"]] },
    { k: "pv.tila", t: "valinta", d: "aina", nimi: "Tila pikavalinnassa", o: [["aina", "Aina, kun tila valitaan itse (edellinen valmiina)"], ["auto", "Vain kun tila puuttuu"], ["ei", "Ei koskaan"]] },
    { k: "pv.suunnitelma", t: "bool", d: true, nimi: "Suunnitelman menetelmät isoina painikkeina", ohje: "Tekemättömät menetelmät ja edellinen ylimpänä." },
    { k: "pv.sama", t: "bool", d: true, nimi: "Seuraava jatkaa samalla menetelmällä", ohje: "Uusi havainto saa edellisen menetelmän valmiiksi." },

    /* ---------------- Purku ---------------- */
    { ryhma: "Purku ja kirjauksen valmistuminen", id: "purku" },
    { k: "purku.puutteet", t: "monivalinta", d: PUUTTEET.map((x) => x[0]), o: PUUTTEET, nimi: "Mitä lasketaan puutteeksi", ohje: "Puutteet näkyvät Purussa, kameran ilmoituksissa ja kohdesivun laskurissa. Pois valittu asia ei estä kirjausta valmistumasta." },
    { k: "purku.jarjestys", t: "valinta", d: "kesken", nimi: "Kirjausten järjestys", o: [["kesken", "Keskeneräiset ensin, valmiit omassa osiossa"], ["aika", "Kaikki kirjausjärjestyksessä"]] },
    { k: "purku.valmiit", t: "valinta", d: "erillaan", nimi: "Valmiit kirjaukset", ohje: "Kun keskeneräiset ovat ensin.", o: [["erillaan", "Taitettuna omaan osioon"], ["auki", "Omassa osiossa, auki"], ["piilossa", "Piilossa (vain lukumäärä)"]] },
    { k: "purku.kumoa", t: "numero", d: 6, min: 2, max: 60, askel: 1, yks: "s", nimi: "Kumoa-painike näkyvissä", ohje: "Jakamisen ja yhdistämisen jälkeen." },
    { k: "kirjaus.kentat", t: "valinta", d: "kaikki", nimi: "Menetelmän kentät kirjauksessa", ohje: "Koskee kirjausnäkymää, kameran kirjausikkunaa ja näyteikkunaa (esim. VOC-ilmanäytteen putken numero, ajat ja pumppu).",
      o: [["kaikki", "Kaikki kentät näkyvissä"], ["pakolliset", "Pakolliset näkyvissä, muut lisättävissä"], ["lisatiedot", "Kaikki tiedot -osiossa (kuten K5.1)"]] },
    { k: "purku.riittaa", t: "bool", d: true, nimi: "”Kuvat riittävät” -painike", ohje: "Kuittaa, ettei kirjaus tarvitse kuvausta." },
    { k: "pohja.merkitse", t: "valinta", d: "mittaus", nimi: "Merkitse kohta pohjakuvaan Valmiin jälkeen", ohje: "Kysytään vain, kun kerroksella on pohjakuva eikä kohtaa ole vielä merkitty.",
      o: [["mittaus", "Mittauspisteet (RH, avaus, näyte, merkkiaine …)"], ["aina", "Jokainen kirjaus"], ["ei", "Ei kysytä"]] },

    /* ---------------- Pohjakuva ja tilat ---------------- */
    { ryhma: "Pohjakuva ja tilat", id: "pohja" },
    { k: "pohja.tilat", t: "valinta", d: "varmat", nimi: "Pohjakuvasta tunnistetut tilat", o: [["varmat", "Varmat lisätään suoraan, epävarmat tarkistetaan"], ["kaikki", "Kaikki tarkistetaan ennen lisäystä"]] },
    { k: "pohja.asento", t: "bool", d: true, nimi: "Kysy kuvana tuodun pohjakuvan asento", ohje: "”Onko pohjakuva oikein päin?” Kääntäminen onnistuu aina Pohjakuva-sivulta." },
    { k: "pohja.lahella", t: "numero", d: 12, min: 2, max: 40, askel: 1, yks: "%", nimi: "”Sama tila” -ehdotuksen etäisyys", ohje: "Prosenttia pohjakuvan leveydestä. Tätä lähempänä oleva samanniminen tila käytetään uudelleen ja ehdotetaan ensimmäisenä." },
    { k: "pohja.osuma", t: "numero", d: 6, min: 1, max: 20, askel: 1, yks: "%", nimi: "Käsin lisätyn tilan osumasäde", ohje: "Kun tilalla ei ole aluetta, napautus näin lähellä tilan merkintää osuu tilaan." },
    { k: "pohja.samaNimi", t: "valinta", d: "lahin", nimi: "Saman niminen tila uudelleen", o: [["lahin", "Lähellä: sama tila, kauempana: numeroidaan (Makuuhuone 2)"], ["numeroi", "Aina uusi, numeroitu tila"], ["sama", "Aina sama tila"]] },

    /* ---------------- Raportointipaketti ---------------- */
    { ryhma: "Raportointipaketti ja varmuuskopio", id: "vienti" },
    { k: "vienti.nimi", t: "teksti", d: "{kohde}{tutkimus}_{pvm}", nimi: "Tiedostonimi", ohje: "Merkinnät: {kohde} {tutkimus} {pvm} {tutkija} {projektinro} {lyhenne}. Tiedostopääte .zip lisätään aina.", paikka: "{kohde}{tutkimus}_{pvm}" },
    { k: "vienti.kuultua", t: "bool", d: true, nimi: "Tilaajan kertomat mukaan", ohje: "Kuultua-muistiinpanot raportointipakettiin." },

    /* ---------------- Ulkoasu ---------------- */
    { ryhma: "Ulkoasu", id: "ulkoasu" },
    { k: "ulko.teksti", t: "numero", d: 100, min: 80, max: 150, askel: 5, yks: "%", nimi: "Tekstin ja näkymän koko" },
    { k: "ulko.tap", t: "numero", d: 44, min: 36, max: 72, askel: 2, yks: "px", nimi: "Painikkeiden vähimmäiskoko" },
    { k: "ulko.vari", t: "vari", d: "#ed1c24", nimi: "Korostusväri", ohje: "Yläpalkin viiva ja korostukset." },
    { k: "ulko.kontrasti", t: "bool", d: false, nimi: "Korkea kontrasti", ohje: "Tummemmat tekstit ja vahvemmat reunat ulkona kirkkaassa valossa." },
    { k: "ulko.liike", t: "bool", d: false, nimi: "Vähennä animaatioita" },
    { k: "ilm.kesto", t: "valinta", d: "1", nimi: "Ilmoitusten näkymisaika", o: [["0.7", "Lyhyt"], ["1", "Normaali"], ["1.6", "Pitkä"], ["2.5", "Hyvin pitkä"]] },

    /* ---------------- Edistyneet ---------------- */
    { ryhma: "Edistyneet: tekstit ja ulkoasu omin säännöin", id: "edistyneet", ohje: "Näillä voi muuttaa lähes mitä tahansa näkymää ilman ohjelmakoodin muutosta. Muutos koskee vain tätä puhelinta (ja profiilia, johon se tallennetaan)." },
    { k: "ulko.tekstit", t: "lista", d: "", nimi: "Tekstien korvaukset", paikka: "Purku = Viimeistele\n~kirjaus = havainto",
      ohje: "Rivi muotoa Alkuperäinen = Uusi. Teksti korvataan, kun painikkeen, otsikon tai muun tekstin koko sisältö on täsmälleen sama. Aaltoviiva alussa (~sana = uusi) korvaa sanan kaikkialla näkyvässä tekstissä, myös kirjausten tekstissä. Tallennettuihin tietoihin korvaus ei vaikuta." },
    { k: "ulko.piilota", t: "lista", d: "", nimi: "Piilotettavat näkymän osat", paikka: ".cam-kuultua\n.nav a[href$=\"seuranta\"]",
      ohje: "CSS-valitsin riviä kohden. Valitsimen osumat piilotetaan kaikissa näkymissä." },
    { k: "ulko.css", t: "css", d: "", nimi: "Oma tyylitiedosto (CSS)", paikka: ".card{border-radius:4px}", ohje: "Lisätään sovelluksen tyylien perään. Virheellinen sääntö ei riko sovellusta, se vain jää vaikuttamatta." }
  ];
  const DEF = {};
  SCHEMA.forEach((s) => { if (s.k) DEF[s.k] = s.d; });
  const SKEEMA = (k) => SCHEMA.find((x) => x.k === k);
  const sama = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /* ---------------- Tallennus ---------------- */
  function lue() {
    let o = {};
    try { o = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { o = {}; }
    // Siirto versiosta 29 (ks.af) ja 27 (ks.autofill)
    try {
      const af = JSON.parse(localStorage.getItem("ks.af") || "null");
      if (af) {
        Object.keys(af).forEach((k) => { if (!("af." + k in o)) o["af." + k] = af[k]; });
        if ("tila" in af && !("af.rakenneosa" in o)) o["af.rakenneosa"] = af.tila;
        localStorage.removeItem("ks.af"); kirjoita(o);
      } else if (localStorage.getItem("ks.autofill") === "0") {
        Object.keys(DEF).filter((k) => k.startsWith("af.")).forEach((k) => { o[k] = false; });
        localStorage.removeItem("ks.autofill"); kirjoita(o);
      }
    } catch (e) { /* ohita */ }
    // K3.8: menetelmän tunnistus sanelusta päälle kerran myös vanhoissa asennuksissa
    if (!o["_k38"]) { o["af.menetelma"] = true; o["_k38"] = 1; kirjoita(o); }
    return o;
  }
  function kirjoita(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* ohita */ } }
  let valimuisti = null;
  const tyhjenna = () => { valimuisti = null; };

  function get(k) {
    const s = SKEEMA(k);
    if (s && s.varasto) { try { const v = localStorage.getItem(s.varasto); return v == null ? DEF[k] : v; } catch (e) { return DEF[k]; } }
    if (!valimuisti) valimuisti = lue();
    const v = k in valimuisti ? valimuisti[k] : DEF[k];
    return Array.isArray(v) ? v.slice() : v;
  }
  function set(k, v) {
    const s = SKEEMA(k);
    if (s && s.varasto) { try { if (v === "" || v == null) localStorage.removeItem(s.varasto); else localStorage.setItem(s.varasto, String(v)); } catch (e) { /* ohita */ } sovella(); return; }
    const o = lue();
    if (sama(v, DEF[k])) delete o[k]; else o[k] = v;
    kirjoita(o); tyhjenna(); sovella();
  }
  function kaikki() { const out = {}; Object.keys(DEF).forEach((k) => { out[k] = get(k); }); return out; }
  /* Vain oletuksesta poikkeavat. oma=false: ilman henkilökohtaisia (jaettavaksi) */
  function muutetut(oma) {
    const a = kaikki(), out = {};
    Object.keys(a).forEach((k) => { if (!sama(a[k], DEF[k]) && (oma !== false || !SKEEMA(k).oma)) out[k] = a[k]; });
    return out;
  }
  function palauta(myosOmat) {
    const o = lue(), uusi = { _k38: 1 };
    if (!myosOmat) SCHEMA.filter((s) => s.oma && !s.varasto && s.k in o).forEach((s) => { uusi[s.k] = o[s.k]; });
    kirjoita(uusi); tyhjenna();
    if (myosOmat) SCHEMA.filter((s) => s.varasto).forEach((s) => set(s.k, ""));
    sovella();
  }
  /* Arvon tarkistus tyypin mukaan; virheellinen -> undefined */
  function kelpaa(s, v) {
    if (!s) return undefined;
    if (s.t === "bool") return typeof v === "boolean" ? v : v === "true" ? true : v === "false" ? false : undefined;
    if (s.t === "valinta") return s.o.some((x) => x[0] === String(v)) ? String(v) : undefined;
    if (s.t === "numero") { const n = Number(String(v).replace(",", ".")); return isFinite(n) ? Math.min(s.max, Math.max(s.min, Math.round(n / s.askel) * s.askel)) : undefined; }
    if (s.t === "monivalinta") return Array.isArray(v) ? s.o.map((x) => x[0]).filter((x) => v.includes(x)) : undefined;
    if (s.t === "vari") return /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v).toLowerCase() : undefined;
    if (s.t === "teksti") return typeof v === "string" ? v.slice(0, s.maxPituus || 200) : undefined;
    if (s.t === "lista" || s.t === "css") return typeof v === "string" ? v.slice(0, 20000) : undefined;
    return undefined;
  }
  /* Tuonti: korvaa (oletus) tai yhdistää. Henkilökohtaiset säilyvät, ellei niitä tuoda. */
  function tuo(json, yhdista) {
    const o = typeof json === "string" ? JSON.parse(json) : json;
    const nyt = lue(), uusi = yhdista ? Object.assign({}, nyt) : { _k38: 1 };
    if (!yhdista) SCHEMA.filter((s) => s.oma && !s.varasto && s.k in nyt).forEach((s) => { uusi[s.k] = nyt[s.k]; });
    let n = 0;
    Object.keys(o || {}).forEach((k) => {
      const s = SKEEMA(k), v = kelpaa(s, o[k]);
      if (v === undefined) return;
      n++;
      if (s.varasto) { set(k, v); return; }
      if (sama(v, DEF[k])) delete uusi[k]; else uusi[k] = v;
    });
    kirjoita(uusi); tyhjenna(); sovella();
    return n;
  }

  /* ---------------- Johdetut arvot muille moduuleille ---------------- */
  function lista(k) {
    return String(get(k) || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  }
  /* "RH % = % RH" -> [["RH %", "% RH"], …] */
  function pari(k) {
    return lista(k).map((r) => { const i = r.indexOf("="); return i < 0 ? [r, ""] : [r.slice(0, i).trim(), r.slice(i + 1).trim()]; }).filter((x) => x[0]);
  }
  function lyhenne() {
    const l = String(get("tutkija.lyhenne") || "").trim();
    if (l) return l.toUpperCase();
    return String(get("tutkija.nimi") || "").trim().split(/\s+/).filter(Boolean).map((x) => x[0]).join("").toUpperCase();
  }
  /* Kirjausnumero H01 asetusten mukaan */
  function hNro(n) {
    const et = String(get("hnro.etuliite") == null ? "H" : get("hnro.etuliite"));
    return et + String(n).padStart(+get("hnro.numerot") || 2, "0");
  }

  /* ---------------- Ulkoasun sovellus ---------------- */
  let tyyli = null, piiloTyyli = null, havaitsija = null, korvaukset = { tarkka: new Map(), sanat: [] };
  function sovella() {
    const doc = document.documentElement;
    if (!doc) return;
    const zoom = (+get("ulko.teksti") || 100) / 100;
    document.body && (document.body.style.zoom = zoom === 1 ? "" : String(zoom));
    doc.style.setProperty("--tap", (+get("ulko.tap") || 44) + "px");
    if (get("ulko.vari") !== DEF["ulko.vari"]) { doc.style.setProperty("--red", get("ulko.vari")); doc.style.setProperty("--safety", get("ulko.vari")); }
    else { doc.style.removeProperty("--red"); doc.style.removeProperty("--safety"); }
    doc.classList.toggle("as-kontrasti", !!get("ulko.kontrasti"));
    doc.classList.toggle("as-liike", !!get("ulko.liike"));
    // Kameran painikkeet
    doc.classList.toggle("as-ei-kuultua", !get("kamera.kuultua"));
    doc.classList.toggle("as-ei-minne", !get("kamera.minne"));
    // Oma CSS ja piilotukset
    const css = String(get("ulko.css") || "");
    if (css || tyyli) { if (!tyyli) { tyyli = document.createElement("style"); tyyli.id = "as-oma-css"; document.head.appendChild(tyyli); } tyyli.textContent = css; }
    const piilo = lista("ulko.piilota").filter((s) => { try { document.querySelector(s); return true; } catch (e) { return false; } });
    if (piilo.length || piiloTyyli) { if (!piiloTyyli) { piiloTyyli = document.createElement("style"); piiloTyyli.id = "as-piilota"; document.head.appendChild(piiloTyyli); } piiloTyyli.textContent = piilo.map((s) => s + "{display:none!important}").join("\n"); }
    // Tekstien korvaukset
    korvaukset = { tarkka: new Map(), sanat: [] };
    pari("ulko.tekstit").forEach(([a, b]) => {
      if (a.startsWith("~")) { const w = a.slice(1).trim(); if (w) korvaukset.sanat.push([new RegExp("(^|[^0-9A-Za-zÅÄÖåäö])(" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")(?=$|[^0-9A-Za-zÅÄÖåäö])", "gi"), b]); }
      else korvaukset.tarkka.set(a, b);
    });
    kaynnistaKorvaus();
  }
  const ohitettu = (el) => !el || !!el.closest("textarea,input,select,script,style,[contenteditable],.as-ei-korvausta");
  const viimeisin = new WeakMap();
  function korvaaTeksti(t) {
    let u = t;
    const trimmed = t.trim();
    if (korvaukset.tarkka.has(trimmed)) u = t.replace(trimmed, korvaukset.tarkka.get(trimmed));
    korvaukset.sanat.forEach(([re, b]) => {
      u = u.replace(re, (m, pre, sana) => pre + (sana[0] === sana[0].toUpperCase() && b ? b[0].toUpperCase() + b.slice(1) : b));
    });
    return u;
  }
  function kasittele(juuri) {
    if (!korvaukset.tarkka.size && !korvaukset.sanat.length) return;
    const tw = document.createTreeWalker(juuri, NodeFilter.SHOW_TEXT);
    const solmut = [];
    if (juuri.nodeType === 3) solmut.push(juuri);
    while (tw.nextNode()) solmut.push(tw.currentNode);
    solmut.forEach((n) => {
      if (!n.data.trim() || viimeisin.get(n) === n.data || ohitettu(n.parentElement)) return;
      const u = korvaaTeksti(n.data);
      if (u !== n.data) n.data = u;
      viimeisin.set(n, n.data);
    });
    if (juuri.querySelectorAll) juuri.querySelectorAll("[placeholder],[aria-label],[title]").forEach((el) => {
      ["placeholder", "aria-label", "title"].forEach((a) => { const v = el.getAttribute(a); if (v && korvaukset.tarkka.has(v.trim())) el.setAttribute(a, korvaukset.tarkka.get(v.trim())); });
    });
  }
  let odottaa = new Set(), ajastettu = false;
  function kaynnistaKorvaus() {
    const paalla = korvaukset.tarkka.size || korvaukset.sanat.length;
    if (!paalla) { if (havaitsija) { havaitsija.disconnect(); havaitsija = null; } return; }
    if (!document.body) return;
    kasittele(document.body);
    if (havaitsija) return;
    havaitsija = new MutationObserver((muutokset) => {
      muutokset.forEach((m) => { if (m.type === "characterData") odottaa.add(m.target); else m.addedNodes.forEach((n) => odottaa.add(n)); });
      if (ajastettu) return;
      ajastettu = true;
      requestAnimationFrame(() => { ajastettu = false; const l = Array.from(odottaa); odottaa = new Set(); l.forEach((n) => { if (n.isConnected) kasittele(n); }); });
    });
    havaitsija.observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", sovella); else sovella();

  /* ---------------- Profiilit ---------------- */
  function profiilit() { try { return JSON.parse(localStorage.getItem(PKEY) || "{}") || {}; } catch (e) { return {}; } }
  function tallennaProfiilit(p) { try { localStorage.setItem(PKEY, JSON.stringify(p)); } catch (e) { /* ohita */ } }
  function tallennaProfiili(nimi) { const p = profiilit(); p[nimi] = { asetukset: muutetut(false), luotu: Date.now() }; tallennaProfiilit(p); }
  function otaProfiili(nimi) { const p = profiilit()[nimi]; if (!p) return 0; return tuo(p.asetukset || {}); }
  function poistaProfiili(nimi) { const p = profiilit(); delete p[nimi]; tallennaProfiilit(p); }

  /* ---------------- Asetukset-sivu (#/asetukset) ---------------- */
  const PERUS = ["tutkija.nimi", "tunnus.alku", "af.menetelma", "af.tila", "kamera.mic", "kirjaus.kentat", "ulko.teksti"];
  const auki = new Set();
  let haku = "";

  async function view() {
    const { esc, icon, toast } = UI;
    const root = document.getElementById("app");
    const muutettu = (k) => !sama(get(k), DEF[k]);
    const merkki = (x) => muutettu(x.k) ? ' <span class="as-muut">muutettu</span> <button class="link as-nollaa" data-nollaa="' + x.k + '">palauta</button>' : "";
    const otsikko = (x) => "<b>" + esc(x.nimi) + "</b>" + merkki(x) + (x.oma ? ' <span class="as-oma" title="Ei siirry profiileihin eikä jaettaviin tiedostoihin">oma</span>' : "") + (x.ohje ? '<br><span class="hint">' + esc(x.ohje) + "</span>" : "");
    const hakuteksti = (x) => esc((x.nimi + " " + (x.ohje || "") + " " + (x.o ? x.o.map((o) => o[1]).join(" ") : "")).toLowerCase());
    const rivi = (x) => {
      const v = get(x.k), data = ' data-haku="' + hakuteksti(x) + '"';
      if (x.t === "bool") return '<label class="ka-chk as-chk as-rivi"' + data + '><input type="checkbox" data-as="' + x.k + '"' + (v ? " checked" : "") + "><span>" + otsikko(x) + "</span></label>";
      let ohjain = "";
      if (x.t === "valinta") {
        ohjain = x.o.length > 5
          ? '<select class="as-select" data-assel="' + x.k + '">' + x.o.map((o) => '<option value="' + esc(o[0]) + '"' + (String(v) === o[0] ? " selected" : "") + ">" + esc(o[1]) + "</option>").join("") + "</select>"
          : '<div class="seg as-seg">' + x.o.map((o) => '<button data-as="' + x.k + '" data-v="' + esc(o[0]) + '" aria-pressed="' + (String(v) === o[0]) + '">' + esc(o[1]) + "</button>").join("") + "</div>";
      } else if (x.t === "numero") {
        ohjain = '<div class="as-num"><button class="btn btn-sm" data-askel="' + x.k + '" data-s="-1" aria-label="Pienennä">−</button>' +
          '<input type="number" inputmode="decimal" data-asnum="' + x.k + '" value="' + esc(v) + '" min="' + x.min + '" max="' + x.max + '" step="' + x.askel + '">' +
          '<button class="btn btn-sm" data-askel="' + x.k + '" data-s="1" aria-label="Suurenna">+</button>' + (x.yks ? '<span class="hint">' + esc(x.yks) + "</span>" : "") +
          '<span class="hint as-oletus">oletus ' + esc(DEF[x.k]) + "</span></div>";
      } else if (x.t === "teksti") {
        ohjain = '<input type="text" class="as-teksti" data-astxt="' + x.k + '" value="' + esc(v) + '" placeholder="' + esc(x.paikka || "") + '" autocomplete="off">';
      } else if (x.t === "lista" || x.t === "css") {
        ohjain = '<textarea class="as-lista' + (x.t === "css" ? " as-koodi" : "") + '" data-astxt="' + x.k + '" rows="' + Math.max(3, Math.min(10, String(v).split("\n").length + 1)) + '" placeholder="' + esc(x.paikka || "") + '" spellcheck="false">' + esc(v) + "</textarea>";
      } else if (x.t === "monivalinta") {
        ohjain = '<div class="chips as-chips">' + x.o.map((o) => '<button class="chip" data-asmv="' + x.k + '" data-v="' + esc(o[0]) + '" aria-pressed="' + v.includes(o[0]) + '">' + esc(o[1]) + "</button>").join("") + "</div>";
      } else if (x.t === "vari") {
        ohjain = '<div class="as-num"><input type="color" data-astxt="' + x.k + '" value="' + esc(v) + '"><span class="hint">' + esc(v) + "</span></div>";
      }
      return '<div class="as-val as-rivi"' + data + '><div class="as-n">' + otsikko(x) + "</div>" + ohjain + "</div>";
    };

    const ryhmat = [];
    SCHEMA.forEach((x) => { if (x.ryhma) ryhmat.push({ r: x, rivit: [] }); else ryhmat[ryhmat.length - 1].rivit.push(x); });
    const nMuut = Object.keys(muutetut()).length;
    let html = '<div class="as-haku"><label class="mp-search">' + icon("list") + '<input type="search" data-ashaku value="' + esc(haku) + '" placeholder="Hae asetuksista (esim. salama, tunnus, Purku)" autocomplete="off"></label></div>';
    html += '<section class="card as-ryhmakortti" data-ryhma="perus"><div class="card-h"><h2>Tärkeimmät</h2></div><div class="card-b">' + PERUS.map((k) => rivi(SKEEMA(k))).join("") + "</div></section>";
    ryhmat.forEach((g) => {
      const n = g.rivit.filter((x) => muutettu(x.k)).length;
      const avoin = auki.has(g.r.id) || !!haku;
      html += '<details class="card vocab as-ryhmakortti" data-ryhma="' + g.r.id + '"' + (avoin ? " open" : "") + '><summary class="card-h"><h2>' + esc(g.r.ryhma) + "</h2>" + (n ? '<span class="meta">' + n + " muutettu</span>" : "") + "</summary>" +
        '<div class="card-b">' + (g.r.ohje ? '<p class="hint as-ryhmaohje">' + esc(g.r.ohje) + "</p>" : "") + g.rivit.map(rivi).join("") +
        (n ? '<button class="btn btn-sm as-ryhmanollaus" data-nollaaryhma="' + g.r.id + '">Palauta tämän osion oletukset</button>' : "") + "</div></details>";
    });
    html += '<p class="hint as-eitulosta hidden" data-eitulosta>Ei osumia. Kokeile toista sanaa.</p>';

    // Profiilit
    const p = profiilit(), pn = Object.keys(p).sort((a, b) => a.localeCompare(b, "fi"));
    html += '<section class="card"><div class="card-h"><h2>Profiilit</h2></div><div class="card-b">' +
      '<p class="hint" style="margin:0 0 10px">Tallenna asetukset nimellä (esim. Katselmus, VSS, Ulkona) ja vaihda yhdellä napautuksella. Omat asetukset (nimi, numeroalue) eivät vaihdu profiilin mukana.</p>' +
      (pn.length ? pn.map((n) => '<div class="as-profiili"><div><b>' + esc(n) + '</b><br><span class="hint">' + Object.keys(p[n].asetukset || {}).length + " muutettua asetusta</span></div>" +
        '<button class="btn btn-sm" data-pk="ota" data-n="' + esc(n) + '">Ota käyttöön</button><button class="btn btn-sm" data-pk="poista" data-n="' + esc(n) + '" aria-label="Poista profiili ' + esc(n) + '">' + icon("trash") + "</button></div>").join("") : "") +
      '<button class="btn btn-block" data-a="tallprof">' + icon("ok") + "Tallenna nykyiset asetukset profiiliksi</button></div></section>";

    // Siirto
    html += '<section class="card"><div class="card-h"><h2>Asetusten siirto ja jakaminen</h2></div><div class="card-b">' +
      '<button class="btn btn-block" data-a="vie">' + icon("download") + "Vie asetukset tiedostoon</button><div style=\"height:10px\"></div>" +
      '<button class="btn btn-block" data-a="tuotied">' + icon("upload") + "Tuo asetukset tiedostosta</button><div style=\"height:10px\"></div>" +
      '<button class="btn btn-block" data-a="kopioi">' + icon("list") + "Kopioi asetukset tekstinä</button><div style=\"height:10px\"></div>" +
      '<button class="btn btn-block" data-a="liita">' + icon("edit") + "Liitä tai muokkaa asetuksia tekstinä</button>" +
      '<p class="hint">Tiedostossa ja tekstissä ovat vain oletuksesta muutetut asetukset ja profiilit. Oma nimi ja numeroalue eivät siirry, joten tiedoston voi antaa kollegalle. Tuonti korvaa nykyiset asetukset.</p></div></section>';

    // Muut
    html += '<section class="card"><div class="card-h"><h2>Yhteiset opit ja ohjeet</h2></div><div class="card-b">' +
      '<a class="btn btn-block" href="#/opit">' + icon("list") + "Yhteiset opit</a><div style=\"height:10px\"></div>" +
      '<button class="btn btn-block" data-a="ohje">' + icon("cam") + "Näytä kameran ohjeet ja selitykset uudelleen</button><div style=\"height:10px\"></div>" +
      '<button class="btn btn-block" data-a="palauta">' + icon("back") + "Palauta kaikki oletukset</button>" +
      '<p class="hint">Palautus ei muuta omaa nimeä eikä numeroaluetta. Profiilit säilyvät.</p></div></section>';

    root.innerHTML = App.topbar({ title: "Asetukset", sub: "Tämä puhelin" + (nMuut ? " · " + nMuut + " muutettu" : " · oletukset"), back: App.paluu("#/") }) +
      '<main class="view no-nav">' + html + "</main>";

    const suodata = () => {
      const q = haku.trim().toLowerCase();
      let osumia = 0;
      root.querySelectorAll(".as-ryhmakortti").forEach((g) => {
        let n = 0;
        g.querySelectorAll(".as-rivi").forEach((r) => { const ok = !q || r.dataset.haku.includes(q); r.classList.toggle("hidden", !ok); if (ok) n++; });
        g.classList.toggle("hidden", !!q && !n);
        if (q && n && g.tagName === "DETAILS") g.open = true;
        osumia += n;
      });
      const e = root.querySelector("[data-eitulosta]"); if (e) e.classList.toggle("hidden", !q || !!osumia);
    };
    suodata();
    const paivita = () => { const y = window.scrollY; view().then(() => window.scrollTo(0, y)); };
    root.querySelectorAll("details[data-ryhma]").forEach((d) => d.addEventListener("toggle", () => { if (d.open) auki.add(d.dataset.ryhma); else auki.delete(d.dataset.ryhma); }));
    root.oninput = (e) => {
      if (e.target.matches("[data-ashaku]")) { haku = e.target.value; suodata(); }
    };
    root.onchange = (e) => {
      const t = e.target;
      if (t.matches("input[type=checkbox][data-as]")) { set(t.dataset.as, t.checked); paivita(); return; }
      if (t.matches("[data-assel]")) { set(t.dataset.assel, t.value); paivita(); return; }
      if (t.matches("[data-asnum]")) { const v = kelpaa(SKEEMA(t.dataset.asnum), t.value); if (v !== undefined) set(t.dataset.asnum, v); paivita(); return; }
      if (t.matches("[data-astxt]")) { const v = kelpaa(SKEEMA(t.dataset.astxt), t.value); if (v !== undefined) { set(t.dataset.astxt, v); toast("Tallennettu"); } paivita(); }
    };
    root.onclick = async (e) => {
      const b = e.target.closest("button[data-as]");
      if (b) { set(b.dataset.as, b.dataset.v); paivita(); return; }
      const mv = e.target.closest("[data-asmv]");
      if (mv) { const k = mv.dataset.asmv, v = get(k), i = v.indexOf(mv.dataset.v); if (i >= 0) v.splice(i, 1); else v.push(mv.dataset.v); set(k, kelpaa(SKEEMA(k), v)); paivita(); return; }
      const st = e.target.closest("[data-askel]");
      if (st) { const s = SKEEMA(st.dataset.askel); const v = kelpaa(s, (+get(s.k) || 0) + (+st.dataset.s) * s.askel); set(s.k, v); paivita(); return; }
      const nz = e.target.closest("[data-nollaa]");
      if (nz) { e.preventDefault(); set(nz.dataset.nollaa, DEF[nz.dataset.nollaa]); paivita(); return; }
      const nr = e.target.closest("[data-nollaaryhma]");
      if (nr) {
        const g = ryhmat.find((x) => x.r.id === nr.dataset.nollaaryhma);
        if (g && await UI.confirmSheet({ title: "Palautetaanko osion oletukset?", text: g.r.ryhma, ok: "Palauta" })) { g.rivit.forEach((x) => set(x.k, DEF[x.k])); paivita(); }
        return;
      }
      const pk = e.target.closest("[data-pk]");
      if (pk) {
        const n = pk.dataset.n;
        if (pk.dataset.pk === "ota" && await UI.confirmSheet({ title: "Otetaanko profiili " + n + " käyttöön?", text: "Nykyiset asetukset korvataan profiilin asetuksilla. Oma nimi ja numeroalue säilyvät.", ok: "Ota käyttöön" })) { const m = otaProfiili(n); toast("Profiili " + n + " käytössä (" + m + " asetusta)"); paivita(); }
        if (pk.dataset.pk === "poista" && await UI.confirmSheet({ title: "Poistetaanko profiili " + n + "?", ok: "Poista" })) { poistaProfiili(n); paivita(); }
        return;
      }
      const a = e.target.closest("[data-a]");
      if (!a) return;
      if (a.dataset.a === "tallprof") {
        const n = await UI.promptSheet({ title: "Tallenna profiiliksi", text: "Profiiliin tallentuvat nykyiset oletuksesta muutetut asetukset. Samanniminen profiili korvataan.", label: "Profiilin nimi", ok: "Tallenna" });
        if (n) { tallennaProfiili(n); toast("Profiili " + n + " tallennettu"); paivita(); }
      }
      if (a.dataset.a === "ohje") {
        try { Object.keys(localStorage).filter((x) => x === "ks.ohje.kuvaus" || x.startsWith("ks.k5.vihje.") || x === "ks.kirjauksia").forEach((x) => localStorage.removeItem(x)); } catch (x) { /* ohita */ }
        toast("Ohjeet ja selitykset näytetään taas kamerassa");
      }
      if (a.dataset.a === "kopioi") {
        const txt = JSON.stringify({ kirjuriAsetukset: window.APP_VERSION || "", asetukset: muutetut(false) }, null, 1);
        try { await navigator.clipboard.writeText(txt); toast("Asetukset kopioitu leikepöydälle"); }
        catch (x) { await UI.promptSheet({ title: "Kopioi asetukset", value: txt, multiline: true, ok: "Sulje" }); }
      }
      if (a.dataset.a === "liita") {
        const v = await UI.promptSheet({ title: "Asetukset tekstinä", text: "Muokkaa tai liitä asetusteksti. Tallennus korvaa nykyiset asetukset.", value: JSON.stringify(muutetut(false), null, 1), multiline: true, ok: "Ota käyttöön" });
        if (!v) return;
        try { const o = JSON.parse(v); const m = tuo(o.asetukset || o); toast(m + " asetusta käytössä"); paivita(); }
        catch (x) { toast("Teksti ei ole kelvollinen asetusteksti"); }
      }
      if (a.dataset.a === "vie") {
        const txt = JSON.stringify({ kirjuriAsetukset: window.APP_VERSION || "", luotu: new Date().toISOString(), asetukset: muutetut(false), profiilit: profiilit() }, null, 1);
        const file = new File([txt], "kirjuri-asetukset_" + new Date().toISOString().slice(0, 10) + ".json", { type: "application/json" });
        if (navigator.canShare && navigator.canShare({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
          try { await navigator.share({ files: [file], title: "Kirjurin asetukset" }); return; } catch (x) { if (x && x.name === "AbortError") return; }
        }
        const url = URL.createObjectURL(file), l = document.createElement("a");
        l.href = url; l.download = file.name; document.body.appendChild(l); l.click(); l.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
      if (a.dataset.a === "tuotied") {
        const f = (await UI.pickFile(".json,application/json,text/plain"))[0];
        if (!f) return;
        try {
          const o = JSON.parse(await f.text());
          const m = tuo(o.asetukset || o);
          let np = 0;
          if (o.profiilit && typeof o.profiilit === "object") { const p0 = profiilit(); Object.keys(o.profiilit).forEach((n) => { if (o.profiilit[n] && o.profiilit[n].asetukset) { p0[n] = o.profiilit[n]; np++; } }); tallennaProfiilit(p0); }
          toast(m + " asetusta" + (np ? " ja " + np + " profiilia" : "") + " tuotu"); paivita();
        } catch (x) { toast("Tiedosto ei ole Kirjurin asetustiedosto"); }
      }
      if (a.dataset.a === "palauta") {
        if (!(await UI.confirmSheet({ title: "Palautetaanko kaikki oletukset?", text: "Oma nimi, numeroalue ja profiilit säilyvät.", ok: "Palauta" }))) return;
        palauta(); toast("Oletukset palautettu"); paivita();
      }
    };
    App.S.cleanup = () => { root.onchange = root.onclick = root.oninput = null; };
  }

  window.Asetukset = { SCHEMA, DEF, get, set, kaikki, muutetut, palauta, tuo, kelpaa, view, sovella, lista, pari, lyhenne, hNro, profiilit, tallennaProfiili, otaProfiili, poistaProfiili };
})();
