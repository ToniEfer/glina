# Glina

Rzeźbienie 3D w przeglądarce: pędzle w stylu ZBrusha, nawigacja jak w Cinema 4D, obsługa nacisku pióra.

**Uruchom:** https://toniefer.github.io/glina/ (Chrome, Mac, PC lub telefon). Możesz też pobrać `index.html` i otworzyć go bez internetu.

To prototyp. Modele pozostają na Twoim komputerze i nie są nigdzie wysyłane.

## Najważniejsze skróty

| Klawisz | Działanie |
|---|---|
| 1, 2, 3 + pociągnięcie | przesuń, zoom, obrót |
| B, potem litera | wybór pędzla |
| Shift / Alt / Ctrl | wygładź / odwróć pędzel / maskuj |
| S, U, O + ruch | rozmiar, siła, twardość |
| X, I | symetria, odwrotność (wypukłe / wklęsłe) |
| Alt | chwilowa odwrotność |
| Boczny przycisk pióra | przesuwanie widoku |
| Ctrl+D / Ctrl+R | Divide / Remesh |
| Ctrl+Z / Shift+Ctrl+Z | cofnij / ponów |
| F1, F2, F3, F4 | perspektywa, góra, prawo, przód |
| F5 albo 4, środkowy klik | cztery okna i z powrotem |
| F | pełny ekran |
| Ctrl+S / Ctrl+O | zapisz / otwórz |

Na Macu działa też Cmd.

## Telefon

Na telefonie układ upraszcza się sam: pędzle i panel wysuwają się z dołu, a rozmiar i siła to dwa pionowe suwaki. Układ można też wybrać ręcznie w ustawieniach (Layout).

| Gest | Działanie |
|---|---|
| Palec na modelu | rzeźbi |
| Palec obok modelu | obraca widok |
| Dwa palce | przesuwają i powiększają |
| Stuknięcie dwoma / trzema palcami | cofnij / ponów |
| Ikona obrotu | palec obraca także na modelu |
| Rysik | rzeźbi, a palce tylko obracają |

## Możliwości

- wczytywanie: OBJ, FBX, STL, PLY, GLB, glTF, 3MF; zapis: OBJ, STL, PLY, GLB, w oryginalnej skali
- interfejs po angielsku i po polsku (ustawienia w prawym górnym rogu)
- 13 pędzli, maska i własne pędzle (tekstura z obrazu, rysowany profil, stempel), eksport do PNG
- pędzle maski: miękki, twardy, spray, tekstury, rozmycie, lasso, prostokąt i własne; krycie maski na ekranie, zapisywanie i przywracanie masek
- cztery okna naraz (Perspective, Top, Right, Front), World Axis i Workplane
- własna tekstura na modelu (offset, length, obrót, 5 projekcji) i na podłodze, cień z ustawieniami
- modele do 5 mln ścian

## Wacom na Windows

Jeśli panel „Pióro” pokazuje „Mysz”, włącz „Użyj Windows Ink” w ustawieniach tabletu i odśwież stronę.

## Kod

Źródła są w `src/`, tekstury w `assets/`. `python3 build.py` składa je w `index.html`, a `node src/test.js` uruchamia testy silnika.
