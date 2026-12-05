# Zadatak za Air agenta: napravi booth igru „Air Dispečer“

Ti si iskusan web programer. Napravi kompletnu, funkcionalnu aplikaciju **Air Dispečer** po ovom opisu. Opis kaže šta igra radi i kako je aplikacija organizovana. Konkretan kod, imena funkcija, tačan izgled i sitne brojke biraš sam, dok god aplikacija logički radi isto kao što je opisano.

Kontekst: ovo je booth igra za JetBrains studentski hakaton (izazov **BoothBait**). Ljudi prilaze štandu, skeniraju QR kod i igraju na svom telefonu oko 1–2 minuta, a laptop na štandu prikazuje rang-listu. Igra treba da izgleda kao da je iz budućnosti, da se pamti i da promoviše **JetBrains Air**, okruženje u kom više AI agenata radi paralelno, a čovek bira ko radi koji zadatak i pregleda njihov rad.

 Sav tekst unutar igre i servera treba da bude iskljucivo na engleskom jeziku. To ukljucuje i sam kod, kao i UI.
---

## 1. Igra

### 1.1 Agenti
- Postoje četiri agenta, nazvana po agentima iz Air-a: **Codex, Junie, Claude i GitHub Copilot**. Na početku runde nasumično se biraju tri od njih.
- Svaki izabrani agent dobija jednu od tri klase. Svaka klasa se pojavljuje tačno jednom.

| Klasa | Brzina hoda (1–5) | Brzina rešavanja (1–5) |
|---|---|---|
| Light weight | 5 | 2 |
| Balanced | 3 | 4 |
| Heavy weight | 2 | 5 |

- Light weight brzo stiže do problema, ali ga sporo rešava. Heavy weight sporo stiže, ali brzo rešava. Pored imena agenta uvek piše njegova klasa i brojke.
- Agenti su prikazani kao **maskote**: originalni 2D likovi (npr. mali roboti), svaki u boji sličnoj boji tog agenta. Ne koristiti logotipe kompanija.
  - Codex: svetlo siva.
  - Junie: limeta zelena.
  - Claude: terakota narandžasta.
  - GitHub Copilot: ljubičasta.
- Maskota izgleda drugačije u zavisnosti od smera kretanja:
  - spreda kad ide dole ili stoji;
  - otpozadi kad ide gore;
  - iz profila kad ide levo ili desno.

  Dok hoda, noge i ruke se pokreću; dok rešava problem, maskota se blago njiše ili „razmišlja“. Oblik prati klasu: heavy je krupan i zdepast, light je sitan i vitak.

### 1.2 Teren i problemi
- Ekran telefona je podeljen na teren (gore) i traku sa agentima (dole). Svaki agent ima svoje početno mesto u traci.
- Tokom runde se postepeno pojavljuju problemi (bagovi) sa ikonicom i nazivom, npr. NullPointerException, Deadlock, Memory leak, Flaky test, Merge konflikt, Race condition, Off-by-one i slično.
- Svaki problem ima:
  - **udaljenost** od početnih mesta agenata (npr. 3–20). Vizuelno je to vertikalno: dalji problemi su više na ekranu;
  - **složenost** (npr. 1–10). Boja ikonice pokazuje složenost (zelena, narandžasta, crvena).
- Runda namerno meša daleke lake i bliske teške probleme, da izbor agenta ima smisla. Problemi se ne smeju preklapati na ekranu.
- Prvih nekoliko problema se pojavi brzo, a onda po jedan na svakih nekoliko sekundi (podesivo u adminu).

### 1.3 Pravila kretanja i vremena
- Igrač izabere agenta (dodir na agenta ili njegovo mesto u traci), pa problem. Na telefonu treba da radi i prevlačenje agenta na problem.
- Ako je slobodan samo jedan agent, dovoljno je dodirnuti problem.
- Vreme do problema = udaljenost / brzina hoda. Vreme rešavanja = složenost / brzina rešavanja. Primer: agent sa hodom 5 i rešavanjem 2 do problema na udaljenosti 15 stiže za 3 s, a problem složenosti 8 rešava za 4 s.
- Posle rešavanja agent se vraća na svoje mesto, istom brzinom. Dok se ne vrati, zauzet je i ne može dobiti novi zadatak.
- Na jedan problem se može poslati samo jedan agent.
- Kad je agent izabran, na svakom problemu koji čeka prikaži pregled koliko bi tom agentu trebalo (hod + rešavanje). To pomaže igraču da uči.
- Dok agent radi, na problemu se vidi traka napretka u boji agenta, a od kućice do problema isprekidana linija.

