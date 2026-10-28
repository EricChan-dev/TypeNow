/**
 * 音标学习（第一期）静态数据：48 个国际音标（12 单元音 + 8 双元音 + 28 辅音）。
 *
 * 计数口径：按国内教材/人教版 48 音标体系（20 元音 + 28 辅音）。
 * 元音 20 = 12 单元音 + 8 双元音；辅音 28 含 ts/dz、tr/dr、tʃ/dʒ 三对破擦音。
 * 这与英式 44 音标（不含 tr/dr/ts/dz 独立成音）和美式带儿化标注的体系都不同，
 * 页面上必须写清用哪一套，否则家长/老师会按自己那套数，数出 44/47/48 三种结果。
 * 改动本数组时请同步跑 src/__tests__/phonetics-inventory.test.ts 的计数守卫。
 *
 * 第一期口径：
 *   · 纯前端静态数据，不接数据库、不记进度（与「查单词」同为 home 工具页）；
 *   · 助记名沿用站内「音标(单词练习)」课的谐音体系（微笑音/跑步音/咬舌音…），
 *     对个别与发音事实不符的名称做了修正（如 k 是舌后音不是舌尖音）；
 *   · 示例词只给「单词 + 中文」，不写词级音标 —— 音标细节交给 TTS 真人发音，
 *     避免静态内容里出现可疑的读音标注。
 */

export type PhonemeType = "vowel" | "diphthong" | "consonant"

export interface PhonemeExample {
  word: string
  zh: string
}

export interface Phoneme {
  /** IPA 符号，用标准 Unicode（长度符 ː U+02D0） */
  ipa: string
  /** 谐音助记名，如「微笑音」 */
  name: string
  /** 谐音字，如「义」 */
  mnemonic: string
  /** 发音要点（一句话） */
  tip: string
  /** 示例词（含该音的常用词） */
  examples: PhonemeExample[]
}

export interface PhonemeGroup {
  type: PhonemeType
  label: string
  items: Phoneme[]
}

