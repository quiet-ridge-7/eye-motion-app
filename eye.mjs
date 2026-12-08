// eye.mjs — 黒目の左右の位置(視線)の測定と、周期・大きさの計算。画面は使わない(試験できる)。
//   視線 s: 黒目が、目の左右の端の、どこにあるか。目の幅を 1 として、目の真ん中を 0 にする。
//           画面の右(使う人の右)を見ると、プラス。(カメラの映像では、使う人の右は、画像の左。)
//   バー:  画面の右へ動く向きがプラス。 barPosition(t, 周期) = sin(2π t / 周期)(−1〜1。t = 0 で真ん中)

// ★ しきい値は、すべて仮の値。実際の結果を見て、調整する
export const EYE = {
  periods: [2, 3, 4],     // 選べるバーの周期(秒)。最初は 2秒
  period: 2,
  duration: 10,           // バーが動く時間(秒)
  prepare: 3,             // 準備の時間(秒。バーは真ん中で止まっている)
  blinkOpen: 0.12,        // 目の開き(まぶたの間 ÷ 目の幅)がこれ未満のコマは、まばたきとして、数えない
  minSamples: 20,         // 当てはめに要る、有効なコマの数
  minValid: 0.7,          // 有効なコマの割合の下限
  minT: 1, maxT: 6.7,     // 視線の周期を探す範囲(秒)
  periodTol: 10,          // バーの周期との差(%)の上限
  minR2: 0.5,             // 正弦波の当てはまり(R²)の下限
  minAmp: 5,              // 動きの大きさ(往復の幅。目の幅に対する %)の下限
  headMax: 0.5,           // 頭の動き(往復の幅。目の幅に対する割合)がこれより大きいと、警告
};

// MediaPipe の顔の点の番号。画像の左にある目(使う人の右目)と、右にある目(左目)
export const LM = {
  rightEye: { iris: 468, a: 33, b: 133, upper: 159, lower: 145 },   // a: 画像の左側の端、b: 画像の右側の端
  leftEye: { iris: 473, a: 362, b: 263, upper: 386, lower: 374 },
};

// 顔の位置に使う点: 顔の横幅の両端(本人の右の端 234、左の端 454)。この2点の真ん中の動きを、顔の動きにする
export const FACE_EDGE = [234, 454];

export const barPosition = (t, period) => Math.sin((2 * Math.PI * t) / period);

// 1つの目: 黒目が、2つの端の線(a → b)の、どこにあるか(0 = a、1 = b)を、端の線の向きで測る(顔が傾いても、変わらない)
function oneEye(lm, e, vw, vh) {
  const P = (i) => (lm[i] ? { x: lm[i].x * vw, y: lm[i].y * vh } : null);
  const iris = P(e.iris), a = P(e.a), b = P(e.b), up = P(e.upper), lo = P(e.lower);
  if (!iris || !a || !b || !up || !lo) return null;
  const dx = b.x - a.x, dy = b.y - a.y, w = Math.hypot(dx, dy);
  if (!(w > 4)) return null;
  const r = ((iris.x - a.x) * dx + (iris.y - a.y) * dy) / (w * w);
  return { s: 0.5 - r, open: Math.hypot(up.x - lo.x, up.y - lo.y) / w, width: w };
}

// 顔の点(0〜1 の座標、478個)から、いまのコマの視線。顔が無い・目の点が足りない時は null
//   s: 左右の目の平均  open: 目の開き(小さい方)  ok: まばたきでない  width: 目の幅(画素の平均)  hx, hy: 顔の横幅の両端の真ん中(画素)
export function gazeSample(lm, vw, vh, opt = EYE) {
  if (!lm || lm.length < 478) return null;
  const R = oneEye(lm, LM.rightEye, vw, vh), L = oneEye(lm, LM.leftEye, vw, vh);
  const [A, B] = FACE_EDGE.map((i) => lm[i]);
  if (!R || !L || !A || !B) return null;
  const open = Math.min(R.open, L.open);
  return { s: (R.s + L.s) / 2, sR: R.s, sL: L.s, open, ok: open >= opt.blinkOpen, width: (R.width + L.width) / 2, hx: ((A.x + B.x) / 2) * vw, hy: ((A.y + B.y) / 2) * vh };
}

