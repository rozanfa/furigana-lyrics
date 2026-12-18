import QtQuick
import QtQuick.Window
import QtQuick.Layouts
import "ui-test" // a copy of the widget's ui on test port 41899, made by run.sh

// Test harness: the widget's own server and views, outside Plasma, at several panel sizes, in popups and
// on a wallpaper. A screenshot is saved each time something new and complete arrives (shot-1.png, ...).
// The first time a song arrives, it asks Spotify to jump to its third line, as a click on it would.
Window {
    id: win
    width: 1400
    height: 890
    visible: true
    color: "#141618"

    property var lyrics: null
    property var song: null
    property string lastKey: ""
    property int shots: 0
    property bool sought: false
    readonly property color fg: "#fcfcfc"
    // What Plasma's panel text uses by default (Breeze: Noto Sans 10 pt).
    readonly property font panelFont: Qt.font({ family: "Noto Sans", pointSize: 10 })
    readonly property string title: lyrics && lyrics.track ? lyrics.track.title + " — " + lyrics.track.artist : ""
    readonly property bool hasLyrics: !!lyrics && !!(lyrics.prev || lyrics.current || lyrics.next)

    LyricsServer {
        id: server
        breakdown: true // as with the popup open
        onReceived: (lyrics) => { win.lyrics = lyrics; win.consider(); }
        onSongReceived: (song) => {
            win.song = song;
            if (!win.sought && song.lines.length > 2) {
                win.sought = true;
                server.seek(song.id, 2);
            }
        }
        onLost: win.lyrics = null
    }

    function complete(l) {
        if (!l) return false;
        const c = l.current;
        if (!c) return !!(l.prev || l.next) || win.title.startsWith("Instrumental"); // a break, or the song without lyrics
        const japanese = /[ぁ-ヺ]/.test(c.text);
        return c.translation !== "" && (c.segments.some((s) => s.ruby) || !/[一-鿿]/.test(c.text))
            && (!japanese || c.units.length > 0 && c.units.every((u) => u.meaning !== "…"));
    }
    function consider() {
        const l = lyrics;
        const key = JSON.stringify([l && l.current ? l.current.text : "", l && l.next ? l.next.text : "", l && l.playing, win.title]);
        if (!complete(l) || key === lastKey) return;
        lastKey = key;
        shoot.restart();
    }
    Timer {
        id: shoot
        interval: 900 // after the fades and the scrolling
        onTriggered: win.contentItem.grabToImage((r) => { win.shots++; r.saveToFile("shot-" + win.shots + ".png"); console.log("saved shot-" + win.shots + " for", win.lastKey); })
    }
    Timer { interval: 140000; running: true; onTriggered: Qt.quit() }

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
                    width: Layout.preferredWidth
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

    component Popup: Column {
        property alias view: view
        property alias box: box
        property string label
        spacing: 2
        Text { text: parent.label; color: "#8a8f94"; font.pixelSize: 11 }
        Rectangle {
            id: box
            width: 450; height: 440; color: "#2a2e32"; radius: 6
            FullView {
                id: view
                anchors.fill: parent; anchors.margins: 14
                lyrics: win.lyrics; song: win.song; title: win.hasLyrics ? win.title : ""; paused: !!win.lyrics && !win.lyrics.playing
                status: win.lyrics ? "No synced lyrics for this song." : "Waiting for Spotify…"; textColor: win.fg
                onSeek: (song, line) => server.seek(song, line)
            }
        }
    }

    Column {
        x: 12; y: 10; spacing: 8
        Row {
            spacing: 16
            Column {
                spacing: 8
                Panel { label: "44 px panel, furigana off, translation hidden (panel font)"; view.furigana: false; view.translationPosition: 2 }
                Panel { label: "44 px panel, translation beside (default)" }
                Panel { label: "44 px panel, furigana in parentheses, translation hidden"; view.inlineFurigana: true; view.translationPosition: 2 }
                Panel { label: "32 px panel, translation below, fit to text"; panelHeight: 32; view.translationPosition: 1; view.fitToText: true }
                Panel { label: "song title when there are no synced lyrics, fit to text"; view.showTitle: true; view.fitToText: true }
            }
        }
        Row {
            spacing: 16
            Popup { label: "popup: whole song, word breakdown under the line sung" }
            Popup { label: "popup, furigana off, translation hidden, no breakdown"; view.furigana: false; view.showTranslation: false; view.breakdown: false }
            Popup {
                label: "desktop, no background (on a wallpaper)"
                view.overlay: true
                box.gradient: Gradient {
                    GradientStop { position: 0; color: "#e8d9a8" }
                    GradientStop { position: 0.5; color: "#6fa0c8" }
                    GradientStop { position: 1; color: "#f4f4f4" }
                }
            }
        }
    }
}
