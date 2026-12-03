#!/usr/bin/env python3
"""生成「直播绿幕模式」配色覆盖表（practice-chroma-safe.css）。

为什么需要生成器：
    练习页的绿/青配色散落在 practice.css（自动抽取，316 处）、practice-ui-tuning.css
    等 11 个样式表的字面量里，手写覆盖必然漏。这里按 HSL 色相扫描所有练习页 CSS，
    把「绿(70–168°) / 青(168–200°)」的每个颜色替换成「琥珀(30°) / 蓝(214°)」，
    并保留原来的选择器、媒体查询、透明度与 !important，输出一份独立样式表。

约束：
    · 只改写颜色字面量，不动任何图片/视频/画布规则（配图必须保留原色）。
    · 覆盖表用 `html.chroma-safe` 前缀：设置面板与弹窗 portal 到 body，
      只有文档级类才能连它们一起覆盖。
    · @keyframes 里的颜色不在扫描范围内（动画名全局共享，改色要另起名字）；
      目前只有两处青色脉冲，已用 chroma-* 变体在文件尾部单独覆盖，
      生成时若再发现新的 keyframes 会打印提醒去补变体。

用法：
    python3 scripts/gen-chroma-safe-css.py            # 重新生成
    python3 scripts/gen-chroma-safe-css.py --check    # 只校验产物是否最新
"""
from __future__ import annotations

import re
import sys
from colorsys import hls_to_rgb, rgb_to_hls
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CSS_DIR = ROOT / "src/app/home/learn"
OUT = CSS_DIR / "practice-chroma-safe.css"
SOURCES = [
    "practice.css",
    "practice-ui-tuning.css",
    "practice-active-slot.css",
    "practice-settings-panel.css",
    "mode-switcher.css",
    "practice-loading.css",
    "fingering-practice.css",
    "practice-keyboard.css",
    "practice-faq.css",
    "exit-practice-modal.css",
    "practice-fonts.css",
    "practice-soft-theme.css",
]
SKIP_SELECTOR = re.compile(r"\b(img|video|canvas|picture)\b", re.I)

GREEN_RANGE = (70.0, 168.0)
CYAN_RANGE = (168.0, 200.0)
GREEN_TARGET_HUE = 30.0   # 琥珀/橙：与视频跟练页的 done 态一致
CYAN_TARGET_HUE = 214.0   # 蓝：与视频跟练页的 accent 一致


def hex_to_rgb(token: str) -> tuple[float, float, float, float] | None:
    if not token.startswith("#"):
        return None
    body = token[1:]
    if len(body) == 3:
        body = "".join(c * 2 for c in body)
    if len(body) not in (6, 8):
        return None
    try:
        r, g, b = (int(body[i : i + 2], 16) / 255 for i in (0, 2, 4))
        a = int(body[6:8], 16) / 255 if len(body) == 8 else 1.0
    except ValueError:
        return None
    return r, g, b, a


def rgb_tuple(parts: list[str], alpha: str | None) -> tuple[float, float, float, float] | None:
    try:
        nums = [float(p) for p in parts]
    except ValueError:
        return None
    if len(nums) != 3:
        return None
    try:
        a = float(alpha) if alpha is not None else 1.0
    except ValueError:
        a = 1.0
    return nums[0] / 255, nums[1] / 255, nums[2] / 255, max(0.0, min(1.0, a))


def map_color(rgba: tuple[float, float, float, float]) -> str | None:
    r, g, b, a = rgba
    h, l, s = rgb_to_hls(r, g, b)
    hue = h * 360
    if s < 0.12 or l < 0.04 or l > 0.97:
        return None
    if GREEN_RANGE[0] <= hue <= GREEN_RANGE[1]:
        target = GREEN_TARGET_HUE
    elif CYAN_RANGE[0] < hue <= CYAN_RANGE[1]:
        target = CYAN_TARGET_HUE
    else:
        return None
    nr, ng, nb = hls_to_rgb(target / 360, l, s)
    ri, gi, bi = (round(v * 255) for v in (nr, ng, nb))
    if a >= 0.999:
        return f"#{ri:02x}{gi:02x}{bi:02x}"
    return f"rgba({ri}, {gi}, {bi}, {a:g})"


