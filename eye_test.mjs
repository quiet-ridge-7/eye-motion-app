// eye_test.mjs — 視線の測定と、周期・大きさの計算の試験。  実行: node eye_test.mjs
import { EYE, LM, barPosition, gazeSample, fitSine, fitFixed, analyze, verdictText, numberTexts, graphSeries, graphText, GRAPH_FILL, graphRange, eyeView, EYE_VIEW } from "./eye.mjs";
import { makeEyes } from "./test_face.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) failures.push(name); };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const F = { w: 640, h: 480 };
let seed = 12345;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

// ---- 1コマの視線 ----
{
  const g0 = gazeSample(makeEyes({ frame: F, s: 0 }), F.w, F.h);
  check("E1 黒目が目の真ん中なら、視線 0。目の幅 40 画素。開きは 0.28", near(g0.s, 0, 1e-9) && near(g0.width, 40, 1e-9) && near(g0.open, 0.28, 1e-9) && g0.ok, JSON.stringify(g0));
  const gr = gazeSample(makeEyes({ frame: F, s: 0.15 }), F.w, F.h), gl = gazeSample(makeEyes({ frame: F, s: -0.15 }), F.w, F.h);
  check("E2 黒目が画像の左(使う人の右)へ寄ると、視線はプラス。右へ寄るとマイナス。値は、目の幅に対する割合", near(gr.s, 0.15, 1e-9) && near(gl.s, -0.15, 1e-9) && near(gr.sR, 0.15, 1e-9) && near(gr.sL, 0.15, 1e-9), JSON.stringify([gr.s, gl.s]));
  const moved = gazeSample(makeEyes({ frame: F, s: 0.1, shiftX: 80, shiftY: -30 }), F.w, F.h);
  check("E3 顔が平行に動いても、視線は変わらない(目の端が、いっしょに動く)。顔の位置(横の端の真ん中)は、動く", near(moved.s, 0.1, 1e-9) && near(moved.hx, g0.hx + 80, 1e-6) && near(moved.hy, g0.hy - 30, 1e-6), JSON.stringify(moved));
  const rolled = gazeSample(makeEyes({ frame: F, s: 0.1, roll: 20 }), F.w, F.h);
  check("E4 顔が 20 度傾いても、視線は変わらない(目の端の線の向きで測る)", near(rolled.s, 0.1, 1e-6), String(rolled.s));
  const big = gazeSample(makeEyes({ frame: F, s: 0.1, eyeW: 80 }), F.w, F.h);
  check("E5 顔が近づいて、目の幅が 2倍(80 画素)になっても、視線の値は同じ", near(big.s, 0.1, 1e-9) && near(big.width, 80, 1e-9));
  const blink = gazeSample(makeEyes({ frame: F, s: 0.1, open: 0.05 }), F.w, F.h), edge = gazeSample(makeEyes({ frame: F, s: 0, open: EYE.blinkOpen + 0.01 }), F.w, F.h);
  check("E6 目の開きが 0.12 未満(まばたき)の時は、ok でない。0.13 なら、ok", !blink.ok && edge.ok, JSON.stringify([blink.open, edge.open]));
  const lm = makeEyes({ frame: F }); lm[473] = undefined;
  check("E7 顔の点が無い・足りない時は null", gazeSample(null, F.w, F.h) === null && gazeSample([], F.w, F.h) === null && gazeSample(lm, F.w, F.h) === null && gazeSample(makeEyes({ frame: F }).slice(0, 400), F.w, F.h) === null);
  check("E8 バーの位置: 0 秒は真ん中(0)で右へ動き、周期の 1/4 で右端(1)、3/4 で左端(-1)、1周で戻る", near(barPosition(0, 2), 0, 1e-12) && near(barPosition(0.5, 2), 1, 1e-12) && near(barPosition(1.5, 2), -1, 1e-12) && near(barPosition(2, 2), 0, 1e-9) && near(barPosition(0.75, 3), 1, 1e-12));
}

