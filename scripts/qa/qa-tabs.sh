#!/usr/bin/env bash
# Install release APK on devices, cold start, screenshot each studio tab.
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' LC_ALL=C
cd "$(dirname "$0")/../.." || exit 1
A=/c/platform-tools/adb.exe; [ -x "$A" ] || A=adb
APK=android/app/build/outputs/apk/release/app-release.apk
PKG=autojs6.mobile.studio.expo
O=.qa-shots; mkdir -p "$O"
TAG=${1:-fix}
DEVICES=${2:-${QA_DEVICES:?usage: scripts/qa/qa-tabs.sh [tag] [SERIAL:name ...] or set QA_DEVICES}}
for P in $DEVICES; do
  D=${P%%:*}; N=${P##*:}
  echo "===== $D ($N) ====="
  "$A" -s $D install -r $APK | tail -1
  "$A" -s $D shell am force-stop $PKG
  "$A" -s $D shell am start -W -n $PKG/.MainActivity | grep -E 'Status|LaunchState|TotalTime'
  sleep 7
  rm -f "$O/ui-$N.xml"
  for r in 1 2 3; do
    "$A" -s $D shell 'pkill -f uiautomator' >/dev/null 2>&1
    "$A" -s $D shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && "$A" -s $D pull /sdcard/ui.xml "$O/ui-$N.xml" >/dev/null 2>&1 && break
    sleep 2
  done
  H=$("$A" -s $D shell wm size | grep -o '[0-9]*x[0-9]*' | tail -1 | cut -dx -f2)
  FY=$(( ${H:-2340} - 169 ))
  [ -f "$O/ui-$N.xml" ] || echo "ui dump failed, fallback y=$FY"
  FX=(108 324 540 755 972)
  i=0
  for T in 生成 积木 诊断 AI 设备; do
    i=$((i+1))
    B=$(grep -o "text=\"$T\"[^>]*bounds=\"\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]\"" "$O/ui-$N.xml" 2>/dev/null | tail -1 | grep -o '\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]')
    if [ -n "$B" ]; then
      read x1 y1 x2 y2 <<<"$(echo $B | tr -c '0-9' ' ')"
      X=$(( (x1+x2)/2 )); Y=$(( (y1+y2)/2 ))
    else
      X=${FX[$((i-1))]}; Y=$FY
    fi
    "$A" -s $D shell input tap $X $Y; sleep 3
    "$A" -s $D shell screencap -p /sdcard/qa.png
    "$A" -s $D pull /sdcard/qa.png "$O/$TAG-$N-$i-$T.png" >/dev/null 2>&1
    echo "tab $T: tap $X,$Y -> $O/$TAG-$N-$i-$T.png"
  done
  "$A" -s $D shell 'dumpsys activity activities | grep topResumedActivity'
  echo '--- crash buffer ---'; "$A" -s $D shell 'logcat -d -b crash -t 10'
done
