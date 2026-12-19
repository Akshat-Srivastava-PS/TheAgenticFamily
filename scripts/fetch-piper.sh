#!/usr/bin/env bash
# Optional: self-hosted Piper Hindi voices (offline TTS fallback).
# Downloads the Piper engine (rhasspy/piper 2023.11.14-2, MIT binary) and two Hindi voices into
# ./piper-tts/ — nothing is committed to git. Then set:
#   PIPER_BIN=./piper-tts/piper/piper
#   PIPER_VOICE_FEMALE=./piper-tts/hi_IN-priyamvada-medium.onnx
#   PIPER_VOICE_MALE=./piper-tts/hi_IN-rohan-medium.onnx
# Voice dataset licenses: priyamvada CC-BY-NC-SA-4.0 (non-commercial),
# rohan per IIT Madras IndicTTS license — check before monetizing audio.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p piper-tts && cd piper-tts

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)  ASSET=piper_linux_x86_64 ;;
  Linux-aarch64) ASSET=piper_linux_aarch64 ;;
  Darwin-arm64)  ASSET=piper_macos_aarch64 ;;
  Darwin-x86_64) ASSET=piper_macos_x64 ;;
  *) echo "Unsupported platform; see https://github.com/OHF-Voice/piper1-gpl/releases"; exit 1 ;;
esac

if [ ! -x piper/piper ]; then
  echo "Downloading Piper engine ($ASSET)…"
  curl -fL -o piper.tar.gz \
    "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/${ASSET}.tar.gz"
  tar xzf piper.tar.gz && rm piper.tar.gz
fi

for voice in priyamvada rohan; do
  base="https://huggingface.co/rhasspy/piper-voices/resolve/main/hi/hi_IN/${voice}/medium/hi_IN-${voice}-medium"
  [ -f "hi_IN-${voice}-medium.onnx" ] || curl -fL -o "hi_IN-${voice}-medium.onnx" "${base}.onnx"
  [ -f "hi_IN-${voice}-medium.onnx.json" ] || curl -fL -o "hi_IN-${voice}-medium.onnx.json" "${base}.onnx.json"
done

echo "Piper ready. Set PIPER_BIN / PIPER_VOICE_FEMALE / PIPER_VOICE_MALE (see header)."
