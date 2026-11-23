#!/usr/bin/env python3
"""喵学社宣传片生成器（截图 + TTS 旁白 + 字幕 → 1080p MP4）。

流程：say(Tingting) 逐句配音 → 量出每句真实时长 → 排时间轴 → Pillow 逐帧合成
（截图卡片 + 缓慢运镜 + 字幕 + 进度条）→ ffmpeg 编码。

用法：
    python3 build.py              # 全片
    python3 build.py --limit 2    # 只渲染前 2 个镜头（调样式用）
"""

import os
import subprocess
import sys
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

# ---------------------------------------------------------------- 基础配置
SHOT_DIR = "/Users/opay-20260168/Documents/iShot"
ROOT = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(ROOT, "work")
FRAMES = os.path.join(WORK, "frames")
OUT = os.path.join(ROOT, "out")
for d in (WORK, FRAMES, OUT):
    os.makedirs(d, exist_ok=True)

W, H, FPS = 1920, 1080, 30
SR = 44100
BRAND = (37, 99, 235)          # --brand  #2563eb
BRAND_LIGHT = (118, 165, 255)
MUTED = (146, 154, 172)
VOICE = "Tingting"
RATE = 200

FONT_TTC = "/System/Library/Fonts/Hiragino Sans GB.ttc"
F_W3, F_W6 = 0, 2

CARD_MAX_W, CARD_MAX_H = 1388, 760
CAPTION_Y = 872


def font(size, weight="W6"):
    return ImageFont.truetype(FONT_TTC, size, index=F_W6 if weight == "W6" else F_W3)


# ---------------------------------------------------------------- 分镜脚本
# caption: 逐段累积显示的字幕
# narration: 交给 TTS 的文本（数字写中文，避免被逐位读）
SCENES = [
    dict(
        kind="title",
        kicker="喵学社 · TYPENOW",
        lines=["背了十年单词，", "还是写不出一句完整的英文。"],
        narration="背了十年单词，还是写不出一句完整的英文。",
    ),
    dict(
        kind="card",
        img="iShot_2026-10-22_19.31.47.png",
        crop_top=0.082,
        kicker="01 · 产品界面",
        caption=["喵学社，把英语练习", "做成了像闯关一样的游戏"],
        narration="喵学社，把英语练习做成了闯关游戏。",
    ),
    dict(
        kind="card",
        img="iShot_2026-11-16_14.57.47.png",
        crop_top=0.062,
        kicker="02 · 课程库",
        caption=["700+ 门课程", "从零基础音标，到考研真题"],
        narration="七百多门课程，从零基础音标，到考研真题。",
    ),
    dict(
        kind="card",
        img="iShot_2026-11-09_16.11.00.png",
        crop_top=0.075,
        kicker="03 · 看得见的进步",
        caption=["每天练完，进步看得见", "今日时长 · 连续天数 · 错题统计"],
        narration="每天练完，进步都看得见。今日时长、连续天数，错题也统计得清清楚楚。",
    ),
    dict(
        kind="card",
        img="iShot_2026-11-09_16.17.15.png",
        crop_top=0.075,
        kicker="04 · 口语与听说",
        caption=["日常口语、影视原声、经典教材", "按你的目标挑一门"],
        narration="日常口语、影视原声、经典教材，按你的目标挑一门。",
    ),
    dict(
        kind="card",
        img="iShot_2026-11-16_14.57.18.png",
        crop_top=0.062,
        kicker="05 · 定价",
        caption=["每天免费练 30 分钟", "全站课程完整可用"],
        narration="每天免费练三十分钟，全站课程都能用。",
    ),
    dict(
        kind="cta",
        kicker="喵学社 · TYPENOW",
        headline="一天 15 分钟，把英语用出来",
        url="typenow.cn",
        pill="免费开始学习 →",
        narration="打开浏览器就能开始。一天十五分钟，把英语用出来。",
    ),
]

LEAD_IN = 0.55
GAP = 0.42
TAIL = 1.40
FADE = 9


# ---------------------------------------------------------------- 声音
def tts(text, path_aiff):
    if os.path.exists(path_aiff) and os.path.getsize(path_aiff) > 2000:
        return
    subprocess.run(["say", "-v", VOICE, "-r", str(RATE), "-o", path_aiff, text], check=True)


def to_wav(src, dst):
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", src, "-ac", "1",
                    "-ar", str(SR), "-c:a", "pcm_s16le", dst], check=True)


def wav_len(path):
    with wave.open(path) as w:
        return w.getnframes() / w.getframerate()


