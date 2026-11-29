import { randomUUID } from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { createSession, COOKIE_NAME, DEV_SESSION_PREFIX } from "@/lib/auth/session"
import { getUserById, getUserByWechatUnionid } from "@/lib/auth/user"
import { encrypt } from "@/lib/crypto"
import { generateUniqueInviteCode } from "@/lib/subscription"
import { trialGrantFields } from "@/lib/trial"
import { INVITE_REGISTER_DAYS } from "@/lib/invite-rules"
import { detectSelfReferral } from "@/lib/referral-guard"
import { requestSignupContext, signupFields } from "@/lib/signup-source"
import { FIRST_TOUCH_COOKIE, parseFirstTouch } from "@/lib/first-touch"
import { recordServerEvent, visitorIdFromRequest } from "@/lib/analytics-server"
import { needsPhoneBinding } from "@/lib/phone-gate"
import { requestOriginOrSite } from "@/lib/request-origin"
import {
  exchangeCodeForAccessToken,
  getUserInfo,
  checkUserSubscribe,
  type WechatUserInfo,
  type WechatTokenResponse,
  type WechatFlowType,
} from "@/lib/wechat"

/**
 * 回调之后跳转的 origin。
 *
 * 必须和生成 `redirect_uri` 时用的是同一个域名：session cookie 是 host-only，
 * 在 miaoxueshe.cn 授权成功却 302 到 typenow.cn，浏览器看起来就是「登录没成功」。
 * 旧实现优先读 env，正好会在双域名场景下制造这个问题 —— 改为一律看本次请求
 * （白名单与回落在 lib/request-origin.ts），env 只在解析不出 Host 时兜底。
 */
function siteOrigin(request: NextRequest): string {
  return requestOriginOrSite(request)
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const code = searchParams.get("code")
  const state = searchParams.get("state")
  const errorParam = searchParams.get("error")

  const loginUrl = new URL("/login", siteOrigin(request))

  if (errorParam) {
    loginUrl.searchParams.set("error", "wechat_denied")
    return NextResponse.redirect(loginUrl)
  }

  if (!code || !state) {
    loginUrl.searchParams.set("error", "invalid_callback")
    return NextResponse.redirect(loginUrl)
  }

  // Dev mode: mock WeChat login or bind
  // 必须限定 development：此分支位于下方 CSRF state 校验之前，
  // 若在生产生效，匿名请求 `?code=dev_mock&state=x` 即可直接获得登录会话。
  if (process.env.NODE_ENV === "development" && code === "dev_mock") {
    const isBind = state.startsWith("bind_") ||
      !!request.cookies.get("wechat_bind_intent")?.value
    if (isBind) return handleDevBind(request)
    return handleDevLogin(request)
  }

  // Determine flow: login vs bind
  const isBindFlow = state.startsWith("bind_") &&
    request.cookies.get("wechat_bind_intent")?.value

  // Determine OAuth platform from state prefix
  const effectiveState = state.replace(/^bind_/, "")
  const flowType: WechatFlowType = effectiveState.startsWith("oa_") ? "oa" : "open"

  // Verify CSRF state (login uses wechat_oauth_state, bind uses wechat_bind_state)
  const cookieName = isBindFlow ? "wechat_bind_state" : "wechat_oauth_state"
  const cookieState = request.cookies.get(cookieName)?.value
  if (!cookieState || cookieState !== state) {
    const errorKey = isBindFlow ? "bind_error" : "error"
    const errorVal = isBindFlow ? "csrf_mismatch" : "csrf_mismatch"
    const redirectUrl = isBindFlow
      ? new URL("/home/settings", siteOrigin(request))
      : loginUrl
    redirectUrl.searchParams.set(errorKey, errorVal)
    const res = NextResponse.redirect(redirectUrl)
    res.cookies.set("wechat_oauth_state", "", { maxAge: 0, path: "/" })
    res.cookies.set("wechat_bind_state", "", { maxAge: 0, path: "/" })
    res.cookies.set("wechat_bind_intent", "", { maxAge: 0, path: "/" })
    return res
  }

  try {
    const tokenData = await exchangeCodeForAccessToken(code, flowType)
    const userInfo = await getUserInfo(tokenData.access_token, tokenData.openid)

    if (isBindFlow) {
      return handleWechatBind(tokenData, userInfo, request)
    }

    // Check if user follows the Official Account (OA flow only, non-blocking)
    let isOAUserSubscribed = true
    if (flowType === "oa") {
      isOAUserSubscribed = await checkUserSubscribe(userInfo.openid)
    }

    const redirectRes = await upsertWeChatUser(
      tokenData,
      userInfo,
      request,
      isOAUserSubscribed,
      flowType,
    )
    redirectRes.cookies.set("wechat_oauth_state", "", { maxAge: 0, path: "/" })
    return redirectRes
  } catch (err) {
    const message = err instanceof Error ? err.message : "登录失败"
    if (isBindFlow) {
      const settingsUrl = new URL("/home/settings", siteOrigin(request))
      settingsUrl.searchParams.set("bind_error", message)
      const res = NextResponse.redirect(settingsUrl)
      res.cookies.set("wechat_bind_state", "", { maxAge: 0, path: "/" })
      res.cookies.set("wechat_bind_intent", "", { maxAge: 0, path: "/" })
      return res
    }

    const errorMap: Record<string, string> = {
      "微信授权码无效": "wechat_invalid_code",
      "微信授权码已被使用": "code_used",
      "微信授权码已过期": "code_expired",
      "微信服务连接失败": "network_error",
    }
    loginUrl.searchParams.set("error", errorMap[message] || "server_error")
    const res = NextResponse.redirect(loginUrl)
    res.cookies.set("wechat_oauth_state", "", { maxAge: 0, path: "/" })
    return res
  }
}

