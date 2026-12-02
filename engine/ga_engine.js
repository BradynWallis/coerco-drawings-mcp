/* Coerco client GA / nozzle arrangement drawing engine (A3 landscape PDF).
 * Single engine for the Coerco GA Drawings app (browser) and the Claude skill (node: scripts/ga.js).
 * v2.0 (02/12/2026): drawings follow Engineering's SolidWorks GA template (zone-grid border, bottom title block, blue text,
 *   front + side views, perspective view, QTY + TANK NOTES) and the minimum-SG rules for welded fittings (Gareth, 16/02/2026).
 * Port of ga.py v1.7 (19/11/2026); v1.9 20/11/2026: lid follows roof slope, shorter brass flanges. Drawing units: mm, origin bottom-left (converted for jsPDF at draw time).
 *
 * GAEngine.layout(job, pack)                 -> {noz, lid, msgs, stop}      (checks only)
 * GAEngine.build(job, pack, env)             -> {doc, msgs, stop}           (jsPDF document)
 *   pack: {model, arr:{top,sky,e0..}, img:{iso:{bytes,w,h}, stamp}}  (see unpack())
 *   env:  {jsPDF, fonts:{regular,bold} (base64 TTF), logo:{data(b64 PNG),w,h}, stampC, colours,
 *          recolourIso(bytes, fromHex, toHex) -> bytes (PNG Uint8Array)}
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GAEngine = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const RAD = Math.PI / 180, PT = 25.4 / 72;
  const W = 420, H = 297, PROJ = 100, MIN_GAP = 50;
  let FS = 1;   // fittings drawn to true scale (Bradyn 20/11/2026: everything exactly to scale)
  const STUB = {32: [25, 68], 40: [32, 78], 50: [40, 88], 56: [50, 96], 63: [50, 102], 75: [65, 122], 90: [80, 138],
    110: [100, 158], 125: [100, 158], 140: [125, 188], 160: [150, 212], 200: [200, 268], 225: [200, 268],
    250: [250, 320], 315: [300, 375]};
  const AS2129 = {25: [115, 83, {D: [4, 14], E: [4, 14]}], 32: [120, 87, {D: [4, 14], E: [4, 14]}],
    40: [135, 98, {D: [4, 14], E: [4, 14]}], 50: [150, 114, {D: [4, 18], E: [4, 18]}],
    65: [165, 127, {D: [4, 18], E: [4, 18]}], 80: [185, 146, {D: [4, 18], E: [4, 18]}],
    100: [215, 178, {D: [4, 18], E: [8, 18]}], 125: [255, 210, {D: [8, 18], E: [8, 18]}],
    150: [280, 235, {D: [8, 18], E: [8, 22]}], 200: [335, 292, {D: [8, 18], E: [8, 22]}],
    250: [405, 355, {D: [8, 22], E: [12, 22]}], 300: [455, 406, {D: [12, 22], E: [12, 26]}]};
  // stub flange stand-off, outside of tank wall to flange face (Jacob, 21/11/2026; in-between sizes on the same curve)
  // stub flange stand-off, outside of tank wall to flange face. Up to 110 per Jacob (21/11/2026); 110 = 125 and 200 = 150 per Engineering's
  // 68614 GA (Bradyn 22/11/2026); sizes above 110 scaled on Jacob's curve so 200 lands on 150
  // metal backing rings for PE stub flanges, keyed by pipe OD: [ring OD, ring ID, min thickness, PCD, holes, hole dia, flange size label]
  // from PIPA POP007 Issue 3.2 (July 2026) Appendix A Tables 1-3 (AS 2129 Table D, Table E, ANSI B16.5 Class 150; IDs to ISO 9624)
  const RINGS = {
    D: {32: [115, 42, 6, 83, 4, 14, 'DN25'], 40: [120, 51, 6, 87, 4, 14, 'DN32'], 50: [135, 62, 8, 98, 4, 14, 'DN40'], 56: [150, 78, 8, 114, 4, 18, 'DN50'], 63: [150, 78, 8, 114, 4, 18, 'DN50'],
      75: [165, 92, 8, 127, 4, 18, 'DN65'], 90: [185, 108, 10, 146, 4, 18, 'DN80'], 110: [215, 128, 10, 178, 4, 18, 'DN100'], 125: [215, 135, 10, 178, 4, 18, 'DN100'], 140: [255, 158, 13, 210, 8, 18, 'DN125'],
      160: [280, 178, 13, 235, 8, 18, 'DN150'], 200: [335, 235, 13, 292, 8, 18, 'DN200'], 225: [335, 238, 13, 292, 8, 18, 'DN200'], 250: [405, 288, 16, 356, 8, 22, 'DN250'], 315: [455, 338, 22, 406, 12, 22, 'DN300']},
    E: {32: [115, 42, 7, 83, 4, 14, 'DN25'], 40: [120, 51, 8, 87, 4, 14, 'DN32'], 50: [135, 62, 9, 98, 4, 14, 'DN40'], 56: [150, 78, 10, 114, 4, 18, 'DN50'], 63: [150, 78, 10, 114, 4, 18, 'DN50'],
      75: [165, 92, 10, 127, 4, 18, 'DN65'], 90: [185, 108, 11, 146, 4, 18, 'DN80'], 110: [215, 128, 13, 178, 8, 18, 'DN100'], 125: [215, 135, 13, 178, 8, 18, 'DN100'], 140: [255, 158, 14, 210, 8, 18, 'DN125'],
      160: [280, 178, 17, 235, 8, 22, 'DN150'], 200: [335, 235, 19, 292, 8, 22, 'DN200'], 225: [335, 238, 19, 292, 8, 22, 'DN200'], 250: [405, 288, 22, 356, 12, 22, 'DN250'], 315: [455, 338, 25, 406, 12, 26, 'DN300']},
    A: {32: [108, 42, 14.2, 79.5, 4, 16, '1"'], 40: [117, 51, 15.7, 89, 4, 16, '1¼"'], 50: [127, 62, 17.5, 98.5, 4, 16, '1½"'], 56: [152, 78, 19, 120.5, 4, 20, '2"'], 63: [152, 78, 19, 120.5, 4, 20, '2"'],
      75: [178, 92, 22.3, 139.5, 4, 20, '2½"'], 90: [191, 108, 23.9, 152, 4, 20, '3"'], 110: [229, 128, 23.9, 190.5, 8, 20, '4"'], 125: [254, 135, 23.9, 216, 8, 22, '5"'], 140: [254, 158, 23.9, 216, 8, 22, '5"'],
      160: [279, 178, 25.4, 241, 8, 22, '6"'], 200: [343, 235, 28.4, 298.5, 8, 22, '8"'], 225: [343, 238, 28.4, 298.5, 8, 22, '8"'], 250: [406, 288, 30.2, 362, 12, 26, '10"'], 315: [482, 338, 31.8, 432, 12, 26, '12"']}};
  const ringName = t => t === 'A' ? 'ANSI 150' : `Table '${t}'`;
  const STUB_PROJ = {32: 100, 40: 100, 50: 100, 56: 100, 63: 100, 75: 105, 90: 110, 110: 125, 125: 131, 140: 134, 160: 141, 200: 150, 225: 156, 250: 163, 315: 178};
  const THREAD = {50: ['1½"', 47.8], 56: ['2"', 59.6], 63: ['2"', 59.6], 75: ['2½"', 75.2], 90: ['3"', 87.9], 110: ['4"', 113.0]};
  const GAUGE_OFF = 70, GAUGE_POLE = 56, GAUGE_XH_IN = 300, GAUGE_PLATE = [10, 1.3], GAUGE_RIB_OFF = 150;
  const BRASS_SIZES = [20, 25, 32, 40, 50, 65, 80, 100], OVERFLOW_SIZES = [90, 100];
  // Metforge watermarked tank flanges (TF20LF-TF100LF, Austworld 2022 catalogue p.70-71; TF80/100 spec sheet), v1.46 27/11/2026:
  // [L overall, H flange OD (inside), W backnut, male thread OD, male thread, female thread, EPDM washer OD, fibre washer OD]
  // Inside the tank: flange + EPDM washer against the inside wall. Outside: fibre washer, brass backnut, body thread, male BSP end.
  const BRASS_DIM = {20: [58, 47, 34, 26.4, 'R3/4"', 'G1/2"', 48, 47], 25: [60, 58, 42, 33.2, 'R1"', 'G3/4"', 58, 58],
    32: [70, 65, 50, 41.9, 'R1-1/4"', 'G1"', 64, 64], 40: [72, 74, 56, 47.8, 'R1-1/2"', 'G1-1/4"', 75, 74],
    50: [75, 88, 69, 59.6, 'R2"', 'G1-1/2"', 88, 87], 65: [78, 110, 90, 75.2, 'R2-1/2"', 'G2"', 112, 109],
    80: [88, 124, 101, 87.9, 'R3"', null, 126, 124], 100: [96, 156, 130, 113.0, 'R4"', null, 157, 160]};
  const SS_TF_SIZES = [25, 32, 40, 50];   // 316 stainless tank flanges stocked in these sizes only (Bradyn 27/11/2026)
  const TANK_WALL = 10;   // nominal poly wall for the flange stack (mm)
  function brassParts(s) {
    const [L, H, W, thr, , , epdm, fib] = BRASS_DIM[s], tf = Math.round(0.12 * L), P = L - tf - 5 - TANK_WALL;
    const tn = Math.round(0.2 * L), rest = P - 2 - tn, lb = Math.round(rest * 0.45);
    return {L, H, W, thr, epdm, fib, tf, P, tn, lb, fr: Math.max(H, epdm) / 2};
  }   // 100 mm PVC overflow added 23/11/2026
  const LIDS = {350: [197, 175, 116], 355: [200, 178, 118], 450: [247, 225, 148], 455: [250, 228, 150], 620: [334, 310, 230]};   // 350/450: water-tank screw lids (RT/JRR/RTS GAs)   // [ring r, lid r, opening r] mm
  // lid sizes per tank: [standard, upgrade?] - from "Verified Product Features and Fittings" (Storage Tank Manhole Sizes),
  // Bradyn 22/11/2026; the sheet's 600 mm upgrade is the 620 mm lid
  const LID_OPTIONS = {IT1000: [355], IT2500: [355], IT2500S: [355, 455], IT4500: [355, 455], IT4500S: [455, 620], IT5300: [455],
    IT9000: [455, 620], IT9000S: [455, 620], IT9500: [455], IT10500: [455], IT13500: [455, 620], IT14000: [455],
    IT22500: [455, 620], IT25000: [455, 620], IT32000: [455, 620], IT50000: [455, 620],
    // water tanks (RT corrugated, JRR flat walled, RTS slimline): screw lid as drawn on each GA (Bradyn 23/11/2026: 450 mm as the GAs show)
    RT1000: [355], RT2500: [355], RT2500S: [355, 450], RT4500: [355, 450], RT4500S: [450, 620], RT9000: [450, 620], RT9000S: [450, 620],
    RT9500: [450], RT13500: [450, 620], RT22500: [450, 620], RT32000: [450, 620],
    JRR5300: [450], JRR10500: [450], JRR14000: [450], JRR25000: [450, 620], JRR50000: [450, 620],
    RTS800: [355], RTS1500: [350], RTS3000: [350],
    ITS800: [355], ITS1500: [350], ITS3000: [350]};   // industrial slimlines: same mouldings as RTS (27/11/2026)
  // extra moulded manhole bosses on the roof (same distance from centre as the standard manhole), from the GA line work,
  // confirmed by Bradyn 23/11/2026. Water tanks use their IT moulding's entry. The centre bosses on IT5300/10500/14000/25000 are NOT manhole positions.
  const EXTRA_BOSSES = {IT50000: [120, 210, 300], RTS3000: [270], ITS3000: [270]};
  const extraBosses = T => EXTRA_BOSSES[T.model] || EXTRA_BOSSES[T.it_equiv] || EXTRA_BOSSES[T.base] || [];
  const lidOptions = (model, T) => LID_OPTIONS[model] || [Number(T && T.std_lid) || 455];
  const C_ = {GALV: ['#B9BEC2', '#6E757B'], SS: ['#DDE1E4', '#7E868C'], PE: ['#26292B', '#000000'],
    BR: ['#E2BF5E', '#8A6A14'], BRL: ['#F4E0A0', '#8A6A14'], SSL: ['#EEF0F2', '#7E868C'], FIB: ['#CDBB92', '#7A6A48'], PV: ['#FAFAF8', '#8C8C8C'],
    PVS: ['#E4E4E2', '#8C8C8C'], BK: ['#2C3033', '#2C3033'], MESH: ['#BFC3C6', '#8E9397']};
  // "low level" / Min placement leaves 30 mm under the flange (Engineering's 68614 GA; Bradyn 22/11/2026); the too-close warning stays at 25 mm
  const LOW_LEVEL_CLEAR = 30;
  const WATER_NOTES = ['Coerco 4766 approved polyethylene with high ESCR, chemical resistance, stiffness &amp; toughness. UV stabilised.',
    'Conforms to AS 4766:2020. Structurally designed to meet Region B, Category 2 wind loads.',
    'Restraints may be required depending on site conditions and tank fill level.'];
  // does the job still carry the tank's standard water-tank fitout (same fittings, sizes, positions; standard lid, no vent)?
  function isStdFitout(JOB, T) {
    const std = T.std_fit || []; if (!std.length) return false;
    const fit = (JOB.fittings || []).filter(f => f.type !== 'lid'), lid = (JOB.fittings || []).find(f => f.type === 'lid') || {};
    if (lid.vent_tag || (lid.lid != null && lid.lid !== '' && Number(lid.lid) !== Number(T.std_lid))) return false;
    if (JOB.client_manhole_bearing != null && JOB.client_manhole_bearing !== '' && Number(JOB.client_manhole_bearing) !== Number(T.roof_access)) return false;
    if (fit.length !== std.length) return false;
    const key = f => [f.type, f.size || f.od || '', Math.round(Number(f.bearing) || 0), String(f.height).toLowerCase()].join('|');
    const a = fit.map(key).sort(), b = std.map(key).sort();
    return a.every((k, i) => k === b[i]);
  }
  // water tanks share their moulding with an IT model: a small derived pack (model data + own RSA stamp) borrows the
  // base model's line work and isometric picture. merge(derived, base) -> a full pack.
  function merge(dp, bp) {
    const model = Object.assign({}, bp.model, dp.model); delete model.base;
    return {model, arr: Object.assign({}, bp.arr, dp.arr), img: Object.assign({}, bp.img, dp.img)};
  }
  const IT_BASE_BAND = {IT1000: 235, IT2500: 220, IT2500S: 175, IT4500: 235, IT4500S: 215, IT9000: 290, IT9000S: 200, IT9500: 210, IT13500: 190, IT22500: 220, IT32000: 250};   // top of the plain band (mm), from the GA line work
  const LID_SEAT_DZ = {IT22500: -50};   // IT22500/RT22500: model roof_z sat 50 mm above the moulded boss top (lid floated; checked against the GA line work and render 23/11/2026)   // lid seat correction (mm) per moulding: roof_z in the model data vs the moulded boss top
  // the flat panel just below the manhole (where the specifications & serial number label sits) on the corrugated mouldings:
  // a brass tank flange (inlet) can go beside the label on it (Bradyn 23/11/2026). x = position across the 12 o'clock view
  // (mm, + to the left / 9 o'clock side is -), z = panel height range, tx = label text extent. Measured from the GA line work.
  const FLAT_PANEL = {
    IT1000: {x: [-61, 502], z: [1209, 1350], tx: [66, 455]}, IT2500: {x: [-50, 623], z: [1604, 1739], tx: [60, 400]},
    IT2500S: {x: [-762, 72], z: [752, 888], tx: [-710, -289]}, IT4500: {x: [-912, 154], z: [1658, 1794], tx: [-723, -172]},
    IT4500S: {x: [-40, 830], z: [880, 1015], tx: [150, 560]}, IT9000: {x: [-66, 796], z: [1898, 2032], tx: [74, 482]},
    IT9000S: {x: [-772, 102], z: [1177, 1312], tx: [-760, -400]}, IT9500: {x: [-793, 65], z: [1608, 1739], tx: [-720, -200]},
    IT13500: {x: [322, 1101], z: [1698, 1834], tx: [414, 832]}, IT22500: {x: [-62, 816], z: [2157, 2293], tx: [98, 506]},
    IT32000: {x: [-45, 805], z: [2241, 2410], tx: [43, 451]}};
  const flatPanel = T => FLAT_PANEL[T.model] || FLAT_PANEL[T.it_equiv] || FLAT_PANEL[T.base] || null;
  // can a flange of radius fr sit at bearing b on the flat panel, clear of the label? -> null or the nearest valid bearing
  function flatSpotB(T, b, fr) {
    const P = flatPanel(T); if (!P) return null; const R = T.R, M = 15, C = 20;
    const ok = x => x - fr >= P.x[0] + M && x + fr <= P.x[1] - M && (x + fr <= P.tx[0] - C || x - fr >= P.tx[1] + C);
    const xOf = bb => -R * Math.sin(bb * RAD);
    if (angd(b, 0) < 60 && ok(xOf(b))) return b;
    for (let d = 0.5; d <= 40; d += 0.5) for (const sg of [-1, 1]) { const bb = mod(b + sg * d, 360); if (angd(bb, 0) < 60 && ok(xOf(bb))) return Math.round(bb * 10) / 10; }
    return null;
  }
  const ISO_ZFIX = {IT22500: -75};
  const ISO_PADFIX = {IT5300: 70, IT10500: 70, IT14000: 70, IT25000: 70, IT50000: 70};   // top-flat fittings, isometric only (JRR twins via it_equiv)
  const PLATE_MARGIN = 80, PLATE_GAP = 20;   // specifications label: margin built into spec_plate, clearance to the printed label
  const SPIGOT_PROJ = 150;   // extrusion welded pipe spigot: 150 mm out from the wall/roof (Bradyn 23/11/2026; was 450)
  const SPIGOT_LEN = 450;    // length in the product description ("Extrusion Welded Pipe Spigot - 225mm X 450mm")
  const LID_T = 14, HANDLE_T = 20, VENT_TOP = LID_T + 5 + 8 + 65;   // lid disc, handle; vent = Rain Harvesting Weatherproof Vent Cowl 100mm (TAVC11): 5 flange + 8 neck + 65 cap
  // TAVC11 profile from the product photos (scaled from the 121 mm holesaw spigot): flange Ø152 x 5, neck Ø120 x 8, cap Ø152 at the bottom
  // tapering to Ø126 with a rounded top edge, 65 tall (Bradyn 27/11/2026)
  const VENT_CAP = [[76, 0], [75.5, 6], [73, 26], [70, 44], [67.5, 55], [64, 61], [57, 64], [46, 65], [0, 65]];
  const ORANGE = '#F7921E', CHAR = '#1D262E', GREY = '#8A8A8A', ZEBRA = '#F7F4EE', DIM = '#0000FF', WHITE = '#FFFFFF';
  // Coerco drafting standard (SolidWorks GA template used by Engineering's draftees; adopted 02/12/2026): blue text/dims, black line work
  const BLUE = '#0000FF', RED = '#FF0000', BLACK = '#000000';

  // ------------------------------------------------------------------ helpers
  const angd = (a, b) => Math.abs((((a - b + 180) % 360) + 360) % 360 - 180);
  const mod = (a, m) => ((a % m) + m) % m;
  function g(x) {                                     // Python format(x, 'g')
    if (typeof x !== 'number') x = Number(x);
    if (!isFinite(x)) return String(x);
    let s = Number(x.toPrecision(6)).toString();
    return s;
  }
  const gc = x => { const s = g(x); const [i, f] = s.split('.'); return i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f ? '.' + f : ''); };
  const pyround = x => { const r = Math.round(x); return (Math.abs(x % 1) === 0.5 && r % 2 !== 0) ? r - 1 : r; };
  function mix(hex, f) {
    const h = hex.replace('#', ''); const v = [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16));
    return '#' + v.map(c => Math.trunc(c * f + 255 * (1 - f)).toString(16).padStart(2, '0').toUpperCase()).join('');
  }
  function findColour(colours, key) {
    let k = String(key).trim().toUpperCase(); if (k.startsWith('11')) k = k.replace('11', '');
    for (const c of colours) {
      const names = [c.suffix, c.coerco, c.colorbond || ''].concat(c.aliases || []).filter(Boolean).map(n => n.toUpperCase());
      if (names.includes(k)) return c;
    }
    return null;
  }
  function interp(x, xs, ys) {
    if (x <= xs[0]) return ys[0];
    for (let i = 1; i < xs.length; i++) if (x <= xs[i]) { const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys[i - 1] + t * (ys[i] - ys[i - 1]); }
    return ys[ys.length - 1];
  }

  // ------------------------------------------------------------------ fitting library
  function stackFor(n) {
    const t = n.type;
    if (t === 'stub' && n.spigot) {   // extrusion welded pipe spigot: plain HDPE pipe, 450 mm proud of the wall/roof, no flange (Bradyn 23/11/2026)
      if (!(n.od in STUB)) throw new Error(`pipe spigot OD ${n.od} not in library (${Object.keys(STUB).join(', ')})`);
      const P = SPIGOT_PROJ; n.proj = P;
      return [[[0, P, n.od / 2, ...C_.PE]], {bore: n.od * 0.41}, n.od / 2];
    }
    if (t === 'stub') {
      if (!(n.od in STUB)) throw new Error(`stub OD ${n.od} not in library (${Object.keys(STUB).join(', ')})`);
      if (!['D', 'E', 'A'].includes(n.table)) throw new Error(`stub table '${n.table}' must be D, E or A (ANSI 150)`);
      // PE stub flange: pipe, collar (ISO 9624 head) at the face, loose metal backing ring behind the collar - ring OD, thickness, PCD
      // and drilling to the chosen standard (POP007 Appendix A), galvanised or stainless (27/11/2026)
      const collar = STUB[n.od][1], [fod, rid, tr, pcd, nh, hd] = RINGS[n.table][n.od];
      const ring = (n.finish || 'galv') === 'galv' ? C_.GALV : C_.SS; const tc = 18;
      const P = STUB_PROJ[n.od] || PROJ; n.proj = P;
      const st = [[0, P - tc, n.od / 2, ...C_.PE], [P - tc - tr - 1, P - tc - 1, fod / 2, ...ring], [P - tc, P, collar / 2, ...C_.PE]];
      return [st, {holes: [1, nh, pcd / 2, hd / 2], bore: n.od * 0.41, ringID: rid / 2}, fod / 2];
    }
    if (t === 'brass') {
      const s = n.size; if (!BRASS_SIZES.includes(s)) throw new Error(`brass flange size ${s} not in library (${BRASS_SIZES.join(', ')})`);
      // outside the wall: fibre washer, backnut, body thread, male BSP end (Metforge dimensions); flange + EPDM washer sit inside
      if (n.finish === 'stainless' && !SS_TF_SIZES.includes(s)) throw new Error(`stainless tank flanges only come in ${SS_TF_SIZES.map(v => v + 'mm').join(', ')} - use ${s}mm brass or one of those sizes`);
      const p = brassParts(s), m = n.finish === 'stainless' ? [C_.SS, C_.SSL] : [C_.BR, C_.BRL], a = 2 + p.tn, b = a + p.lb;
      n.proj = p.P;
      return [[[0, 2, p.fib / 2, ...C_.FIB], [2, a, p.W / 2, ...m[0]], [a, b, (p.W / 2 + p.thr / 2) / 2, ...m[1]], [b, p.P, p.thr / 2, ...m[0]]],
        {bore: BRASS_DIM[s][5] ? p.thr * 0.38 : p.thr * 0.42, threads: [2, 3], inner: [p.tf, p.H / 2, p.epdm / 2]}, p.fr];
    }
    if (t === 'overflow') {
      const s = n.size; if (!OVERFLOW_SIZES.includes(s)) throw new Error(`PVC overflow size ${s} not in library (90, 100)`);
      return [[[0, 5, 0.95 * s, ...C_.BK], [5, 14, 0.88 * s, ...C_.PVS], [14, 62, 0.5 * s, ...C_.PV], [62, 68, 0.53 * s, ...C_.PV]], {mesh: 0.44 * s}, 0.95 * s];
    }
    if (t === 'thread') {
      if (!(n.od in THREAD)) throw new Error(`thread adaptor HDPE size ${n.od} not in library (${Object.keys(THREAD).join(', ')})`);
      const gd = n.gender || 'male'; if (!['male', 'female'].includes(gd)) throw new Error('thread adaptor gender must be male or female');
      const td = THREAD[n.od][1], od = n.od, TH = ['#3A3F44', '#000000'];
      if (gd === 'male') return [[[0, 55, od / 2, ...C_.PE], [55, 70, Math.max(od, td) * 0.6, ...C_.PE], [70, 100, td / 2, ...TH]], {bore: td * 0.36, threads: [2]}, Math.max(od, td) * 0.6];
      const body = Math.max(od, td) * 0.62;
      return [[[0, 50, od / 2, ...C_.PE], [50, 88, body, ...C_.PE], [88, 100, body * 1.04, ...C_.SS]], {bore: td * 0.5, threads: [1], rings: [td * 0.5, td * 0.44]}, body * 1.04];
    }
    if (t === 'roof_stub') {   // vertical HDPE stub flange on the roof (e.g. level instrument), stand-off up from the roof
      if (!(n.od in STUB)) throw new Error(`roof stub OD ${n.od} not in library (${Object.keys(STUB).join(', ')})`);
      const nn = Object.assign({}, n, {type: 'stub'}); const r = stackFor(nn); n.proj = nn.proj; return r;
    }
    if (t === 'level_gauge') return [[], {}, GAUGE_POLE / 2];
    throw new Error(`fitting type '${t}' not in library`);
  }

  // ------------------------------------------------------------------ non-round tanks (slimlines, v1.27)
  // T.outline: {type:'ellipse', a, b} or {type:'stadium', L, r} (a / L+r along east-west). Bearings are measured from the
  // tank centre as on round tanks; a fitting sits where that ray meets the wall and projects square to the wall.
  function slimShape(T) {
    const o = T.outline; if (!o) return null;
    const pt = b => {
      const ux = Math.sin(b * RAD), uy = Math.cos(b * RAD);
      if (o.type === 'ellipse') { const t = 1 / Math.hypot(ux / o.a, uy / o.b); return [t * ux, t * uy]; }
      if (Math.abs(uy) > 1e-9) { const t = o.r / Math.abs(uy); if (Math.abs(t * ux) <= o.L) return [t * ux, t * uy]; }
      const cx = ux >= 0 ? o.L : -o.L, uc = ux * cx, t = uc + Math.sqrt(Math.max(0, uc * uc - cx * cx + o.r * o.r));
      return [t * ux, t * uy];
    };
    const nrm = b => {
      const [x, y] = pt(b); let nx, ny;
      if (o.type === 'ellipse') { nx = x / (o.a * o.a); ny = y / (o.b * o.b); }
      else if (Math.abs(x) <= o.L + 1e-6) { nx = 0; ny = Math.sign(y) || 1; }
      else { nx = x - Math.sign(x) * o.L; ny = y; }
      const l = Math.hypot(nx, ny) || 1; return [nx / l, ny / l];
    };
    // half width seen in the elevation from bearing phi (screen right = (-cos phi, sin phi))
    const hw = phi => { const rx = Math.cos(phi * RAD), ry = Math.sin(phi * RAD);
      return o.type === 'ellipse' ? Math.hypot(o.a * rx, o.b * ry) : o.L * Math.abs(rx) + o.r; };
    const poly = (n = 240) => Array.from({length: n}, (_, i) => pt(360 * i / n));
    const len = o.type === 'ellipse' ? 2 * o.a : 2 * (o.L + o.r), wid = o.type === 'ellipse' ? 2 * o.b : 2 * o.r;
    return {pt, nrm, hw, poly, chord: (a, b) => { const p = pt(a), q = pt(b); return Math.hypot(p[0] - q[0], p[1] - q[1]); }, len, wid};
  }

  // ------------------------------------------------------------------ layout + checks (no drawing)
  // cone base tanks (ITCB/ITCC, v1.48): each GA sheet shows the tank bare, in its on-ground frame and in its raised frame.
  // JOB.stand 'ground' | 'raised' swaps in that sheet's line work and isometric; T.lift = tank base height above ground.
  function standPack(pack, JOB) {
    const T = pack.model, k = JOB && JOB.stand && JOB.stand !== 'none' ? JOB.stand : null;
    if (!k || pack._stand === k) return pack;
    const st = (T.stands || {})[k]; if (!st) return Object.assign({}, pack, {_badStand: k});
    const arr = Object.assign({}, pack.arr), img = Object.assign({}, pack.img);
    for (const v of ['top', 'e0', 'e90', 'e180']) if (arr[v + st.suffix]) arr[v] = arr[v + st.suffix];
    if (img['iso' + st.suffix]) img.iso = img['iso' + st.suffix];
    const cam = (T.iso_cams || {})['iso' + st.suffix], ex = cam ? {iso_cam: cam, iso_size: cam.size} : {};
    return {model: Object.assign({}, T, ex, {lift: st.lift || 0, stand: Object.assign({kind: k}, st)}), arr, img, _stand: k};
  }
  // ------------------------------------------------------------------ minimum SG by fitting (Gareth Wallis, "IT Tanks - Important
  // Inclusions", 16/02/2026; rules agreed with Bradyn 02/12/2026)
  //  - welded fittings (stub flanges, roof stubs, pipe spigots, extrusion welded thread adaptors) under DN300: min SG 1.2
  //  - any welded fitting DN300 (315 OD) and larger: min SG 1.3 + compensating plates on those fittings
  //  - any Side Access Manhole (SAM-710): min SG 1.5 + compensating plate
  //  - stored contents heavier than that: the next SG rating strictly above the contents SG; above the top rating -> Engineering
  //  - a quoted SG below the minimum is drawn at the minimum with a WARN so the rep updates the proposal
  const WELDED = ['stub', 'roof_stub', 'thread'];
  const COMP_OD = 315;
  function sgRequired(JOB, T) {
    if (T.water) return null;
    const rates = Object.keys(T.weights || {}).map(Number).filter(isFinite).sort((a, b) => a - b);
    const fit = (JOB.fittings || []), why = [];
    let min = 1.2;
    const big = fit.filter(f => WELDED.includes(f.type) && Number(f.od) >= COMP_OD);
    if (big.length) { min = Math.max(min, 1.3); why.push(`welded fitting DN300 or larger (${big.map(f => f.tag).join(', ')}) - min SG 1.3 with compensating plates`); }
    const sam = fit.filter(f => f.type === 'sam710' || /SAM-?710/i.test(String(f.code || '') + ' ' + String(f.desc || '')));
    if (sam.length) { min = Math.max(min, 1.5); why.push(`Side Access Manhole SAM-710 (${sam.map(f => f.tag).join(', ')}) - min SG 1.5 with compensating plate`); }
    let req = min;
    const c = Number(JOB.contents_sg);
    if (JOB.contents_sg != null && JOB.contents_sg !== '' && isFinite(c)) {
      const next = rates.find(r => r > c + 1e-9);
      if (next == null) return {req: null, min, why, rates, over: c};
      if (next > req) { req = next; why.push(`contents SG ${c} - next rating up is SG ${next}`); }
    }
    return {req, min, why, rates, big, sam};
  }
  function sgCheck(JOB, T, say, stop) {
    const r = sgRequired(JOB, T); if (!r) return;
    if (r.req == null) stop(`Contents SG ${r.over} is at or above the ${T.model}'s top rating (SG ${r.rates[r.rates.length - 1]}) - refer to Engineering (Gareth) for the tank selection.`);
    if (r.rates.length && !r.rates.includes(r.req)) stop(`The ${T.model} isn't made in SG ${r.req} (ratings: ${r.rates.join(', ')}) - needed for: ${r.why.join('; ')}. Pick a different tank or ask Engineering.`);
    if (JOB.sg_quoted == null) JOB.sg_quoted = JOB.sg;   // layout() can run more than once on the same job (check, then build)
    const q = Number(JOB.sg_quoted);
    if (!isFinite(q) || q < r.req - 1e-9) {
      JOB.sg = String(r.req);
      say('WARN', `SG ${JOB.sg_quoted} quoted, but ${r.why.join('; ') || 'the IT range minimum is SG 1.2'}. Drawn at SG ${r.req} - update the proposal to ${T.model}${r.req}${r.big && r.big.length ? ' and note the compensating plates on the tank line' : ''}.`);
    }
    if (r.sam && r.sam.length) stop(`The SAM-710 side access manhole isn't in the drawing library yet (needs SG 1.5 and a compensating plate) - ask Bradyn for its dimensions, photo and EXO code.`);
  }
  function layout(JOB, pack) {
    FS = 1; pack = standPack(pack, JOB);
    const T = pack.model, msgs = [], SPACING = [];
    const say = (k, s) => msgs.push([k, s]);
    const stop = s => { say('STOP', s); const e = new Error(s); e.stop = true; e.msgs = msgs; throw e; };
    // corrugated IT tanks: plain smooth band at the foot of the wall, same mouldings as the RT tanks (Bradyn 23/11/2026) - brass
    // tank flanges can go anywhere around it; above it they still need a flat pad
    if (T.corrugated && T.base_band == null && IT_BASE_BAND[T.model]) T.base_band = IT_BASE_BAND[T.model];
    if (!T._seatFixed) { const k = T.it_equiv || T.model, dz = (LID_SEAT_DZ[k] || 0); if (dz) T.roof_z = T.roof_z + dz; T._seatFixed = true; }
    // flat-walled tanks: top-pad fittings (overflow, inlets) sit on the centre of the raised moulded flat area at z_flat, where
    // the GA dimensions the overflow - not 100-175 mm lower (Bradyn 23/11/2026: JRR50000 overflow looked wrong; maximum volume)
    if (!T.corrugated && T.z_flat > T.z_wall && T.z_tot_nozzle < T.z_flat) T.z_tot_nozzle = T.z_flat;
    const R = T.R, Z_WALL = T.z_wall, SH = T.shape === 'slim' ? slimShape(T) : null;
    const wd = (a, b) => SH ? SH.chord(a, b) : angd(a, b) * RAD * R;   // distance along the wall between two bearings
    if (!String(T.status || 'ready').startsWith('ready')) stop(`${T.model} model data is ${T.status} - tell the user what is needed.`);
    sgCheck(JOB, T, say, stop);
    const W_KG = (T.weights || {})[String(JOB.sg)];
    if (T.water && T.weights && W_KG == null) stop(`${T.model} is a water tank, SG 1.0 only. For SG ${JOB.sg} use the ${T.it_equiv ? T.it_equiv + ' (same moulding, industrial range)' : 'IT range'} - check the proposal / ask the user.`);
    if (T.weights && W_KG == null) stop(`SG ${JOB.sg} is not on the ${T.model} GA (SGs: ${Object.keys(T.weights).join(', ')}) - check the proposal / ask the user.`);
    const FIT = JSON.parse(JSON.stringify(JOB.fittings || []));
    const NOZ = FIT.filter(n => ['stub', 'brass', 'overflow', 'thread', 'level_gauge', 'roof_stub'].includes(n.type));
    NOZ.forEach(n => { if (n.type === 'level_gauge') n.height = 'GAUGE'; if (n.type === 'roof_stub') n.height = 'ROOF'; });
    if (SH) NOZ.filter(n => ['level_gauge', 'roof_stub'].includes(n.type)).forEach(n => say('STOP', `${n.tag}: ${n.type === 'level_gauge' ? 'level gauges' : 'roof stubs'} aren't available on the ${T.model} slimline - ask the user.`));
    if (pack._badStand) stop(`The ${T.model} has no ${pack._badStand === 'ground' ? 'on-ground' : 'raised'} frame (frames: ${Object.keys(T.stands || {}).join(', ') || 'none'}) - ask the user.`);
    if (T.open_top && !FIT.some(n => n.type === 'lid')) FIT.push({tag: 'M1', type: 'lid', lid: 455, _none: true});   // open / flat top: no manhole drawn
    if (T.open_top) NOZ.filter(n => ['roof_stub', 'level_gauge'].includes(n.type) || n.height === 'ToT').forEach(n => say('STOP', `${n.tag}: the ${T.model} has an open or flat top - no roof fittings, roof pads or level gauges. Put it on the side wall or ask the user.`));
    const ROOF = FIT.filter(n => n.type === 'lid');
    FIT.filter(n => !NOZ.includes(n) && !ROOF.includes(n)).forEach(n => say('STOP', `${n.tag}: fitting type '${n.type}' is not in the library - ask the user for details.`));
    for (const n of NOZ) { try { [n.stack, n.face, n.fr] = stackFor(n); } catch (e) { say('STOP', `${n.tag}: ${e.message} - ask the user.`); } }
    NOZ.forEach(n => { n.comp = !T.water && WELDED.includes(n.type) && Number(n.od) >= COMP_OD; });   // compensating plate (noted, not drawn yet)
    if (!ROOF.length) say('STOP', 'A manhole (type "lid") is required on every drawing.');
    // water tanks (RT, JRR, RTS) never take extrusion welded fittings (Bradyn 23/11/2026)
    if (T.water) NOZ.filter(n => ['stub', 'thread', 'roof_stub'].includes(n.type)).forEach(n => say('STOP', `${n.tag}: extrusion welded fittings (stub flanges and thread adaptors) can't go on the ${T.model} water tank - use a brass tank flange, or the ${T.it_equiv || 'IT range'} if extrusion welded fittings are needed.`));
    if (ROOF.length > 1 + extraBosses(T).length) say('STOP', extraBosses(T).length ? `The ${T.model} has room for ${1 + extraBosses(T).length} manholes at most (moulded bosses at ${[T.roof_access].concat(extraBosses(T)).map(b => g(b) + '°').join(', ')}).` : `The ${T.model} has only one manhole boss - an extra manhole can't be fitted. Ask the user.`);
    if (msgs.some(m => m[0] === 'STOP')) { const e = new Error(msgs.filter(m => m[0] === 'STOP').map(m => m[1]).join(' ')); e.stop = true; e.msgs = msgs; throw e; }
    const LIDOPT = lidOptions(T.model, T);
    const LID = ROOF[0]; LID.bearing = T.roof_access; if (LID.lid == null || LID.lid === '') LID.lid = LIDOPT[0]; LID.lid = Number(LID.lid);
    if (!LIDS[LID.lid]) stop(`Lid size ${LID.lid} not in library (${Object.keys(LIDS).join(', ')})`);
    if (!LIDOPT.includes(LID.lid)) stop(`${LID.tag}: a ${LID.lid}mm lid isn't available on the ${T.model} (standard ${LIDOPT[0]}mm${LIDOPT[1] ? `, upgrade ${LIDOPT[1]}mm` : ', no upgrade'}) - ask the user.`);
    LID.upgrade = LID.lid !== LIDOPT[0];
    const XLIDS = ROOF.slice(1);   // extra manholes: on the tank's other moulded bosses only (Bradyn 23/11/2026)
    for (const x of XLIDS) {
      if (x.lid == null || x.lid === '') x.lid = LIDOPT[0]; x.lid = Number(x.lid);
      if (!LIDOPT.includes(x.lid)) stop(`${x.tag}: a ${x.lid}mm lid isn't available on the ${T.model} (standard ${LIDOPT[0]}mm${LIDOPT[1] ? `, upgrade ${LIDOPT[1]}mm` : ''}) - ask the user.`);
      x.upgrade = x.lid !== LIDOPT[0];
    }
    let rot = 0;
    if (JOB.client_manhole_bearing != null && JOB.client_manhole_bearing !== '') {
      rot = mod(T.roof_access - Number(JOB.client_manhole_bearing), 360);
      if (rot) NOZ.forEach(n => { n.client_bearing = Number(n.bearing); n.bearing = mod(Number(n.bearing) + rot, 360); });
    }
    const rot_txt = rot <= 180 ? `${g(rot)}° clockwise` : `${g(360 - rot)}° anticlockwise`;
    if (rot) say('INFO', `Client layout rotated ${rot_txt} so M1 is at the standard roof access (${T.roof_access}°).`);
    { const free = extraBosses(T).slice();
      for (const x of XLIDS) {
        if (!free.length) stop(`${x.tag}: no free manhole boss left on the ${T.model}.`);
        const want = (x.bearing == null || x.bearing === '') ? free[0] : mod(Number(x.bearing) + rot, 360);
        const b = free.reduce((a, q) => angd(q, want) < angd(a, want) ? q : a, free[0]); free.splice(free.indexOf(b), 1);
        if (x.bearing != null && x.bearing !== '' && angd(b, want) > 0.5) say('MOVED', `${x.tag} moved from ${g(mod(want - rot, 360))}° to the nearest manhole boss at ${g(mod(b - rot, 360))}°.`);
        x.bearing = b;
      } }
    const ROT_NOTE = rot ? `Client nozzle orientations rotated ${rot_txt} so M1 sits at the tank's standard roof access; relative positions unchanged.` : null;
    const SKY = pack.arr.sky; const skx = [], skz = [];
    for (let i = 0; i < SKY.length; i += 2) if (SKY[i] >= 0) { skx.push(SKY[i]); skz.push(SKY[i + 1]); }
    const roofZAt = r => interp(Math.abs(r), skx, skz);
    const LOW_PADS = (T.wall_pads || []).filter(q => q[1] !== T.z_flat);
    const was = n => `${g(n.bearing)}°` + (n.client_bearing != null ? ` (client ${g(n.client_bearing)}°)` : '');
    for (const n of NOZ) {
      n.bearing = mod(Number(n.bearing), 360);
      if (n.bottom) {   // cone base tanks: outlet at the very bottom of the cone, pointing down or out the side (Bradyn 27/11/2026)
        if (!T.cone) stop(`${n.tag}: a bottom outlet is only on the cone base tanks - ask the user.`);
        if (!['stub', 'thread'].includes(n.type)) stop(`${n.tag}: a bottom outlet must be a stub flange, pipe spigot or thread adaptor - ask the user.`);
        if (n.bottom === 'down') { n.bearing = 0; n.z = 0; n.height = 'BOTTOM'; continue; }
        const rbz = z => (T.cone_rb || 0.2 * R) + (R - (T.cone_rb || 0.2 * R)) * Math.max(0, z) / T.z_cone;
        const lo = n.fr + 10, hi = T.z_cone - n.fr - 25, zh = Number(n.height);
        n.z = isFinite(zh) && n.height !== '' && n.height != null ? zh : lo; n.height = n.z; n.height_note = 'bottom of cone';
        if (n.z < lo || n.z > hi) say('WARN', `${n.tag}: bottom outlet at ${g(n.z)} CL is outside the cone bottom (${g(lo)}-${g(hi)}) - confirm with the user.`);
        n.rcone = rbz(n.z); continue;
      }
      if (n.type === 'roof_stub') {
        n.r = Number(n.radius);
        if (!isFinite(n.r) || n.r < 0) stop(`${n.tag}: roof stub needs a radius (mm from the tank centre) - ask the user.`);
        if (n.r + n.fr > T.roof_r + LIDS[455][0] + 200 && n.r + n.fr > R - 150) say('WARN', `${n.tag}: roof stub at R${g(n.r)} is close to the roof edge - check it sits on a flat area.`);
        n.z = roofZAt(n.r); continue;
      }
      const h = n.height;
      let hk = (typeof h === 'string') ? h.trim().toLowerCase().replace(/[ _]/g, '') : null;
      if (['highlevel', 'hl', 'high'].includes(hk)) hk = 'tow';
      else if (['lowlevel', 'll', 'low', 'bottomofsidewall', 'bottomofwall'].includes(hk)) hk = 'min';
      if (hk === null && (h == null || h === '') && n.type !== 'level_gauge') {
        const d = (n.desc || '').toLowerCase();
        if (d.includes('high level') || d.includes('high-level')) hk = 'tow';
        else if (d.includes('low level') || d.includes('low-level')) hk = 'min';
      }
      // flanged fittings bolted through the wall (brass tank flange, PVC mesh overflow - Bradyn 22/11/2026) need a flat pad on corrugated walls
      n.padOnly = T.corrugated && ['brass', 'overflow'].includes(n.type); n.kind = n.type === 'brass' ? (n.finish === 'stainless' ? 'stainless tank flange' : 'brass flange') : 'PVC overflow';
      const inBand = z => T.base_band && z - n.fr >= (T.min_edge_base ?? 25) && z + n.fr <= T.base_band;
      // flat-walled tanks: a PVC overflow only goes on the raised rounded flats at the top of the tank (maximum volume;
      // Bradyn 23/11/2026) - never on the side wall
      if (n.type === 'overflow' && !T.corrugated && !T.shape && T.z_flat > Z_WALL && hk !== 'tot') {
        say('MOVED', `${n.tag}: PVC overflows on the ${T.model} go on a raised flat area at the top of the tank (maximum volume) - moved up from ${hk === 'tow' ? 'the top of the side wall' : hk === 'min' ? 'low level' : (h != null && h !== '' ? g(Number(h)) + ' CL' : 'the side wall')} to the nearest top pad.`);
        hk = 'tot';
      }
      if (n.padOnly) { if (hk === 'tow') hk = 'tot'; else if (hk === 'min' && LOW_PADS.length && !inBand(n.fr + Math.max(LOW_LEVEL_CLEAR, T.min_edge_base ?? 25))) hk = 'lowpad'; }
      if (['tow', 'topofwall', 'topofsidewall'].includes(hk)) { n.height = Z_WALL - n.fr - (T.min_edge_top || 0); n.height_note = 'top of side wall'; }
      else if (['min', 'aslowasallowed', 'bottom'].includes(hk)) { n.height = n.fr + Math.max(LOW_LEVEL_CLEAR, T.min_edge_base ?? 25); n.height_note = 'low level'; }
      else if (['lowpad', 'lowerpad'].includes(hk)) {
        if (!LOW_PADS.length) stop(`${n.tag}: ${T.model} has no low flat pads - give a height.`);
        const q = LOW_PADS.reduce((a, b) => angd(b[0], n.bearing) < angd(a[0], n.bearing) ? b : a);
        if (angd(q[0], n.bearing) > 0.5) { SPACING.push(`${n.tag} moved from ${g(n.bearing)}° to the low flat pad at ${g(q[0])}°.`); say('MOVED', SPACING[SPACING.length - 1]); }
        n.bearing = Number(q[0]); n.height = Number(q[1]);
      } else if (['upperpad', 'roofpad', 'tot', 'topoftank'].includes(hk)) n.height = 'ToT';
      if (n.type === 'level_gauge') {
        const r_in = R - GAUGE_XH_IN, r_out = R + GAUGE_OFF;
        let z_m = -1e9; for (let i = 0; i < 25; i++) z_m = Math.max(z_m, roofZAt(r_in + (R - r_in) * i / 24));
        n.xh = [r_in, z_m, R, z_m, r_out]; n.z = z_m;
        const offd = GAUGE_RIB_OFF / R / RAD;
        const set = new Set(); (T.gauge_ribs || T.pads).forEach(rb => [-1, 1].forEach(sg => set.add(Math.round(mod(rb + sg * offd, 360) * 10) / 10)));
        n.slots = [...set].sort((a, b) => a - b);
        const best = n.slots.reduce((a, b) => angd(b, n.bearing) < angd(a, n.bearing) ? b : a);
        if (angd(best, n.bearing) > 0.5) { SPACING.push(`${n.tag} (level gauge) moved from ${was(n)} to ${g(best)}° so its crosshead sits on top of a roof rib, offset from the rib centre.`); say('MOVED', SPACING[SPACING.length - 1]); }
        n.bearing = best; continue;
      }
      if (n.height === 'ToT') {
        n.z = T.z_tot_nozzle;
        const pad = T.pads.reduce((a, b) => angd(b, n.bearing) < angd(a, n.bearing) ? b : a);
        if (angd(pad, n.bearing) > 0.5) { SPACING.push(`${n.tag} moved from ${was(n)} to the nearest flat pad at ${g(pad)}°.`); say('MOVED', SPACING[SPACING.length - 1]); }
        n.bearing = pad;
      } else {
        if (n.height == null || n.height === '' || isNaN(Number(n.height))) stop(`${n.tag}: height missing - ask the user.`);
        n.z = Number(n.height);
        const FP = n.type === 'brass' && T.corrugated ? flatPanel(T) : null;
        if (FP && n.z >= FP.z[0] && n.z <= FP.z[1]) {   // flat panel below the manhole, beside the label
          const fb = flatSpotB(T, n.bearing, n.fr);
          if (fb != null && angd(fb, n.bearing) <= 30) {
            if (angd(fb, n.bearing) > 0.5) { SPACING.push(`${n.tag} moved from ${g(n.bearing)}° to ${g(fb)}° on the flat panel below the manhole, clear of the specifications label.`); say('MOVED', SPACING[SPACING.length - 1]); }
            n.bearing = fb; n.z = Math.min(Math.max(n.z, FP.z[0] + n.fr + 10), FP.z[1] - n.fr - 10); n.flatSpot = true;
          }
        }
        if (n.flatSpot) { /* placed on the flat panel */ }
        else if (n.padOnly && inBand(n.z)) n.band = true;   // plain band at the foot of a corrugated wall: any bearing (RT GAs: outlet at 12 o'clock, 110/120 CL)
        else if (n.padOnly) {
          const pads = T.wall_pads || [];
          const dist = q => Math.hypot(wd(q[0], n.bearing), q[1] - n.z);
          const best = pads.length ? pads.reduce((a, b) => dist(b) < dist(a) ? b : a) : null;
          if (best && angd(best[0], n.bearing) <= 10 && Math.abs(best[1] - n.z) <= 100) {
            if (angd(best[0], n.bearing) > 0.5 || Math.abs(best[1] - n.z) > 0.5) {
              SPACING.push(`${n.tag} (${n.kind}) moved from ${g(n.bearing)}° / ${g(n.z)} CL${n.client_bearing != null ? ` (client ${g(n.client_bearing)}°)` : ''} to the wall flat pad at ${g(best[0])}° / ${g(best[1])} CL.`);
              say('MOVED', SPACING[SPACING.length - 1]);
            }
            n.bearing = Number(best[0]); n.z = Number(best[1]);
          } else stop(`${n.tag}: ${n.type === 'brass' ? 'brass tank flanges' : 'PVC mesh overflows'} on a corrugated wall must sit on a flat pad (${pads.map(q => `${g(q[0])}°/${g(q[1])} CL`).join(', ')})${T.base_band ? ` or in the plain band at the foot of the tank (flange within ${T.min_edge_base ?? 25}-${T.base_band}mm)` : ''}. Ask the user to move it or use an extrusion welded stub flange / thread adaptor instead.`);
        }
        const lo = n.fr + (T.min_edge_base ?? 25), hi = Z_WALL - n.fr - (T.min_edge_top || 0);
        if (!n.flatSpot && !(lo <= n.z && n.z <= hi)) say('WARN', `${n.tag} at ${g(n.z)} CL is outside the side wall (flange must stay on it) (${g(lo)}-${g(hi)}) - confirm with the user.`);
      }
    }
    const gap = (a, b) => {
      if (a.bottom || b.bottom) return a.bottom && b.bottom && a.bottom === 'side' && b.bottom === 'side' ? angd(a.bearing, b.bearing) * RAD * Math.min(a.rcone, b.rcone) - a.fr - b.fr + 1e-6 * Math.abs(a.z - b.z) : 1e9;
      if ((a.type === 'roof_stub') !== (b.type === 'roof_stub')) return 1e9;
      if (a.type === 'roof_stub') { const P_ = q => [q.r * Math.sin(q.bearing * RAD), q.r * Math.cos(q.bearing * RAD)], [ax, ay] = P_(a), [bx, by] = P_(b); return Math.hypot(ax - bx, ay - by) - a.fr - b.fr; }
      for (const [g_, o_] of [[a, b], [b, a]]) if (g_.type === 'level_gauge') {
        const arc = angd(g_.bearing, o_.bearing) * RAD * R;
        return arc - o_.fr - (!['ToT', 'GAUGE'].includes(o_.height) ? GAUGE_POLE / 2 : 60);
      }
      if ((a.height === 'ToT') !== (b.height === 'ToT')) return 1e9;
      const r = (a.height !== 'ToT' || T.z_tot_nozzle <= Z_WALL) ? R : T.roof_r;
      return Math.hypot(SH ? SH.chord(a.bearing, b.bearing) : angd(a.bearing, b.bearing) * RAD * r, a.z - b.z) - a.fr - b.fr;
    };
    const gaugeLidOk = b => {
      const hx = (R - GAUGE_XH_IN) * Math.sin(b * RAD), hy = (R - GAUGE_XH_IN) * Math.cos(b * RAD);
      const lx = T.roof_r * Math.sin(LID.bearing * RAD), ly = T.roof_r * Math.cos(LID.bearing * RAD);
      return Math.hypot(hx - lx, hy - ly) >= LIDS[LID.lid][0] + 80;
    };
    const PL = T.spec_plate;
    const plateGap = (n, b) => { if (n.flatSpot) return 1e9;
      if (!PL || n.bottom || n.height === 'ToT' || n.type === 'level_gauge' || n.type === 'roof_stub') return 1e9;
      b = b == null ? n.bearing : b;
      // label extents in the model data include an 80 mm margin; fittings may now sit 20 mm from the printed label itself (Bradyn 27/11/2026)
      const hd = Math.max(0, PL.half_deg - PLATE_MARGIN / R / RAD), z0 = PL.z[0] + PLATE_MARGIN, z1 = PL.z[1] - PLATE_MARGIN;
      const dx = SH ? Math.max(0, SH.chord(b, PL.bearing) - Math.max(0, PL.half_w - PLATE_MARGIN)) : Math.max(0, (angd(b, PL.bearing) - hd) * RAD * R), dz = Math.max(0, z0 - n.z, n.z - z1);
      return Math.hypot(dx, dz) - n.fr;
    };
    const tagsOf = l => l.map(m => m.tag).join(', ');
    NOZ.forEach((n, i) => {
      const fixed = NOZ.slice(0, i);
      if (plateGap(n) < PLATE_GAP) {
        const orig = n.bearing;
        for (let step = 1; step <= 180; step++) {
          const ok = [mod(orig + step, 360), mod(orig - step, 360)].filter(b => plateGap(n, b) >= PLATE_GAP && fixed.every(m => gap(Object.assign({}, n, {bearing: b}), m) >= MIN_GAP));
          if (ok.length) { n.bearing = ok[0]; break; }
        }
        SPACING.push(`${n.tag} moved from ${g(orig)}°${n.client_bearing != null ? ` (client ${g(n.client_bearing)}°)` : ''} to ${g(n.bearing)}° to clear the specifications & serial number plate.`); say('MOVED', SPACING[SPACING.length - 1]);
      }
      const clash = fixed.filter(m => gap(n, m) < MIN_GAP);
      if (n.type === 'roof_stub') {
        const lx = T.roof_r * Math.sin(LID.bearing * RAD), ly = T.roof_r * Math.cos(LID.bearing * RAD), sx_ = n.r * Math.sin(n.bearing * RAD), sy_ = n.r * Math.cos(n.bearing * RAD);
        if (Math.hypot(lx - sx_, ly - sy_) - n.fr - LIDS[LID.lid][0] < MIN_GAP) stop(`${n.tag}: roof stub at ${g(n.bearing)}° / R${g(n.r)} clashes with ${LID.tag} - ask the user where it should go.`);
        if (clash.length) stop(`${n.tag}: roof stub clashes with ${tagsOf(clash)} - ask the user.`);
        return;
      }
      if (n.type === 'level_gauge') {
        if (gaugeLidOk(n.bearing) && !clash.length) return;
        const orig = n.bearing;
        const ok = n.slots.slice().sort((a, b) => angd(a, orig) - angd(b, orig)).filter(b => gaugeLidOk(b) && fixed.every(m => gap(Object.assign({}, n, {bearing: b}), m) >= MIN_GAP));
        if (!ok.length) stop(`${n.tag}: no free roof rib for the level gauge - ask the user.`);
        n.bearing = ok[0];
        const why = !gaugeLidOk(orig) ? `clear of ${LID.tag}` : `clear of ${tagsOf(clash)}`;
        SPACING.push(`${n.tag} (level gauge) moved from ${g(orig)}° to the next roof rib position at ${g(n.bearing)}° to keep it ${why}.`); say('MOVED', SPACING[SPACING.length - 1]); return;
      }
      if (!clash.length) return;
      if (n.height === 'ToT') {
        const free = T.pads.filter(p => fixed.every(m => gap(Object.assign({}, n, {bearing: p}), m) >= MIN_GAP));
        if (!free.length) stop(`${n.tag}: no free flat pad - ask the user.`);
        const p = free.reduce((a, b) => angd(b, n.bearing) < angd(a, n.bearing) ? b : a);
        SPACING.push(`${n.tag} moved from ${g(n.bearing)}° to the flat pad at ${g(p)}° to clear ${tagsOf(clash)}.`); n.bearing = p;
      } else {
        const orig = n.bearing;
        for (let step = 1; step <= 180; step++) {
          const ok = [mod(orig + step, 360), mod(orig - step, 360)].filter(b => fixed.every(m => gap(Object.assign({}, n, {bearing: b}), m) >= MIN_GAP));
          if (ok.length) { n.bearing = ok[0]; break; }
        }
        SPACING.push(`${n.tag} moved from ${g(orig)}°${n.client_bearing != null ? ` (client ${g(n.client_bearing)}°)` : ''} to ${g(n.bearing)}° to keep ${MIN_GAP}mm between flanges (${tagsOf(clash)}).`);
      }
      say('MOVED', SPACING[SPACING.length - 1]);
    });
    NOZ.forEach(n => { if (n.height === 'ToT') for (const x of XLIDS) if (angd(n.bearing, x.bearing) < 15) say('WARN', `${n.tag} is on the pad next to ${x.tag} - check access with the user.`); });
    NOZ.forEach(n => { if (n.height === 'ToT' && angd(n.bearing, LID.bearing) < 15) say('WARN', `${n.tag} is on the pad next to the manhole - check access with the user.`); });
    NOZ.forEach(n => say('INFO', `${n.tag}: ${g(n.bearing)}°, ${n.height === 'ToT' ? 'roof pad' : ''} ${g(n.z)} CL, flange Ø${(2 * n.fr).toFixed(0)}`));
    // nozzles above the side wall start inboard of the wall line: lengthen the spigot so the flange stands proud
    for (const n of NOZ) {
      n.rw = n.bottom === 'side' ? n.rcone : R;
      if (n.bottom) {
        if (n.bottom === 'down') { n.proj = n.proj || (n.stack.length ? n.stack[n.stack.length - 1][1] : 100); const need = n.proj + 50, have = T.lift || 0;
          if (have < need) say('WARN', `${n.tag}: the bottom outlet points down ${g(n.proj)}mm below the cone - it needs about ${g(need)}mm clear under the tank${T.stand ? ` (the ${T.stand.kind === 'raised' ? 'raised' : 'on-ground'} frame gives ${g(have)}mm)` : ' - use the raised frame or a plinth'}. Confirm with the user.`); }
        continue;
      }
      if (SH) {   // slimline: start point on the wall (set back on the roof-shoulder pads above the wall), square to the wall
        const inset = n.z > Z_WALL ? (T.pad_inset || 0) : 0, p = SH.pt(n.bearing), v = SH.nrm(n.bearing);
        n.nv = v; n.wp = [p[0] - v[0] * inset, p[1] - v[1] * inset];
        if (inset > 0.5 && n.stack.length) { const st = n.stack; n.stack = [[st[0][0], st[0][1] + inset, ...st[0].slice(2)]].concat(st.slice(1).map(q => [q[0] + inset, q[1] + inset, ...q.slice(2)])); }
        continue;
      }
      if (n.type !== 'level_gauge' && n.type !== 'roof_stub' && n.z > Z_WALL) {
        let rw = null; for (let i = 0; i < SKY.length; i += 2) if (SKY[i + 1] >= n.z) { rw = -SKY[i]; break; }
        if (rw == null) rw = -SKY[0];
        n.rw = rw;
        // only pipe-first fittings (stub flanges, spigots, thread adaptors) get a longer pipe; a brass flange or PVC overflow sits
        // on the raised flat's face as it is - stretching its first part drew the black backing washer as a long block (23/11/2026)
        const ext = ['brass', 'overflow'].includes(n.type) ? 0 : Math.max(0, (R - n.rw) / FS);
        if (ext > 0.5 && n.stack.length) { const st = n.stack; n.stack = [[st[0][0], st[0][1] + ext, ...st[0].slice(2)]].concat(st.slice(1).map(s => [s[0] + ext, s[1] + ext, ...s.slice(2)])); }
      }
    }
    return {T, NOZ, LID, LIDS_ALL: T.open_top ? [] : [LID].concat(XLIDS), pack, msgs, SPACING, ROT_NOTE, W_KG, say, SH};
  }

  // ------------------------------------------------------------------ fittings on the isometric picture (v1.18)
  // The iso pictures are raster renders cut from each GA (no 3D model). model.json iso_cam holds an orthographic camera
  // fitted to the picture (model-tools/iso_cam.py). Every fitting is built as a small 3D mesh at its true size, height and
  // bearing, rasterised with a depth buffer against a tank-shaped proxy (wall + roof profile), so fittings round the back
  // are hidden exactly as they would be. Returns an RGBA overlay (pack-image pixels) placed over the picture.
  const ISO_SS = 3, ISO_BIAS = 14;
  function isoFittings(T, NOZ, LIDarg, roofSlope, sky, imgW, imgH, opt) {
    const cam = T.iso_cam; if (!cam) return null;
    opt = opt || {};
    // per-moulding correction where the GA picture's wall flats sit lower than the camera fit puts them (checked against the
    // moulded pad in the picture, 23/11/2026); wall fittings only, scaled with height (the base matches the camera)
    const ZF = ISO_ZFIX[T.it_equiv || T.model] || 0;
    if (ZF) NOZ = NOZ.map(n => (n.type === 'roof_stub' || n.type === 'level_gauge' || !isFinite(n.z)) ? n : Object.assign({}, n, {z: n.z + ZF * n.z / 2225}));
    // fittings on the raised top flats: the GA picture's rounded flat ends sit higher than the camera fit puts them (checked against
    // the moulded flat in the picture, 27/11/2026) - top-flat fittings only
    const PF = (typeof GA_PADFIX_OVERRIDE !== 'undefined' ? GA_PADFIX_OVERRIDE : ISO_PADFIX)[T.it_equiv || T.model] || 0;
    // a top-flat fitting round the back of the tank only peeps over the roof line as a dark blob that looks cocked up
    // (ABCO TK01 IT14000 overflow at 180°, 30/11/2026): leave those out of the picture; the +PF lift was calibrated on front-facing flats only
    NOZ = NOZ.filter(n => !(n.height === 'ToT' && angd(n.bearing, (T.iso_cam || {}).az || 0) > 100));
    if (PF) NOZ = NOZ.map(n => n.height === 'ToT' && isFinite(n.z) ? Object.assign({}, n, {z: n.z + PF}) : n);
    const k = imgW / T.iso_size[0], SS = ISO_SS, a = cam.az * RAD, e = cam.el * RAD;
    const sc = cam.s * k * SS, OX = cam.ox * k * SS, OY = cam.oy * k * SS;
    const ca = Math.cos(a), sa = Math.sin(a), ce = Math.cos(e), se = Math.sin(e);
    const V = [sa * ce, ca * ce, se];                                  // towards the viewer
    const RT = [-ca, sa, 0], UP = [-sa * se, -ca * se, ce];             // screen right / up
    const nrm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const add = (p, q, f = 1) => [p[0] + q[0] * f, p[1] + q[1] * f, p[2] + q[2] * f];
    const LGT = nrm(add(add(V, UP, 0.75), RT, -0.55));
    const scr = p => [OX + sc * dot(p, RT), OY - sc * dot(p, UP), dot(p, V)];
    const hex = h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16));
    // ---- meshes: tris = [p0,p1,p2,rgb,strokeRgb,id]
    const tris = []; let ID = 1, BIAS = 0;   // BIAS: depth allowance against the tank proxy (roof parts: the proxy roof is the
    // highest roof profile all the way round, so it stands above the real roof at the manhole and pads)
    const tri = (p0, p1, p2, col, stk, id) => tris.push([p0, p1, p2, col, stk, id, BIAS]);
    const quad = (p0, p1, p2, p3, col, stk, id) => { tri(p0, p1, p2, col, stk, id); tri(p0, p2, p3, col, stk, id); };
    const basis = ax => { const t = Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]; const e1 = nrm(cross(ax, t)); return [e1, cross(ax, e1)]; };
    // frustum along axis ax from p0, length L, radii r0 -> r1, with end caps
    function cyl(p0, ax, L, r0, r1, fill, stroke, n = 28, caps = [true, true]) {
      const col = hex(fill), stk = hex(stroke), [e1, e2] = basis(ax), p1 = add(p0, ax, L), side = ID++, c0 = ID++, c1 = ID++;
      const ring = (c, r) => Array.from({length: n}, (_, i) => { const t = 2 * Math.PI * i / n; return add(add(c, e1, r * Math.cos(t)), e2, r * Math.sin(t)); });
      const A = ring(p0, r0), B = ring(p1, r1);
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; quad(A[i], A[j], B[j], B[i], col, stk, side); if (caps[0]) tri(p0, A[j], A[i], col, stk, c0); if (caps[1]) tri(p1, B[i], B[j], col, stk, c1); }
    }
    function box(c, ux, uy, uz, fill, stroke) {          // centre + half-axis vectors
      const col = hex(fill), stk = hex(stroke), P = (i, j, l) => add(add(add(c, ux, i), uy, j), uz, l);
      for (const [f, u, v] of [[ux, uy, uz], [uy, uz, ux], [uz, ux, uy]]) for (const sg of [-1, 1]) {
        const id = ID++, q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => add(add(add(c, f, sg), u, i), v, j));
        quad(q[0], q[1], q[2], q[3], col, stk, id);
      }
      return P;
    }
    const R = T.R;
    const rad = b => [Math.sin(b * RAD), Math.cos(b * RAD), 0];
    const tan = b => [Math.cos(b * RAD), -Math.sin(b * RAD), 0];
    for (const n of NOZ) {
      const u = rad(n.bearing);
      BIAS = n.height === 'ToT' ? 60 : 0;
      if (n.type === 'level_gauge') {
        const [r_in, , , z_m] = n.xh, rp = GAUGE_PLATE[1] * GAUGE_POLE / 2, rpipe = R + GAUGE_OFF, ztop = z_m - 70;
        const at = (r, z) => [u[0] * r, u[1] * r, z], tg = tan(n.bearing), Z = [0, 0, 1];
        box(at((R - 5 + rpipe) / 2, 5), add([0, 0, 0], u, (rpipe - R + 5) / 2), add([0, 0, 0], tg, rp), [0, 0, 5], '#3A3F44', '#1A1D1F');
        cyl(at(rpipe, 0), Z, 10, rp, rp, '#3A3F44', '#1A1D1F');
        cyl(at(rpipe, 10), Z, ztop - 10, GAUGE_POLE / 2, GAUGE_POLE / 2, C_.PV[0], '#6E757B');
        cyl(at(rpipe, ztop), Z, z_m - ztop, GAUGE_POLE * 0.65, GAUGE_POLE * 0.65, '#B9BEC2', '#6E757B');
        const zi = 150 + (ztop - 150) * 0.55;
        cyl(at(rpipe, zi), Z, 20, GAUGE_POLE * 0.7, GAUGE_POLE * 0.7, '#B9BEC2', '#6E757B', 28, [true, false]);
        cyl(at(rpipe, zi + 20), Z, 30, GAUGE_POLE * 0.7, GAUGE_POLE * 0.7, '#D7262E', '#9A1A20', 28, [false, false]);
        cyl(at(rpipe, zi + 50), Z, 20, GAUGE_POLE * 0.7, GAUGE_POLE * 0.7, '#B9BEC2', '#6E757B', 28, [false, true]);
        const r1 = rpipe + 20; BIAS = 80;
        box(at((r_in + r1) / 2, z_m + 12.5), add([0, 0, 0], u, (r1 - r_in) / 2), add([0, 0, 0], tg, 20), [0, 0, 12.5], '#DDE1E4', '#7E868C');
        continue;
      }
      if (n.bottom === 'down') {   // cone base tank: straight down from the cone tip
        BIAS = 30; const Z = [0, 0, -1];
        for (const [t0, t1, rr, fill, stroke] of n.stack) cyl([0, 0, -t0], Z, t1 - t0, rr, rr, fill, stroke);
        continue;
      }
      if (n.type === 'roof_stub') {
        BIAS = 60; const Z = [0, 0, 1], c0 = [u[0] * n.r, u[1] * n.r, n.z];
        for (const [t0, t1, rr, fill, stroke] of n.stack) cyl(add(c0, Z, t0), Z, t1 - t0, rr, rr, fill, stroke);
        cyl(add(c0, Z, n.stack[n.stack.length - 1][1] + 0.6), Z, 0.8, n.face.bore, n.face.bore, '#0E0F10', '#0E0F10', 24);
        continue;
      }
      const r0 = n.rw || R;
      for (const [t0, t1, rr, fill, stroke] of n.stack) cyl([u[0] * (r0 + t0), u[1] * (r0 + t0), n.z], u, t1 - t0, rr, rr, fill, stroke);
      const tip = n.stack.length ? n.stack[n.stack.length - 1][1] : 0, f = n.face, pt = [u[0] * (r0 + tip + 0.6), u[1] * (r0 + tip + 0.6), n.z];
      if (f.bore) cyl(pt, u, 0.8, f.bore, f.bore, '#0E0F10', '#0E0F10', 24);
      if (f.mesh) cyl(pt, u, 0.8, f.mesh, f.mesh, C_.MESH[0], C_.MESH[1], 24);
    }
    for (const LID of (Array.isArray(LIDarg) ? LIDarg : [LIDarg])) if (LID) {
      // the lid sits on top of its moulded boss: never hide it behind the proxy roof. The proxy roof is the silhouette (highest
      // point at each radius - ribs and the boss itself), so its outer half was being buried, leaving the lid looking offset (23/11/2026)
      BIAS = 5000;
      const b = LID.bearing, u = rad(b), tg = tan(b), [, lr] = LIDS[LID.lid];
      const N = nrm(add([0, 0, Math.cos(roofSlope)], u, Math.sin(roofSlope)));   // roof falls away towards the wall
      const U = nrm(cross(tg, N));                                              // in-plane radial direction
      const c0 = [u[0] * T.roof_r, u[1] * T.roof_r, T.roof_z], P = (x, y, z) => add(add(add(c0, tg, x), U, y), N, z);
      cyl(c0, N, LID_T, lr, lr - 4, '#26292B', '#111315', 40);
      const hl = lr * 0.62;
      box(P(0, 0, LID_T + 4.5), add([0, 0, 0], tg, hl), add([0, 0, 0], U, lr * 0.06), add([0, 0, 0], N, 4.5), '#1E2124', '#111315');
      for (const sg of [-1, 1]) box(P(sg * lr * 0.56, 0, LID_T + HANDLE_T / 2), add([0, 0, 0], tg, lr * 0.07), add([0, 0, 0], U, lr * 0.06), add([0, 0, 0], N, HANDLE_T / 2), '#1E2124', '#111315');
      if (LID.vent_tag) {
        cyl(P(0, 0, LID_T), N, 5, 76, 76, C_.PV[0], C_.PV[1], 48);                                  // flange screwed to the lid
        cyl(P(0, 0, LID_T + 5), N, 8, 60, 60, C_.PVS[0], C_.PV[1], 40, [false, false]);              // neck (in the cap's shadow)
        const prof = VENT_CAP;
        for (let i = 0; i < prof.length - 1; i++) cyl(P(0, 0, LID_T + 13 + prof[i][1]), N, prof[i + 1][1] - prof[i][1], prof[i][0], Math.max(prof[i + 1][0], 0.01), C_.PV[0], i === 0 ? C_.PV[1] : C_.PV[0], 48, [i === 0, false]);   // one smooth cap: only its bottom lip outlined
      }
    }
    if (!tris.length) return null;
    // ---- screen bounds of the fittings (crop the buffers to them)
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const S3 = tris.map(t => { const q = [scr(t[0]), scr(t[1]), scr(t[2])]; for (const p of q) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); } return q; });
    const pad = 4 * SS;
    // not clipped to the picture: a low nozzle at the front sticks out below the tank base (Bradyn 22/11/2026: flange was cut off)
    x0 = Math.floor((x0 - pad) / SS) * SS; y0 = Math.floor((y0 - pad) / SS) * SS;
    x1 = Math.ceil((x1 + pad) / SS) * SS; y1 = Math.ceil((y1 + pad) / SS) * SS;
    const BW = x1 - x0, BH = y1 - y0; if (BW <= 0 || BH <= 0) return null;
    const depth = new Float32Array(BW * BH).fill(-1e12), idb = new Int32Array(BW * BH), colb = new Uint8ClampedArray(BW * BH * 3);
    const strk = new Map();
    function raster(q, id, rgb) {
      const [A, B, C] = q.map(p => [p[0] - x0, p[1] - y0, p[2]]);
      const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); if (Math.abs(area) < 1e-9) return;
      const mnx = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))), mxx = Math.min(BW - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
      const mny = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))), mxy = Math.min(BH - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
      for (let y = mny; y <= mxy; y++) {
        const py = y + 0.5;
        for (let x = mnx; x <= mxx; x++) {
          const px = x + 0.5;
          const w0 = ((B[0] - px) * (C[1] - py) - (B[1] - py) * (C[0] - px)) / area;
          const w1 = ((C[0] - px) * (A[1] - py) - (C[1] - py) * (A[0] - px)) / area, w2 = 1 - w0 - w1;
          if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
          const z = w0 * A[2] + w1 * B[2] + w2 * C[2], o = y * BW + x;
          if (z <= depth[o]) continue;
          depth[o] = z; idb[o] = id;
          if (rgb) { colb[3 * o] = rgb[0]; colb[3 * o + 1] = rgb[1]; colb[3 * o + 2] = rgb[2]; }
        }
      }
    }
    // tank proxy (depth only): base, side wall and the roof profile, revolved; pushed back slightly so wall-mounted parts win
    {
      const prof = T.cone ? [[0, 0], [T.cone_rb || R * 0.2, 0], [R, T.z_cone], [R, T.z_wall]] : [[0, 0], [R, 0], [R, T.z_wall]];
      const sk = []; for (let i = 0; i < sky.length; i += 2) if (sky[i] >= 0) sk.push([sky[i], sky[i + 1]]);
      sk.sort((p, q) => q[0] - p[0]); sk.forEach(p => { if (p[0] < R) prof.push([p[0], Math.max(p[1], T.z_wall)]); }); prof.push([0, prof[prof.length - 1][1]]);
      const NS = 120;
      for (let i = 0; i < NS; i++) {
        const t0 = 2 * Math.PI * i / NS, t1 = 2 * Math.PI * (i + 1) / NS;
        for (let j = 0; j < prof.length - 1; j++) {
          const P = (r, z, t) => { const q = scr([r * Math.sin(t), r * Math.cos(t), z]); q[2] -= ISO_BIAS; return q; };
          const [ra, za] = prof[j], [rb, zb] = prof[j + 1];
          const q = [P(ra, za, t0), P(ra, za, t1), P(rb, zb, t1), P(rb, zb, t0)];
          raster([q[0], q[1], q[2]], -1, null); raster([q[0], q[2], q[3]], -1, null);
        }
      }
    }
    tris.forEach((t, i) => {
      const [p0, p1, p2, col, stk, id, bias] = t;
      let nv = nrm(cross(add(p1, p0, -1), add(p2, p0, -1))); if (dot(nv, V) < 0) nv = nv.map(v => -v);
      const lam = Math.max(0, dot(nv, LGT)), f = 0.42 + 0.58 * lam, sp = 255 * 0.16 * Math.pow(lam, 10);
      raster(bias ? S3[i].map(q => [q[0], q[1], q[2] + bias]) : S3[i], id, col.map(c => Math.min(255, c * f + sp)));
      strk.set(id, stk);
    });
    // ---- outlines where a fitting face meets another face, the tank or the background; then box-filter down to picture pixels
    const OW = BW / SS, OH = BH / SS, out = new Uint8ClampedArray(OW * OH * 4);
    const isEdge = o => { const id = idb[o], x = o % BW, y = (o - x) / BW;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy2 = y + dy; if (xx < 0 || yy2 < 0 || xx >= BW || yy2 >= BH) continue; const o2 = yy2 * BW + xx; if (idb[o2] !== id) return true; }
      return false; };
    for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) {
      let r = 0, g_ = 0, b = 0, c = 0;
      for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
        const o = (y * SS + j) * BW + x * SS + i; if (idb[o] <= 0) continue;
        let px = [colb[3 * o], colb[3 * o + 1], colb[3 * o + 2]];
        if (isEdge(o)) { const s = strk.get(idb[o]); px = [s[0] * 0.8, s[1] * 0.8, s[2] * 0.8]; }
        r += px[0]; g_ += px[1]; b += px[2]; c++;
      }
      if (!c) continue;
      const q = 4 * (y * OW + x); out[q] = r / c; out[q + 1] = g_ / c; out[q + 2] = b / c; out[q + 3] = Math.round(255 * c / (SS * SS));
    }
    return {data: out, width: OW, height: OH, x: x0 / SS, y: y0 / SS, nTris: tris.length};
  }

  // minimal RGBA PNG encoder (stored deflate blocks; jsPDF recompresses) - keeps the engine free of extra libraries
  function pngRGBA(data, w, h) {
    const raw = new Uint8Array((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; raw.set(data.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1); }
    const nb = Math.ceil(raw.length / 65535) || 1, z = new Uint8Array(2 + raw.length + nb * 5 + 4); let o = 0;
    z[o++] = 0x78; z[o++] = 0x01;
    for (let i = 0; i < nb; i++) {
      const st = i * 65535, len = Math.min(65535, raw.length - st);
      z[o++] = i === nb - 1 ? 1 : 0; z[o++] = len & 255; z[o++] = len >> 8; z[o++] = ~len & 255; z[o++] = (~len >> 8) & 255;
      z.set(raw.subarray(st, st + len), o); o += len;
    }
    let a = 1, b = 0; for (let i = 0; i < raw.length; i++) { a = (a + raw[i]) % 65521; b = (b + a) % 65521; }
    z[o++] = b >> 8; z[o++] = b & 255; z[o++] = a >> 8; z[o++] = a & 255;
    const CRC = pngRGBA.crc || (pngRGBA.crc = Array.from({length: 256}, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }));
    const chunks = [], chunk = (type, d) => {
      const out = new Uint8Array(12 + d.length), dv = new DataView(out.buffer); dv.setUint32(0, d.length);
      for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i); out.set(d, 8);
      let c = 0xFFFFFFFF; for (let i = 4; i < 8 + d.length; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
      dv.setUint32(8 + d.length, (c ^ 0xFFFFFFFF) >>> 0); chunks.push(out);
    };
    const ih = new Uint8Array(13), dv = new DataView(ih.buffer); dv.setUint32(0, w); dv.setUint32(4, h); ih[8] = 8; ih[9] = 6;
    chunk('IHDR', ih); chunk('IDAT', z.subarray(0, o)); chunk('IEND', new Uint8Array(0));
    const sig = [137, 80, 78, 71, 13, 10, 26, 10], tot = 8 + chunks.reduce((t, c) => t + c.length, 0), png = new Uint8Array(tot);
    png.set(sig, 0); let q = 8; for (const c of chunks) { png.set(c, q); q += c.length; } return png;
  }

  // ------------------------------------------------------------------ drawing helpers (shared by every sheet)
  function makePen(doc) {
    const F = 'normal', FB = 'bold';
    const yy = y => H - y;
    const lw = w => doc.setLineWidth(w * PT);
    const dash = d => doc.setLineDashPattern(d ? d.map(v => v * PT) : [], 0);
    function line(x1, y1, x2, y2, w = 0.25, col = CHAR, d = null) { doc.setDrawColor(col); lw(w); dash(d); doc.line(x1, yy(y1), x2, yy(y2)); dash(null); }
    function style(lwv, fill) { return lwv && fill != null ? 'FD' : fill != null ? 'F' : 'S'; }
    function rect(x, y, w, h, lwv = 0.25, col = CHAR, fill = null) {
      doc.setDrawColor(col); lw(lwv || 0.0001); if (fill != null) doc.setFillColor(fill);
      if (!lwv && fill == null) return; doc.rect(x, yy(y + h), w, h, style(lwv, fill));
    }
    function rrect(x, y, w, h, r, lwv, col, fill) { doc.setDrawColor(col); lw(lwv); doc.setFillColor(fill); doc.roundedRect(x, yy(y + h), w, h, r, r, 'FD'); }
    function circle(x, y, r, lwv = 0.25, col = CHAR, fill = null, d = null) {
      doc.setDrawColor(col); lw(lwv || 0.0001); dash(d); if (fill != null) doc.setFillColor(fill);
      if (lwv || fill != null) doc.circle(x, yy(y), r, style(lwv, fill)); dash(null);
    }
    function ellipse(x, y, rx, ry, lwv, col, fill = null) {
      doc.setDrawColor(col); lw(lwv || 0.0001); if (fill != null) doc.setFillColor(fill);
      if (lwv || fill != null) doc.ellipse(x, yy(y), Math.max(rx, 1e-4), Math.max(ry, 1e-4), style(lwv, fill));
    }
    function text(x, y, s, size = 7, font = F, col = CHAR, anchor = 'l', angle = 0) {
      s = String(s); doc.setFont('Arial', font); doc.setFontSize(size); doc.setTextColor(col);
      if (!angle) { doc.text(s, x, yy(y), {align: {l: 'left', c: 'center', r: 'right'}[anchor], baseline: 'alphabetic'}); return; }
      const w = doc.getTextWidth(s), off = anchor === 'c' ? w / 2 : anchor === 'r' ? w : 0, a = angle * RAD;
      doc.text(s, x - off * Math.cos(a), yy(y - off * Math.sin(a)), {angle, baseline: 'alphabetic'});
    }
    function poly(pts, lwv = 0.3, col = CHAR, fill = null, close = true) {
      doc.setDrawColor(col); lw(lwv || 0.0001); if (fill != null) doc.setFillColor(fill);
      doc.moveTo(pts[0][0], yy(pts[0][1])); for (let i = 1; i < pts.length; i++) doc.lineTo(pts[i][0], yy(pts[i][1]));
      if (close) doc.close();
      if (lwv && fill != null) doc.fillStroke(); else if (fill != null) doc.fill(); else doc.stroke();
    }
    const bubble = (x, y, tag, r = 3.0) => { circle(x, y, r, 0.3, BLUE, WHITE); text(x, y - 1.05, tag, 6.4, F, BLUE, 'c'); };
    const leader = (x1, y1, x2, y2) => { line(x1, y1, x2, y2, 0.2, BLUE); };
    function arrow(x, y, ang, size = 1.6, col = DIM) {
      const a = ang * RAD, c = Math.cos(a), s = Math.sin(a);
      poly([[x, y], [x - size * c + 0.5 * size * s, y - size * s - 0.5 * size * c], [x - size * c - 0.5 * size * s, y - size * s + 0.5 * size * c]], 0.1, col, col);
    }
    function vdim(x, y1, y2, label, xext = null, size = 5.6) {
      line(x, y1, x, y2, 0.2, DIM); arrow(x, y1, -90, 1.3); arrow(x, y2, 90, 1.3);
      if (xext != null) { line(xext, y1, x + 1, y1, 0.15, DIM); line(xext, y2, x + 1, y2, 0.15, DIM); }
      text(x - 0.9, (y1 + y2) / 2, label, size, F, DIM, 'c', 90);
    }
    function replay(arr, fx, fy, lwv = 0.3, col = CHAR) {
      doc.setDrawColor(col); lw(lwv); doc.setLineCap('round'); doc.setLineJoin('round');
      for (let i = 0; i < arr.length; i += 4) { doc.moveTo(fx(arr[i]), yy(fy(arr[i + 1]))); doc.lineTo(fx(arr[i + 2]), yy(fy(arr[i + 3]))); }
      doc.stroke(); doc.setLineCap('butt'); doc.setLineJoin('miter');
    }
    const pickScale = (span, opts) => { for (const s of opts) if (span / s <= 1) return s; return opts[opts.length - 1]; };

    // rich paragraphs (notes + table cells): <b>..</b>, <br/>, &deg; &reg; &amp;
    function tokens(s, base) {
      const out = []; let bold = base === FB;
      const ENT = {deg: '°', reg: '®', le: '≤', ge: '≥', lt: '<', gt: '>', nbsp: ' ', quot: '"', apos: "'", times: '×', plusmn: '±', ndash: '–', mdash: '—'};
      s = String(s).replace(/&(deg|reg|le|ge|lt|gt|nbsp|quot|apos|times|plusmn|ndash|mdash);/g, (m, k) => ENT[k]).replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/\n/g, '<br/>');
      for (const part of s.split(/(<b>|<\/b>|<br\/>)/)) {
        if (part === '<b>') bold = true; else if (part === '</b>') bold = base === FB; else if (part === '<br/>') out.push({br: true});
        else part.replace(/&amp;/g, '&').split(/(\s+)/).forEach(w => { if (w) out.push({w, font: bold ? FB : F}); });
      }
      return out;
    }
    function wrap(toks, width, size) {
      const lines = [[]]; let x = 0;
      doc.setFontSize(size);
      for (const t of toks) {
        if (t.br) { lines.push([]); x = 0; continue; }
        doc.setFont('Arial', t.font); const w = doc.getTextWidth(t.w);
        const sp = /^\s+$/.test(t.w);
        if (sp) { if (lines[lines.length - 1].length) { lines[lines.length - 1].push({...t, w: ' ', ww: doc.getTextWidth(' ')}); x += doc.getTextWidth(' '); } continue; }
        if (x + w > width + 1e-6 && lines[lines.length - 1].length) {
          const cur = lines[lines.length - 1]; while (cur.length && /^\s+$/.test(cur[cur.length - 1].w)) cur.pop();
          lines.push([]); x = 0;
        }
        lines[lines.length - 1].push({...t, ww: w}); x += w;
      }
      lines.forEach(l => { while (l.length && /^\s+$/.test(l[l.length - 1].w)) l.pop(); });
      return lines;
    }
    function drawLines(lines, x, top, size, leading, col) {
      lines.forEach((l, i) => {
        let cx = x; const by = top - size * 0.905 * PT - i * leading * PT;
        for (const t of l) { text(cx, by, t.w, size, t.font, col); cx += t.ww; }
      });
    }
    function para(x, top, width, s, size, leading, font, col, bullet) {
      const ind = bullet ? 6 * PT : 0;
      const lines = wrap(tokens(s, font), width - ind, size);
      if (bullet) text(x, top - size * 0.905 * PT, bullet, size, font, col);
      drawLines(lines, x + ind, top, size, leading, col);
      return lines.length * leading * PT;
    }

    function fitText(x, y, s, maxW, size, font, col, anchor = 'l') {   // shrink to fit a box (title block)
      doc.setFont('Arial', font); let sz = size; doc.setFontSize(sz);
      while (sz > 4 && doc.getTextWidth(String(s)) > maxW) { sz -= 0.25; doc.setFontSize(sz); }
      text(x, y, s, sz, font, col, anchor);
    }
    return {fitText, yy, lw, dash, line, style, rect, rrect, circle, ellipse, text, poly, bubble, leader, arrow, vdim, replay, pickScale, tokens, wrap, drawLines, para, F, FB, doc};
  }

  // ------------------------------------------------------------------ sheet furniture shared by single-tank and system drawings
  function newSheet(env) {
    let doc = env.doc;
    if (!doc) { doc = new env.jsPDF({orientation: 'landscape', unit: 'mm', format: [W, H], compress: true}); if (env.multi) env.doc = doc; }
    else doc.addPage([W, H], 'landscape');
    if (!doc.__coercoFonts) {
      doc.addFileToVFS('GA-Regular.ttf', env.fonts.regular); doc.addFont('GA-Regular.ttf', 'Arial', 'normal');
      doc.addFileToVFS('GA-Bold.ttf', env.fonts.bold); doc.addFont('GA-Bold.ttf', 'Arial', 'bold');
      doc.__coercoFonts = true;
    }
    return doc;
  }
  // ------------------------------------------------------------------ Coerco drafting template (v2.0, 02/12/2026)
  // Copied from Engineering's SolidWorks A3 GA template (73532-GA-001, 74043-GA-001 etc.): zone-grid border A-H / 1-6,
  // title block along the bottom (approval, revisions, finish/material, tolerances, logo + proprietary note, scale/sheet/
  // projection, drawn/checked/approved, client/project/description/part no./drawing no./weight/revision). Values in blue.
  const TB_TOP = 48.6, FR_IN = [10, 12.6, 410, 287.1];
  const initials = s => String(s || '').trim().split(/[\s.]+/).filter(Boolean).map(w => w[0].toUpperCase()).join('').slice(0, 3);
  function draftSheet(P, env, o) {
    const {doc, line, rect, text, yy, fitText, circle, poly} = P, F = 'normal', FB = 'bold';
    const [x0, y0, x1, y1] = FR_IN;
    rect(5, 7.7, 410, 284.4, 0.35, BLACK); rect(x0, y0, x1 - x0, y1 - y0, 0.5, BLACK);
    'ABCDEFGH'.split('').forEach((c, i) => {
      const xc = 35 + 50 * i;
      text(xc, 288.4, c, 11, F, BLACK, 'c'); text(xc, 8.9, c, 11, F, BLACK, 'c');
      if (i) { line(10 + 50 * i, y1, 10 + 50 * i, 292.1, 0.25, BLACK); line(10 + 50 * i, 7.7, 10 + 50 * i, y0, 0.25, BLACK); }
    });
    const rowH = (y1 - y0) / 6;
    for (let j = 0; j < 6; j++) {
      const yc = y1 - rowH * (j + 0.5);
      text(7.5, yc - 1.4, String(j + 1), 11, F, BLACK, 'c'); text(412.5, yc - 1.4, String(j + 1), 11, F, BLACK, 'c');
      if (j) { const yl = y1 - rowH * j; line(5, yl, x0, yl, 0.25, BLACK); line(x1, yl, 415, yl, 0.25, BLACK); }
    }
    // ---- title block
    const T0 = y0, T1 = TB_TOP, lwT = 0.25;
    line(x0, T1, x1, T1, 0.5, BLACK);
    for (const x of [74.7, 182.7, 222.1, 279.2, 306.2, 316.6, 333.2]) line(x, T0, x, T1, x === 74.7 || x === 182.7 || x === 222.1 || x === 279.2 || x === 333.2 ? 0.35 : lwT, BLACK);
    // approval
    [['APPROVED', 12.0], ['REVISE', 34.5], ['REJECTED', 52.4]].forEach(([lab, x]) => { circle(x + 2.2, 41.6, 2.2, 0.25, BLACK); text(x + 4.8, 40.4, lab, 8, F, BLACK); });
    [['BY:', 33.5, 18], ['COMP.:', 27.3, 24], ['DATE:', 21.3, 22], ['SIGN.:', 15.1, 22.4]].forEach(([lab, y, xs]) => { text(12.4, y - 1.2, lab, 8, F, BLACK); line(xs, y - 0.3, 72.6, y - 0.3, 0.25, BLACK); });
    // revisions
    line(74.7, 44.6, 222.1, 44.6, lwT, BLACK); line(74.7, 36.6, 222.1, 36.6, lwT, BLACK);
    for (const y of [40.6, 32.6, 28.6, 24.6, 20.6, 16.6]) line(74.7, y, 182.7, y, lwT, BLACK);
    for (const x of [81.2, 147.7, 154.7, 161.6, 168.7]) line(x, T0, x, 44.6, lwT, BLACK);
    text(128.7, 45.6, 'REVISIONS', 6, F, BLACK, 'c');
    [['REV.', 78], ['DESCRIPTION', 114.5], ['BY', 151.2], ['CHK', 158.2], ['APV', 165.2], ['DATE', 175.7]].forEach(([s, x]) => text(x, 41.6, s, 6, F, BLACK, 'c'));
    const revs = (o.revisions && o.revisions.length ? o.revisions : [[o.rev, 'ISSUED FOR APPROVAL', o.date]]).slice(-7);
    revs.forEach(([rv, what, dt, by], i) => {
      const yb = 37.6 - 4 * i;
      text(78, yb, rv, 6, F, BLUE, 'c'); fitText(114.5, yb, String(what).toUpperCase(), 64, 6, F, BLUE, 'c');
      text(151.2, yb, by || o.drawn_init || '', 6, F, BLUE, 'c'); text(175.7, yb, dt || '', 6, F, BLUE, 'c');
    });
    // finish / material / tolerances
    text(183.4, 45.6, 'FINISH:', 5.8, F, BLACK); fitText(191.8, 45.6, String(o.finish || 'TO BE CONFIRMED').toUpperCase(), 30, 5.8, F, BLUE);
    text(183.4, 41.6, 'MATERIAL:', 5.8, F, BLACK); fitText(195.6, 41.6, String(o.material || 'LLDPE').toUpperCase(), 26, 5.8, F, BLUE);
    text(202.4, 33.5, 'TOLERANCES IF NOT SPECIFIED', 5.2, F, BLACK, 'c'); text(202.4, 31.4, '(COARSE SERIES, METALS)', 5.2, F, BLACK, 'c');
    line(182.7, 30.5, 222.1, 30.5, lwT, BLACK);
    text(183.5, 28.1, 'LINEAR:', 5.2, F, BLACK); text(206.4, 28.1, 'NOMINAL DIMENSION', 5.2, F, BLACK, 'c');
    for (const y of [27.6, 24.6, 21.6, 18.6]) line(y === 18.6 ? 182.7 : 188.9, y, 222.1, y, 0.18, BLACK);
    line(182.7, 18.6, 222.1, 18.6, 0.18, BLACK);
    const tc = [188.9, 194.4, 199.9, 205.4, 210.9, 216.4, 221.9];
    tc.slice(0, -1).forEach(x => line(x, 18.6, x, 27.6, 0.18, BLACK));
    text(183.3, 25.3, 'OVER', 5.2, F, BLACK); text(184.4, 22.3, 'TO', 5.2, F, BLACK); text(183.5, 19.4, 'TOL.', 5.2, F, BLACK);
    [['6', '30', '±0.5'], ['30', '120', '±0.8'], ['120', '400', '±1.2'], ['400', '1000', '±2.0'], ['1000', '6000', '±3.0'], ['6000', '', '±5.0']].forEach(([a, b, t], i) => {
      const xc = (tc[i] + tc[i + 1]) / 2; text(xc, 25.3, a, 5.2, F, BLACK, 'c'); if (b) text(xc, 22.3, b, 5.2, F, BLACK, 'c'); text(xc, 19.4, t, 5.2, F, BLACK, 'c'); });
    text(183.5, 16.2, 'ANGULAR:', 5.2, F, BLACK); text(188, 13.3, 'FORMED: ±1°', 5.2, F, BLACK); text(205.9, 13.3, 'OTHER: ±0.5°', 5.2, F, BLACK);
    // logo + proprietary note
    if (env.logo) { const lw_ = 22, lh = lw_ * env.logo.h / env.logo.w; doc.addImage(env.logo.bytes, 'PNG', 223.3, yy(30.6 + lh / 2), lw_, lh, 'logo', 'FAST'); }
    text(246.6, 44.3, 'PROPRIETARY &', 6, FB, BLACK); text(246.6, 41.9, 'CONFIDENTIAL', 6, FB, BLACK);
    ['THIS DOCUMENT & ITS', 'CONTENTS ARE THE', 'PROPERTY OF COERCO, &', 'MUST NOT BE REPRODUCED,', 'COPIED OR OTHERWISE', 'COMMUNICATED, WHETHER',
      'AS A WHOLE OR IN PART, TO', 'ANY THIRD PARTY WITHOUT', 'WRITTEN CONSENT FROM', 'COERCO.'].forEach((s, i) => text(246.6, 36.9 - 2.47 * i, s, 5.6, F, BLACK));
    // scale / sheet / projection
    line(279.2, 36.6, 333.2, 36.6, lwT, BLACK); line(279.2, 24.6, 333.2, 24.6, lwT, BLACK); line(288.2, 24.6, 288.2, T1, lwT, BLACK);
    text(283.7, 43.2, 'SCALE', 6, F, BLACK, 'c'); text(283.7, 38.2, o.scale || 'NTS', 8, F, BLUE, 'c');
    text(297.2, 43.2, 'DIMENSIONS IN', 6, F, BLACK, 'c'); text(297.2, 40.7, 'MM U.O.S.', 6, F, BLACK, 'c');
    text(283.7, 29, 'A3', 10, F, BLACK, 'c'); text(297.2, 32, 'SHEET', 6, F, BLACK, 'c'); text(297.2, 28, String(o.sheet || '1 OF 1'), 7.2, F, BLUE, 'c');
    { const cx = 286.5, cy = 18.6; circle(cx, cy, 3.4, 0.25, BLACK); circle(cx, cy, 1.9, 0.25, BLACK); line(cx - 5, cy, cx + 5, cy, 0.18, BLACK); line(cx, cy - 4.6, cx, cy + 4.6, 0.18, BLACK);
      poly([[294.5, cy - 1.6], [294.5, cy + 1.6], [303.5, cy + 3.2], [303.5, cy - 3.2]], 0.25, BLACK); line(292.5, cy, 305, cy, 0.18, BLACK); }
    // drawn / checked / approved
    [['DWG BY', 'DWG DATE', 43.6, o.drawn_init, o.date], ['CHK BY', 'CHK DATE', 31.6, o.checked, o.checked_date], ['APV BY', 'APV DATE', 19.6, o.approved, o.approved_date]].forEach(([a, b, y, va, vb]) => {
      text(311.4, y, a, 5.5, F, BLACK, 'c'); text(324.9, y, b, 5.5, F, BLACK, 'c');
      if (va) text(311.4, y - 5, va, 7, F, BLUE, 'c'); if (vb) fitText(324.9, y - 5, vb, 15.5, 7, F, BLUE, 'c'); });
    // client block
    for (const y of [40.9, 33.1, 25.4, 19.0]) line(333.2, y, x1, y, lwT, BLACK);
    line(343.3, 25.4, 343.3, T1, lwT, BLACK); line(395.4, T0, 395.4, 25.4, lwT, BLACK);
    [['CLIENT', 43.8, o.client], ['PRO.', 36, o.project], ['DESCR.', 28.3, o.descr]].forEach(([k, y, v]) => {
      text(338.2, y, k, 5.5, F, BLACK, 'c');
      const lines = P.wrap(P.tokens(String(v || '').toUpperCase().replace(/&/g, '&amp;'), F), 64, 7);
      if (lines.length > 1) { const l2 = P.wrap(P.tokens(String(v || '').toUpperCase().replace(/&/g, '&amp;'), F), 64, 6); P.drawLines(l2.slice(0, 2), 345.2, y + 3.4, 6, 6.6, BLUE); }
      else fitText(345.2, y, String(v || '').toUpperCase(), 64, 7, F, BLUE);
    });
    text(335.9, 23.0, 'PART NO.', 5.5, F, BLACK); fitText(364.3, 19.8, String(o.part_no || ''), 50, 7, F, BLUE, 'c');
    text(335.9, 16.5, 'DRAWING NO.', 5.5, F, BLACK); fitText(364.3, 13.6, String(o.drawing_no || ''), 50, 7, F, BLUE, 'c');
    text(402.7, 23.0, 'WEIGHT(KG)', 5.5, F, BLACK, 'c'); text(402.7, 19.8, o.weight != null ? String(o.weight) : '', 7, F, BLUE, 'c');
    text(402.7, 16.5, 'REVISION', 5.5, F, BLACK, 'c'); text(402.7, 13.6, String(o.rev || ''), 7, F, BLUE, 'c');
  }
  // system overview and spool sheets: their (older) content is drawn as before and scaled into the template's drawing area
  function sysCTM(doc) {
    const k = 72 / 25.4, sc = 0.92, tx = (420 - 404 * sc) / 2 - 8 * sc, ty = 50.5 - 34 * sc;
    doc.saveGraphicsState(); doc.setCurrentTransformationMatrix(new doc.Matrix(sc, 0, 0, sc, tx * k, ty * k));
  }
  function approvalBox(P, ax, ay, aw, ah = 44) {
    const {rect, text, circle, line} = P, F = 'normal', FB = 'bold';
    rect(ax, ay, aw, ah, 0.6, CHAR); rect(ax, ay + ah - 6, aw, 6, 0, CHAR, CHAR);
    text(ax + 2, ay + ah - 4.2, 'CLIENT APPROVAL', 7, FB, WHITE);
    [['APPROVED', 0], ['REVISE', 1], ['REJECTED', 2]].forEach(([lab, i]) => { const bx = ax + 4 + i * (aw - 6) / 3; circle(bx, ay + ah - 11, 1.6, 0.35, CHAR); text(bx + 2.8, ay + ah - 12.1, lab, 6.2, FB, CHAR); });
    ['By:', 'Company:', 'Date:', 'Signature:'].forEach((lab, i) => { const y2 = ay + ah - 18.5 - i * 6.2; text(ax + 2, y2, lab, 6.2, FB, CHAR); line(ax + 17, y2 - 0.6, ax + aw - 3, y2 - 0.6, 0.25, GREY, [1, 1]); });
    text(ax + 2, ay + 1.8, 'Please mark changes in red pen and return a signed copy to Coerco.', 5.2, F, GREY);
  }
  function titleBlock(P, env, o) {
    const {doc, line, rect, text, yy, fitText} = P, F = 'normal', FB = 'bold';
    const tb_y = 8, tb_h = 26;   // v1.19: approval block + logo on the left, no address lines
    line(8, tb_y + tb_h, W - 8, tb_y + tb_h, 0.6);
    // client approval block bottom-left of the title block (Engineering's layout; Bradyn 22/11/2026), Coerco logo beside it
    {
      const ax = 8, aw = 63;
      rect(ax, tb_y + tb_h - 4.2, aw, 4.2, 0, CHAR, CHAR);
      text(ax + 1.8, tb_y + tb_h - 3, 'CLIENT APPROVAL', 5.2, FB, WHITE);
      text(ax + aw - 1.5, tb_y + tb_h - 3, 'MARK CHANGES IN RED PEN', 3.9, F, '#C9CED3', 'r');
      [['APPROVED', 0], ['REVISE', 21], ['REJECTED', 38]].forEach(([lab, dx]) => { P.circle(ax + 3.3 + dx, tb_y + 18.6, 1.25, 0.3, CHAR); text(ax + 5.4 + dx, tb_y + 17.8, lab, 5, FB, CHAR); });
      ['BY:', 'COMPANY:', 'DATE:', 'SIGN:'].forEach((lab, i) => { const y2 = tb_y + 13.2 - i * 3.75; text(ax + 1.8, y2, lab, 4.8, FB, CHAR); line(ax + 14, y2 - 0.4, ax + aw - 2, y2 - 0.4, 0.2, GREY, [0.8, 0.8]); });
      line(ax + aw, tb_y, ax + aw, tb_y + tb_h, 0.4);
      if (env.logo) { const lw_ = 21, lh = lw_ * env.logo.h / env.logo.w; doc.addImage(env.logo.bytes, 'PNG', ax + aw + 2.5, yy(tb_y + (tb_h + lh) / 2), lw_, lh, 'logo', 'FAST'); }
    }
    line(96, tb_y, 96, tb_y + tb_h, 0.4);
    const tb_rows = [['CLIENT', o.client], ['ATTENTION', o.attention || '-'], ['COERCO REF', o.ref || ''], [o.tagLabel || 'TANK TAG', o.tag]];
    tb_rows.forEach(([k_, v], i) => { const y2 = tb_y + tb_h - 4.6 - i * 4.7; text(99, y2, k_, 5.5, FB, GREY); fitText(118, y2, v, 66, 6.8, F, CHAR); });
    line(186, tb_y, 186, tb_y + tb_h, 0.4);
    text(189, tb_y + 19.5, 'DRAWING TITLE', 5.5, FB, GREY); fitText(189, tb_y + 14.5, o.title, 85, 9, FB, CHAR);
    fitText(189, tb_y + 10, o.sub, 85, 7, F, CHAR);
    rect(189, tb_y + 2.2, 44, 5, 0, ORANGE, ORANGE); text(211, tb_y + 3.7, 'FOR CLIENT APPROVAL', 6.5, FB, WHITE, 'c');
    text(235, tb_y + 5.3, 'INDICATIVE DRAWING ONLY.', 5.4, FB, ORANGE); fitText(235, tb_y + 2.6, o.caveat2 || 'EXACT NOZZLE HEIGHTS MAY VARY.', 39, 5.4, FB, ORANGE);
    line(276, tb_y, 276, tb_y + tb_h, 0.4);
    const grid = [[['DRAWING NO.', o.drawing_no || ''], ['REVISION', o.rev], ['SHEET', o.sheet || '1 OF 1']],
      [['DATE', o.date], ['SCALE', o.scale || 'AS SHOWN @ A3'], ['MATERIAL', o.material || 'LLDPE']],
      [['PART NO.', o.part_no || '-'], ['BASE DWG', o.base_dwg || '-'], ['UNITS', 'mm U.N.O.']],
      [['DRAWN BY', String(o.drawn || '').toUpperCase()], ['CHECKED BY', o.checked || ''], ['APPROVED BY', o.approved || '']]];
    const cxs = [278, 323.5, 369];
    grid.forEach((rowg, i) => {
      const y2 = tb_y + tb_h - (i + 1) * (tb_h / 4);
      if (i) line(276, y2 + tb_h / 4, W - 8, y2 + tb_h / 4, 0.2, GREY);
      rowg.forEach(([k_, v], j) => { text(cxs[j], y2 + 3.9, k_, 4.6, FB, GREY); fitText(cxs[j], y2 + 1.1, v, 42, 6.2, i === 0 ? FB : F, CHAR); });
    });
    line(321.5, tb_y, 321.5, tb_y + tb_h, 0.2, GREY); line(367, tb_y, 367, tb_y + tb_h, 0.2, GREY);
    const revs = o.revisions || [[o.rev, 'Issued for client approval', o.date]];
    const ry = tb_y + tb_h;
    rect(276, ry, W - 8 - 276, 5, 0.25, CHAR, ZEBRA);
    text(278, ry + 1.7, revs.slice().reverse().map(([rv, what, dt]) => `REV ${rv}: ${String(what).toUpperCase()} ${dt}`).join('   |   '), 5.2, F, CHAR);
    text(98, ry + 1.6, 'PROPRIETARY & CONFIDENTIAL - This drawing and its contents are the property of Coerco Pty Ltd and must not be reproduced, copied or communicated to any third party without written consent from Coerco.', 4.6, F, GREY);
  }

  // ------------------------------------------------------------------ drawing
  function build(JOB, pack, env) {
    const L = layout(JOB, pack); pack = L.pack;
    const {T, NOZ, msgs, SPACING, ROT_NOTE, W_KG, say, SH} = L; let LID = L.LID; const LIDALL = L.LIDS_ALL || [LID], LIFT = T.lift || 0;
    const R = T.R, Z_WALL = T.z_wall, Z_FLAT = T.z_flat, Z_TOT = T.z_tot;
    const RA = b => SH ? Math.hypot(...SH.pt(b)) : R;          // wall radius along a bearing (round tanks: R)
    const HWV = phi => SH ? SH.hw(phi) : R;                     // half width of the tank in the elevation from phi
    const COL = findColour(env.colours, JOB.colour);
    if (!COL) { const e = new Error(`Colour '${JOB.colour}' not in colours.json - ask the user which colour.`); e.stop = true; msgs.push(['STOP', e.message]); e.msgs = msgs; throw e; }
    const SWATCH = COL.hex || '#B9BCB4';
    if (!COL.hex) say('WARN', `No swatch hex for ${COL.coerco} - tank tint shown neutral grey.`);
    const TINT = mix(SWATCH, 0.42);
    // roof slope at the manhole, from the roof profile
    // Bradyn 23/11/2026: the lid sits level on its moulded boss in every view (as the GAs show), not tilted with the roof
    const LID_LEVEL = false;   // 23/11/2026 review: level only where the boss is level (flat-walled tanks, below); corrugated bosses follow the roof slope
    const ROOF_SLOPE = (() => {
      const S = pack.arr.sky, xs = [], zs = []; for (let i = 0; i < S.length; i += 2) if (S[i] >= 0) { xs.push(S[i]); zs.push(S[i + 1]); }
      const r = T.roof_r; if (r < 60 || SH || LID_LEVEL) return 0;
      if (T.roof_slope_deg != null) return T.roof_slope_deg * Math.PI / 180;   // measured rim tilt (22/11/2026)
      if (!T.corrugated) return 0;   // flat-walled tanks: manhole sits on a level moulded platform (Bradyn 23/11/2026)
      return Math.max(0, Math.atan((interp(r - 60, xs, zs) - interp(r + 60, xs, zs)) / 120));
    })();
    const doc = newSheet(env);          // env.doc: add this drawing as the next page of a multi-sheet PDF (system drawings)
    const F = 'normal', FB = 'bold', UID = env.uid = (env.uid || 0) + 1;
    if (!env.keepProps) doc.setProperties({title: `${(JOB.drawing_no || 'GA') + ' - '}${JOB.client} - ${JOB.tank_tag} ${T.model} GA - Rev ${JOB.rev}`, author: 'Coerco Pty Ltd'});
    const PEN = makePen(doc), {yy, lw, dash, line, style, rect, rrect, circle, ellipse, text, poly, bubble, leader, arrow, vdim, replay, pickScale, tokens, wrap, drawLines, para} = PEN;
    // ---------------------------------------------------------------- tank notes (drafting standard v2.0, 02/12/2026)
    // short numbered TANK NOTES as on Engineering's GAs, plus the indicative-drawing line and anything specific to this job
    const qty = JOB.qty || 1;
    const capL = (String(T.title || '').match(/([\d,]+)\s*LITRE/i) || [])[1];
    const NOTES = [];
    if (capL) NOTES.push(`NOMINAL TANK VOLUME IS ${capL} Li.`);
    if (W_KG) NOTES.push(`TANK EMPTY MASS IS ${gc(W_KG)} KG.`);
    NOTES.push(T.water ? 'TANK WAS DESIGNED & MANUFACTURED IN ACCORDANCE WITH AS 4766. SG 1.0 WATER TANK.' : 'TANK WAS DESIGNED & MANUFACTURED IN ACCORDANCE WITH AS 4766.');
    if (!T.water) NOTES.push(`TANK S.G. VALUE IS ${JOB.sg}`);
    if (T.stand) NOTES.push(`SUPPLIED ON A HOT DIP GALVANISED STEEL FRAME, ${T.stand.kind === 'raised' ? 'RAISED' : 'ON GROUND'} (${T.stand.code})${LIFT ? `: TANK BASE ${gc(LIFT)} MM ABOVE GROUND` : ''}.`);
    const rigid = !T.water || NOZ.some(n => ['stub', 'thread', 'roof_stub'].includes(n.type));
    if (rigid) NOTES.push('RUBBER BELLOWS MUST BE USED WHEN CONNECTING RIGID PIPING, VALVING, OR INSTRUMENTATION TO ANY TANK CONNECTION.',
      'ALL PIPING, VALVING, & INSTRUMENTATION TO BE SUPPORTED INDEPENDENTLY OF THE TANK AND TANK CONNECTIONS.');
    if (NOZ.some(n => n.comp)) NOTES.push(`COMPENSATING PLATES FITTED TO ALL WELDED NOZZLES DN300 & LARGER (${NOZ.filter(n => n.comp).map(n => n.tag).join(', ')}).`);
    const idp = JOB.rio_tinto ? 'RIO' : (/^[CD]$/i.test(String(JOB.wind_region || '').trim()) ? String(JOB.wind_region).trim().toUpperCase() : null);
    if (idp === 'RIO') NOTES.push('ID PLATE (SIGN-10-05) INCLUDING CERTIFIED DRY WEIGHT FITTED DURING MANUFACTURE.', 'SWL STICKERS (SIGN-10-03) FITTED TO ALL LIFTING LUGS.');
    else if (idp) NOTES.push(`WIND REGION ${idp}: ID PLATE (SIGN-10-05) FITTED DURING MANUFACTURE.`);
    if (ROT_NOTE) NOTES.push(ROT_NOTE.toUpperCase());
    SPACING.forEach(s_ => NOTES.push(s_.toUpperCase()));
    (JOB.extra_notes || []).forEach(s_ => NOTES.push(String(s_).toUpperCase()));
    NOTES.push('NOZZLE HEIGHTS TO CENTRELINE ABOVE TANK BASE. INDICATIVE DRAWING ONLY. EXACT NOZZLE HEIGHTS MAY VARY.');

    // ---------------------------------------------------------------- top view
    // v1.19 layout (Bradyn 22/11/2026): approval moved into the title block, so the top view grows to ~120 mm across
    // v2.0: top view top-left as on Engineering's GAs (~85 mm across)
    const TOP_D = 96, s1 = pickScale(2 * R, [10, 15, 20, 25, 30, 40, 50, 60, 75, 100].map(s => s * TOP_D)) / TOP_D, S1 = 1 / s1;
    const cx = 124, cy = 224, Rp = R * S1;
    const pol = (r, ang) => [cx + r * S1 * Math.sin(ang * RAD), cy + r * S1 * Math.cos(ang * RAD)];
    if (SH) poly(SH.poly().map(([x, y_]) => [cx + x * S1, cy + y_ * S1]), 0, CHAR, TINT); else circle(cx, cy, Rp, 0, CHAR, TINT);
    if (cy + HWV(0) * S1 + 14 > FR_IN[3] || cy - HWV(180) * S1 - 22 < 150) say('WARN', 'Top view is tight for the sheet - check the layout.');
    replay(pack.arr.top, x => cx + x * S1, v => cy + v * S1, 0.22);
    const segPoly = (ang, r0, r1, hw) => {
      const ux = Math.sin(ang * RAD), uy = Math.cos(ang * RAD), px = uy, py = -ux;
      return [[cx + ux * r0 + px * hw, cy + uy * r0 + py * hw], [cx + ux * r1 + px * hw, cy + uy * r1 + py * hw],
        [cx + ux * r1 - px * hw, cy + uy * r1 - py * hw], [cx + ux * r0 - px * hw, cy + uy * r0 - py * hw]];
    };
    for (const n of NOZ) {
      if (n.bottom === 'down') { circle(cx, cy, n.fr * S1, 0.25, '#5A5F64', null, [0.8, 0.6]); circle(cx, cy, n.od / 2 * S1, 0.2, '#5A5F64', null, [0.8, 0.6]); n.plan_tip = [cx + n.fr * S1 * 0.7, cy - n.fr * S1 * 0.7]; n.plan_dir = 135; continue; }
      if (n.type === 'roof_stub') {   // seen from above: backing ring with bolt holes, collar, bore
        if (n.spigot) { const [x, y_] = pol(n.r, n.bearing); circle(x, y_, n.od / 2 * S1, 0.25, '#000000', C_.PE[0]); circle(x, y_, n.od * 0.41 * S1, 0.2, '#555A5E', '#0E0F10'); n.plan_tip = [x, y_]; continue; }
        const [x, y_] = pol(n.r, n.bearing), [fod, , , pcd, nh, hd] = RINGS[n.table][n.od];
        const ring = (n.finish || 'galv') === 'galv' ? C_.GALV : C_.SS;
        circle(x, y_, fod / 2 * S1, 0.25, ring[1], ring[0]);
        for (let j = 0; j < nh; j++) { const a = (180 / nh + 360 * j / nh) * RAD; circle(x + pcd / 2 * S1 * Math.cos(a), y_ + pcd / 2 * S1 * Math.sin(a), Math.max(hd / 2 * S1, 0.15), 0.1, ring[1], WHITE); }
        circle(x, y_, STUB[n.od][1] / 2 * S1, 0.25, '#000000', C_.PE[0]); circle(x, y_, n.od * 0.41 * S1, 0.2, '#555A5E', '#0E0F10');
        n.plan_tip = [x, y_]; continue;
      }
      const sc = S1 * FS, r0 = (n.rw || R) * S1 - (n.height !== 'ToT' ? 0.1 : 0.4);
      if (n.wp) {   // slimline: square to the wall from its wall point
        const [wx, wy] = n.wp, [vx, vy] = n.nv, at = (t, h) => [cx + (wx + vx * t) * S1 + vy * h * S1, cy + (wy + vy * t) * S1 - vx * h * S1];
        for (const [t0, t1, rad, fill, stroke] of n.stack) poly([at(t0 * FS, rad * FS), at(t1 * FS, rad * FS), at(t1 * FS, -rad * FS), at(t0 * FS, -rad * FS)], 0.25, stroke, fill);
        n.plan_tip = at((n.stack.length ? n.stack[n.stack.length - 1][1] : 0) * FS, 0); n.plan_dir = Math.atan2(vx, vy) / RAD;
        continue;
      }
      if (n.bottom === 'side') {   // under the tank in plan: hidden lines, only what pokes out past the wall shown solid
        for (const [t0, t1, rad] of n.stack) { const P_ = segPoly(n.bearing, r0 + t0 * sc, r0 + t1 * sc, rad * sc).concat([segPoly(n.bearing, r0 + t0 * sc, r0 + t1 * sc, rad * sc)[0]]);
          for (let q = 0; q < 4; q++) line(P_[q][0], P_[q][1], P_[q + 1][0], P_[q + 1][1], 0.18, '#5A5F64', [0.8, 0.6]); }
        n.plan_tip = pol((n.rw || R) + (n.stack.length ? n.stack[n.stack.length - 1][1] : 0), n.bearing); continue;   // leader to the hidden fitting itself
      }
      for (const [t0, t1, rad, fill, stroke] of n.stack) poly(segPoly(n.bearing, r0 + t0 * sc, r0 + t1 * sc, rad * sc), 0.25, stroke, fill);
      if (n.face && n.face.inner) {   // tank flange inside the wall: EPDM washer then the flange, hidden lines
        const [tf, rh, re] = n.face.inner, w0 = r0 - TANK_WALL * sc, hp = pts => { const P_ = pts.concat([pts[0]]); for (let q = 0; q < 4; q++) line(P_[q][0], P_[q][1], P_[q + 1][0], P_[q + 1][1], 0.18, '#5A5F64', [0.8, 0.6]); };
        hp(segPoly(n.bearing, w0 - 5 * sc, w0, re * sc)); hp(segPoly(n.bearing, w0 - (5 + tf) * sc, w0 - 5 * sc, rh * sc));
      }
      n.plan_tip = pol(R + (n.stack.length ? n.stack[n.stack.length - 1][1] : 0) * FS, n.bearing);
      if (n.type === 'level_gauge') {
        const a = n.bearing * RAD, ux = Math.sin(a), uy = Math.cos(a), px = Math.cos(a), py = -Math.sin(a);
        const rp = GAUGE_PLATE[1] * GAUGE_POLE / 2 * sc, ra = Rp - 0.2, rc = Rp + GAUGE_OFF * sc;
        const pts = [[cx + ux * ra + px * rp, cy + uy * ra + py * rp]];
        for (let k = 0; k < 19; k++) { const an = (-90 + 10 * k) * RAD, dr = rp * Math.cos(an), dt = -rp * Math.sin(an); pts.push([cx + ux * (rc + dr) + px * dt, cy + uy * (rc + dr) + py * dt]); }
        pts.push([cx + ux * ra - px * rp, cy + uy * ra - py * rp]);
        poly(pts, 0.2, '#1A1D1F', '#3A3F44');
        poly(segPoly(n.bearing, Rp - GAUGE_XH_IN * S1, Rp + (GAUGE_OFF + 20) * sc, 18 * sc), 0.25, '#7E868C', '#DDE1E4');
        const [gx, gy] = pol(R + GAUGE_OFF * FS, n.bearing);
        circle(gx, gy, GAUGE_POLE / 2 * sc * 1.25, 0.3, '#7E868C', '#B9BEC2');
        circle(gx, gy, GAUGE_POLE / 2 * sc, 0.3, '#6E757B', C_.PV[0]);
        n.plan_tip = pol(R + (GAUGE_OFF + GAUGE_POLE / 2) * FS, n.bearing);
      }
    }
    for (const LIDx of LIDALL) { LID = LIDx;
    const [ring_r, lid_r, hl_] = LIDS[LID.lid];
    {
      const [x, y_] = pol(T.roof_r, LID.bearing);
      // boss top in tank colour, thin black screw lid, slim handle bar across it, white vent cap in the centre
      circle(x, y_, ring_r * S1, 0.35, CHAR, TINT); circle(x, y_, lid_r * S1, 0.3, '#111315', '#26292B');
      const a = (LID.bearing + 90) * RAD, ux = Math.sin(a), uy = Math.cos(a), px = uy, py = -ux;
      const hl = lid_r * 0.62 * S1, hw = lid_r * 0.06 * S1;
      poly([[x + ux * hl + px * hw, y_ + uy * hl + py * hw], [x - ux * hl + px * hw, y_ - uy * hl + py * hw],
        [x - ux * hl - px * hw, y_ - uy * hl - py * hw], [x + ux * hl - px * hw, y_ + uy * hl - py * hw]], 0.2, '#111315', '#1E2124');
      if (LID.vent_tag) { circle(x, y_, 76 * S1, 0.35, C_.PV[1], C_.PV[0]); circle(x, y_, 64 * S1, 0.15, C_.PV[1]); circle(x, y_, 14 * S1, 0.12, C_.PV[1]); }
      LID.plan_xy = [x, y_]; LID.plan_r = ring_r * S1;
    }
    } LID = L.LID;
    const LABELS = [];
    for (const ang of [0, 90, 180, 270]) {   // cardinal bearings in blue (Engineering's GAs)
      const [x, y_] = pol(RA(ang) + ([0, 180].includes(ang) ? 9 : 8) / S1, ang);
      LABELS.push([x, y_]);
      text(x, y_ - 1.4, `${ang}°`, 8, F, BLUE, 'c');
    }
    { const ex = HWV(0) * S1, ey = HWV(90) * S1;
      line(cx, cy - ey - 4, cx, cy + ey + 4, 0.15, GREY, [4, 1, 1, 1]); line(cx - ex - 4, cy, cx + ex + 4, cy, 0.15, GREY, [4, 1, 1, 1]); }
    const occupied = NOZ.map(n => n.bearing).concat(LIDALL.map(x => x.bearing));
    const dscore = b => Math.min(...occupied.map(o => angd(b, o)));
    const dia_b = [300, 160, 120, 330, 60, 30].reduce((a, b) => dscore(b) > dscore(a) ? b : a);
    if (SH) text(cx, cy - HWV(90) * S1 - 15.5, `${pyround(SH.len)} x ${pyround(SH.wid)} O/A`, 6.5, FB, DIM, 'c');
    else{
      const [rx, ry_] = pol(RA(dia_b), dia_b); const sg = Math.sin(dia_b * RAD) < 0 ? -1 : 1, sv = Math.cos(dia_b * RAD) < 0 ? -1 : 1;
      const lx = rx + sg * 10, ly = ry_ + sv * 10, lab = `Ø${pyround(2 * R)}`, wl = 17;
      line(rx, ry_, lx, ly, 0.2, BLUE); line(lx, ly, lx + sg * wl, ly, 0.2, BLUE); arrow(rx, ry_, Math.atan2(-sv, -sg) / RAD, 1.8, BLUE);
      text(lx + sg * wl / 2, ly + 1.2, lab, 8, F, BLUE, 'c'); text(lx + sg * wl / 2, ly - 3.6, 'TANK DIA', 8, F, BLUE, 'c');
      LABELS.push([lx + sg * wl / 2, ly]);
    }
    const PLAN_B = [];
    for (const n of NOZ) {
      const a = (n.plan_dir ?? n.bearing) * RAD, [tx, ty] = n.plan_tip, ux = Math.sin(a), uy = Math.cos(a), vx = Math.cos(a), vy = -Math.sin(a);
      const cands = [[6.5, 0], [3, 8], [3, -8], [9, 9], [9, -9], [12, 0], [5, 15], [5, -15]];
      const busy = PLAN_B.concat(LABELS, LIDALL.map(x => x.plan_xy));
      const score = cd => { const bx = tx + cd[0] * ux + cd[1] * vx, by = ty + cd[0] * uy + cd[1] * vy; return Math.min(...busy.map(([qx, qy]) => Math.hypot(bx - qx, by - qy))); };
      const best = cands.find(cd => score(cd) >= 8) || cands.reduce((p, q) => score(q) > score(p) ? q : p);
      const bx = tx + best[0] * ux + best[1] * vx, by = ty + best[0] * uy + best[1] * vy;
      PLAN_B.push([bx, by]); bubble(bx, by, n.tag);
      if (n.bottom !== 'down' && n.type !== 'roof_stub' && ![0, 90, 180, 270].some(c => angd(c, n.bearing) < 0.5)) {   // bearing beside the bubble, as on Engineering's GAs
        const dg = `${g(pyround(n.bearing))}°`, sx = Math.sin(n.bearing * RAD), sy = Math.cos(n.bearing * RAD);
        if (Math.abs(sx) > 0.35) text(bx + (sx > 0 ? 3.9 : -3.9), by - 1.2, dg, 8, F, BLUE, sx > 0 ? 'l' : 'r');
        else text(bx, by + (sy > 0 ? 4.2 : -6.6), dg, 8, F, BLUE, 'c');
      }
      const Ln = Math.hypot(bx - tx, by - ty) || 1;
      leader(tx - 0.6 * Math.sin(a), ty - 0.6 * Math.cos(a), bx - 3 * (bx - tx) / Ln, by - 3 * (by - ty) / Ln);
    }
    for (const LID of LIDALL) {
      const [x, y_] = LID.plan_xy, a = LID.bearing * RAD;
      for (const [tag, da, rr] of [[LID.tag, 0.6, LID.plan_r * 0.7], [LID.vent_tag, -0.6, 0.6]]) {
        if (!tag) continue;
        const bx = x + 11 * Math.sin(a + da), by = y_ + 11 * Math.cos(a + da); bubble(bx, by, tag);
        if (tag === LID.tag && ![0, 90, 180, 270].some(c => angd(c, LID.bearing) < 0.5)) { const sx = Math.sin(a + da); text(bx + (sx >= 0 ? 3.9 : -3.9), by - 1.2, `${g(LID.bearing)}°`, 8, F, BLUE, sx >= 0 ? 'l' : 'r'); }
        leader(x + rr * Math.sin(a + da), y_ + rr * Math.cos(a + da), bx - 2.6 * Math.sin(a + da), by - 2.6 * Math.cos(a + da));
      }
    }
    text(cx, cy - HWV(0) * S1 - 20, 'TOP VIEW', 15, FB, BLUE, 'c');

    // ---------------------------------------------------------------- schedule
    const conn = n => {
      if (n.conn) return n.conn;
      if ((n.type === 'stub' || n.type === 'roof_stub') && n.spigot) return `Extrusion Welded Pipe Spigot - ${n.od}mm X ${SPIGOT_LEN}mm (plain end, no flange)`;
      if (n.type === 'stub' || n.type === 'roof_stub') return `${n.table === 'A' ? 'ANSI 150' : 'Table ' + n.table}, ${(n.finish || 'galv') === 'galv' ? 'galv' : 'stainless steel'} backing ring`;
      if (n.type === 'brass') { const d = BRASS_DIM[n.size]; return `${n.finish === 'stainless' ? '316 SS' : 'Brass'}, ${d[4]} male${d[5] ? ' x ' + d[5] + ' female' : ''}`; }
      if (n.type === 'overflow') return 'Mesh outlet (elbow inside, facing up)';
      if (n.type === 'thread') return `${THREAD[n.od][0]} BSP ${(n.gender || 'male') === 'male' ? 'male' : 'female'} thread`;
      if (n.type === 'level_gauge') return 'SS crosshead screwed to roof; HDPE base plate welded to wall';
      return 'Std';
    };
    const service = n => n.service || String(n.desc || '').split(' - ')[0] || '-';
    const dnOf = n => (n.type === 'stub' || n.type === 'roof_stub') ? `DN${STUB[n.od][0]}` : n.type === 'thread' ? `${THREAD[n.od][0]} BSP` : n.type === 'brass' ? `${n.size}mm BSP`
      : n.type === 'overflow' ? `${n.size}mm` : n.type === 'level_gauge' ? '56mm pipe' : '-';
    const projOf = n => (n.type === 'stub' || n.type === 'roof_stub') ? g(n.proj) : n.type === 'brass' ? g(n.proj) : n.type === 'thread' ? '100' : n.type === 'overflow' ? '68' : '-';
    const connShort = n => (n.type === 'stub' || n.type === 'roof_stub') && n.spigot ? `Pipe spigot ${n.od}mm X ${SPIGOT_LEN}mm` : (n.type === 'stub' || n.type === 'roof_stub') ? `${ringName(n.table)} flange (${(n.finish || 'galv') === 'galv' ? 'galv' : 'SS'})` : conn(n);
    const natural = (a, b) => String(a.tag).localeCompare(String(b.tag), undefined, {numeric: true});
    // v2.0 schedule: Engineering's columns and wording (NOZZLE | FLANGE DN | SPIGOT O.D. | CONNECTION SUBSCRIPTION | SERVICE
    // DESCRIPTION | HEIGHT | POS'N | PROJ'N | RED PEN MARK-UPS), upper case, black on white, red mark-up header
    const fin = n => (n.finish || 'galv') === 'galv' ? 'GALV' : 'SS';
    const connD = n => {
      if (n.conn) return String(n.conn).toUpperCase();
      const cp = n.comp ? ' w/ COMPENSATING PLATE' : '';
      if ((n.type === 'stub' || n.type === 'roof_stub') && n.spigot) return `HDPE PIPE SPIGOT ${n.od} X ${SPIGOT_LEN} (PLAIN END)${cp}`;
      if (n.type === 'stub' || n.type === 'roof_stub') return `${n.table === 'A' ? 'ANSI 150' : `TABLE '${n.table}'`} FLANGE (${fin(n)})${cp}`;
      if (n.type === 'brass') { const d = BRASS_DIM[n.size]; return `${n.finish === 'stainless' ? '316 SS' : 'BRASS'} TANK FLANGE (${d[4]} MALE)`; }
      if (n.type === 'overflow') return 'PVC MESH OVERFLOW';
      if (n.type === 'thread') return `PE WELDED ${THREAD[n.od][0]} ${(n.gender || 'male') === 'male' ? 'MALE' : 'FEMALE'} BSP ADAPTOR${cp}`;
      if (n.type === 'level_gauge') return 'TAL-10 LIQUIDATOR';
      return 'MANUFACTURER STD';
    };
    const flDN = n => (n.type === 'stub' || n.type === 'roof_stub' || n.type === 'thread') ? g(STUB[n.od][0]) : n.type === 'brass' || n.type === 'overflow' ? g(n.size) : '-';
    const projD = n => n.type === 'level_gauge' ? '-' : (n.type === 'stub' || n.type === 'roof_stub' || n.type === 'brass') && n.proj != null ? g(pyround(n.proj)) : n.type === 'thread' ? '100' : n.type === 'overflow' ? '68' : '-';
    const rows = NOZ.slice().sort(natural).map(n => {
      const hgt = n.bottom === 'down' ? 'BOTTOM' : n.type === 'level_gauge' ? '-' : n.type === 'roof_stub' || n.height === 'ToT' ? 'ON ROOF' : g(pyround(n.z));
      return [n.tag, flDN(n), ['stub', 'thread', 'roof_stub'].includes(n.type) ? g(n.od) : '-', connD(n), String(service(n)).toUpperCase(), hgt,
        n.bottom === 'down' ? 'CENTRE' : `${g(pyround(n.bearing))}°`, projD(n), ''];
    });
    for (const LID of LIDALL) {
      rows.push([LID.tag, g(LID.lid), '-', LID.vent_tag ? 'VENTED SCREW LID AND RING ASSEMBLY' : 'MANUFACTURER STD', LID === L.LID ? 'MANHOLE' : 'MANHOLE (EXTRA)', 'ON ROOF', `${g(LID.bearing)}°`, '-', '']);
      if (LID.vent_tag) rows.push([LID.vent_tag, '100', '-', `WEATHERPROOF VENT COWL (IN ${LID.tag})`, 'VENT', 'ON ROOF', `${g(LID.bearing)}°`, '-', '']);
    }
    const tw = [12.9, 14.9, 15.3, 36.6, 23.5, 15.6, 16.5, 12.3, 18.7], TW = tw.reduce((a, b) => a + b, 0), tx = 243.5, ST = FR_IN[3];
    const PADV = 1.2, HDR = 8.0, ROWMIN = 8.2;
    const all = [['NOZZLE', 'FLANGE DN', 'SPIGOT O.D.', 'CONNECTION SUBSCRIPTION', 'SERVICE DESCRIPTION', 'HEIGHT', "POS'N", "PROJ'N", 'RED PEN MARK-UPS']].concat(rows);
    const cellSpec = (i, j) => i === 0 ? [7, 7.6, F, j === 8 ? RED : BLACK] : [7, 7.6, F, BLACK];
    const laid = all.map((row, i) => row.map((v, j) => { const [sz, ld, fn] = cellSpec(i, j); const ls = wrap(tokens(String(v).replace(/&/g, '&amp;'), fn), tw[j] - 1.6, sz); return {ls, h: ls.length * ld * PT}; }));
    const rh = laid.map((r, i) => Math.max(i === 0 ? HDR : ROWMIN, Math.max(...r.map(c => c.h)) + 2 * PADV));
    const th = rh.reduce((a, b) => a + b, 0);
    {
      let top = ST;
      laid.forEach((row, i) => {
        let x = tx;
        row.forEach((cell, j) => {
          const [sz, ld, , col] = cellSpec(i, j), t0 = top - (rh[i] - cell.h) / 2;
          cell.ls.forEach((l, li) => { const w_ = l.reduce((a, t) => a + t.ww, 0); let cx_ = x + (tw[j] - w_) / 2; const by = t0 - sz * 0.905 * PT - li * ld * PT; for (const t of l) { text(cx_, by, t.w, sz, t.font, col); cx_ += t.ww; } });
          x += tw[j];
        });
        top -= rh[i];
      });
      let x = tx; doc.setDrawColor(BLACK); lw(0.25);
      for (let j = 1; j < tw.length; j++) { x += tw[j - 1]; doc.line(x, yy(ST), x, yy(ST - th)); }
      let t = ST; for (let i = 0; i < rh.length; i++) { t -= rh[i]; doc.line(tx, yy(t), tx + TW, yy(t)); }
      doc.line(tx, yy(ST), tx, yy(ST - th));
    }
    const sched_bottom = ST - th;
    // QTY + numbered TANK NOTES under the schedule (blue, upper case)
    let ny = sched_bottom - 12;
    text(246.2, ny, `QTY = ${qty}`, 18, FB, BLUE);
    ny -= 8;
    text(246.2, ny, 'TANK NOTES:', 8, F, BLUE); line(246.2, ny - 0.7, 246.2 + PEN.doc.getTextWidth('TANK NOTES:'), ny - 0.7, 0.2, BLUE);
    ny -= 1.6;
    NOTES.forEach((nt, i) => {
      text(246.2, ny - 7.6 * 0.905 * PT, `${i + 1}.`, 7.6, F, BLUE);
      const ls = wrap(tokens(nt.replace(/&(?![a-z#]+;)/g, '&amp;'), F), 158, 7.6); drawLines(ls, 251.2, ny, 7.6, 10.5, BLUE); ny -= ls.length * 10.5 * PT + 0.4;
    });
    const notes_bottom = ny;

    // ---------------------------------------------------------------- iso (recoloured) + approval
    const mist = findColour(env.colours, 'MSG').hex;
    const isoSrc = (T.iso_src || {})[(T.stand && T.stand.suffix) ? 'iso' + T.stand.suffix : 'iso'];   // cone tank renders aren't all Mist Green
    const isoBytes = (isoSrc || COL.suffix !== 'MSG') && env.recolourIso ? env.recolourIso(pack.img.iso.bytes, isoSrc || mist, SWATCH) : pack.img.iso.bytes;
    // fittings first (picture pixels; may stick out past the picture), then size picture + fittings together to the free box
    let isoFit = null;
    if (!SH) try { isoFit = isoFittings(T, NOZ, T.cone ? [] : LIDALL, ROOF_SLOPE, pack.arr.sky, pack.img.iso.w, pack.img.iso.h); }
    catch (err) { say('WARN', `Fittings could not be drawn on the isometric view (${err.message}).`); }
    if (!isoFit && !T.iso_cam && !SH && !T.cone) say('WARN', `${T.model} has no isometric camera yet - isometric view shown without fittings.`);
    const pw = pack.img.iso.w, ph = pack.img.iso.h, ISO_BOT = 60;   // v2.0: perspective view bottom-right, under the notes
    const ux0 = Math.min(0, isoFit ? isoFit.x : 0), uy0 = Math.min(0, isoFit ? isoFit.y : 0);
    const ux1 = Math.max(pw, isoFit ? isoFit.x + isoFit.width : pw), uy1 = Math.max(ph, isoFit ? isoFit.y + isoFit.height : ph);
    const ISO_X0 = 266, ISO_X1 = 402, isoTopY = Math.min(notes_bottom - 6, 200);
    const boxW = ISO_X1 - ISO_X0, boxH = Math.min(Math.max(isoTopY - ISO_BOT, 34), 100);
    if (isoTopY - ISO_BOT < 50) say('WARN', 'Schedule and notes are long - perspective view squeezed.');
    const pxmm = Math.min(boxW / (ux1 - ux0), boxH / (uy1 - uy0));
    const uW = (ux1 - ux0) * pxmm, uH = (uy1 - uy0) * pxmm, uTop = ISO_BOT + 4 + Math.min(isoTopY - ISO_BOT - 4, uH + (isoTopY - ISO_BOT - uH) * 0.35), uLeft = ISO_X0 + (boxW - uW) / 2;
    const iso_w = pw * pxmm, ih = ph * pxmm, ix = uLeft - ux0 * pxmm, picTop = uTop + uy0 * pxmm, iso_y = picTop - ih;
    doc.addImage(isoBytes, 'PNG', ix, yy(picTop), iso_w, ih, `iso-${UID}`, 'FAST');
    if (isoFit) doc.addImage(pngRGBA(isoFit.data, isoFit.width, isoFit.height), 'PNG', ix + isoFit.x * pxmm, yy(picTop) + isoFit.y * pxmm, isoFit.width * pxmm, isoFit.height * pxmm, `isofit-${UID}`, 'FAST');
    // 0/90/180/270 markers round the base, so the client can line the picture up with the plan view; and a warning for any nozzle
    // that sits on the picture's outline (it reads as sticking out sideways) - change request 30/11/2026 (Carosue Dam TK02)
    let isoMarks = false;
    if (T.iso_cam && !SH) {
      const cam = T.iso_cam, kk = pw / T.iso_size[0], a_ = cam.az * RAD, e_ = cam.el * RAD;
      const RTv = [-Math.cos(a_), Math.sin(a_), 0], UPv = [-Math.sin(a_) * Math.sin(e_), -Math.cos(a_) * Math.sin(e_), Math.cos(e_)];
      const toPage = p => { const px = (cam.ox + cam.s * (p[0] * RTv[0] + p[1] * RTv[1])) * kk, py = (cam.oy - cam.s * (p[0] * UPv[0] + p[1] * UPv[1] + p[2] * UPv[2])) * kk; return [ix + px * pxmm, picTop - py * pxmm]; };
      const zG = -(T.lift || 0), rB = R * 1.06;
      for (const b of [0, 90, 180, 270]) {
        const front = Math.cos((b - cam.az) * RAD) > -0.35, sb = Math.sin(b * RAD), cb = Math.cos(b * RAD);
        let xl, yl;
        if (front) {   // tick out from the base, label beyond it
          const [x0, y0] = toPage([R * 1.04 * sb, R * 1.04 * cb, zG]), [x1, y1] = toPage([R * 1.14 * sb, R * 1.14 * cb, zG]);
          line(x0, y0, x1, y1, 0.25, BLUE); [xl, yl] = toPage([R * 1.24 * sb, R * 1.24 * cb, zG]);
        } else { [xl, yl] = toPage([R * 1.05 * sb, R * 1.05 * cb, (T.z_tot || Z_TOT)]); yl = Math.min(yl + 3, picTop - 2.5); }   // behind the tank: at the back rim, kept inside the picture (the schedule is above)
        const lbl = `${b}°`, wl = lbl.length * 1.35 + 1.2;
        rect(xl - wl / 2, yl - 1.6, wl, 3.2, 0, '#FFFFFF', '#FFFFFF');
        text(xl, yl - 1.0, lbl, 5.6, F, front ? BLUE : GREY, 'c');
        isoMarks = Math.min(isoMarks === false ? 1e9 : isoMarks, yl - 2);
      }
      for (const n of NOZ) {
        if (n.height === 'ToT' && angd(n.bearing, cam.az) > 100) { say('INFO', `${n.tag} is on the roof flat round the back of the tank, so it isn't drawn on the isometric - the plan view and elevations show it.`); continue; }
        if (n.type === 'roof_stub' || n.bottom === 'down' || n.height === 'ToT') continue;
        const off = angd(n.bearing, cam.az);
        if (Math.abs(off - 90) <= 25) say('WARN', `${n.tag} (${g(pyround(n.bearing))}°) sits on the edge of the isometric picture, so it can look like it sticks out sideways part-way up the wall. The plan view and elevations show its true position - the 0/90/180/270 markers on the isometric help the client read it.`);
      }
      // v2.0: nozzle and manhole tags on the perspective view in blue text (as on Engineering's GAs), front-facing fittings only
      if (isoFit) {
        const TAGS = [];
        const put = (p3, tag) => { const [x, y_] = toPage(p3); let tx_ = x + 1.2, ty_ = y_ + 1.6;
          for (let k = 0; k < 6 && TAGS.some(([qx, qy]) => Math.abs(qx - tx_) < 5 && Math.abs(qy - ty_) < 3); k++) ty_ += 3;
          TAGS.push([tx_, ty_]); text(tx_, ty_, tag, 7, FB, BLUE); };
        for (const n of NOZ) {
          if (n.bottom === 'down') continue;
          const sb = Math.sin(n.bearing * RAD), cb = Math.cos(n.bearing * RAD);
          if (n.type === 'roof_stub') { if (angd(n.bearing, cam.az) < 100 || n.r < R * 0.4) put([n.r * sb, n.r * cb, n.z + (n.proj || 100)], n.tag); continue; }
          if (angd(n.bearing, cam.az) > 80) continue;
          const rr = (n.rw || R) + (n.stack && n.stack.length ? n.stack[n.stack.length - 1][1] : 100);
          put([rr * sb, rr * cb, n.type === 'level_gauge' ? (n.z || Z_WALL) : n.z], n.tag);
        }
        for (const LIDx of LIDALL) if (T.roof_r < 60 || angd(LIDx.bearing, cam.az) < 100) {
          put([T.roof_r * Math.sin(LIDx.bearing * RAD), T.roof_r * Math.cos(LIDx.bearing * RAD), T.roof_z + 60], LIDx.tag);
        }
      }
    }
    const capX = uLeft + uW / 2;
    text(capX, 52.4, 'PERSPECTIVE VIEW', 15, FB, BLUE, 'c');
    if (!isoFit) text(capX, 49.8, SH ? 'PICTURE SHOWS STANDARD FITOUT' : 'FITTINGS NOT SHOWN', 6, F, BLUE, 'c');

    // ---------------------------------------------------------------- elevations
    // v2.0 views (Bradyn 02/12/2026): FRONT VIEW (from 180°, 6 o'clock) and SIDE VIEW (from 90°), as on Engineering's GAs;
    // a third (REAR, from 0°) or fourth (SIDE, from 270°) view only when a fitting can't be seen in the views already chosen
    const VNAME = {180: 'FRONT VIEW', 90: 'SIDE VIEW', 0: 'REAR VIEW', 270: 'SIDE VIEW (270°)'};
    const allowedV = T.views || [0, 90, 180, 270];
    const seenIn = (n, phi) => n.bottom === 'down' || n.type === 'roof_stub' || (n.wp ? (n.nv[0] * Math.sin(phi * RAD) + n.nv[1] * Math.cos(phi * RAD)) >= -0.05 : Math.cos((n.bearing - phi) * RAD) >= -0.05);
    let vsel = [180, 90].filter(v => allowedV.includes(v));
    for (const cand of [0, 270]) {
      const hidden = NOZ.filter(n => !vsel.some(v => seenIn(n, v)));
      if (!hidden.length) break;
      const best = [0, 270].filter(v => allowedV.includes(v) && !vsel.includes(v)).sort((a, b) => hidden.filter(n => seenIn(n, b)).length - hidden.filter(n => seenIn(n, a)).length)[0];
      if (best == null || !hidden.some(n => seenIn(n, best))) break;
      vsel.push(best);
    }
    { const still = NOZ.filter(n => !vsel.some(v => seenIn(n, v))); if (still.length) say('WARN', `${still.map(n => n.tag).join(', ')} can't be seen in any elevation - the top view shows ${still.length > 1 ? 'them' : 'it'}.`); }
    const VIEWS = vsel.map(v => [v, VNAME[v]]);
    // elevation band: x 12-256 (first ~30 mm kept for the overall height dimensions), y 64 up to just under the TOP VIEW title
    const EL_X0 = 40, EL_X1 = 256, slotW = (EL_X1 - EL_X0) / VIEWS.length, EL_TOP = cy - HWV(0) * S1 - 28;
    const s2 = pickScale(Math.max(2 * R / (slotW - 22), (Z_TOT + LIFT + 480) / (EL_TOP - 64)), [15, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150]), S2 = 1 / s2;
    const base_y = 64 + LIFT * S2;   // Y(0) = tank base; the ground is at Y(-LIFT) on a raised frame
    const ecs = VIEWS.map((v, i) => EL_X0 + slotW * (i + 0.5));
    const PLACED = [];
    function pb(bx, by, tag, ax_, ay_) {
      let tries = 0;
      while (PLACED.some(([qx, qy]) => Math.hypot(bx - qx, by - qy) < 6.6) && tries < 8) { bx += bx >= ax_ ? 6.8 : -6.8; tries++; }
      PLACED.push([bx, by]); bubble(bx, by, tag);
      const dx = bx - ax_, dy = by - ay_, Ln = Math.hypot(dx, dy) || 1; leader(ax_, ay_, bx - 3 * dx / Ln, by - 3 * dy / Ln);
    }
    function nozzleOblique(X, yc, rw, sn, cs, n) {
      const k = S2 * FS, xt = t => X(-(rw + t * FS) * sn), ac = Math.abs(cs); let out = null;
      n.stack.forEach(([t0, t1, rad, fill, stroke], i) => {
        const x0 = xt(t0), x1 = xt(t1), rx = Math.max(rad * k * ac, 0.02), ry = rad * k;
        ellipse(x0, yc, rx, ry, 0.3, stroke, fill);
        const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
        if (hi - lo > 0.01) { rect(lo, yc - ry, hi - lo, 2 * ry, 0, stroke, fill); line(lo, yc - ry, hi, yc - ry, 0.3, stroke); line(lo, yc + ry, hi, yc + ry, 0.3, stroke); }
        ellipse(x1, yc, rx, ry, 0.3, stroke, fill);
        const f = n.face;
        if (f.holes && i === f.holes[0] && ac > 0.25) {
          const [, nh, pr, hr] = f.holes;
          for (let j = 0; j < nh; j++) { const a = (180 / nh + 360 * j / nh) * RAD, hx = x1 + pr * k * ac * Math.cos(a), hy = yc + pr * k * Math.sin(a), h = Math.max(hr * k, 0.12); ellipse(hx, hy, h * ac, h, 0.12, stroke, WHITE); }
        }
        if (f.threads && f.threads.includes(i) && hi - lo > 0.3) for (let q = 1; q < 6; q++) { const xx = lo + (hi - lo) * q / 6; line(xx, yc - ry, xx, yc + ry, 0.1, stroke); }
        out = [x1, rx, ry];
      });
      const [x1, rx] = out, f = n.face;
      if (ac > 0.15 && f.bore) { const rb = f.bore * k; ellipse(x1, yc, rb * ac, rb, 0.2, '#555A5E', '#0E0F10'); }
      if (ac > 0.15 && f.rings) f.rings.slice(1).forEach(rr => ellipse(x1, yc, rr * k * ac, rr * k, 0.12, '#555A5E'));
      if (ac > 0.15 && f.mesh) { const rb = f.mesh * k; ellipse(x1, yc, rb * ac, rb, 0.2, C_.MESH[1], C_.MESH[0]); }
      const sgn = sn > 0.05 ? -1 : 1;
      return [x1 + sgn * rx, Math.max(...n.stack.map(s => s[2])) * k, sgn];
    }
    function gaugeElev(X, Y, sn, cs, n) {
      const k = S2 * FS, w = GAUGE_POLE * k, [r_in, z_in, r_rim, z_m] = n.xh;
      const xp = X(-(R + GAUGE_OFF * FS) * sn), xw = X(-R * sn);
      const zcap = z_m, ztop = zcap - 70, [thk, wx] = GAUGE_PLATE, rp = wx * GAUGE_POLE / 2;
      const xo = X(-(R + (GAUGE_OFF + rp) * FS) * sn), xa = Math.min(xw, xo), xb = Math.max(xw, xo), half = rp * S2 * FS * Math.abs(cs);
      rect(Math.min(xa, xp - half), Y(0), Math.max(xb, xp + half) - Math.min(xa, xp - half), Math.max(thk * S2, 0.3), 0.2, '#1A1D1F', '#3A3F44');
      rect(xp - w / 2, Y(thk), w, Y(ztop) - Y(thk), 0.3, '#6E757B', C_.PV[0]);
      const hw = 20 * S2 * FS * Math.abs(cs) + 0.15, t_ = 25 * S2;
      const pts = [[X(-r_in * sn), Y(z_in)], [X(-r_rim * sn), Y(z_m)], [xp, Y(z_m)]];
      for (let i = 0; i < 2; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[i + 1]; poly([[x1 - hw, y1], [x2 - hw, y2], [x2 + hw, y2], [x2 + hw, y2 + t_], [x1 + hw, y1 + t_], [x1 - hw, y1 + t_]], 0.25, '#7E868C', '#DDE1E4'); }
      rect(xp - w * 0.65, Y(ztop), w * 1.3, (zcap - ztop) * S2, 0.3, '#6E757B', '#B9BEC2');
      for (let zz = 300; zz < ztop - 150; zz += 200) { const Lw = w * (zz % 1000 === 0 ? 0.9 : 0.45); line(xp - w / 2, Y(zz), xp - w / 2 + Lw, Y(zz), 0.12, GREY); }
      const zi = 150 + (ztop - 150) * 0.55;
      rect(xp - w * 0.7, Y(zi), w * 1.4, 70 * S2, 0.3, '#6E757B', '#B9BEC2');
      rect(xp - w * 0.7, Y(zi + 20), w * 1.4, 30 * S2, 0, '#D7262E', '#D7262E');
      pb(xp + (sn <= 0 ? 5.5 : -5.5), Y(z_m) + 10, n.tag, xp, Y(z_m) + 0.4);
    }
    // manhole lid + cowl vent drawn in the plane of the roof at the manhole (tilted to the roof slope, as seen in this view)
    function lidFrame(X, Y, sx, zr, th) {
      const ox = X(sx), oy = Y(zr), c = Math.cos(th), sn = Math.sin(th);
      return (a, b) => { const u = a * S2, v = b * S2; return [ox + u * c - v * sn, oy + u * sn + v * c]; };
    }
    // manhole lid + cowl vent, drawn to match the real parts (Bradyn's photo 21/11/2026): the moulded boss is tank colour;
    // the screw lid is a thin flat black disc with a slim handle bar (raised at its ends); the vent is a white mushroom cap on a short collar
    function lidElev(P) {
      const lr_ = LIDS[LID.lid][1];
      poly([P(-lr_, 0), P(lr_, 0), P(lr_ - 4, LID_T), P(-lr_ + 4, LID_T)], 0.3, '#111315', '#26292B');
      poly([P(-lr_ * 0.62, LID_T), P(lr_ * 0.62, LID_T), P(lr_ * 0.62, LID_T + 9), P(-lr_ * 0.62, LID_T + 9)], 0.25, '#111315', '#1E2124');
      for (const sg of [-1, 1]) poly([P(sg * lr_ * 0.48, LID_T), P(sg * lr_ * 0.64, LID_T), P(sg * lr_ * 0.6, LID_T + HANDLE_T), P(sg * lr_ * 0.5, LID_T + HANDLE_T)], 0.25, '#111315', '#1E2124');
      return LID_T + HANDLE_T;
    }
    // Rain Harvesting Weatherproof Vent Cowl 100mm (TAVC11): flange disc, short neck, tapered cap with a rounded top edge
    function ventElev(P, b0) {
      poly([P(-76, b0), P(76, b0), P(76, b0 + 5), P(-76, b0 + 5)], 0.3, C_.PV[1], C_.PV[0]);
      poly([P(-60, b0 + 5), P(60, b0 + 5), P(60, b0 + 13), P(-60, b0 + 13)], 0.25, C_.PV[1], C_.PVS[0]);
      const z0 = b0 + 13, pts = VENT_CAP.slice(0, -1).map(([r, h]) => P(r, z0 + h)), left = VENT_CAP.slice(0, -1).reverse().map(([r, h]) => P(-r, z0 + h));
      poly(pts.concat(left), 0.35, C_.PV[1], C_.PV[0]);
      const [ax, ay] = P(-74, z0 + 3), [bx, by] = P(74, z0 + 3); doc.setDrawColor(C_.PV[1]); lw(0.12); doc.line(ax, yy(ay), bx, yy(by));   // lip line at the cap's bottom edge
      return z0 + 65;
    }
    function viewSky(segs, n = 721, R_ = R) {
      const top = new Float64Array(n);
      for (let k = 0; k < 25; k++) {
        const t = k / 24;
        for (let i = 0; i < segs.length; i += 4) {
          const px = segs[i] * (1 - t) + segs[i + 2] * t, pz = segs[i + 1] * (1 - t) + segs[i + 3] * t;
          let idx = Math.round((px + R_) / (2 * R_) * (n - 1)); idx = Math.min(n - 1, Math.max(0, idx));
          if (pz > top[idx]) top[idx] = pz;
        }
      }
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) { let m = -Infinity; for (let d = -2; d <= 2; d++) { let j = i + d; if (j < 0) j = -j - 1; if (j >= n) j = 2 * n - j - 1; m = Math.max(m, top[j]); } out[i] = m; }
      return Array.from(out, (z, i) => [-R_ + 2 * R_ * i / (n - 1), z]);
    }
    function elevation(ex, phi, title) {
      PLACED.length = 0;
      const X = xm => ex + xm * S2, Y = zm => base_y + zm * S2, HW = HWV(phi);
      const segs = pack.arr['e' + phi];
      const sky = viewSky(segs, 721, HW);
      // outline for hiding things behind the roof: the gaps between the roof-edge ribs are not see-through (lid showed through them as dashes, 22/11/2026)
      const skyHide = sky.map((q, i) => { let mz = q[1]; for (let k = Math.max(0, i - 14); k <= Math.min(sky.length - 1, i + 14); k++) mz = Math.max(mz, sky[k][1]); return [q[0], mz]; });
      const skyT = T.cone ? sky.filter(([x_]) => Math.abs(x_) <= R + 1) : sky;
      const foot = T.cone ? [[X(-(T.cone_rb || R * 0.2)), Y(0)], [X(T.cone_rb || R * 0.2), Y(0)], [X(R), Y(T.z_cone)]] : [[X(-HW), Y(0)], [X(HW), Y(0)]];
      poly(foot.concat(skyT.slice().reverse().map(([x_, z]) => [X(x_), Y(z)])).concat(T.cone ? [[X(-R), Y(T.z_cone)]] : []), 0, CHAR, TINT);
      replay(segs, X, Y, 0.24);
      for (const LIDx of LIDALL) { LID = LIDx;
      {
        const d = (LID.bearing - phi) * RAD, sx = -T.roof_r * Math.sin(d), zr = T.roof_z;
        // manhole on the far side of the roof is hidden in this view (same rule as nozzles); a centre manhole always shows
      // also hidden in a view whose line work was copied from another view (it has no manhole boss to sit on)
      const copiedView = phi === 270 && /^copy/i.test(T.e270_source || '');
      // what you can actually see from this angle: near side = all of it; far side = only what rises above the roof in front of it
      // far side: the roof in this view hides everything below its outline - draw only the part above it
      const lidTop = zr + (LID.vent_tag ? VENT_TOP : LID_T + HANDLE_T), far = Math.cos(d) < -0.05 && T.roof_r > 60;
      const halfW = LIDS[LID.lid][0] + (LID.vent_tag ? 0 : 0);
      const silAt = x => { const i = Math.min(skyHide.length - 1, Math.max(0, Math.round((x + HW) / (2 * HW) * (skyHide.length - 1)))); return skyHide[i][1]; };
      // visible if the lid (its own width/height) or the cowl vent (narrower, taller) rises clear of the roof outline
      const above = (hw, ztop) => { for (let k = 0; k <= 20; k++) if (silAt(sx - hw + 2 * hw * k / 20) < ztop - 40) return true; return false; };
      const peek = !far || above(LIDS[LID.lid][1], zr + LID_T + HANDLE_T) || (LID.vent_tag && above(76, lidTop));
      if (peek) {
        const clipped = far;
        if (clipped) {
          doc.saveGraphicsState(); const top = Y(Z_TOT + 3000);
          doc.moveTo(X(-HW) - 60, yy(top)); doc.lineTo(X(-HW) - 60, yy(Y(skyHide[0][1])));
          for (const [x_, z_] of skyHide) doc.lineTo(X(x_), yy(Y(z_)));
          doc.lineTo(X(HW) + 60, yy(Y(skyHide[skyHide.length - 1][1]))); doc.lineTo(X(HW) + 60, yy(top)); doc.close(); doc.clip(); doc.discardPath();
        }
        // a copied view has no manhole boss in its line work: draw the boss from the roof up to the lid seat (Bradyn 21/11/2026)
        if (copiedView && T.roof_r > 60) {
          const rb = LIDS[LID.lid][0] + 70, zs = [];
          const S = pack.arr.sky; for (let i = 0; i < S.length; i += 2) if (S[i] >= 0) zs.push([S[i], S[i + 1]]);
          const zAt = r => interp(Math.min(r, R), zs.map(q => q[0]), zs.map(q => q[1]));
          const zb = Math.min(zAt(T.roof_r + rb), zr - 40) - 30, ry = rb * 0.18 * Math.abs(Math.cos(d));
          poly([[X(sx - rb), Y(zb)], [X(sx + rb), Y(zb)], [X(sx + rb), Y(zr)], [X(sx - rb), Y(zr)]], 0.24, CHAR, TINT);
          if (ry > 2) ellipse(X(sx), Y(zr), rb * S2, ry * S2, 0.24, CHAR, TINT);
        }
        // apparent tilt in this view: full roof slope side-on, none face-on; outer edge (towards the wall) is lower
        const th = -Math.sign(sx) * Math.atan(Math.tan(ROOF_SLOPE) * Math.abs(Math.sin(d)));
        const P = lidFrame(X, Y, sx, zr, th);
        // a lid on a boss that follows the roof slope shows its top face as an ellipse when seen face-on (as on the GAs)
        if (ROOF_SLOPE > 0.01) { const lr = LIDS[LID.lid][1], ry = lr * S2 * Math.sin(ROOF_SLOPE) * Math.abs(Math.cos(d));
          if (ry > 0.35) { const [ex, ey] = P(0, LID_T); ellipse(ex, ey, lr * S2 * Math.sqrt(Math.cos(d) ** 2 + (Math.sin(d) * Math.cos(ROOF_SLOPE)) ** 2), ry, 0.2, '#111315', '#26292B'); } }
        const bl = lidElev(P), bv = LID.vent_tag ? ventElev(P, LID_T) : null;
        const [lx, ly] = P(0, bl);
        // far side: tag only what can be seen - the lid can be hidden while the taller cowl vent still shows over the roof
        const lidSeen = !far || above(LIDS[LID.lid][1], zr + LID_T + HANDLE_T);
        if (bv) { const [vx, vy] = P(0, bv); if (lidSeen) pb(vx - 6, vy + 7, LID.tag, lx - 3.2, ly - 0.4); pb(vx + (lidSeen ? 6 : 0), vy + 7, LID.vent_tag, vx + 0.4, vy - 0.3); }
        else pb(lx - 6, ly + 8, LID.tag, lx, ly - 0.3);
        if (clipped) doc.restoreGraphicsState();
      }
      }
      } LID = L.LID;
      const vR = [-Math.cos(phi * RAD), Math.sin(phi * RAD)], vD = [Math.sin(phi * RAD), Math.cos(phi * RAD)];   // screen right, towards viewer
      const depth = n => n.wp ? n.wp[0] * vD[0] + n.wp[1] * vD[1] : Math.cos((n.bearing - phi) * RAD);
      const order = NOZ.slice().sort((a, b) => depth(a) - depth(b));
      for (const n of order) {
        const d = (n.bearing - phi) * RAD; let sn = Math.sin(d), cs = Math.cos(d), off = 0;
        if (n.wp) { cs = n.nv[0] * vD[0] + n.nv[1] * vD[1]; sn = -(n.nv[0] * vR[0] + n.nv[1] * vR[1]); off = n.wp[0] * vR[0] + n.wp[1] * vR[1]; }
        if (n.bottom === 'down') {
          for (const [t0, t1, rad, fill, stroke] of n.stack) rect(X(0) - rad * S2, Y(-t1), 2 * rad * S2, (t1 - t0) * S2, 0.3, stroke, fill);
          pb(X(0) + 8, Y(-n.proj) - 2, n.tag, X(0) + n.fr * S2 * 0.6, Y(-n.proj * 0.6));
          continue;
        }
        if (n.type === 'roof_stub') {
          const sx = -n.r * sn, far = cs < -0.05 && n.r > 60;
          if (far) {
            const silAt = x => { const i = Math.min(skyHide.length - 1, Math.max(0, Math.round((x + HW) / (2 * HW) * (skyHide.length - 1)))); return skyHide[i][1]; };
            if (silAt(sx) > n.z + n.proj - 20) continue;
            doc.saveGraphicsState(); const top = Y(Z_TOT + 3000);
            doc.moveTo(X(-HW) - 60, yy(top)); doc.lineTo(X(-HW) - 60, yy(Y(skyHide[0][1]))); for (const [x_, z_] of skyHide) doc.lineTo(X(x_), yy(Y(z_)));
            doc.lineTo(X(HW) + 60, yy(Y(skyHide[skyHide.length - 1][1]))); doc.lineTo(X(HW) + 60, yy(top)); doc.close(); doc.clip(); doc.discardPath();
          }
          for (const [t0, t1, rad, fill, stroke] of n.stack) rect(X(sx) - rad * S2, Y(n.z + t0), 2 * rad * S2, (t1 - t0) * S2, 0.3, stroke, fill);
          pb(X(sx) + (sx >= 0 ? 6 : -6), Y(n.z + n.proj) + 7, n.tag, X(sx), Y(n.z + n.proj) + 0.3);
          if (far) doc.restoreGraphicsState();
          continue;
        }
        if (cs < -0.05) continue;
        if (n.type === 'level_gauge') { gaugeElev(X, Y, sn, cs, n); continue; }
        const [tip, ry, sgn] = n.wp ? nozzleOblique(xm => X(xm + off), Y(n.z), 0, sn, cs, n) : nozzleOblique(X, Y(n.z), n.rw || R, sn, cs, n);
        (n.views = n.views || []).push([phi, cs, X, Y, HW, sgn]);
        pb(tip + sgn * 5.5, Y(n.z) + (n.height === 'ToT' ? 12 : 9), n.tag, tip + sgn * 0.3, Y(n.z) + ry * 0.8);
      }
      const G0 = -LIFT;   // ground
      line(X(-HW) - 4, Y(G0), X(HW) + 4, Y(G0), 0.6, CHAR);
      for (let kk = 0; kk < 14; kk++) { const xx = X(-HW) - 3 + kk * 7.3 * (2 * HW * S2 + 6) / 100; line(xx, Y(G0), xx - 1.5, Y(G0) - 1.5, 0.15, GREY); }
      line(ex, Y(G0 - 150), ex, Y(Z_TOT + 600), 0.15, GREY, [4, 1, 1, 1]);
      for (const [sx, a_] of [[-HW, phi + 90], [0, phi], [HW, phi - 90]]) { text(X(sx), Y(G0) - 4.2, `${Math.trunc(mod(a_, 360))}°`, 6, F, BLUE, 'c'); line(X(sx), Y(G0) - 2.6, X(sx), Y(G0) - 1.0, 0.2, BLUE); }
      text(ex, 52.4, title, 15, FB, BLUE, 'c');
    }
    VIEWS.forEach(([phi, title], i) => elevation(ecs[i], phi, title));
    if (base_y + (Z_TOT + 350) * S2 + 10 > cy - HWV(0) * S1 - 22) say('WARN', 'Elevations reach into the top view - check the layout.');
    // overall heights left of the front view: "3058 / TANK HEIGHT", "2416 / TANK WALL HEIGHT" (Engineering's GAs)
    const LEFT_STACK = {};
    const odim = (xd, y1, y2, val, lab, xext) => {
      line(xd, y1, xd, y2, 0.2, BLUE); arrow(xd, y1, -90, 1.3, BLUE); arrow(xd, y2, 90, 1.3, BLUE);
      line(xext, y2, xd - 1, y2, 0.15, BLUE); line(xext, y1, xd - 1, y1, 0.15, BLUE);
      text(xd - 4.4, (y1 + y2) / 2, String(val), 7, F, BLUE, 'c', 90); if (lab) text(xd - 1.0, (y1 + y2) / 2, lab, 7, F, BLUE, 'c', 90);
    };
    const heights = new Map();
    for (const n of NOZ) if (n.height !== 'ToT' && n.type !== 'roof_stub' && n.type !== 'level_gauge' && n.bottom !== 'down' && n.views) {
      const best = n.views.reduce((a, b) => b[1] > a[1] ? b : a);
      const key = `${g(pyround(n.z))}|${best[0]}|${best[5] > 0 ? 'R' : 'L'}`;
      if (!heights.has(key)) heights.set(key, [n.z, best]);
    }
    const stackx = {};
    for (const [, [z, [phi, , X, Y, HWd, side]]] of [...heights.entries()].sort((a, b) => a[1][0] - b[1][0])) {
      const right = side > 0, sk = `${phi}${right ? 'R' : 'L'}`, k_ = stackx[sk] || 0, Rh = HWd || R; stackx[sk] = k_ + 1;
      const xd = right ? X(Rh) + 5 + k_ * 5 : X(-Rh) - 5 - k_ * 5;
      line(xd, Y(0), xd, Y(z), 0.2, BLUE); arrow(xd, Y(0), -90, 1.2, BLUE); arrow(xd, Y(z), 90, 1.2, BLUE);
      line(right ? X(Rh) + 1 : xd - 1, Y(z), right ? xd + 1 : X(-Rh) - 1, Y(z), 0.15, BLUE);
      line(right ? X(Rh) + 1 : xd - 1, Y(0), right ? xd + 1 : X(-Rh) - 1, Y(0), 0.15, BLUE);
      const lab = g(pyround(z));
      if (z * S2 > 9) text(xd - 1.0, (Y(0) + Y(z)) / 2, lab, 7, F, BLUE, 'c', 90);
      else text(xd - 1.0, Y(z) + 2.5, lab, 7, F, BLUE, 'c', 90);
    }
    {
      const phi0 = VIEWS[0][0], HL = HWV(phi0), X1 = xm => ecs[0] + xm * S2, Y1 = zm => base_y + zm * S2;
      const xl = X1(-HL) - 5 - (stackx[`${phi0}L`] || 0) * 5 - 4;
      if (T.cone) {
        odim(xl, Y1(0), Y1(Z_TOT), Z_TOT, 'TANK HEIGHT', X1(-250)); odim(xl - 11, Y1(0), Y1(T.z_cone), T.z_cone, 'CONE HEIGHT', X1(-HL) - 1);
        if (T.stand && LIFT) odim(xl - 22, Y1(-LIFT), Y1(Z_TOT), g(Z_TOT + LIFT), 'OVERALL HEIGHT', X1(-250));
      } else {
        odim(xl - 11, Y1(0), Y1(Z_TOT), Z_TOT, 'TANK HEIGHT', X1(-250));
        odim(xl, Y1(0), Y1(Z_WALL), Z_WALL, 'TANK WALL HEIGHT', X1(-HL) - 1);
        if (T.stand && LIFT) odim(xl - 22, Y1(-LIFT), Y1(Z_TOT), g(Z_TOT + LIFT), 'OVERALL HEIGHT', X1(-250));
      }
      if (xl - (T.stand && LIFT ? 22 : 11) - 6 < FR_IN[0] + 1) say('WARN', 'Height dimensions run off the left of the sheet - check the layout.');
    }

    // ---------------------------------------------------------------- title block
    const tag_short = JOB.tank_tag_short || String(JOB.tank_tag).split(' ')[0];
    const partNo = JOB.part_no || `${T.model}${T.water ? '' : JOB.sg}${COL.suffix ? '-' + COL.suffix : ''}`;
    const capTxt = capL ? `${capL.replace(/,/g, '')}LTR ` : '';
    draftSheet(PEN, env, {client: [JOB.client, JOB.site].filter(Boolean).join(' - '),
      project: JOB.project || `${capTxt}${T.water ? 'WATER' : 'INDUSTRIAL'} STORAGE TANK${qty > 1 ? 'S' : ''} - ${JOB.tank_tag}`,
      descr: JOB.descr || 'GENERAL ARRANGEMENT', part_no: partNo, drawing_no: JOB.drawing_no, rev: JOB.rev, date: JOB.date, sheet: JOB.sheet,
      finish: COL.coerco, material: 'LLDPE', weight: W_KG != null ? gc(W_KG) : '', drawn_init: initials(JOB.prepared_by),
      checked: JOB.checked_by, approved: JOB.approved_by,
      revisions: (JOB.revisions || []).map(r => [r[0], r[1], r[2], r[3]])});
    return {doc, msgs, noz: NOZ};
  }

  // ================================================================== multi-tank system drawings (v1.18)
  // One PDF: sheet 1 overall arrangement (plan + front elevation + connection schedule), one sheet per tank type
  // (identical tanks share a sheet with QTY), last sheet the spool assembly detail with bolt sets and bill of materials.
  // Tank-to-tank connections are straight flanged spools between radial stub flanges that face each other; tank spacing
  // is worked out from the stub stand-offs + the joint stack + the standard spool (1000 mm flange to flange).
  // SYS: {client, attention, proposal, rev, date, prepared_by, drawing_no, out, system_name, layout, spool:{...},
  //       tanks:[{tag, model, sg, colour, desc, fittings:[...]}], connections:[{from, to, od, table, finish, height, service}]}
  const GASKET_T = 3;
  // wafer butterfly valve face to face (ISO 5752 series 20 / AS 4795 typical)
  const BFV_FTF = {25: 33, 32: 33, 40: 33, 50: 43, 65: 46, 80: 46, 100: 52, 125: 56, 150: 56, 200: 60, 250: 68, 300: 78};
  // spacer so the open valve disc clears the HDPE stub bore (assumed - confirm with Engineering)
  const SPACER_T = dn => dn <= 150 ? 30 : dn <= 200 ? 40 : 50;
  // single-sphere flanged rubber bellows (EPDM) face to face, typical (one per line, as Engineering's 68614 GA)
  const BELLOWS_FTF = dn => dn <= 50 ? 105 : dn <= 300 ? 130 : 200, BELLOWS_FL = 20;
  const STUD = hole => hole <= 14 ? 12 : hole <= 18 ? 16 : hole <= 22 ? 20 : 24;
  const STUB_COLLAR_T = 18, RING_T = 16;

  function systemPlan(SYS, packs) {
    const msgs = [], say = (k, s) => msgs.push([k, s]);
    const stop = s => { say('STOP', s); const e = new Error(s); e.stop = true; e.msgs = msgs; throw e; };
    const TK = SYS.tanks || []; if (TK.length < 2) stop('A system drawing needs at least two tanks.');
    const byTag = {}; TK.forEach(t => { if (byTag[t.tag]) stop(`Tank tag ${t.tag} is used twice.`); byTag[t.tag] = t; if (!packs[t.model]) stop(`No model data for ${t.model} (${t.tag}).`); t.T = packs[t.model].model; if (t.T.shape === 'slim') stop(`${t.model} (${t.tag}) is a slimline - slimlines aren't drawn as tank-to-tank systems yet. Draw each tank on its own.`);
      // the plan is drawn in the client's frame: where the client puts M1 (e.g. "M1 @ 0 degrees") the tank is turned so its roof access points there
      const cmb = t.client_manhole_bearing ?? SYS.client_manhole_bearing;
      t.cmb = (cmb == null || cmb === '') ? null : Number(cmb);
      t.rotation = t.cmb != null ? mod(t.cmb - t.T.roof_access, 360) : Number(t.rotation || 0); });
    const SP = Object.assign({ff: 1000, valves_per_line: 2, valve: 'butterfly', spacer: true, bellows: true, prefix: 'B', nozzle_prefix: 'N'}, SYS.spool || {});
    // grid positions
    const n = TK.length; let grid = {};
    const L = SYS.layout || 'row';
    if (typeof L === 'object' && L.positions) grid = L.positions;
    else if (L === 'row') TK.forEach((t, i) => grid[t.tag] = [i, 0]);
    else if (L === '2x2' || L === 'grid') { const c = L === '2x2' ? 2 : Math.ceil(Math.sqrt(n)); TK.forEach((t, i) => { const r = Math.floor(i / c), k = i % c; grid[t.tag] = [r % 2 ? c - 1 - k : k, r]; }); }
    else if (L === 'L') { const a = Math.ceil(n / 2) + (n % 2 ? 0 : 1) - 1; TK.forEach((t, i) => grid[t.tag] = i < a ? [i, 0] : [a - 1, i - a + 1]); }
    else stop(`Layout '${typeof L === 'string' ? L : JSON.stringify(L)}' not known - use row, 2x2, L or positions.`);
    TK.forEach(t => { if (!grid[t.tag]) stop(`No layout position for ${t.tag}.`); t.cell = grid[t.tag].map(Number); });
    // joint stack per connection end
    const CN = (SYS.connections || []).map((c, i) => Object.assign({line: c.tag || `${SP.prefix}${i + 1}`}, c));
    if (!CN.length) stop('No tank-to-tank connections given.');
    for (const c of CN) {
      const A = byTag[c.from], B = byTag[c.to]; if (!A || !B) stop(`${c.line}: tank ${!A ? c.from : c.to} not in the tank list.`);
      c.A = A; c.B = B; c.type = c.type || 'stub'; c.table = c.table || 'E'; c.finish = c.finish || 'galv';
      if (c.type !== 'stub' || !(c.od in STUB)) stop(`${c.line}: tank-to-tank connections must be HDPE stub flanges (OD ${Object.keys(STUB).join(', ')}).`);
      const dx = B.cell[0] - A.cell[0], dy = B.cell[1] - A.cell[1];
      if (Math.abs(dx) + Math.abs(dy) !== 1) stop(`${c.line}: ${A.tag} and ${B.tag} are not side by side in the ${typeof L === 'string' ? L : 'given'} layout - a straight spool can only join neighbouring tanks. Ask for the layout.`);
      c.axis = dx ? 'x' : 'y'; c.dir = dx || -dy;    // grid rows run south (plan y down)
      c.dn = STUB[c.od][0]; { const R_ = RINGS[c.table] || RINGS.E; [c.fod, , c.ringT, c.pcd, c.nh, c.hole] = R_[c.od]; }
      c.proj = STUB_PROJ[c.od] || PROJ; c.valves = c.valves_per_line != null ? Number(c.valves_per_line) : Number(SP.valves_per_line);
      c.ftf = BFV_FTF[c.dn]; c.spacer = SP.spacer ? SPACER_T(c.dn) : 0;
      const end = v => v ? [['gasket', GASKET_T], ...(c.spacer ? [['spacer', c.spacer], ['gasket', GASKET_T]] : []), ['valve', c.ftf], ['gasket', GASKET_T]] : [['gasket', GASKET_T]];
      c.bellows = c.bellows != null ? !!c.bellows : !!SP.bellows; c.bl = c.bellows ? BELLOWS_FTF(c.dn) : 0;
      c.endA = end(c.valves >= 1); c.endB = end(c.valves >= 2).slice().reverse();
      if (c.bellows) { if (c.endA[c.endA.length - 1][0] === 'gasket') c.endA.pop(); c.endA.push(['bellows', c.bl]); }   // bellows bolts to the valve at the A end; rubber faces, no gaskets
      c.stackA = c.endA.reduce((s, x) => s + x[1], 0); c.stackB = c.endB.reduce((s, x) => s + x[1], 0);
      c.ff = Number(c.ff || SP.ff);
      c.need = A.T.R + c.proj + c.stackA + c.ff + c.stackB + c.proj + B.T.R;
      // height: same CL on both tanks (straight spool)
      const fr = c.fod / 2, hk = String(c.height == null ? 'low level' : c.height).toLowerCase().replace(/[ _-]/g, '');
      const zOf = T => ['lowlevel', 'low', 'min', 'll'].includes(hk) ? fr + Math.max(LOW_LEVEL_CLEAR, T.min_edge_base ?? 25) : ['highlevel', 'high', 'tow', 'hl'].includes(hk) ? T.z_wall - fr - (T.min_edge_top || 0) : Number(c.height);
      const za = zOf(A.T), zb = zOf(B.T);
      if (!isFinite(za)) stop(`${c.line}: height '${c.height}' not understood - give a number (CL) or low / high level.`);
      if (Math.abs(za - zb) > 0.5) stop(`${c.line}: ${A.tag} and ${B.tag} give different centreline heights (${g(za)} / ${g(zb)}) - a straight spool needs one height. Ask the user.`);
      c.z = Math.ceil(za - 1e-6);
    }
    // column / row spacing: largest need between neighbouring columns (rows); default gap where nothing connects
    const gapDef = Number(SYS.min_gap || 1000);
    const cols = [...new Set(TK.map(t => t.cell[0]))].sort((a, b) => a - b), rows = [...new Set(TK.map(t => t.cell[1]))].sort((a, b) => a - b);
    const spacing = (axis, k) => {
      const ix = axis === 'x' ? 0 : 1; let s = 0;
      for (const c of CN) if (c.axis === axis && Math.min(c.A.cell[ix], c.B.cell[ix]) === k) s = Math.max(s, c.need);
      for (const a of TK) for (const b of TK) if (a.cell[ix] === k && b.cell[ix] === k + 1 && a.cell[1 - ix] === b.cell[1 - ix]) s = Math.max(s, a.T.R + b.T.R + gapDef);
      if (!s) { const ra = Math.max(...TK.filter(t => t.cell[ix] === k).map(t => t.T.R)), rb = Math.max(...TK.filter(t => t.cell[ix] === k + 1).map(t => t.T.R)); s = ra + rb + gapDef; }
      return Math.ceil(s);
    };
    const X = {}, Y = {}; let acc = 0;
    cols.forEach((k, i) => { if (i) acc += spacing('x', cols[i - 1]); X[k] = acc; }); acc = 0;
    rows.forEach((k, i) => { if (i) acc += spacing('y', rows[i - 1]); Y[k] = -acc; });
    TK.forEach(t => { t.x = X[t.cell[0]]; t.y = Y[t.cell[1]]; });
    for (const c of CN) {
      const D = Math.hypot(c.B.x - c.A.x, c.B.y - c.A.y), extra = D - c.need;
      c.D = D; c.ff_actual = extra > 2 ? c.ff + extra : c.ff;
      if (extra > 2) say('WARN', `${c.line} (${c.A.tag}-${c.B.tag}): spool lengthened to ${g(Math.round(c.ff_actual))}mm flange to flange (non-standard) because the ${c.axis === 'x' ? 'column' : 'row'} spacing is set by a larger joint - confirm with the user.`);
      c.plan_b = mod(Math.atan2(c.B.x - c.A.x, c.B.y - c.A.y) / RAD, 360);
    }
    // connection nozzles on each tank (local tags B1, B2... by bearing so identical tanks share a sheet)
    for (const t of TK) {
      const ends = [];
      const fr = t.cmb != null ? 0 : t.rotation;   // with a client manhole bearing the nozzle is given in the client (= plan) frame and layout() turns it
      for (const c of CN) { if (c.A === t) ends.push({c, side: 'A', b: mod(c.plan_b - fr, 360)}); if (c.B === t) ends.push({c, side: 'B', b: mod(c.plan_b + 180 - fr, 360)}); }
      // incoming ends (from the previous tank) first, then outgoing - matches Engineering's numbering (Tanks 2 & 3: N1 270, N2 90)
      ends.sort((p, q) => (p.side === q.side ? 0 : p.side === 'B' ? -1 : 1) || p.b - q.b);
      const used = new Set((t.fittings || []).map(f => f.tag));
      let k = 1; t.conn = ends.map(e => { let tag; do tag = `${SP.nozzle_prefix}${k++}`; while (used.has(tag)); used.add(tag); e.c['tag' + e.side] = tag;
        return {tag, type: 'stub', od: e.c.od, table: e.c.table, finish: e.c.finish, bearing: e.b, height: e.c.z, desc: `${e.c.service || 'Balance line'} - extrusion welded HDPE stub flange`, service: e.c.service || 'Balance line', code: e.c.code}; });
      // connection nozzles first: they are fixed by the spool, so on a clash the tank's own fitting is the one moved (later-listed rule)
      t.allFit = t.conn.concat((t.fittings || []).filter(f => f.type !== 'lid'), (t.fittings || []).filter(f => f.type === 'lid'));
      if (!t.allFit.some(f => f.type === 'lid')) t.allFit.push({tag: 'M1', type: 'lid', lid: lidOptions(t.model, t.T)[0], vent_tag: 'V1'});
    }
    return {TK, CN, SP, msgs, say, stop};
  }

  function buildSystem(SYS, packs, env) {
    const S = systemPlan(SYS, packs), {TK, CN, SP, msgs, say} = S;
    // per-tank checks; connection nozzles must not move or the spool will not line up
    const jobFor = (t, extra) => Object.assign({client: SYS.client, attention: SYS.attention, proposal: SYS.proposal, ref: SYS.ref, rev: SYS.rev, date: SYS.date,
      prepared_by: SYS.prepared_by, checked_by: SYS.checked_by, approved_by: SYS.approved_by, revisions: SYS.revisions, notes: SYS.tank_notes || SYS.notes,
      drawing_no: SYS.drawing_no, site: SYS.site, sg: t.sg || SYS.sg, colour: t.colour || SYS.colour, model: t.model, tank_tag: t.tag, qty: 1, fittings: JSON.parse(JSON.stringify(t.allFit)),
      client_manhole_bearing: t.cmb}, extra || {});
    for (const t of TK) {
      let L; try { L = layout(jobFor(t), packs[t.model]); }
      catch (e) { (e.msgs || [['STOP', e.message]]).forEach(m => msgs.push([m[0], `${t.tag}: ${m[1]}`])); const er = new Error(e.message); er.stop = true; er.msgs = msgs; throw er; }
      L.msgs.filter(m => m[0] !== 'INFO').forEach(m => msgs.push([m[0], `${t.tag}: ${m[1]}`]));
      for (const cz of t.conn) {
        const n = L.NOZ.find(q => q.tag === cz.tag);
        const want = mod(cz.bearing - (t.cmb != null ? t.rotation : 0), 360);
        if (angd(n.bearing, want) > 0.5) S.stop(`${t.tag} ${cz.tag}: the connection nozzle would have to move (${g(want)}° -> ${g(n.bearing)}°) to clear another fitting or the spec plate, so the spool would not line up. Move the other fitting, or turn the tank (rotation) - ask the user.`);
      }
      t.L = L;
    }
    // identical tanks share a sheet
    const key = t => JSON.stringify([t.model, t.sg || SYS.sg, t.colour || SYS.colour, t.allFit.map(f => [f.tag, f.type, f.od, f.size, f.table, f.finish, f.gender, g(Number(f.bearing) || 0), String(f.height), f.lid, f.vent_tag, f.desc])]);
    const groups = []; for (const t of TK) { const k = key(t), gp = groups.find(q => q.key === k); if (gp) gp.tanks.push(t); else groups.push({key: k, tanks: [t]}); }
    const nSheets = 2 + groups.length, sheet = i => `${i} OF ${nSheets}`;
    env.multi = true; env.doc = null; env.keepProps = false;
    const COLS = {}; TK.forEach(t => { const c = findColour(env.colours, t.colour || SYS.colour); if (!c) S.stop(`${t.tag}: colour '${t.colour || SYS.colour}' not in colours.json - ask the user.`); COLS[t.tag] = c; });
    // ------------------------------------------------ sheet 1: overall arrangement
    const doc = newSheet(env); env.keepProps = true;
    doc.setProperties({title: `${SYS.drawing_no ? SYS.drawing_no + ' - ' : ''}${SYS.client} - tank system GA - Rev ${SYS.rev}`, author: 'Coerco Pty Ltd'});
    const P = makePen(doc), {line, rect, circle, ellipse, text, poly, para, bubble, leader, arrow, replay, wrap, tokens, drawLines, yy, fitText} = P, F = 'normal', FB = 'bold';
    const models = [...new Set(TK.map(t => t.model))];
    const sysTitle = SYS.system_name ? String(SYS.system_name).toUpperCase() : `${TK.length} TANK SYSTEM`;
    sysCTM(doc);   // v2.0: old sheet content scaled into the drafting template's drawing area
    // notes
    const gpNames = groups.map((gp, i) => `${gp.tanks.map(t => t.tag).join(gp.tanks.length > 2 ? ', ' : ' & ')} - sheet ${i + 2}`);
    const sysNotes = [`${TK.length} tanks: ${TK.map(t => `${t.tag} ${t.model} SG ${t.sg || SYS.sg} ${COLS[t.tag].coerco}`).join('; ')}.`,
      `Tank nozzle details: ${gpNames.join('; ')}. Spool assembly, bolting and bill of materials: sheet ${nSheets}.`,
      `Tank-to-tank connections: straight flanged spools, ${g(SP.ff)}mm flange to flange (standard), with ${CN[0].valves === 2 ? 'an isolation valve at each tank' : CN[0].valves === 1 ? 'one isolation valve per line' : 'no valves'}${CN[0].bellows ? ' and a rubber bellows on each line' : ''}. Tank spacing set by the stub stand-offs, joint stack and spool.`,
      TK.some(t => t.cmb != null) ? `Plan drawn in the client's orientation (M1 at ${g(TK.find(t => t.cmb != null).cmb)}&deg;, 0&deg; up the page). Each tank sheet shows Coerco orientations (M1 at the tank's standard roof access) with the rotation noted.` : 'All tanks oriented the same way: 0&deg; (12 o\'clock) points up the page. Orientations measured clockwise in plan.',
      'Tanks to be installed on a flat, level base at the same finished level so the spools line up. Spools must be supported independently of the tanks.',
      'Rubber bellows must be used when connecting rigid piping, valving or instrumentation to any tank connection.'].concat(SYS.system_notes || []);
    const general = ['<b>Indicative drawing only. Exact nozzle heights may vary.</b> Fittings drawn to scale.', 'Dimensions in mm. Actual dimensions may vary slightly due to the shrinkage nature of polyethylene.'].concat(SYS.extra_notes || []);
    let y = 264;
    for (const [head, items] of [['SYSTEM', sysNotes], ['GENERAL', general]]) {
      y -= para(12, y, 106, head, 7, 8.4, FB, CHAR) + 0.6;
      for (const it of items) y -= para(12, y, 106, it, 6.3, 7.6, F, CHAR, '-') + 0.35;
      y -= 1.2;
    }
    msgs.filter(m => m[0] === 'WARN' && /spool lengthened/.test(m[1])).forEach(() => {});
    // connection schedule (top right)
    const tw = [10, 30, 30, 15, 14, 18, 25], TW = tw.reduce((a, b) => a + b, 0), tx = 410 - TW;
    const head = ['LINE', 'FROM', 'TO', 'SIZE', 'CL', 'SPOOL F-F', 'VALVES'];
    const rowsT = CN.map(c => [c.line, `${c.A.tag} / ${c.tagA}`, `${c.B.tag} / ${c.tagB}`, `DN${c.dn}`, g(Math.round(c.z)), g(Math.round(c.ff_actual)) + (c.ff_actual - c.ff > 2 ? '*' : ''), c.valves ? `${c.valves} x DN${c.dn} BFV` : 'None']);
    text(tx, 266, 'TANK-TO-TANK CONNECTION SCHEDULE', 8, FB, CHAR); line(tx, 264.2, 410, 264.2, 0.8, ORANGE);
    let top = 262;
    [head].concat(rowsT).forEach((r, i) => {
      const rh = 5.4; rect(tx, top - rh, TW, rh, 0, CHAR, i === 0 ? CHAR : (i % 2 ? WHITE : ZEBRA));
      let x = tx; r.forEach((v, j) => { text(x + 1.2, top - rh + 1.75, v, i === 0 ? 5.2 : (j === 0 ? 6.5 : 5.8), i === 0 || j === 0 ? FB : F, i === 0 ? WHITE : j === 0 ? ORANGE : CHAR); x += tw[j]; });
      top -= rh;
    });
    rect(tx, top, TW, 262 - top, 0.6, CHAR);
    { let x = tx; doc.setDrawColor(GREY); for (let j = 0; j < tw.length - 1; j++) { x += tw[j]; line(x, 262, x, top, 0.25, GREY); } }
    const servs = [...new Set(CN.map(c => c.service || 'Balance line'))];
    text(tx, top - 3.5, `Service: ${servs.join(', ')}.  CL = centreline above tank base.  BFV = wafer butterfly valve.`, 5.2, F, GREY);
    if (CN.some(c => c.ff_actual - c.ff > 2)) text(tx, top - 6.5, '* Non-standard spool length - confirm.', 5.2, FB, ORANGE);
    // plan view
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    TK.forEach(t => { x0 = Math.min(x0, t.x - t.T.R); x1 = Math.max(x1, t.x + t.T.R); y0 = Math.min(y0, t.y - t.T.R); y1 = Math.max(y1, t.y + t.T.R); });
    const PX0 = 132, PX1 = 406, PY0 = 134, PY1 = top - 12;
    const sP = (() => { for (const s of [20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200, 250]) if ((x1 - x0 + 1400) / s <= PX1 - PX0 && (y1 - y0 + 1400) / s <= PY1 - PY0) return s; return 300; })();
    const kP = 1 / sP, pcx = (PX0 + PX1) / 2 - (x0 + x1) / 2 * kP, pcy = (PY0 + PY1) / 2 - (y0 + y1) / 2 * kP;
    const PXf = x => pcx + x * kP, PYf = v => pcy + v * kP;
    const rotP = (t, x, v) => { const a = t.rotation * RAD; return [t.x + x * Math.cos(a) + v * Math.sin(a), t.y - x * Math.sin(a) + v * Math.cos(a)]; };
    for (const t of TK) {
      const T = t.T, pk = packs[t.model], tint = mix(COLS[t.tag].hex || '#B9BCB4', 0.42);
      circle(PXf(t.x), PYf(t.y), T.R * kP, 0.35, CHAR, tint);
      const A = pk.arr.top; doc.setDrawColor(CHAR); P.lw(0.12); doc.setLineCap('round');
      for (let i = 0; i < A.length; i += 4) { const [ax, ay] = rotP(t, A[i], A[i + 1]), [bx, by] = rotP(t, A[i + 2], A[i + 3]); doc.moveTo(PXf(ax), yy(PYf(ay))); doc.lineTo(PXf(bx), yy(PYf(by))); }
      doc.stroke(); doc.setLineCap('butt');
      const lidB = t.L.LID.bearing, [lx, ly] = rotP(t, T.roof_r * Math.sin(lidB * RAD), T.roof_r * Math.cos(lidB * RAD));
      circle(PXf(lx), PYf(ly), LIDS[t.L.LID.lid][1] * kP, 0.25, '#111315', '#26292B');
      rect(PXf(t.x) - 9, PYf(t.y) - 3.6, 18, 7.6, 0.3, CHAR, WHITE);
      text(PXf(t.x), PYf(t.y) + 0.6, t.tag, 7, FB, CHAR, 'c'); text(PXf(t.x), PYf(t.y) - 2.4, t.model, 4.8, F, GREY, 'c');
    }
    // spools in plan
    const segRect = (ax, ay, ux, uy, t0, t1, hw, col, fill) => { const px = -uy, py = ux; poly([[ax + ux * t0 + px * hw, ay + uy * t0 + py * hw], [ax + ux * t1 + px * hw, ay + uy * t1 + py * hw], [ax + ux * t1 - px * hw, ay + uy * t1 - py * hw], [ax + ux * t0 - px * hw, ay + uy * t0 - py * hw]].map(([a, b]) => [PXf(a), PYf(b)]), 0.2, col, fill); };
    function spoolPlan(c) {
      const ux = Math.sin(c.plan_b * RAD), uy = Math.cos(c.plan_b * RAD), ax = c.A.x, ay = c.A.y;
      let s = c.A.T.R;
      const piece = (len, hw, fill, col = CHAR) => { segRect(ax, ay, ux, uy, s, s + len, hw, col, fill); s += len; };
      const stubEnd = rev => { if (!rev) { piece(c.proj - 18, c.od / 2, C_.PE[0], '#000'); piece(18, c.fod / 2, C_.GALV[0], C_.GALV[1]); } else { piece(18, c.fod / 2, C_.GALV[0], C_.GALV[1]); piece(c.proj - 18, c.od / 2, C_.PE[0], '#000'); } };
      const jointStack = st => st.forEach(([k, tq]) => k === 'gasket' ? piece(tq, c.fod / 2 * 0.9, '#111315', '#111315') : k === 'spacer' ? piece(tq, c.fod / 2 * 0.86, '#9AA0A5', '#5E656B') : k === 'bellows' ? piece(tq, c.fod / 2 * 0.8, '#3A3F44', '#111315') : piece(tq, c.fod / 2 * 0.95, '#3E5C7A', '#22374B'));
      stubEnd(false); jointStack(c.endA); piece(c.ff_actual, c.od / 2, C_.PE[0], '#000'); jointStack(c.endB); stubEnd(true);
      const mx = ax + ux * (c.A.T.R + c.D - c.B.T.R) / 2 + ux * c.A.T.R / 2 - ux * c.A.T.R / 2, mid = (c.A.T.R + c.D - c.B.T.R) / 2;
      const bx = PXf(ax + ux * mid) + (c.axis === 'x' ? 0 : 7), by = PYf(ay + uy * mid) + (c.axis === 'x' ? 7 : 0);
      bubble(bx, by, c.line); leader(PXf(ax + ux * mid), PYf(ay + uy * mid), bx - (c.axis === 'x' ? 0 : 3), by - (c.axis === 'x' ? 3 : 0));
    }
    CN.forEach(spoolPlan);
    // each tank's own nozzles in plan, labelled with tag + service (as Engineering's arrangement sheet)
    for (const t of TK) {
      const own = t.L.NOZ.filter(n => !t.conn.some(c => c.tag === n.tag));
      for (const n of own) {
        const pb = mod(n.bearing + t.rotation, 360), ux = Math.sin(pb * RAD), uy = Math.cos(pb * RAD);
        let lx, ly;
        if (n.type === 'roof_stub') { const [x, y_] = rotP(t, n.r * Math.sin(n.bearing * RAD), n.r * Math.cos(n.bearing * RAD)); circle(PXf(x), PYf(y_), n.fr * kP, 0.2, C_.GALV[1], C_.GALV[0]); circle(PXf(x), PYf(y_), n.od / 2 * kP, 0.15, '#000', C_.PE[0]); lx = x; ly = y_; }
        else if (n.type === 'level_gauge') { const [x, y_] = rotP(t, (t.T.R + GAUGE_OFF) * Math.sin(n.bearing * RAD), (t.T.R + GAUGE_OFF) * Math.cos(n.bearing * RAD)); circle(PXf(x), PYf(y_), GAUGE_POLE / 2 * kP + 0.2, 0.2, '#6E757B', C_.PV[0]); lx = x; ly = y_; }
        else { const r0 = n.rw || t.T.R; for (const [t0, t1, rad, fill, stroke] of n.stack) segRect(t.x, t.y, ux, uy, r0 + t0, r0 + t1, rad, stroke, fill); const tip = r0 + (n.stack.length ? n.stack[n.stack.length - 1][1] : 0); lx = t.x + ux * tip; ly = t.y + uy * tip; }
        const lab = `${n.tag} ${String(n.service || String(n.desc || '').split(' - ')[0] || '').toUpperCase()}`.trim();
        const sx = Math.sin(pb * RAD), sy = Math.cos(pb * RAD), off = n.type === 'roof_stub' ? 2.5 : 1.8;
        text(PXf(lx) + sx * off + (sx > 0.3 ? 0.5 : sx < -0.3 ? -0.5 : 0), PYf(ly) + sy * off - (sy < -0.3 ? 1.6 : 0), lab, 4.2, FB, DIM, sx > 0.3 ? 'l' : sx < -0.3 ? 'r' : 'c');
      }
    }
    // dimensions: centre to centre along each row / column, and overall
    const dimH = (xa, xb, yv, lab, ext0, ext1) => {
      line(PXf(xa), yv, PXf(xb), yv, 0.2, DIM); arrow(PXf(xa), yv, 180, 1.3); arrow(PXf(xb), yv, 0, 1.3);
      if (ext0 != null) { line(PXf(xa), ext0, PXf(xa), yv + 1, 0.15, DIM); line(PXf(xb), ext1 ?? ext0, PXf(xb), yv + 1, 0.15, DIM); }
      text((PXf(xa) + PXf(xb)) / 2, yv + 0.9, lab, 5.6, FB, DIM, 'c');
    };
    const dimV = (ya, yb, xv, lab, ext0) => {
      line(xv, PYf(ya), xv, PYf(yb), 0.2, DIM); arrow(xv, PYf(ya), -90, 1.3); arrow(xv, PYf(yb), 90, 1.3);
      if (ext0 != null) { line(ext0, PYf(ya), xv - 1, PYf(ya), 0.15, DIM); line(ext0, PYf(yb), xv - 1, PYf(yb), 0.15, DIM); }
      text(xv - 0.9, (PYf(ya) + PYf(yb)) / 2, lab, 5.6, FB, DIM, 'c', 90);
    };
    const topY = PYf(y1) + 6, botY = PYf(y0) - 6;
    const xs = [...new Set(TK.map(t => t.x))].sort((a, b) => a - b), ys = [...new Set(TK.map(t => t.y))].sort((a, b) => b - a);
    for (let i = 1; i < xs.length; i++) dimH(xs[i - 1], xs[i], topY, `${gc(xs[i] - xs[i - 1])} CTRS`, PYf(Math.max(...TK.filter(t => t.x === xs[i - 1]).map(t => t.y))) + 2, PYf(Math.max(...TK.filter(t => t.x === xs[i]).map(t => t.y))) + 2);
    if (xs.length > 1 || TK.length) dimH(x0, x1, topY + 6, `${gc(Math.round(x1 - x0))} OVERALL`, topY + 1);
    const leftX = PXf(x0) - 6;
    for (let i = 1; i < ys.length; i++) dimV(ys[i], ys[i - 1], leftX, `${gc(ys[i - 1] - ys[i])} CTRS`, PXf(Math.min(...TK.filter(t => t.y === ys[i]).map(t => t.x))) - 2);
    if (ys.length > 1) dimV(y0, y1, leftX - 6, `${gc(Math.round(y1 - y0))} OVERALL`, leftX - 1);
    // 0° arrow
    { const nx = 128, ny = PY1 - 8; poly([[nx, ny + 6], [nx - 2.2, ny], [nx + 2.2, ny]], 0.2, CHAR, CHAR); text(nx, ny - 3.2, "0° (12 O'CLOCK)", 4.8, FB, CHAR, 'c'); }
    { const ty = Math.max(PY0 - 4, PYf(y0) - 12); text((PX0 + PX1) / 2, ty, 'PLAN - SYSTEM ARRANGEMENT', 9, FB, CHAR, 'c'); text((PX0 + PX1) / 2, ty - 3.3, `SCALE 1:${sP}`, 6, F, GREY, 'c'); }
    // front elevation (looking from 180° / 6 o'clock): back rows first
    const zmax = Math.max(...TK.map(t => t.T.z_tot));
    const EX0 = 20, EX1 = 400, EY0 = 57, EY1 = 120;
    const sE = (() => { for (const s of [20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200, 250]) if ((x1 - x0 + 800) / s <= EX1 - EX0 && (zmax + 400) / s <= EY1 - EY0) return s; return 300; })();
    const kE = 1 / sE, ecx = (EX0 + EX1) / 2 - (x0 + x1) / 2 * kE;
    const EXf = x => ecx + x * kE, EYf = z => EY0 + z * kE;
    const rowsBackFirst = TK.slice().sort((a, b) => b.y - a.y);
    for (const t of rowsBackFirst) {
      const T = t.T, pk = packs[t.model], phi0 = mod(180 - t.rotation, 360), phi = [0, 90, 180, 270].filter(v => pk.arr['e' + v]).reduce((a, b) => angd(b, phi0) < angd(a, phi0) ? b : a), segs = pk.arr['e' + phi], tint = mix(COLS[t.tag].hex || '#B9BCB4', 0.42);
      const skyA = pk.arr.sky, sk = []; for (let i = 0; i < skyA.length; i += 2) sk.push([skyA[i], skyA[i + 1]]);
      poly([[EXf(t.x - T.R), EYf(0)], [EXf(t.x + T.R), EYf(0)]].concat(sk.slice().reverse().map(([xx, z]) => [EXf(t.x + xx), EYf(z)])), 0.3, CHAR, t.y < Math.max(...TK.map(q => q.y)) ? mix(COLS[t.tag].hex || '#B9BCB4', 0.55) : tint);
      replay(segs, xx => EXf(t.x + xx), z => EYf(z), 0.15);
    }
    // tank tags under the elevation: front tank, with any tanks hidden behind it noted underneath
    [...new Set(TK.map(t => t.x))].forEach(xv => {
      const col = TK.filter(t => t.x === xv).sort((a, b) => a.y - b.y);
      text(EXf(xv), EYf(0) - 4.5, col[0].tag, 7, FB, CHAR, 'c');
      if (col.length > 1) text(EXf(xv), EYf(0) - 7.3, `(${col.slice(1).map(t => t.tag).join(', ')} behind)`, 5, F, GREY, 'c');
    });
    // spools in elevation (front-most line drawn last)
    for (const c of CN.slice().sort((a, b) => Math.max(b.A.y, b.B.y) - Math.max(a.A.y, a.B.y))) {
      if (c.axis !== 'x') { // runs front-to-back: seen end-on as a flange circle at the front tank's wall
        const front = c.A.y < c.B.y ? c.A : c.B, xx = EXf(front.x);
        circle(xx, EYf(c.z), c.fod / 2 * kE, 0.25, C_.GALV[1], C_.GALV[0]); circle(xx, EYf(c.z), c.od / 2 * kE, 0.2, '#000', C_.PE[0]);
        bubble(xx + 5, EYf(c.z) + 8, c.line); leader(xx + 0.5, EYf(c.z) + c.fod / 2 * kE, xx + 3.5, EYf(c.z) + 6); continue;
      }
      const L_ = c.A.x < c.B.x ? c.A : c.B, sgn = 1, zc = EYf(c.z);
      let s = L_.x + L_.T.R;
      const pc = (len, hw, fill, col) => { rect(EXf(s), zc - hw * kE, len * kE, 2 * hw * kE, 0.2, col, fill); s += len; };
      const endL = c.A === L_ ? c.endA : c.endB.slice().reverse(), endR = c.A === L_ ? c.endB : c.endA.slice().reverse();
      const js = st => st.forEach(([k, tq]) => { if (k === 'valve') { const x = s; pc(tq, c.fod / 2 * 0.95, '#3E5C7A', '#22374B'); line(EXf(x + tq / 2), zc + c.fod / 2 * kE, EXf(x + tq / 2), zc + (c.fod / 2 + 120) * kE, 0.35, '#22374B'); rect(EXf(x + tq / 2) - 1.4, zc + (c.fod / 2 + 120) * kE, 2.8, 0.8, 0.2, '#22374B', '#D7262E'); } else if (k === 'bellows') pc(tq, c.fod / 2 * 0.8, '#3A3F44', '#111315'); else pc(tq, c.fod / 2 * (k === 'gasket' ? 0.9 : 0.86), k === 'gasket' ? '#111315' : '#9AA0A5', k === 'gasket' ? '#111315' : '#5E656B'); });
      pc(c.proj - 18, c.od / 2, C_.PE[0], '#000'); pc(18, c.fod / 2, C_.GALV[0], C_.GALV[1]); js(endL);
      pc(c.ff_actual, c.od / 2, C_.PE[0], '#000'); js(endR); pc(18, c.fod / 2, C_.GALV[0], C_.GALV[1]); pc(c.proj - 18, c.od / 2, C_.PE[0], '#000');
      const mx = EXf((L_.x + L_.T.R + (c.A === L_ ? c.B : c.A).x - (c.A === L_ ? c.B : c.A).T.R) / 2);
      bubble(mx, zc + (c.fod / 2 + 300) * kE + 4, c.line); leader(mx, zc + c.od / 2 * kE, mx, zc + (c.fod / 2 + 300) * kE + 1);
    }
    line(EXf(x0) - 6, EYf(0), EXf(x1) + 6, EYf(0), 0.6, CHAR);
    { const zs = [...new Set(CN.map(c => Math.round(c.z)))]; zs.forEach((z, i) => { const xd = EXf(x0) - 4 - i * 4.5; line(xd, EYf(0), xd, EYf(z), 0.2, DIM); arrow(xd, EYf(0), -90, 1.1); arrow(xd, EYf(z), 90, 1.1); line(xd - 1, EYf(z), EXf(x0), EYf(z), 0.15, DIM); text(xd - 0.8, EYf(z) + 1.4, `${g(z)} CL`, 5, FB, DIM, 'r'); }); }
    text((EX0 + EX1) / 2, EY0 - 12.5, "FRONT ELEVATION - VIEW FROM 180° (6 O'CLOCK)", 8.5, FB, CHAR, 'c'); text((EX0 + EX1) / 2, EY0 - 15.6, `SCALE 1:${sE}  |  TANK-TO-TANK CONNECTIONS ONLY - OTHER NOZZLES ON THE PLAN AND TANK SHEETS`, 5.8, F, GREY, 'c');
    const tbCommon = {client: SYS.client, attention: SYS.attention, ref: SYS.ref || (SYS.proposal ? `Sales Proposal ${SYS.proposal}` : ''), drawing_no: SYS.drawing_no, rev: SYS.rev, date: SYS.date,
      drawn: SYS.prepared_by, checked: SYS.checked_by, approved: SYS.approved_by, revisions: SYS.revisions, tagLabel: 'TANK TAGS', tag: TK.map(t => t.tag).join(', ')};
    doc.restoreGraphicsState();
    draftSheet(P, env, {client: [SYS.client, SYS.site].filter(Boolean).join(' - '), project: `${sysTitle} - ${TK.map(t => t.tag).join(', ')}`, descr: 'TANK LAYOUT', part_no: '-',
      drawing_no: SYS.drawing_no, rev: SYS.rev, date: SYS.date, sheet: sheet(1), finish: [...new Set(TK.map(t => COLS[t.tag].coerco))].join(' / '), material: 'LLDPE / HDPE',
      drawn_init: initials(SYS.prepared_by), checked: SYS.checked_by, approved: SYS.approved_by, revisions: SYS.revisions});
    // ------------------------------------------------ tank sheets
    groups.forEach((gp, i) => {
      const t = gp.tanks[0], tags = gp.tanks.map(q => q.tag), tagTxt = tags.length > 2 ? tags.join(', ') : tags.join(' & ');
      const r = build(jobFor(t, {tank_tag: tagTxt, tank_tag_short: tagTxt, qty: tags.length, sheet: sheet(i + 2),
        extra_notes: (SYS.extra_notes_tank || []).concat([`Part of ${SYS.system_name || 'the tank system'} - see sheet 1 for the arrangement and sheet ${nSheets} for the spool assemblies on ${t.conn.map(c => c.tag).join(', ')}.`])}), packs[t.model], env);
      r.msgs.filter(m => m[0] === 'WARN').forEach(m => { if (!msgs.some(q => q[1] === `${t.tag}: ${m[1]}`)) msgs.push(['WARN', `${tagTxt}: ${m[1]}`]); });
    });
    // ------------------------------------------------ spool detail sheet
    spoolSheet(SYS, S, env, Object.assign({}, tbCommon, {sheet: sheet(nSheets)}), sysTitle);
    return {doc: env.doc, msgs, plan: S, groups};
  }

  function spoolSheet(SYS, S, env, tb, sysTitle) {
    const {CN} = S, doc = newSheet(env), P = makePen(doc), {line, rect, circle, text, poly, para, arrow, bubble, leader} = P, F = 'normal', FB = 'bold';
    sysCTM(doc);
    // distinct assembly types
    const tkey = c => [c.od, c.table, c.finish, c.valves, c.spacer, c.bellows, Math.round(c.ff_actual)].join('|');
    const types = []; CN.forEach(c => { const k = tkey(c), t = types.find(q => q.k === k); if (t) t.lines.push(c); else types.push({k, c, lines: [c]}); });
    const shown = types.slice(0, 2); if (types.length > 2) S.say('WARN', `${types.length} different spool assemblies - only the first two are drawn on the detail sheet; the rest are listed in the bill of materials.`);
    const bandH = shown.length === 1 ? 120 : 62;
    shown.forEach((ty, i) => {
      const c = ty.c, top = 262 - i * (bandH + 4), base = top - bandH;
      const total = 2 * c.proj + c.stackA + c.stackB + c.ff_actual, wall = 120;
      const sD = (() => { for (const s of [5, 8, 10, 12.5, 15, 20, 25]) if ((total + 2 * wall) / s <= 392 && (c.fod + 500) / s <= bandH - 26) return s; return 30; })(), k = 1 / sD;
      const x0 = 12 + (396 - (total + 2 * wall) * k) / 2 + wall * k, zc = base + 20 + (bandH - 30) / 2;
      const X = m => x0 + m * k;
      // tank walls (hatched)
      for (const [a, b] of [[-wall, 0], [total, total + wall]]) { rect(X(a), zc - (c.fod / 2 + 160) * k, wall * k, (c.fod + 320) * k, 0.3, CHAR, mix('#B9BCB4', 0.42)); for (let h = 0; h < 6; h++) { const yh = zc - (c.fod / 2 + 160) * k + h * (c.fod + 320) * k / 6; line(X(a), yh, X(b), yh + wall * k * 0.8, 0.12, GREY); } }
      let s = 0; const marks = [0];
      const pc = (len, hw, fill, col, lab) => { rect(X(s), zc - hw * k, len * k, 2 * hw * k, 0.25, col, fill); s += len; marks.push(s); };
      const js = st => st.forEach(([kd, tq]) => {
        if (kd === 'valve') { const x = s; pc(tq, c.fod / 2 * 0.95, '#3E5C7A', '#22374B'); line(X(x + tq / 2), zc - c.od * 0.4 * k, X(x + tq / 2), zc + c.od * 0.4 * k, 0.4, '#C9D3DC');
          line(X(x + tq / 2), zc + c.fod / 2 * 0.95 * k, X(x + tq / 2), zc + (c.fod / 2 + 140) * k, 0.6, '#22374B'); rect(X(x + tq / 2) - 0.5, zc + (c.fod / 2 + 140) * k, Math.max(150, c.fod * 0.9) * k, 18 * k, 0.25, '#22374B', '#D7262E'); }
        else if (kd === 'spacer') pc(tq, c.fod / 2 * 0.86, '#9AA0A5', '#5E656B');
        else if (kd === 'bellows') {   // flanged single-sphere rubber bellows: steel flanges each end, rubber sphere between
          const x = s, fl = BELLOWS_FL;
          rect(X(x), zc - c.fod / 2 * k, fl * k, c.fod * k, 0.25, C_.GALV[1], C_.GALV[0]); rect(X(x + tq - fl), zc - c.fod / 2 * k, fl * k, c.fod * k, 0.25, C_.GALV[1], C_.GALV[0]);
          P.ellipse(X(x + tq / 2), zc, (tq / 2 - fl + 2) * k, c.od * 0.72 * k, 0.3, '#111315', '#3A3F44');
          s += tq; marks.push(s);
        } else pc(tq, c.fod / 2 * 0.9, '#111315', '#111315'); });
      // A end: stub spigot + collar inside the backing ring
      pc(c.proj - STUB_COLLAR_T, c.od / 2, C_.PE[0], '#000'); { const x = s; rect(X(x - RING_T - 2), zc - c.fod / 2 * k, RING_T * k, c.fod * k, 0.25, C_.GALV[1], C_.GALV[0]); } pc(STUB_COLLAR_T, STUB[c.od][1] / 2, C_.PE[0], '#000');
      js(c.endA);
      // spool: collar, pipe, collar (backing rings behind the collars)
      { const x = s; pc(STUB_COLLAR_T, STUB[c.od][1] / 2, C_.PE[0], '#000'); rect(X(x + STUB_COLLAR_T + 2), zc - c.fod / 2 * k, RING_T * k, c.fod * k, 0.25, C_.GALV[1], C_.GALV[0]); }
      pc(c.ff_actual - 2 * STUB_COLLAR_T, c.od / 2, C_.PE[0], '#000');
      { const x = s; rect(X(x - RING_T - 2), zc - c.fod / 2 * k, RING_T * k, c.fod * k, 0.25, C_.GALV[1], C_.GALV[0]); pc(STUB_COLLAR_T, STUB[c.od][1] / 2, C_.PE[0], '#000'); }
      js(c.endB);
      { const x = s; pc(STUB_COLLAR_T, STUB[c.od][1] / 2, C_.PE[0], '#000'); rect(X(x + STUB_COLLAR_T + 2), zc - c.fod / 2 * k, RING_T * k, c.fod * k, 0.25, C_.GALV[1], C_.GALV[0]); }
      pc(c.proj - STUB_COLLAR_T, c.od / 2, C_.PE[0], '#000');
      // bolts (studs) through each valve joint / plain joint
      const studL = studLen(c);
      // dimension chain
      const yd = zc - (c.fod / 2 + 200) * k - 2;
      const chain = [[0, c.proj, `${g(c.proj)}`], [c.proj, c.proj + c.stackA, `${g(c.stackA)}`], [c.proj + c.stackA, c.proj + c.stackA + c.ff_actual, `${g(Math.round(c.ff_actual))} SPOOL F-F`],
        [c.proj + c.stackA + c.ff_actual, total - c.proj, `${g(c.stackB)}`], [total - c.proj, total, `${g(c.proj)}`]];
      chain.forEach(([a, b, lab]) => { line(X(a), yd, X(b), yd, 0.2, DIM); arrow(X(a), yd, 180, 1.1); arrow(X(b), yd, 0, 1.1); line(X(a), yd - 1, X(a), zc - c.fod / 2 * k, 0.12, DIM); text((X(a) + X(b)) / 2, yd + 0.9, lab, 5, FB, DIM, 'c'); });
      line(X(total), yd - 1, X(total), zc - c.fod / 2 * k, 0.12, DIM);
      const yd2 = yd - 5; line(X(0), yd2, X(total), yd2, 0.2, DIM); arrow(X(0), yd2, 180, 1.1); arrow(X(total), yd2, 0, 1.1); text((X(0) + X(total)) / 2, yd2 + 0.9, `${gc(Math.round(total))} TANK WALL TO TANK WALL`, 5.4, FB, DIM, 'c');
      // callouts
      // studs through each valve joint (two shown, at the PCD above and below the bore)
      { let s3 = c.proj - STUB_COLLAR_T - RING_T - 2; const studT = st => st.reduce((a, b) => a + b[1], 0);
        const joint = (a0, len) => { for (const sg of [-1, 1]) { const yv = zc + sg * c.pcd / 2 * k; rect(X(a0 - 0.8 * STUD(c.hole) - 6), yv - STUD(c.hole) / 2 * k, (len + 2 * (0.8 * STUD(c.hole) + 6)) * k, STUD(c.hole) * k, 0.15, '#6E757B', '#C4C8CB');
          for (const e of [a0 - 0.8 * STUD(c.hole), a0 + len]) rect(X(e), yv - STUD(c.hole) * 0.85 * k, 0.8 * STUD(c.hole) * k, STUD(c.hole) * 1.7 * k, 0.15, '#4E555B', '#8E9499'); } };
        const stA = c.endA.filter(x => x[0] !== 'bellows');
        if (c.bellows) { joint(s3, RING_T + 2 + STUB_COLLAR_T + studT(stA) + BELLOWS_FL); joint(c.proj + studT(c.endA) - BELLOWS_FL, BELLOWS_FL + STUB_COLLAR_T + RING_T + 2); }
        else joint(s3, RING_T + 2 + 2 * STUB_COLLAR_T + studT(c.endA) + RING_T + 2);
        const sB = c.proj + c.stackA + c.ff_actual - STUB_COLLAR_T - RING_T - 2; joint(sB, RING_T + 2 + 2 * STUB_COLLAR_T + studT(c.endB) + RING_T + 2); }
      const parts = [[c.proj / 2, c.od / 2, '1', 'Tank stub'], [c.proj - STUB_COLLAR_T - RING_T / 2 - 2, c.fod / 2, '2']];
      let s2 = c.proj; for (const [kd, tq] of c.endA) { if (kd === 'gasket' && !parts.some(q => q[2] === '3')) parts.push([s2 + tq / 2, c.fod / 2 * 0.9, '3']); if (kd === 'spacer') parts.push([s2 + tq / 2, c.fod / 2 * 0.86, '4']); if (kd === 'valve') parts.push([s2 + tq / 2, c.fod / 2 * 0.95, '5']); if (kd === 'bellows') parts.push([s2 + tq / 2, c.od * 0.72, '8']); s2 += tq; }
      parts.push([c.proj + c.stackA + STUB_COLLAR_T + RING_T / 2 + 2, c.pcd / 2, '7']);
      parts.push([c.proj + c.stackA + c.ff_actual / 2, c.od / 2, '6']);
      const rowY = zc + (c.fod / 2 + 158) * k + 7;
      parts.sort((p, q) => p[0] - q[0]).forEach(([m, hw, lab], i, arr) => {
        const bx = Math.max(X(m), i ? arr._last + 6.4 : -1e9); arr._last = bx;
        bubble(bx, rowY, lab, 2.6); leader(X(m), zc + hw * k, bx, rowY - 2.6); });
      text(12 + 198, top - 2.5, `${ty.lines.map(q => q.line).join(', ')}  -  DN${c.dn} (${c.od} HDPE) TABLE ${c.table}, ${c.valves ? `${c.valves} x WAFER BUTTERFLY VALVE${c.valves > 1 ? 'S' : ''}` : 'NO VALVES'}${c.bellows ? ', 1 x RUBBER BELLOWS' : ''}  -  ${ty.lines.length} OFF`, 7.5, FB, CHAR, 'c');
      text(12 + 198, top - 5.8, `SCALE 1:${g(sD)}   |   STUDS ${c.nh} x M${STUD(c.hole)} PER JOINT: ${c.bellows ? `${studL.valveBel} LG valve + bellows, ${studL.bel} LG bellows to spool, ` : ''}${studL.valve} LG valve joint${c.valves < 2 && !c.bellows ? `, ${studL.plain} LG plain joint` : ''}`, 5.6, F, GREY, 'c');
    });
    // bill of materials + key
    const bom = new Map(), addB = (k, d, q) => { const v = bom.get(k) || {d, q: 0}; v.q += q; bom.set(k, v); };
    CN.forEach(c => {
      const st = STUD(c.hole), L = studLen(c), nV = c.valves, nPlain = 2 - nV;
      addB(`spool${c.od}${Math.round(c.ff_actual)}`, `HDPE spool ${c.od} OD x ${g(Math.round(c.ff_actual))} F-F, stub ends + ${c.finish === 'galv' ? 'galv' : 'SS'} backing rings Table ${c.table} (DN${c.dn})`, 1);
      if (nV) addB(`bfv${c.dn}`, `Wafer butterfly valve DN${c.dn}, lever operated (AS 2129 Table ${c.table})`, nV);
      if (c.bellows) addB(`bel${c.dn}`, `Rubber bellows DN${c.dn}, single sphere EPDM, flanged Table ${c.table}, ${c.bl} F-F`, 1);
      if (nV && c.spacer) addB(`sp${c.dn}`, `Valve disc spacer DN${c.dn}, ${c.spacer} thk (disc clearance to HDPE stub)`, nV);
      const ng = c.endA.concat(c.endB).filter(x => x[0] === 'gasket').length; addB(`gk${c.dn}`, `Full face gasket DN${c.dn} Table ${c.table}, ${GASKET_T} thk (EPDM)`, ng);
      const stud = (len, q) => addB(`st${st}-${len}`, `Stud M${st} x ${len} LG c/w 2 nuts + 2 washers (${c.finish === 'galv' ? 'galv' : 'SS'})`, q * c.nh);
      if (c.bellows && nV) { stud(L.valveBel, 1); stud(L.bel, 1); if (nV > 1) stud(L.valve, nV - 1); }
      else if (c.bellows) { stud(L.bel, 1); stud(L.plain, 1); }
      else if (nV) stud(L.valve, nV);
      if (!c.bellows && nPlain) addB(`st${st}-${L.plain}`, `Stud M${st} x ${L.plain} LG c/w 2 nuts + 2 washers (${c.finish === 'galv' ? 'galv' : 'SS'})`, nPlain * c.nh);
    });
    const by = 262 - (shown.length === 1 ? 124 : 2 * 66) - 2;
    const tw = [10, 150, 14], TW = tw.reduce((a, b) => a + b, 0), bx = 12;
    text(bx, by, `BILL OF MATERIALS - TANK-TO-TANK CONNECTIONS (WHOLE SYSTEM, ${CN.length} LINE${CN.length > 1 ? 'S' : ''})`, 7.5, FB, CHAR); line(bx, by - 1.8, bx + TW, by - 1.8, 0.8, ORANGE);
    let top = by - 3.5; [['ITEM', 'DESCRIPTION', 'QTY']].concat([...bom.values()].map((v, i) => [String(i + 1), v.d, String(v.q)])).forEach((r, i) => {
      const rh = 4.6; rect(bx, top - rh, TW, rh, 0, CHAR, i === 0 ? CHAR : (i % 2 ? WHITE : ZEBRA));
      let x = bx; r.forEach((v, j) => { text(x + 1.2, top - rh + 1.5, v, i === 0 ? 5.2 : 5.8, i === 0 ? FB : F, i === 0 ? WHITE : CHAR); x += tw[j]; }); top -= rh; });
    rect(bx, top, TW, by - 3.5 - top, 0.5, CHAR);
    const kx = bx + TW + 8, kw = 410 - kx; let ky = by;
    text(kx, ky, 'KEY & NOTES', 7.5, FB, CHAR); line(kx, ky - 1.8, 410, ky - 1.8, 0.8, ORANGE); ky -= 4;
    const key = ['<b>1</b> Tank HDPE stub flange (extrusion welded) - see tank sheets.  <b>2</b> Backing ring.  <b>3</b> Gasket.  <b>4</b> Valve disc spacer.  <b>5</b> Wafer butterfly valve.  <b>6</b> HDPE spool.  <b>7</b> Stud, nuts &amp; washers.  <b>8</b> Rubber bellows.',
      `Standard spool ${g(S.SP.ff)}mm flange to flange. Tank spacing on sheet 1 is set from: tank radius + stub stand-off + joint stack + spool + joint stack + stub stand-off + tank radius.`,
      'Valve face-to-face per ISO 5752 series 20 (typical wafer butterfly). Spacer, gasket, bellows and valve dimensions are typical - confirm against the supplier\'s data before ordering.',
      'Studs pass right through the valve joint (backing ring, stub collar, gasket, spacer, gasket, valve, gasket, spool collar, backing ring). Lengths rounded up to the next 10mm.',
      'Spools to be supported independently of the tanks; allow for tank settlement and thermal movement.'];
    for (const s of key) ky -= para(kx, ky, kw, s, 6, 7.4, F, CHAR, '-') + 0.4;
    doc.restoreGraphicsState();
    draftSheet(P, env, {client: [SYS.client, SYS.site].filter(Boolean).join(' - '), project: `${sysTitle} - TANK-TO-TANK CONNECTIONS`, descr: 'SPOOL ASSEMBLY DETAIL', part_no: '-',
      drawing_no: tb.drawing_no, rev: tb.rev, date: tb.date, sheet: tb.sheet, finish: 'AS SPECIFIED', material: 'HDPE / GALV', drawn_init: initials(tb.drawn), checked: tb.checked, approved: tb.approved, revisions: tb.revisions});
  }
  function studLen(c) {
    const d = STUD(c.hole), nut = 0.8 * d, extra = 2 * nut + 2 * 6;
    const valveJ = 2 * RING_T + 2 * STUB_COLLAR_T + 2 * GASKET_T + (c.spacer ? c.spacer + GASKET_T : 0) + c.ftf + extra;
    const plainJ = 2 * RING_T + 2 * STUB_COLLAR_T + GASKET_T + extra;
    const valveBelJ = RING_T + STUB_COLLAR_T + 2 * GASKET_T + (c.spacer ? c.spacer : 0) + c.ftf + BELLOWS_FL + extra;   // stub | gasket spacer gasket valve | bellows flange
    const belJ = BELLOWS_FL + STUB_COLLAR_T + RING_T + extra;                                                           // bellows flange | spool collar + ring
    const up = x => Math.ceil(x / 10) * 10;
    return {valve: up(valveJ), plain: up(plainJ), valveBel: up(valveBelJ), bel: up(belJ)};
  }

  // ------------------------------------------------------------------ pack unpacking (after gunzip)
  function unpack(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const hl = dv.getUint32(0, true);
    const hdr = JSON.parse(new TextDecoder().decode(u8.subarray(4, 4 + hl)));
    const base = 4 + hl, arr = {}, img = {};
    for (const [k, a] of Object.entries(hdr.arrays)) {
      const out = new Float64Array(a.n); const o = base + a.off;
      for (let i = 0; i < a.n; i++) out[i] = dv.getInt16(o + 2 * i, true) * a.scale;
      arr[k] = out;
    }
    for (const [k, im] of Object.entries(hdr.images)) img[k] = {bytes: u8.slice(base + im.off, base + im.off + im.len), w: im.w, h: im.h};
    return {model: hdr.model, arr, img};
  }

  return {build, buildSystem, systemPlan, layout, unpack, merge, isStdFitout, slimShape, extraBosses, flatPanel, flatSpotB, findColour, isoFittings, pngRGBA, lidOptions: m => lidOptions(m), LID_OPTIONS, brassFr: s => BRASS_DIM[s] ? brassParts(s).fr : 0.92 * s, SS_TF_SIZES, version: '2.0'};
}));
