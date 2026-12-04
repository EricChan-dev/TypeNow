# 阿里云资源与连接信息汇总（TypeNow / 码上英语 / 喵学社）

> 整理时间：2026-12-03。来源是代码（`src/`、`scripts/`）、`.env.local` 的变量名，以及 [ops-miaoxueshe.md](ops-miaoxueshe.md)、[deployment.md](deployment.md)、[configuration.md](configuration.md)。
> **本文不写任何密钥明文**。AK 只写前缀，用来区分是哪一把。
> AI 模型部分（百炼 / DashScope）见 [ai-models.md](ai-models.md)，这里只简单带过。

## 0. 两个阿里云账号（主体）

| | **新主体** | **旧主体** |
|---|---|---|
| 账号 ID | `1338393862757328` | `1022612789250166` |
| 主体 / 备案 | 北京喵学科技，**京ICP备2026079515号**（2026-11-16 通过） | 太原森遥网络（喵学社），`typenow.cn` 的备案 |
| 站点 | `miaoxueshe.cn` | `typenow.cn`（老站，仍在线） |
| RAM 用户 | `power-application-user`（有 ECS `RunCommand` 权限） | 有一把 RAM AK，前缀 `LTAI5tAcQ9…` |

> 判断某个功能坏了该去哪个控制台查，先看下面第 1 节的归属表。

---

## 1. 资源归属总表

| 资源 | 主体 | 标识 / 地址 | 现状 |
|---|---|---|---|
| ECS（新站） | 新 | `i-bp14a121gsl72wr4vimj`，`ecs.e-c1m1.large` 2C2G，cn-hangzhou，公网 **121.41.207.136**，2027-11-06 到期 | 线上 |
| 轻量服务器（老站） | 旧 | **116.62.228.244**（`root@typenow.cn`），约 3.6G | 跑 typenow.cn 老版本 |
| 安全组 | 新 | `sg-bp12827z7ikg1kez8uje`：只开 22 / 80 / 443 + ICMP | |
| 域名 + 云解析 | 新 | `miaoxueshe.cn`，NS `dns21/dns22.hichina.com`；`@`、`www` A 记录 → 121.41.207.136；`cdn` CNAME → `cdn.miaoxueshe.cn.w.kunlunaq.com` | |
| 域名 + 云解析 | 旧 | `typenow.cn`（还有子域 `cdn.`、`qcdn.`） | 保留，已发出去的推广链接和二维码都指向它 |
| OSS 桶 | 新 | **`miaoxueshe-covers`**，cn-hangzhou，约 3.2 万对象 / 2.1 GB | 已关闭「阻止公共访问」，并加了桶策略允许匿名 `oss:GetObject` |
| OSS 桶 | 旧 | **`typenow-covers`**（公共读） | **代码和脚本默认还在读写这个桶** |
| CDN | 新 | **`cdn.miaoxueshe.cn`** → 回源 `miaoxueshe-covers`；HTTPS 证书来自 Let's Encrypt，到 2027-02-14，`CertId=28546589` | online，但新桶里缺 `words-v2/`、`sentences-v2/`、`phonetics/`，见第 3 节 |
| CDN | 旧 | **`cdn.typenow.cn`** → 回源 `typenow-covers` | **当前站点素材实际走这个** |
| 短信 | 新 | 签名「北京喵学科技」，验证码模板 `SMS_339370190` | 已在生产使用 |
| 短信 | 旧 | 签名「喵学社 / 太原森遥网络」，模板 `SMS_333966718`（验证码）、`SMS_506090103`、`SMS_512530543`（通知） | 已停用 |
| 百炼 / DashScope | 待确认 | `DASHSCOPE_API_KEY`、`BAILIAN_KEY` | 不确定 Key 属于哪个主体（额度和账单跟着主体走） |
| 数字证书 CAS | 新 | `scripts/tmp-aliyun-cas.mts` | 免费 DV 证书额度没领，所以改用 acme.sh |

---

## 2. AccessKey 与环境变量

### 2.1 本机 `.env.local` 里的 AK

