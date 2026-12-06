// app.js — バーを動かす画面、カメラ、黒目の位置の測定、結果の表示。計算は eye.mjs。
import { EYE, LM, barPosition, gazeSample, analyze, verdictText, numberTexts, fitFixed } from "./eye.mjs";
import { createFaceLandmarker } from "./face_setup.mjs";

export const VERSION = "E1-1";
const PARAMS = new URLSearchParams(location.search);
const PREP_SEC = PARAMS.get("prep") !== null ? Math.min(10, Math.max(0, Number(PARAMS.get("prep")) || 0)) : EYE.prepare;   // ?prep= は試験用
const $ = (id) => document.getElementById(id);
const video = $("video"), overlay = $("overlay"), octx = overlay.getContext("2d"), wave = $("wave"), wctx = wave.getContext("2d");
const initialPeriod = Number(PARAMS.get("period"));
// phase: idle(測定の前)→ prepare(準備。バーは真ん中)→ run(バーが動く。測る)→ done(結果)
const state = { model: null, phase: "idle", prepEnd: 0, t0: 0, samples: [], live: null, lm: null, result: null, period: EYE.periods.includes(initialPeriod) ? initialPeriod : EYE.period, camera: "カメラを準備しています", modelText: "顔の部品を準備しています", note: "" };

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
const canStart = () => state.phase === "idle" || state.phase === "done";
function updateButtons() {
  const running = state.phase === "prepare" || state.phase === "run";
  $("start").disabled = running || !state.model || !video.videoWidth;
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
    if (t < EYE.duration) state.samples.push({ t, s: g ? g.s : NaN, ok: !!g && g.ok, hx: g?.hx, hy: g?.hy, width: g?.width });
  }
  drawOverlay(vw, vh);
  setText("live", g ? "いまの視線: " + (g.s >= 0 ? "+" : "") + g.s.toFixed(2) + "(目の幅に対する割合。+ が画面の右)  目の開き " + g.open.toFixed(2) + (g.ok ? "" : "(まばたき)") : "いまの視線: —(顔か目が見えません)");
}

// 映像の上に、黒目(水色)と、目の端(白)を描く。映像は左右反転して見せ、この絵も、同じように反転する
function drawOverlay(vw, vh) {
  const k = vw / Math.max(1, overlay.clientWidth);
  octx.clearRect(0, 0, vw, vh);
  if (!state.lm) return;
  for (const e of [LM.rightEye, LM.leftEye]) {
    for (const i of [e.a, e.b]) { octx.fillStyle = "#fff"; octx.beginPath(); octx.arc(state.lm[i].x * vw, state.lm[i].y * vh, 2.5 * k, 0, 2 * Math.PI); octx.fill(); }
    octx.fillStyle = "#00e5ff"; octx.beginPath(); octx.arc(state.lm[e.iris].x * vw, state.lm[e.iris].y * vh, 3.5 * k, 0, 2 * Math.PI); octx.fill();
  }
}

