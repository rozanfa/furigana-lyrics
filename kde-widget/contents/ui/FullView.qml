pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Layouts
import org.kde.kirigami as Kirigami

// The popup (or the widget on the desktop): the track, and the lines before, at and after the one sung.
ColumnLayout {
    id: full

    property var lyrics: null
    property string status: ""
    property bool furigana: true
    property bool showTranslation: true
    property color textColor: Kirigami.Theme.textColor
    property font lyricFont: Kirigami.Theme.defaultFont

    readonly property real base: probe.fontInfo.pixelSize > 0 ? probe.fontInfo.pixelSize : 14
    readonly property bool hasLyrics: !!lyrics && !!(lyrics.prev || lyrics.current || lyrics.next)

    Layout.preferredWidth: Kirigami.Units.gridUnit * 28
    Layout.preferredHeight: Kirigami.Units.gridUnit * 18
    Layout.minimumWidth: Kirigami.Units.gridUnit * 16
    Layout.minimumHeight: Kirigami.Units.gridUnit * 10
    spacing: Kirigami.Units.largeSpacing

    Text { // the lyric font's size in pixels
        id: probe
        visible: false
        font: full.lyricFont
    }

    component Block: ColumnLayout {
        property var line: null
        property real size: full.base
        property bool bold: false
        Layout.fillWidth: true
        visible: !!line
        spacing: 2
        LyricLine {
            // Wraps at the popup's width. Not at its own or the block's: those come from the line's
            // width, so with no translation to stretch the block, a line would stay one character wide.
            Layout.fillWidth: true
            segments: parent.line ? parent.line.segments : []
            furigana: full.furigana
            textFont: full.lyricFont
            size: parent.size
            bold: parent.bold
            color: full.textColor
            wrapWidth: Math.max(1, full.width)
        }
        Text {
            Layout.fillWidth: true
            visible: full.showTranslation && !!parent.line && parent.line.translation !== ""
            text: parent.line ? parent.line.translation : ""
            textFormat: Text.PlainText
            wrapMode: Text.Wrap
            color: full.textColor
            opacity: 0.7
            font.family: full.lyricFont.family
            font.pixelSize: parent.size * 0.72
        }
    }

    Text {
        Layout.fillWidth: true
        text: full.lyrics && full.lyrics.track ? (full.lyrics.track.artist ? full.lyrics.track.title + " — " + full.lyrics.track.artist : full.lyrics.track.title) : ""
        visible: text !== ""
        textFormat: Text.PlainText
        elide: Text.ElideRight
        color: full.textColor
        opacity: 0.6
        font.family: full.lyricFont.family
        font.pixelSize: full.base * 0.9
    }

    Item { Layout.fillHeight: true }
    Block { line: full.lyrics ? full.lyrics.prev : null; size: full.base * 1.05; opacity: 0.5 }
    Block { line: full.lyrics ? full.lyrics.current : null; size: full.base * 1.6; bold: true }
    Text { // between sung lines
        visible: full.hasLyrics && !full.lyrics.current
        text: "♪"
        color: full.textColor
        opacity: 0.6
        font.pixelSize: full.base * 1.6
    }
    Block { line: full.lyrics ? full.lyrics.next : null; size: full.base * 1.05; opacity: 0.5 }
    Item { Layout.fillHeight: true }

    Text {
        Layout.fillWidth: true
        visible: !full.hasLyrics
        horizontalAlignment: Text.AlignHCenter
        wrapMode: Text.Wrap
        text: full.status
        textFormat: Text.PlainText
        color: full.textColor
        opacity: 0.7
    }
    Item { Layout.fillHeight: true; visible: !full.hasLyrics }
}
