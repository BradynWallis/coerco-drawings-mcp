# Job JSON

One file per drawing. Example: `examples/mak_74271_IT50000.json`.

| Field | Required | Notes |
| --- | --- | --- |
| `model` | yes | Folder name in `models/`, e.g. `IT50000` |
| `out` | yes | PDF file name, e.g. `74271-GA-001_RevA.pdf` |
| `proposal`, `drawing_no`, `rev`, `date` | yes | Drawing no. = proposal + `-GA-001`; date dd/mm/yyyy |
| `revisions` | from Rev B | List of `[rev, what changed, date]`, oldest first |
| `prepared_by` | yes | The user's name, e.g. `B. Wallis` |
| `client`, `attention` | yes | From the proposal |
| `ref` | no | Default "Sales Proposal <proposal>" |
| `tank_tag`, `tank_tag_short`, `qty` | yes | e.g. "TK-201 Potable Water Tank", "TK-201", 1; default tags TK-01, TK-02 |
| `sg` | yes | From the proposal, e.g. "1.2" |
| `colour` | yes | Suffix (`MSG`), Coerco name or COLORBOND name |
| `contents_sg` | no | SG of the stored product, if known. The drawing uses the next SG rating above it (see SKILL.md SG rules) |
| `wind_region` | no | `"C"` or `"D"`: adds the ID plate (SIGN-10-05) tank note |
| `rio_tinto` | no | `true` for Rio Tinto sites: ID plate with certified dry weight (SIGN-10-05) + SWL stickers on all lifting lugs (SIGN-10-03) |
| `project`, `descr`, `part_no` | no | Title block Pro. / Descr. / Part no. overrides (defaults: "<litres>LTR INDUSTRIAL STORAGE TANK - <tag>", "GENERAL ARRANGEMENT", stock code from model + SG + colour) |
| `client_manhole_bearing` | no | Where the client drew their manhole; the layout is rotated to the standard roof access |
| `notes` | no | Ignored from v2.0: the TANK NOTES are built by the engine (Engineering's short list). Use `extra_notes` for anything job-specific |
| `extra_notes` | no | Extra GENERAL lines |
| `fittings` | yes | Nozzles then one `lid` (below) |

## Fittings

Nozzle: `tag`, `type`, size fields (fittings.md), `bearing` (degrees clockwise from 0° at 12 o'clock, client or Coerco frame), `height` (centreline mm above base, or `"TOW"` top of side wall, `"ToT"` upper/roof pad, `"LowPad"`, `"Min"`, `"high level"` = TOW, `"low level"` = Min), `desc` (service + fitting, e.g. "Outlet to mixing pump - extrusion welded HDPE stub flange"), optional `conn` to override the connection column, optional `code` (EXO code, for traceability).

Level gauge: `{"tag": "L1", "type": "level_gauge", "bearing": 90, "desc": "TAL-10 Liquidator level gauge - 56mm OD PVC guide pipe, SS crosshead, HDPE base plate"}`.

Thread adapter: `{"tag": "N5", "type": "thread", "od": 63, "gender": "male", "bearing": 120, "height": 300, "desc": "Drain - extrusion welded male thread adapter"}`.

Manhole: `{"tag": "M1", "type": "lid", "lid": 455, "vent_tag": "V1", "desc": "Manhole - screw lid & ring assembly (PPE)"}`. No bearing: it always sits at the model's roof access.

## Standard notes (IT range) - pre-v2.0, kept for reference only

TANK (after the automatic lines): tank tag and quantity, cyclone tie-downs (included / not included, client to confirm).

INSTALLATION: "To be installed on a flat surface only, free from debris. Tank roof not trafficable." / "Refer to relevant Coerco IOM." The pre-slung line is added automatically from the model (`slings`: IT50000 4 x 2,000 kg; IT32000, IT25000, IT14000 4 x 1,000 kg; IT22500 3 x 1,000 kg).

MATERIAL & STANDARDS: copy the four lines from `examples/mak_74271_IT50000.json`.

## App fitting fields (engine v1.53)

As the app writes them: stub `{type:"stub", od, table, finish, code:"MT-EFS<od>"}` (add `spigot:true` for a 450mm pipe spigot, code MT-EPS<od>); roof stub `{type:"roof_stub", od, table, finish, radius}`; thread `{type:"thread", od, gender}`; brass `{type:"brass", size, finish:"stainless"?}`; overflow `{type:"overflow", size: 90|100}`; gauge `{type:"level_gauge"}`. Bottom outlets on cone tanks: `bottom:"down"` or `"side"`. Extra manholes: further `lid` entries with a `bearing`. Optional job fields: `site`, `stand`, `extra_notes`. The schedule's size and connection columns are filled by the engine.
