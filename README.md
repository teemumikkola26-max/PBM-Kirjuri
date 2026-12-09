# Kirjuri

PBM Rakennustutkimuksen kenttäsovellus kuntotutkimuksiin, katselmuksiin, kuntoarvioihin ja asuntokaupan kuntotarkastuksiin. Kirjuri yhdistää Kuva + sanelu -sovelluksen nopean kirjauksen ja PBM Kenttälomakkeen selkeyden. Tavoite on, että kirjaus kentällä on vähintään yhtä nopeaa kuin kuvien ottaminen ja muistiinpanot puhelimen muistioon, ja raportointi nopeutuu.

Osa RTA-opinnäytetyön kehitystyötä (Teemu Mikkola, 2026).

## Tila: versio K4.0

| Valmis | Kuvaus |
|---|---|
| Runko ja pilvi (K1) | Kuva + sanelun moduulit, SharePoint Microsoft Graphin kautta (`js/pilvi.js`, `js/sharepoint.js`, `js/sync.js`). Toimii ilman pilveä, kunnes IT on valmis |
| Kohdesivu (K1) | Yksi sivu: kohde, seuraavaksi, suunnitelma kirjauksineen, muistiinpanot, pohjakuva ja liitteet, Viimeistele |
| Alapalkki ja sanelu (K1) | Muistio – Kamera – Sanelu. Sanelu-painike pohjassa: teksti ja tunnistetut asiat heti näkyvissä, korjaus napautuksella |
| Kirjausnäkymä (K2) | Kuvat ja sijainti (pieni pohjakuvaote) ylhäällä, yksi kasvava havaintoteksti ja siitä poimitut tiedot. *Raporttia varten vielä* listaa vain puuttuvat: napautus avaa vastauksen (valinta, Sanele, Ota kuva, Ei tiedossa, OK). Tallennus aina |
| Tekstilaatikot (K2) | Kaikki tekstilaatikot kasvavat tekstin mukana |
| Kamera (K2) | Tallenna ja seuraava, Kumoa-ilmoitus kuvan jälkeen, salama (jos puhelin tukee), Muista-rivi menetelmälle. Puheohjaus: menetelmä sanelun alussa vaihtaa menetelmän, ”seuraava” lopussa tallentaa ja aloittaa uuden, ”kumoa” poistaa viimeisen kuvan, ”yleiskuva” |
| Kuvien merkinnät (K2) | Havaintokuvaan piirretyt merkinnät säilyvät muokattavina sovelluksessa. Raportointipaketissa piirretystä kuvasta on lisäksi PDF (`kuvat/muokattavat/`), jossa merkinnät ovat muokattavia kommentteja |
| Pohjakuvan merkinnät (K2) | Kenttälomakkeen merkintäeditori (`js/plan-markup.js`): napautus vain valitsee, siirto ja muotoilu vasta Siirrä-painikkeella, vanhat merkinnät lukittu (🔒). Merkinnät kerroksittain, synkronoituvat ja tulevat PDF:ään muokattavina merkintöinä. Kirjaukset ilman merkittyä kohtaa näkyvät tilan kohdalla katkoviivalla |
| Kuntoarvio ja AKK (K2) | Kamera ei kysy menetelmää eikä osiota; sanelu ohjaa havainnon osioon (näkyy kuvan päällä). Puuttuva osio kysytään kirjausnäkymässä |
| Word-raportti (K2) | Kenttälomakkeen raporttipohjamoottori (`js/raporttipohja-moottori.js`): yrityksen .docx-pohja laitteelta tai SharePointin kansiosta *Raporttipohjat*. Viimeistele → Word-raportti |
| Siirtotyökalu (K2) | Kenttälomakkeen kohde Kirjuriin: `tools/kenttalomake-vienti-kirjuriin.js` kenttälomakkeessa → ZIP → Kirjurin etusivu: *Palauta varmuuskopio tai tuo kenttälomakkeesta*. Kuvat siirtyvät piirroksineen (kenttälomake tallentaa piirrokset kuvaan, joten ne eivät ole siirron jälkeen muokattavia). Pohjakuva siirtyy merkkeineen ja merkintöineen muokattavana |

