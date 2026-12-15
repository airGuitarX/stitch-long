#!/usr/bin/env python3
"""
stitch_long.py — Stitch each subfolder of images into one long vertical image.

How it works
------------
Point it at a root folder whose subfolders each hold the pages of one group:

    book/                    <- --root
    ├── ch1/  p1,p2,p3
    ├── ch2/  p4,p5
    └── cover.jpg            <- loose images are left alone

Every subfolder containing images becomes one long image. Pages stack in
natural filename order (p2 before p10). Images sitting loose in the root are
never read, moved, or modified.

Output naming
-------------
The output is named after the pages that went into it. Stems are joined in
order, so a folder of p2.jpg + p3.jpg produces:

    p2p3.jpg

and p1..p4 produces p1p2p3p4.jpg. Output lands in the root folder itself.

Nothing is cropped. Every row of every source page is copied through, because
blank space in a page layout is usually deliberate (a panel that starts lower
on the page, a text column pushed to one side).

Usage
-----
    ./stitch_long.py --root "/path/to/book"
    ./stitch_long.py --root "/path/to/book" --only "ch1,ch3"
    ./stitch_long.py --root "/path/to/book" --lossless

(or `python3 stitch_long.py --root ...` if you prefer)

Options
-------
    --root        Folder whose subfolders are the groups. (required)
    --only        Only these subfolders, e.g. "ch1,ch3".
    --out         Output folder. Default: the root folder itself.
    --lossless    Write PNG instead of JPEG (pixel-exact, bigger files).
    --jpeg-quality 1-100 (default: 100, i.e. no visible loss)
    --resample    never|nearest|bilinear|bicubic|lanczos (default: never)
                  'never' leaves pixels untouched and centres narrower pages.
    --max-height  Split outputs taller than N pixels into _part1, _part2 ...
                  (0 = no limit). Default 0.
    --dry-run     Only print the plan, write nothing.
"""

import argparse
import re
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow is required.  Install it with:  python3 -m pip install pillow")

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff", ".gif"}


# --------------------------------------------------------------------------
# 1. Discovery
# --------------------------------------------------------------------------
def natural_key(path: Path):
    """Sort key that understands embedded numbers: p2 < p10, ch2 < ch10."""
    parts = re.split(r"(\d+)", path.name.lower())
    return [int(p) if p.isdigit() else p for p in parts]


def find_group_folders(root: Path, only=None):
    """
    Return (folder, [image files]) for every immediate subfolder holding images,
    in natural folder order. Folders starting with '.' or '_' are skipped.
    """
    if not root.is_dir():
        sys.exit(f"Root folder not found: {root}")

    folders = []
    for d in sorted(root.iterdir(), key=natural_key):
        if not d.is_dir() or d.name.startswith((".", "_")):
            continue
        if only and d.name not in only:
            continue
        imgs = [f for f in d.iterdir()
                if f.is_file() and f.suffix.lower() in IMAGE_EXTS
                and not f.name.startswith(".")]
        if imgs:
            folders.append((d, sorted(imgs, key=natural_key)))

    if not folders:
        hint = f" (filter: {', '.join(only)})" if only else ""
        sys.exit(f"No subfolder with images found under {root}{hint}")

    return folders


def loose_images(root: Path):
    """Images sitting directly in the root. These are never touched."""
    return sorted(
        [f for f in root.iterdir()
         if f.is_file() and f.suffix.lower() in IMAGE_EXTS and not f.name.startswith(".")],
        key=natural_key,
    )


def output_stem(page_paths):
    """
    Build the output filename stem from the merged page names.

    p2.jpg + p3.jpg            -> "p2p3"
    p1.jpg ... p4.jpg          -> "p1p2p3p4"
    page_02.jpg + page_03.jpg  -> "page_02page_03"
    """
    return "".join(p.stem for p in page_paths)


# --------------------------------------------------------------------------
# 2. Stitching
# --------------------------------------------------------------------------
def stitch_group(page_paths, out_base: Path, quality: int, max_height: int,
                 resample: str = "never", lossless: bool = False):
    """
    Stack the given pages vertically and save. Returns the files written.

    Pure copy-paste: no cropping, no sharpening. The only place quality could
    be affected is the output encoder, which is conservative:
      * JPEG -> quality=100, subsampling=0 (4:4:4, no chroma loss).
      * --lossless -> PNG, mathematically exact.
    """
    opened = []
    try:
        for p in page_paths:
            im = Image.open(p)
            im.load()
            if im.mode not in ("RGB", "L", "RGBA"):
                im = im.convert("RGB")
            opened.append(im)

        # Match every page to the width of the widest page in this group.
        target_w = max(im.width for im in opened)
        prepared = []
        for im in opened:
            if im.width != target_w and resample != "never":
                new_h = round(im.height * target_w / im.width)
                kernel = {"nearest": Image.NEAREST, "bilinear": Image.BILINEAR,
                          "bicubic": Image.BICUBIC, "lanczos": Image.LANCZOS}[resample]
                im = im.resize((target_w, new_h), kernel)
            prepared.append(im)

        total_h = sum(im.height for im in prepared)

        written = []
        if max_height and total_h > max_height:
            # Split into chunks that each stay under max_height.
            chunks, current, current_h = [], [], 0
            for im in prepared:
                if current and current_h + im.height > max_height:
                    chunks.append(current)
                    current, current_h = [], 0
                current.append(im)
                current_h += im.height
            if current:
                chunks.append(current)
            for idx, chunk in enumerate(chunks, start=1):
                path = out_base.with_name(f"{out_base.stem}_part{idx}{out_base.suffix}")
                _save(chunk, path, quality, lossless)
                written.append(path)
        else:
            _save(prepared, out_base, quality, lossless)
            written.append(out_base)
        return written
    finally:
        for im in opened:
            try:
                im.close()
            except Exception:
                pass


