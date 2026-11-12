#!/usr/bin/env bash
# 微信支付商户 API 证书工具（离线）
#
# 为什么要有这个东西：商户平台的官方证书工具是个 GUI，只能装 Windows/macOS，
# 而且它自己生成密钥对——你在它里面点完，私钥就散落在某个你记不住的文件夹里。
# 这个脚本做同样的事，但全程离线、可复现、密钥落在你指定的目录，并且把
# 「证书串 → 证书文件」和「证书与私钥是否配对」这两步自动验掉。
#
# 用法：
#   scripts/wechatpay-cert-tool.sh gen      <目录> [--cn 1004333961] [--o 北京喵学科技有限公司]
#   scripts/wechatpay-cert-tool.sh install  <目录> <证书串文件>
#   scripts/wechatpay-cert-tool.sh verify   <目录>
#   scripts/wechatpay-cert-tool.sh env      <目录> --appid wxXXXXXXXX [--notify URL]
#
# 典型流程：
#   1) gen      → 生成 apiclient_key.pem + 打印证书请求串
#   2) 把请求串贴到商户平台「账户中心 → API 安全 → 商户API证书 → 申请证书」
#   3) 平台返回「证书串」，存成 cert.txt
#   4) install  → 转成 apiclient_cert.pem 并校验配对
#
# 私钥永远不离开本机；脚本不联网。

set -euo pipefail

die() { printf '\n❌ %s\n' "$*" >&2; exit 1; }
ok()  { printf '  ✅ %s\n' "$*"; }
warn(){ printf '  ⚠️  %s\n' "$*"; }
hr()  { printf '%s\n' "────────────────────────────────────────────────────────"; }

command -v openssl >/dev/null 2>&1 || die "本机没有 openssl"

CMD="${1:-}"
[ -n "$CMD" ] || die "用法: $0 {gen|install|verify|env} ..."
shift || true

