/* Service worker: sovellus toimii ilman verkkoa (esim. kellarissa).
   - Omat tiedostot: verkko ensin (3,5 s), muuten välimuisti.
   - Kirjastot (lib/): sovelluksen omassa repossa, ei CDN:stä. Pienet ladataan valmiiksi,
     tekstintunnistuksen moottori ja kielidata ensimmäisellä käytöllä (oma, pysyvä välimuisti).
   - Pilvi (Microsoft Graph, SharePoint) ja kirjautuminen eivät kulje välimuistin kautta.
   Nosta CACHE-versiota aina, kun julkaiset muutoksia. */
const CACHE = "kirjuri-v44";
const LIBCACHE = "kirjuri-lib-3";      // nosta, kun lib/-tiedostot päivitetään
const SHELL = [
  "./", "index.html", "css/app.css",
  "js/config.js", "js/ui.js", "js/asetukset.js", "js/db.js", "js/opit.js", "js/menetelmat-data.js", "js/methods.js", "js/vocab.js", "js/dictation.js", "js/camera.js", "js/lukulaite-ocr.js", "js/pilvi.js", "js/sharepoint.js", "js/app.js", "js/tutkimukset.js", "js/sync.js", "js/cloudui.js", "js/pohjaterava.js", "js/zoom.js", "js/plan-markup.js", "js/plan.js", "js/check.js", "js/purku.js", "js/seuranta.js", "js/kuvasta.js", "js/lampokuvat.js", "js/yleiskuvat.js", "js/planimport.js", "js/kuntoarvio-data.js", "js/kalahto.js", "js/raportit.js", "js/osiot.js", "js/paketti.js", "js/lahtotiedot.js", "js/katselmus.js", "js/jaa.js", "js/kuntoarvio.js", "js/akk.js", "js/paikannus.js", "js/tiiviys.js", "js/meter.js", "js/methodpicker.js", "js/learn.js", "js/kuvatunnistus.js", "js/autofill.js", "js/fieldfill.js", "js/komennot.js", "js/capture.js", "js/card.js", "js/export.js", "js/raporttipohja-moottori.js", "js/raporttipohjat.js", "js/siirto.js", "js/taidot.js", "js/taidotnakyma.js", "js/opitnakyma.js", "js/editor.js", "js/vocabview.js", "js/planrooms.js", "js/obslist.js", "js/kalusto.js", "js/gallery.js", "js/muistio.js", "js/piirto.js", "js/pohjapdf.js", "js/sanelu.js",
  "manifest.webmanifest", "pbm-logo.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png"
];
const LIB = ["lib/msal-browser.min.js", "lib/jszip.min.js", "lib/pdf.min.js", "lib/pdf.worker.min.js", "lib/pdf-lib.min.js", "lib/tesseract/tesseract.min.js", "lib/tesseract/worker.min.js", "lib/tfjs/tf.min.js", "lib/kuvamalli/centernet.json", "lib/kuvamalli/centernet.bin", "lib/kuvamalli/pohja.json"];

self.addEventListener("install", (event) => {
  event.waitUntil(Promise.all([
    caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))),
    caches.open(LIBCACHE).then((c) => Promise.all(LIB.map((u) => c.match(u).then((hit) => hit || c.add(u)).catch(() => {}))))
  ]).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== LIBCACHE && k !== "ks-jaettu").map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  const net = fetch(req).then((res) => {
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  });
  net.catch(() => {});
  try {
    return await Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 3500))]);
  } catch (e) {
    const hit = await cache.match(req, { ignoreSearch: true });
    return hit || net;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(LIBCACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res && res.ok) cache.put(req, res.clone());
  return res;
}

/* Jakokohde (manifest share_target): Androidin Jaa-valikosta tulevat tiedostot talteen
   välimuistiin ja sovellus auki Jaa-näkymään, joka kysyy kohteen ja käsittelee tiedostot. */
const JAETTU = "ks-jaettu";
async function vastaanotaJako(req) {
  try {
    const fd = await req.formData();
    const c = await caches.open(JAETTU);
    for (const k of await c.keys()) await c.delete(k);
    const files = fd.getAll("tiedostot").filter((f) => f && typeof f !== "string" && f.size);
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      await c.put("./jaettu/" + i, new Response(f, { headers: { "content-type": f.type || "application/octet-stream", "x-nimi": encodeURIComponent(f.name || "tiedosto" + i) } }));
    }
    const teksti = [fd.get("otsikko"), fd.get("teksti")].filter((x) => typeof x === "string" && x.trim()).join("\n");
    if (teksti) await c.put("./jaettu/teksti", new Response(teksti, { headers: { "content-type": "text/plain;charset=utf-8" } }));
  } catch (e) { /* tyhjä jako: näkymä kertoo */ }
  return Response.redirect("./index.html#/jaa", 303);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method === "POST" && new URL(req.url).pathname.endsWith("/jaa")) { event.respondWith(vastaanotaJako(req)); return; }
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;            // pilvi ja kirjautuminen suoraan verkosta
  if (url.searchParams.has("code")) return;                   // kirjautumisen paluu: ei välimuistiin
  if (url.pathname.includes("/graph-testi/")) return;         // kehityksen testipalvelin
  if (url.pathname.includes("/lib/")) { event.respondWith(cacheFirst(req)); return; }
  event.respondWith(networkFirst(req));
});
