#!/bin/zsh
# 로그인하면 Paper Express 웹 서버와 worker를 자동으로 켜는 macOS LaunchAgent.
#   npm run autostart:install    등록하고 지금 켜기
#   npm run autostart:uninstall  끄고 등록 해제
#   npm run autostart:status     상태
# 로그: ~/Library/Logs/paper-express/{web,worker}.log
set -euo pipefail

DIR="$(cd "$(dirname "$0")/.." && pwd)"
AGENTS="$HOME/Library/LaunchAgents"
LOGS="$HOME/Library/Logs/paper-express"
NPM="$(command -v npm)"
NODE_BIN="$(dirname "$(command -v node)")"
UIDN="$(id -u)"
LABELS=(com.paperexpress.web com.paperexpress.worker)

plist() { # label script log
  cat <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$1</string>
  <key>ProgramArguments</key>
  <array><string>$NPM</string><string>run</string><string>$2</string></array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>$NODE_BIN:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>20</integer>
  <key>StandardOutPath</key><string>$LOGS/$3.log</string>
  <key>StandardErrorPath</key><string>$LOGS/$3.log</string>
</dict>
</plist>
EOF
}

case "${1:-status}" in
  install)
    mkdir -p "$AGENTS" "$LOGS"
    plist com.paperexpress.web dev:web web >"$AGENTS/com.paperexpress.web.plist"
    plist com.paperexpress.worker worker worker >"$AGENTS/com.paperexpress.worker.plist"
    for l in $LABELS; do
      launchctl bootout "gui/$UIDN/$l" 2>/dev/null || true
      launchctl bootstrap "gui/$UIDN" "$AGENTS/$l.plist"
    done
    echo "등록 완료. 로그인할 때마다 웹(:3000)과 worker가 켜집니다. 로그: $LOGS"
    ;;
  uninstall)
    for l in $LABELS; do
      launchctl bootout "gui/$UIDN/$l" 2>/dev/null || true
      rm -f "$AGENTS/$l.plist"
    done
    echo "해제 완료"
    ;;
  status)
    for l in $LABELS; do
      if launchctl print "gui/$UIDN/$l" >/dev/null 2>&1; then
        echo "$l: $(launchctl print "gui/$UIDN/$l" | awk '/^\tstate =/{print $3}') (pid $(launchctl print "gui/$UIDN/$l" | awk '/^\tpid =/{print $3}'))"
      else
        echo "$l: 등록 안 됨"
      fi
    done
    ;;
  *) echo "사용: $0 install|uninstall|status"; exit 1 ;;
esac
