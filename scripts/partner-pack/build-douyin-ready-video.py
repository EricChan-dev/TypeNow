#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
生成合伙人抖音/视频号直发《第一人称真实使用者视角》竖屏种草成片 (1080x1920 @ 30fps)
核心原则（严格按抖音合伙人实战规律设计）：
  1. 零品牌名、零网站 Logo、零网址、零二维码、零官方广告腔！
     绝不出现网站名字或公司名（一防抖音判定商业硬广限流，二防观众直接去搜名字绕过合伙人导致飞单）；
  2. 100% 真实使用者第一人称分享口吻（“我以前背单词…直到我挖到这个敲句子的宝藏练法…”）；
  3. 画面融合 muse-video 15s 真人实景 AI 素材（母女云朵键盘 / 父子萌猫键盘 / 考研党赛博键盘 / 女大宿舍糖果键盘 / 居家 AI 口语实时对话）+ 零 Logo 实机敲句录屏；
  4. 悬念互动锁客：激发评论区追问“求问这是什么网站”，结尾呼吸横幅直指左上角头像 -> 进合伙人自己的【粉丝群】看群公告拿同款入口与伴学码！
"""

import math
import subprocess
import wave
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parent.parent.parent
AD_DIR = ROOT / "promo-pack-2026-12/ad-tvc"
AUDIO_UGC_DIR = AD_DIR / "audio_ugc"
BROLL_DIR = AD_DIR / "broll"
UGC_SCREENS_DIR = ROOT / "promo-pack-2026-12/assets/ugc-screens"
REC_DIR = ROOT / "promo-pack-2026-12/assets/recordings"
SFX_REPO = ROOT / "docs/waxueshe-compare/sfx-candidates"

PACK_ROOT = ROOT / "partner-pack-2026-12"
MUSE_UGC_DIR = PACK_ROOT / "ai-ugc-15s"
BUNDLE_D03 = PACK_ROOT / "喵学未来-合伙人宣传素材包-2026-12/03-短视频竖屏无码切片-9比16抖音视频号"
TMP_DIR = ROOT / ".acme-tmp/douyin-ugc-build"
TMP_DIR.mkdir(parents=True, exist_ok=True)
BUNDLE_D03.mkdir(parents=True, exist_ok=True)

OUT_IN_BUNDLE = BUNDLE_D03 / "00-【成品直发】第一人称自用种草抖音竖屏成片-配音字幕版.mp4"
OUT_COVER_IN_BUNDLE = BUNDLE_D03 / "00-【成品封面】抖音竖屏封面图.jpg"
OUT_SHORTCUT = PACK_ROOT / "抖音合伙人第一人称直发种草片-无Logo无品牌名.mp4"

FFMPEG = "/opt/homebrew/bin/ffmpeg"
W, H = 1080, 1920
FPS = 30
SR = 48000

FONT_HEAVY_PATH = str(ROOT / "promo-remotion/public/fonts/MiSans-Heavy.otf")
FONT_MED_PATH = str(ROOT / "promo-remotion/public/fonts/MiSans-Medium.otf")

_FONT_CACHE: dict[tuple[str, int], ImageFont.FreeTypeFont] = {}


def get_font(kind: str, size: int) -> ImageFont.FreeTypeFont:
    key = (kind, size)
    if key not in _FONT_CACHE:
        p = FONT_HEAVY_PATH if kind == "heavy" else FONT_MED_PATH
        _FONT_CACHE[key] = ImageFont.truetype(p, size)
    return _FONT_CACHE[key]


def ease_out_back(x: float) -> float:
    x = max(0.0, min(1.0, x))
    c1 = 1.55
    c3 = c1 + 1.0
    return 1.0 + c3 * ((x - 1.0) ** 3) + c1 * ((x - 1.0) ** 2)


# ============================================================================
# 第一部分：100% 第一人称真实使用者口播与字幕（零品牌名、零官方腔）
# ============================================================================
ACTS_SPEC = [
    {
        "id": "ugc_s1",
        "wav": "ugc_s1.wav",
        "tempo": 1.18,
        "captions": [
            (0.0, 0.56, "以前背了几千个单词，写句子开口还是大脑空白！"),
            (0.56, 1.0, "后来才发现：光拿眼睛看，根本记不住！"),
        ],
    },
    {
        "id": "ugc_s2",
        "wav": "ugc_s2.wav",
        "tempo": 1.20,
        "captions": [
            (0.0, 0.36, "直到挖到这个「看中文·亲手敲英文」的宝藏练法"),
            (0.36, 0.68, "3D情景图 + 云朵/糖果/小猫键盘敲起来巨解压"),
            (0.68, 1.0, "还能跟 AI 陪练一对一开口聊口语，说错也不尴尬！"),
        ],
    },
    {
        "id": "ugc_s3",
        "wav": "ugc_s3.wav",
        "tempo": 1.19,
        "captions": [
            (0.0, 0.58, "带娃练新课标同步课文、备考四六级考研全都有"),
            (0.58, 1.0, "不用下载软件 · 每天都能免费练足半小时！"),
        ],
    },
    {
        "id": "ugc_s4",
        "wav": "ugc_s4.wav",
        "tempo": 1.18,
        "captions": [
            (0.0, 0.38, "评论区好多朋友问我这是什么宝藏网站——"),
            (0.38, 0.76, "点我左上角头像进【粉丝群】看置顶群公告"),
            (0.76, 1.0, "直接自取同款入口和伴学码 · 不用等回复！"),
        ],
    },
]


def load_wav_mono_48k(path: Path, tempo: float = 1.0) -> np.ndarray:
    tmp = TMP_DIR / f"{path.stem}.tmp48k.wav"
    af_args = ["-af", f"atempo={tempo}"] if abs(tempo - 1.0) > 0.01 else []
    subprocess.run(
        [FFMPEG, "-y", "-v", "error", "-i", str(path), *af_args, "-ac", "1", "-ar", str(SR), "-sample_fmt", "s16", str(tmp)],
        check=True,
    )
    with wave.open(str(tmp), "rb") as wf:
        raw = wf.readframes(wf.getnframes())
    tmp.unlink(missing_ok=True)
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def trim_and_tighten(arr: np.ndarray, thresh=0.0085, max_pause_s=0.14) -> np.ndarray:
    idx = np.where(np.abs(arr) > thresh)[0]
    if len(idx) == 0:
        return arr
    pad = int(0.032 * SR)
    arr = arr[max(0, idx[0] - pad) : min(len(arr), idx[-1] + pad)].copy()

    win = int(0.015 * SR)
    env = np.convolve(np.abs(arr), np.ones(win) / win, mode="same")
    is_sil = env < (thresh * 0.75)
    max_sil = int(max_pause_s * SR)
    chunks = []
    i, n = 0, len(arr)
    while i < n:
        if not is_sil[i]:
            j = i + 1
            while j < n and not is_sil[j]:
                j += 1
            chunks.append(arr[i:j])
            i = j
        else:
            j = i + 1
            while j < n and is_sil[j]:
                j += 1
            if j - i <= max_sil:
                chunks.append(arr[i:j])
            else:
                half = max_sil // 2
                chunks.append(arr[i : i + half])
                chunks.append(arr[j - half : j])
            i = j
    out = np.concatenate(chunks) if chunks else arr
    fl = min(int(0.012 * SR), len(out) // 4)
    if fl > 0:
        out[:fl] *= np.linspace(0, 1, fl, dtype=np.float32)
        out[-fl:] *= np.linspace(1, 0, fl, dtype=np.float32)
    return out


def karplus_pluck(freq: float, dur_s: float, amp: float = 0.20) -> np.ndarray:
    n = int(dur_s * SR)
    delay = max(2, int(SR / freq))
    buf = np.random.uniform(-1.0, 1.0, delay).astype(np.float32)
    buf = 0.5 * buf + 0.5 * np.roll(buf, 1)
    out = np.zeros(n, dtype=np.float32)
    p = 0
    for i in range(n):
        out[i] = buf[p]
        nxt = (p + 1) % delay
        buf[p] = 0.9955 * 0.5 * (buf[p] + buf[nxt])
        p = nxt
    return out * np.exp(-np.linspace(0, 3.4, n)).astype(np.float32) * amp


def warm_epiano_chord(freqs: list[float], dur_s: float, amp: float = 0.10) -> np.ndarray:
    n = int(dur_s * SR)
    t = np.arange(n, dtype=np.float32) / SR
    sig = np.zeros(n, dtype=np.float32)
    for f in freqs:
        sig += np.sin(2 * np.pi * f * t) + 0.26 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t * 3.5)
    return (sig / len(freqs)) * np.minimum(1.0, t / 0.022) * np.exp(-t * 1.2) * amp


def synth_bgm(total_sec: float, hook_end_sec: float) -> np.ndarray:
    n = int((total_sec + 1.5) * SR)
    bgm = np.zeros((n, 2), dtype=np.float32)
    beat_s = 60.0 / 124.0

    tick_t = 0.18
    while tick_t < hook_end_sec - 0.22:
        pos = int(tick_t * SR)
        tk_len = int(0.028 * SR)
        tt = np.arange(tk_len, dtype=np.float32) / SR
        freq = 1360.0 if int(tick_t * 2.2) % 2 == 0 else 1040.0
        tk = np.sin(2 * np.pi * freq * tt) * np.exp(-tt * 98.0) * 0.11
        if pos + tk_len < n:
            bgm[pos : pos + tk_len, 0] += tk
            bgm[pos : pos + tk_len, 1] += tk * 0.85
        tick_t += 0.46

    chords = [
        ([261.63, 329.63, 392.00, 523.25], 130.81),
        ([196.00, 246.94, 293.66, 392.00], 98.00),
        ([220.00, 261.63, 329.63, 440.00], 110.00),
        ([174.61, 220.00, 261.63, 349.23], 87.31),
    ]
    cur = hook_end_sec - 0.10
    bar_idx = 0
    while cur < total_sec:
        notes, bass_f = chords[bar_idx % 4]
        bar_dur = beat_s * 4
        p0 = int(cur * SR)
        pad = warm_epiano_chord(notes, bar_dur, amp=0.10)
        ep = min(n, p0 + len(pad))
        bgm[p0:ep, 0] += pad[: ep - p0] * 0.95
        bgm[p0:ep, 1] += pad[: ep - p0] * 1.05

        for b_off in (0.0, 1.5, 2.0, 3.5):
            bp = int((cur + b_off * beat_s) * SR)
            blen = int(beat_s * 1.1 * SR)
            bt = np.arange(blen, dtype=np.float32) / SR
            amp_b = 0.15 if b_off in (0.0, 2.0) else 0.08
            bass = np.sin(2 * np.pi * bass_f * bt) * np.minimum(1.0, bt / 0.018) * np.exp(-bt * 3.0) * amp_b
            be = min(n, bp + blen)
            if bp < n:
                bgm[bp:be, 0] += bass[: be - bp]
                bgm[bp:be, 1] += bass[: be - bp]

        arp = [0, 1, 2, 3, 2, 1, 3, 2]
        for eighth in range(8):
            gp = int((cur + eighth * (beat_s * 0.5)) * SR)
            if gp >= int((total_sec - 0.5) * SR):
                break
            pk = karplus_pluck(notes[arp[eighth]] * (2.0 if eighth in (3, 6) else 1.0), 0.36, amp=0.14)
            ge = min(n, gp + len(pk))
            bgm[gp:ge, 0] += pk[: ge - gp] * (0.72 if eighth % 2 == 0 else 0.45)
            bgm[gp:ge, 1] += pk[: ge - gp] * (0.45 if eighth % 2 == 0 else 0.72)

        cur += bar_dur
        bar_idx += 1

    out_len = int(total_sec * SR)
    bgm = bgm[:out_len]
    fn = int(1.1 * SR)
    if out_len > fn:
        bgm[-fn:] *= np.linspace(1.0, 0.0, fn, dtype=np.float32)[:, None]
    return bgm


def make_whoosh(dur_s=0.26, amp=0.24) -> np.ndarray:
    n = int(dur_s * SR)
    t = np.linspace(0, 1, n, dtype=np.float32)
    noise = np.random.normal(0, 1, n).astype(np.float32)
    win = np.maximum(0.0, np.sin(np.pi * t)) ** 1.8
    sweep = np.sin(2 * np.pi * (210 + 920 * (t ** 2)) * np.arange(n) / SR)
    sig = (0.55 * np.convolve(noise, np.ones(12) / 12, mode="same") + 0.45 * sweep) * win * amp
    st = np.zeros((n, 2), dtype=np.float32)
    st[:, 0] = sig * (1.0 - 0.6 * t)
    st[:, 1] = sig * (0.4 + 0.6 * t)
    return st


def make_key_burst(count=7, spacing_s=0.068, amp=0.21) -> np.ndarray:
    tn = int((count * spacing_s + 0.12) * SR)
    out = np.zeros((tn, 2), dtype=np.float32)
    for i in range(count):
        p = int(i * spacing_s * SR)
        kl = int(0.025 * SR)
        kt = np.arange(kl, dtype=np.float32) / SR
        click = (
            np.sin(2 * np.pi * (2200 + (i % 3) * 180) * kt) * np.exp(-kt * 170)
            + np.random.uniform(-0.6, 0.6, kl) * np.exp(-kt * 280)
        ) * amp
        e = min(tn, p + kl)
        out[p:e, 0] += click[: e - p]
        out[p:e, 1] += click[: e - p]
    return out


def mix_stereo(dest: np.ndarray, clip_m: np.ndarray, start_s: float, gain: float = 1.0):
    p = max(0, int(start_s * SR))
    if p >= len(dest):
        return
    st = np.stack([clip_m, clip_m], axis=1) if clip_m.ndim == 1 else clip_m
    e = min(dest.shape[0], p + st.shape[0])
    dest[p:e] += st[: e - p] * gain


def build_audio_master() -> tuple[Path, dict]:
    np.random.seed(42)
    vo_clips = []
    for act in ACTS_SPEC:
        wav_path = AUDIO_UGC_DIR / act["wav"]
        arr = trim_and_tighten(load_wav_mono_48k(wav_path, tempo=act["tempo"]))
        vo_clips.append(arr)
        print(f"  [VO] {act['id']}: {len(arr)/SR:.2f}s")

    gaps = [0.16, 0.18, 0.18, 0.55]
    cur_t = 0.20
    timeline_acts = []
    for i, (act, arr) in enumerate(zip(ACTS_SPEC, vo_clips)):
        vo_dur = len(arr) / SR
        seg_start = 0.0 if i == 0 else timeline_acts[-1]["segEnd"]
        vo_start = cur_t
        vo_end = vo_start + vo_dur
        seg_end = round(vo_end + gaps[i], 3)
        caps = [
            {
                "start": round(vo_start + vo_dur * r0, 3),
                "end": round(vo_start + vo_dur * r1 + 0.10, 3),
                "text": txt,
            }
            for r0, r1, txt in act["captions"]
        ]
        timeline_acts.append(
            {
                "id": act["id"],
                "index": i,
                "segStart": round(seg_start, 3),
                "segEnd": seg_end,
                "segDur": round(seg_end - seg_start, 3),
                "voStart": round(vo_start, 3),
                "voEnd": round(vo_end, 3),
                "voDur": round(vo_dur, 3),
                "captions": caps,
            }
        )
        cur_t = seg_end + 0.04

    total_sec = timeline_acts[-1]["segEnd"]
    total_samples = int(math.ceil(total_sec * SR))

    vo_bus = np.zeros(total_samples, dtype=np.float32)
    for meta, arr in zip(timeline_acts, vo_clips):
        p = int(meta["voStart"] * SR)
        e = min(total_samples, p + len(arr))
        vo_bus[p:e] += arr[: e - p]
    vo_bus = vo_bus / (np.max(np.abs(vo_bus)) or 1.0) * 0.88

    whip_moment = timeline_acts[0]["voStart"] + timeline_acts[0]["voDur"] * 0.56
    bgm_bus = synth_bgm(total_sec, hook_end_sec=whip_moment)[:total_samples]

    win_size = int(0.15 * SR)
    vo_env = np.convolve(np.abs(vo_bus), np.ones(win_size) / win_size, mode="same")
    duck_gain = np.clip(1.0 - 2.2 * vo_env, 0.30, 0.86).astype(np.float32)[:, None]
    bgm_ducked = bgm_bus * duck_gain

    sfx_bus = np.zeros((total_samples, 2), dtype=np.float32)
    mix_stereo(sfx_bus, make_whoosh(0.26, 0.25), whip_moment - 0.10)
    mix_stereo(sfx_bus, make_whoosh(0.24, 0.22), timeline_acts[1]["segStart"] - 0.08)
    mix_stereo(sfx_bus, make_key_burst(8, 0.068, 0.22), timeline_acts[1]["voStart"] + 1.2)
    mix_stereo(sfx_bus, make_key_burst(7, 0.070, 0.20), timeline_acts[1]["voStart"] + 3.8)
    if (SFX_REPO / "13-modern-ding.wav").exists():
        mix_stereo(sfx_bus, load_wav_mono_48k(SFX_REPO / "13-modern-ding.wav"), timeline_acts[1]["voStart"] + 6.2, 0.24)
    mix_stereo(sfx_bus, make_whoosh(0.24, 0.22), timeline_acts[2]["segStart"] - 0.08)
    if (SFX_REPO / "01-celesta-ascend.wav").exists():
        mix_stereo(sfx_bus, load_wav_mono_48k(SFX_REPO / "01-celesta-ascend.wav"), timeline_acts[2]["voEnd"] - 1.5, 0.23)
    mix_stereo(sfx_bus, make_whoosh(0.24, 0.22), timeline_acts[3]["segStart"] - 0.08)
    if (SFX_REPO / "07-chime-pair.wav").exists():
        mix_stereo(sfx_bus, load_wav_mono_48k(SFX_REPO / "07-chime-pair.wav"), timeline_acts[3]["voStart"] + 2.4, 0.23)
    if (SFX_REPO / "09-piano-cadence.wav").exists():
        mix_stereo(sfx_bus, load_wav_mono_48k(SFX_REPO / "09-piano-cadence.wav"), timeline_acts[3]["voEnd"] - 0.16, 0.25)

    master = np.zeros((total_samples, 2), dtype=np.float32)
    master[:, 0] = vo_bus + bgm_ducked[:, 0] + sfx_bus[:, 0]
    master[:, 1] = vo_bus + bgm_ducked[:, 1] + sfx_bus[:, 1]
    peak = np.max(np.abs(master)) or 1.0
    if peak > 0.95:
        master = master / peak * 0.94

    master_wav = TMP_DIR / "douyin_ugc_master.wav"
    pcm = np.clip(master * 32767.0, -32768, 32767).astype(np.int16)
    with wave.open(str(master_wav), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())

    meta = {"totalSec": round(total_sec, 3), "whipMoment": round(whip_moment, 3), "acts": timeline_acts}
    return master_wav, meta


# ============================================================================
# 第二部分：9:16 竖屏真生活感视觉合成（融合 muse-video 实景片段 + 无标键盘/口语界面）
# ============================================================================
def make_vertical_gradient(top_rgb, mid_rgb, btm_rgb) -> np.ndarray:
    y = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None, None]
    top = np.array(top_rgb, dtype=np.float32)[None, None, :]
    mid = np.array(mid_rgb, dtype=np.float32)[None, None, :]
    btm = np.array(btm_rgb, dtype=np.float32)[None, None, :]
    upper = top + (mid - top) * np.clip(y * 2.0, 0.0, 1.0)
    lower = mid + (btm - mid) * np.clip((y - 0.5) * 2.0, 0.0, 1.0)
    arr = np.where(y < 0.5, upper, lower)
    return np.broadcast_to(arr, (H, W, 3)).astype(np.uint8).copy()


def decode_video_vertical_full(mp4_path: Path, max_sec: float, ss: float = 0.0) -> list[np.ndarray]:
    cmd = [
        FFMPEG, "-v", "error", "-ss", f"{ss:.2f}", "-i", str(mp4_path),
        "-vf", f"fps={FPS},scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920",
        "-t", f"{max_sec:.3f}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
    ]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    fb = W * H * 3
    frames = []
    while True:
        buf = proc.stdout.read(fb)
        if len(buf) < fb:
            break
        frames.append(np.frombuffer(buf, dtype=np.uint8).reshape((H, W, 3)).copy())
    proc.stdout.close()
    proc.wait()
    return frames


def decode_typing_window(mp4_path: Path, w: int, h: int, max_sec: float) -> list[np.ndarray]:
    # 裁掉顶部退出栏，只保留纯粹 3D 句图与软萌键盘区域（100% 零 Logo 零品牌名）
    cmd = [
        FFMPEG, "-v", "error", "-ss", "0.25", "-i", str(mp4_path),
        "-vf", f"fps={FPS},crop=1440:980:240:80,scale={w}:{h}:force_original_aspect_ratio=decrease:flags=lanczos,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:white,setsar=1",
        "-t", f"{max_sec:.3f}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
    ]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    fb = w * h * 3
    frames = []
    while True:
        buf = proc.stdout.read(fb)
        if len(buf) < fb:
            break
        frames.append(np.frombuffer(buf, dtype=np.uint8).reshape((h, w, 3)).copy())
    proc.stdout.close()
    proc.wait()
    return frames


def rounded_card_from_shot(im: Image.Image, w: int, h: int, title: str = "", border_rgb=(255, 255, 255), border_w: int = 3) -> Image.Image:
    card = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w - 1, h - 1], radius=26, fill=255)

    body = Image.new("RGB", (w, h), (255, 255, 255))
    d = ImageDraw.Draw(body)
    bar_h = 40 if title else 0
    if title:
        d.rectangle([0, 0, w, bar_h], fill=(15, 23, 42))
        d.ellipse([16, 14, 28, 26], fill=(239, 68, 68))
        d.ellipse([34, 14, 46, 26], fill=(245, 158, 11))
        d.ellipse([52, 14, 64, 26], fill=(16, 185, 129))
        d.text((78, 9), title, font=get_font("med", 18), fill=(203, 213, 225))

    content_h = h - bar_h
    fitted = ImageOps.fit(im.convert("RGB"), (w, content_h), method=Image.LANCZOS, centering=(0.5, 0.55))
    body.paste(fitted, (0, bar_h))

    card.paste(body, (0, 0), mask)
    cd = ImageDraw.Draw(card)
    cd.rounded_rectangle([1, 1, w - 2, h - 2], radius=26, outline=(*border_rgb, 230), width=border_w)
    return card


def paste_card_with_shadow(canvas_rgb: Image.Image, draw_rgba: ImageDraw.ImageDraw, card_rgba: Image.Image, x: int, y: int):
    w, h = card_rgba.size
    draw_rgba.rounded_rectangle([x + 4, y + 10, x + w + 4, y + h + 10], radius=26, fill=(0, 0, 0, 100))
    canvas_rgb.paste(card_rgba, (x, y), card_rgba)


def draw_centered_text(draw: ImageDraw.ImageDraw, y: int, text: str, font: ImageFont.FreeTypeFont, fill, shadow=True):
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    x = (W - tw) // 2
    if shadow:
        draw.text((x + 2, y + 4), text, font=font, fill=(0, 0, 0, 155))
    draw.text((x, y), text, font=font, fill=fill)


def draw_pill(draw: ImageDraw.ImageDraw, cy: int, text: str, bg_rgba, border_rgba, text_rgb, size: int = 28):
    f = get_font("heavy", size)
    bb = draw.textbbox((0, 0), text, font=f)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    pw, ph = tw + 56, th + 26
    x0, y0 = (W - pw) // 2, cy
    draw.rounded_rectangle([x0, y0, x0 + pw, y0 + ph], radius=ph // 2, fill=bg_rgba, outline=border_rgba, width=2)
    draw.text((x0 + 28, y0 + 10), text, font=f, fill=text_rgb)


def apply_top_scrim(arr: np.ndarray, scrim_h: int = 560, min_mul: float = 0.34) -> np.ndarray:
    """在实景视频上半区叠加柔和暗角渐变，保证实景画面通透同时大标题清晰可读。"""
    out = arr.astype(np.float32)
    grad = np.ones((H, 1, 1), dtype=np.float32)
    grad[:scrim_h, 0, 0] = np.linspace(min_mul, 1.0, scrim_h, dtype=np.float32)
    # 底部字幕位轻微压暗
    grad[1280:, 0, 0] = np.linspace(1.0, 0.55, H - 1280, dtype=np.float32)
    return np.clip(out * grad, 0, 255).astype(np.uint8)


def draw_subtitle_bar(canvas_rgb: Image.Image, text: str):
    if not text:
        return
    d = ImageDraw.Draw(canvas_rgb, "RGBA")
    f = get_font("heavy", 35)
    bb = d.textbbox((0, 0), text, font=f)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    if tw > 880:
        f = get_font("heavy", 30)
        bb = d.textbbox((0, 0), text, font=f)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
    pw = min(980, tw + 60)
    ph = th + 34
    x0 = (W - pw) // 2
    y0 = 1368
    d.rounded_rectangle([x0, y0 + 6, x0 + pw, y0 + ph + 6], radius=24, fill=(0, 0, 0, 120))
    d.rounded_rectangle([x0, y0, x0 + pw, y0 + ph], radius=24, fill=(9, 15, 32, 228), outline=(125, 211, 252, 195), width=2)
    tx = (W - tw) // 2
    ty = y0 + 14
    highlight = any(k in text for k in ("宝藏", "免费", "粉丝群", "自取"))
    d.text((tx, ty), text, font=f, fill=(254, 240, 138) if highlight else (255, 255, 255))


def build_cover_image(dorm_frame: np.ndarray, candy_ui: Image.Image) -> Image.Image:
    # 以真实大学宿舍糖果键盘实景为底 + 清晰自用种草大字，0 Logo 0 品牌名！
    arr = (dorm_frame.astype(np.float32) * 0.42).astype(np.uint8)
    bg = Image.fromarray(arr)
    d = ImageDraw.Draw(bg, "RGBA")

    draw_pill(d, 200, "★ 亲测巨上头的英语自用笨办法", (15, 23, 42, 195), (125, 211, 252, 220), (125, 211, 252), 30)
    draw_centered_text(d, 298, "背了几千个单词", get_font("heavy", 76), (255, 255, 255))
    draw_centered_text(d, 396, "还是写不出整句？", get_font("heavy", 76), (253, 224, 71))
    draw_centered_text(d, 504, "试试「看中文·敲英文」闯关！", get_font("heavy", 48), (103, 232, 249))

    # 裁掉顶部栏只展示 3D 插画 + 糖果蝴蝶结键盘
    ui_crop = candy_ui.crop((180, 140, candy_ui.width - 180, candy_ui.height - 20))
    shot_card = rounded_card_from_shot(ui_crop, 960, 680, "日常打卡实录 · 3D 情景图 + 糖果蝴蝶结键盘", (56, 189, 248), 4)
    paste_card_with_shadow(bg, d, shot_card, 60, 616)

    draw_pill(d, 1348, "★ 不用下载 · 每天免费畅练 30 分钟", (16, 185, 129, 238), (167, 243, 208, 255), (255, 255, 255), 32)
    return bg


def main():
    print("=== 1. 生成第一人称自用种草混音母带（零品牌名）===")
    master_wav, meta = build_audio_master()
    acts = meta["acts"]
    total_sec = meta["totalSec"]
    whip_t = meta["whipMoment"]
    total_frames = int(round(total_sec * FPS))
    print(f"  总时长: {total_sec:.2f}s ({total_frames} 帧)")

    ui_cloud = Image.open(UGC_SCREENS_DIR / "ui-01-cloud-rainbow.png").convert("RGB")
    ui_cat = Image.open(UGC_SCREENS_DIR / "ui-02-cute-cat.png").convert("RGB")
    ui_candy = Image.open(UGC_SCREENS_DIR / "ui-04-candy-ribbon.png").convert("RGB")
    ui_aitalk = Image.open(UGC_SCREENS_DIR / "ui-05-ai-talk.png").convert("RGB")

    print("=== 2. 预解码 muse-video 15s 真人实景片段与无标实机录屏 ===")
    broll_stuck = decode_video_vertical_full(BROLL_DIR / "broll_01_stuck.mp4", whip_t + 0.4)
    muse_kaoyan = decode_video_vertical_full(MUSE_UGC_DIR / "03-考研党自习室-赛博机械键盘-15s.mp4", 6.0, ss=4.0)
    muse_dorm = decode_video_vertical_full(MUSE_UGC_DIR / "04-女大学生宿舍-糖果蝴蝶结键盘-15s.mp4", 6.0, ss=0.5)
    muse_aitalk = decode_video_vertical_full(MUSE_UGC_DIR / "05-社恐口语自救-AI外教实时对话-15s.mp4", 6.0, ss=1.0)
    muse_mom = decode_video_vertical_full(MUSE_UGC_DIR / "01-母女伴学-云朵彩虹键盘-15s.mp4", 5.5, ss=0.8)
    muse_dad = decode_video_vertical_full(MUSE_UGC_DIR / "02-父子闯关PK-奶油萌猫键盘-15s.mp4", 5.5, ss=3.5)
    typing_win_frames = decode_typing_window(REC_DIR / "rec-02-practice-typing.mp4", 972, 680, 6.0)

    print("=== 3. 生成无品牌名竖屏高清封面图 ===")
    cover_im = build_cover_image(muse_dorm[0], ui_candy)
    cover_im.save(OUT_COVER_IN_BUNDLE, quality=92)

    bg_navy = make_vertical_gradient((8, 14, 32), (20, 38, 82), (10, 18, 38))
    bg_cta = make_vertical_gradient((10, 18, 42), (28, 52, 118), (9, 15, 32))

    # 第 4 幕 2x2 无标特色小卡
    cta_cards = [
        rounded_card_from_shot(ui_cloud.crop((180, 150, ui_cloud.width - 180, ui_cloud.height - 20)), 450, 300, "云朵彩虹软萌键盘", (125, 211, 252), 3),
        rounded_card_from_shot(ui_candy.crop((180, 150, ui_candy.width - 180, ui_candy.height - 20)), 450, 300, "糖果蝴蝶结马卡龙键盘", (249, 168, 212), 3),
        rounded_card_from_shot(ui_cat.crop((180, 150, ui_cat.width - 180, ui_cat.height - 20)), 450, 300, "奶油萌猫解压键盘", (253, 224, 71), 3),
        rounded_card_from_shot(ui_aitalk, 450, 300, "AI 口语陪练一对一对话", (167, 139, 250), 3),
    ]

    all_caps = [c for a in acts for c in a["captions"]]

    raw_mp4 = TMP_DIR / "douyin_ugc_video_only.mp4"
    enc = subprocess.Popen(
        [
            FFMPEG, "-y", "-v", "error",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
            "-c:v", "libx264", "-preset", "fast", "-crf", "20", "-pix_fmt", "yuv420p",
            str(raw_mp4),
        ],
        stdin=subprocess.PIPE,
    )

    print("=== 4. 逐帧合成 9:16 第一人称真实使用者种草画面 ===")
    for fi in range(total_frames):
        t = fi / FPS
        if fi == 0:
            enc.stdin.write(np.asarray(cover_im, dtype=np.uint8).tobytes())
            continue

        if t < acts[1]["segStart"]:
            # ── 第 1 幕：第一人称痛点共鸣 -> 考研自习室盲敲转折 ──
            if t < whip_t:
                idx = min(len(broll_stuck) - 1, int(t * FPS))
                arr = (broll_stuck[idx].astype(np.float32) * 0.50).astype(np.uint8)
                canvas = Image.fromarray(arr)
                d = ImageDraw.Draw(canvas, "RGBA")
                draw_pill(d, 206, "✕ 以前死记硬背单词表的痛", (127, 29, 29, 180), (252, 165, 165, 220), (254, 226, 226), 28)
                draw_centered_text(d, 296, "背了几千个单词", get_font("heavy", 68), (255, 255, 255))
                draw_centered_text(d, 388, "写句开口还是空白？", get_font("heavy", 68), (253, 224, 71))
            else:
                local_t = t - whip_t
                idx = min(len(muse_kaoyan) - 1, int(local_t * FPS))
                arr = apply_top_scrim(muse_kaoyan[idx], scrim_h=560, min_mul=0.35)
                canvas = Image.fromarray(arr)
                d = ImageDraw.Draw(canvas, "RGBA")
                draw_pill(d, 206, "✓ 换个思路 · 让手脑耳一起动", (6, 78, 59, 195), (110, 231, 183, 235), (167, 243, 208), 28)
                draw_centered_text(d, 296, "别再只拿眼睛看单词", get_font("heavy", 64), (255, 255, 255))
                draw_centered_text(d, 386, "亲手把整句敲出来！", get_font("heavy", 68), (56, 189, 248))

        elif t < acts[2]["segStart"]:
            # ── 第 2 幕：无标敲句实录 -> 女大宿舍糖果键盘 -> 社恐居家 AI 口语对练 ──
            act_t = t - acts[1]["segStart"]
            act_p = act_t / max(0.01, acts[1]["segDur"])
            if act_p < 0.36:
                canvas = Image.fromarray(bg_navy)
                d = ImageDraw.Draw(canvas, "RGBA")
                draw_pill(d, 188, "★ 自用宝藏练法 · 越敲越上头", (30, 58, 138, 195), (125, 211, 252, 220), (186, 230, 253), 27)
                draw_centered_text(d, 268, "看中文 · 敲英文整句", get_font("heavy", 62), (255, 255, 255))
                draw_centered_text(d, 348, "3D 情景图 + 语法拆解当场懂", get_font("heavy", 42), (56, 189, 248))

                v_idx = min(len(typing_win_frames) - 1, int(act_t * FPS))
                win_im = Image.fromarray(typing_win_frames[v_idx]).convert("RGB")
                win_card = rounded_card_from_shot(win_im, 972, 700, "真实敲句打卡 · 奶油萌猫键盘实录", (56, 189, 248), 4)
                paste_card_with_shadow(canvas, d, win_card, 54, 438)

                tags = ["云朵彩虹键盘", "糖果蝴蝶结键盘", "奶油萌猫键盘"]
                tag_font = get_font("heavy", 26)
                for ti, tg in enumerate(tags):
                    bx = 54 + ti * 330
                    d.rounded_rectangle([bx, 1178, bx + 312, 1252], radius=20, fill=(15, 23, 42, 195), outline=(56, 189, 248, 185), width=2)
                    tb = d.textbbox((0, 0), tg, font=tag_font)
                    tw = tb[2] - tb[0]
                    d.text((bx + (312 - tw) // 2, 1198), tg, font=tag_font, fill=(224, 242, 254))
            elif act_p < 0.68:
                sub_t = act_t - acts[1]["segDur"] * 0.36
                idx = min(len(muse_dorm) - 1, max(0, int(sub_t * FPS)))
                arr = apply_top_scrim(muse_dorm[idx], scrim_h=540, min_mul=0.34)
                canvas = Image.fromarray(arr)
                d = ImageDraw.Draw(canvas, "RGBA")
                draw_pill(d, 198, "★ 多款软萌键盘 · 打字像玩音游", (131, 24, 67, 195), (249, 168, 212, 230), (252, 231, 243), 28)
                draw_centered_text(d, 286, "云朵 · 糖果 · 小猫键盘", get_font("heavy", 60), (255, 255, 255))
                draw_centered_text(d, 368, "清脆连击音效巨解压！", get_font("heavy", 52), (253, 224, 71))
            else:
                sub_t = act_t - acts[1]["segDur"] * 0.68
                idx = min(len(muse_aitalk) - 1, max(0, int(sub_t * FPS)))
                arr = apply_top_scrim(muse_aitalk[idx], scrim_h=540, min_mul=0.34)
                canvas = Image.fromarray(arr)
                d = ImageDraw.Draw(canvas, "RGBA")
                draw_pill(d, 198, "★ 社恐练口语福音 · 随时开口", (76, 29, 149, 200), (196, 181, 253, 235), (237, 233, 254), 28)
                draw_centered_text(d, 286, "AI 语音搭子一对一陪练", get_font("heavy", 58), (255, 255, 255))
                draw_centered_text(d, 368, "说错了也不尴尬 · 实时润色", get_font("heavy", 46), (125, 211, 252))

        elif t < acts[3]["segStart"]:
            # ── 第 3 幕：母女云朵键盘伴学 + 父子萌猫键盘闯关PK + 每天免费半小时 ──
            act_t = t - acts[2]["segStart"]
            act_p = act_t / max(0.01, acts[2]["segDur"])
            if act_p < 0.52:
                idx = min(len(muse_mom) - 1, max(0, int(act_t * FPS)))
                arr = apply_top_scrim(muse_mom[idx], scrim_h=540, min_mul=0.35)
                canvas = Image.fromarray(arr)
                d = ImageDraw.Draw(canvas, "RGBA")
                draw_pill(d, 196, "★ 宝妈实测省心 · 同步新课标单元", (6, 78, 59, 195), (110, 231, 183, 230), (167, 243, 208), 28)
                draw_centered_text(d, 284, "娃自己盯着云朵键盘闯关", get_font("heavy", 58), (255, 255, 255))
                draw_centered_text(d, 366, "再也不用扯嗓子报听写了！", get_font("heavy", 50), (253, 224, 71))
            else:
                sub_t = act_t - acts[2]["segDur"] * 0.52
                idx = min(len(muse_dad) - 1, max(0, int(sub_t * FPS)))
                arr = apply_top_scrim(muse_dad[idx], scrim_h=540, min_mul=0.35)
                canvas = Image.fromarray(arr)
                d = ImageDraw.Draw(canvas, "RGBA")
                draw_pill(d, 196, "★ 小初高同步 · 四六级考研全覆盖", (30, 58, 138, 195), (125, 211, 252, 230), (186, 230, 253), 28)
                draw_centered_text(d, 284, "网页打开就能直接练", get_font("heavy", 60), (255, 255, 255))
                draw_centered_text(d, 366, "像闯关游戏一样根本停不下来", get_font("heavy", 46), (103, 232, 249))

                bp = ease_out_back(min(1.0, (act_p - 0.52) * 3.8))
                by = int(1204 + (1.0 - bp) * 36)
                d.rounded_rectangle([60, by + 6, 1020, by + 112], radius=28, fill=(0, 0, 0, 115))
                d.rounded_rectangle([60, by, 1020, by + 106], radius=28, fill=(16, 185, 129, 242), outline=(254, 240, 138, 255), width=3)
                draw_centered_text(d, by + 28, "★ 不用下载软件 · 每天免费畅练 30 分钟！", get_font("heavy", 38), (255, 255, 255))

        else:
            # ── 第 4 幕：零品牌名悬念收尾 -> 指路左上角头像进【粉丝群】看群公告自取 ──
            canvas = Image.fromarray(bg_cta)
            d = ImageDraw.Draw(canvas, "RGBA")
            act_t = t - acts[3]["segStart"]

            pulse = int(6 * math.sin(act_t * 5.5))
            d.rounded_rectangle([54, 184 + pulse, 1026, 290 + pulse], radius=26, fill=(0, 0, 0, 115))
            d.rounded_rectangle(
                [54, 178 + pulse, 1026, 284 + pulse],
                radius=26,
                fill=(245, 158, 11, 246),
                outline=(254, 249, 195, 255),
                width=3,
            )
            draw_centered_text(d, 206 + pulse, "↖ 点我左上角头像 · 进【粉丝群】自取同款入口", get_font("heavy", 36), (15, 23, 42), shadow=False)

            draw_centered_text(d, 322, "评论区问疯的英语宝藏网站", get_font("heavy", 56), (255, 255, 255))
            draw_centered_text(d, 402, "群公告已放好入口与体验伴学码！", get_font("heavy", 44), (56, 189, 248))

            # 2x2 四大高辨识度无标画面卡
            positions = [(72, 486), (558, 486), (72, 814), (558, 814)]
            for gi, (gx, gy) in enumerate(positions):
                pop = ease_out_back(min(1.0, max(0.0, (act_t - gi * 0.08) * 3.8)))
                dy = int((1.0 - pop) * 32)
                paste_card_with_shadow(canvas, d, cta_cards[gi], gx, gy + dy)

            steps = [
                ("第 1 步", "点我左上角头像进主页"),
                ("第 2 步", "点进【粉丝群】看群公告"),
                ("第 3 步", "自取入口免费练 30 分钟"),
            ]
            for si, (st_k, st_v) in enumerate(steps):
                sx = 60 + si * 326
                d.rounded_rectangle([sx, 1156, sx + 308, 1280], radius=20, fill=(15, 23, 42, 220), outline=(96, 165, 250, 175), width=2)
                d.text((sx + 22, 1174), st_k, font=get_font("heavy", 24), fill=(253, 224, 71))
                d.text((sx + 22, 1218), st_v, font=get_font("med", 22), fill=(241, 245, 249))

        cur_cap = ""
        for cap in all_caps:
            if cap["start"] <= t <= cap["end"]:
                cur_cap = cap["text"]
                break
        draw_subtitle_bar(canvas, cur_cap)

        enc.stdin.write(np.asarray(canvas, dtype=np.uint8).tobytes())

    enc.stdin.close()
    enc.wait()

    print("=== 5. 执行 -16 LUFS 抖音响度归一化并内嵌无品牌名竖屏封面 ===")
    loud_wav = TMP_DIR / "douyin_ugc_loudnorm.wav"
    subprocess.run(
        [
            FFMPEG, "-y", "-v", "error", "-i", str(master_wav),
            "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
            "-ar", str(SR), "-ac", "2", str(loud_wav),
        ],
        check=True,
    )

    subprocess.run(
        [
            FFMPEG, "-y", "-v", "error",
            "-i", str(raw_mp4),
            "-i", str(loud_wav),
            "-i", str(OUT_COVER_IN_BUNDLE),
            "-map", "0:v:0",
            "-map", "1:a:0",
            "-map", "2:v:0",
            "-c:v:0", "copy",
            "-c:a", "aac", "-b:a", "192k",
            "-c:v:1", "mjpeg",
            "-disposition:v:1", "attached_pic",
            "-movflags", "+faststart",
            str(OUT_IN_BUNDLE),
        ],
        check=True,
    )

    OUT_SHORTCUT.write_bytes(OUT_IN_BUNDLE.read_bytes())
    # 清理旧版带品牌名的快捷副本（如存在）避免合伙人误发
    old_shortcut = PACK_ROOT / "喵学未来-抖音合伙人直发成品片-2026-12.mp4"
    old_shortcut.unlink(missing_ok=True)

    mb = OUT_IN_BUNDLE.stat().st_size / (1024 * 1024)
    print(f"\n✅ 第一人称无品牌名抖音成片制作完成: {OUT_IN_BUNDLE} ({mb:.2f} MB)")
    print(f"✅ 快捷预览副本: {OUT_SHORTCUT}")


if __name__ == "__main__":
    main()
