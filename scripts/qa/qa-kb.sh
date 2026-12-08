#!/usr/bin/env bash
# Install APK, open AI tab, focus the lowest visible text input, screenshot with keyboard open.
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' LC_ALL=C
cd "$(dirname "$0")/../.." || exit 1
A=/c/platform-tools/adb.exe; [ -x "$A" ] || A=adb
APK=android/app/build/outputs/apk/release/app-release.apk
PKG=autojs6.mobile.studio.expo
O=.qa-shots; mkdir -p "$O"
DEVICES=${1:-${QA_DEVICES:?usage: scripts/qa/qa-kb.sh [SERIAL:name:tapY ...] or set QA_DEVICES}}
for P in $DEVICES; do
  IFS=: read D N TY <<<"$P"
  echo "===== $D ($N) ====="
  "$A" -s $D install -r $APK | tail -1
  "$A" -s $D shell am force-stop $PKG
  "$A" -s $D shell am start -W -n $PKG/.MainActivity | grep -E 'Status|TotalTime'
  sleep 7
  "$A" -s $D shell input tap 755 $TY; sleep 3
  "$A" -s $D shell input swipe 540 1700 540 700 300; sleep 2
  "$A" -s $D shell screencap -p /sdcard/kb.png; "$A" -s $D pull /sdcard/kb.png "$O/kb2-$N-0-before.png" >/dev/null 2>&1
  BOUNDS=""
  for r in 1 2 3; do
    "$A" -s $D shell 'pkill -f uiautomator' >/dev/null 2>&1
    if "$A" -s $D shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && "$A" -s $D pull /sdcard/ui.xml "$O/kb-ui-$N.xml" >/dev/null 2>&1; then
      BOUNDS=$(grep -o 'class="android.widget.EditText"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"' "$O/kb-ui-$N.xml" | grep -o '\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]' | tail -1)
      break
    fi
    sleep 2
  done
  if [ -n "$BOUNDS" ]; then
    read x1 y1 x2 y2 <<<"$(echo $BOUNDS | tr -c '0-9' ' ')"
    X=$(( (x1+x2)/2 )); Y=$(( (y1+y2)/2 ))
    echo "input bounds before: $BOUNDS -> tap $X,$Y"
  else
    X=540; Y=$(( TY - 400 ))
    echo "ui dump failed, fallback tap $X,$Y"
  fi
  "$A" -s $D shell input tap $X $Y; sleep 3
  "$A" -s $D shell 'dumpsys input_method | grep -m1 -E "mInputShown|isInputViewShown"'
  "$A" -s $D shell screencap -p /sdcard/kb.png; "$A" -s $D pull /sdcard/kb.png "$O/kb2-$N-1-keyboard.png" >/dev/null 2>&1
  echo "shot: $O/kb2-$N-1-keyboard.png"
  "$A" -s $D shell input keyevent 4; sleep 1
  echo '--- crash buffer (app only) ---'; "$A" -s $D shell 'logcat -d -b crash -t 30' | grep -A3 "$PKG" | head -8
done
