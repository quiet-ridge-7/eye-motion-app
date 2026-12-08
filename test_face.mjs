// test_face.mjs — 試験用の、作り物の顔の点(目と、顔の横の端だけ。本物の顔は使わない)
// s: 視線(目の幅を 1 として、黒目の位置。0 = 真ん中、プラス = 使う人の右 = 画像の左)  open: 目の開き(まぶたの間 ÷ 目の幅)
// edgeX: 顔の横の端(234, 454)だけのずれ(画素)
// shiftX, shiftY: 顔の位置のずれ(画素)  roll: 顔の傾き(度)  eyeW: 目の幅(画素)
export function makeEyes({ frame, s = 0, open = 0.28, shiftX = 0, shiftY = 0, roll = 0, eyeW = 40, edgeX = 0 }) {
  const cx = frame.w / 2 + shiftX, cy = frame.h * 0.45 + shiftY, a = (roll * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
  const at = (dx, dy) => ({ x: (cx + co * dx - si * dy) / frame.w, y: (cy + si * dx + co * dy) / frame.h, z: 0 });
  const lm = Array.from({ length: 478 }, () => at(0, 60));
  const eye = (e, left) => {   // left: 画像の左端の x(顔の真ん中からの距離)
    lm[e.a] = at(left, 0); lm[e.b] = at(left + eyeW, 0);
    lm[e.iris] = at(left + (0.5 - s) * eyeW, 0);
    lm[e.upper] = at(left + eyeW / 2, -(open * eyeW) / 2); lm[e.lower] = at(left + eyeW / 2, (open * eyeW) / 2);
  };
  eye({ iris: 468, a: 33, b: 133, upper: 159, lower: 145 }, -70);
  eye({ iris: 473, a: 362, b: 263, upper: 386, lower: 374 }, 30);
  lm[234] = at(-105 + edgeX, 10); lm[454] = at(105 + edgeX, 10);
  return lm;
}
