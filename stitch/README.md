# stitch_long — 把每个子文件夹的图片拼成一张长图

把分页图片（网页截图 / 漫画页）按**文件夹分组**拼成长图。
一个子文件夹 = 一张长图。**不裁剪、不缩放、不损失画质。**

---

## 快速开始

```bash
./stitch_long.py --root "/path/to/book"
```

或者：

```bash
python3 stitch_long.py --root "/path/to/book"
```

---

## 目录结构

```
book/                    ← --root 指向这里
├── ch1/                 ← 第 1 组
│   ├── p1.jpg
│   ├── p2.jpg
│   ├── p3.jpg
│   └── p4.jpg
├── ch2/                 ← 第 2 组
│   ├── p5.jpg
│   └── p6.jpg
├── cover.jpg            ← 散图：原样不动
└── notes.jpg            ← 散图：原样不动
```

跑完：

```
book/
├── ch1/
├── ch2/
├── cover.jpg            ← 没动
├── notes.jpg            ← 没动
├── p1p2p3p4.jpg         ← ch1 的长图（按图片名命名）
└── p5p6.jpg             ← ch2 的长图
```

---

## 输出命名：用合并的图片名

输出文件名 = **组内图片文件名（去掉扩展名）按顺序拼接**。

| 组内图片 | 输出文件名 |
|---|---|
| `p2.jpg` + `p3.jpg` | **`p2p3.jpg`** |
| `p1.jpg` ~ `p4.jpg` | **`p1p2p3p4.jpg`** |
| `p11.jpg` + `p12.jpg` | **`p11p12.jpg`** |
| `page_02.jpg` + `page_03.jpg` | **`page_02page_03.jpg`** |

加了 `--lossless` 就是 `.png`，加了 `--max-height` 拆分就是 `p1p2p3p4_part1.jpg`。

---

## 规则

- 每个**含图片的子文件夹** = 一组 = 一张长图
- 组内按**文件名自然顺序**堆叠（`p2` 在 `p10` 之前，`ch2` 在 `ch10` 之前）
- **根目录下的散图完全不动** —— 不读取、不移动、不修改
- 输出**默认写在 root 文件夹里**
- 子文件夹只有 1 张图 → 跳过并提示（没什么可合并的）
- 名字以 `.` 或 `_` 开头的文件夹被忽略（适合放 `__notes`）

## 只处理部分组

```bash
./stitch_long.py --root "/path/to/book" --only "ch1,ch3"
```

---

## 不裁剪

**默认完全不裁**，每一页的每一行都原样拼进去。

这是刻意的：分页图里的大片留白经常是**版式设计的一部分** —— 某个画格故意在页面
偏下的位置开始、竖排文字故意靠右对齐。自动裁白边会把这些真实内容切掉。

---

## 画质

拼接本身是**纯复制粘贴** —— 每个源像素原样落到画布上，不缩放、不锐化、不裁剪。
可能影响画质的地方只有输出编码，这里做了保守处理：

默认 **JPEG quality=100 + 4:4:4 无色度抽样**（`subsampling=0`）+ float DCT。
没有色度抽样就不会有色彩溢出。

| 模式 | 实测差异（0–255 标度） |
|---|---|
| 默认 JPEG q100, 4:4:4 | max diff 1 / mean 0.0012 |
| `--lossless` PNG | **max diff 0，字节完全一致** |

要数学意义上的完全无损：

```bash
./stitch_long.py --root "/path/to/book" --lossless
```

### 宽度不一致的页面

默认**不缩放**，窄页**居中**放在画布上，两边留白 —— 不会引入重采样模糊。

想拉满宽度加 `--resample bicubic`（默认 `never`）。

---

## 常用参数

| 参数 | 说明 |
|---|---|
| `--root` | 根目录，其子文件夹就是各组（必填） |
| `--only` | 只处理这些子文件夹，如 `"ch1,ch3"` |
| `--out` | 输出目录，默认就是 `--root` 本身 |
| `--lossless` | 输出 PNG（完全无损） |
| `--jpeg-quality` | JPEG 质量，默认 **100** |
| `--resample` | `never`(默认) / `nearest` / `bilinear` / `bicubic` / `lanczos` |
| `--max-height N` | 超过 N 像素高的长图拆成 `_part1, _part2…`（0 = 不拆） |
| `--dry-run` | 只打印计划，不写文件 |

---

## 依赖

```bash
python3 -m pip install pillow
```

已在你机器上装好了。

---

## 已验证

`空气吉他-TFA web再录/x/`，4 个组 + 6 张散图：

| 组 | 内容 | 输出 | 尺寸 |
|---|---|---|---|
| `New Folder With Items/` | p1-p4 | `p1p2p3p4.jpg` | 1748×9920 = 4×2480 |
| `New Folder With Items 2/` | p5-p9 | `p5p6p7p8p9.jpg` | 1748×12400 = 5×2480 |
| `New Folder With Items 3/` | p11,p12 | `p11p12.jpg` | 1748×4960 = 2×2480 |
| `New Folder With Items 4/` | p15,p16 | `p15p16.jpg` | 1748×4960 = 2×2480 |

- 散图 `p0, p10, p13, p14, p19, p20` 原样留在根目录，未被读取/移动
- 输出高度**正好 = 页数 × 2480**，每行都保留，无裁剪
- 逐页比对：每页都落在精确行偏移上，max diff 1（仅 JPEG 取整）
- `--lossless`：max diff 0，字节完全一致
