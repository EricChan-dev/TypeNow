# -*- coding: utf-8 -*-
"""生成「畅言之钥」对外简版报价单 xlsx（按老板给的思路：实施费 + 席位费 + 私有化）。

改数字只需改下面「可调参数」一节，然后 python3 build_quote_simple.py。
"""

import math
import unicodedata

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.properties import PageSetupProperties

# ── 可调参数��───────────────────────────────────────────────────────────
SEATS = 200          # 按多少人测算
IMPL_FEE = 5000      # 一次性实施服务费（含入驻开发 + 换标）。年付合同全免
RATE_MONTH = 14      # 月付单价 / 人 / 月
RATE_YEAR = 12       # 年付单价 / 人 / 月
PRIVATE_FEE = 60000  # 私有化一次性
PRIVATE_OPS = 12000  # 私有化年度运维（第 2 年起）
RETAIL_YEAR = 199    # 零售年付价，用于折算
TUITION = 6000       # 假设年学费，用于算占比

# ── 品牌色 ──
PRIMARY = "2563EB"
ACCENT = "1E40AF"
DARK = "0F172A"
MUTED = "64748B"
BORDER = "CBD5E1"
ROW_ALT = "F8FAFC"
BLUE_BG = "EFF6FF"
HIGHLIGHT = "FEF3C7"
HILITE_TEXT = "78350F"
GREEN = "047857"
GREEN_BG = "ECFDF5"

FONT = "微软雅黑"
F_TITLE = Font(name=FONT, size=24, bold=True, color=DARK)
F_SUB = Font(name=FONT, size=11, color=MUTED)
F_SECTION = Font(name=FONT, size=12, bold=True, color="FFFFFF")
F_HEAD = Font(name=FONT, size=10, bold=True, color="FFFFFF")
F_BODY = Font(name=FONT, size=10, color=DARK)
F_BOLD = Font(name=FONT, size=10, bold=True, color=DARK)
F_SMALL = Font(name=FONT, size=9, color=MUTED)
F_NOTE = Font(name=FONT, size=9, color=HILITE_TEXT)
F_HILITE = Font(name=FONT, size=10, bold=True, color=HILITE_TEXT)
F_GREEN = Font(name=FONT, size=10, bold=True, color=GREEN)
F_KPI = Font(name=FONT, size=16, bold=True, color=PRIMARY)
F_KPI2 = Font(name=FONT, size=13, bold=True, color=ACCENT)

FILL_PRIMARY = PatternFill("solid", fgColor=PRIMARY)
FILL_ACCENT = PatternFill("solid", fgColor=ACCENT)
FILL_ALT = PatternFill("solid", fgColor=ROW_ALT)
FILL_BLUE = PatternFill("solid", fgColor=BLUE_BG)
FILL_HILITE = PatternFill("solid", fgColor=HIGHLIGHT)
FILL_GREEN = PatternFill("solid", fgColor=GREEN_BG)

_thin = Side(style="thin", color=BORDER)
BOX = Border(left=_thin, right=_thin, top=_thin, bottom=_thin)
NONE = Border()
LEFT = Alignment(horizontal="left", vertical="center", wrap_text=True)
CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)
RIGHT = Alignment(horizontal="right", vertical="center", wrap_text=True)

MONEY = '"¥"#,##0'
MONEY2 = '"¥"#,##0.00'
PCT1 = "0.0%"


def prep(ws, widths, tab=PRIMARY):
    ws.sheet_view.showGridLines = False
    ws.sheet_properties.tabColor = tab
    for col, w in widths.items():
        ws.column_dimensions[col].width = w
    ws.page_setup.orientation = "portrait"
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.print_options.horizontalCentered = True
    ws.page_margins.left = 0.4
    ws.page_margins.right = 0.4
    ws.page_margins.top = 0.5
    ws.page_margins.bottom = 0.5


