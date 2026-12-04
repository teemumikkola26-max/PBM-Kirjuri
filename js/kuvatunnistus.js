/* =========================================================================
   kuvatunnistus.js – menetelmä kuvasta (K3.9, K3.10)

   Toiminta (kokonaan puhelimessa):
     1. Kuvamalli (MobileNetV3-runko, lib/kuvamalli) muuttaa kuvan tunnusluvuiksi
        (viiden kerroksen keskiarvot, 2448 lukua). Malli ja TensorFlow.js ladataan sovelluksen
        omasta osoitteesta vasta, kun niitä tarvitaan.
     2. Pohjaluokittelija (lib/kuvamalli/pohja.json, K3.10) on opetettu PBM:n kenttäkuvilla
        (avaus, mittarit, loggerit, näytteet …). Se tunnistaa kuvasta, mitä siinä näkyy, ja
        luokka muunnetaan menetelmäksi. Ehdotus vain, kun varmuus >= 0,8 ja kuva muistuttaa
        luokan tyypillistä kuvaa (kosini luokan keskipisteeseen >= 0,58).
     3. Puhelimen oma oppiminen: vahvistetun kirjauksen kuvista tallentuu tunnusluvut
        menetelmän esimerkiksi. Uusi kuva, joka muistuttaa selvästi aiempaa (kosini >= 0,7),
        ehdottaa samaa menetelmää. Tämä on varmempi kuin pohja, joten se voittaa.
     Kuva ei yksin koskaan aseta menetelmää: ehdotus näytetään kysymyksenä.

   Tietosuoja ja -turva:
     - Ei verkkoyhteyksiä: kirjasto, malli ja pohja omasta osoitteesta; CSP sallii vain oman osoitteen.
     - Pohjassa on vain luokittelijan painokertoimet, ei kuvia eikä kuvista laskettuja tunnuslukuja.
     - Omat tunnusluvut tallentuvat tähän puhelimeen (localStorage). K3.12: ne jaetaan myös tiimin
       yhteisiin oppeihin (opit.js: tunnusluvut + menetelmä + tekijä, ei kuvaa), koska Kirjuria käytetään
       vain kohteissa, joiden tiedot saa jakaa tiimin sisällä. Muiden opit ovat käytössä samalla
       tavalla kuin omat, paitsi piilotetut ja ristiriitaiset (tarkistettavat). Ei kulje raportointipaketissa
       eikä taidoissa. Asetus "Yhteiset opit" pois: ei jaeta eikä käytetä muiden oppeja.
   ========================================================================= */
