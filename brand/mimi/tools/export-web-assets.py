#!/usr/bin/env python3
"""从 brand/mimi/webp/mimi-ai-{1,2,3}.webp 导出网站用的轻量素材到 public/mimi/。

产出四支动画 + 两张静态图：
  mimi-sleep.webp       睡觉呼吸循环（动画一）
  mimi-awake.webp       醒来：躺 → 坐（动画二，只播一次）
  mimi-sit.webp         端坐循环（动画三）
  mimi-awake-back.webp  动画二**倒放**：坐 → 躺，供「坐 → 睡」方向用
  mimi-{sleep,sit}-static.png  静态降级 + 面板头像

要点：
- 统一画布：三支视频取并集 bbox（含 6px padding）后统一裁剪，保证睡觉/互动/坐立
  三态切换时猫不会跳位。
- 预乘缩放：直通 alpha 直接 LANCZOS 会在半透明边缘产生暗边，先 premultiply 再缩放
  再 unpremultiply。
- 12fps：隔帧抽取（源 24fps → 输出 12fps，83ms/帧）；364px 宽足够 2x 视网膜显示。
- 静态降级：各态首帧出 PNG（prefers-reduced-motion 用 + 聊天面板头像）。

2026-11 修「腿部几帧来回闪白」（用户反馈 mimi-flash）：
  症状：动画一里腿/肚子上一块区域整块发白，来回闪。
  根因：白毛、白肚皮正好压在暖色判据（R-B）的阈值边上，抠像时 alpha 会在**整帧**
        级别翻转（实测同一块区域 24fps 下在 ~5530 / ~4670 个不透明像素之间跳，
        单帧内整块一起变），于是浏览器里这块就透出页面底色 —— 浅色主题是白底，
        看起来就是「闪白」。注意它跟「猫在动」不同：动是逐像素缓慢渐变，
        这个是一帧之内整块 0.1 ↔ 1.0。
  修法：deflash() 用**相邻帧的时间中值**重建这些被抠坏的帧 —— 中值帧里这块是实心的，
        就直接搬中值像素（不凭空生成颜色，白毛明暗原样保留）。同时要求中值 alpha
        必须实心才动手，避免把真正的运动边缘糊掉。

循环/单向规则（用户钦定）：动画一/三无限循环；动画二只播一次。
- 动画一（睡觉）源视频 97 帧里跑了约 1.8 个呼吸周期，整段循环会在结尾跳一下
  （实测首尾帧差 14.8，正常相邻帧差只有 3~4）→ LOOP_RANGE 取首尾对齐的一段。
- 动画二（醒来）播完定格在坐姿末帧，前端接动画三循环。另出一支**倒放**
  （mimi-awake-back.webp，同样 loop=1），供「坐 → 睡」方向用：倒放的醒来
  就是躺下，比拿正放素材硬切回睡觉自然得多。
"""

import os
import sys
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = {
    "sleep": os.path.normpath(os.path.join(ROOT, "..", "webp", "mimi-ai-1.webp")),
    "awake": os.path.normpath(os.path.join(ROOT, "..", "webp", "mimi-ai-2.webp")),
    "sit": os.path.normpath(os.path.join(ROOT, "..", "webp", "mimi-ai-3.webp")),
}
OUT_DIR = os.path.normpath(os.path.join(ROOT, "..", "..", "..", "public", "mimi"))
OUT_W = 364          # 显示约 176-190 CSS px，留 2x 余量
FPS_DIV = 2          # 24fps → 12fps
QUALITY = 72
PAD = 6

# 统一画布 (x0, x1, y0, y1)：首次全量导出时由三态所有帧的并集算出（含 6px padding），
# 之后固定不变 —— 否则单独重导某一态会算出不同画布，三态切换时猫会跳位。
CROP = (35, 640, 0, 360)

# 结尾裁帧数（@24fps）：用户要求 (2)/awake 裁掉最后 0.5s = 12 帧（97 → 85 帧）
TRIM_TAIL = {"awake": 12}