| Taidot (K3) | Käyttäjän omat toimintatavat ilman koodimuutoksia: oletukset, kysy / älä kysy, Muista, lyhenteet, puhekomennot, raportille-ohjeet. Tuonti tekstinä (*Liitä taito*), tiedostona tai puhelimen jakovalikosta; muokkaus lomakkeella, versiohistoria. Muoto ja menetelmien kentät: [TAIDOT.md](TAIDOT.md) |
| Omat opit (K3) | Sovellus ehdottaa toistuvista valinnoista oletuksia, toistuvista *Ei tiedossa* -merkinnöistä ”älä kysy” ja käsin korjatuista lyhenteistä tunnistusta; tutkija hyväksyy. Opit kootaan taidoiksi |
| Käyttömittarit (K3) | Vain lukuja (kirjausten määrä ja kesto, korjaukset, kumotut kuvat, Ei tiedossa, puhekomennot); yhteenveto Claudelle kehitystä varten |
| Selkeytetty käyttöliittymä (K3.3) | Etusivu = Omat kohteet (asetukset, tili ja tietosuoja rattaan takana ja sivun lopussa). Paluupainikkeessa lukee, minne pääsee (← Kohteet, ← Kohde, ← Kirjaus). Kohdesivulla raportti, iso pääpainike *Uusi kirjaus* / *Uusi havainto* ja pohjakuva kerrosvälilehtineen: huoneen napautus aloittaa kirjauksen siihen huoneeseen. *Mukaan kentälle* -kortti ennen ensimmäistä kirjausta. Puuttuvat tiedot neutraalisti: *Raporttia varten vielä* |
| Raporttityyppi (K3.3) | Uusi kohde kysyy *Mikä raportti kohteesta tehdään?*: neljä yleisintä (katselmus, tutkimusseloste, kuntoarvio, asuntokaupan kuntotarkastus) ja *Muu raportti* (RH, märkätila, kalvo, veto, merkkiaine, VSS). Yhden menetelmän raportti valitsee menetelmän kameraan ja kalustolistaan. Lähtötietopaketti tuo raportin (kenttä `raportti`) tai se päätellään paketista; epävarma jää valitsematta. Vaihto kohdesivulta (`js/raportit.js`) |
| Kamera ja kirjauksen valmistuminen (K3.3) | Kamerassa kolme painiketta: Sanele, Ota kuva, Valmis; vasemmalla ylhäällä ← Kohde. Valmis tallentaa ja vie kohteeseen, ilmoitus *Kirjaus H05 tallennettu* ja **+ Seuraava** (sama menetelmä, tila ja osio). Puhekomento ”seuraava” toimii edelleen. Kentällä ei nimikirjaimia (H05); pilvisarja säilyy tietona |
| Osiot kohdesivulla (K3.3) | AKK: osiot pikavalinnoin *Kunnossa ✓ / Kirjaa havainto / Ei voitu tarkastaa*; osio ilman havaintoja on kunnossa, viimeistelyssä *Merkitse loput kunnossa*. Kuntoarvio: rakennusosat ryhmittäin, kuntoluokka 5–1 yhdellä napautuksella, *Kirjaa havainto*, *Ei koske* (`js/osiot.js`) |
| Olosuhdeseuranta kirjauksena (K3.3) | Sanelu ”olosuhdeseuranta, loggeri 3, korkeus 1,1 m” tekee kirjauksesta mittalaitteen (tunnus, tila, kuvat). Kohdesivulla Olosuhdeseuranta-kortti, laitteella *Seuranta päättyi – laite noudettu*, viimeistely muistuttaa noutamattomista. Pohjakuvassa laite neliönä |
| Word-pohja raportin mukaan (K3.3) | Raporttipohjat-listassa kohteen raportin pohja ensimmäisenä ja merkittynä (tunnistus tiedostonimestä, PBM:n pohjat 26.11.2026) |
| Paine-eron mittaussuunta (K3.4) | Olosuhdeseurannan laitteella *Mitä mittari mittaa?* Olosuhteet / Paine-ero. Paine-erossa mitattava tila = mittarin oma tila ja *Verrattuna* Ulkoilma tai viereinen tila pohjakuvalta, alla selkokielinen lause (miinusmerkkinen lukema = mitattava tila alipaineinen). Sanelu ”paine-ero, loggeri 5, eteiseen nähden” täyttää suunnan; verrattava tila ei muuta kirjauksen tilaa. Pohjakuvassa nuoli verrattavaan tilaan, raportointipaketissa valmis rivi. Paine-eron kertamittaukseen pakollinen kenttä *Verrattuna* |
| Tyyppikilpi (K3.4) | Laitetta koskevassa kirjauksessa (esim. lämmitin, kattila, IV-kone, lämmönjakokeskus, kuivain) *Raporttia varten vielä* pyytää tyyppikilven kuvan tai merkin ja mallin; *Ei tiedossa* kelpaa |
| Lähtötietopaketin tuonti (K3.4) | Uusi kohde → *Tuo paketti* avaa heti tiedoston valinnan ja tarkistuksen (ennen kolme näkymää). Ohje viittaa taitoon pbm-lahtotiedot |
| Pohjakuvan zoomaus kohdesivulla (K3.5) | Kohdesivun pohjakuva zoomautuu ja loitontuu kahdella sormella, zoomattuna yhden sormen veto siirtää kuvaa ja napautus valitsee huoneen oikein. Painikkeet +, −, koko kuva ja koko näyttö. Nipistys toimii kaikissa pohjakuvanäkymissä myös silloin, kun selain ehtii aloittaa sivun vierityksen (touch-tapahtumat, `js/zoom.js`) |
| Valmis kysyy puuttuvat (K3.6) | Jos menetelmää tai tilaa ei ole valittu eikä tunnistettu sanelusta, Valmis näyttää ne ennen poistumista (*Ennen tallennusta*). *Tallenna ilman* ohittaa |
| Sanelun tunnistus (K3.6) | Menetelmä tunnistuu, vaikka puheentunnistus vaihtaa yhden kirjaimen (pitkissä sanoissa kaksi) tai jakaa sanan ("rh-mittaas", "pinta kosteus"). Mitat ja lukemat eivät ole tilatunnuksia ("125 mm", "syvyys 110", "1,25 h"). Tasaantumisaika minuutteina muunnetaan tunneiksi (20 min = 0,33 h) |
| RH-lukemat havaintokuvasta (K3.6) | RH-mittauksessa mittarin näytön voi kuvata tavallisella kameralla ja sanella "RH-mittaus, mittaussyvyys 40 mm": näyttö luetaan kuvasta taustalla ja siitä tulee mittausrivi syvyyksineen. Kuva, jossa näyttöä ei ole, jää tavalliseksi kuvaksi (`Meter.kuvista`) |
| Tulosvalinta poistettu (K3.6) | *Poikkeama* / *Ei huomautettavaa* pois kirjauksesta, viimeistelystä ja puutteista; tulosta ei päätellä sanelusta |
| Korjaukset (K3.6) | Poista kirjaus poistaa kirjauksen (ennen sulkemisen tallennus palautti sen). Kohdesivun suunnitelman kohdan avaus ei vieritä sivua ylös (pohjakuvan korkeus varataan etukäteen) |
| Selkeytetty kohdesivu (K3.7) | Ylhäältä alas: Uusi kirjaus, yksi rivi *Seuraavaksi suunnitelmasta* (Kirjaa avaa kameran siihen kohtaan), ennen ensimmäistä kirjausta *Ennen lähtöä* (kalusto ja lähtötietojen huomiot ja aiemmat tutkimukset), pohjakuva rajattuna piirustusalueeseen (vain Koko näyttö -painike, zoomaus sormilla), olosuhdeseuranta vain kun laitteita on, suunnitelma (punainen vain puutteelle), Viimeistele. Raporttityyppi otsikon alla; vaihto, pohjakuvan merkinnät ja PDF *Lisää toimintoja* -kohdassa. Tallennuspilleri vain pilvikäytössä |
| Selkeytetty kirjausnäkymä (K3.7) | Tunnistetut tiedot ja lukemat ("30 mm: RH 82 % · T 20,5 °C") tekstin alla, ensimmäinen puuttuva tieto valmiiksi auki, mittaustaulukot omassa Mittaukset-kortissa, *+ Alustava tulkinta* pääsivulla, Merkitse pohjaan sijaintirivillä. Menetelmä, suunnitelman kohta, muut kentät, samassa kohdassa tehtävät, aiemmat tutkimukset ja poisto *Kaikki tiedot* -osiossa. Alapalkki: Lisää kuva · Sanele · Valmis |
| Menetelmän tunnistus (K3.8) | Pisteytys kaikista vihjeistä (`Auto._detect.arvioMenetelma`): nimi ja tunnistussanat myös yhdyssanan sisällä, tunnusmerkit (yksiköt, välineet, rakennekerrokset), äännetyt lyhenteet ("ärrä hoo" = RH, "pee koo oo" = PKO), yhden kirjaimen virhe, opittu malli, kuvasta luettu mittarinäyttö ja suunnitelman avoimet kohdat tilassa. Varma asetetaan, epävarma kysytään kamerassa ("Onko tämä Pintakosteuskartoitus?") ja Valmis-kyselyssä (todennäköinen ensin). Tunnistus sanelusta on nyt oletuksena päällä (kytketään päälle kerran myös vanhoissa asennuksissa). Mittaus: `tests/test_tunnistus.py` (108 sanelua: 100 % oikein tai kysytty, 0 väärin; erillinen tarkistusaineisto 41 sanelua: 92,7 %, ennen 82,9 %, 0 väärin) |
| Tarkistuslista kamerassa (K3.8) | Heti kun menetelmä on tiedossa: menetelmän pakolliset tiedot rivinä, kohta rastittuu kun se on sanottu ("✓ Mittauspisteen tunnus ○ Tasaantumisaika …"). Korvaa Muista-rivin ja puuteluettelon |
| Kuvista oppiminen (K3.9, muutettu K3.10 ja K3.12) | `js/kuvatunnistus.js`: kuvamalli (MobileNetV3-runko, `lib/kuvamalli`, TensorFlow.js `lib/tfjs`) muuttaa kuvan kuvaajaksi puhelimessa. Vahvistetun kirjauksen ensimmäinen kuva tallentuu menetelmän esimerkiksi (kahden viimeisen SE-kerroksen 1440 lukua 8-bittisinä, enintään 25 menetelmää kohden, localStorage `ks.kuvaopit` v2; K3.12: jaetaan myös yhteisiin oppeihin, muilta enintään 60 uusinta menetelmää kohden). Uutta kuvaa verrataan esimerkkeihin (lähin, kosini ≥ 0,7, ero toiseen menetelmään ≥ 0,03). Hiljainen oletus ei opeta. Asetus *Kuvista oppiminen*; tyhjennys Menetelmät-näkymässä |
| Kuvamallin tietoturva (K3.9) | Kirjasto ja malli npm-paketeista tarkistussummin, ladataan vasta tarvittaessa sovelluksen omasta osoitteesta ja tallennetaan offline-välimuistiin. CSP ennallaan (ei `unsafe-eval`, connect-src 'self'); tf.min.js:stä poistettu kolme merkkijonon ajoa koodina (`lib/VERSIONS.txt`). Kuvaajat eivät kulje viennissä, varmuuskopiossa, pilvessä eivätkä taidoissa |
| Mittalaite kamerasta (K3.9) | Kameran kolmas välilehti *Mittalaite* (myös `?laite=1` ja suunnitelman *Asenna mittalaite*): Valmis lisää laitteen olosuhdeseurantaan ilman sanaa "olosuhdeseuranta", *+ Seuraava laite* avaa seuraavan |
| Tunnistus Täydennä tiedot -näkymässä (K3.9) | Tekstin korjaus tunnistetaan heti (700 ms viive): otsikko, tunnistetut tiedot ja puuttuvat päivittyvät. Valmis odottaa kesken jääneen tunnistuksen ennen tallennusta |
| Kuvaluokittelija (K3.10) | `lib/kuvamalli/pohja.json`: logistinen regressio (15 luokkaa: avaus, puupiikki, pintakosteudenosoitin, puikkomittari, painemittari, loggeri, merkkiaine, betoninäyte, näytepussi, PID, siipipyörä, vetokoe, q50, radon, VSS) mallin viiden SE-kerroksen keskiarvoista (2448 lukua, 224×224). Opetettu 221 PBM:n kenttäkuvalla. Ehdotus, kun varmuus ≥ 0,8 ja kuva muistuttaa luokan tyypillistä kuvaa (kosini luokan keskipisteeseen ≥ 0,58; hylkää yleiskuvat ja muut luokkiin kuulumattomat). Uuden päivän kuvilla (jätetty pois opetuksesta) 83 % ehdotuksista oikein, ehdotus noin 40 %:lle kuvista. Puhelimen omat esimerkit (kosini ≥ 0,7) voittavat pohjan. Kuva + tutkimussuunnitelman kohta voivat yhdessä asettaa menetelmän |
| Lisäkuvan rooli (K3.10) | Ensimmäinen kuva ratkaisee menetelmän. Myöhempi mittari- tai näytekuva samaan kirjaukseen kysyy "Puun kosteusmittaus tähän kirjaukseen?": napautus tekee alikirjauksen (`emo`, sama sijainti, kuva siirtyy, näyte saa avauksen tunnuksen) ja kysyy pakolliset lukemat numeronäppäimistöllä (Myöhemmin = Täydennä tiedot). Myöhemmin-valinnan jälkeen viiden minuutin sisällä sanottu lukema ("puun kosteus 24", "24 painoprosenttia") menee alikirjaukseen eikä kirjauksen tekstiin; ilmoitus kertoo, mihin se meni. Painemittari merkkiainekokeessa täyttää kokeen painesuhteen. Lukemia ei lueta näytöltä: tekstintunnistus ei ollut luotettava Protimeterin, Hydrometten ja DP-Calcin näytöillä |
| Tutkimuksen rajaus (K3.10) | Kohdesivu → Lisää toimintoja → *Tutkimuksen rajaus*: valitaan tutkimukseen kuuluvat tilat (Kaikki / Ei mitään, kerroksittain), muut saavat tilan *Ei kuulu tutkimukseen*. Tila, jossa on kirjauksia, kuuluu aina tutkimukseen. Viimeistele: tilakohtainen ja kaikkien tutkimattomien *Ei kuulu tutkimukseen*. Raportointipaketissa rajauksena; Viimeistele ei kysy rajattuja. Toimii myös ilman lähtötietopakettia |
| Tila mistä tahansa kohdasta (K3.11) | Kohdesivun ja Pohjakuva-näkymän pohjakuvassa riittää napauttaa mitä tahansa kohtaa tilassa (`Plan.tilaKohdassa`). Järjestys: lähtötietojen alue, sitten tilakartta pohjakuvasta (jokainen vaalea kohta kuuluu siihen tilaan, jonka nimeen siitä pääsee lyhintä reittiä seiniä ylittämättä; lasketaan puhelimessa kerran pohjakuvaa kohden), lopuksi tilan merkki. Toimii myös ilman lähtötietopakettia. Rakennuksen ulkopuolella ilmoitus, ei siirtymää. Kohdesivun koko näytön painike on otsikkorivillä, jotta se ei peitä kulman tiloja, ja koko näyttö täyttää taas koko näytön |
| Yhteiset opit (K3.12) | `js/opit.js`, `js/opitnakyma.js` (#/opit). Kaikki opettavat samaa Kirjuria: kuvaopit (tunnusluvut + menetelmä), saneluopit (sanojen alut ilman erisnimiä + menetelmä) ja tilalyhenteet jaetaan tiimille, ja muiden opit ovat käytössä jokaisessa puhelimessa. Jokaisella opilla on tekijä ja aika. Hallinta: yhden opin tai opettajan oppien (myös aikaväliltä) piilotus ja palautus, ristiriitaiset kuvaopit tarkistettaviksi (ei käytössä ennen hyväksyntää). Muiden oppeja hallitsee pääkäyttäjä (`KS_CONFIG.paakayttajat`, tyhjä = kaikki). Pilvessä rivit KohdeId `_opit`, ilman pilveä siirto tiedostona. Korjattu kirjaus korvaa oman oppinsa. Asetus *Yhteiset opit* |
| Taidot ja sanasto yhteisinä oppeina (K3.13) | Nimetyt taidot jaetaan tiimille kokonaan, *Omat opit* -taidosta vain lyhenteet ja puhekomennot (oletusarvot ja kysymykset ovat henkilökohtaisia). Tiimin taidot ovat käytössä kaikilla (Taidot → *Tiimin taidot*): vain luku, oman käytön voi kytkeä pois tai taidon kopioida omaksi (kopio korvaa alkuperäisen omassa käytössä). Sanasto: oma muutos oletukseen (lisätyt ja poistetut rivit) jaetaan; muiden lisäykset tulevat listaan, muiden poistot vain listaan, jota ei ole itse muokattu. Ennen yhteisiä oppeja tehdyt opit, taidot ja sanastot jaetaan kerran käynnistyksessä |
| Useampi tutkimus samassa kohteessa (K3.14) | `js/tutkimukset.js`. Kohde = rakennus (lähtötiedot, pohjakuvat, tilat, alueet), tutkimus = yksi raportti: raportti, päivä, tutkija, projektinumero, suunnitelma, mittalaitteet, yleiskuvat, muistiinpanot, katselmus ja tilojen merkinnät. Kohdesivu: *Lisää toimintoja → Uusi tutkimus tähän kohteeseen*; kun tutkimuksia on useampi, ylimpänä *Tutkimus 2 / 2* ja Vaihda. Uudet kirjaukset, Viimeistele ja vienti koskevat valittua tutkimusta; muiden tutkimusten kirjaukset näkyvät pohjakuvassa harmaina (napautus: *Näyte tästä avauksesta*, *Uusi kirjaus samaan kohtaan*). Kirjausnumerot ja tunnukset (RA1, RA2 …) jatkuvat koko kohteessa. Paketissa `tutkimus` ja `muut_tutkimukset` (tausta, LUE_MINUT 21). Pilvessä tutkimus on oma rivi; valittu tutkimus on puhelinkohtainen. Uusi raportti *Haitta-ainetutkimus* |
| Kenttäpalaute Ylikylä (K3.15) | Vertailukohta ("käytävään päin", "käytävään nähden", "suhteessa ulkoilmaan") ei ole kirjauksen tila. Paine-ero vaihteluvälinä ("4-10 pascalia" → 4...10) ja puheentunnistuksen "paskalia". Sisäilman kertamittaukseen absoluuttinen kosteus (g/m³). Raportointipaketissa raporttityyppi, ja katselmusraportti on vaihe katselmus myös ilman katselmussuunnitelmaa. Testi `tests/test_ylikyla.py` |
| Lämpökuvaus (K3.16) | LK-merkinnät pohjakuvaan omassa näkymässä (#/k/…/lampo): napautus kohtaan = LK1, LK2 …, toinen napautus = kuvaussuunta (nuoli). Uusi kuva samasta kohdasta, kumoa, siirrä, käännä. Lämpökameran kuvan numero juoksee edellisestä (IR_0100 → IR_0101). Kuvausolosuhteet (sisä- ja ulkolämpötila, painesuhde, RH, vaihe) kerran; ne täyttyvät lämpökuvauskirjaukseen, ja sanelun "LK 3" täyttää kentän Lämpökuvat ja sijainnin. Merkit kaikissa pohjakuvissa ja viennissä (JSON, md, PNG ja PDF, nuoli muokattavana merkintänä), viimeistely muistuttaa puuttuvista olosuhteista ja suunnista, tutkimuskohtainen tallennus ja pilvirivit (lk). Testi `tests/test_k316.py` |
| Pohjakuva ilman tiloja (K3.16) | Kohdesivun napautus aloittaa kirjauksen napautettuun kohtaan myös ilman tiloja (ja tilassa kohta tallentuu kirjaukseen). Tila ei ole pakollinen, jos kerroksessa ei ole tiloja ja kohta on merkitty. Pohjakuva-näkymässä kohta ilman tilaa: kirjaus, lämpökuva tai uusi tila tähän. Korjaus K3.15:een: absoluuttinen kosteus ja uudet kentät päivittyvät myös aiempiin asennuksiin (menetelmän versio). |
| Lämpökuvat samasta kohdasta (K3.17) | Samasta kohdasta otetut kuvat näkyvät yhtenä merkintänä LK1...LK5 (peräkkäiset numerot, muuten LK2, LK3). Jokaisella kuvalla oma nuoli ja nuolen kärjessä kuvan numero. Ohjeessa painike Samasta kohdasta kuin LKn; ryhmän napautus avaa valinnan kuvista ja uuden kuvan samasta kohdasta. Vienti: kenttä samasta_kohdasta, md:n sarake Kuvauskohta, PNG ja PDF (numerot muokattavina merkintöinä). |
| Terävä pohjakuva zoomattaessa (K3.18) | Zoomattaessa näkyvä alue piirretään uudelleen alkuperäisestä PDF:stä laitteen tarkkuudella (js/pohjaterava.js), joten viivat ja tekstit eivät rakeistu. will-change on päällä vain eleen ajan. |
| Sanelun tulkinta, käyttötesti v2 (K3.18) | Esikokeilun korjaukset: miinusmerkki sanoista "alipaine"/"alipaineinen", Pa-yksikköinen luku ensin, "verrattuna huoltokäytävään 112", puun kosteus ja eristetilan RH eivät ole rakenneavaus, PID porareiästä ei ole RH-mittaus, luku ilman avainsanaa ensimmäiseen tyhjään pakolliseen kenttään (ei tunnusten numeroita), radonpurkin numero välilyönnein ja päivämäärät sanoista, tiiveysmittauksen q50 ja n50 laskettuna, ilmavuodon luokka sanoista, LK-tunnus lämpökuvauskirjaukseen ennen merkintää. Menetelmäversiot päivittävät myös K3.15:n sisäilmamittauksen ah-kentän vanhoihin asennuksiin. |
| Lämpökuvauksen olosuhteet sanelusta (K3.19) | Lämpökuvaus tunnistetaan sanelusta tai tekstistä myös ilman sanaa lämpökuvaus, kun samassa sanelussa ovat ulko- ja sisälämpötila ("ulkona -8, sisällä 21, RH 28 %, paine-ero -5 Pa", "kahdeksan astetta pakkasta", "T ulko", "5 Pa alipaineinen"). Oma jäsennin (FieldFill.lampoOlot). Tallennettaessa sanellut arvot ovat tutkimuksen kuvausolosuhteet (kohde.lampoOlot), jotka muut lämpökuvauskirjaukset, LK-näkymä ja vienti käyttävät; kirjauksen käsin korjattu arvo päivittää ne, kunnes olosuhteet kirjataan LK-näkymässä. LK-näkymässä olosuhteet voi kirjoittaa tai sanella yhdelle riville. "Paine-ero ulkovaipan yli" = verrattuna ulkoilma. |
| Kuvausolosuhteet vaiheittain (K3.20) | Normaalilla käyttötilanteella ja alipaineistetulla tilanteella omat olosuhteet (kohde.lampoOlot.vaiheet; ylätaso = nykyinen vaihe, vanhat tallenteet toimivat). Vaiheen valinta ennen kuvausta korjaa vaiheen, kuvauksen jälkeen aloittaa uuden vaiheen; toisen vaiheen ulko- ja sisälämpötilan ja RH:n voi kopioida yhdellä napautuksella (paine-ero aina erikseen). Kirjaus saa sanotun tai nykyisen vaiheen olosuhteet, vaihe täyttyy oletuksena nykyisestä. Viimeistely kertoo puuttuvat arvot vaiheittain; vienti olosuhteet_vaiheittain ja md:n Vaihe-sarake. Sanelu-painike: pelkät olosuhteet tallentuvat kuvausolosuhteiksi ilman kirjausta (laji vaihdettavissa kirjaukseksi tai muistiinpanoksi). Korjattu: lämpökuvauksen tunnistus olosuhteista ei ollut varma Sanelu-painikkeen komentona ilman sanaa paine-ero. |
| Kuvasta luettavat tiedot (K3.21) | Mittarin lukema, purkin numero tai tulosnäyttö on tarkistuskohta, ei kirjoitettava kenttä (js/kuvasta.js): kirjaus on kunnossa, kun lukema on saneltu TAI kuvassa on tiedon näyttävä kuva. Kuvatunnistus merkitsee mittarin kuvan (h.kuvaLuokat); jos tunnistus ei ole varma, Raporttia varten vielä kysyy ”Näkyykö … kuvassa?” ja Näkyy kuvassa -painike kuittaa (h.kuvasta). Rakennekerrokset, vetokokeen murtotapa ja VSS-tarkastus vaativat aina tutkijan kuittauksen; pintakosteuden vertailukohta tarvitsee oman kuvan. Taidon kysy-sääntö pakottaa luvun kysymisen. Kuvan kautta kuitattu näkyy chipinä (napautus: Ei näy kuvassa). Kamera ei avaa lukeman syöttöä, kun mittarin kuva tunnistettiin, ja tarkistuslista näyttää ”✓ … (kuva)”. Vienti: luetaan_kuvista (kenttä, kuvaviitteet, peruste), kirjattu_klo paikallisena aikana, LUE_MINUT kohta 23. Korjattu: ”paine-ero käytävään 112 nähden” ei enää kirjaa tilanumeroa paine-eroksi. |
| Korjauksia kuvakaappauksista (K3.22) | Sanelun rakennekerrokset: ”muovi” tunnistetaan materiaaliksi ja paksuus ilman yksikköä (”mineraalivilla 150”) tulkitaan millimetreiksi, ellei perässä ole muuta yksikköä (%, °, Pa, kpl). Pitkä tunnistettu tieto rivittyy kortin sisään eikä valu reunan yli. Kysymys muotoon ”Näkyykö kuvassa rakennekerrokset …?”. Katselmuksen laskurit päivittyvät, kun vastaus rastittaa kysymyksen. |
| Vaiheistettu tutkimussuunnitelma (K3.23) | Lähtötietopaketin kohdalla voi olla "vaihe": 2 ja "ehto" (Kalkkinokantie 8.12.2026: vaihe 2 tehdään, jos alkututkimus tukee tarvetta). Odottava kohta näkyy kohdesivulla otsikon Vaihe 2, tarvittaessa alla, eikä se ole kesken, viimeistelyn puute, kalustoa eikä menetelmätunnistuksen vihje. Ensimmäinen kirjaus kohtaan aloittaa sen. Suunnitelman laskuri: tehty · avoinna · tarvittaessa. Vienti: vaihe, ehto, aloitettu; LUE_MINUT kohta 3. Tutkimuksen paketissa voi olla haastattelukysymyksiä ja aineistopyyntöjä: kortti Haastattelu ja aineisto. |
| Ensikertalaiselle selkeä (K4.0) | Ensikertalaisen läpikäynnin (9.12.2026) korjaukset. **Oikeellisuus:** syvyys ilman yksikköä avainsanan jälkeen ("syvyys 40, RH 82, lämpötila 20") tuottaa mittausrivin; saneltu tunnus ("…, RH1", "RA 2 …") voittaa juoksevan numeron (lukema "RH 82" ei ole tunnus, tilan tunnus ei ole kirjauksen tunnus); kamerassa tarkistuslista näyttää kirjatun arvon ja merkinnän *juokseva* / *muistettu*; kirjauksessa muistettu ja juokseva arvo näkyvät omalla merkinnällään. Kirjaus tekee tilasta tilan *Kirjauksia*, *Tarkastettu* on tutkijan kuittaus (tilan valikko tai viimeistelyn *Merkitse ne tarkastetuiksi kokonaan*). Päätelty tulos (Poikkeama / Ei huomautettavaa) ei kulje vientiin, pohjakuvan väreihin eikä Word-pohjaan (`Model.tulos`; kuntotarkastuksessa ja kuntoarviossa ennallaan); *Tulos: ei valittu* -rivi pois viennistä. **Viimeistely:** *Raportin perustiedot* raporttityypin mukaan (osoite, projektinumero, yleiskuvat, pohjakuva; *Ei tarvita* kuittaa). **Käyttöliittymä:** kohdesivun iso Uusi kirjaus -painike pois, alapalkki *Muistiinpano – Uusi kirjaus – Sanele* selitteineen ja ennen ensimmäistä kirjausta ohje alapalkkiin; etusivulla asennusohje (Asenna nyt, kun selain tarjoaa) ja kolme aloitusaskelta; kameran ohje kolmeen kohtaan (lisävinkit avattavina); sanelupaneelin teksti lukitussa tilassa (*napauta Sanele uudelleen*) ja sulje-painike; ilmoitukset ylhäällä; uusi kohde kysyy osoitteen ja projektinumeron (valinnaiset); Lisää toimintoja vain raporttityyppiin kuuluvat; *Clauden paketti* → *Lähtötietopaketti*; Seuranta (askeleet) → *Tilaehdotus*; kirjaus-sana yhtenäisesti. **Pohjakuvamerkintä Valmiin jälkeen:** asetus *Merkitse kohta pohjakuvaan Valmiin jälkeen* (oletus mittauspisteet, myös aina tai ei koskaan). **Varmuuskopio:** kohteesta poistuttaessa muistutus, jos kirjauksia ei ole viety (*Vie nyt*). Testi `tests/test_k40.py` |

Periaate: uudet toimintatavat tuodaan taitoina, menetelmät ja kentät Menetelmät-sivulla ja raporttipohjat Word-tiedostoina. Sovelluksen koodia muutetaan vain, kun tarvitaan kokonaan uusi rakennuspalikka.

Seuraavaksi (ks. *Tiekartta*): SharePoint käyttöön (IT), pilottikäyttö kentällä ja sen palautteen korjaukset.

## Käyttö ilman asennusta

Sovellus on tavallisia tiedostoja (HTML, CSS, JavaScript), ei käännösvaihetta. Kirjastot ovat repossa (`lib/`, versiot ja tiivisteet `lib/VERSIONS.txt`), joten sovellus toimii myös ilman verkkoa (service worker).

```
python3 tools/testipalvelin.py        # http://localhost:8790/index.html
```

Testipalvelin tarjoilee sovelluksen ja jäljittelee SharePointia (pilvi = "testi"): kirjautuminen on painike, ja tiedot ovat palvelimen muistissa. Pelkkä laite -tila: `python3 -m http.server` hakemistossa (config.js: `pilvi: ""`).

Puhelimella testaus vaatii HTTPS:n (kamera, sanelu, anturit). Julkaisu esim. GitHub Pagesiin tai Azure Static Web Appsiin.

### Asennus puhelimen alkunäyttöön

- Avaa julkaistu osoite (esim. `https://<käyttäjä>.github.io/kirjuri/index.html`) **Chromessa Androidilla** → valikko ⋮ → *Asenna sovellus*. Avaa sivu kerran ja odota pari sekuntia ennen asennusta (service worker käynnistyy).
- Ei toimi: ZIP:stä tai tiedostosta avattuna (`file://`), GitHubin koodinäkymästä (github.com/…/index.html) eikä yksityisestä GitHub Pages -sivusta ilmaisella tilillä. Asennuksessa Google hakee kuvakkeet ja manifestin, joten osoitteen on oltava julkinen (sovellus itsessään ei sisällä asiakastietoja; ne ovat puhelimessa ja SharePointissa).
- Jos samaan osoitteeseen on aiemmin asennettu toinen sovellus (esim. Kuva + sanelu), poista vanha ensin.
- Jos asennus sanoo *Lataaminen epäonnistui*: Chrome-valikko ⋮ → *Lisää aloitusnäyttöön* → *Luo pikakuvake* toimii ilman asennuspakettia (ei kuitenkaan näy jakovalikossa). Jakokohteen asetukset on pidetty samoina kuin Kuva + sanelussa, joka asentuu (K3.1).
- Samsung-puhelimessa avaa osoite **Chromessa**, ei Samsung Internetissä (Samsung Internetin asennus voi päättyä ilmoitukseen *Lataaminen epäonnistui*).
- iPhone: Safari → Jaa → *Lisää Koti-valikkoon*. iPhonessa jakaminen muista sovelluksista Kirjuriin ei ole mahdollista (Applen rajoitus).
- Jakaminen Kirjuriin (Android): kuva → *Jaa* → Kirjuri → valitse kohde → *Uusi kirjaus*, *Yleiskuviksi* tai *Lähtötiedoiksi*. Toimii asennetussa sovelluksessa, kun se on avattu ainakin kerran.

## Pilvi: SharePoint

Kirjaukset tallentuvat aina ensin puhelimeen (IndexedDB) ja siirtyvät pilveen, kun verkko on. Kohde puretaan riveiksi (kohde, kerros, tila, suunnitelman kohta, havainto, tiedosto …), joten kaksi tutkijaa voi kirjata samaan kohteeseen yhtä aikaa.

| SharePoint | Sisältö |
|---|---|
| Lista `Kirjuri-rivit` | Yksi rivi = yksi kohteen osa JSON-tekstinä (`Title` = kohde\|laji\|id, yksilöllinen) |
| Kirjasto `Kirjuri` | `Kohteet/<kohde>_<tunnus>/tiedostot/` kuvat, pohjakuvat ja äänitteet; toimistolla näkyvät tavallisena kansiona |

Kirjautuminen: Microsoft 365 -tunnus (MSAL, Entra ID). Oikeus: `Sites.Selected` (vain Kirjuri-sivusto). Käyttöönotto IT:lle: [KAYTTOONOTTO-SHAREPOINT.md](KAYTTOONOTTO-SHAREPOINT.md).

Ennen IT:n hyväksyntää: config.js `pilvi: ""`. Kaikki kenttätyö toimii; varmuuskopio ja raportointi ZIP-pakettina. Kaksi tutkijaa samassa kohteessa eri puhelimilla ei toimi ennen pilveä.

## Tiedostot

| Polku | Sisältö |
|---|---|
| `index.html`, `css/app.css`, `sw.js` | Sovellus, ulkoasu, toiminta ilman verkkoa |
| `js/app.js` | Malli, reititys, kohdesivu, alapalkki |
| `js/sanelu.js` | Sanelu-painike ja -paneeli |
| `js/pilvi.js`, `js/sharepoint.js`, `js/sync.js`, `js/cloudui.js` | Kirjautuminen, Graph-palvelu, rivisynkronointi, tila yläpalkissa |
| `js/capture.js`, `js/card.js`, `js/komennot.js` | Kamera, kirjausnäkymä, puheohjaus |
| `js/plan-markup.js` | Pohjakuvan merkintäeditori (kenttälomakkeesta; napautus valitsee, Siirrä siirtää) |
| `js/raporttipohja-moottori.js`, `js/raporttipohjat.js` | Word-raportti yrityksen pohjasta |
| `js/siirto.js`, `tools/kenttalomake-vienti-kirjuriin.js` | Siirtotyökalu kenttälomakkeesta |
| `js/taidot.js`, `js/taidotnakyma.js`, `TAIDOT.md` | Taidot, Omat opit, käyttömittarit; muoto ja ohje |
| `js/autofill.js`, `js/fieldfill.js` | Sanelusta menetelmä, tila, tulos ja menetelmän kentät |
| `js/meter.js`, `js/lukulaite-ocr.js` | Mittarin näytön luku kameralla (Vaisala HM40) |
| `js/paikannus.js`, `js/plan.js` | Seuranta (askeleet ja kompassi) ja pohjakuva |
| `js/akk.js`, `js/kuntoarvio.js` | Asuntokaupan kuntotarkastus ja kuntoarvio |
| `js/export.js` | Raportointipaketti (ZIP) ja varmuuskopio |
| `js/menetelmat-data.js` | Menetelmät, näytetyypit, AKK-osiot (`tools/build_data.py`) |
| `tools/testipalvelin.py` | Kehityspalvelin ja SharePoint-jäljitelmä |
| `tools/paivita_sw.py` | Päivittää `sw.js`:n tiedostolistan ja välimuistin version julkaisussa |
| `tests/` | Playwright-testit (`python3 tests/test_*.py`) |
| `docs/kuva-sanelu-historia.md` | Kuva + sanelun README versiohistorioineen (v1–v48) |

Tietomuodot ovat yhteensopivia Kuva + sanelun kanssa (`kuva-sanelu/1`, lähtötietopaketti `kuva-sanelu-lahtotiedot` v1), joten vanhat ZIP-varmuuskopiot ja Clauden lähtötietopaketit (taito `pbm-lahtotiedot`) toimivat sellaisinaan.

## Testit

```
pip install playwright && python3 -m playwright install chromium
for t in tests/test_*.py; do python3 $t; done
```

| Testi | Kattaa |
|---|---|
| `test_kohdesivu_sanelu.py` | kohdesivu, alapalkki, sanelu (kirjaus, muistiinpano, korjaus) |
| `test_kirjausnakyma.py` | kirjausnäkymän järjestys, kasvava teksti, puuttuvat, Ei tiedossa, sanelu puuttuvaan, tallennus aina |
| `test_kamera.py` | Kumoa, puhekomennot (menetelmä, seuraava, kumoa), Muista-rivi, AKK ilman valintoja |
| `test_merkinnat.py` | merkinnät: napautus ei siirrä, lukko, Siirrä, PDF-vienti, arvioidut merkit |
| `test_raporttipohja.py` | Word-raportti pohjasta (SharePoint-jäljitelmä), kirjaukset ja kuvat raportissa |
| `test_siirto.py` | kenttälomakkeen vienti ja tuonti Kirjuriin |
| `test_jako.py` | asennettavuus (Chrome), jaettu kuva kirjaukseksi ja yleiskuvaksi, jaettu taito |
| `test_taidot.py` | taidon tuonti, oletukset, kysy / älä kysy, Muista, lyhenteet, komennot, Omat opit, lomake, versiohistoria |
| `test_synkronointi.py` | kaksi laitetta, kuvat, muutokset puolin ja toisin |
| `test_k35.py` | kohdesivun pohjakuvan nipistys, loitonnus, napautus zoomattuna, sivun vieritys |
| `test_k36.py` | Valmis-kysely, vierityskohta, poisto, sumea menetelmä, minuutit, mitat ≠ tila, tulos pois, RH-lukema kuvasta |
| `test_k37.py` | kohdesivun järjestys, rajattu pohjakuva ja napautus, kirjausnäkymän lukemat, tulkinta, Kaikki tiedot |
| `test_k38.py` | äännetty lyhenne, tarkistuslista, vahvistuskysymys, Valmis-kysely, mittarinäyttö- ja suunnitelmavihje |
| `test_tunnistus.py` | menetelmän tunnistuksen mittaus (`tests/data/sanelut.json`; tarkistusaineisto `sanelut_tarkistus.json`, jota ei käytetä säätämiseen) |
| `test_reitit_laite.py` | kaikki näkymät ilman pilveä, ei JS-virheitä |

## Tiekartta

1. ~~Runko, tallennusrajapinta ja SharePoint, kohdesivu, alapalkki, sanelu~~ (K1)
2. ~~Kirjausnäkymä: kuvat ja sijainti ylhäällä, yksi havaintoteksti, puuttuvat listana~~ (K2)
3. ~~Kamera: Tallenna ja seuraava, salama, Muista-rivi, Kumoa, puheohjaus~~ (K2)
4. ~~Pohjakuvan merkinnät: napautus valitsee, Siirrä-painike, lukko, PDF; arvioidut merkit tilaan~~ (K2)
5. ~~Kuntoarvio ja AKK: kamera ilman valintoja, sanelu ohjaa osion~~ (K2)
6. ~~Word-raporttipohjat; menetelmäeditori (Menetelmät) on jo mukana~~ (K2)
7. SharePoint käyttöön (IT) · ~~siirtotyökalu kenttälomakkeesta~~ (K2)
8. ~~Taidot, Omat opit ja käyttömittarit~~ (K3)
9. Pilotti kentällä; taidot ja opit käyttäjän mukana laitteelta toiselle SharePointin kautta; tiimin yhteiset taidot (kansio Taidot/, pääkäyttäjä hyväksyy); avoimet: kahden tutkijan yhtäaikaiset merkinnät samaan kerrokseen (nyt viimeisin tallennus voittaa), puhekomento ”märkätilat kunnossa”

## Tietosuoja

- Asiakastiedot vain laitteella ja organisaation SharePointissa. Muualle sovellus ei lähetä tietoja (Content-Security-Policy, `index.html`).
- Sanelun puheentunnistus: config.js `puheentunnistus` ("laite" = ääni ei lähde puhelimesta).
- Uloskirjautuminen poistaa pilvikohteet laitteelta; lähettämättömät muutokset estävät poiston.
- Ei henkilöiden nimiä eikä yksilöityjä terveystietoja kirjauksiin (muistutus näkymissä).
