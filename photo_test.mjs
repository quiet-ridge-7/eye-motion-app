// photo_test.mjs — 目の写真の計算の試験。 実行: node photo_test.mjs
import { PHOTO, photoView, sharpness, createPicker } from "./photo.mjs";
import { LM } from "./eye.mjs";
import { makeEyes } from "./test_face.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) failures.push(name); };
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;
const frame = { w: 1920, h: 1080 };
const view = (o, e = LM.rightEye) => photoView(makeEyes({ frame, eyeW: 100, ...o }), e, frame.w, frame.h);

// 作り物の顔: 目の真ん中は、顔の真ん中から右目が -20、左目が +80(eyeW = 100 の時)
const v = view({});
check("P1 大きさは、目の幅の 1.8 × 1.2 倍(拡大しない)。中心は目の真ん中。傾きは 0", v.width === 180 && v.height === 120 && near(v.center.x, 960 - 20) && near(v.center.y, 1080 * 0.45) && near(v.angle, 0), JSON.stringify(v));
const r = view({ roll: 25, shiftX: 100 });
const c = Math.cos((25 * Math.PI) / 180), s = Math.sin((25 * Math.PI) / 180);
check("P2 顔を傾けて動かしても、中心は目の真ん中、傾きは 25 度", near(r.center.x, 1060 - 20 * c) && near(r.center.y, 486 - 20 * s) && near((r.angle * 180) / Math.PI, 25), JSON.stringify(r));
const moved = makeEyes({ frame, eyeW: 100 });
moved[LM.rightEye.upper] = { ...moved[LM.rightEye.upper], y: moved[LM.rightEye.upper].y - 10 / frame.h };
const m = photoView(moved, LM.rightEye, frame.w, frame.h);
check("P3 上まぶただけが上がると、中心は半分(5画素)上へ。横は変わらない", near(m.center.y, v.center.y - 5) && near(m.center.x, v.center.x), JSON.stringify(m));
check("P4 目の開きは、まぶたの間 ÷ 目の幅", near(view({ open: 0.33 }).open, 0.33), String(view({ open: 0.33 }).open));
check("P5 目が映像の端にかかると inside = false。中にあれば true", v.inside === true && view({ shiftX: -900 }).inside === false);
check("P6 点が無い時は null", photoView([], LM.rightEye, 640, 480) === null && photoView(null, LM.leftEye, 640, 480) === null);

const img = (f) => { const d = new Uint8ClampedArray(20 * 20 * 4); for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) d.fill(f(x, y), (y * 20 + x) * 4, (y * 20 + x) * 4 + 3); return d; };
const flat = sharpness(img(() => 128), 20, 20), sharp = sharpness(img((x) => (x < 10 ? 0 : 255)), 20, 20), soft = sharpness(img((x) => Math.max(0, Math.min(255, (x - 6) * 32))), 20, 20);
check("P7 くっきりさ: 一様は 0、はっきりした境目は、なだらかな境目より大きい", flat === 0 && sharp > soft && soft > 0, JSON.stringify({ flat, sharp, soft }));

const pick = (list) => { const p = createPicker(); let last = -1; list.forEach(([o, q], i) => { if (p.offer(o, q)) last = i; }); return last; };
check("P8 目がいちばん開いたコマを選ぶ(くっきりしていても、開きが小さいコマは選ばない)", pick([[0.2, 100], [0.35, 10], [0.25, 999]]) === 1);
check("P9 開きが最大の 95% 以上なら、くっきりした方を選ぶ", pick([[0.30, 10], [0.29, 50], [0.295, 30]]) === 1);
check("P10 後で、もっと開いたコマが来たら、入れ替える。前のコマは戻らない", pick([[0.28, 90], [0.40, 5], [0.28, 999]]) === 1);
check("P11 同じ開きなら、くっきりした方", pick([[0.3, 10], [0.3, 40], [0.3, 20]]) === 1 && PHOTO.seconds === 3);

console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
