/* =========================================================================
   kuvasta.js – kuvasta luettavat tiedot (K3.21)

   Teemu 7.12.2026: raporttiluonnoksen tekee tekoäly, joka lukee mittarin näytön, purkin numeron
   tai tulosnäytön kuvasta. Kentällä kirjataan käsin vain se, mikä ei näy kuvassa. Kuvassa näkyvät
   tiedot ovat tarkistuskohtia: onko niistä kuva?

   Pakollinen tieto, joka on tässä luettelossa, on kunnossa, kun
     1. arvo on kirjattu (sanelu, kirjoitus, kameran näyttölukema) TAI
     2. kirjauksen kuvissa on tiedon näyttävä kuva: kuvatunnistus tunnisti kuvasta oikean välineen
        (esim. paine-eromittari) TAI tutkija vahvisti "Näkyy kuvassa".
   Jos kuvia on, mutta Kirjuri ei ole varma, kirjaus kysyy kerran: "Näkyykö kuvassa …?".
   Jos kuvia ei ole, puute on "… (kuva tai luku)".
   Raportointipaketti kertoo, mistä kuvasta arvo luetaan (luetaan_kuvista), ja tekoäly lukee sen
   raporttiluonnokseen ehdotuksena (keltainen, kuvaviite).

   Taito "kysy: <kenttä>" ohittaa tämän: arvo kysytään aina (esim. tutkija haluaa paine-eron luvuksi).

   h.kuvaLuokat = { kuvaId: menetelmä, jonka välineen kuvatunnistus näki kuvassa }
   h.kuvasta    = { kenttä: { lahde: "tutkija" } }   tutkijan vahvistus
   h.kuvastaEi  = [kenttä]                             tutkija hylkäsi tunnistuksen (kuvassa ei näy)
   ========================================================================= */
