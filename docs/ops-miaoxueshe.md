# miaoxueshe.cn 生产环境（2C2G ECS）运维手册

> 建立于 2026-11-06。新主体站点，独立于老站 typenow.cn（3.6G 机器，继续运行）。
> 注意：`miaoxueshe.com` 是旧主体的域名，与本机无关——最初误配过一次，已把那条 vhost
> 和两条 A 记录一并删除，不要再把 .com 指到这台机器。

## 1. 机器与账号

| 项 | 值 |
| --- | --- |
| 实例 | `i-bp14a121gsl72wr4vimj`（launch-advisor-20261106） |
| 规格 | `ecs.e-c1m1.large` 2 vCPU / 2 GiB（经济型 e，不保证性能 SLA） |
| 地域 | cn-hangzhou |
| 系统盘 | ESSD Entry 40 GiB |
| 公网 IP | 121.41.207.136 |
| 系统 | Alibaba Cloud Linux 3.2104 LTS（Anolis，glibc 2.32） |
| 到期 | 2027-11-06 |
| 账号 | 阿里云 1338393862757328 / RAM 用户 power-application-user（`acs:ram::1338393862757328:user/power-application-user`，对 ECS 有 `RunCommand` 权限） |
| AK 位置 | 活动 `.env.local` 里**没有**这把 key（2026-11-08 短信回滚旧主体时被删）。现存副本在本地备份：`.env.local.bak-before-sms-revert:12-13`（`ALIYUN_SMS_ACCESS_KEY_ID/SECRET`）、`.env.local.bak-before-sms-migration:38-39`（小写 `accessKeyId/accessKeySecret`）。旧文档里的 `*_ID2/*_SECRET2` 后缀是错的，代码和脚本都不读它 |
| 安全组 | `sg-bp12827z7ikg1kez8uje`：入方向仅 22、80、443（+ICMP），已删除未使用的 3389 |
| DNS | `miaoxueshe.cn` 与本机同账号，NS `dns21/dns22.hichina.com`；`@`、`www` A → 121.41.207.136（TTL 600） |

SSH 登录：实例创建时没有密码，公钥是通过**云助手 RunCommand** 注入 `/root/.ssh/authorized_keys` 的。
2026-11-15 补注：本机 `~/.ssh/miaoxueshe`（`dsh-deploy@typenow`）已用云助手重新写入 **root** 的
`authorized_keys`；`admin` 用户仍未注入，需要时把同一把公钥追加到 `/home/admin/.ssh/authorized_keys`。

> 云助手调用要点（踩过）：`CommandContent` 传**明文**（不是 base64），`Type` 必须是
> `RunShellScript`（写 `RunShell` 会报 `InvalidCmdType.NotFound`）；输出在
> `DescribeInvocationResults` 的 `Output` 字段里，且本身是 base64。

## 2. 栈与进程

- nginx 1.24（`/etc/nginx/conf.d/miaoxueshe.cn.conf`）：80 → 301 到 https；`www` → apex 301；
  443 反代 `127.0.0.1:3000`；`/_next/static/`、`/images/`、`/phonetics/`、`/captcha/` 由 nginx 直出。
  老机器的 nginx 1.14.1 不支持 `http2 on;`，本机 1.24 仍沿用 `listen 443 ssl http2;`，两边写法一致。
- Node 22.23.4（NodeSource）+ pnpm 10.34.9 + pm2（systemd 单元 `pm2-admin`，已 enable）。
- 应用跑在 **admin** 用户：`/home/admin/TypeNow`，进程名 `typenow`，
  `NODE_OPTIONS=--max-old-space-size=512`、`max_memory_restart=650M`（`ecosystem.config.cjs`）。
- MySQL 8.0.46（`/etc/my.cnf.d/typenow.cnf`）：`innodb_buffer_pool_size=512M`、`performance_schema=OFF`、
  `max_connections=50`、`skip-log-bin`、慢查询 2s。库 `typenow`，用户 `typenow@127.0.0.1`。
- swap 4G（`/swapfile`），`vm.swappiness=10`。

## 3. 发布链路

> ⚠️ **现状更正（2026-11-30）**：本节的 `deploy-miaoxueshe.sh`（rsync + `.next-new` 切换）
> 是第一代方案；2026-11-15 起实际发布走 `scripts/deploy-artifacts.sh`（产物上传，
> 见 [deployment.md](deployment.md)），§14 记录的也是新流程。本节保留作历史参考。

**服务器上不构建**：本机 `next build` 峰值 2.6GB，叠加 MySQL/Node 会触发 OOM killer（常先杀 MySQL）。

```bash
bash scripts/deploy-miaoxueshe.sh            # 本地构建 + rsync + 原子切换 + pm2 restart + 冒烟
bash scripts/deploy-miaoxueshe.sh --no-build # 复用已有 .next-staging
```

步骤：本地 `TYPENOW_DIST_DIR=.next-staging next build` → 校验 `BUILD_ID` + `server/` →
rsync 源码（排除 docs/marketing/node_modules/.next/media）→ rsync 产物到 `.next-new` →
服务器侧 `mv .next .next-prev && mv .next-new .next` → 重建 `.env.production` 软链 →
`pm2 restart typenow` → `curl` 200（本机 DNS 未生效时自动 `--resolve` 直连实例复测）。

