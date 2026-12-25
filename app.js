// app.js — バーを動かす画面、カメラ、黒目の位置の測定、結果の表示。計算は eye.mjs。
import { EYE, LM, barPosition, gazeSample, analyze, verdictText, numberTexts, fitFixed, graphSeries, graphText, GRAPH_FILL, eyeView, EYE_VIEW } from "./eye.mjs";
import { createFaceLandmarker } from "./face_setup.mjs";
import { PHOTO, photoView, sharpness, createPicker } from "./photo.mjs";

export const VERSION = "E1-10";
const PARAMS = new URLSearchParams(location.search);
const PREP_SEC = PARAMS.get("prep") !== null ? Math.min(10, Math.max(0, Number(PARAMS.get("prep")) || 0)) : EYE.prepare;   // ?prep= は試験用
const $ = (id) => document.getElementById(id);
const video = $("video"), overlay = $("overlay"), octx = overlay.getContext("2d");
// 波形の3つのグラフ(顔の動き・右目・左目)
const GRAPHS = [{ key: "head", id: "waveHead", note: "headNote", color: "#b2ff59", fit: false }, { key: "right", id: "waveR", note: "rNote", color: "#00e5ff", fit: true }, { key: "left", id: "waveL", note: "lNote", color: "#ff8ad8", fit: true }];
const initialPeriod = Number(PARAMS.get("period"));
// phase: idle(測定の前)→ prepare(準備。バーは真ん中)→ run(バーが動く。測る)→ done(結果)
const state = { model: null, phase: "idle", prepEnd: 0, t0: 0, samples: [], live: null, lm: null, result: null, period: EYE.periods.includes(initialPeriod) ? initialPeriod : EYE.period, photo: null, photoTime: "", camera: "カメラを準備しています", modelText: "顔の部品を準備しています", note: "" };

const setText = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
const showStatus = () => setText("status", state.camera + " / " + state.modelText);

// ---- カメラ ----
async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) return cameraError({ name: "NotSupportedError" });
  const slow = setTimeout(() => { state.camera = "カメラの許可の確認が出ていたら、「許可」を選んでください"; showStatus(); }, 6000);
  try {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false }); }
    catch (e) { if (e.name !== "OverconstrainedError") throw e; stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); }
    video.srcObject = stream;
    stream.getVideoTracks()[0]?.addEventListener("ended", () => { cancelRun("カメラが止まったので、中止しました"); state.camera = "カメラが止まりました。ページを読み込み直してください"; $("start").disabled = true; showStatus(); });
    video.play().catch(() => {});
  } catch (e) { cameraError(e); } finally { clearTimeout(slow); }
}
function cameraError(e) {
  state.camera = { NotAllowedError: "カメラが許可されていません。アドレス欄のカメラの印から、許可してください", NotFoundError: "カメラが見つかりません", NotReadableError: "カメラが使えません。ほかのアプリがカメラを使っていないか確かめてください", NotSupportedError: "このブラウザーでは、カメラが使えません" }[e.name] || "カメラが使えません(" + e.name + ")";
  showStatus(); setText("guide", state.camera);
}
async function loadModel() {
  try { state.model = window.__FACE_FAKE__ || (await createFaceLandmarker()); state.modelText = "顔の部品の準備ができました"; }
  catch (e) { console.error(e); state.modelText = "顔の部品の準備に失敗しました"; }
  showStatus();
}