COLOR_RE = re.compile(
    r"""
    \#[0-9a-fA-F]{8}\b
  | \#[0-9a-fA-F]{6}\b
  | \#[0-9a-fA-F]{3}\b
  | \brgba?\(\s*[\d.]+(?:\s*,\s*[\d.]+){2}(?:\s*,\s*[\d.]+%?)?\s*\)
  | \brgba?\(\s*[\d.]+\s+[\d.]+\s+[\d.]+(?:\s*/\s*[\d.]+%?)?\s*\)
    """,
    re.X,
)


def parse_color_token(token: str) -> tuple[float, float, float, float] | None:
    rgba = hex_to_rgb(token)
    if rgba is not None:
        return rgba
    inner = token[token.index("(") + 1 : token.rindex(")")]
    if "," in inner:
        parts = [p.strip() for p in inner.split(",")]
    else:
        head, _, alpha = inner.partition("/")
        parts = head.split() + [alpha.strip()] if alpha.strip() else head.split()
    if len(parts) == 4:
        return rgb_tuple(parts[:3], parts[3])
    if len(parts) == 3:
        return rgb_tuple(parts, None)
    return None


def transform_value(value: str) -> tuple[str, bool]:
    changed = False

    def repl(m: re.Match[str]) -> str:
        nonlocal changed
        token = m.group(0)
        rgba = parse_color_token(token)
        if rgba is None:
            return token
        mapped = map_color(rgba)
        if mapped is None:
            return token
        changed = True
        return mapped

    return COLOR_RE.sub(repl, value), changed


def saturation_of(token: str) -> float:
    rgba = parse_color_token(token)
    if rgba is None:
        return 0.0
    _, lightness, saturation = rgb_to_hls(rgba[0], rgba[1], rgba[2])
    # 渐变两端的近白/近黑色标饱和度也是 1，直接取最大饱和度会选中近白，
    # 这里按「离中灰越远越有颜色」加权，等价于挑最能代表这条渐变的那一档。
    return saturation * (1 - abs(2 * lightness - 1))


def solid_text_color(value: str) -> str | None:
    """渐变文字在绿幕模式下退化成单色：取渐变里饱和度最高的一个色标。"""
    stops: list[str] = []

    def repl(m: re.Match[str]) -> str:
        token = m.group(0)
        rgba = parse_color_token(token)
        if rgba is None:
            return token
        mapped = map_color(rgba)
        if mapped is not None:
            stops.append(mapped)
        return token

    COLOR_RE.sub(repl, value)
    if not stops:
        return None
    return max(stops, key=saturation_of)


def split_top(text: str, sep: str) -> list[str]:
    out, depth, buf, quote = [], 0, "", None
    for ch in text:
        if quote:
            buf += ch
            if ch == quote:
                quote = None
            continue
        if ch in "\"'":
            quote = ch
            buf += ch
            continue
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        if ch == sep and depth == 0:
            out.append(buf)
            buf = ""
        else:
            buf += ch
    out.append(buf)
    return out


def strip_comments(text: str) -> str:
    return re.sub(r"/\*.*?\*/", "", text, flags=re.S)


def parse_blocks(text: str):
    """把样式表切成 ('rule', selector, body) / ('at', prelude, body) / ('at-stmt', prelude)。"""
    i, n = 0, len(text)
    while i < n:
        while i < n and text[i] in " \t\r\n;":
            i += 1
        if i >= n:
            break
        start = i
        quote = None
        while i < n:
            ch = text[i]
            if quote:
                if ch == quote:
                    quote = None
            elif ch in "\"'":
                quote = ch
            elif ch == "}":
                break
            elif ch == ";":
                yield ("at-stmt", text[start:i].strip(), "")
                i += 1
                break
            elif ch == "{":
                break
            i += 1
        if i >= n or text[i] != "{":
            continue
        head = text[start:i].strip()
        i += 1
        depth, body_start, quote = 1, i, None
        while i < n:
            ch = text[i]
            if quote:
                if ch == quote:
                    quote = None
            elif ch in "\"'":
                quote = ch
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    break
            i += 1
        yield ("at" if head.startswith("@") else "rule", head, text[body_start:i])
        i += 1