回滚：`mv .next .next-bad && mv .next-prev .next && pm2 restart typenow`。

**Gitee**：`git@gitee.com:chen_yshuai/type-now.git`（SSH 已验证可用）。因为构建必须在本机，
Gitee webhook 无法触发构建，所以 webhook 不承担发布职责；发布靠上面这条命令，
推送到 Gitee 只做代码备份/协作。老机器用过的 9000 端口 webhook 方案在本机不适用（安全组未放行 9000）。

## 4. 环境变量

真实文件在 **`/home/admin/typenow.env`**（`admin:admin`，`600`），应用目录里只有一个软链：

```
/home/admin/TypeNow/.env.production -> ../typenow.env
```

放在应用目录外是因为 `rsync --delete-after` 会把应用目录里多出来的文件删掉——2026-11-06 已经实测删过一次
`.env.production`。发布脚本现在会重建软链并校验文件存在，删了会直接报错退出。

`DATABASE_URL` 指向本机：`mysql://typenow:<见 /root/.typenow-dbpass>@127.0.0.1:3306/typenow`。

## 5. 数据库现状

- 表结构由 `drizzle-kit push` 从 `src/lib/db/schema.ts` 推到本机（经 SSH 隧道 13306 → 3306）：
  `DATABASE_URL='mysql://typenow:<pw>@127.0.0.1:13306/typenow' pnpm exec drizzle-kit push --force`
- ~~**数据尚未迁移**：目前是空库~~ ⚠️ **已过时（2026-11-30 核实，详见 §14）**：本机库
  已有数据——courses≈1181、sentences≈75.4 万、payment_orders 1 笔 ¥29 已 paid。
  老站 `typenow` 库 3.6GB。若再做跨库搬迁，仍建议老机 `mysqldump --single-transaction`
  压缩后直接 pipe 到本机 mysql，注意老机 3Mbps 出口约 1–3 小时。

## 6. HTTPS

- Let's Encrypt，certbot webroot（`/usr/share/nginx/html`），域名 `miaoxueshe.cn` + `www.miaoxueshe.cn`，
  证书 `/etc/letsencrypt/live/miaoxueshe.cn/`，有效期至 2027-02-04，`certbot-renew.timer` 已 enable。
- 续期依赖 80 端口的 `/.well-known/acme-challenge/`，**改 nginx 时不要把它挪到 301 之后**。

## 7. 上线前必须确认

- **ICP 备案**：`.cn` 是新主体域名，用大陆 ECS 对外提供 80/443 服务需要该主体完成备案，
  否则阿里云会拦截未备案域名的访问。当前证书签发（HTTP-01）能通过，但正式放量前务必确认备案状态。
- `WECHAT_PAY_NOTIFY_URL`、公众号/小程序相关域名等变量仍指向 typenow.cn，切流量前要改。

## 8. 待办

- [ ] 内容数据迁移（空库上线中）
- [ ] 老机器上的 crontab 任务（lifecycle-scan 10:00/19:00、order-sweep 每小时 :17、payout-batch 每小时 :07）尚未搬到本机
- [ ] 域名绑定类环境变量切到 miaoxueshe.cn
- [ ] 备案状态确认

## 9. 静态资源 404/403 的两个坑（2026-11-06 实际踩过）

nginx 配置版本在仓库 `docs/deploy/nginx-miaoxueshe.cn.conf`，改完记得回写。

**坑一：`alias` 不能配 `try_files $uri =404`。**
`location /_next/static/ { alias /home/admin/TypeNow/.next/static/; try_files $uri =404; }`
里 try_files 会把 `$uri` 再拼一次，实际去找
`/home/admin/TypeNow/.next/static/_next/static/chunks/xxx.css`，于是**全部 404**。
alias 段只保留 alias 本身即可（`root` + `try_files` 的组合没有这个问题）。

**坑二：nginx worker 读不到 `home` 目录。**
worker 以 `nginx` 用户运行，而 `/home/admin` 默认 `drwx------ admin:admin`，
worker 连目录都进不去，静态文件一律 403/404（HTML 走反代所以首页看着正常，只有 css/js/字体挂）。

一次性修复（已执行）：

```bash
usermod -aG admin nginx      # 让 worker 属于 admin 组
chmod 750 /home/admin        # 组可进入 + 可读
systemctl restart nginx      # 组成员变更必须重启 worker 才生效
```

验证：`sudo -u nginx test -r /home/admin/TypeNow/.next/static/chunks/<任意文件>` 应为可读，
再 `curl -sk --resolve miaoxueshe.cn:443:127.0.0.1 https://miaoxueshe.cn/_next/static/chunks/<文件>` 应为 200。

