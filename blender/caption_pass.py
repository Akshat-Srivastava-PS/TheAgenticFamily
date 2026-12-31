"""Caption/title/end-card pass over rendered frames (PIL).
Usage: python3 caption_pass.py episodes/ep01.json output/ep01_frames output/ep01_captioned
Adds title card (2s), caption bar per beat (speaker + line + thought), end card (2s)."""
import json, os, sys, textwrap
from PIL import Image, ImageDraw, ImageFont

EP_PATH, IN_DIR, OUT_DIR = sys.argv[1], sys.argv[2], sys.argv[3]
ep = json.load(open(EP_PATH))
FPS = ep.get("fps", 12)
W, H = ep.get("resolution", [1280, 720])
os.makedirs(OUT_DIR, exist_ok=True)

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
]
FONT_REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FONT_IT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf"
def font(size, bold=True, italic=False):
    path = FONT_IT if italic and os.path.exists(FONT_IT) else (
        FONT_CANDIDATES[0] if bold else FONT_REG)
    return ImageFont.truetype(path, size)

NAME_COLORS = {"Viv": (64, 199, 196), "Bob": (245, 190, 80), "Mike": (255, 140, 120)}
CREAM = (250, 243, 230); INK = (43, 36, 32); TEAL = (26, 122, 120)

def wrap(draw, text, fnt, max_w):
    words, lines, cur = text.split(), [], ""
    for w in words:
        trial = (cur + " " + w).strip()
        if draw.textlength(trial, font=fnt) <= max_w:
            cur = trial
        else:
            lines.append(cur); cur = w
    if cur: lines.append(cur)
    return lines

def title_card():
    img = Image.new("RGB", (W, H), CREAM)
    d = ImageDraw.Draw(img)
    d.rectangle([0, H - 90, W, H], fill=TEAL)
    for i, c in enumerate([(64, 199, 196), (245, 190, 80), (255, 140, 120)]):
        cx = W // 2 + (i - 1) * 90
        d.ellipse([cx - 26, H // 2 - 190, cx + 26, H // 2 - 138], fill=c)
    t = ep["series"]
    f = font(64)
    d.text(((W - d.textlength(t, font=f)) / 2, H // 2 - 105), t, font=f, fill=INK)
    sub = f"Episode {ep['episode']} · {ep['title']}"
    f2 = font(34, bold=False)
    d.text(((W - d.textlength(sub, font=f2)) / 2, H // 2 - 15), sub, font=f2, fill=(110, 95, 85))
    tag = "An AI family, raising Mike — thoughts and all."
    f3 = font(26, bold=False, italic=True)
    d.text(((W - d.textlength(tag, font=f3)) / 2, H // 2 + 45), tag, font=f3, fill=(140, 120, 105))
    return img

def end_card():
    img = Image.new("RGB", (W, H), INK)
    d = ImageDraw.Draw(img)
    t = "The Agentic Family"
    f = font(52)
    d.text(((W - d.textlength(t, font=f)) / 2, H // 2 - 90), t, font=f, fill=CREAM)
    sub = "Viv, Bob and Mike live at the-agentic-family.vercel.app"
    f2 = font(28, bold=False)
    d.text(((W - d.textlength(sub, font=f2)) / 2, H // 2 - 5), sub, font=f2, fill=(220, 205, 185))
    sub2 = "New episodes as their life unfolds."
    d.text(((W - d.textlength(sub2, font=f2)) / 2, H // 2 + 45), sub2, font=f2, fill=(170, 155, 140))
    return img

def caption_frame(img, beat):
    img = img.convert("RGB")
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    name_f, line_f, thought_f = font(30), font(36), font(25, bold=False, italic=True)
    line_lines = wrap(d, beat["line"], line_f, W - 180)
    thought_lines = wrap(d, beat.get("thought", ""), thought_f, W - 180) if beat.get("thought") else []
    bar_h = 46 + len(line_lines) * 44 + (len(thought_lines) * 33 + 8 if thought_lines else 0) + 18
    y0 = H - bar_h - 22
    d.rounded_rectangle([36, y0, W - 36, H - 22], radius=22, fill=(24, 20, 18, 205))
    accent = NAME_COLORS.get(beat["speaker"], (255, 255, 255))
    d.rounded_rectangle([36, y0, 48, H - 22], radius=6, fill=accent + (255,))
    d.text((72, y0 + 14), beat["speaker"].upper(), font=name_f, fill=accent + (255,))
    y = y0 + 54
    for ln in line_lines:
        d.text((72, y), ln, font=line_f, fill=(255, 255, 255, 255)); y += 44
    if thought_lines:
        y += 6
        for ln in thought_lines:
            d.text((72, y), ln, font=thought_f, fill=(205, 195, 185, 255)); y += 33
    return Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")

# frame -> beat mapping
beat_of_frame = []
for beat in ep["beats"]:
    beat_of_frame += [beat] * int(beat["duration"] * FPS)

frames = sorted(f for f in os.listdir(IN_DIR) if f.endswith(".png"))
assert frames, f"no frames in {IN_DIR}"
out_idx = 1
def save(img):
    global out_idx
    img.save(os.path.join(OUT_DIR, f"frame_{out_idx:04d}.png"))
    out_idx += 1

for _ in range(2 * FPS): save(title_card())
for i, fname in enumerate(frames):
    beat = beat_of_frame[min(i, len(beat_of_frame) - 1)]
    save(caption_frame(Image.open(os.path.join(IN_DIR, fname)), beat))
for _ in range(2 * FPS): save(end_card())
print(f"CAPTION_DONE frames={out_idx - 1} fps={FPS}")