def decls_of(body: str):
    for chunk in split_top(body, ";"):
        if ":" not in chunk:
            continue
        prop, _, value = chunk.partition(":")
        prop = prop.strip()
        if not prop:
            continue
        yield prop, value.strip()


def prefix_selector(sel: str) -> str:
    sel = sel.strip()
    if sel.startswith("html"):
        return "html.chroma-safe" + sel[4:]
    if sel.startswith(":root"):
        return "html.chroma-safe" + sel[5:]
    return f"html.chroma-safe {sel}"


def build() -> str:
    rules: list[str] = []
    skipped_keyframes: list[str] = []

    def walk(text: str, wrapper: list[str]) -> None:
        for kind, head, body in parse_blocks(text):
            if kind == "at-stmt":
                continue
            if kind == "rule":
                if SKIP_SELECTOR.search(head):
                    continue
                decls = list(decls_of(body))
                if not decls:
                    continue
                gradient_text = any(
                    prop.lower() in ("background-clip", "-webkit-background-clip")
                    and value.strip().lower() == "text"
                    for prop, value in decls
                )
                emitted: list[tuple[str, str]] = []
                if gradient_text:
                    # 渐变文字：保留 background-clip:text 会把渐变铺满整块元素
                    # （绿幕模式曾因此把课节标题渲染成蓝色色块）。这里直接退化成
                    # 单色文字——绿幕只看颜色是否安全，不需要保留渐变装饰。
                    gradient = next(
                        (v for p, v in decls if p.lower() in ("background", "background-image")),
                        "",
                    )
                    solid = solid_text_color(gradient) or "#dbeafe"
                    for prop, value in decls:
                        if prop.lower() in (
                            "background",
                            "background-image",
                            "background-clip",
                            "-webkit-background-clip",
                            "background-color",
                            "color",
                            "-webkit-text-fill-color",
                        ):
                            continue
                        emitted.append((prop, value))
                    emitted.append(("background", "none"))
                    emitted.append(("-webkit-text-fill-color", "currentColor"))
                    emitted.append(("color", solid))
                else:
                    touched = False
                    for prop, value in decls:
                        new_value, ok = transform_value(value)
                        touched = touched or ok
                        emitted.append((prop, new_value if ok else value))
                    if not touched:
                        continue
                sels = [prefix_selector(s) for s in split_top(head, ",")]
                inner = "".join(f"{prop}: {value};" for prop, value in emitted)
                rules.append((",\n".join(sels), inner, list(wrapper)))
                continue
            name = head.split()[0].lower()
            inner_text = strip_comments(body)
            if name in ("@keyframes", "-webkit-keyframes"):
                if any(transform_value(v)[1] for _, v in decls_of(body)):
                    skipped_keyframes.append(head)
                continue
            if name in ("@font-face", "@page", "@property"):
                continue
            walk(inner_text, wrapper + [head])

    for name in SOURCES:
        path = CSS_DIR / name
        if not path.exists():
            print(f"warn: missing {path}", file=sys.stderr)
            continue
        walk(strip_comments(path.read_text()), [])

    if skipped_keyframes:
        # 这两处已经用 chroma-* 变体单独覆盖；将来若冒出新名字，提醒去补变体。
        print(
            "note: keyframes 含绿/青，需确认已有 chroma-* 变体：" + "、".join(skipped_keyframes),
            file=sys.stderr,
        )

    out = [
        "/* 本文件由 scripts/gen-chroma-safe-css.py 生成，请勿手改。",
        "",
        "   直播绿幕模式：把练习界面的绿/青色换成琥珀/蓝，避免 OBS 等绿幕抠像把",
        "   文字、输入槽、进度条当成背景抠掉。配图（img/video/canvas）保留原色。",
        "",
        f"   生成源：{'、'.join(SOURCES)}",
        "*/",
        "",
    ]
    depth = 0
    current: list[str] = []
    for selector, inner, wrapper in rules:
        if wrapper != current:
            prefix = 0
            while prefix < len(current) and prefix < len(wrapper) and current[prefix] == wrapper[prefix]:
                prefix += 1
            while depth > prefix:
                depth -= 1
                out.append("  " * depth + "}")
            for at in wrapper[prefix:]:
                out.append("  " * depth + at + " {")
                depth += 1
            current = list(wrapper)
        out.append("  " * depth + selector.replace("\n", "\n" + "  " * depth) + " {")
        for piece in inner.split(";"):
            piece = piece.strip()
            if piece:
                out.append("  " * (depth + 1) + piece + ";")
        out.append("  " * depth + "}")
        out.append("")
    while depth > 0:
        depth -= 1
        out.append("  " * depth + "}")
    out.append("")
    out.append("/* 两处青色脉冲动画：颜色写在 @keyframes 里，改色必须换一个动画名，")
    out.append("   否则会连非绿幕状态一起改掉（同一个 keyframes 全局共享）。 */")
    out.append("@keyframes chroma-sentence-image-glow {")
    out.append("  0%, 100% { box-shadow: 0 5px 20px rgba(0, 0, 0, 0.28), 0 0 14px rgba(96, 165, 250, 0.05); }")
    out.append("  50% { box-shadow: 0 8px 26px rgba(0, 0, 0, 0.34), 0 0 22px rgba(96, 165, 250, 0.16); }")
    out.append("}")
    out.append("@keyframes chroma-shortcut-pulse {")
    out.append("  0%, 100% { box-shadow: 0 0 0 0 rgba(96, 165, 250, 0); }")
    out.append("  50% { box-shadow: 0 0 0 3px rgba(96, 165, 250, 0.15); }")
    out.append("}")
    out.append("html.chroma-safe .practice-shell .full-sentence-image.has-image {")
    out.append("  animation-name: chroma-sentence-image-glow;")
    out.append("}")
    out.append("html.chroma-safe .practice-shell[data-theme=\"light\"] .full-sentence-image.has-image {")
    out.append("  animation-name: sentence-image-glow-light;")
    out.append("}")
    out.append("html.chroma-safe .practice-shell .shortcut-row.recording {")
    out.append("  animation-name: chroma-shortcut-pulse;")
    out.append("}")
    out.append("")
    out.append("/* 内联样式兜底：软键盘「确认」按钮的颜色写在 React style 里，")
    out.append("   样式表只有 !important 才压得住；其余内联色都走变量或 CSS 类。 */")
    out.append("html.chroma-safe .soft-kb-confirm {")
    for prop, value in [
        ("border-color", "rgba(96, 165, 250, 0.6)"),
        ("background", "#2563eb"),
        ("color", "#f8fafc"),
        ("box-shadow", "0 8px 24px rgba(37, 99, 235, 0.38)"),
    ]:
        out.append(f"  {prop}: {value} !important;")
    out.append("}")
    out.append("")
    out.append("")
    return "\n".join(out)


def main() -> int:
    css = build()
    if "--check" in sys.argv:
        if OUT.exists() and OUT.read_text() == css:
            print("practice-chroma-safe.css 已是最新")
            return 0
        print("practice-chroma-safe.css 不是最新，请运行 scripts/gen-chroma-safe-css.py", file=sys.stderr)
        return 1
    OUT.write_text(css)
    print(f"wrote {OUT.relative_to(ROOT)} ({css.count(chr(10)) + 1} lines, {len(css)} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
