// Widget „Kiedy wyjść na tramwaj” — Scriptable (iPhone)
// Pokazuje, kiedy wyjść z domu, żeby zdążyć na zajęcia.
// Zmieniaj tylko sekcję KONFIGURACJA. Resztę zostaw bez zmian.

// ==================== KONFIGURACJA ====================

// Skąd widget pobiera plik z połączeniami (przygotowywany automatycznie co dzień).
const ADRES_DANYCH = "https://raw.githubusercontent.com/Bodnar-Jakub/tramwaj-widget/main/polaczenia.json"

const DOJSCIE_NA_PRZYSTANEK = 11            // min, z domu na Kamiennogórską
const DOJSCIE_DO_BUDYNKU = { "C-13": 6, "C-19": 5 } // min, z Mostu Grunwaldzkiego
const BUFOR = 0                              // min zapasu
const PROG_ZAJEC = 15                        // min od początku zajęć, po których widget przechodzi na kolejne

// Semestry: daty zajęć i plan. dzien: 1 = poniedziałek ... 5 = piątek
// W nowym semestrze wpisz plan do PLAN_LETNI (albo dodaj kolejny semestr).
const PLAN_ZIMOWY = [
  // Przykład (plan zajęć trzymaj tylko w kopii na telefonie):
  // { dzien: 1, start: "9:15", nazwa: "Analiza W", budynek: "C-13" },
]
const PLAN_LETNI = [
  // tu wpisz plan na semestr letni, w tym samym formacie co wyżej
]
const SEMESTRY = [
  { od: "2026-10-02", do: "2027-02-03", plan: PLAN_ZIMOWY },
  { od: "2027-03-01", do: "2027-06-25", plan: PLAN_LETNI },
]

// Dni bez zajęć (kalendarz akademicki 2026/2027): daty "RRRR-MM-DD" albo zakresy ["od", "do"]
const WOLNE = [
  // semestr zimowy
  "2026-11-02", "2026-11-11", "2026-11-16",
  ["2026-12-21", "2027-01-01"],   // przerwa świąteczna
  "2027-01-06",
  // semestr letni
  ["2027-03-25", "2027-03-30"],   // Wielkanoc
  "2027-04-16", "2027-05-03", "2027-05-19", "2027-05-20", "2027-05-27", "2027-05-28",
]

// Dni, w które obowiązuje plan z innego dnia tygodnia (1 = pon ... 5 = pt)
const ZAMIANY = {
  "2026-11-13": 3,  // piątek wg planu środy
  "2026-11-17": 1,  // wtorek wg planu poniedziałku
  "2027-04-14": 5,  // środa wg planu piątku
  "2027-05-18": 4,  // wtorek wg planu czwartku
}

// Co otworzyć po stuknięciu w widget (Jakdojade: Kamiennogórska -> Most Grunwaldzki)
const LINK_PO_STUKNIECIU = "https://jakdojade.pl/wroclaw/Kamiennog%C3%B3rska%20(O%C5%9Brodek%20dla%20niewidomych)/Most%20Grunwaldzki?fc=51.142601:16.899757&ft=STOP_GROUP&tc=51.11015:17.0552&tt=STOP_GROUP&fsc=MPK_WROCLAW-KAMIENNOGORSKA_OSRODEK_DLA_NIEWIDOMYCH&tsc=MPK_WROCLAW-MOST_GRUNWALDZKI&routes=true"

// ================== KONIEC KONFIGURACJI ==================

const MIN = 60 * 1000

function dataKlucz(d) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`
}
function dataISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
function godz(d) {
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`
}
function oMinucie(dzien, minuty) {
  const d = new Date(dzien.getFullYear(), dzien.getMonth(), dzien.getDate())
  d.setMinutes(minuty)
  return d
}
function jestWolne(d) {
  const s = dataISO(d)
  return WOLNE.some(w => Array.isArray(w) ? (s >= w[0] && s <= w[1]) : s === w)
}
function minutyZ(tekst) {
  const [h, m] = tekst.split(":").map(Number)
  return h * 60 + m
}
const NAZWY_DNI = ["niedz.", "pon.", "wt.", "śr.", "czw.", "pt.", "sob."]

