// A wordless kitchen caper: the guard dog gives the snack thief a boost.
// Everything is drawn with plain shapes on a supersampled canvas, then
// averaged down to 1024x1024 and packed into a PNG by hand.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = 1024;
const SS = 2;                 // supersampling factor for soft edges
const W = OUT * SS;
const px = new Uint8ClampedArray(W * W * 4);

type RGB = [number, number, number];
const INK: RGB = [74, 44, 26];        // warm brown outline
const WALL: RGB = [250, 228, 178];
const WALL_LOW: RGB = [243, 205, 146];
const FLOOR: RGB = [196, 132, 84];
const FLOOR_D: RGB = [172, 108, 64];
const CABINET: RGB = [74, 140, 138];
const CABINET_D: RGB = [55, 112, 112];
const COUNTER: RGB = [146, 92, 58];
const COUNTER_T: RGB = [176, 118, 76];
const DOG: RGB = [240, 178, 96];
const DOG_D: RGB = [214, 138, 66];
const CREAM: RGB = [255, 240, 210];
const EAR: RGB = [150, 88, 48];
const NOSE: RGB = [58, 36, 34];
const TONGUE: RGB = [244, 120, 140];
const CAP: RGB = [52, 92, 168];
const CAP_D: RGB = [38, 70, 138];
const GOLD: RGB = [250, 196, 64];
const RED: RGB = [214, 64, 64];
const RAC: RGB = [148, 156, 168];
const RAC_D: RGB = [92, 100, 116];
const RAC_L: RGB = [226, 230, 236];
const MASK: RGB = [52, 56, 68];
const COOKIE: RGB = [222, 164, 96];
const COOKIE_D: RGB = [190, 128, 64];
const CHOC: RGB = [96, 54, 32];
const GLASS: RGB = [196, 232, 240];
const WHITE: RGB = [255, 255, 255];
const PINK: RGB = [244, 140, 160];
const SACK: RGB = [168, 116, 72];

function blend(x: number, y: number, c: RGB, a: number) {
  if (x < 0 || y < 0 || x >= W || y >= W) return;
  const i = (y * W + x) * 4;
  px[i] = px[i] * (1 - a) + c[0] * a;
  px[i + 1] = px[i + 1] * (1 - a) + c[1] * a;
  px[i + 2] = px[i + 2] * (1 - a) + c[2] * a;
  px[i + 3] = 255;
}

// Generic shape filler: test() runs in 1024-space coordinates.
function shape(
  minX: number, minY: number, maxX: number, maxY: number,
  test: (x: number, y: number) => boolean, c: RGB, alpha = 1,
) {
  const x0 = Math.max(0, Math.floor(minX * SS)), x1 = Math.min(W - 1, Math.ceil(maxX * SS));
  const y0 = Math.max(0, Math.floor(minY * SS)), y1 = Math.min(W - 1, Math.ceil(maxY * SS));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (test((x + 0.5) / SS, (y + 0.5) / SS)) blend(x, y, c, alpha);
    }
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, rot = 0, alpha = 1) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const R = Math.max(rx, ry) + 2;
  shape(cx - R, cy - R, cx + R, cy + R, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cos + dy * sin) / rx, v = (-dx * sin + dy * cos) / ry;
    return u * u + v * v <= 1;
  }, c, alpha);
}

// Ellipse with a chunky outline: ink shell first, fill shrunk inside it.
function oEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB, rot = 0, lw = 6) {
  ellipse(cx, cy, rx + lw, ry + lw, INK, rot);
  ellipse(cx, cy, rx, ry, c, rot);
}

function rrect(x: number, y: number, w: number, h: number, r: number, c: RGB, alpha = 1) {
  shape(x, y, x + w, y + h, (pxx, pyy) => {
    const qx = Math.max(x + r - pxx, pxx - (x + w - r), 0);
    const qy = Math.max(y + r - pyy, pyy - (y + h - r), 0);
    return qx * qx + qy * qy <= r * r &&
      pxx >= x && pxx <= x + w && pyy >= y && pyy <= y + h;
  }, c, alpha);
}