**坑三：rsync 排除规则没锚定根目录，把 `public/brand/` 一起排掉了。**
发布脚本里原本写 `--exclude='brand'`（想排除仓库根的 108M `brand/` 素材），
但 rsync 的模式不带前导斜杠会在**任意层级**匹配，于是 `public/brand/icon.png`、`icon-180.png`
也被排除，浏览器控制台报 `GET /brand/icon.png 404`。
修法是所有根目录级排除都加前导斜杠：`--exclude='/brand'`、`--exclude='/docs'`、`--exclude='/marketing-*'`、`--exclude='/.tmp-*'`。

## 10. 媒体资源迁移：旧主体 → 新主体（2026-11-07）

站点主体（账号 `1338393862757328`）和媒体资源主体原本是分开的：素材存在**旧主体**
账号 `1022612789250166` 的 OSS 桶 `typenow-covers`，对外经 `cdn.typenow.cn`（也在旧主体）。
本次把素材整体迁到新主体。

### 10.1 现状

| 项 | 旧主体 | 新主体 |
| --- | --- | --- |
| OSS 桶 | `typenow-covers`（公共读） | `miaoxueshe-covers`（私有，cn-hangzhou） |
| 对象数 / 体量 | 32,275 | **32,275 / 2,127 MB** |
| CDN | `cdn.typenow.cn` 在线 | **未建**（卡在备案，见 10.3） |

前缀分布：`sentences/` 21,644 个 1.32GB、`words/` 10,451 个 427MB、`phonetics/` 180 个 382MB
（其中 132 个视频/海报/讲义 + 48 个音频，音频在 `phonetics/audio/` 下）。
抽样按 `Content-Length` 与源对象逐一比对，字节数一致。

### 10.2 迁移怎么做的（复现要点）

- 旧桶虽然有公共读，但**没有列举权限**（RAM 用户 `power-application-user` 对旧桶无 OSS 授权，
  `ListObjects` 返回空、`GetObject` 403）。所以对象清单是从仓库里反推的：
  `src/lib/word-image-keys.ts`（词）、`public/sentence-image-manifest.json`（句）、
  `src/data/phoneme-videos.json` + `phoneme-audios.json`（音标视频/封面/讲义/音频）。
- 拷贝走**跨账号 CopyObject**，不经过本地带宽：新主体 AK 发起 `PUT /目标Key`，
  头 `x-oss-copy-source: /typenow-covers/<key>`。阿里云在 cn-hangzhou 机房内部直接拷，
  实测约 **73 obj/s**，32,275 个对象 573 秒跑完。
- **踩过的坑**：
  1. `x-oss-copy-source` 必须是 `/源桶/源Key` 形式。写成完整 URL
     （`https://...aliyuncs.com/key`）会报
     `InvalidArgument: Copy Source must mention the source bucket and key`。
  2. 新账号被阿里云新策略限制：`x-oss-object-acl: public-read` 报
     `AccessDenied: Put public object acl is not allowed`；桶级 `PutBucketAcl` 和
     `PutBucketPolicy` 同样被拒（`Put public bucket acl/policy is not allowed`）。
     **新桶只能保持私有**，对外一律走 CDN 私有回源（域名配置函数 `oss_auth`）。
- 迁移脚本是一次性工具，留在本机 `/tmp/ali/`（`migrate_oss.py` + `oss.py`），未入仓库。

### 10.3 CDN 为什么没建：备案

`AddCdnDomain` 调用细节（`Sources` 必须是 JSON 数组字符串，纯域名会报
`InvalidSources.Malformed`）：

```json
[{"content":"miaoxueshe-covers.oss-cn-hangzhou.aliyuncs.com","type":"oss","port":443,"priority":"20","weight":"10"}]
```

结果：

- `Scope=domestic` → `DomainNotRegistration`：**`miaoxueshe.cn` 没有 ICP 备案**。
- `Scope=overseas/global` → `DomainOwnerVerifyFail`：海外节点要求域名归属校验。

即：大陆 CDN 强制校验备案，绕不过去。**站点本身跑在大陆 ECS 上同样需要备案**，
未备案有被拦截的风险，这是比 CDN 更该优先处理的事。

### 10.4 备案下来后怎么切（2026-11-16 已执行，域名已 online）

备案号 **京ICP备2026079515号**（主体备案，2026-11-16 通过）。实际执行顺序与踩到的坑：

1. **域名归属校验先做，否则 `AddCdnDomain` 直接报 `DomainOwnerVerifyFail`**
   （报错文案 "Owner verification of the root domain failed."）。
   `DescribeDomainVerifyData` 返回 `{verifyCode, verifyKey}`，**`verifyKey` 就是 TXT 的主机记录名**
   （实测值为 `verification`，不是 `_dnsauth` —— 写错会连续报 `DomainOwnerVerifyFail`，
   用 `dig +short TXT _dnsauth.miaoxueshe.cn @223.5.5.5` 能确认记录已生效，所以别怀疑解析延迟）。
   ```bash
   # 先在 alidns 加 TXT：RR=verification，值 = verifyCode（形如 verify_xxx）
   VerifyDomainOwner DomainName=miaoxueshe.cn VerifyType=dnsCheck
   ```
   `VerifyType` 合法值只有 `dnsCheck` / `fileCheck`。校验通过后同账号同根域名的任意子域名免校验，
   TXT 记录事后可删（本次已删）。
