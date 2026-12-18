import QtQuick
import QtQuick.Layouts
import org.kde.kirigami as Kirigami

// The widget in a panel: the line being sung, with readings and its translation beside or below it.
// The text is in the panel's font (or the one chosen in the settings); readings are half its size.
// A line too long for the width, or too tall for a thin panel, shrinks, down to 60 %. Lines change at
// once, without fading (fades between lines tire the eyes), and are dimmed while Spotify is paused.
Item {
    id: compact

    property var lyrics: null
    property bool connected: false
    property bool furigana: true
    property bool inlineFurigana: false // readings in parentheses after the kanji, instead of above them
    property int translationPosition: 0 // 0: beside, 1: below, 2: hidden
    property int panelWidth: 420
    property bool fitToText: false
    property bool showTitle: false // the song's title when it has no synced lyrics, instead of only the icon
    property bool vertical: false
    property color textColor: Kirigami.Theme.textColor
    property font lyricFont: Kirigami.Theme.defaultFont

    property bool expanded: false

    signal toggled(bool open)

    // Between sung lines (intro, instrumental break) the next line is shown, dimmed.
    readonly property var current: lyrics ? lyrics.current || lyrics.next : null
    readonly property bool upcoming: !!lyrics && !lyrics.current && !!lyrics.next
    readonly property bool paused: !!lyrics && !!lyrics.track && !lyrics.playing
    readonly property real dim: (upcoming ? 0.45 : 1) * (paused ? 0.55 : 1)
    readonly property bool hasLyrics: !!lyrics && !!(lyrics.prev || lyrics.current || lyrics.next)
    readonly property string title: !lyrics || !lyrics.track ? ""
        : lyrics.track.artist ? lyrics.track.title + " — " + lyrics.track.artist : lyrics.track.title
    readonly property bool titleShown: showTitle && !vertical && !hasLyrics && title !== ""
    readonly property bool showTranslation: translationPosition !== 2 && !!current && current.translation !== ""
    readonly property bool below: translationPosition === 1
    readonly property bool hasRuby: lyric.hasRuby
    readonly property real lyricSize: probe.fontInfo.pixelSize > 0 ? probe.fontInfo.pixelSize : 13
    readonly property real iconSize: Kirigami.Units.iconSizes.smallMedium

    Layout.fillHeight: !vertical
    Layout.fillWidth: vertical
    // With a line to show (the one sung, or the next one during a break): the set width, or the line's.
    // With none (after the last line, or no lyrics): only the icon, or the song's title.
    Layout.preferredWidth: vertical ? iconSize + Kirigami.Units.smallSpacing * 2
        : current ? (fitToText ? Math.min(panelWidth, content.width * content.heightScale + Kirigami.Units.largeSpacing * 2) : panelWidth)
        : titleShown ? (fitToText ? Math.min(panelWidth, Math.ceil(titleMetrics.advanceWidth) + Kirigami.Units.largeSpacing * 2) : panelWidth)
        : iconSize + Kirigami.Units.smallSpacing * 2
    Layout.minimumWidth: Layout.preferredWidth
    Layout.maximumWidth: Layout.preferredWidth
    Layout.preferredHeight: vertical ? iconSize + Kirigami.Units.smallSpacing * 2 : -1

    Text { // the lyric font's size in pixels, whether it was given in points or pixels
        id: probe
        visible: false
        font: compact.lyricFont
    }

    Kirigami.Icon {
        anchors.centerIn: parent
        width: compact.iconSize
        height: width
        visible: compact.vertical || !compact.current && !compact.titleShown
        source: "view-media-lyrics"
        opacity: compact.connected ? 0.8 : 0.4
    }

    TextMetrics {
        id: titleMetrics
        font: compact.lyricFont
        text: compact.title
    }

    Text { // the song's title, for songs without synced lyrics
        id: titleText
        anchors.fill: parent
        anchors.leftMargin: Kirigami.Units.smallSpacing
        anchors.rightMargin: Kirigami.Units.smallSpacing
        visible: compact.titleShown
        text: compact.title
        textFormat: Text.PlainText
        elide: Text.ElideRight
        horizontalAlignment: titleMetrics.advanceWidth <= width ? Text.AlignHCenter : Text.AlignLeft
        verticalAlignment: Text.AlignVCenter
        color: compact.textColor
        opacity: 0.8 * (compact.paused ? 0.55 : 1)
        font: compact.lyricFont
    }

    Item {
        id: area
        anchors.fill: parent
        anchors.leftMargin: Kirigami.Units.smallSpacing
        anchors.rightMargin: Kirigami.Units.smallSpacing
        clip: true
        visible: !compact.vertical && !!compact.current
        opacity: compact.dim

        Item {
            id: content
            readonly property real gap: compact.lyricSize * 0.6
            width: compact.below ? Math.max(lyric.implicitWidth, translation.visibleWidth) : lyric.implicitWidth + (compact.showTranslation ? gap + translation.visibleWidth : 0)
            height: compact.below ? lyric.implicitHeight + (compact.showTranslation ? translation.implicitHeight : 0) : Math.max(lyric.implicitHeight, translation.implicitHeight)
            // Shrunk to fit a thin panel; the width then follows from this (with "shrink to each line's length").
            readonly property real heightScale: Math.max(0.6, Math.min(1, area.height / Math.max(1, height)))
            scale: Math.max(0.6, Math.min(heightScale, area.width / Math.max(1, width)))
            // Centered; when it still doesn't fit, the start of the line stays visible.
            x: width * scale <= area.width ? (area.width - width) / 2 : -width * (1 - scale) / 2
            y: (area.height - height) / 2

            LyricLine {
                id: lyric
                x: compact.below ? (content.width - width) / 2 : 0
                y: compact.below ? 0 : content.height - height
                segments: compact.current ? compact.current.segments : []
                furigana: compact.furigana
                inlineReadings: compact.inlineFurigana
                textFont: compact.lyricFont
                size: compact.lyricSize
                color: compact.textColor
            }
            Text {
                id: translation
                readonly property real visibleWidth: visible ? implicitWidth : 0
                visible: compact.showTranslation
                x: compact.below ? (content.width - implicitWidth) / 2 : lyric.width + content.gap
                // Beside: on the lyric's baseline, near enough (descents are about a quarter of the size).
                y: compact.below ? lyric.height : content.height - height - (compact.lyricSize - font.pixelSize) * 0.25
                text: compact.current ? compact.current.translation : ""
                textFormat: Text.PlainText
                color: compact.textColor
                opacity: 0.75
                font.family: compact.lyricFont.family
                font.pixelSize: Math.max(8, compact.lyricSize * (compact.below ? 0.8 : 0.85))
            }
        }
    }

    MouseArea {
        // The popup closes as soon as a press takes focus from it, so a click toggles the state from
        // before the press; otherwise clicking the widget would reopen a popup that's open.
        property bool wasExpanded: false
        anchors.fill: parent
        onPressed: wasExpanded = compact.expanded
        onClicked: compact.toggled(!wasExpanded)
    }
}
