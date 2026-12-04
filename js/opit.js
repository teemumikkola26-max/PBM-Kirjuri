/* =========================================================================
   opit.js – yhteiset opit (K3.12, Teemu 4.12.2026)

   Kaikki käyttäjät opettavat samaa Kirjuria. Kirjuria käytetään vain kohteissa,
   joiden tiedot saa jakaa tiimin sisällä, joten opit jaetaan tiimille.

   Oppi = yksi pieni rivi, jolla on tekijä ja aika:
     kuva   kirjauksen ensimmäisen kuvan tunnusluvut (1440 lukua, 8-bittisinä) + menetelmä
            (ei kuvaa; kuva on kohteen kansiossa, josta sen voi tarkistaa)
     sana   sanelun piirteet (sanojen alut ja jaksot ilman erisnimiä) + menetelmä + paino
     tila   pohjakuvan tilalyhenne + nimi + vahvistukset ja hylkäykset
     taito  taito (K3.12b): nimetyt taidot kokonaan; Omat opit -taidosta vain lyhenteet ja puhekomennot
            (oletusarvot ovat henkilökohtaisia). Tiimin taito on muille vain luku: muokkaus = kopio omaksi.
     sanasto  oman sanastolistan muutos oletukseen (lisätyt ja poistetut rivit)
   Hallinta (tiimin yhteistä tietoa, ei poista mitään):
     piilo     piilottaa yhden opin tai tutkijan opit aikaväliltä; poistamalla piilotuksen oppi palaa
     hyvaksy   tarkistettava oppi (ristiriidassa muiden oppien kanssa) hyväksytään käyttöön

   Tallennus: laitteelle (asetukset/opit:yhteiset). Kun pilvi on käytössä, rivit kulkevat
   SharePoint-listassa samalla tavalla kuin kohteen rivit (KohdeId "_opit"); SharePointin
   versiohistoria säilyttää jokaisen muutoksen. Ilman pilveä opit siirretään tiedostona
   (Vie opit / Tuo opit).

   Väärin opetettu: korjattu kirjaus korvaa oman oppinsa automaattisesti (sama tunnus).
   Muiden oppeja voi piilottaa pääkäyttäjä (KS_CONFIG.paakayttajat); jos listaa ei ole
   asetettu, kaikki voivat. Omat opit voi aina piilottaa tai poistaa.
   ========================================================================= */
