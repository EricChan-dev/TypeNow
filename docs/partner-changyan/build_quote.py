# -*- coding: utf-8 -*-
"""生成「畅言之钥」合作报价单 xlsx。"""

import math
import unicodedata

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.properties import PageSetupProperties

# ── 品牌色（取自 src/app/globals.css: --primary / --accent / --foreground）──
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
INPUT_BG = "FFFBEB"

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
F_KPI = Font(name=FONT, size=18, bold=True, color=PRIMARY)
F_KPI2 = Font(name=FONT, size=14, bold=True, color=ACCENT)
F_KPI_S = Font(name=FONT, size=14, color=MUTED)

FILL_PRIMARY = PatternFill("solid", fgColor=PRIMARY)
FILL_ACCENT = PatternFill("solid", fgColor=ACCENT)
FILL_ALT = PatternFill("solid", fgColor=ROW_ALT)
FILL_BLUE = PatternFill("solid", fgColor=BLUE_BG)
FILL_HILITE = PatternFill("solid", fgColor=HIGHLIGHT)
FILL_GREEN = PatternFill("solid", fgColor=GREEN_BG)
FILL_INPUT = PatternFill("solid", fgColor=INPUT_BG)

_thin = Side(style="thin", color=BORDER)
_med = Side(style="medium", color=PRIMARY)
BOX = Border(left=_thin, right=_thin, top=_thin, bottom=_thin)
INP = Border(left=_med, right=_med, top=_med, bottom=_med)
NONE = Border()
LEFT = Alignment(horizontal="left", vertical="center", wrap_text=True)
CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)
RIGHT = Alignment(horizontal="right", vertical="center", wrap_text=True)

MONEY = '"¥"#,##0'
MONEY2 = '"¥"#,##0.00'
PCT1 = "0.0%"
PCT_S = "+0%;-0%;0%"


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
    """写入单元格，c2 给定时合并 c1..c2。"""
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


def thead(ws, row, specs, height=24):
    """specs = [(label, c1, c2), ...]"""
    for lab, c1, c2 in specs:
        put(ws, row, c1, lab, c2, font=F_HEAD, fill=FILL_ACCENT, align=CENTER)
    ws.row_dimensions[row].height = height
    return row + 1


def section(ws, row, text, last_col=7):
    put(ws, row, 1, text, last_col, font=F_SECTION, fill=FILL_PRIMARY,
        align=LEFT, border=NONE)
    ws.row_dimensions[row].height = 26
    return row + 1


def kv(ws, row, k, v, c1=2, kc2=None, vc2=7, h=22, kfill=FILL_ALT, vfont=F_BODY, valign=LEFT):
    kc2 = kc2 or c1
    put(ws, row, c1, k, kc2, font=F_BOLD, fill=kfill, align=LEFT)
    put(ws, row, kc2 + 1, v, vc2, font=vfont, align=valign)
    ws.row_dimensions[row].height = h
    return row + 1


def banner(ws, row, text, last_col=7, h=30):
    put(ws, row, 2, text, last_col, font=F_NOTE, fill=FILL_HILITE, align=LEFT, border=NONE)
    ws.row_dimensions[row].height = h
    return row + 1


def note(ws, row, text, last_col=7, h=24):
    put(ws, row, 2, text, last_col, font=F_SMALL, align=LEFT, border=NONE)
    ws.row_dimensions[row].height = h
    return row + 1


def _disp_len(s):
    """按「列宽单位」估算显示宽度：全角字符记 2，半角记 1。"""
    n = 0
    for ch in s:
        n += 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1
    return n


def autoheight(ws, line_h=15.0, pad=4.0, cap=140.0):
    """按换行后的实际行数抬高行高，只增不减，避免文字被裁。"""
    def colw(c):
        d = ws.column_dimensions.get(get_column_letter(c))
        return d.width if d and d.width else 8.43

    span = {(m.min_row, m.min_col): (m.min_col, m.max_col)
            for m in ws.merged_cells.ranges}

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


wb = Workbook()

# ══════════════════════════════════════════════════════════════════════════
# Sheet 1 — 报价单
# ══════════════════════════════════════════════════════════════════════════
ws = wb.active
ws.title = "报价单"
prep(ws, {"A": 2, "B": 19, "C": 17, "D": 15, "E": 15, "F": 15, "G": 15})

ws.row_dimensions[1].height = 8
put(ws, 1, 1, None, 7, fill=FILL_PRIMARY, border=NONE)

