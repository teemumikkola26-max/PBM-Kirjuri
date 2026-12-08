/* =========================================================================
   pohjaterava.js – terävä pohjakuva zoomattaessa (K3.18, Teemu 7.12.2026:
   "kun pohjakuvaa zoomaa, se menee rakeiseksi")

   Pohjakuva on tallennettu kuvana (PDF-sivu enintään 3200 px). Zoomattaessa
   pienet tekstit hajoavat. Kun zoomaus pysähtyy, näkyvä alue piirretään
   alkuperäisestä PDF-sivusta (kerros.planPdfId) näytön tarkkuudella kuvan
   päälle. Merkit pysyvät päällimmäisinä. Kuvana tuodulla pohjalla (ei PDF:ää)
   terävöitys tulee zoom.js:stä: selain piirtää kuvan uudelleen, kun ele päättyy.
   ========================================================================= */
(function () {
  "use strict";
  const PDFJS = "lib/pdf.min.js", PDFJS_WORKER = "lib/pdf.worker.min.js";
  const MAXPX = 6e6;                 // piirtoalueen enimmäiskoko (puhelimen muisti)
  const sivut = new Map();           // planPdfId -> Promise<PDF-sivu|null>

  function sivu(kerros) {
    if (!kerros || !kerros.planPdfId) return Promise.resolve(null);
    if (!sivut.has(kerros.planPdfId)) {
      sivut.set(kerros.planPdfId, (async () => {
        try {
          const f = await DB.get("tiedostot", kerros.planPdfId);
          if (!f || !f.blob) return null;
          await UI.loadScript(PDFJS);
          const lib = window.pdfjsLib;
          lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
          const pdf = await lib.getDocument({ data: await f.blob.arrayBuffer(), isEvalSupported: false }).promise;
          return await pdf.getPage(Math.min(pdf.numPages, Math.max(1, kerros.planPdfSivu || 1)));
        } catch (e) { console.warn("Pohjakuvan PDF", e); return null; }
      })());
    }
    return sivut.get(kerros.planPdfId);
  }

  /* Liittää terävöinnin zoomattavaan pohjakuvaan. Palauttaa funktion, jota zoom.js kutsuu jokaisen muutoksen jälkeen. */
  function liita(wrap, inner, img, kerrosId) {
    const kerros = window.App && App.Model.kerros(kerrosId);
    if (!kerros || !kerros.planPdfId || !img) return null;
    let ajastin = null, tehtava = null, kerroin = null, nro = 0;
    const kangas = document.createElement("canvas");
    kangas.className = "pohja-terava";
    kangas.setAttribute("aria-hidden", "true");

    const piilota = () => { kangas.style.display = "none"; kerroin = null; };
    async function piirra(z) {
      const oma = ++nro;
      if (!wrap.isConnected || z <= 1.15) { piilota(); return; }
      const s = await sivu(kerros);
      if (!s || oma !== nro || !wrap.isConnected) return;
      const ir = img.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      if (!ir.width || !ir.height) return;
      // Näkyvä osa kuvasta (0–1) ja vähän reunaa pientä siirtoa varten
      const vx = Math.max(wr.left, 0), vy = Math.max(wr.top, 0), vx2 = Math.min(wr.right, innerWidth), vy2 = Math.min(wr.bottom, innerHeight);
      let x0 = (vx - ir.left) / ir.width, y0 = (vy - ir.top) / ir.height, x1 = (vx2 - ir.left) / ir.width, y1 = (vy2 - ir.top) / ir.height;
      const mx = (x1 - x0) * 0.15, my = (y1 - y0) * 0.15;
      x0 = Math.max(0, x0 - mx); y0 = Math.max(0, y0 - my); x1 = Math.min(1, x1 + mx); y1 = Math.min(1, y1 + my);
      if (x1 <= x0 || y1 <= y0) return;
      const pohja = s.getViewport({ scale: 1 });
      let dpr = Math.min(3, window.devicePixelRatio || 1);
      let cw = (x1 - x0) * ir.width * dpr, ch = (y1 - y0) * ir.height * dpr;
      if (cw * ch > MAXPX) { const k = Math.sqrt(MAXPX / (cw * ch)); cw *= k; ch *= k; }
      const sk = cw / ((x1 - x0) * pohja.width);
      // Kuvan oma tarkkuus riittää: ei piirretä
      if (sk * pohja.width <= (img.naturalWidth || 0) * 1.05) { piilota(); return; }
      const vp = s.getViewport({ scale: sk });
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(cw)); c.height = Math.max(1, Math.round(ch));
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      if (tehtava) { try { tehtava.cancel(); } catch (e) { /* ohita */ } }
      tehtava = s.render({ canvasContext: g, viewport: vp, transform: [1, 0, 0, 1, -x0 * vp.width, -y0 * vp.height] });
      try { await tehtava.promise; } catch (e) { return; }   // peruttu: uusi piirto tulossa
      if (oma !== nro || !wrap.isConnected) return;
      kangas.width = c.width; kangas.height = c.height;
      kangas.getContext("2d").drawImage(c, 0, 0);
      Object.assign(kangas.style, { display: "block", left: x0 * 100 + "%", top: y0 * 100 + "%", width: (x1 - x0) * 100 + "%", height: (y1 - y0) * 100 + "%" });
      if (kangas.parentNode !== inner) img.insertAdjacentElement("afterend", kangas);
      kerroin = z;
    }
    piilota();
    return (st) => {
      // Zoomaus muuttui: vanha tarkka kuva pois (siirrossa se kulkee kuvan mukana ja saa jäädä)
      if (kerroin && Math.abs(st.z - kerroin) / kerroin > 0.04) kangas.style.display = "none";
      clearTimeout(ajastin);
      ajastin = setTimeout(() => piirra(st.z), 280);
    };
  }

  window.PohjaTerava = { liita };
})();
