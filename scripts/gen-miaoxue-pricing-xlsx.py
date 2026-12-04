#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
生成《喵学未来-费用与合伙人总表-2026-12.xlsx》
同时写入实时 Excel 公式 + 预计算缓存值 <v>，确保：
  1. 在 WPS / Excel 中打开时所有单元格均为真实可联动重算的动态公式；
  2. 在 macOS 空格预览（QuickLook）、微信/飞书/手机直接预览时，也能完美显示全部金额而非 ¥0.00！

运行方式：
  python3 scripts/gen-miaoxue-pricing-xlsx.py
"""

from pathlib import Path
import re
import zipfile
import xml.etree.ElementTree as ET

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.properties import PageSetupProperties

ROOT = Path(__file__).resolve().parent.parent
OUT_FILE = ROOT / "喵学未来-费用与合伙人总表-2026-12.xlsx"

# ── 视觉色板（深海皇家蓝 + 琥珀鎏金 + 翡翠绿 + 战略尊享紫）──────────────────────
C_NAVY = "0F172A"
C_ROYAL = "1D4ED8"
C_BLUE = "2563EB"
C_BLUE_SOFT = "EFF6FF"
C_BLUE_TINT = "DBEAFE"

C_GOLD_DARK = "92400E"
C_GOLD = "D97706"
C_GOLD_SOFT = "FFFBEB"
C_GOLD_TINT = "FEF3C7"

C_PURPLE = "6D28D9"
C_PURPLE_SOFT = "F5F3FF"
C_PURPLE_TINT = "EDE9FE"

C_GREEN = "047857"
C_GREEN_SOFT = "ECFDF5"
C_GREEN_TINT = "D1FAE5"

C_INK = "1E293B"
C_SUB = "475569"
C_MUTED = "64748B"
C_LIGHT_TXT = "94A3B8"
C_ZEBRA = "F8FAFC"
C_WHITE = "FFFFFF"
C_BORDER = "CBD5E1"
C_BORDER_LIGHT = "E2E8F0"

FONT_NAME = "PingFang SC"

# 记录每个 sheet 各个公式单元格的预计算缓存值：(sheet_index_1based, "D13") -> float
FORMULA_CACHE: dict[tuple[int, str], float] = {}


def fnt(size=10, bold=False, color=C_INK, italic=False, strike=False):
    return Font(name=FONT_NAME, size=size, bold=bold, color=color, italic=italic, strike=strike)


def fill(hex_color):
    return PatternFill("solid", fgColor=hex_color)


S_THIN = Side(style="thin", color=C_BORDER_LIGHT)
S_MED_BORDER = Side(style="thin", color=C_BORDER)
S_ROYAL = Side(style="medium", color=C_ROYAL)
S_GOLD = Side(style="medium", color=C_GOLD)
S_PURPLE = Side(style="medium", color=C_PURPLE)
S_GREEN = Side(style="medium", color=C_GREEN)

B_CELL = Border(left=S_THIN, right=S_THIN, top=S_THIN, bottom=S_THIN)
B_CARD = Border(left=S_MED_BORDER, right=S_MED_BORDER, top=S_MED_BORDER, bottom=S_MED_BORDER)
B_HEAD = Border(left=S_THIN, right=S_THIN, top=S_ROYAL, bottom=S_ROYAL)
B_INPUT = Border(left=S_GOLD, right=S_GOLD, top=S_GOLD, bottom=S_GOLD)
B_STRATEGIC = Border(left=S_PURPLE, right=S_PURPLE, top=S_PURPLE, bottom=S_PURPLE)
B_GREEN = Border(left=S_GREEN, right=S_GREEN, top=S_GREEN, bottom=S_GREEN)
B_NONE = Border()

AL_L = Alignment(horizontal="left", vertical="center", wrap_text=True)
AL_C = Alignment(horizontal="center", vertical="center", wrap_text=True)
AL_R = Alignment(horizontal="right", vertical="center", wrap_text=True)

FMT_YUAN = '"¥"#,##0'
FMT_YUAN2 = '"¥"#,##0.00'
FMT_DAILY = '"≈ ¥"0.00"/天"'
FMT_PCT = "0%"
FMT_INT = "#,##0"


def setup_sheet(ws, col_widths, tab_color=C_ROYAL, landscape=True):
    ws.views.sheetView[0].showGridLines = False
    ws.sheet_properties.tabColor = tab_color
    for idx, width in enumerate(col_widths, start=1):
        ws.column_dimensions[get_column_letter(idx)].width = width
    ws.page_setup.orientation = "landscape" if landscape else "portrait"
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.print_options.horizontalCentered = True


def style_range(ws, r1, c1, r2, c2, font=None, bg=None, align=None, border=None, num_fmt=None):
    for r in range(r1, r2 + 1):
        for c in range(c1, c2 + 1):
            cell = ws.cell(row=r, column=c)
            if font is not None:
                cell.font = font
            if bg is not None:
                cell.fill = bg
            if align is not None:
                cell.alignment = align
            if border is not None:
                cell.border = border
            if num_fmt is not None:
                cell.number_format = num_fmt


def put(ws, r, c1, val, c2=None, font=None, bg=None, align=AL_C, border=B_CELL, num_fmt=None, cached=None, sheet_idx=1):
    c2 = c2 or c1
    if c2 > c1:
        ws.merge_cells(start_row=r, start_column=c1, end_row=r, end_column=c2)
    cell = ws.cell(row=r, column=c1, value=val)
    if cached is not None and isinstance(val, str) and val.startswith("="):
        coord = f"{get_column_letter(c1)}{r}"
        FORMULA_CACHE[(sheet_idx, coord)] = round(float(cached), 4)
    style_range(
        ws,
        r,
        c1,
        r,
        c2,
        font=font or fnt(10, False, C_INK),
        bg=bg,
        align=align,
        border=border,
        num_fmt=num_fmt,
    )
    return cell


def draw_top_banner(ws, title, subtitle, max_col):
    ws.row_dimensions[1].height = 8
    ws.row_dimensions[2].height = 42
    ws.row_dimensions[3].height = 24
    ws.row_dimensions[4].height = 10

    put(
        ws,
        2,
        2,
        title,
        max_col,
        font=fnt(18, True, C_WHITE),
        bg=fill(C_NAVY),
        align=Alignment(horizontal="left", vertical="center", indent=1),
        border=B_NONE,
    )
    put(
        ws,
        3,
        2,
        subtitle,
        max_col,
        font=fnt(9.5, False, "CBD5E1"),
        bg=fill("1E293B"),
        align=Alignment(horizontal="left", vertical="center", indent=1),
        border=B_NONE,
    )


def draw_section_bar(ws, row, title, right_note, max_col, bg_hex=C_ROYAL):
    ws.row_dimensions[row].height = 28
    split_col = max_col - 2
    put(
        ws,
        row,
        2,
        f"  {title}",
        split_col,
        font=fnt(11.5, True, C_WHITE),
        bg=fill(bg_hex),
        align=AL_L,
        border=B_NONE,
    )
    put(
        ws,
        row,
        split_col + 1,
        f"{right_note}  ",
        max_col,
        font=fnt(9.5, True, "E2E8F0"),
        bg=fill(bg_hex),
        align=AL_R,
        border=B_NONE,
    )


# ==============================================================================
# SHEET 1: 总览看板（一屏全景：会员费用 + 合伙人新等级分佣总览）
# ==============================================================================
def build_sheet1_overview(wb: Workbook):
    ws = wb.active
    ws.title = "1.费用与分佣总览"
    S_IDX = 1
    widths = [2.2, 21, 19, 16, 16, 18, 20, 20, 35]
    setup_sheet(ws, widths, tab_color=C_ROYAL, landscape=True)
    MAX_C = 9

    draw_top_banner(
        ws,
        "🐾 喵学未来 TypeNow · 全站费用标准与合伙人分佣总表",
        "2026 年 12 月最新口径  |  官网：typenow.cn  |  普通合伙人基准上调至 60% · 新增战略合伙人 80% 顶配档  |  0 手续费 · 0 服务费",
        MAX_C,
    )

    # ── 顶部 4 张核心指标卡（KPI Cards）──
    ws.row_dimensions[5].height = 20
    ws.row_dimensions[6].height = 32
    ws.row_dimensions[7].height = 20
    ws.row_dimensions[8].height = 10

    kpis = [
        (2, 3, "🔥 主推订阅 · 年度会员卡", "¥199 / 年", "划线价 ¥299 · 折合每天仅 ¥0.55 · 首续同价", C_BLUE_SOFT, C_BLUE, B_CARD),
        (4, 5, "👑 终身买断 · 合伙人版", "¥699 / 终身", "划线价 ¥1,999 · 定额 500 席 · 含终身VIP+推广权", C_GOLD_SOFT, C_GOLD, B_INPUT),
        (6, 7, "🚀 普通合伙人分佣（新调升）", "60%（¥419.40/单）", "原 50% 上调至 60%！推 2 单合计 ¥838.80 即回本", C_GREEN_SOFT, C_GREEN, B_GREEN),
        (8, 9, "💎 战略合伙人分佣（新增顶配）", "80%（¥559.20/单）", "合伙人版拿 80%！推 2 单合计 ¥1,118.40", C_PURPLE_SOFT, C_PURPLE, B_STRATEGIC),
    ]
    for c1, c2, tag, big, sub, bg_h, accent_h, bdr in kpis:
        put(ws, 5, c1, tag, c2, font=fnt(9.5, True, accent_h), bg=fill(bg_h), align=AL_C, border=Border(left=bdr.left, right=bdr.right, top=bdr.top))
        put(ws, 6, c1, big, c2, font=fnt(15, True, accent_h), bg=fill(bg_h), align=AL_C, border=Border(left=bdr.left, right=bdr.right))
        put(ws, 7, c1, sub, c2, font=fnt(8.5, False, C_SUB), bg=fill(bg_h), align=AL_C, border=Border(left=bdr.left, right=bdr.right, bottom=bdr.bottom))

    # ── PART 1: 用户端会员与买断收费体系 ──
    r = 9
    draw_section_bar(ws, r, "一、用户端会员订阅与买断收费标准（全站统一实收价）", "月/季/年卡首购与续费同价 · 单次购买无自动扣费", MAX_C, C_ROYAL)

    r += 1
    ws.row_dimensions[r].height = 28
    headers_p1 = [
        (2, 2, "收费与权益维度"),
        (3, 3, "普通用户（免费档）"),
        (4, 4, "月度会员卡"),
        (5, 5, "季度会员卡"),
        (6, 6, "年度会员卡 🔥"),
        (7, 8, "合伙人版（终身买断）👑"),
        (9, 9, "计费与权益说明"),
    ]
    for c1, c2, text in headers_p1:
        bg_h = C_GOLD_TINT if c1 == 7 else (C_BLUE_TINT if c1 == 6 else C_BLUE_SOFT)
        fg_h = C_GOLD_DARK if c1 == 7 else C_ROYAL
        put(ws, r, c1, text, c2, font=fnt(10, True, fg_h), bg=fill(bg_h), align=AL_C, border=B_HEAD)

    r_price = r + 1
    ws.row_dimensions[r_price].height = 30
    put(ws, r_price, 2, "💰 实际收费金额", font=fnt(10, True, C_NAVY), bg=fill(C_BLUE_SOFT), align=AL_L)
    put(ws, r_price, 3, 0, font=fnt(11, True, C_MUTED), bg=fill(C_WHITE), num_fmt=FMT_YUAN)
    put(ws, r_price, 4, 29, font=fnt(12, True, C_BLUE), bg=fill(C_WHITE), num_fmt=FMT_YUAN)
    put(ws, r_price, 5, 79, font=fnt(12, True, C_BLUE), bg=fill(C_WHITE), num_fmt=FMT_YUAN)
    put(ws, r_price, 6, 199, font=fnt(13, True, C_ROYAL), bg=fill(C_BLUE_SOFT), num_fmt=FMT_YUAN)
    put(ws, r_price, 7, 699, 8, font=fnt(14, True, C_GOLD), bg=fill(C_GOLD_SOFT), num_fmt=FMT_YUAN)
    put(ws, r_price, 9, "唯一真实扣款金额；微信/支付宝官方直连", font=fnt(9, False, C_SUB), bg=fill(C_WHITE), align=AL_L)

    r_list = r_price + 1
    ws.row_dimensions[r_list].height = 24
    put(ws, r_list, 2, "🏷️ 划线展示参考价", font=fnt(9.5, False, C_SUB), bg=fill(C_ZEBRA), align=AL_L)
    put(ws, r_list, 3, "—", font=fnt(9.5, False, C_LIGHT_TXT), bg=fill(C_ZEBRA))
    put(ws, r_list, 4, 39, font=fnt(10, False, C_LIGHT_TXT, strike=True), bg=fill(C_ZEBRA), num_fmt=FMT_YUAN)
    put(ws, r_list, 5, 99, font=fnt(10, False, C_LIGHT_TXT, strike=True), bg=fill(C_ZEBRA), num_fmt=FMT_YUAN)
    put(ws, r_list, 6, 299, font=fnt(10, False, C_LIGHT_TXT, strike=True), bg=fill(C_BLUE_SOFT), num_fmt=FMT_YUAN)
    put(ws, r_list, 7, 1999, 8, font=fnt(10, False, C_LIGHT_TXT, strike=True), bg=fill(C_GOLD_SOFT), num_fmt=FMT_YUAN)
    put(ws, r_list, 9, "卡面展示锚点，不参与任何实际收费", font=fnt(9, False, C_MUTED), bg=fill(C_ZEBRA), align=AL_L)

    r_save = r_list + 1
    ws.row_dimensions[r_save].height = 24
    put(ws, r_save, 2, "🎁 相比划线价立省", font=fnt(9.5, False, C_SUB), bg=fill(C_WHITE), align=AL_L)
    put(ws, r_save, 3, "—", font=fnt(9.5, False, C_LIGHT_TXT), bg=fill(C_WHITE))
    put(ws, r_save, 4, f"=D{r_list}-D{r_price}", font=fnt(10, True, C_GREEN), bg=fill(C_WHITE), num_fmt=FMT_YUAN, cached=10, sheet_idx=S_IDX)
    put(ws, r_save, 5, f"=E{r_list}-E{r_price}", font=fnt(10, True, C_GREEN), bg=fill(C_WHITE), num_fmt=FMT_YUAN, cached=20, sheet_idx=S_IDX)
    put(ws, r_save, 6, f"=F{r_list}-F{r_price}", font=fnt(10, True, C_GREEN), bg=fill(C_BLUE_SOFT), num_fmt=FMT_YUAN, cached=100, sheet_idx=S_IDX)
    put(ws, r_save, 7, f"=G{r_list}-G{r_price}", 8, font=fnt(10.5, True, C_GREEN), bg=fill(C_GOLD_SOFT), num_fmt=FMT_YUAN, cached=1300, sheet_idx=S_IDX)
    put(ws, r_save, 9, "公式自动计算：划线参考价 - 实际收费价", font=fnt(9, False, C_MUTED), bg=fill(C_WHITE), align=AL_L)

    r_days = r_save + 1
    ws.row_dimensions[r_days].height = 24
    put(ws, r_days, 2, "📅 有效时长（天）", font=fnt(9.5, False, C_SUB), bg=fill(C_ZEBRA), align=AL_L)
    put(ws, r_days, 3, "长期免费", font=fnt(9.5, False, C_MUTED), bg=fill(C_ZEBRA))
    put(ws, r_days, 4, 30, font=fnt(10, False, C_INK), bg=fill(C_ZEBRA), num_fmt='0" 天"')
    put(ws, r_days, 5, 90, font=fnt(10, False, C_INK), bg=fill(C_ZEBRA), num_fmt='0" 天"')
    put(ws, r_days, 6, 365, font=fnt(10, True, C_INK), bg=fill(C_BLUE_SOFT), num_fmt='0" 天"')
    put(ws, r_days, 7, "永久终身（一次买断免续费）", 8, font=fnt(10, True, C_GOLD_DARK), bg=fill(C_GOLD_SOFT))
    put(ws, r_days, 9, "单次购买到期即止，无自动续费扣款", font=fnt(9, False, C_MUTED), bg=fill(C_ZEBRA), align=AL_L)

    r_daily = r_days + 1
    ws.row_dimensions[r_daily].height = 25
    put(ws, r_daily, 2, "☕ 折合每天费用", font=fnt(9.5, True, C_SUB), bg=fill(C_WHITE), align=AL_L)
    put(ws, r_daily, 3, "¥0.00/天", font=fnt(9.5, False, C_MUTED), bg=fill(C_WHITE))
    put(ws, r_daily, 4, f"=D{r_price}/D{r_days}", font=fnt(10, False, C_INK), bg=fill(C_WHITE), num_fmt=FMT_DAILY, cached=29 / 30, sheet_idx=S_IDX)
    put(ws, r_daily, 5, f"=E{r_price}/E{r_days}", font=fnt(10, False, C_INK), bg=fill(C_WHITE), num_fmt=FMT_DAILY, cached=79 / 90, sheet_idx=S_IDX)
    put(ws, r_daily, 6, f"=F{r_price}/F{r_days}", font=fnt(10.5, True, C_ROYAL), bg=fill(C_BLUE_SOFT), num_fmt=FMT_DAILY, cached=199 / 365, sheet_idx=S_IDX)
    put(ws, r_daily, 7, f"=G{r_price}/1825", 8, font=fnt(10.5, True, C_GOLD_DARK), bg=fill(C_GOLD_SOFT), num_fmt=FMT_DAILY, cached=699 / 1825, sheet_idx=S_IDX)
    put(ws, r_daily, 9, "年卡每天不到 6 毛；终身档按 5 年折算仅 ¥0.38/天", font=fnt(9, False, C_SUB), bg=fill(C_WHITE), align=AL_L)

    benefit_rows = [
        ("🔄 首购与续费价格", "—", "首续同价 ¥29", "首续同价 ¥79", "首续同价 ¥199", "一次买断，终身 ¥0 续费", "老用户续费绝不涨价"),
        ("📚 1,100+ 门课程时长", "每天免费 30 分钟", "不限时长", "不限时长", "不限时长", "终身不限时长", "免费档同样开放全站完整课程与 3D 句图"),
        ("🎙️ 跟读语音评分", "10 次 / 天", "不限次数", "不限次数", "不限次数", "不限次数", "会员与合伙人评测均不限次数"),
        ("🗣️ AI 场景口语对话", "3 局 / 天", "30 局 / 天", "30 局 / 天", "30 局 / 天", "50 局 / 天（专属提额）", "1 局约 5 轮真实开口对话"),
        ("🤖 AI 私教答疑助手", "3 次 / 天", "20 次 / 天", "20 次 / 天", "20 次 / 天", "20 次 / 天", "超出免费额度可用赠送钻石抵扣（5钻/次）"),
        ("🔬 AI 句子语法精讲", "30 次 / 天", "200 次 / 天", "200 次 / 天", "200 次 / 天", "200 次 / 天", "逐词音标、词性与全句主谓宾结构拆解"),
        ("💎 会员每日赠送钻石", "—", "30 颗 / 天", "30 颗 / 天", "30 颗 / 天", "30 颗 / 天", "每日进站自动发放，用于 AI 超额消耗"),
        ("🪙 金币与注册体验福利", "注册送 3 天 VIP", "1000金币兑1天", "1000金币兑1天", "1000金币兑1天", "含专属单级推广分佣权", "金币每月限兑 3 天；未购卡亦可申请推广"),
    ]

    cur_r = r_daily
    for idx, (dim, free_v, m_v, q_v, y_v, p_v, note_v) in enumerate(benefit_rows):
        cur_r += 1
        ws.row_dimensions[cur_r].height = 24
        is_alt = idx % 2 == 0
        row_bg = fill(C_ZEBRA if is_alt else C_WHITE)
        put(ws, cur_r, 2, dim, font=fnt(9.5, False, C_INK), bg=row_bg, align=AL_L)
        put(ws, cur_r, 3, free_v, font=fnt(9.5, False, C_MUTED), bg=row_bg)
        put(ws, cur_r, 4, m_v, font=fnt(9.5, "不限" in m_v, C_BLUE if "不限" in m_v else C_INK), bg=row_bg)
        put(ws, cur_r, 5, q_v, font=fnt(9.5, "不限" in q_v, C_BLUE if "不限" in q_v else C_INK), bg=row_bg)
        put(ws, cur_r, 6, y_v, font=fnt(9.5, True, C_ROYAL), bg=fill(C_BLUE_SOFT))
        put(ws, cur_r, 7, p_v, 8, font=fnt(9.5, True, C_GOLD_DARK), bg=fill(C_GOLD_SOFT))
        put(ws, cur_r, 9, note_v, font=fnt(9, False, C_MUTED), bg=row_bg, align=AL_L)

    # ── PART 2: 合伙人等级与分佣比例矩阵 ──
    cur_r += 2
    ws.row_dimensions[cur_r - 1].height = 10
    draw_section_bar(
        ws,
        cur_r,
        "二、合伙人全等级分佣比例与单笔收益总表（2026-12 最新调整）",
        "会员卡各等级统一首单 60% / 续费 50% · 等级差异体现在 ¥699 合伙人版",
        MAX_C,
        C_NAVY,
    )

    cur_r += 1
    ws.row_dimensions[cur_r].height = 32
    p2_headers = [
        (2, 2, "合伙人等级"),
        (3, 3, "展示与适用范围"),
        (4, 4, "会员卡首单比例\n（年卡 ¥199 示例）"),
        (5, 5, "会员卡续费比例\n（年卡 ¥199 示例）"),
        (6, 6, "合伙人版分佣比例\n（¥699 终身买断）"),
        (7, 7, "合伙人版单笔佣金"),
        (8, 8, "2 单合伙人合计佣金"),
        (9, 9, "回本与等级核心说明"),
    ]
    for c1, c2, h_txt in p2_headers:
        put(ws, cur_r, c1, h_txt, c2, font=fnt(9.5, True, C_NAVY), bg=fill(C_BLUE_TINT), align=AL_C, border=B_HEAD)

    tiers_data = [
        (
            "🌟 普通合伙人\n（含原高级兼容档）",
            "对外公开默认档\n新开通默认生效",
            "60%（¥119.40/单）",
            "50%（¥99.50/单）",
            0.60,
            "2 单即回本（净结余 ¥139.80）· 由原 50% 上调至 60%",
            C_GREEN_SOFT,
            C_GREEN,
        ),
        (
            "🏅 资深合伙人",
            "后台核定提级档\n用户端不公开展示",
            "60%（¥119.40/单）",
            "50%（¥99.50/单）",
            0.70,
            "2 单合计 ¥978.60（净结余 ¥279.60）· 后台人工提级生效",
            C_GOLD_SOFT,
            C_GOLD_DARK,
        ),
        (
            "👑 战略合伙人\n（新增顶配档）",
            "后台顶配战略档\n存量合伙人已全量提级",
            "60%（¥119.40/单）",
            "50%（¥99.50/单）",
            0.80,
            "2 单合计 ¥1,118.40（净结余 ¥419.40）· 最高 80% 顶配分佣",
            C_PURPLE_SOFT,
            C_PURPLE,
        ),
    ]

    for t_name, scope, sub_first, sub_renew, p_rate, desc, bg_h, fg_h in tiers_data:
        cur_r += 1
        ws.row_dimensions[cur_r].height = 35
        each_val = 699 * p_rate
        put(ws, cur_r, 2, t_name, font=fnt(10, True, fg_h), bg=fill(bg_h), align=AL_C)
        put(ws, cur_r, 3, scope, font=fnt(9, False, C_SUB), bg=fill(bg_h), align=AL_C)
        put(ws, cur_r, 4, sub_first, font=fnt(9.5, True, C_BLUE), bg=fill(C_WHITE), align=AL_C)
        put(ws, cur_r, 5, sub_renew, font=fnt(9.5, True, C_INK), bg=fill(C_WHITE), align=AL_C)
        put(ws, cur_r, 6, p_rate, font=fnt(13, True, fg_h), bg=fill(bg_h), align=AL_C, num_fmt=FMT_PCT)
        put(ws, cur_r, 7, f"=G{r_price}*F{cur_r}", font=fnt(12, True, fg_h), bg=fill(bg_h), align=AL_C, num_fmt=FMT_YUAN2, cached=each_val, sheet_idx=S_IDX)
        put(ws, cur_r, 8, f"=G{cur_r}*2", font=fnt(11.5, True, fg_h), bg=fill(bg_h), align=AL_C, num_fmt=FMT_YUAN2, cached=each_val * 2, sheet_idx=S_IDX)
        put(ws, cur_r, 9, desc, font=fnt(9, True, fg_h), bg=fill(bg_h), align=AL_L)

    # ── PART 3: 双零费率与结算合规规则条 ──
    cur_r += 2
    ws.row_dimensions[cur_r - 1].height = 10
    draw_section_bar(ws, cur_r, "三、佣金结算、提现门槛与双零费率规则", "0 手续费 · 0 服务费 · 当日结算 · 严格单级推广", MAX_C, C_GREEN)

    rules_grid = [
        ("💸 平台费率承诺", "0 提现手续费 · 0 平台服务费 · 全额到账（按好友实付金额 × 比例全额计佣，不转嫁通道费）", "⚡ 结算与冷静期", "当日结算（0 天冷静期，订单付款成功即刻转入可提现余额）"),
        ("🏦 提现门槛与通道", "满 ¥10.00 即可提现 · 支付宝官方商家转账即时到账（免手动确认收款）", "🔗 归因与层级规则", "注册（或补绑）即绑定，长期有效；严格仅单级推广（无上下级抽成）"),
    ]
    for k1, v1, k2, v2 in rules_grid:
        cur_r += 1
        ws.row_dimensions[cur_r].height = 32
        put(ws, cur_r, 2, k1, font=fnt(9.5, True, C_GREEN), bg=fill(C_GREEN_SOFT), align=AL_C)
        put(ws, cur_r, 3, v1, 5, font=fnt(9.5, True, C_INK), bg=fill(C_WHITE), align=AL_L)
        put(ws, cur_r, 6, k2, font=fnt(9.5, True, C_GREEN), bg=fill(C_GREEN_SOFT), align=AL_C)
        put(ws, cur_r, 7, v2, 9, font=fnt(9.5, False, C_INK), bg=fill(C_WHITE), align=AL_L)

    cur_r += 1
    ws.row_dimensions[cur_r].height = 24
    put(
        ws,
        cur_r,
        2,
        "※ 合规与口径说明：对外页面与海报统一只宣传公开基准档（普通合伙人 60%），资深（70%）与战略（80%）仅在管理后台核定使用；佣金按真实成交计发，不作固定收益承诺。",
        MAX_C,
        font=fnt(8.5, False, C_MUTED),
        bg=fill(C_ZEBRA),
        align=AL_L,
    )
    cur_r += 1
    ws.row_dimensions[cur_r].height = 26
    put(
        ws,
        cur_r,
        2,
        "🏢 运营主体：北京喵学科技有限公司  |  统一社会信用代码：91110114MAKRU1LX8N  |  注册资本：100万元人民币  |  工信部备案：京ICP备2026079515号",
        MAX_C,
        font=fnt(9.5, True, C_NAVY),
        bg=fill(C_BLUE_SOFT),
        align=AL_C,
    )


# ==============================================================================
# SHEET 2: 合伙人分佣明细与动态收益试算器
# ==============================================================================
def build_sheet2_partner_calc(wb: Workbook):
    ws = wb.create_sheet(title="2.合伙人分佣与回本测算")
    S_IDX = 2
    widths = [2.2, 23, 16, 14, 15, 16, 15, 16, 15, 16, 23]
    setup_sheet(ws, widths, tab_color=C_PURPLE, landscape=True)
    MAX_C = 11

    draw_top_banner(
        ws,
        "👑 合伙人全商品逐单分佣明细 & 动态收益试算器",
        "支持普通合伙人（60%）/ 资深合伙人（70%）/ 战略合伙人（80%）实时公式联动测算  |  黄色单元格可直接修改单量自动重算",
        MAX_C,
    )

    r = 5
    draw_section_bar(ws, r, "一、全商品 × 三大合伙人等级 单笔佣金精确对照表（全部采用实时公式）", "佣金 = 订单实付价 × 对应等级分佣比例", MAX_C, C_ROYAL)

    r += 1
    ws.row_dimensions[r].height = 32
    cols_a = [
        (2, 2, "成交商品类型"),
        (3, 3, "订单性质"),
        (4, 4, "用户实付价"),
        (5, 5, "普通合伙人\n分佣比例"),
        (6, 6, "普通合伙人\n单笔佣金"),
        (7, 7, "资深合伙人\n分佣比例"),
        (8, 8, "资深合伙人\n单笔佣金"),
        (9, 9, "战略合伙人\n分佣比例"),
        (10, 10, "战略合伙人\n单笔佣金"),
        (11, 11, "平台侧留存毛额\n（按战略80%顶格计）"),
    ]
    for c1, c2, lab in cols_a:
        bg_h = C_PURPLE_TINT if c1 in (9, 10) else (C_GOLD_TINT if c1 in (7, 8) else (C_GREEN_TINT if c1 in (5, 6) else C_BLUE_SOFT))
        fg_h = C_PURPLE if c1 in (9, 10) else (C_GOLD_DARK if c1 in (7, 8) else (C_GREEN if c1 in (5, 6) else C_NAVY))
        put(ws, r, c1, lab, c2, font=fnt(9.5, True, fg_h), bg=fill(bg_h), align=AL_C, border=B_HEAD)

    sku_rows = [
        ("月度会员卡（30天）", "首次购买", 29, 0.60, 0.60, 0.60),
        ("月度会员卡（30天）", "老用户续签", 29, 0.50, 0.50, 0.50),
        ("季度会员卡（90天）", "首次购买", 79, 0.60, 0.60, 0.60),
        ("季度会员卡（90天）", "老用户续签", 79, 0.50, 0.50, 0.50),
        ("年度会员卡（365天）🔥", "首次购买", 199, 0.60, 0.60, 0.60),
        ("年度会员卡（365天）🔥", "老用户续签", 199, 0.50, 0.50, 0.50),
        ("合伙人版（终身买断）👑", "一次买断（无续签）", 699, 0.60, 0.70, 0.80),
    ]

    first_sku_row = r + 1
    sku_cache = []
    for idx, (prod, kind, price, r_std, r_exp, r_str) in enumerate(sku_rows):
        r += 1
        is_partner_row = idx == len(sku_rows) - 1
        ws.row_dimensions[r].height = 28 if is_partner_row else 24
        base_bg = fill(C_GOLD_SOFT if is_partner_row else (C_ZEBRA if idx % 2 == 1 else C_WHITE))
        c_std, c_exp, c_str = price * r_std, price * r_exp, price * r_str
        sku_cache.append((price, c_std, c_exp, c_str))

        put(ws, r, 2, prod, font=fnt(10, is_partner_row, C_NAVY), bg=base_bg, align=AL_L)
        put(ws, r, 3, kind, font=fnt(9.5, False, C_SUB), bg=base_bg)
        put(ws, r, 4, price, font=fnt(10.5, True, C_BLUE), bg=base_bg, num_fmt=FMT_YUAN)

        put(ws, r, 5, r_std, font=fnt(10, is_partner_row, C_GREEN), bg=fill(C_GREEN_SOFT if is_partner_row else C_WHITE), num_fmt=FMT_PCT)
        put(ws, r, 6, f"=D{r}*E{r}", font=fnt(10.5, True, C_GREEN), bg=fill(C_GREEN_SOFT if is_partner_row else C_WHITE), num_fmt=FMT_YUAN2, cached=c_std, sheet_idx=S_IDX)

        put(ws, r, 7, r_exp, font=fnt(10, is_partner_row, C_GOLD_DARK), bg=fill(C_GOLD_SOFT if is_partner_row else C_WHITE), num_fmt=FMT_PCT)
        put(ws, r, 8, f"=D{r}*G{r}", font=fnt(10.5, True, C_GOLD_DARK), bg=fill(C_GOLD_SOFT if is_partner_row else C_WHITE), num_fmt=FMT_YUAN2, cached=c_exp, sheet_idx=S_IDX)

        put(ws, r, 9, r_str, font=fnt(10.5, is_partner_row, C_PURPLE), bg=fill(C_PURPLE_SOFT if is_partner_row else C_WHITE), num_fmt=FMT_PCT)
        put(ws, r, 10, f"=D{r}*I{r}", font=fnt(11, True, C_PURPLE), bg=fill(C_PURPLE_SOFT if is_partner_row else C_WHITE), num_fmt=FMT_YUAN2, cached=c_str, sheet_idx=S_IDX)

        put(ws, r, 11, f"=D{r}-J{r}", font=fnt(10, False, C_SUB), bg=base_bg, num_fmt=FMT_YUAN2, cached=price - c_str, sheet_idx=S_IDX)

    partner_sku_row = r

    # ── 表 B：交互式推广收益试算器 ──
    r += 2
    ws.row_dimensions[r - 1].height = 12
    draw_section_bar(ws, r, "二、交互式月度推广佣金试算器（修改黄色「月成交单数」即可自动重算三档收益）", "默认示例：月推 2 单月卡 + 1 单季卡 + 5 单年卡首单 + 3 单续费 + 2 单合伙人", MAX_C, C_PURPLE)

    r += 1
    ws.row_dimensions[r].height = 30
    sim_headers = [
        (2, 3, "推广成交项"),
        (4, 4, "单价"),
        (5, 5, "✏️ 月成交单数\n（可手动修改）"),
        (6, 6, "月成交流水总额"),
        (7, 7, "普通合伙人(60%)\n预计月佣金"),
        (8, 8, "资深合伙人(70%)\n预计月佣金"),
        (9, 9, "战略合伙人(80%)\n预计月佣金"),
        (10, 11, "战略档相比普通档多拿佣金"),
    ]
    for c1, c2, lab in sim_headers:
        bg_h = C_GOLD_TINT if c1 == 5 else C_BLUE_SOFT
        put(ws, r, c1, lab, c2, font=fnt(9.5, True, C_NAVY), bg=fill(bg_h), align=AL_C, border=B_HEAD)

    sim_items = [
        ("月度会员卡 · 首单", first_sku_row, 0, 2),
        ("季度会员卡 · 首单", first_sku_row + 2, 2, 1),
        ("年度会员卡 · 首单", first_sku_row + 4, 4, 5),
        ("年度会员卡 · 老用户续费", first_sku_row + 5, 5, 3),
        ("合伙人版（¥699 买断）", partner_sku_row, 6, 2),
    ]
    sim_start = r + 1
    tot_qty = tot_gmv = tot_std = tot_exp = tot_str = 0.0

    for label, ref_r, cache_idx, default_qty in sim_items:
        r += 1
        ws.row_dimensions[r].height = 26
        p_val, c_std, c_exp, c_str = sku_cache[cache_idx]
        gmv = p_val * default_qty
        m_std, m_exp, m_str = c_std * default_qty, c_exp * default_qty, c_str * default_qty
        tot_qty += default_qty
        tot_gmv += gmv
        tot_std += m_std
        tot_exp += m_exp
        tot_str += m_str

        put(ws, r, 2, label, 3, font=fnt(10, False, C_INK), bg=fill(C_WHITE), align=AL_L)
        put(ws, r, 4, f"=D{ref_r}", font=fnt(10, False, C_SUB), bg=fill(C_WHITE), num_fmt=FMT_YUAN, cached=p_val, sheet_idx=S_IDX)
        put(ws, r, 5, default_qty, font=fnt(11, True, C_GOLD_DARK), bg=fill(C_GOLD_TINT), align=AL_C, border=B_INPUT, num_fmt=FMT_INT)
        put(ws, r, 6, f"=D{r}*E{r}", font=fnt(10, False, C_INK), bg=fill(C_WHITE), num_fmt=FMT_YUAN2, cached=gmv, sheet_idx=S_IDX)
        put(ws, r, 7, f"=E{r}*F{ref_r}", font=fnt(10.5, True, C_GREEN), bg=fill(C_GREEN_SOFT), num_fmt=FMT_YUAN2, cached=m_std, sheet_idx=S_IDX)
        put(ws, r, 8, f"=E{r}*H{ref_r}", font=fnt(10.5, True, C_GOLD_DARK), bg=fill(C_GOLD_SOFT), num_fmt=FMT_YUAN2, cached=m_exp, sheet_idx=S_IDX)
        put(ws, r, 9, f"=E{r}*J{ref_r}", font=fnt(11, True, C_PURPLE), bg=fill(C_PURPLE_SOFT), num_fmt=FMT_YUAN2, cached=m_str, sheet_idx=S_IDX)
        put(ws, r, 10, f"=I{r}-G{r}", 11, font=fnt(10, True, C_PURPLE), bg=fill(C_WHITE), num_fmt=FMT_YUAN2, cached=m_str - m_std, sheet_idx=S_IDX)
    sim_end = r

    r += 1
    ws.row_dimensions[r].height = 30
    put(ws, r, 2, "📊 当月合计预估总收益", 3, font=fnt(10.5, True, C_WHITE), bg=fill(C_NAVY), align=AL_C)
    put(ws, r, 4, "—", font=fnt(10, False, C_WHITE), bg=fill(C_NAVY))
    put(ws, r, 5, f"=SUM(E{sim_start}:E{sim_end})", font=fnt(11, True, C_GOLD_TINT), bg=fill(C_NAVY), num_fmt='0" 单"', cached=tot_qty, sheet_idx=S_IDX)
    put(ws, r, 6, f"=SUM(F{sim_start}:F{sim_end})", font=fnt(11, True, C_WHITE), bg=fill(C_NAVY), num_fmt=FMT_YUAN2, cached=tot_gmv, sheet_idx=S_IDX)
    put(ws, r, 7, f"=SUM(G{sim_start}:G{sim_end})", font=fnt(12, True, "6EE7B7"), bg=fill(C_NAVY), num_fmt=FMT_YUAN2, cached=tot_std, sheet_idx=S_IDX)
    put(ws, r, 8, f"=SUM(H{sim_start}:H{sim_end})", font=fnt(12, True, "FDE68A"), bg=fill(C_NAVY), num_fmt=FMT_YUAN2, cached=tot_exp, sheet_idx=S_IDX)
    put(ws, r, 9, f"=SUM(I{sim_start}:I{sim_end})", font=fnt(12.5, True, "DDD6FE"), bg=fill(C_NAVY), num_fmt=FMT_YUAN2, cached=tot_str, sheet_idx=S_IDX)
    put(ws, r, 10, f"=I{r}-G{r}", 11, font=fnt(11.5, True, "FDE68A"), bg=fill(C_NAVY), num_fmt='"+¥"#,##0.00', cached=tot_str - tot_std, sheet_idx=S_IDX)

    r += 1
    ws.row_dimensions[r].height = 27
    put(ws, r, 2, "📅 按此节奏折合全年（×12个月）", 5, font=fnt(10, True, C_ROYAL), bg=fill(C_BLUE_SOFT), align=AL_R)
    put(ws, r, 6, f"=F{r-1}*12", font=fnt(10.5, True, C_INK), bg=fill(C_BLUE_SOFT), num_fmt=FMT_YUAN, cached=tot_gmv * 12, sheet_idx=S_IDX)
    put(ws, r, 7, f"=G{r-1}*12", font=fnt(11, True, C_GREEN), bg=fill(C_GREEN_SOFT), num_fmt=FMT_YUAN, cached=tot_std * 12, sheet_idx=S_IDX)
    put(ws, r, 8, f"=H{r-1}*12", font=fnt(11, True, C_GOLD_DARK), bg=fill(C_GOLD_SOFT), num_fmt=FMT_YUAN, cached=tot_exp * 12, sheet_idx=S_IDX)
    put(ws, r, 9, f"=I{r-1}*12", font=fnt(11.5, True, C_PURPLE), bg=fill(C_PURPLE_SOFT), num_fmt=FMT_YUAN, cached=tot_str * 12, sheet_idx=S_IDX)
    put(ws, r, 10, f"=J{r-1}*12", 11, font=fnt(11, True, C_PURPLE), bg=fill(C_PURPLE_SOFT), num_fmt='"+¥"#,##0', cached=(tot_str - tot_std) * 12, sheet_idx=S_IDX)


# ==============================================================================
# SHEET 3: 平台费率、通道费与 AI 边际成本账本
# ==============================================================================
def build_sheet3_platform_costs(wb: Workbook):
    ws = wb.create_sheet(title="3.平台费率与成本核算")
    S_IDX = 3
    widths = [2.2, 23, 14, 17, 16, 17, 17, 17, 34]
    setup_sheet(ws, widths, tab_color=C_GREEN, landscape=True)
    MAX_C = 9

    draw_top_banner(
        ws,
        "🧮 喵学未来 · 支付通道费率、平台净毛利与 AI 边际成本表",
        "内部财务核算专页：清晰测算每单扣除「合伙人佣金 + 0.6% 支付通道费」后的平台真实净留存，以及 AI/语音各项调用单价",
        MAX_C,
    )

    r = 5
    draw_section_bar(ws, r, "一、各档订单扣除「合伙人分佣 + 0.6% 收单通道费」后的平台真实净收入", "收单通道费由平台承担，对合伙人坚持 0 手续费 0 服务费", MAX_C, C_ROYAL)

    r += 1
    ws.row_dimensions[r].height = 32
    h1 = [
        (2, 2, "商品档位与场景"),
        (3, 3, "实收金额"),
        (4, 4, "微信/支付宝收单费\n（约 0.6% 平台承担）"),
        (5, 5, "无推广自然单\n平台净收入"),
        (6, 6, "普通合伙人(60%)\n分佣后平台净留存"),
        (7, 7, "资深合伙人(70%)\n分佣后平台净留存"),
        (8, 8, "战略合伙人(80%)\n分佣后平台净留存"),
        (9, 9, "财务核算说明"),
    ]
    for c1, c2, lab in h1:
        put(ws, r, c1, lab, c2, font=fnt(9.5, True, C_NAVY), bg=fill(C_BLUE_SOFT), align=AL_C, border=B_HEAD)

    net_rows = [
        ("月度会员卡 · 首单", 29, 0.60, 0.60, 0.60, "首单全等级统一 60% 分佣"),
        ("月度会员卡 · 续签", 29, 0.50, 0.50, 0.50, "续签全等级统一 50% 分佣"),
        ("季度会员卡 · 首单", 79, 0.60, 0.60, 0.60, "首单全等级统一 60% 分佣"),
        ("季度会员卡 · 续签", 79, 0.50, 0.50, 0.50, "续签全等级统一 50% 分佣"),
        ("年度会员卡 · 首单", 199, 0.60, 0.60, 0.60, "年卡首单佣金 ¥119.40"),
        ("年度会员卡 · 续签", 199, 0.50, 0.50, 0.50, "年卡续签佣金 ¥99.50"),
        ("合伙人版（终身买断）", 699, 0.60, 0.70, 0.80, "战略档80%分走¥559.20，扣通道费后平台净留¥135.61"),
    ]
    for idx, (name, amt, rs, re_r, rst, memo) in enumerate(net_rows):
        r += 1
        is_p = idx == len(net_rows) - 1
        ws.row_dimensions[r].height = 28 if is_p else 24
        bg_row = fill(C_GOLD_SOFT if is_p else (C_ZEBRA if idx % 2 == 1 else C_WHITE))
        ch_fee = round(amt * 0.006, 2)
        put(ws, r, 2, name, font=fnt(10, is_p, C_INK), bg=bg_row, align=AL_L)
        put(ws, r, 3, amt, font=fnt(10.5, True, C_BLUE), bg=bg_row, num_fmt=FMT_YUAN)
        put(ws, r, 4, f"=ROUND(C{r}*0.006,2)", font=fnt(9.5, False, C_MUTED), bg=bg_row, num_fmt=FMT_YUAN2, cached=ch_fee, sheet_idx=S_IDX)
        put(ws, r, 5, f"=C{r}-D{r}", font=fnt(10, True, C_GREEN), bg=bg_row, num_fmt=FMT_YUAN2, cached=amt - ch_fee, sheet_idx=S_IDX)
        put(ws, r, 6, f"=C{r}-ROUND(C{r}*{rs},2)-D{r}", font=fnt(10, True, C_INK), bg=fill(C_GREEN_SOFT if is_p else C_WHITE), num_fmt=FMT_YUAN2, cached=amt - round(amt * rs, 2) - ch_fee, sheet_idx=S_IDX)
        put(ws, r, 7, f"=C{r}-ROUND(C{r}*{re_r},2)-D{r}", font=fnt(10, True, C_GOLD_DARK), bg=fill(C_GOLD_SOFT if is_p else C_WHITE), num_fmt=FMT_YUAN2, cached=amt - round(amt * re_r, 2) - ch_fee, sheet_idx=S_IDX)
        put(ws, r, 8, f"=C{r}-ROUND(C{r}*{rst},2)-D{r}", font=fnt(10.5, True, C_PURPLE), bg=fill(C_PURPLE_SOFT if is_p else C_WHITE), num_fmt=FMT_YUAN2, cached=amt - round(amt * rst, 2) - ch_fee, sheet_idx=S_IDX)
        put(ws, r, 9, memo, font=fnt(9, False, C_SUB), bg=bg_row, align=AL_L)

    r += 2
    ws.row_dimensions[r - 1].height = 12
    draw_section_bar(ws, r, "二、AI 模型、语音评测与云设施边际成本明细（源自代码与供应商实测单价）", "整体软件毛利率 > 90%，边际成本极低且设有每日防刷上限", MAX_C, C_GREEN)

    r += 1
    ws.row_dimensions[r].height = 28
    h2 = [
        (2, 2, "资源 / 费用项目"),
        (3, 4, "供应商与计费方式"),
        (5, 5, "单次调用成本"),
        (6, 6, "免费档日上限"),
        (7, 7, "会员/合伙人日上限"),
        (8, 9, "成本控制与兜底机制"),
    ]
    for c1, c2, lab in h2:
        put(ws, r, c1, lab, c2, font=fnt(9.5, True, C_GREEN), bg=fill(C_GREEN_SOFT), align=AL_C, border=B_HEAD)

    ai_costs = [
        ("跟读语音评测", "网易有道智云语音评测资源包", "≈ ¥0.0042 ~ ¥0.005 / 次", "10 次/天", "不限次数（IP级防刷闸）", "单节课跟读 30 次仅约 ¥0.13，正常人工学习极低"),
        ("AI 私教问答助手", "DeepSeek 对话大模型 API", "≈ ¥0.007 / 次", "3 次/天", "20 次/天（+钻石6次）", "会员打满全月约 ¥5.5/月，仅占 ¥29 月卡约 19%"),
        ("AI 场景口语对练", "LLM 对话 + 语音合成 TTS（5轮/局）", "≈ ¥0.075 / 局", "3 局/天", "会员30局 / 合伙人50局", "50 局相当于连续开口 2.5 小时，实际均值 < 2 局/天"),
        ("AI 句子语法精讲", "DeepSeek 结构拆解 + 全局缓存", "首次 ≈ ¥0.01 · 缓存 ¥0", "30 次/天", "200 次/天", "同一句子全网仅首次解析计费，后续全员命中缓存 ¥0"),
        ("3D 句图与词图 CDN", "阿里云 OSS + CDN（cdn.typenow.cn）", "静态缓存流量计费", "全站开放", "全站开放", "22,502 张句图 + 3,322 张词图已预生成静态缓存"),
        ("提现转账打款费用", "支付宝官方「商家转账」接口", "¥0 手续费（对合伙人）", "—", "满 ¥10 即时到账", "对合伙人 0 手续费、0 服务费，平台全额实算实发"),
    ]
    for idx, (item, vendor, unit_c, f_lim, p_lim, ctrl) in enumerate(ai_costs):
        r += 1
        ws.row_dimensions[r].height = 26
        bg_row = fill(C_ZEBRA if idx % 2 == 1 else C_WHITE)
        put(ws, r, 2, item, font=fnt(9.5, True, C_INK), bg=bg_row, align=AL_L)
        put(ws, r, 3, vendor, 4, font=fnt(9.5, False, C_SUB), bg=bg_row, align=AL_L)
        put(ws, r, 5, unit_c, font=fnt(9.5, True, C_BLUE), bg=bg_row)
        put(ws, r, 6, f_lim, font=fnt(9.5, False, C_MUTED), bg=bg_row)
        put(ws, r, 7, p_lim, font=fnt(9.5, True, C_GREEN), bg=bg_row)
        put(ws, r, 8, ctrl, 9, font=fnt(9, False, C_SUB), bg=bg_row, align=AL_L)


# ==============================================================================
# SHEET 4: 版本变更记录与内外宣传合规口径
# ==============================================================================
def build_sheet4_changelog(wb: Workbook):
    ws = wb.create_sheet(title="4.调价记录与宣传口径")
    widths = [2.2, 23, 25, 30, 44]
    setup_sheet(ws, widths, tab_color=C_GOLD, landscape=True)
    MAX_C = 5

    draw_top_banner(
        ws,
        "📋 2026-12 费用与分佣调整对比及内外宣传合规指南",
        "供团队内部、客服对账、后台审批与对外宣传物料核对使用",
        MAX_C,
    )

    r = 5
    draw_section_bar(ws, r, "一、本次核心调整前后对比（2026-11 旧版 vs 2026-12 新版）", "代码与生产数据库迁移已同步生效", MAX_C, C_GOLD)

    r += 1
    ws.row_dimensions[r].height = 28
    for c1, c2, lab in [
        (2, 2, "调整模块"),
        (3, 3, "2026-11 旧版口径"),
        (4, 4, "2026-12 最新口径（当前生效）"),
        (5, 5, "业务影响与执行细节"),
    ]:
        put(ws, r, c1, lab, c2, font=fnt(10, True, C_GOLD_DARK), bg=fill(C_GOLD_TINT), align=AL_C, border=B_HEAD)

    changes = [
        ("品牌对外名称", "码上英语 / 喵学社", "喵学未来 · TypeNow（typenow.cn）", "官网、海报、宣传片与客服知识库已统一升级为「喵学未来」"),
        ("普通合伙人分佣比例", "合伙人版 50%（¥349.50/单）", "合伙人版上调至 60%（¥419.40/单）", "新开通普通合伙人默认享受 60%；推 2 单合计 ¥838.80 即覆盖 ¥699 成本"),
        ("高级合伙人兼容档", "合伙人版 60%", "与普通合伙人对齐（同为 60%）", "保留数据库枚举兼容历史数据，后台展示标注与普通一致"),
        ("资深合伙人档位", "合伙人版 70%（¥489.30/单）", "保持 70%（¥489.30/单）", "仅在管理后台审批或手动调级时可见可用，前端不公开宣传"),
        ("战略合伙人档位（新增）", "未单列在总表中", "新增 80% 顶配档（¥559.20/单）", "2026-12-04 之前存量合伙人已一次性全量提级为战略合伙人（80%）"),
        ("会员卡首单与续签", "首单 60% / 续签 50%", "保持首单 60% / 续签 50% 不变", "所有合伙人等级在月/季/年会员卡上的分佣比例完全一致"),
    ]
    for idx, (mod, old_v, new_v, detail) in enumerate(changes):
        r += 1
        ws.row_dimensions[r].height = 28
        bg_row = fill(C_ZEBRA if idx % 2 == 1 else C_WHITE)
        put(ws, r, 2, mod, font=fnt(10, True, C_NAVY), bg=bg_row, align=AL_L)
        put(ws, r, 3, old_v, font=fnt(9.5, False, C_MUTED), bg=bg_row)
        put(ws, r, 4, new_v, font=fnt(10, True, C_ROYAL), bg=fill(C_BLUE_SOFT))
        put(ws, r, 5, detail, font=fnt(9.5, False, C_INK), bg=bg_row, align=AL_L)

    r += 2
    ws.row_dimensions[r - 1].height = 12
    draw_section_bar(ws, r, "二、对外宣传 vs 内部后台管理口径红线", "避免前后台口径混淆", MAX_C, C_NAVY)

    notes = [
        ("对外宣传口径（海报/视频/招募页）", "仅展示明面公开的「普通合伙人」固定比例：会员首单 60% · 会员续费 50% · 合伙人版 60%（每单 ¥419.40，2 单即回本）。严禁写“60%起”，不对外宣传资深(70%)/战略(80%)隐藏等级。"),
        ("内部洽谈与后台管理口径", "重点渠道、核心大 V 或战略合作方，由管理员在后台「合伙人审批/等级管理」中单独核定为资深合伙人（70%）或战略合伙人（80%）；调级仅对调级后的新成交订单生效，历史已入账佣金不重算。"),
        ("企业主体与合规资质公示", "运营主体：北京喵学科技有限公司 | 统一社会信用代码：91110114MAKRU1LX8N | 注册资本：100万元人民币 | ICP备案：京ICP备2026079515号 | 严格仅单级推广、0手续费0服务费、不承诺固定收益。"),
    ]
    for title, body in notes:
        r += 1
        ws.row_dimensions[r].height = 38
        put(ws, r, 2, title, font=fnt(10, True, C_ROYAL), bg=fill(C_BLUE_SOFT), align=AL_C)
        put(ws, r, 3, body, 5, font=fnt(9.5, False, C_INK), bg=fill(C_WHITE), align=AL_L)


def inject_formula_cached_values(xlsx_path: Path):
    """
    为 OOXML 中所有 <f>...</f> 公式节点注入预计算 <v>...</v> 缓存值，
    使 macOS QuickLook、微信/飞书预览无需启动重算引擎即可直接显示准确金额。
    """
    ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ET.register_namespace("", ns)
    tmp_path = xlsx_path.with_suffix(".tmp.xlsx")

    with zipfile.ZipFile(xlsx_path, "r") as zin, zipfile.ZipFile(tmp_path, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            m = re.match(r"^xl/worksheets/sheet(\d+)\.xml$", item.filename)
            if m:
                s_idx = int(m.group(1))
                root = ET.fromstring(data)
                for c_el in root.iter(f"{{{ns}}}c"):
                    ref = c_el.attrib.get("r", "")
                    f_el = c_el.find(f"{{{ns}}}f")
                    if f_el is not None and (s_idx, ref) in FORMULA_CACHE:
                        v_el = c_el.find(f"{{{ns}}}v")
                        if v_el is None:
                            v_el = ET.SubElement(c_el, f"{{{ns}}}v")
                        val = FORMULA_CACHE[(s_idx, ref)]
                        v_el.text = str(int(val)) if val == int(val) else f"{val:.4f}".rstrip("0").rstrip(".")
                data = ET.tostring(root, encoding="utf-8", xml_declaration=True)
            zout.writestr(item, data)

    tmp_path.replace(xlsx_path)


def main():
    wb = Workbook()
    build_sheet1_overview(wb)
    build_sheet2_partner_calc(wb)
    build_sheet3_platform_costs(wb)
    build_sheet4_changelog(wb)
    wb.save(OUT_FILE)
    inject_formula_cached_values(OUT_FILE)
    print(f"[XLSX OK] Saved with cached formula values -> {OUT_FILE} ({OUT_FILE.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