function oRrect(x: number, y: number, w: number, h: number, r: number, c: RGB, lw = 6) {
  rrect(x - lw, y - lw, w + 2 * lw, h + 2 * lw, r + lw, INK);
  rrect(x, y, w, h, r, c);
}

function capsule(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, alpha = 1) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  shape(Math.min(x1, x2) - w, Math.min(y1, y2) - w, Math.max(x1, x2) + w, Math.max(y1, y2) + w,
    (x, y) => {
      let t = ((x - x1) * dx + (y - y1) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const ex = x - (x1 + dx * t), ey = y - (y1 + dy * t);
      return ex * ex + ey * ey <= w * w;
    }, c, alpha);
}

function oCapsule(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, lw = 6) {
  capsule(x1, y1, x2, y2, w + lw, INK);
  capsule(x1, y1, x2, y2, w, c);
}

function poly(pts: [number, number][], c: RGB, alpha = 1) {
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  shape(minX, minY, maxX, maxY, (x, y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }, c, alpha);
}

function oPoly(pts: [number, number][], c: RGB, lw = 6) {
  poly(pts, c);
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    capsule(x1, y1, x2, y2, lw * 0.62, INK);
  }
  poly(pts, c);
}

// A curved stroke through sampled points of a quadratic bezier.
function curve(
  x1: number, y1: number, cx: number, cy: number, x2: number, y2: number,
  w: number, c: RGB,
) {
  let prev: [number, number] = [x1, y1];
  for (let i = 1; i <= 24; i++) {
    const t = i / 24, s = 1 - t;
    const p: [number, number] = [
      s * s * x1 + 2 * s * t * cx + t * t * x2,
      s * s * y1 + 2 * s * t * cy + t * t * y2,
    ];
    capsule(prev[0], prev[1], p[0], p[1], w, c);
    prev = p;
  }
}

function oCurve(
  x1: number, y1: number, cx: number, cy: number, x2: number, y2: number,
  w: number, c: RGB, lw = 6,
) {
  curve(x1, y1, cx, cy, x2, y2, w + lw, INK);
  curve(x1, y1, cx, cy, x2, y2, w, c);
}

function star(cx: number, cy: number, r: number, c: RGB) {
  const pts: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
  }
  oPoly(pts, c, 4);
}

function heart(cx: number, cy: number, s: number, c: RGB) {
  ellipse(cx - s * 0.42, cy - s * 0.25, s * 0.48, s * 0.48, c);
  ellipse(cx + s * 0.42, cy - s * 0.25, s * 0.48, s * 0.48, c);
  poly([[cx - s * 0.85, cy - s * 0.05], [cx + s * 0.85, cy - s * 0.05], [cx, cy + s]], c);
}

function cookie(cx: number, cy: number, r: number, seed: number) {
  oEllipse(cx, cy, r, r * 0.92, COOKIE, 0, Math.max(3, r * 0.14));
  const chips: [number, number][] = [[-0.4, -0.3], [0.3, -0.45], [0.05, 0.1], [-0.35, 0.4], [0.45, 0.35]];
  chips.forEach(([dx, dy], i) => {
    const a = seed * 1.7 + i * 2.4;
    ellipse(cx + dx * r + Math.cos(a) * r * 0.12, cy + dy * r + Math.sin(a) * r * 0.12,
      r * 0.16, r * 0.14, CHOC, a);
  });
}

// ------------------------------------------------------------------ room
rrect(0, 0, 1024, 1024, 0, WALL);
rrect(0, 640, 1024, 140, 0, WALL_LOW);              // wainscot band
capsule(0, 642, 1024, 642, 4, COUNTER);
rrect(0, 780, 1024, 244, 0, FLOOR);
for (let i = 0; i < 5; i++) capsule(0, 824 + i * 46, 1024, 824 + i * 46, 3, FLOOR_D);
ellipse(430, 952, 360, 58, [206, 96, 84]);          // rug
ellipse(430, 952, 300, 42, [222, 122, 102]);