r = 3
put(ws, r, 2, "合作报价单", 7, font=F_TITLE, align=LEFT, border=NONE)
ws.row_dimensions[r].height = 34
r += 1
put(ws, r, 2, "喵学社 · AI 中译英打字练习平台（白标版）", 7, font=F_SUB, align=LEFT, border=NONE)
r += 1
put(ws, r, 2, "Confidential · 本报价仅供畅言之钥内部评估使用", 7, font=F_SMALL,
    align=LEFT, border=NONE)

# 抬头
r = 7
for l1, v1, l2, v2 in [
    ("报价方（乙方）", "【我方公司全称】", "客户方（甲方）", "【畅言之钥 运营主体全称】"),
    ("报价日期", "2026 年 11 月 ____ 日", "有效期", "自报价日起 30 天"),
    ("适用规模", "在读学员 200 人，按 200 席测算", "产品", "白标版（独立子域名 + 贵方品牌）"),
]:
    put(ws, r, 2, l1, font=F_BOLD, fill=FILL_ALT, align=LEFT)
    put(ws, r, 3, v1, 4, align=LEFT)
    put(ws, r, 5, l2, font=F_BOLD, fill=FILL_ALT, align=LEFT)
    put(ws, r, 6, v2, 7, align=LEFT)
    ws.row_dimensions[r].height = 22
    r += 1

# ── 一、方案总览 ──
r += 1
r = section(ws, r, "  一、方案总览")
r = thead(ws, r, [("项目", 2, 2), ("方案 A 白标席位", 3, 3),
                  ("方案 B 年度包干", 4, 4), ("方案 C 私有化部署", 5, 7)])
for i, (k, a, b, c) in enumerate([
    ("计费方式", "按席位 / 学年", "按机构 / 学年", "一次性 + 年运维"),
    ("推荐度", "★ 推荐首选", "400 席规模更省心", "不推荐（仅作锚价）"),
    ("200 人首年", 33600, 52800, "¥60,000 起"),
    ("学员感知", "独立子域名 + 贵方 Logo + 贵方品牌名", "同 左", "同左 + 独立服务器"),
    ("我方持续服务", "是（持续迭代，自动升级）", "是", "有限（季度版本包）"),
    ("合同期限", "1 学年起", "1 学年", "1 年 + 运维年费"),
]):
    fill = FILL_BLUE if i % 2 == 0 else None
    is_num = isinstance(a, int)
    put(ws, r, 2, k, font=F_BOLD, fill=FILL_ALT, align=LEFT)
    put(ws, r, 3, a, font=F_BOLD if is_num else F_BODY, fill=fill, align=CENTER,
        fmt=MONEY if is_num else None)
    put(ws, r, 4, b, font=F_BOLD if is_num else F_BODY, fill=fill, align=CENTER,
        fmt=MONEY if is_num else None)
    put(ws, r, 5, c, 7, align=CENTER, fill=fill,
        font=F_BOLD if c.startswith("¥") else F_BODY)
    ws.row_dimensions[r].height = 26
    r += 1

r += 1
put(ws, r, 2, "一句话建议：先按方案 A 签 1 学年。包干不是打折价，是在 400 席规模上多付 10% 买「免对账 + 扩容期权」，"
              "您现在 200 人，选 A 最划算。私有化的首年成本是按席位的 1.9–3 倍。", 7,
    font=F_HILITE, fill=FILL_BLUE, align=LEFT, border=NONE)
ws.row_dimensions[r].height = 24
r += 2

# ── 二、方案 A ──
r = section(ws, r, "  二、方案 A：白标席位年费（推荐）")
r = thead(ws, r, [("席位", 2, 2), ("单价（元 / 席 / 月）", 3, 3), ("年费", 4, 4),
                  ("每学员每年", 5, 5), ("相当于零售价", 6, 7)])
for seats, unit, year, per, disc, hot in [
    (100, 17.5, 21000, 210, "1.06 倍", False),
    (200, 14, 33600, 168, "8.4 折", True),
    (300, 12, 43200, 144, "7.2 折", False),
    (500, 10, 60000, 120, "6.0 折", False),
]:
    fill = FILL_HILITE if hot else None
    f = F_HILITE if hot else F_BODY
    put(ws, r, 2, seats, font=F_HILITE if hot else F_BOLD, fill=fill, align=CENTER)
    put(ws, r, 3, unit, font=f, fill=fill, align=CENTER, fmt=MONEY2)
    put(ws, r, 4, year, font=F_HILITE if hot else F_BOLD, fill=fill, align=RIGHT, fmt=MONEY)
    put(ws, r, 5, per, font=f, fill=fill, align=RIGHT, fmt=MONEY)
    put(ws, r, 6, disc, 7, font=F_GREEN if disc.endswith("折") else f,
        fill=fill, align=CENTER)
    ws.row_dimensions[r].height = 24
    r += 1

