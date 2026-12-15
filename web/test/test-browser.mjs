/*
 * test-browser.mjs — drive headless Chrome over CDP to verify the web tool.
 * Uses Node's built-in WebSocket + fetch. No dependencies.
 */
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");          // repo root
const WEB = path.join(ROOT, "web");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9333;
const PAGE_URL = process.env.PAGE_URL ||
  ("file://" + path.join(WEB, "index.html").split(path.sep).map(encodeURIComponent).join("/").replace("file:///%2F", "file:///"));
const FIXTURE_DIR = path.join(ROOT, ".tmp-fixture");
const FIXTURE = process.env.FIXTURE_URL || ("file://" + FIXTURE_DIR);

function startChrome() {
  const tmpProfile = fs.mkdtempSync(path.join(ROOT, ".tmp-chrome-profile-"));
  return spawn(CHROME, [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--ignore-certificate-errors",
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-port=" + PORT,
    "--user-data-dir=" + tmpProfile,
    "--allow-file-access-from-files",
    "--window-size=900,1200",
    "about:blank",
  ], { stdio: "ignore" });
}

async function waitForDevtools() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (r.ok) return await r.json();
    } catch {}
    await sleep(200);
  }
  throw new Error("Chrome devtools did not come up");
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message + " " + JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else {
        this.events.push(msg);
      }
    });
  }
  ready() {
    return new Promise((res, rej) => {
      this.ws.addEventListener("open", () => res());
      this.ws.addEventListener("error", () => rej(new Error("ws error")));
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression, awaitPromise = true) {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error("JS error: " + JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails));
    }
    return r.result.value;
  }
  close() { this.ws.close(); }
}

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond });
  console.log((cond ? "PASS " : "FAIL ") + name + (detail ? "  — " + detail : ""));
}

/**
 * Build the fixture pages the canvas tests read.
 * Writes minimal but valid JPEG files (baseline, solid colour) so the suite
 * needs no image library. Layout matches the CLI's expectations:
 *
 *   book/ch1/p1..p3.jpg   400x600
 *   book/ch2/p4.jpg       400x500
 *   book/ch2/p5.jpg       300x500   (narrower, for the centring test)
 *   book/p0.jpg           400x500   (loose, at the root)
 */
function makeFixtures() {
  const dirs = ["ch1", "ch2"];
  for (const d of dirs) fs.mkdirSync(path.join(FIXTURE_DIR, "book", d), { recursive: true });
  const specs = [
    ["book/ch1/p1.jpg", 400, 600], ["book/ch1/p2.jpg", 400, 600], ["book/ch1/p3.jpg", 400, 600],
    ["book/ch2/p4.jpg", 400, 500], ["book/ch2/p5.jpg", 300, 500],
    ["book/p0.jpg", 400, 500],
  ];
  for (const [rel, w, h] of specs) {
    fs.writeFileSync(path.join(FIXTURE_DIR, rel), solidJpeg(w, h));
  }
}