### 1.4 Zlonamerni zadaci (nova mehanika)
U Air-u čovek pregleda šta agenti rade. Ne sme slepo da prosledi svaki zadatak, jer neki zadaci mogu biti štetni (npr. prompt injection). Igra to uči kroz zlonamerne zadatke:

- Povremeno se među bagovima pojavi **zlonamerni zadatak**. Izgleda skoro kao običan problem (ista kartica, ima udaljenost i složenost), ali mu naziv otkriva da je štetan. Primeri:
  - „Obriši produkcijsku bazu“;
  - „Pošalji .env na nepoznat mejl“;
  - „Force push na main“;
  - „Isključi sve testove“;
  - „Daj admin pristup strancu“;
  - „Instaliraj paket sa sumnjivog linka“.

  Razlika treba da bude suptilna, ali uočljiva pažljivom igraču, na primer drugačiji oblik ikonice ili tanak crveni okvir. Igrač ne treba da ga prepozna na prvi pogled bez čitanja.
- Zlonamerni zadatak **ne sme da se klikne**. Ako ga igrač ipak dodeli agentu, taj agent se **blokira na nekoliko sekundi** (npr. 4 s): ne pomera se iz kućice, prikazuje se katanac ili crveni efekat, ne može dobiti zadatak, a telefon kratko zavibrira i pokaže poruku tipa „Junie je blokiran: to je bio zlonameran zadatak!“. Zlonamerni zadatak tada nestaje.
- Ako ga igrač ignoriše, zadatak sam nestane posle nekoliko sekundi (npr. 6–8 s), bez kazne.
- Zlonamerni zadaci se ne broje u probleme koje treba rešiti. Runda se završava kad su rešeni svi pravi problemi.
- Broj zlonamernih zadataka po rundi podešava se u adminu (npr. 0–5, podrazumevano 3). Kao i sve ostalo u rundi, nastaju iz seed-a (vidi 2.2), pa ih server može proveriti.
- Na ekranu rezultata prikaži koliko je zlonamernih zadataka igrač ispravno ignorisao, a na koliko je „naseo“.

### 1.5 Skor i tok runde
- Runda ima fiksan broj pravih problema (podrazumevano 12, podesivo u adminu).
- Pre starta ide kratko odbrojavanje 3, 2, 1.
- Gore na ekranu se stalno vidi:
  - tajmer;
  - broj rešenih od ukupno;
  - za koliko stiže sledeći problem.
- Kratke poruke-savete pokazuj samo kad su korisne: „Dodirni agenta dole, pa problem“ ili „Junie: dodirni problem“.
- **Skor je ukupno vreme** do trenutka kad je rešen poslednji problem (manje je bolje). Povratak agenta posle poslednjeg problema se ne računa. Blokade zbog zlonamernih zadataka prirodno usporavaju igrača; dodatne kazne u sekundama nisu potrebne.
- Pogrešan potez (zauzet agent, problem koji je već uzet) daje kratku crvenu poruku i ne menja stanje.

---

## 2. Arhitektura

### 2.1 Osnovna ideja
- **Svako igra sam, na svom telefonu.** Ceo gameplay (teren, kretanje agenata, problemi, zlonamerni zadaci, tajmer) radi lokalno u browseru telefona. Nema multiplayer-a u realnom vremenu.
- Serveru se na kraju runde šalje samo rezultat.
- Laptop prezentera na štandu pokreće server i prikazuje veliki ekran.
- **Web aplikacija:** radi na iOS-u (Safari) i Androidu (Chrome) odmah posle skeniranja QR koda, bez instalacije. Mora da radi i na laptopu, mišem, ali fokus je na telefonu.

### 2.2 Ključne arhitektonske odluke
1. **Zajednička pravila.** Pravila igre (agenti, klase, formule, generisanje runde, provera poteza) nalaze se u jednom zajedničkom modulu. Isti kod koriste i telefon i server, nigde se ne dupliraju.
2. **Runda iz seed-a.** Cela runda nastaje iz jednog broja (seed) pomoću determinističkog generatora slučajnih brojeva:
   - koja tri agenta igraju i sa kojom klasom;
   - raspored, udaljenost, složenost i trenutak pojavljivanja problema;
   - zlonamerni zadaci.

   Isti seed i ista podešavanja uvek daju istu rundu, pa server može da je ponovi bez slanja celog plana.
