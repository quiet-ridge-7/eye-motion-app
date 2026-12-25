// app_smoke_test.mjs — 画面の試験(ヘッドレス Edge + 偽のカメラ)。本物の映像・本物の目は、使わない。
//   A. 本物の顔の部品が読み込めて、動くか(偽の映像には顔が無い)
//   B. 作り物の黒目(?fake=1。バーに合わせて動く)で、バーの動き、周期、大きさ、波形の表示を確かめる
//   実行: node app_smoke_test.mjs     ポート: 8792(静的サーバ)、9348(Edge の遠隔操作)
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HTTP_PORT = 8792, CDP_PORT = 9348;
const BASE = "http://127.0.0.1:" + HTTP_PORT + "/";
const EDGE = process.env.EDGE_PATH || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".wasm": "application/wasm", ".task": "application/octet-stream" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) failures.push(name); };

const server = http.createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = path.join(ROOT, name === "/" ? "index.html" : name);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(HTTP_PORT, "127.0.0.1", r));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "eye_smoke_"));
const Y4M = path.join(profile, "fake_camera.y4m");
{
  const W = 640, H = 480, frames = 10, parts = [Buffer.from("YUV4MPEG2 W" + W + " H" + H + " F30:1 Ip A1:1 C420jpeg\n")], uv = Buffer.alloc((W / 2) * (H / 2), 128), y = Buffer.alloc(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) y[j * W + i] = 60 + ((i >> 4) + (j >> 4)) % 2 * 90;   // 市松模様(顔は、無い)
  for (let f = 0; f < frames; f++) parts.push(Buffer.from("FRAME\n"), y, uv, uv);
  fs.writeFileSync(Y4M, Buffer.concat(parts));
}
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--use-file-for-fake-video-capture=" + Y4M,
  "--remote-debugging-port=" + CDP_PORT, "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
async function cleanup() {
  try { execSync("taskkill /PID " + edge.pid + " /T /F", { stdio: "ignore" }); } catch {}
  server.closeAllConnections?.(); server.close();
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}

