#!/usr/bin/env bash
# Installs the app on an emulator, texts it, and checks what it does. Screenshots go to shots/.
set -euo pipefail
APP=io.github.anoushahwasif.twopots
mkdir -p shots
shot() { adb exec-out screencap -p > "shots/$1.png"; }
waiting() { adb shell dumpsys notification --noredact | grep -c "pkg=$APP" || true; }
tap() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null
  local spot
  spot=$(adb shell cat /sdcard/ui.xml | grep -oE "text=\"$1\"[^>]*bounds=\"[^\"]+\"" | grep -oE '[0-9]+' | tail -4 | tr '\n' ' ')
  read -r left top right bottom <<< "$spot"
  adb shell input tap $(((left + right) / 2)) $(((top + bottom) / 2))
}

# A new emulator opens Chrome on its welcome screen, which a phone already in use has long passed.
adb shell "echo '_ --disable-fre --no-default-browser-check --no-first-run' > /data/local/tmp/chrome-command-line"
adb shell am set-debug-app --persistent com.android.chrome

adb install two-pots.apk
adb shell pm grant $APP android.permission.RECEIVE_SMS
adb shell pm grant $APP android.permission.POST_NOTIFICATIONS

echo "== nothing is read before the person says yes"
adb emu sms send 8810 "your BAHL A/C **0000 has been credited with Rs.10.00"
sleep 4
[ "$(waiting)" = 0 ]

adb shell am start -W -n $APP/.MainActivity
sleep 3
shot 1-setup
tap "Yes, read them"
sleep 8
shot 2-opened
adb shell dumpsys activity activities | grep -E 'ResumedActivity' | tee shots/activity.txt
adb shell input keyevent KEYCODE_HOME

echo "== other messages are ignored"
adb emu sms send 03000000000 "Send me Rs 500"
sleep 4
[ "$(waiting)" = 0 ]

echo "== a bank message gets a notification"
adb emu sms send 8810 "Dear Customer, your BAHL A/C **0000 has been credited with Rs.67.00 via Fund Transfer from AHMED EXAMPLE, BAHL on 25/12/2025 02:59:22."
sleep 4
[ "$(waiting)" != 0 ]
adb shell cmd statusbar expand-notifications
sleep 2
shot 3-notification
adb shell cmd statusbar collapse

echo "== opening the app hands it to the web page"
adb logcat -c
adb shell am start -W -n $APP/.MainActivity
sleep 8
shot 4-handed-over
adb shell dumpsys activity activities | grep -E 'ResumedActivity|dat=http' | tee -a shots/activity.txt
adb shell uiautomator dump /sdcard/ui.xml
adb shell cat /sdcard/ui.xml > shots/page.xml
adb shell dumpsys activity activities | grep 'topResumedActivity' | grep -q com.android.chrome
grep -q 'Two Pots' shots/page.xml
echo "== the notification goes away once the message is handed over"
[ "$(waiting)" = 0 ]
adb logcat -d | grep -E "FATAL EXCEPTION|AndroidRuntime" | tee shots/crashes.txt || true
[ ! -s shots/crashes.txt ]
echo "all checks passed"
