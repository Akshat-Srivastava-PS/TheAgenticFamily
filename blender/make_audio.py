"""Procedural soft music-box tone bed (placeholder until real voices).
Usage: python3 make_audio.py <seconds> <out.wav>"""
import math, struct, sys, wave

seconds, out = float(sys.argv[1]), sys.argv[2]
rate = 44100
# gentle C major music-box arpeggio
notes = [523.25, 659.25, 783.99, 659.25, 587.33, 739.99, 880.0, 739.99,
         440.0, 523.25, 659.25, 523.25, 493.88, 587.33, 783.99, 587.33]
step = 0.42
frames = []
for i in range(int(seconds * rate)):
    t = i / rate
    idx = int(t / step)
    lt = t - idx * step
    freq = notes[idx % len(notes)]
    env = math.exp(-lt * 5.5)
    val = env * (0.55 * math.sin(2 * math.pi * freq * t)
                 + 0.18 * math.sin(2 * math.pi * freq * 2 * t))
    # soft fade in/out
    fade = min(1.0, t / 1.5, max(0.0, (seconds - t) / 2.0))
    frames.append(struct.pack("<h", int(max(-1, min(1, val * fade)) * 9000)))
with wave.open(out, "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
    w.writeframes(b"".join(frames))
print(f"AUDIO_DONE {out} {seconds}s")
