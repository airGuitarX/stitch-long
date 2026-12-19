/*
 * i18n.js — tiny dictionary-based translations for the static page.
 * Chinese is the default. English can be selected in the header.
 */
(function (root) {
  "use strict";

  var STORAGE_KEY = "stitch-long-lang";

  var DICT = {
    zh: {
      htmlLang: "zh-CN",
      title: "多图拼条漫助手 — 把分页图片拼成一张长图",
      metaDescription: "把 CSP / Procreate 漫画单页与同尺寸图片拼成条漫。浏览器本地运行，无需上传。",
      language: "界面语言",
      headerTitle: "多图拼条漫助手",
      headerSubHtml: "专为同尺寸图片：把 CSP / Procreate 漫画单页拼成条漫。<strong>全部在本地完成——图片不会上传。</strong><br>默认输入的多图为同一尺寸；宽度不同的图片会自动居中，空白处补白。",
      step1: "1. 选择图片来源",
      step1Hint: "",
      pickFolder: "选择文件夹…",
      pickImages: "选择图片…",
      sourceNone: "尚未选择来源。",
      modeFolderCount: "{n} 张可拼",
      modeArrayCount: "当前目录下 {n} 张可拼",
      folderFallbackHint: "桌面版 Chrome / Edge / Safari / Firefox 都支持选择文件夹。在手机上无法选文件夹时，可用“选择图片”一次选中多张图片。",
      privacyTitle: "关于“上传”提示",
      privacyHtml: "弹窗会问“允许此网站查看和复制文件吗？”，这只是本地读取授权，图片不会离开设备。",
      step2: "2. 页面如何分组？",
      modeFolder: "文件夹模式",
      modeFolderDesc: "将选中根目录下每个子文件夹内的图拼成一张长图；根目录的散图保持不变。",
      modeArray: "指定拼图数量模式",
      modeArrayDescHtml: "按数字拼合页面，<code>[1,4,4,1]</code> 表示 将10 页按顺序拼成：单页、4 页合并、4 页合并、单页。输出结果共4页。",
      countsLabel: "定义分组",
      countsPlaceholder: "[1, 4, 4, 1]",
      preview: "应用 / 预览",
      countsHintHtml: "每个数字表示下一张长图包含几页；<code>1</code> 表示该页保持原样。数字可以直接修改，修改后会自动重新预览。",
      exampleTitle: "示例",
      folderExample: "选中的根目录  book/\n├─ ch1/   p1.jpg p2.jpg p3.jpg   →  p1p2p3.jpg\n├─ ch2/   p4.jpg p5.jpg         →  p4p5.jpg\n└─ cover.jpg                   →  不动（散图）",
      arrayExample: "10 张图片  p1.jpg … p10.jpg\n[1, 4, 4, 1]\n→ p1.jpg                 （单页）\n→ p2p3p4p5.jpg           （4 页合并）\n→ p6p7p8p9.jpg           （4 页合并）\n→ p10.jpg                （单页）\n输出结果共 4 张",
      countsApplied: "已应用 {n} 段，共 {total} 页。",
      arrayScopeHint: "只读取所选根目录里的图片，子文件夹会被忽略；要拼子文件夹请用“文件夹模式”。",
      step3: "3. 输出",
      formatLabel: "格式",
      formatJpeg: "JPEG — 质量 100（推荐）",
      formatPng: "PNG — 无损，文件更大",
      packageLabel: "打包方式",
      packageZip: "ZIP 压缩包（一次下载，推荐）",
      packageIndividual: "逐个下载文件",
      zipName: "拼图结果.zip",
      resultZipDownloaded: "共 {n} 张，已打包下载",
      resultZipSaved: "共 {n} 张，已保存 ZIP 到文件夹",
      saveToLabel: "保存到",
      destDownload: "下载文件夹",
      destFolder: "我选择的本地文件夹…",
      chooseDest: "选择文件夹…",
      destHintSupported: "点击“选择文件夹”会立即打开系统窗口；结果只会写入你选中的本地文件夹。",
      destHintUnsupported: "当前浏览器不支持写入指定文件夹，结果会下载到“下载”文件夹。",
      destChosen: "将保存到：{name}（如需更改请重新选择）",
      destCancelled: "已取消选择，结果将下载到“下载”文件夹。",
      run: "开始拼接",
      clear: "清空",
      plan: "处理计划",
      result: "结果",
      groupArray: "第 {i} 段（{n} 页）",
      leftAsIs: "→ {name}（保持原样，跳过）",
      outputName: "→ {name}.{ext}",
      loose: "保持不变（{n}）：{names}",
      planNoGroups: "没有找到包含图片的子文件夹。",
      planNoCounts: "请输入分组数量，例如 [1, 4, 4, 1]。",
      resultSavedFolder: "已保存到文件夹",
      resultDownloaded: "已下载",
      resultSkipped: "保持原样，跳过",
      resultFailed: "失败：{msg}",
      progressStart: "正在处理…",
      progressStep: "正在拼接第 {i} / {total} 段：{label}…",
      progressStepDone: "已完成第 {i} / {total} 段",
      progressPacking: "正在打包 ZIP…",
      doneTitle: "处理完成",
      doneWarnTitle: "处理完成，但有失败项",
      doneZipDownloaded: "已生成 {name}，共 {n} 张，浏览器已开始下载。若没有看到提示，请查看下载文件夹。",
      doneZipSaved: "已保存 {name}（共 {n} 张）到「{folder}」文件夹。",
      doneIndividualDownloaded: "共 {n} 张已开始下载。若没有看到提示，请查看下载文件夹。",
      doneIndividualSaved: "共 {n} 张已保存到「{folder}」文件夹。",
      doneOnlySkipped: "共 {n} 张为单页，已保持原样，无需拼接。",
      doneNothing: "本次没有生成新的图片。",
      doneFailures: "另有 {f} 张失败，详见下方结果列表。",
      footer: "无账号、不上传、无服务器。拼接只耗你本机资源；本页是静态文件，保存后可离线使用。",
      credit: "by @空气吉他",
      repoLabel: "GitHub 仓库",
      errInvalidFormat: "格式不正确：请只输入正整数，用逗号分隔，例如 [1,4,4,1]。括号必须成对且完整包住全部数字。",
      errNotWhole: "“{x}”不是整数。",
      errTooSmall: "分组数量至少为 1（收到 {n}）。",
      errMismatch: "数字之和为 {sum}，但当前有 {pages} 页。",
      errDecode: "无法解码 {name}",
      errEncode: "编码失败",
      errEmptyCanvas: "画布为空",
      errGeneric: "出错了：{msg}",
    },

    en: {
      htmlLang: "en",
      title: "Stitch Long — turn paginated images into one long image",
      metaDescription: "Stitch same-size images and CSP / Procreate comic pages into a webtoon. Runs locally in your browser — no upload.",
      language: "Language",
      headerTitle: "Stitch Long",
      headerSubHtml: "Built for same-size images: turn CSP / Procreate comic pages into a webtoon. <strong>Everything stays on your computer — nothing is uploaded.</strong><br>Input images are assumed to share the same size; narrower ones are centered with white padding.",
      step1: "1. Pick your source",
      step1Hint: "Choose the folder that holds your pages. The two modes below decide how they are grouped.",
      pickFolder: "Choose folder…",
      pickImages: "Choose images…",
      sourceNone: "Nothing chosen yet.",
      modeFolderCount: "{n} images ready to stitch",
      modeArrayCount: "{n} images in the current folder ready to stitch",
      folderFallbackHint: "Folder picking works in Chrome, Edge, Safari and Firefox on desktop. On mobile or if unavailable, use “Choose images” and select the pages directly.",
      privacyTitle: "Seeing an “upload” prompt? Don't worry",
      privacyHtml: "Your browser asks “Allow this site to view and copy files?” — that is local read permission only. The wording follows your browser language; images never leave the device.",
      step2: "2. How should the pages be grouped?",
      modeFolder: "Folder mode",
      modeFolderDesc: "Inside the picked root, images in each subfolder become one long image; loose images in the root are left alone.",
      modeArray: "Counts mode",
      modeArrayDescHtml: "Join images by counts. <code>[1,4,4,1]</code> means 10 images in order: single, 4 merged, 4 merged, single — 4 output images.",
      countsLabel: "Define groups",
      countsPlaceholder: "[1, 4, 4, 1]",
      preview: "Apply / Preview",
      countsHintHtml: "Each number is how many pages go into the next image. A <code>1</code> leaves a page as-is. You can edit the numbers directly — the plan updates automatically.",
      exampleTitle: "Example",
      folderExample: "Picked root  book/\n├─ ch1/   p1.jpg p2.jpg p3.jpg   →  p1p2p3.jpg\n├─ ch2/   p4.jpg p5.jpg         →  p4p5.jpg\n└─ cover.jpg                   →  untouched (loose)",
      arrayExample: "10 images  p1.jpg … p10.jpg\n[1, 4, 4, 1]\n→ p1.jpg                 (single)\n→ p2p3p4p5.jpg           (4 merged)\n→ p6p7p8p9.jpg           (4 merged)\n→ p10.jpg                (single)\n4 output images",
      countsApplied: "Applied {n} part{s} covering {total} page{p}.",
      arrayScopeHint: "Only images directly in the picked root are used; subfolders are ignored. Use folder mode for images inside subfolders.",
      step3: "3. Output",
      formatLabel: "Format",
      formatJpeg: "JPEG — quality 100 (recommended)",
      formatPng: "PNG — lossless, larger files",
      packageLabel: "Packaging",
      packageZip: "ZIP archive (one download, recommended)",
      packageIndividual: "Download files one by one",
      zipName: "stitch-long.zip",
      resultZipDownloaded: "{n} images downloaded as a ZIP",
      resultZipSaved: "ZIP with {n} images saved to folder",
      saveToLabel: "Save to",
      destDownload: "Downloads folder",
      destFolder: "A folder I choose…",
      chooseDest: "Choose folder…",
      destHintSupported: "Clicking “Choose folder” opens the system picker right away. Results are only written to the local folder you pick.",
      destHintUnsupported: "Your browser cannot write into a chosen folder — results download to Downloads.",
      destChosen: "Will save to: {name} (choose again to change)",
      destCancelled: "Cancelled — results will download to Downloads.",
      run: "Stitch",
      clear: "Clear",
      plan: "Plan",
      result: "Result",
      groupArray: "Part {i} ({n} page{p})",
      leftAsIs: "→ {name} (left as-is, skipped)",
      outputName: "→ {name}.{ext}",
      loose: "Left untouched ({n}): {names}",
      planNoGroups: "No subfolder with images was found.",
      planNoCounts: "Enter counts such as [1, 4, 4, 1].",
      resultSavedFolder: "saved to folder",
      resultDownloaded: "downloaded",
      resultSkipped: "left as-is, skipped",
      resultFailed: "failed: {msg}",
      progressStart: "Starting…",
      progressStep: "Stitching {i} of {total} — {label}…",
      progressStepDone: "Finished part {i} of {total}",
      progressPacking: "Packing the ZIP…",
      doneTitle: "All done",
      doneWarnTitle: "Done, with some failures",
      doneZipDownloaded: "Created {name} with {n} images. Your browser started the download. If you saw no prompt, check your Downloads folder.",
      doneZipSaved: "Saved {name} ({n} images) to the “{folder}” folder.",
      doneIndividualDownloaded: "{n} images are downloading. If you saw no prompt, check your Downloads folder.",
      doneIndividualSaved: "Saved {n} images to the “{folder}” folder.",
      doneOnlySkipped: "{n} images were single pages and were left as-is.",
      doneNothing: "No new images were produced.",
      doneFailures: "{f} failed — see the result list below.",
      footer: "No account, no upload, no server. Stitching uses only your own device; this page is a static file you can save and run offline.",
      credit: "by @空气吉他",
      repoLabel: "GitHub repo",
      errInvalidFormat: "Invalid format: enter whole numbers separated by commas, e.g. [1,4,4,1]. Brackets, if used, must be matched and wrap the whole list.",
      errNotWhole: "“{x}” is not a whole number.",
      errTooSmall: "Counts must be at least 1 (got {n}).",
      errMismatch: "Counts add up to {sum}, but there are {pages} pages.",
      errDecode: "Could not decode {name}",
      errEncode: "Encoding failed",
      errEmptyCanvas: "Empty canvas",
      errGeneric: "Error: {msg}",
    },
  };

  var lang = "zh";
  var listeners = [];

  function t(key, vars) {
    var table = DICT[lang] || DICT.zh;
    var s = table[key];
    if (s == null) s = DICT.zh[key];
    if (s == null) s = key;
    if (!vars) return s;
    return s.replace(/\{(\w+)\}/g, function (m, k) {
      return vars[k] == null ? m : String(vars[k]);
    });
  }

  function plural(n, one, many) {
    return n === 1 ? one : many;
  }

  function detect() {
    var fromQuery = new URLSearchParams(root.location.search).get("lang");
    if (fromQuery === "en" || fromQuery === "zh") return fromQuery;
    try {
      var saved = root.localStorage.getItem(STORAGE_KEY);
      if (saved === "en" || saved === "zh") return saved;
    } catch (e) {}
    // Deliberately Chinese-first, regardless of browser locale.
    return "zh";
  }

  function current() { return lang; }

  function set(next) {
    lang = next === "en" ? "en" : "zh";
    try { root.localStorage.setItem(STORAGE_KEY, lang); } catch (e) {}
    listeners.forEach(function (fn) { fn(lang); });
    return lang;
  }

  function onChange(fn) { listeners.push(fn); }

  function apply(scope) {
    var doc = scope || root.document;
    doc.documentElement.lang = t("htmlLang");
    doc.title = t("title");
    var meta = doc.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute("content", t("metaDescription"));

    doc.querySelectorAll("[data-i18n]").forEach(function (el) {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    doc.querySelectorAll("[data-i18n-html]").forEach(function (el) {
      el.innerHTML = t(el.getAttribute("data-i18n-html"));
    });
    doc.querySelectorAll("[data-i18n-placeholder]").forEach(function (el) {
      el.setAttribute("placeholder", t(el.getAttribute("data-i18n-placeholder")));
    });
    var sel = doc.getElementById("langSelect");
    if (sel) sel.value = lang;
  }

  root.StitchI18n = {
    t: t,
    plural: plural,
    current: current,
    set: set,
    detect: detect,
    onChange: onChange,
    apply: apply,
  };

  lang = detect();
})(typeof window !== "undefined" ? window : globalThis);