// ---- 作り物の波形 ----
// 視線 = amp × sin(2π (t − lag) / period) + offset + ノイズ。 fps で、jitter(秒)ぶんの時刻のゆれ。 drop の割合で、コマ落ち
function wave({ period = 2, amp = 0.15, lag = 0, offset = 0.02, noise = 0.02, fps = 30, dur = 10, jitter = 0.008, drop = 0, sign = 1 }) {
  const out = [];
  for (let t = 0; t < dur; t += 1 / fps) {
    if (rnd() < drop) continue;
    const tt = t + (rnd() - 0.5) * 2 * jitter;
    out.push({ t: tt, s: sign * amp * Math.sin((2 * Math.PI * (tt - lag)) / period) + offset + noise * gauss(), ok: true, hx: 320, hy: 200, width: 40 });
  }
  return out;
}

// ---- 当てはめ ----
for (const T of [2, 3, 4]) {
  const w = wave({ period: T, amp: 0.15 }), f = fitSine(w.map((x) => x.t), w.map((x) => x.s));
  check(`E9 周期 ${T} 秒の波(ノイズあり)から、周期が 2% 以内、大きさ(振幅 0.15)が 10% 以内、R² が 0.8 以上で、戻る`, near(f.period, T, T * 0.02) && near(f.amp, 0.15, 0.015) && f.r2 > 0.8, JSON.stringify(f));
}
{
  const w = wave({ period: 2, fps: 12, drop: 0.2, jitter: 0.02, noise: 0.03 }), f = fitSine(w.map((x) => x.t), w.map((x) => x.s));
  check("E10 1秒に 12コマ、2割のコマ落ち、時刻のゆれ(±20 ms)があっても、周期は 3% 以内", near(f.period, 2, 0.06) && f.r2 > 0.7, JSON.stringify(f));
  const noise = wave({ amp: 0, noise: 0.03 }), n = fitSine(noise.map((x) => x.t), noise.map((x) => x.s));
  check("E11 ノイズだけの波では、R² が低い(0.15 未満)", n.r2 < 0.15, JSON.stringify(n));
  check("E12 コマが 3つ未満なら null", fitSine([0, 1], [0, 1]) === null && fitFixed([0], [0], 0.5) === null);
  const g = wave({ period: 2.5, amp: 0.2, noise: 0 }), ff = fitFixed(g.map((x) => x.t), g.map((x) => x.s), 1 / 2.5);
  check("E13 周期を決めた当てはめ: 周期が正しければ、R² はほぼ 1、振幅 0.2", ff.r2 > 0.999 && near(ff.amp, 0.2, 0.002), JSON.stringify(ff));
}