// ---- 目の拡大表示 ----
// 目の両端(目尻と目頭)が、いつも表示の同じ2点に来るように、移動・回転・拡大する。向きは鏡(左右反転)
export const EYE_VIEW = { w: 480, h: 240, span: 0.7 };   // span: 目の両端の間が、表示の幅のどれだけか

//   戻り値: { scale, angle, mid }(映像を描く時の変換)と、表示の上の a, b, iris の位置。点が足りなければ null
export function eyeView(lm, e, vw, vh, view = EYE_VIEW) {
  const P = (i) => (lm?.[i] ? { x: lm[i].x * vw, y: lm[i].y * vh } : null);
  const a = P(e.a), b = P(e.b), iris = P(e.iris);
  if (!a || !b || !iris) return null;
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  if (!(len > 4)) return null;
  const scale = (view.w * view.span) / len, mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const map = (p) => { const x = p.x - mid.x, y = p.y - mid.y; return { x: view.w / 2 - (scale * (x * dx + y * dy)) / len, y: view.h / 2 + (scale * (y * dx - x * dy)) / len }; };
  return { scale, angle: Math.atan2(dy, dx), mid, a: map(a), b: map(b), iris: map(iris) };
}

// ---- 正弦波の当てはめ ----
// 周波数 f(Hz)を決めて、y ≈ a sin + b cos + c を、最小二乗で当てはめる。 戻り値: 係数と、残りの二乗の和
function fitAt(ts, ys, f) {
  const w = 2 * Math.PI * f;
  let Sss = 0, Ssc = 0, Ss = 0, Scc = 0, Sc = 0, n = 0, Sys = 0, Syc = 0, Sy = 0;
  for (let i = 0; i < ts.length; i++) {
    const s = Math.sin(w * ts[i]), c = Math.cos(w * ts[i]), y = ys[i];
    Sss += s * s; Ssc += s * c; Ss += s; Scc += c * c; Sc += c; n++; Sys += y * s; Syc += y * c; Sy += y;
  }
  const M = [[Sss, Ssc, Ss, Sys], [Ssc, Scc, Sc, Syc], [Ss, Sc, n, Sy]];
  for (let i = 0; i < 3; i++) {   // ガウスの消去法(部分ピボット)
    let p = i;
    for (let r = i + 1; r < 3; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    if (Math.abs(M[i][i]) < 1e-12) return null;
    for (let r = i + 1; r < 3; r++) { const k = M[r][i] / M[i][i]; for (let c = i; c < 4; c++) M[r][c] -= k * M[i][c]; }
  }
  const x = [0, 0, 0];
  for (let i = 2; i >= 0; i--) { let v = M[i][3]; for (let c = i + 1; c < 3; c++) v -= M[i][c] * x[c]; x[i] = v / M[i][i]; }
  let sse = 0;
  for (let i = 0; i < ts.length; i++) { const d = ys[i] - (x[0] * Math.sin(w * ts[i]) + x[1] * Math.cos(w * ts[i]) + x[2]); sse += d * d; }
  return { a: x[0], b: x[1], c: x[2], sse };
}

const describe = (fit, f, sst) => ({ freq: f, period: 1 / f, amp: Math.hypot(fit.a, fit.b), phase: Math.atan2(fit.b, fit.a), offset: fit.c, r2: sst > 0 ? 1 - fit.sse / sst : 0 });

const sumSquares = (ys) => { const m = ys.reduce((p, v) => p + v, 0) / ys.length; return ys.reduce((p, v) => p + (v - m) * (v - m), 0); };

// 周波数が決まっている時の当てはめ。y = amp × sin(2π f t + phase) + offset。 r2: 当てはまり(1 = ぴったり)
export function fitFixed(ts, ys, f) {
  const fit = ts.length >= 3 ? fitAt(ts, ys, f) : null;
  return fit && describe(fit, f, sumSquares(ys));
}

// 周期を、minT〜maxT 秒の中で探す(R² がいちばん高い所)。まず 0.005 Hz きざみ、次に、まわりを 0.0005 Hz きざみ
export function fitSine(ts, ys, { minT = EYE.minT, maxT = EYE.maxT } = {}) {
  if (ts.length < 3) return null;
  const sst = sumSquares(ys);
  let best = null;
  const scan = (lo, hi, step) => {
    for (let f = lo; f <= hi + 1e-9; f += step) {
      const fit = fitAt(ts, ys, f);
      if (fit && (!best || fit.sse < best.fit.sse)) best = { fit, f };
    }
  };
  scan(1 / maxT, 1 / minT, 0.005);
  if (!best) return null;
  const f0 = best.f;
  scan(Math.max(1 / maxT, f0 - 0.006), Math.min(1 / minT, f0 + 0.006), 0.0005);
  return describe(best.fit, best.f, sst);
}

const wrap = (x) => { let y = x % (2 * Math.PI); if (y > Math.PI) y -= 2 * Math.PI; if (y <= -Math.PI) y += 2 * Math.PI; return y; };

// ---- 測定した全体の計算 ----
// samples: [{ t(バーが動き始めてからの秒), s, ok, hx, hy, width }, ...]。 barPeriod: バーの周期(秒)
export function analyze(samples, barPeriod, opt = EYE) {
  const n = samples.length, good = samples.filter((x) => x.ok && Number.isFinite(x.s));
  const res = { n, nValid: good.length, validFrac: n ? good.length / n : 0, barPeriod, ok: false, reasons: [], fps: n && samples[n - 1].t > samples[0].t ? (n - 1) / (samples[n - 1].t - samples[0].t) : 0 };
  if (good.length < opt.minSamples) { res.reasons.push("few"); return res; }
  const ts = good.map((x) => x.t), ys = good.map((x) => x.s);
  const free = fitSine(ts, ys, opt), bar = fitFixed(ts, ys, 1 / barPeriod);
  if (!free || !bar) { res.reasons.push("few"); return res; }
  Object.assign(res, {
    period: free.period, amp: free.amp, ppPct: free.amp * 200, r2: free.r2,
    periodErrPct: (Math.abs(free.period - barPeriod) / barPeriod) * 100,
    r2Bar: bar.r2, ppPctBar: bar.amp * 200,
    lagSec: (-bar.phase / (2 * Math.PI)) * barPeriod,   // バーに、視線が、遅れる秒数(正 = 遅れ)。バーと同じ向きの時だけ意味がある
    direction: Math.abs(wrap(bar.phase)) <= Math.PI / 2 ? "same" : "reverse",
  });
  // 頭の動き: 顔の横幅の両端の真ん中の位置の、往復の幅(目の幅に対する割合)
  const hx = good.map((x) => x.hx).filter(Number.isFinite), hy = good.map((x) => x.hy).filter(Number.isFinite), wd = good.map((x) => x.width).filter(Number.isFinite);
  if (hx.length && hy.length && wd.length) {
    const rng = (v) => Math.max(...v) - Math.min(...v), w = wd.reduce((p, v) => p + v, 0) / wd.length;
    res.headMove = Math.max(rng(hx), rng(hy)) / w;
    res.headWarn = res.headMove > opt.headMax;
  }
  if (res.validFrac < opt.minValid) res.reasons.push("few");
  if (res.r2 < opt.minR2) res.reasons.push("r2");
  else if (res.periodErrPct > opt.periodTol) res.reasons.push("period");
  if (res.ppPct < opt.minAmp) res.reasons.push("small");
  res.ok = res.reasons.length === 0;
  return res;
}

const f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2);
export const REASON_TEXT = {
  few: "目が見えたコマが、少なすぎます(顔が外れたか、まばたきが多い)。顔を、カメラの正面に向けてください",
  r2: "視線の動きが、きれいな往復になっていません。バーを、目だけで、追ってください",
  period: "視線の周期が、バーの周期と、合っていません",
  small: "視線の動きが、小さすぎます。バーを、目で、しっかり追ってください",
};

