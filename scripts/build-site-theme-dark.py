#!/usr/bin/env python3
"""生成站内深色主题层 src/app/home/site-theme-dark.css。

为什么不手写
────────────
站内（/home）的浅色值大量是**硬编码 hex**，散在 8 个样式表里、约 194 个
选择器块（`background:#fff`、`color:#64748b`、`border:1px solid #e2e8f0` …）。
手写这份覆盖表既容易漏，也会在后续有人改浅色值时悄悄失配 —— 而失效方式是
"深色模式下那一块还是白的"，只有肉眼才能发现。

所以这里按**角色**机械映射：把每个浅色声明翻译成对应的深色令牌
（`--st-surface` / `--st-text` / `--st-border` …），选择器原样保留、只加
`html[data-site-theme="dark"]` 前缀。前缀带一个元素 + 一个属性
（0,2,1）必然压过原来的单类/双类选择器，所以**不需要 !important**
（原规则自己带 !important 的除外，见 IMPORTANT_HOLD）。

这份产物是**纯增量**的：不改任何现有样式表，浅色模式逐字节不变。
改浅色样式后重跑本脚本即可同步：

    python3 scripts/build-site-theme-dark.py

不纳入生成的文件
────────────────
· learn/practice.css、fingering-practice.css、practice-ui-tuning.css、
  mode-switcher.css —— 沉浸式练习壳，本来就只有深色一套 + 自己的浅色变体，
  由 `app_theme` 管（见 lib/practice-theme 的注释）。站内主题不该去改它。
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOME = ROOT / "src/app/home"
OUT = HOME / "site-theme-dark.css"

# 参与生成的样式表。练习壳相关一律排除（见模块注释）。
SOURCES = [
    "home-ref.css",
    "home-shell.css",
    "review/mistake-book.css",
    "textbook/textbook-sync.css",
    "partner/partner-recruit.css",
    "membership/membership-upgrade.css",
    "courses/course-detail.css",
    "courses/mode-select-modal.css",
    "store/store-market.css",
    "store/market-course-detail.css",
    "store/store-stacking.css",
    "mobile-tuning.css",
]

# 浅色声明 → 深色令牌。按角色分组，值本身在 CSS 里定义一次。
BG_SURFACE = {"#fff", "#ffffff", "white"}  # 卡片/弹窗底
BG_SUBTLE = {  # 次级底：浅灰蓝、浅灰、hover 底
    "#f8fafc", "#f9fafb", "#f8fafe", "#f1f5f9", "#f5f5f5", "#f6f4f4",
    "#f3f4f6", "#fdfdfd", "#f7f8fa", "#edf5fe", "#eef2f6", "#eff6ff",
    "#f0f4ff", "#eef2ff", "#f8f9fa", "#fafafa", "#f2f4f7", "#f1f4fd",
}
TEXT_MAIN = {"#333", "#0f172a", "#1e293b", "#111827", "#111", "#000", "#0f1729"}
TEXT_BODY = {"#3c4b5f", "#505d6f", "#475569", "#666666", "#334155", "#4b5563"}
TEXT_MUTED = {
    "#64748b", "#94a3b8", "#97a5b8", "#6b7280", "#9ca3af", "#999999",
    # 2026-12 补：各页面自己调的中间灰。浅色底上是「次要文字」，深色底上偏暗到
    # 几乎看不清，必须一起抬亮。
    "#8591a3", "#96a4b8", "#8795a9", "#8794a3", "#728095", "#66758c",
    "#9aa8bb", "#a1a1aa", "#898989", "#7d8794", "#66748b", "#9aa4b2",
}
BORDER = {
    "#e2e8f0", "#eef2f6", "#e5e7eb", "#e8e9eb", "#edf2f9", "#d1d5db",
    "#e9eef5", "#e6e8eb", "#f1f5f9", "#dbe3ec", "#dfe6ee",
}

# 原规则带 !important 的，覆盖也必须带，否则压不住。
IMPORTANT_HOLD = True


def strip_comments(s: str) -> str:
    return re.sub(r"/\*[\s\S]*?\*/", "", s)


def iter_rules(src: str):
    """提取 (selector, body, media) 三元组。

    做法：找到下一个 `{`，把左侧当 prelude；再用**括号配对**扫到对应的 `}`，
    中间就是 body。这样嵌套（@media 里套规则、@supports 里套规则）天然正确，
    不需要手工维护深度计数 —— 初版正是把"遇到 } 回到 depth 0"与"规则在 depth 1"
    写反了，结果一条规则都收不到。
    """
    src = strip_comments(src)
    out: list[tuple[str, str, str | None]] = []
    i, n = 0, len(src)
    while True:
        j = src.find("{", i)
        if j < 0:
            break
        prelude = src[i:j].strip()
        depth, k = 1, j + 1
        while k < n and depth:
            if src[k] == "{":
                depth += 1
            elif src[k] == "}":
                depth -= 1
            k += 1
        body = src[j + 1 : k - 1]
        if prelude.startswith("@media"):
            for sel, b, inner in iter_rules(body):
                out.append((sel, b, f"{prelude} / {inner}" if inner else prelude))
        elif prelude.startswith("@"):
            pass  # @font-face / @keyframes / @supports 等：不是可覆盖的普通规则
        else:
            out.append((prelude, body, None))
        i = k
    return out


DECL = re.compile(r"(background(?:-color)?|(?<![-a-z])color|border(?:-color)?)\s*:\s*([^;]+)")


def _rgb(hx: str):
    """#rgb / #rrggbb / #rrggbbaa → ((r, g, b) 0..1) 或 None。"""
    h = hx.lstrip("#").lower()
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    if len(h) == 8:
        h = h[:6]
    if len(h) != 6:
        return None
    try:
        return tuple(int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))
    except ValueError:
        return None


