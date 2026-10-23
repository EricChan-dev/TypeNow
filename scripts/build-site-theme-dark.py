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
TEXT_MUTED = {"#64748b", "#94a3b8", "#97a5b8", "#6b7280", "#9ca3af", "#999999"}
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


def classify(prop: str, value: str) -> str | None:
    """返回深色替换值（CSS 表达式片段），不需要覆盖时返回 None。"""
    v = value.strip().lower()
    if "gradient" in v or "url(" in v:
        return None  # 渐变/图片单独处理，机械替换会毁掉渐变层次
    hexes = re.findall(r"#[0-9a-f]{3,8}\b", v)
    if not hexes and v != "white":
        return None

    def pick(propname: str, hx: str) -> str | None:
        if propname == "background" or propname == "background-color":
            if hx in BG_SURFACE:
                return "var(--st-surface)"
            if hx in BG_SUBTLE:
                return "var(--st-surface-2)"
            return None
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
  --surface-violet: #221b3a;
  --surface-violet-border: #4c3d78;

  /* 热力图：浅色档在深色底上会刺眼，整体压低。 */
  --heat-empty: rgba(255, 255, 255, 0.07);
  --heat-cell-text: rgba(255, 255, 255, 0.85);
  --heat-cell-text-empty: rgba(255, 255, 255, 0.32);
  --bar-empty: rgba(255, 255, 255, 0.08);

  /* 统计卡 / 日历 / 欢迎横幅：这几组是"有色底 + 深字"，深色下改成有色底 + 浅字。 */
  --stat-1-bg: #2a1721; --stat-1-border: #43263a; --stat-1-icon-bg: #331b28;
  --stat-2-bg: #2a2113; --stat-2-border: #43331d; --stat-2-icon-bg: #332818;
  --stat-3-bg: #12272b; --stat-3-border: #1d3d43; --stat-3-icon-bg: #16302f;
  --cal-checkin-bg: #2a2244; --cal-checkin-text: #c4b5fd;
  --banner-bg: linear-gradient(135deg, #1e1a33 0%, #201a38 50%, #1a1d33 100%);
  --banner-border: #4c3d78;
  --banner-title: #e6e3f5;
  --banner-subtitle: rgba(196, 181, 253, 0.62);
  --banner-pill-today-bg: rgba(124, 58, 237, 0.22);
  --banner-pill-today-border: #4c3d78;
  --banner-pill-today-text: #c4b5fd;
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
    return header + "\n\n".join(chunks) + "\n"


if __name__ == "__main__":
    css = build()
    OUT.write_text(css)
    print(f"\n写出 {OUT.relative_to(ROOT)}，{len(css.splitlines())} 行")
