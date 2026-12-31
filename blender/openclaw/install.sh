#!/usr/bin/env bash
# Install OpenClaw locally (no sudo, no global install) for the
# Agentic Family director runtime. Requires Node 24.16+ (24.x) or 26.1+.
set -euo pipefail
cd "$(dirname "$0")"

node -e 'const [maj,min]=process.versions.node.split(".").map(Number);
  const ok=(maj===24&&min>=16)||maj>=26;
  if(!ok){console.error("Node "+process.versions.node+" too old; need 24.16+ or 26.1+");process.exit(1)}'

# npm 11.16+/12 wants --allow-scripts=openclaw; older npm must omit it.
NPM_VER=$(npm --version)
if python3 -c "import sys; v=[int(x) for x in '$NPM_VER'.split('.')]; sys.exit(0 if (v[0]>=12 or (v[0]==11 and v[1]>=16)) else 1)"; then
  npm install --prefix ./runtime openclaw@latest --allow-scripts=openclaw --no-fund --no-audit
else
  npm install --prefix ./runtime openclaw@latest --no-fund --no-audit
fi

./runtime/node_modules/.bin/openclaw --version
echo "Installed. Next (interactive, Akshat only):"
echo "  ./runtime/node_modules/.bin/openclaw onboard --install-daemon"
echo "Onboarding asks for model access — enter keys only in that wizard /"
echo "secure entry, never in chat or git. Do not connect personal"
echo "WhatsApp/Telegram/email accounts."
