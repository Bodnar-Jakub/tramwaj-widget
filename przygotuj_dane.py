#!/usr/bin/env python3
"""Przygotowuje plik polaczenia.json dla widgetu „Kiedy wyjść na tramwaj”.

Co robi:
  1. Znajduje na portalu Otwarte Dane Wrocław najnowsze pliki rozkładu GTFS MPK.
  2. Dla każdego dnia (dziś + DNI_DO_PRZODU) szuka wszystkich sensownych połączeń
     Kamiennogórska (18006) -> Most Grunwaldzki, bezpośrednio lub z 1 przesiadką
     (tramwaje i autobusy).
  3. Zapisuje wynik do polaczenia.json. Plan zajęć NIE trafia do tego pliku:
     zostaje tylko w widgecie na telefonie.

Użycie:
  python3 przygotuj_dane.py                      # pobierz rozkład i zapisz polaczenia.json
  python3 przygotuj_dane.py --gtfs KATALOG       # użyj już rozpakowanego GTFS (test)
  python3 przygotuj_dane.py --pokaz RRRRMMDD [HH:MM HH:MM] --gtfs KATALOG
"""
import argparse, csv, datetime as dt, io, json, math, re, sys, urllib.request, zipfile
from collections import defaultdict
from zoneinfo import ZoneInfo

# ===== KONFIGURACJA =====
START_CODES = {"18006"}                # Kamiennogórska (Ośrodek dla niewidomych), kierunek centrum
DEST_NAME = "Most Grunwaldzki"         # wszystkie słupki o tej nazwie
MIN_PRZESIADKA = 2 * 60                # s, minimalny czas na przesiadkę
MAX_PIESZO_M = 300                     # max odległość przejścia między słupkami przy przesiadce
PREDKOSC_PIESZO = 1.1                  # m/s
MAX_CZEKANIE = 40 * 60                 # s, dłużej na przesiadkę nie czekamy
OKNO = ("04:00", "23:59")              # w jakich godzinach szukać odjazdów
DNI_DO_PRZODU = 13
PORTAL = "https://open-data.cui.wroclaw.pl"
LISTA_PLIKOW = PORTAL + "/hdb/ft/6/"   # strona zbioru „Rozkład jazdy transportu publicznego”
ILE_PLIKOW = 3                         # ile najnowszych plików GTFS pobrać
STREFA = ZoneInfo("Europe/Warsaw")
# ========================

DNI = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]


def sek(t):
    h, m, s = map(int, t.split(":"))
    return h * 3600 + m * 60 + s


def hhmm(s):
    return f"{s // 3600:02d}:{s % 3600 // 60:02d}"


def odleglosc(a, b):
    lat = math.radians((a[0] + b[0]) / 2)
    return math.hypot((a[1] - b[1]) * 111320 * math.cos(lat), (a[0] - b[0]) * 110540)


class Feed:
    """Jeden plik GTFS (katalog albo ZIP w pamięci)."""

    def __init__(self, nazwa, katalog=None, zip_bytes=None):
        self.nazwa = nazwa
        self.katalog = katalog
        self.zip = zipfile.ZipFile(io.BytesIO(zip_bytes)) if zip_bytes else None

    def czytaj(self, plik):
        if self.zip:
            f = io.TextIOWrapper(self.zip.open(plik), encoding="utf-8-sig", newline="")
        else:
            f = open(f"{self.katalog}/{plik}", encoding="utf-8-sig", newline="")
        with f:
            yield from csv.DictReader(f)

    def serwisy(self, data):
        """Zbiór service_id aktywnych w dniu data (date)."""
        ds, nazwa = data.strftime("%Y%m%d"), DNI[data.weekday()]
        akt = {r["service_id"] for r in self.czytaj("calendar.txt")
               if r[nazwa] == "1" and r["start_date"] <= ds <= r["end_date"]}
        for r in self.czytaj("calendar_dates.txt"):
            if r["date"] == ds:
                (akt.add if r["exception_type"] == "1" else akt.discard)(r["service_id"])
        return akt

    def zakres(self):
        d = [(r["start_date"], r["end_date"]) for r in self.czytaj("calendar.txt")]
        return min(a for a, _ in d), max(b for _, b in d)