def put(ws, row, c1, value, c2=None, font=F_BODY, fill=None, align=LEFT, fmt=None, border=BOX):
    c2 = c2 or c1
    cell = ws.cell(row=row, column=c1, value=value)
    cell.font = font
    cell.alignment = align
    if fmt:
        cell.number_format = fmt
    if c2 > c1:
        ws.merge_cells(start_row=row, start_column=c1, end_row=row, end_column=c2)
    for cc in range(c1, c2 + 1):
        x = ws.cell(row=row, column=cc)
        x.border = border
        if fill is not None:
            x.fill = fill
    return cell


def thead(ws, row, specs, height=26):
    for lab, c1, c2 in specs:
        put(ws, row, c1, lab, c2, font=F_HEAD, fill=FILL_ACCENT, align=CENTER)
    ws.row_dimensions[row].height = height
    return row + 1


def section(ws, row, text, last_col=6):
    put(ws, row, 1, text, last_col, font=F_SECTION, fill=FILL_PRIMARY, align=LEFT, border=NONE)
    ws.row_dimensions[row].height = 26
    return row + 1


def kv(ws, row, k, v, c1=2, vc2=6, h=22, kfill=FILL_ALT, vfont=F_BODY, valign=LEFT):
    put(ws, row, c1, k, font=F_BOLD, fill=kfill, align=LEFT)
    put(ws, row, c1 + 1, v, vc2, font=vfont, align=valign)
    ws.row_dimensions[row].height = h
    return row + 1


def banner(ws, row, text, last_col=6, h=30):
    put(ws, row, 2, text, last_col, font=F_NOTE, fill=FILL_HILITE, align=LEFT, border=NONE)
    ws.row_dimensions[row].height = h
    return row + 1


def note(ws, row, text, last_col=6, h=24):
    put(ws, row, 2, text, last_col, font=F_SMALL, align=LEFT, border=NONE)
    ws.row_dimensions[row].height = h
    return row + 1


def _disp_len(s):
    n = 0
    for ch in s:
        n += 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1
    return n


def autoheight(ws, line_h=15.0, pad=4.0, cap=140.0):
    def colw(c):
        d = ws.column_dimensions.get(get_column_letter(c))
        return d.width if d and d.width else 8.43

    span = {(m.min_row, m.min_col): (m.min_col, m.max_col) for m in ws.merged_cells.ranges}

    for row in ws.iter_rows():
        rn = row[0].row
        cur = ws.row_dimensions[rn].height or 15.0
        need = cur
        for cell in row:
            v = cell.value
            if not isinstance(v, str) or v.startswith("="):
                continue
            cs = span.get((cell.row, cell.column))
            w = sum(colw(c) for c in range(cs[0], cs[1] + 1)) if cs else colw(cell.column)
            avail = max(w - 1.0, 2.0)
            lines = max(1, math.ceil(_disp_len(v) / avail))
            need = max(need, lines * line_h + pad)
        if need > cur:
            ws.row_dimensions[rn].height = min(need, cap)


# ── 派生数字 ──
month_fee = SEATS * RATE_MONTH          # 200 × 14 = 2800
year_fee = SEATS * RATE_YEAR            # 200 × 12 = 2400/月 → 年 28800
year_fee_total = SEATS * RATE_YEAR * 12  # 28800
first_month = IMPL_FEE + month_fee
pay_month_12 = IMPL_FEE + month_fee * 12
pay_year_12 = year_fee_total
save_12 = pay_month_12 - pay_year_12
retail_month = RETAIL_YEAR / 12

wb = Workbook()

# ══════════════════════════════════════════════════════════════════════════
# Sheet 1 — 报价单
# ══════════════════════════════════════════════════════════════════════════
ws = wb.active
ws.title = "报价单"
prep(ws, {"A": 2, "B": 22, "C": 20, "D": 16, "E": 15, "F": 15})

put(ws, 1, 1, None, 6, fill=FILL_PRIMARY, border=NONE)
ws.row_dimensions[1].height = 8

