#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
生成 5 段 15 秒《真实使用者第一人称视角》抖音 9:16 竖屏 AI 实景视频素材 (muse-video, 15s)
硬性红线：
  1. 严禁出现任何网站 Logo、猫书图标、品牌名（严禁出现“喵学未来”/“TypeNow”等任何字样）或网址；
  2. 植入网站最具辨识度的视觉锚点：云朵彩虹键盘、奶油萌猫键盘、赛博机械键盘、糖果蝴蝶结键盘、AI口语实时对话界面；
  3. 全部从真实用户日常视角切入（母女陪读、父子闯关PK、考研党深夜自习室、女大学生宿舍、社恐居家AI口语对练），引发抖音评论区主动追问“求同款网站”。
"""

import base64
import concurrent.futures
import json
import re
import subprocess
import time
import urllib.request
from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent.parent
REF_DIR = ROOT / ".acme-tmp/ugc-refs"
OUT_DIR = ROOT / "partner-pack-2026-12/ai-ugc-15s"
KF_DIR = OUT_DIR / "keyframes"
OUT_DIR.mkdir(parents=True, exist_ok=True)
KF_DIR.mkdir(parents=True, exist_ok=True)

PIC_KEY = re.search(r"sk-[a-zA-Z0-9_-]+", (ROOT / "keys/pic_api.txt").read_text(encoding="utf-8")).group(0)
ENV = {}
for line in (ROOT / ".env.local").read_text(encoding="utf-8").splitlines():
    line = line.strip()
    if "=" in line and not line.startswith("#"):
        k, v = line.split("=", 1)
        ENV[k.strip()] = v.strip().strip("\"'")

VIDEO_KEY = ENV["VIDEO_KEY"]
VIDEO_BASE = (ENV.get("VIDEO_URL") or "https://yy.shagentai.com/v1").rstrip("/")

SCENES = [
    {
        "id": "01-母女伴学-云朵彩虹键盘-15s",
        "ref": "ui-01-cloud-rainbow.png",
        "kf_prompt": (
            "Realistic warm vertical 9:16 lifestyle smartphone video frame (UGC style, shot on iPhone, warm evening desk lamp light). "
            "Keep all main subjects and the full tablet screen comfortably inside the central 80% horizontal area so nothing touches the left or right edge. "
            "In a cozy modern Chinese home study room, a smiling 9-year-old Chinese girl with ponytails and her gentle young mother sit side by side at a wooden desk. "
            "On the desk is an open tablet/laptop clearly displaying the EXACT English sentence typing interface from the reference image: "
            "at the bottom of the screen is the iconic cute sky-blue cloud-shaped keyboard with a small rainbow on top and pastel keycaps, above it is the cute 3D cartoon boy eating cereal and the sentence 'I eat cereal for breakfast.' "
            "NO brand logo, NO website name, NO URL, NO watermark."
        ),
        "vid_prompt": (
            "真实生活感手机竖屏实拍视频（宝妈日常记录视角，无任何文字字幕、无任何网站Logo或水印）。"
            "[0-5s] 温馨暖光书桌前，扎马尾的中国小女孩看着面前平板屏幕上的3D吃麦片插画与天空蓝云朵彩虹软萌键盘，双手在键盘上轻快敲击英语句子 I eat cereal for breakfast，屏幕上的云朵键帽随敲击微微高亮，妈妈在身旁温柔注视微笑；"
            "[5-10s] 镜头柔和微推近景，小女孩自信跟读出英语句子 I eat cereal for breakfast，按下回车键完成整句输入，屏幕弹出清脆过关星光反馈；"
            "[10-15s] 小女孩开心地转头看向妈妈露出灿烂笑容并比出耶的手势，妈妈宠溺地摸摸女儿的头点头夸赞。原生音效包含清脆治愈的打字按键声、纯正英文朗读声与温馨亲子笑声。"
        ),
    },
    {
        "id": "02-父子闯关PK-奶油萌猫键盘-15s",
        "ref": "ui-02-cute-cat.png",
        "kf_prompt": (
            "Realistic bright sunlit vertical lifestyle smartphone video frame (shot on iPhone 16 Pro, natural weekend afternoon sunlight in a cozy Chinese living room). "
            "IMPORTANT COMPOSITION: Keep both the father, the boy, and the ENTIRE laptop screen well inside the central 80% horizontal safe zone (leave natural room background margin on far left and far right). "
            "A cheerful 35-year-old Chinese father wearing casual glasses and his energetic 10-year-old son sit together at a light oak table, leaning in excitedly toward an open silver laptop. "
            "The laptop screen clearly displays the EXACT English sentence typing interface from the reference image: "
            "at the bottom of the screen is the iconic warm milk-tea cream keyboard with cute 3D cat ears on the top corners, cat-paw Shift keys, and a sleeping kitty face on the spacebar; above it is the cute 3D cartoon illustration and the English sentence 'I make my bed.' being typed. "
            "NO brand logo, NO website name, NO URL, NO subtitles, NO watermark."
        ),
        "vid_prompt": (
            "真实生活感手机竖屏实拍视频（奶爸陪儿子闯关日常视角，无任何屏幕外文字字幕、无任何网站Logo或水印）。"
            "[0-5s] 阳光明亮的客厅木桌前，10岁中国小男孩专注盯着笔记本屏幕上的3D插画和暖奶茶色猫耳朵「奶油萌猫」虚拟键盘，双手飞快敲击键盘拼写英语句子 I make my bed，屏幕上的猫爪与奶油键帽随按键节奏逐个亮起，身旁的年轻爸爸屏住呼吸加油助威；"
            "[5-10s] 小男孩大声清晰地读出 I make my bed 并帅气按下回车键，笔记本屏幕弹出金色连击星星与通关勾号特效；"
            "[10-15s] 小男孩兴奋地握拳欢呼，转头与爸爸在空中清脆击掌（High-five），父子俩开怀大笑。原生音效包含清脆有节奏的键盘敲击声、响亮的英文跟读声、通关叮咚音效与父子清脆击掌欢笑声。"
        ),
    },
    {
        "id": "03-考研党自习室-赛博机械键盘-15s",
        "ref": "ui-03-cyber-mech.png",
        "kf_prompt": (
            "Realistic vertical lifestyle smartphone video frame (authentic Kaoyan postgraduate exam study vlog aesthetic, shot on iPhone, warm focused desk lamp in a quiet Chinese university study room at dusk). "
            "IMPORTANT COMPOSITION: Frame from a slightly elevated over-the-shoulder angle so the 22-year-old student and the ENTIRE laptop screen sit cleanly inside the central 80% horizontal safe zone without touching left or right image borders. "
            "A focused 22-year-old Chinese female postgraduate exam student wearing silver over-ear wireless headphones sits at a study desk with thick English exam prep books, sticky notes (blank, no brand names), and an iced Americano cup nearby. "
            "Her open sleek laptop screen clearly displays the clean English sentence dictation interface based on the reference image: "
            "at the bottom of the clean white webpage is the iconic dark matte-black cyber mechanical on-screen keyboard with glowing cyan-and-violet RGB keycap backlights, a bright coral-red Esc key, and a glowing cyan Enter key; above it is a Chinese prompt and the English exam sentence 'Persistence turns effort into fluency.' with colorful grammar highlight bars. "
            "NO brand logo, NO website name, NO URL, NO watermark."
        ),
        "vid_prompt": (
            "真实沉浸式考研党自习室手机竖屏实拍Vlog（第一人称备考日常感，无任何字幕贴纸、无任何网站Logo或水印）。"
            "[0-4s] 安静的考研自习室桌面，戴着银色头戴式降噪耳机的年轻女生先低头看了一眼手边的纸质英语真题本，轻轻提笔思索，随后将目光移向面前的笔记本电脑屏幕；"
            "[4-11s] 镜头柔和推进至过肩特写，女生双手在键盘上行云流水地盲敲英文句子 Persistence turns effort into fluency，笔记本屏幕底部的黑青紫渐变背光赛博机械键盘随每一次敲击精准亮起青色光效，句中单词逐个浮现并亮起清新的语法结构高亮条；"
            "[11-15s] 整句敲完通关，女生嘴角扬起笃定释然的微笑，拿起荧光笔在笔记本上利落记下句型。原生音效包含极致解压的沉浸式机械键盘ASMR敲击声、轻柔纯正的英文句子朗读声与安静自习室翻书沙沙声。"
        ),
    },
    {
        "id": "04-女大学生宿舍-糖果蝴蝶结键盘-15s",
        "ref": "ui-04-candy-ribbon.png",
        "kf_prompt": (
            "Realistic cozy vertical lifestyle smartphone video frame (authentic Chinese college dorm study-with-me vlog style, warm fairy string lights in soft background bokeh, shot on iPhone). "
            "IMPORTANT COMPOSITION: Keep the laptop screen and hands centered well within the middle 80% width so the entire laptop screen is completely visible with margin on both sides. "
            "In a clean cream-toned college dorm desk setup, a cheerful 20-year-old Chinese college girl in a soft pastel cardigan is typing on a sleek white-silver laptop. "
            "The laptop screen prominently displays the EXACT English sentence typing interface from the reference image: "
            "at the bottom of the screen is the super eye-catching butter-yellow keyboard frame with pink-and-white candy-stripe borders, a cute 3D pink ribbon bow at the top center, and pastel rainbow macaron keycaps; above it is a cute 3D illustration and the English idiom sentence 'Let me sleep on it.' being typed. "
            "Her college roommate leans in curiously from the side looking delighted by the cute candy-bow keyboard on screen. "
            "NO brand logo, NO website name, NO URL, NO watermark."
        ),
        "vid_prompt": (
            "真实生活感大学女生宿舍手机竖屏实拍视频（室友种草日常视角，无任何字幕贴纸、无任何网站Logo或水印）。"
            "[0-5s] 温馨奶油风大学宿舍书桌前，女生双手轻快敲击笔记本电脑，屏幕上超可爱的奶油黄粉白斜纹边「糖果蝴蝶结」马卡龙键盘一格格亮起柔和彩光，上方逐词拼出地道英语口语句 Let me sleep on it；"
            "[5-10s] 屏幕发出纯正美式发音 Let me sleep on it 并弹出星星过关动效，端着马克杯经过的室友被清脆声音和屏幕顶部的立体粉蝴蝶结糖果键盘吸引，探过头好奇地指着屏幕轻声惊叹；"
            "[10-15s] 女生笑着指了指屏幕上的3D插画和糖果键盘给室友演示下一句，两人开心地相视微笑。原生音效包含清脆治愈的糖果键盘敲击声、地道美式女声英文朗读与宿舍女孩自然惊喜的轻声交流。"
        ),
    },
    {
        "id": "05-社恐口语自救-AI外教实时对话-15s",
        "ref": "ui-05-ai-talk.png",
        "kf_prompt": (
            "Realistic cozy vertical lifestyle smartphone video frame (shot on iPhone, warm cozy bedroom desk by a window at night, authentic self-improvement vlog aesthetic). "
            "IMPORTANT COMPOSITION: Keep the young adult learner and the ENTIRE tablet/laptop screen comfortably inside the central 80% horizontal safe zone with margin on both left and right edges. "
            "A relatable 24-year-old young Chinese learner wearing compact wireless earbuds sits comfortably alone in a cozy bedroom, speaking English casually toward an open sleek tablet/laptop on the desk without any shyness. "
            "The screen clearly displays the EXACT clean AI English speaking practice chat interface from the reference image: "
            "on the left half of the screen is the friendly smiling female AI tutor avatar portrait and bold English prompt 'Sure! One medium iced oat latte. Would you like that for here or to go?'; on the right half are clean blue and white bilingual chat bubbles with a warm orange natural-phrasing feedback card; at the bottom center is the prominent purple pill button for voice speaking. "
            "NO brand logo, NO cat icon, NO website name, NO URL, NO watermark."
        ),
        "vid_prompt": (
            "真实生活感居家练口语手机竖屏实拍视频（社恐独自在家练口语第一人称记录感，无任何屏幕外字幕、无任何网站Logo或水印）。"
            "[0-5s] 安静温馨的卧室书桌前，戴着无线耳机的中国青年独自对着面前的平板屏幕练习咖啡店英语点单，手指轻触屏幕底部的紫色语音按钮，按钮泛起柔和声波涟漪，主人公自然开口说英文 Could I get a medium iced oat latte please；"
            "[5-11s] 屏幕右侧实时浮现蓝色英文气泡与温暖的地道表达肯定提示，屏幕左侧温柔女外教头像微微律动，传出自然亲切的美式女声回应 Sure, one medium iced oat latte, would you like that for here or to go；"
            "[11-15s] 主人公听懂后眼睛一亮，放松自信地微笑点头，再次轻点语音按钮流利回答 To go please，彻底告别开口尴尬。原生音效包含学习者清晰的英文口语声、温柔地道的AI女外教英文对答声与静谧温馨的房间环境音。"
        ),
    },
]


def crop_1024x1536_to_9x16(im: Image.Image) -> Image.Image:
    """将 1024x1536 (2:3) 无黑边、无模糊条地裁切缩放至原生满屏 1080x1920 (9:16)。"""
    # 1024x1536 -> 中央 864x1536 恰好严格等于 9:16，因生图提示词已约束主体在中央 80% 安全区内，不伤屏幕边缘且100%满屏无模糊条！
    return ImageOps.fit(im.convert("RGB"), (1080, 1920), method=Image.LANCZOS, centering=(0.5, 0.5))


def ensure_keyframe(scene: dict) -> Path:
    kf_jpg = KF_DIR / f"{scene['id']}.jpg"
    if kf_jpg.exists() and kf_jpg.stat().st_size > 80_000:
        print(f"[KF SKIP] {kf_jpg.name}")
        return kf_jpg

    ref_path = REF_DIR / scene["ref"]
    raw_png = KF_DIR / f"{scene['id']}_raw.png"

    targets = [
        ("shyfai gpt-image-2", "https://agent3.shyfai.cn/v1/images/edits", PIC_KEY, "gpt-image-2"),
        ("shagentai gpt-image-2.6", f"{VIDEO_BASE}/images/edits", VIDEO_KEY, "gpt-image-2.6"),
        ("shagentai muse-image", f"{VIDEO_BASE}/images/edits", VIDEO_KEY, "muse-image"),
    ]
    for label, url, key, model in targets:
        for attempt in range(2):
            r = subprocess.run(
                [
                    "curl", "-s", "-m", "180", "-X", "POST", url,
                    "-H", f"Authorization: Bearer {key}",
                    "-F", f"model={model}",
                    "-F", f"prompt={scene['kf_prompt']}",
                    "-F", "size=1024x1536",
                    "-F", f"image=@{ref_path}",
                ],
                capture_output=True,
                text=True,
            )
            try:
                d = json.loads(r.stdout)
                if "data" in d and d["data"]:
                    it = d["data"][0]
                    if it.get("url"):
                        subprocess.run(["curl", "-s", "-L", "-o", str(raw_png), it["url"]], check=True)
                    elif it.get("b64_json"):
                        raw_png.write_bytes(base64.b64decode(it["b64_json"]))
                    im916 = crop_1024x1536_to_9x16(Image.open(raw_png))
                    im916.save(kf_jpg, quality=93)
                    print(f"[KF OK] {scene['id']} via {label} ({kf_jpg.stat().st_size // 1024} KB)", flush=True)
                    return kf_jpg
                else:
                    print(f"[KF WARN] {scene['id']} {label} ({attempt}): {r.stdout[:180]}", flush=True)
            except Exception as e:
                print(f"[KF ERR] {scene['id']} {label} ({attempt}): {e}", flush=True)
            time.sleep(3)

    raise RuntimeError(f"Failed to generate keyframe for {scene['id']}")


def submit_muse_15s(scene: dict, kf_jpg: Path) -> str:
    for attempt in range(3):
        r = subprocess.run(
            [
                "curl", "-s", "-m", "120", "-X", "POST", f"{VIDEO_BASE}/videos",
                "-H", f"Authorization: Bearer {VIDEO_KEY}",
                "-F", "model=muse-video",
                "-F", f"prompt={scene['vid_prompt']}",
                "-F", "seconds=15",
                "-F", "size=1080x1920",
                "-F", f"input_reference=@{kf_jpg}",
            ],
            capture_output=True,
            text=True,
        )
        try:
            d = json.loads(r.stdout)
            tid = d.get("id") or d.get("task_id")
            if tid:
                print(f"[MUSE SUBMITTED] {scene['id']} -> {tid} (15s)", flush=True)
                return tid
            print(f"[MUSE SUBMIT WARN] {scene['id']} ({attempt}): {r.stdout[:220]}", flush=True)
        except Exception as e:
            print(f"[MUSE SUBMIT ERR] {scene['id']} ({attempt}): {e}", flush=True)
        time.sleep(5)
    raise RuntimeError(f"Failed to submit muse-video for {scene['id']}")


def main():
    todo = [s for s in SCENES if not (OUT_DIR / f"{s['id']}.mp4").exists() or (OUT_DIR / f"{s['id']}.mp4").stat().st_size < 300_000]
    if not todo:
        print("全部 5 段 15s AI 视频均已就绪！")
        return

    print(f"待生成片段 ({len(todo)}): {[s['id'] for s in todo]}", flush=True)

    # 1. 并发生成 9:16 满屏无标关键帧
    kf_map: dict[str, Path] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        fut_to_scene = {ex.submit(ensure_keyframe, s): s for s in todo}
        for fut in concurrent.futures.as_completed(fut_to_scene):
            s = fut_to_scene[fut]
            kf_map[s["id"]] = fut.result()

    # 2. 并发提交 muse-video (seconds=15, size=1080x1920)
    pending: dict[str, str] = {}
    for s in todo:
        tid = submit_muse_15s(s, kf_map[s["id"]])
        pending[s["id"]] = tid

    # 保存任务 ID 快照以便断点恢复
    (OUT_DIR / "tasks_manifest.json").write_text(json.dumps(pending, ensure_ascii=False, indent=2), encoding="utf-8")

    # 3. 并发轮询直到全部下载完成
    deadline = time.time() + 1200
    while pending and time.time() < deadline:
        time.sleep(15)
        for sid in list(pending.keys()):
            tid = pending[sid]
            try:
                req = urllib.request.Request(
                    f"{VIDEO_BASE}/videos/{tid}",
                    headers={"Authorization": f"Bearer {VIDEO_KEY}"},
                )
                d = json.loads(urllib.request.urlopen(req, timeout=30).read().decode("utf-8"))
                st = d.get("status", "")
                pg = d.get("progress", "")
                print(f"  [POLL] {sid}: {st} ({pg}%)", flush=True)
                if st == "completed":
                    out_mp4 = OUT_DIR / f"{sid}.mp4"
                    creq = urllib.request.Request(
                        f"{VIDEO_BASE}/videos/{tid}/content",
                        headers={"Authorization": f"Bearer {VIDEO_KEY}"},
                    )
                    mp4_bytes = urllib.request.urlopen(creq, timeout=180).read()
                    out_mp4.write_bytes(mp4_bytes)
                    print(f"✅ [DOWNLOADED] {out_mp4.name} ({len(mp4_bytes) / (1024 * 1024):.2f} MB)", flush=True)
                    del pending[sid]
                elif st in ("failed", "cancelled", "canceled"):
                    print(f"❌ [FAILED] {sid}: {json.dumps(d, ensure_ascii=False)[:300]}", flush=True)
                    del pending[sid]
            except Exception as e:
                print(f"  [POLL WARN] {sid}: {e}", flush=True)

    print(f"\n=== 批次结束，剩余未完成: {list(pending.keys())} ===", flush=True)


if __name__ == "__main__":
    main()