# 取 --key value 形式的参数
flag() {
  local name="$1" out="${2:-}"
  shift 2 || true
  while [ $# -gt 0 ]; do
    if [ "$1" = "--${name}" ] && [ $# -ge 2 ]; then
      out="$2"
      shift 2
    else
      shift
    fi
  done
  printf '%s' "$out"
}

modulus_of_cert() { openssl x509 -in "$1" -noout -modulus | openssl md5 | sed 's/.*= //'; }
modulus_of_key()  { openssl rsa  -in "$1" -noout -modulus 2>/dev/null | openssl md5 | sed 's/.*= //'; }

cmd_gen() {
  local dir="${1:-}"
  [ -n "$dir" ] || die "用法: $0 gen <目录> [--cn 1004333961] [--o 商户名称]"
  shift || true
  local cn o
  cn="$(flag cn 1004333961 -- "$@")"
  o="$(flag o "北京喵学科技有限公司" -- "$@")"

  mkdir -p "$dir"
  [ -f "$dir/apiclient_key.pem" ] && die "$dir/apiclient_key.pem 已存在，拒绝覆盖（旧私钥一旦丢了，对应证书只能作废）"

  hr
  printf '生成密钥对（RSA 2048，PKCS#8）\n'
  openssl genrsa -out "$dir/apiclient_key.pem" 2048 2>/dev/null
  chmod 600 "$dir/apiclient_key.pem"
  ok "私钥 $dir/apiclient_key.pem（权限 600）"

  openssl req -new -key "$dir/apiclient_key.pem" -utf8 \
    -subj "/C=CN/O=${o}/CN=${cn}" -out "$dir/apiclient.csr"
  openssl req -in "$dir/apiclient.csr" -noout -verify >/dev/null 2>&1 || die "CSR 自签名校验失败"
  ok "证书请求 $dir/apiclient.csr"
  ok "主题 C=CN, O=${o}, CN=${cn}"

  [ "$(modulus_of_key "$dir/apiclient_key.pem")" = "$(openssl req -in "$dir/apiclient.csr" -noout -modulus | openssl md5 | sed 's/.*= //')" ] \
    || die "CSR 里的公钥和私钥不一致，请求串提交了也会拿到一张用不了的证书"

  hr
  printf '\n把下面这一整行贴到商户平台「证书请求串」输入框：\n\n'
  sed '1d;$d' "$dir/apiclient.csr" | tr -d '\n'
  printf '\n\n'
  hr
  printf '平台返回「证书串」后：\n'
  printf '  %s install %s cert.txt\n\n' "$0" "$dir"
  printf '⚠️  私钥只存在于本机。备份 %s 目录（含私钥与 CSR），丢了只能作废重申请。\n\n' "$dir"
}

cmd_install() {
  local dir="${1:-}" src="${2:-}"
  [ -n "$dir" ] && [ -n "$src" ] || die "用法: $0 install <目录> <证书串文件>"
  [ -f "$dir/apiclient_key.pem" ] || die "$dir/apiclient_key.pem 不存在，先跑 gen"
  [ -f "$src" ] || die "找不到证书串文件 $src"

  local tmp
  tmp="$(mktemp -t wxcert.XXXXXX)"
  trap 'rm -f "$tmp"' RETURN

  if grep -q 'BEGIN CERTIFICATE' "$src"; then
    tr -d '\r' < "$src" > "$tmp"
  else
    # 平台给的是纯 base64：可能带字面量 \n、空格、换行，全部清掉再按 64 列重排
    {
      printf -- '-----BEGIN CERTIFICATE-----\n'
      tr -d '\n\r\t ' < "$src" | sed 's/\\n//g' | fold -w 64
      printf -- '\n-----END CERTIFICATE-----\n'
    } > "$tmp"
  fi

  openssl x509 -in "$tmp" -noout >/dev/null 2>&1 || die "证书串解析失败（不是合法的 X.509 证书）"

  hr
  printf '证书信息\n'
  ok "主体   $(openssl x509 -in "$tmp" -noout -subject -nameopt utf8 | sed 's/^subject=//')"
  ok "签发者 $(openssl x509 -in "$tmp" -noout -issuer -nameopt utf8 | sed 's/^issuer=//')"
  ok "序列号 $(openssl x509 -in "$tmp" -noout -serial | sed 's/serial=//')"
  ok "有效期 $(openssl x509 -in "$tmp" -noout -dates | tr '\n' ' ' | sed 's/notBefore=//;s/notAfter=/→ /;s/ $//')"

  local mc mk
  mc="$(modulus_of_cert "$tmp")"
  mk="$(modulus_of_key "$dir/apiclient_key.pem")"
  if [ "$mc" != "$mk" ]; then
    printf '\n'
    die "证书与我们本地的私钥不配对（证书 ${mc:0:8}… / 私钥 ${mk:0:8}…）。
   说明这张证书是给另一把私钥签的（多半是官方 GUI 工具生成的）。
   要么用官方工具目录里的 apiclient_key.pem，要么重新用本脚本的请求串申请一张。"
  fi
  ok "证书与私钥配对"

  cp "$tmp" "$dir/apiclient_cert.pem"
  printf '\n已写入 %s/apiclient_cert.pem\n\n' "$dir"
  hr
  printf '下一步：%s env %s --appid wxXXXXXXXX\n\n' "$0" "$dir"
}

cmd_verify() {
  local dir="${1:-}"
  [ -n "$dir" ] || die "用法: $0 verify <目录>"
  [ -f "$dir/apiclient_key.pem" ] || die "缺 $dir/apiclient_key.pem"
  [ -f "$dir/apiclient_cert.pem" ] || die "缺 $dir/apiclient_cert.pem（先 install）"

  hr
  printf '校验 %s\n' "$dir"
  ok "序列号 $(openssl x509 -in "$dir/apiclient_cert.pem" -noout -serial | sed 's/serial=//')"
  ok "主体   $(openssl x509 -in "$dir/apiclient_cert.pem" -noout -subject -nameopt utf8 | sed 's/^subject=//')"
  ok "有效期 $(openssl x509 -in "$dir/apiclient_cert.pem" -noout -dates | tr '\n' ' ' | sed 's/notBefore=//;s/notAfter=/→ /;s/ $//')"
  [ "$(modulus_of_cert "$dir/apiclient_cert.pem")" = "$(modulus_of_key "$dir/apiclient_key.pem")" ] \
    && ok "私钥与证书配对" || die "私钥与证书不配对"
  printf '\n'
}

cmd_env() {
  local dir="${1:-}"
  [ -n "$dir" ] || die "用法: $0 env <目录> --appid wxXXXXXXXX [--notify URL]"
  shift || true
  local appid notify mch
  appid="$(flag appid "" -- "$@")"
  notify="$(flag notify "https://miaoxueshe.cn/api/payment/notify" -- "$@")"
  mch="$(flag mch 1004333961 -- "$@")"
  [ -n "$appid" ] || die "必须传 --appid"

  [ -f "$dir/apiclient_cert.pem" ] || die "缺 $dir/apiclient_cert.pem"
  local serial key_b64
  serial="$(openssl x509 -in "$dir/apiclient_cert.pem" -noout -serial | sed 's/serial=//')"
  key_b64="$(base64 < "$dir/apiclient_key.pem" | tr -d '\n')"

  hr
  printf '写入 /home/admin/typenow.env 的变量（把 <APIv3密钥> 换成你自己的 32 位）\n\n'
  cat <<EOF
WECHAT_PAY_MCH_ID=${mch}
WECHAT_PAY_APP_ID=${appid}
WECHAT_PAY_SERIAL_NO=${serial}
WECHAT_PAY_PRIVATE_KEY=${key_b64}
WECHAT_PAY_PLACEHOLDER=false
WECHAT_PAY_NOTIFY_URL=${notify}
WECHAT_PAY_API_V3_KEY=<APIv3密钥>
WECHAT_PAY_PUBLIC_KEY_ID=<PUB_KEY_ID_011004333961…>
WECHAT_PAY_PUBLIC_KEY_PATH=/home/admin/keys/wechatpay_pub_key_${mch}.pem
EOF
  printf '\n'
  hr
  printf '配好公钥后跑：npx tsx scripts/wechatpay-new-entity-check.ts --key %s/apiclient_key.pem --cert %s/apiclient_cert.pem --apiv3 <密钥> --pubkey <pub_key.pem> --pubkey-id <ID> --appid %s --live\n\n' "$dir" "$dir" "$appid"
}

case "$CMD" in
  gen)     cmd_gen "$@" ;;
  install) cmd_install "$@" ;;
  verify)  cmd_verify "$@" ;;
  env)     cmd_env "$@" ;;
  *)       die "未知子命令 $CMD（可用：gen / install / verify / env）" ;;
esac
