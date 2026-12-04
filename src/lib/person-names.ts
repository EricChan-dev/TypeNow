/**
 * 跨句归一的人名表 —— **生成物，别手改**。
 *
 * 生成器：`node scripts/build-person-names.mjs`（只读线上库，按 sentence.words 聚合）。
 * 判定规则：该词在 ≥2 句里被标成 `人名`/`PROPN_PERSON`，且从未(>10%)被标成普通词性。
 *
 * 为什么需要它：`words[].pos` 是两套标注口径混在一起的，同一个名字在不同句子里
 * 可能是 `人名` 也可能是 `PROPN`；而 `PROPN` 里还混着 China/English/Sunday 这类
 * **该练**的地名/语言/节日，不能整类当人名。用「其它句子怎么标它」来补这个洞，
 * 精确保住人名、同时不误伤地名（见 __tests__/slot-hints-names.test.ts 的断言）。
 *
 * 919 条。
 */
const RAW = `
  ababa abu adam adams addis aires aiwen aki alan alan's albert alberta aleko's alex alex's
  alexander alfred ali alice alice's alison allen amy amy's ana andersen anderson andrea andrew
  andrews andy angela angela's angeles ann ann's anna anna's annabeth's anne's annie annie's
  anthony antonio antonio's aphrodite apollo archimedes ares ares's aristotle armstrong arnold
  aron arthur's arun audrey austin avatar baggie bai baishi bajie baobao barbara baskerville
  batumi beckett becky beethoven's behrman beibei beihong ben ben's benny benson berger bernard
  bert bethune betty bi big ben billy binbin binbin's bing bo bob bob's bobby bobby's bobo boggis
  booky boston boswell boya brad brian brontë bruce brunner's bts buenos bunce cai calais cam cao
  carl carl's carla carla's carlo carlos carlson carlton carmen carnarvon carnegie carol carolina
  carson cathy caulfield cerberus chan chang chang'e changhong chang’e chaplin charles charlie
  charlie's charlotte charlton charon's chen chen's chenlin cherrville chesterton chiang ching
  chiron's chloe chong chou chris christ christopher churchill cinderella cindy claire claire's
  clara clare claus coco colette colin columbia columbus confucius confucius' congcong costa craig
  crusoe crusty's cruz cunningham cupid curie cutty dachao daisy daiyu daming's dan daniel
  daniel's danny darcy darwin dave dave's david david's davis debbie denver diana dick dick's
  dickens diffo dino dong dongdong dongpo dorian doris douglas dover du dwen dylan echidna eddie
  eddy edgar edison edward eerie's einstein einstein's el elena elkor ella ellen's ellie elsa
  elsa's em's emily emily's emma eric erica erlang everest eyre fabre fang fangfang fay feifei
  feiyang felix feng feynman fido fifi fiona florence florida francisco fred freddy friedston
  fuzhou gabe's gagarin gandhi gao gary gatsby george george's georgia gigi gisborne gogh gogh's
  gogo goldenhorn goldilocks goldman gong gouffre graham greenwood gregg grenoble grinker's
  grover's gu guan guanyin's gunter guo guoguo hades hades's hai hai's haifeng hamelin han hans
  hansel hao haohao harley harry harry's harvard hawking hawkins hayden hayes helen hemingway heng
  henry henry's hepburn hercules hermes hillary holly's holmes hong houdini howard hu hua huang
  huanhuan hubble hugo hui hyde iris isaac jack jack's jackie jackson jackson's jake james james's
  jan jane jane's jason jasper jay jay's jd jeff jekyll jenkins jenner jenny jenny's jeremy
  jessica jesus ji jiacheng's jiajia jiamin jiaming jian jiang jiang's jie jill jill's jim jim's
  jimmy jimmy's jin jina's jing jingjing jinshi jk joe joe's joel joey john john's johnny johnson
  johnsy jon jones jones's jose joseph judson judy jules julia julian julie juliet julius jun
  junfeng junjun justin kaa kang kangkang kara karen karl karla kate kate's katherine katy ke
  keiji keller kelly ken ken's kennedy kevin khan kieran kiki kim kim's kip's kitty kitty's kituro
  kong krista kron ku's lala lanlan lao larry larry's las laura leah leah's lear leblanc lee lee's
  lei lele lena leo leon leonardo letian lewis li li ming li's liang lichun lila lili lily lily's
  lin lin's lincoln linda ling lingling lingling's linlin lisa lisa's liu liwei liz liza logan
  loki's longping los louis louise lu lucas lucy lucy's luke luke's lulu lun luo luther lynch lynn
  ma maathai maddy madison maggie mai maisy malcolm malcolm's mandy maomao mar marco maria marie
  marilyn's mario martha martin mary mary's maryland matt matthew max max's maxwell maya mazu
  medusa's meg megan mei meiping mencius meng merlin merrill messi messua's mia michael
  michelangelo michelle michelle's michigan mick mickey mike mike's milan miller milly mimi min
  ming ming's mingming mingyu minmin mo moana mocky mog moldova molly momo mona monica morin
  mowgli's mozart mufasa mulan munger nan nana nancy napoleon nasa nathan's ned neijing neil
  nereid newton nezha nian nick's nicola nikki nini niño noah noah's nokk noodler norman oliver
  oliver's olivia olympus orion orson oscar oz pablo palmer pam panpan pasteur patrick patrick's
  paul paul's paula peabody pele peng peppa's percy pete pete's peter peter's philip philip's
  phillip picasso pierre pinhurst pinky pip plato polaris polly polo poseidon potolaca potter
  princeton proust's qi qian qianlong qianyu qiaozhi qin qiqi qu rachel's raj raymond reid
  rembrandt rex rhon richard richard's ricky rita roald robbie's robert roberts robinson rochester
  roderick rome romeo rong rosa ross rowling roy ruby's ruirui ruth ryan sachs sai sally sally's
  sam sam's sami sammy samshaad san sandra sandy's santa sara sarah sarah's sark sato sawyer scott
  scrooge sebastian seneca shackleton shakespeare shakespeare's shan shao shaolin sharon shelley
  sheng shenshen sherry shi shi's shiyao shiyue shuai shuey shunyou sid silbury simon simon's
  smith smith's snipsnip snoopy socrates sofia sophia sophie sophie's sparky spiderman st stan
  stanford stanley stephen steve steve's stevenson stevenson's stewart stewart's stonewall stuart
  styx su sue sue's sullivan susan susan's susie suzhou tang tanya tao tao's tara tarzan taylor
  ted teng tess thermopylae thomas thompson tian tiantian tilly's tim tim's tina ting tingting
  tippi titanic toby toby's todd tom tom's tommy tommy's tongxin tony topsail tracy trump tu tuo
  tutu tutu's twain twain's usain vasa vegas venus verrazano victor victoria vincent vinci
  virginia von wang wang's wangari washington watson wayle wei wen wenbo wenchuan wendi wendy
  weng's wenjing westhaven westray whitacre whitcomb white's wilbur wilbur's wilde william
  williams williams' willie willy wilson wolfgang wong wood's woodford woolf wooster wu wujing
  wukong xia xiake xian xiang xiangru xiao xiaobei xiaofei xiaofeng xiaogang xiaoguo xiaohong
  xiaohua xiaojiang xiaoli xiaoming xiaopu xiaoqi xiaotian xiaoxiao xiaoyu xiaoyueliang's xin xing
  xinxin xizhi xu xuanxuan xue xueqin xuesen xun ya'an yafei yaming yan yancy yang yang's yangyang
  yao yaoyao ye yellowbrows yihan yiman yiming yin ying yiyi yong youyou yu yuan's yuanyuan yukio
  yun yuri yutang's zack zeke zeus zeus's zhang zhao zhaoyang zheng zhong zhongyi zhou zhuang
  zhuge zhurong zilu ziqi zoe
`