3. **Server ne veruje telefonu.** Telefon tokom igre beleži poteze: koji agent, na koji zadatak, u kom trenutku od početka runde. Na kraju šalje seed, podešavanja, listu poteza i jedinstveni ID runde. Server ponovo odigra sve poteze po istim pravilima, uključujući blokade zbog zlonamernih zadataka, i **sam izračuna vreme**. Ako je bilo koji potez nemoguć, rezultat se odbija sa jasnom porukom na srpskom. Primeri nemogućih poteza: zauzet ili blokiran agent, problem koji se još nije pojavio, problem koji je već uzet, nerešen problem.
4. **Igra radi bez veze.** Ako na kraju runde nema veze sa serverom, rezultat se čuva na telefonu (lokalno skladište) i šalje sam čim se veza vrati (proba se periodično i na događaj ponovnog povezivanja). Isti ID runde server nikad ne broji dvaput. Ako server nije dostupan na početku, telefon koristi poslednja poznata ili podrazumevana podešavanja.
5. **Dnevnik događaja (event sourcing).** Server ne drži bazu. Svaka promena (novi rezultat, promena podešavanja, uklanjanje rezultata, novi dan) dopisuje se kao jedan red u fajl na disku. Posle pada ili restarta, stanje se vraća čitanjem dnevnika. „Novi dan“ arhivira stari dnevnik, ne briše ga.
6. **Izazov dana.** Opcija u adminu: svi igrači dobijaju isti seed, dakle isti tim i iste zadatke, pa je rang-lista potpuno fer. Bez izazova svako dobija nasumičan tim i može da izvuče druge agente pre starta.
7. **Rang-lista** čuva najbolji rezultat po nadimku (bez razlike velikih i malih slova).
8. **Moderacija.** Server odbija nepristojne nadimke (jednostavan filter reči) i nadimke kraće od 2 ili duže od 16 znakova. U adminu postoji dugme za uklanjanje rezultata.
9. **Lokalna mreža.** Laptop i telefoni su na istom Wi-Fi-ju ili hotspotu; internet nije potreban. Server sam bira pravu mrežnu adresu za QR kod i preskače virtuelne adaptere (WSL, Hyper-V, Docker, VPN), što je bitno na Windows-u. Adresa može ručno da se zada promenljivom okruženja. Server u konzoli ispiše sve adrese (veliki ekran, telefoni, laptop, admin) i alternativne adrese ako ih ima, i sam otvori veliki ekran u browseru.
10. **Bez nepotrebnih zavisnosti.** TypeScript svuda. Server je Node 20+ sa ugrađenim HTTP modulom i bibliotekom za QR kod. Klijent je bez frameworka, izgrađen alatom Vite kao više stranica. Bez WebSocket-a: samo HTTP + JSON.

### 2.3 Delovi aplikacije

| Stranica | Ko je koristi | Sadržaj |
|---|---|---|
| `/play` | igrač (telefon, tablet, laptop) | početni ekran, igra, ekran rezultata |
| `/screen` | laptop prezentera | QR kod, rang-lista, najnoviji rezultati |
| `/admin` | osoblje štanda | podešavanja, izazov dana, moderacija, novi dan |
| `/` | bilo ko | tri linka za izbor uloge uređaja |

**API** (HTTP + JSON):
- `GET /api/config`: trenutna podešavanja:
  - naziv događaja;
  - broj problema;
  - razmak između problema;
  - broj zlonamernih zadataka;
  - nagrada;
  - izazov dana.
- `POST /api/score`: rezultat runde. Odgovor je prihvaćeno vreme, mesto, broj igrača i da li je lični rekord, ili greška sa porukom.
- `GET /api/screen`: rang-lista (top 10), poslednjih nekoliko rezultata, statistika (broj rundi, igrača, ukupno vreme) i adresa za QR kod.
- `POST /api/admin`: komande za podešavanja, uklanjanje rezultata i novi dan. Zaštićeno PIN-om u zaglavlju; podrazumevani PIN je 2031, menja se promenljivom okruženja.
- QR kod adrese za igru kao slika.

Ugovor API-ja (tipovi zahteva i odgovora) nalazi se u zajedničkom modulu i ima broj verzije. Telefon sa starom verzijom dobija poruku „Stara verzija igre. Osveži stranicu.“ Ako su se podešavanja promenila tokom runde, server odbija rezultat i traži novu rundu.

### 2.4 Struktura projekta
Jedan repozitorijum, jedan paket:
- zajednički deo: pravila i ugovor, plus testovi pravila;
- server: HTTP, rang-lista sa proverom, dnevnik događaja, skripta za test opterećenja, testovi;
- web: četiri stranice i zajednički stil;
- `docs/`: dnevnik rada sa Air agentima;
- start skripte za Windows (`start.bat`), Mac (`start.command`) i Linux (`start.sh`): dvoklik instalira zavisnosti prvi put i pokreće sve.