# 循环区间（@24fps，左闭右开）；不写就是整段。
# sleep：[3, 58) 首尾帧几乎同姿态（差 3.2，等同于正常相邻帧），呼吸循环无缝；
#        整段 97 帧会在 4s 处跳一下，而且跳的时候肚子正好在吸气末，最显眼。
LOOP_RANGE = {"sleep": (3, 58)}

# 循环规则：动画一/三无限循环；动画二只播一次——播完定格在坐姿末帧，
# 由前端接上动画三循环（衔接：坐好 → 坐姿循环）
LOOP = {"sleep": 0, "awake": 1, "sit": 0, "awake-back": 1}


def load_frames(path):
    im = Image.open(path)
    frames = []
    for k in range(im.n_frames):
        im.seek(k)
        frames.append(np.asarray(im.convert("RGBA")).copy())
    return frames


def frame_bbox(a, thr=8):
    op = a[:, :, 3] > thr
    rows = np.where(op.any(1))[0]
    cols = np.where(op.any(0))[0]
    return rows.min(), rows.max(), cols.min(), cols.max()


def premul_resize(a, w_out):
    h, w = a.shape[:2]
    h_out = int(round(h * w_out / w))
    f = a.astype(np.float32)
    al = f[:, :, 3:4] / 255.0
    pm = np.dstack([f[:, :, :3] * al, f[:, :, 3]])
    im = Image.fromarray(np.clip(pm, 0, 255).astype(np.uint8)).resize((w_out, h_out), Image.LANCZOS)
    o = np.asarray(im).astype(np.float32)
    a2 = o[:, :, 3:4] / 255.0
    rgb = np.clip(o[:, :, :3] / np.maximum(a2, 1e-3), 0, 255)
    return np.dstack([rgb, o[:, :, 3]]).astype(np.uint8)


# ---------------------------------------------------------------- 闪白修复

# 只给「睡觉」这支做闪白修复：
# 睡觉是原地呼吸，正常帧的「中值说实心、本帧却透明」只有几十 px，被抠坏时 ~900px，
# 阈值 150 分得很干净；而醒/坐立有大动作（实测 200~1700px），用同一判据会把真实运动
# 当成错误「补实」，反而把动作糊住 —— 那两支不动。
DEFLASH = {"sleep": True}

# 判定「这一帧被抠坏了」：中值说这块该实心，本帧却有超过这么多像素是透明的。
# 实测被抠坏的帧一次掉 ~900px（整块一起），正常呼吸的运动边缘只有几十 px，取 150 很安全。
NEED_PX = 150
# 时间窗口半径（帧）。±5 @24fps ≈ 0.42s，猫几乎不动，中值仍然是这张图。
MED_RAD = 5
# alpha 差多少才算「这块被抠掉了」；正常运动边缘的渐变远小于这个值
ALPHA_JUMP = 90


def _dilate(mask, r):
    """1px 步长的 4 邻域膨胀 r 次（r 很小，直接切片搬）—— 用来把修复面往外
    糊一点，盖住和中值之间的接缝（1px 的 alpha 台阶会变成一圈白边）。"""
    m = mask.copy()
    for _ in range(r):
        n = m.copy()
        n[1:, :] |= m[:-1, :]
        n[:-1, :] |= m[1:, :]
        n[:, 1:] |= m[:, :-1]
        n[:, :-1] |= m[:, 1:]
        m = n
    return m


def _window(n, t, rad, wrap):
    if wrap:
        return [(t + d) % n for d in range(-rad, rad + 1)]
    return [min(max(t + d, 0), n - 1) for d in range(-rad, rad + 1)]