export const PHONEME_GROUPS: PhonemeGroup[] = [
  {
    type: "vowel",
    label: "单元音",
    items: [
      {
        ipa: "iː",
        name: "微笑音",
        mnemonic: "义",
        tip: "嘴角向两侧拉开像微笑，发音拉长。",
        examples: [
          { word: "see", zh: "看见" },
          { word: "three", zh: "三" },
          { word: "tree", zh: "树" },
          { word: "green", zh: "绿色" },
          { word: "meet", zh: "遇见" },
          { word: "eat", zh: "吃" },
        ],
      },
      {
        ipa: "ɪ",
        name: "跑步音",
        mnemonic: "一",
        tip: "短促松弛，嘴角不拉开，比「衣」更含糊。",
        examples: [
          { word: "big", zh: "大的" },
          { word: "pig", zh: "猪" },
          { word: "sit", zh: "坐" },
          { word: "sister", zh: "姐妹" },
          { word: "fish", zh: "鱼" },
          { word: "city", zh: "城市" },
        ],
      },
      {
        ipa: "e",
        name: "半口音",
        mnemonic: "哀",
        tip: "口半开半合，类似「诶」但不带 i 尾音。",
        examples: [
          { word: "bed", zh: "床" },
          { word: "pen", zh: "钢笔" },
          { word: "ten", zh: "十" },
          { word: "best", zh: "最好的" },
          { word: "head", zh: "头" },
          { word: "egg", zh: "鸡蛋" },
        ],
      },
      {
        ipa: "æ",
        name: "绵羊叫",
        mnemonic: "挨",
        tip: "口张大，下巴充分下沉，比「挨」更开。",
        examples: [
          { word: "cat", zh: "猫" },
          { word: "apple", zh: "苹果" },
          { word: "bad", zh: "坏的" },
          { word: "hand", zh: "手" },
          { word: "map", zh: "地图" },
          { word: "family", zh: "家庭" },
        ],
      },
      {
        ipa: "ɜː",
        name: "饥饿音",
        mnemonic: "饿",
        tip: "嘴微开，舌身中部略抬，发音拉长。",
        examples: [
          { word: "bird", zh: "鸟" },
          { word: "girl", zh: "女孩" },
          { word: "work", zh: "工作" },
          { word: "her", zh: "她" },
          { word: "early", zh: "早的" },
          { word: "turn", zh: "转动" },
        ],
      },
      {
        ipa: "ə",
        name: "打嗝音",
        mnemonic: "呃",
        tip: "最轻最懒的音，几乎只出现在非重读音节。",
        examples: [
          { word: "about", zh: "关于" },
          { word: "banana", zh: "香蕉" },
          { word: "sofa", zh: "沙发" },
          { word: "pencil", zh: "铅笔" },
          { word: "water", zh: "水" },
          { word: "teacher", zh: "老师" },
        ],
      },
      {
        ipa: "ʌ",
        name: "惊讶音",
        mnemonic: "啊",
        tip: "短促，嘴半开，像被吓一跳时的「啊」。",
        examples: [
          { word: "up", zh: "向上" },
          { word: "bus", zh: "公交车" },
          { word: "cup", zh: "杯子" },
          { word: "love", zh: "爱" },
          { word: "mother", zh: "妈妈" },
          { word: "sun", zh: "太阳" },
        ],
      },
      {
        ipa: "ɔː",
        name: "公鸡叫",
        mnemonic: "嗷",
        tip: "双唇收圆前突，发音拉长。",
        examples: [
          { word: "door", zh: "门" },
          { word: "more", zh: "更多" },
          { word: "four", zh: "四" },
          { word: "walk", zh: "走" },
          { word: "talk", zh: "说话" },
          { word: "ball", zh: "球" },
        ],
      },
      {
        ipa: "ɒ",
        name: "恍然大悟音",
        mnemonic: "奥",
        tip: "短促圆唇，比「嗷」更短更松。",
        examples: [
          { word: "hot", zh: "热的" },
          { word: "dog", zh: "狗" },
          { word: "box", zh: "盒子" },
          { word: "stop", zh: "停止" },
          { word: "clock", zh: "时钟" },
          { word: "shop", zh: "商店" },
        ],
      },
      {
        ipa: "ɑː",
        name: "牙医音",
        mnemonic: "阿",
        tip: "口全开发长音，像医生看喉咙时的「啊」。",
        examples: [
          { word: "car", zh: "汽车" },
          { word: "far", zh: "远的" },
          { word: "father", zh: "爸爸" },
          { word: "star", zh: "星星" },
          { word: "arm", zh: "手臂" },
          { word: "laugh", zh: "笑" },
        ],
      },
      {
        ipa: "ʊ",
        name: "哭泣音",
        mnemonic: "唔",
        tip: "短促，双唇微圆，比「呜」更松。",
        examples: [
          { word: "book", zh: "书" },
          { word: "good", zh: "好的" },
          { word: "look", zh: "看" },
          { word: "put", zh: "放" },
          { word: "foot", zh: "脚" },
          { word: "full", zh: "满的" },
        ],
      },
      {
        ipa: "uː",
        name: "哭泣音",
        mnemonic: "呜",
        tip: "双唇收圆收小并前突，发音拉长。",
        examples: [
          { word: "food", zh: "食物" },
          { word: "blue", zh: "蓝色" },
          { word: "moon", zh: "月亮" },
          { word: "school", zh: "学校" },
          { word: "two", zh: "二" },
          { word: "you", zh: "你" },
        ],
      },
    ],
  },
  {
    type: "diphthong",
    label: "双元音",
    items: [
      {
        ipa: "eɪ",
        name: "应答音",
        mnemonic: "欸",
        tip: "由 e 平滑滑向 ɪ，像答应时的「欸」。",
        examples: [
          { word: "day", zh: "天" },
          { word: "name", zh: "名字" },
          { word: "cake", zh: "蛋糕" },
          { word: "rain", zh: "雨" },
          { word: "play", zh: "玩" },
          { word: "wait", zh: "等待" },
        ],
      },
      {
        ipa: "aɪ",
        name: "阿姨音",
        mnemonic: "阿姨",
        tip: "由 a 平滑滑向 ɪ。",
        examples: [
          { word: "time", zh: "时间" },
          { word: "like", zh: "喜欢" },
          { word: "five", zh: "五" },
          { word: "nice", zh: "好的" },
          { word: "eye", zh: "眼睛" },
          { word: "bike", zh: "自行车" },
        ],
      },
      {
        ipa: "ɔɪ",
        name: "棉袄衣服音",
        mnemonic: "袄衣",
        tip: "由 ɔ 平滑滑向 ɪ。",
        examples: [
          { word: "boy", zh: "男孩" },
          { word: "toy", zh: "玩具" },
          { word: "coin", zh: "硬币" },
          { word: "noise", zh: "噪音" },
          { word: "oil", zh: "油" },
          { word: "joy", zh: "快乐" },
        ],
      },
      {
        ipa: "aʊ",
        name: "老虎音",
        mnemonic: "傲",
        tip: "由 a 平滑滑向 ʊ，像老虎叫。",
        examples: [
          { word: "house", zh: "房子" },
          { word: "now", zh: "现在" },
          { word: "cow", zh: "奶牛" },
          { word: "down", zh: "向下" },
          { word: "mouth", zh: "嘴" },
          { word: "how", zh: "如何" },
        ],
      },
      {
        ipa: "əʊ",
        name: "加强语气音",
        mnemonic: "哦",
        tip: "由 ə 平滑滑向 ʊ，像恍然大悟的「哦～」。",
        examples: [
          { word: "go", zh: "走" },
          { word: "no", zh: "不" },
          { word: "home", zh: "家" },
          { word: "phone", zh: "电话" },
          { word: "boat", zh: "船" },
          { word: "know", zh: "知道" },
        ],
      },
      {
        ipa: "ɪə",
        name: "一耳音",
        mnemonic: "一耳",
        tip: "由 ɪ 平滑滑向 ə。",
        examples: [
          { word: "ear", zh: "耳朵" },
          { word: "near", zh: "近的" },
          { word: "here", zh: "这里" },
          { word: "beer", zh: "啤酒" },
          { word: "idea", zh: "主意" },
          { word: "year", zh: "年" },
        ],
      },
      {
        ipa: "eə",
        name: "爱耳音",
        mnemonic: "爱耳",
        tip: "由 e 平滑滑向 ə。",
        examples: [
          { word: "air", zh: "空气" },
          { word: "hair", zh: "头发" },
          { word: "care", zh: "关心" },
          { word: "bear", zh: "熊" },
          { word: "pear", zh: "梨" },
          { word: "there", zh: "那里" },
        ],
      },
      {
        ipa: "ʊə",
        name: "捂耳音",
        mnemonic: "捂耳",
        tip: "由 ʊ 平滑滑向 ə。",
        examples: [
          { word: "tour", zh: "旅行" },
          { word: "pure", zh: "纯净的" },
          { word: "sure", zh: "确定的" },
          { word: "cure", zh: "治愈" },
          { word: "curious", zh: "好奇的" },
          { word: "poor", zh: "贫穷的" },
        ],
      },
    ],
  },
  {
    type: "consonant",
    label: "辅音",
    items: [
      {
        ipa: "b",
        name: "嘴唇重音",
        mnemonic: "波",
        tip: "双唇闭合后突然打开爆破，声带振动。",
        examples: [
          { word: "book", zh: "书" },
          { word: "big", zh: "大的" },
          { word: "box", zh: "盒子" },
          { word: "baby", zh: "婴儿" },
          { word: "table", zh: "桌子" },
          { word: "job", zh: "工作" },
        ],
      },
      {
        ipa: "p",
        name: "嘴唇轻音",
        mnemonic: "泼",
        tip: "双唇闭合后送气爆破，声带不振动。",
        examples: [
          { word: "pen", zh: "钢笔" },
          { word: "pig", zh: "猪" },
          { word: "map", zh: "地图" },
          { word: "apple", zh: "苹果" },
          { word: "stop", zh: "停止" },
          { word: "paper", zh: "纸" },
        ],
      },
      {
        ipa: "d",
        name: "舌尖重音",
        mnemonic: "的",
        tip: "舌尖抵上齿龈后爆破，声带振动。",
        examples: [
          { word: "dog", zh: "狗" },
          { word: "door", zh: "门" },
          { word: "day", zh: "天" },
          { word: "red", zh: "红色" },
          { word: "read", zh: "读" },
          { word: "good", zh: "好的" },
        ],
      },
      {
        ipa: "t",
        name: "舌尖轻音",
        mnemonic: "特",
        tip: "舌尖抵上齿龈后送气爆破，声带不振动。",
        examples: [
          { word: "tea", zh: "茶" },
          { word: "ten", zh: "十" },
          { word: "time", zh: "时间" },
          { word: "cat", zh: "猫" },
          { word: "water", zh: "水" },
          { word: "top", zh: "顶部" },
        ],
      },
      {
        ipa: "g",
        name: "舌后重音",
        mnemonic: "哥",
        tip: "舌后部抵软腭爆破，声带振动。",
        examples: [
          { word: "go", zh: "走" },
          { word: "girl", zh: "女孩" },
          { word: "good", zh: "好的" },
          { word: "big", zh: "大的" },
          { word: "green", zh: "绿色" },
          { word: "bag", zh: "包" },
        ],
      },
      {
        ipa: "k",
        name: "舌后轻音",
        mnemonic: "科",
        tip: "舌后部抵软腭送气爆破，声带不振动。",
        examples: [
          { word: "key", zh: "钥匙" },
          { word: "cat", zh: "猫" },
          { word: "book", zh: "书" },
          { word: "cake", zh: "蛋糕" },
          { word: "clock", zh: "时钟" },
          { word: "work", zh: "工作" },
        ],
      },
      {
        ipa: "f",
        name: "牙唇音",
        mnemonic: "夫",
        tip: "上齿轻咬下唇送气，声带不振动。",
        examples: [
          { word: "fish", zh: "鱼" },
          { word: "five", zh: "五" },
          { word: "food", zh: "食物" },
          { word: "life", zh: "生活" },
          { word: "phone", zh: "电话" },
          { word: "family", zh: "家庭" },
        ],
      },
      {
        ipa: "v",
        name: "牙齿重音",
        mnemonic: "威",
        tip: "上齿轻咬下唇，声带振动。",
        examples: [
          { word: "very", zh: "非常" },
          { word: "five", zh: "五" },
          { word: "love", zh: "爱" },
          { word: "voice", zh: "声音" },
          { word: "seven", zh: "七" },
          { word: "give", zh: "给" },
        ],
      },
      {
        ipa: "s",
        name: "小毒蛇音",
        mnemonic: "思",
        tip: "舌尖靠近上齿龈送气，像蛇的嘶嘶声（c 在 i/e/y 前也发这个音）。",
        examples: [
          { word: "sun", zh: "太阳" },
          { word: "see", zh: "看见" },
          { word: "six", zh: "六" },
          { word: "bus", zh: "公交车" },
          { word: "miss", zh: "想念" },
          { word: "city", zh: "城市" },
        ],
      },
      {
        ipa: "z",
        name: "过电流音",
        mnemonic: "滋",
        tip: "发音位置同 s，但声带振动。",
        examples: [
          { word: "zoo", zh: "动物园" },
          { word: "zero", zh: "零" },
          { word: "nose", zh: "鼻子" },
          { word: "music", zh: "音乐" },
          { word: "eyes", zh: "眼睛" },
          { word: "busy", zh: "忙碌的" },
        ],
      },
      {
        ipa: "θ",
        name: "咬舌轻音",
        mnemonic: "思",
        tip: "舌尖轻放在上下齿之间送气，声带不振动。",
        examples: [
          { word: "think", zh: "想" },
          { word: "three", zh: "三" },
          { word: "thank", zh: "谢谢" },
          { word: "mouth", zh: "嘴" },
          { word: "teeth", zh: "牙齿" },
          { word: "bath", zh: "洗澡" },
        ],
      },
      {
        ipa: "ð",
        name: "咬舌重音",
        mnemonic: "滋",
        tip: "舌尖放在上下齿之间，声带振动。",
        examples: [
          { word: "this", zh: "这个" },
          { word: "that", zh: "那个" },
          { word: "mother", zh: "妈妈" },
          { word: "father", zh: "爸爸" },
          { word: "they", zh: "他们" },
          { word: "with", zh: "和…一起" },
        ],
      },
      {
        ipa: "ʃ",
        name: "安静音",
        mnemonic: "诗",
        tip: "双唇略圆前突，气流从舌面流出，像示意安静的「嘘」。",
        examples: [
          { word: "she", zh: "她" },
          { word: "shop", zh: "商店" },
          { word: "fish", zh: "鱼" },
          { word: "sure", zh: "确定的" },
          { word: "wash", zh: "洗" },
          { word: "station", zh: "车站" },
        ],
      },
      {
        ipa: "ʒ",
        name: "天热音",
        mnemonic: "日",
        tip: "发音位置同 ʃ，但声带振动，类似「日」。",
        examples: [
          { word: "usually", zh: "通常" },
          { word: "television", zh: "电视" },
          { word: "measure", zh: "测量" },
          { word: "pleasure", zh: "快乐" },
          { word: "decision", zh: "决定" },
          { word: "garage", zh: "车库" },
        ],
      },
      {
        ipa: "h",
        name: "喝水音",
        mnemonic: "喝",
        tip: "气流从喉咙轻呼出，像呵气。",
        examples: [
          { word: "hello", zh: "你好" },
          { word: "hand", zh: "手" },
          { word: "home", zh: "家" },
          { word: "happy", zh: "开心的" },
          { word: "behind", zh: "在…后面" },
          { word: "head", zh: "头" },
        ],
      },
      {
        ipa: "ts",
        name: "轮胎漏气音",
        mnemonic: "次",
        tip: "t 与 s 快速连读，像轮胎漏气（多在词尾复数）。",
        examples: [
          { word: "cats", zh: "猫（复数）" },
          { word: "meets", zh: "遇见" },
          { word: "sits", zh: "坐" },
          { word: "notes", zh: "笔记" },
          { word: "lights", zh: "灯" },
          { word: "sports", zh: "运动" },
        ],
      },
      {
        ipa: "dz",
        name: "蜜蜂音",
        mnemonic: "兹",
        tip: "d 与 z 快速连读，声带振动，像蜜蜂嗡嗡（多在词尾复数或第三人称单数）。",
        examples: [
          { word: "beds", zh: "床（复数）" },
          { word: "cards", zh: "卡片（复数）" },
          { word: "words", zh: "单词（复数）" },
          { word: "needs", zh: "需要" },
          { word: "friends", zh: "朋友（复数）" },
          { word: "reads", zh: "读" },
        ],
      },
      {
        ipa: "tr",
        name: "连辅轻音",
        mnemonic: "戳",
        tip: "t 与 r 连读，双唇略前伸，声带不振动。",
        examples: [
          { word: "tree", zh: "树" },
          { word: "try", zh: "尝试" },
          { word: "train", zh: "火车" },
          { word: "trip", zh: "旅行" },
          { word: "truck", zh: "卡车" },
          { word: "country", zh: "国家" },
        ],
      },
      {
        ipa: "dr",
        name: "连辅重音",
        mnemonic: "捉",
        tip: "d 与 r 连读，声带振动。",
        examples: [
          { word: "dream", zh: "梦" },
          { word: "drink", zh: "喝" },
          { word: "drive", zh: "驾驶" },
          { word: "dry", zh: "干的" },
          { word: "children", zh: "孩子" },
          { word: "hundred", zh: "百" },
        ],
      },
      {
        ipa: "tʃ",
        name: "吃货音",
        mnemonic: "吃",
        tip: "t 与 ʃ 连读送气，声带不振动。",
        examples: [
          { word: "chair", zh: "椅子" },
          { word: "child", zh: "孩子" },
          { word: "teacher", zh: "老师" },
          { word: "much", zh: "很多" },
          { word: "watch", zh: "手表" },
          { word: "church", zh: "教堂" },
        ],
      },
      {
        ipa: "dʒ",
        name: "老鼠音",
        mnemonic: "吱",
        tip: "d 与 ʒ 连读，声带振动，像老鼠吱吱叫。",
        examples: [
          { word: "job", zh: "工作" },
          { word: "just", zh: "只是" },
          { word: "orange", zh: "橙子" },
          { word: "page", zh: "页" },
          { word: "jacket", zh: "夹克" },
          { word: "June", zh: "六月" },
        ],
      },
      {
        ipa: "l",
        name: "快乐音",
        mnemonic: "乐/欧",
        tip: "舌尖抵上齿龈；词首像「乐」，词尾像「欧」。",
        examples: [
          { word: "like", zh: "喜欢" },
          { word: "love", zh: "爱" },
          { word: "look", zh: "看" },
          { word: "ball", zh: "球" },
          { word: "milk", zh: "牛奶" },
          { word: "feel", zh: "感觉" },
        ],
      },
      {
        ipa: "r",
        name: "弱芽音",
        mnemonic: "弱",
        tip: "舌尖卷起不触上腭，双唇略圆。",
        examples: [
          { word: "red", zh: "红色" },
          { word: "run", zh: "跑" },
          { word: "right", zh: "正确的" },
          { word: "rain", zh: "雨" },
          { word: "read", zh: "读" },
          { word: "very", zh: "非常" },
        ],
      },
      {
        ipa: "m",
        name: "鼻辅音",
        mnemonic: "姆",
        tip: "双唇闭合，气流从鼻腔通过。",
        examples: [
          { word: "moon", zh: "月亮" },
          { word: "man", zh: "男人" },
          { word: "mother", zh: "妈妈" },
          { word: "name", zh: "名字" },
          { word: "come", zh: "来" },
          { word: "time", zh: "时间" },
        ],
      },
      {
        ipa: "n",
        name: "疑问音",
        mnemonic: "嗯",
        tip: "舌尖抵上齿龈，气流从鼻腔通过。",
        examples: [
          { word: "no", zh: "不" },
          { word: "nine", zh: "九" },
          { word: "nose", zh: "鼻子" },
          { word: "man", zh: "男人" },
          { word: "sun", zh: "太阳" },
          { word: "pen", zh: "钢笔" },
        ],
      },
      {
        ipa: "ŋ",
        name: "撒娇音",
        mnemonic: "eng",
        tip: "舌后部抵软腭的鼻音，类似汉语拼音 eng。",
        examples: [
          { word: "sing", zh: "唱歌" },
          { word: "song", zh: "歌" },
          { word: "long", zh: "长的" },
          { word: "king", zh: "国王" },
          { word: "morning", zh: "早上" },
          { word: "thing", zh: "事情" },
        ],
      },
      {
        ipa: "j",
        name: "欢呼音",
        mnemonic: "耶",
        tip: "类似欢呼「耶」起始的半元音，快速滑向后面的音。",
        examples: [
          { word: "yes", zh: "是的" },
          { word: "you", zh: "你" },
          { word: "year", zh: "年" },
          { word: "young", zh: "年轻的" },
          { word: "yellow", zh: "黄色" },
          { word: "music", zh: "音乐" },
        ],
      },
      {
        ipa: "w",
        name: "握手音",
        mnemonic: "握",
        tip: "双唇收圆的半元音，快速滑向后面的音。",
        examples: [
          { word: "we", zh: "我们" },
          { word: "water", zh: "水" },
          { word: "work", zh: "工作" },
          { word: "one", zh: "一" },
          { word: "wait", zh: "等待" },
          { word: "want", zh: "想要" },
        ],
      },
    ],
  },
]
