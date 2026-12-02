# Model data

Each model is one pack, `models/<MODEL>.gapack` (gzip; built by the toolkit's engine/make_packs.py from models-src/<MODEL>/), holding `model.json` plus geometry extracted from the model's GA_002 vector PDF (or STEP), stored at 0.25mm resolution:

- `top.npy`, `e0.npy`, `e90.npy`, `e180.npy`, `e270.npy`: line segments `[x1, z1, x2, z2]` in tank mm (top view: x east, y north).
- `sky.npy`: roof skyline `[x, z]` for the tank tint and roof nozzles.
- `iso.png`: Mist Green isometric render (recoloured to the job colour by the script).

model.json fields: `R`, `z_wall`, `z_flat`, `z_tot`, `z_tot_nozzle` (roof pad nozzle CL), `roof_r`, `roof_z`, `roof_access` (manhole bearing), `pads` (roof flat pad bearings), `iso_size`, `base_dwg`, `rsa_stamp`, `std_lid`, `desc_line`, `title`, `tb_title`, `min_edge_base`/`min_edge_top` (flange clearance warnings), `e270_source`.

| Model | Ø | Wall | Flat | Total | Roof access | Roof pads | Views from | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| IT50000 | 4575 | 2865 | 3175 | 3400 | 30° | 0/90/180/270 | GA PDF; 270 = 180 (roof repeats every 90°) | Ready |
| IT32000 | 3890 | 2416 | 2526 | 3058 | 0° | 180 + k x 51.43° | GA PDF; 270 from STEP | Ready (SG 1.2, 1.3 only) |
| IT25000 | 3825 | 2080 | 2365 | 2640 | 33° | 0/90/180/270 | GA PDF; 270 = 180 (symmetry checked) | Ready |
| IT14000 | 2540 | 2760 | 2972 | 3200 | 324° | 0/90/180/270 | STEP (all views; PDF line work incomplete) | Ready |
| IT10500 | 2540 | 2090 | 2290 | 2500 | 330° | 0/90/180/270 | GA PDF (thick + thin line groups); 270 = 180 (symmetry checked) | Ready |
| IT13500 | 3005 | 1870 | 1765 | 2360 | 0.0° | 75.3, 165.3, 345.3 | GA PDF; three elevations (no 270) | Ready |
| IT9500 | 2600 | 1775 | 1675 | 2150 | 17.6° | 90, 180 | GA PDF; three elevations (no 270) | Ready |
| IT9000S | 2950 | 1350 | 1245 | 1825 | 13.0° | 90, 180 | GA PDF; three elevations (no 270) | Ready |
| IT9000 | 2435 | 2070 | 1965 | 2415 | 351.4° | 90, 180 | GA PDF; three elevations (no 270) | Ready |
| IT5300 | 1800 | 2025 | 2180 | 2360 | 45.0° | 0, 90, 180, 270 | GA PDF; 270 = 180 | Ready |
| IT4500S | 2420 | 1050 | 930 | 1360 | 351.0° | 80, 180 | GA PDF; three elevations (no 270) | Ready |
| IT4500 | 1850 | 1805 | 1725 | 2100 | 18.4° | 90, 180 | GA PDF; three elevations (no 270) | Ready |
| IT2500S | 1850 | 930 | 820 | 1250 | 32.0° | 90, 180 | GA PDF; three elevations (no 270) | Ready |
| IT2500 | 1350 | 1770 | 1670 | 2030 | 13.0° | 90, 180 | GA PDF; three elevations (no 270) | Ready |
| IT1000 | 1000 | 1335 | 1240 | 1565 | 0.0° | 90, 180 | GA PDF; 270 = 180 | Ready |
| IT22500 | 3550 | 2305 | 2225 (wall pads) | 2814 | 4° | wall pads 90/180 at 2225, 180 at 450 | GA PDF; three elevations only (no 270) | Ready |

Roof access (`roof_access`, `roof_r`) = centre of the manhole boss's own concentric circles in the top-view line work (`model-tools/find_manhole.py`), not an estimate: IT50000 30°/1731, IT32000 0°/1470, IT25000 30°/1436, IT14000 330°/822, IT22500 7°/1332. Boss height `roof_z` from the elevations. For every new model, zoom into the test drawing's top view and check the lid is concentric with the boss, and that it sits on the boss in all four elevations.

## Adding a model

Needs the model's GA PDF from Product Hub (the file named GA_002 holds clean line work), plus a STEP export if the roof doesn't repeat every 90° or mirror about 0-180 (x_t can't be read). Build tools live in the build toolkit (`model-tools/`, not part of the skill): `extract.py` (PDF views), `hlr.py` + `norm.py` (STEP views via cadquery-ocp, smooth edges on), `symtest.py` (plan symmetry), `iso.py` (Mist Green isometric from the GA render), `make_models.py` (worked example). Then run a test job and check all four views, the lid on the boss, and the stamp.

## Outstanding (v1.0)

- GA PDFs (and STEP where needed) for the rest of the IT range, rainwater and other ranges.
- Photos and dimensions: thread adapters, TAL-10 level gauge; stub flange supplier data; EXO fitting code export; fitting STEP files from Engineering if possible.
- Confirm colour suffixes other than MSG. RSA stamp: whole IT range (confirmed); other ranges to confirm.
- Engineering's DriveWorks project: awaiting Gareth's confirmation that this doesn't conflict.

Level gauge ribs (`gauge_ribs`, Bradyn's markup 19/11/2026): IT50000/IT25000/IT14000/IT10500 the raised pad blocks at 0/90/180/270; IT32000 the wide roof beams at 180 + k x 51.43°; IT22500 the wide roof beams at 42.9 + k x 72°. Never the narrow beams. The gauge goes either side of the rib centre.

## Synced from the app (v1.50, 29/11/2026)

The packs in `models/` are copied from the Coerco GA Drawings app: IT1000-IT50000 (16), RT1000-RT32000 (11), JRR5300-JRR50000 (5), ITS800/1500/3000, RTS800/1500/3000, ITCB5000GT/RT, ITCB9000GT/RT, ITCB16500RT, ITCB27000FT/RT, ITCC5000/9000/27000. Iso cameras live in each pack's model.json (cone tanks: `iso_cams` in assets/app_models.json). New models are added in the app first, then copied across.

## Industrial slimlines (ITS800, ITS1500, ITS3000) - v1.47

Derived packs on the RTS mouldings (dimensions on the ITS GA_001 drawings, Aug 2026, match RTS800/1500/3000 exactly): `base` RTS800/RTS1500/RTS3000, `range` "ITS", not water tanks, so SG 1.2/1.3/1.5 and extrusion welded fittings are allowed. Weights (kg): ITS800 60/65/75, ITS1500 90/97.5/112.5, ITS3000 174/188.5/217.5 at SG 1.2/1.3/1.5. The GA shows a bare tank, so there's no standard fitout - start `fittings` empty. Lids as RTS (355mm on ITS800, 350mm on ITS1500/3000); ITS3000 has the second boss at 270°. Use the industrial notes (AS 4766:2020, Region D wind). Part number e.g. ITS30001.2-BEI.


## Cone base tanks (ITCB, ITCC) - v1.48

Full packs built from each model's GA_001 (vector line work per sheet; scale from the diameter: 5000 1820mm, 9000 2420mm, 16500 2955mm, 27000 3950mm; manhole stripped; isometric cut from each sheet's render with its own source colour `iso_src`). Arrays `top/e0/e90/e180` = bare tank; `_g` = in the on-ground frame; `_r` = in the raised frame. `stands` gives each frame's code, weight, height and `lift` (tank base above ground: 0 on ground; raised 5000 295, 9000 360, 16500 425, 27000 ~560).

| Model | Top | Cone (z_cone) | Wall | Tank | Frames |
|---|---|---|---|---|---|
| ITCB5000GT | open with weir | 860 | 2610 | 2620 | S-G 934 (99kg), S-R 1229 (135kg) |
| ITCB5000RT | closed roof, 455 lid | 860 | 2610 | 2955 | S-G, S-R |
| ITCB9000GT | open with weir | 740 | 2720 | 2723 | S-G 740 (165kg), S-R 1100 (279kg) |
| ITCB9000RT | closed roof | 740 | 2700 | 3043 | S-G, S-R |
| ITCB16500RT | closed roof | 740 | 2940 | 3333 | S-R 1165 (298kg) |
| ITCB27000FT | flat top (no manhole) | 1230 | 3188 | 3232 | S-R 1740 (474kg) |
| ITCB27000RT | closed roof | 1230 | 3188 | 3687 | S-R |
| ITCC5000 / 9000 / 27000 | clarifier, open | 860 / 710 / 1230 | 2620 / 2620 / 3188 | 2719 / 2720 / 3220 | as the ITCB of the same size |

Rules: `min_edge_base` = z_cone + 25 so side-wall fittings stay on the cylinder ("low level" sits just above the cone); heights are from the bottom of the cone. 9000 and 27000 walls are corrugated with no pad data yet, so brass flanges and PVC overflows stop there (use stub flanges). Open tops (`open_top`): no manhole drawn, roof stubs, roof pads and level gauges stop. Tank weights from the GAs (16500RT has none). Iso pictures are indicative (no camera), fittings not shown.

Bottom outlet (v1.49): add `"bottom": "down"` or `"bottom": "side"` to a `stub` (or spigot / `thread`) fitting on a cone base tank. Down: centred under the cone tip, schedule reads "Bottom, pointing down", needs the stub's projection + 50mm clear under the tank (raised frame). Side: horizontal from the cone surface at the bottom of the cone at the given bearing; default height = flange radius + 10mm; any height up to the top of the cone minus the flange.