// ---- 全体の判定 ----
{
  const r = analyze(wave({ period: 2, amp: 0.15, lag: 0.15 }), 2);
  check("E14 視線がバーに合っている(周期 2秒、往復の幅 30% = 目の幅の 0.3倍、遅れ 0.15秒)と、合格。周期の差 2% 以内、大きさ 30 ± 3%、遅れ 0.15 ± 0.05 秒、バーと同じ向き", r.ok && r.periodErrPct < 2 && near(r.ppPct, 30, 3) && near(r.lagSec, 0.15, 0.05) && r.direction === "same" && r.validFrac === 1, JSON.stringify(r));
  const rev = analyze(wave({ period: 2, amp: 0.15, sign: -1 }), 2);
  check("E15 視線がバーと逆向き(符号が反対)だと、向きは「逆」。遅れは出さない", rev.direction === "reverse" && numberTexts(rev).lag === "—" && numberTexts(rev).direction === "バーと逆向き", JSON.stringify([rev.direction, rev.lagSec]));
  const wrong = analyze(wave({ period: 3, amp: 0.15 }), 2);
  check("E16 視線の周期(3秒)が、バーの周期(2秒)と違うと、不合格(周期)。差は約 50%", !wrong.ok && wrong.reasons.includes("period") && near(wrong.periodErrPct, 50, 5), JSON.stringify(wrong.reasons));
  const flat = analyze(wave({ amp: 0, noise: 0.03 }), 2);
  check("E17 動かない視線(ノイズだけ)は、不合格(当てはまりが悪い)", !flat.ok && flat.reasons.includes("r2"), JSON.stringify(flat.reasons));
  const small = analyze(wave({ amp: 0.01, noise: 0.002 }), 2);
  check("E18 動きが小さい(往復 2%)と、不合格(小さい)", !small.ok && small.reasons.includes("small") && near(small.ppPct, 2, 0.5), JSON.stringify([small.reasons, small.ppPct]));
  const w = wave({ period: 2, amp: 0.15 });
  const blinky = w.map((x, i) => (i % 10 < 4 ? { ...x, ok: false, s: 0.9 } : x));
  const b = analyze(blinky, 2);
  check("E19 まばたきのコマ(4割)は、数えない。大きく外れた値が混ざっていても、結果に影響しない。ただし、有効な割合が 70% 未満なので、不合格(少ない)", near(b.validFrac, 0.6, 0.03) && near(b.ppPct, 30, 3) && !b.ok && b.reasons.includes("few"), JSON.stringify(b));
  const b2 = analyze(w.map((x, i) => (i % 10 < 2 ? { ...x, ok: false, s: 0.9 } : x)), 2);
  check("E20 まばたきのコマが 2割なら、合格(有効 80%)", b2.ok && near(b2.validFrac, 0.8, 0.03), JSON.stringify(b2));
  check("E21 コマが 20未満なら、計算しない(少ない)", analyze(w.slice(0, 10), 2).reasons[0] === "few" && analyze([], 2).reasons[0] === "few");
  const head = analyze(w.map((x) => ({ ...x, hx: 320 + 30 * Math.sin(x.t) })), 2);
  check("E22 頭が動く(顔の位置が、30 画素 = 目の幅の 0.75倍 往復する)と、警告。合格かどうかには、影響しない", head.headWarn && near(head.headMove, 1.5, 0.15) && head.ok && !analyze(w, 2).headWarn && analyze(w, 2).headMove === 0, JSON.stringify([head.headMove, head.headWarn]));
  const texts = numberTexts(r);
  check("E23 数字の文字: 周期は小数 2桁の「秒」、大きさは小数 1桁の「%」", /^2\.0\d 秒$/.test(texts.period) && texts.barPeriod === "2.00 秒" && /^\d\.\d %$/.test(texts.diff) && /^\d\d\.\d %$/.test(texts.size) && /^0\.\d\d$/.test(texts.r2) && /^\d+%\(\d+ \/ \d+ コマ。\d+\.\d コマ\/秒\)$/.test(texts.valid), JSON.stringify(texts));
  check("E24 結果の文: 合格・不合格の理由が出る。結果が無い時は「測定していません」", verdictText(r) === "視線の周期が、バーの周期と、合っています" && /周期が、バーの周期と、合っていません/.test(verdictText(wrong)) && verdictText(null) === "測定していません" && numberTexts(null).period === "—");
}
// ---- 波形のグラフ(顔の動き・右目・左目) ----
{
  const mk = (o) => ({ t: 0, ok: true, sR: 0, sL: 0, hx: 320, width: 40, ...o });
  const s = [mk({ t: 0, sR: 0.10, sL: 0.02, hx: 320 }), mk({ t: 0.1, sR: 0.14, sL: 0.01, hx: 318 }), mk({ t: 0.2, sR: 0.12, sL: 0.015, hx: 322 })];
  const g = graphSeries(s);
  check("E25 右目と左目は、別々に、平均の位置を 0 にする", near(g.right.points[0].v, -0.02, 1e-9) && near(g.right.points[1].v, 0.02, 1e-9) && near(g.left.points[0].v, 0.005, 1e-9) && near(g.right.span, 0.04, 1e-9) && near(g.left.span, 0.01, 1e-9), JSON.stringify([g.right, g.left]));
  check("E26 顔の動き: 画像の左(使う人の右)へ動くとプラス。目の幅(40 画素)で割る", near(g.head.points[1].v, 0.05, 1e-9) && near(g.head.points[2].v, -0.05, 1e-9) && near(g.head.span, 0.1, 1e-9) && near(g.head.range, 0.075, 1e-9), JSON.stringify(g.head));
  const blink = graphSeries([...s, mk({ t: 0.3, ok: false, sR: 0.9, sL: 0.9, hx: 320 }), { t: 0.4, ok: false, sR: undefined, sL: undefined, hx: undefined, width: undefined }]);
  check("E27 まばたきのコマは、目のグラフでは切る(顔の位置は描く)。顔が見えないコマは、3つとも切る", blink.right.points[3].v === null && blink.head.points[3].v !== null && blink.head.points[4].v === null && blink.right.n === 3 && blink.head.n === 4, JSON.stringify(blink.head));
  const over = graphSeries([mk({ sR: 0.2 }), mk({ t: 0.1, sR: -0.2 })]);
  check("E28 縦軸は、最大が 2/3 の高さ。右目と左目は大きい方に合わせる(右目 0.2、左目 動きなし → どちらも ±0.3)。文に最大と縦軸が出る", GRAPH_FILL === 2 / 3 && near(over.right.range, 0.3, 1e-9) && near(over.right.peak / over.right.range, 2 / 3, 1e-9) && near(over.left.range, 0.3, 1e-9) && graphSeries([mk({ sL: 0.4 }), mk({ t: 0.1, sL: -0.4 })]).right.range === graphRange(0.4) && near(graphSeries([mk({ hx: 300 }), mk({ t: 0.1, hx: 340, sR: 0.2 })]).head.range, 0.75, 1e-9) && graphRange(0.00001) === 0.001 && /0 からの最大 0.200 [/] 縦軸 ±0.300$/.test(graphText(over.right)) && graphText(graphSeries([]).head) === "—", graphText(over.right));
}
// ---- 顔の位置は、顔の横幅の両端(234, 454)で決める ----
{
  const frame = { w: 640, h: 480 }, g = (o) => gazeSample(makeEyes({ frame, ...o }), 640, 480);
  const base = g({}), edge = g({ edgeX: 24 });
  check("E30 顔の位置は、234 と 454 の真ん中。端の点だけが 24 画素動くと、顔の位置も 24 画素動く(目の測定は変わらない)", near(base.hx, 320, 1e-6) && near(edge.hx - base.hx, 24, 1e-6) && near(edge.s, base.s, 1e-9) && near(edge.width, base.width, 1e-9), JSON.stringify([base.hx, edge.hx]));
  const lm = makeEyes({ frame });
  for (const i of [33, 133, 362, 263, 468, 473, 159, 145, 386, 374]) lm[i] = { ...lm[i], x: lm[i].x + 0.05 };
  check("E31 目の点だけが動いても、顔の位置は変わらない", near(gazeSample(lm, 640, 480).hx, base.hx, 1e-6));
}
// ---- 目の拡大表示 ----
{
  const frame = { w: 640, h: 480 }, v = (o, e = LM.rightEye) => eyeView(makeEyes({ frame, ...o }), e, 640, 480);
  const fixed = (q) => near(q.a.x, 408, 1e-6) && near(q.b.x, 72, 1e-6) && near(q.a.y, 120, 1e-6) && near(q.b.y, 120, 1e-6);
  const list = [v({}), v({ shiftX: 90, shiftY: -40 }), v({ roll: 20 }), v({ eyeW: 60 }), v({ roll: -15, shiftX: -50 }, LM.leftEye)];
  check("E32 顔の位置・傾き・大きさが変わっても、目の両端は、いつも表示の同じ2点(15% と 85%、高さの真ん中)", EYE_VIEW.w === 480 && list.every(fixed), JSON.stringify(list.map((q) => [q.a, q.b])));
  const c = v({ s: 0 }), r = v({ s: 0.2 }), tilted = v({ s: 0.2, roll: 20 });
  check("E33 黒目の中心: 真ん中なら表示の中央。使う人の右を見ると、鏡なので表示の右へ(目の幅の 0.2 = 67 画素)。傾いても同じ", near(c.iris.x, 240, 1e-6) && near(r.iris.x - 240, 0.2 * 336, 1e-6) && near(tilted.iris.x, r.iris.x, 1e-6) && near(tilted.iris.y, 120, 1e-6), JSON.stringify([c.iris, r.iris, tilted.iris]));
  check("E34 点が無い時は null", eyeView(null, LM.rightEye, 640, 480) === null);
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
