import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 部署链路的「代码来源」契约。
 *
 * 用户要求：「生产环境也拉取 gitee 的代码」。
 *
 * 原来两处都写死了 GitHub：
 *   · `deploy.sh` 里 `git pull --ff-only origin main`
 *   · `webhook-server.js` 只认 `refs/heads/main`、只校验 GitHub 的 HMAC 签名
 * 只改一处会造成最隐蔽的那种故障：**推送到了、webhook 也回了 200，但生产一直
 * 停在旧版本**（或者反过来，webhook 拒收、deploy 手动跑却能成功）。
 * 所以这里把两个文件的关键口径一起锁住。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

describe("deploy.sh：从 Gitee 拉取", () => {
  const sh = read("deploy.sh")

  it("默认远端是 gitee、分支是 master（不再是 origin/main）", () => {
    expect(sh).toContain('DEPLOY_REMOTE="${DEPLOY_REMOTE:-gitee}"')
    expect(sh).toContain('DEPLOY_BRANCH="${DEPLOY_BRANCH:-master}"')
    expect(sh).toContain('git pull --ff-only "$DEPLOY_REMOTE" "$DEPLOY_BRANCH"')
  })

  it("不再有写死的 origin main 拉取（注释里说明历史来源不算）", () => {
    // 脚本里用注释解释"原先是 origin main"是必要的背景，只看真正的命令
    const commands = sh
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("#"))
      .join("\n")
    expect(commands).not.toContain("git pull --ff-only origin main")
  })

  it("远端缺失时自动添加，首次切换不必人工登服务器", () => {
    expect(sh).toContain('git remote get-url "$DEPLOY_REMOTE"')
    expect(sh).toContain('git remote add "$DEPLOY_REMOTE" "$GITEE_URL"')
    expect(sh).toContain("https://gitee.com/chen_yshuai/type-now.git")
  })

  it("保留拉取重试（网络抖动不能静默漏发一次）", () => {
    expect(sh).toMatch(/for attempt in 1 2 3 4 5; do/)
    expect(sh).toContain("连续 5 次拉取均失败")
  })

  it("仍要求以 admin 用户运行（root 的 pm2 空间是空的）", () => {
    expect(sh).toContain('EXPECTED_USER="admin"')
  })
})

describe("webhook-server.js：接受 Gitee 的推送", () => {
  const js = read("webhook-server.js")

  it("支持 Gitee 的 X-Gitee-Token（Gitee 不发 HMAC 签名）", () => {
    expect(js).toContain('req.headers["x-gitee-token"]')
    expect(js).toContain("GITEE_WEBHOOK_TOKEN")
    // 比对必须是常量时间，不能 ===
    expect(js).toContain("timingSafeEqual")
    expect(js).toContain("timingSafeEqualStr")
  })

  it("默认只部署 master 分支，且分支可配", () => {
    expect(js).toContain('process.env.DEPLOY_BRANCH || "master"')
    expect(js).toContain("refs/heads/${DEPLOY_BRANCH}")
    expect(js).not.toContain('"refs/heads/main"')
  })

  it("认 Gitee 的事件头（Push Hook / Test Hook），GitHub 语义仍保留", () => {
    expect(js).toContain('req.headers["x-gitee-event"]')
    expect(js).toContain('event === "push hook"')
    expect(js).toContain('event === "test hook"')
    expect(js).toContain('req.headers["x-github-event"]')
  })

  it("两个密钥都没配时 fail-closed（否则谁都能触发生产构建）", () => {
    expect(js).toContain("if (!SECRET && !GITEE_TOKEN)")
    expect(js).toContain("已拒绝所有请求（fail-closed）")
  })

  it(".env.webhook.example 说明了 Gitee 的配置方式", () => {
    const env = read(".env.webhook.example")
    expect(env).toContain("GITEE_WEBHOOK_TOKEN")
    expect(env).toContain("DEPLOY_BRANCH=master")
    expect(env).toContain("X-Gitee-Token")
  })
})

describe("deploy.sh 自身被本次推送修改时必须重入", () => {
  const sh = read("deploy.sh")

  it("同步后比较自身校验和，变了就 exec 新版本", () => {
    // bash 边读边执行：脚本被 git reset 换成新内容后，进程仍按旧字节偏移继续，
    // 新增的步骤于是静默不生效（2026-10-17 order-sweep crontab 就是这么漏装的）
    expect(sh).toContain("SELF_SUM_START")
    expect(sh).toContain("sha256sum")
    expect(sh).toContain('DEPLOY_REEXEC=1 exec "$0"')
  })

  it("用 DEPLOY_REEXEC 防环（重入后不再比较）", () => {
    expect(sh).toContain('if [ -z "${DEPLOY_REEXEC:-}" ]')
  })
})