r = 3
put(ws, r, 2, "合作报价单", 6, font=F_TITLE, align=LEFT, border=NONE)
ws.row_dimensions[r].height = 34
r += 1
put(ws, r, 2, "喵学社 · AI 中译英打字练习平台（机构定制版）", 6, font=F_SUB, align=LEFT, border=NONE)
r += 1
put(ws, r, 2, "致：畅言之钥　｜　本报价自出具日起 30 天内有效", 6, font=F_SMALL, align=LEFT, border=NONE)

# ── 一、诉求对应 ──
r = 7
r = section(ws, r, "  一、贵方的两个诉求，我们分别怎么接", 6)
r = thead(ws, r, [("贵方的诉求", 2, 2), ("我们的交付", 3, 4), ("现状与工期", 5, 6)])

for i, (ask, deliver, status) in enumerate([
    ("① 机构入驻、\n统一管理学员",
     "机构入驻模式：批量开号、班级分组、学员激活跟踪、作业布置、教务数据看板",
     "喵学社目前是 C 端产品，全平台开放使用，\n暂无 B 端入驻后台，需开发"),
    ("② 更换 logo 及\n品牌标识",
     "白标站点：独立子域名、贵方 Logo、品牌名、浏览器标题、登录页、页脚全部替换；\n学员全程看不到我方品牌",
     "已有能力，随入驻模式一并上线"),
]):
    fill = FILL_ALT if i % 2 == 0 else None
    put(ws, r, 2, ask, font=F_BOLD, fill=fill, align=LEFT)
    put(ws, r, 3, deliver, 4, fill=fill, align=LEFT)
    put(ws, r, 5, status, 6, fill=fill, align=LEFT)
    ws.row_dimensions[r].height = 44
    r += 1

r = note(ws, r, "说明：贵方的两个诉求落在我方两件事上——一个要开发，一个要配置。费用也按这两件事 + 学员席位分开计。", 6, h=28)
r += 1

# ── 二、费用构成 ──
r = section(ws, r, "  二、费用构成（三块）", 6)
r = thead(ws, r, [("费用项", 2, 2), ("金额", 3, 3), ("计费方式", 4, 4), ("说明", 5, 6)])

rows = [
    ("① 入驻模式开发费", IMPL_FEE, "一次性",
     "批量开号、班级分组、学员激活跟踪、作业布置、教务数据看板、2 次线上培训"),
    ("② 品牌标识更换", "含在 ① 内", "—",
     "独立子域名、Logo、品牌名、标题、登录页、页脚；不单独收费"),
    ("③ 学员席位费", RATE_MONTH, "元 / 人 / 月",
     f"按实际开通账号数结算，{SEATS} 人 = ¥{month_fee:,} / 月"),
]
for i, (name, amt, mode, desc) in enumerate(rows):
    fill = FILL_ALT if i % 2 == 0 else None
    put(ws, r, 2, name, font=F_BOLD, fill=fill, align=LEFT)
    if isinstance(amt, (int, float)):
        put(ws, r, 3, amt, fill=fill, align=RIGHT, fmt=MONEY)
    else:
        put(ws, r, 3, amt, fill=fill, align=CENTER)
    put(ws, r, 4, mode, fill=fill, align=CENTER)
    put(ws, r, 5, desc, 6, fill=fill, align=LEFT)
    ws.row_dimensions[r].height = 34
    r += 1

r = banner(ws, r,
           "签年度合同：① 入驻开发费全额免除，③ 席位费从 ¥14 降到 ¥12 / 人 / 月，无其他费用。"
           f"即 {SEATS} 人一年 ¥{year_fee_total:,}，全部在内。", 6, h=32)
r += 1

# ── 三、两种付法 ──
r = section(ws, r, f"  三、{SEATS} 人的两种付法", 6)
r = thead(ws, r, [("", 2, 2), ("按月付", 3, 3), ("按年付（推荐）", 4, 4), ("差额", 5, 6)])