try {
  let targets = null;
  for (let i = 0; i < 60 && !targets; i++) { try { targets = await (await fetch("http://127.0.0.1:" + CDP_PORT + "/json")).json(); } catch { await sleep(250); } }
  if (!targets) throw new Error("Edge に、つながりません");
  const page = targets.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); const pageErrors = []; const hosts = new Set();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); return; }
    if (d.method === "Network.requestWillBeSent") { try { const u = new URL(d.params.request.url); if (u.protocol === "http:" || u.protocol === "https:") hosts.add(u.host); } catch {} }
    if (d.method === "Runtime.exceptionThrown") pageErrors.push((d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).split("\n")[0]);
    // MediaPipe の情報・警告の記録(INFO: や I・W で始まる行)は、エラーではない
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error" && !(d.params.args[0] && /^(INFO:|[IW]\d{4} \d\d:\d\d:)/.test(String(d.params.args[0].value ?? "")))) pageErrors.push("console.error: " + d.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200));
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error") pageErrors.push("log: " + d.params.entry.text.slice(0, 200));
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error("評価エラー: " + expression + " → " + JSON.stringify(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text)); return r.result.result.value; };
  const waitFor = async (expression, what, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await ev(expression)) return true; } catch {} await sleep(100); } throw new Error("時間切れ: " + what); };
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable"); await send("Log.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  // 作り物の黒目(?fake=1): バーが動いている間(phase = run)、視線 = 大きさ × sin(2π (t − 遅れ) / 周期) + ノイズ
  //   famp: 視線の振幅(目の幅に対する割合)  flag: 遅れ(秒)  fper: 視線の周期(秒。バーの周期と違う値にもできる)  blink=1: まばたき  head=1: 頭が動く  noface=1: 顔が見えない  sign=-1: 逆向き
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    if (location.search.includes("fake=1")) {
      const q = new URLSearchParams(location.search), num = (k, d) => (q.get(k) === null ? d : Number(q.get(k)));
      import("./test_face.mjs").then((m) => { window.__makeEyes = m.makeEyes; });
      let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
      if (location.search.includes("dots=1")) {
        const eyes = () => window.__makeEyes({ frame: { w: 640, h: 480 }, roll: window.__roll ?? 18, shiftX: window.__shift ?? 40, eyeW: window.__eyeW ?? 40, s: 0.2, open: window.__open ?? 0.28 });
        let last = null;
        navigator.mediaDevices.getUserMedia = () => {
          const cv = document.createElement("canvas"); cv.width = 640; cv.height = 480; const g = cv.getContext("2d");
          setInterval(() => {
            g.fillStyle = "#888"; g.fillRect(0, 0, 640, 480);
            if (!window.__makeEyes) return;
            last = eyes();
            for (const [i, color] of [[33, "#f00"], [133, "#0f0"], [468, "#00f"]]) { g.fillStyle = color; g.beginPath(); g.arc(last[i].x * 640, last[i].y * 480, 5, 0, 2 * Math.PI); g.fill(); }
          }, 100);
          const stream = cv.captureStream(30), track = stream.getVideoTracks()[0];
          window.__constraints = [];
          track.getCapabilities = () => ({ width: { max: 1920 }, height: { max: 1080 } });   // 高解像度への切り替えを記録する
          track.applyConstraints = (c) => { window.__constraints.push(c.width.ideal + "x" + c.height.ideal); return Promise.resolve(); };
          return Promise.resolve(stream);
        };
        window.__FACE_FAKE__ = { detectForVideo: () => ({ faceLandmarks: last ? [last] : [] }) };
      } else
      window.__FACE_FAKE__ = { detectForVideo() {
        if (!window.__makeEyes || q.get("noface") === "1") return { faceLandmarks: [] };
        const e = window.__eye ? window.__eye() : null, run = e && e.phase === "run", t = run ? (performance.now() - e.t0) / 1000 : 0;
        const per = num("fper", e ? e.period : 2), s = run ? num("sign", 1) * num("famp", 0.15) * Math.sin((2 * Math.PI * (t - num("flag", 0.15))) / per) + num("fnoise", 0.01) * gauss() : 0;
        const blink = q.get("blink") === "1" && run && (t % 2) > 1.7, shiftX = q.get("head") === "1" && run ? 30 * Math.sin(t * 2) : 0;
        return { faceLandmarks: [window.__makeEyes({ frame: { w: 640, h: 480 }, s, open: blink ? 0.04 : 0.28, shiftX })] };
      } };
    }
  ` });
  const text = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).textContent`);
  const load = async (query = "") => { await send("Page.navigate", { url: BASE + query }); await sleep(200); await waitFor(`document.readyState === "complete" && !!window.__eye`, "読み込み").catch((e) => { throw new Error(e.message + (pageErrors.length ? " | 画面のエラー: " + pageErrors.join(" | ") : "")); }); };
  const ready = () => waitFor(`window.__eye().model && document.getElementById("video").videoWidth > 0 && !document.getElementById("start").disabled && window.__makeEyes !== undefined`, "準備", 60000);
  const runAndWait = async () => { await ev(`document.getElementById("start").click(); true`); await waitFor(`window.__eye().phase === "done"`, "測定の終わり", 40000); };

  // ---- A. 本物の顔の部品 ----
  await load();
  await waitFor(`document.getElementById("video").videoWidth > 0`, "偽のカメラの映像");
  await waitFor(`/顔の部品の準備ができました/.test(document.getElementById("status").textContent)`, "顔の部品の読み込み", 60000);
  await waitFor(`/カメラが映っています/.test(document.getElementById("status").textContent)`, "カメラの表示");
  await sleep(800);
  check("A1 本物の顔の部品(MediaPipe)が読み込めて、カメラが映る。顔の無い映像では、顔が見つからない", /カメラが映っています\(640 × 480\)/.test(await text("#status")) && !(await ev(`window.__eye().hasFace`)) && /顔が見つかりません/.test(await text("#guide")), await text("#status") + " / " + await text("#guide"));
  check("A2 題名「目の動きの測定」、「医療の判定には使えません」「映像は保存も送信もしません」が書かれている。版が出ている", /目の動きの測定/.test(await text("h1")) && /医療の判定には使えません/.test(await text("header")) && /映像は保存も送信もしません/.test(await text("header")) && /^版: E1-/.test(await text("#version")));
  const opts = await ev(`[...document.getElementById("period").options].map((o) => o.value).join()`);
  check("A3 バーの周期は、2・3・4 秒から選べる。最初は 2 秒", opts === "2,3,4" && (await ev(`document.getElementById("period").value`)) === "2", opts);
  check("A4 カメラと部品の準備ができれば、「測定開始(10秒)」が押せる。「中止」は出ていない", !(await ev(`document.getElementById("start").disabled`)) && /測定開始\(10秒\)/.test(await text("#start")) && (await ev(`document.getElementById("cancel").hidden`)));
  await load("?fake=1&prep=1");
  await ready();
  await sleep(500);
  const idle = await ev(`window.__eye()`);
  check("A5 作り物の顔では、顔が見え、いまの視線が 0 付近(測定の前)。バーは、真ん中", idle.hasFace && Math.abs(idle.live.s) < 0.01 && /顔が見えています/.test(await text("#guide")) && /いまの視線: [+]?0\.0\d/.test(await text("#live")), JSON.stringify(idle) + await text("#live"));

  // ---- B. バーの動きと、周期・大きさ ----
  // バーの位置が、式どおり(sin)に動くか: 画面の描き直しのたびに、期待の位置と比べる
  await ev(`window.__barLog = []; (function f() { requestAnimationFrame(f); const e = window.__eye(); if (e.phase === "run") { const tr = document.getElementById("track"), bar = document.getElementById("bar"); const t = (performance.now() - e.t0) / 1000, travel = (tr.clientWidth - bar.offsetWidth) / 2 - 6; window.__barLog.push({ t, x: e.barX - tr.clientWidth / 2, expect: Math.sin(2 * Math.PI * t / e.period) * travel, travel }); } })(); true`);
  await ev(`document.getElementById("start").click(); true`);
  await waitFor(`window.__eye().phase === "prepare" && /準備中/.test(document.getElementById("guide").textContent)`, "準備", 3000);
  const during = { guide: await text("#guide"), cancel: await ev(`document.getElementById("cancel").hidden`), start: await ev(`document.getElementById("start").disabled`), period: await ev(`document.getElementById("period").disabled`), x: (await ev(`window.__eye().barX`)) - (await ev(`document.getElementById("track").clientWidth`)) / 2 };
  check("B1 押すと、まず準備中(バーは真ん中で止まっている)。「中止」が出て、開始と周期の選択は使えない", /準備中 あと 1 秒/.test(during.guide) && !during.cancel === true && during.start && during.period && Math.abs(during.x) < 2, JSON.stringify(during));
  await waitFor(`window.__eye().phase === "run"`, "バーが動き出す", 4000);
  await waitFor(`/測定中 残り/.test(document.getElementById("guide").textContent)`, "測定中の文", 3000);
  await sleep(800);
  const midNums = await ev(`window.__eye().n`);
  await waitFor(`window.__eye().phase === "done"`, "測定の終わり", 40000);
  const log = await ev(`window.__barLog`);
  const maxErr = Math.max(...log.map((p) => Math.abs(p.x - p.expect))), xs = log.map((p) => p.x), trav = log[0].travel;
  check("B2 バーは、式(sin、周期 2 秒)どおりに動く。期待の位置との差は、通り道の半分の 5% 以内。左右の端まで動く(通り道の 90% 以上)", maxErr < trav * 0.05 && Math.max(...xs) > trav * 0.9 && Math.min(...xs) < -trav * 0.9 && log.length > 200, JSON.stringify({ maxErr, trav, n: log.length, max: Math.max(...xs), min: Math.min(...xs) }));
  const r = await ev(`window.__eye().result`);
  check("B3 作り物の視線(周期 2 秒、往復の幅 30%、遅れ 0.15 秒)を測ると、周期が 2 秒の 3% 以内、大きさが 30 ± 3%、バーと同じ向き、遅れ 0.15 ± 0.08 秒、「合っています」", r.ok && Math.abs(r.period - 2) < 0.06 && Math.abs(r.ppPct - 30) < 3 && r.direction === "same" && Math.abs(r.lagSec - 0.15) < 0.08 && /合っています/.test(await text("#verdict")), JSON.stringify(r));
  check("B4 測定の間に、コマが集まる(バーが動く 10 秒で、100 コマ以上。1秒に 10 コマ以上)", midNums > 5 && r.n >= 100 && r.fps >= 10, JSON.stringify([midNums, r.n, r.fps]));
  const shown = await ev(`({ period: document.getElementById("nPeriod").textContent, bar: document.getElementById("nBar").textContent, diff: document.getElementById("nDiff").textContent, size: document.getElementById("nSize").textContent, dir: document.getElementById("nDir").textContent, valid: document.getElementById("nValid").textContent, cls: document.getElementById("verdict").className })`);
  check("B5 数字の欄: 周期は「2.0x 秒」、バーの周期「2.00 秒」、大きさは「約 30 %」、向き「バーと同じ向き」、有効なコマ。結果の枠は緑(ok)", /^[12]\.\d\d 秒$/.test(shown.period) && shown.bar === "2.00 秒" && /^(2[7-9]|3[0-3])\.\d %$/.test(shown.size) && shown.dir === "バーと同じ向き" && /^\d+%/.test(shown.valid) && /ok/.test(shown.cls), JSON.stringify(shown));
  const px = await ev(`["waveHead", "waveR", "waveL"].map((id) => { const c = document.getElementById(id), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let line = 0, yl = 0; const want = { waveHead: [178, 255, 89], waveR: [0, 229, 255], waveL: [255, 138, 216] }[id]; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] === 0) continue; if (Math.abs(d[i] - want[0]) < 30 && Math.abs(d[i + 1] - want[1]) < 30 && Math.abs(d[i + 2] - want[2]) < 30) line++; else if (d[i] > 220 && d[i + 1] > 180 && d[i + 2] < 110) yl++; } return { id, line, yl }; })`);
  check("B6 波形は、顔の動き・右目・左目の3つ。それぞれの色の線が描かれ、右目と左目には、当てはめた正弦波(黄色)もある。顔の動きには、正弦波はない", px.every((p) => p.line > 300) && px[1].yl > 100 && px[2].yl > 100 && px[0].yl === 0, JSON.stringify(px));
  const gr = await ev(`window.__eye().graphs`);
  check("B6b 右目と左目は同じ縦軸で、大きい方の最大が 2/3 の高さ(往復 0.30 の目)。右目・左目の欄に、最大と縦軸が出る。頭を動かしていないので、顔の動きは 0", gr.right.range === gr.left.range && Math.abs(Math.max(gr.right.peak, gr.left.peak) / gr.right.range - 2 / 3) < 1e-9 && Math.abs(gr.right.span - 0.30) < 0.08 && gr.head.span < 0.001 && /縦軸 ±0[.]/.test(await text("#rNote")) && /縦軸 ±0[.]/.test(await text("#lNote")), JSON.stringify(gr));
  check("B7 測定が終わると、「もう一度、測定する」が出て、押せる。「中止」は消える。バーは、真ん中へ戻っている", /もう一度、測定する/.test(await text("#start")) && !(await ev(`document.getElementById("start").disabled`)) && (await ev(`document.getElementById("cancel").hidden`)) && Math.abs((await ev(`window.__eye().barX`)) - (await ev(`document.getElementById("track").clientWidth`)) / 2) < 2);

  // 周期 3 秒、小さい動き(往復 20%)
  await load("?fake=1&prep=1&period=3&famp=0.10&flag=0.2");
  await ready(); await runAndWait();
  const r3 = await ev(`window.__eye().result`);
  check("B8 周期 3 秒を選ぶと、バーも 3 秒。視線(周期 3 秒、往復の幅 20%)を測ると、周期 3 秒の 3% 以内、大きさ 20 ± 2%、合格", r3.barPeriod === 3 && Math.abs(r3.period - 3) < 0.09 && Math.abs(r3.ppPct - 20) < 2 && r3.ok && (await text("#nBar")) === "3.00 秒", JSON.stringify(r3));

  // 小さい動き(往復 0.06)は、目盛りの中に収まる
  await load("?fake=1&prep=1&famp=0.03&fnoise=0.002");
  await ready(); await runAndWait();
  const gs = await ev(`window.__eye().graphs`);
  check("B8b 小さい動き(往復の幅 0.06 = ±0.03)でも、縦軸が合わせて小さくなる(約 ±0.05)。周期も大きさ(6%)も出る", gs.right.range < 0.08 && gs.right.range === gs.left.range && Math.abs(Math.max(gs.right.peak, gs.left.peak) / gs.right.range - 2 / 3) < 1e-9 && Math.abs(gs.right.span - 0.06) < 0.015 && Math.abs((await ev(`window.__eye().result.ppPct`)) - 6) < 1, JSON.stringify(gs));

  // 周期がバーと違う視線、逆向きの視線
  await load("?fake=1&prep=1&fper=3");
  await ready(); await runAndWait();
  const rw = await ev(`window.__eye().result`);
  check("B9 視線の周期(3 秒)が、バーの周期(2 秒)と違うと、不合格。周期の差が出て、理由の文が出る。結果の枠は赤(ng)", !rw.ok && rw.reasons.includes("period") && rw.periodErrPct > 30 && /周期が、バーの周期と、合っていません/.test(await text("#verdict")) && /ng/.test(await ev(`document.getElementById("verdict").className`)), JSON.stringify(rw));
  await load("?fake=1&prep=1&sign=-1");
  await ready(); await runAndWait();
  const rr = await ev(`window.__eye().result`);
  check("B10 視線がバーと逆向きだと、周期は合っているが、向きは「バーと逆向き」と出る", rr.direction === "reverse" && Math.abs(rr.period - 2) < 0.06 && (await text("#nDir")) === "バーと逆向き", JSON.stringify(rr));

  // まばたき(2秒ごとに 0.3 秒)と、頭の動き
  await load("?fake=1&prep=1&blink=1&head=1");
  await ready(); await runAndWait();
  const rb = await ev(`window.__eye().result`);
  check("B11 まばたき(2秒ごとに 0.3 秒 = 15%)のコマは数えず、有効なコマは 80〜90%。周期と大きさは、変わらず合格。頭が大きく動くと、「頭の動き」に警告が出る(合格かどうかには、影響しない)", rb.ok && rb.validFrac > 0.78 && rb.validFrac < 0.92 && Math.abs(rb.ppPct - 30) < 4 && rb.headWarn && /頭が動きました/.test(await text("#nHead")), JSON.stringify(rb));
  check("B11b 頭が大きく動くと、顔の動きのグラフに出る(往復の幅は 1.5 目幅 前後。縦軸も広がる)", (await ev(`window.__eye().graphs.head.span`)) > 1 && (await ev(`window.__eye().graphs.head.range`)) > 0.75 && /縦軸 ±/.test(await text("#headNote")), await text("#headNote"));

  // 顔が見えない、中止
  await load("?fake=1&prep=1&noface=1");
  await waitFor(`window.__eye().model && document.getElementById("video").videoWidth > 0 && !document.getElementById("start").disabled`, "準備(顔なし)", 60000);
  await sleep(500);
  const nf = await text("#guide");
  await runAndWait();
  const rn = await ev(`window.__eye().result`);
  check("B12 顔が見えない時は、案内が出る。測定しても、不合格(コマが少ない)で、数字は「—」", /顔が見つかりません/.test(nf) && !rn.ok && rn.reasons.includes("few") && (await text("#nPeriod")) === "—" && /目が見えたコマが、少なすぎます/.test(await text("#verdict")), nf + JSON.stringify(rn));
  await load("?fake=1&prep=1");
  await ready();
  await ev(`document.getElementById("start").click(); true`);
  await waitFor(`window.__eye().phase === "run" && window.__eye().n > 10`, "測定の途中", 8000);
  await ev(`document.getElementById("cancel").click(); true`);
  await sleep(500);
  const cn = await ev(`window.__eye()`);
  check("B13 測定の途中で「中止」を押すと、止まる(結果は出ない)。もう一度、始められる", cn.phase === "idle" && cn.result === null && /中止しました/.test(await text("#waveNote")) && !(await ev(`document.getElementById("start").disabled`)) && (await text("#verdict")) === "測定していません");

  // 画面の幅と、通信・エラー
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(500);
  check("C1 狭い画面(390)でも、横にはみ出さない", (await ev(`document.documentElement.scrollWidth`)) <= 390, String(await ev(`document.documentElement.scrollWidth`)));
  // ---- D. 目の拡大表示(目の端と黒目の位置に、色の点を描いた映像) ----
  await load("?fake=1&dots=1");
  await waitFor(`window.__eye().hasFace`, "色の点の映像");
  const dot = (x, y) => ev(`Array.from(document.getElementById("eyeViewR").getContext("2d").getImageData(${x}, ${y}, 1, 1).data).slice(0, 3)`);
  const isColor = (p, k) => p[k] > 180 && p.filter((_, i) => i !== k).every((v) => v < 90);
  const views = [];
  for (const [roll, shift, eyeW] of [[18, 40, 40], [-25, -60, 55]]) {
    await ev(`window.__roll = ${roll}; window.__shift = ${shift}; window.__eyeW = ${eyeW}; true`); await sleep(900);
    views.push([await dot(408, 120), await dot(72, 120), await dot(307, 120)]);
  }
  check("D1 拡大表示: 顔の傾き・位置・大きさを変えても、目尻(赤)と目頭(緑)は同じ位置。黒目(青)は、使う人の右を見ると右寄り", views.every(([a, b, i]) => isColor(a, 0) && isColor(b, 1) && isColor(i, 2)), JSON.stringify(views));
  const marks = () => ev(`(() => { const o = document.getElementById("overlay"), d = o.getContext("2d").getImageData(0, 0, o.width, o.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; const t = document.getElementById("eyeViewR").getContext("2d").getImageData(240, 5, 1, 1).data; return { checked: document.getElementById("marks").checked, overlay: n, tick: t[0] > 230 && t[1] > 230 && t[2] > 230 }; })()`);
  const off = await marks();
  await ev(`document.getElementById("marks").click(); true`); await sleep(600);
  const on = await marks();
  await ev(`document.getElementById("marks").click(); true`); await sleep(600);
  const again = await marks();
  check("D3 「目の特徴点を表示する」は初めはオフ(映像の上の点も、拡大表示の線も出ない)。入れると出て、外すと消える", !off.checked && off.overlay === 0 && !off.tick && on.checked && on.overlay > 0 && on.tick && again.overlay === 0 && !again.tick, JSON.stringify([off, on, again]));
  // ---- E. 目の写真 ----
  await load("?fake=1&dots=1");
  await waitFor(`window.__eye().hasFace && !document.getElementById("shoot").disabled`, "写真の準備", 30000);
  await ev(`window.__saved = []; HTMLAnchorElement.prototype.click = function () { window.__saved.push({ name: this.download, href: this.href }); }; window.__roll = 18; window.__open = 0.15; true`);
  await ev(`document.getElementById("shoot").click(); true`);
  await sleep(300);
  const busy = await ev(`({ start: document.getElementById("start").disabled, shoot: document.getElementById("shoot").disabled })`);
  await waitFor(`/写真を撮っています/.test(document.getElementById("guide").textContent)`, "撮影中の案内", 6000);
  await sleep(500);
  await ev(`window.__open = 0.35; true`); await sleep(600);
  await ev(`window.__open = 0.2; true`); await sleep(600);
  await ev(`window.__open = 0.05; true`);
  await waitFor(`!document.getElementById("shoot").disabled`, "撮影の終わり", 10000);
  const shot = await ev(`(() => { const c = document.getElementById("shotR"), g = c.getContext("2d"), px = (x, y) => Array.from(g.getImageData(x, y, 1, 1).data).slice(0, 3); return { w: c.width, h: c.height, a: px(56, 24), b: px(16, 24), info: document.getElementById("infoR").textContent, shown: !document.getElementById("photoResult").hidden, saved: window.__saved.length, res: window.__constraints }; })()`);
  check("E1 撮る間は、測定と撮影のボタンが押せない。終わると写真が出る。撮る前だけ 1920×1080、後は 1280×720 に戻す", busy.start && busy.shoot && shot.shown && shot.res.join() === "1920x1080,1280x720", JSON.stringify([busy, shot]));
  check("E2 顔が傾いていても、目は中心で水平(目尻と目頭が左右対称の位置)。大きさは目の幅の 1.8 × 1.2 倍", shot.w === 72 && shot.h === 48 && isColor(shot.a, 0) && isColor(shot.b, 1), JSON.stringify(shot));
  check("E3 目がいちばん開いたコマ(0.35)が残る。後の小さい開きや、まばたきでは、入れ替わらない", /目の開き 0\.35/.test(shot.info), shot.info);
  const place = await ev(`(() => { const r = document.getElementById("photoResult"); return { last: document.querySelector("main").lastElementChild === r, seen: r.getBoundingClientRect().bottom <= window.innerHeight + 1 && r.getBoundingClientRect().bottom > 0 }; })()`);
  check("E6 写真はページのいちばん下に出て、撮り終わると画面がそこへ動く", place.last && place.seen, JSON.stringify(place));
  await ev(`document.getElementById("saveL").click(); document.getElementById("saveR").click(); true`);
  await sleep(500);
  const saved = await ev(`window.__saved`);
  check("E4 「保存」を押すまでは保存しない。押すと、左右の PNG ができる", shot.saved === 0 && saved.length === 2 && /^eye_left_\d{8}_\d{6}\.png$/.test(saved[0].name) && /^eye_right_\d{8}_\d{6}\.png$/.test(saved[1].name) && saved.every((s) => s.href.startsWith("blob:")), JSON.stringify(saved));
  await load("?fake=1&noface=1");
  await waitFor(`window.__eye().model && !document.getElementById("shoot").disabled`, "写真の準備(顔なし)", 30000);
  await ev(`document.getElementById("shoot").click(); true`);
  await waitFor(`/撮れませんでした/.test(document.getElementById("photoNote").textContent)`, "撮れない案内", 10000);
  check("E5 顔が見えない時は、写真を出さず、案内が出る", await ev(`document.getElementById("photoResult").hidden`));

  await load("?fake=1&noface=1");
  await sleep(1500);
  check("D2 顔が見えない時は、拡大表示に映像を出さない(黒い所に文字)", (await ev(`(() => { const d = document.getElementById("eyeViewR").getContext("2d").getImageData(0, 0, 480, 40).data; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 0) return false; return true; })()`)));

  check("C2 外部への通信がない", [...hosts].every((h) => h === "127.0.0.1:" + HTTP_PORT), [...hosts].join(" "));
  check("C3 画面のエラーがない", pageErrors.length === 0, pageErrors.join(" | "));
} catch (e) {
  check("試験が、最後まで進む", false, e.message);
} finally {
  await cleanup();
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