// ---- 測定の流れ ----
const canStart = () => (state.phase === "idle" || state.phase === "done") && !state.photo;
function updateButtons() {
  const running = state.phase === "prepare" || state.phase === "run";
  $("start").disabled = running || !!state.photo || !state.model || !video.videoWidth;
  $("shoot").disabled = running || !!state.photo || !state.model || !video.videoWidth;
  $("start").textContent = state.phase === "done" ? "もう一度、測定する" : "測定開始(" + EYE.duration + "秒)";
  $("cancel").hidden = !running;
  $("period").disabled = running;
}
function startRun() {
  if (!canStart() || !state.model || !video.videoWidth) return;
  state.phase = "prepare"; state.prepEnd = performance.now() + PREP_SEC * 1000; state.samples = []; state.result = null; state.note = "";
  showResult(); drawWave(); updateButtons();
}
function cancelRun(why) {
  if (state.phase !== "prepare" && state.phase !== "run") return;
  state.phase = "idle"; state.samples = []; state.note = why;
  setText("waveNote", why); updateButtons();
}
function finishRun() {
  state.phase = "done";
  state.result = analyze(state.samples, state.period);
  setText("waveNote", "測定が終わりました。コマ数 " + state.samples.length);
  showResult(); drawWave(); updateButtons();
}
function showResult() {
  const r = state.result, t = numberTexts(r);
  setText("nPeriod", t.period); setText("nBar", r ? t.barPeriod : "—"); setText("nDiff", t.diff); setText("nSize", t.size); setText("nR2", t.r2);
  setText("nDir", t.direction); setText("nLag", t.lag); setText("nValid", t.valid); setText("nHead", t.head);
  setText("verdict", verdictText(r));
  $("verdict").className = "verdict" + (r ? (r.ok ? " ok" : " ng") : "");
}

// ---- バーの動き(毎コマ) ----
function loopBar() {
  requestAnimationFrame(loopBar);
  const now = performance.now();
  if (state.phase === "prepare" && now >= state.prepEnd) { state.phase = "run"; state.t0 = now; state.samples = []; updateButtons(); }
  let x = 0;
  if (state.phase === "run") {
    const t = (now - state.t0) / 1000;
    if (t >= EYE.duration) finishRun(); else x = barPosition(t, state.period);
  }
  const track = $("track"), bar = $("bar"), travel = (track.clientWidth - bar.offsetWidth) / 2 - 6;
  bar.style.transform = "translateX(" + (x * travel).toFixed(1) + "px)";
  const left = Math.max(1, Math.ceil((state.prepEnd - now) / 1000));
  if (state.phase === "prepare") setText("guide", "準備中 あと " + left + " 秒\n頭を動かさず、真ん中のバーを見てください");
  else if (state.photo) setText("guide", state.photo.collecting ? "写真を撮っています\nカメラを見て、目を大きく開けてください" : "カメラを高解像度にしています\nカメラを見てください");
  else if (state.phase === "run") setText("guide", "測定中 残り " + Math.max(1, Math.ceil(EYE.duration - (now - state.t0) / 1000)) + " 秒\nバーを、目だけで、追ってください");
  else if (state.phase === "done") setText("guide", state.result?.ok ? "測定が終わりました。視線がバーに合っています" : "測定が終わりました。結果を見てください");
  else if (video.srcObject) setText("guide", !state.model ? "顔の部品を準備しています" : !state.lm ? "顔が見つかりません。カメラの正面を向いてください" : "顔が見えています。「測定開始」を押してください");
  if (state.phase === "run" && state.samples.length && Math.floor(now / 100) !== state.waveTick) { state.waveTick = Math.floor(now / 100); drawWave(); }
}

// ---- 映像の1コマごと: 黒目の位置を測る ----
function schedule() { if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(onFrame); else requestAnimationFrame(onFrame); }
function onFrame(now) {
  schedule();
  if (video.readyState < 2 || !video.videoWidth) return;
  const vw = video.videoWidth, vh = video.videoHeight;
  if (overlay.width !== vw || overlay.height !== vh) { overlay.width = vw; overlay.height = vh; state.camera = "カメラが映っています(" + vw + " × " + vh + ")"; showStatus(); updateButtons(); }
  if (!state.model) return;
  let lm = null;
  try { lm = state.model.detectForVideo(video, performance.now())?.faceLandmarks?.[0] || null; } catch (e) { console.error(e); }
  const g = lm ? gazeSample(lm, vw, vh) : null;
  state.lm = lm; state.live = g;
  if (state.phase === "run") {
    const t = (performance.now() - state.t0) / 1000;
    if (t < EYE.duration) state.samples.push({ t, s: g ? g.s : NaN, ok: !!g && g.ok, sR: g?.sR, sL: g?.sL, hx: g?.hx, hy: g?.hy, width: g?.width });
  }
  if (state.photo?.collecting && lm) { collectPhoto("L", LM.leftEye, lm, vw, vh); collectPhoto("R", LM.rightEye, lm, vw, vh); }
  drawOverlay(vw, vh);
  drawEye("eyeViewL", LM.leftEye, vw, vh); drawEye("eyeViewR", LM.rightEye, vw, vh);
  setText("live", g ? "いまの視線: " + (g.s >= 0 ? "+" : "") + g.s.toFixed(2) + "(目の幅に対する割合。+ が画面の右)  目の開き " + g.open.toFixed(2) + (g.ok ? "" : "(まばたき)") : "いまの視線: —(顔か目が見えません)");
}

