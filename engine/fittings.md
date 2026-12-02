# Fitting library

Wall and roof-pad nozzles are drawn from coaxial stacks in `scripts/ga_engine.js` (`stackFor`). Fittings are drawn exactly to scale; clash checks use real sizes.

| Type (`type`) | Coerco item | Sizes in library | Job fields | Drawn as |
| --- | --- | --- | --- | --- |
| `stub` | Extrusion welded HDPE stub flange, MT-EFS<OD> | OD 32, 40, 50, 56, 63, 75, 90, 110, 140, 160, 225, 250, 315 (DN100 = 110 OD, DN200 = 225 OD only) | `od`, `table` (D/E), `finish` (galv/stainless) | Black HDPE stub ~100mm off the wall, backing ring with AS 2129 bolt holes, collar, bore |
| `thread` | Extrusion welded BSP thread adapter (Acu-Tech male thread adapter) | OD 50 (1½"), 56 (2"), 63 (2"), 75 (2½"), 90 (3"), 110 (4") | `od`, `gender` (male/female) | Male: black HDPE spigot, collar, BSP male thread. Female: black HDPE spigot, larger ribbed body, stainless reinforcing ring at the mouth, internal BSP thread (per Bradyn's photo, 19/11/2026); female sizes assumed to follow the male HDPE-to-BSP table |
| `brass` | Tank flange (Metforge watermarked TF20-TF100), brass or 316 stainless (`"finish": "stainless"`) | 20, 25, 32, 40, 50, 65, 80, 100 | `size`, `finish` | Inside: flange + EPDM washer against the inside wall (hidden lines in the top view). Outside: fibre washer, backnut, body thread, male BSP end |
| `overflow` | PVC mesh overflow | 90 | `size` | Gasket, flange plate, mesh spigot (external part only) |
| `level_gauge` | TAL-10 Liquidator level gauge (Yaktek): SS crosshead screwed to the roof, 56mm OD PVC guide pipe (or 50mm square galv tube), top cap, sliding indicator with red band, counterweight inside, float on a cord through a 10-20mm roof hole; foot of the pipe stands on a flat round-ended HDPE plate (a little wider than the pipe, thin) Coerco extrusion welds straight out of the bottom of the side wall, screwed down | one size | `bearing` only (no height) | Guide pipe stands up past the side wall to the top of the roof rib; the crosshead lies level across the top of the rib from the top cap back towards the tank centre (as on the Flexi-N IT50000). Always on top of a rib, slightly off the rib centre (~150mm at the rim): the bearing snaps to the nearest rib-offset slot (`gauge_ribs` in model.json) and the move is noted. Pipe axis ~70mm off the wall from the base plate to the top cap; graduations; indicator at mid travel. If a slot clashes with a nozzle or the manhole the gauge goes to the next free slot |
| `lid` | Screw lid & ring (manhole), M1 | 455, 620 | `lid`, optional `vent_tag` | Fixed at the model's roof access; vent (100mm PVC cowl) in the lid when `vent_tag` is set |

Stub OD → backing flange DN follows the Acu-Tech HDPE catalogue 2026 (stub flange adapter and GMS Table D backing flange tables, catalogue pp. 134-137). Stub length and collar sizes aren't in the catalogue and are indicative. verify against the stub flange supplier's data when it arrives.

## Compensating plates (v2.0)

Welded fittings of 315 OD (DN300) and larger get a compensating plate (Gareth, 16/02/2026): no EXO code, noted on the drawing ("w/ COMPENSATING PLATE" in the schedule + a tank note), not drawn yet. Send plate dimensions to draw them.

## Not in the library yet (stop and ask)

- SAM-710 side access manhole (`type: "sam710"`, or SAM-710 in the code/description): needs min SG 1.5 + compensating plate. The engine stops until its dimensions, a photo and the EXO code are added.

- TAL-10 level gauge: pipe offset (~70mm), crosshead fixing (~300mm in from the rim), rib offset (~150mm) and base plate size read off install photos; rib positions per model need Bradyn's check (gauge_positions_check.png).
- Anything else: stop, tell the user what is missing, and ask for a photo, dimensions and the EXO stock code.

## Adding a fitting

Add a branch to `stack_for` returning `(stack, face, flange_radius)`: stack rows are `(t0, t1, radius, fill, stroke)` in mm from the wall; `face` can hold `holes`, `bore`, `mesh`, `threads`. Add the row above, test on a job, and render the PNG to check it in all four views.

## Tank flanges (type `brass`), v1.46

Drawn to the Metforge watermarked tank flange dimensions (Austworld catalogue p.70-71; TF80LF/TF100LF spec sheet):

| Size | Overall L | Flange OD (inside) | Backnut | Male (outside) | Female | Proud of wall |
|---|---|---|---|---|---|---|
| 20 | 58 | 47 | 34 | R3/4" | G1/2" | 36 |
| 25 | 60 | 58 | 42 | R1" | G3/4" | 38 |
| 32 | 70 | 65 | 50 | R1-1/4" | G1" | 47 |
| 40 | 72 | 74 | 56 | R1-1/2" | G1-1/4" | 48 |
| 50 | 75 | 88 | 69 | R2" | G1-1/2" | 51 |
| 65 | 78 | 110 | 90 | R2-1/2" | G2" | 54 |
| 80 | 88 | 124 | 101 | R3" | - | 62 |
| 100 | 96 | 156 | 130 | R4" | - | 69 |

The flange and black EPDM washer go on the INSIDE of the tank against the wall; the fibre washer and brass backnut tighten up on the outside. Placement clearances use the inside flange / EPDM washer OD. "Proud of wall" assumes a 10mm wall. `"finish": "stainless"` draws the same shape in stainless (Metforge TF..SS 316); stainless comes in 25, 32, 40 and 50mm only (the engine stops on any other size).