pay_rows = [
    ("入驻开发费", IMPL_FEE, 0, None),
    ("席位单价（元 / 人 / 月）", RATE_MONTH, RATE_YEAR, None),
    ("折算每月支出", month_fee, round(year_fee_total / 12), None),
    ("首 12 个月合计", pay_month_12, pay_year_12, save_12),
]
for i, (label, m, y, diff) in enumerate(pay_rows):
    fill = FILL_ALT if i % 2 == 0 else None
    put(ws, r, 2, label, font=F_BOLD, fill=fill, align=LEFT)
    if y is None:
        # 按月付只有月费，年付是一次付清
        put(ws, r, 3, m, fill=fill, align=RIGHT, fmt=MONEY)
        put(ws, r, 4, "一次付清", fill=fill, align=CENTER)
        put(ws, r, 5, "—", 6, fill=fill, align=CENTER)
    else:
        put(ws, r, 3, m, fill=fill, align=RIGHT, fmt=MONEY)
        put(ws, r, 4, y, font=F_BOLD, fill=FILL_GREEN if diff else fill, align=RIGHT, fmt=MONEY)
        put(ws, r, 5, f"省 ¥{diff:,}" if diff else "—", 6,
            font=F_GREEN if diff else F_BODY, fill=fill, align=CENTER)
    ws.row_dimensions[r].height = 24
    r += 1

r = note(ws, r,
         f"按月付：首月 ¥{first_month:,}（开发费 ¥{IMPL_FEE:,} + 席位 ¥{month_fee:,}），之后每月 ¥{month_fee:,}。"
         f"按年付：一次 ¥{year_fee_total:,}，第 12 个月比按月付少花 ¥{save_12:,}（{save_12/pay_month_12:.0%}）。", 6, h=30)
r += 1

# ── 四、品牌标识交付清单 ──
r = section(ws, r, "  四、品牌标识：具体替换哪些地方", 6)
r = thead(ws, r, [("位置", 2, 3), ("交付内容", 4, 6)])
brand = [
    ("访问地址", "独立子域名（如 changyan.typenow.cn），或贵方自有域名 CNAME 接入"),
    ("登录页 / 首页", "贵方 Logo、品牌名、主视觉、底部备案与版权信息"),
    ("浏览器", "标签页标题与 favicon 换成贵方图标"),
    ("站内", "不出现「喵学社」「TypeNow」任何字样；不出现付费入口、分销 / 合伙人入口"),
    ("邮件与报告", "周报、结业报告的落款与页眉统一为贵方品牌"),
]
for i, (where, what) in enumerate(brand):
    fill = FILL_ALT if i % 2 == 0 else None
    put(ws, r, 2, where, 3, font=F_BOLD, fill=fill, align=LEFT)
    put(ws, r, 4, what, 6, fill=fill, align=LEFT)
    ws.row_dimensions[r].height = 24
    r += 1
r += 1

# ── 五、席位规则 ──
r = section(ws, r, "  五、席位怎么算（避免年底扯皮，先写清）", 6)
rules = [
    ("席位定义", "席位 = 已开通账号数。不按登录人数算，不按活跃人数算。"),
    ("弹性额度", f"{SEATS} 席可实际开通至 {int(SEATS * 1.1)} 个账号，不额外收费。"),
    ("超出席位", "按 ¥168 / 席 / 年（年付）或 ¥14 / 席 / 月（月付）补差，随时增补，不重签合同。"),
    ("席位回收", "学员退学后可回收再分配给新生，同一年度内不再收费。"),
    ("结算口径", "月付按当月已开通账号数结算；年付按签约席位数一次结清，年内不因人数减少退款。"),
]
for i, (k, v) in enumerate(rules):
    fill = FILL_ALT if i % 2 == 0 else None
    put(ws, r, 2, k, font=F_BOLD, fill=fill, align=LEFT)
    put(ws, r, 3, v, 6, fill=fill, align=LEFT)
    ws.row_dimensions[r].height = 26
    r += 1