2. 建 CDN 域名（`Sources` 必须是 JSON 数组字符串，`Scope=domestic`）。
   **带 `CheckUrl` 会报 `Abs.CheckUrl.Malformed`**（桶不公开时 CheckUrl 必须能 200），去掉即可：
   ```bash
   AddCdnDomain DomainName=cdn.miaoxueshe.cn CdnType=web Scope=domestic SourceType=oss \
     Sources='[{"content":"miaoxueshe-covers.oss-cn-hangzhou.aliyuncs.com","type":"oss","port":443,"priority":"20","weight":"10"}]'
   ```
   域名从 `configuring` 到拿到 `Cname` 约 4 分钟，到 `online` 再约 4 分钟，期间 kunlun 目标无 A 记录属正常中间态。
3. `SetCdnDomainConfig` 开私有回源（函数 `oss_auth`）。**参数名踩坑**：`DomainNames`（复数）→
   `MissingDomainName`；`Functions` → `MissingFunction`；**`Function`（单数）才被接受**。
   值结构不要猜，用旧主体 AK 查 `cdn.typenow.cn` 的 `DescribeCdnDomainConfigs?FunctionNames=oss_auth` 反推最快：
   ```json
   [{"functionName":"oss_auth","functionArgs":[
     {"argName":"oss_bucket_id","argValue":"miaoxueshe-covers.oss-cn-hangzhou.aliyuncs.com"},
     {"argName":"oss_pri_buckets","argValue":"miaoxueshe-covers.oss-cn-hangzhou.aliyuncs.com|miaoxueshe-covers"}]}]
   ```
   注意：这个接口即使返回 `Abs.Function.Malformed`（Message 为 null）也**可能已经写成功**，
   必须用 `DescribeCdnDomainConfigs?FunctionNames=oss_auth` 回读确认（看 Status=success、两个 arg 值）。
4. alidns 加 `cdn` CNAME → `cdn.miaoxueshe.cn.w.kunlunaq.com`。
5. HTTPS：阿里云免费 DV **走不通**（`CreateCertificateForPackageRequest` 报 `InsufficientQuota`
   「额度不足」，免费证书额度要先在控制台 0 元领取；CDN 原生 `SetCdnDomainSSLCertificate` 传
   `CertType=free` 报 `InvalidCertType`）。改用 **acme.sh + Let's Encrypt DNS-01**（与旧站 `cdn.typenow.cn` 风格一致）：
   ```bash
   # acme.sh 装在仓库内 .tmp-acme/（gitignore），HOME 指过去即可
   Ali_Key=... Ali_Secret=... $HOME/.acme.sh/acme.sh --issue --dns dns_ali \
     -d cdn.miaoxueshe.cn --server letsencrypt
   # 再把 fullchain.cer + .key 用 SetCdnDomainSSLCertificate(CertType=upload, SSLProtocol=on) 绑到 CDN
   ```
   签出来的是 `cdn.miaoxueshe.cn_ecc/`（EC-256），`CertId=28546589`，有效期 2026-11-16 → 2027-02-14。
   **续期已自动化**（2026-11-16 装好）：

   - acme.sh 装在 `~/.acme.sh`，ACME 账号邮箱 `920622abc@typenow.cn`，CA 是 Let's Encrypt；
     续期时间由 ARI 决定，当前 `Next renewal time` 是 2027-01-15。
   - `~/.acme.sh/cdn-renew.sh`：`acme.sh --cron` 续期后调 `~/.acme.sh/cdn-bind.mjs` 把新证书重新绑到 CDN
     （绑定这一步 acme.sh 不会自动做，必须自己调 `SetCdnDomainSSLCertificate`）。
   - launchd：`~/Library/LaunchAgents/cn.miaoxueshe.cdn-renew.plist`，**每月 1 日 03:30** 跑一次。
     查状态 `launchctl print gui/$(id -u)/cn.miaoxueshe.cdn-renew`，日志 `~/.acme.sh/renew-cdn.log`。
   - 注意 `cdn-bind.mjs` 里把仓库绝对路径写死了（读 `.env.local` 拿 AK），换目录要同步改。
   - 失效检查：`echo | openssl s_client -connect cdn.miaoxueshe.cn:443 -servername cdn.miaoxueshe.cn | openssl x509 -noout -dates`。
6. 缓存：**不需要额外配**。桶内对象已带 `Cache-Control: public, max-age=31536000, immutable`，
   CDN 默认尊重源站头并透传（实测 `X-Cache: HIT`）。
7. 验证：`curl -I https://cdn.miaoxueshe.cn/words/cat.webp` → 200、`image/webp`、41458 字节；
   `phonetics/*.mp4`、`sentences/*.jpg` 同样 200。
