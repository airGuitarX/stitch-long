/*
 * app.js — wires the page to the core logic and the canvas engine.
 */
(function () {
  "use strict";

  var Core = window.StitchCore;
  var Canvas = window.StitchCanvas;

  var $ = function (id) { return document.getElementById(id); };

  var state = {
    files: [],        // [{ file, relPath, name }]
    mode: "folder",   // "folder" | "array"
    counts: [],       // parsed counts for array mode
    format: "jpeg",   // "jpeg" | "png"
    destHandle: null, // FileSystemDirectoryHandle when saving to a folder
    busy: false,
  };

  // ---------------------------------------------------------------------
  // Source picking
  // ---------------------------------------------------------------------
  function onDirPicked(ev) {
    var list = Array.prototype.slice.call(ev.target.files || []);
    setFiles(list.map(function (f) {
      return { file: f, relPath: f.webkitRelativePath || f.name, name: f.name };
    }));
    ev.target.value = "";
  }

  function onFilesPicked(ev) {
    var list = Array.prototype.slice.call(ev.target.files || []);
    setFiles(list.map(function (f) {
      return { file: f, relPath: f.name, name: f.name };
    }));
    ev.target.value = "";
  }

  function setFiles(files) {
    state.files = files;
    var info = $("sourceInfo");
    if (!files.length) {
      info.textContent = "No folder chosen.";
      info.className = "info";
    } else {
      var imgs = files.filter(function (f) { return Core.isImage(f.name); }).length;
      info.textContent = files.length + " file" + (files.length === 1 ? "" : "s") +
        " selected (" + imgs + " image" + (imgs === 1 ? "" : "s") + ").";
      info.className = "info ok";
    }
    refresh();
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
    renderPlan();
    $("runBtn").disabled = state.busy || !state.files.length || !hasWork();
    $("clearBtn").disabled = state.busy || !state.files.length;
  }

  function hasWork() {
    return buildPlan().ok;
  }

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
        error: groups.length ? null : "No subfolder with images was found.",
      };
    }

    // Array mode
    var imgs = state.files.filter(function (f) { return Core.isImage(f.name); });
    if (!state.counts.length) {
      return { ok: false, kind: "array", groups: [], loose: [],
               error: "Enter counts such as [1, 4, 4, 1]." };
    }
    try {
      var parts = Core.partitionByArray(state.files, state.counts);
      var agroups = parts.map(function (p, i) {
        return {
          label: "part " + (i + 1) + " (" + p.count + " page" + (p.count === 1 ? "" : "s") + ")",
          pages: p.pages,
          name: Core.outputStem(p.pages),
          isSingle: p.count === 1,
        };
      });
      return { ok: true, kind: "array", groups: agroups, loose: [], error: null };
    } catch (e) {
      return { ok: false, kind: "array", groups: [], loose: [], error: e.message };
    }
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

      var t = document.createElement("div");
      t.className = "gtitle";
      t.textContent = g.label;
      d.appendChild(t);

      var o = document.createElement("div");
      o.className = "gout";
      o.textContent = g.isSingle
        ? "→ " + g.name + " (left as-is)"
        : "→ " + g.name + "." + (state.format === "png" ? "png" : "jpg");
      d.appendChild(o);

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
      l.textContent = "Left untouched (" + plan.loose.length + "): " +
        plan.loose.map(function (p) { return Core.shortName(p.relPath); }).slice(0, 12).join(", ") +
        (plan.loose.length > 12 ? " …" : "");
      box.appendChild(l);
    }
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

    var useFolder = $("destSelect").value === "folder";
    var dirHandle = null;
    if (useFolder) {
      try {
        dirHandle = state.destHandle || await Canvas.pickDestination();
        state.destHandle = dirHandle;
      } catch (e) {
        // User cancelled the picker: stay on downloads.
        $("destSelect").value = "download";
        $("destHint").textContent = "Folder not chosen — results will download instead.";
        useFolder = false;
      }
    }

    state.busy = true;
    $("runBtn").disabled = true;
    var resultCard = $("resultCard");
    var resultBox = $("result");
    resultCard.hidden = false;
    resultBox.innerHTML = "";
    var progress = document.createElement("div");
    progress.className = "progress";
    progress.textContent = "Starting…";
    resultBox.appendChild(progress);

    var written = 0, skipped = 0, failed = 0;

    for (var i = 0; i < plan.groups.length; i++) {
      var g = plan.groups[i];
      progress.textContent = "Stitching " + (i + 1) + " of " + plan.groups.length + " — " + g.label + "…";

      if (g.isSingle) {
        // A count of 1 (or a one-image folder) means: leave the page as-is.
        // Nothing to encode; we simply do not produce a new file for it.
        addResult(resultBox, g.name + ext, "left as-is", "skipped");
        skipped++;
        continue;
      }

      try {
        var out = await Canvas.stitchPages(g.pages, { mime: mime, quality: 1 });
        var filename = g.name + ext;

        if (useFolder && dirHandle) {
          await Canvas.writeInto(dirHandle, filename, out.blob);
          addResult(resultBox, filename, out.width + "×" + out.height + " — saved to folder", "done");
        } else {
          Canvas.downloadBlob(out.blob, filename);
          addResult(resultBox, filename, out.width + "×" + out.height + " — downloaded", "done");
        }
        written++;
      } catch (e) {
        addResult(resultBox, g.name + ext, "failed: " + e.message, "fail");
        failed++;
      }
    }

    progress.textContent = "Done. " + written + " stitched" +
      (skipped ? ", " + skipped + " left as-is" : "") +
      (failed ? ", " + failed + " failed" : "") + ".";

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
  // Wiring
  // ---------------------------------------------------------------------
  function init() {
    $("dirInput").addEventListener("change", onDirPicked);
    $("fileInput").addEventListener("change", onFilesPicked);

    document.querySelectorAll('input[name="mode"]').forEach(function (r) {
      r.addEventListener("change", refresh);
    });

    $("applyCounts").addEventListener("click", function () {
      try {
        state.counts = Core.parseCounts($("countsInput").value);
        $("arrayHint").textContent = state.counts.length
          ? "Will make " + state.counts.length + " part" + (state.counts.length === 1 ? "" : "s") +
            " from " + state.counts.reduce(function (a, b) { return a + b; }, 0) + " page(s)."
          : "Each number is how many pages go into the next image. A 1 leaves a page as-is.";
        $("arrayHint").className = "hint small";
      } catch (e) {
        state.counts = [];
        $("arrayHint").textContent = e.message;
        $("arrayHint").className = "hint small";
        $("arrayHint").style.color = "var(--err)";
      }
      refresh();
    });

    if (Canvas.canSaveToFolder()) {
      $("destFolderOpt").disabled = false;
      $("destHint").textContent = "“Choose a folder” asks for write access when you click Stitch.";
    } else {
      $("destSelect").disabled = false;
      $("destHint").textContent = "Your browser can’t write into a chosen folder — results download to Downloads.";
    }

    $("formatSelect").addEventListener("change", function () {
      state.format = $("formatSelect").value;
      renderPlan();
    });
    state.format = $("formatSelect").value;

    $("runBtn").addEventListener("click", run);
    $("clearBtn").addEventListener("click", function () {
      setFiles([]);
      $("resultCard").hidden = true;
      $("planCard").hidden = true;
      $("countsInput").value = "";
      state.counts = [];
      state.destHandle = null;
    });

    refresh();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  // Expose for headless testing.
  window.__stitchApp = { state: state, buildPlan: buildPlan, refresh: refresh };
})();
