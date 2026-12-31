"""Real voices for an episode: Edge neural TTS, per-beat, synced to beats.

Casting (same as the live family, src/engine/tts-text.ts):
  Viv  -> en-IN-NeerjaNeural   (warm adult woman, Indian English)
  Bob  -> en-IN-PrabhatNeural  (adult man, Indian English)
  Mike -> en-IN-NeerjaNeural pitch-lifted +48Hz, rate +4% (childlike)

Free, no API key (Microsoft Edge TTS endpoint via the `edge-tts` package:
`pip install edge-tts`). Each beat's line is synthesized, time-fit into its
beat window (atempo only if it overruns), delayed to the beat start
(title card is 2s), and mixed over the quiet procedural music bed.

Usage: python3 make_voices.py episodes/ep01.json output/ep01_voices.wav
"""
import asyncio
import json
import os
import subprocess
import sys
import tempfile

TITLE_SECONDS = 2.0  # caption_pass.py title card

# Rates near the live-family plan (-2/0/+4), lifted slightly; beats are
# stretched to fit the line (assemble_voiced.py) instead of rushing audio.
CASTING = {
    "Viv":  {"voice": "en-IN-NeerjaNeural",  "pitch": "+2Hz",  "rate": "+10%"},
    "Bob":  {"voice": "en-IN-PrabhatNeural", "pitch": "-4Hz",  "rate": "+10%"},
    "Mike": {"voice": "en-IN-NeerjaNeural",  "pitch": "+48Hz", "rate": "+14%"},
}


async def synth(text, cast, path):
    import edge_tts
    # Behind an egress proxy with its own CA (this VM), edge-tts' pinned
    # certifi bundle fails verification; use the system bundle + proxy env.
    cafile = os.environ.get("SSL_CERT_FILE")
    if cafile and os.path.exists(cafile):
        import ssl
        import edge_tts.communicate as _comm
        _comm.SSL_CTX = ssl.create_default_context(cafile=cafile)
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    for attempt in range(5):  # service occasionally drops/rate-limits
        try:
            comm = edge_tts.Communicate(text, cast["voice"],
                                        pitch=cast["pitch"],
                                        rate=cast["rate"], proxy=proxy)
            await comm.save(path)
            return
        except Exception:
            if attempt == 4:
                raise
            await asyncio.sleep(3 * (attempt + 1))


def duration(path):
    out = subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "csv=p=0", path], text=True)
    return float(out.strip())


def main():
    ep_path, out_path = sys.argv[1], sys.argv[2]
    ep = json.load(open(ep_path))
    total = TITLE_SECONDS + sum(b["duration"] for b in ep["beats"]) + 2.0

    with tempfile.TemporaryDirectory() as tmp:
        # quiet music bed under the voices (placeholder bed, lowered)
        bed = os.path.join(tmp, "bed.wav")
        subprocess.check_call([sys.executable,
                               os.path.join(os.path.dirname(__file__),
                                            "make_audio.py"),
                               str(total), bed],
                              stdout=subprocess.DEVNULL)

        inputs = ["-i", bed]
        filters = ["[0:a]volume=0.12[bed]"]
        labels = ["[bed]"]
        start = TITLE_SECONDS
        for i, beat in enumerate(ep["beats"]):
            cast = CASTING[beat["speaker"]]
            mp3 = os.path.join(tmp, f"beat{i}.mp3")
            asyncio.run(synth(beat["line"], cast, mp3))
            dur = duration(mp3)
            window = beat["duration"] - 0.25
            tempo = max(1.0, dur / window)
            print(f"beat {i} {beat['speaker']} {cast['voice']} "
                  f"pitch={cast['pitch']} rate={cast['rate']} "
                  f"start={start:.2f}s synth={dur:.2f}s window={window:.2f}s "
                  f"atempo={tempo:.3f}")
            inputs += ["-i", mp3]
            delay_ms = int(start * 1000)
            filters.append(
                f"[{i + 1}:a]aresample=44100,atempo={tempo:.4f},"
                f"adelay={delay_ms}|{delay_ms}[v{i}]")
            labels.append(f"[v{i}]")
            start += beat["duration"]

        filters.append(
            "".join(labels) +
            f"amix=inputs={len(labels)}:duration=longest:normalize=0,"
            f"alimiter=limit=0.95,atrim=0:{total}[out]")
        subprocess.check_call(
            ["ffmpeg", "-y", "-loglevel", "error", *inputs,
             "-filter_complex", ";".join(filters),
             "-map", "[out]", "-ar", "44100", out_path])
    print(f"VOICES_DONE {out_path} duration={duration(out_path):.2f}s")


if __name__ == "__main__":
    main()