| 变量 | AK 前缀 | 谁在读 | 备注 |
|---|---|---|---|
| `ALIYUN_ACCESS_KEY_ID` / `_SECRET` | `LTAI5tAcQ9…` | **所有 OSS 上传、CDN 刷新、alidns、CAS 脚本** | 前缀和 ops 手册 §11.1 记的「旧主体 RAM AK」一样，和脚本默认用旧桶 `typenow-covers` 也对得上 |
| `ALIYUN_ACCESS_KEY_ID2` / `_SECRET2` | `LTAI5tAdBV…` | **代码里没有读** | configuration.md 已标为废弃 |
| `AccessKeyID` / `AccessKeySecret`（没加前缀） | `LTAI5t5ihk…` | **代码里没有读** | 来源不明，可能是新主体的 AK，待确认 |
| `ALIYUN_SMS_*` | — | `src/lib/aliyun-sms.ts` | **本机没有**，只配在服务器上 |

> [!WARNING]
> 本机只有一把 AK 真的被代码用到，而且它看起来属于**旧主体**。要往新桶 `miaoxueshe-covers` 写东西，需要换成新主体的 AK，同时设 `OSS_BUCKET=miaoxueshe-covers`。
> 建议在控制台核实 `LTAI5t5ihk…` 属于哪个账号。如果它是新主体的，就改名成规范变量名；三把里不再使用的，直接在控制台禁用。

### 2.2 服务器环境变量

- 真实文件：`/home/admin/typenow.env`（权限 600）。应用目录里的 `.env.production` 只是指向它的软链
- 改完执行 `pm2 restart typenow --update-env`。服务端变量运行时读取，不需要重新 build
- `NEXT_PUBLIC_*` 是**构建时写进产物的**，只能在本机改 `.env.local` 后重新 build，改服务器上的 env 没有用

### 2.3 阿里云相关变量全表

| 变量 | 默认值 | 用途 |
|---|---|---|
| `ALIYUN_ACCESS_KEY_ID` / `_SECRET` | — | OSS / CDN / DNS / CAS 脚本；短信发验证码时的兜底 AK |
| `ALIYUN_SMS_ACCESS_KEY_ID` / `_SECRET` | 回落到上面那把 | 短信验证码（优先用这把） |
| `ALIYUN_SMS_SIGN_NAME` / `ALIYUN_SMS_TEMPLATE_CODE` | — | 生产：`北京喵学科技` / `SMS_339370190` |
| `ALIYUN_SMS_NOTIFY_ACCESS_KEY_ID` / `_SECRET` / `_SIGN_NAME` / `_TEMPLATE_CODE` | — | 通知类短信。**新主体还没申请模板**，现在会走「未配置」分支：不报错，也不发 |
| `ALIYUN_SMS_MONEY_TEMPLATE_CODE` | — | 金额到账类短信，同样没申请 |
| `NEXT_PUBLIC_CDN_BASE` | `https://cdn.typenow.cn` | 前端素材的 CDN 基址（`src/lib/cdn.ts`，构建时写进产物） |
| `NEXT_PUBLIC_PHONETICS_MEDIA_BASE` | 基于 CDN_BASE | 音标视频和音频 |
| `OSS_BUCKET` | `typenow-covers` | 上传脚本的目标桶 |
| `OSS_REGION` | `cn-hangzhou` | `scripts/lib/media-pipeline.ts` |
| `OSS_PREFIX` | `sentences-v3` / `words-v3` | `image-pilot/run-batch.ts` |
| `OSS_COVER_BASE` | `https://cdn.miaoxueshe.cn` | 课程封面写进 `courses.cover_url` 时用的域名 |
| `OSS_MEDIA_BASE` | `https://cdn.typenow.cn` | 音标、启蒙视频的上传脚本 |
| `CDN_BASE` | `cdn.typenow.cn` | 视频课程管线 |
| `DASHSCOPE_API_KEY` / `BAILIAN_KEY` | — | 百炼 AI，见 ai-models.md |

---

## 3. OSS 与 CDN

### 3.1 当前实际情况（2026-11-26 起）

- 前端素材（词图、句图、音标）**仍然走旧的 `cdn.typenow.cn` → `typenow-covers`**
- `.env.local` 里 `NEXT_PUBLIC_CDN_BASE=https://cdn.miaoxueshe.cn` 已被注释掉，原因是新桶里还没有 `words-v2/`、`sentences-v2/`、`phonetics/`，一切过去配图全会 404
- 只有课程封面（`/courses/`）写的是新域名 `cdn.miaoxueshe.cn`
- `next.config.ts` 的 `images.remotePatterns` 里两个域名都登记了