// Kolejne zajęcia, od których początku nie minęło PROG_ZAJEC minut (najbliższe pierwsze)
function kolejneZajecia(teraz, ile = 30) {
  const wynik = []
  for (let n = 0; n <= 45 && wynik.length < ile; n++) {
    const dzien = new Date(teraz.getFullYear(), teraz.getMonth(), teraz.getDate() + n)
    const iso = dataISO(dzien)
    const semestr = SEMESTRY.find(x => iso >= x.od && iso <= x.do)
    if (!semestr || jestWolne(dzien)) continue
    const dzienPlanu = ZAMIANY[iso] ?? dzien.getDay()
    const zajecia = semestr.plan.filter(z => z.dzien === dzienPlanu)
      .sort((a, b) => minutyZ(a.start) - minutyZ(b.start))
    for (const z of zajecia) {
      const start = oMinucie(dzien, minutyZ(z.start))
      if (teraz < new Date(start.getTime() + PROG_ZAJEC * MIN)) wynik.push({ ...z, dzien, startData: start })
    }
  }
  return wynik
}

// Połączenia na dany dzień. Gdy brak dnia w pliku: ten sam dzień tygodnia z innego dnia (przybliżenie).
// (Rozkład MPK zależy od prawdziwego dnia tygodnia, nie od zamiany planu na uczelni.)
function polaczeniaNaDzien(dane, dzien) {
  const k = dataKlucz(dzien)
  if (dane.dni[k]) return { lista: dane.dni[k], przyblizone: (dane.przyblizone || []).includes(k) }
  const zast = Object.keys(dane.dni).sort().reverse().find(x => {
    const d = new Date(+x.slice(0, 4), +x.slice(4, 6) - 1, +x.slice(6))
    return d.getDay() === dzien.getDay()
  })
  return zast ? { lista: dane.dni[zast], przyblizone: true } : { lista: [], przyblizone: true }
}

function opisz(p, dzien) {
  const [odj, przyj, l1, przes, l2, odj2] = p
  return {
    odjazd: oMinucie(dzien, odj),
    przyjazd: oMinucie(dzien, przyj),
    wyjscie: oMinucie(dzien, odj - DOJSCIE_NA_PRZYSTANEK),
    trasa: przes ? `${l1} → ${skroc(przes)} → ${l2} (${godz(oMinucie(dzien, odj2))})` : `${l1} bezpośrednio`,
    linie: przes ? `${l1} + ${l2}` : `${l1}`,
    l1, l2, przes: przes ? skroc(przes) : null, odj2: przes ? oMinucie(dzien, odj2) : null,
  }
}
function skroc(nazwa) {
  return nazwa.replace(/\s*\(.*\)/, "").replace(/\s+\d\d$/, "")
    .toLowerCase().replace(/(^|[\s.-])\S/g, s => s.toUpperCase())
}

// Główne obliczenie. Zwraca opis tego, co pokazać.
function oblicz(dane, teraz) {
  const lista = kolejneZajecia(teraz)
  if (!lista.length) return { tryb: "wolne" }
  for (const z of lista) {
    const w = obliczDla(dane, teraz, z)
    // Jeśli i tak dotarłbym po progu PROG_ZAJEC, nie ma sensu jechać: pokaż kolejne zajęcia
    if (w.tryb === "spoznienie" && w.spoznienie > PROG_ZAJEC - BUFOR) continue
    if (w.tryb === "brak" && z !== lista[lista.length - 1]) continue
    return w
  }
  return { tryb: "wolne" }
}

