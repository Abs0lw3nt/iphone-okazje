# iPhone Okazje — OLX + Vinted

Wyszukiwarka okazji na iPhone'y (od 8 / SE / X / XR wzwyż — bez bardzo starych typu 6/7).
Na stronie głównej od razu widać **tylko okazje**: telefony z ceną zaniżoną względem rynku, **do naprawy** (koszt naprawy policzony) albo **na części**.
Działa na komputerze (aplikacja) i na telefonie (strona WWW / aplikacja PWA). Wszystko się zapamiętuje.

## Komputer
Dwuklik `Uruchom.bat` (albo `npm start`).
Tylko w wersji na komputer możesz zalogować się do OLX/Vinted (Ustawienia → Konta). Wtedy **💸 Zaproponuj** / **✉ Napisz** otwiera ogłoszenie na Twoim koncie z wpisaną kwotą i tekstem. Wysyłasz jednym kliknięciem.

## Telefon: hosting WWW
Potrzebny jest hosting z **Node.js 20+**: VPS (np. mikr.us, Hetzner, OVH), Railway, Render albo Fly.io.
Zwykły hosting „na PHP” nie wystarczy, bo aplikacja sama przegląda OLX i Vinted przeglądarką w tle.

```bash
npm install --omit=dev
npm install playwright
npx playwright install --with-deps chromium
APP_PASSWORD=twoje_haslo PORT=8080 node server.js
```
- `APP_PASSWORD` jest **wymagane**, inaczej każdy z linkiem zobaczy Twoją aplikację.
- `DATA_DIR` (opcjonalnie) to folder na dane (domyślnie `./data`).
- Wystaw serwer pod HTTPS (np. Caddy / nginx + Let's Encrypt). Bez HTTPS telefon nie zainstaluje aplikacji.

Na telefonie otwórz adres strony, a potem:
- **Android (Chrome):** menu → *Zainstaluj aplikację*.
- **iPhone (Safari):** Udostępnij → *Do ekranu początkowego*.

Na telefonie „Napisz / Zaproponuj” kopiuje gotowy tekst i otwiera ogłoszenie (w aplikacji OLX/Vinted, jeśli ją masz). Wystarczy wkleić.

## Jak liczone są wartości
- **Realna cena** = 35. percentyl aktualnych ofert tego samego modelu, pamięci i stanu, bez wartości odstających.
- **Na czysto** = realna cena − pakowanie − prowizja przy sprzedaży − (cena + opłata kupującego + paczkomat) − naprawa.
  - Ochrona Kupujących Vinted jest liczona **dokładnie** (Vinted podaje sumę).
  - Opłatę Przesyłki OLX i paczkomat ustawiasz w Ustawieniach → Opłaty.
- **3 propozycje kwoty** (bezpieczna / zbalansowana / agresywna) z szansą akceptacji. Model uwzględnia:
  - rabat,
  - cenę na tle rynku,
  - wiek ogłoszenia,
  - wcześniejsze obniżki,
  - „do negocjacji”,
  - popyt na model,
  - czy sprzedaje firma.

  To szacunek, nie gwarancja.
- **Popyt**: aplikacja sprawdza, ile ogłoszeń z OLX znika (sprzedane/zdjęte) i jak szybko. Potrzebuje kilku dni zbierania danych.
- **Trend 30 dni**: codzienny pełny skan rynku, a na start daty wystawienia ogłoszeń.
- **Naprawy**: wykrywanie uszkodzeń z tytułu i opisu (ekran, szybka, bateria, tył, aparat, złącze, Face ID) z szacunkowymi cenami serwisu. Mnożnik ustawisz w Ustawieniach (np. 0,7, jeśli naprawiasz sam).
- **Scam**:
  - sprzedaż samego zdjęcia, wydruku lub pudełka,
  - atrapy,
  - kontakt poza serwisem,
  - nowe konto,
  - podejrzanie niska cena,
  - blokady iCloud/operatora („bez blokady” nie jest oznaczane).
