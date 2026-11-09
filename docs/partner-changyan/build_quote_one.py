# -*- coding: utf-8 -*-
"""生成「畅言之钥」一屏报价单 xlsx。改数字只改下面的参数，然后 python3 build_quote_one.py。"""

import math
import unicodedata

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.properties import PageSetupProperties

# ── 参数 ──
SEATS = 200
DEV_FEE = 2000      # 入驻模式开发费
BRAND_FEE = 1000    # 品牌标识更换费
RATE_MONTH = 14     # 月付单价 / 人 / 月
RATE_YEAR = 12      # 年签单价 / 人 / 月
PRIVATE_FEE = 60000
RETAIL_YEAR = 199

# ── 配色 ──
PRIMARY, ACCENT, DARK, MUTED = "2563EB", "1E40AF", "0F172A", "64748B"
BORDER, ROW_ALT, HIGHLIGHT, HILITE = "CBD5E1", "F8FAFC", "FEF3C7", "78350F"
GREEN, BLUE_BG = "047857", "EFF6FF"
FONT = "微软雅黑"

F_TITLE = Font(name=FONT, size=22, bold=True, color=DARK)
F_SUB = Font(name=FONT, size=10, color=MUTED)
F_SEC = Font(name=FONT, size=11, bold=True, color="FFFFFF")
F_HEAD = Font(name=FONT, size=10, bold=True, color="FFFFFF")
F_BODY = Font(name=FONT, size=10, color=DARK)
F_BOLD = Font(name=FONT, size=10, bold=True, color=DARK)
F_SMALL = Font(name=FONT, size=9, color=MUTED)
F_NOTE = Font(name=FONT, size=9, color=HILITE)
F_HILITE = Font(name=FONT, size=10, bold=True, color=HILITE)
F_GREEN = Font(name=FONT, size=10, bold=True, color=GREEN)
F_BIG = Font(name=FONT, size=14, bold=True, color=PRIMARY)

FILL_PRIMARY = PatternFill("solid", fgColor=PRIMARY)
FILL_ACCENT = PatternFill("solid", fgColor=ACCENT)
FILL_ALT = PatternFill("solid", fgColor=ROW_ALT)
FILL_HILITE = PatternFill("solid", fgColor=HIGHLIGHT)
FILL_GREEN = PatternFill("solid", fgColor="ECFDF5")
FILL_BLUE = PatternFill("solid", fgColor=BLUE_BG)

_t = Side(style="thin", color=BORDER)
BOX = Border(left=_t, right=_t, top=_t, bottom=_t)
NONE = Border()
LEFT = Alignment(horizontal="left", vertical="center", wrap_text=True)
CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)
RIGHT = Alignment(horizontal="right", vertical="center", wrap_text=True)
MONEY = '"¥"#,##0'


def put(ws, row, c1, value, c2=None, font=F_BODY, fill=None, align=LEFT, fmt=None, border=BOX):
    c2 = c2 or c1
    cell = ws.cell(row=row, column=c1, value=value)
    cell.font, cell.alignment = font, align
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


def section(ws, row, text, last=5):
    put(ws, row, 1, text, last, font=F_SEC, fill=FILL_PRIMARY, align=LEFT, border=NONE)
    ws.row_dimensions[row].height = 24
    return row + 1


def thead(ws, row, specs):
    for lab, c1, c2 in specs:
        put(ws, row, c1, lab, c2, font=F_HEAD, fill=FILL_ACCENT, align=CENTER)
    ws.row_dimensions[row].height = 24
    return row + 1


def _disp_len(s):
    return sum(2 if unicodedata.east_asian_width(c) in ("W", "F") else 1 for c in s)


def autoheight(ws, line_h=14.5, pad=4.0, cap=120.0):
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
            lines = max(1, math.ceil(_disp_len(v) / max(w - 1.0, 2.0)))
            need = max(need, lines * line_h + pad)
        if need > cur:
            ws.row_dimensions[rn].height = min(need, cap)


# 派生
month_seat = SEATS * RATE_MONTH
first_month = DEV_FEE + BRAND_FEE + month_seat
pay_month_year = first_month + month_seat * 11
pay_annual = SEATS * RATE_YEAR * 12
save = pay_month_year - pay_annual
retail_month = RETAIL_YEAR / 12

wb = Workbook()
ws = wb.active
ws.title = "报价单"

ws.sheet_view.showGridLines = False
ws.sheet_properties.tabColor = PRIMARY
for col, w in {"A": 2, "B": 20, "C": 15, "D": 13, "E": 52}.items():
    ws.column_dimensions[col].width = w
ws.page_setup.orientation = "portrait"
ws.page_setup.paperSize = ws.PAPERSIZE_A4
ws.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
ws.page_setup.fitToWidth = 1
ws.page_setup.fitToHeight = 1
ws.print_options.horizontalCentered = True
for k, v in (("left", 0.45), ("right", 0.45), ("top", 0.5), ("bottom", 0.5)):
    setattr(ws.page_margins, k, v)

put(ws, 1, 1, None, 5, fill=FILL_PRIMARY, border=NONE)
ws.row_dimensions[1].height = 6

# ── 抬头 ──
r = 3
put(ws, r, 2, "合作报价单", font=F_TITLE, align=LEFT, border=NONE)
put(ws, r, 4, "致：畅言之钥", 5, font=F_BODY, align=RIGHT, border=NONE)
ws.row_dimensions[r].height = 30
r += 1
put(ws, r, 2, "喵学社 · AI 中译英打字练习平台", font=F_SUB, align=LEFT, border=NONE)
put(ws, r, 4, "有效期 30 天", 5, font=F_SMALL, align=RIGHT, border=NONE)
r += 2