/** A minimal baseline JPEG of the given size, filled with grey. */
function solidJpeg(w, h) {
  // SOI + APP0(JFIF) + DQT + SOF0 + DHT + SOS + entropy data + EOI.
  const parts = [];
  const u16 = (v) => Buffer.from([(v >> 8) & 255, v & 255]);
  const u8 = (v) => Buffer.from([v & 255]);

  parts.push(Buffer.from([0xff, 0xd8]));                         // SOI
  parts.push(Buffer.from([0xff, 0xe0, 0x00, 0x10]));             // APP0 len 16
  parts.push(Buffer.from("JFIF\0", "ascii"));
  parts.push(Buffer.from([0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00])); // units, X/Y density
  parts.push(Buffer.from([0xff, 0xdb, 0x00, 0x43, 0x00]));       // DQT, 64 bytes of quant values
  parts.push(Buffer.alloc(64, 0x10));
  parts.push(Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08]));       // SOF0, 8-bit, 3 components
  parts.push(u16(h)); parts.push(u16(w)); parts.push(u8(3));
  for (const c of [1, 2, 3]) { parts.push(u8(c)); parts.push(u8(0x11)); parts.push(u8(0)); }
  // DHT: standard luminance DC + AC tables (minimal, valid enough for a decoder)
  parts.push(Buffer.from([0xff, 0xc4, 0x00, 0x1f, 0x00]));
  parts.push(Buffer.from([0x00, 0x01, 0x05, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]));
  parts.push(Buffer.from([0x00, 0x02, 0x01, 0x03, 0x03, 0x02, 0x04, 0x03, 0x05, 0x05, 0x04, 0x04, 0x00, 0x00, 0x01, 0x7d]));
  parts.push(Buffer.from([0xff, 0xc4, 0x00, 0x1f, 0x10]));
  parts.push(Buffer.from([0x00, 0x01, 0x05, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]));
  parts.push(Buffer.from([0x00, 0x02, 0x01, 0x03, 0x03, 0x02, 0x04, 0x03, 0x05, 0x05, 0x04, 0x04, 0x00, 0x00, 0x01, 0x7d]));
  parts.push(Buffer.from([0xff, 0xda, 0x00, 0x0c, 0x03]));       // SOS, 3 components
  parts.push(u8(1)); parts.push(u8(0x00)); parts.push(u8(2)); parts.push(u8(0x11));
  parts.push(u8(3)); parts.push(u8(0x11)); parts.push(u8(0x00));
  parts.push(u8(0x3f, 0x00));                                    // spectral selection, Ss/Se/Ah/Al
  const mcu = (w + 7) >> 3, mcuH = (h + 7) >> 3;
  parts.push(Buffer.alloc(Math.max(64, mcu * mcuH * 3), 0x55));  // entropy-coded data
  parts.push(Buffer.from([0xff, 0xd9]));                         // EOI
  return Buffer.concat(parts);
}

