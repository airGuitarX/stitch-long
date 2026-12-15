/*
 * app.js — wires the page to the core logic, canvas engine and translations.
 */
(function () {
  "use strict";

  var Core = window.StitchCore;
  var Canvas = window.StitchCanvas;
  var I18n = window.StitchI18n;

  var $ = function (id) { return document.getElementById(id); };
  var t = function (key, vars) { return I18n.t(key, vars); };
  var plural = I18n.plural;

  var state = {
    files: [],          // [{ file, relPath, name }]
    sourceKind: "",     // "folder" | "files"
    mode: "folder",     // "folder" | "array"
    counts: [],
    countsApplied: false,
    format: "jpeg",     // "jpeg" | "png"
    destHandle: null,   // FileSystemDirectoryHandle when saving to a folder
    busy: false,
    lastDone: null,     // keeps the completion banner translatable
  };

  function errMsg(e) {
    if (!e) return t("errGeneric", { msg: "" });
    switch (e.code) {
      case "INVALID_FORMAT": return t("errInvalidFormat");
      case "NOT_WHOLE": return t("errNotWhole", { x: e.value });
      case "TOO_SMALL": return t("errTooSmall", { n: e.value });
      case "MISMATCH": return t("errMismatch", e.message2 || {});
      case "DECODE": return t("errDecode", { name: e.name2 || e.message });
      case "EMPTY_CANVAS": return t("errEmptyCanvas");
      case "ENCODE": return t("errEncode");
      default: return t("errGeneric", { msg: e.message || String(e) });
    }
  }

  function isCancelled(e) {
    return e && (e.name === "AbortError" || e.name === "SecurityError" && /cancel/i.test(e.message || ""));
  }

  // ---------------------------------------------------------------------
  // Source picking
  // ---------------------------------------------------------------------
  function onDirPicked(ev) {
    var list = Array.prototype.slice.call(ev.target.files || []);
    setFiles(list.map(function (f) {
      return { file: f, relPath: f.webkitRelativePath || f.name, name: f.name };
    }), "folder");
    ev.target.value = "";
  }

  function onFilesPicked(ev) {
    var list = Array.prototype.slice.call(ev.target.files || []);
    setFiles(list.map(function (f) {
      return { file: f, relPath: f.name, name: f.name };
    }), "files");
    ev.target.value = "";
  }

  async function onNativeDirPicked() {
    try {
      setFiles(await Canvas.pickSourceDirectory(), "folder");
    } catch (e) {
      if (!isCancelled(e)) {
        var info = $("sourceInfo");
        info.textContent = errMsg(e);
        info.className = "info err";
        info.hidden = false;
      }
    }
  }

  function setFiles(files, kind) {
    state.files = files;
    state.sourceKind = kind || "";
    updateModeCounts();
    applyCounts(); // re-check the count sum against the new page count
  }

  /** One count per mode, shown next to each option — no ambiguous total. */
  function updateModeCounts() {
    var info = $("sourceInfo");
    info.hidden = true;
    info.textContent = "";
    info.className = "info";

    var c = Core.countImages(state.files);
    var folderCount = $("folderCount");
    var arrayCount = $("arrayCount");
    if (!state.files.length) {
      folderCount.hidden = true;
      arrayCount.hidden = true;
      return;
    }
    folderCount.hidden = false;
    arrayCount.hidden = false;
    folderCount.textContent = t("modeFolderCount", { n: c.images });
    arrayCount.textContent = t("modeArrayCount", { n: c.root });
  }

  // ---------------------------------------------------------------------
  // Mode + spec
  // ---------------------------------------------------------------------
  function currentMode() {
    var el = document.querySelector('input[name="mode"]:checked');
    return el ? el.value : "folder";
  }

  function refresh() {
    state.mode = currentMode();
    $("arrayPanel").hidden = state.mode !== "array";
    $("folderExample").hidden = state.mode !== "folder";
    $("arrayExample").hidden = state.mode !== "array";
    renderPlan();
    $("runBtn").disabled = state.busy || !state.files.length || !hasWork();
    $("clearBtn").disabled = state.busy || !state.files.length;
  }

  function hasWork() { return buildPlan().ok; }

  /**
   * Turn the picked files into a plan:
   *   { ok, kind, groups: [{ label, pages, name, isSingle }], loose: [...], error }
   */
  function buildPlan() {
    if (!state.files.length) return { ok: false, empty: true };

    if (state.mode === "folder") {
      var g = Core.groupByFolder(state.files);
      var groups = g.groups.map(function (grp) {
        return {
          label: grp.folder + "/",
          pages: grp.images,
          name: Core.outputStem(grp.images),
          isSingle: grp.images.length === 1,
        };
      });
      return {
        ok: groups.length > 0,
        kind: "folder",
        groups: groups,
        loose: g.loose,
        error: groups.length ? null : t("planNoGroups"),
      };
    }

    if (!state.counts.length) {
      return { ok: false, kind: "array", groups: [], loose: [], error: t("planNoCounts") };
    }
    try {
      var parts = Core.partitionByArray(state.files, state.counts);
      var agroups = parts.map(function (p, i) {
        return {
          label: t("groupArray", { i: i + 1, n: p.count, s: plural(p.count, "", "s") }),
          pages: p.pages,
          name: Core.outputStem(p.pages),
          isSingle: p.count === 1,
        };
      });
      return { ok: true, kind: "array", groups: agroups, loose: [], error: null };
    } catch (e) {
      return { ok: false, kind: "array", groups: [], loose: [], error: errMsg(e) };
    }
  }

  /** Parse the counts field on every keystroke, not only on Preview. */
  function applyCounts() {
    var text = $("countsInput").value;
    var hint = $("arrayHint");
    try {
      var parsed = Core.parseCounts(text);
      var pageCount = Core.countImages(state.files).root;
      var sum = parsed.reduce(function (a, b) { return a + b; }, 0);
      if (parsed.length && pageCount > 0 && sum !== pageCount) {
        var mismatch = new Error("Counts do not match page count");
        mismatch.code = "MISMATCH";
        mismatch.message2 = { sum: sum, pages: pageCount };
        throw mismatch;
      }
      state.counts = parsed;
      state.countsApplied = parsed.length > 0;
      if (parsed.length) {
        hint.textContent = t("countsApplied", {
          n: parsed.length, s: plural(parsed.length, "", "s"),
          total: sum, p: plural(sum, "", "s"),
        });
      } else {
        hint.innerHTML = t("countsHintHtml");
      }
      hint.className = "hint small";
    } catch (e) {
      state.counts = [];
      state.countsApplied = false;
      hint.textContent = errMsg(e);
      hint.className = "hint small err-text";
    }
    refresh();
  }

  // ---------------------------------------------------------------------
  // Plan rendering
  // ---------------------------------------------------------------------
  function renderPlan() {
    var plan = buildPlan();
    var card = $("planCard");
    var box = $("plan");
    box.innerHTML = "";

    if (!state.files.length) { card.hidden = true; return; }
    card.hidden = false;

    if (plan.error && !plan.groups.length) {
      var err = document.createElement("div");
      err.className = "mismatch";
      err.textContent = plan.error;
      box.appendChild(err);
      return;
    }

    plan.groups.forEach(function (g) {
      var d = document.createElement("div");
      d.className = "group";

      var title = document.createElement("div");
      title.className = "gtitle";
      title.textContent = g.label;
      d.appendChild(title);

      var out = document.createElement("div");
      out.className = "gout";
      out.textContent = g.isSingle
        ? t("leftAsIs", { name: g.name })
        : t("outputName", { name: g.name, ext: state.format === "png" ? "png" : "jpg" });
      d.appendChild(out);

      var ol = document.createElement("ol");
      g.pages.forEach(function (p) {
        var li = document.createElement("li");
        li.textContent = Core.shortName(p.relPath);
        ol.appendChild(li);
      });
      d.appendChild(ol);
      box.appendChild(d);
    });

    if (plan.loose && plan.loose.length) {
      var l = document.createElement("div");
      l.className = "loose";
      l.textContent = t("loose", {
        n: plan.loose.length,
        names: plan.loose.map(function (p) { return Core.shortName(p.relPath); }).slice(0, 12).join(", ") +
          (plan.loose.length > 12 ? " …" : ""),
      });
      box.appendChild(l);
    }
  }

  // ---------------------------------------------------------------------
  // Destination
  // ---------------------------------------------------------------------
  function updateDestHint() {
    $("destHint").textContent = state.destHandle
      ? t("destChosen", { name: state.destHandle.name })
      : (Canvas.canSaveToFolder() ? t("destHintSupported") : t("destHintUnsupported"));
    $("destHint").className = "hint small";
  }

  async function chooseDest() {
    if (!Canvas.canSaveToFolder()) return;
    try {
      var handle = state.destHandle || await Canvas.pickDestination();
      state.destHandle = handle;
      $("destSelect").value = "folder";
      updateDestHint();
    } catch (e) {
      state.destHandle = null;
      $("destSelect").value = "download";
      $("destHint").textContent = isCancelled(e) ? t("destCancelled") : errMsg(e);
      $("destHint").className = "hint small err-text";
    }
  }

  // ---------------------------------------------------------------------
  // Run feedback — always visible right under the Stitch button
  // ---------------------------------------------------------------------
  function setProgress(frac, text) {
    $("progressFill").style.width = Math.round(frac * 100) + "%";
    $("progressText").textContent = text;
  }

  function showDone(done) {
    state.lastDone = done;
    renderDone();
  }

  function renderDone() {
    var d = state.lastDone;
    if (!d) return;
    $("doneTitle").textContent = t(d.titleKey);
    var vars = d.vars || {};
    if (vars.zipName) vars = Object.assign({}, vars, { name: t("zipName") });
    var detail = t(d.detailKey, vars);
    if (d.failed) detail += " " + t("doneFailures", { f: d.failed });
    $("doneDetail").textContent = detail;
    var banner = $("doneBanner");
    banner.classList.toggle("warn", !!d.failed);
    banner.querySelector(".done-icon").textContent = d.failed ? "!" : "✓";
    banner.hidden = false;
  }

  // ---------------------------------------------------------------------
  // Running
  // ---------------------------------------------------------------------
  async function run() {
    if (state.busy) return;
    var plan = buildPlan();
    if (!plan.ok) return;

    var format = $("formatSelect").value; // "jpeg" | "png"
    var mime = format === "png" ? "image/png" : "image/jpeg";
    var ext = format === "png" ? ".png" : ".jpg";
    var packageMode = $("packageSelect").value; // "zip" | "individual"

    var useFolder = $("destSelect").value === "folder";
    var dirHandle = null;
    if (useFolder) {
      try {
        dirHandle = state.destHandle || await Canvas.pickDestination();
        state.destHandle = dirHandle;
        updateDestHint();
      } catch (e) {
        useFolder = false;
        $("destSelect").value = "download";
        $("destHint").textContent = isCancelled(e) ? t("destCancelled") : errMsg(e);
        $("destHint").className = "hint small err-text";
      }
    }

    state.busy = true;
    $("runBtn").disabled = true;
    var resultBox = $("result");
    state.lastDone = null;
    $("doneBanner").hidden = true;
    $("statusBox").hidden = false;
    $("progressWrap").hidden = false;
    setProgress(0, t("progressStart"));
    resultBox.innerHTML = "";

    var written = 0, skipped = 0, failed = 0;
    var outputs = [];
    var total = plan.groups.length;

    for (var i = 0; i < total; i++) {
      var g = plan.groups[i];
      setProgress(i / total, t("progressStep", { i: i + 1, total: total, label: g.label }));

      if (g.isSingle) {
        // A count of 1 means: leave the page as-is.
        addResult(resultBox, g.name + ext, t("resultSkipped"), "skipped");
        skipped++;
      } else {
        try {
          var out = await Canvas.stitchPages(g.pages, { mime: mime, quality: 1 });
          outputs.push({ name: g.name + ext, blob: out.blob, dims: out.width + "×" + out.height });
        } catch (e) {
          addResult(resultBox, g.name + ext, t("resultFailed", { msg: errMsg(e) }), "fail");
          failed++;
        }
      }
      setProgress((i + 1) / total, t("progressStepDone", { i: i + 1, total: total }));
    }

    if (outputs.length && packageMode === "zip") {
      setProgress(1, t("progressPacking"));
      try {
        var zipName = t("zipName");
        var zipBlob = await Canvas.makeZip(outputs.map(function (o) {
          return { name: o.name, blob: o.blob };
        }));
        if (useFolder && dirHandle) {
          await Canvas.writeInto(dirHandle, zipName, zipBlob);
          addResult(resultBox, zipName, t("resultZipSaved", { n: outputs.length }), "done");
        } else {
          Canvas.downloadBlob(zipBlob, zipName);
          addResult(resultBox, zipName, t("resultZipDownloaded", { n: outputs.length }), "done");
        }
        written += outputs.length;
      } catch (e) {
        addResult(resultBox, t("zipName"), t("resultFailed", { msg: errMsg(e) }), "fail");
        failed += outputs.length;
      }
    } else {
      for (var j = 0; j < outputs.length; j++) {
        var o = outputs[j];
        if (useFolder && dirHandle) {
          await Canvas.writeInto(dirHandle, o.name, o.blob);
          addResult(resultBox, o.name, o.dims + " — " + t("resultSavedFolder"), "done");
        } else {
          Canvas.downloadBlob(o.blob, o.name);
          addResult(resultBox, o.name, o.dims + " — " + t("resultDownloaded"), "done");
        }
        written++;
      }
    }

    $("progressWrap").hidden = true;

    var folderName = (useFolder && dirHandle) ? dirHandle.name : "";
    var vars = { n: written, f: failed, s: skipped, folder: folderName,
                 zipName: packageMode === "zip" };
    var detailKey;
    if (written && packageMode === "zip") {
      detailKey = folderName ? "doneZipSaved" : "doneZipDownloaded";
    } else if (written) {
      detailKey = folderName ? "doneIndividualSaved" : "doneIndividualDownloaded";
    } else if (!failed && skipped) {
      detailKey = "doneOnlySkipped";
    } else {
      detailKey = "doneNothing";
    }
    showDone({
      titleKey: failed ? "doneWarnTitle" : "doneTitle",
      detailKey: detailKey,
      vars: vars,
      failed: failed,
    });

    state.busy = false;
    $("runBtn").disabled = false;
  }

  function addResult(box, name, meta, cls) {
    var d = document.createElement("div");
    d.className = "item";
    var n = document.createElement("span");
    n.className = "name";
    n.textContent = name;
    var m = document.createElement("span");
    m.className = "meta " + (cls || "");
    m.textContent = meta;
    d.appendChild(n);
    d.appendChild(m);
    box.appendChild(d);
  }

  // ---------------------------------------------------------------------
  // Language
  // ---------------------------------------------------------------------
  function applyLanguage() {
    I18n.apply(document);
    updateModeCounts();
    applyCounts();       // re-render the dynamic counts hint in the new language
    updateDestHint();
    renderDone();
    refresh();
  }

  // ---------------------------------------------------------------------
  // Wiring
  // ---------------------------------------------------------------------
  function init() {
    I18n.onChange(applyLanguage);

    $("langSelect").addEventListener("change", function (ev) {
      I18n.set(ev.target.value);
    });

    if (Canvas.canPickFolder()) {
      $("dirNativeBtn").hidden = false;
      $("dirFallbackLabel").hidden = true;
      $("destFolderOpt").disabled = false;
      $("destPickBtn").hidden = false;
    }
    $("dirNativeBtn").addEventListener("click", onNativeDirPicked);
    $("dirInput").addEventListener("change", onDirPicked);
    $("fileInput").addEventListener("change", onFilesPicked);

    document.querySelectorAll('input[name="mode"]').forEach(function (r) {
      r.addEventListener("change", function () {
        refresh();
        if (currentMode() === "array") {
          // Make it obvious that the field is ready for typing.
          var input = $("countsInput");
          input.focus();
          input.select();
        }
      });
    });

    $("countsInput").addEventListener("input", applyCounts);
    $("applyCounts").addEventListener("click", applyCounts);

    $("destSelect").addEventListener("change", function () {
      if ($("destSelect").value === "folder") chooseDest();
      else { state.destHandle = null; updateDestHint(); }
    });
    $("destPickBtn").addEventListener("click", chooseDest);

    $("formatSelect").addEventListener("change", function () {
      state.format = $("formatSelect").value;
      renderPlan();
    });
    state.format = $("formatSelect").value;

    $("runBtn").addEventListener("click", run);
    $("clearBtn").addEventListener("click", function () {
      setFiles([]);
      $("statusBox").hidden = true;
      $("progressWrap").hidden = true;
      $("doneBanner").hidden = true;
      $("result").innerHTML = "";
      state.lastDone = null;
      $("planCard").hidden = true;
      $("countsInput").value = "";
      state.counts = [];
      state.countsApplied = false;
      $("arrayHint").innerHTML = t("countsHintHtml");
      state.destHandle = null;
      $("destSelect").value = "download";
      updateDestHint();
      refresh();
    });

    applyCounts();
    updateModeCounts();
    I18n.apply(document);
    updateDestHint();
    refresh();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  // Expose for headless testing.
  window.__stitchApp = {
    state: state,
    buildPlan: buildPlan,
    refresh: refresh,
    applyCounts: applyCounts,
    chooseDest: chooseDest,
    setFiles: setFiles,
  };
})();