(function () {
  "use strict";

  /* menetelmä -> kenttä -> { mita: mitä kuvassa näkyy, kuvat: kuvatunnistuksen menetelmät, joiden
     kuva näyttää tiedon, nro: monesko tällainen kuva (vertailu = 2.), varmista: tunnistus ei riitä } */
  const KUVASTA = {
    pintakosteus: {
      arvo: { mita: "pintakosteudenosoittimen lukema havaintokohdasta", kuvat: ["pintakosteus"] },
      vertailu: { mita: "pintakosteudenosoittimen lukema vertailukohdasta (oma kuva)", kuvat: ["pintakosteus"], nro: 2 }
    },
    puukosteus: { arvo: { mita: "piikkimittarin lukema", kuvat: ["puukosteus"] } },
    hetkkost: {
      rh: { mita: "mittarin näyttö (RH)", kuvat: ["hetkkost"] },
      t: { mita: "mittarin näyttö (T)", kuvat: ["hetkkost"] }
    },
    viilto: {
      rh: { mita: "mittarin näyttö (RH)", kuvat: ["hetkkost"] },
      t: { mita: "mittarin näyttö (T)", kuvat: ["hetkkost"] }
    },
    merkkiaine: { paine: { mita: "paine-eromittarin lukema", kuvat: ["paine"] } },
    paine: { paine: { mita: "paine-eromittarin lukema", kuvat: ["paine"] } },
    ilmamaara: { mitattu: { mita: "mittarin lukema päätelaitteelta", kuvat: ["ilmamaara", "paine"] } },
    pid: { lukema: { mita: "PID-mittarin lukema", kuvat: ["pid"] } },
    vetokoe: {
      kuorma: { mita: "vetolaitteen murtokuorma", kuvat: ["vetokoe"] },
      murtotapa: { mita: "murtopinta (kuva irronneesta nastasta)", kuvat: ["vetokoe"], varmista: true }
    },
    radon_purkki: { purkki: { mita: "purkin numero", kuvat: ["radon_purkki"] } },
    tiiviys: {
      q50: { mita: "mittausohjelman tulosnäyttö (q50)", kuvat: ["tiiviys"] },
      n50: { mita: "mittausohjelman tulosnäyttö (n50)", kuvat: ["tiiviys"] }
    },
    sisailma: {
      t: { mita: "mittarin näyttö (T)", kuvat: [] },
      rh: { mita: "mittarin näyttö (RH)", kuvat: [] }
    },
    kalvopaksuus: { mitattu: { mita: "kalvopaksuusmittarin lukema", kuvat: [] } },
    melu: { laeq: { mita: "melumittarin näyttö (LAeq)", kuvat: [] } },
    avaus: { kerrokset: { mita: "rakennekerrokset (avauskuva, mitta mukana)", kuvat: ["avaus"], varmista: true } },
    vss: { putoaminen: { mita: "paineen putoamisaika (ajanottokello tai mittarin näyttö)", kuvat: [], varmista: true } }
  };

  const tyhja = (v) => v == null || String(v).trim() === "";
  const asetus = (h, f) => (KUVASTA[h && h.menetelma] || {})[f && f.k] || null;
  const kysyAina = (h, f) => !!(window.Taidot && Taidot.kysyAina && Taidot.kysyAina(h, f.k));
  const onKuvasta = (h, f) => !!asetus(h, f) && f.t !== "table" && !kysyAina(h, f);

  /* Kuvat, joissa kuvatunnistus näki tiedon välineen (järjestyksessä) */
  function osuvat(h, a) {
    const L = h.kuvaLuokat || {};
    return (h.kuvat || []).filter((id) => a.kuvat.includes(L[id]));
  }

  /* Tila: null = ei kuvasta luettava tai arvo kirjattu; "kuva" = näkyy kuvassa;
     "kysy" = kuvia on, mutta ei varmaa; "puuttuu" = ei kuvaa eikä arvoa */
  function tila(h, f) {
    if (!h || !f || !onKuvasta(h, f) || !tyhja(h.kentat[f.k])) return null;
    const a = asetus(h, f);
    if ((h.kuvasta || {})[f.k]) return "kuva";
    if (!(h.kuvastaEi || []).includes(f.k) && !a.varmista && osuvat(h, a).length >= (a.nro || 1)) return "kuva";
    return (h.kuvat || []).length ? "kysy" : "puuttuu";
  }
  function lahde(h, f) {
    if (tila(h, f) !== "kuva") return null;
    return (h.kuvasta || {})[f.k] ? "tutkija" : "kuvatunnistus";
  }
  function teksti(h, f, t) {
    const a = asetus(h, f);
    if (t === "kysy") return "näkyykö kuvassa " + a.mita + "?";
    return f.l.toLowerCase() + " (kuva tai luku)";
  }
  /* Kirjauksen kuvasta luettavat kentät, jotka on kuitattu kuvalla: [{ f, lahde, kuvat:[kuvaId] }] */
  function kuvasta(h) {
    if (!h || !window.M) return [];
    return M.kentat(h).filter((f) => tila(h, f) === "kuva").map((f) => {
      const a = asetus(h, f), os = osuvat(h, a);
      return { f, lahde: lahde(h, f), kuvat: os.length ? (a.nro ? os.slice(a.nro - 1, a.nro) : os) : (h.kuvat || []).slice() };
    });
  }
  /* Tutkija: "Näkyy kuvassa" / "Ei näy" */
  function vahvista(h, k) {
    h.kuvasta = Object.assign({}, h.kuvasta || {}, { [k]: { lahde: "tutkija" } });
    h.kuvastaEi = (h.kuvastaEi || []).filter((x) => x !== k);
  }
  function hylkaa(h, k) {
    if (h.kuvasta) { delete h.kuvasta[k]; if (!Object.keys(h.kuvasta).length) delete h.kuvasta; }
    h.kuvastaEi = (h.kuvastaEi || []).filter((x) => x !== k).concat(k);
  }
  /* Tarvitaanko kuvatunnistusta tämän kirjauksen kuville? (menetelmällä on tunnistettavia kuvasta-kenttiä) */
  function tarvitsee(h) {
    const m = KUVASTA[h && h.menetelma];
    return !!m && Object.keys(m).some((k) => m[k].kuvat.length && !m[k].varmista);
  }
  function merkitse(h, kuvaId, menetelma) {
    if (!h || !kuvaId || !menetelma) return false;
    h.kuvaLuokat = h.kuvaLuokat || {};
    if (h.kuvaLuokat[kuvaId] === menetelma) return false;
    h.kuvaLuokat[kuvaId] = menetelma;
    return true;
  }
  /* Tunnistamattomat kuvat taustalla (esim. kuvat otettu ennen kuin menetelmä tiedettiin).
     Palauttaa true, jos jokin muuttui. Ei verkkoa: Kuvatunnistus toimii puhelimessa. */
  async function tunnistaKuvat(h) {
    if (!tarvitsee(h) || !window.Kuvatunnistus || !Kuvatunnistus.valmiina()) return false;
    h.kuvaLuokat = h.kuvaLuokat || {};
    let muuttui = false;
    for (const id of (h.kuvat || []).slice(0, 8)) {
      if (id in h.kuvaLuokat) continue;
      try {
        const rec = await DB.get("tiedostot", id);
        if (!rec || !rec.blob) continue;
        const [e] = await Kuvatunnistus.ehdota(rec.blob);
        h.kuvaLuokat[id] = e ? e.id : "";   // "" = tunnistettu, ei mikään väline (ei yritetä uudelleen)
        muuttui = true;
      } catch (err) { /* tunnistus ei ole pakollinen */ }
    }
    return muuttui;
  }

  window.Kuvasta = { KUVASTA, asetus, onKuvasta, tila, lahde, teksti, kuvasta, vahvista, hylkaa, tarvitsee, merkitse, tunnistaKuvat };
})();