### 3.2 桶内目录

| 前缀 | 内容 |
|---|---|
| `words/`、`words-v2/`、`words-v3/` | 单词配图（webp） |
| `sentences/`、`sentences-v2/`、`sentences-v3/` | 句子配图。文件名用 `sentenceImageStem`，算法见 `src/lib/sentence-images.ts` |
| `phonetics/`（音频在 `phonetics/audio/`） | 音标视频、海报、讲义、音频 |
| `courses/` | 课程封面 |

- 对象都带 `Cache-Control: public, max-age=31536000, immutable`
- **用同一个 key 覆盖旧文件后，必须手动刷新 CDN**：

```bash
npx tsx scripts/cdn-purge.mts Directory https://cdn.typenow.cn/sentences-v2/
npx tsx scripts/cdn-purge.mts File https://cdn.typenow.cn/sentences-v2/xxx.webp
```

### 3.3 会读写 OSS 的脚本

| 脚本 | 作用 |
|---|---|
| `scripts/upload-word-images-oss.ts` | 上传词图 |
| `scripts/upload-covers-oss.ts` | 上传课程封面，并回写 `courses.cover_url` |
| `scripts/upload-phoneme-videos.ts` | 上传音标视频 |
| `scripts/upload-qimeng-demo.ts`、`upload-qimeng-library.ts` | 上传启蒙素材库 |
| `scripts/image-pilot/run-batch.ts`、`promote-batch.ts`、`backup-old-v2.ts`、`recover-orphans.mts` | 万张级生图后上传、提升版本、备份 |
| `scripts/import-*.mts`、`gen-course-covers.mjs`、`gen-textbook-title-covers.mts` | 导入课程或生成封面后上传 |
| `scripts/lib/media-pipeline.ts` | 视频课程管线（上传 + 走 CDN） |

> 签名方式：上传脚本自己实现了 OSS V1 签名；CDN / alidns / CAS 用 POP RPC 签名 1.0（HMAC-SHA1）。都没有引入阿里云 SDK。

### 3.4 新桶的安全设置（2026-11-16 改的）

- 原计划是 CDN 私有回源（`oss_auth`），但实际返回 403：缺少 CDN 访问 OSS 的服务角色，而这一步只能在控制台手动授权
- 退而求其次：关闭「阻止公共访问」，再加桶策略允许匿名 `oss:GetObject`。代价是谁都能用 OSS 默认域名直接读，CDN 挡不住盗链，直连流量按外网计费
- **想恢复私有**：删掉桶策略，把 `BlockPublicAccess` 改回 true，再去 CDN 控制台给 OSS 授权

### 3.5 CDN 证书自动续期（新站 CDN）

- 用 acme.sh + Let's Encrypt，DNS-01 验证（`dns_ali`，用 `Ali_Key` / `Ali_Secret`）
- 续期脚本 `~/.acme.sh/cdn-renew.sh`，续期后由 `cdn-bind.mjs` 调 `SetCdnDomainSSLCertificate` 把新证书绑到 CDN
- launchd 任务 `cn.miaoxueshe.cdn-renew`，**每月 1 日 03:30 跑，跑在你这台 Mac 上**，日志在 `~/.acme.sh/renew-cdn.log`
- `cdn-bind.mjs` 里写死了仓库的绝对路径（要从 `.env.local` 读 AK），项目换目录要同步改

---

## 4. 短信（dysmsapi）

- 代码：`src/lib/aliyun-sms.ts`，依赖 `@alicloud/dysmsapi20170525` + `@alicloud/openapi-core`，接口 `dysmsapi.aliyuncs.com`
- 后台：`src/app/api/admin/sms/route.ts`；通知相关在 `src/lib/notify.ts`、`src/lib/notices.ts`
- 生产（新主体）：签名 `北京喵学科技`，模板 `SMS_339370190`「您的验证码为：${code}，请勿泄露于他人！」
- ⚠️ 根据 2026-11-30 的核查，**本机已经找不到短信 AK**，只在服务器 `/home/admin/typenow.env` 里有

---

## 5. ECS 与部署（新站）