// 結果の文(一行)
export function verdictText(r) {
  if (!r) return "測定していません";
  if (r.ok) return "視線の周期が、バーの周期と、合っています";
  return r.reasons.map((k) => REASON_TEXT[k]).join("。 ");
}

// 数字の欄の文字(計算できなかった項目は —)
export function numberTexts(r) {
  if (!r || r.period === undefined) return { period: "—", barPeriod: "—", diff: "—", size: "—", r2: "—", direction: "—", lag: "—", valid: r ? Math.round(r.validFrac * 100) + "%" : "—", head: "—" };
  return {
    period: f2(r.period) + " 秒", barPeriod: f2(r.barPeriod) + " 秒", diff: f1(r.periodErrPct) + " %",
    size: f1(r.ppPct) + " %", r2: f2(r.r2),
    direction: r.direction === "same" ? "バーと同じ向き" : "バーと逆向き",
    lag: r.direction === "same" ? f2(r.lagSec) + " 秒(参考)" : "—",
    valid: Math.round(r.validFrac * 100) + "%(" + r.nValid + " / " + r.n + " コマ。" + f1(r.fps) + " コマ/秒)",
    head: r.headMove === undefined ? "—" : f2(r.headMove) + " 目幅" + (r.headWarn ? "(大きい: 頭が動きました)" : ""),
  };
}