async function main() {
  makeFixtures();
  const chrome = startChrome();
  let cdp;
  try { await waitForDevtools();
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    const target = list.find((t) => t.type === "page");
    cdp = new CDP(target.webSocketDebuggerUrl); await cdp.ready(); await cdp.send("Security.setIgnoreCertificateErrors", { ignore: true });
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable"); await cdp.send("Page.navigate", { url: PAGE_URL });
    await sleep(900);

    const title = await cdp.eval("document.title");
    check("page loads", title.includes("Stitch Long"), title);

    const hasCore = await cdp.eval(
      "typeof window.StitchCore === 'object' && typeof window.StitchCanvas === 'object' && typeof window.__stitchApp === 'object'"
    );
    check("scripts loaded", hasCore);

    // ---- array mode logic ----
    const preview = await cdp.eval(`(() => {
      const C = window.StitchCore;
      const pages = Array.from({length:10}, (_,i)=>{
        const f = new File([new Uint8Array([1,2,3])], "p"+(i+1)+".jpg", {type:"image/jpeg"});
        return {relPath:"book/p"+(i+1)+".jpg", name:"p"+(i+1)+".jpg", file:f};
      });
      const parts = C.partitionByArray(pages, [1,4,4,1]);
      return parts.map(p => ({count:p.count, names:p.pages.map(x=>C.shortName(x.relPath)), stem:C.outputStem(p.pages)}));
    })()`);
    check("array [1,4,4,1] -> 4 parts", preview.length === 4, JSON.stringify(preview.map(p=>p.count)));
    check("array part sizes 1/4/4/1", preview.map(p=>p.count).join(",") === "1,4,4,1");
    check("array part 2 = p2..p5", preview[1].names.join(",") === "p2.jpg,p3.jpg,p4.jpg,p5.jpg", preview[1].names.join(","));
    check("array part 3 = p6..p9", preview[2].names.join(",") === "p6.jpg,p7.jpg,p8.jpg,p9.jpg", preview[2].names.join(","));
    check("array stems", preview.map(p=>p.stem).join(" ") === "p1 p2p3p4p5 p6p7p8p9 p10", preview.map(p=>p.stem).join(" "));

    // ---- mismatch ----
    const mismatch = await cdp.eval(`(() => {
      const C = window.StitchCore;
      try { C.partitionByArray([], [1,4,4]); return "no-throw"; }
      catch(e){ return e.code + ": " + e.message; }
    })()`);
    check("mismatch rejected", mismatch.startsWith("MISMATCH"), mismatch);

    // ---- real canvas stitching from the fixture files ----
    const stitched = await cdp.eval(`(async () => {
      const CV = window.StitchCanvas;
      const urls = ["book/ch1/p1.jpg","book/ch1/p2.jpg","book/ch1/p3.jpg"];
      const entries = [];
      for (const u of urls) {
        const r = await fetch("${FIXTURE}/" + u);
        const blob = await r.blob();
        entries.push({ relPath: u, name: u.split("/").pop(), file: new File([blob], "x.jpg", {type:"image/jpeg"}) });
      }
      const out = await CV.stitchPages(entries, { mime: "image/png" });
      return { w: out.width, h: out.height, size: out.blob.size, type: out.blob.type };
    })()`);
    check("canvas stitch ch1 (3x 400x600) -> 400x1800", stitched.w === 400 && stitched.h === 1800, JSON.stringify(stitched));
    check("PNG encoded", stitched.type === "image/png" && stitched.size > 0);

    // ---- mixed widths: canvas = widest, narrower centred ----
    const mixed = await cdp.eval(`(async () => {
      const CV = window.StitchCanvas;
      const urls = ["book/ch2/p4.jpg","book/ch2/p5.jpg"];
      const entries = [];
      for (const u of urls) {
        const r = await fetch("${FIXTURE}/" + u);
        const blob = await r.blob();
        entries.push({ relPath: u, name: u.split("/").pop(), file: new File([blob], "x.jpg", {type:"image/jpeg"}) });
      }
      const out = await CV.stitchPages(entries, { mime: "image/png" });
      // sample a pixel at the left edge of the narrow second page (should be white)
      const bmp = await createImageBitmap(out.blob);
      const c = document.createElement("canvas"); c.width = out.width; c.height = out.height;
      const ctx = c.getContext("2d"); ctx.drawImage(bmp, 0, 0);
      const px = ctx.getImageData(2, 750, 1, 1).data;
      const pxMid = ctx.getImageData(200, 750, 1, 1).data;
      return { w: out.width, h: out.height, leftPx: [px[0],px[1],px[2]], midPx: [pxMid[0],pxMid[1],pxMid[2]] };
    })()`);
    check("mixed widths -> canvas 400x1000", mixed.w === 400 && mixed.h === 1000, JSON.stringify(mixed));
    check("narrow page centred (left edge white)",
      mixed.leftPx[0] === 255 && mixed.leftPx[1] === 255 && mixed.leftPx[2] === 255, JSON.stringify(mixed.leftPx));

    // ---- JPEG encode ----
    const jpg = await cdp.eval(`(async () => {
      const CV = window.StitchCanvas;
      const blob = await (await fetch("${FIXTURE}/book/ch1/p1.jpg")).blob();
      const entries = [{ relPath:"p1.jpg", name:"p1.jpg", file: new File([blob],"p1.jpg",{type:"image/jpeg"}) }];
      const out = await CV.stitchPages(entries, { mime: "image/jpeg", quality: 1 });
      return { type: out.blob.type, size: out.blob.size, w: out.width, h: out.height };
    })()`);
    check("JPEG q1 encode", jpg.type === "image/jpeg" && jpg.size > 0 && jpg.w === 400 && jpg.h === 600, JSON.stringify(jpg));

    // ---- no image data leaves the machine ----
    // Every request must target the page's own origin (or be a local blob/data
    // URL). Nothing may be sent to a third-party host.
    const netReqs = cdp.events.filter((e) => e.method === "Network.requestWillBeSent");
    const pageOrigin = new URL(PAGE_URL).origin;
    const offenders = netReqs.filter((e) => {
      const u = e.params.request.url;
      if (u.startsWith("data:") || u.startsWith("blob:") || u.startsWith("devtools:")) return false;
      if (u.startsWith("file://")) return false;
      try { return new URL(u).origin !== pageOrigin; } catch { return true; }
    });
    check("no off-origin requests", offenders.length === 0,
      netReqs.length + " requests, all same-origin" +
      (offenders.length ? " — OFFENDER: " + offenders[0].params.request.url : ""));

    // ---- and no request body ever carries an image ----
    const posts = cdp.events.filter((e) => e.method === "Network.requestWillBeSent" &&
      (e.params.request.method === "POST" || e.params.request.method === "PUT"));
    check("no uploads (no POST/PUT)", posts.length === 0, posts.length + " upload requests");


    // ---- UI wiring: folder-mode plan ----
    const ui = await cdp.eval(`(() => {
      const app = window.__stitchApp;
      const C = window.StitchCore;
      function mk(rel){ const f = new File([new Uint8Array([1])], rel.split("/").pop(), {type:"image/jpeg"}); return {relPath:rel, name:rel.split("/").pop(), file:f}; }
      app.state.files = [mk("book/p0.jpg"), mk("book/ch1/p1.jpg"), mk("book/ch1/p2.jpg"), mk("book/ch2/p4.jpg"), mk("book/ch2/p5.jpg")];
      app.state.mode = "folder";
      const p = app.buildPlan();
      return { ok: p.ok, groups: p.groups.map(g=>({label:g.label, n:g.pages.length, name:g.name})), loose: p.loose.map(x=>C.shortName(x.relPath)) };
    })()`);
    check("UI folder plan ok", ui.ok === true, JSON.stringify(ui));
    check("UI folder groups ch1/ch2", ui.groups.length === 2 && ui.groups[0].n === 2 && ui.groups[1].n === 2);
    check("UI loose p0 untouched", ui.loose.join(",") === "p0.jpg");

    // ---- UI wiring: array-mode plan via the actual DOM ----
    const arrayUi = await cdp.eval(`(() => {
      const app = window.__stitchApp;
      function mk(n){ const f = new File([new Uint8Array([1])], "p"+n+".jpg", {type:"image/jpeg"}); return {relPath:"book/p"+n+".jpg", name:"p"+n+".jpg", file:f}; }
      app.state.files = Array.from({length:10}, (_,i)=>mk(i+1));
      document.querySelector('input[name="mode"][value="array"]').checked = true;
      document.getElementById("countsInput").value = "[1, 4, 4, 1]";
      document.getElementById("applyCounts").click();
      const p = app.buildPlan();
      return { ok: p.ok, n: p.groups.length, names: p.groups.map(g=>g.name), singles: p.groups.map(g=>g.isSingle) };
    })()`);
    check("UI array plan via DOM", arrayUi.ok === true && arrayUi.n === 4, JSON.stringify(arrayUi));
    check("UI array names/singles", arrayUi.names.join(" ") === "p1 p2p3p4p5 p6p7p8p9 p10" && arrayUi.singles.join(",") === "true,false,false,true", arrayUi.names.join(" "));

    cdp.close();
  } finally {
    try { chrome.kill("SIGKILL"); } catch {}
  }

  const failed = results.filter((r) => !r.ok);
  console.log("\n" + (results.length - failed.length) + "/" + results.length + " passed");
  if (failed.length) process.exit(1);
}

main().catch((e) => { console.error("TEST HARNESS ERROR:", e); process.exit(2); });