// ---- 波形(視線・バー・当てはめた正弦波) ----
function drawWave() {
  const W = wave.width, H = wave.height, padL = 44, padB = 22, plotW = W - padL - 8, plotH = H - padB - 8, mid = 8 + plotH / 2;
  wctx.clearRect(0, 0, W, H);
  const X = (t) => padL + (t / EYE.duration) * plotW;
  wctx.font = "12px sans-serif"; wctx.fillStyle = "#9aa8ba"; wctx.strokeStyle = "#2c3746"; wctx.lineWidth = 1;
  for (let t = 0; t <= EYE.duration; t += 2) { wctx.beginPath(); wctx.moveTo(X(t), 8); wctx.lineTo(X(t), 8 + plotH); wctx.stroke(); wctx.fillText(t + "秒", X(t) - (t === EYE.duration ? 22 : 8), H - 6); }
  wctx.beginPath(); wctx.moveTo(padL, mid); wctx.lineTo(W - 8, mid); wctx.stroke();
  const good = state.samples.filter((p) => p.ok && Number.isFinite(p.s));
  const offset = good.length ? good.reduce((a, p) => a + p.s, 0) / good.length : 0;
  const range = Math.max(0.2, ...good.map((p) => Math.abs(p.s - offset)), state.result?.amp ?? 0);   // 縦軸: 視線(目の幅に対する割合)。±range
  const Y = (v) => mid - (v / range) * (plotH / 2 - 4);
  wctx.fillStyle = "#9aa8ba"; wctx.fillText("+" + range.toFixed(2), 4, 16); wctx.fillText("0", 28, mid + 4); wctx.fillText("-" + range.toFixed(2), 4, 8 + plotH);
  // バー(形だけ。±1 を、縦軸の ±range にそろえる)
  wctx.strokeStyle = "rgba(255,255,255,0.55)"; wctx.lineWidth = 1.5; wctx.beginPath();
  for (let i = 0; i <= 200; i++) { const t = (i / 200) * EYE.duration, y = Y(barPosition(t, state.period) * range); i ? wctx.lineTo(X(t), y) : wctx.moveTo(X(t), y); }
  wctx.stroke();
  // 視線(まばたき・顔が外れたコマの所では、線を切る)
  wctx.strokeStyle = "#00e5ff"; wctx.lineWidth = 2; wctx.beginPath();
  let pen = false, prevT = -1;
  for (const p of state.samples) {
    if (!(p.ok && Number.isFinite(p.s)) || (prevT >= 0 && p.t - prevT > 0.25)) { pen = false; }
    if (!(p.ok && Number.isFinite(p.s))) continue;
    const x = X(p.t), y = Y(p.s - offset);
    if (pen) wctx.lineTo(x, y); else wctx.moveTo(x, y);
    pen = true; prevT = p.t;
  }
  wctx.stroke();
  // 当てはめた正弦波
  const r = state.result;
  if (r && r.period !== undefined && good.length) {
    const fit = fitFixed(good.map((p) => p.t), good.map((p) => p.s - offset), 1 / r.period);
    if (fit) {
      wctx.strokeStyle = "#ffd54f"; wctx.lineWidth = 2; wctx.setLineDash([6, 5]); wctx.beginPath();
      for (let i = 0; i <= 200; i++) { const t = (i / 200) * EYE.duration, y = Y(fit.amp * Math.sin(2 * Math.PI * fit.freq * t + fit.phase) + fit.offset); i ? wctx.lineTo(X(t), y) : wctx.moveTo(X(t), y); }
      wctx.stroke(); wctx.setLineDash([]);
    }
  }
}

// ---- つなぎ ----
$("period").innerHTML = EYE.periods.map((p) => '<option value="' + p + '">' + p + " 秒</option>").join("");
$("period").value = String(state.period);
$("period").addEventListener("change", () => { state.period = Number($("period").value); drawWave(); });
$("start").addEventListener("click", (e) => { e.currentTarget.blur(); startRun(); });
$("cancel").addEventListener("click", () => cancelRun("中止しました"));
document.addEventListener("visibilitychange", () => { if (document.hidden) cancelRun("画面が隠れたので、中止しました"); });
window.__eye = () => ({
  phase: state.phase, model: !!state.model, n: state.samples.length, t0: state.t0, period: state.period, live: state.live && { s: state.live.s, open: state.live.open }, hasFace: !!state.lm,
  result: state.result && JSON.parse(JSON.stringify(state.result)), barX: (() => { const b = $("bar"); return b.getBoundingClientRect().left + b.getBoundingClientRect().width / 2 - $("track").getBoundingClientRect().left; })(),
});
$("version").textContent = "版: " + VERSION;
showStatus(); showResult(); drawWave(); updateButtons();
requestAnimationFrame(loopBar);
schedule();
startCamera();
loadModel().then(updateButtons);