def build_audio():
    clips = []
    for i, sc in enumerate(SCENES):
        aiff = os.path.join(WORK, f"line{i}.aiff")
        wav = os.path.join(WORK, f"line{i}.wav")
        tts(sc["narration"], aiff)
        to_wav(aiff, wav)
        clips.append((wav, wav_len(wav)))

    total = LEAD_IN + TAIL + sum(d + GAP for _, d in clips)
    buf = np.zeros(int(total * SR) + SR // 2, dtype=np.float32)
    t, marks = LEAD_IN, []
    for wav, d in clips:
        with wave.open(wav) as w:
            pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
        n = min(len(pcm), int(d * SR))
        f = int(0.012 * SR)
        if n > 2 * f:
            pcm[:f] *= np.linspace(0, 1, f)
            pcm[-f:] *= np.linspace(1, 0, f)
        s = int(t * SR)
        buf[s:s + n] += pcm[:n]
        marks.append((t, t + d))
        t += d + GAP

    bgm = make_bgm(len(buf))
    buf = buf + bgm * 0.9
    peak = float(np.max(np.abs(buf))) or 1.0
    buf = np.clip(buf / peak * 0.92, -1, 1)
    out = os.path.join(WORK, "voice.wav")
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((buf * 32767).astype(np.int16).tobytes())
    return out, len(buf) / SR, marks


def make_bgm(n, sr=SR):
    """合成的极简和弦垫乐（避免版权问题），峰值约 0.06。"""
    t = np.arange(n, dtype=np.float32) / sr
    chords = [
        [110.00, 220.00, 277.18, 329.63],   # A
        [92.50, 185.00, 220.00, 277.18],    # F#m
        [73.42, 146.83, 185.00, 220.00],    # D
        [82.41, 164.81, 207.65, 246.94],    # E
    ]
    total = n / sr
    seg = total / len(chords)
    out = np.zeros(n, dtype=np.float32)
    for ci, ch in enumerate(chords):
        a, b = ci * seg, (ci + 1) * seg
        i0, i1 = int(a * sr), min(n, int((b + 1.6) * sr))
        tt = np.arange(i1 - i0, dtype=np.float32) / sr
        env = np.minimum(1.0, tt / 1.8) * np.minimum(1.0, np.maximum(0.0, (b + 1.6 - a - tt) / 1.8))
        wave_ = np.zeros_like(tt)
        for k, f in enumerate(ch):
            det = 1.0 + 0.0015 * (k - 1.5)          # 轻微失谐，避免纯电子感
            wave_ += 0.5 * np.sin(2 * np.pi * f * det * tt + k)
        slow = 0.72 + 0.28 * np.sin(2 * np.pi * 0.055 * tt + ci)
        out[i0:i1] += (wave_ / len(ch) * env * slow).astype(np.float32)
    # 极缓的呼吸
    out *= (0.85 + 0.15 * np.sin(2 * np.pi * 0.03 * t)).astype(np.float32)
    fade = int(1.2 * sr)
    out[:fade] *= np.linspace(0, 1, fade)
    out[-fade:] *= np.linspace(1, 0, fade)
    peak = float(np.max(np.abs(out))) or 1.0
    return out / peak * 0.055


# ---------------------------------------------------------------- 图形工具
def make_bg():
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    img = np.zeros((H, W, 3), dtype=np.float32)
    img[..., 0], img[..., 1], img[..., 2] = 7, 8, 12

    def glow(cx, cy, r, color, power):
        d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / r
        a = np.clip(1 - d, 0, 1) ** power
        for k in range(3):
            img[..., k] += a * color[k]

    glow(W * 0.16, -H * 0.12, W * 0.78, (15, 33, 76), 2.2)
    glow(W * 0.94, H * 1.10, W * 0.65, (9, 22, 50), 2.6)
    glow(W * 0.50, H * 0.40, W * 0.58, (9, 13, 24), 1.6)

    v = np.sqrt(((xx - W / 2) / (W / 2)) ** 2 + ((yy - H / 2) / (H / 2)) ** 2)
    img *= np.clip(1.08 - 0.24 * v ** 2, 0, 1)[..., None]
    img += np.random.default_rng(7).normal(0, 1.5, (H, W, 1)).astype(np.float32)
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB")


def rounded_mask(size, radius, ss=3):
    w, h = size
    m = Image.new("L", (w * ss, h * ss), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, w * ss - 1, h * ss - 1], radius * ss, fill=255)
    return m.resize((w, h), Image.LANCZOS)


def make_shadow(size, radius, spread=56):
    w, h = size
    pad = spread
    m = Image.new("L", (w + pad * 2, h + pad * 2), 0)
    ImageDraw.Draw(m).rounded_rectangle([pad, pad, pad + w - 1, pad + h - 1], radius, fill=255)
    m = m.filter(ImageFilter.GaussianBlur(spread * 0.45))
    out = Image.new("RGBA", m.size, (0, 0, 0, 0))
    out.putalpha(m.point(lambda v: int(v * 0.78)))
    return out


