import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  appCertSnFromPem,
  getAlipayCertSn,
  javaStyleIssuer,
  rootCertSnFromPem,
  splitPemCertificates,
} from "@/lib/alipay-cert"
import { X509Certificate } from "node:crypto"

/**
 * 支付宝公钥证书模式的 SN。
 *
 * 这些数字是**用 openssl + python 独立算出来的**（不经过本项目代码）：
 *   java_issuer = 把 `openssl x509 -noout -issuer` 的 "C=CN, O=…, CN=…" 反转成
 *                 Java `getIssuerDN().getName()` 的 "CN=…, O=…, C=CN"
 *   sn          = sha1(java_issuer + 十进制 serial)
 * 所以它们能真正证明我们的实现是对的，而不只是自己跟自己一致。
 */
const FIXTURES = join(__dirname, "fixtures", "alipay")
const read = (name: string) => readFileSync(join(FIXTURES, name), "utf8")

const APP_CERT_SN = "470ae7dcea0c967682917a66a97eda9378454cdf"
const ROOT_ALIPAY_SN = "d132f4e9ed2ffecdf80b03bdf4c43df5bc9de935"
const ROOT_OTHER_SN = "4a363437b2b28aa587852cf8c0970dbab3f4ce0d"

describe("alipay 证书序列号", () => {
  it("javaStyleIssuer 把 Node 的 RFC2253 反转成 Java 的顺序", () => {
    const cert = new X509Certificate(read("app-cert.pem"))
    // Node 给的是 "C=CN\nO=TypeNow\nCN=typenow-app"
    expect(cert.issuer).toContain("\n")
    expect(javaStyleIssuer(cert)).toBe("CN=typenow-app, O=TypeNow, C=CN")
  })

  it("应用证书 SN 与独立计算结果一致", () => {
    expect(appCertSnFromPem(read("app-cert.pem"))).toBe(APP_CERT_SN)
  })

  it("根证书只取签发者带 Alipay 的那几张，多张用 _ 连接", () => {
    const bundle = read("root-bundle.pem")
    expect(splitPemCertificates(bundle)).toHaveLength(2)
    expect(rootCertSnFromPem(bundle)).toBe(ROOT_ALIPAY_SN)
    // 反证：非支付宝 CA 的证书自己算是对的，但不该进根证书 SN
    expect(appCertSnFromPem(read("root-other.pem"))).toBe(ROOT_OTHER_SN)
    expect(rootCertSnFromPem(read("root-other.pem"))).toBeNull()
  })

  it("证书内容不合法时返回 null，不抛异常", () => {
    expect(appCertSnFromPem("not a cert")).toBeNull()
    expect(rootCertSnFromPem("-----BEGIN CERTIFICATE-----\nnope\n-----END CERTIFICATE-----")).toBeNull()
  })

  describe("getAlipayCertSn 读取环境变量", () => {
    const KEYS = [
      "ALIPAY_APP_CERT_SN",
      "ALIPAY_ROOT_CERT_SN",
      "ALIPAY_APP_CERT_PEM",
      "ALIPAY_ROOT_CERT_PEM",
    ] as const

    function withEnv(values: Partial<Record<(typeof KEYS)[number], string>>, fn: () => void) {
      const saved = KEYS.map((k) => [k, process.env[k]] as const)
      for (const k of KEYS) delete process.env[k]
      for (const [k, v] of Object.entries(values)) process.env[k] = v
      try {
        fn()
      } finally {
        for (const [k, v] of saved) {
          if (v === undefined) delete process.env[k]
          else process.env[k] = v
        }
      }
    }

    it("直接给两个 SN 时原样使用", () => {
      withEnv({ ALIPAY_APP_CERT_SN: "app123", ALIPAY_ROOT_CERT_SN: "root456" }, () => {
        expect(getAlipayCertSn()).toEqual({ appCertSn: "app123", rootCertSn: "root456" })
      })
    })

    it("给证书 PEM 时现算", () => {
      withEnv(
        {
          ALIPAY_APP_CERT_PEM: read("app-cert.pem"),
          ALIPAY_ROOT_CERT_PEM: read("root-bundle.pem"),
        },
        () => {
          expect(getAlipayCertSn()).toEqual({ appCertSn: APP_CERT_SN, rootCertSn: ROOT_ALIPAY_SN })
        },
      )
    })

    it("环境变量里的 \\n 转义也能识别", () => {
      const escaped = read("app-cert.pem").replace(/\n/g, "\\n")
      withEnv({ ALIPAY_APP_CERT_PEM: escaped, ALIPAY_ROOT_CERT_SN: "root456" }, () => {
        expect(getAlipayCertSn()).toEqual({ appCertSn: APP_CERT_SN, rootCertSn: "root456" })
      })
    })

    it("只配了一半就返回 null —— 半个 SN 会直接被网关判成参数错误", () => {
      withEnv({ ALIPAY_APP_CERT_SN: "app123" }, () => {
        expect(getAlipayCertSn()).toBeNull()
      })
    })

    it("什么都没配返回 null（公钥模式不该带这两个参数）", () => {
      withEnv({}, () => {
        expect(getAlipayCertSn()).toBeNull()
      })
    })
  })
})
