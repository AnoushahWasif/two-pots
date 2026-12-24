#!/usr/bin/env bash
# Installs the app on an emulator, texts it, and checks what it does. Screenshots go to shots/.
set -euo pipefail
APP=io.github.anoushahwasif.twopots
mkdir -p shots
shot() { adb exec-out screencap -p > "shots/$1.png"; }
waiting() { adb shell cmd notification list | grep -c "$APP" || true; }
# Sends a text and waits until the phone has it, or "nothing happened" would prove nothing.
text() {
  adb emu sms send "$1" "$2"
  for _ in $(seq 60); do
    if adb shell content query --uri content://sms/inbox --projection body | grep -qF "$2"; then sleep 3; return; fi
    sleep 1
  done
  echo "the text never arrived"
  return 1
}
# The same way the home screen opens it.
open_app() { adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n $APP/.MainActivity; }
in_page() { adb forward tcp:9222 localabstract:chrome_devtools_remote > /dev/null; node android/in-page.mjs "$1"; }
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

echo "== the version without SMS opens the page straight away"
adb install two-pots.apk
open_app
sleep 8
shot 0-plain
in_page "document.title === 'Two Pots'"
adb shell am force-stop com.android.chrome

echo "== the version with SMS installs over it"
adb install -r two-pots-sms.apk
adb shell pm grant $APP android.permission.RECEIVE_SMS
adb shell pm grant $APP android.permission.POST_NOTIFICATIONS

echo "== nothing is read before the person says yes"
text 8810 "your BAHL A/C **0000 has been credited with Rs.10.00"
[ "$(waiting)" = 0 ]

open_app
sleep 3
shot 1-setup
tap "Yes, read them"
sleep 8
shot 2-opened
adb shell dumpsys activity activities | grep -E 'ResumedActivity' | tee shots/activity.txt
adb shell input keyevent KEYCODE_HOME

echo "== other messages are ignored"
text 03000000000 "Send me Rs 500"
[ "$(waiting)" = 0 ]

echo "== a bank message gets a notification"
text 8810 "Dear Customer, your BAHL A/C **0000 has been credited with Rs.67.00 via Fund Transfer from AHMED EXAMPLE, BAHL on 25/12/2025 02:59:22."
[ "$(waiting)" != 0 ]
adb shell cmd statusbar expand-notifications
sleep 2
shot 3-notification
adb shell cmd statusbar collapse

echo "== opening the app hands it to the web page"
adb logcat -c
open_app
sleep 8
shot 4-handed-over
adb shell dumpsys activity activities | grep -E 'ResumedActivity' | tee -a shots/activity.txt
in_page "document.title === 'Two Pots'"
in_page "(location.hash + Object.values(localStorage)).includes('67.00')"
[ "$(waiting)" = 0 ]

echo "== with nothing waiting, the page is still as it was left"
in_page "window.leftOpen = true"
adb shell input keyevent KEYCODE_HOME
sleep 2
open_app
sleep 5
shot 5-back-again
adb shell dumpsys activity activities | grep 'topResumedActivity' | grep com.android.chrome
in_page "window.leftOpen === true"

adb logcat -d | grep -E "FATAL EXCEPTION|AndroidRuntime" | tee shots/crashes.txt || true
[ ! -s shots/crashes.txt ]
echo "all checks passed"
