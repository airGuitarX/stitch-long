/*
 * stitch-core.js — pure logic, no DOM.
 *
 * Mirrors stitch_long.py's discovery rules:
 *   - natural sort (p2 before p10)
 *   - folder mode: every immediate subfolder with images = one group
 *   - array mode:  run-length partition, e.g. [1,4,4,1] over 10 pages
 *   - output name = source stems joined in order (p2.jpg + p3.jpg -> p2p3)
 *
 * Exposed on window.StitchCore and module.exports so Node can test it.
 */
(function (root) {
  "use strict";

  var IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif", ".tif", ".tiff"];

  function extOf(name) {
    var i = name.lastIndexOf(".");
    return i < 0 ? "" : name.slice(i).toLowerCase();
  }

  function stemOf(name) {
    var i = name.lastIndexOf(".");
    return i < 0 ? name : name.slice(0, i);
  }

  function isImage(name) {
    return IMAGE_EXTS.indexOf(extOf(name)) >= 0 && name.charAt(0) !== ".";
  }

  /**
   * True for an image directly inside the picked root (or picked as a loose
   * file). Images inside subfolders are false — array mode uses only these.
   * relPath examples:
   *   "p1.jpg"              -> true (individual file picker)
   *   "book/p1.jpg"         -> true (folder picker, root level)
   *   "book/ch1/p1.jpg"     -> false (inside a subfolder)
   */
  function isRootImage(entry) {
    if (!entry) return false;
    var relPath = entry.relPath || entry.name || "";
    var rel = splitRel(relPath);
    if (!isImage(rel.name)) return false;
    return rel.parts.length <= 1;
  }

  /**
   * Count images by scope, so the UI can explain why the header number
   * (all images read) differs from the array-mode number (root images only).
   */
  function countImages(files) {
    var list = files || [];
    var root = 0, nested = 0;
    list.forEach(function (f) {
      if (isRootImage(f)) root++;
      else if (isImage(f.name)) nested++;
    });
    return { files: list.length, images: root + nested, root: root, nested: nested };
  }

  /** Natural sort key: p2 < p10, ch2 < ch10. */
  function naturalCompare(a, b) {
    var pa = String(a).toLowerCase().split(/(\d+)/);
    var pb = String(b).toLowerCase().split(/(\d+)/);
    var n = Math.min(pa.length, pb.length);
    for (var i = 0; i < n; i++) {
      var x = pa[i], y = pb[i];
      if (x === y) continue;
      var xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
      if (xn && yn) {
        var d = parseInt(x, 10) - parseInt(y, 10);
        if (d !== 0) return d;
      } else {
        return x < y ? -1 : 1;
      }
    }
    return pa.length - pb.length;
  }

  /**
   * Relative path of a file from a folder picker, e.g. "book/ch1/p1.jpg".
   * Returns { dir, name, parts } — parts is the path split by "/".
   */
  function splitRel(relPath) {
    var parts = String(relPath).split("/").filter(function (s) { return s !== ""; });
    var name = parts.pop() || "";
    return { parts: parts, dir: parts.join("/"), name: name };
  }

  /**
   * Folder mode. `files` is [{ relPath, name, file }] from the picker.
   * The first path segment is the root the user picked; the next segment is
   * the group folder. Files directly in the root are loose and untouched.
   *
   * Returns { root, groups: [{ folder, images: [entry...] }], loose: [entry...] }
   */
  function groupByFolder(files, only) {
    var rootName = "";
    var groups = {};
    var loose = [];
    var first = true;

    files.forEach(function (f) {
      var rel = splitRel(f.relPath);
      if (first) { rootName = rel.parts[0] || ""; first = false; }
      var relParts = rel.parts.slice(1); // drop the picked root

      if (relParts.length === 0) {
        if (isImage(rel.name)) loose.push(f);
        return;
      }
      var folder = relParts[0];
      if (folder.charAt(0) === "." || folder.charAt(0) === "_") return;
      if (only && only.indexOf(folder) < 0) return;
      if (!isImage(rel.name)) return;
      if (!groups[folder]) groups[folder] = [];
      groups[folder].push(f);
    });

    var list = Object.keys(groups).sort(naturalCompare).map(function (folder) {
      return {
        folder: folder,
        images: groups[folder].sort(function (a, b) {
          return naturalCompare(shortName(a.relPath), shortName(b.relPath));
        }),
      };
    });

    return { root: rootName, groups: list, loose: loose.sort(function (a, b) {
      return naturalCompare(shortName(a.relPath), shortName(b.relPath));
    }) };
  }

  function shortName(relPath) {
    var p = String(relPath).split("/");
    return p[p.length - 1];
  }

  /**
   * Array mode: partition a flat list of pages using run lengths.
   * Only images directly in the picked root are used; subfolders are ignored.
   *
   *   [1,4,4,1] over 10 pages -> [1] [2,3,4,5] [6,7,8,9] [10]
   *
   * Throws on a length mismatch so the caller can show the error.
   * Returns [{ count, pages: [entry...] }] where count=1 means "leave as-is".
   */
  function partitionByArray(files, counts) {
    var pages = files.filter(isRootImage)
      .sort(function (a, b) { return naturalCompare(shortName(a.relPath), shortName(b.relPath)); });

    var sum = counts.reduce(function (a, b) { return a + b; }, 0);
    if (sum !== pages.length) {
      var err = new Error(
        "Spec sums to " + sum + " but found " + pages.length +
        " page" + (pages.length === 1 ? "" : "s") + "."
      );
      err.code = "MISMATCH";
      err.sum = sum;
      err.pages = pages.length;
      err.message2 = { sum: sum, pages: pages.length };
      throw err;
    }

    var out = [];
    var idx = 0;
    counts.forEach(function (c) {
      out.push({ count: c, pages: pages.slice(idx, idx + c) });
      idx += c;
    });
    return out;
  }

  /** Output filename stem: stems joined in order. p2.jpg + p3.jpg -> p2p3 */
  function outputStem(pages) {
    return pages.map(function (p) { return stemOf(shortName(p.relPath)); }).join("");
  }

  /**
   * Parse "[1, 4, 4, 1]", "1,4,4,1" or the Chinese "1，4，4，1" into
   * [1,4,4,1]. Throws on bad input. Full-width brackets are accepted too.
   * A bracket pair, when present, must wrap the whole expression; stray or
   * unmatched brackets and text after the closing bracket are rejected.
   */
  function parseCounts(text) {
    var original = String(text).trim();
    var s = original;
    if (!s) return [];

    function invalidFormat() {
      var e = new Error("Invalid count format: " + original);
      e.code = "INVALID_FORMAT";
      e.value = original;
      return e;
    }

    // Allow exactly one matched bracket pair wrapping the whole expression.
    var open = s.charAt(0), close = s.charAt(s.length - 1);
    var bracketed = (open === "[" && close === "]") ||
                    (open === "\uFF3B" && close === "\uFF3D");
    if (bracketed) s = s.slice(1, -1).trim();

    // Any bracket left inside means mismatched/nested/extra brackets.
    if (/[\[\]\uFF3B\uFF3D]/.test(s)) throw invalidFormat();
    if (!s) throw invalidFormat();

    // Split on commas (ASCII / Chinese / enumeration). An empty comma
    // segment means a leading, trailing or doubled separator.
    var commaParts = s.split(/[,\uFF0C\u3001]/);
    if (commaParts.some(function (x) { return x.trim() === ""; })) throw invalidFormat();

    // Whitespace is also accepted as a separator between numbers.
    var parts = [];
    commaParts.forEach(function (chunk) {
      chunk.trim().split(/\s+/).forEach(function (tok) {
        if (tok !== "") parts.push(tok);
      });
    });

    var out = parts.map(function (x) {
      if (!/^\d+$/.test(x)) {
        var bad = new Error("Not a whole number: " + x);
        bad.code = "NOT_WHOLE";
        bad.value = x;
        throw bad;
      }
      var n = parseInt(x, 10);
      if (n < 1) {
        var small = new Error("Counts must be at least 1 (got " + n + ")");
        small.code = "TOO_SMALL";
        small.value = n;
        throw small;
      }
      return n;
    });
    return out;
  }

  var api = {
    IMAGE_EXTS: IMAGE_EXTS,
    extOf: extOf,
    stemOf: stemOf,
    isImage: isImage,
    isRootImage: isRootImage,
    countImages: countImages,
    naturalCompare: naturalCompare,
    splitRel: splitRel,
    groupByFolder: groupByFolder,
    partitionByArray: partitionByArray,
    outputStem: outputStem,
    parseCounts: parseCounts,
    shortName: shortName,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.StitchCore = api;
})(typeof window !== "undefined" ? window : globalThis);
