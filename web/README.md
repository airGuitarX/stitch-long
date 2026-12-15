# Web version

Static files, no build step, no dependencies.

```
web/
  index.html        the page
  style.css         styling
  stitch-core.js    pure logic: sorting, grouping, partitioning, naming
  stitch-canvas.js  browser: decode, stitch, encode, save
  app.js            UI wiring
  test/             browser test suite
```

Open `index.html` directly, or serve it:

```bash
npm run serve      # http://localhost:8080
```

## Tests

The suite drives headless Chrome over the DevTools Protocol and checks the
real behaviour: grouping, array partitioning, output naming, canvas
dimensions, narrow-page centring, encoding, and — importantly — that **no
image data is ever sent over the network**.

```bash
npm test
```

Requires Google Chrome on macOS. The test reads fixture pages from
`.tmp-fixture/` in the repo root; create them first (see `README.md` at the
root for the layout) or point `FIXTURE_URL` at your own.

### Environment variables

| Variable | Purpose |
|---|---|
| `PAGE_URL` | Which page to test. Defaults to the local `file://` copy. |
| `FIXTURE_URL` | Where the test images are served from. Defaults to the local `.tmp-fixture/` folder. |

When testing a live deployment, the fixture must be **same-origin** with the
page — Chrome's Private Network Access rules block a public page from
fetching a `127.0.0.1` origin.

## Privacy

The page loads only its own HTML, CSS and JavaScript. Images are read from
disk by the browser, stitched on the local canvas, and saved back to disk. The
test suite asserts that zero requests leave the page's origin and that no
request uses POST or PUT.
