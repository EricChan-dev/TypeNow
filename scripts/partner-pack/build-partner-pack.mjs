import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "../..")
const requirePw = createRequire(
  path.join(ROOT, ".lab/OpenMAIC/node_modules/.pnpm/playwright@1.61.0/node_modules/playwright/index.js"),
)
const { chromium } = requirePw("playwright")
const CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

const PACK_ROOT = path.join(ROOT, "partner-pack-2026-12")
const BUNDLE_NAME = "喵学未来-合伙人宣传素材包-2026-12"
const BUNDLE_DIR = path.join(PACK_ROOT, BUNDLE_NAME)
const TMP_DIR = path.join(ROOT, ".acme-tmp/partner-pack-build")

// 清理重建，保证每次构建产物干净无残留
fs.rmSync(BUNDLE_DIR, { recursive: true, force: true })
fs.mkdirSync(BUNDLE_DIR, { recursive: true })
fs.mkdirSync(TMP_DIR, { recursive: true })

const DIRS = {
  d00: path.join(BUNDLE_DIR, "00-新手必读-7天启动与防封号SOP"),
  d01: path.join(BUNDLE_DIR, "01-微信私域配图-实机实拍（配个人链接发圈发群）"),
  d02: path.join(BUNDLE_DIR, "02-小红书种草套图-3比4无码无水印"),
  d03: path.join(BUNDLE_DIR, "03-短视频竖屏无码切片-9比16抖音视频号"),
  d04: path.join(BUNDLE_DIR, "04-私聊追单与合规背书图（60%最新口径）"),
}
for (const d of Object.values(DIRS)) fs.mkdirSync(d, { recursive: true })

const fileUrl = (rel) => pathToFileURL(path.join(ROOT, rel)).href
const FONT_HEAVY = fileUrl("promo-remotion/public/fonts/MiSans-Heavy.otf")
const FONT_MEDIUM = fileUrl("promo-remotion/public/fonts/MiSans-Medium.otf")
const FONT_SMILEY = fileUrl("promo-remotion/public/fonts/SmileySans-Oblique.ttf")
const ICON_URL = fileUrl("public/brand/icon.png")

const SHOT = {
  hero: fileUrl("promo-pack-2026-12/assets/screenshots/01-landing-hero.png"),
  modes: fileUrl("promo-pack-2026-12/assets/screenshots/02-landing-modes.png"),
  store: fileUrl("promo-pack-2026-12/assets/screenshots/05-course-store.png"),
  textbook: fileUrl("promo-pack-2026-12/assets/screenshots/06-textbook-2026.png"),
  phonetics: fileUrl("promo-pack-2026-12/assets/screenshots/07-phonetics-48.png"),
  membership: fileUrl("promo-pack-2026-12/assets/screenshots/08-membership-plans.png"),
  companyCard: fileUrl("promo-pack-2026-12/assets/screenshots/11-company-qual-card.png"),
  dictation3d: fileUrl("promo-pack-2026-12/assets/screenshots/14-practice-dictation-3d.png"),
  candyKb: fileUrl("promo-pack-2026-12/assets/screenshots/14-pretty-kb-candy-ribbon.png"),
  cuteCatKb: fileUrl("promo-pack-2026-12/assets/screenshots/14-pretty-kb-cute-cat.png"),
  puzzle3d: fileUrl("promo-pack-2026-12/assets/screenshots/15-practice-puzzle-3d.png"),
  learning3d: fileUrl("promo-pack-2026-12/assets/screenshots/16-practice-learning-3d.png"),
  speaking3d: fileUrl("promo-pack-2026-12/assets/screenshots/17-practice-speaking-3d.png"),
}

const ART = {
  swiss: fileUrl("promo-pack-2026-12/assets/ai-art/art-p01-swiss-keycaps.png"),
  cyber: fileUrl("promo-pack-2026-12/assets/ai-art/art-p02-cyber-cat-gamer.png"),
  pixar: fileUrl("promo-pack-2026-12/assets/ai-art/art-p03-pixar-sunny-study.png"),
  glass: fileUrl("promo-pack-2026-12/assets/ai-art/art-p04-glass-4modes.png"),
  books: fileUrl("promo-pack-2026-12/assets/ai-art/art-p05-pop-brutalist-books.png"),
  gold: fileUrl("promo-pack-2026-12/assets/ai-art/art-p07-fintech-gold-partner.png"),
  trust: fileUrl("promo-pack-2026-12/assets/ai-art/art-p08-trust-shield-building.png"),
  mint: fileUrl("promo-pack-2026-12/assets/ai-art/art-p09-mint-learning-island.png"),
}

const COMMON_FONTS_CSS = `
  @font-face { font-family: 'MiSansHeavy'; src: url('${FONT_HEAVY}') format('opentype'); }
  @font-face { font-family: 'MiSansMed'; src: url('${FONT_MEDIUM}') format('opentype'); }
  @font-face { font-family: 'SmileySans'; src: url('${FONT_SMILEY}') format('truetype'); }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'MiSansMed', -apple-system, 'PingFang SC', sans-serif; -webkit-font-smoothing: antialiased; }
  .heavy { font-family: 'MiSansHeavy', sans-serif; font-weight: 900; }
  .smiley { font-family: 'SmileySans', 'MiSansHeavy', sans-serif; }
`

async function renderHtmlToImage(browser, { html, width, height, autoHeight = false, outPath, scale = 1, quality = 88 }) {
  const context = await browser.newContext({
    viewport: { width, height: autoHeight ? 3200 : (height || 1000) },
    deviceScaleFactor: scale,
  })
  const page = await context.newPage()
  const tmpHtml = path.join(TMP_DIR, `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`)
  fs.writeFileSync(tmpHtml, html, "utf8")
  await page.goto(pathToFileURL(tmpHtml).href, { waitUntil: "load" })
  await page.evaluate(() => document.fonts.ready)
  const broken = await page.evaluate(() =>
    Array.from(document.images)
      .filter((img) => !img.complete || img.naturalWidth === 0)
      .map((img) => img.src),
  )
  if (broken.length > 0) {
    await context.close()
    throw new Error(`Broken images while rendering ${path.basename(outPath)}: ${broken.join(", ")}`)
  }
  const isPng = outPath.endsWith(".png")
  const shotOpts = {
    path: outPath,
    type: isPng ? "png" : "jpeg",
    ...(isPng ? {} : { quality }),
  }
  if (autoHeight) {
    const rootEl = page.locator("body > div").first()
    await rootEl.screenshot(shotOpts)
  } else {
    await page.screenshot(shotOpts)
  }
  await context.close()
  const kb = (fs.statSync(outPath).size / 1024).toFixed(1)
  console.log(`  [IMG] ${path.relative(BUNDLE_DIR, outPath)} (${kb} KB)`)
}