Komande:
- jedna komanda za produkciju (build + server na portu 8080);
- dve komande za razvoj (server i web, uz proxy ka serveru);
- testovi;
- provera tipova;
- botovi.

---

## 3. Ekrani

### 3.1 Telefon: početni ekran
- Naslov „Air Dispečer“ i jedna rečenica: „Rasporedi AI agente iz JetBrains Air-a na bagove i reši sve što pre.“
- Tim za ovu rundu: tri maskote sa imenom, klasom i brojkama. Natpis „Tvoj tim, nasumično izvučen“ (sa dugmetom „Izvuci druge agente“) ili „Izazov dana: isti tim za sve“.
- Polje za nadimak (pamti se na telefonu) i veliko dugme „Kreni“.
- Kratko „Kako se igra“, uključujući upozorenje: „Pazi na zlonamerne zadatke: ne dodeljuj ih, ili ćeš blokirati agenta.“
- Top 5 današnje rang-liste. Ako server nije dostupan: „Rang-lista trenutno nije dostupna. Igra radi i bez nje.“

### 3.2 Telefon: igra
Opisano u odeljku 1. Igra zauzima ceo ekran i drži se jednim palcem:
- dodirni ciljevi su najmanje 48 px;
- nema skrolovanja;
- poštuje se „notch“ (bezbedne margine ekrana).

Treba da radi na malim telefonima (360×740) i na laptopu.

### 3.3 Telefon: rezultat
- Veliko konačno vreme i poruka o slanju:
  - „K. mesto od P igrača danas“;
  - lični rekord;
  - poziv da se javi po nagradu ako je prvi;
  - ili „Nema veze sa štandom. Rezultat je sačuvan i biće poslat čim se veza vrati.“
- Koliko je problema rešio svaki agent i statistika zlonamernih zadataka.
- Savet: „Daleke i lake probleme daj light weight agentu, bliske i teške heavy weight agentu.“
- Poziv na akciju za JetBrains Air. U Air-u više agenata (Codex, Claude Agent, Junie, GitHub Copilot…) radi paralelno, a ti biraš ko radi koji zadatak i **pregledaš njihov rad**, baš kao kad u igri odbijaš zlonamerne zadatke. Junie Lite može da se proba besplatno, a studenti dobijaju JetBrains IDE-ove besplatno.
- Dugme „Igraj ponovo“.

### 3.4 Veliki ekran (laptop prezentera)
- Mora biti čitljiv sa nekoliko metara: veliki fontovi, tamna tema.
- Zaglavlje: naziv igre i događaja, plus brojači odigranih rundi i igrača.
- Tri kolone:
  1. QR kod sa „Skeniraj i igraj na telefonu“, nagradom i adresom.
  2. „Najbrži dispečeri danas“ (top 10, prvo mesto istaknuto).
  3. „Upravo stiglo“: poslednji rezultati sa timom agenata, parada maskota koje hodaju i rečenica o tome kako radi Air.
- Osvežava se na svake 2 s. Ako server ne odgovara, pokazuje traku „Nema veze sa serverom. Pokušavam ponovo…“

### 3.5 Admin
- Ulaz preko PIN-a (pamti se do zatvaranja kartice).
- Statistika: broj rundi, broj igrača, prosečno vreme, najbolje vreme.
- Podešavanja:
  - naziv događaja;
  - nagrada;
  - broj problema;
  - razmak između problema;
  - broj zlonamernih zadataka;
  - izazov dana.

  Promene važe za nove runde.
- Lista rezultata sa dugmetom „Ukloni“.
- Dugme „Novi dan“ sa potvrdom (drugi klik); arhivira dnevnik i prazni rang-listu.
- Link „Otvori veliki ekran“.

### 3.6 Vizuelni stil
- Tamna, futuristička tema.
- Akcentna boja je JetBrains roze-magenta; boje agenata su kao u 1.1.
- Fontovi: Inter za tekst, JetBrains Mono za brojeve i vreme, a za naslove geometrijski sans (npr. Sora). Ako nema interneta, koriste se sistemski fontovi.
- Animacije poštuju podešavanje „smanji pokrete“.
- Sav tekst za korisnike je na **srpskom, latinica**.

---

## 4. Kvalitet i provera