async function upsertWeChatUser(
  tokenData: WechatTokenResponse,
  wechatUser: WechatUserInfo,
  request: NextRequest,
  isSubscribed = true,
  // 注册来源要区分「微信内授权」与「开放平台扫码」：两者的转化率差很多，
  // 而这个信息只存在于调用方（state 前缀决定 flow），必须显式传进来
  flowType: WechatFlowType = "open"
): Promise<NextResponse> {
  const loginUrl = new URL("/login", siteOrigin(request))

  if (!db) {
    loginUrl.searchParams.set("error", "server_error")
    return NextResponse.redirect(loginUrl)
  }

  const tokenExpiresAt = new Date(Date.now() + tokenData.expires_in * 1000)

  // 1. Look up by wechatOpenid
  let [user] = await db
    .select()
    .from(users)
    .where(eq(users.wechatOpenid, wechatUser.openid))
    .limit(1)

  // 2. If not found by openid, try unionid for cross-platform association
  if (!user && wechatUser.unionid) {
    const [unionidUser] = await db
      .select()
      .from(users)
      .where(eq(users.wechatUnionid, wechatUser.unionid))
      .limit(1)
    user = unionidUser
  }

  let isNewUser = false

  if (user) {
    // Update existing user
    await db
      .update(users)
      .set({
        name: user.name ?? wechatUser.nickname,
        avatar: wechatUser.headimgurl || user.avatar,
        wechatOpenid: wechatUser.openid,
        wechatOpenidAppId: flowType === "oa" ? process.env.WECHAT_OA_APP_ID : process.env.WECHAT_APP_ID,
        // 不能写成 unionid || null：公众号没绑开放平台（或本次授权没返回 unionid）
        // 时会把库里已有的 unionid 覆盖掉，而 unionid 是跨 appid 认人的唯一凭据。
        wechatUnionid: wechatUser.unionid || user.wechatUnionid || null,
        wechatAccessToken: tokenData.access_token,
        wechatRefreshToken: encrypt(tokenData.refresh_token),
        wechatTokenExpiresAt: tokenExpiresAt,
      })
      .where(eq(users.id, user.id))
  } else {
    // Create new user
    isNewUser = true
    const refCode = request.cookies.get("ref_code")?.value
    let referredBy: string | null = null
    if (refCode) {
      const [partner] = await db
        .select({ id: users.id, phone: users.phone, wechatOpenid: users.wechatOpenid })
        .from(users)
        .where(eq(users.inviteCode, refCode.toUpperCase()))
        .limit(1)
      // 自我邀请防护（硬身份）：邀请人的微信就是这个新账号本人 → 不建立归因。
      // 正常流程里 openid 不会同时属于两个账号，这里是异常兜底。
      const selfHit = partner
        ? detectSelfReferral(
            { userId: partner.id, phone: partner.phone, wechatOpenid: partner.wechatOpenid },
            { wechatOpenid: wechatUser.openid },
          )
        : null
      if (selfHit) {
        console.warn("[invite] 疑似自我邀请，已跳过归因:", selfHit)
      } else {
        referredBy = partner?.id ?? null
      }
    }
    const id = randomUUID()
    // 来源：OA 内授权（微信内置浏览器自动跳转 snsapi_userinfo）与开放平台扫码
    // 是两条不同的入口，报表里要分得开 —— 它们的转化率差异很大。
    // sns/userinfo 不返回 subscribe_scene，所以这里只有渠道 + 这次请求的
    // 首触/Referer/UA/IP。
    const signup = signupFields({
      channel: flowType === "oa" ? "wechat_oa_oauth" : "wechat_open_qr",
      firstTouch: parseFirstTouch(request.cookies.get(FIRST_TOUCH_COOKIE)?.value),
      request: requestSignupContext(request),
    })
    await db.insert(users).values({
      id,
      wechatOpenid: wechatUser.openid,
      wechatOpenidAppId: flowType === "oa" ? process.env.WECHAT_OA_APP_ID : process.env.WECHAT_APP_ID,
      wechatUnionid: wechatUser.unionid || null,
      name: wechatUser.nickname || `微信用户${Math.floor(1000 + Math.random() * 9000)}`,
      avatar: wechatUser.headimgurl,
      referredBy,
      // 绑定时刻：注册时自动归因，与 createdAt 同刻（补绑见 /api/invite/bind）。
      referredAt: referredBy ? new Date() : null,
      wechatAccessToken: tokenData.access_token,
      wechatRefreshToken: encrypt(tokenData.refresh_token),
      wechatTokenExpiresAt: tokenExpiresAt,
      // 5 位数字空间小（10 万），必须查库避开已占用的码，否则唯一索引会打挂注册。
      inviteCode: await generateUniqueInviteCode(),
      signupChannel: signup.signupChannel,
      signupSource: signup.signupSource as never,
      // 未受邀不送会员，由 /api/trial/claim 主动领取；受邀注册即自动领取。
      // 见 db/migrations/00012_trial_claim.sql
      ...(referredBy ? trialGrantFields(new Date(), INVITE_REGISTER_DAYS) : {}),
    })

    await recordServerEvent({
      event: "register_success",
      userId: id,
      properties: { channel: signup.signupChannel, referred: Boolean(referredBy) },
      pageUrl: "/login",
      // 微信 OAuth 回调是**用户浏览器**的顶层跳转（SameSite=Lax 下 cookie 照常带上），
      // 所以这里读得到注册前那几次匿名浏览用的同一个 visitor（见 lib/visitor.ts）
      visitorId: visitorIdFromRequest(request),
    })
    const [newUser] = await db.select().from(users).where(eq(users.id, id)).limit(1)
    user = newUser

    if (referredBy) {
      const { awardInviteRegister } = await import("@/lib/auth/invite")
      await awardInviteRegister(referredBy, id).catch(() => null)
    }
  }

  await createSession(user.id)

  // 微信登录成功的事件（服务端写，理由见 oa-check 里同一处注释：
  // 前端 trackLoginSuccess 只在手机号登录里调用，微信这条路此前一条都没有）。
  await recordServerEvent({
    event: "login_success",
    userId: user.id,
    properties: { method: "wechat", channel: "wechat_oauth", isNewUser },
    pageUrl: "/login",
    visitorId: visitorIdFromRequest(request),
  })

  const homeUrl = new URL("/home", siteOrigin(request))
  homeUrl.searchParams.set("login_success", "wechat")
  if (isNewUser) {
    homeUrl.searchParams.set("new_user", "1")
  }
  if (!isSubscribed) {
    homeUrl.searchParams.set("follow_oa", "0")
  }

  /**
   * 没绑手机号 → **硬闸**送 /bind-phone（2026-11 用户决定，取代 10-26 的软引导）。
   *
   * 三次沿革都留在这条注释里，因为它被改过三次、每次都有明确的数据理由：
   *   1. 2026-10-24 送 `/login?bind=1`：人扫完码被丢回登录页，看到又一张手机号
   *      表单，没有"已经登上"的确定感 → 生产数据里两个扫码用户当场改用手机号
   *      重新注册，一次扫码产出两个账号（9eec663a→6b07d5f7、d7447ecb→b19074cc）。
   *   2. 2026-10-26 改成软引导（`?bind_prompt=1` + 可跳过弹窗）：拦不住东西。
   *   3. 现在：独立页 /bind-phone，第一屏就写「微信登录成功」，页面只有一件事可做。
   *
   * 关键点：`next` 带着完整的 /home 地址（含 login_success / new_user / follow_oa），
   * 绑完直接落回去 —— 「登录成功」的反馈与新人引导不会因为中间插了一步而丢掉。
   * 这正是第 1 版失败的地方：它把人送去了一个**没有这些参数**的登录页。
   */
  if (needsPhoneBinding({ phone: user.phone })) {
    const bindUrl = new URL("/bind-phone", siteOrigin(request))
    bindUrl.searchParams.set("next", homeUrl.pathname + homeUrl.search)
    return NextResponse.redirect(bindUrl)
  }

  return NextResponse.redirect(homeUrl)
}

