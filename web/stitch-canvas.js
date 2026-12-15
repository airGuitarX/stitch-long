/*
 * stitch-canvas.js — browser-only: decode, stitch, encode, save.
 *
 * Pure copy-paste: no cropping, no resampling of the source pixels.
 * Narrower pages are centred on a white canvas, same as the Python tool.
 */
(function (root) {
  "use strict";

  var Core = root.StitchCore;

  /** Decode a File into an HTMLImageElement (or ImageBitmap). */
  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("Could not decode " + file.name));
      };
      img.src = url;
    });
  }

  /**
   * Stack the given entries vertically and encode.
   *
   * entries: [{ file, relPath }]
   * opts: { mime: "image/jpeg" | "image/png", quality: 0..1 }
   *
   * Returns { blob, width, height }.
   */
  async function stitchPages(entries, opts) {
    opts = opts || {};
    var mime = opts.mime || "image/jpeg";
    var quality = opts.quality == null ? 1 : opts.quality;

    var imgs = [];
    for (var i = 0; i < entries.length; i++) {
      imgs.push(await loadImage(entries[i].file));
    }

    var targetW = 0;
    imgs.forEach(function (im) { targetW = Math.max(targetW, im.naturalWidth); });
    var totalH = imgs.reduce(function (s, im) { return s + im.naturalHeight; }, 0);

    if (targetW === 0 || totalH === 0) throw new Error("Empty canvas");

    var canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = totalH;
    var ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, totalH);

    var y = 0;
    imgs.forEach(function (im) {
      // Centre narrower pages; never upscale.
      var x = Math.floor((targetW - im.naturalWidth) / 2);
      ctx.drawImage(im, x, y);
      y += im.naturalHeight;
    });

    var blob = await new Promise(function (resolve, reject) {
      canvas.toBlob(function (b) {
        if (b) resolve(b); else reject(new Error("Encoding failed"));
      }, mime, mime === "image/png" ? undefined : quality);
    });

    // Free the big backing store promptly.
    canvas.width = 0;
    canvas.height = 0;

    return { blob: blob, width: targetW, height: totalH };
  }

  /** Save a Blob via the browser download mechanism. */
  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Give the browser a tick to start the download before revoking.
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  /** True when the File System Access API can write to a chosen folder. */
  function canSaveToFolder() {
    return typeof window.showDirectoryPicker === "function";
  }

  /** Ask the user for a destination folder. Returns a FileSystemDirectoryHandle. */
  async function pickDestination() {
    return window.showDirectoryPicker({ mode: "readwrite" });
  }

  /** Write a Blob into a directory handle. */
  async function writeInto(dirHandle, filename, blob) {
    var fh = await dirHandle.getFileHandle(filename, { create: true });
    var w = await fh.createWritable();
    await w.write(blob);
    await w.close();
  }

  root.StitchCanvas = {
    loadImage: loadImage,
    stitchPages: stitchPages,
    downloadBlob: downloadBlob,
    canSaveToFolder: canSaveToFolder,
    pickDestination: pickDestination,
    writeInto: writeInto,
  };
})(typeof window !== "undefined" ? window : globalThis);
