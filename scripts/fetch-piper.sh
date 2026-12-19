#!/usr/bin/env bash
# Optional: self-hosted Piper English voices (offline TTS fallback).
# Downloads the Piper engine (rhasspy/piper 2023.11.14-2, MIT binary) and two English voices into
# ./piper-tts/ — nothing is committed to git. Then set:
#   PIPER_BIN=./piper-tts/piper/piper
#   PIPER_VOICE_FEMALE=./piper-tts/en_GB-jenny_dioco-medium.onnx
#   PIPER_VOICE_MALE=./piper-tts/en_GB-alan-medium.onnx
# Check voice dataset licenses before monetizing audio.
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

for voice in jenny_dioco alan; do
  base="https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/${voice}/medium/en_GB-${voice}-medium"
  [ -f "en_GB-${voice}-medium.onnx" ] || curl -fL -o "en_GB-${voice}-medium.onnx" "${base}.onnx"
  [ -f "en_GB-${voice}-medium.onnx.json" ] || curl -fL -o "en_GB-${voice}-medium.onnx.json" "${base}.onnx.json"
done

echo "Piper ready. Set PIPER_BIN / PIPER_VOICE_FEMALE / PIPER_VOICE_MALE (see header)."