function obliczDla(dane, teraz, z) {
  const dojscie = DOJSCIE_DO_BUDYNKU[z.budynek] ?? 6
  const naMoscie = new Date(z.startData.getTime() - (dojscie + BUFOR) * MIN)
  const { lista, przyblizone } = polaczeniaNaDzien(dane, z.dzien)
  const pol = lista.map(p => opisz(p, z.dzien))

  const naCzas = pol.filter(p => p.przyjazd <= naMoscie)
  const glowne = naCzas[naCzas.length - 1]
  const zapas = naCzas[naCzas.length - 2]
  const wynik = { zajecia: z, naMoscie, przyblizone }

  if (glowne && glowne.wyjscie >= teraz) {
    return { ...wynik, tryb: "zdazysz", pol: glowne, zapas }
  }
  // Spóźnienie: najszybsze połączenie, na które jeszcze zdążę wyjść
  const mozliwe = pol.find(p => p.wyjscie >= teraz)
  if (!mozliwe) return { ...wynik, tryb: "brak" }
  return { ...wynik, tryb: "spoznienie", pol: mozliwe, spoznienie: Math.round((mozliwe.przyjazd - naMoscie) / MIN) }
}

// Kiedy widget powinien się odświeżyć
function nastepneOdswiezenie(w, teraz) {
  const kandydaci = [new Date(teraz.getTime() + 15 * MIN)]
  if (w.pol) kandydaci.push(new Date(w.pol.wyjscie.getTime() + 30 * 1000))
  if (w.zajecia) kandydaci.push(new Date(w.zajecia.startData.getTime() + PROG_ZAJEC * MIN + 30 * 1000))
  return new Date(Math.min(...kandydaci.filter(d => d > teraz).map(d => d.getTime())))
}

// ---------- dane: pobieranie i pamięć podręczna ----------
async function wczytajDane() {
  const fm = FileManager.local()
  const plik = fm.joinPath(fm.documentsDirectory(), "tramwaj_polaczenia.json")
  let dane = null, offline = false
  try {
    const req = new Request(ADRES_DANYCH)
    req.timeoutInterval = 10
    dane = await req.loadJSON()
    if (!dane || !dane.dni) throw new Error("zły plik")
    fm.writeString(plik, JSON.stringify(dane))
  } catch (e) {
    offline = true
    if (fm.fileExists(plik)) dane = JSON.parse(fm.readString(plik))
  }
  return { dane, offline }
}

// ---------- wygląd ----------
const KOLORY = {
  zielony: new Color("#1E7F3C"), zolty: new Color("#B7791F"), czerwony: new Color("#B42318"),
  szary: new Color("#3A3A3C"),
}