// 片目の拡大表示。目の上に線が重ならないように、目印は上と下の端の短い線だけにする
function drawEye(id, e, vw, vh) {
  const c = $(id), ctx = c.getContext("2d"), W = EYE_VIEW.w, H = EYE_VIEW.h, v = state.lm ? eyeView(state.lm, e, vw, vh) : null;
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
  if (!v) { ctx.fillStyle = "#9aa8ba"; ctx.font = "20px sans-serif"; ctx.textAlign = "center"; ctx.fillText("目が見えません", W / 2, H / 2); return; }
  ctx.save();
  ctx.translate(W / 2, H / 2); ctx.scale(-v.scale, v.scale); ctx.rotate(-v.angle); ctx.translate(-v.mid.x, -v.mid.y);
  ctx.drawImage(video, 0, 0, vw, vh);
  ctx.restore();
  if (!$("marks").checked) return;   // 目印は、チェックがある時だけ
  const tick = (x, color, width, y0, y1) => { ctx.fillStyle = color; ctx.fillRect(x - width / 2, y0, width, y1 - y0); };
  for (const p of [v.a, v.b]) { tick(p.x, "#fff", 3, H / 2 - 52, H / 2 - 34); tick(p.x, "#fff", 3, H / 2 + 34, H / 2 + 52); }   // 目の両端(固定)
  tick(W / 2, "#fff", 2, 0, 28); tick(W / 2, "#fff", 2, H - 28, H);                  // 目の中央
  tick(v.iris.x, "#00e5ff", 3, 0, 40); tick(v.iris.x, "#00e5ff", 3, H - 40, H);      // 黒目の中心
}

// ---- 目の写真: 数秒の間のコマから、目がいちばん開いて、くっきりしたものを、目を中心に切り出す ----
// 画像はページの中(メモリー)に置くだけ。「保存」を押した時だけ、ファイルにする
const scratch = document.createElement("canvas");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function collectPhoto(side, e, lm, vw, vh) {
  const v = photoView(lm, e, vw, vh);
  if (!v || !v.inside || v.open < EYE.blinkOpen) return;
  scratch.width = v.width; scratch.height = v.height;
  const ctx = scratch.getContext("2d", { willReadFrequently: true });
  ctx.translate(v.width / 2, v.height / 2); ctx.scale(-1, 1); ctx.rotate(-v.angle); ctx.translate(-v.center.x, -v.center.y);   // 画面と同じ鏡の向き
  ctx.drawImage(video, 0, 0, vw, vh);
  if (!state.photo.pickers[side].offer(v.open, sharpness(ctx.getImageData(0, 0, v.width, v.height).data, v.width, v.height))) return;
  const out = $("shot" + side);
  out.width = v.width; out.height = v.height;
  out.getContext("2d").drawImage(scratch, 0, 0);
}
// 撮る間だけ、カメラを最大の解像度にする。戻り値は、元に戻す関数
async function raiseResolution() {
  const track = video.srcObject?.getVideoTracks?.()[0], caps = track?.getCapabilities?.(), w = caps?.width?.max, h = caps?.height?.max;
  if (!(w > video.videoWidth)) return async () => {};
  const apply = (c) => Promise.race([track.applyConstraints(c).catch((e) => console.warn(e)), sleep(3000)]);
  await apply({ width: { ideal: w }, height: { ideal: h } });
  await sleep(800);   // 新しい大きさの映像が届いて、明るさが落ち着くのを待つ
  return () => apply({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } });
}
async function takePhoto() {
  if (!canStart() || !state.model || !video.videoWidth) return;
  state.photo = { collecting: false, pickers: { L: createPicker(), R: createPicker() } };
  $("photoResult").hidden = true; setText("photoNote", ""); updateButtons();
  let restore = async () => {};
  try {
    restore = await raiseResolution();
    state.photo.collecting = true;
    await sleep(PHOTO.seconds * 1000);
    showPhoto();
  } finally {
    state.photo.collecting = false;
    await restore();
    state.photo = null; updateButtons();
  }
}
function showPhoto() {
  const d = new Date(), two = (n) => String(n).padStart(2, "0");
  state.photoTime = d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + "_" + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds());
  let found = 0;
  for (const side of ["L", "R"]) {
    const best = state.photo.pickers[side].best, c = $("shot" + side);
    if (best) found++; else { c.width = 180; c.height = 120; }
    $("save" + side).hidden = !best;
    setText("info" + side, best ? c.width + " × " + c.height + " 画素 / 目の開き " + best.open.toFixed(2) : "撮れませんでした");
  }
  $("photoResult").hidden = !found;
  setText("photoNote", found ? "目がいちばん開いて、くっきりしたコマです。保存するまで、どこにも残りません。顔をカメラに近づけると、画素が増えます。" : "目の写真が撮れませんでした。顔を正面に向けて、目を大きく開けて、もう一度押してください。");
  $(found ? "photoResult" : "photoNote").scrollIntoView({ block: "end" });   // 写真はページのいちばん下なので、そこまで動かす
}
function savePhoto(side) {
  $("shot" + side).toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement("a"), url = URL.createObjectURL(blob);
    a.href = url; a.download = "eye_" + (side === "L" ? "left" : "right") + "_" + state.photoTime + ".png";
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }, "image/png");
}