// round moon window, top left, kept plain
oEllipse(150, 150, 96, 96, [64, 84, 128], 0, 10);
ellipse(118, 118, 30, 30, [250, 236, 180]);
ellipse(196, 190, 7, 7, WHITE);
ellipse(226, 104, 6, 6, WHITE);
ellipse(96, 206, 5, 5, WHITE);
capsule(150, 56, 150, 244, 6, COUNTER);
capsule(56, 150, 244, 150, 6, COUNTER);

// hanging lamp over the counter
capsule(858, 0, 858, 84, 5, INK);
oPoly([[792, 168], [924, 168], [884, 84], [832, 84]], [232, 120, 80], 6);
ellipse(858, 182, 26, 18, GOLD);

// --------------------------------------------------------------- counter
oRrect(596, 560, 428, 330, 10, CABINET, 7);         // cabinet block
oRrect(640, 606, 150, 240, 12, CABINET_D, 5);       // doors
oRrect(826, 606, 150, 240, 12, CABINET_D, 5);
ellipse(772, 722, 11, 11, GOLD);
ellipse(844, 722, 11, 11, GOLD);
oRrect(572, 522, 452, 52, 14, COUNTER_T, 7);        // worktop slab
capsule(584, 540, 1012, 540, 4, COUNTER);

// cookie jar on the counter, lid flipped off beside it
oEllipse(948, 508, 52, 20, CAP, -0.25, 6);          // stray lid
ellipse(948, 496, 13, 11, GOLD);
cookie(806, 470, 34, 1);                            // cookies inside jar
cookie(862, 486, 36, 2);
cookie(834, 424, 32, 3);
cookie(792, 420, 28, 4);
rrect(752, 356, 168, 172, 26, GLASS, 0.30);         // see-through glass
capsule(758, 372, 758, 512, 5, INK);                // jar outline
capsule(914, 372, 914, 512, 5, INK);
curve(758, 506, 836, 540, 914, 506, 5, INK);
ellipse(790, 430, 11, 46, WHITE, 0.12);             // glass shine
oEllipse(836, 356, 88, 26, GLASS, 0, 7);            // open rim
ellipse(836, 356, 68, 17, [140, 196, 210]);
cookie(812, 348, 30, 5);                            // top cookie peeking out
cookie(958, 512, 24, 6);                            // spilled on the worktop
ellipse(618, 516, 5, 4, CHOC);

// ------------------------------------------------------------------ dog
// wagging tail with motion arcs, far left
oCurve(196, 742, 66, 700, 58, 560, 30, DOG_D, 7);
ellipse(58, 548, 34, 44, CREAM, -0.4);

// hind legs and big feet planted with pride
oCapsule(300, 800, 268, 916, 52, DOG, 7);
oCapsule(452, 800, 486, 916, 52, DOG, 7);
oEllipse(252, 936, 74, 34, DOG, 0, 7);
oEllipse(508, 936, 74, 34, DOG, 0, 7);
capsule(218, 916, 218, 944, 4, INK);
capsule(262, 914, 262, 946, 4, INK);
capsule(474, 914, 474, 946, 4, INK);
capsule(518, 916, 518, 944, 4, INK);

// round body, cream belly, blue guard vest open at the front
oEllipse(380, 700, 196, 226, DOG, 0, 8);
oEllipse(392, 736, 128, 168, CREAM, 0, 5);
oPoly([[212, 560], [300, 520], [318, 830], [236, 866], [196, 700]], CAP, 7);
oPoly([[548, 560], [462, 520], [446, 830], [528, 866], [566, 700]], CAP, 7);
star(502, 716, 30, GOLD);                           // badge, no lettering

