# Air Dispatcher

Booth igra za JetBrains studentski hakaton (izazov **BoothBait**) koja promoviše **JetBrains Air**: okruženje u kom više AI agenata radi paralelno, a čovek bira ko radi koji zadatak i pregleda njihov rad.

Posetilac skenira QR kod, za 1–2 minuta na svom telefonu rasporedi tri AI agenta (Codex, Junie, Claude, GitHub Copilot) na bagove i pazi da ne prosledi **zlonamerne zadatke** („Drop production DB“, „Force push to main“…). Laptop na štandu prikazuje QR kod i rang-listu najbržih dispečera.

> Tekst u igri, na serveru i u kodu je na engleskom (po zadatku). Ovaj README je na srpskom, za osoblje štanda.

---

## Pravila ukratko

- Tri agenta, tri klase: **Light weight** (hod 5, rešavanje 2), **Balanced** (3, 4), **Heavy weight** (2, 5).
- Vreme do problema = udaljenost / brzina hoda. Vreme rešavanja = složenost / brzina rešavanja. Agent se posle toga vraća u kućicu istom brzinom.
- Dodir na agenta pa na bag (ili prevlačenje agenta na bag). Ako je slobodan samo jedan agent, dovoljno je dodirnuti bag.
- Zlonamerni zadatak ima tanak crveni okvir i ikonicu u obliku romba. Ako ga dodeliš, agent je **blokiran 4 s**. Ako ga ignorišeš, nestaje sam posle 7 s.
- **Skor = vreme do rešavanja poslednjeg baga** (manje je bolje).

---

## Pokretanje na štandu (bez programiranja)