def fit(size, max_w, max_h):
    k = min(max_w / size[0], max_h / size[1])
    return int(size[0] * k), int(size[1] * k)


def text_img(lines, size, weight="W6", color=(255, 255, 255), width=W, spacing=1.42):
    f = font(size, weight)
    probe = ImageDraw.Draw(Image.new("RGB", (1, 1)))
    lh = int(size * spacing)
    h = lh * len(lines) + int(size * 0.55)
    layer = Image.new("RGBA", (width, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for i, ln in enumerate(lines):
        tw = d.textlength(ln, font=f)
        bbox = probe.textbbox((0, 0), ln, font=f)
        x = (width - tw) / 2
        y = i * lh + (lh - bbox[3]) / 2
        d.text((x, y + 4), ln, font=f, fill=(0, 0, 0, 110))
        d.text((x, y), ln, font=f, fill=color)
    return layer


def pill_img(text, size=44, pad_x=54, pad_y=26, radius=999):
    f = font(size, "W6")
    probe = ImageDraw.Draw(Image.new("RGB", (1, 1)))
    tw = probe.textlength(text, font=f)
    bbox = probe.textbbox((0, 0), text, font=f)
    w, h = int(tw + pad_x * 2), int(bbox[3] + pad_y * 2)
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle([0, 0, w - 1, h - 1], min(radius, h // 2), fill=BRAND + (255,))
    d.text(((w - tw) / 2, pad_y - bbox[1] + 2), text, font=f, fill=(255, 255, 255, 255))
    return layer


def with_alpha(layer, a):
    if a >= 0.999:
        return layer
    arr = np.array(layer)
    arr[..., 3] = (arr[..., 3].astype(np.float32) * max(0.0, a)).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


class Card:
    """一张截图卡片：窗口固定，图在里面缓慢放大（Ken Burns）。"""

    def __init__(self, path, kind, crop_top=0.0):
        src = Image.open(path).convert("RGB")
        if crop_top:
            w, h = src.size
            src = src.crop((0, int(h * crop_top), w, h))
        if kind == "phone":
            cw = int(CARD_MAX_H * src.size[0] / src.size[1])
            ch = CARD_MAX_H
        else:
            cw, ch = fit(src.size, CARD_MAX_W, CARD_MAX_H)
        self.size = (cw, ch)
        self.pos = ((W - cw) // 2, 66 + (CARD_MAX_H - ch) // 2)
        self.master = src.resize((int(cw * 1.30), int(ch * 1.30)), Image.LANCZOS)
        self.mask = rounded_mask((cw, ch), 26)
        self.shadow = make_shadow((cw, ch), 26)
        self.shadow_pos = (self.pos[0] - 56, self.pos[1] - 56 + 12)

    def view(self, p):
        cw, ch = self.size
        e = 1 - (1 - p) ** 2
        z = 1.0 + 0.062 * e
        mw, mh = self.master.size
        vw, vh = cw * 1.30 / z, ch * 1.30 / z
        x0, y0 = (mw - vw) / 2, (mh - vh) / 2
        return self.master.crop((int(x0), int(y0), int(x0 + vw), int(y0 + vh))).resize((cw, ch), Image.BILINEAR)


# ---------------------------------------------------------------- 渲染
def main():
    limit = None
    if "--limit" in sys.argv:
        limit = int(sys.argv[sys.argv.index("--limit") + 1])

    for f in os.listdir(FRAMES):
        if f.endswith(".png"):
            os.remove(os.path.join(FRAMES, f))

    audio, total_audio, marks = build_audio()
    print(f"[audio] {total_audio:.2f}s / {len(marks)} 句")

    bg = make_bg()
    scenes = SCENES[:limit] if limit else SCENES
    n_sc = len(scenes)

    starts = [0.0] + [marks[i][0] - GAP * 0.55 for i in range(1, n_sc)]
    bounds = starts[1:] + [marks[n_sc - 1][1] + TAIL]
    # 帧号必须连续：逐镜头累加，不能用 s0*FPS 取整（会漏帧 → ffmpeg 直接报错）
    plans, cur = [], 0
    for si in range(n_sc):
        n = max(2, int(round((bounds[si] - starts[si]) * FPS)))
        plans.append((starts[si], bounds[si], n, cur))
        cur += n
    n_total = cur
    print(f"[plan] {n_sc} 镜头 / {n_total} 帧 / {n_total / FPS:.2f}s")

    kick_font = font(26, "W3")
    seq_font = font(23, "W3")

    for si, sc in enumerate(scenes):
        s0, s1, n, f0 = plans[si]
        dur = s1 - s0

        kicker_text = sc["kicker"]
        if sc["kind"] in ("card", "phone") and "·" in kicker_text:
            kicker_text = f"{si + 1:02d} · " + kicker_text.split("·", 1)[1].strip()
        kick = Image.new("RGBA", (760, 44), (0, 0, 0, 0))
        ImageDraw.Draw(kick).text((0, 0), kicker_text, font=kick_font, fill=BRAND_LIGHT + (255,))
        kick = kick.crop(kick.getbbox() or (0, 0, 1, 1))

        seq = Image.new("RGBA", (240, 44), (0, 0, 0, 0))
        ImageDraw.Draw(seq).text((0, 0), f"{si + 1:02d} / {n_sc:02d}", font=seq_font, fill=MUTED + (255,))
        seq = seq.crop(seq.getbbox() or (0, 0, 1, 1))

        card = (Card(os.path.join(SHOT_DIR, sc["img"]), sc["kind"], sc.get("crop_top", 0.0))
                if sc["kind"] in ("card", "phone") else None)

        # blocks: (图层, 出现时刻(相对本镜头), y)
        blocks = []
        if sc["kind"] == "title":
            for li, ln in enumerate(sc["lines"]):
                color = (255, 255, 255) if li == 0 else BRAND_LIGHT
                blocks.append((text_img([ln], 100 if li == 0 else 84, "W6", color),
                               0.20 + li * 0.70, H // 2 - 175 + li * 146))
        elif sc["kind"] == "cta":
            logo = Image.open(os.path.join(SHOT_DIR, "iShot_2026-05-29_14.27.58.png")).convert("RGB")
            lw, lh = 190, 180
            logo = logo.resize((lw, lh), Image.LANCZOS)
            tile = Image.new("RGBA", (lw, lh), (255, 255, 255, 255))
            tile.paste(logo, (0, 0))
            tile.putalpha(rounded_mask((lw, lh), 34))
            blocks.append((tile, 0.10, 210))
            blocks.append((text_img([sc["headline"]], 58, "W6", (255, 255, 255)), 0.55, 556))
            blocks.append((text_img([sc["url"]], 104, "W6", BRAND_LIGHT), 1.15, 640))
            pill = pill_img(sc["pill"])
            blocks.append((pill, 1.75, 800))
        else:
            caps = sc["caption"]
            total_chars = sum(len(c) for c in caps)
            acc = 0
            for k, c in enumerate(caps):
                layer = text_img(caps[: k + 1], 52, "W6", (255, 255, 255))
                delay = 0.22 + (acc / total_chars) * max(1.6, dur * 0.62)
                blocks.append((layer, delay, CAPTION_Y))
                acc += len(c)

        for i in range(n):
            t = i / FPS
            frame = bg.copy()

            a = 1.0
            if i < FADE:
                a = i / FADE
            if n - i <= FADE:
                a = min(a, (n - i) / FADE)
            a = max(0.0, a)

            if card is not None:
                img = card.view(t / dur)
                if a > 0.99:
                    frame.paste(card.shadow, card.shadow_pos, card.shadow)
                    frame.paste(img, card.pos, card.mask)
                else:
                    sh = with_alpha(card.shadow, a)
                    frame.paste(sh, card.shadow_pos, sh)
                    frame.paste(img, card.pos, with_alpha(Image.merge("RGBA", (*img.split(), card.mask)), a).split()[3])

            frame.paste(kick, (64, 44), with_alpha(kick, a))
            frame.paste(seq, (W - seq.width - 64, 50), with_alpha(seq, a))

            for layer, delay, y in blocks:
                if t < delay:
                    continue
                fa = min(1.0, (t - delay) / 0.40) * a
                ly = y + int((1 - min(1.0, (t - delay) / 0.40)) * 14)
                frame.paste(layer, ((W - layer.width) // 2, ly), with_alpha(layer, fa))

            # 进度条
            d = ImageDraw.Draw(frame)
            d.rectangle([0, H - 6, W, H], fill=(17, 19, 26))
            d.rectangle([0, H - 6, int(W * (f0 + i) / n_total), H], fill=BRAND)

            fade = 1.0
            if si == 0:
                fade = min(1.0, t / 0.45)
            if si == n_sc - 1:
                fade = min(fade, max(0.0, (dur - t) / 0.70))
            if fade < 0.999:
                frame = Image.blend(Image.new("RGB", (W, H), (0, 0, 0)), frame, fade)

            frame.save(os.path.join(FRAMES, f"{f0 + i:05d}.png"), compress_level=1)
        print(f"  ✓ 镜头 {si + 1}/{n_sc}  {dur:.2f}s  {n} 帧", flush=True)

    mp4 = os.path.join(OUT, "miaoxueshe-promo.mp4")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-framerate", str(FPS),
                    "-i", os.path.join(FRAMES, "%05d.png"), "-i", audio,
                    "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "medium",
                    "-crf", "19", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
                    "-shortest", "-movflags", "+faststart", mp4], check=True)
    print(f"[done] {mp4}")


if __name__ == "__main__":
    main()
