#!/usr/bin/env bash
set -eo pipefail

# 타이머가 실행해도 저장소의 backend 폴더에서 .env를 읽습니다.
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

# 로그인 셸을 거치지 않는 타이머에서도 판다의 Node.js 26을 사용합니다.
export NVM_DIR="${NVM_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/nvm}"
if [[ ! -s "$NVM_DIR/nvm.sh" && -s "$HOME/.nvm/nvm.sh" ]]; then
  export NVM_DIR="$HOME/.nvm"
fi
if [[ -s "$NVM_DIR/nvm.sh" ]]; then
  source "$NVM_DIR/nvm.sh" --no-use
  nvm use 26 >/dev/null
fi

exec node --env-file=.env daily-summary.js "$@"
