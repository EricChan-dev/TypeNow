import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  appCertSnFromPem,
  certSignatureOid,
  getAlipayCertSn,
  issuerDnForSn,
  rootCertSnFromPem,
  splitPemCertificates,
} from "@/lib/alipay-cert"
import { X509Certificate } from "node:crypto"

/**
 * 支付宝公钥证书模式的 SN。算法以官方 Node SDK `alipay-sdk`
 * 的 `antcertutil.ts` 为准（**MD5**，不是 SHA-1）：
 *
 *   principal = issuer 各段反转后用 "," 连接（无空格）
 *   sn        = md5(principal + 十进制 serial)
 *
 * 下面的数字**用 openssl + python 独立算出来的**（不经过本项目代码），
 * 所以能证明实现是对的，而不只是自己跟自己一致。
 */
const FIXTURES = join(__dirname, "fixtures", "alipay")
const read = (name: string) => readFileSync(join(FIXTURES, name), "utf8")

const APP_CERT_SN = "071c70b522e0e6925d35bdc21e85951c"
const ROOT_ALIPAY_SN = "3b946c237b7dc9b1a6bea86dba89408e"
const ROOT_OTHER_SN = "f00ca6c3eada152ebfeaeaa48b8ef4bc"
const ROOT_BUNDLE_SN = `${ROOT_ALIPAY_SN}_${ROOT_OTHER_SN}`
const ROOT_EC_SN = "20fa548e7090d0213c17b9901417840e"

describe("alipay 证书序列号", () => {
  it("issuerDnForSn 反转顺序且逗号不带空格（官方 SDK 的格式）", () => {
    const cert = new X509Certificate(read("app-cert.pem"))
    // Node 给的是 "C=CN\nO=TypeNow\nCN=typenow-app"
    expect(cert.issuer).toContain("\n")
    expect(issuerDnForSn(cert)).toBe("CN=typenow-app,O=TypeNow,C=CN")
  })

  it("应用证书 SN 与独立计算结果一致", () => {
    expect(appCertSnFromPem(read("app-cert.pem"))).toBe(APP_CERT_SN)
  })

  it("根证书把签名算法为 RSA 的几张按顺序用 _ 连接", () => {
    const bundle = read("root-bundle.pem")
    expect(splitPemCertificates(bundle)).toHaveLength(2)
    expect(rootCertSnFromPem(bundle)).toBe(ROOT_BUNDLE_SN)
  })

  it("根证书排除非 RSA 签名的证书（真实根包里那张 ECDSA 的 E1）", () => {
    // 真包 4 张里有 SM2 与 ECDSA 各一张，只算 sha1/sha256WithRSA 的两张
    expect(certSignatureOid(new X509Certificate(read("root-ec.pem")))).toBe("1.2.840.10045.4.3.3")
    expect(rootCertSnFromPem(read("root-ec.pem"))).toBeNull()
    // 混在同一个包里也只算 RSA 那张
    expect(splitPemCertificates(read("root-mixed.pem"))).toHaveLength(2)
    expect(rootCertSnFromPem(read("root-mixed.pem"))).toBe(ROOT_ALIPAY_SN)
    expect(rootCertSnFromPem(read("root-other.pem"))).toBe(ROOT_OTHER_SN)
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
          expect(getAlipayCertSn()).toEqual({ appCertSn: APP_CERT_SN, rootCertSn: ROOT_BUNDLE_SN })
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
