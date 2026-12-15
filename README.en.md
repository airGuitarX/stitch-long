# 多图拼条漫助手 (Stitch Long)

Turn paginated images (webpage screenshots, comic pages, scanned spreads) into **one long vertical image**. Input images are assumed to share the same size; narrower ones are centered with white padding.

The web UI is Chinese by default; use the switcher in the header for English. This file is the English version of the main README.

Two ways to group pages:

- **Folder mode** — each subfolder becomes one long image. Loose images in the root are left alone.
- **Array mode** — flat pages split by counts: `[1, 4, 4, 1]` over 10 pages gives *1 alone, 4 merged, 4 merged, 1 alone*. Counts apply as you type (Chinese commas such as `1，4，4，1` work too). Only images directly in the picked root are used; subfolders are ignored.

There is no single ambiguous total at the source picker. Each mode shows its own ready count next to the option: for 6 root images plus 13 in subfolders, folder mode reads "19 images ready to stitch" (recursive) and counts mode reads "6 images in the current folder ready to stitch" (subfolders excluded).

Output is packaged into `stitch-long.zip` for a single download by default; switch to individual downloads if you prefer.

Pressing Stitch shows a progress bar and completion banner **directly under the button** instead of in a card at the bottom of the page. The bar advances per group; when finished it is replaced by a green "All done" banner naming the output file, the image count and where it went. Once the browser has granted download permission, later runs download automatically without a system prompt — that banner is your confirmation that the work finished.

---

## About the "upload" prompt

There is **no server, no account, no cloud storage and no analytics**. Images stay on your computer.

- In Chrome / Edge, folder picking uses `showDirectoryPicker()`. The browser asks for local read access; it does not say "Upload N files to this site".
- In Safari / Firefox (or older browsers), the page falls back to a regular file input. Your browser may say "Upload N files to this site?" — that is the browser's wording for **read permission**, not a network upload. The page includes a blue notice explaining this.
- Still unsure? Turn off your Wi-Fi and use the page — it works offline. The test suite also asserts zero off-origin requests and zero POST/PUT uploads.

Chinese folder names and file names are supported.

---

## Use it on the web

Open the GitHub Pages URL, pick your source and press Stitch. Results land in your Downloads folder (or a folder you choose in Chrome/Edge). The Save-to picker opens immediately when you choose it — you won't be asked again when pressing Stitch.

The page is also plain static files — save the `web/` folder to your disk and open `index.html` to run it completely offline.

## Use it from the terminal

```bash
./stitch_long.py --root "/path/to/book"
```

Folder mode only. See `stitch/README.md` (Chinese) for details, or `--help`.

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
| Pick a source folder | ✅ (local read permission, no "upload" wording) | ✅ | ✅ |
| Stitch, JPEG / PNG | ✅ | ✅ | ✅ |
| Save into a folder you choose | ✅ | ❌ | ❌ |
| Pick individual files | ✅ | ✅ | ✅ |

Safari and Firefox download results to your Downloads folder instead of writing into a chosen folder. Mobile browsers can pick images but not folders.

---

## Tests

Playwright isn't needed: the repo ships **zero-dependency** tests that drive headless Chrome over the DevTools Protocol.

```bash
npm run test:unit    # pure-logic unit tests, no browser
npm test             # unit tests + 48 real-browser checks
```

The browser suite covers the Chinese default and language toggle, live counts editing and localized errors, immediate destination-folder picker, Chinese directory paths and grouping, canvas dimensions/centring/encoding, and — importantly — that **no image data is ever sent over the network**. Chrome is required; override its path with `CHROME_PATH=/path/to/chrome`. See `web/README.md` (Chinese) for details.

---

## Repository layout

```
web/
  index.html         the page (Chinese default, language switcher)
  style.css          styling
  i18n.js            translations and language detection
  stitch-core.js     pure logic: sorting, grouping, partitioning, naming
  stitch-canvas.js   browser: decode, stitch, encode, save, folder access
  app.js             UI wiring
  test/              unit + browser tests
stitch/
  stitch_long.py     the command-line version (Python + Pillow)
  README.md
```

`stitch-core.js` is dependency-free plain JavaScript, so it can be unit-tested in Node.

## Requirements for the CLI

```bash
python3 -m pip install pillow
```

## Privacy

The page loads only its own HTML, CSS and JavaScript. Images are read from disk by the browser, stitched on the local canvas, and saved to disk. No image data is ever sent over the network — you can verify this by turning off your Wi-Fi and using the page.
