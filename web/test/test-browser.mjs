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
const MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const CHROME = process.env.CHROME_PATH ||
  (fs.existsSync(MAC_CHROME) ? MAC_CHROME : "google-chrome");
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
    check("page loads", title.includes("多图拼条漫助手"), title);

    const hasCore = await cdp.eval(
      "typeof window.StitchCore === 'object' && typeof window.StitchCanvas === 'object' && typeof window.StitchI18n === 'object' && typeof window.__stitchApp === 'object'"
    );
    check("scripts loaded", hasCore);

    // ---- Chinese is the default language ----
    const lang = await cdp.eval(`({
      lang: document.documentElement.lang,
      step1: document.querySelector('[data-i18n="step1"]').textContent,
      title: document.title,
      header: document.querySelector("h1").textContent,
      sub: document.querySelector(".sub").textContent,
      footerNote: document.querySelector("header .footer-note").textContent,
      footerAtBottom: !!document.querySelector("main > .footer-note"),
      credit: document.querySelector(".title-block .credit").textContent,
      repoHref: document.querySelector("footer a").getAttribute("href"),
      repoText: document.querySelector("footer a").textContent,
      select: document.getElementById("langSelect").value,
      notice: document.querySelector(".notice p").textContent
    })`);
    check("default language is Chinese",
      lang.lang === "zh-CN" && lang.select === "zh" && lang.step1.includes("选择图片来源"),
      JSON.stringify(lang));
    check("title and header use the new brand",
      lang.title.includes("多图拼条漫助手") &&
      lang.header === "多图拼条漫助手" &&
      lang.credit === "by @空气吉他", lang.title + " / " + lang.header + " / " + lang.credit);
    check("header explains the default same-size input assumption",
      lang.sub.includes("默认输入的多图为同一尺寸") && lang.sub.includes("居中"), lang.sub);
    check("header highlights the CSP/Procreate webtoon use case",
      lang.sub.includes("CSP") && lang.sub.includes("Procreate") && lang.sub.includes("条漫"), lang.sub);
    check("no-account/offline note sits at the top, not the bottom",
      lang.footerNote.includes("无账号、不上传、无服务器") &&
      lang.footerNote.includes("离线使用") && lang.footerAtBottom === false, JSON.stringify(lang));
    check("header says stitching uses local resources",
      lang.footerNote.includes("本机资源"), lang.footerNote);
    check("footer links to the GitHub repo",
      lang.repoHref === "https://github.com/airGuitarX/stitch-long" &&
      lang.repoText.includes("GitHub"), JSON.stringify(lang));
    check("privacy note shows a localized permission prompt",
      lang.notice.includes("允许此网站查看和复制文件吗？") &&
      !lang.notice.includes("Allow this site") && lang.notice.includes("不会离开"), lang.notice);

    const copy = await cdp.eval(`({
      hintGone: !document.querySelector('[data-i18n="step1Hint"]'),
      fallback: document.querySelector('[data-i18n="folderFallbackHint"]').textContent,
      folderDesc: document.querySelector('[data-i18n="modeFolderDesc"]').textContent,
      arrayLabel: document.querySelector('[data-i18n="modeArray"]').textContent,
      arrayDesc: document.querySelector('[data-i18n-html="modeArrayDescHtml"]').textContent,
      countsLabel: document.querySelector('[data-i18n="countsLabel"]').textContent,
      folderExampleVisible: !document.getElementById("folderExample").hidden,
      folderExample: document.querySelector('[data-i18n="folderExample"]').textContent
    })`);
    check("step-1 hint deleted", copy.hintGone);
    check("mobile hint says images, not pages",
      copy.fallback.includes("多张图片") && !copy.fallback.includes("页面"), copy.fallback);
    check("folder-mode copy and diagram updated",
      copy.folderDesc === "将选中根目录下每个子文件夹内的图拼成一张长图；根目录的散图保持不变。" &&
      copy.folderExampleVisible && copy.folderExample.includes("p1p2p3.jpg"), JSON.stringify(copy));
    check("array-mode copy and labels updated",
      copy.arrayLabel === "指定拼图数量模式" && copy.countsLabel === "定义分组" &&
      copy.arrayDesc.includes("输出结果共4页"), JSON.stringify(copy));

    const scope = await cdp.eval(`({
      hint: document.querySelector('[data-i18n="arrayScopeHint"]').textContent,
      notice: document.querySelector(".notice p").textContent,
      packageDefault: document.getElementById("packageSelect").value,
      zipOption: document.querySelector('#packageSelect option[value="zip"]').textContent
    })`);
    check("array mode says subfolders are ignored",
      scope.hint.includes("子文件夹会被忽略"), scope.hint);
    check("notice quotes the permission dialog in Chinese",
      scope.notice.includes("允许此网站查看和复制文件吗？"), scope.notice);
    check("ZIP packaging is the default",
      scope.packageDefault === "zip" && scope.zipOption.includes("一次下载"), JSON.stringify(scope));

    const toggle = await cdp.eval(`(() => {
      const s = document.getElementById("langSelect");
      s.value = "en"; s.dispatchEvent(new Event("change", { bubbles: true }));
      const en = { lang: document.documentElement.lang,
                   step: document.querySelector('[data-i18n="step1"]').textContent,
                   notice: document.querySelector(".notice p").textContent,
                   zip: window.StitchI18n.t("zipName") };
      s.value = "zh"; s.dispatchEvent(new Event("change", { bubbles: true }));
      return { en: en, zh: document.querySelector('[data-i18n="step1"]').textContent,
               zhNotice: document.querySelector(".notice p").textContent,
               zhZip: window.StitchI18n.t("zipName") };
    })()`);
    check("language toggle works both ways",
      toggle.en.lang === "en" && toggle.en.step.includes("Pick your source") &&
      toggle.zh.includes("选择图片来源"), JSON.stringify(toggle));
    check("permission prompt and ZIP name follow the UI language",
      toggle.en.notice.includes("Allow this site to view and copy files?") &&
      toggle.en.zip === "stitch-long.zip" &&
      toggle.zhNotice.includes("允许此网站查看和复制文件吗？") &&
      toggle.zhZip === "拼图结果.zip", JSON.stringify(toggle));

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

    // ---- counts field is genuinely editable and applies on every keystroke ----
    const liveCounts = await cdp.eval(`(() => {
      const app = window.__stitchApp;
      const input = document.getElementById("countsInput");
      const hint = document.getElementById("arrayHint");
      const editable = !input.disabled && !input.readOnly;
      const files = Array.from({ length: 6 }, (_, i) => {
        const n = "p" + (i + 1) + ".jpg";
        return { relPath: "book/" + n, name: n,
                 file: new File([new Uint8Array([1])], n, { type: "image/jpeg" }) };
      });
      app.setFiles(files, "files");
      input.value = "1，2，3";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      const applied = { counts: app.state.counts.slice(), hint: hint.textContent,
                        groups: app.buildPlan().groups.length,
                        runDisabled: document.getElementById("runBtn").disabled };
      input.value = "[1, 2]";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      const mismatch = { hint: hint.textContent, counts: app.state.counts.slice(),
                         runDisabled: document.getElementById("runBtn").disabled };
      return { editable: editable, applied: applied, mismatch: mismatch };
    })()`);
    check("counts field is editable", liveCounts.editable);
    check("counts apply on input, Chinese commas accepted",
      liveCounts.applied.counts.join(",") === "1,2,3" &&
      liveCounts.applied.hint.includes("已应用 3 段") &&
      liveCounts.applied.groups === 3 && liveCounts.applied.runDisabled === false,
      JSON.stringify(liveCounts.applied));
    check("localized mismatch feedback disables Stitch",
      liveCounts.mismatch.hint.includes("数字之和") &&
      liveCounts.mismatch.counts.length === 0 && liveCounts.mismatch.runDisabled === true,
      JSON.stringify(liveCounts.mismatch));

    // ---- real keyboard input (not just synthetic events) edits the field ----
    const typedSetup = await cdp.eval(`(() => {
      const app = window.__stitchApp;
      const files = Array.from({ length: 10 }, (_, i) => {
        const n = "p" + (i + 1) + ".jpg";
        return { relPath: "book/" + n, name: n,
                 file: new File([new Uint8Array([1])], n, { type: "image/jpeg" }) };
      });
      app.setFiles(files, "files");
      document.querySelector('input[name="mode"][value="array"]').checked = true;
      app.refresh();
      const input = document.getElementById("countsInput");
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
      return { focused: document.activeElement === input,
               exampleVisible: !document.getElementById("arrayExample").hidden,
               readOnly: input.readOnly, disabled: input.disabled };
    })()`);
    await cdp.send("Input.insertText", { text: "[1, 4, 4, 1]" });
    await sleep(100);
    const typedResult = await cdp.eval(`({
      value: document.getElementById("countsInput").value,
      counts: window.__stitchApp.state.counts.slice(),
      groups: window.__stitchApp.buildPlan().groups.length
    })`);
    check("real typing edits the counts field and array diagram shows",
      typedSetup.focused && !typedSetup.readOnly && !typedSetup.disabled &&
      typedSetup.exampleVisible && typedResult.value === "[1, 4, 4, 1]" &&
      typedResult.counts.join(",") === "1,4,4,1" && typedResult.groups === 4,
      JSON.stringify({ typedSetup, typedResult }));

    // ---- malformed syntax shows a localized error and disables Stitch ----
    const badFormat = await cdp.eval(`(() => {
      const app = window.__stitchApp;
      const input = document.getElementById("countsInput");
      const hint = document.getElementById("arrayHint");
      const out = [];
      [ "[1,5]324234324", "[1,2", "1,2]", "1,,2" ].forEach((v) => {
        input.value = v;
        app.applyCounts();
        out.push({ value: v, hint: hint.textContent,
                   cls: hint.className,
                   counts: app.state.counts.slice(),
                   runDisabled: document.getElementById("runBtn").disabled });
      });
      input.value = "[1, 4, 4, 1]";
      app.applyCounts();
      return { cases: out, recovered: app.state.counts.slice(),
               runEnabled: !document.getElementById("runBtn").disabled };
    })()`);
    check("malformed counts show a localized format error and disable Stitch",
      badFormat.cases.every((c) =>
        c.hint.includes("格式不正确") && c.cls.includes("err-text") &&
        c.counts.length === 0 && c.runDisabled === true),
      JSON.stringify(badFormat.cases));
    check("valid input recovers after a format error",
      badFormat.recovered.join(",") === "1,4,4,1" && badFormat.runEnabled === true,
      JSON.stringify(badFormat));

    // ---- Save-to picker opens immediately, without pressing Stitch ----
    const dest = await cdp.eval(`(async () => {
      const calls = [];
      window.showDirectoryPicker = async (opts) => {
        calls.push(opts.mode);
        return { name: "测试输出文件夹" };
      };
      document.getElementById("destFolderOpt").disabled = false;
      const sel = document.getElementById("destSelect");
      sel.value = "folder";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 50));
      return { calls: calls, value: sel.value, handle: !!window.__stitchApp.state.destHandle,
               hint: document.getElementById("destHint").textContent };
    })()`);
    check("Save-to folder opens picker immediately",
      dest.calls.length === 1 && dest.calls[0] === "readwrite" &&
      dest.value === "folder" && dest.handle === true &&
      dest.hint.includes("测试输出文件夹"), JSON.stringify(dest));

    // ---- native source picker: Chinese paths, grouping, no "upload" input ----
    const source = await cdp.eval(`(async () => {
      const fileHandle = (name) => ({
        kind: "file", name: name,
        getFile: async () => new File([new Uint8Array([1])], name, { type: "image/jpeg" }),
      });
      window.showDirectoryPicker = async (opts) => ({
        name: "空气吉他",
        entries: async function* () {
          yield ["第1章", { kind: "directory", name: "第1章", entries: async function* () {
            yield ["p1.jpg", fileHandle("p1.jpg")];
            yield ["p2.jpg", fileHandle("p2.jpg")];
          }}];
          yield ["cover.jpg", fileHandle("cover.jpg")];
          yield ["notes.txt", fileHandle("notes.txt")];
        },
      });
      const entries = await window.StitchCanvas.pickSourceDirectory();
      document.querySelector('input[name="mode"][value="folder"]').checked = true;
      window.__stitchApp.setFiles(entries, "folder");
      const plan = window.__stitchApp.buildPlan();
      const sel = document.getElementById("destSelect");
      sel.value = "download"; sel.dispatchEvent(new Event("change", { bubbles: true }));
      window.__stitchApp.state.destHandle = null;
      return {
        paths: entries.map((e) => e.relPath),
        groups: plan.groups.map((g) => g.label),
        loose: plan.loose.map((x) => x.name),
        runDisabled: document.getElementById("runBtn").disabled,
      };
    })()`);
    check("native source picker keeps Chinese folder paths",
      source.paths.join("|") === "空气吉他/第1章/p1.jpg|空气吉他/第1章/p2.jpg|空气吉他/cover.jpg",
      JSON.stringify(source.paths));
    check("native source picker groups and leaves loose pages alone",
      source.groups.join(",") === "第1章/" && source.loose.join(",") === "cover.jpg" &&
      source.runDisabled === false, JSON.stringify(source));

    // ---- array mode uses only images directly in the picked root ----
    const arrayScope = await cdp.eval(`(() => {
      const app = window.__stitchApp;
      const mk = (rel) => ({ relPath: rel, name: rel.split("/").pop(),
                            file: new File([new Uint8Array([1])], rel.split("/").pop()) });
      const files = [
        mk("book/p1.jpg"), mk("book/p2.jpg"),
        mk("book/ch1/p3.jpg"), mk("book/ch1/p4.jpg"),
      ];
      document.querySelector('input[name="mode"][value="array"]').checked = true;
      app.setFiles(files, "folder");
      document.getElementById("countsInput").value = "[1, 1]";
      app.applyCounts();
      const p = app.buildPlan();
      return { ok: p.ok, names: p.groups.map((g) => g.name),
               sourceHidden: document.getElementById("sourceInfo").hidden,
               folderCount: document.getElementById("folderCount").textContent,
               arrayCount: document.getElementById("arrayCount").textContent };
    })()`);
    check("array mode skips images in subfolders",
      arrayScope.ok === true && arrayScope.names.join(",") === "p1,p2", JSON.stringify(arrayScope));
    check("each mode shows its own count and the old total display is gone",
      arrayScope.sourceHidden === true &&
      arrayScope.folderCount === "4 张可拼" &&
      arrayScope.arrayCount === "当前目录下 2 张可拼", JSON.stringify(arrayScope));

    // ---- the exact folder shape from the user's screenshot: 6 root + 13 nested = 19 ----
    const exact = await cdp.eval(`(() => {
      const app = window.__stitchApp;
      const mk = (r) => ({ relPath: r, name: r.split("/").pop(),
                          file: new File([new Uint8Array([1])], r.split("/").pop()) });
      const files = [];
      for (let i = 0; i < 6; i++) files.push(mk("x/p" + i + ".jpg"));
      for (let i = 0; i < 13; i++) files.push(mk("x/New Folder/a" + i + ".jpg"));
      app.setFiles(files, "folder");
      return {
        folderCount: document.getElementById("folderCount").textContent,
        arrayCount: document.getElementById("arrayCount").textContent,
        sourceHidden: document.getElementById("sourceInfo").hidden,
        folderVisible: !document.getElementById("folderCount").hidden,
        arrayVisible: !document.getElementById("arrayCount").hidden,
      };
    })()`);
    check("19-image folder shows 19 for folder mode and 6 for array mode",
      exact.folderCount === "19 张可拼" && exact.arrayCount === "当前目录下 6 张可拼" &&
      exact.sourceHidden === true && exact.folderVisible && exact.arrayVisible,
      JSON.stringify(exact));

    // ---- ZIP writer produces a valid store-only archive with UTF-8 names ----
    const zip = await cdp.eval(`(async () => {
      const CV = window.StitchCanvas;
      const files = [
        { name: "中文名.jpg", blob: new Blob([new Uint8Array([1,2,3])]) },
        { name: "p2.jpg", blob: new Blob([new Uint8Array([4,5])]) },
      ];
      const z = await CV.makeZip(files);
      const buf = new Uint8Array(await z.arrayBuffer());
      const dv = new DataView(buf.buffer);
      let eocd = -1;
      for (let i = buf.length - 22; i >= 0; i--) {
        if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
      }
      const nameLen = dv.getUint16(26, true);
      const first = new TextDecoder().decode(buf.slice(30, 30 + nameLen));
      return { type: z.type, size: buf.length, localSig: dv.getUint32(0, true),
               eocd: eocd, entries: eocd >= 0 ? dv.getUint16(eocd + 8, true) : -1,
               first: first };
    })()`);
    check("ZIP archive is structurally valid with Chinese filenames",
      zip.type === "application/zip" && zip.localSig === 0x04034b50 &&
      zip.eocd > 0 && zip.entries === 2 && zip.first === "中文名.jpg",
      JSON.stringify(zip));

    // ---- end to end: Stitch downloads one ZIP by default, with visible feedback ----
    const zipRun = await cdp.eval(`(async () => {
      const CV = window.StitchCanvas;
      const app = window.__stitchApp;
      const origStitch = CV.stitchPages, origDownload = CV.downloadBlob;
      let dl = null, during = null;
      CV.stitchPages = async () => {
        during = {
          boxVisible: !document.getElementById("statusBox").hidden,
          barVisible: !document.getElementById("progressWrap").hidden,
          width: document.getElementById("progressFill").style.width,
          text: document.getElementById("progressText").textContent,
          bannerHidden: document.getElementById("doneBanner").hidden,
        };
        return {
          blob: new Blob([new Uint8Array([9,9,9])], { type: "image/jpeg" }),
          width: 10, height: 10,
        };
      };
      CV.downloadBlob = (blob, name) => { dl = { name: name, type: blob.type, size: blob.size }; };
      const files = Array.from({ length: 4 }, (_, i) => {
        const n = "p" + (i + 1) + ".jpg";
        return { relPath: "book/" + n, name: n, file: new File([new Uint8Array([1])], n) };
      });
      app.setFiles(files, "files");
      document.querySelector('input[name="mode"][value="array"]').checked = true;
      document.getElementById("countsInput").value = "[2, 2]";
      app.applyCounts();
      document.getElementById("packageSelect").value = "zip";
      document.getElementById("destSelect").value = "download";
      document.getElementById("runBtn").click();
      await new Promise((r) => setTimeout(r, 400));
      CV.stitchPages = origStitch; CV.downloadBlob = origDownload;
      return {
        dl: dl,
        result: document.getElementById("result").textContent,
        during: during,
        done: {
          hidden: document.getElementById("doneBanner").hidden,
          title: document.getElementById("doneTitle").textContent,
          detail: document.getElementById("doneDetail").textContent,
          barHidden: document.getElementById("progressWrap").hidden,
          nearButton: document.getElementById("runBtn").closest(".card").contains(document.getElementById("statusBox")),
          oldCardGone: !document.getElementById("resultCard"),
        },
      };
    })()`);
    check("Stitch downloads one ZIP by default with a Chinese filename",
      zipRun.dl && zipRun.dl.name === "拼图结果.zip" &&
      zipRun.dl.type === "application/zip" && zipRun.result.includes("已打包下载"),
      JSON.stringify(zipRun));
    check("progress bar shows under the button while stitching",
      zipRun.during && zipRun.during.boxVisible && zipRun.during.barVisible &&
      zipRun.during.bannerHidden && zipRun.during.width.endsWith("%") &&
      zipRun.during.text.includes("正在拼接"), JSON.stringify(zipRun.during));
    check("completion banner confirms the download next to the button",
      zipRun.done.hidden === false &&
      zipRun.done.title.includes("处理完成") &&
      zipRun.done.detail.includes("拼图结果.zip") &&
      zipRun.done.detail.includes("下载") &&
      zipRun.done.barHidden === true &&
      zipRun.done.nearButton === true && zipRun.done.oldCardGone === true,
      JSON.stringify(zipRun.done));

    cdp.close();
  } finally {
    try { chrome.kill("SIGKILL"); } catch {}
  }

  const failed = results.filter((r) => !r.ok);
  console.log("\n" + (results.length - failed.length) + "/" + results.length + " passed");
  if (failed.length) process.exit(1);
}

main().catch((e) => { console.error("TEST HARNESS ERROR:", e); process.exit(2); });