// ============================================================================
// 1. 渲染 3 份可复制文字的高清排版 PDF 文档（替代普通用户打不开的 .md 文件）
// ============================================================================
async function renderHtmlToPdf(browser, { badge, title, subtitle, bodyHtml, outPath }) {
  const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: A4; margin: 13mm 13mm 15mm 13mm; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
      color: #0F172A; font-size: 13.5px; line-height: 1.68;
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .doc-hero {
      background: linear-gradient(135deg, #0F172A 0%, #1E3A8A 100%);
      color: #FFFFFF; border-radius: 16px; padding: 24px 28px; margin-bottom: 18px;
    }
    .doc-brand { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
    .doc-brand-left { display: flex; align-items: center; gap: 10px; font-weight: 800; font-size: 15px; color: #93C5FD; }
    .doc-brand-left img { width: 28px; height: 28px; border-radius: 7px; background: #fff; }
    .doc-badge {
      background: rgba(56,189,248,0.2); border: 1px solid rgba(125,211,252,0.45);
      color: #BAE6FD; padding: 3px 11px; border-radius: 999px; font-size: 11.5px; font-weight: 700;
    }
    .doc-hero h1 { font-size: 23px; font-weight: 800; line-height: 1.28; color: #FFFFFF; }
    .doc-hero p { font-size: 13px; color: #CBD5E1; margin-top: 6px; line-height: 1.55; }
    .tip-box {
      background: #EFF6FF; border-left: 4px solid #2563EB; border-radius: 10px;
      padding: 12px 16px; margin-bottom: 16px; font-size: 13px; color: #1E3A8A;
      break-inside: avoid; page-break-inside: avoid;
    }
    .warn-box {
      background: #FFFBEB; border-left: 4px solid #D97706; border-radius: 10px;
      padding: 12px 16px; margin-bottom: 16px; font-size: 13px; color: #92400E;
      break-inside: avoid; page-break-inside: avoid;
    }
    h2 {
      font-size: 17px; font-weight: 800; color: #0F172A;
      margin: 20px 0 10px; padding-bottom: 6px; border-bottom: 2px solid #E2E8F0;
      break-after: avoid; page-break-after: avoid;
    }
    .card {
      background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 12px;
      padding: 14px 18px; margin-bottom: 12px;
      break-inside: avoid; page-break-inside: avoid;
    }
    .card-head {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px;
    }
    .card-title { font-size: 15px; font-weight: 800; color: #0F172A; }
    .pill {
      display: inline-block; background: #DBEAFE; color: #1D4ED8;
      padding: 2px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 700;
    }
    .copy-block {
      background: #FFFFFF; border: 1px dashed #94A3B8; border-radius: 10px;
      padding: 12px 14px; margin-top: 8px; font-size: 13.5px; color: #1E293B; line-height: 1.72;
    }
    .copy-label { font-size: 11.5px; font-weight: 700; color: #2563EB; margin-bottom: 4px; display: block; }
    ul, ol { padding-left: 20px; margin-top: 6px; }
    li { margin-bottom: 4px; }
    table {
      width: 100%; border-collapse: collapse; margin: 10px 0 14px; font-size: 12.5px;
      break-inside: avoid; page-break-inside: avoid;
    }
    th { background: #0F172A; color: #FFFFFF; padding: 9px 12px; text-align: left; font-weight: 700; }
    td { padding: 9px 12px; border: 1px solid #CBD5E1; vertical-align: top; line-height: 1.55; }
    .ok { color: #059669; font-weight: 800; }
    .no { color: #DC2626; font-weight: 800; }
    .foot {
      margin-top: 18px; padding-top: 10px; border-top: 1px solid #E2E8F0;
      font-size: 11.5px; color: #64748B; text-align: center;
    }
  </style></head><body>
    <div class="doc-hero">
      <div class="doc-brand">
        <div class="doc-brand-left">
          <img src="${ICON_URL}" alt="" />
          <span>喵学未来 · 合伙人官方推广手册</span>
        </div>
        <span class="doc-badge">${badge}</span>
      </div>
      <h1>${title}</h1>
      <p>${subtitle}</p>
    </div>
    ${bodyHtml}
    <div class="foot">喵学未来 · 北京喵学科技有限公司（统一社会信用代码 91110114MAKRU1LX8N · 京ICP备2026079515号）· 本文档支持手机/电脑直接选中复制文字</div>
  </body></html>`

  const context = await browser.newContext()
  const page = await context.newPage()
  const tmpHtml = path.join(TMP_DIR, `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.html`)
  fs.writeFileSync(tmpHtml, html, "utf8")
  await page.goto(pathToFileURL(tmpHtml).href, { waitUntil: "load" })
  await page.pdf({
    path: outPath,
    format: "A4",
    printBackground: true,
  })
  await context.close()
  const kb = (fs.statSync(outPath).size / 1024).toFixed(1)
  console.log(`  [PDF] ${path.relative(BUNDLE_DIR, outPath)} (${kb} KB)`)
}

async function buildPdfDocs(browser) {
  // PDF 1: 00-SOP 与客户答疑手册
  await renderHtmlToPdf(browser, {
    badge: "00 新手必读 · 手机电脑直开",
    title: "合伙人 7 天快速启动 SOP 与客户常见答疑手册",
    subtitle: "先用「每天免费 30 分钟」低阻力锁客 · 好友注册即长期绑定 · 会员首单 60% / 续费 50% / 合伙人版 60%",
    outPath: path.join(DIRS.d00, "合伙人实操SOP与常见客户答疑QA.pdf"),
    bodyHtml: `
      <div class="tip-box">
        <strong>核心转化逻辑：</strong>好友通过你的<strong>专属邀请链接</strong>或<strong>专属二维码海报</strong>注册即长期绑定关系，后续无论何时首购或续费，佣金都自动归属你名下。先邀请对方免费体验 30 分钟，成交阻力最小！
      </div>

      <h2>一、7 天快速启动清单（新手照做即可）</h2>
      <div class="card">
        <div class="card-head"><span class="card-title">第 1 天：备好自己的专属归因入口 + 亲身体验 10 分钟</span><span class="pill">准备动作</span></div>
        <ol>
          <li>登录网站进入<strong>「推广中心 → 分享工具」</strong>：复制保存你的专属邀请链接，并在「分享海报」子栏把 <strong>4 款人群主题海报</strong>（通用闯关 / K12 课本同步 / 考级考研 / 成人口语）各存一张到手机相册（已自动嵌入你的专属二维码）。</li>
          <li>亲自选一门课练 5~10 句，顺手截 1~2 张你自己的真实闯关连击或语法拆解图——<strong>熟人最信你亲自在用的真实截图</strong>。</li>
        </ol>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">第 2~3 天：微信私域破冰（唯一可自由放链接与二维码的高转化阵地）</span><span class="pill">优先出单</span></div>
        <ol>
          <li><strong>朋友圈防折叠发法</strong>：正文写 2~3 句真实练习感受 + 配 <code>01-微信私域配图</code> 里的无码实拍图；<strong>把你的专属邀请链接放在「首条评论区」</strong>，避免正文贴网址被微信折叠。</li>
          <li><strong>1v1 私聊分享</strong>：挑身边有小初高孩子的宝妈、考四六级/考研的同学或想练口语的朋友，重点讲清「每天免费练 30 分钟，新用户注册再送完整体验会员，不用先花钱」。</li>
        </ol>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">第 4~6 天：小红书 / 抖音 / 视频号公域种草（严守防封与防飞单红线）</span><span class="pill">公域扩流</span></div>
        <ol>
          <li><strong>小红书图文</strong>：直接选用 <code>02-小红书种草套图</code>（4 组 3:4 套图，零二维码零网址），套用同目录 PDF 里的 5 套标题与正文骨架。</li>
          <li><strong>抖音 / 视频号短视频（核心铁律：不露品牌名 + 第一人称使用者视角！）</strong>：直接选用 <code>03</code> 目录下的 <strong>5 条 15 秒真人实景 AI 素材</strong>（母女云朵键盘 / 父子萌猫键盘 / 考研自习室 / 女大宿舍糖果键盘 / 社恐 AI 口语）或 <strong>00 号第一人称种草成片</strong>。视频与标题<strong>绝不出现网站名字和 Logo</strong>（既防硬广限流，又防观众直接去搜导致你丢单），统一引导进你的<strong>抖音粉丝群</strong>领专属入口！</li>
        </ol>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">抖音「不露品牌名 + 粉丝群公告」零飞单锁客法（强烈推荐）</span><span class="pill">公域锁客闭环</span></div>
        <ol>
          <li>在抖音创作者中心开通<strong>粉丝群</strong>，进群门槛设为「关注即可进群 · 免审核秒进」，主页开启展示群入口。</li>
          <li>视频一律从<strong>真实使用者第一人称角度</strong>发（“给闺女找的云朵键盘敲句子网站” / “考研每天盲敲20分钟”），保留悬念激发观众在评论区追问<em>「求问这是什么网站？」</em>（互动越高，抖音推流越猛！）。</li>
          <li>发完视频立刻自己发第一条评论并<strong>置顶</strong>：<em>「问同款网站的朋友，点我左上角头像进【粉丝群】，看置顶群公告直接自取入口和体验伴学码，不用等回复～」</em>。</li>
          <li>在<strong>粉丝群公告</strong>放好你的<strong>专属邀请链接</strong>与<strong>专属伴学码（邀请码）</strong>，群友点开注册即永久锁定在你名下！</li>
        </ol>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">第 7 天及日常：跟进后台「已注册未付费好友」（最容易出单的一步！）</span><span class="pill">临门一脚</span></div>
        <p>打开「推广中心 → 邀请明细」，查看显示<strong>「已开始练习 · 未付费」</strong>的好友。私聊关心一句使用感受，遇到想解锁不限时长或高频 AI 口语的用户，发送 <code>04-私聊追单与合规背书图</code> 里的价格对比图或企业资质卡，顺水推舟促成年度会员（¥199）或合伙人版（¥699）成交。</p>
      </div>

      <h2>二、三大平台防封号与防飞单红线速查（必看！）</h2>
      <table>
        <thead>
          <tr><th style="width:22%;">发布渠道</th><th style="width:15%;">放邀请链接</th><th style="width:17%;">带二维码海报</th><th>安全做法与对应文件夹</th></tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>微信（私聊/朋友圈/自建群）</strong></td>
            <td class="ok">允许</td>
            <td class="ok">允许</td>
            <td>朋友圈正文配 <code>01</code> 目录实拍图，<strong>首条评论放个人邀请链接</strong>；私聊直接发链接 + 站内专属码海报 + <code>04</code> 目录背书图</td>
          </tr>
          <tr>
            <td><strong>小红书图文 / 视频</strong></td>
            <td class="no">严禁</td>
            <td class="no">严禁</td>
            <td>严禁任何网址、二维码、水印及私信导流微信号（最高永久封号）。只发 <code>02</code> 目录无码套图做干货种草</td>
          </tr>
          <tr>
            <td><strong>抖音 / 视频号</strong></td>
            <td class="no">视频不放外链</td>
            <td class="no">不露Logo品牌名</td>
            <td>用 <code>03</code> 目录<strong>第一人称成片或 5 条 15 秒实景 AI 视频</strong>，不提网站名字激发追问，置顶评论指路<strong>粉丝群公告</strong>拿你的专属链接</td>
          </tr>
        </tbody>
      </table>

      <div class="warn-box">
        <strong>合规经营底线：</strong>严禁做任何形式的保本承诺、固定回报承诺或夸大收入宣传；严格遵守<strong>仅单级直推</strong>规则（会员首单 60% / 续费 50% / 合伙人版 60% 即单笔 ¥419.40，0 手续费 0 服务费，当日结算），绝不发展上下级团队或按人数计酬。
      </div>

      <h2>三、客户高频答疑 QA（私聊追单可直接选中复制）</h2>
      <div class="card">
        <div class="card-title">Q1：手机和平板能练吗？还是一定要用电脑？</div>
        <div class="copy-block">手机、平板、电脑浏览器点开链接就能直接练，进度实时云端同步！在电脑或外接键盘上敲击手感最爽，手机和平板上也专门适配了触屏词块拼图、听写和 AI 口语跟读，通勤或睡前都能刷。</div>
      </div>
      <div class="card">
        <div class="card-title">Q2：真的是免费的吗？免费版能用多久？</div>
        <div class="copy-block">每天都有 30 分钟免费练习时长，长期开放！而且新手机号首次注册还会自动获赠完整体验会员，全站 1,100+ 门课程都可以直接试，完全可以先练顺手了再决定要不要开会员。</div>
      </div>
      <div class="card">
        <div class="card-title">Q3：我家孩子上小学/初中/高中，和学校课本同步吗？</div>
        <div class="copy-block">同步！专门整理了 2026 新课标小初高主流教材版本（人教、外研、北师大、译林、沪教等）的单元同步课程，每句话还配了 3D 场景图、逐词音标、词块拼图和口语打分，孩子自己就能过关默写。</div>
      </div>
      <div class="card">
        <div class="card-title">Q4：背单词软件那么多，喵学未来有什么不一样？</div>
        <div class="copy-block">传统软件是「看英文选中文」，所以阅读能看懂，一到写作文、做翻译或开口说就卡壳。喵学未来反过来，让你「看中文、亲手把英文整句敲出来」，一句话支持听写、拼图、语法拆解、AI 口语跟读 4 种练法，真正把输入变成输出。</div>
      </div>
      <div class="card">
        <div class="card-title">Q5：会员怎么收费？会自动扣费吗？平台正规吗？</div>
        <div class="copy-block">没有任何自动续费扣款套路，到期即止！月度会员 ¥29、季度会员 ¥79、年度会员 ¥199（平均每天约 5 毛钱），还有 ¥699 一次买断终身有效的合伙人版。平台由北京喵学科技有限公司直营研发（统一社会信用代码 91110114MAKRU1LX8N，京ICP备2026079515号），正规备案可查。</div>
      </div>
    `,
  })

  // PDF 2: 02-小红书 5 套爆款标题与正文改写模板
  await renderHtmlToPdf(browser, {
    badge: "02 小红书专用 · 长按文字即可复制",
    title: "小红书 5 套高收藏种草笔记模板（配本目录 3:4 无码套图）",
    subtitle: "严格零二维码 · 零站外网址 · 方法论干货切入 · 自然引导搜索「喵学未来」",
    outPath: path.join(DIRS.d02, "小红书5套爆款标题与正文改写模板.pdf"),
    bodyHtml: `
      <div class="warn-box">
        <strong>发布前必检红线：</strong>小红书严禁站外网址、二维码、邀请码及评论/私信导流微信号。请搭配本目录下的 <strong>3:4 无码无水印套图</strong>发布，复制下方正文后用自己的话微调约 20%，效果更佳且不重样！
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">模板 1：K12 家长不费妈伴学</span><span class="pill">配：组1-K12家长-新课标同步不费妈</span></div>
        <p><strong>备选标题：</strong>① 终于不用每晚扯着嗓子给娃报英语听写了！ ② 换了个「先拼图再敲句」的方法，娃背同步课文快多了 ③ 新课标英语光背单词表真不够，试试整句闯关法</p>
        <div class="copy-block">
          <span class="copy-label">长按或框选下方正文复制微调：</span>
          以前每天晚上陪娃默写英语课文都要血压飙升，背完单词还是连不成句子。<br/>
          后来换了个四步闯关法，省心太多了：<br/>
          1. 直接选学校正在上的 2026 新课标对应年级单元<br/>
          2. 先看卡通 3D 场景图做「词块拼图」，把句子语序理顺<br/>
          3. 再切到听写模式把整句敲出来，拼错的词当场看音标拆解<br/>
          4. 最后跟读一遍测一下 AI 口语得分<br/>
          每天免费练 20 多分钟就够日常巩固了，孩子看着连击音效自己就刷完一节（平时用的是喵学未来，网页搜名字就有）。<br/>
          #小学英语 #初中英语 #新课标英语 #不费妈学英语 #英语课文背诵
        </div>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">模板 2：四六级 / 考研翻译写作破局</span><span class="pill">配：组2-考级考研-治好英语看得懂写不出</span></div>
        <p><strong>备选标题：</strong>① 背完几千个单词还是写不出句子？换个笨办法！ ② 专治英语「看得懂、写不出」，亲测敲整句太管用了 ③ 备考四六级翻译：别光拿眼睛看范文，上手敲一遍！</p>
        <div class="copy-block">
          <span class="copy-label">长按或框选下方正文复制微调：</span>
          以前做阅读感觉都认识，一到翻译和写作文脑子里就只剩简单词，语法还老出错。<br/>
          后来停掉了机械刷单词卡，改成每天花 20 分钟「看中文、敲英文整句」：<br/>
          卡壳的词立刻点开看词性和句法主干拆解，敲错的句子第二天自动进间隔复习队列反复出现，直到肌肉记住为止。坚持了三周，现在下笔写长句顺畅太多了！<br/>
          （工具用的喵学未来，直接搜名字就能在线练，每天有 30 分钟免费额度）<br/>
          #四六级备考 #考研英语 #英语翻译练习 #英语写作 #自学英语
        </div>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">模板 3：成人零基础音标与口语重启</span><span class="pill">配：组3-成人口语-48音标与整句输出</span></div>
        <p><strong>备选标题：</strong>① 下班每天敲 15 分钟英语句子，比刷短视频还解压 ② 工作后想把英语捡起来，建议从「音标+敲整句」开始 ③ 社恐练口语神器：先敲句子再跟读，不怕开口尴尬</p>
        <div class="copy-block">
          <span class="copy-label">长按或框选下方正文复制微调：</span>
          工作以后想重新学英语，试过好多背单词软件都没坚持下来。<br/>
          最近养成了一个超解压的下班习惯：戴上耳机在电脑前敲英语句子！先把 48 个国际音标挨个跟学校准发音，再去练日常高频口语课。看着中文敲英文，清脆的键盘音效特别有闯关感，敲完一句还能直接开口跟读看 AI 发音打分，自己在房间练完全不社恐。<br/>
          每天免费半小时刚刚好（叫喵学未来，搜名字就能找到）。<br/>
          #成人学英语 #英语口语练习 #音标学习 #下班后提升自己 #哑巴英语
        </div>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">模板 4：学习方法反差干货</span><span class="pill">配：组4-通用方法-每天免费30分钟打字闯关</span></div>
        <p><strong>备选标题：</strong>① 为什么你背了那么久英语还是不会用？因为少了「输出」这一步 ② 把学英语变成打字闯关游戏，治好了我的拖延症</p>
        <div class="copy-block">
          <span class="copy-label">长按或框选下方正文复制微调：</span>
          学英语最大的误区就是「只输入、不输出」——眼睛看十遍，不如亲手拼写造句一遍。<br/>
          最近迷上这种游戏化的中译英打字练习：给一句中文 + 一张 3D 情景图，亲手敲出地道英文；一句话有听写、词块拼图、逐词语法精讲、AI 口语评分 4 种练法；小初高课本、四六级考研、日常职场一共 1100 多门课。<br/>
          每天免费练 30 分钟，不知不觉就能连闯好几关（工具是喵学未来，搜名字就有）。<br/>
          #英语学习方法 #中译英练习 #游戏化学英语 #英语打卡
        </div>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">模板 5：高颜值书桌沉浸打卡风</span><span class="pill">配：任意实拍内页 + 书桌照片</span></div>
        <p><strong>备选标题：</strong>① 今日份英语打卡｜清脆糖果键盘敲句子太治愈了 ② 每天免费 30 分钟的快乐英语角落</p>
        <div class="copy-block">
          <span class="copy-label">长按或框选下方正文复制微调：</span>
          发现把键盘皮肤调成糖果色，每天敲英语句子的动力直接翻倍！今天刷完了日常口语第 3 单元，学到一句地道表达「Let me sleep on it（让我考虑一晚）」。不用死记硬背，边听发音边把整句敲出来，错词自动收进复习本。想一起打卡的搜喵学未来就可以啦～<br/>
          #书桌日常 #沉浸式学习 #英语每日一句 #自律打卡
        </div>
      </div>
    `,
  })

  // PDF 3: 03-第一人称无品牌名抖音直发文案 + AI实景素材配文 + 30秒口播逐字稿
  await renderHtmlToPdf(browser, {
    badge: "03 抖音/视频号专用 · 零品牌名 · 第一人称视角",
    title: "抖音【第一人称种草直发指南】与 AI 实景视频配文库",
    subtitle: "严守抖音铁律：不露网站名字、不发官方硬广！一律从真实使用者视角引发评论区追问，引导进【粉丝群】锁客",
    outPath: path.join(DIRS.d03, "短视频30秒口播逐字稿4套.pdf"),
    bodyHtml: `
      <div class="warn-box">
        <strong>为什么抖音视频千万不能出现网站名字和 Logo？</strong><br/>
        ① 一旦带品牌名或像官方宣传片，极易被抖音判定为商业硬广限流；② 观众看到名字直接自己去网页搜了，<strong>根本不会走你的邀请链接（白忙活飞单）</strong>！<br/>
        <strong>正确做法：</strong>全程用「我给娃找的… / 我最近挖到的…」第一人称分享，<strong>只展示可爱的云朵/糖果/小猫键盘和 AI 口语功能，不报名字</strong>，把所有好奇的观众引进你的<strong>抖音粉丝群</strong>领专属链接！
      </div>

      <h2>一、【15 秒 AI 真人实景素材】5 条一对一直发标题文案（直接复制）</h2>
      <div class="card">
        <div class="card-head"><span class="card-title">实景 01：母女温馨伴学 · 云朵彩虹键盘</span><span class="pill">配：01-母女伴学-云朵彩虹键盘-15s.mp4</span></div>
        <div class="copy-block">
          自从给闺女换了这个带云朵彩虹键盘的敲句子网站，每晚再也不用扯着嗓子给她报英语听写了！看着 3D 插画边听边把整句敲出来，每天免费练半小时自己刷得超起劲～ #不费妈学英语 #小学英语 #亲子伴学 #英语背诵方法
        </div>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">实景 02：父子打字闯关 PK · 奶油萌猫键盘</span><span class="pill">配：02-父子闯关PK-奶油萌猫键盘-15s.mp4</span></div>
        <div class="copy-block">
          治好坐不住男娃的办法找到了！把背英语课文变成父子打字闯关 PK，小家伙盯着屏幕上的猫耳朵键盘一路连击，不知不觉把一单元句子全默写完了！ #带娃日常 #奶爸带娃 #英语单词默写 #游戏化学英语
        </div>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">实景 03：考研党深夜自习室 · 赛博机械键盘</span><span class="pill">配：03-考研党自习室-赛博机械键盘-15s.mp4</span></div>
        <div class="copy-block">
          英语阅读都能看懂，一到写作文和翻译就大脑空白？最近停掉了死背单词书，每天在自习室花 20 分钟看中文盲敲长难句，卡壳当场看语法色块拆解，手感太上头了！ #考研英语 #四六级备考 #沉浸式学习 #自习室日常
        </div>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">实景 04：女大学生宿舍打卡 · 糖果蝴蝶结键盘</span><span class="pill">配：04-女大学生宿舍-糖果蝴蝶结键盘-15s.mp4</span></div>
        <div class="copy-block">
          在宿舍敲英语句子被室友追着问链接！这个粉白蝴蝶结糖果键盘敲起来声音巨清脆解压，每天免费刷半小时地道口语句，比刷短视频治愈多了～ #大学生日常 #宿舍好物 #自学英语 #书桌打卡
        </div>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">实景 05：社恐居家练口语 · AI 外教实时对话</span><span class="pill">配：05-社恐口语自救-AI外教实时对话-15s.mp4</span></div>
        <div class="copy-block">
          社恐想练英语口语又不敢找真人外教？我现在每晚窝在房间戴上耳机跟这个 AI 语音搭子练点咖啡、聊日常，说错了它会温柔示范地道说法，一点都不尴尬！ #英语口语练习 #告别哑巴英语 #下班后提升自己 #口语对练
        </div>
      </div>

      <h2>二、【00 号配音字幕成品片】+ 通用锁客「置顶神评 & 粉丝群公告」</h2>
      <div class="card">
        <div class="card-head"><span class="card-title">① 00 号第一人称成品片直发标题</span><span class="pill">配：00-【成品直发】第一人称自用种草抖音竖屏成片</span></div>
        <div class="copy-block">
          背了几千个单词还是写不出整句？分享我自用巨上头的「看中文敲英文」闯关法，软萌键盘打字 + AI 口语陪练，每天免费练 30 分钟真的太香了！ #英语学习方法 #哑巴英语 #自学英语 #提升自己
        </div>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">② 所有视频必配：第 1 秒「作者置顶神评」（引导进群不违规）</span><span class="pill">发完立刻自评置顶</span></div>
        <div class="copy-block">
          评论区问同款练习网站的朋友太多啦～不用等我挨个回，直接点我左上角头像进【粉丝群】，看置顶群公告直接自取同款入口和额外体验【伴学码】，每天都能免费练 30 分钟！
        </div>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">③ 抖音【粉丝群置顶群公告】锁客模板（把括号换成你自己的）</span><span class="pill">100% 归因锁客</span></div>
        <div class="copy-block">
          欢迎进群一起打卡练地道英语！（建议收藏本链接到浏览器书签）<br/>
          ① 手机 / 平板 / 电脑直接点群主专属通道开练：[粘贴你的专属邀请链接]<br/>
          ② 首次注册或开通会员时确认绑定群主专属伴学码：【[填写你的邀请码]】，自动获赠完整体验会员，每天还有 30 分钟免费畅练额度！选课问题随时在群里 @群主～
        </div>
      </div>

      <h2>三、【进阶二创】第一人称 30 秒口播逐字稿（配本目录无 Logo 录屏切片）</h2>
      <div class="card">
        <div class="card-head"><span class="card-title">脚本 1：地道表达自用反差钩子</span><span class="pill">第一人称 · 零品牌名</span></div>
        <div class="copy-block">
          说真的，以前背了几千个单词，真让我说一句「我再考虑一晚」，脑子里还是只会蹦出 I think think！直到最近迷上这个看中文、亲手敲英文整句的宝藏网站，才知道地道说法是 Let me sleep on it！每句话都有 3D 情景图和语法拆解，每天免费练 30 分钟巨上头。想求同款入口的朋友，点我左上角头像进粉丝群，群公告直接自取！
        </div>
      </div>

      <div class="card">
        <div class="card-head"><span class="card-title">脚本 2：宝妈解放双手陪读日记</span><span class="pill">第一人称 · 零品牌名</span></div>
        <div class="copy-block">
          家里有小初高娃的姐妹听我一句劝，晚上真不用扯着嗓子给娃报英语听写了！我现在每天让娃在这个网站选好学校同步的新课标单元，自己看着卡通 3D 图先玩词块拼图，再用可爱的云朵和小猫键盘把整句默写出来，最后测一下 AI 口语得分。每天免费半小时，省妈又高效！想要同款入口的姐妹点左上角头像进我粉丝群，群公告自取～
        </div>
      </div>
    `,
  })
}

// ============================================================================
// 2. 渲染 00-SOP 一图懂长图 (1440px 宽)
// ============================================================================
async function buildDir00SopImage(browser) {
  const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><style>
    ${COMMON_FONTS_CSS}
    html, body { width: 1440px; background: #F0F9FF; color: #0F172A; }
    .wrap { padding: 56px 64px 64px; background: linear-gradient(180deg, #0F172A 0%, #1E3A8A 310px, #F8FAFC 310px, #F8FAFC 100%); }
    .hero { color: #fff; display: flex; justify-content: space-between; align-items: center; padding-bottom: 44px; }
    .brand { display: flex; align-items: center; gap: 16px; margin-bottom: 16px; }
    .brand img { width: 54px; height: 54px; border-radius: 14px; background: #fff; }
    .card { background: #fff; border-radius: 26px; padding: 36px 40px; margin-top: 28px; box-shadow: 0 16px 40px rgba(15,23,42,0.07); border: 1.5px solid #E2E8F0; }
    .sec-tag { display: inline-block; padding: 6px 16px; border-radius: 999px; background: #DBEAFE; color: #1D4ED8; font-weight: 800; font-size: 18px; margin-bottom: 14px; }
    .step-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 20px; margin-top: 20px; }
    .step { background: #F8FAFC; border: 1.5px solid #DBEAFE; border-radius: 20px; padding: 24px; }
    .step-num { font-size: 16px; font-weight: 900; color: #2563EB; background: #EFF6FF; display: inline-block; padding: 4px 12px; border-radius: 8px; }
    .step h3 { font-size: 23px; margin-top: 12px; color: #0F172A; }
    .step p { font-size: 17px; line-height: 1.6; color: #475569; margin-top: 10px; }
    table { width: 100%; border-collapse: collapse; margin-top: 18px; font-size: 18px; }
    th { background: #0F172A; color: #fff; padding: 16px 20px; text-align: left; }
    td { padding: 18px 20px; border-bottom: 1px solid #E2E8F0; line-height: 1.55; }
    .ok { color: #059669; font-weight: 800; }
    .no { color: #DC2626; font-weight: 800; }
  </style></head><body><div class="wrap">
    <div class="hero">
      <div>
        <div class="brand">
          <img src="${ICON_URL}" alt="" />
          <span class="smiley" style="font-size:36px;">喵学未来 · 合伙人实战指南</span>
        </div>
        <h1 class="heavy" style="font-size:52px;line-height:1.18;">7 天快速启动与三大平台防封号 SOP</h1>
        <p style="font-size:22px;color:#93C5FD;margin-top:10px;">先用「每天免费 30 分钟」低阻力锁客 · 注册即长期绑定 · 首购 60% / 续费 50% / 合伙人版 60%</p>
      </div>
      <div style="background:rgba(255,255,255,0.12);border:1.5px solid rgba(255,255,255,0.28);padding:20px 28px;border-radius:20px;text-align:right;flex-shrink:0;white-space:nowrap;">
        <div style="font-size:17px;color:#BAE6FD;">2026-12 最新公开口径</div>
        <div class="heavy" style="font-size:32px;color:#FDE047;margin-top:4px;">0 手续费 · 当日结算</div>
      </div>
    </div>

    <div class="card" style="margin-top:0;">
      <span class="sec-tag">STEP 01 · 新手四步开单飞轮</span>
      <h2 class="heavy" style="font-size:32px;">不用硬推付费：把人带进来免费练上瘾，系统自动长期归因</h2>
      <div class="step-grid">
        <div class="step">
          <span class="step-num">第 1 天 · 备弹药</span>
          <h3 class="heavy">领专属链接与 4 款海报</h3>
          <p>进入站内「推广中心 → 分享工具」，复制个人邀请链接，按人群生成带自己专属二维码的 4 款主题海报存相册。</p>
        </div>
        <div class="step">
          <span class="step-num">第 2-3 天 · 微信破冰</span>
          <h3 class="heavy">实拍图发圈 + 评论放链接</h3>
          <p>用 01 目录无码实拍图发朋友圈，<strong>把专属链接放在首条评论区</strong>防折叠；宝妈/同学私聊主打「每天免费 30 分钟」。</p>
        </div>
        <div class="step">
          <span class="step-num">第 4-6 天 · 公域种草</span>
          <h3 class="heavy">第一人称无品牌名种草</h3>
          <p>小红书发 02 目录无码套图；抖音发 03 目录<strong>第一人称 AI 实景视频（不提网站名防飞单）</strong>，置顶评论指路进你的粉丝群。</p>
        </div>
        <div class="step">
          <span class="step-num">第 7 天+ · 精准追单</span>
          <h3 class="heavy">跟进后台「未付费好友」</h3>
          <p>在「邀请明细」找到「已开始练习·未付费」好友，私聊答疑并发送 04 目录价格对比或企业资质图促成转化。</p>
        </div>
      </div>
    </div>

    <div class="card">
      <span class="sec-tag" style="background:#FEF3C7;color:#B45309;">STEP 02 · 各平台导流红线表（严防限流封号与飞单）</span>
      <h2 class="heavy" style="font-size:32px;">公私域素材物理隔离：在什么平台，就用对应编号文件夹的素材</h2>
      <table>
        <thead>
          <tr><th style="width:18%;">发布渠道</th><th style="width:16%;">放专属链接</th><th style="width:18%;">发带二维码海报</th><th>正确素材选择与高转化动作</th></tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>微信私聊 / 朋友圈 / 自建群</strong></td>
            <td class="ok">✓ 允许（主阵地）</td>
            <td class="ok">✓ 允许</td>
            <td>朋友圈正文配 <code>01-微信私域配图</code>，<strong>首条评论贴你的邀请链接</strong>；私聊直接发链接 + 站内专属码海报 + <code>04-追单背书图</code></td>
          </tr>
          <tr>
            <td><strong>小红书图文 / 视频笔记</strong></td>
            <td class="no">✕ 严禁（会封号）</td>
            <td class="no">✕ 严禁（会封号）</td>
            <td>严禁任何网址、二维码、水印及私信导流微信！只发 <code>02-小红书3比4无码套图</code>，分享真实英语学习方法</td>
          </tr>
          <tr>
            <td><strong>抖音 / 视频号短视频</strong></td>
            <td class="no">✕ 视频不放外链</td>
            <td class="no">✕ 不露Logo与品牌名</td>
            <td>用 <code>03</code> 目录<strong>第一人称种草成片或 5 条 15 秒 AI 实景视频</strong>（不提品牌名激发评论追问），置顶评论引导进<strong>粉丝群公告</strong>拿你的专属链接</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="card" style="background:linear-gradient(135deg,#0F172A,#1E293B);color:#fff;border:none;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:24px;">
        <div>
          <div class="heavy" style="font-size:28px;color:#38BDF8;">合规经营护栏 · 长期稳健收益的前提</div>
          <p style="font-size:18px;color:#CBD5E1;margin-top:10px;line-height:1.65;">
            1. 仅限透明<strong>单级推广</strong>（按被推荐好友实付金额计算：会员首单 60% / 续费 50% / 合伙人版 ¥699 享 60% 即 ¥419.40/单），绝不设上下级团队抽成或按人数计酬。<br/>
            2. 如实分享个人真实学习体验，不做任何保本、固定收益或夸大速成宣传。运营主体：北京喵学科技有限公司（京ICP备2026079515号）。
          </p>
        </div>
      </div>
    </div>
  </div></body></html>`

  await renderHtmlToImage(browser, {
    html,
    width: 1440,
    autoHeight: true,
    outPath: path.join(DIRS.d00, "00-合伙人7天快速启动与防封号一图懂.jpg"),
    quality: 90,
  })
}

// ============================================================================
// 3. 渲染 01-微信私域配图 8 张 (1440×1080 无码实拍图卡)
// ============================================================================
async function buildDir01WechatCards(browser) {
  const cards = [
    { file: "01-2026新课标同步课本实拍.jpg", badge: "2026 新课标同步", title: "小初高主流教材单元全覆盖 · 课后巩固省心不费妈", shot: SHOT.textbook, bg: "linear-gradient(135deg,#064E3B,#0F766E)" },
    { file: "02-3D场景句图听写闯关.jpg", badge: "沉浸整句听写", title: "22,500+ 张 3D 场景句图 · 看中文亲手敲出地道英文", shot: SHOT.dictation3d, bg: "linear-gradient(135deg,#0F172A,#1D4ED8)" },
    { file: "03-词块拼图进阶训练.jpg", badge: "零压力起步", title: "长难句不会拼？先用「词块拼图」理清英语语序逻辑", shot: SHOT.puzzle3d, bg: "linear-gradient(135deg,#1E1B4B,#2563EB)" },
    { file: "04-逐词音标与语法结构精讲.jpg", badge: "AI 语法私教", title: "逐词音标词性 + 主谓宾句法拆解，卡壳点当场吃透", shot: SHOT.learning3d, bg: "linear-gradient(135deg,#0C4A6E,#0284C7)" },
    { file: "05-AI口语跟读实时评分.jpg", badge: "告别哑巴英语", title: "敲完整句立刻开口跟读 · AI 逐词发音诊断与打分", shot: SHOT.speaking3d, bg: "linear-gradient(135deg,#134E4A,#0D9488)" },
    { file: "06-48国际音标零基础跟学.jpg", badge: "发音底座校准", title: "48 个国际音标系统示范与拼读练习，零基础也能轻松跟学", shot: SHOT.phonetics, bg: "linear-gradient(135deg,#172554,#1E40AF)" },
    { file: "07-1100门全年龄段课程矩阵.jpg", badge: "1,100+ 门精品课", title: "覆盖同步教材 / 四六级 / 考研雅思 / 职场日常六大方向", shot: SHOT.store, bg: "linear-gradient(135deg,#0F172A,#334155)" },
    { file: "08-高颜值糖果键盘闯关体验.jpg", badge: "游戏化连击体验", title: "多款高颜值实体感键盘皮肤 + 清脆音效，每天免费练 30 分钟", shot: SHOT.candyKb, bg: "linear-gradient(135deg,#1E293B,#0369A1)" },
  ]

  for (const c of cards) {
    const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><style>
      ${COMMON_FONTS_CSS}
      html, body { width: 1440px; height: 1080px; overflow: hidden; }
      .box { width: 1440px; height: 1080px; background: ${c.bg}; padding: 42px 52px; display: flex; flex-direction: column; justify-content: space-between; color: #fff; }
      .head { display: flex; align-items: center; justify-content: space-between; gap: 20px; }
      .badge { display: inline-block; padding: 7px 18px; border-radius: 999px; background: rgba(255,255,255,0.16); border: 1px solid rgba(255,255,255,0.28); font-size: 20px; font-weight: 800; color: #FDE047; margin-bottom: 12px; }
      h1 { font-size: 38px; line-height: 1.22; }
      .brand-mini { display: flex; align-items: center; gap: 12px; background: rgba(255,255,255,0.12); padding: 10px 20px; border-radius: 999px; flex-shrink: 0; }
      .brand-mini img { width: 38px; height: 38px; border-radius: 10px; background: #fff; }
      .frame { flex: 1; margin-top: 26px; border-radius: 24px; overflow: hidden; border: 2px solid rgba(255,255,255,0.24); box-shadow: 0 28px 60px rgba(0,0,0,0.42); background: #fff; display: flex; flex-direction: column; }
      .bar { height: 34px; background: #F1F5F9; border-bottom: 1px solid #E2E8F0; display: flex; align-items: center; padding: 0 16px; gap: 8px; flex-shrink: 0; }
      .dot { width: 11px; height: 11px; border-radius: 50%; }
      .frame img { width: 100%; flex: 1; object-fit: cover; object-position: center top; display: block; min-height: 0; }
    </style></head><body><div class="box">
      <div class="head">
        <div>
          <span class="badge">${c.badge}</span>
          <h1 class="heavy">${c.title}</h1>
        </div>
        <div class="brand-mini">
          <img src="${ICON_URL}" alt="" />
          <span class="smiley" style="font-size:26px;">喵学未来</span>
        </div>
      </div>
      <div class="frame">
        <div class="bar">
          <span class="dot" style="background:#EF4444"></span>
          <span class="dot" style="background:#F59E0B"></span>
          <span class="dot" style="background:#10B981"></span>
          <span style="margin-left:10px;font-size:14px;color:#64748B;font-weight:700;">喵学未来 · 真实练习画面实拍</span>
        </div>
        <img src="${c.shot}" alt="" />
      </div>
    </div></body></html>`

    await renderHtmlToImage(browser, {
      html,
      width: 1440,
      height: 1080,
      outPath: path.join(DIRS.d01, c.file),
      quality: 88,
    })
  }
}

// ============================================================================
// 4. 渲染 02-小红书 3:4 无码无水印套图 (4组 × 4张 = 16张, 1200×1600)
// ============================================================================
async function buildDir02XiaohongshuSets(browser) {
  const sets = [
    {
      folder: "组1-K12家长-新课标同步不费妈",
      bg: "linear-gradient(180deg, #ECFDF5 0%, #F0F9FF 100%)",
      accent: "#059669",
      dark: "#064E3B",
      slides: [
        { file: "01-封面.jpg", tag: "不费妈伴学实录", title: "终于不用每晚扯着嗓子\n给娃报英语听写了！", sub: "2026新课标单元同步 · 先拼图再敲句 · 娃自己闯关刷完", img: SHOT.textbook, points: ["同步学校主流教材单元", "2.2万+ 张卡通 3D 场景句图", "每天免费练 30 分钟够日常巩固"] },
        { file: "02-痛点共鸣.jpg", tag: "为什么背了总忘", title: "光背孤立单词表\n一到默写句子还是错？", sub: "把单词放回课本原句和 3D 场景里，记忆效率翻倍", img: SHOT.puzzle3d, points: ["第一步：看 3D 图玩「词块拼图」", "理清英语句子语序，降低畏难情绪", "不用大人在旁边盯着念中文"] },
        { file: "03-四步伴学法.jpg", tag: "核心实操步骤", title: "拼完词块再盲敲整句\n错词当场看音标解析", sub: "手脑眼耳一起动，拼写错漏当场纠正不留隔夜账", img: SHOT.dictation3d, points: ["逐词实时判分 + 清脆连击音效", "拼错自动标红并展示音标词性", "错句自动收进复习本定期巩固"] },
        { file: "04-免费体验总结.jpg", tag: "开口跟读闭环", title: "敲完顺手测口语发音\n每天 20 分钟轻松坚持", sub: "手机 / 平板 / 电脑都能练 · 学习进度实时同步", img: SHOT.speaking3d, points: ["AI 逐词发音评分，敢开口不哑巴", "从小学三年级到高中课本全覆盖", "日常使用每天免费 30 分钟足够练"] },
      ],
    },
    {
      folder: "组2-考级考研-治好英语看得懂写不出",
      bg: "linear-gradient(180deg, #EFF6FF 0%, #F8FAFC 100%)",
      accent: "#2563EB",
      dark: "#1E3A8A",
      slides: [
        { file: "01-封面.jpg", tag: "翻译写作破局法", title: "背了几千个单词\n下笔还是写不出整句？", sub: "停掉机械刷词卡，我换了个「看中文敲英文」的笨办法", img: SHOT.learning3d, points: ["专治阅读看得懂、写作挤不出", "四六级 / 考研 / 雅思高频句库", "句法主干拆解 + 错句间隔复习"] },
        { file: "02-为什么背完还不会写.jpg", tag: "找准卡点", title: "阅读是「认字」\n写作和口语是「造句」", sub: "眼睛看十遍范文，不如亲手把中文敲成英文一遍", img: SHOT.dictation3d, points: ["强制大脑主动调取词汇与搭配", "暴露介词、时态、单复数真实盲区", "每一句都是实战微缩翻译训练"] },
        { file: "03-整句输出与语法拆解.jpg", tag: "吃透长难句", title: "卡壳的地方点开即看\n词性音标与句法主干", sub: "不用切出去查词典，主谓宾定状补一目了然", img: SHOT.modes, points: ["逐词音标、词性与语境释义", "AI 拆解句子结构与地道固定搭配", "四种模式随时按难度自由切换"] },
        { file: "04-错句间隔复习闭环.jpg", tag: "科学抗遗忘", title: "敲错的句子自动进队列\n按遗忘曲线反复刷牢", sub: "每天免费练 30 分钟 · 两周明显感觉下笔顺畅", img: SHOT.store, points: ["系统自动记录每一次卡壳与拼错", "第二天复习优先推送薄弱长句", "1,100+ 门考试与实用课程随心选"] },
      ],
    },
    {
      folder: "组3-成人口语-48音标与整句输出",
      bg: "linear-gradient(180deg, #F0FDFA 0%, #F0F9FF 100%)",
      accent: "#0284C7",
      dark: "#0C4A6E",
      slides: [
        { file: "01-封面.jpg", tag: "下班充电习惯", title: "下班每天敲 15 分钟英语\n比刷短视频还解压！", sub: "48 音标补基础 + 清脆键盘敲整句 + AI 口语私下纠音", img: SHOT.candyKb, points: ["零基础友好的重启英语路线", "多款高颜值机械键盘皮肤超治愈", "私下跟读打分，社恐也不怕开口"] },
        { file: "02-从48音标补齐发音底座.jpg", tag: "第一步：正音", title: "发音不自信？先把\n48 个国际音标过一遍", sub: "口型发音示范 + 常见字母组合拼读，告别谐音梗", img: SHOT.phonetics, points: ["元音辅音分类清晰，逐个击破", "结合高频示例词听音辨音", "打牢自然拼读与听写底座"] },
        { file: "03-一句话四种练法开口跟读.jpg", tag: "第二步：整句输出", title: "学地道生活职场表达\n敲完立刻开口测发音", sub: "不再只会 Fine, thank you —— 学老外真正在用的句子", img: SHOT.speaking3d, points: ["涵盖日常会话、旅行、职场沟通", "先打字记熟句型，再开口跟读", "AI 实时反馈发音准确度与流利度"] },
        { file: "04-每天15分钟解压习惯.jpg", tag: "第三步：无痛坚持", title: "像闯关游戏一样攒连击\n每天免费半小时刚刚好", sub: "不用报高价班 · 碎片时间随时打开就能接着上次练", img: SHOT.cuteCatKb, points: ["自动保存上次练到的句子进度", "清脆打字音效带来即时正反馈", "长期坚持，听读写说同步进阶"] },
      ],
    },
    {
      folder: "组4-通用方法-每天免费30分钟打字闯关",
      bg: "linear-gradient(180deg, #F5F3FF 0%, #EFF6FF 100%)",
      accent: "#1D4ED8",
      dark: "#0F172A",
      slides: [
        { file: "01-封面.jpg", tag: "英语学习新大陆", title: "把学英语变成打字闯关\n治好了我的三分钟热度", sub: "看中文敲英文 · 一句话 4 种练法 · 每天免费 30 分钟", img: SHOT.hero, points: ["告别枯燥死记硬背单词表", "实时连击音效 + 3D 情景插画", "小初高 / 四六级 / 口语全覆盖"] },
        { file: "02-游戏化连击闯关体验.jpg", tag: "沉浸式手感", title: "亲手敲出每一个单词\n大脑根本没空走神！", sub: "多款实体感键盘皮肤 + 指法引导，越敲越顺手", img: SHOT.candyKb, points: ["盲打练习与地道英语一举两得", "即时纠错反馈，不留模糊记忆", "支持词块拼图模式平滑过渡"] },
        { file: "03-千门课程全场景覆盖.jpg", tag: "海量题库矩阵", title: "1,100+ 门体系化课程\n从零基础到高阶全打通", sub: "不用到处找资料，选好目标一键加入学习计划", img: SHOT.store, points: ["48 音标入门 & 新概念经典系列", "2026 新课标小初高同步单元", "四六级考研雅思 & 商务日常口语"] },
        { file: "04-零门槛日常打卡建议.jpg", tag: "每日打卡建议", title: "每天免费练满 30 分钟\n吃透 15 个地道整句", sub: "日拱一卒，三个月积累 1,300+ 句脱口而出的表达", img: SHOT.learning3d, points: ["手机电脑双端同步，随时开练", "错题自动归集，复习省心高效", "用输出倒逼输入，真正把英语用起来"] },
      ],
    },
  ]

  for (const s of sets) {
    const setDir = path.join(DIRS.d02, s.folder)
    fs.mkdirSync(setDir, { recursive: true })
    for (let i = 0; i < s.slides.length; i++) {
      const sl = s.slides[i]
      const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><style>
        ${COMMON_FONTS_CSS}
        html, body { width: 1200px; height: 1600px; overflow: hidden; }
        .page {
          width: 1200px; height: 1600px; background: ${s.bg};
          padding: 68px 68px 60px; display: flex; flex-direction: column; justify-content: space-between;
          color: #0F172A; position: relative;
        }
        .top-row { display: flex; justify-content: space-between; align-items: center; }
        .tag {
          display: inline-block; padding: 10px 24px; border-radius: 999px;
          background: ${s.accent}; color: #fff; font-size: 24px; font-weight: 800;
        }
        .page-no { font-family: 'MiSansHeavy', sans-serif; font-size: 26px; color: #94A3B8; }
        h1 {
          font-family: 'MiSansHeavy', sans-serif; font-size: 64px; line-height: 1.22;
          color: ${s.dark}; margin-top: 28px; white-space: pre-line; letter-spacing: -1px;
        }
        .sub { font-size: 28px; color: #475569; margin-top: 18px; line-height: 1.45; font-weight: 600; }
        .shot-wrap {
          margin-top: 34px; border-radius: 28px; overflow: hidden;
          background: #fff; border: 3px solid rgba(15,23,42,0.08);
          box-shadow: 0 26px 56px rgba(15,23,42,0.12); height: 670px;
          display: flex; flex-direction: column;
        }
        .shot-bar { height: 36px; background: #F1F5F9; display: flex; align-items: center; padding: 0 18px; gap: 8px; }
        .d { width: 11px; height: 11px; border-radius: 50%; }
        .shot-wrap img { width: 100%; flex: 1; object-fit: cover; object-position: center top; display: block; min-height: 0; }
        .pts { margin-top: 32px; display: grid; gap: 16px; }
        .pt {
          background: #fff; border-radius: 20px; padding: 22px 28px;
          font-size: 27px; font-weight: 700; color: #1E293B;
          border-left: 8px solid ${s.accent};
          box-shadow: 0 8px 22px rgba(15,23,42,0.05);
        }
      </style></head><body><div class="page">
        <div>
          <div class="top-row">
            <span class="tag">${sl.tag}</span>
            <span class="page-no">0${i + 1} / 04</span>
          </div>
          <h1>${sl.title}</h1>
          <p class="sub">${sl.sub}</p>
          <div class="shot-wrap">
            <div class="shot-bar">
              <span class="d" style="background:#EF4444"></span>
              <span class="d" style="background:#F59E0B"></span>
              <span class="d" style="background:#10B981"></span>
            </div>
            <img src="${sl.img}" alt="" />
          </div>
        </div>
        <div class="pts">
          ${sl.points.map((p) => `<div class="pt">✦  ${p}</div>`).join("")}
        </div>
      </div></body></html>`

      await renderHtmlToImage(browser, {
        html,
        width: 1200,
        height: 1600,
        outPath: path.join(setDir, sl.file),
        quality: 88,
      })
    }
  }
}

// ============================================================================
// 5. 生成 03-短视频竖屏无码切片 4 段 (1080×1920 @ 30fps, H.264 + 清脆打字音效)
// ============================================================================
async function buildDir03VerticalClips(browser) {
  // 1) 先把 5 条 15s muse-video 真人实景无标视频同步收录进 03 目录子文件夹（对超大码率片段做无损视觉瘦身便于手机秒下）
  const aiSubDir = path.join(DIRS.d03, "AI实景15秒直发素材-无Logo无品牌名")
  fs.mkdirSync(aiSubDir, { recursive: true })
  const museSrcDir = path.join(PACK_ROOT, "ai-ugc-15s")
  const museFiles = [
    "01-母女伴学-云朵彩虹键盘-15s.mp4",
    "02-父子闯关PK-奶油萌猫键盘-15s.mp4",
    "03-考研党自习室-赛博机械键盘-15s.mp4",
    "04-女大学生宿舍-糖果蝴蝶结键盘-15s.mp4",
    "05-社恐口语自救-AI外教实时对话-15s.mp4",
  ]
  for (const mf of museFiles) {
    const srcMp4 = path.join(museSrcDir, mf)
    const dstMp4 = path.join(aiSubDir, mf)
    if (!fs.existsSync(srcMp4)) {
      throw new Error(`缺失 15s AI 实景素材: ${srcMp4}`)
    }
    const szMb = fs.statSync(srcMp4).size / (1024 * 1024)
    if (szMb > 8) {
      execFileSync(
        "ffmpeg",
        ["-y", "-v", "error", "-i", srcMp4, "-c:v", "libx264", "-preset", "fast", "-crf", "23", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", dstMp4],
        { stdio: "pipe" },
      )
    } else {
      fs.copyFileSync(srcMp4, dstMp4)
    }
    console.log(`  [AI-15s] ${path.relative(BUNDLE_DIR, dstMp4)} (${(fs.statSync(dstMp4).size / (1024 * 1024)).toFixed(2)} MB)`)
  }

  // 2) 渲染 3 段 100% 零网站 Logo、零品牌名、真实使用者第一人称口吻的实机二创切片
  const clips = [
    {
      file: "01-3D句图沉浸敲句连击闯关-竖屏无码.mp4",
      src: path.join(ROOT, "promo-pack-2026-12/assets/recordings/rec-02-practice-typing.mp4"),
      ss: "0.3",
      dur: "13.5",
      crop: "crop=1440:980:240:80",
      tag: "最近挖到的英语自用笨办法",
      title1: "看中文 · 亲手敲英文",
      title2: "奶油萌猫键盘越敲越上瘾",
      foot: "点左上角头像进【粉丝群】看群公告拿同款入口",
      bg: "linear-gradient(180deg, #090F20 0%, #172554 50%, #0F172A 100%)",
      accent: "#38BDF8",
    },
    {
      file: "02-糖果键盘打字解压实录-竖屏无码.mp4",
      src: path.join(ROOT, "promo-pack-2026-12/assets/recordings/rec-02-candy-ribbon.mp4"),
      ss: "0.5",
      dur: "12",
      crop: "crop=1440:980:240:80",
      tag: "每天下班敲 20 分钟太解压了",
      title1: "粉白蝴蝶结糖果键盘",
      title2: "清脆连击把地道句敲进肌肉",
      foot: "不用下载每天免费练半小时 · 粉丝群自取入口",
      bg: "linear-gradient(180deg, #1E1B4B 0%, #1E3A8A 50%, #0F172A 100%)",
      accent: "#FDE047",
    },
    {
      file: "03-2026课本同步与千门课程速览-竖屏无码.mp4",
      src: path.join(ROOT, "promo-pack-2026-12/assets/recordings/rec-03-courses-textbook.mp4"),
      ss: "1",
      dur: "12",
      crop: "crop=1400:960:280:90",
      tag: "终于不用每晚扯嗓子报听写了",
      title1: "同步学校新课标单元",
      title2: "娃自己拼词块 + 敲整句闯关",
      foot: "求同款陪读网站的姐妹 · 进我粉丝群看群公告",
      bg: "linear-gradient(180deg, #042F2E 0%, #0F766E 50%, #0F172A 100%)",
      accent: "#6EE7B7",
    },
  ]

  const keyClickWav = path.join(ROOT, "public/sounds/keyboard-hard.wav")
  const successMp3 = path.join(ROOT, "public/sfx/sentence-success.mp3")

  for (const c of clips) {
    const bgPng = path.join(TMP_DIR, `vbg-${c.file}.png`)
    const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><style>
      ${COMMON_FONTS_CSS}
      html, body { width: 1080px; height: 1920px; overflow: hidden; }
      .v {
        width: 1080px; height: 1920px; background: ${c.bg}; color: #fff;
        display: flex; flex-direction: column; align-items: center; text-align: center;
        padding: 150px 56px 210px; justify-content: space-between;
      }
      .pill {
        display: inline-block; padding: 10px 28px; border-radius: 999px;
        background: rgba(255,255,255,0.14); border: 1.5px solid rgba(255,255,255,0.28);
        font-size: 28px; font-weight: 800; color: ${c.accent}; margin-bottom: 24px;
      }
      h1 { font-family: 'MiSansHeavy', sans-serif; font-size: 62px; line-height: 1.22; }
      h1 span { display: block; color: ${c.accent}; margin-top: 8px; }
      .slot {
        width: 992px; height: 744px; border-radius: 28px;
        background: #0B1120; border: 3px solid rgba(255,255,255,0.26);
        box-shadow: 0 32px 72px rgba(0,0,0,0.55);
      }
      .foot {
        background: rgba(255,255,255,0.10); border: 1px solid rgba(255,255,255,0.20);
        padding: 20px 38px; border-radius: 22px; font-size: 30px; font-weight: 700; color: #F8FAFC;
      }
    </style></head><body><div class="v">
      <div>
        <div class="pill">${c.tag}</div>
        <h1>${c.title1}<span>${c.title2}</span></h1>
      </div>
      <div class="slot"></div>
      <div class="foot">${c.foot}</div>
    </div></body></html>`

    await renderHtmlToImage(browser, { html, width: 1080, height: 1920, outPath: bgPng })

    const outMp4 = path.join(DIRS.d03, c.file)
    const filterComplex = [
      `[1:v]fps=30,${c.crop},scale=984:738:flags=lanczos[vid]`,
      "[0:v][vid]overlay=48:618:shortest=1[vout]",
      `[2:a]aloop=loop=-1:size=22050,atrim=0:${c.dur},volume=0.32[clicks]`,
      "[3:a]adelay=5200|5200,volume=0.45[ding1]",
      "[3:a]adelay=11200|11200,volume=0.45[ding2]",
      "[clicks][ding1][ding2]amix=inputs=3:duration=first:dropout_transition=0[aout]",
    ].join(";")

    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-loop", "1", "-t", c.dur, "-i", bgPng,
        "-ss", c.ss, "-t", c.dur, "-i", c.src,
        "-i", keyClickWav,
        "-i", successMp3,
        "-filter_complex", filterComplex,
        "-map", "[vout]",
        "-map", "[aout]",
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "23",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "128k",
        "-movflags", "+faststart",
        outMp4,
      ],
      { stdio: "pipe" },
    )
    const mb = (fs.statSync(outMp4).size / (1024 * 1024)).toFixed(2)
    console.log(`  [MP4] ${path.relative(BUNDLE_DIR, outMp4)} (${mb} MB)`)
  }
}

// ============================================================================
// 6. 渲染 04-私聊追单与合规背书图 5 张 (60% 最新口径 · 无公共无归因二维码防飞单!)
// ============================================================================
async function buildDir04ClosingCards(browser) {
  const advisorFoot = `
    <div style="margin-top:26px;background:#0F172A;color:#F8FAFC;border-radius:22px;padding:22px 30px;display:flex;justify-content:space-between;align-items:center;border:1.5px solid rgba(56,189,248,0.35);">
      <div>
        <div class="heavy" style="font-size:25px;color:#38BDF8;">请点开推荐好友发给您的「专属邀请链接」或专属海报扫码体验</div>
        <div style="font-size:15.5px;color:#94A3B8;margin-top:6px;">新用户注册自动获赠完整体验会员 · 每天免费练 30 分钟 · 北京喵学科技有限公司（京ICP备2026079515号）</div>
      </div>
      <div style="background:#2563EB;color:#fff;padding:12px 22px;border-radius:14px;font-weight:800;font-size:18px;flex-shrink:0;">找好友领专属入口</div>
    </div>
  `

  // 01-会员价格与免费体验一图懂.jpg
  const html01 = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><style>
    ${COMMON_FONTS_CSS}
    html, body { width: 1200px; background: #FAF7F2; color: #1C1917; }
    .p { padding: 54px 58px; }
    .free-bar { background: #ECFDF5; border: 2px solid #10B981; border-radius: 24px; padding: 24px 30px; display: flex; justify-content: space-between; align-items: center; margin-top: 26px; }
    .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 20px; margin-top: 24px; }
    .card { background: #fff; border: 1.5px solid #E7E5E4; border-radius: 24px; padding: 28px; box-shadow: 0 12px 30px rgba(28,25,23,0.05); }
    .card.pop { border: 2.5px solid #2563EB; background: linear-gradient(180deg,#EFF6FF 0%,#FFFFFF 45%); }
    .card.part { border: 2.5px solid #D97706; background: linear-gradient(160deg,#1C1917 0%,#292524 100%); color: #FAF7F2; }
    del { opacity: 0.55; font-size: 20px; margin-left: 6px; }
  </style></head><body><div class="p">
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <div style="display:flex;align-items:center;gap:14px;">
        <img src="${ICON_URL}" style="width:48px;height:48px;border-radius:12px;" />
        <span class="smiley" style="font-size:32px;">喵学未来 · 会员权益与价格一览</span>
      </div>
      <span style="background:#DBEAFE;color:#1D4ED8;padding:8px 18px;border-radius:999px;font-weight:800;font-size:17px;">0 自动续费套路 · 到期即止</span>
    </div>
    <h1 class="heavy" style="font-size:50px;margin-top:22px;line-height:1.18;">先免费练顺手，再按需解锁无限畅学</h1>

    <div class="free-bar">
      <div>
        <div class="heavy" style="font-size:28px;color:#065F46;">✓ 所有注册用户每天免费练 30 分钟（长期有效）</div>
        <div style="font-size:18px;color:#047857;margin-top:6px;">新手机号首次注册再送完整体验会员 · 1,100+ 门课与 3D 场景句图均可直接体验</div>
      </div>
      <span class="heavy" style="background:#10B981;color:#fff;padding:10px 22px;border-radius:999px;font-size:20px;flex-shrink:0;">¥0 零门槛开练</span>
    </div>

    <div class="grid">
      <div class="card">
        <div style="font-size:22px;font-weight:800;">月度会员（灵活尝鲜）</div>
        <div style="margin-top:10px;"><span class="heavy" style="font-size:58px;">¥29</span> <span style="font-size:20px;color:#57534E;">/ 30天</span><del>¥49</del></div>
        <div style="margin-top:14px;font-size:17px;line-height:1.75;color:#44403C;">✓ 全站 1,100+ 门课程不限练习时长<br/>✓ AI 口语对话 30 局/天 + 跟读评分不限次</div>
      </div>
      <div class="card">
        <div style="font-size:22px;font-weight:800;">季度会员（考级冲刺热选）</div>
        <div style="margin-top:10px;"><span class="heavy" style="font-size:58px;">¥79</span> <span style="font-size:20px;color:#57534E;">/ 90天</span><del>¥129</del></div>
        <div style="margin-top:14px;font-size:17px;line-height:1.75;color:#44403C;">✓ 折合每月约 ¥26 · 适合四六级/期末备考冲刺<br/>✓ 享全部畅学版会员权益 · 到期不自动扣款</div>
      </div>
      <div class="card pop">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:22px;font-weight:800;color:#1E40AF;">年度会员（家庭伴学高性价比）</span>
          <span style="background:#2563EB;color:#fff;padding:4px 12px;border-radius:999px;font-size:14px;font-weight:800;">主力推荐</span>
        </div>
        <div style="margin-top:10px;"><span class="heavy" style="font-size:58px;color:#1D4ED8;">¥199</span> <span style="font-size:20px;color:#57534E;">/ 365天</span><del>¥348</del></div>
        <div style="margin-top:14px;font-size:17px;line-height:1.75;color:#1E293B;">✓ <strong>平均每天约 ¥0.55</strong>，覆盖完整两个学期同步课本<br/>✓ 全站课程不限时长 + AI 语法精讲 + 间隔复习闭环</div>
      </div>
      <div class="card part">
        <div style="font-size:22px;font-weight:800;color:#FDE68A;">合伙人版（终身买断）</div>
        <div style="margin-top:10px;"><span class="heavy" style="font-size:58px;color:#FDE68A;">¥699</span> <span style="font-size:20px;color:#FCD34D;">/ 终身有效</span><del style="color:#A8A29E;">¥1999</del></div>
        <div style="margin-top:14px;font-size:17px;line-height:1.75;color:#FEF3C7;">✓ 一次买断终身免续费 + AI 口语提升至 <strong>50 局/天</strong><br/>✓ 附赠透明单级推广权益（60% / 50% / 60% 分成）</div>
      </div>
    </div>
    ${advisorFoot}
  </div></body></html>`
  await renderHtmlToImage(browser, { html: html01, width: 1200, autoHeight: true, outPath: path.join(DIRS.d04, "01-会员价格与免费体验一图懂.jpg"), quality: 90 })

  // 02-全站科学学习闭环长图.jpg
  const html02 = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><style>
    ${COMMON_FONTS_CSS}
    html, body { width: 1200px; background: #F0FDF4; color: #0F172A; }
    .p { padding: 54px 58px; background: linear-gradient(180deg,#ECFDF5 0%,#F8FAFC 100%); }
    .sec { background: #fff; border-radius: 26px; padding: 32px 36px; margin-top: 24px; border: 1.5px solid #D1FAE5; box-shadow: 0 14px 36px rgba(15,23,42,0.05); }
    .pill { display: inline-block; background: #10B981; color: #fff; padding: 6px 16px; border-radius: 999px; font-weight: 800; font-size: 16px; }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: 22px; margin-top: 18px; align-items: center; }
    .shot { width: 100%; height: 270px; object-fit: cover; object-position: center top; border-radius: 18px; border: 1.5px solid #E2E8F0; }
  </style></head><body><div class="p">
    <div style="display:flex;align-items:center;gap:14px;">
      <img src="${ICON_URL}" style="width:50px;height:50px;border-radius:13px;" />
      <div>
        <div class="smiley" style="font-size:32px;color:#065F46;">喵学未来 · 科学输出闭环一图看懂</div>
        <div style="font-size:17px;color:#047857;">为什么「看中文敲英文整句」比孤立背单词有效 10 倍？</div>
      </div>
    </div>

    <div class="sec">
      <span class="pill">01 · 一句话四种练法</span>
      <h2 class="heavy" style="font-size:32px;margin-top:12px;">从零压力拼词块，到盲敲整句与开口跟读</h2>
      <div class="two">
        <img class="shot" src="${SHOT.puzzle3d}" alt="" />
        <img class="shot" src="${SHOT.speaking3d}" alt="" />
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-top:18px;font-size:16.5px;">
        <div style="background:#F8FAFC;padding:16px;border-radius:16px;"><strong>① 词块拼图</strong><br/><span style="color:#475569;">点选词块理清语序，零基础轻松破冰</span></div>
        <div style="background:#F8FAFC;padding:16px;border-radius:16px;"><strong>② 看图听写</strong><br/><span style="color:#475569;">看中文与3D情景图，亲手盲敲英文整句</span></div>
        <div style="background:#F8FAFC;padding:16px;border-radius:16px;"><strong>③ 语法精讲</strong><br/><span style="color:#475569;">逐词音标词性 + 主谓宾句法结构拆解</span></div>
        <div style="background:#F8FAFC;padding:16px;border-radius:16px;"><strong>④ 口语评分</strong><br/><span style="color:#475569;">AI 逐词发音评测，打通听说读写</span></div>
      </div>
    </div>

    <div class="sec">
      <span class="pill" style="background:#2563EB;">02 · 2026 新课标同步 + 1,100+ 门课程矩阵</span>
      <h2 class="heavy" style="font-size:32px;margin-top:12px;">小初高教材单元、48 国际音标、四六级考研雅思一站配齐</h2>
      <div class="two">
        <img class="shot" src="${SHOT.textbook}" alt="" />
        <img class="shot" src="${SHOT.phonetics}" alt="" />
      </div>
    </div>
    ${advisorFoot}
  </div></body></html>`
  await renderHtmlToImage(browser, { html: html02, width: 1200, autoHeight: true, outPath: path.join(DIRS.d04, "02-全站科学学习闭环长图.jpg"), quality: 90 })

  // 03-合伙人权益与60%分佣说明图.jpg (严格最新 60%/50%/60% 口径 + 无公共二维码)
  const html03 = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><style>
    ${COMMON_FONTS_CSS}
    html, body { width: 1200px; background: #071124; color: #F8FAFC; }
    .p { padding: 54px 58px; background: radial-gradient(circle at 80% 10%, #172554 0%, #071124 60%, #040914 100%); }
    .gold { background: linear-gradient(135deg,#FEF08A 0%,#F59E0B 55%,#FDE68A 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
    .box { background: rgba(30,41,59,0.78); border: 1.5px solid rgba(251,191,36,0.45); border-radius: 24px; padding: 28px 32px; margin-top: 24px; }
    .rates { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 24px; }
    .r { background: linear-gradient(180deg,rgba(245,158,11,0.14),rgba(15,23,42,0.92)); border: 1.5px solid rgba(251,191,36,0.5); border-radius: 24px; padding: 28px 22px; text-align: center; }
  </style></head><body><div class="p">
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <div style="display:flex;align-items:center;gap:14px;">
        <img src="${ICON_URL}" style="width:50px;height:50px;border-radius:12px;background:#fff;" />
        <div>
          <div class="heavy" style="font-size:30px;">喵学未来 · 合伙人版权益与分成说明</div>
          <div style="font-size:16px;color:#FBBF24;">终身畅学 VIP 资产 + 透明合规单级分享权益</div>
        </div>
      </div>
      <span style="border:1.5px solid #F59E0B;color:#FDE68A;padding:8px 20px;border-radius:999px;font-weight:800;font-size:17px;">2026-12 最新公开标准</span>
    </div>

    <div class="box" style="display:grid;grid-template-columns:1.25fr 0.75fr;gap:26px;align-items:center;">
      <div>
        <span style="background:rgba(245,158,11,0.2);color:#FDE68A;padding:5px 14px;border-radius:8px;font-size:16px;font-weight:800;">一次买断 · 终身有效 · 仅限单级推广</span>
        <div style="margin-top:14px;display:flex;align-items:baseline;gap:14px;">
          <span class="heavy gold" style="font-size:80px;line-height:1;">¥699</span>
          <del style="font-size:26px;color:#94A3B8;">¥1999</del>
        </div>
        <p style="font-size:19px;line-height:1.65;color:#E2E8F0;margin-top:14px;">
          既是<strong>全站终身畅学 VIP</strong>（1,100+ 门课终身免续费 + AI 口语每天 50 局），同时解锁<strong>专属推广中心、多主题二维码海报与订单分成权益</strong>。好友注册即长期绑定关系。
        </p>
      </div>
      <img src="${ART.gold}" style="width:100%;height:230px;object-fit:cover;border-radius:18px;border:1.5px solid rgba(251,191,36,0.4);" alt="" />
    </div>

    <div class="rates">
      <div class="r">
        <div style="font-size:18px;color:#FDE68A;font-weight:800;">会员卡首单分成</div>
        <div class="heavy gold" style="font-size:70px;line-height:1.1;margin-top:8px;">60%</div>
        <div style="font-size:17px;color:#CBD5E1;margin-top:10px;line-height:1.5;">例：好友首购 ¥199 年卡<br/><strong style="color:#FDE68A;">单笔佣金 ¥119.40</strong></div>
      </div>
      <div class="r">
        <div style="font-size:18px;color:#FDE68A;font-weight:800;">会员卡续费分成</div>
        <div class="heavy gold" style="font-size:70px;line-height:1.1;margin-top:8px;">50%</div>
        <div style="font-size:17px;color:#CBD5E1;margin-top:10px;line-height:1.5;">注册即长期绑定推荐关系<br/><strong style="color:#FDE68A;">后续每次续费均享 50%</strong></div>
      </div>
      <div class="r">
        <div style="font-size:18px;color:#FDE68A;font-weight:800;">合伙人版订单分成</div>
        <div class="heavy gold" style="font-size:70px;line-height:1.1;margin-top:8px;">60%</div>
        <div style="font-size:17px;color:#CBD5E1;margin-top:10px;line-height:1.5;">好友开通 ¥699 合伙人版<br/><strong style="color:#34D399;">单笔佣金 ¥419.40</strong></div>
      </div>
    </div>

    <div style="margin-top:24px;padding:26px 30px;background:rgba(16,185,129,0.16);border:1.5px solid #34D399;border-radius:24px;">
      <div class="heavy" style="font-size:34px;color:#34D399;">0 手续费 · 0 服务费 · 当日结算 · 支付宝即时到账</div>
      <div style="font-size:18px;color:#E2E8F0;margin-top:8px;line-height:1.6;">
        佣金按好友实付净成交金额 × 公开比例实算实发，0 天冷静期，最低 ¥10 即可提现；严格执行<strong>单级推广</strong>（被推荐人再推荐他人，原推荐人不获收益），不做任何固定收益承诺。
      </div>
    </div>
    ${advisorFoot}
  </div></body></html>`
  await renderHtmlToImage(browser, { html: html03, width: 1200, autoHeight: true, outPath: path.join(DIRS.d04, "03-合伙人权益与60%分佣说明图.jpg"), quality: 90 })

  // 04-终身学习与合伙人全案长图.jpg
  const html04 = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><style>
    ${COMMON_FONTS_CSS}
    html, body { width: 1200px; background: #0B1120; color: #F8FAFC; }
    .p { padding: 56px 58px; background: linear-gradient(180deg,#0F172A 0%,#090F20 100%); }
    .sec { background: rgba(30,41,59,0.72); border: 1.5px solid rgba(148,163,184,0.22); border-radius: 26px; padding: 32px 36px; margin-top: 26px; }
    .shot { width: 100%; height: 260px; object-fit: cover; object-position: center top; border-radius: 16px; border: 1.5px solid rgba(255,255,255,0.16); }
  </style></head><body><div class="p">
    <div style="display:flex;align-items:center;gap:16px;">
      <img src="${ICON_URL}" style="width:54px;height:54px;border-radius:14px;background:#fff;" />
      <div>
        <div class="smiley" style="font-size:36px;">喵学未来 · 终身学习与合规分享全案</div>
        <div style="font-size:18px;color:#93C5FD;">硬核 AI 英语输出平台 + 透明单级合伙人权益全览</div>
      </div>
    </div>

    <div class="sec">
      <div class="heavy" style="font-size:32px;color:#38BDF8;">一、为什么学习者留存高、口碑好？</div>
      <p style="font-size:18.5px;color:#CBD5E1;margin-top:10px;line-height:1.6;">
        直击「背了单词写不出整句」痛点：22,500+ 张 3D 场景句图、2026 新课标小初高同步课本、48 国际音标、四六级考研雅思共 1,100+ 门课；支持词块拼图、看图听写、语法拆解、AI 口语评分 4 种练法，每天免费体验 30 分钟。
      </p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:20px;">
        <img class="shot" src="${SHOT.candyKb}" alt="" />
        <img class="shot" src="${SHOT.textbook}" alt="" />
      </div>
    </div>

    <div class="sec" style="border-color:rgba(251,191,36,0.45);">
      <div class="heavy" style="font-size:32px;color:#FDE047;">二、¥699 合伙人版：一份投入，双重长期价值</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:20px;text-align:center;">
        <div style="background:rgba(15,23,42,0.9);padding:24px;border-radius:20px;border:1px solid rgba(251,191,36,0.4);">
          <div style="color:#FDE68A;font-size:18px;font-weight:800;">会员首单分成</div>
          <div class="heavy" style="font-size:60px;color:#FBBF24;margin-top:6px;">60%</div>
          <div style="color:#CBD5E1;font-size:16px;margin-top:6px;">¥199 年卡首单得 ¥119.40</div>
        </div>
        <div style="background:rgba(15,23,42,0.9);padding:24px;border-radius:20px;border:1px solid rgba(251,191,36,0.4);">
          <div style="color:#FDE68A;font-size:18px;font-weight:800;">会员续费分成</div>
          <div class="heavy" style="font-size:60px;color:#FBBF24;margin-top:6px;">50%</div>
          <div style="color:#CBD5E1;font-size:16px;margin-top:6px;">注册绑定，续费长期计佣</div>
        </div>
        <div style="background:rgba(15,23,42,0.9);padding:24px;border-radius:20px;border:1px solid rgba(251,191,36,0.4);">
          <div style="color:#FDE68A;font-size:18px;font-weight:800;">合伙人版分成</div>
          <div class="heavy" style="font-size:60px;color:#34D399;margin-top:6px;">60%</div>
          <div style="color:#CBD5E1;font-size:16px;margin-top:6px;">每单分成 ¥419.40</div>
        </div>
      </div>
      <div style="margin-top:18px;font-size:18px;color:#A7F3D0;font-weight:700;">
        ✓ 0 手续费 · 0 服务费 · 当日结算 · 支付宝即时入账 · 全套无码种草图文视频弹药库与自研直播助播扶持
      </div>
    </div>

    <div class="sec">
      <div class="heavy" style="font-size:30px;color:#6EE7B7;">三、正规企业主体直营 · 证照备案齐全</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:16px;font-size:17px;">
        <div style="background:rgba(15,23,42,0.85);padding:18px;border-radius:16px;"><span style="color:#94A3B8;">运营主体</span><br/><strong style="font-size:19px;">北京喵学科技有限公司</strong></div>
        <div style="background:rgba(15,23,42,0.85);padding:18px;border-radius:16px;"><span style="color:#94A3B8;">统一社会信用代码</span><br/><strong style="font-size:19px;color:#60A5FA;">91110114MAKRU1LX8N</strong></div>
        <div style="background:rgba(15,23,42,0.85);padding:18px;border-radius:16px;"><span style="color:#94A3B8;">工信部 ICP 备案</span><br/><strong style="font-size:19px;color:#34D399;">京ICP备2026079515号</strong></div>
      </div>
    </div>
    ${advisorFoot}
  </div></body></html>`
  await renderHtmlToImage(browser, { html: html04, width: 1200, autoHeight: true, outPath: path.join(DIRS.d04, "04-终身学习与合伙人全案长图.jpg"), quality: 90 })

  // 05-北京喵学科技企业资质与备案背书卡.jpg
  const html05 = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"/><style>
    ${COMMON_FONTS_CSS}
    html, body { width: 1200px; background: #F8FAFC; color: #0F172A; }
    .p { padding: 54px 58px; background: linear-gradient(180deg,#EFF6FF 0%,#F8FAFC 100%); }
    .card { background: #fff; border-radius: 26px; padding: 34px 38px; margin-top: 24px; border: 1.5px solid #BFDBFE; box-shadow: 0 16px 40px rgba(30,58,138,0.07); }
    .row { display: flex; justify-content: space-between; padding: 16px 0; border-bottom: 1px solid #E2E8F0; font-size: 20px; }
    .row:last-child { border-bottom: none; }
  </style></head><body><div class="p">
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <div style="display:flex;align-items:center;gap:14px;">
        <img src="${ICON_URL}" style="width:50px;height:50px;border-radius:13px;" />
        <span class="smiley" style="font-size:32px;color:#1E3A8A;">喵学未来 · 企业资质与合规保障背书</span>
      </div>
      <span style="background:#1D4ED8;color:#fff;padding:8px 20px;border-radius:999px;font-weight:800;font-size:17px;">公开透明 · 官方可查</span>
    </div>
    <div class="card">
      <div style="display:grid;grid-template-columns:1.15fr 0.85fr;gap:28px;align-items:center;">
        <div>
          <div class="row"><span style="color:#64748B;">产品品牌</span><strong>喵学未来</strong></div>
          <div class="row"><span style="color:#64748B;">运营主体</span><strong>北京喵学科技有限公司</strong></div>
          <div class="row"><span style="color:#64748B;">统一社会信用代码</span><strong style="color:#1D4ED8;">91110114MAKRU1LX8N</strong></div>
          <div class="row"><span style="color:#64748B;">注册资本</span><strong>100 万元人民币</strong></div>
          <div class="row"><span style="color:#64748B;">ICP 备案号</span><strong style="color:#059669;">京ICP备2026079515号</strong></div>
          <div class="row"><span style="color:#64748B;">支付与结算通道</span><strong>微信支付 / 支付宝官方商户通道</strong></div>
        </div>
        <img src="${SHOT.companyCard}" style="width:100%;border-radius:18px;border:1.5px solid #E2E8F0;box-shadow:0 12px 28px rgba(15,23,42,0.08);" alt="" />
      </div>
    </div>
    ${advisorFoot}
  </div></body></html>`
  await renderHtmlToImage(browser, { html: html05, width: 1200, autoHeight: true, outPath: path.join(DIRS.d04, "05-北京喵学科技企业资质与备案背书卡.jpg"), quality: 90 })
}

// ============================================================================
// 7. 使用 Python zipfile 生成跨平台 UTF-8 无乱码 ZIP 包
// ============================================================================
function buildUtf8Zip() {
  const zipPath = path.join(PACK_ROOT, "miaoxue-partner-pack-2026-12.zip")
  fs.rmSync(zipPath, { force: true })

  const pyScript = `
import os, sys, zipfile

pack_root = sys.argv[1]
bundle_name = sys.argv[2]
zip_path = sys.argv[3]
bundle_dir = os.path.join(pack_root, bundle_name)

with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for root, dirs, files in os.walk(bundle_dir):
        dirs.sort()
        files.sort()
        for f in files:
            if f.startswith('.'):
                continue
            full_path = os.path.join(root, f)
            arcname = os.path.relpath(full_path, pack_root)
            zf.write(full_path, arcname)
print("ZIP_CREATED", os.path.getsize(zip_path))
`
  const out = execFileSync("python3", ["-c", pyScript, PACK_ROOT, BUNDLE_NAME, zipPath], {
    encoding: "utf8",
  }).trim()
  const bytes = Number(out.split(" ")[1] || 0)
  const mb = (bytes / (1024 * 1024)).toFixed(2)
  console.log(`\n=== 打包完成: ${zipPath} (${mb} MB) ===`)
}

function buildDouyinReadyVideo() {
  console.log("\n=== 合成 03-【成品直发】抖音竖屏配音字幕宣传片与封面 ===")
  execFileSync("python3", [path.join(ROOT, "scripts/partner-pack/build-douyin-ready-video.py")], {
    stdio: "inherit",
    env: { ...process.env, PYTHONPATH: path.join(ROOT, "promo-remotion/.pylib") },
  })
}

async function main() {
  console.log("=== 开始构建喵学未来 2026-12 合伙人全渠道宣传素材包 ===")
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true })
  try {
    await buildPdfDocs(browser)
    await buildDir00SopImage(browser)
    await buildDir01WechatCards(browser)
    await buildDir02XiaohongshuSets(browser)
    await buildDir03VerticalClips(browser)
    await buildDir04ClosingCards(browser)
  } finally {
    await browser.close()
  }
  buildDouyinReadyVideo()
  buildUtf8Zip()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