def polaczenia(feed, akt, od=OKNO[0], do=OKNO[1]):
    """Lista połączeń dla zbioru aktywnych serwisów. Każde połączenie to słownik."""
    stops = {r["stop_id"]: r for r in feed.czytaj("stops.txt")}
    pos = {k: (float(v["stop_lat"]), float(v["stop_lon"])) for k, v in stops.items()}
    linia = {r["route_id"]: r["route_short_name"] for r in feed.czytaj("routes.txt")}
    trips = {r["trip_id"]: linia[r["route_id"]] for r in feed.czytaj("trips.txt") if r["service_id"] in akt}
    st = defaultdict(list)
    for r in feed.czytaj("stop_times.txt"):
        if r["trip_id"] in trips:
            st[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"], sek(r["arrival_time"]), sek(r["departure_time"])))
    for v in st.values():
        v.sort()

    start = {k for k, v in stops.items() if v["stop_code"] in START_CODES}
    dest = {k for k, v in stops.items() if v["stop_name"] == DEST_NAME}
    if not start or not dest:
        raise SystemExit(f"Nie znaleziono przystanków w {feed.nazwa}: start={start} cel={dest}")

    # Przejścia piesze między pobliskimi słupkami
    siatka = defaultdict(list)
    for k, p in pos.items():
        siatka[(round(p[0], 2), round(p[1], 2))].append(k)
    walk = defaultdict(list)
    for k, p in pos.items():
        walk[k].append((k, MIN_PRZESIADKA))
        c = (round(p[0], 2), round(p[1], 2))
        for a in (-0.01, 0, 0.01):
            for b in (-0.01, 0, 0.01):
                for k2 in siatka.get((round(c[0] + a, 2), round(c[1] + b, 2)), []):
                    if k2 != k and (d := odleglosc(p, pos[k2])) <= MAX_PIESZO_M:
                        walk[k].append((k2, MIN_PRZESIADKA + int(d / PREDKOSC_PIESZO)))

    odjazdy = defaultdict(list)
    for t, seq in st.items():
        for i, (_, s, _a, dep) in enumerate(seq):
            odjazdy[s].append((dep, t, i))
    for v in odjazdy.values():
        v.sort()

    od_s, do_s = sek(od + ":00"), sek(do + ":00")
    wyniki = []
    for t, seq in st.items():
        for i, (_, s, _a, dep) in enumerate(seq):
            if s not in start or not (od_s <= dep <= do_s):
                continue
            for _, s2, a2, _d in seq[i + 1:]:
                if s2 in dest:
                    wyniki.append(dict(odjazd=dep, przyjazd=a2, l1=trips[t]))
                    break
            best = None
            for _, s1, a1, _d in seq[i + 1:]:
                if s1 in dest:
                    break
                for s1b, w in walk[s1]:
                    for dep2, t2, j in odjazdy.get(s1b, []):
                        if dep2 < a1 + w:
                            continue
                        if dep2 > a1 + w + MAX_CZEKANIE:
                            break
                        if trips[t2] == trips[t]:
                            continue
                        for _, s3, a3, _d3 in st[t2][j + 1:]:
                            if s3 in dest:
                                if best is None or (a3, dep2 - a1) < (best["przyjazd"], best["odj2"] - best["przyj1"]):
                                    best = dict(odjazd=dep, przyjazd=a3, l1=trips[t], przes=stops[s1]["stop_name"],
                                                przyj1=a1, l2=trips[t2], odj2=dep2)
                                break
            if best:
                wyniki.append(best)

    # Zostaw tylko połączenia, których nic nie „bije” (późniejszy odjazd i nie późniejszy przyjazd)
    wyniki.sort(key=lambda r: (r["odjazd"], r["przyjazd"]))
    dobre, najlepszy_przyjazd = [], math.inf
    for r in reversed(wyniki):
        if r["przyjazd"] < najlepszy_przyjazd:
            dobre.append(r)
            najlepszy_przyjazd = r["przyjazd"]
    return dobre[::-1]


def pobierz(url):
    req = urllib.request.Request(url, headers={"User-Agent": "tramwaj-widget/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def najnowsze_feedy():
    html = pobierz(LISTA_PLIKOW).decode("utf-8")
    pozycje = re.findall(r"(OtwartyWroclaw_rozklad_jazdy_GTFS_(\d{8})).*?/hdb/download/(\d+)/", html, re.S)
    widziane, feedy = set(), []
    for nazwa, data, ident in pozycje:
        if nazwa in widziane:
            continue
        widziane.add(nazwa)
        feedy.append((dt.datetime.strptime(data, "%d%m%Y").date(), nazwa, f"{PORTAL}/hdb/download/{ident}/"))
    feedy.sort(reverse=True)
    return feedy[:ILE_PLIKOW]


def zbuduj(feedy, dzis):
    """feedy: lista (data_od, Feed) od najnowszego. Zwraca słownik do zapisu w JSON."""
    dni, przyblizone, zrodla = {}, [], set()
    cache = {}
    for n in range(DNI_DO_PRZODU + 1):
        data = dzis + dt.timedelta(days=n)
        wybor = None
        for data_od, f in feedy:                     # najnowszy plik, który obejmuje ten dzień
            if data_od <= data and (akt := f.serwisy(data)):
                wybor = (f, akt, False)
                break
        if not wybor:                                # brak rozkładu: ten sam dzień tygodnia z najnowszego pliku
            f = feedy[0][1]
            a, _b = f.zakres()
            d = dt.datetime.strptime(a, "%Y%m%d").date()
            while d.weekday() != data.weekday():
                d += dt.timedelta(days=1)
            wybor = (f, f.serwisy(d), True)
        f, akt, przybl = wybor
        klucz = (f.nazwa, frozenset(akt))
        if klucz not in cache:
            cache[klucz] = polaczenia(f, akt)
        ds = data.strftime("%Y%m%d")
        dni[ds] = [[r["odjazd"] // 60, r["przyjazd"] // 60, r["l1"], r.get("przes"), r.get("l2"),
                    r["odj2"] // 60 if "odj2" in r else None] for r in cache[klucz]]
        zrodla.add(f.nazwa)
        if przybl:
            przyblizone.append(ds)
    return {
        "wygenerowano": dt.datetime.now(STREFA).isoformat(timespec="minutes"),
        "zrodla": sorted(zrodla),
        "opis": "dni[RRRRMMDD] = [odjazd_min, przyjazd_min, linia1, przesiadka, linia2, odjazd2_min]; minuty od północy",
        "przyblizone": przyblizone,
        "dni": dni,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--gtfs", help="rozpakowany katalog GTFS zamiast pobierania")
    ap.add_argument("--pokaz", nargs="+", help="RRRRMMDD [HH:MM HH:MM]: wypisz połączenia dla dnia")
    ap.add_argument("--dzis", help="udawana data początkowa RRRRMMDD (test)")
    ap.add_argument("--wyjscie", default="polaczenia.json")
    a = ap.parse_args()

    if a.gtfs:
        f = Feed("lokalny", katalog=a.gtfs)
        feedy = [(dt.datetime.strptime(f.zakres()[0], "%Y%m%d").date(), f)]
    else:
        feedy = []
        for data_od, nazwa, url in najnowsze_feedy():
            print("Pobieram", nazwa, file=sys.stderr)
            feedy.append((data_od, Feed(nazwa, zip_bytes=pobierz(url))))

    if a.pokaz:
        data = dt.datetime.strptime(a.pokaz[0], "%Y%m%d").date()
        od, do = (a.pokaz[1], a.pokaz[2]) if len(a.pokaz) > 2 else OKNO
        for r in polaczenia(feedy[0][1], feedy[0][1].serwisy(data), od, do):
            if r.get("przes"):
                print(f"{hhmm(r['odjazd'])} linia {r['l1']:>3} -> {r['przes']} {hhmm(r['przyj1'])} | "
                      f"linia {r['l2']:>3} {hhmm(r['odj2'])} -> Most Grunwaldzki {hhmm(r['przyjazd'])}")
            else:
                print(f"{hhmm(r['odjazd'])} linia {r['l1']:>3} bezpośrednio -> {hhmm(r['przyjazd'])}")
        return

    dzis = dt.datetime.strptime(a.dzis, "%Y%m%d").date() if a.dzis else dt.datetime.now(STREFA).date()
    wynik = zbuduj(feedy, dzis)
    with open(a.wyjscie, "w", encoding="utf-8") as fh:
        json.dump(wynik, fh, ensure_ascii=False, separators=(",", ":"))
    n = sum(len(v) for v in wynik["dni"].values())
    print(f"Zapisano {a.wyjscie}: {len(wynik['dni'])} dni, {n} połączeń, przybliżone: {wynik['przyblizone']}", file=sys.stderr)


if __name__ == "__main__":
    main()
