/* =========================================================================
   export.js – ZIP-vienti AI-työkalulle ja varmuuskopion palautus
   Paketin rakenne:
     LUE_MINUT.txt        ohje AI-työkalulle ja lukijalle
     havainnot.md         havainnot luettavassa muodossa
     havainnot.json       samat tiedot jäsenneltynä
     kuvat/H01_1.jpg …
     aanitteet/H01_1.webm …
     pohjapiirrokset/<kerros>.png            merkinnöin
     pohjapiirrokset/<kerros>_alkuperainen.* ilman merkintöjä
     lahtotiedot/isannoitsijantodistus.pdf …  kuntoarvion lähtötietoasiakirjat alkuperäisinä
     yleiskuvat/YK01_OH1.jpg …                yleiskuvat (ei havaintoa, tila nimessä)
     varmuuskopio/seuranta/MIR12_1.jpg       mittalaitteiden sijoittelukuvat (poishakua varten, ei raporttiin)
     varmuuskopio/data.json                  kohteen palautukseen
   ========================================================================= */
(function () {
  "use strict";
  const { toast, nro } = UI;
  const { S, Model } = App;

  const JSZIP = "lib/jszip.min.js";
  const FORMAT = "kuva-sanelu/1";

  function safe(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "kohde";
  }
  function ext(type) {
    if (/png/.test(type)) return "png";
    if (/jpe?g/.test(type)) return "jpg";
    if (/webp/.test(type)) return "webp";
    if (/webm/.test(type)) return "webm";
    if (/mp4|aac|m4a/.test(type)) return "m4a";
    if (/ogg/.test(type)) return "ogg";
    return "bin";
  }
  /* Raportin numerointi: havainnot juoksevasti H01, H02 … kirjausjärjestyksessä. Kentän tutkijakohtaiset
     sarjat (TM-05) jäävät vain varmuuskopioon, eivät raportille. */
  /* Tiedosto laitteelta tai pilvestä (toisen tutkijan kuva). Puuttuvat lasketaan. */
  let puuttuvat = 0;
  async function getFile(id) {
    let f = await DB.get("tiedostot", id);
    if (!f && S.kohde.pilvi && window.Sync) f = await Sync.haeTiedosto(S.kohde.id, id).catch(() => null);
    if (!f) puuttuvat++;
    return f;
  }
  let RN = (h) => nro(h.nro);
  function raporttiNumerot() {
    const map = new Map();
    // K3.14: numerointi jatkuu koko kohteessa (kaikki tutkimukset), jotta raporttien viittaukset eivät mene sekaisin
    S.havainnot.concat(S.muutHavainnot || []).sort((a, b) => (a.created || 0) - (b.created || 0)).forEach((h, i) => map.set(h.id, nro(i + 1)));
    RN = (h) => map.get(h.id) || nro(h.nro);
  }
  function fmtNum(v) { const s = String(v); return /^-?\d+(\.\d+)?$/.test(s) ? s.replace(".", ",") : s; }

  /* Pohjapiirros merkintöineen kuvaksi */
  async function planWithPins(kerros, blob) {
    const bmp = await createImageBitmap(blob);
    const c = document.createElement("canvas");
    c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext("2d");
    g.drawImage(bmp, 0, 0);
    const r = Math.max(14, Math.round(Math.max(c.width, c.height) / 90));
    g.textAlign = "center"; g.textBaseline = "middle";
    // tilat
    S.kohde.tilat.filter((t) => t.kerrosId === kerros.id && t.pos).forEach((t) => {
      const st = Model.tilaStatus(t);
      const col = { tarkastettu: ["#e6f0ea", "#2f6f4e"], kirjauksia: ["#e8eef6", "#33455c"], poikkeama: ["#f7e9dc", "#a15a1e"], ei_paasya: ["#eeece5", "#7a7566"], rajattu: ["#eeece5", "#7a7566"], ei_tutkittu: ["#ffffff", "#8c8676"] }[st];
      const label = (t.tunnus || t.nimi) + " · " + M.TILASTATUS[st].l;
      g.font = "600 " + Math.round(r * 0.95) + "px sans-serif";
      const w = g.measureText(label).width + r;
      const x = t.pos.x * c.width, y = t.pos.y * c.height;
      g.fillStyle = col[0]; g.strokeStyle = col[1]; g.lineWidth = Math.max(2, r / 6);
      if (st === "ei_tutkittu") g.setLineDash([r / 2, r / 3]); else g.setLineDash([]);
      g.beginPath(); g.rect(x - w / 2, y - r * 0.8, w, r * 1.6); g.fill(); g.stroke();
      g.setLineDash([]);
      g.fillStyle = "#1c2430"; g.fillText(label, x, y);
    });
    // havainnot
    S.havainnot.filter((h) => h.sijainti && h.sijainti.piste && h.sijainti.kerrosId === kerros.id).forEach((h) => {
      const x = h.sijainti.piste.x * c.width, y = h.sijainti.piste.y * c.height;
      g.fillStyle = Model.tulos(h) === "poikkeama" ? "#a15a1e" : Model.tulos(h) === "ok" ? "#2f6f4e" : "#33455c";
      g.strokeStyle = "#fff"; g.lineWidth = Math.max(2, r / 5);
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = "#fff"; g.font = "700 " + Math.round(r * 0.95) + "px sans-serif";
      g.fillText(RN(h), x, y + 1);
    });
    // olosuhdeseurannan mittalaitteet (neliö + tunnus)
    (S.kohde.seuranta || []).filter((x) => x.nro && x.sijainti.piste && x.sijainti.kerrosId === kerros.id).forEach((x) => {
      const vt = Seuranta.onPaine(x) && x.verrattuna && x.verrattuna !== "ulko" ? Model.tila(x.verrattuna) : null;
      const lbl = Seuranta.tunnus(x) + (Seuranta.onPaine(x) && x.verrattuna ? " → " + (x.verrattuna === "ulko" ? "ulko" : (vt && vt.tunnus) || "") : "");
      g.font = "700 " + Math.round(r * 0.95) + "px sans-serif";
      const w = g.measureText(lbl).width + r * 0.9;
      const px = x.sijainti.piste.x * c.width, py = x.sijainti.piste.y * c.height;
      g.fillStyle = "#1f5f8b"; g.strokeStyle = "#fff"; g.lineWidth = Math.max(2, r / 5); g.setLineDash([]);
      g.beginPath(); g.rect(px - w / 2, py - r * 0.85, w, r * 1.7); g.fill(); g.stroke();
      g.fillStyle = "#fff"; g.fillText(lbl, px, py + 1);
    });
    // K3.16: lämpökuvauksen LK-merkinnät: nuoli kuvaussuuntaan ja tunnus
    // Samasta kohdasta otetut: yksi tunnus (LK1...LK5), jokaisella nuolella kärjessä kuvan numero
    if (window.Lampokuvat) Lampokuvat.ryhmat(kerros.id).forEach((ry) => {
      const px = ry.piste.x * c.width, py = ry.piste.y * c.height, col = "#9f1239", monta = ry.lkt.length > 1;
      ry.lkt.filter((x) => x.suunta != null).forEach((x) => {
        g.setLineDash([]); g.strokeStyle = col; g.fillStyle = col;
        const [x1, y1, x2, y2] = Lampokuvat.nuoliPisteet(Object.assign({}, x, { piste: ry.piste }), c.width, c.height, r * 3.2, r * 1.1), a = Math.atan2(y2 - y1, x2 - x1), hk = r * 0.9;
        g.lineWidth = Math.max(3, r / 4); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
        g.beginPath(); g.moveTo(x2 + Math.cos(a) * hk * 0.6, y2 + Math.sin(a) * hk * 0.6); g.lineTo(x2 - Math.cos(a - 0.5) * hk, y2 - Math.sin(a - 0.5) * hk); g.lineTo(x2 - Math.cos(a + 0.5) * hk, y2 - Math.sin(a + 0.5) * hk); g.closePath(); g.fill();
        if (monta) {
          const nx = x2 + Math.cos(a) * r * 1.4, ny = y2 + Math.sin(a) * r * 1.4, t = String(x.nro);
          g.font = "700 " + Math.round(r * 0.8) + "px sans-serif";
          const tw = g.measureText(t).width + r * 0.6;
          g.fillStyle = col; g.strokeStyle = "#fff"; g.lineWidth = Math.max(2, r / 6);
          g.beginPath(); g.rect(nx - tw / 2, ny - r * 0.6, tw, r * 1.2); g.fill(); g.stroke();
          g.fillStyle = "#fff"; g.fillText(t, nx, ny + 1);
        }
      });
      g.setLineDash([]); g.fillStyle = col;
      const lbl = monta ? Lampokuvat.tunnusRyhma(ry.lkt) : Lampokuvat.tunnus(ry.lkt[0]);
      g.font = "700 " + Math.round(r * 0.95) + "px sans-serif";
      const w = g.measureText(lbl).width + r * 0.9;
      g.strokeStyle = "#fff"; g.lineWidth = Math.max(2, r / 5);
      g.beginPath(); g.rect(px - w / 2, py - r * 0.85, w, r * 1.7); g.fill(); g.stroke();
      g.fillStyle = "#fff"; g.fillText(lbl, px, py + 1);
    });
    return await new Promise((res) => c.toBlob(res, "image/png"));
  }

  function seurantaJson() {
    const all = Seuranta.sorted().filter((x) => x.nro || x.sijainti.tilaId || x.kuvat.length);
    if (!all.length) return null;
    return {
      selite: "Olosuhdeseurannan mittalaitteiden sijainnit. Mittausdata saadaan mittalaitteiden pilvipalvelusta.",
      mittalaitteet: all.map((x) => {
        const e = Model.kerros(x.sijainti.kerrosId), t = Model.tila(x.sijainti.tilaId);
        return { tunnus: Seuranta.tunnus(x) || null, kerros: e ? e.nimi : null, tila: t ? Model.tilaNimi(t) : null,
          suure: Seuranta.onPaine(x) ? "paine-ero" : "olosuhteet",
          paine_ero: Seuranta.onPaine(x) ? { mitattava_tila: t ? Model.tilaNimi(t) : null, verrattuna: x.verrattuna ? Seuranta.verrNimi(x) : null,
            selite: Seuranta.suuntaLause(x), raporttiin: Seuranta.suuntaRivi(x) } : null,
          pohjapiirros: x.sijainti.piste ? { x_pros: Math.round(x.sijainti.piste.x * 1000) / 10, y_pros: Math.round(x.sijainti.piste.y * 1000) / 10 } : null };
      })
    };
  }

  function mittausRivit(h) {
    const m = M.menetelma(h.menetelma);
    return m.kentat.filter((f) => f.t !== "table" && M.nakyy(h, f) && h.kentat[f.k] != null && String(h.kentat[f.k]).trim() !== "")
      .map((f) => ({ kentta: f.l, arvo: String(h.kentat[f.k]).trim(), yksikko: f.u || "", mittaus: !!f.mittaus }));
  }

  function num(v) { const n = parseFloat(String(v == null ? "" : v).replace(",", ".")); return isNaN(n) ? null : n; }

  /* Taulukkokentät (esim. RH-mittauspisteen lukemat syvyyksittäin) */
  function taulukot(h, paths) {
    const m = M.menetelma(h.menetelma);
    return m.kentat.filter((f) => f.t === "table").map((f) => {
      const cols = f.sarakkeet || [];
      const g = M.ryhmaSarake(f);
      const rows = M.rivit(h, f);
      const rivit = rows.map((r) => {
        const o = {};
        cols.forEach((c) => { o[c.l + (c.u ? " (" + c.u + ")" : "")] = r[c.k] == null ? "" : (c.t === "date" && r[c.k] ? UI.pvm(r[c.k]) : String(r[c.k])); });
        o.lahde = r._ocr ? "kameraluku" + (r._ocr.edited && Object.keys(r._ocr.edited).length ? ", korjattu käsin" : "") : r._sanelu ? "sanelu" : r._saneltu ? "sanelu, tarkistettu käsin" : "käsin";
        if (r._ocr) o.tarkistettu = Meter.rowState(r) === "ok";
        if (paths.lukemat[r.id]) o.kuva = paths.lukemat[r.id];
        return o;
      });
      const groups = {};
      rows.forEach((r) => { const key = g ? String(r[g.k] || "") : ""; (groups[key] = groups[key] || []).push(r); });
      const yhteenveto = Object.keys(groups).map((key) => {
        const y = { lukemia: groups[key].length };
        if (g) y[g.l + (g.u ? " (" + g.u + ")" : "")] = key;
        const pv = cols.filter((c) => c.t === "date");
        pv.forEach((c) => {
          const d = Array.from(new Set(groups[key].map((r) => r[c.k]).filter(Boolean))).sort();
          if (d.length) y[c.l] = d.map((x) => UI.pvm(x)).join(", ");
        });
        cols.filter((c) => c.mittaus).forEach((c) => {
          const v = groups[key].map((r) => num(r[c.k])).filter((x) => x != null);
          if (v.length) {
            const dec = Math.min(2, Math.max(1, ...groups[key].map((r) => ((String(r[c.k] || "").split(/[.,]/)[1]) || "").length)));
            const p10 = Math.pow(10, dec);
            y[c.l + " keskiarvo" + (c.u ? " (" + c.u + ")" : "")] = Math.round((v.reduce((a, b) => a + b, 0) / v.length) * p10) / p10;
            y[c.l + " vaihteluväli" + (c.u ? " (" + c.u + ")" : "")] = [Math.min.apply(null, v), Math.max.apply(null, v)];
          }
        });
        return y;
      });
      return { kentta: f.l, sarakkeet: cols.map((c) => c.l + (c.u ? " (" + c.u + ")" : "")), rivit, yhteenveto_laskettu: yhteenveto };
    });
  }

  /* K3.14: saman kohteen muut tutkimukset lyhyesti (taustaksi; ei tämän tutkimuksen havaintoja) */
  function muutTutkimukset(k) {
    const ens = k.tutkimukset[0].id;
    return k.tutkimukset.filter((t) => t.id !== k.tutkimusId).map((t) => ({
      tutkimus: Tutkimukset.nimi(t, k),
      raportti: (window.Raportit && Raportit.hae(t.raportti) || {}).nimi || null,
      paiva: t.pvm || null,
      kirjaukset: (S.muutHavainnot || []).filter((h) => (h.tutkimusId || ens) === t.id).map((h) => {
        const tl = Model.tila(h.sijainti && h.sijainti.tilaId);
        return { tunnus: RN(h), menetelma: M.menetelma(h.menetelma).nimi, mittauspisteen_tunnus: (h.kentat && h.kentat.tunnus) || null, tila: tl ? Model.tilaNimi(tl) : null, tulos: Model.tulos(h) ? M.TULOKSET[Model.tulos(h)] : null };
      })
    }));
  }
  /* Kertamittauksen ajankohta paikallisessa ajassa (esim. ilmanvaihdon käyntitila): "4.12.2026 klo 14.30" */
  function kloTeksti(t) {
    const d = new Date(t), z = (n) => String(n).padStart(2, "0");
    return d.getDate() + "." + (d.getMonth() + 1) + "." + d.getFullYear() + " klo " + d.getHours() + "." + z(d.getMinutes());
  }
  function buildJson(paths, puutteet, keskenerainen) {
    const k = S.kohde;
    return {
      muoto: FORMAT,
      viety: new Date().toISOString(),
      keskenerainen: !!keskenerainen,
      kohde: { nimi: k.nimi, osoite: k.osoite, projektinumero: k.projektinro, tutkija: k.tutkija, tutkimuspaiva: k.pvm,
        kirjaajat: Array.from(new Set(S.havainnot.map((h) => h.tekijaNimi).filter(Boolean))),   // K5.1: useampi puhelin
        paketin_tekija: window.Asetukset ? String(Asetukset.get("tutkija.nimi") || "") || null : null },
      raportti: window.Raportit && Raportit.hae(k.raportti) ? Raportit.hae(k.raportti).nimi : null,
      ...(window.Tutkimukset && Tutkimukset.monta(k) ? { tutkimus: Tutkimukset.nimi(Tutkimukset.aktiivinen(k), k), muut_tutkimukset: muutTutkimukset(k) } : {}),
      tutkimussuunnitelma: k.suunnitelma.map((p) => ({
        menetelma: M.menetelma(p.menetelma).nimi, tarkennus: p.kuvaus, maara: p.maara || 1,
        tehty: Model.kohtaTehty(p), ...(p.naytteet ? { naytteita: p.naytteet, naytteita_otettu: Model.kohtaNaytteet(p) } : {}), jatetaan_pois: p.pois ? p.pois.syy : null,
        ...(p.vaihe > 1 ? { vaihe: p.vaihe, ehto: p.odottaa ? p.odottaa.ehto : null, aloitettu: !Model.kohtaOdottaa(p) } : {}),
        havainnot: S.havainnot.filter((h) => h.suunnitelmaId === p.id).map((h) => RN(h))
      })),
      tilat: k.tilat.map((t) => {
        const e = Model.kerros(t.kerrosId);
        return { tunnus: t.tunnus, nimi: t.nimi, kerros: e ? e.nimi : "", tila: M.TILASTATUS[Model.tilaStatus(t)].l, syy: t.merkinta && t.merkinta.syy ? t.merkinta.syy : null,
          nimen_lahde: t.tunnistus ? t.tunnistus.lahde : "tutkija",
          nimi_vahvistettu: t.tunnistus ? !!t.tunnistus.vahvistettu : true };
      }),
      havainnot: S.havainnot.map((h) => {
        const e = Model.kerros(h.sijainti.kerrosId), t = Model.tila(h.sijainti.tilaId), p = Model.kohta(h.suunnitelmaId);
        const rivit = mittausRivit(h);
        return {
          tunnus: RN(h),
          kuntoarvion_osa: h.kaOsa && window.Kuntoarvio && Kuntoarvio.osa(h.kaOsa) ? Kuntoarvio.osa(h.kaOsa).nimi : null,
          kuntotarkastuksen_osio: h.akkOsa && window.AKK && AKK.osio(h.akkOsa) ? AKK.osio(h.akkOsa).luku + " " + AKK.osio(h.akkOsa).nimi : null,
          sijainti: { kerros: e ? e.nimi : null, tila: t ? Model.tilaNimi(t) : null, rakenneosa: h.sijainti.rakenneosa || null,
            pohjapiirros: h.sijainti.piste ? { x_pros: Math.round(h.sijainti.piste.x * 1000) / 10, y_pros: Math.round(h.sijainti.piste.y * 1000) / 10 } : null },
          menetelma: M.menetelma(h.menetelma).nimi,
          osa_havaintoa: (() => { const e2 = h.emo && Model.havainto(h.emo); return e2 ? RN(e2) + " " + M.menetelma(e2.menetelma).nimi + (e2.kentat && e2.kentat.tunnus ? " " + e2.kentat.tunnus : "") : null; })(),
          alimenetelmat: S.havainnot.filter((x) => x.emo === h.id).map((x) => RN(x)),
          tulos: Model.tulos(h) ? M.TULOKSET[Model.tulos(h)] : null,
          suunnitelman_kohta: h.suunnitelmaId === "ei" ? "Ei suunnitelmassa" : (p ? Model.kohtaNimi(p) : null),
          havainto_sanelu: h.sanelu || "",
          tiedot: rivit.filter((r) => !r.mittaus).map((r) => ({ kentta: r.kentta, arvo: r.arvo, yksikko: r.yksikko })),
          mittaustulokset: rivit.filter((r) => r.mittaus).map((r) => ({ kentta: r.kentta, arvo: r.arvo, yksikko: r.yksikko })),
          mittaustaulukot: taulukot(h, paths),
          tiiveyslaskelma: window.Tiiviys && h.tiiviys ? Tiiviys.vienti(h) : undefined,
          tunnistettu_sanelusta: Object.keys(h.auto || {}).filter((x) => h.auto[x] === "sanelu" || h.auto[x] === "opittu" || h.auto[x] === "kuva")
            .map((x) => {
              const f = /^[kt]:/.test(x) ? M.kentta(h, x.slice(2)) : null;
              const nm = f ? f.l + (x[0] === "t" ? " (rivit)" : "") : x;
              return nm + (h.auto[x] === "opittu" ? " (opittu malli)" : h.auto[x] === "kuva" ? " (kuvasta)" : "");
            }),
          mittaustulokset_vahvistettu: !!h.vahvistettu,
          tutkijan_alustava_tulkinta: h.tulkinta || "",
          ei_tiedossa: (h.eiTiedossa || []).map((x) => { const f = /^k:/.test(x) ? M.kentta(h, x.slice(2).split(":")[0]) : null; return f ? f.l : x; }),
          kuvat: paths.kuvat[h.id] || [],
          // K3.21: kuvassa näkyvät tiedot, joita ei kirjoitettu kentällä: tekoäly lukee arvon kuvasta
          luetaan_kuvista: window.Kuvasta ? Kuvasta.kuvasta(h).map((x) => ({ kentta: x.f.l, yksikko: x.f.u || null, mita: Kuvasta.asetus(h, x.f).mita,
            kuvat: x.kuvat.map((id) => (paths.kuvaPolku || {})[id]).filter(Boolean),
            peruste: x.lahde === "tutkija" ? "tutkija vahvisti kentällä, että tieto näkyy kuvassa" : "Kirjuri tunnisti kuvasta välineen, jonka näytöltä tieto luetaan" })) : [],
          aanitteet: paths.aanitteet[h.id] || [],
          // K5: kamerassa Lukema-tyypillä kuvatut mittarin näytöt ja niistä näppäillyt arvot (arvo null = lue kuvasta)
          lukemat_kuvista: (h.lukemat || []).map((l) => ({ kuva: (paths.kuvaPolku || {})[l.kuva] || null, arvo: l.arvo != null && l.arvo !== "" ? l.arvo : null, yksikko: l.yks || null,
            kentta: l.kentta ? ((M.kentta(h, l.kentta) || {}).l || l.kentta) : null, ei_luettavissa: !!l.eiLuettavissa })),
          // K5: lomakkeen riveihin (esim. VSS) kuvatut kuvat: rivin nimi → kuvat
          rivien_kuvat: h.riviKuvat ? Object.keys(h.riviKuvat).map((key) => ({ rivi: (M.kentta(h, key) || {}).l || key,
            kuvat: (h.riviKuvat[key] || []).map((id) => (paths.kuvaPolku || {})[id]).filter(Boolean) })).filter((x) => x.kuvat.length) : [],
          kirjaus_tila: h.valmis ? "valmis" : "täydennettävä",
          kuvat_riittavat: !!h.kuvaRiittaa,
          jaettu_kirjauksesta: h.jaettu && h.jaettu.pari ? (Model.havainto(h.jaettu.pari) ? RN(Model.havainto(h.jaettu.pari)) : null) : null,
          kirjattu: new Date(h.created).toISOString(),
          kirjaaja: h.tekijaNimi ? { nimi: h.tekijaNimi, lyhenne: h.tekijaLyhenne || null } : null,   // K5.1
          kirjattu_klo: kloTeksti(h.created)
        };
      }),
      olosuhdeseuranta: seurantaJson(),
      lampokuvaus: window.Lampokuvat ? Lampokuvat.vienti() : null,
      lahtotiedot: KaLahto.siirra(k).length ? KaLahto.siirra(k).map((x) => {
        const pp = x.piirustus || {};
        return { tiedosto: (paths.lahto && paths.lahto[x.id]) || x.nimi, laji: x.laji, kuvaus: x.kuvaus || [pp.laji, pp.sisalto, pp.toimenpide, pp.vuosi, pp.numero, pp.suunnittelija].filter(Boolean).join(", ") || undefined, luettu: x.tapa };
      }) : null,
      huomioitavaa_lahtotiedoista: (k.huomiot || []).length ? k.huomiot.map((h) => ({ teksti: h.teksti, lahde: h.lahde || undefined })) : null,
      yleiskuvat: (paths.yleiskuvat || []).length ? paths.yleiskuvat : null,
      muistiinpanot: window.Muistio ? (() => { const l = Muistio.vienti(); return l && window.Asetukset && !Asetukset.get("vienti.kuultua") ? l.filter((n) => n.lahde !== "tilaaja kertoi") : l; })() : null,
      kuntoarvio: window.Kuntoarvio && Kuntoarvio.aktiivinen() ? Kuntoarvio.vienti(RN, paths.lahto) : null,
      // Lähtötietojen perustiedot ilman kuntoarviota (esim. kuntotutkimus tai asuntokaupan kuntotarkastus)
      rakennuksen_perustiedot: window.Kuntoarvio && !Kuntoarvio.aktiivinen() && k.kuntoarvio && Object.keys(k.kuntoarvio.perustiedot || {}).length ? k.kuntoarvio.perustiedot : null,
      kuntotarkastus: window.AKK ? AKK.vienti(RN) : null,
      // Katselmus: katselmussuunnitelma tai valittu katselmusraportti (Ylikylä 4.12.2026: raportti katselmus, ei suunnitelmaa)
      vaihe: !k.suunnitelma.length && ((window.Katselmus && Katselmus.onKatselmus(k)) || k.raportti === "katselmus") ? "katselmus" : "tutkimus",
      ...(window.Katselmus ? Katselmus.vienti() : {}),
      avoimet_puutteet: puutteet.map((x) => x.otsikko + ": " + x.selite)
    };
  }

  function buildMd(j) {
    const L = [];
    const k = j.kohde;
    L.push("# Kenttähavainnot: " + (k.nimi || "kohde"));
    L.push("");
    L.push("- Osoite: " + (k.osoite || "–"));
    L.push("- Projektinumero: " + (k.projektinumero || "–"));
    L.push("- Tutkija: " + (k.tutkija || "–"));
    L.push("- Tutkimuspäivä: " + (k.tutkimuspaiva ? UI.pvm(k.tutkimuspaiva) : "–"));
    if (j.raportti) L.push("- Raportti: " + j.raportti);
    L.push("- Viety: " + UI.pvm(j.viety) + (j.keskenerainen ? " (KESKENERÄINEN: katso avoimet puutteet)" : ""));
    if (j.vaihe === "katselmus") L.push("- Vaihe: katselmus (tutkimussuunnitelmaa ei vielä ole; laaditaan katselmusmuistio, ks. LUE_MINUT kohta 13)");
    if (j.tutkimus) L.push("- Tutkimus: " + j.tutkimus + " (kohteessa useampi tutkimus, ks. LUE_MINUT kohta 21)");
    L.push("");
    if ((j.muut_tutkimukset || []).length) {
      L.push("## Saman kohteen muut tutkimukset (tausta, ei tämän raportin havaintoja)");
      L.push("");
      j.muut_tutkimukset.forEach((t) => {
        L.push("### " + t.tutkimus + (t.raportti ? " (" + t.raportti + ")" : ""));
        t.kirjaukset.forEach((x) => L.push("- " + x.tunnus + " " + x.menetelma + (x.mittauspisteen_tunnus ? " " + x.mittauspisteen_tunnus : "") + (x.tila ? ", " + x.tila : "") + (x.tulos ? ": " + x.tulos : "")));
        if (!t.kirjaukset.length) L.push("- Ei kirjauksia");
        L.push("");
      });
    }
    if (window.Katselmus) Katselmus.vientiMd(j).forEach((r) => L.push(r));
    if (window.AKK && j.kuntotarkastus) AKK.vientiMd(j.kuntotarkastus).forEach((r) => L.push(r));
    if (j.tutkimussuunnitelma.length) {
      L.push("## Tutkimussuunnitelman toteutuminen");
      L.push("");
      j.tutkimussuunnitelma.forEach((p) => {
        L.push("- " + p.menetelma + (p.tarkennus ? ": " + p.tarkennus : "") + ". " +
          (p.jatetaan_pois ? "Jätetty pois, syy: " + p.jatetaan_pois : p.vaihe > 1 && !p.aloitettu ? "Vaihe " + p.vaihe + ", ei aloitettu (" + (p.ehto || "tarvittaessa") + ")" : (p.vaihe > 1 ? "Vaihe " + p.vaihe + ". " : "") + "Tehty " + p.tehty + " / " + p.maara + (p.naytteita ? ", näytteet " + p.naytteita_otettu + " / " + p.naytteita : "") + (p.havainnot.length ? " (" + p.havainnot.join(", ") + ")" : "")));
      });
      L.push("");
    }
    if (j.tilat.length) {
      L.push("## Tilat ja tutkimuksen kattavuus");
      L.push("");
      j.tilat.forEach((t) => L.push("- " + [t.kerros, [t.tunnus, t.nimi].filter(Boolean).join(" ")].filter(Boolean).join(" / ") + ": " + t.tila + (t.syy && t.syy !== t.tila ? " (syy: " + t.syy + ")" : "") + (t.nimi_vahvistettu ? "" : " (nimi luettu pohjakuvasta, vahvistamatta)")));
      L.push("");
    }
    L.push("## Havainnot");
    L.push("");
    j.havainnot.forEach((h) => {
      const s = h.sijainti;
      L.push("### " + h.tunnus + " · " + ([s.kerros, s.tila, s.rakenneosa].filter(Boolean).join(" · ") || "sijainti puuttuu"));
      L.push("");
      L.push("- Menetelmä: " + h.menetelma);
      if (h.kuntotarkastuksen_osio) L.push("- Kuntotarkastuksen osio: " + h.kuntotarkastuksen_osio);
      if (h.osa_havaintoa) L.push("- Osa havaintoa: " + h.osa_havaintoa + " (alimenetelmä)");
      if (h.alimenetelmat && h.alimenetelmat.length) L.push("- Alimenetelmät: " + h.alimenetelmat.join(", "));
      if (h.tulos) L.push("- Tulos: " + h.tulos);   // K4: vain tutkijan valitsema tulos
      if (h.suunnitelman_kohta) L.push("- Suunnitelman kohta: " + h.suunnitelman_kohta);
      if (h.tunnistettu_sanelusta && h.tunnistettu_sanelusta.length) L.push("- Sovellus tunnisti sanelusta (tutkija ei muuttanut): " + h.tunnistettu_sanelusta.join(", "));
      if (s.pohjapiirros) L.push("- Pohjapiirroksessa: " + s.kerros + ", merkki " + h.tunnus);
      if (h.kuvat.length) L.push("- Kuvat: " + h.kuvat.join(", "));
      if (h.kirjattu_klo) L.push("- Kirjattu: " + h.kirjattu_klo + (h.kirjaaja ? " · kirjaaja " + h.kirjaaja.nimi : ""));
      (h.luetaan_kuvista || []).forEach((x) => L.push("- " + x.kentta + ": luetaan kuvasta" + (x.kuvat.length ? " " + x.kuvat.join(", ") : "") + " (" + x.mita + "; " + x.peruste + ")"));
      (h.lukemat_kuvista || []).forEach((x) => L.push("- Lukema" + (x.kentta ? " (" + x.kentta + ")" : "") + ": " + (x.arvo != null ? fmtNum(x.arvo) + (x.yksikko ? " " + x.yksikko : "") + " (tutkija näppäili kentällä)" : x.ei_luettavissa ? "ei luettavissa kuvasta" : "lue kuvasta" + (x.yksikko ? ", yksikkö " + x.yksikko : "")) + (x.kuva ? " · " + x.kuva : "")));
      (h.rivien_kuvat || []).forEach((x) => L.push("- Kuvat riville " + x.rivi + ": " + x.kuvat.join(", ")));
      if (h.kuvat_riittavat && !h.havainto_sanelu) L.push("- Tutkija kuittasi: kuvat riittävät, kirjauksessa ei ole sanelua");
      if (h.aanitteet.length) L.push("- Äänitteet: " + h.aanitteet.join(", "));
      h.tiedot.forEach((r) => L.push("- " + r.kentta + ": " + fmtNum(r.arvo) + (r.yksikko ? " " + r.yksikko : "")));
      L.push("");
      L.push("**Havainto (tutkijan sanelu):** " + (h.havainto_sanelu || "–"));
      L.push("");
      const taul = (h.mittaustaulukot || []).filter((t) => t.rivit.length);
      if (h.mittaustulokset.length || taul.length) {
        L.push("**Mittaustulokset (" + (h.mittaustulokset_vahvistettu ? "vahvistettu" : "EI VAHVISTETTU, älä käytä raportissa ilman tarkistusta") + "):**");
        L.push("");
        h.mittaustulokset.forEach((r) => L.push("- " + r.kentta + ": " + fmtNum(r.arvo) + (r.yksikko ? " " + r.yksikko : "")));
        if (h.mittaustulokset.length) L.push("");
        taul.forEach((t) => {
          L.push(t.kentta + ":");
          L.push("");
          L.push("| " + t.sarakkeet.join(" | ") + " | Lähde | Kuva |");
          L.push("|" + t.sarakkeet.map(() => "---").join("|") + "|---|---|");
          t.rivit.forEach((r) => L.push("| " + t.sarakkeet.map((c) => fmtNum(r[c] || "")).join(" | ") + " | " + r.lahde + (r.tarkistettu === false ? ", TARKISTAMATTA" : "") + " | " + (r.kuva || "") + " |"));
          L.push("");
          L.push("Laskettu yhteenveto (sovelluksen laskema, ei mittaustulos):");
          L.push("");
          t.yhteenveto_laskettu.forEach((y) => L.push("- " + Object.keys(y).map((kk) => kk + ": " + (Array.isArray(y[kk]) ? y[kk].map(fmtNum).join("–") : fmtNum(y[kk]))).join(", ")));
          L.push("");
        });
      }
      L.push("**Tutkijan alustava tulkinta:** " + (h.tutkijan_alustava_tulkinta || "–"));
      if (h.ei_tiedossa && h.ei_tiedossa.length) L.push("**Tutkija kuittasi kentällä, ettei tiedossa:** " + h.ei_tiedossa.join(", "));
      L.push("");
    });
    if (j.kuntoarvio) {
      const ka = j.kuntoarvio, pt = ka.perustiedot || {};
      // Ei arvioituja osia (esim. katselmus, jossa paketista tuli vain perustietoja): vain perustiedot
      const arvioitu = ka.osat.some((o) => o.kuntoluokka != null || o.huomiot || o.havainnot.length || (o.rakenteet || []).length);
      L.push(arvioitu ? "## Kuntoarvio" : "## Rakennuksen perustiedot");
      L.push("");
      if (arvioitu) { L.push("Kuntoluokat: " + ka.kuntoluokat.join("; ") + "."); L.push(""); }
      const PT = { rakennustyyppi: "Rakennustyyppi", rakennusvuosi: "Rakennusvuosi", pintaala: "Pinta-ala (m²)", huoneistoja: "Huoneistoja", huoneistotyypit: "Huoneistotyypit", kerrosala: "Kerrosala (m²)", tilavuus: "Tilavuus (m³)", tontti: "Tontin pinta-ala (m²)", perustukset: "Perustukset", runko: "Runko", julkisivu: "Julkisivu", vesikatto: "Vesikatto ja katemateriaali", lammitys: "Lämmitys", korjaukset: "Tehdyt kunnossapito- ja muutostyöt" };
      Object.keys(PT).forEach((x) => { if (pt[x]) L.push("- " + PT[x] + ": " + String(pt[x]).replace(/\n+/g, "; ")); });
      if (ka.rajaukset) L.push("- Rajaukset: " + ka.rajaukset.replace(/\n+/g, "; "));
      L.push("");

      let ryh = "";
      if (arvioitu) ka.osat.forEach((o) => {
        if (o.ryhma !== ryh) { ryh = o.ryhma; L.push("### " + ryh); L.push(""); }
        if (o.kuntoluokka == null && !o.huomiot && !o.havainnot.length && !(o.rakenteet || []).length) { L.push("- " + o.osa + (o.koodi ? " (" + o.koodi + ")" : "") + ": ei arvioitu"); return; }
        L.push("- **" + o.osa + (o.koodi ? " (" + o.koodi + ")" : "") + "**: kuntoluokka " + (o.kuntoluokka == null ? "–" : o.kuntoluokka) +
          (o.pts_ehdokas ? "; PTS-ehdokas" : "") + (o.valittomasti_korjattava ? "; VÄLITTÖMÄSTI KORJATTAVA" : "") +
          (o.lisatutkimus ? "; lisätutkimus" : "") + (o.asiantuntija_arvio_suositeltava ? "; asiantuntija-arvio suositeltava" : "") +
          (o.havainnot.length ? "; havainnot " + o.havainnot.join(", ") : ""));
        (o.rakenteet || []).forEach((r) => L.push("  - Rakenne: " + r.rakenne + (r.missa ? " (" + r.missa + ")" : "") + (r.vuosi ? "; vuosi " + r.vuosi : "") +
          (r.kayttoika_laskettu ? "; " + r.kayttoika_laskettu + " (laskettu, lähde " + (r.kayttoian_lahde || "–") + ")" : "") +
          (r.tarkastusvali ? "; tarkastusväli " + r.tarkastusvali : "") + (r.kunnossapitojakso ? "; kunnossapitojakso " + r.kunnossapitojakso : "")));
        if (o.huomiot) L.push("  - Arvioijan huomiot: " + o.huomiot);
      });
      L.push("");
    }
    if (j.lahtotiedot || j.huomioitavaa_lahtotiedoista) {
      L.push("## Lähtötiedot");
      L.push("");
      L.push("Tilaajan toimittamat asiakirjat (kansio lahtotiedot/). Sovellukseen poimitut tiedot on tutkija hyväksynyt; lue asiakirjat kokonaan ja merkitse lähde.");
      L.push("");
      (j.lahtotiedot || []).forEach((x) => L.push("- " + x.tiedosto + " (" + [x.laji, x.kuvaus].filter(Boolean).join("; ") + ")"));
      if (j.huomioitavaa_lahtotiedoista) {
        L.push("");
        L.push("Huomioitavaa lähtötiedoista:");
        j.huomioitavaa_lahtotiedoista.forEach((h) => L.push("- " + h.teksti + (h.lahde ? " (" + h.lahde + ")" : "")));
      }
      L.push("");
    }
    if (j.muistiinpanot) {
      L.push("## Muistiinpanot");
      L.push("");
      L.push("Tutkijan kenttämuistiinpanot ilman kuvaa (kirjoitettu tai saneltu), vanhin ensin.");
      L.push("");
      j.muistiinpanot.forEach((n) => L.push("- " + n.aika + (n.tila ? " · " + n.tila : "") + (n.lahde === "tilaaja kertoi" ? " · TILAAJA KERTOI" : "") + ": " + n.teksti.replace(/\n+/g, " ")));
      L.push("");
    }
    if (j.yleiskuvat) {
      L.push("## Yleiskuvat");
      L.push("");
      L.push("Kuvat ilman havaintoa (kansio yleiskuvat/). Tila on tutkijan kuvaushetkellä valitsema.");
      L.push("");
      L.push("| Kuva | Kerros | Tila | Kuvateksti |");
      L.push("|---|---|---|---|");
      j.yleiskuvat.forEach((y) => L.push("| " + y.tunnus + " | " + (y.kerros || "–") + " | " + (y.tila || "–") + " | " + (y.kuvateksti || "") + " |"));
      L.push("");
    }
    if (j.olosuhdeseuranta) {
      L.push("## Olosuhdeseuranta: mittalaitteiden sijainnit");
      L.push("");
      L.push("Mittausdata saadaan mittalaitteiden pilvipalvelusta. Sijainnit on merkitty pohjapiirroksiin laitteen tunnuksella.");
      L.push("");
      L.push("| Tunnus | Kerros | Tila | Mittaa |");
      L.push("|---|---|---|---|");
      j.olosuhdeseuranta.mittalaitteet.forEach((x) => L.push("| " + (x.tunnus || "–") + " | " + (x.kerros || "–") + " | " + (x.tila || "–") + " | " +
        (x.paine_ero ? "paine-ero: tilan " + (x.paine_ero.mitattava_tila || "–") + " paine verrattuna " + (x.paine_ero.verrattuna === "ulkoilma" ? "ulkoilmaan" : x.paine_ero.verrattuna ? "tilaan " + x.paine_ero.verrattuna : "– (ei kirjattu)") : "olosuhteet") + " |"));
      if (j.olosuhdeseuranta.mittalaitteet.some((x) => x.paine_ero)) { L.push(""); L.push("Paine-ero: miinusmerkkinen lukema tarkoittaa, että mitattava tila on alipaineinen verrattavaan tilaan tai ulkoilmaan nähden."); }
      L.push("");
    }
    if (j.lampokuvaus) {
      const o = j.lampokuvaus.olosuhteet, f = (v, u) => (v == null ? "–" : String(v).replace(".", ",") + " " + u);
      L.push("## Lämpökuvaus: LK-merkinnät");
      L.push("");
      L.push(j.lampokuvaus.selite);
      L.push("");
      const olorivi = (x) => "sisälämpötila " + f(x.sisalampotila_C, "°C") + ", ulkolämpötila " + f(x.ulkolampotila_C, "°C") + ", painesuhde " + f(x.painesuhde_Pa, "Pa") +
        ", sisäilman RH " + f(x.suhteellinen_kosteus_pros, "%");
      if (j.lampokuvaus.olosuhteet_vaiheittain) {   // K3.19: kuvaus useassa vaiheessa
        L.push("Kuvausolosuhteet vaiheittain:");
        L.push("");
        j.lampokuvaus.olosuhteet_vaiheittain.forEach((x) => L.push("- " + (x.vaihe || "–") + ": " + olorivi(x) + "."));
      } else L.push("Kuvausolosuhteet: " + olorivi(o) + ", vaihe: " + (o.vaihe || "–") + ".");
      L.push("");
      const vs = !!j.lampokuvaus.olosuhteet_vaiheittain;
      L.push("| Tunnus | Kerros | Tila | Kuvauskohta | Kuvaussuunta | Kameran kuva |" + (vs ? " Vaihe |" : "") + " Huomio |");
      L.push("|---|---|---|---|---|---|" + (vs ? "---|" : "") + "---|");
      j.lampokuvaus.kuvat.forEach((x) => L.push("| " + x.tunnus + " | " + (x.kerros || "–") + " | " + (x.tila || "–") + " | " + (x.samasta_kohdasta || "oma") + " | " +
        (x.kuvaussuunta || (x.suunta_astetta_pohjakuvassa != null ? "nuoli pohjakuvassa" : "– (ei merkitty)")) + " | " + (x.kameran_kuva || "–") + " |" + (vs ? " " + (x.vaihe || "–") + " |" : "") + " " + (x.huomio || "") + " |"));
      L.push("");
    }
    if (j.avoimet_puutteet.length) {
      L.push("## Avoimet puutteet viennin hetkellä");
      L.push("");
      j.avoimet_puutteet.forEach((x) => L.push("- " + x));
      L.push("");
    }
    return L.join("\n");
  }

  const LUE_MINUT =
    "KENTTÄHAVAINNOT – OHJE AINEISTON KÄYTTÖÖN\n" +
    "==========================================\n\n" +
    "Aineisto on koottu kentällä Kirjuri-sovelluksella (aiemmin Kuva + sanelu). Tiedostot:\n" +
    "  havainnot.md     havainnot luettavassa muodossa\n" +
    "  havainnot.json   samat tiedot jäsenneltynä\n" +
    "  kuvat/           kuvat, nimetty havainnon tunnuksella (H01_1.jpg);\n" +
    "                   mittarin näytön kuvat H01_lukema_1.jpg; jos tutkija on piirtänyt\n" +
    "                   kuvaan merkintöjä, alkuperäinen on kansiossa kuvat/alkuperaiset/ ja\n" +
    "                   muokattava versio kuvat/muokattavat/ (PDF, merkinnät kommentteina)\n" +
    "  aanitteet/       sanelut äänitteinä, jos puheentunnistus ei ollut käytössä\n" +
    "  pohjapiirrokset/ pohjapiirrokset havainto-, tila- ja mittalaitemerkinnöin (.png);\n" +
    "                   _merkinnat.pdf: sama PDF:nä, merkinnät muokattavina kommentteina\n" +
    "  varmuuskopio/    sovelluksen omat tiedot palautusta varten\n\n" +
    "OHJE RAPORTIN LAATIJALLE (MYÖS AI-TYÖKALU)\n\n" +
    "1. Mittausarvoina käytetään kohdan \"Mittaustulokset (vahvistettu)\" arvoja.\n" +
    "   Kuvista saa täydentää tutkijan kirjauksia (esim. mittarin näytön lukema,\n" +
    "   materiaali, päätelaitteet), mutta ne esitetään aina ehdotuksina, jotka\n" +
    "   tutkija tarkistaa: luonnoksessa korostettuna ja lähde (kuva) mainiten.\n" +
    "   Vahvistamattomat arvot merkitään tarkistettaviksi.\n" +
    "2. Erota raportissa toisistaan havainto, mittaustulos, tulkinta ja suositus.\n" +
    "   \"Havainto (tutkijan sanelu)\" on havainto. \"Tutkijan alustava tulkinta\" on\n" +
    "   tutkijan oma arvio, ja se esitetään tulkintana, ei havaintona.\n" +
    "3. Tilat, joiden tila on \"Ei tutkittu\", \"Ei pääsyä\" tai \"Ei kuulu\n" +
    "   tutkimukseen\", ja pois jätetyt suunnitelman kohdat kirjataan raporttiin\n" +
    "   rajauksina syineen. Niistä ei esitetä kuntoa koskevia päätelmiä.\n" +
    "   Myöhemmän vaiheen kohdat, joita ei aloitettu (tutkimussuunnitelma: vaihe 2,\n" +
    "   aloitettu false), eivät ole puutteita eivätkä rajauksia: ne tehdään, jos\n" +
    "   tulokset tukevat tarvetta. Raportissa niistä kerrotaan toimenpiteissä\n" +
    "   ehdotuksena, jos havainnot sitä tukevat; muuten todetaan, ettei tarvetta ole.\n" +
    "4. Jos jokin tieto puuttuu, se merkitään puuttuvaksi. Puuttuvaa tietoa ei\n" +
    "   täydennetä oletuksilla. Sen, minkä havaintotekstistä tai kuvista voi\n" +
    "   päätellä, saa täydentää ehdotuksena (merkitään tarkistettavaksi). \"Ei\n" +
    "   tiedossa\" tarkoittaa, että tutkija kuittasi tiedon puuttuvan kentällä.\n" +
    "5. Mittaustaulukon rivit ovat yksittäisiä lukemia (esim. rinnakkaiset\n" +
    "   mittaukset samalta syvyydeltä). Kameraluvulla saadut arvot on tunnistettu\n" +
    "   mittarin näytöltä; rivit, joita ei ole tarkistettu, merkitään\n" +
    "   tarkistettaviksi. \"Laskettu yhteenveto\" on sovelluksen laskema apuluku.\n" +
    "6. \"Sovellus tunnisti sanelusta\" -merkityt tiedot (esim. tulos, tila) on\n" +
    "   päätelty tutkijan sanelusta eikä tutkija ole muuttanut niitä. Tarkista\n" +
    "   ne sanelua vasten, jos ne vaikuttavat johtopäätöksiin.\n" +
    "7. Johtopäätökset ja korjaussuositukset tarkistaa ja hyväksyy raportin\n" +
    "   allekirjoittava tutkija.\n" +
    "8. Tilojen nimet on osin luettu pohjakuvasta automaattisesti. Nimi on\n" +
    "   vahvistettu (nimi_vahvistettu), kun tutkija on käyttänyt tilaa havainnon\n" +
    "   sijaintina, muokannut tai kuitannut sen. Vahvistamattoman tilan nimeä ei\n" +
    "   esitetä tutkijan toteamana; se merkitään tarvittaessa tarkistettavaksi.\n" +
    "9. Olosuhdeseurannasta paketissa ovat vain mittalaitteiden tunnukset ja\n" +
    "   sijainnit (tila ja merkintä pohjapiirroksessa). Mittausdata saadaan\n" +
    "   mittalaitteiden pilvipalvelusta. Laitteiden sijoittelukuvat ovat vain\n" +
    "   poishakua varten (varmuuskopio/seuranta/), eikä niitä käytetä raportissa.\n" +
    "   Paine-erolaitteesta on kirjattu mitattava tila (mittarin oma tila) ja mihin\n" +
    "   sitä verrataan (paine_ero). Miinusmerkkinen lukema = mitattava tila on\n" +
    "   alipaineinen. Jos verrattava tila puuttuu, suuntaa ei pidä päätellä.\n" +
    "10. Kuntoarvion kuntoluokka (1–5) on arvioijan arvio. Käyttöikälaskelma on\n" +
    "   sovelluksen laskema käyttöikätaulukosta ja rakennus- tai uusimisvuodesta;\n" +
    "   lähde on merkitty. PTS-ehdokkaat ovat ehdotuksia PTS-taulukkoon, eivät\n" +
    "   päätöksiä. LVIA- ja sähköosat on arvioitu pintapuolisesti rakennusteknisenä;\n" +
    "   kohdat, joissa asiantuntija-arvio on suositeltava, esitetään lisätutkimuksina.\n" +
    "11. Kuntoarvion lähtötiedot (kansio lahtotiedot/) ovat tilaajan toimittamia asiakirjoja.\n" +
    "   Sovellus on poiminut niistä perustietoja ja korjaushistoriaa tutkijan hyväksymänä.\n" +
    "   Lue asiakirjat kokonaan ja käytä niitä raportin lähtötietoina; merkitse lähde.\n" +
    "12. Yleiskuvat (kansio yleiskuvat/) ovat kuvia ilman havaintoa tai sanelua, esim.\n" +
    "   julkisivut ja tilojen yleisnäkymät. Niistä ei tehdä havaintoja eikä\n" +
    "   johtopäätöksiä; ne liitetään raporttiin kohteen kuvaukseen.\n" +
    "13. Vaihe (havainnot.json: vaihe). \"katselmus\" tarkoittaa, että kohteessa tehtiin\n" +
    "   katselmus ilman tutkimussuunnitelmaa. Silloin laaditaan katselmusraportti:\n" +
    "   tausta ja tavoite (mitä haitasta tiedetään ja mitä ei, haastattelu eli\n" +
    "   katselmus.kysymykset vastauksineen), havainnot tiloittain (kertamittaukset\n" +
    "   kellonaikoineen, aiemmat tulokset samassa tilassa) ja toimenpiteet\n" +
    "   (suositukset ja ehdolliset jatkotutkimukset). Kuntoa koskevia johtopäätöksiä\n" +
    "   ei esitetä pelkän katselmuksen perusteella. \"tutkimus\" = tutkimusseloste.\n" +
    "14. Katselmuksen kysymykset, kierroksen kohdat ja aineistopyynnöt laadittiin\n" +
    "   ennen käyntiä lähtötiedoista. Vastaus on tutkijan kirjaama tieto käyttäjiltä\n" +
    "   tai huollolta (ei tutkijan havainto); esitä se haastattelutietona. Kohdat,\n" +
    "   joita ei kysytty tai katsottu, ovat avoimia, eivät kielteisiä vastauksia.\n" +
    "15. Aiemmat tutkimukset (aiemmat_tutkimukset) ovat lähtötietoja aiemmista\n" +
    "   raporteista lähteineen, eivät tämän käynnin tuloksia. Esitä ne lähtötiedoissa\n" +
    "   ja vertaa niihin; tilaviittaukset noudattavat tämän paketin tilanumerointia.\n" +
    "16. Alimenetelmät (osa_havaintoa, alimenetelmat). Havainto voi olla toisen\n" +
    "   havainnon osa, esim. rakenneavauksesta tehty RH-mittaus tai näyte, tai\n" +
    "   kuntotarkastuksen osiossa tehty pintakosteuskartoitus. Esitä alimenetelmän\n" +
    "   tulos sen havainnon yhteydessä, jonka osa se on, ja raportoi menetelmä\n" +
    "   lisäksi omana tutkimusmenetelmänään.\n" +
    "17. Asuntokaupan kuntotarkastus (kuntotarkastus). Raportti PBM:n kuntotarkastus-\n" +
    "   pohjan lukujen mukaan. Oletus on ei huomautettavaa: kuitatun osion\n" +
    "   tarkastuslistan kohta, jota tutkija ei muuttanut, katsottiin eikä siinä ollut\n" +
    "   huomautettavaa. Poikkeamat ovat havainnoissa (kuntotarkastuksen_osio).\n" +
    "   Rakennetiedot, joiden lähde on lähtötiedot, ovat asiakirjoista: esitä ne\n" +
    "   lähtötietoina. Luvun 1.8 rajaukset ovat kohdassa rajaukset_1_8. Vinkit\n" +
    "   ovat sovelluksen muistutuksia, eivät havaintoja.\n" +
    "18. Muistiinpanot (muistiinpanot) ovat tutkijan kenttämuistiinpanoja ilman kuvaa.\n" +
    "   Kun lahde on \"tilaaja kertoi\", kyse on tilaajan tai käyttäjän kertomasta (Kuultua-painike):\n" +
    "   esitä raportissa muodossa \"saadun tiedon mukaan\".\n" +
    "   Ne voivat olla tutkijan havaintoja tai käyttäjiltä kuultuja tietoja: erota\n" +
    "   haastattelutieto (\"ilmoitettu\", \"kerrottu\") tutkijan toteamasta. Tila on\n" +
    "   tutkijan valitsema tai Seurannan ehdotus, jonka tutkija hyväksyi.\n" +
    "19. Paine-eron kertamittauksessa (menetelmä Paine-eromittaus) kirjauksen tila on\n" +
    "   mitattava tila ja kenttä Verrattuna kertoo, mihin sen painetta verrattiin.\n" +
    "   Miinusmerkkinen painesuhde = kirjauksen tila on alipaineinen.\n" +
    "20. Laitteita koskevissa kirjauksissa tyyppikilpi on kuvattu, jos se oli\n" +
    "   saatavilla. Lue merkki, malli ja valmistusvuosi kuvasta ehdotuksena; \"Ei\n" +
    "   tiedossa\" tarkoittaa, ettei tyyppikilpeä voitu kuvata.\n" +
    "21. Kohteessa voi olla useampi tutkimus (tutkimus, muut_tutkimukset), joista\n" +
    "   kustakin tehdään oma raportti. Tämä paketti on yhdestä tutkimuksesta.\n" +
    "   Muiden tutkimusten kirjaukset ovat taustaa: niihin voi viitata tunnuksella\n" +
    "   (esim. näyte otettiin rakenneavauksesta RA2), mutta niitä ei raportoida\n" +
    "   tämän tutkimuksen havaintoina. Kirjausten tunnukset juoksevat koko kohteessa.\n" +
    "22. Lämpökuvaus (lampokuvaus): LK1, LK2 … ovat pohjakuvan merkintöjä siitä,\n" +
    "   mistä kohdasta ja mihin suuntaan lämpökuva otettiin (nuoli pohjapiirroksissa).\n" +
    "   Lämpökuvat ovat lämpökameran tiedostoissa; kameran_kuva yhdistää merkinnän\n" +
    "   tiedostoon, jos tutkija on sen kirjannut. Kuvausolosuhteet on kirjattu kerran\n" +
    "   kutakin vaihetta kohden (normaali käyttötilanne, alipaineistettuna). Jos kuvattiin\n" +
    "   useassa vaiheessa, olosuhteet_vaiheittain ja kuvan vaihe kertovat, mitkä\n" +
    "   olosuhteet kuuluvat millekin kuvalle.\n" +
    "   Kuvaussuunta ilmansuuntana vain, jos pohjakuvan pohjoinen on tiedossa.\n" +
    "   Samasta kohdasta otetut kuvat ovat pohjakuvassa yhtenä merkintänä (esim.\n" +
    "   LK1...LK5, kenttä samasta_kohdasta), ja nuolen kärjessä on kuvan numero.\n" +
    "   Lämpökuvauskirjauksen kenttä Lämpökuvat viittaa näihin tunnuksiin.\n" +
    "23. Kuvasta luettavat tiedot (luetaan_kuvista): mittarin lukemaa, purkin numeroa\n" +
    "   tai tulosnäyttöä ei ole kirjoitettu kentällä, koska se näkyy kuvassa. Lue arvo\n" +
    "   mainitusta kuvasta raporttiin ehdotuksena (keltainen) ja viittaa kuvaan.\n" +
    "   Peruste kertoo, vahvistiko tutkija kuvan vai tunnistiko Kirjuri kuvasta\n" +
    "   välineen. Jos arvo ei erotu kuvasta, merkitse se puuttuvaksi (punainen).\n" +
    "   Kirjattu arvo voittaa aina kuvan; jos ne poikkeavat, nosta ristiriita\n" +
    "   tarkistettavaksi. Kertamittauksen ajankohta on kohdassa kirjattu_klo.\n" +
    "24. Kaksi tutkijaa eri puhelimilla (kirjaaja, kohde.kirjaajat, kohde.paketin_tekija):\n" +
    "   ilman pilvipalvelua kumpikin puhelin tekee oman raportointipaketin. Yhdistä\n" +
    "   paketit kirjausajan (kirjattu) mukaan ja numeroi kirjaukset uudelleen\n" +
    "   juoksevasti. Mittauspisteiden ja näytteiden tunnukset (RA, RH, MIK …) ovat\n" +
    "   kentällä merkittyjä, eikä niitä muuteta; puhelimilla on omat numeroalueet.\n" +
    "   Tilat tunnistetaan nimestä; samaa tilaa voi olla kummassakin paketissa.\n";

  /* Viennin ajankohta: etusivu muistuttaa, jos kohteessa on vientiä uudempia muutoksia (puhelimen
     katoaminen tai rikkoutuminen ei vie kenttäpäivän työtä) */
  async function merkitseViety() {
    S.kohde.viety = Date.now();
    await Model.saveKohde();
  }

  async function run(keskenerainen) {
    const k = S.kohde;
    toast("Kootaan pakettia…", 6000);
    // Pilvikohde: muiden tutkijoiden viimeisimmät kirjaukset mukaan ennen vientiä
    if (S.kohde.pilvi && window.Sync && Cloud.kirjautunut && navigator.onLine) { try { await Sync.syncKohde(S.kohde.id); } catch (e) { console.warn(e); } }
    raporttiNumerot();
    puuttuvat = 0;
    try {
      await UI.loadScript(JSZIP);
      const zip = new JSZip();
      const paths = { kuvat: {}, aanitteet: {}, lukemat: {} };
      const backupFiles = {}; // fileId -> polku

      for (const h of S.havainnot) {
        paths.kuvat[h.id] = [];
        for (let i = 0; i < h.kuvat.length; i++) {
          const f = await getFile(h.kuvat[i]);
          if (!f) continue;
          const p = "kuvat/" + RN(h) + "_" + (i + 1) + "." + ext(f.blob.type);
          zip.file(p, f.blob);
          paths.kuvat[h.id].push(p);
          (paths.kuvaPolku = paths.kuvaPolku || {})[h.kuvat[i]] = p;   // K3.21: kuvasta luettavien tietojen viitteet
          backupFiles[f.id] = p;
          // Piirretty kuva: alkuperäinen ilman merkintöjä kansioon kuvat/alkuperaiset/
          const pr = (h.piirrokset || {})[h.kuvat[i]];
          const fo = pr && pr.orig && await getFile(pr.orig);
          if (fo) {
            const po = "kuvat/alkuperaiset/" + RN(h) + "_" + (i + 1) + "." + ext(fo.blob.type);
            zip.file(po, fo.blob); backupFiles[fo.id] = po;
            // Sama kuva PDF:nä, merkinnät muokattavina (raportoinnissa voi korjata nuolta tai rajausta)
            try { if (window.PohjaPdf && (pr.muodot || []).length) zip.file("kuvat/muokattavat/" + RN(h) + "_" + (i + 1) + ".pdf", await PohjaPdf.kuvaPdf(fo.blob, pr.muodot, RN(h) + " kuva " + (i + 1))); }
            catch (err) { console.warn("Kuvan PDF", err); }
          }
        }
        // Mittarin näytön kuvat (taulukkorivit)
        let li = 0;
        for (const f of M.menetelma(h.menetelma).kentat.filter((x) => x.t === "table")) {
          for (const r of M.rivit(h, f)) {
            if (!r._ocr) continue;
            li++;
            const fk = r._ocr.kuva && await getFile(r._ocr.kuva);
            if (fk) {
              const p = "kuvat/" + RN(h) + "_lukema_" + li + "." + ext(fk.blob.type);
              zip.file(p, fk.blob); paths.lukemat[r.id] = p; backupFiles[fk.id] = p;
            }
            const fr = r._ocr.rajaus && await getFile(r._ocr.rajaus);
            if (fr) {
              const p = "varmuuskopio/rajaukset/" + RN(h) + "_" + li + "." + ext(fr.blob.type);
              zip.file(p, fr.blob); backupFiles[fr.id] = p;
            }
          }
        }
        paths.aanitteet[h.id] = [];
        for (let i = 0; i < (h.aanitteet || []).length; i++) {
          const f = await getFile(h.aanitteet[i]);
          if (!f) continue;
          const p = "aanitteet/" + RN(h) + "_" + (i + 1) + "." + ext(f.blob.type);
          zip.file(p, f.blob);
          paths.aanitteet[h.id].push(p);
          backupFiles[f.id] = p;
        }
      }
      // Mittalaitteiden sijoittelukuvat: vain varmuuskopioon (ei raportin kuviin)
      for (const x of (k.seuranta || [])) {
        for (let i = 0; i < x.kuvat.length; i++) {
          const f = await getFile(x.kuvat[i]);
          if (!f) continue;
          const p = "varmuuskopio/seuranta/" + (Seuranta.tunnus(x) || "laite_" + x.id.slice(-4)) + "_" + (i + 1) + "." + ext(f.blob.type);
          zip.file(p, f.blob); backupFiles[f.id] = p;
        }
      }
      // Kuntoarvion lähtötietoasiakirjat: kansio lahtotiedot/ alkuperäisinä tiedostoina
      paths.lahto = {};
      for (const x of KaLahto.siirra(k)) {
        const f = await getFile(x.tiedosto);
        if (!f) continue;
        const p = "lahtotiedot/" + safe(x.nimi.replace(/\.[a-z0-9]+$/i, "")) + "." + ((x.nimi.match(/\.([a-z0-9]+)$/i) || [])[1] || ext(f.blob.type)).toLowerCase();
        zip.file(p, f.blob); backupFiles[f.id] = p; paths.lahto[x.id] = p;
      }
      // Yleiskuvat: kansio yleiskuvat/, järjestys kerros – tila – ottoaika
      paths.yleiskuvat = [];
      if (window.Yleiskuvat) {
        const yl = Yleiskuvat.jarjestetty();
        for (let i = 0; i < yl.length; i++) {
          const y = yl[i], f = await getFile(y.kuva);
          if (!f) continue;
          const t = y.sijainti.tilaId && Model.tila(y.sijainti.tilaId), ker = Model.kerros(y.sijainti.kerrosId);
          const p = "yleiskuvat/" + Yleiskuvat.tunnus(i) + (t ? "_" + safe(t.tunnus || t.nimi) : "") + "." + ext(f.blob.type);
          zip.file(p, f.blob); backupFiles[f.id] = p;
          paths.yleiskuvat.push({ tunnus: Yleiskuvat.tunnus(i), tiedosto: p, kerros: ker ? ker.nimi : null, tila: t ? Model.tilaNimi(t) : null, kuvateksti: y.kuvateksti || "", otettu: new Date(y.created).toISOString() });
        }
      }
      for (const e of k.kerrokset) {
        if (!e.planId) continue;
        const f = await getFile(e.planId);
        if (!f) continue;
        const base = "pohjapiirrokset/" + safe(e.nimi);
        const orig = base + "_alkuperainen." + ext(f.blob.type);
        zip.file(orig, f.blob);
        backupFiles[f.id] = orig;
        if (e.planPdfId) { const fp = await getFile(e.planPdfId); if (fp) { zip.file(base + "_alkuperainen.pdf", fp.blob); backupFiles[fp.id] = base + "_alkuperainen.pdf"; } }
        try { zip.file(base + ".png", await planWithPins(e, f.blob)); } catch (err) { console.warn(err); }
        // Sama PDF:nä: merkinnät muokattavina kommentteina (Acrobat: siirrä, muokkaa, poista)
        try { if (window.PohjaPdf) { const pdf = await PohjaPdf.luo(e, RN); if (pdf) zip.file(base + "_merkinnat.pdf", pdf); } } catch (err) { console.warn("Pohjakuvan PDF", err); }
      }

      // Puutelistan otsikoissa raportin numero (H01), ei kentän tutkijakohtaista sarjaa (TM-05)
      const puutteet = (keskenerainen ? Check.puutteet() : []).map((x) => {
        const h = x.tyyppi === "havainto" && Model.havainto(x.id);
        return h ? Object.assign({}, x, { otsikko: x.otsikko.replace(nro(h), RN(h)) }) : x;
      });
      if (puuttuvat) puutteet.push({ otsikko: "Tiedostoja puuttuu", selite: puuttuvat + " kuvaa tai äänitettä ei saatu (ei verkkoyhteyttä). Vie paketti uudelleen verkossa." });
      const j = buildJson(paths, puutteet, keskenerainen);
      zip.file("havainnot.json", JSON.stringify(j, null, 2));
      zip.file("havainnot.md", buildMd(j));
      // Tutkijan taidot: raportointitoiveet tämän kohteen menetelmille
      const toiveet = window.Taidot ? Taidot.raportille(Array.from(new Set(S.havainnot.map((h) => h.menetelma).filter(Boolean)))) : [];
      zip.file("LUE_MINUT.txt", LUE_MINUT + (toiveet.length ? "\nTUTKIJAN RAPORTOINTITOIVEET (Kirjurin taidot)\n\n" +
        toiveet.map((x) => "- " + x.taito + ": " + x.ohje).join("\n") + "\n\nNoudata toiveita, kun ne eivät ole ristiriidassa kohtien 1–4 kanssa.\n" : ""));
      const kaytetyt = new Set(S.havainnot.map((h) => h.menetelma).concat(k.suunnitelma.map((p) => p.menetelma)));
      // K3.14: varmuuskopiossa kaikkien tutkimusten kirjaukset (tiedot), kuvat vain tämän tutkimuksen
      zip.file("varmuuskopio/data.json", JSON.stringify({ muoto: FORMAT, kohde: k, havainnot: S.havainnot.concat(S.muutHavainnot || []), tiedostot: backupFiles,
        menetelmat: M.MENETELMAT.filter((m) => kaytetyt.has(m.id)) }));

      const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
      const tutk = window.Tutkimukset && Tutkimukset.monta(k) ? "_" + safe(Tutkimukset.nimi(Tutkimukset.aktiivinen(k), k)) : "";
      // K5.1: tiedostonimi asetuksista ({kohde}{tutkimus}_{pvm} …)
      const malli = (window.Asetukset && Asetukset.get("vienti.nimi")) || "{kohde}{tutkimus}_{pvm}";
      const arvot = { kohde: safe(k.nimi), tutkimus: tutk, pvm: k.pvm || new Date().toISOString().slice(0, 10), tutkija: k.tutkija ? safe(k.tutkija) : "", projektinro: k.projektinro ? safe(k.projektinro) : "",
        lyhenne: window.Asetukset && Asetukset.lyhenne() ? safe(Asetukset.lyhenne()) : "" };
      const name = (malli.replace(/\{(\w+)\}/g, (m, x) => x in arvot ? arvot[x] : "").replace(/[\\/:*?"<>|]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "") || safe(k.nimi) || "kirjuri") + ".zip";
      const file = new File([blob], name, { type: "application/zip" });

      // Puhelimessa jakovalikko (esim. sähköposti, Teams, Tiedostot), muuten lataus.
      if (navigator.canShare && navigator.canShare({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
        try { await navigator.share({ files: [file], title: name }); await merkitseViety(); toast("Paketti jaettu"); return; }
        catch (e) { if (e && e.name === "AbortError") return; }
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      await merkitseViety();
      toast("Paketti ladattu: " + name, 3500);
    } catch (e) {
      console.error(e);
      toast("Vienti epäonnistui: " + (e.message || e), 5000);
    }
  }

  async function restore(file) {
    await UI.loadScript(JSZIP);
    const zip = await JSZip.loadAsync(file);
    // Kenttälomakkeen siirtotiedosto (tools/kenttalomake-vienti-kirjuriin.js)
    if (window.Siirto && Siirto.onSiirto(zip)) { const r = await Siirto.tuo(zip); UI.toast("Kenttälomakkeesta: " + r.kirjauksia + " kirjausta, " + r.kuvia + " kuvaa", 4000); return r.id; }
    const dataFile = zip.file("varmuuskopio/data.json");
    if (!dataFile) throw new Error("Paketista puuttuu varmuuskopio/data.json. Valitse tällä sovelluksella viety paketti.");
    const data = JSON.parse(await dataFile.async("string"));
    if (!data.kohde || data.muoto !== FORMAT) throw new Error("Paketin muotoa ei tunnisteta.");
    const k = data.kohde;
    let vanhatTiedostot = [];
    const exists = await DB.get("kohteet", k.id);
    if (exists) {
      const ok = await UI.confirmSheet({ title: "Kohde on jo tällä laitteella", text: "Korvataanko laitteella oleva " + (exists.nimi || "kohde") + " paketin tiedoilla? Laitteen omat muutokset menetetään.", ok: "Korvaa", danger: true });
      if (!ok) throw new Error("Palautus peruttu.");
      // Laitteen kuvat säilyvät, jos paketissa ei ole niitä (esim. saman kohteen toisen tutkimuksen kuvat)
      vanhatTiedostot = await DB.byKohde("tiedostot", k.id);
      await DB.deleteKohde(k.id);
    }
    const mime = (p) => ({ jpg: "image/jpeg", png: "image/png", webp: "image/webp", webm: "audio/webm", m4a: "audio/mp4", ogg: "audio/ogg" }[p.split(".").pop()] || "application/octet-stream");
    for (const [fid, p] of Object.entries(data.tiedostot || {})) {
      const zf = zip.file(p);
      if (!zf) continue;
      const buf = await zf.async("arraybuffer");
      await DB.put("tiedostot", { id: fid, kohdeId: k.id, blob: new Blob([buf], { type: mime(p) }), type: mime(p), created: Date.now() });
    }
    const paketissa = new Set(Object.keys(data.tiedostot || {}));
    for (const f of vanhatTiedostot) if (!paketissa.has(f.id)) await DB.put("tiedostot", f);
    for (const h of data.havainnot || []) await DB.put("havainnot", h);
    // Paketin menetelmät, joita tällä laitteella ei ole, lisätään (olemassa olevia ei korvata).
    if (Array.isArray(data.menetelmat)) await M.yhdista(data.menetelmat, false);
    await DB.put("kohteet", k);
    S.kohde = null;
    return k.id;
  }

  // Raportin numerointi (H01 …) myös pohjakuvan PDF-latausta varten
  function raporttiNro() { raporttiNumerot(); return RN; }

  window.Export = { run, restore, raporttiNro };
})();