// ---- 波形のグラフ(顔の動き・右目・左目) ----
// 縦軸は、いちばん大きい値(0 からの最大)が、目盛りの 2/3 の高さになるように決める。右目と左目は同じ縦軸(大きい方に合わせる)
export const GRAPH_FILL = 2 / 3;
export const graphRange = (peak) => (peak > 0 ? Math.max(peak / GRAPH_FILL, 0.001) : 0.1);   // 値が無い時は ±0.1

// samples から、3つのグラフの点を作る。どれも、測定中の平均の位置を 0 とし、画面の右(使う人の右)をプラスとする。
//   head: 顔の左右の動き(顔の横幅の両端の真ん中の位置。目の幅で割る)  right: 右目の視線  left: 左目の視線(使う人から見た右・左)
//   points の v が null の所は、顔が見えない・まばたきで、線を切る。 span: 最大と最小の差  peak: 0 からの最大  range: 縦軸の端
export function graphSeries(samples) {
  const seen = (p) => Number.isFinite(p.hx) && p.width > 0;                              // 顔が見えたコマ(まばたきでも、顔の位置は分かる)
  const open = (p) => p.ok && Number.isFinite(p.sR) && Number.isFinite(p.sL);           // 目が開いているコマ
  const mean = (list, f) => (list.length ? list.reduce((a, p) => a + f(p), 0) / list.length : 0);
  const faces = samples.filter(seen), eyes = samples.filter(open);
  const hx = mean(faces, (p) => p.hx), w = mean(faces, (p) => p.width), mR = mean(eyes, (p) => p.sR), mL = mean(eyes, (p) => p.sL);
  const make = (use, value) => {
    const points = samples.map((p) => ({ t: p.t, v: use(p) ? value(p) : null }));
    const vs = points.filter((p) => p.v !== null).map((p) => p.v);
    const peak = vs.length ? Math.max(...vs.map(Math.abs)) : 0;
    return { points, n: vs.length, span: vs.length ? Math.max(...vs) - Math.min(...vs) : 0, peak, range: graphRange(peak) };
  };
  const head = make(seen, (p) => (hx - p.hx) / w);   // カメラの映像では、使う人の右は、画像の左(x が小さい)
  const right = make(open, (p) => p.sR - mR), left = make(open, (p) => p.sL - mL);
  right.range = left.range = graphRange(Math.max(right.peak, left.peak));   // 見ただけで大きさを比べられるように
  return { head, right, left };
}

// グラフの上の一行
export function graphText(s) {
  if (!s || !s.n) return "—";
  return "往復の幅(最大と最小の差) " + s.span.toFixed(3) + " / 0 からの最大 " + s.peak.toFixed(3) + " / 縦軸 ±" + s.range.toFixed(3);
}