| 项 | 值 |
|---|---|
| SSH | `ssh -i ~/.ssh/miaoxueshe root@121.41.207.136`（应用跑在 `admin` 用户下，目录 `/home/admin/TypeNow`） |
| 系统 | Alibaba Cloud Linux 3，nginx 1.24，Node 22，pnpm，pm2（进程名 `typenow`） |
| 数据库 | 本机 MySQL 8.0，库 `typenow`，用户 `typenow@127.0.0.1`，密码在 `/root/.typenow-dbpass` |
| 本地连库 | 用 `scripts/dev-db-tunnel.sh` 建 SSH 隧道 13306 → 3306 |
| 发布 | `SKIP_BUILD=1 DEPLOY_SSH_OPTS="-i ~/.ssh/miaoxueshe" scripts/deploy-artifacts.sh`（**不要在服务器上构建**，2G 内存会 OOM） |
| 站点 HTTPS | Let's Encrypt（certbot webroot），到 2027-02-04，`certbot-renew.timer` 自动续期 |
| 云助手 | 没有 SSH 时用 `RunCommand` 注入公钥：`Type=RunShellScript`，命令传明文；返回结果里的 `Output` 是 base64 |

---

## 6. 阿里云 API 调用备忘

| 服务 | 端点 | 签名 / 版本 | 本项目用途 |
|---|---|---|---|
| OSS | `<bucket>.oss-cn-hangzhou.aliyuncs.com` | OSS V1 签名 | 上传素材、跨账号 `CopyObject`（`x-oss-copy-source: /源桶/源Key`） |
| CDN | `cdn.aliyuncs.com` | POP RPC 1.0 | 刷新缓存、`AddCdnDomain`、`SetCdnDomainConfig`（参数名是单数 `Function`）、绑证书 |
| 云解析 | `alidns.aliyuncs.com` | POP RPC 1.0 | `scripts/tmp-alidns-dns.mts`：TXT 验证记录、`qcdn` 的 CNAME |
| 数字证书 | `cas.aliyuncs.com` | `2020-04-07` | `scripts/tmp-aliyun-cas.mts` |
| 短信 | `dysmsapi.aliyuncs.com` | SDK | 验证码 / 通知 |
| 百炼 | `dashscope.aliyuncs.com` | Bearer Key | AI 生图、生视频、语音转写、通义千问 |
| ECS 云助手 | `ecs.aliyuncs.com` | RPC | `RunCommand` / `DescribeInvocationResults` |

> 踩坑记录（CDN 域名归属校验、`AddCdnDomain` 的 `Sources` 要传 JSON 数组、`CheckUrl` 会报错、`Abs.Function.Malformed` 报错但其实可能已写入成功等）都在 [ops-miaoxueshe.md §10.4](ops-miaoxueshe.md)。

---

## 7. 相关的非阿里云服务（容易混淆）

| 服务 | 用途 |
|---|---|
| 七牛云（`QINIU_AK/SK`） | shyfai 生图通过 `cdn_key` 直接存进七牛桶，对外域名 `qcdn.typenow.cn`（DNS 解析仍在阿里云） |
| 雨云 S3（`RAINYUN_ACCESS_KEY/SECRET_KEY`） | 桶 `typenowb`，自定义域名也写的是 `qcdn.typenow.cn`。和七牛那条冲突，实际以 alidns 里 `qcdn` 的 CNAME 指向为准 |
| Gitee | `git@gitee.com:chen_yshuai/type-now.git`，只做代码备份，不触发发布 |

---

## 8. 待办 / 风险

- [ ] **核实本机三把 AK 各属于哪个账号**，不用的在控制台禁用。`.env.local` 里的 `AccessKeyID` 和 `_ID2` 两组目前没有代码在用
- [ ] 把 `words-v2/`、`sentences-v2/`、`phonetics/` 同步到新桶，然后重新启用 `NEXT_PUBLIC_CDN_BASE=https://cdn.miaoxueshe.cn` 并重新 build
- [ ] 切换完成后停掉旧主体的 `cdn.typenow.cn`（目前还在付 CDN 流量费），旧桶留作冷备
- [ ] 新主体申请通知类 / 金额类短信模板
- [ ] 确认 `DASHSCOPE_API_KEY` 属于哪个主体
- [ ] 视情况恢复新桶私有：在 CDN 控制台给 OSS 授权，再删掉桶策略
- [ ] 老站 116.62.228.244 在内容迁移完成后下线