(function () {
  "use strict";
  const AVAIN = "opit:yhteiset", KOHDE = "_opit", FORMAT = "kirjuri-opit", VERSIO = 1;
  const LAJIT = ["kuva", "sana", "tila", "taito", "sanasto"];
  let st = null, versio = 0, latausP = null;
  const kuuntelijat = [];
  const tarkistimet = {};          // laji -> fn(rivit) -> Set(avaimet), jotka ovat tarkistettavia
  let tarkCache = { versio: -1, set: new Set() };

  const paalla = () => !window.Asetukset || Asetukset.get("opit.jaa") !== false;

  /* ---------- Tekijä ---------- */
  function laiteId() {
    try {
      let id = localStorage.getItem("ks.laite");
      if (!id) { id = "laite-" + Math.random().toString(36).slice(2, 10); localStorage.setItem("ks.laite", id); }
      return id;
    } catch (e) { return "laite"; }
  }
  function mina() {
    const u = window.Cloud && Cloud.user ? Cloud.user() : null;
    let nimi = "";
    try { nimi = localStorage.getItem("ks_tutkija") || ""; } catch (e) { /* ohita */ }
    return { kuka: (u && u.nimi) || nimi || "Tämä puhelin", kukaId: (u && u.email) || laiteId() };
  }
  const omaEtuliite = () => lyhyt(laiteId());   // rivin tunnus puhelimen mukaan: pysyy samana, kun tutkija kirjautuu pilveen
  function lyhyt(s) {   // tunnuksen alku riville (ei sähköpostia rivin tunnukseen)
    let h = 0x811c9dc5; s = String(s);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36);
  }
  const paalista = () => ((window.KS_CONFIG && KS_CONFIG.paakayttajat) || []).map((x) => String(x).toLowerCase());
  // Pääkäyttäjä saa hallita kaikkia oppeja; jos listaa ei ole asetettu, kaikki saavat
  function onPaakayttaja(kukaId) { const l = paalista(); return !l.length || l.includes(String(kukaId || "").toLowerCase()); }
  const paakayttaja = () => onPaakayttaja(mina().kukaId);
  // Piilotus tai hyväksyntä on voimassa, jos sen teki pääkäyttäjä tai opin oma tekijä
  const voimassa = (h, oppiKukaId) => !!(h && h.data) && (onPaakayttaja(h.data.kukaId) || (oppiKukaId && h.data.kukaId === oppiKukaId));
  const saaHallita = (r) => paakayttaja() || (r && r.data && r.data.kukaId === mina().kukaId);

  /* ---------- Tallennus ---------- */
  async function lataa() {
    if (st) return st;
    if (!latausP) latausP = (async () => {
      let r = null;
      try { r = await DB.get("asetukset", AVAIN); } catch (e) { /* ohita */ }
      st = r && r.rivit ? r : { id: AVAIN, rivit: {}, lahetetty: {}, cursor: null };
      muuttui();   // sanasto, taidot ym. rakentavat tulkintansa yhteisten oppien kanssa
      return st;
    })();
    return latausP;
  }
  const tallenna = () => DB.put("asetukset", st);
  function muuttui() { versio++; kuuntelijat.forEach((f) => { try { f(versio); } catch (e) { console.warn(e); } }); }

  /* ---------- Opit ---------- */
  // Oma oppi: sama paikallinen tunnus korvaa aiemman (korjattu kirjaus korjaa opin)
  async function lisaa(laji, paikallinenId, data) {
    if (!paalla() || !LAJIT.includes(laji) || !paikallinenId) return null;
    await lataa();
    const me = mina(), id = omaEtuliite() + "_" + paikallinenId, key = laji + ":" + id;
    st.rivit[key] = { laji, id, deleted: false, data: Object.assign({}, data, { kuka: me.kuka, kukaId: me.kukaId, laite: laiteId(), aika: Date.now() }) };
    await tallenna(); muuttui();
    if (window.Sync && Sync.soon) Sync.soon();
    return key;
  }
  async function oma(laji, paikallinenId) {
    await lataa();
    const r = st.rivit[laji + ":" + omaEtuliite() + "_" + paikallinenId];
    return r && !r.deleted ? r : null;
  }
  async function poista(laji, paikallinenId) {
    await lataa();
    const key = laji + ":" + omaEtuliite() + "_" + paikallinenId, r = st.rivit[key];
    if (!r || r.deleted) return;
    r.deleted = true; r.data = { kuka: r.data.kuka, kukaId: r.data.kukaId, laite: r.data.laite, aika: Date.now() };
    await tallenna(); muuttui();
  }
  async function poistaOmat(laji) {
    await lataa();
    const laite = laiteId(); let n = 0;
    Object.values(st.rivit).forEach((r) => {
      if (r.laji === laji && !r.deleted && r.data && r.data.laite === laite) { r.deleted = true; r.data = { kuka: r.data.kuka, kukaId: r.data.kukaId, laite, aika: Date.now() }; n++; }
    });
    if (n) { await tallenna(); muuttui(); }
    return n;
  }

  /* ---------- Piilotukset ja hyväksynnät ---------- */
  function piilotukset() { return st ? Object.values(st.rivit).filter((r) => r.laji === "piilo" && !r.deleted) : []; }
  function piilotettu(r) {
    if (!r || !r.data) return null;
    const key = r.laji + ":" + r.id;
    return piilotukset().find((p) => {
      if (!voimassa(p, r.data.kukaId)) return false;
      const k = p.data.kohde || {};
      if (k.oppi) return k.oppi === key;
      if (k.kukaId) return k.kukaId === r.data.kukaId && (!k.laji || k.laji === r.laji) && (!k.alku || r.data.aika >= k.alku) && (!k.loppu || r.data.aika <= k.loppu);
      return false;
    }) || null;
  }
  const hyvaksytty = (key) => { const h = st && st.rivit["hyvaksy:" + lyhyt(key)]; return !!(h && !h.deleted && voimassa(h, null)); };
  async function piilota(kohde, syy) {
    await lataa();
    const me = mina(), id = "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    st.rivit["piilo:" + id] = { laji: "piilo", id, deleted: false, data: { kohde, syy: syy || "", kuka: me.kuka, kukaId: me.kukaId, aika: Date.now() } };
    await tallenna(); muuttui();
    if (window.Sync && Sync.soon) Sync.soon();
    return id;
  }
  async function palauta(piiloId) {
    await lataa();
    const r = st.rivit["piilo:" + piiloId];
    if (!r || r.deleted) return;
    const me = mina();
    r.deleted = true; r.data = Object.assign({}, r.data, { palautti: me.kuka, palautettu: Date.now() });
    await tallenna(); muuttui();
    if (window.Sync && Sync.soon) Sync.soon();
  }
  async function hyvaksy(key) {
    await lataa();
    const me = mina(), id = lyhyt(key);
    st.rivit["hyvaksy:" + id] = { laji: "hyvaksy", id, deleted: false, data: { oppi: key, kuka: me.kuka, kukaId: me.kukaId, aika: Date.now() } };
    await tallenna(); muuttui();
    if (window.Sync && Sync.soon) Sync.soon();
  }

  /* ---------- Käytössä olevat ---------- */
  function rekisteroiTarkistin(laji, fn) { tarkistimet[laji] = fn; tarkCache.versio = -1; }
  function tarkistettavat() {
    if (tarkCache.versio === versio) return tarkCache.set;
    const set = new Set();
    if (st) Object.keys(tarkistimet).forEach((laji) => {
      const rivit = Object.values(st.rivit).filter((r) => r.laji === laji && !r.deleted && !piilotettu(r));
      try { tarkistimet[laji](rivit).forEach((k) => { if (!hyvaksytty(k)) set.add(k); }); } catch (e) { console.warn("Opit", e); }
    });
    tarkCache = { versio, set };
    return set;
  }
  /* Muiden opit: kaikki paitsi tämän puhelimen omat (ne ovat jo puhelimen omassa mallissa; saman tutkijan
     toisen puhelimen opit ovat mukana). Piilotetut ja tarkistettavat jäävät pois. */
  function muidenOpit(laji) {
    if (!st || !paalla()) return [];
    const laite = laiteId(), tark = tarkistettavat();
    return Object.values(st.rivit).filter((r) => r.laji === laji && !r.deleted && r.data && r.data.laite !== laite && !piilotettu(r) && !tark.has(r.laji + ":" + r.id));
  }
  const kaikki = () => (st ? Object.values(st.rivit) : []);

  /* ---------- Synkronointi (pilvi) ---------- */
  function stable(o) {
    if (Array.isArray(o)) return "[" + o.map(stable).join(",") + "]";
    if (o && typeof o === "object") return "{" + Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => JSON.stringify(k) + ":" + stable(o[k])).join(",") + "}";
    return JSON.stringify(o === undefined ? null : o);
  }
  const tiiviste = (r) => (r.deleted ? "DEL" : lyhyt(stable(r.data)) + "." + stable(r.data).length.toString(36));
  async function synkronoi() {
    if (!window.Cloud || !Cloud.enabled || !Cloud.kirjautunut || !Cloud.palvelu || !navigator.onLine) return null;
    await lataa();
    const P = Cloud.palvelu;
    const remote = await P.muutokset(KOHDE, st.cursor);
    let maxAika = st.cursor, haettu = 0;
    remote.forEach((r) => {
      if (!maxAika || r.updated_at > maxAika) maxAika = r.updated_at;
      const key = r.laji + ":" + r.id, rivi = { laji: r.laji, id: r.id, deleted: !!r.deleted, data: r.deleted ? {} : r.data };
      const h = tiiviste(rivi);
      if (st.lahetetty[key] === h) return;
      const oma = st.rivit[key];
      // Molemmilla muuttunut: uudempi voittaa (opissa ei ole muuta kuin tekijän oma tieto)
      if (oma && st.lahetetty[key] !== tiiviste(oma) && (oma.data && oma.data.aika || 0) > ((rivi.data && rivi.data.aika) || 0)) return;
      if (rivi.deleted && oma) { oma.deleted = true; } else st.rivit[key] = rivi;
      st.lahetetty[key] = h; haettu++;
    });
    const up = Object.entries(st.rivit).filter(([key, r]) => st.lahetetty[key] !== tiiviste(r));
    for (let i = 0; i < up.length; i += 50) {
      const osa = up.slice(i, i + 50);
      await P.tallennaRivit(KOHDE, osa.map(([, r]) => ({ laji: r.laji, id: r.id, data: r.deleted ? {} : r.data, deleted: !!r.deleted })), "Opit");
      osa.forEach(([key, r]) => { st.lahetetty[key] = tiiviste(r); });
      await tallenna();
    }
    st.cursor = maxAika; st.viimeksi = Date.now();
    await tallenna();
    if (haettu) muuttui();
    return { haettu, lahetetty: up.length };
  }

  /* ---------- Siirto tiedostona (ilman pilveä) ---------- */
  async function vie() {
    await lataa();
    return { format: FORMAT, versio: VERSIO, aika: Date.now(), kuka: mina().kuka, rivit: Object.values(st.rivit) };
  }
  async function tuo(o) {
    if (!o || o.format !== FORMAT) throw new Error("Tiedosto ei ole Kirjurin opit-tiedosto");
    if (o.versio > VERSIO) throw new Error("Opit on tehty uudemmalla Kirjurilla. Päivitä sovellus.");
    await lataa();
    let n = 0;
    (o.rivit || []).forEach((r) => {
      if (!r || !r.laji || !r.id || !(LAJIT.includes(r.laji) || r.laji === "piilo" || r.laji === "hyvaksy")) return;
      const key = r.laji + ":" + r.id, oma = st.rivit[key];
      const aika = (x) => (x && x.data && (x.data.palautettu || x.data.aika)) || 0;
      if (oma && aika(oma) >= aika(r) && !(r.deleted && !oma.deleted)) return;
      st.rivit[key] = { laji: r.laji, id: String(r.id), deleted: !!r.deleted, data: r.data || {} };
      n++;
    });
    if (n) { await tallenna(); muuttui(); }
    return n;
  }

  /* ---------- Yhteenveto näkymälle ---------- */
  function yhteenveto() {
    const out = { kuva: 0, sana: 0, tila: 0, taito: 0, sanasto: 0, tekijat: {}, piilotettuja: 0, tarkistettavia: 0 };
    if (!st) return out;
    const tark = tarkistettavat();
    Object.values(st.rivit).forEach((r) => {
      if (!LAJIT.includes(r.laji) || r.deleted || !r.data) return;
      const p = piilotettu(r);
      if (p) { out.piilotettuja++; return; }
      out[r.laji]++;
      const t = (out.tekijat[r.data.kukaId] = out.tekijat[r.data.kukaId] || { kuka: r.data.kuka, kukaId: r.data.kukaId, kuva: 0, sana: 0, tila: 0, taito: 0, sanasto: 0, viimeksi: 0 });
      t[r.laji]++; t.viimeksi = Math.max(t.viimeksi, r.data.aika || 0); if (r.data.kuka) t.kuka = r.data.kuka;
    });
    out.tarkistettavia = tark.size;
    return out;
  }

  window.Opit = {
    lataa, lisaa, oma, poista, poistaOmat, piilota, palauta, hyvaksy, hyvaksytty, piilotettu, piilotukset,
    muidenOpit, kaikki, tarkistettavat, rekisteroiTarkistin, synkronoi, vie, tuo, yhteenveto,
    mina, paakayttaja, saaHallita, paalla, onChange(f) { kuuntelijat.push(f); }, get versio() { return versio; },
    LAJIT, KOHDE, laiteId, _lyhyt: lyhyt
  };
})();