r += 1
put(ws, r, 2, "零售价口径：喵学社畅学版 ¥199 / 年 / 人（自助注册、我方品牌）。机构定制版含白标与"
              "教务后台，100 席以下不适用——那个规模直接买零售账号更划算，我方会主动建议贵方不要买定制版。", 7,
    font=F_NOTE, align=LEFT, border=NONE)
ws.row_dimensions[r].height = 28
r += 2

r = banner(ws, r, "为什么不是 ¥7 / 席 / 月：¥7 是贵方付给领智云的教务管理系统价格（排课、考勤、"
                  "收费、家校沟通，使用者是老师）。我们做的是学员每天打开的内容与练习系统，"
                  "两者不替代、会并行使用。200 席 ¥33,600 折到每学员 ¥168 / 年——若学费 ¥6,000，"
                  "相当于学费的 2.8%，或学员上 1.4 节课的钱。", h=54)
r += 1

# 2.1 包含
put(ws, r, 2, "2.1  方案 A 包含", 7, font=F_BOLD, align=LEFT, border=NONE)
r += 1
for i, txt in enumerate([
    "白标站点：独立子域名（xxx.typenow.cn）或贵方自有域名 CNAME 接入；Logo、品牌名、浏览器标题、登录页、页脚全部替换",
    "200 个学员席位，含全部课程内容（762 门已发布课程）与全部功能：AI 逐句解析、打字练习、智能复习、跟读评分、生词本、学习报告",
    "内容对接：把贵方教材单元映射到题库，指定哪些课对应哪个单元的哪个阶段",
    "作业布置：按班级布置指定内容 + 截止时间，实时看完成率与正确率",
    "批量开号：贵方提供学员名单（手机号 + 姓名 + 班级），我方 3 个工作日内完成导入",
    "教务后台：班级分组、学员激活情况、练习量与正确率、错句榜、进度落后名单、周报 / 结业报告导出",
    "2 次线上培训（各 60 分钟）：一次面向教师（怎么布置作业、怎么用数据），一次面向教务（怎么对账、怎么导报告）",
    "每周数据周报（试点期与首学期），直接发给贵方对接人",
    "学员端不出现我方品牌、不出现任何付费入口、不出现分销 / 合伙人入口",
], 1):
    put(ws, r, 2, i, font=F_BOLD, fill=FILL_BLUE, align=CENTER)
    put(ws, r, 3, txt, 7, align=LEFT)
    ws.row_dimensions[r].height = 30
    r += 1

r += 1
put(ws, r, 2, "2.2  席位规则", 7, font=F_BOLD, align=LEFT, border=NONE)
r += 1
for k, v in [
    ("席位定义", "席位 = 已开通账号数，不按登录人数、不按活跃人数计"),
    ("弹性额度", "白送 10%：200 席可开通至 220 个账号，不额外收费"),
    ("超出计费", "按 ¥168 / 席 / 年（即 ¥14 / 月）补差，可随时增补，不重签合同"),
    ("席位回收", "学期中退学的学员，席位可回收再分配给新生，同一年度内不额外收费"),
]:
    r = kv(ws, r, k, v)

r += 1
put(ws, r, 2, "2.3  预付长约（可选）", 7, font=F_BOLD, align=LEFT, border=NONE)
r += 1
r = thead(ws, r, [("期限", 2, 2), ("折扣", 3, 3), ("应付总额", 4, 4), ("折算", 5, 7)])
for i, (term, disc, total, conv) in enumerate([
    ("1 学年", "—", 33600, "¥14.00 / 席 / 月"),
    ("3 学年预付", "85 折", 85680, "¥11.90 / 席 / 月"),
    ("5 学年预付", "75 折", 126000, "¥10.50 / 席 / 月"),
]):
    fill = FILL_ALT if i else None
    put(ws, r, 2, term, font=F_BOLD, fill=fill, align=LEFT)
    put(ws, r, 3, disc, fill=fill, align=CENTER)
    put(ws, r, 4, total, font=F_BOLD, fill=fill, align=RIGHT, fmt=MONEY)
    put(ws, r, 5, conv, 7, fill=fill, align=CENTER)
    ws.row_dimensions[r].height = 22
    r += 1

r += 1
r = note(ws, r, "预付长约期间价格锁定，不受我方后续调价影响。这是「买断」心理的正确满足方式："
                "一次性签、多年不涨，但合同仍有期限，双方都保留退出通道。", h=26)
r += 1

# ── 三、方案 B ──
r = section(ws, r, "  三、方案 B：年度包干（封顶席位）")
r = kv(ws, r, "价格", "¥52,800 / 学年", vfont=F_BOLD)
r = kv(ws, r, "席位上限", "400 席")
r = kv(ws, r, "激活", "不限（400 席以内开满、开不满，价格不变）")
r = kv(ws, r, "包含内容", "同方案 A 全部内容")
r = kv(ws, r, "续费", "次年不高于 ¥52,800；若席位上限需上调，按新档位报价")