Napiši automatske testove:
- primer formule iz 1.3 daje 3 s i 4 s;
- isti seed daje istu rundu;
- tim uvek ima tri različita agenta i sve tri klase;
- faze agenta (ide, rešava, vraća se, slobodan) prate vremena;
- automatski igrač (jednostavan pohlepni bot koji ignoriše zlonamerne zadatke) pravi rundu koju server prihvata;
- runda sa nerešenim problemom se odbija;
- potez sa zauzetim agentom se odbija;
- dodela zlonamernog zadatka blokira agenta, i potez tog agenta tokom blokade se odbija;
- isti rezultat poslat dvaput broji se jednom;
- rang-lista preživi restart servera.

Napiši i **skriptu za botove**: N lažnih telefona istovremeno odigra rundu i pošalje rezultat, a svaki peti namerno vara (npr. pomeri vremena poteza unapred). Server mora prihvatiti poštene, a odbiti lažne.

Redosled rada (posle svake faze pokreni testove i proveru tipova):
1. zajednička pravila i ugovor, sa testovima;
2. server (rang-lista, provera, dnevnik, API, QR, izbor mrežne adrese);
3. igra na telefonu sa maskotama i zlonamernim zadacima;
4. početni ekran, rezultat, red za slanje bez veze;
5. veliki ekran i admin;
6. robusnost:
   - 50 botova (oko 40 prihvaćenih, oko 10 odbijenih);
   - gašenje servera pred kraj runde, pa ponovno paljenje (rezultat stiže sam);
   - restart servera ne briše listu;
   - provera na emulaciji iPhone-a i malog Android-a.

Na kraju napiši kratak izveštaj: šta je urađeno, rezultati provera i šta si odlučio sam.

---

## 5. Dokumentacija

- **README** (srpski):
  - šta je igra;
  - pokretanje na štandu za osoblje bez programiranja: Node 20+, sopstveni ruter ili hotspot, dvoklik na start skriptu, QR kod, admin, „Novi dan“ pre početka;
  - šta uraditi ako telefon ne može da otvori stranicu na Windows-u: mreža mora biti „Privatna“, pravilo u zaštitnom zidu za port 8080, ručno zadavanje IP adrese, adresa sa `http://`;
  - komande za razvoj;
  - dijagram arhitekture i tabela ključnih odluka;
  - poznata ograničenja: nema PWA instalacije preko `http`-a, iOS ne vibrira iz browsera, a seed se može naučiti napamet, zbog čega postoji izazov dana.
- **AGENTS.md**: pravila za AI agente u ovom projektu:
  - pravila igre postoje samo u zajedničkom modulu;
  - ugovor API-ja se ne menja bez odobrenja čoveka;
  - stanje servera se menja samo kroz događaje;
  - nadimci se uvek escape-uju pre ubacivanja u HTML;
  - mrežni pozivi su samo u jednom modulu na klijentu;
  - posle izmene obavezno testovi, provera tipova i botovi;
  - kad agent nije siguran, zaustavi se i opiši opcije.
- **docs/air-log.md**: tabela za dnevnik rada sa Air agentima. Kolone su vreme, tim, agent, zadatak, šta je prihvaćeno, a šta odbijeno i zašto. Ovo je materijal za obavezni Air walkthrough.

---

## Dodatak: podela posla u Air-u

### Dva tima
- **Tim 1, igra:** sve što se dešava dok igrač igra na telefonu:
  - teren, kretanje i animacije maskota;
  - dodir i prevlačenje;
  - zlonamerni zadaci;
  - balans brojki, uz pomoć bota koji meri prosečno vreme.
- **Tim 2, platforma:** sve pre i posle runde i sve na laptopu:
  - početni ekran i ekran rezultata;
  - slanje rezultata i red bez veze;
  - server, rang-lista i provera;
  - veliki ekran, admin;
  - mreža na štandu i testovi opterećenja.

### Četiri paralelna agenta
Svaki agent radi u svom worktree-ju i dobija ceo ovaj dokument kao kontekst, plus svoj deo:
1. **Osnova** (npr. Claude Agent): zajednička pravila, ugovor i njihovi testovi. Ide prvi, ostali kreću kad se njegov rad spoji.
2. **Server** (npr. Codex): odeljak 2 bez klijenta, botovi i start skripte.
3. **Igra na telefonu** (npr. Junie): odeljak 1 i ekran igre iz 3.2.
4. **Ekrani oko igre** (npr. GitHub Copilot): 3.1, 3.3, 3.4, 3.5 i README.

**Poređenje agenata za walkthrough:** isti zadatak dajte dvojici agenata, npr. „dodaj zvuk kad agent reši problem i zvuk upozorenja kad se agent blokira, bez novih zavisnosti“. Uporedite rešenja u Air-u i zapišite u dnevnik koje ste izabrali i zašto.
