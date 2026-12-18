pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Layouts
import org.kde.kirigami as Kirigami

// The popup (or the widget on the desktop): the track, and the whole song, scrolling with it. The line
// being sung is bright, with its word breakdown under it; clicking a line jumps there. Scrolling by hand
// pauses the following for a few seconds.
ColumnLayout {
    id: full

    property var lyrics: null // where the song is (LyricsServer's "now" message)
    property var song: null // all of its lines (LyricsServer's "song" message)
    property string title: "" // "title — artist"
    property bool paused: false
    property string status: ""
    property bool furigana: true
    property bool showTranslation: true
    property bool breakdown: true
    property bool overlay: false // straight on the wallpaper: outlined text (give it a light textColor)
    property bool active: true // on screen (the popup is open); otherwise it doesn't follow the song
    property color textColor: Kirigami.Theme.textColor
    property font lyricFont: Kirigami.Theme.defaultFont

    signal seek(string song, int line)

    readonly property real base: probe.fontInfo.pixelSize > 0 ? probe.fontInfo.pixelSize : 14
    readonly property real lineSize: base * 1.25
    // The song's lines, once its "song" message came; until then, the lines around the one sung.
    readonly property bool hasSong: !!song && !!lyrics && lyrics.song === song.id && song.lines.length > 0
    readonly property var around: lyrics ? [lyrics.prev, lyrics.current, lyrics.next].filter((line) => !!line) : []
    // Each checks for itself: when Spotify quits, `hasSong` may not be updated yet when these are.
    readonly property var lines: hasSong && song ? song.lines : around
    readonly property int current: !lyrics ? -1 : hasSong ? lyrics.index : lyrics.current ? around.indexOf(lyrics.current) : -1
    readonly property bool hasLyrics: !!lines && lines.some((line) => !!line)

    Layout.preferredWidth: Kirigami.Units.gridUnit * 30
    Layout.preferredHeight: Kirigami.Units.gridUnit * 24
    Layout.minimumWidth: Kirigami.Units.gridUnit * 16
    Layout.minimumHeight: Kirigami.Units.gridUnit * 10
    spacing: Kirigami.Units.largeSpacing

    Text { // the lyric font's size in pixels
        id: probe
        visible: false
        font: full.lyricFont
    }

    /** Scroll the line being sung to a third of the way down: smoothly, unless `animate` is false. */
    function follow(animate) {
        if (current < 0 || !active || !visible || view.moving || held.running) return;
        scroll.stop();
        view.forceLayout();
        const from = view.contentY;
        view.positionViewAtIndex(current, ListView.Beginning); // so that the line's item exists, and its place is known
        const item = view.itemAtIndex(current);
        const top = item ? item.y : view.contentY;
        const to = Math.max(view.originY, Math.min(top - view.height * 0.3, view.originY + view.contentHeight - view.height));
        if (!animate || Kirigami.Units.longDuration === 0) {
            view.contentY = to;
            return;
        }
        view.contentY = from;
        scroll.from = from;
        scroll.to = to;
        scroll.start();
    }
    // After the lines are laid out anew (the word cards move to the new line, translations come in), which
    // happens at the next frame.
    function followSoon(animate) {
        settle.animate = animate && (!settle.running || settle.animate);
        settle.restart();
    }
    onCurrentChanged: followSoon(true)
    onLinesChanged: followSoon(true)
    onActiveChanged: if (active) followSoon(false)
    Component.onCompleted: followSoon(false)

    Timer {
        id: settle
        property bool animate: true
        interval: 60
        onTriggered: full.follow(animate)
    }

    NumberAnimation {
        id: scroll
        target: view
        property: "contentY"
        duration: Kirigami.Units.veryLongDuration
        easing.type: Easing.OutCubic
    }
    Timer {
        id: held // after scrolling by hand
        interval: 4000
        onTriggered: full.follow(true)
    }

    // The word cards under the line being sung: reading, word, meaning, and what it is.
    component Breakdown: Flow {
        id: cards
        property var units: []
        spacing: Kirigami.Units.smallSpacing
        Repeater {
            model: cards.units
            Rectangle {
                id: card
                required property var modelData
                readonly property real pad: Kirigami.Units.smallSpacing
                readonly property real maxText: Kirigami.Units.gridUnit * 9
                width: Math.max(word.implicitWidth, meaning.width, details.width) + pad * 2
                height: word.implicitHeight + meaning.implicitHeight + details.implicitHeight + pad * 2
                radius: 5
                // Content words get a card; particles and endings stand bare, as in Spotify's lyrics view.
                color: modelData.grammar ? "transparent" : full.overlay ? Qt.rgba(0, 0, 0, 0.35) : Qt.rgba(full.textColor.r, full.textColor.g, full.textColor.b, 0.08)
                LyricLine {
                    id: word
                    x: (card.width - width) / 2
                    y: card.pad
                    segments: card.modelData.segments
                    furigana: true
                    reserveRuby: true
                    textFont: full.lyricFont
                    size: full.base * 1.1
                    color: full.textColor
                    outlined: full.overlay
                }
                Text {
                    id: meaning
                    x: (card.width - width) / 2
                    y: word.y + word.implicitHeight
                    width: Math.min(implicitWidth, card.maxText)
                    text: card.modelData.meaning
                    textFormat: Text.PlainText
                    elide: Text.ElideRight
                    color: full.textColor
                    style: full.overlay ? Text.Outline : Text.Normal
                    styleColor: Qt.rgba(0, 0, 0, 0.6)
                    font.family: full.lyricFont.family
                    font.pixelSize: full.base * 0.8
                    font.weight: Font.DemiBold
                }
                Text {
                    id: details
                    x: (card.width - width) / 2
                    y: meaning.y + meaning.implicitHeight
                    width: Math.min(implicitWidth, card.maxText)
                    text: card.modelData.details
                    textFormat: Text.PlainText
                    elide: Text.ElideRight
                    color: full.textColor
                    opacity: 0.65
                    style: full.overlay ? Text.Outline : Text.Normal
                    styleColor: Qt.rgba(0, 0, 0, 0.6)
                    font.family: full.lyricFont.family
                    font.pixelSize: full.base * 0.68
                }
            }
        }
    }

    RowLayout {
        Layout.fillWidth: true
        visible: full.title !== ""
        spacing: Kirigami.Units.smallSpacing
        Kirigami.Icon {
            Layout.preferredWidth: Kirigami.Units.iconSizes.small
            Layout.preferredHeight: Kirigami.Units.iconSizes.small
            visible: full.paused
            source: "media-playback-paused"
            color: full.textColor
            opacity: 0.6
        }
        Text {
            Layout.fillWidth: true
            text: full.title
            textFormat: Text.PlainText
            elide: Text.ElideRight
            color: full.textColor
            opacity: 0.6
            style: full.overlay ? Text.Outline : Text.Normal
            styleColor: Qt.rgba(0, 0, 0, 0.6)
            font.family: full.lyricFont.family
            font.pixelSize: full.base * 0.9
        }
    }

    ListView {
        id: view
        Layout.fillWidth: true
        Layout.fillHeight: true
        visible: full.hasLyrics
        clip: true
        // A count, not the lines: new translations then update the lines in place, without a jump to the top.
        model: full.lines.length
        spacing: Math.round(full.base * 0.6)
        boundsBehavior: Flickable.StopAtBounds
        footer: Item { width: 1; height: view.height * 0.6 } // room to bring the last lines up
        onMovementStarted: {
            scroll.stop();
            held.stop();
        }
        onMovementEnded: held.restart()
        onHeightChanged: full.followSoon(false)

        delegate: Item {
            id: row
            required property int index
            readonly property var line: full.lines[index] || null
            readonly property bool isCurrent: index === full.current
            readonly property var units: isCurrent && full.breakdown && line && full.lyrics && full.lyrics.current
                && full.lyrics.current.text === line.text ? full.lyrics.current.units : []
            width: ListView.view.width
            height: column.implicitHeight
            opacity: isCurrent ? 1 : hover.containsMouse ? 0.85 : full.overlay ? 0.7 : index < full.current ? 0.4 : 0.55

            MouseArea {
                id: hover
                anchors.fill: parent
                hoverEnabled: full.hasSong
                enabled: full.hasSong
                cursorShape: Qt.PointingHandCursor
                onClicked: full.seek(full.song.id, row.index)
            }

            Column {
                id: column
                width: parent.width
                spacing: 2
                LyricLine {
                    visible: !!row.line
                    segments: row.line ? row.line.segments : []
                    furigana: full.furigana
                    textFont: full.lyricFont
                    size: full.lineSize
                    color: full.textColor
                    outlined: full.overlay
                    wrapWidth: Math.max(1, column.width)
                }
                Text { // a break between sung lines
                    visible: !row.line
                    text: "♪"
                    color: full.textColor
                    style: full.overlay ? Text.Outline : Text.Normal
                    styleColor: Qt.rgba(0, 0, 0, 0.6)
                    font.pixelSize: full.lineSize
                }
                Text {
                    width: column.width
                    visible: full.showTranslation && !!row.line && row.line.translation !== ""
                    text: row.line ? row.line.translation : ""
                    textFormat: Text.PlainText
                    wrapMode: Text.Wrap
                    color: full.textColor
                    opacity: 0.75
                    style: full.overlay ? Text.Outline : Text.Normal
                    styleColor: Qt.rgba(0, 0, 0, 0.6)
                    font.family: full.lyricFont.family
                    font.pixelSize: full.lineSize * 0.72
                }
                Item { // space above the word cards
                    width: 1
                    height: Kirigami.Units.smallSpacing
                    visible: row.units.length > 0
                }
                Breakdown {
                    width: column.width
                    visible: row.units.length > 0
                    units: row.units
                }
            }
        }
    }

    Text {
        Layout.fillWidth: true
        Layout.fillHeight: true
        visible: !full.hasLyrics
        horizontalAlignment: Text.AlignHCenter
        verticalAlignment: Text.AlignVCenter
        wrapMode: Text.Wrap
        text: full.status
        textFormat: Text.PlainText
        color: full.textColor
        opacity: 0.7
        style: full.overlay ? Text.Outline : Text.Normal
        styleColor: Qt.rgba(0, 0, 0, 0.6)
    }
}