r += 1
r = note(ws, r, "它不是「打折的大客户价」，是「溢价买省心」：400 席时方案 A 是 ¥48,000，方案 B 是 ¥52,800，"
                "多付 ¥4,800（+10%），买① 一年内不用数人头、不用对账；② 扩容期权（开到 400 人不再谈价）。"
                "200 人时相当于 ¥22 / 席 / 月，明显比方案 A 的 ¥14 贵——所以您现在这个规模我们会主动建议选 A。", h=44)
r = banner(ws, r, "明确说明：这是有期限的年度授权，不是永久买断。我方不销售「一次付清、永久不限人数」的授权"
                  "——那对我方是未计提负债，对贵方也不是好事：一旦我方停止运营，永久授权就变成一张废纸。",
           h=32)
r += 1

# ── 四、方案 C ──
r = section(ws, r, "  四、方案 C：私有化部署")
r = thead(ws, r, [("项目", 2, 2), ("金额", 3, 4), ("说明", 5, 7)])
for i, (k, v, nt) in enumerate([
    ("一次性部署实施费", "¥50,000 – 80,000", "取决于是否需要定制（品牌深度定制、字段扩展、报表定制）"),
    ("年度运维与版本升级", "¥12,000 – 20,000 / 年", "含监控、故障响应、每季度一个版本包"),
    ("首年合计", "¥65,000 – 100,000", "折算 200 人 = ¥27 – 42 / 人 / 月"),
]):
    fill = FILL_HILITE if i == 2 else None
    put(ws, r, 2, k, font=F_BOLD, fill=fill, align=LEFT)
    put(ws, r, 3, v, 4, font=F_BOLD, fill=fill, align=CENTER)
    put(ws, r, 5, nt, 7, fill=fill, align=LEFT)
    ws.row_dimensions[r].height = 24
    r += 1

r += 1
put(ws, r, 2, "4.1  交付边界：甲方需自行提供并承担", 7, font=F_BOLD, align=LEFT, border=NONE)
r += 1
r = thead(ws, r, [("甲方需自备", 2, 2), ("说明", 3, 7)])
for i, (k, v) in enumerate([
    ("云服务器 + MySQL", "¥150 – 400 / 月，需 2C4G 起"),
    ("域名 + ICP 备案", "备案主体必须是甲方，7 – 20 个工作日"),
    ("微信支付商户号", "需甲方营业执照 + 已备案域名 + 支付授权目录配置"),
    ("阿里云短信签名 / 模板", "签名必须与备案主体一致，需重新申请与审核"),
    ("DeepSeek / 有道 TTS 账号", "谁的账号谁付账单；或由我方代充、按量结算"),
    ("一名能改代码的工程师", "否则每次升级都要找我方，按次计费"),
]):
    fill = FILL_ALT if i % 2 else None
    put(ws, r, 2, k, font=F_BOLD, fill=fill, align=LEFT)
    put(ws, r, 3, v, 7, fill=fill, align=LEFT)
    ws.row_dimensions[r].height = 22
    r += 1

r += 1
r = note(ws, r, "4.2  我们不推荐方案 C 的原因（如实告知）：① 成本是方案 A 的 1.9–3 倍，200 人机构摊不平；"
                "② 备案与商户号周期最快 3–4 周，赶不上开学；③ 版本分叉——私有化后贵方停在我方交付当天的版本上；"
                "④ 它不是「拥有资产」，真正的资产是课程内容与 AI 能力，那些仍在我方。"
                "如果贵方的真实诉求是「系统看起来像我们自己做的」——方案 A 已完全满足。私有化买到的不是品牌，是服务器。",
         h=56)
r += 1

# ── 五、试点 ──
r = section(ws, r, "  五、试点方案（建议从这里开始）")
r = kv(ws, r, "期限", "4 周")
r = kv(ws, r, "规模", "50 人（贵方自选一个班）")
r = kv(ws, r, "费用", "¥5,000，签约年费后全额抵扣", vfont=F_BOLD)
r = kv(ws, r, "交付", "白标子域名 + Logo 替换 + 50 个账号 + 1 次教师培训 + 4 份周报 + 结业数据报告", h=30)
r = kv(ws, r, "我方承诺", "4 周内交付可用站点；每周提供数据周报")
r = kv(ws, r, "双方均可退出", "若 4 周结束时激活率低于 40%（在贵方按约定完成开班通知与班主任推动的前提下），"
                              "双方可无责终止，¥5,000 不退但也不再收费", h=34)