8. **切 `NEXT_PUBLIC_CDN_BASE`**：已写入本机 `.env.local`（`NEXT_PUBLIC_CDN_BASE=https://cdn.miaoxueshe.cn`，
   原文件备份为 `.env.local.bak.cdn-<时间戳>`），本地已 build 验证：`.next/static` 里旧域名 0 处、新域名 2 处，
   `/login` 渲染出备案号，`/_next/image?url=https%3A%2F%2Fcdn.miaoxueshe.cn%2Fwords%2Fcat.webp&w=256&q=75` 返回 200。
   **但还没发布**。发布前注意两点：
   - 这是**构建时内联**，只能改本机 `.env.local` 后重新 build；服务端 `/home/admin/typenow.env` 里设它完全无效
     （早期版本本文写的 `sed` 改服务器 env 是错的，已删）。
   - `next.config.ts` 的 `images.remotePatterns` 已加入 `cdn.miaoxueshe.cn`（旧域名先留着），
     不登记的话 next/image 渲染句图会直接抛错。
   - 测试仍断言旧域名（`src/__tests__/word-images.test.ts:44-46` 等），因为 vitest 不加载 `.env.local`，
     属有意为之：代码里的默认值不动，切换只走环境变量。

### 10.5 已知遗留

- ~~48 个 `.m4a` 源站缺失~~ —— **误报，已于 2026-11-07 纠正并补齐**：音频真实 key 是
  `phonetics/audio/<file>.m4a`（`src/lib/phoneme-audio.ts:56` 拼的是
  `${PHONETICS_MEDIA_BASE}/audio/${file}`），首轮迁移把 key 拼成 `phonetics/<file>.m4a`
  才全部 404。补迁后新桶 `phonetics/` 共 180 个对象，48 个音频逐个 HEAD 200。
- 旧主体仍在为 `cdn.typenow.cn` 付 CDN 流量费，切换完成后可以停掉。
- 短信已于 2026-11-07 切到新主体，见第 11.2 节（本条原记录的旧主体 AK 问题已解决）。

---

## 11. 新旧主体资产归属（2026-11-07 盘点）

两个阿里云账号、两套主体，**新站（miaoxueshe.cn）跑在新主体上，但仍有一批资产挂在旧主体**。
下面这张表是判断「某个功能坏了该去哪个后台查」的第一依据。

### 11.1 归属表

| 资源 | 主体 | 现状 | 待办 |
| --- | --- | --- | --- |
| ECS `i-bp14a121gsl72wr4vimj`（121.41.207.136） | 新 | 线上服务，已上 swap/MySQL/nginx/pm2 | — |
| 域名 `miaoxueshe.cn` + alidns | 新 | A 记录指向新机，证书 2027-02-04 | **ICP 备案已过 2026-11-16**（京ICP备2026079515号） |
| OSS 桶 `miaoxueshe-covers` | 新 | 32,227 对象 / 2.13GB。**已关闭「阻止公共访问」+ 桶策略放行匿名 `oss:GetObject`** | 见下方「安全态势变更说明」 |
| CDN `cdn.miaoxueshe.cn` | 新 | **已 online**，CNAME 已生效，HTTPS = Let's Encrypt（2027-02-14 到期） | 证书续期待自动化（§10.4 第 5 步） |
| 短信签名「北京喵学科技」+ 模板 `SMS_339370190` | 新 | **已切生产并实测发送成功** | 通知类/金额类模板尚未申请 |
| OSS 桶 `typenow-covers` + `cdn.typenow.cn` | 旧 | 仍在外提供服务（旧站与新站都还在用） | 备案 + CDN 建好后切换，旧桶留冷备 |
| 域名 `typenow.cn` + 其备案 | 旧 | 旧站仍在线 | 保留（已发出去的推广链接/二维码指着它） |
| ECS 116.62.228.244（`root@typenow.cn`） | 旧 | 跑 typenow.cn 老版本 | 内容迁移完成后可下线 |
| 微信公众号 `wxd599f4523c59e4f5` | 旧 | 微信内登录 + 模板消息 | **要在公众号后台把 `miaoxueshe.cn` 加进「网页授权域名」**，否则新站微信登录报 redirect_uri 错 |
| 微信开放平台 `wxd663bd3d07ae0eb5` | 旧 | 扫码登录（旧站） | 新站 env 里 `WECHAT_APP_ID` 为空 = 扫码登录未启用；启用需授权回调域 |
| 微信支付商户号 `1112221005` | 旧 | 旧站启用；新站 env 为空 | **支付未切**。换主体收款要走「商户号绑定主体变更」或新申请 |
| 阿里云百炼 `DASHSCOPE_API_KEY` | 待确认 | 新站已配置 | 确认是哪个主体下的 key，额度/账单跟着主体走 |
| 旧主体 RAM AK `LTAI5tAcQ9…` | 旧 | 已从新站 env 移除（只留 `_ID2` 后缀那对） | 旧站还要用就保留，否则可禁用 |

### 11.2 安全态势变更说明：新桶从「私有」改为「桶策略匿名只读」（2026-11-16）