async function handleWechatBind(
  tokenData: WechatTokenResponse,
  wechatUser: WechatUserInfo,
  request: NextRequest
): Promise<NextResponse> {
  /**
   * 静默授权（/api/auth/wechat/silent-bind）与设置页手动绑定共用这条分支，
   * 差别只在两个 cookie：
   *   · `wechat_bind_next`：绑完回哪。静默授权是从收银台被送走的，必须送回收银台，
   *     丢去设置页等于让人重新找一遍付款入口；
   *   · `wechat_bind_silent`：本次是 snsapi_base，拿不到昵称头像，
   *     于是不能拿空 profile 去覆盖用户已有的昵称头像。
   */
  const nextCookie = request.cookies.get("wechat_bind_next")?.value
  const silentBind = request.cookies.get("wechat_bind_silent")?.value === "1"
  const nextPath =
    nextCookie && nextCookie.startsWith("/") && !nextCookie.startsWith("//") && nextCookie.length <= 300
      ? nextCookie
      : "/home/settings"
  const settingsUrl = new URL(nextPath, siteOrigin(request))
  const clearCookies = (res: NextResponse) => {
    res.cookies.set("wechat_bind_state", "", { maxAge: 0, path: "/" })
    res.cookies.set("wechat_bind_intent", "", { maxAge: 0, path: "/" })
    res.cookies.set("wechat_bind_silent", "", { maxAge: 0, path: "/" })
    res.cookies.set("wechat_bind_next", "", { maxAge: 0, path: "/" })
    return res
  }

  if (!db) {
    settingsUrl.searchParams.set("bind_error", "server_error")
    return clearCookies(NextResponse.redirect(settingsUrl))
  }

  const sessionCookie = request.cookies.get("typenow_session")?.value
  if (!sessionCookie) {
    settingsUrl.searchParams.set("bind_error", "not_logged_in")
    return clearCookies(NextResponse.redirect(settingsUrl))
  }

  // Get current user from session
  const { getSession } = await import("@/lib/auth/session")
  const session = await getSession()
  if (!session) {
    settingsUrl.searchParams.set("bind_error", "not_logged_in")
    return clearCookies(NextResponse.redirect(settingsUrl))
  }

  const currentUser = await getUserById(session.userId)
  if (!currentUser) {
    settingsUrl.searchParams.set("bind_error", "not_logged_in")
    return clearCookies(NextResponse.redirect(settingsUrl))
  }

  // Check if this openid is already bound to another user
  const [existingByOpenid] = await db
    .select()
    .from(users)
    .where(eq(users.wechatOpenid, wechatUser.openid))
    .limit(1)

  if (existingByOpenid && existingByOpenid.id !== session.userId) {
    settingsUrl.searchParams.set("bind_error", "wechat_already_bound")
    return clearCookies(NextResponse.redirect(settingsUrl))
  }

  // Check if current user already has a different WeChat bound
  if (currentUser.wechatOpenid && currentUser.wechatOpenid !== wechatUser.openid) {
    settingsUrl.searchParams.set("bind_error", "already_has_wechat")
    return clearCookies(NextResponse.redirect(settingsUrl))
  }

  // Bind WeChat to current user
  const tokenExpiresAt = new Date(Date.now() + tokenData.expires_in * 1000)
  await db
    .update(users)
    .set({
      wechatOpenid: wechatUser.openid,
      wechatOpenidAppId: process.env.WECHAT_OA_APP_ID,
      // 同上：本次授权没返回 unionid 时，不能把库里已有的抹成 NULL
      wechatUnionid: wechatUser.unionid || currentUser.wechatUnionid || null,
      // snsapi_base 不返回昵称头像，静默授权时保留用户现有的资料不动
      ...(silentBind
        ? {}
        : {
            name: currentUser.name ?? wechatUser.nickname,
            avatar: wechatUser.headimgurl || currentUser.avatar,
          }),
      wechatAccessToken: tokenData.access_token,
      wechatRefreshToken: encrypt(tokenData.refresh_token),
      wechatTokenExpiresAt: tokenExpiresAt,
    })
    .where(eq(users.id, session.userId))

  // 静默授权是收银台中途的一步，不该在回来的地址上留「绑定成功」这类提示参数
  if (!silentBind) settingsUrl.searchParams.set("bind_success", "wechat")
  return clearCookies(NextResponse.redirect(settingsUrl))
}