r += 1
r = note(ws, r, "为什么建议先试点：这样贵方在没有任何长期承诺的情况下，先用真实数据回答"
                "「学员到底会不会用」这个问题。这也是我方唯一无法替贵方回答的问题。", h=26)
r += 1

# ── 报价主体结束，切到「条款与配合」页 ──
ws.print_area = f"A1:G{r}"

ws = wb.create_sheet("条款与配合", 1)
prep(ws, {"A": 2, "B": 19, "C": 17, "D": 15, "E": 15, "F": 15, "G": 15}, tab=ACCENT)
ws.row_dimensions[1].height = 8
put(ws, 1, 1, None, 7, fill=FILL_PRIMARY, border=NONE)
put(ws, 3, 2, "条款与配合事项", 7, font=F_TITLE, align=LEFT, border=NONE)
ws.row_dimensions[3].height = 34
put(ws, 4, 2, "畅言之钥 · 喵学社白标版 —— 报价单（第二部分）", 7, font=F_SUB,
    align=LEFT, border=NONE)
r = 6

# ── 六、不含项 ──
r = section(ws, r, "  六、不包含项（请务必确认）")
r = thead(ws, r, [("不含项", 2, 2), ("说明", 3, 7)])
for i, (k, v) in enumerate([
    ("学员端在线支付", "白标版关闭所有付费入口。学费由贵方向学员收取，我方只向贵方开票"),
    ("微信支付 / 分账", "不做资金归集、不做分账。避免贵方学费经我方账户的合规风险"),
    ("课程内容定制", "标准课程库已含 762 门课；如需按贵方教材定制，另行报价"),
    ("历史数据迁移", "从领智云或其他系统导出学员练习记录，另行报价（¥3,000 起）"),
    ("短信费用", "每月 200 条以内我方承担；超出按 ¥0.05 / 条"),
    ("域名与备案", "若用贵方自有域名，域名与备案由贵方负责"),
    ("二次开发", "排课、CRM、财务对账等，另行报价"),
]):
    fill = FILL_ALT if i % 2 else None
    put(ws, r, 2, k, font=F_BOLD, fill=fill, align=LEFT)
    put(ws, r, 3, v, 7, fill=fill, align=LEFT)
    ws.row_dimensions[r].height = 22
    r += 1

r += 2

# ── 七、付款 ──
r = section(ws, r, "  七、付款与发票")
r = thead(ws, r, [("项目", 2, 2), ("条款", 3, 7)])
for i, (k, v) in enumerate([
    ("试点", "签约时一次性付清 ¥5,000"),
    ("年费（方案 A / B）", "签约付 70%，站点上线验收后 15 日内付 30%"),
    ("私有化（方案 C）", "签约 50%、部署完成 40%、验收后 10%"),
    ("账期", "不接受「先使用后结算」；可接受一次性年付或按学期两次付"),
    ("逾期", "逾期 15 日，我方有权暂停服务；逾期 30 日，我方有权解除合同且不退还已付款项"),
    ("发票", "技术服务费，税率 6%，增值税专用发票 / 普通发票（请提前告知所需类型）"),
    ("退款", "年费一经开通不退；因我方原因连续 30 天无法提供服务的，按日顺延服务期"),
]):
    fill = FILL_ALT if i % 2 else None
    put(ws, r, 2, k, font=F_BOLD, fill=fill, align=LEFT)
    put(ws, r, 3, v, 7, fill=fill, align=LEFT)
    ws.row_dimensions[r].height = 22
    r += 1

r += 2

# ── 八、配合 ──
r = section(ws, r, "  八、双方配合事项（排期前提）")
r = thead(ws, r, [("甲方需提供", 2, 4), ("时限", 5, 7)])
for i, (k, v) in enumerate([
    ("高清 Logo（SVG 或 ≥1000px PNG）、品牌主色", "签约后 2 个工作日内"),
    ("学员名单（姓名 + 手机号 + 班级）", "试点期 50 条，正式期 200 条"),
    ("1 名对接人（教务负责人）+ 1 名班主任", "签约后 3 个工作日内"),
    ("开班通知与推动（微信群公告、班会 5 分钟说明）", "上线首周内完成"),
    ("发票信息与开票主体", "首次付款前"),
]):
    fill = FILL_ALT if i % 2 else None
    put(ws, r, 2, k, 4, fill=fill, align=LEFT)
    put(ws, r, 5, v, 7, fill=fill, align=CENTER)
    ws.row_dimensions[r].height = 22
    r += 1