def _rgb_fn(fn: str):
    """`rgba(255, 255, 255, .98)` / `rgb(248 250 252)` → ((r, g, b) 0..1) 或 None。

    与 `_rgb` 的返回刻度保持一致（0..1），这样亮度/饱和度判据可以直接复用。
    alpha 一律忽略：渐变停止点的不透明度不影响"这块整体是不是浅色"。
    """
    nums = re.findall(r"-?\d*\.?\d+", fn)
    if len(nums) < 3:
        return None
    try:
        vals = [float(n) for n in nums[:3]]
    except ValueError:
        return None
    # 允许 0..255 与 0..1 两种写法（rgb() 里百分号写法暂不处理，会落空返回 None）
    if any(v > 1.0 for v in vals):
        vals = [v / 255 for v in vals]
    if any(v < 0 or v > 1 for v in vals):
        return None
    return tuple(vals)


def _lum(rgb) -> float:
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]


def _sat(rgb) -> float:
    mx, mn = max(rgb), min(rgb)
    return 0.0 if mx == 0 else (mx - mn) / mx


def pale_bg(hx: str) -> str | None:
    """淡色底兜底：亮度极高又没被枚举到的背景色。

    为什么需要这一层：各页面自己调的「淡色块」太多了（`#fef2f2` 红底、
    `#ecfdf5` 绿底、`#eff4ff` 蓝底…），逐个人工登记必然漏，而漏掉的表现就是
    深色模式里那一块**还是亮的** —— 正是用户反馈的「block 颜色没做好」。

    判据是**亮度**而不是色值表：中性淡色（饱和度极低）直接给次级面；
    有语义色相的淡色保留色相、改成 18% 半透明 —— 深底上呈细淡色块，
    和浅色模式的观感对应。品牌强调色（蓝 #2c5af4、绿 #10b981 …）亮度低，
    不会命中这里，深色下保持原样。
    """
    rgb = _rgb(hx)
    if not rgb or _lum(rgb) < 0.86:
        return None
    if _sat(rgb) < 0.10:
        return "var(--st-surface-2)"
    r, g, b = (round(c * 255) for c in rgb)
    return f"rgba({r}, {g}, {b}, 0.18)"