async function handleDevLogin(request: NextRequest): Promise<NextResponse> {
  const homeUrl = new URL("/home", siteOrigin(request))

  // 开发态一律发**旁路 cookie**（dev:<userId>），不走 createSession 发真会话。
  // /home 的软引导判定只在 isDevBypassSession() 为真时跳过绑定提示，而它认的是
  // cookie 的 `dev:` 前缀。开发态账号不保证有手机号（dev_qrcode_login、
  // dev_oa_user 都没有），发真会话就会每次进站都挨一遍绑定引导弹窗。
  const withDevSession = (res: NextResponse, userId: string) => {
    res.cookies.set(COOKIE_NAME, `${DEV_SESSION_PREFIX}${userId}`, {
      httpOnly: true,
      // 恒为 false：本函数只被 development 分支调用（见 GET 里的 code === "dev_mock" 判定）
      secure: false,
      sameSite: "lax",
      expires: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      path: "/",
    })
    return res
  }

  const devOpenid = "dev_wechat_user"

  if (!db) {
    // No DB at all — use cookie-only session
    return withDevSession(NextResponse.redirect(homeUrl), devOpenid)
  }

  try {
    let [user] = await db
      .select()
      .from(users)
      .where(eq(users.wechatOpenid, devOpenid))
      .limit(1)

    if (!user) {
      const id = randomUUID()
      await db.insert(users).values({ id, wechatOpenid: devOpenid, name: "微信开发用户" })
      const [newUser] = await db.select().from(users).where(eq(users.id, id)).limit(1)
      user = newUser
    }

    return withDevSession(NextResponse.redirect(homeUrl), user.id)
  } catch {
    // DB connection failed — use cookie-only session.
    // 此时拿不到真实 id，退回固定 openid：getSession 只按前缀放行，
    // 具体 user 查不到会让页面当作未登录处理，但至少不会被绑定闸门拦住。
    return withDevSession(NextResponse.redirect(homeUrl), devOpenid)
  }
}

async function handleDevBind(request: NextRequest): Promise<NextResponse> {
  const settingsUrl = new URL("/home/settings", siteOrigin(request))

  if (!db) {
    settingsUrl.searchParams.set("bind_error", "server_error")
    return clearBindCookies(NextResponse.redirect(settingsUrl))
  }

  const { getSession } = await import("@/lib/auth/session")
  const session = await getSession()
  if (!session) {
    settingsUrl.searchParams.set("bind_error", "not_logged_in")
    return clearBindCookies(NextResponse.redirect(settingsUrl))
  }

  await db
    .update(users)
    .set({ wechatOpenid: "dev_wechat_user", wechatUnionid: "dev_wechat_unionid" })
    .where(eq(users.id, session.userId))

  settingsUrl.searchParams.set("bind_success", "wechat")
  return clearBindCookies(NextResponse.redirect(settingsUrl))
}

function clearBindCookies(res: NextResponse): NextResponse {
  res.cookies.set("wechat_bind_state", "", { maxAge: 0, path: "/" })
  res.cookies.set("wechat_bind_intent", "", { maxAge: 0, path: "/" })
  return res
}
