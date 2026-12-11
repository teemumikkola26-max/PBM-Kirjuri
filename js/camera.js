/* =========================================================================
   camera.js – kameran esikatselu ja kuvan otto
   Ensisijaisesti selaimen kamera (getUserMedia, takakamera). Jos se ei
   onnistu, käytetään puhelimen kamerasovellusta tiedostovalitsimen kautta.
   ========================================================================= */
(function () {
  "use strict";

  // Kuvan pidempi sivu ja JPEG-laatu: Asetukset (kamera.koko, kamera.laatu)
  const MAX = () => parseInt((window.Asetukset && Asetukset.get("kamera.koko")) || "2048", 10) || 2048;
  const Q = () => parseFloat((window.Asetukset && Asetukset.get("kamera.laatu")) || "0.85") || 0.85;

  const odota = (ms) => new Promise((r) => setTimeout(r, ms));
  const capsOf = (t) => { try { return (t && t.getCapabilities && t.getCapabilities()) || {}; } catch (e) { return {}; } };
  const AVAIN = "ks.kamera.id";

  const Camera = {
    stream: null,
    video: null,
    valoPaalla: false,
    digi: 1,          // digitaalinen zoom, kun kamera ei tue zoomia
    hwZoom: null,     // { min, max, step } kun kamera tukee zoomia

    async avaa(laite) {
      return navigator.mediaDevices.getUserMedia({
        audio: false,
        video: laite ? { deviceId: { exact: laite }, width: { ideal: 1920 }, height: { ideal: 1440 } }
          : { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } }
      });
    },

    async start(video) {
      Camera.stop();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("no-camera");
      let muistettu = null; try { muistettu = localStorage.getItem(AVAIN); } catch (e) { /* ohita */ }
      let stream = null;
      if (muistettu) { try { stream = await Camera.avaa(muistettu); } catch (e) { stream = null; } }
      if (!stream) stream = await Camera.avaa(null);
      await Camera.kiinnita(stream, video);
      // K4.1: monikamerapuhelimissa selain valitsee usein takakameran, jossa ei ole salamaa
      // (esim. laajakulma). Etsitään takakamera, joka tukee salamaa, ja muistetaan se.
      let haettu = false; try { haettu = localStorage.getItem(AVAIN + ".haettu") === "1"; } catch (e) { /* ohita */ }
      if (!Camera.voiValaista() && !muistettu && !haettu) {
        try { localStorage.setItem(AVAIN + ".haettu", "1"); } catch (e) { /* ohita */ }
        try {
          const laitteet = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput" && d.deviceId);
          const nyky = stream.getVideoTracks()[0].getSettings().deviceId;
          const taka = laitteet.filter((d) => d.deviceId !== nyky && !/front|user|etu|selfie|facetime/i.test(d.label));
          for (const d of taka.slice(0, 4)) {
            let s2 = null;
            try { s2 = await Camera.avaa(d.deviceId); } catch (e) { continue; }
            const t2 = s2.getVideoTracks()[0];
            await odota(250);
            const c2 = capsOf(t2);
            const fm = t2.getSettings().facingMode;
            if (c2.torch && fm !== "user") {
              Camera.stop();
              await Camera.kiinnita(s2, video);
              try { localStorage.setItem(AVAIN, d.deviceId); } catch (e) { /* ohita */ }
              break;
            }
            s2.getTracks().forEach((t) => t.stop());
          }
        } catch (e) { /* jatketaan oletuskameralla */ }
      }
      return Camera.stream;
    },

    async kiinnita(stream, video) {
      Camera.stream = stream; Camera.video = video;
      Camera.valoPaalla = false; Camera.digi = 1; Camera.hwZoom = null;
      video.style.transform = "";
      video.srcObject = stream;
      video.setAttribute("playsinline", "");
      video.muted = true;
      await video.play().catch(() => {});
      const track = stream.getVideoTracks()[0];
      // Ominaisuudet (salama, zoom, tarkennus) ilmoitetaan joissain puhelimissa vasta, kun kuva kulkee
      for (let i = 0; i < 15 && !(video.videoWidth && Object.keys(capsOf(track)).length); i++) await odota(100);
      const caps = capsOf(track);
      try {
        if (caps.focusMode && caps.focusMode.includes("continuous")) await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] });
      } catch (e) { /* ei tuettu */ }
      if (caps.zoom && caps.zoom.max > caps.zoom.min) Camera.hwZoom = { min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step || 0.1 };
    },

    track() { return Camera.stream && Camera.stream.getVideoTracks()[0]; },

    /* Salama (taskulamppu): vain jos kamera tukee (Android Chrome) */
    voiValaista() { return !!capsOf(Camera.track()).torch; },
    async valo(on) {
      const t = Camera.track();
      if (!t) return false;
      try { await t.applyConstraints({ advanced: [{ torch: !!on }] }); Camera.valoPaalla = !!on; return true; } catch (e) { return false; }
    },

    /* Zoom: kameran oma zoom, jos tuettu, muuten digitaalinen (esikatselu suurennetaan ja kuva rajataan) */
    zoomRajat() { return Camera.hwZoom ? { min: Camera.hwZoom.min, max: Math.min(Camera.hwZoom.max, 10) } : { min: 1, max: 4 }; },
    zoomNyt() {
      if (Camera.hwZoom) { try { return Camera.track().getSettings().zoom || Camera.hwZoom.min; } catch (e) { return 1; } }
      return Camera.digi;
    },
    async zoom(z) {
      const r = Camera.zoomRajat();
      z = Math.max(r.min, Math.min(r.max, z));
      if (Camera.hwZoom) {
        const st = Camera.hwZoom.step;
        z = Math.round(z / st) * st;
        try { await Camera.track().applyConstraints({ advanced: [{ zoom: z }] }); return z; } catch (e) { Camera.hwZoom = null; }
      }
      Camera.digi = z;
      if (Camera.video) Camera.video.style.transform = z > 1.001 ? "scale(" + z + ")" : "";
      return z;
    },

    /* Tarkennus napautuskohtaan (x, y = 0–1 kuvan koordinaateissa). Palauttaa true, jos kamera tuki sitä. */
    tarkennusAjastin: null,
    async tarkenna(x, y) {
      const t = Camera.track(); if (!t) return false;
      const c = capsOf(t), fm = c.focusMode || [];
      const piste = { pointsOfInterest: [{ x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) }] };
      let ok = false;
      try {
        if (fm.includes("single-shot")) { await t.applyConstraints({ advanced: [Object.assign({ focusMode: "single-shot" }, piste)] }); ok = true; }
        else if (fm.includes("continuous")) { await t.applyConstraints({ advanced: [Object.assign({ focusMode: "continuous" }, piste)] }); ok = true; }
        else if (c.pointsOfInterest || "pointsOfInterest" in (t.getSettings() || {})) { await t.applyConstraints({ advanced: [piste] }); ok = true; }
      } catch (e) { ok = false; }
      // Palautetaan jatkuva tarkennus hetken päästä, jotta seuraava kohde tarkentuu itse
      clearTimeout(Camera.tarkennusAjastin);
      if (ok && fm.includes("single-shot") && fm.includes("continuous")) {
        Camera.tarkennusAjastin = setTimeout(() => { try { t.applyConstraints({ advanced: [{ focusMode: "continuous" }] }); } catch (e) { /* ohita */ } }, 6000);
      }
      return ok;
    },

    stop() {
      clearTimeout(Camera.tarkennusAjastin);
      if (Camera.stream) {
        Camera.stream.getTracks().forEach((t) => t.stop());
        Camera.stream = null;
      }
    },

    async capture(video, maxEdge) {   // K5: piirustukselle suurempi koko (pienet tekstit luettaviksi)
      const track = Camera.stream && Camera.stream.getVideoTracks()[0];
      // Täysresoluutioinen kuva, jos selain tukee (Chrome/Android).
      const z = Camera.digi > 1.001 ? Camera.digi : 1;
      if (track && window.ImageCapture) {
        try {
          const ic = new ImageCapture(track);
          const blob = await ic.takePhoto();
          // Osa Android-puhelimista sammuttaa salaman kuvan otossa: sytytetään uudelleen
          if (Camera.valoPaalla) setTimeout(() => Camera.valo(true), 250);
          return await Camera.shrink(blob, maxEdge || null, z);
        } catch (e) { /* palataan esikatselukuvaan */ }
      }
      const w = video.videoWidth, h = video.videoHeight;
      if (!w || !h) throw new Error("Kamera ei ole valmis.");
      const sw = w / z, sh = h / z;
      const s = Math.min(1, (maxEdge || MAX()) / Math.max(sw, sh));
      const c = document.createElement("canvas");
      c.width = Math.round(sw * s); c.height = Math.round(sh * s);
      c.getContext("2d").drawImage(video, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, c.width, c.height);
      return await new Promise((res) => c.toBlob(res, "image/jpeg", Q()));
    },

    /* Pienentää kuvan ja kääntää sen EXIF-suunnan mukaan. */
    async shrink(blob, maxEdge, rajaus) {
      let bmp;
      try { bmp = await createImageBitmap(blob, { imageOrientation: "from-image" }); }
      catch (e) {
        bmp = await new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => res(img);
          img.onerror = rej;
          img.src = URL.createObjectURL(blob);
        });
      }
      const z = rajaus && rajaus > 1 ? rajaus : 1;   // digitaalinen zoom: keskirajaus
      const w = bmp.width / z, h = bmp.height / z;
      const s = Math.min(1, (maxEdge || MAX()) / Math.max(w, h));
      // Kuva piirretään aina uudelleen: sijainti- ja laitetiedot (EXIF/GPS) eivät päädy tallenteisiin.
      const c = document.createElement("canvas");
      c.width = Math.round(w * s); c.height = Math.round(h * s);
      c.getContext("2d").drawImage(bmp, (bmp.width - w) / 2, (bmp.height - h) / 2, w, h, 0, 0, c.width, c.height);
      return await new Promise((res) => c.toBlob(res, "image/jpeg", Q()));
    }
  };

  window.Camera = Camera;
})();