def deflash(frames, wrap=True):
    """抹掉「整块透明」的单帧错误，返回修好的帧列表。

    步骤：
    1. 逐帧取邻域时间中值图像；
    2. 统计「中值实心、本帧却透明」的像素数，超过 NEED_PX 就认为这帧被抠坏了
       —— 这类错误是整块一起翻，跟真正在动的边缘（几十 px、渐变）区分得开；
    3. 只在这些像素上用中值像素覆盖：只补漏，不碰真正在动的边缘。

    不生成任何新颜色：中值本身就是相邻帧里真实存在的像素。
    用整帧面积做判断是不行的 —— 呼吸本身就有 ±1k px 的起伏，会把真错误淹没。
    """
    n = len(frames)
    A = np.stack(frames).astype(np.float32)
    bad, fixed_px = [], 0
    for t in range(n):
        med = np.median(A[_window(n, t, MED_RAD, wrap)], axis=0)
        need = (med[:, :, 3] >= 200) & (med[:, :, 3] - A[t][:, :, 3] > ALPHA_JUMP)
        cnt = int(need.sum())
        if cnt < NEED_PX:
            continue
        bad.append(t)
        # 只「补实」不「挖空」：区域里只接受比本帧更不透明的中值像素。
        # 直接整块覆盖会把中值帧自己的毛发边缘渐变也搬过来，在实心毛里留一圈半透明白线。
        region = _dilate(need, 2)
        use_med = region & (med[:, :, 3] > A[t][:, :, 3] + 10)
        A[t][use_med] = med[use_med]
        fixed_px += int(use_med.sum())
    return [A[i].astype(np.uint8) for i in range(n)], bad, fixed_px


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    only = set(sys.argv[1:]) or None
    data = {}
    for name, p in SRC.items():
        if only is not None and name not in only:
            continue
        fr = load_frames(p)
        lo, hi = LOOP_RANGE.get(name, (0, len(fr)))
        if (lo, hi) != (0, len(fr)):
            print(f"  {name}: 取循环区间 [{lo},{hi}) —— 源视频不是首尾对齐的循环")
            fr = fr[lo:hi]
        cut = TRIM_TAIL.get(name)
        if cut:
            fr = fr[: len(fr) - cut]
            print(f"  {name}: 裁掉结尾 {cut} 帧（0.5s）→ {len(fr)} 帧")
        if DEFLASH.get(name):
            fr, bad, px = deflash(fr, wrap=LOOP[name] == 0)
            print(f"  {name}: 闪白修复 坏帧 {len(bad)} 帧 {bad} 修补 {px}px → {len(fr)} 帧")
        else:
            print(f"  {name}: 跳过闪白修复（有真实动作，中值判据会误伤）→ {len(fr)} 帧")
        data[name] = fr

    if "awake" in data:
        # 倒放：坐 → 躺下。loop=1 只播一次，播完定格在「睡着」那一帧，前端淡入睡觉层
        data["awake-back"] = data["awake"][::-1]
        print(f"  awake-back: 由 awake 倒放得到 {len(data['awake-back'])} 帧（坐→睡）")

    x0, x1, y0, y1 = CROP
    print(f"统一画布 crop x[{x0}:{x1}] y[{y0}:{y1}]  → {x1-x0}x{y1-y0}")

    for name, frames in data.items():
        cropped = [a[y0:y1, x0:x1] for a in frames]
        small = [premul_resize(a, OUT_W) for a in cropped]
        keep = small[::FPS_DIV]
        dur = int(round(1000 * FPS_DIV / 24))
        out_webp = os.path.join(OUT_DIR, f"mimi-{name}.webp")
        Image.fromarray(keep[0]).save(
            out_webp, save_all=True, append_images=[Image.fromarray(f) for f in keep[1:]],
            duration=dur, loop=LOOP[name], quality=QUALITY, method=6, format="WEBP")
        # 倒放素材不覆盖静态降级图（它的首帧是坐姿末帧，不是睡觉/坐立的标准姿态）
        if name != "awake-back":
            out_png = os.path.join(OUT_DIR, f"mimi-{name}-static.png")
            Image.fromarray(small[0]).save(out_png, optimize=True)
        kb = lambda p: os.path.getsize(p) / 1024
        print(f"  mimi-{name}: {len(keep)} 帧 {keep[0].shape[1]}x{keep[0].shape[0]}  "
              f"webp {kb(out_webp):.0f}KB" + ("" if name == "awake-back" else f"  png {kb(out_png):.0f}KB"))


if __name__ == "__main__":
    main()
