/**
 * 有道 TTS 的默认音色 —— 全站唯一来源。
 *
 * 客户端（设置页默认值）与服务端（`/api/youdao/tts` 缺省回退）过去各写一份：
 * 客户端是 youyating，服务端却回退到 youxiaomei，于是「有的地方听起来是雅婷、
 * 有的地方是小美」。这个常量把两边钉在一起；用户仍可在设置页换音色
 * （或按口音按钮临时指定），那是显式改动，不受这里影响。
 */
export const DEFAULT_YOUDAO_VOICE = "youyating"
