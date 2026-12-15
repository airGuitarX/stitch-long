# Stitch Long

Turn paginated images (webpage screenshots, comic pages, scanned spreads) into **one long vertical image**.

Two ways to group pages:

- **Folder mode** — each subfolder becomes one long image. Loose images in the root are left alone.
- **Array mode** — flat pages split by counts: `[1, 4, 4, 1]` over 10 pages gives *1 alone, 4 merged, 4 merged, 1 alone*.

**Nothing is uploaded.** There is no server, no account, no analytics. The page is a static file that runs entirely in your browser — your images never leave your computer.

---

## Use it on the web

Open the GitHub Pages URL, pick your folder, press Stitch. Results land in your Downloads folder (or a folder you choose, in Chrome/Edge).

The page is also plain static files — save the `web/` folder to your disk and open `index.html` to run it completely offline.

## Use it from the terminal

```bash
./stitch_long.py --root "/path/to/book"
```

Folder mode only. See `stitch/README.md` for details, or `--help`.

---

## Rules

- **Nothing is cropped.** Every row of every source page is copied through. Blank space in a page layout is usually deliberate — a panel that starts lower down, a text column pushed to one side — so auto-trimming would cut real content.
- **Nothing is rescaled.** Narrower pages are centred on a white canvas at their original size. Nothing is upscaled or sharpened.
- Pages stack in **natural filename order**: `p2` before `p10`, `ch2` before `ch10`.
- Output is **named after the pages that went into it**: `p2.jpg` + `p3.jpg` → `p2p3.jpg`.

## Quality

Stitching is pure copy-paste — every source pixel lands on the canvas unchanged.

| Output | Result |
|---|---|
| JPEG quality 100 | Visually identical to the source. Browser encoding may differ by a value or two from Pillow's encoder. |
| PNG | **Pixel-exact.** Lossless, but larger files. |

## Browser support

| Feature | Chrome / Edge | Safari | Firefox |
|---|---|---|---|
| Pick a folder | ✅ | ✅ | ✅ |
| Stitch, JPEG / PNG | ✅ | ✅ | ✅ |
| Save into a folder you choose | ✅ | ❌ | ❌ |
| Pick individual files | ✅ | ✅ | ✅ |

Safari and Firefox download results to your Downloads folder instead of writing into a chosen folder. Mobile browsers can pick images but not folders.

---

## Repository layout

```
web/
  index.html        the page
  style.css         styling
  stitch-core.js    pure logic: sorting, grouping, partitioning, naming
  stitch-canvas.js  browser: decode, stitch, encode, save
  app.js            UI wiring
stitch/
  stitch_long.py    the command-line version (Python + Pillow)
  README.md
```

`stitch-core.js` is dependency-free plain JavaScript, so it can be unit-tested in Node.

## Requirements for the CLI

```bash
python3 -m pip install pillow
```

## Privacy

The page loads only its own HTML, CSS and JavaScript. Images are read from disk by the browser, stitched on the local canvas, and saved to disk. No image data is ever sent over the network — you can verify this by turning off your Wi-Fi and using the page; it still works.
