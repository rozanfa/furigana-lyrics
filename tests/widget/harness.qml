import QtQuick
import QtQuick.Window
import "ui-test" // a copy of the widget's ui on test port 41899, made by run.sh

// Test harness: the widget's own server and views, outside Plasma, at several panel sizes.
// A screenshot is saved each time a new, complete line arrives (shot-1.png, shot-2.png, ...).
Window {
    id: win
    width: 900
    height: 700
    visible: true
    color: "#141618"

    property var lyrics: null
    property string lastKey: ""
    property int shots: 0
    readonly property color fg: "#fcfcfc"
    // What Plasma's panel text uses by default (Breeze: Noto Sans 10 pt).
    readonly property font panelFont: Qt.font({ family: "Noto Sans", pointSize: 10 })

    LyricsServer {
        id: server
        onReceived: (lyrics) => { win.lyrics = lyrics; win.consider(); }
        onLost: win.lyrics = null
    }

    function complete(l) {
        if (!l) return false;
        const c = l.current;
        if (!c) return !!(l.prev || l.next);
        return c.translation !== "" && (c.segments.some((s) => s.ruby) || !/[一-鿿]/.test(c.text));
    }
    function consider() {
        const key = lyrics && lyrics.current ? lyrics.current.text : "none";
        if (!complete(lyrics) || key === lastKey) return;
        lastKey = key;
        shoot.restart();
    }
    Timer {
        id: shoot
        interval: 400
        onTriggered: win.contentItem.grabToImage((r) => { win.shots++; r.saveToFile("shot-" + win.shots + ".png"); console.log("saved shot-" + win.shots + " for", win.lastKey); })
    }
    Timer { interval: 120000; running: true; onTriggered: Qt.quit() }

    component Panel: Column {
        property alias view: view
        property string label
        property int panelHeight: 44
        spacing: 2
        Text { text: parent.label; color: "#8a8f94"; font.pixelSize: 11 }
        Rectangle {
            width: 860; height: parent.panelHeight; color: "#2a2e32"
            Row {
                height: parent.height
                spacing: 16
                // Ordinary panel text (a task's title, the system tray's label), for comparison.
                Text { anchors.verticalCenter: parent.verticalCenter; leftPadding: 8; text: "Dolphin — Home"; color: win.fg; font: win.panelFont }
                CompactView {
                    id: view
                    height: parent.height
                    width: panelWidth
                    panelWidth: 600
                    lyrics: win.lyrics
                    connected: server.connected
                    textColor: win.fg
                    lyricFont: win.panelFont
                }
                Text { anchors.verticalCenter: parent.verticalCenter; text: "21:04"; color: win.fg; font: win.panelFont }
            }
        }
    }

    Column {
        x: 12; y: 10; spacing: 8
        Panel { label: "44 px panel, furigana off, translation hidden (panel font)"; view.furigana: false; view.translationPosition: 2 }
        Panel { label: "44 px panel, translation beside (default)" }
        Panel { label: "44 px panel, translation below"; view.translationPosition: 1 }
        Panel { label: "32 px panel"; panelHeight: 32 }
        Panel { label: "custom font: Noto Serif CJK JP 12 pt, bold, furigana off, translation hidden"; view.furigana: false; view.translationPosition: 2
                view.lyricFont: Qt.font({ family: "Noto Serif CJK JP", pointSize: 12, bold: true }) }
        Row {
            spacing: 16
            Column {
                spacing: 2
                Text { text: "popup / desktop"; color: "#8a8f94"; font.pixelSize: 11 }
                Rectangle {
                    width: 430; height: 290; color: "#2a2e32"; radius: 6
                    FullView { anchors.fill: parent; anchors.margins: 14; lyrics: win.lyrics; status: "Waiting for Spotify…"; textColor: win.fg }
                }
            }
            Column {
                spacing: 2
                Text { text: "popup, furigana off, translation hidden"; color: "#8a8f94"; font.pixelSize: 11 }
                Rectangle {
                    width: 430; height: 290; color: "#2a2e32"; radius: 6
                    FullView { anchors.fill: parent; anchors.margins: 14; lyrics: win.lyrics; status: "Waiting for Spotify…"; textColor: win.fg
                               furigana: false; showTranslation: false }
                }
            }
        }
    }
}