// 映像の上に、黒目(水色)と、目の端(白)を描く。映像は左右反転して見せ、この絵も、同じように反転する
function drawOverlay(vw, vh) {
  const k = vw / Math.max(1, overlay.clientWidth);
  octx.clearRect(0, 0, vw, vh);
  if (!state.lm || !$("marks").checked) return;
  for (const e of [LM.rightEye, LM.leftEye]) {
    for (const i of [e.a, e.b]) { octx.fillStyle = "#fff"; octx.beginPath(); octx.arc(state.lm[i].x * vw, state.lm[i].y * vh, 2.5 * k, 0, 2 * Math.PI); octx.fill(); }
    octx.fillStyle = "#00e5ff"; octx.beginPath(); octx.arc(state.lm[e.iris].x * vw, state.lm[e.iris].y * vh, 3.5 * k, 0, 2 * Math.PI); octx.fill();
  }
}

// ---- 波形(顔の動き・右目・左目)。縦軸は、最大が 2/3 の高さになるように調整(右目と左目は同じ縦軸)。白はバー(形だけ)、目のグラフの黄色の点線は、当てはめた正弦波 ----
function drawWave() {
  const series = graphSeries(state.samples);
  for (const g of GRAPHS) {
    drawGraph($(g.id), series[g.key], g);
    setText(g.note, graphText(series[g.key]));
  }
}
function drawGraph(canvas, data, g) {
  const ctx = canvas.getContext("2d"), W = canvas.width, H = canvas.height, padL = 48, padB = 20, plotW = W - padL - 8, plotH = H - padB - 8, mid = 8 + plotH / 2, R = data.range, M = R * GRAPH_FILL;
  ctx.clearRect(0, 0, W, H);
  const X = (t) => padL + (t / EYE.duration) * plotW;
  const Y = (v) => mid - (Math.max(-R, Math.min(R, v)) / R) * (plotH / 2);   // 念のため、端を超える値は端に描く
  ctx.font = "12px sans-serif"; ctx.fillStyle = "#9aa8ba"; ctx.strokeStyle = "#2c3746"; ctx.lineWidth = 1;
  for (let t = 0; t <= EYE.duration; t += 2) { ctx.beginPath(); ctx.moveTo(X(t), 8); ctx.lineTo(X(t), 8 + plotH); ctx.stroke(); ctx.fillText(t + "秒", X(t) - (t === EYE.duration ? 22 : 8), H - 5); }
  for (const v of [R, M, 0, -M, -R]) { ctx.beginPath(); ctx.moveTo(padL, Y(v)); ctx.lineTo(W - 8, Y(v)); ctx.stroke(); ctx.fillText((v > 0 ? "+" : "") + (v === 0 ? "0" : v.toFixed(3)), 4, Y(v) + (v === R ? 8 : v === -R ? 0 : 4)); }
  // バー(形だけ。±1 を、2/3 の高さにそろえる)
  ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.lineWidth = 1.5; ctx.beginPath();
  for (let i = 0; i <= 200; i++) { const t = (i / 200) * EYE.duration, y = Y(barPosition(t, state.period) * M); i ? ctx.lineTo(X(t), y) : ctx.moveTo(X(t), y); }
  ctx.stroke();
  // 測った値(顔が見えない・まばたきの所では、線を切る)
  ctx.strokeStyle = g.color; ctx.lineWidth = 2; ctx.beginPath();
  let pen = false, prevT = -1;
  for (const p of data.points) {
    if (p.v === null) { pen = false; continue; }
    if (prevT >= 0 && p.t - prevT > 0.25) pen = false;
    if (pen) ctx.lineTo(X(p.t), Y(p.v)); else ctx.moveTo(X(p.t), Y(p.v));
    pen = true; prevT = p.t;
  }
  ctx.stroke();
  // 当てはめた正弦波(目のグラフだけ。測定の後)
  const r = state.result, good = data.points.filter((p) => p.v !== null);
  if (!g.fit || !r || r.period === undefined || !good.length) return;
  const fit = fitFixed(good.map((p) => p.t), good.map((p) => p.v), 1 / r.period);
  if (!fit) return;
  ctx.strokeStyle = "#ffd54f"; ctx.lineWidth = 2; ctx.setLineDash([6, 5]); ctx.beginPath();
  for (let i = 0; i <= 200; i++) { const t = (i / 200) * EYE.duration, y = Y(fit.amp * Math.sin(2 * Math.PI * fit.freq * t + fit.phase) + fit.offset); i ? ctx.lineTo(X(t), y) : ctx.moveTo(X(t), y); }
  ctx.stroke(); ctx.setLineDash([]);
}