def classify(prop: str, value: str) -> str | None:
    """返回深色替换值（CSS 表达式片段），不需要覆盖时返回 None。"""
    v = value.strip().lower()
    if "url(" in v:
        return None  # 图片底：换掉会露出一个纯色块，不如留着
    if "gradient" in v:
        # 渐变默认不碰（机械换色会毁掉层次）。但**停止点全是淡色**的渐变
        # 在深色底上就是一块亮斑（`.vocab-stats .stat-item`、课程广场的
        # `.modern-tip-card`、加载骨架…）。这类整条换成深色版本：
        # 中性色 → 次级面；带色相 → 保留色相的 18% 半透明。
        # 停止点既可能是 #hex，也可能是 rgba()/rgb() —— 只认 hex 会漏掉
        # `.version .basic`（免费版卡）那种 `linear-gradient(180deg, rgba(255,255,255,.98), …)`
        # 写法，表现就是深色下那一张卡仍然亮着。这里两种都解析。
        stops = [_rgb(h) for h in re.findall(r"#[0-9a-f]{3,8}\b", v)]
        stops += [_rgb_fn(m) for m in re.findall(r"rgba?\([^)]*\)", v)]
        stops = [c for c in stops if c]
        # 判据用**平均值**而不是「每个停止点都极亮」：`#e0e7ff → #c7d2fe`
        # 这种淡靛渐变里有一段亮度只有 0.68，但它整体仍是浅色块，深色下
        # 必须换掉。下限 0.35 是为了放过「白 → 品牌色」这类真正需要保留
        # 品牌色的渐变。
        lums = [_lum(c) for c in stops]
        if not stops or sum(lums) / len(lums) < 0.62 or min(lums) < 0.35:
            return None
        if all(_sat(c) < 0.12 for c in stops):
            return "var(--st-surface-2)"
        hue = max(stops, key=_sat)
        r, g, b = (round(c * 255) for c in hue)
        return f"rgba({r}, {g}, {b}, 0.18)"
    hexes = re.findall(r"#[0-9a-f]{3,8}\b", v)
    if not hexes:
        # 只写了 rgba()/rgb()、没写 hex 的背景/文字色同样要覆盖，
        # 否则深色下会留白块 —— 免费版卡的 CTA 就是 `rgba(255,255,255,0.7)`。
        fns = re.findall(r"rgba?\([^)]*\)", v)
        if fns:
            head = _rgb_fn(fns[0])
            if head:
                hexes = ["#%02x%02x%02x" % tuple(round(c * 255) for c in head)]
    if not hexes and v != "white":
        return None

    def pick(propname: str, hx: str) -> str | None:
        if propname == "background" or propname == "background-color":
            if hx in BG_SURFACE:
                return "var(--st-surface)"
            if hx in BG_SUBTLE:
                return "var(--st-surface-2)"
            return pale_bg(hx)
        if propname == "color":
            if hx in TEXT_MAIN:
                return "var(--st-text)"
            if hx in TEXT_BODY:
                return "var(--st-text-2)"
            if hx in TEXT_MUTED:
                return "var(--st-text-3)"
            return None
        if propname.startswith("border"):
            return None  # 见下面 border 分支
        return None

    if prop == "white":
        return None
    if prop.startswith("border"):
        hits = [h for h in hexes if h in BORDER]
        if not hits:
            return None
        hx = hits[0]
        if prop == "border-color":
            return "var(--st-border)"
        # 简写 `border: 1px solid #e2e8f0` → 只换色值，其余原样
        return v.replace(hx, "var(--st-border)")

    if v == "white":
        return "var(--st-surface)" if prop.startswith("background") else None
    for hx in hexes:
        got = pick(prop, hx)
        if got:
            return got
    return None


