import subprocess, os, json, numpy as np
LINES = [
 "背了十年单词，还是写不出一句完整的英文。",
 "喵学社，把英语练习做成了闯关游戏。",
 "七百多门课程，从零基础音标，到考研真题。",
 "每天练完，进步都看得见。今日时长、连续天数，错题也统计得清清楚楚。",
 "日常口语、影视原声、经典教材，按你的目标挑一门。",
 "每天免费练三十分钟，全站课程都能用。",
 "打开浏览器就能开始。一天十五分钟，把英语用出来。",
]
VOICE = "zh-CN-XiaoxiaoNeural"
RATE = "+4%"
SR, LEAD, GAP, TAIL = 44100, 0.55, 0.42, 1.40
os.makedirs("work", exist_ok=True)
durs = []
for i, t in enumerate(LINES):
    mp3 = f"work/l{i}.mp3"; wav = f"work/l{i}.wav"
    subprocess.run(["python3","-m","edge_tts","--voice",VOICE,"--rate",RATE,"--text",t,"--write-media",mp3],
                   check=True, env={**os.environ, "PYTHONPATH": "./.pylib"})
    subprocess.run(["ffmpeg","-v","error","-y","-i",mp3,"-ar",str(SR),"-ac","1",wav], check=True)
    d = float(subprocess.run(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",wav],
                             capture_output=True, text=True).stdout.strip())
    durs.append(d)
    print(f"line{i} {d:.3f}s")

def load(p):
    a = subprocess.run(["ffmpeg","-v","error","-i",p,"-f","f32le","-ac","1","-ar",str(SR),"-"],
                       capture_output=True, check=True).stdout
    return np.frombuffer(a, dtype=np.float32)

starts, t = [], LEAD
for d in durs:
    starts.append(t); t += d + GAP
total = t - GAP + TAIL
n = int(total * SR)
buf = np.zeros(n, dtype=np.float32)
for i, s in enumerate(starts):
    v = load(f"work/l{i}.wav"); o = int(s * SR); buf[o:o+len(v)] += v[: max(0, n - o)][: len(v)]

# 垫乐：A / F#m / D / E 四段和弦，交叉淡入淡出，慢速呼吸，只做底噪
chords = [[110.00,164.81,220.00,277.18],[92.50,138.59,185.00,220.00],[73.42,110.00,146.83,185.00],[82.41,123.47,164.81,207.65]]
tt = np.arange(n) / SR
bgm = np.zeros(n, dtype=np.float32); seg = n / len(chords); xf = int(1.6 * SR)
for k, ch in enumerate(chords):
    s0 = int(k * seg); s1 = min(n, int((k + 1) * seg) + xf)
    env = np.ones(s1 - s0, dtype=np.float32)
    x = min(xf, (s1 - s0) // 2)
    if x > 0:
        env[:x] = np.linspace(0, 1, x); env[-x:] = np.linspace(1, 0, x)
    for j, f0 in enumerate(ch):
        f = f0 * (1 + 0.0015 * (j - 1.5))
        ph = 2 * np.pi * f * tt[s0:s1] + 0.055 * np.sin(2 * np.pi * 0.11 * tt[s0:s1])
        bgm[s0:s1] += (np.sin(ph).astype(np.float32) * 0.25) * env
bgm /= max(1e-6, np.abs(bgm).max()); bgm *= 0.055
fade = int(1.2 * SR); bgm[:fade] *= np.linspace(0, 1, fade); bgm[-fade:] *= np.linspace(1, 0, fade)
mix = buf + bgm * 0.9
mix /= max(1e-6, np.abs(mix).max()); mix *= 0.92
mix.astype(np.float32).tofile("work/voice_raw.f32")
subprocess.run(["ffmpeg","-v","error","-y","-f","f32le","-ar",str(SR),"-ac","1","-i","work/voice_raw.f32",
                "public/voice.wav"], check=True)
json.dump({"starts": starts, "durs": durs, "total": total}, open("work/timeline.json","w"), indent=1)
print("total", round(total,3))