§10.2 记着新桶因阿里云策略不能设公共读，所以原计划是 CDN 私有回源（`oss_auth`）。
实际建站时私有回源**没能跑通**：域名 online 后经 CDN 取对象返回 403，响应头 `x-oss-cdn-auth: success`，
body 是 OSS 的 `AccessDenied` / "You have no right to access this object because of bucket acl."（`EC=0003-00000001`）。
按官方错误码文档（https://help.aliyun.com/zh/oss/user-guide/0003-00000001 ），这是
「CDN 无法把 STS 鉴权下发给全网节点」；RAM 里也确实没有 CDN 访问 OSS 的服务角色
（`ListRoles` 只有 `AliyunServiceRoleForResourceMetaCenter`），补授权需要在 CDN 控制台人工点一次，API 代劳不了。

采取的替代方案（两条写操作，均可回退）：

1. `PUT /?publicAccessBlock` 关掉「阻止公共访问」（`BlockPublicAccess=false`）。
   注：`PutBucketAcl` 走 `PUT /?acl` 会被误判成建桶，返回 409 `BucketAlreadyExists`，此路不通。
2. `PUT /?policy` 加桶策略（200 OK，回读一致）：
   ```json
   {"Version":"1","Statement":[{"Effect":"Allow","Principal":["*"],
     "Action":["oss:GetObject"],
     "Resource":["acs:oss:*:1338393862757328:miaoxueshe-covers/*"]}]}
   ```

**影响**：桶内对象可被任意人用 OSS 默认域名直连读取（`https://miaoxueshe-covers.oss-cn-hangzhou.aliyuncs.com/...` 实测 200）。
桶里全是词图/句图/音标这类本来就公开的素材，可接受；但**意味着 CDN 挡不住盗链**，且 OSS 直连流量按外网计费。
**要收回**：删掉该桶策略 + 把 `BlockPublicAccess` 置回 true 即可（`oss_auth` 那套私有回源配置可留着不动，不冲突）。

### 11.3 短信切换记录（2026-11-07）

旧主体：签名「喵学社 / 太原森遥网络 / 太原市尖草坪区森遥网络」，模板 `SMS_333966718`（验证码）、
`SMS_506090103`（旧品牌模板）、`SMS_512530543`（旧品牌通知模板）。

新主体：签名「北京喵学科技」已过审（「喵学科技」被驳回：签名必须是企业全称/简称且唯一对应）、
模板 `SMS_339370190`「您的验证码为：${code}，请勿泄露于他人！」已过审。

改动（`/home/admin/typenow.env`，原文件已备份为 `typenow.env.bak.-<时间戳>`）：
`ALIYUN_ACCESS_KEY_ID/SECRET` → 新主体 AK，新增 `ALIYUN_SMS_SIGN_NAME=北京喵学科技`、
`ALIYUN_SMS_TEMPLATE_CODE=SMS_339370190`。`pm2 restart typenow --update-env` 生效（服务端 env 是运行时读取，无需重新 build）。

验证：`dysmsapi SendSms`（新 AK + 新签名 + 新模板）返回 `Code=OK`、`BizId=465111993955638231^0`。

**遗留**：新主体没有通知类/金额类模板，`ALIYUN_SMS_NOTIFY_TEMPLATE_CODE`、
`ALIYUN_SMS_MONEY_TEMPLATE_CODE` 仍为空 —— 会员到期提醒等会走「未配置」分支（不报错，但不发）。要用得去新主体再申请模板。

---

## 12. 内容数据迁移：暂缓，正式对客后再做（2026-11-07 决定）

**决策**：暂不迁移。等新站全链路跑通、正式对客之后，再把老库（`typenow`，3652MB）合并过来。
在正式对客之前不做任何写入老数据的动作。

### 12.1 为什么「晚点迁」是安全的

两个前提让这件事远没有想象中危险：

1. **主键是 UUID 字符串，不是自增整数**（例：`users.id = ff8707ba-4c8b-44d2-9411-7e226004efbb`，
   `sentences.id` 同样是 UUID；只有 `analytics_events`、`client_error_reports` 用自增）。
   所以旧行可以带着原 UUID 原样插入新库，**不存在自增撞号**，也不需要预留 id 段。
2. **体量几乎全是只读内容，用户/交易数据极小**：

| 类别 | 表（行数） | 体积 |
| --- | --- | --- |
| 内容/参考 | `sentences` 544,178、`sentence_timelines` 47,037、`lessons` 25,881、`tts_cache` 3,631、`courses` 1,125、`knowledge_lessons` 51、`course_ai_meta` 63、`sentence_knowledge` 16 | ≈ 3.6GB |
| 用户/交易 | `users` **84**、`payment_orders` **19**、`subscriptions` 7、`coin_logs` 3,183、`diamond_logs` 960、`practice_records` 5,473、`practice_sessions` 139、`sessions` 92、`user_course_progress` 89、`user_acquired_courses` 74、`analytics_events` 13,553 | < 20MB |

换句话说：3.4GB 是可以随时原样复制的句子库，真正需要「合并」的只有几十个用户和几千条练习记录。

### 12.2 两阶段做法（对客之后执行）

**A. 内容/参考表 —— 无冲突，可随时做**