/**
 * 明确不属于人名的地名/城市/州/大学/机构及拆词误入词（如 `big ben` 拆出的 `big`）。
 * 历史库中这些词曾被误标为 `PROPN_PERSON` / `人名` 而混入 RAW，这里统一剔除。
 */
const EXCLUDED_NON_PERSON_SURFACES = new Set<string>([
  "ababa", "addis", "aires", "alberta", "angeles", "batumi", "big", "boston", "bts",
  "buenos", "calais", "carolina", "columbia", "costa", "denver", "dover", "everest",
  "florence", "florida", "francisco", "fuzhou", "georgia", "grenoble", "harvard",
  "las", "los", "maryland", "michigan", "milan", "moldova", "nasa", "olympus",
  "princeton", "rome", "san", "stanford", "suzhou", "thermopylae", "titanic",
  "vegas", "virginia", "wenchuan", "xian", "ya'an", "zhaoyang",
])

/** 小写、去标点后的人名集合（查询前请用 cleanWordForNameLookup 清洗）。 */
export const PERSON_NAME_SURFACES: ReadonlySet<string> = new Set(
  RAW.split("\n")
    .flatMap((line) => line.trim().split(/\s+/))
    .filter((w) => w.length > 0 && !EXCLUDED_NON_PERSON_SURFACES.has(w)),
)

/** 该词形是否是「有跨句人名证据」的词。 */
export function isKnownPersonName(surface: string): boolean {
  return PERSON_NAME_SURFACES.has(surface)
}