# ── Tailwind 硬编码调色板 ────────────────────────────────────────────────
#
# 生成器只能扫样式表，但站内还有一批**组件里直接写的 utility**：
# `bg-white`、`bg-slate-50`、`text-slate-500`、`border-slate-100`，以及
# `bg-[#f8fafc]` 这类任意值。它们编译成单类选择器 (0,1,0)，深色层不去盖
# 就会在深色页面里留一块亮底 —— 用户说的「home 的 block 颜色 / 课程广场的
# 卡片背景」有一半出自这里。
TW_PALETTE = {
    "bg-white": ("background-color", "var(--st-surface)"),
    "bg-slate-50": ("background-color", "var(--st-surface-2)"),
    "bg-slate-100": ("background-color", "var(--st-surface-2)"),
    "bg-slate-200": ("background-color", "var(--st-surface-3)"),
    "bg-gray-50": ("background-color", "var(--st-surface-2)"),
    "bg-gray-100": ("background-color", "var(--st-surface-2)"),
    "bg-gray-200": ("background-color", "var(--st-surface-3)"),
    "bg-zinc-50": ("background-color", "var(--st-surface-2)"),
    "bg-zinc-100": ("background-color", "var(--st-surface-2)"),
    "text-slate-900": ("color", "var(--st-text)"),
    "text-slate-800": ("color", "var(--st-text)"),
    "text-slate-700": ("color", "var(--st-text-2)"),
    "text-slate-600": ("color", "var(--st-text-2)"),
    "text-slate-500": ("color", "var(--st-text-3)"),
    "text-slate-400": ("color", "var(--st-text-3)"),
    "text-gray-900": ("color", "var(--st-text)"),
    "text-gray-800": ("color", "var(--st-text)"),
    "text-gray-500": ("color", "var(--st-text-3)"),
    "text-gray-400": ("color", "var(--st-text-3)"),
    "border-slate-100": ("border-color", "var(--st-border)"),
    "border-slate-200": ("border-color", "var(--st-border)"),
    "border-gray-100": ("border-color", "var(--st-border)"),
    "border-gray-200": ("border-color", "var(--st-border)"),
    "divide-slate-100": ("border-color", "var(--st-border)"),
    "divide-slate-200": ("border-color", "var(--st-border)"),
}

TSX_ROOTS = ["src/app/home", "src/components/home"]
# `bg-[#f8fafc]` / `text-[#1e293b]` / `border-[#edf1f5]` —— 组件里的任意值 utility
ARB = re.compile(r"(bg|text|border)-\[#([0-9a-fA-F]{3,8})\]")


def _css_escape(util: str) -> str:
    """`bg-[#f8fafc]` → `bg-\\[\\#f8fafc\\]`（CSS 选择器里必须转义）。"""
    out = []
    for ch in util:
        if ch in "[]#:/.%":
            out.append("\\" + ch)
        else:
            out.append(ch)
    return "".join(out)


def arb_utility(util: str) -> str | None:
    """把任意值 utility 判成深色声明，判不出来返回 None。"""
    m = ARB.fullmatch(util)
    if not m:
        return None
    role, hx = m.group(1), "#" + m.group(2)
    rgb = _rgb(hx)
    if not rgb:
        return None
    lum = _lum(rgb)
    if role == "bg":
        return ("background-color", pale_bg(hx)) if pale_bg(hx) else None
    if role == "border":
        return ("border-color", "var(--st-border)") if lum >= 0.82 else None
    # text：深字才需要抬亮；品牌强调色（lum 中等、饱和度高）保持原样
    if lum <= 0.16:
        return ("color", "var(--st-text)")
    if lum <= 0.34 and _sat(rgb) < 0.4:
        return ("color", "var(--st-text-2)")
    return None


def build_tw() -> str:
    """Tailwind utility 覆盖：固定调色板 + 扫描 tsx 任意值。"""
    found: dict[str, tuple[str, str]] = dict(TW_PALETTE)
    scanned = 0
    for rel in TSX_ROOTS:
        for f in (ROOT / rel).rglob("*.tsx"):
            if "node_modules" in f.parts:
                continue
            scanned += 1
            for util in set(re.findall(r"[a-z-]+-\[#[0-9a-fA-F]{3,8}\]", f.read_text())):
                got = arb_utility(util)
                if got:
                    found[util] = got
            # 固定的调色板类只要出现在 tsx 里就说明真的在用
    lines = []
    for util in sorted(found):
        prop, value = found[util]
        lines.append(
            f'html[data-site-theme="dark"] .{_css_escape(util)} {{ {prop}: {value}; }}'
        )
    print(f"  · Tailwind utility：{len(lines)} 条（扫描 {scanned} 个 tsx）")
    if not lines:
        return ""
    return (
        "/* ── 五、Tailwind utility（组件里直接写的硬编码颜色） ─────────────────\n"
        " *\n"
        " * 生成器扫样式表时看不到这些：`bg-white`、`bg-slate-50`、"
        "`text-slate-500`、\n"
        " * `bg-[#f8fafc]` 都在 tsx 的 className 里。它们编译成单类选择器，\n"
        " * 深色层不盖就留一块亮底 —— 「home 的 block / 课程广场的卡片」就是它。\n"
        " * 判据与样式表那一层一致：淡色底走 pale_bg，深字抬亮，品牌色不动。\n"
        " */\n" + "\n".join(lines) + "\n"
    )