# ── 一、诉求 ──
r = section(ws, r, "  一、贵方的两个诉求", 5)
r = thead(ws, r, [("诉求", 2, 2), ("我们的做法", 3, 5)])
for i, (a, b) in enumerate([
    ("机构入驻、管理学员", "目前是 C 端产品，没有机构入驻后台。需开发，约 1 个月"),
    ("更换 logo 及品牌标识", "改为贵方独立子域名 + 贵方品牌，随入驻一并上线"),
]):
    f = FILL_ALT if i % 2 == 0 else None
    put(ws, r, 2, a, font=F_BOLD, fill=f, align=LEFT)
    put(ws, r, 3, b, 5, fill=f, align=LEFT)
    ws.row_dimensions[r].height = 22
    r += 1
r += 1

# ── 二、费用构成 ──
r = section(ws, r, "  二、费用构成（三块）", 5)
r = thead(ws, r, [("费用项", 2, 2), ("金额", 3, 3), ("计费", 4, 4), ("说明", 5, 5)])
for i, (name, amt, mode, desc) in enumerate([
    ("① 入驻模式开发费", DEV_FEE, "一次性", "学员批量开号、学员管理、教务后台"),
    ("② 品牌标识更换费", BRAND_FEE, "一次性", "独立子域名、Logo、品牌名、标题、页脚"),
    ("③ 学员费用", RATE_MONTH, "元/人/月", f"{SEATS} 人 = ¥{month_seat:,}/月，后续每月按使用人数收"),
    ("首月合计", first_month, "—", "① + ② + 首月学员费用"),
]):
    last = name == "首月合计"
    f = FILL_BLUE if last else (FILL_ALT if i % 2 == 0 else None)
    put(ws, r, 2, name, font=F_BOLD, fill=f, align=LEFT)
    put(ws, r, 3, amt, font=F_BIG if last else F_BOLD, fill=FILL_HILITE if last else f, align=RIGHT, fmt=MONEY)
    put(ws, r, 4, mode, fill=f, align=CENTER)
    put(ws, r, 5, desc, fill=f, align=LEFT)
    ws.row_dimensions[r].height = 26 if last else 24
    r += 1
r += 1

# ── 三、年签 ──
r = section(ws, r, "  三、签年度合同", 5)
put(ws, r, 2, "免除 ① ② 全部费用，学员费用降至 ¥12 / 人 / 月", 5,
    font=F_HILITE, fill=FILL_HILITE, align=LEFT, border=NONE)
ws.row_dimensions[r].height = 26
r += 1
put(ws, r, 2, "200 人一年", font=F_BOLD, fill=FILL_ALT, align=LEFT)
put(ws, r, 3, pay_annual, font=F_BIG, fill=FILL_GREEN, align=RIGHT, fmt=MONEY)
put(ws, r, 4, "一次付清", fill=FILL_ALT, align=CENTER)
put(ws, r, 5, f"无其他费用；比按月付一年省 ¥{save:,}", font=F_GREEN, fill=FILL_ALT, align=LEFT)
ws.row_dimensions[r].height = 28
r += 1
put(ws, r, 2, "按月付一年", font=F_BODY, fill=FILL_ALT, align=LEFT)
put(ws, r, 3, pay_month_year, font=F_BOLD, fill=FILL_ALT, align=RIGHT, fmt=MONEY)
put(ws, r, 4, "逐月结算", fill=FILL_ALT, align=CENTER)
put(ws, r, 5, "首月 ¥5,800，之后每月 ¥2,800", fill=FILL_ALT, align=LEFT)
ws.row_dimensions[r].height = 24
r += 2

# ── 四、私有化 ──
r = section(ws, r, "  四、私有化部署（可选）", 5)
put(ws, r, 2, "一次性", font=F_BOLD, fill=FILL_ALT, align=LEFT)
put(ws, r, 3, PRIVATE_FEE, font=F_BIG, fill=FILL_HILITE, align=RIGHT, fmt=MONEY)
put(ws, r, 4, "一次买断", fill=FILL_ALT, align=CENTER)
put(ws, r, 5, "服务器、域名、源代码完全交付，部署在贵方环境", fill=FILL_ALT, align=LEFT)
ws.row_dimensions[r].height = 28
r += 1
put(ws, r, 2, "不含", font=F_BOLD, align=LEFT)
put(ws, r, 3, "服务器租用、ICP 备案、微信支付、短信、AI 接口账号，由贵方自备", 5, font=F_SMALL, align=LEFT)
ws.row_dimensions[r].height = 24
r += 2

# ── 尾注 ──
put(ws, r, 2, f"零售价 ¥{RETAIL_YEAR} / 年 / 人（约 ¥{retail_month:.1f} / 月）。"
              f"机构年签 ¥{RATE_YEAR*12} / 年 / 人，约为零售价的 {RATE_YEAR*12/RETAIL_YEAR:.0%}。", 5,
    font=F_SMALL, align=LEFT, border=NONE)
ws.row_dimensions[r].height = 22
r += 1
put(ws, r, 2, "本报价含 2 次线上培训（教师 1 次、教务 1 次）。", 5, font=F_SMALL, align=LEFT, border=NONE)
ws.row_dimensions[r].height = 20

autoheight(ws)

out = "畅言之钥-报价单.xlsx"
wb.save(out)
print("saved:", out)