r += 1

# ── 六、私有化部署 ──
r = section(ws, r, "  六、另一种选择：私有化部署", 6)
r = thead(ws, r, [("项目", 2, 2), ("金额", 3, 3), ("说明", 4, 6)])
priv = [
    ("一次性部署实施费", PRIVATE_FEE, "部署到贵方服务器，源代码交付，品牌与数据完全归属贵方"),
    ("年度运维（第 2 年起）", PRIVATE_OPS, "监控、故障响应、每季度一个版本包；不签约不外购亦可，但无升级"),
]
for i, (k, v, d) in enumerate(priv):
    fill = FILL_ALT if i % 2 == 0 else None
    put(ws, r, 2, k, font=F_BOLD, fill=fill, align=LEFT)
    put(ws, r, 3, v, fill=FILL_HILITE, align=RIGHT, fmt=MONEY)
    put(ws, r, 4, d, 6, fill=fill, align=LEFT)
    ws.row_dimensions[r].height = 30
    r += 1

r = banner(ws, r,
           "私有化不含：云服务器（约 ¥150–400 / 月）、域名与 ICP 备案（主体须与贵方一致，7–20 个工作日）、"
           "微信支付商户号、短信签名、AI 与语音合成账号。以上需贵方自备并承担费用。", 6, h=40)
r = note(ws, r, "提醒：私有化之后系统停在交付当天，后续迭代需要贵方自行维护或另购运维。这是它和按席位最大的区别。", 6, h=28)
r += 1

# ── 七、时间表 ──
r = section(ws, r, "  七、时间表", 6)
r = thead(ws, r, [("时间", 2, 2), ("交付", 3, 6)])
sched = [
    ("第 1 天", "签约、付首款"),
    ("第 1–2 周", "白标站点上线：贵方子域名 + Logo + 品牌名，学员即可开始使用"),
    ("第 2–4 周", "入驻后台补齐：批量开号、班级分组、作业布置、教务数据看板"),
    ("第 4 周起", "进入正常结算周期；首月按实际开通人数计费"),
]
for i, (k, v) in enumerate(sched):
    fill = FILL_ALT if i % 2 == 0 else None
    put(ws, r, 2, k, font=F_BOLD, fill=fill, align=LEFT)
    put(ws, r, 3, v, 6, fill=fill, align=LEFT)
    ws.row_dimensions[r].height = 24
    r += 1
r += 1

put(ws, r, 2, "签署栏", 6, font=F_BOLD, fill=FILL_BLUE, align=LEFT, border=NONE)
r += 1
for i, (k, v) in enumerate([("甲方（畅言之钥）", "签字 / 盖章：____________　日期：________"),
                            ("乙方（喵学社）", "签字 / 盖章：____________　日期：________")]):
    put(ws, r, 2, k, font=F_BOLD, fill=FILL_ALT, align=LEFT)
    put(ws, r, 3, v, 6, align=LEFT)
    ws.row_dimensions[r].height = 30
    r += 1

# ══════════════════════════════════════════════════════════════════════════
# Sheet 2 — 三年总支出对比
# ══════════════════════════════════════════════════════════════════════════
ws2 = wb.create_sheet("三年对比")
prep(ws2, {"A": 2, "B": 24, "C": 18, "D": 18, "E": 20}, tab="1E40AF")

put(ws2, 1, 1, None, 5, fill=FILL_ACCENT, border=NONE)
ws2.row_dimensions[1].height = 8

r = 3
put(ws2, r, 2, "三年总支出对比", 5, font=F_KPI, align=LEFT, border=NONE)
ws2.row_dimensions[r].height = 30
r += 1
put(ws2, r, 2, f"按 {SEATS} 人、席位数不变测算", 5, font=F_SMALL, align=LEFT, border=NONE)
r += 2