`sentences`、`sentence_timelines`、`lessons`、`courses`、`knowledge_lessons`、`course_ai_meta`、
`sentence_knowledge`、`tts_cache`、`word_dictionary_cache`。
按 UUID 幂等写入（`INSERT … ON DUPLICATE KEY UPDATE` 或先 `REPLACE`），老机只在读模式下 dump：

```bash
# 老机（root@typenow.cn）→ 新机，逐表导，避免 3.5G 一次性走网络
mysqldump -u<u> -p<p> --single-transaction --quick --no-create-info \
  --hex-blob typenow sentences | gzip -c | \
  ssh admin@121.41.207.136 'gunzip | sudo mysql typenow'
```

**B. 用户/交易表 —— 分钟级，最后做（分叉点）**

`users`、`payment_orders`、`subscriptions`、`coin_logs`、`diamond_logs`、`practice_records`、
`practice_sessions`、`sessions`、`user_course_progress`、`user_acquired_courses`、`notifications`、
`user_notices`、`check_ins`、`study_plans`、`study_plan_words`、`study_plan_answers`、`user_notes`、
`sentence_favorites`、`wordbook_items`、`review_queue`、`pronunciation_scores`、`free_time_usage`。
同样按 UUID upsert。**A 必须早于 B**：`practice_records.sentence_id → sentences.id`。

### 12.3 必须注意的五件事

1. **`site_config`（4 行）不要整表覆盖** —— 新站已经改过配置，逐条人工比对后再决定取哪边。
2. **重复实体**：同一个课程/知识点在两边各有一份会产生重复；同一手机号在老站和新站各注册一次会是两个
   账号（UUID 不同、不冲突但语义重复）。迁移前先按业务键（`users.phone`、`courses.slug`）比对两端清单。
3. **`users.wechat_openid` 绑的是旧公众号 appid**（`wxd599f4523c59e4f5`）。继续用同一个公众号则无影响；
   将来换新主体公众号，这批人需要重新授权（账号与数据本身保留）。
4. **老站还在实时写**：迁移完成的时刻就是数据分叉点，必须在文档里记下确切时间；此后老站只读或下线。
5. **磁盘**：新机 40G 盘当前用 11G，落 3.7G 后约 15G，够；但备份另存，不要和库放同一块盘。

### 12.4 迁移前必备 / 回滚

- 新库先全量备份到 `/home/admin/backup/`（`mysqldump --single-transaction` + gzip），并校验可解压。
- 先干跑到临时库 `typenow_import`，核对 `count(*)`（`sentences` 应为 544,178）与 UUID 去重数一致、
  `practice_records.sentence_id` 无悬空引用（`LEFT JOIN … IS NULL` 计数为 0），再对正式库执行。
- 回滚：保留迁移前的 `typenow_bak_<日期>` 库，异常时改 `DATABASE_URL` 指回去并 `pm2 restart typenow`。

## 13. 企业微信「微信客服」接入（2026-11-07 写完代码，待真实账号）

代码已经上线，但**生产 env 里没有 `WECOM_*`**，所以对外是 fail-closed：回调一律 503
`wecom kf not configured`，后台「客服工作台」显示未配置。填入账号信息 + `pm2 restart` 即通。

### 13.1 链路

```
用户在微信里发消息
  → 企业微信 kf_msg_or_event 事件 POST 到 /api/wecom/kf/callback
  → 路由验签解密后**立刻回 success**（企业微信要求 5s 内响应）
  → next/server 的 after() 里拉 kf/sync_msg（cursor 增量）
  → 按 msgid 去重落库 wecom_kf_messages
  → 命中关键词就用 send_msg 自动应答（客服侧菜单 msgmenu 或文本）
  → 后台 /admin/support 里人工接着聊（也是走 send_msg）
```

- 回调地址：`https://miaoxueshe.cn/api/wecom/kf/callback`
- 企业微信「可信企业 IP」：`121.41.207.136`

### 13.2 需要的配置（五个值，缺任一即视为未配置）

| env | 来源 |
| --- | --- |
| `WECOM_CORP_ID` | 企业微信「我的企业 → 企业信息 → 企业ID」 |
| `WECOM_KF_SECRET` | 「微信客服 → 客服账号 → API 接收消息」里的 Secret |
| `WECOM_KF_TOKEN` | 同上，回调 Token（自定义随机串） |
| `WECOM_KF_ENCODING_AES_KEY` | 同上，43 位 EncodingAESKey |
| `WECOM_KF_OPEN_KFID` | 客服账号 id，`wk` 开头（可选；只有一个客服账号时建议填） |

写入 `/home/admin/typenow.env` 后 `pm2 restart typenow --update-env`。**不需要重新 build**——
这五个键只在服务端读，没有 `NEXT_PUBLIC_` 前缀。

### 13.3 建表

`db/migrations/00069_wecom_kf.sql` 已在生产库执行过（2026-11-07），两张表：

- `wecom_kf_messages`：会话流水，`msgid` 唯一索引做幂等（`sync_msg` 会重复吐同一条）。
- `wecom_kf_state`：每个客服账号的 `next_cursor`。**必须持久化**，丢了游标会从最新开始拉，
  中间消息永久丢失。