(function () {
  "use strict";
  const AVAIN = "ks.kuvaopit", VERSIO = 2;
  const KOKO = 224;
  const P = "tower_0/MobilenetV3/expanded_conv_";
  const KERROKSET = [5, 10, 12, 13, 14].map((i) => P + i + "/squeeze_excite/Mean");
  const OMA_ALKU = 96 + 384 + 528;          // omassa oppimisessa käytetään kahta viimeistä kerrosta (1440 lukua)
  const MAX_MENETELMALLE = 25;
  const OMA_RAJA = 0.7, OMA_ERO = 0.03, POHJA_RAJA = 0.8;

  const kaytossa = () => !window.Asetukset || Asetukset.get("kuva.oppi") !== false;

  /* ---------- Omat esimerkit (vain tämä puhelin) ---------- */
  function lue() {
    try { const o = JSON.parse(localStorage.getItem(AVAIN) || "null"); if (o && o.v === VERSIO && o.esim) return o; } catch (e) { /* ohita */ }
    return { v: VERSIO, esim: {} };   // K3.9:n (v1) tunnusluvut eri muodossa: aloitetaan alusta
  }
  function kirjoita(o) { try { localStorage.setItem(AVAIN, JSON.stringify(o)); } catch (e) { /* täynnä: oppiminen ei estä kirjausta */ } }
  function tyhjenna() { try { localStorage.removeItem(AVAIN); } catch (e) { /* ohita */ } if (window.Opit) Opit.poistaOmat("kuva").catch(() => {}); }
  const maarat = () => { const o = lue(), r = {}; Object.keys(o.esim).forEach((m) => { r[m] = o.esim[m].length; }); return r; };

  // Tunnusluvut tallennetaan 8-bittisinä; kosinisamankaltaisuus ei riipu mittakaavasta
  function pakkaa(v) {
    let mx = 0; for (let i = 0; i < v.length; i++) mx = Math.max(mx, Math.abs(v[i]));
    const q = new Int8Array(v.length); if (mx > 0) for (let i = 0; i < v.length; i++) q[i] = Math.round(v[i] / mx * 127);
    let s = ""; const b = new Uint8Array(q.buffer); for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s);
  }
  function pura(s) {
    const t = atob(s), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i);
    return new Int8Array(b.buffer);
  }
  function kos(a, b) { let s = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return x && y ? s / Math.sqrt(x * y) : 0; }

  /* ---------- Malli ja pohja (ladataan tarvittaessa, omasta osoitteesta) ---------- */
  let malliP = null, pohjaP = null;
  function lataaSkripti(src) {
    return new Promise((ok, ei) => {
      if (window.tf && window.tf.loadGraphModel) return ok();   // (id="tf"-elementti ei kelpaa)
      const s = document.createElement("script");
      s.src = src; s.async = true; s.onload = () => ok(); s.onerror = () => ei(new Error("Kuvamallin kirjasto ei latautunut"));
      document.head.appendChild(s);
    });
  }
  function malli() {
    if (!malliP) {
      malliP = (async () => {
        await lataaSkripti("lib/tfjs/tf.min.js");
        const tf = window.tf;
        if (!tf || !tf.loadGraphModel) throw new Error("Kuvamallin kirjasto ei latautunut");
        try { await tf.setBackend("webgl"); } catch (e) { await tf.setBackend("cpu"); }
        await tf.ready();
        return tf.loadGraphModel("lib/kuvamalli/centernet.json");   // sama osoite: ei ulkoisia yhteyksiä
      })().catch((e) => { malliP = null; throw e; });
    }
    return malliP;
  }
  function pohja() {
    if (!pohjaP) {
      pohjaP = fetch("lib/kuvamalli/pohja.json").then((r) => { if (!r.ok) throw new Error("pohja puuttuu"); return r.json(); }).then((j) => {
        const t = atob(j.W), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i);
        j.Wf = new Float32Array(b.buffer);
        if (j.Wf.length !== j.luokat.length * j.dim) throw new Error("pohja vioittunut");
        if (j.keskipisteet) {
          const k = atob(j.keskipisteet), q = new Uint8Array(k.length); for (let i = 0; i < k.length; i++) q[i] = k.charCodeAt(i);
          j.K = new Int8Array(q.buffer);
          j.kd = j.K.length / j.luokat.length;
        }
        return j;
      }).catch((e) => { pohjaP = null; throw e; });
    }
    return pohjaP;
  }

  let jono = Promise.resolve();   // yksi kuva kerrallaan, jottei puhelin jumiudu
  function kuvaaja(blob) {
    const tyo = jono.then(async () => {
      const m = await malli(), tf = window.tf;
      const bmp = await createImageBitmap(blob, { resizeWidth: KOKO, resizeHeight: KOKO, resizeQuality: "medium", imageOrientation: "from-image" });
      const r = tf.tidy(() => m.execute({ "tower_0/images": tf.browser.fromPixels(bmp).toFloat().expandDims(0) }, KERROKSET).map((t) => t.reshape([-1])));
      const osat = []; for (const t of r) { osat.push(await t.data()); t.dispose(); }
      if (bmp.close) bmp.close();
      const v = new Float32Array(osat.reduce((a, o) => a + o.length, 0)); let i = 0;
      for (const o of osat) { v.set(o, i); i += o.length; }
      return v;
    });
    jono = tyo.catch(() => {});
    return tyo;
  }
  async function kuvaajaTiedostosta(kuvaId) {
    const rec = await DB.get("tiedostot", kuvaId);
    return rec && rec.blob ? kuvaaja(rec.blob) : null;
  }

  /* ---------- Oppiminen ---------- */
  async function opi(menetelma, kuvaId, blob, lahde) {
    if (!kaytossa() || !menetelma || !kuvaId) return false;
    const v = blob ? await kuvaaja(blob) : await kuvaajaTiedostosta(kuvaId);
    if (!v) return false;
    const o = lue(), e = pakkaa(v.subarray(OMA_ALKU));
    Object.keys(o.esim).forEach((m) => { o.esim[m] = o.esim[m].filter((x) => x.k !== kuvaId); });   // korjattu menetelmä korvaa vanhan
    const l = (o.esim[menetelma] = o.esim[menetelma] || []);
    l.push({ k: kuvaId, e, t: Date.now() });
    if (l.length > MAX_MENETELMALLE) l.splice(0, l.length - MAX_MENETELMALLE);
    kirjoita(o);
    // K3.12: yhteiset opit (sama kuvan tunnus korvaa aiemman, joten korjattu menetelmä korjaa myös yhteisen opin)
    if (window.Opit) {
      const S = window.App && App.S, k = S && S.kohde;
      Opit.lisaa("kuva", kuvaId, { m: menetelma, e, kuvaId, kohdeId: (lahde && lahde.kohdeId) || (k && k.id) || null,
        kohde: (k && (!lahde || lahde.kohdeId === k.id) && k.nimi) || "", kansio: (k && (!lahde || lahde.kohdeId === k.id) && k.kansio) || null, havaintoId: (lahde && lahde.id) || null, nro: (lahde && lahde.nro) || null }).catch(() => {});
    }
    return true;
  }
  /* Kirjauksesta: varma menetelmä (ei pelkkä hiljainen oletus), vain ensimmäinen kuva (K3.10: myöhemmät kuvat voivat olla mittareita) */
  function opiKirjauksesta(h, menetelma) {
    if (!kaytossa() || !h || !(h.kuvat || []).length) return;
    const id = menetelma || h.menetelma;
    if (!id) return;
    if (!menetelma && window.Auto && Auto.oletusMenetelma && Auto.oletusMenetelma(h)) return;   // hiljainen oletus ei opeta
    const o = lue();
    h.kuvat.slice(0, 1).forEach((k) => {
      if ((o.esim[id] || []).some((x) => x.k === k)) return;   // jo opittu samalla menetelmällä
      opi(id, k, null, h).catch(() => {});
    });
  }

  /* ---------- Tunnistus ---------- */
  function pohjanArvio(pj, v) {
    const n = pj.luokat.length, d = pj.dim, z = new Float64Array(n);
    for (let c = 0; c < n; c++) { let s = pj.b[c]; const o = c * d; for (let i = 0; i < d; i++) s += pj.Wf[o + i] * v[i]; z[c] = s; }
    const mx = Math.max(...z); let sum = 0; for (let c = 0; c < n; c++) { z[c] = Math.exp(z[c] - mx); sum += z[c]; }
    let paras = 0; for (let c = 1; c < n; c++) if (z[c] > z[paras]) paras = c;
    const luokka = pj.luokat[paras];
    // Portti: kuvan on muistutettava ennustetun luokan tyypillistä kuvaa. Luokittelija tuntee vain omat
    // luokkansa ja voi olla "varma" myös kuvasta, joka ei ole mikään niistä (yleiskuva, aistinvarainen havainto).
    let lahella = 1;
    if (pj.K) lahella = kos(v.subarray(pj.keskipisteAlku, pj.keskipisteAlku + pj.kd), pj.K.subarray(paras * pj.kd, (paras + 1) * pj.kd));
    return { luokka, id: pj.menetelma[luokka], p: Math.round(z[paras] / sum * 100) / 100, lahella: Math.round(lahella * 100) / 100 };
  }
  /* K3.12: muiden opit (piilotetut ja tarkistettavat pois), enintään MAX_MUILTA uusinta menetelmää kohden */
  const MAX_MUILTA = 60;
  let muiltaCache = { versio: -1, esim: {} };
  function muilta() {
    if (!window.Opit || !Opit.paalla()) return {};
    if (muiltaCache.versio === Opit.versio) return muiltaCache.esim;
    const esim = {};
    Opit.muidenOpit("kuva").sort((a, b) => (b.data.aika || 0) - (a.data.aika || 0)).forEach((r) => {
      const d = r.data; if (!d.m || !d.e) return;
      const l = (esim[d.m] = esim[d.m] || []);
      if (l.length < MAX_MUILTA) { try { l.push(pura(d.e)); } catch (e) { /* vioittunut rivi */ } }
    });
    muiltaCache = { versio: Opit.versio, esim };
    return esim;
  }
  /* Tarkistettava kuvaoppi: sitä selvästi muistuttavat (kosini >= 0,85) muiden tekijöiden opit ovat
     vähintään kahdesti toista menetelmää eikä yksikään samaa. Ei käytetä, ennen kuin joku hyväksyy. */
  function ristiriidat(rivit) {
    const v = rivit.filter((r) => r.data && r.data.m && r.data.e).map((r) => { try { return { key: r.laji + ":" + r.id, m: r.data.m, k: r.data.kukaId, x: pura(r.data.e) }; } catch (e) { return null; } }).filter(Boolean);
    const out = new Set();
    for (let i = 0; i < v.length; i++) {
      let sama = 0, eri = 0;
      for (let j = 0; j < v.length; j++) {
        if (i === j || v[j].k === v[i].k) continue;
        if (kos(v[i].x, v[j].x) < 0.85) continue;
        if (v[j].m === v[i].m) sama++; else eri++;
      }
      if (eri >= 2 && !sama) out.add(v[i].key);
    }
    return out;
  }
  if (window.Opit) Opit.rekisteroiTarkistin("kuva", ristiriidat);
  function omaArvio(v) {
    const o = lue(), oma = v.subarray(OMA_ALKU), mu = muilta();
    const ids = new Set(Object.keys(o.esim).filter((m) => o.esim[m].length).concat(Object.keys(mu)));
    const t = Array.from(ids).map((m) => {
      let p = -1;
      (o.esim[m] || []).forEach((x) => { p = Math.max(p, kos(oma, pura(x.e))); });
      (mu[m] || []).forEach((x) => { p = Math.max(p, kos(oma, x)); });
      return { id: m, p };
    }).sort((a, b) => b.p - a.p);
    const [e1, e2] = t;
    if (!e1 || e1.p < OMA_RAJA || (e2 && e1.p - e2.p < OMA_ERO)) return null;
    return { id: e1.id, p: Math.round(e1.p * 100) / 100 };
  }
  /* Palauttaa [{ id: menetelmä, p, lahde: "oma"|"pohja", luokka }] tai [] (ei varmaa ehdotusta) */
  async function ehdota(blob) {
    if (!kaytossa()) return [];
    const v = await kuvaaja(blob);
    const oma = omaArvio(v);
    if (oma) return oma.id === "aisti" ? [] : [{ id: oma.id, p: oma.p, lahde: "oma" }];
    let pj = null; try { pj = await pohja(); } catch (e) { return []; }
    const a = pohjanArvio(pj, v);
    if (!a.id || a.p < (pj.raja || POHJA_RAJA) || a.lahella < (pj.portti || 0)) return [];
    return [{ id: a.id, p: a.p, lahde: "pohja", luokka: a.luokka }];
  }
  const valmiina = () => kaytossa();   // pohja on aina mukana

  /* K3.12: ennen yhteisiä oppeja opitut kuvat jaetaan kerran */
  async function jaaVanhat() {
    if (!window.Opit || !Opit.paalla() || !kaytossa()) return 0;
    const o = lue(); let n = 0;
    for (const m of Object.keys(o.esim)) for (const x of o.esim[m]) {
      if (await Opit.oma("kuva", x.k)) continue;
      await Opit.lisaa("kuva", x.k, { m, e: x.e, kuvaId: x.k }); n++;
    }
    return n;
  }
  const muidenMaarat = () => { const r = {}; Object.entries(muilta()).forEach(([m, l]) => { r[m] = l.length; }); return r; };
  window.Kuvatunnistus = { kaytossa, opi, opiKirjauksesta, ehdota, maarat, muidenMaarat, jaaVanhat, tyhjenna, valmiina, _kuvaaja: kuvaaja, _malli: malli, _pohja: pohja, _pohjanArvio: pohjanArvio, _omaArvio: omaArvio, _pakkaa: pakkaa, _ristiriidat: ristiriidat, OMA_ALKU, OMA_RAJA, POHJA_RAJA };
})();