def _save(images, path: Path, quality: int, lossless: bool = False):
    w = max(im.width for im in images)
    h = sum(im.height for im in images)

    mode = "L" if all(im.mode == "L" for im in images) else "RGB"
    canvas = Image.new(mode, (w, h), 255 if mode == "L" else "white")

    y = 0
    for im in images:
        # Centre narrower pages rather than hugging the left edge.
        canvas.paste(im, ((w - im.width) // 2, y))
        y += im.height

    path.parent.mkdir(parents=True, exist_ok=True)
    if lossless:
        if path.suffix.lower() != ".png":
            path = path.with_suffix(".png")
        canvas.save(path, format="PNG", compress_level=6)
    elif path.suffix.lower() in {".jpg", ".jpeg"}:
        canvas.save(path, format="JPEG", quality=quality, subsampling=0,
                    optimize=False, dct_method="float")
    else:
        canvas.save(path, format="PNG", compress_level=6)


# --------------------------------------------------------------------------
# 3. Main
# --------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(
        description="Stitch each subfolder of images into one long vertical image.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__.split("Usage")[-1],
    )
    ap.add_argument("--root", required=True,
                    help="Folder whose subfolders each hold one group of pages.")
    ap.add_argument("--only", default=None,
                    help="Only these subfolders, e.g. 'ch1,ch3'.")
    ap.add_argument("--out", default=None,
                    help="Output folder. Default: the root folder itself.")
    ap.add_argument("--jpeg-quality", type=int, default=100,
                    help="JPEG quality 1-100 (default: 100 = no visible loss).")
    ap.add_argument("--lossless", action="store_true",
                    help="Write PNG instead of JPEG (mathematically lossless).")
    ap.add_argument("--resample", default="never",
                    choices=["never", "nearest", "bilinear", "bicubic", "lanczos"],
                    help="How to fit narrower pages to the target width. "
                         "'never' (default) leaves pixels untouched and centres them.")
    ap.add_argument("--max-height", type=int, default=0,
                    help="Split outputs taller than N pixels into _part1, _part2 ... (0 = off).")
    ap.add_argument("--dry-run", action="store_true",
                    help="Print the plan without writing any files.")
    args = ap.parse_args()

    root = Path(args.root).expanduser().resolve()
    only = [s.strip() for s in args.only.split(",")] if args.only else None
    folders = find_group_folders(root, only)
    out_dir = Path(args.out).expanduser().resolve() if args.out else root
    ext = ".png" if args.lossless else ".jpg"

    loose = loose_images(root)

    print(f"Root   : {root}")
    print(f"Groups : {len(folders)} subfolder(s)")
    print(f"Encoder: {'PNG (lossless)' if args.lossless else f'JPEG q{args.jpeg_quality}, 4:4:4'}")
    print(f"Resize : {args.resample}")
    print(f"Output : {out_dir}")
    print("-" * 68)

    written_any = []
    for gi, (folder, imgs) in enumerate(folders, start=1):
        print(f"group {gi}: {folder.name}/  ({len(imgs)} image"
              f"{'s' if len(imgs) != 1 else ''})")
        if len(imgs) == 1:
            print("    ! only one image here - nothing to merge, skipped")
            continue
        if args.dry_run:
            print(f"    -> {output_stem(imgs)}{ext}")
            for f in imgs:
                print(f"         {f.name}")
            continue

        out_base = out_dir / f"{output_stem(imgs)}{ext}"
        for w in stitch_group(imgs, out_base,
                              quality=args.jpeg_quality,
                              max_height=args.max_height,
                              resample=args.resample,
                              lossless=args.lossless):
            im = Image.open(w)
            print(f"    -> {w.name}   {im.width}x{im.height}")
            im.close()
            written_any.append(w)

    if loose:
        print("-" * 68)
        print(f"Left untouched at root ({len(loose)} image"
              f"{'s' if len(loose) != 1 else ''}): "
              + ", ".join(f.name for f in loose[:10])
              + (" ..." if len(loose) > 10 else ""))

    if args.dry_run:
        print("\n(dry run - nothing written)")
    else:
        print("-" * 68)
        print(f"Done. {len(written_any)} file(s) written to {out_dir}")


if __name__ == "__main__":
    main()