// lifting arm: stretched out flat like a serving tray under the thief
oCurve(520, 640, 620, 660, 690, 612, 40, DOG, 7);
oEllipse(706, 606, 62, 30, DOG, -0.06, 7);          // flat paw platform
capsule(676, 590, 676, 616, 4, INK);
capsule(716, 588, 716, 618, 4, INK);
capsule(752, 592, 752, 616, 4, INK);

// head: huge, beaming, tilted up at his new best friend
oEllipse(196, 352, 62, 128, EAR, 0.35, 7);           // floppy ears
oEllipse(566, 330, 58, 118, EAR, -0.5, 7);
oEllipse(386, 356, 196, 182, DOG, 0, 8);
ellipse(500, 268, 52, 40, DOG_D, -0.5);             // patch over one eye

// guard cap perched at a jaunty angle, gold star on the front
oEllipse(372, 196, 158, 92, CAP, -0.08, 7);
rrect(214, 196, 316, 60, 8, DOG);                   // trim cap to a dome
oEllipse(386, 356, 196, 182, DOG, 0, 0);            // (head redrawn below cap line)
ellipse(500, 268, 52, 40, DOG_D, -0.5);
oEllipse(372, 188, 156, 88, CAP, -0.08, 7);
poly([[222, 206], [522, 182], [522, 250], [222, 262]], DOG); // hide cap lower half
ellipse(386, 300, 180, 150, DOG);                   // forehead back
ellipse(500, 268, 52, 40, DOG_D, -0.5);
oEllipse(300, 232, 118, 30, CAP_D, -0.1, 6);         // brim sticking out left
star(396, 168, 34, GOLD);

// muzzle, wide grin, tongue lolling out sideways
oEllipse(428, 448, 118, 84, CREAM, 0, 6);
oEllipse(478, 402, 46, 34, NOSE, 0, 5);
ellipse(462, 390, 14, 9, WHITE);
capsule(478, 434, 478, 456, 6, INK);
curve(352, 470, 436, 548, 536, 452, 10, INK);       // huge beaming grin
oEllipse(452, 522, 38, 52, TONGUE, 0.18, 6);        // tongue lolling out
capsule(448, 492, 462, 552, 4, [214, 84, 110]);
ellipse(318, 452, 34, 22, PINK);                    // rosy cheeks
ellipse(560, 430, 30, 20, PINK);

// dopey delighted eyes gazing up-right at the raccoon
oEllipse(330, 336, 40, 48, WHITE, 0, 6);
oEllipse(486, 322, 40, 48, WHITE, 0, 6);
ellipse(348, 322, 17, 21, NOSE);
ellipse(504, 308, 17, 21, NOSE);
ellipse(354, 314, 6, 7, WHITE);
ellipse(510, 300, 6, 7, WHITE);
curve(284, 276, 332, 238, 378, 272, 8, INK);         // raised happy brows
curve(440, 262, 488, 226, 532, 256, 8, INK);

// red collar with a round tag
curve(268, 512, 386, 580, 512, 500, 20, RED);
curve(268, 512, 386, 580, 512, 500, 20, RED);
oEllipse(396, 556, 24, 24, GOLD, 0, 5);

// floating hearts: he adores this tiny criminal
heart(128, 330, 30, PINK);
heart(648, 210, 24, PINK);
heart(596, 300, 17, [240, 110, 140]);

// thumbs-up arm, drawn last on the dog so nothing hides the gesture
oCurve(238, 648, 132, 636, 112, 540, 38, DOG, 7);
oEllipse(110, 512, 46, 50, DOG, 0, 7);               // fist
oCapsule(132, 484, 146, 402, 22, DOG, 6);           // thumb held high
capsule(82, 498, 136, 498, 4, INK);
capsule(80, 528, 134, 528, 4, INK);

// -------------------------------------------------------------- raccoon
// striped tail curling down behind the paw, clear of the dog's face
oCurve(652, 548, 588, 616, 600, 690, 27, RAC, 6);
curve(612, 584, 602, 610, 600, 636, 29, RAC_D);
ellipse(602, 700, 28, 34, RAC_D, 0.15);

