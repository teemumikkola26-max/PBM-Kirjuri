/* =========================================================================
   kuvatunnistus.js – Kirjuri oppii kuvista, miltä kunkin menetelmän kirjaus näyttää (K3.9)

   Esim. rakenneavaus, olosuhdeseurannan loggeri, mittarin näyttö, lämpökuva.

   Toiminta (kokonaan puhelimessa):
     1. Kuvamalli (MobileNetV3-runko, lib/kuvamalli) muuttaa kuvan 720 luvun kuvaajaksi.
        Malli ja TensorFlow.js ladataan sovelluksen omasta osoitteesta vasta, kun niitä tarvitaan.
     2. Kun kirjaus valmistuu varmalla menetelmällä, sen kuvista tallentuu kuvaaja menetelmän
        esimerkiksi. Itse kuvaa ei kopioida eikä lähetetä minnekään.
     3. Uutta kuvaa verrataan esimerkkeihin (lähimmät naapurit, kosinisamankaltaisuus).
        Selvästi samankaltainen ehdotetaan kysymyksenä ("Onko tämä Rakenneavaus?"); kuva ei
        yksin koskaan aseta menetelmää.

   Tietosuoja ja -turva:
     - Ei verkkoyhteyksiä: kirjasto ja malli omasta osoitteesta, CSP sallii vain oman osoitteen.
     - Kuvaajat tallentuvat vain tähän puhelimeen (localStorage), eivät kulje viennissä,
       varmuuskopiossa, pilvessä eivätkä taidoissa. Asetuksen poisto tyhjentää ne.
     - Esimerkkejä enintään 60 menetelmää kohden; vanhin poistuu ensin.
   ========================================================================= */
(function () {
  "use strict";
  const AVAIN = "ks.kuvaopit";
  const KOKO = 224;
  const ULOS = "tower_0/MobilenetV3/expanded_conv_14/squeeze_excite/Mean";
  const MAX_MENETELMALLE = 60, MIN_ESIMERKIT = 3;
  const RAJA = 0.75, ERO = 0.06;        // ehdotus: paras keskiarvo >= RAJA ja ero toiseen >= ERO

  const kaytossa = () => !window.Asetukset || Asetukset.get("kuva.oppi") !== false;

  /* ---------- Tallennus (vain tämä puhelin) ---------- */
  function lue() {
    try { const o = JSON.parse(localStorage.getItem(AVAIN) || "null"); if (o && o.v === 1 && o.esim) return o; } catch (e) { /* ohita */ }
    return { v: 1, esim: {} };
  }
  function kirjoita(o) { try { localStorage.setItem(AVAIN, JSON.stringify(o)); } catch (e) { /* täynnä: oppiminen ei estä kirjausta */ } }
  function tyhjenna() { try { localStorage.removeItem(AVAIN); } catch (e) { /* ohita */ } }
  const maarat = () => { const o = lue(), r = {}; Object.keys(o.esim).forEach((m) => { r[m] = o.esim[m].length; }); return r; };

  // Kuvaaja tallennetaan 8-bittisenä (720 tavua); kosinisamankaltaisuus ei riipu mittakaavasta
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

  /* ---------- Malli (ladataan tarvittaessa, omasta osoitteesta) ---------- */
  let malliP = null;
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

  let jono = Promise.resolve();   // yksi kuva kerrallaan, jottei puhelin jumiudu
  function kuvaaja(blob) {
    const tyo = jono.then(async () => {
      const m = await malli(), tf = window.tf;
      const bmp = await createImageBitmap(blob, { resizeWidth: KOKO, resizeHeight: KOKO, resizeQuality: "medium", imageOrientation: "from-image" });
      const t = tf.tidy(() => m.execute({ "tower_0/images": tf.browser.fromPixels(bmp).toFloat().expandDims(0) }, ULOS).reshape([-1]));
      const v = await t.data(); t.dispose(); if (bmp.close) bmp.close();
      return Float32Array.from(v);
    });
    jono = tyo.catch(() => {});
    return tyo;
  }
  async function kuvaajaTiedostosta(kuvaId) {
    const rec = await DB.get("tiedostot", kuvaId);
    return rec && rec.blob ? kuvaaja(rec.blob) : null;
  }

  /* ---------- Oppiminen ---------- */
  async function opi(menetelma, kuvaId, blob) {
    if (!kaytossa() || !menetelma || !kuvaId) return false;
    const v = blob ? await kuvaaja(blob) : await kuvaajaTiedostosta(kuvaId);
    if (!v) return false;
    const o = lue();
    Object.keys(o.esim).forEach((m) => { o.esim[m] = o.esim[m].filter((x) => x.k !== kuvaId); });   // korjattu menetelmä korvaa vanhan
    const l = (o.esim[menetelma] = o.esim[menetelma] || []);
    l.push({ k: kuvaId, e: pakkaa(v), t: Date.now() });
    if (l.length > MAX_MENETELMALLE) l.splice(0, l.length - MAX_MENETELMALLE);
    kirjoita(o);
    return true;
  }
  /* Kirjauksesta: varma menetelmä (ei pelkkä hiljainen oletus), enintään kaksi ensimmäistä kuvaa */
  function opiKirjauksesta(h, menetelma) {
    if (!kaytossa() || !h || !(h.kuvat || []).length) return;
    const id = menetelma || h.menetelma;
    if (!id) return;
    if (!menetelma && window.Auto && Auto.oletusMenetelma && Auto.oletusMenetelma(h)) return;   // hiljainen oletus ei opeta
    const o = lue();
    h.kuvat.slice(0, 2).forEach((k) => {
      if ((o.esim[id] || []).some((x) => x.k === k)) return;   // jo opittu samalla menetelmällä
      opi(id, k).catch(() => {});
    });
  }

  /* ---------- Ehdotus ---------- */
  async function ehdota(blob) {
    if (!kaytossa()) return [];
    const o = lue();
    const ryhmat = Object.keys(o.esim).filter((m) => o.esim[m].length >= MIN_ESIMERKIT);
    if (!ryhmat.length) return [];
    const v = await kuvaaja(blob);
    const tulos = ryhmat.map((m) => {
      const s = o.esim[m].map((x) => kos(v, pura(x.e))).sort((a, b) => b - a).slice(0, 3);
      return { id: m, p: Math.round(s.reduce((a, b) => a + b, 0) / s.length * 100) / 100 };
    }).sort((a, b) => b.p - a.p);
    const [e1, e2] = tulos;
    if (!e1 || e1.p < RAJA || (e2 && e1.p - e2.p < ERO)) return [];
    if (e1.id === "aisti") return [];   // yleiskuva: aistinvarainen on jo oletus, ei kysyttävää
    return [e1];
  }
  const valmiina = () => Object.values(maarat()).some((n) => n >= MIN_ESIMERKIT);

  window.Kuvatunnistus = { kaytossa, opi, opiKirjauksesta, ehdota, maarat, tyhjenna, valmiina, _kuvaaja: kuvaaja, _malli: malli, RAJA };
})();
