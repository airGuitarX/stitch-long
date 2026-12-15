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
        var err = new Error("Could not decode " + file.name);
        err.code = "DECODE";
        err.name2 = file.name;
        reject(err);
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

    if (targetW === 0 || totalH === 0) {
      var empty = new Error("Empty canvas");
      empty.code = "EMPTY_CANVAS";
      throw empty;
    }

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
        if (b) resolve(b);
        else {
          var err = new Error("Encoding failed");
          err.code = "ENCODE";
          reject(err);
        }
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

  /**
   * True when the File System Access API is usable here (Chrome / Edge,
   * top-level browsing context). Embedded preview panels are iframes, where
   * the API is blocked — those fall back to the regular file input.
   */
  function canPickFolder() {
    try {
      return typeof window.showDirectoryPicker === "function" && window.self === window.top;
    } catch (e) {
      return false;
    }
  }

  /** True when the File System Access API can write to a chosen folder. */
  function canSaveToFolder() { return canPickFolder(); }

  /**
   * Pick a source folder with showDirectoryPicker instead of <input webkitdirectory>.
   * Chrome's file input says "Upload N files to this site?" which suggests a network
   * upload; the directory picker asks for local read access instead.
   * Returns [{ file, relPath, name }] with relPath rooted at the picked folder's name,
   * matching the layout produced by the webkitRelativePath fallback.
   */
  async function pickSourceDirectory() {
    if (!canPickFolder()) throw new Error("showDirectoryPicker unavailable");
    var handle = await window.showDirectoryPicker({ mode: "read" });
    var entries = [];

    async function* children(dir) {
      if (typeof dir.entries === "function") {
        for await (var pair of dir.entries()) yield { name: pair[0], handle: pair[1] };
      } else {
        for await (var h of dir.values()) yield { name: h.name, handle: h };
      }
    }

    async function walk(dir, prefix, depth) {
      if (depth > 12) return;
      for await (var child of children(dir)) {
        var name = child.name;
        if (name.charAt(0) === "." || name.charAt(0) === "_") continue;
        var rel = prefix ? prefix + "/" + name : handle.name + "/" + name;
        if (child.handle.kind === "directory") {
          await walk(child.handle, rel, depth + 1);
        } else if (child.handle.kind === "file" && Core.isImage(name)) {
          entries.push({ file: await child.handle.getFile(), relPath: rel, name: name });
        }
      }
    }

    await walk(handle, "", 0);
    return entries;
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

  // ---------------------------------------------------------------------
  // ZIP packaging (store-only, no dependency)
  // Images are already compressed, so storing them without re-compressing
  // is fast and keeps them byte-for-byte identical to the stitched output.
  // ---------------------------------------------------------------------
  var CRC_TABLE = (function () {
    var table = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function dosTime(d) {
    return (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  }

  function dosDate(d) {
    var year = Math.max(1980, d.getFullYear());
    return ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  }

  /**
   * Build a ZIP Blob from [{ name, blob }]. Uses method 0 (store) and UTF-8
   * filenames (general purpose bit 11), so Chinese names work.
   */
  async function makeZip(files) {
    var encoder = new TextEncoder();
    var now = new Date();
    var time = dosTime(now), date = dosDate(now);
    var parts = [], central = [], offset = 0;

    for (var i = 0; i < files.length; i++) {
      var nameBytes = encoder.encode(files[i].name);
      var data = new Uint8Array(await files[i].blob.arrayBuffer());
      var crc = crc32(data);

      var local = new Uint8Array(30 + nameBytes.length);
      var lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8 filenames
      lv.setUint16(8, 0, true);      // store
      lv.setUint16(10, time, true);
      lv.setUint16(12, date, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);
      parts.push(local, data);

      var cd = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, time, true);
      cv.setUint16(14, date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      central.push(cd);

      offset += local.length + data.length;
    }

    var cdSize = central.reduce(function (a, b) { return a + b.length; }, 0);
    var end = new Uint8Array(22);
    var ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob(parts.concat(central, [end]), { type: "application/zip" });
  }

  root.StitchCanvas = {
    loadImage: loadImage,
    stitchPages: stitchPages,
    downloadBlob: downloadBlob,
    canPickFolder: canPickFolder,
    pickSourceDirectory: pickSourceDirectory,
    canSaveToFolder: canSaveToFolder,
    pickDestination: pickDestination,
    writeInto: writeInto,
    makeZip: makeZip,
  };
})(typeof window !== "undefined" ? window : globalThis);