**Potrebno:** laptop sa **Node.js 20 ili novijim** (https://nodejs.org) i **sopstveni Wi-Fi ruter ili hotspot sa telefona**. Laptop i telefoni posetilaca moraju biti na istoj mreži. Internet nije potreban (osim za prvo instaliranje).

1. Raspakuj projekat i **dvoklikni start skriptu**:
   - Windows: `start.bat`
   - Mac: `start.command` (prvi put: desni klik → Open)
   - Linux: `./start.sh`

   Prvi put se instaliraju zavisnosti (treba internet), a posle toga igra radi i bez interneta.
2. Otvara se **veliki ekran** (`/screen`) sa QR kodom. Prebaci ga preko celog ekrana (F11).
3. **Postavi svoj admin PIN** (bar 6 cifara): u folderu projekta napravi fajl `admin-pin.txt` i upiši PIN u prvi red, pa ponovo pokreni start skriptu. Podrazumevani PIN `2031` piše u dokumentaciji, pa ga svako može znati; dok se on koristi, konzola prikazuje upozorenje.
   Admin stranica je na `http://localhost:8080/admin`.
4. **Pre početka dana u adminu klikni „New day“** (dva puta, drugi klik je potvrda). Stara rang-lista se arhivira (ne briše se), a nova kreće od nule.
5. U adminu po želji podesi naziv događaja, nagradu, broj bagova, razmak između bagova, broj zlonamernih zadataka i **izazov dana** (svi dobijaju isti tim i iste zadatke, pa je rang-lista potpuno fer).

Server prikazuje sve adrese u konzoli:

```
  Big screen (this laptop): http://localhost:8080/screen
  Phones (QR code):         http://192.168.1.23:8080/play
  Play on this laptop:      http://localhost:8080/play
  Admin:                    http://localhost:8080/admin   (PIN 2031)
```

Rezultati se čuvaju u `data/events.jsonl`. Ako se laptop ugasi ili server padne, posle ponovnog pokretanja rang-lista je ista. Ako telefon izgubi vezu pred kraj runde, rezultat ostaje na telefonu i šalje se sam čim se veza vrati.

### Promenljive okruženja

| Promenljiva | Podrazumevano | Značenje |
|---|---|---|
| `PORT` | `8080` | port servera |
| `HOST_IP` | automatski | IP adresa za QR kod, ako automatski izbor nije dobar |
| `ADMIN_PIN` | `admin-pin.txt`, pa `2031` | PIN za admin stranicu (ima prednost nad fajlom `admin-pin.txt`) |
| `DATA_DIR` | `./data` | folder sa dnevnikom događaja |
| `NO_OPEN` | – | `1` = ne otvaraj veliki ekran u browseru |

Windows primer: `set HOST_IP=192.168.1.23 && start.bat`. Mac/Linux: `HOST_IP=192.168.1.23 ./start.sh`.

---

## Telefon ne može da otvori stranicu (Windows)

1. **Mreža mora biti „Private“**: Settings → Network & Internet → Wi-Fi → (tvoja mreža) → Network profile type → **Private**. Na „Public“ mreži Windows blokira dolazne veze.
2. **Zaštitni zid (firewall)**: kad Windows pita da li da dozvoli Node.js, izaberi **Allow** (i za privatne mreže). Ako je propušteno, dodaj pravilo ručno (PowerShell kao administrator):
   ```powershell
   New-NetFirewallRule -DisplayName "Air Dispatcher 8080" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow -Profile Private
   ```
3. **Pogrešna IP adresa u QR kodu**: server preskače virtuelne adaptere (WSL, Hyper-V, Docker, VirtualBox, VPN), ali ako i dalje izabere pogrešnu, u konzoli su ispisane alternativne adrese. Zadaj pravu ručno: `set HOST_IP=192.168.x.y` pa pokreni ponovo.
4. Adresa na telefonu mora počinjati sa **`http://`** (ne `https://`), npr. `http://192.168.1.23:8080/play`.
5. Neke javne mreže (hotel, fakultet) blokiraju komunikaciju između uređaja („client isolation“). Zato koristi sopstveni ruter ili hotspot.

---

## Komande za razvoj

```bash
npm install          # zavisnosti
npm start            # produkcija: build klijenta + server na portu 8080
npm run dev:server   # razvoj, terminal 1: API server (port 8080, auto-restart)
npm run dev:web      # razvoj, terminal 2: Vite (port 5173, proxy /api -> 8080)
npm test             # testovi pravila i servera
npm run typecheck    # provera tipova (TypeScript)
npm run bots         # 50 botova na http://localhost:8080 (svaki peti vara)
```

---

## Arhitektura

```
 Telefon (browser)                                Laptop na štandu
 ┌──────────────────────────────┐                ┌───────────────────────────────────┐
 │ /play                        │                │ Node 20+ (node:http, bez baze)    │
 │  ├ game.ts   (crtanje, unos) │  GET /api/config│  ├ app.ts     API + statika       │
 │  ├ api.ts    (JEDINI mrežni  │ ─────────────▶ │  ├ store.ts   dnevnik događaja    │
 │  │            modul + red    │  POST /api/score│  │            data/events.jsonl   │
 │  │            bez veze)      │ ─────────────▶ │  ├ moderation.ts  nadimci         │
 │  └ shared/rules.ts ◀─────────┼── isti kod ────┼─▶└ shared/rules.ts  ponovo odigra │
 └──────────────────────────────┘                │                    sve poteze    │
                                                 └──────────▲────────────────────────┘
 /screen (veliki ekran) ── GET /api/screen svake 2 s ───────┤
 /admin  (osoblje)      ── POST /api/admin (PIN u zaglavlju)┘
```

Tok jedne runde: telefon iz **seed-a** napravi rundu → igrač igra lokalno, telefon beleži poteze `(agent, zadatak, vreme)` → na kraju šalje seed, podešavanja, poteze i ID runde → server iz istog seed-a napravi istu rundu, **ponovo odigra sve poteze po istim pravilima** i sam izračuna vreme.

### Ključne odluke

| Odluka | Zašto |
|---|---|
| Pravila samo u `shared/rules.ts`, koriste ih i telefon i server | nema dupliranja; potez je validan na serveru tačno kad je bio validan na telefonu |
| Runda iz seed-a (mulberry32 PRNG) | server ponovi rundu bez slanja celog plana; isti seed = ista runda |
| Server ne veruje telefonu | šalju se potezi, ne vreme; server odbija nemoguće poteze (zauzet/blokiran agent, problem koji se nije pojavio ili je već uzet, nerešen problem) |
| Ceo gameplay lokalno na telefonu | nema kašnjenja mreže; igra radi i kad Wi-Fi zakoči |
| Red bez veze u `localStorage` + idempotentan ID runde | rezultat se ne gubi, a server ga nikad ne broji dvaput |
| Event sourcing u JSONL fajlu umesto baze | preživi pad i restart; „New day“ samo arhivira fajl |
| HTTP + JSON, bez WebSocket-a i frameworka | manje stvari koje mogu da puknu na štandu |
| Ugovor API-ja (`shared/contract.ts`) ima verziju | stari telefon dobija „Old game version. Refresh the page.“ |
| Izazov dana | ista runda za sve, pa se seed ne isplati učiti napamet |
| Sam bira LAN adresu i preskače virtuelne adaptere | na Windows-u je WSL/Hyper-V adresa čest razlog zašto QR ne radi |

### Struktura projekta

```
shared/   rules.ts (pravila), contract.ts (API ugovor), bot.ts (pohlepni bot), rules.test.ts
server/   main.ts, app.ts (HTTP), store.ts (dnevnik), network.ts, moderation.ts, bots.ts, server.test.ts
web/      index.html, play/, screen/, admin/, src/ (TypeScript + zajednički style.css)
docs/     air-log.md (dnevnik rada sa Air agentima)
start.bat, start.command, start.sh
```

---

## Bezbednost

| Pretnja | Zaštita |
|---|---|
| Lažno vreme | telefon šalje poteze, ne vreme; server ponovo odigra rundu i sam izračuna vreme |
| Isti rezultat poslat više puta | jedinstveni ID runde, server ga broji jednom |
| Pogađanje admin PIN-a | posle **5 pogrešnih PIN-ova** uređaj je zaključan **5 minuta** (i tačan PIN se tada odbija); posle 30 pogrešnih sa bilo kog uređaja u 15 minuta, admin je zaključan za sve osim za sam laptop; PIN se poredi u konstantnom vremenu |
| Podrazumevani PIN | upozorenje u konzoli dok se koristi `2031`; PIN se menja preko `admin-pin.txt` ili `ADMIN_PIN` |
| Zatrpavanje rang-liste | najviše **3 rezultata zaredom po uređaju, pa jedan na 20 s** (runda ionako traje bar ~30 s); telefon koji udari u ograničenje zadrži rezultat i pošalje ga sam malo kasnije |
| XSS preko nadimka | nadimci se uvek escape-uju; server odbija `<` i `>` |
| Nepristojni nadimci | filter reči (engleski i srpski) + dugme „Remove“ u adminu |

Zahtevi sa samog laptopa (`localhost`) nemaju ograničenja: laptop na štandu je pouzdan, osoblje se ne može zaključati sa njega, a botovi za test opterećenja rade. Zato se `npm run bots` pokreće na laptopu sa serverom. Zaključavanja se drže u memoriji i nestaju posle restarta servera.

## Poznata ograničenja

- **Nema PWA instalacije**: service worker i „Add to Home Screen“ kao aplikacija traže `https`, a igra radi preko `http` na lokalnoj mreži. Igra radi u browseru odmah posle skeniranja, pa to nije problem.
- **iOS ne vibrira** iz browsera (Safari nema Vibration API). Blokada agenta se zato prikazuje i vizuelno (crveni bljesak, katanac).
- **Seed se može naučiti napamet**: ko zna seed, zna raspored. Zato postoji **izazov dana**, gde svi igraju istu rundu i niko nema prednost osim znanja i brzine.
- Provera na serveru garantuje da su potezi mogući, ali ne može da dokaže da ih je odigrao čovek (bot sa savršenim potezima bi prošao). Ograničenje broja rezultata to usporava, a admin može da ukloni sumnjive rezultate.
- Sve ide preko `http`, pa PIN putuje nešifrovan kroz Wi-Fi. Zato koristi sopstveni ruter ili hotspot **sa šifrom**, ne otvorenu mrežu.
- Fontovi (Inter, JetBrains Mono, Sora) se učitavaju sa Google Fonts. Bez interneta se koriste sistemski fontovi.
