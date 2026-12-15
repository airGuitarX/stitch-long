/*
 * test-core.mjs — zero-dependency unit tests for stitch-core.js.
 * Fast: no browser, no fixtures, no network.
 */
import assert from "node:assert/strict";
import Core from "../stitch-core.js";

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push([name, true]);
    console.log("PASS " + name);
  } catch (e) {
    results.push([name, false]);
    console.log("FAIL " + name + "  — " + e.message);
  }
}

function entry(relPath) {
  return { relPath, name: relPath.split("/").pop(), file: null };
}

test("natural sort puts p2 before p10 and ch2 before ch10", () => {
  assert.equal(Core.naturalCompare("p2.jpg", "p10.jpg") < 0, true);
  assert.equal(Core.naturalCompare("ch2.jpg", "ch10.jpg") < 0, true);
});

test("image detection accepts Chinese names, rejects hidden files", () => {
  assert.equal(Core.isImage("第 1 页.JPG"), true);
  assert.equal(Core.isImage(".hidden.png"), false);
  assert.equal(Core.isImage("notes.txt"), false);
});

test("folder grouping handles Chinese folder names and leaves loose pages alone", () => {
  const files = [
    entry("空气吉他/ch1/p2.jpg"),
    entry("空气吉他/ch1/p10.jpg"),
    entry("空气吉他/第2章/p1.png"),
    entry("空气吉他/cover.jpg"),
  ];
  const g = Core.groupByFolder(files);
  assert.equal(g.root, "空气吉他");
  assert.deepEqual(g.groups.map((x) => x.folder), ["ch1", "第2章"]);
  assert.deepEqual(g.groups[0].images.map((x) => Core.shortName(x.relPath)), ["p2.jpg", "p10.jpg"]);
  assert.deepEqual(g.loose.map((x) => x.name), ["cover.jpg"]);
});

test("hidden and underscore folders are skipped", () => {
  const g = Core.groupByFolder([
    entry("book/_notes/a.jpg"),
    entry("book/.thumbs/b.jpg"),
    entry("book/ch1/p1.jpg"),
  ]);
  assert.deepEqual(g.groups.map((x) => x.folder), ["ch1"]);
});

test("[1,4,4,1] partitions ten pages and names outputs from source stems", () => {
  const pages = Array.from({ length: 10 }, (_, i) => entry("book/p" + (i + 1) + ".jpg"));
  const parts = Core.partitionByArray(pages, [1, 4, 4, 1]);
  assert.deepEqual(parts.map((p) => p.count), [1, 4, 4, 1]);
  assert.equal(Core.outputStem(parts[1].pages), "p2p3p4p5");
  assert.equal(Core.outputStem(parts[2].pages), "p6p7p8p9");
});

test("array mode ignores images inside subfolders", () => {
  const rootPages = [entry("book/p1.jpg"), entry("book/p2.jpg")];
  const nested = [entry("book/ch1/p3.jpg"), entry("book/ch1/p4.jpg")];
  assert.equal(Core.isRootImage(rootPages[0]), true);
  assert.equal(Core.isRootImage(nested[0]), false);
  const parts = Core.partitionByArray(rootPages.concat(nested), [1, 1]);
  assert.deepEqual(parts.map((p) => Core.outputStem(p.pages)), ["p1", "p2"]);
});

test("countImages separates root images from subfolder images", () => {
  const files = [
    entry("x/p0.jpg"), entry("x/p10.jpg"),
    entry("x/New Folder With Items 4/a.jpg"),
    entry("x/New Folder With Items 4/b.jpg"),
    entry("x/New Folder With Items 4/c.jpg"),
    entry("x/notes.txt"),
  ];
  assert.deepEqual(Core.countImages(files), {
    files: 6, images: 5, root: 2, nested: 3,
  });
  assert.deepEqual(Core.countImages([entry("x/p0.jpg")]), {
    files: 1, images: 1, root: 1, nested: 0,
  });
});

test("mismatch carries a code and the observed page count", () => {
  try {
    Core.partitionByArray([entry("book/p1.jpg")], [2, 3]);
    assert.fail("expected a mismatch error");
  } catch (e) {
    assert.equal(e.code, "MISMATCH");
    assert.equal(e.sum, 5);
    assert.equal(e.pages, 1);
  }
});

test("parseCounts accepts brackets, spaces and Chinese commas", () => {
  assert.deepEqual(Core.parseCounts("[1, 4, 4, 1]"), [1, 4, 4, 1]);
  assert.deepEqual(Core.parseCounts("1，4、4，1"), [1, 4, 4, 1]);
  assert.deepEqual(Core.parseCounts("［2 3］"), [2, 3]);
});

test("parseCounts rejects zero, decimals and text with a stable code", () => {
  assert.deepEqual(Core.parseCounts(""), []);
  assert.throws(() => Core.parseCounts("1,0,2"), (e) => e.code === "TOO_SMALL");
  assert.throws(() => Core.parseCounts("1.5,2"), (e) => e.code === "NOT_WHOLE");
  assert.throws(() => Core.parseCounts("a,b"), (e) => e.code === "NOT_WHOLE");
});

test("parseCounts rejects malformed brackets and trailing junk", () => {
  const bad = [
    "[1,5]324234324",  // text after the closing bracket (screenshot case)
    "[1,2",            // unclosed bracket
    "1,2]",            // stray closing bracket
    "[[1,2]]",         // nested brackets
    "[1,2]extra",      // suffix
    "prefix[1,2]",     // prefix
    "[1,2][3,4]",      // two bracketed groups
    "1,,2",            // doubled separator
    "1,2,",            // trailing separator
    ",1,2",            // leading separator
    "[abc]",           // non-numeric inside brackets
  ];
  for (const input of bad) {
    assert.throws(() => Core.parseCounts(input),
      (e) => e.code === "INVALID_FORMAT" || e.code === "NOT_WHOLE",
      "expected " + JSON.stringify(input) + " to be rejected");
  }
  // The screenshot input must never be silently parsed into any counts.
  assert.throws(() => Core.parseCounts("[1,5]324234324"),
    (e) => e.code === "INVALID_FORMAT");
});

const failed = results.filter(([, ok]) => !ok);
console.log("\n" + (results.length - failed.length) + "/" + results.length + " unit tests passed");
if (failed.length) process.exit(1);