r += 1
r = banner(ws, r, "一条必须说清的实话：这套系统能不能产生效果，70% 取决于贵方推不推。"
                  "我方交付的是工具和每周数据，推送动作只能由贵方完成。试点条款里那个 40% 激活率的下限，"
                  "就是双方对这件事的共同约定。", h=40)
r += 1

# ── 九、有效期 ──
r = section(ws, r, "  九、报价有效期与联系方式")
for txt in [
    "本报价有效期 30 天，逾期价格与排期需重新确认",
    "方案 A 的 200 席档位（¥7 / 席 / 月）仅对首个合作机构开放，用于建立案例",
    "联系人：【姓名】 / 【电话】 / 【微信】",
]:
    put(ws, r, 2, "·", font=F_BODY, align=CENTER)
    put(ws, r, 3, txt, 7, align=LEFT)
    ws.row_dimensions[r].height = 20
    r += 1

r += 2

# ── 签署栏 ──
r = thead(ws, r, [("甲方（畅言之钥）", 2, 4), ("乙方（服务提供方）", 5, 7)])
for _ in range(3):
    put(ws, r, 2, None, 4)
    put(ws, r, 5, None, 7)
    ws.row_dimensions[r].height = 28
    r += 1
ws.print_area = f"A1:G{r}"

# ══════════════════════════════════════════════════════════════════════════
# Sheet 2 — 档位测算
# ══════════════════════════════════════════════════════════════════════════
ws2 = wb.create_sheet("档位测算")
prep(ws2, {"A": 2, "B": 24, "C": 20, "D": 20, "E": 20, "F": 18}, tab=GREEN)

ws2.row_dimensions[1].height = 8
put(ws2, 1, 1, None, 6, fill=FILL_PRIMARY, border=NONE)

r = 3
put(ws2, r, 2, "档位测算器", 6, font=F_TITLE, align=LEFT, border=NONE)
ws2.row_dimensions[r].height = 32
r += 1
put(ws2, r, 2, "改黄色格子里的学员人数，下面全部自动计算", 6, font=F_SUB, align=LEFT, border=NONE)

ROW_IN = 6
r = ROW_IN
put(ws2, r, 2, "在读学员人数", 2, font=F_BOLD, fill=FILL_BLUE, align=LEFT)
c = ws2.cell(row=r, column=3, value=200)
c.font = F_KPI2
c.alignment = CENTER
c.fill = FILL_INPUT
c.border = INP
ws2.row_dimensions[r].height = 32
r += 1
put(ws2, r, 2, "（只改这一格）", 6, font=F_SMALL, align=LEFT, border=NONE)

r += 2
put(ws2, r, 2, "测算结果", 6, font=F_BOLD, align=LEFT, border=NONE)
r += 1

I = f"$C${ROW_IN}"
ROW_TIER = r
ROW_UNIT = r + 1
ROW_YEAR = r + 2
ROW_LING = r + 3
ROW_DIFF = r + 4
ROW_DISC = r + 5

put(ws2, ROW_TIER, 2, "对应档位", font=F_BOLD, fill=FILL_ALT, align=LEFT)
put(ws2, ROW_TIER, 3, f'=IF({I}<100,"100 席起（定制版不适用）",IF({I}<=100,"100 席",'
                      f'IF({I}<=200,"200 席",IF({I}<=300,"300 席","500 席"))))',
    font=F_KPI, align=CENTER, fill=FILL_ALT)

put(ws2, ROW_UNIT, 2, "适用单价（元 / 席 / 月）", font=F_BOLD, align=LEFT)
put(ws2, ROW_UNIT, 3, f'=IF({I}<=100,17.5,IF({I}<=200,14,IF({I}<=300,12,10)))',
    font=F_KPI, align=CENTER, fmt=MONEY2)

put(ws2, ROW_YEAR, 2, "年费（方案 A）", font=F_BOLD, fill=FILL_ALT, align=LEFT)
put(ws2, ROW_YEAR, 3, f'={I}*$C${ROW_UNIT}*12', font=F_KPI, align=CENTER,
    fmt=MONEY, fill=FILL_ALT)

put(ws2, ROW_LING, 2, "每学员每年", font=F_BOLD, align=LEFT)
put(ws2, ROW_LING, 3, f'=$C${ROW_YEAR}/{I}', font=F_KPI_S, align=CENTER, fmt=MONEY)

put(ws2, ROW_DIFF, 2, "占学费比（按 ¥6,000 / 年）", font=F_BOLD, fill=FILL_GREEN, align=LEFT)
put(ws2, ROW_DIFF, 3, f'=$C${ROW_LING}/6000', font=F_KPI, align=CENTER,
    fmt=PCT1, fill=FILL_GREEN)

