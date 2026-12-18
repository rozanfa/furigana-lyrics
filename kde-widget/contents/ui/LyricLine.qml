pragma ComponentBehavior: Bound
import QtQuick

// One lyric line with readings over the kanji, or after them in parentheses (漢字(かんじ)). Qt's rich text
// has no <ruby>, so each piece is laid out here: a reading row over a text row. With wrapWidth set the line wraps (between words, or between
// characters in Japanese and Chinese); without it, it stays on one row.
Item {
    id: root

    property var segments: []
    property bool furigana: true
    property font textFont: Qt.application.font // family, weight and style; the size is `size`, in pixels
    property real size: 16
    property color color: "white"
    property bool bold: false // bold whatever textFont's weight
    property bool outlined: false // a dark outline, for text straight on the wallpaper
    property bool reserveRuby: false // keep the readings' row even with no readings (lines up word cards)
    property bool inlineReadings: false // readings after the kanji, in parentheses, on the same row
    property real wrapWidth: 0

    readonly property var pieces: split(segments, furigana, wrapWidth > 0)
    readonly property bool hasRuby: pieces.some((piece) => piece.ruby !== "")
    readonly property bool rubyRow: !inlineReadings && (hasRuby || reserveRuby)
    readonly property real oneRowWidth: {
        let width = 0;
        for (let i = 0; i < repeater.count; i++) {
            const item = repeater.itemAt(i);
            if (item) width += item.implicitWidth;
        }
        return width;
    }

    implicitWidth: flow.width
    implicitHeight: flow.implicitHeight

    readonly property string breakable: "　-ヿ㐀-鿿豈-﫿＀-￯"

    function split(segments, furigana, wrap) {
        const out = [];
        for (const segment of segments || []) {
            const ruby = furigana && segment.ruby ? segment.ruby : "";
            if (ruby || !wrap) {
                const last = out[out.length - 1];
                if (!ruby && last && !last.ruby) last.text += segment.text; // one row: keep plain text together
                else out.push({ text: segment.text, ruby: ruby });
                continue;
            }
            const parts = segment.text.match(new RegExp(`[^\\s${breakable}]+\\s*|[${breakable}]\\s*|\\s+`, "g")) || [];
            for (const part of parts) out.push({ text: part, ruby: "" });
        }
        return out;
    }

    Flow {
        id: flow
        width: root.wrapWidth > 0 ? Math.min(root.wrapWidth, root.oneRowWidth) : root.oneRowWidth
        Repeater {
            id: repeater
            model: root.pieces
            Item {
                id: piece
                required property var modelData
                required property int index
                // A reading wider than its text may overhang a neighbour without a reading by a quarter
                // character (as in Japanese typesetting), never past the line's ends or onto another reading.
                readonly property real overhang: root.size * 0.25
                readonly property bool freeLeft: index > 0 && !root.pieces[index - 1].ruby
                readonly property bool freeRight: index < root.pieces.length - 1 && !root.pieces[index + 1].ruby
                implicitWidth: root.inlineReadings ? base.implicitWidth + (paren.visible ? paren.implicitWidth : 0)
                    : Math.max(base.implicitWidth, reading.implicitWidth - (freeLeft ? overhang : 0) - (freeRight ? overhang : 0))
                implicitHeight: (root.rubyRow ? reading.implicitHeight : 0) + base.implicitHeight
                width: implicitWidth
                height: implicitHeight

                Text {
                    id: reading
                    // Centered, but kept within the text's own width on a side without room to overhang.
                    x: {
                        let x = (piece.width - implicitWidth) / 2;
                        if (!piece.freeLeft) x = Math.max(x, 0);
                        if (!piece.freeRight) x = Math.min(x, piece.width - implicitWidth);
                        return x;
                    }
                    visible: root.rubyRow && root.hasRuby
                    text: piece.modelData.ruby || " "
                    textFormat: Text.PlainText
                    color: root.color
                    style: root.outlined ? Text.Outline : Text.Normal
                    styleColor: Qt.rgba(0, 0, 0, 0.6)
                    opacity: 0.85
                    font.family: root.textFont.family
                    font.pixelSize: Math.max(7, root.size * 0.5)
                }
                Text {
                    id: base
                    x: root.inlineReadings ? 0 : (piece.width - implicitWidth) / 2
                    y: root.rubyRow ? reading.implicitHeight : 0
                    text: piece.modelData.text
                    textFormat: Text.PlainText
                    color: root.color
                    style: root.outlined ? Text.Outline : Text.Normal
                    styleColor: Qt.rgba(0, 0, 0, 0.6)
                    font.family: root.textFont.family
                    font.italic: root.textFont.italic
                    font.weight: root.bold ? Font.Bold : root.textFont.weight
                    font.pixelSize: root.size
                }
                Text { // the reading in parentheses, smaller, on the text's baseline
                    id: paren
                    x: base.implicitWidth
                    y: base.y + base.baselineOffset - baselineOffset
                    visible: root.inlineReadings && piece.modelData.ruby !== ""
                    text: "(" + piece.modelData.ruby + ")"
                    textFormat: Text.PlainText
                    color: root.color
                    style: root.outlined ? Text.Outline : Text.Normal
                    styleColor: Qt.rgba(0, 0, 0, 0.6)
                    opacity: 0.8
                    font.family: root.textFont.family
                    font.pixelSize: Math.max(8, root.size * 0.85)
                }
            }
        }
    }
}