// ---- つなぎ ----
$("marks").checked = false;   // はじめはオフ(ブラウザーが前の状態を戻しても、オフから始める)
$("period").innerHTML = EYE.periods.map((p) => '<option value="' + p + '">' + p + " 秒</option>").join("");
$("period").value = String(state.period);
$("period").addEventListener("change", () => { state.period = Number($("period").value); drawWave(); });
$("start").addEventListener("click", (e) => { e.currentTarget.blur(); startRun(); });
$("cancel").addEventListener("click", () => cancelRun("中止しました"));
$("shoot").addEventListener("click", (e) => { e.currentTarget.blur(); takePhoto(); });
$("saveL").addEventListener("click", () => savePhoto("L"));
$("saveR").addEventListener("click", () => savePhoto("R"));
document.addEventListener("visibilitychange", () => { if (document.hidden) cancelRun("画面が隠れたので、中止しました"); });
window.__eye = () => ({
  phase: state.phase, model: !!state.model, n: state.samples.length, t0: state.t0, period: state.period, live: state.live && { s: state.live.s, open: state.live.open }, hasFace: !!state.lm,
  graphs: Object.fromEntries(Object.entries(graphSeries(state.samples)).map(([k, v]) => [k, { n: v.n, span: v.span, peak: v.peak, range: v.range }])),
  result: state.result && JSON.parse(JSON.stringify(state.result)), barX: (() => { const b = $("bar"); return b.getBoundingClientRect().left + b.getBoundingClientRect().width / 2 - $("track").getBoundingClientRect().left; })(),
});
$("version").textContent = "版: " + VERSION;
showStatus(); showResult(); drawWave(); updateButtons();
requestAnimationFrame(loopBar);
schedule();
startCamera();
loadModel().then(updateButtons);
