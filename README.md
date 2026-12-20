# Tramwaj widget

Widget na iPhone'a (aplikacja [Scriptable](https://scriptable.app)), który pokazuje, kiedy wyjść z domu,
żeby zdążyć komunikacją MPK Wrocław z przystanku **Kamiennogórska (Ośrodek dla niewidomych)**
na **Most Grunwaldzki**, z przesiadką, przed zajęciami na uczelni.

## Pliki

| Plik | Co robi |
|---|---|
| `przygotuj_dane.py` | Pobiera najnowszy rozkład GTFS MPK z portalu Otwarte Dane Wrocław i liczy wszystkie połączenia (bezpośrednie i z 1 przesiadką) na 14 dni. |
| `polaczenia.json` | Wynik skryptu. Widget pobiera go z `raw.githubusercontent.com`. |
| `.github/workflows/odswiez-dane.yml` | GitHub Actions uruchamia skrypt codziennie w nocy i zapisuje nowy `polaczenia.json`. |
| `Tramwaj.js` | Kod widgetu dla Scriptable (szablon bez planu zajęć; plan wpisuje się tylko w kopii na telefonie). |

## Ręczne odświeżenie danych

Zakładka **Actions** → **Odśwież połączenia** → **Run workflow**.

Dane rozkładu: Otwarte Dane Wrocław, licencja CC0 1.0.