r = thead(ws2, r, [("", 2, 2), ("按月付", 3, 3), ("按年付", 4, 4), ("私有化部署", 5, 5)])

month_1 = IMPL_FEE + month_fee * 12
year_1 = year_fee_total
priv_1 = PRIVATE_FEE

month_3 = IMPL_FEE + month_fee * 36
year_3 = year_fee_total * 3
priv_3 = PRIVATE_FEE + PRIVATE_OPS * 2

grid = [
    ("第一年", month_1, year_1, priv_1),
    ("第二年", month_fee * 12, year_fee_total, PRIVATE_OPS),
    ("第三年", month_fee * 12, year_fee_total, PRIVATE_OPS),
    ("三年合计", month_3, year_3, priv_3),
]
for i, (label, a, b, c) in enumerate(grid):
    last = label == "三年合计"
    fill = FILL_BLUE if last else (FILL_ALT if i % 2 == 0 else None)
    fnt = F_BOLD if last else F_BODY
    put(ws2, r, 2, label, font=F_BOLD, fill=fill, align=LEFT)
    put(ws2, r, 3, a, font=fnt, fill=fill, align=RIGHT, fmt=MONEY)
    put(ws2, r, 4, b, font=F_GREEN if last else F_BOLD, fill=FILL_GREEN if last else fill, align=RIGHT, fmt=MONEY)
    put(ws2, r, 5, c, font=fnt, fill=fill, align=RIGHT, fmt=MONEY)
    ws2.row_dimensions[r].height = 26
    r += 1

r += 1
r = note(ws2, r, f"私有化第一年含 ¥{PRIVATE_FEE:,} 部署费；第二年起仅运维 ¥{PRIVATE_OPS:,}，不含服务器与域名。", 5, h=24)
r += 1

# ── 单价换算 ──
r = section(ws2, r, "  单价换算：机构价到底便宜多少", 5)
r = thead(ws2, r, [("口径", 2, 2), ("元 / 人 / 月", 3, 3), ("元 / 人 / 年", 4, 4), ("相当于零售 / 学费", 5, 5)])
conv = [
    ("零售价（年付）", retail_month, RETAIL_YEAR, "基准"),
    ("机构价 · 按月付", RATE_MONTH, RATE_MONTH * 12, f"零售的 {RATE_MONTH*12/RETAIL_YEAR:.0%}；学费的 {RATE_MONTH*12/TUITION:.1%}"),
    ("机构价 · 按年付", RATE_YEAR, RATE_YEAR * 12, f"零售的 {RATE_YEAR*12/RETAIL_YEAR:.0%}；学费的 {RATE_YEAR*12/TUITION:.1%}"),
]
for i, (k, m, y, s) in enumerate(conv):
    fill = FILL_ALT if i % 2 == 0 else None
    put(ws2, r, 2, k, font=F_BOLD, fill=fill, align=LEFT)
    put(ws2, r, 3, m, fill=fill, align=RIGHT, fmt=MONEY2)
    put(ws2, r, 4, y, fill=fill, align=RIGHT, fmt=MONEY)
    put(ws2, r, 5, s, fill=fill, align=CENTER)
    ws2.row_dimensions[r].height = 24
    r += 1

r += 1
r = banner(ws2, r,
           f"按年付 {SEATS} 人 = ¥{year_fee_total:,} / 年，折合每学员 ¥{RATE_YEAR*12}/年，"
           f"若学费 ¥{TUITION:,}，相当于学费的 {RATE_YEAR*12/TUITION:.1%}——不到一节大班课的钱。", 5, h=32)
r += 1
r = note(ws2, r, "席位数变化时按同比例换算；私有化不随人数变化，人越多单价越低。", 5, h=22)

# ── 收尾 ──
for sheet in wb.worksheets:
    autoheight(sheet)

out = "畅言之钥-报价单-简版.xlsx"
wb.save(out)
print("saved:", out)