def build() -> str:
    chunks: list[str] = []
    total = 0
    for rel in SOURCES:
        p = HOME / rel
        if not p.exists():
            print(f"  ! 跳过（不存在）: {rel}")
            continue
        rules = iter_rules(p.read_text())
        lines: list[str] = []
        for selector, body, _media in rules:
            sel = " ".join(selector.split())
            if not sel or "data-site-theme" in sel:
                continue
            decls: list[str] = []
            for m in DECL.finditer(body):
                prop, raw = m.group(1), m.group(2)
                # 先剥掉 !important 再交给 classify：简写 border 会把整个值原样
                # 带回（只换色值），残留的 !important 再补一次就变成
                # `!important !important` —— 浏览器静默忽略，但 Turbopack 的
                # CSS 解析器会直接 fail the build。
                had_bang = "!important" in raw
                raw = raw.replace("!important", "").strip()
                new = classify(prop, raw)
                if not new:
                    continue
                bang = " !important" if had_bang else ""
                # 简写 border 时 new 已经含完整值
                decls.append(f"  {prop}: {new}{bang};")
            if not decls:
                continue
            scoped = ", ".join(
                f'html[data-site-theme="dark"] {s.strip()}' for s in sel.split(",") if s.strip()
            )
            lines.append(f"{scoped} {{\n" + "\n".join(dict.fromkeys(decls)) + "\n}")
            total += 1
        if lines:
            chunks.append(f"/* ── {rel} ── */\n" + "\n\n".join(lines))
        print(f"  · {rel}: {len(lines)} 个规则块")

    header = f'''/* 站内深色主题层 —— **由 scripts/build-site-theme-dark.py 生成，请勿手改**。
 *
 * 改法：先改对应浅色样式表，再重跑 `python3 scripts/build-site-theme-dark.py`。
 * 手改会在下次生成时被覆盖。
 *
 * 作用域：`html[data-site-theme="dark"]`。属性由 lib/site-theme.ts 写到 <html>
 * （不是 .home-ref-shell）—— 因为弹窗都用 createPortal 挂到 body，壳元素罩不住；
 * 写在 <html> 上 body 整棵子树（含 portal）才在范围内。
 *
 * 本文件是**纯增量**覆盖，不参与浅色渲染：属性的语义是"深色才成立"，
 * 浅色时属性根本不存在，下面每一条规则都不匹配，浅色逐字节不变。
 *
 * 共 {total} 个规则块，来自 {len(SOURCES)} 个样式表。
 */

/* ── 一、壳令牌重映射 ─────────────────────────────────────────────────────
 *
 * 必须写在 `.home-ref-shell` / `.home-ref` **自己**身上，不能只写在 <html>。
 *   home-ref.css:22   .home-ref, .home-ref-shell {{ --ref-bodyT: #333; … }}
 * 这 30 个 --ref-* 是声明在这两个元素上的**本身值**，而 CSS 变量遵循
 * "元素自身声明 > 祖先继承" —— 只在 html 上重新声明，元素自己那份浅色值
 * 依然胜出，深色会静默失效（页面看上去"只有一半变黑"）。
 *
 * 特异性 (0,2,1) > 原规则 (0,1,0)，且不需要 !important。 */
html[data-site-theme="dark"] .home-ref-shell,
html[data-site-theme="dark"] .home-ref {{
  --ref-bodyT: #e6eaf0;
  --ref-bodyBg: #12161c;
  --ref-bodyGrayT: #9aa4b2;
  --ref-body999: #7d8794;
  --ref-mainBox: #171c24;

  --ref-asideText: #aab4c2;
  --ref-asideItemBg: #1e2a3d;
  --ref-asideItemB: #2d4a6d;
  --ref-asideItemText: #cfe3ff;

  --ref-userbg: #1c2637cc;
  --ref-userboxBg: #1a2029;
  --ref-userBoder: #2b323d;
  --ref-userHover: #212934;
  --ref-bgf9f9f9: #1b2129;
  --ref-color3c4b5f: #c4ccd8;
  --ref-color505d6f: #b3bcc8;
  --ref-color97a5b8: #8794a3;

  --ref-bgwhite: #181e26;
  --ref-progressHome: #1c2a3a;
  --ref-calendarH: #22303f;
  --ref-calendarB: #1c2a3a;
  --ref-calendarP: #12161c;
  --ref-calendarShadow: 0px 0px 9px 0px #0b0f14;
  --ref-bordere8e9eb: #2b323d;
  --ref-bedf2f9: #232b36;
  --ref-f1f5f9: #1f252e;
  --ref-e2e8f0: #2b323d;
  --ref-color64748b: #94a3b8;
  --ref-color94a3b8: #7d8794;
  --ref-bghours: #181e26;
  --ref-texthour: #7d8794;
}}

/* ── 二、其余令牌 ─────────────────────────────────────────────────────────
 *
 * 这一组不是壳元素上的"本身值"，而是**从 html 继承**的：
 *   · --st-*   —— 本文件逐条覆盖表里用的深色令牌
 *   · 全局 Tailwind 令牌 —— globals.css 的 :root 是浅色值，:root 就是 html，
 *     特异性 (0,1,0) < 本选择器 (0,1,1)，所以这里能压过去。
 */
html[data-site-theme="dark"] {{
  /* 站内深色专用令牌 */
  --st-surface: #181e26;
  --st-surface-2: #1f252e;
  --st-surface-3: #252c37;
  --st-border: #2b323d;
  --st-border-strong: #3a424f;
  --st-text: #e6eaf0;
  --st-text-2: #b3bcc8;
  --st-text-3: #8b95a3;

  /* 全局 Tailwind 令牌（globals.css 的 :root 是浅色值）。站内 962 处
   * bg-card / bg-muted / text-foreground / border-border 靠这一组跟着变。 */
  --background: #0f1419;
  --foreground: #e6eaf0;
  --card: #181e26;
  --card-foreground: #e6eaf0;
  --muted: #1f252e;
  --muted-foreground: #94a3b8;
  --border: #2b323d;
  --surface: rgba(255, 255, 255, 0.04);
  --surface-alt: rgba(255, 255, 255, 0.03);
  --surface-border: #3a424f;
  --surface-divider: #2b323d;
  /* 名字里的 violet 是历史命名，值已并入品牌蓝 */
  --surface-violet: #16233a;
  --surface-violet-border: #2b4a78;

  /* 热力图：浅色档在深色底上会刺眼，整体压低。 */
  --heat-empty: rgba(255, 255, 255, 0.07);
  --heat-cell-text: rgba(255, 255, 255, 0.85);
  --heat-cell-text-empty: rgba(255, 255, 255, 0.32);
  --bar-empty: rgba(255, 255, 255, 0.08);

  /* 统计卡 / 日历 / 欢迎横幅：这几组是"有色底 + 深字"，深色下改成有色底 + 浅字。 */
  --stat-1-bg: #2a1721; --stat-1-border: #43263a; --stat-1-icon-bg: #331b28;
  --stat-2-bg: #2a2113; --stat-2-border: #43331d; --stat-2-icon-bg: #332818;
  --stat-3-bg: #12272b; --stat-3-border: #1d3d43; --stat-3-icon-bg: #16302f;
  --cal-checkin-bg: #16233a; --cal-checkin-text: #93c5fd;
  --banner-bg: linear-gradient(135deg, #141c33 0%, #16203a 50%, #141d33 100%);
  --banner-border: #2b4a78;
  --banner-title: #e6e3f5;
  --banner-subtitle: rgba(147, 197, 253, 0.62);
  --banner-pill-today-bg: rgba(37, 99, 235, 0.22);
  --banner-pill-today-border: #2b4a78;
  --banner-pill-today-text: #93c5fd;
  --banner-pill-streak-bg: rgba(245, 158, 11, 0.16);
  --banner-pill-streak-border: #6b4a17;
  --banner-pill-streak-text: #fcd34d;
}}

/* 页面底。body 的 background 由 globals.css 的浅色令牌决定，深色下要压过去。 */
html[data-site-theme="dark"] body {{
  background: #0f1419;
  color: #e6eaf0;
}}

/* ── 以下为按浅色声明机械生成的逐条覆盖 ─────────────────────────────── */

'''
    return header + "\n\n".join(chunks) + "\n" + build_tw() + "\n"


if __name__ == "__main__":
    css = build()
    OUT.write_text(css)
    print(f"\n写出 {OUT.relative_to(ROOT)}，{len(css.splitlines())} 行")
