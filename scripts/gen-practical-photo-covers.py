#!/usr/bin/env python3
"""实用英语 196 门封面的「网络实拍」桶（33 门）合成器。

照片来源：Pexels（可商用、无需署名），按子类分配；标题用真字体叠图，
12 种版式 × 6 种配色与 AI 桶同规则（FNV-1a 哈希选型），保证整批风格分布一致。

输出：public/images/courses/<courseId>.webp（1440×960, q82）
用法：python3 scripts/gen-practical-photo-covers.py
"""
import json, os, glob
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 1440, 960
FONT = os.path.join(ROOT, "brand/web-logo/tools/fonts/ZCOOLKuaiLe-Regular.ttf")
STATE = os.path.join(ROOT, ".covers-build/practical-batch-state.json")
PHOTO_DIR = os.path.join(ROOT, ".covers-build/practical-batch-photos")
OUT_DIR = os.path.join(ROOT, "public/images/courses")

SUBCAT_MAIN = {
    "movies_stories": "影视英语", "classic_textbooks": "经典教材", "grammar_vocab": "语法词汇",
    "listening_speaking": "听说训练", "daily_oral": "日常口语", "business_career": "商务职场",
    "travel_english": "旅行英语",
}

PHOTO_POOL = {
    "travel_english": ["airport-32176084", "airport-entrance-38642907", "airport-silhouette-34118507",
                       "corridor-2305097", "street-34304248", "metro-33750074"],
    "business_career": ["office-36714213", "office-meeting-29284301", "cafe-19356477"],
    "movies_stories": ["seats-7991180", "cafe-19356477", "metro-33750074"],
}

COLORS = [
    ((255, 255, 255), (10, 22, 40)),   # 白字深蓝描边
    ((255, 150, 40), (10, 22, 40)),    # 亮橙深蓝描边
    ((18, 40, 90), None),              # 深蓝平涂
    ((255, 248, 230), (20, 80, 50)),   # 奶油白绿描边
    ((255, 120, 160), (255, 255, 255)),# 橙粉白描边
    ((255, 220, 40), (0, 0, 0)),       # 亮黄黑描边
]

def fnv32(s: str) -> int:
    x = 0x811c9dc5
    for ch in s.encode("utf-8"):
        x = ((x ^ ch) * 0x01000193) & 0xFFFFFFFF
    return x