// little legs standing on the dog's paw
oCapsule(682, 540, 676, 592, 20, RAC_D, 5);
oCapsule(736, 540, 742, 592, 20, RAC_D, 5);
oEllipse(668, 596, 30, 15, RAC_D, 0, 5);
oEllipse(752, 596, 30, 15, RAC_D, 0, 5);

// plump body and pale belly
oEllipse(708, 478, 82, 92, RAC, 0, 7);
oEllipse(716, 500, 52, 64, RAC_L, 0, 4);

// one arm plunged deep into the cookie jar
oCurve(764, 440, 812, 410, 830, 362, 21, RAC, 6);
cookie(846, 336, 26, 8);                            // prize just grabbed

// other arm hugging a stack of loot to its chest
oCurve(652, 452, 616, 500, 656, 532, 20, RAC, 6);
cookie(668, 486, 30, 9);
cookie(700, 520, 28, 10);
cookie(640, 528, 24, 11);
oEllipse(646, 540, 24, 20, RAC_D, 0, 5);            // paw clutching the stack

// head: mask, stuffed cheeks, bliss
oPoly([[640, 268], [618, 196], [688, 232]], RAC, 6);   // ears
oPoly([[756, 252], [792, 188], [716, 228]], RAC, 6);
poly([[646, 254], [634, 214], [674, 238]], PINK);
poly([[748, 240], [772, 204], [728, 230]], PINK);
oEllipse(706, 318, 96, 86, RAC, 0, 7);
oEllipse(640, 368, 44, 40, RAC_L, 0, 5);            // bulging cheeks
oEllipse(772, 362, 44, 40, RAC_L, 0, 5);
oEllipse(706, 372, 52, 42, RAC_L, 0, 4);            // muzzle
oEllipse(706, 306, 94, 42, MASK, -0.04, 5);         // bandit mask
ellipse(668, 302, 17, 21, WHITE);                   // gleeful eyes
ellipse(744, 298, 17, 21, WHITE);
ellipse(674, 306, 8, 11, NOSE);
ellipse(750, 302, 8, 11, NOSE);
ellipse(677, 300, 3, 4, WHITE);
ellipse(753, 296, 3, 4, WHITE);
curve(644, 264, 668, 250, 692, 262, 7, MASK);       // smug brows
curve(722, 258, 746, 244, 768, 256, 7, MASK);
oEllipse(706, 352, 17, 13, NOSE, 0, 4);             // nose
curve(676, 386, 706, 406, 738, 384, 7, INK);        // stuffed grin
cookie(748, 392, 20, 12);                           // cookie clamped in teeth
ellipse(706, 418, 7, 6, CHOC);                      // crumbs
ellipse(664, 428, 6, 5, CHOC);
ellipse(752, 430, 5, 4, CHOC);

// ------------------------------------------------------------ PNG output
function downsample(): Uint8Array {
  const out = new Uint8Array(OUT * OUT * 4);
  for (let y = 0; y < OUT; y++) {
    for (let x = 0; x < OUT; x++) {
      const o = (y * OUT + x) * 4;
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let dy = 0; dy < SS; dy++)
          for (let dx = 0; dx < SS; dx++)
            sum += px[((y * SS + dy) * W + x * SS + dx) * 4 + c];
        out[o + c] = Math.round(sum / (SS * SS));
      }
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(rgba: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(OUT, 0);
  ihdr.writeUInt32BE(OUT, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // RGBA
  const raw = Buffer.alloc(OUT * (OUT * 4 + 1));
  for (let y = 0; y < OUT; y++) {
    raw[y * (OUT * 4 + 1)] = 0;                    // filter: none
    raw.set(rgba.subarray(y * OUT * 4, (y + 1) * OUT * 4), y * (OUT * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync("/output", { recursive: true });
writeFileSync("/output/entry.png", encodePng(downsample()));
console.log("wrote /output/entry.png");
// Revision note: the grin, not the jar, is the punchline.
