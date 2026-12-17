#!/bin/sh
# End-to-end: the extension (in jsdom) feeding the widget's real QML server and views, with screenshots.
# Needs Qt 6 (qml6, QtWebSockets) and the KDE Kirigami QML modules. Uses port 41899, so a widget
# installed in the real panel (port 41847) is never reached.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
rm -rf "$HERE/ui-test"
cp -r "$ROOT/kde-widget/contents/ui" "$HERE/ui-test"
sed -i 's/port: 41847/port: 41899/' "$HERE/ui-test/LyricsServer.qml"
grep -q "port: 41899" "$HERE/ui-test/LyricsServer.qml" || { echo "port not replaced"; exit 1; }
find "$HERE" -maxdepth 1 -name 'shot-*.png' -delete
cd "$HERE"
QT_QPA_PLATFORM=offscreen QT_FORCE_STDERR_LOGGING=1 timeout 150 qml6 harness.qml > harness.log 2>&1 &
QML=$!
sleep 2
status=0
timeout 140 node "$HERE/e2e.js" || status=$?
kill "$QML" 2>/dev/null || true
wait "$QML" 2>/dev/null || true
echo "screenshots: $HERE/shot-*.png"
exit $status