put(ws2, ROW_DISC, 2, "相当于零售价（¥199 / 年）", font=F_BOLD, fill=FILL_ALT, align=LEFT)
put(ws2, ROW_DISC, 3, f'=$C${ROW_YEAR}/({I}*199)', font=F_KPI_S, align=CENTER,
    fmt=PCT1, fill=FILL_ALT)

for rr in range(ROW_TIER, ROW_DISC + 1):
    ws2.row_dimensions[rr].height = 30

r = ROW_DISC + 1
put(ws2, r, 2, "结论", font=F_BOLD, fill=FILL_BLUE, align=LEFT)
put(ws2, r, 3, f'="每学员 "&TEXT($C${ROW_LING},"¥#,##0")&" / 年，相当于学费的 "'
               f'&TEXT($C${ROW_DIFF},"0.0%")&"（约 "&TEXT($C${ROW_LING}/125,"0.0")&" 节课）"',
    font=F_HILITE, fill=FILL_HILITE, align=CENTER, border=BOX)
ws2.merge_cells(start_row=r, start_column=3, end_row=r, end_column=6)
for cc in range(3, 7):
    x = ws2.cell(row=r, column=cc)
    x.fill = FILL_HILITE
    x.border = BOX
ws2.row_dimensions[r].height = 30

# 分档明细
r += 2
put(ws2, r, 2, "分档对照", 6, font=F_BOLD, align=LEFT, border=NONE)
r += 1
r = thead(ws2, r, [("席位", 2, 2), ("单价 / 席 / 月", 3, 3), ("年费", 4, 4),
                   ("每学员每年", 5, 5), ("相当于零售", 6, 6)])

first = r
for i, (seats, unit) in enumerate([(100, 17.5), (200, 14), (300, 12), (500, 10)]):
    hot = seats == 200
    fill = FILL_HILITE if hot else (FILL_ALT if i % 2 else None)
    put(ws2, r, 2, seats, font=F_HILITE if hot else F_BOLD, fill=fill, align=CENTER)
    put(ws2, r, 3, unit, fill=fill, align=CENTER, fmt=MONEY2)
    put(ws2, r, 4, f"=$B{r}*$C{r}*12", font=F_BOLD, fill=fill, align=RIGHT, fmt=MONEY)
    put(ws2, r, 5, f"=$D{r}/$B{r}", fill=fill, align=RIGHT, fmt=MONEY)
    put(ws2, r, 6, f"=$D{r}/($B{r}*199)", fill=fill, align=CENTER, fmt=PCT1)
    ws2.row_dimensions[r].height = 24
    r += 1

r = note(ws2, r, "「每学员每年」是客户感知单价；「相当于零售」= 年费 ÷（席位 × ¥199）。",
         last_col=6, h=20)
r += 1

# 方案 B 对比
r += 1
put(ws2, r, 2, "方案 B 年度包干对比（¥52,800 / 学年，封顶 400 席）", 6, font=F_BOLD,
    align=LEFT, border=NONE)
r += 1
r = thead(ws2, r, [("口径", 2, 2), ("方案 A 按席位", 3, 3), ("方案 B 包干", 4, 4),
                   ("结论 / 说明", 5, 6)])
put(ws2, r, 2, "首年总价", font=F_BOLD, fill=FILL_ALT, align=LEFT)
put(ws2, r, 3, f"=$C${ROW_YEAR}", fill=FILL_ALT, align=RIGHT, fmt=MONEY)
put(ws2, r, 4, 52800, fill=FILL_ALT, align=RIGHT, fmt=MONEY)
put(ws2, r, 5, f'=IF($C{r}<=$D{r},"方案 A","方案 B")', 6, font=F_BOLD, fill=FILL_ALT, align=CENTER)
ws2.row_dimensions[r].height = 24
r += 1
put(ws2, r, 2, "折合每席 / 月", font=F_BOLD, align=LEFT)
put(ws2, r, 3, f"=$C${ROW_YEAR}/({I}*12)", align=RIGHT, fmt=MONEY2)
put(ws2, r, 4, f"=52800/({I}*12)", align=RIGHT, fmt=MONEY2)
put(ws2, r, 5, f'=IF($C{r}<=$D{r},"方案 A","方案 B")', 6, font=F_BOLD, align=CENTER)
ws2.row_dimensions[r].height = 24
r += 1
put(ws2, r, 2, "400 席时的差价", font=F_BOLD, fill=FILL_ALT, align=LEFT)
put(ws2, r, 3, "=400*10*12", fill=FILL_ALT, align=RIGHT, fmt=MONEY)
put(ws2, r, 4, "52800", fill=FILL_ALT, align=RIGHT, fmt=MONEY)
put(ws2, r, 5, "方案 B 多付 ¥4,800（+10%），买免对账与扩容期权", 6, align=CENTER)
ws2.row_dimensions[r].height = 24