function zbudujWidget(w, info, rozmiar) {
  const widget = new ListWidget()
  widget.url = LINK_PO_STUKNIECIU
  widget.setPadding(12, 14, 10, 14)
  const maly = rozmiar === "small"
  const teraz = new Date()
  const tekst = (gdzie, t, rozm, gruby = false, alfa = 1) => {
    const x = gdzie.addText(t)
    x.font = gruby ? Font.boldSystemFont(rozm) : Font.systemFont(rozm)
    x.textColor = new Color("#FFFFFF", alfa)
    x.minimumScaleFactor = 0.6
    x.lineLimit = 1
    return x
  }

  if (!info.dane) {
    widget.backgroundColor = KOLORY.szary
    tekst(widget, "Brak danych", 18, true)
    tekst(widget, "Sprawdź internet i adres pliku.", 11, false, 0.8)
    return widget
  }
  if (w.tryb === "wolne") {
    widget.backgroundColor = KOLORY.zielony
    tekst(widget, "Wolne 🎉", 22, true)
    tekst(widget, "Brak zajęć w najbliższym czasie.", 11, false, 0.8)
    return widget
  }

  const z = w.zajecia
  const dzis = dataKlucz(z.dzien) === dataKlucz(teraz)
  const doWyjscia = w.pol ? (w.pol.wyjscie - teraz) / MIN : 0

  // Górna część: po lewej „kiedy wyjść”, po prawej plan podróży (w małym widgecie jedno pod drugim)
  const gora = widget.addStack()
  gora.layoutHorizontally()
  gora.centerAlignContent()
  const lewa = gora.addStack()
  lewa.layoutVertically()

  if (w.tryb === "brak") {
    widget.backgroundColor = KOLORY.szary
    tekst(lewa, "Brak", 22, true)
    tekst(lewa, "połączenia", 13, true)
  } else if (!dzis) {
    widget.backgroundColor = KOLORY.zielony
    const jutro = new Date(teraz.getFullYear(), teraz.getMonth(), teraz.getDate() + 1)
    const kiedy = dataKlucz(z.dzien) === dataKlucz(jutro) ? "Jutro"
      : `${NAZWY_DNI[z.dzien.getDay()]} ${z.dzien.getDate()}.${String(z.dzien.getMonth() + 1).padStart(2, "0")}`
    tekst(lewa, `${kiedy} wyjdź o`, 12, false, 0.85)
    tekst(lewa, godz(w.pol.wyjscie), 34, true)
  } else if (w.tryb === "spoznienie") {
    widget.backgroundColor = KOLORY.czerwony
    tekst(lewa, "Wyjdź o", 12, false, 0.85)
    tekst(lewa, godz(w.pol.wyjscie), 34, true)
    tekst(lewa, `spóźnisz ~${w.spoznienie} min`, 12, true)
  } else {
    widget.backgroundColor = doWyjscia > 10 ? KOLORY.zielony : doWyjscia > 3 ? KOLORY.zolty : KOLORY.czerwony
    if (doWyjscia > 90) {
      tekst(lewa, "Wyjdź o", 12, false, 0.85)
      tekst(lewa, godz(w.pol.wyjscie), 34, true)
    } else {
      tekst(lewa, `Wyjdź za (o ${godz(w.pol.wyjscie)})`, 12, false, 0.85)
      const d = lewa.addDate(w.pol.wyjscie)
      d.applyTimerStyle()
      d.font = Font.boldMonospacedSystemFont(34)
      d.textColor = Color.white()
      d.minimumScaleFactor = 0.6
    }
  }

  // Plan podróży: godzina + co się dzieje
  if (w.pol) {
    let plan
    if (maly) {
      widget.addSpacer(4)
      plan = widget.addStack()
    } else {
      gora.addSpacer(16)
      plan = gora.addStack()
    }
    plan.layoutVertically()
    const krok = (godzina, co) => {
      const wiersz = plan.addStack()
      wiersz.centerAlignContent()
      const g = wiersz.addText(godzina)
      g.font = Font.boldMonospacedSystemFont(maly ? 12 : 15)
      g.textColor = Color.white()
      wiersz.addSpacer(6)
      const c = wiersz.addText(co)
      c.font = Font.systemFont(maly ? 12 : 15)
      c.textColor = new Color("#FFFFFF", 0.92)
      c.lineLimit = 1
      c.minimumScaleFactor = 0.6
      plan.addSpacer(maly ? 2 : 5)
    }
    const p = w.pol
    krok(godz(p.odjazd), `linia ${p.l1}`)
    if (p.przes) krok(godz(p.odj2), maly ? `${p.l2} ${p.przes}` : `przesiadka ${p.l2} ${p.przes}`)
    krok(godz(p.przyjazd), "przyjazd")
  }

  widget.addSpacer()
  tekst(widget, `${z.nazwa} • ${z.start} • ${z.budynek}`, 11, false, 0.9)
  const uwagi = []
  if (w.przyblizone) uwagi.push("rozkład przybliżony")
  if (info.offline) uwagi.push("offline")
  if (!maly && w.zapas) uwagi.push(`zapas: wyjście ${godz(w.zapas.wyjscie)}`)
  tekst(widget, uwagi.length ? uwagi.join(" • ") : `wg rozkładu • ${godz(teraz)}`, 9, false, 0.65)

  widget.refreshAfterDate = nastepneOdswiezenie(w, teraz)
  return widget
}

// ---------- uruchomienie (tylko w Scriptable) ----------
if (typeof ListWidget !== "undefined") {
  const info = await wczytajDane()
  const w = info.dane ? oblicz(info.dane, new Date()) : {}
  const rozmiar = config.widgetFamily || "medium"
  const widget = zbudujWidget(w, info, rozmiar)
  if (config.runsInWidget) {
    Script.setWidget(widget)
  } else {
    await widget.presentMedium()
  }
  Script.complete()
} else if (typeof module !== "undefined") {
  module.exports = { oblicz, kolejneZajecia, polaczeniaNaDzien }
}