新环境手工执行：`mysql -u typenow -p typenow < db/migrations/00069_wecom_kf.sql`。

### 13.4 自动应答规则（`src/lib/wecom-kf-auto-reply.ts`，纯函数、无状态）

首条消息回客服菜单（5 个可点项），之后按关键词命中顺序：人工/客服/投诉 → 退款/退费 →
价格/会员 → 登录/验证码 → 发音/评测/麦克风 → 课程 → 学习路径；都没命中回兜底话术，
**同一用户 10 分钟内只兜底一次**（否则会变成刷屏机器人）。用户回「菜单」「在吗」「你好」随时重出菜单。

改话术只动这一个文件，有 11 个用例覆盖（`src/__tests__/wecom-kf-auto-reply.test.ts`）。

### 13.5 三个坑（都实际踩过）

1. **`kf/*` 接口的 `access_token` 必须放 query**，放 body 会 `40001 invalid credential`。
2. **`external_userid` ≠ `users.wechat_openid`**：微信客服给的是客服体系的外部联系人 id，
   和公众号 openid 不是一套。要关联用户得走开放平台 unionid，眼下不做强行关联，
   人工对话里靠用户报手机号/订单号认人。
3. **回调必须秒回**：`sync_msg` + 发送可能超过 5 秒，所以消息处理放在 `after()`，
   路由对任何事件都直接回 `success`（只有验签失败才 403）。

### 13.6 上线后自检

```bash
# 未配置时应当是 503（不是 500，也不是 200）
curl -s -o /dev/null -w "%{http_code}\n" \
  "https://miaoxueshe.cn/api/wecom/kf/callback?msg_signature=x&timestamp=1&nonce=n&echostr=abc"
# 配好后在企业微信后台点「保存」回调，应当直接通过 URL 校验
```

后台验证：用管理员账号打开 `/admin/support`，列表为空时页面会直接显示回调地址与缺失的 env 名字。

## 14. 2026-11-15：首次产物部署 + 出款双通道 + 00077 迁移

**部署**：`SKIP_BUILD=1 DEPLOY_SSH_OPTS="-i ~/.ssh/miaoxueshe" scripts/deploy-artifacts.sh`
从 `c1ac7e2d` 换到 `49dbdf7`（`.deploy-rev` 已更新）。本机构建 `BUILD_ID=c9Hfvfk1S2gSc_6s9MZ--`，
服务器 `.next` 2.0G→解包 32MB 包体，健康检查 `/login` 200，pm2 `typenow` 重启一次即起。
上一版留在 `.next-prev-rollback-20261115-*`。

**数据库**：执行 `db/migrations/00077_transfer_bill_provider.sql`——
`withdrawal_transfers` 加 `provider ENUM('wechat','alipay') NOT NULL DEFAULT 'wechat'` 与
`idx_wt_provider_state(provider,state)`（执行前该表 0 行，无回填风险）。

**实测数据量**（纠正 §5「空库」的说法，内容其实已经在了）：
`users=1`、`payment_orders=1`（2026-11-12 微信 native ¥29 已 paid）、`courses=1181`、
`sentences=754,391`、`withdrawal_requests=0`、`partner_commissions=0`。

**开关保持不动**：`PAYOUT_MODE=wechat`、`PAYMENT_ALIPAY_DISABLED=true`。
`PAYOUT_MODE=wechat` 意味着 `loadChannelConfig().payoutAlipayEnabled === false`（出款通道
只由 `PAYOUT_MODE` 推导，`PAYOUT_*_ENABLED` 已废弃）。所以本次上线**只是把双通道代码装上了**，
线上收付款行为与之前一致。支付宝商户号没办之前不要打开，否则 `/api/payment/channels`
会把支付宝暴露给用户，预下单必然失败。

开通后按顺序改 `/home/admin/typenow.env` 两处（`pm2 restart typenow --update-env` 生效）：

```bash
PAYMENT_ALIPAY_DISABLED=false      # 收款：微信/支付宝切换
PAYOUT_MODE=both                   # 提现：微信 + 支付宝都放行（只要支付宝就写 alipay）
ALIPAY_TRANSFER_SCENE_ID=...       # 单笔转账场景报备号，申请下来后填
```

**已验证**：`/api/payment/channels` 仍只返回微信通道（符合预期）；`/api/partner/dashboard`
未登录 401；构建产物里能搜到 `alipay.fund.trans.uni.transfer`（新代码确实在包里）。

**遗留问题**：
- 公众号 `access_token` 报 `invalid ip 121.41.207.136 not in whitelist`（errcode 40164）——
  微信后台 IP 白名单里没这台机器，与本改造无关，但会影响公众号二维码登录。
- 外部网络访问 `http://miaoxueshe.cn/` 仍被阿里云备案拦截（403 `Non-compliance ICP Filing`），
  服务器本机 curl 正常；备案迁到新主体之前，用户侧访问会断。
- 老站 typenow.cn 那笔 ¥11.60 卡单（`3f5b5fd9-…`）不在本机库（本机 `withdrawal_requests=0`），
  仍需在老站处理。