def cover_crop(im, w, h):
    s = max(w / im.width, h / im.height)
    im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    return im.crop(((im.width - w) // 2, (im.height - h) // 2, (im.width + w) // 2, (im.height + h) // 2))

def fit_font(text, max_w, start=220, min_size=60):
    size = start
    while size > min_size:
        f = ImageFont.truetype(FONT, size)
        bb = ImageDraw.Draw(Image.new("L", (10, 10))).textbbox((0, 0), text, font=f)
        if bb[2] - bb[0] <= max_w:
            return f
        size -= 4
    return ImageFont.truetype(FONT, min_size)

def text_layer(text, fill, stroke, stroke_w, font):
    bb = ImageDraw.Draw(Image.new("L", (10, 10))).textbbox((0, 0), text, font=font, stroke_width=stroke_w)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    layer = Image.new("RGBA", (tw + 8, th + 8), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.text((4 - bb[0], 4 - bb[1]), text, font=font, fill=fill,
           stroke_width=stroke_w, stroke_fill=stroke or fill)
    return layer

def scrim(img, box, alpha=175, invert=False):
    x0, y0, x1, y1 = box
    ov = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(ov)
    hgt = max(1, y1 - y0)
    for i in range(hgt):
        t = i / hgt if invert else 1 - i / hgt
        d.line([(0, y0 + i), (W, y0 + i)], fill=int(alpha * (1 - abs(2 * t - 1) * 0.0 if not invert else t * 0)))
    img.paste(Image.new("RGB", (W, H), (8, 16, 28)), (0, 0), ov)

def scrim_soft(img, top_frac=0.55):
    """顶部柔和压暗（带缓出），保证浅色字可读。"""
    ov = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(ov)
    for i in range(int(H * top_frac)):
        a = int(185 * (1 - i / (H * top_frac)) ** 1.4)
        d.line([(0, i), (W, i)], fill=a)
    img.paste(Image.new("RGB", (W, H), (8, 16, 28)), (0, 0), ov)

def draw_variant(img, idx, main, sub):
    fill, stroke = COLORS[fnv32(main + "C") % len(COLORS)]
    label = f"{main} {sub}".strip() if sub else main
    sw = 10
    scrim_soft(img)
    d = ImageDraw.Draw(img)

    if idx in (0, 2):  # 顶部 / 中部偏上居中
        f = fit_font(label, int(W * 0.9))
        lay = text_layer(label, fill, stroke, sw, f)
        y = int(H * 0.06) if idx == 0 else int(H * 0.26)
        img.alpha_composite(lay, ((W - lay.width) // 2, y))
    elif idx == 1:  # 两行
        f1 = fit_font(main, int(W * 0.85))
        f2 = fit_font(sub or "", int(W * 0.6), start=110, min_size=40) if sub else None
        l1 = text_layer(main, fill, stroke, sw, f1)
        img.alpha_composite(l1, ((W - l1.width) // 2, int(H * 0.08)))
        if f2:
            l2 = text_layer(sub, fill, stroke, 8, f2)
            img.alpha_composite(l2, ((W - l2.width) // 2, int(H * 0.08) + l1.height + 8))
    elif idx == 3:  # 左上错落
        f1 = fit_font(main, int(W * 0.7))
        l1 = text_layer(main, fill, stroke, sw, f1)
        img.alpha_composite(l1, (90, int(H * 0.08)))
        if sub:
            f2 = fit_font(sub, int(W * 0.45), start=100, min_size=40)
            l2 = text_layer(sub, fill, stroke, 8, f2)
            img.alpha_composite(l2, (96, int(H * 0.08) + l1.height + 10))
    elif idx == 4:  # 竖排右侧
        chars = list(main)
        f = ImageFont.truetype(FONT, 150)
        lay = text_layer("国", fill, stroke, sw, f)
        cw, ch = lay.width, lay.height
        bh = ch * len(chars)
        x = W - cw - 110
        y0 = (H - bh) // 2
        for i, c in enumerate(chars):
            cl = text_layer(c, fill, stroke, sw, f)
            img.alpha_composite(cl, (x, y0 + i * ch))
        if sub:
            f2 = fit_font(sub, int(W * 0.4), start=80, min_size=36)
            l2 = text_layer(sub, fill, stroke, 8, f2)
            img.alpha_composite(l2, (110, H - l2.height - 110))
    elif idx == 5:  # 底部超大 + 倾斜
        f = fit_font(label, int(W * 1.02))
        lay = text_layer(label, fill, stroke, sw + 2, f)
        lay = lay.rotate(-6, expand=True, resample=Image.BICUBIC)
        img.alpha_composite(lay, ((W - lay.width) // 2, H - lay.height - 40))
    elif idx == 6:  # 空心描边
        f = fit_font(label, int(W * 0.92))
        lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        dd = ImageDraw.Draw(lay)
        bb = dd.textbbox((0, 0), label, font=f, stroke_width=12)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        dd.text(((W - tw) // 2 - bb[0], int(H * 0.28)), label, font=f,
                fill=(255, 255, 255, 60), stroke_width=12, stroke_fill=(255, 255, 255, 255))
        img.alpha_composite(lay)
    elif idx == 7:  # 圆角标签块
        f = fit_font(label, int(W * 0.8))
        lay = text_layer(label, fill, stroke, sw, f)
        pad = 34
        bx0 = (W - lay.width) // 2 - pad
        bx1 = (W + lay.width) // 2 + pad
        y0 = int(H * 0.1)
        d.rounded_rectangle([bx0, y0, bx1, y0 + lay.height + pad * 2], radius=26, fill=(10, 22, 40, 200))
        img.alpha_composite(lay, ((W - lay.width) // 2, y0 + pad))
    elif idx == 8:  # 渐变字
        f = fit_font(label, int(W * 0.9))
        mask = Image.new("L", (W, H), 0)
        ImageDraw.Draw(mask).text((( W - f.getbbox(label)[2] + f.getbbox(label)[0]) // 2,
                                   int(H * 0.06)), label, font=f, fill=255)
        grad = Image.new("RGBA", (W, H))
        dd = ImageDraw.Draw(grad)
        for yy in range(H):
            t = yy / H
            dd.line([(0, yy), (W, yy)], fill=(int(255 * (0.9 + 0.1 * t)), int(150 + 80 * t), int(160 + 60 * t), 255))
        img.paste(grad, (0, 0), mask)
    elif idx == 9:  # 手写体 + 涂鸦圈
        f = fit_font(label, int(W * 0.66), start=170)
        lay = text_layer(label, fill, stroke, 8, f)
        x, y = 100, int(H * 0.12)
        img.alpha_composite(lay, (x, y))
        d.ellipse([x - 40, y - 30, x + lay.width + 40, y + lay.height + 30], outline=(255, 255, 255, 230), width=6)
    elif idx == 10:  # 左上倾斜
        f = fit_font(label, int(W * 0.85), start=190)
        lay = text_layer(label, fill, stroke, sw, f).rotate(-8, expand=True, resample=Image.BICUBIC)
        img.alpha_composite(lay, (80, int(H * 0.1)))
    else:  # 底部横条
        f = fit_font(label, int(W * 0.86))
        lay = text_layer(label, fill, stroke, 8, f)
        by0 = H - lay.height - 90
        d.rectangle([0, by0 - 24, W, H], fill=(10, 22, 40, 185))
        img.alpha_composite(lay, ((W - lay.width) // 2, by0))
    return img

def main():
    rec = json.load(open(STATE))
    photo = [r for r in rec if r["style"] == "photo"]
    os.makedirs(OUT_DIR, exist_ok=True)
    photos = {}
    for f in glob.glob(os.path.join(PHOTO_DIR, "*.jpg")):
        photos[os.path.basename(f)[:-4]] = f
    pool_idx = {}
    done = 0
    for r in photo:
        sub = r.get("sub") or "null"
        pool = PHOTO_POOL.get(sub) or PHOTO_POOL["travel_english"]
        i = pool_idx.get(sub, 0) % len(pool)
        pool_idx[sub] = i + 1
        name = pool[i]
        src = photos.get(name) or next(iter(photos.values()))
        img = cover_crop(Image.open(src).convert("RGB"), W, H).convert("RGBA")
        main_title = SUBCAT_MAIN.get(sub) or "实用英语"
        v = fnv32(r["id"]) % 12
        draw_variant(img, v, main_title, r.get("subTitle") or "")
        out = os.path.join(OUT_DIR, f"{r['id']}.webp")
        img.convert("RGB").save(out, "WEBP", quality=82, method=6)
        done += 1
    print(f"photo 桶完成 {done} 张 → {OUT_DIR}")

if __name__ == "__main__":
    main()
