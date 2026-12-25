// photo.mjs — 目の写真: 切り出す範囲、くっきりさの数値、いちばん良いコマの選び方。画面は使わない(試験できる)。

export const PHOTO = {
  seconds: 3,       // コマを集める時間(秒)
  width: 1.8,       // 切り出す幅(目の両端の間の何倍か)
  height: 1.2,      // 切り出す高さ(同上)
  nearOpen: 0.95,   // いちばん大きい目の開きの、この割合以上のコマの中から、くっきりしたものを選ぶ
};

// 目を中心にした切り出し。横は目の両端の真ん中、縦は上下のまぶたの真ん中。拡大しない(カメラの画素のまま)。
//   戻り値: { center, angle(目の傾き), width, height(画素), open(目の開き ÷ 目の幅), inside(映像の中に収まるか) }。点が足りなければ null
export function photoView(lm, e, vw, vh, opt = PHOTO) {
  const P = (i) => (lm?.[i] ? { x: lm[i].x * vw, y: lm[i].y * vh } : null);
  const a = P(e.a), b = P(e.b), up = P(e.upper), lo = P(e.lower);
  if (!a || !b || !up || !lo) return null;
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  if (!(len > 4)) return null;
  const ux = dx / len, uy = dy / len, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const off = -uy * ((up.x + lo.x) / 2 - mx) + ux * ((up.y + lo.y) / 2 - my);   // まぶたの真ん中が、両端の線から下へずれている量
  const center = { x: mx - uy * off, y: my + ux * off };
  const width = Math.round(len * opt.width), height = Math.round(len * opt.height);
  const inside = [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([sx, sy]) => {
    const x = center.x + (sx * ux * width - sy * uy * height) / 2, y = center.y + (sx * uy * width + sy * ux * height) / 2;
    return x >= 0 && x <= vw && y >= 0 && y <= vh;
  });
  return { center, angle: Math.atan2(dy, dx), width, height, open: Math.hypot(up.x - lo.x, up.y - lo.y) / len, inside };
}

// くっきりさ: 明るさの、隣との差の変化(ラプラシアン)の分散。ぶれ・ピンぼけがあると小さくなる
export function sharpness(rgba, w, h) {
  if (w < 3 || h < 3) return 0;
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2];
  let sum = 0, sq = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
    sum += v; sq += v * v;
  }
  const n = (w - 2) * (h - 2);
  return sq / n - (sum / n) ** 2;
}

// いちばん良いコマを選ぶ。offer が true を返したコマの画像を、呼ぶ側が取っておく。
// 目の開きが最大の 95% 以上のコマの中で、いちばんくっきりしたものが残る
export function createPicker(nearOpen = PHOTO.nearOpen) {
  let maxOpen = 0, best = null;
  return {
    offer(open, sharp) {
      maxOpen = Math.max(maxOpen, open);
      const take = !best || best.open < maxOpen * nearOpen || (open >= maxOpen * nearOpen && sharp > best.sharp);
      if (take) best = { open, sharp };
      return take;
    },
    get best() { return best; },
  };
}