ws2.print_area = f"A1:F{r}"

# ══════════════════════════════════════════════════════════════════════════
# Sheet 3 — 三方案对比
# ══════════════════════════════════════════════════════════════════════════
ws3 = wb.create_sheet("三方案对比")
prep(ws3, {"A": 2, "B": 16, "C": 25, "D": 25, "E": 25}, tab=ACCENT)

ws3.row_dimensions[1].height = 8
put(ws3, 1, 1, None, 5, fill=FILL_PRIMARY, border=NONE)

r = 3
put(ws3, r, 2, "三个方案怎么选", 5, font=F_TITLE, align=LEFT, border=NONE)
ws3.row_dimensions[r].height = 32
r += 1
put(ws3, r, 2, "同一件事的三种买法：买使用权、买容量、买服务器", 5, font=F_SUB,
    align=LEFT, border=NONE)
r += 2

r = thead(ws3, r, [("维度", 2, 2), ("方案 A 白标席位", 3, 3),
                   ("方案 B 年度包干", 4, 4), ("方案 C 私有化", 5, 5)])

for i, (k, a, b, c) in enumerate([
    ("适合谁", "在读 200 人左右、暂不打算大幅扩张的机构", "计划 12 个月内做到 400 人、不想每月对账",
     "有转售计划，或坚持「系统必须在自己服务器上」"),
    ("200 人首年", "¥33,600", "¥52,800", "¥60,000 起"),
    ("折合每人每月", "¥14", "¥22", "¥25 – 35（另需自付服务器与运维人力）"),
    ("学员看到什么", "贵方域名 + 贵方 Logo + 贵方品牌名", "同左", "同左"),
    ("要不要管服务器", "不用", "不用", "要（MySQL、备份、证书、监控）"),
    ("内容更新谁做", "我方，自动生效", "我方，自动生效", "我方发版本包，贵方自行部署"),
    ("备案 / 商户号 / 短信", "我方主体，贵方不用管", "同左", "全部贵方自备，需 3 – 4 周"),
    ("上线时间", "签约后 1 – 2 周", "签约后 1 – 2 周", "1 – 3 个月（卡在备案与商户号）"),
    ("价格风险", "续费涨幅上限 10%（可谈 5%）", "同左", "年运维费可能上调"),
    ("最大风险", "我方停止运营（数据可导出）", "同左", "版本停在交付当天，无法跟随迭代"),
    ("推荐度", "★ 推荐", "开满 400 席才划算", "不推荐"),
]):
    fill = FILL_ALT if i % 2 == 0 else None
    hot = k == "推荐度"
    put(ws3, r, 2, k, font=F_BOLD, fill=FILL_BLUE, align=LEFT)
    put(ws3, r, 3, a, font=F_HILITE if hot else F_BODY,
        fill=FILL_HILITE if hot else fill, align=CENTER)
    put(ws3, r, 4, b, fill=fill, align=CENTER)
    put(ws3, r, 5, c, fill=fill, align=CENTER)
    ws3.row_dimensions[r].height = 42
    r += 1

r += 1
put(ws3, r, 2, "决策建议", 5, font=F_BOLD, align=LEFT, border=NONE)
r += 1
for txt in [
    "问题是「怎么让 200 个学员用起来」——选 A。",
    "问题是「怎么让这套系统看起来是我们做的」——也选 A。白标已做到学员全程看不到我方品牌。",
    "问题是「怎么把系统卖给别人」——那才需要 C，但那是另一门生意，不是这项合作。",
    "12 个月内会扩到 400 人以上——选 B，省下的对账精力比差价更值钱。",
]:
    put(ws3, r, 2, "·", font=F_BODY, align=CENTER)
    put(ws3, r, 3, txt, 5, align=LEFT)
    ws3.row_dimensions[r].height = 24
    r += 1

r += 1
put(ws3, r, 2, "一句话：三个方案的区别不在功能，在「谁承担运营责任」。A 和 B 由我方承担；"
               "C 把责任转给贵方，所以贵方要付服务器、付备案时间、付一个工程师。"
               "在 200 人的规模上，把责任买回去是不划算的。", 5,
    font=F_NOTE, fill=FILL_HILITE, align=LEFT, border=NONE)
ws3.row_dimensions[r].height = 54

ws3.print_area = f"A1:E{r}"

OUT = "/Users/opay-20260168/Documents/trae_projects/TypeNow/docs/partner-changyan/畅言之钥-合作报价单.xlsx"

for _ws in wb.worksheets:
    autoheight(_ws)

wb.save(OUT)
print("saved:", OUT)
