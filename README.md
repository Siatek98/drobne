# drobne.

Lekki feed zamiast X: dużo różnych rzeczy w krótkiej formie. Są tu newsy (RMF24, TVN24, Bankier, BBC, Wykop),
pytania i myśli (StackExchange, Ask HN, cytaty), ciekawostki (Wikipedia: „Czy wiesz, że…”, „Tego dnia”,
losowe hasła PL/EN, Atlas Obscura, xkcd) i trochę technologii (HN, Lobsters, nowe gorące repo z GitHuba).
Do działania nie trzeba kluczy ani kont.

Dotknięcie karty otwiera **czytnik** z pełnym tekstem w aplikacji:
- artykuły są oczyszczone z reklam i menu (Mozilla Readability);
- pytania ze StackExchange pokazują się z najlepszymi odpowiedziami;
- Ask HN z komentarzami, hasła z Wikipedii w całości, a przy repo z GitHuba README.

„Wstecz” (systemowe na Androidzie albo `Esc`) zamyka czytnik.

Układ jest wzorowany na serwisach z linkami. Karty mają źródło, czas, punkty, komentarze i tagi.
Są dwa widoki: karty i lista kompaktowa z punktami po lewej. Sortowanie ma dwa tryby: Gorące (przeplot
kategorii, nowe najpierw) albo Nowe (po czasie). Pod `⋯` przy karcie są opcje: ukryj wpis, wycisz źródło,
pokaż tylko to źródło. Wpisy można zapisać na później (zakładka Zapisane) i przeszukiwać obecną porcję.
Na desktopie po lewej są kanały i źródła, a po prawej postęp dzisiejszej porcji.

**Filtry** (przycisk „Filtry”, klawisz `f`) mają trzy zestawy słów, domyślnie włączone:
polityka, tragedie i kryminał, dramy i patologia. Do tego dochodzą własne wyciszone słowa i wyłączanie
całych źródeł. Słowa pasują do początku wyrazu („afer” łapie „afera”, „aferę”), a słowo z `=` na końcu
musi pasować w całości. Zestawy można rozszerzać w `www/filters.js`.

Wykop nie podaje w RSS linku do oryginalnego artykułu, więc jego karty otwierają wpis na Wykopie zamiast czytnika.

## Struktura

    www/            wspólna aplikacja (desktop + Android)
      sources.js    źródła feedu
      reader.js     czytnik pełnego tekstu
      filters.js    filtry treści
      index.html    interfejs
    server.py       desktop: serwuje www/ + proxy z cache (CORS)
    android/        projekt Capacitor 6
    extension/      rozszerzenie Chromium: x.com → localhost:8787
    drobne.service  usługa systemd --user

## Android

    npm install
    npm run apk          # → drobne.apk

Wymaga Android SDK 34 (`android/local.properties`) i Javy 17. Instalacja na telefonie:
przenieś `drobne.apk` na telefon i otwórz go (zezwól na instalację z tego źródła) albo `adb install -r drobne.apk`.

W APK zapytania idą natywnie (CapacitorHttp), więc aplikacja nie potrzebuje komputera.
Feed jest zapamiętywany na 20 minut.

## Desktop

    python3 server.py        # http://localhost:8787

Usługa w tle: `cp drobne.service ~/.config/systemd/user/ && systemctl --user enable --now drobne`.

Przekierowanie x.com: otwórz `chrome://extensions`, włącz „Tryb dewelopera”, kliknij „Załaduj rozpakowane”
i wskaż folder `extension/`.

## Dostosowanie

Źródła są w `www/sources.js` w obiekcie `SOURCES`. Nowy RSS to jedna linia:

    spider: () => rss("https://example.com/feed", "Nazwa", "ciekawostki"),

Kategorie: `newsy`, `mysli`, `ciekawostki`, `tech`. Po zmianie: na desktopie wystarczy odświeżyć stronę,
a dla telefonu trzeba zrobić `npm run apk`.

Feed jest skończony: obejrzane karty spadają na koniec (pamięta je 3 dni), co 60 kart pojawia się pauza,
a gdy nowe się skończą, strona po prostu to mówi.
