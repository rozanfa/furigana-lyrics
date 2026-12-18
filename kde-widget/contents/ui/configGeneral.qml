import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.kcmutils as KCM

KCM.SimpleKCM {
    id: page

    property alias cfg_showFurigana: furigana.checked
    property alias cfg_panelFuriganaStyle: panelFuriganaStyle.currentIndex
    property alias cfg_translationPosition: translation.currentIndex
    property alias cfg_panelWidth: panelWidth.value
    property alias cfg_fitToText: fitToText.checked
    property alias cfg_showTitle: showTitle.checked
    property alias cfg_wordBreakdown: wordBreakdown.checked
    property alias cfg_customFont: customFont.checked
    property string cfg_fontFamily // empty: the panel font's family
    property int cfg_fontSize // points; 0: the panel font's size
    property alias cfg_fontBold: fontBold.checked

    readonly property var families: Qt.fontFamilies()

    Kirigami.FormLayout {
        QQC2.CheckBox {
            id: furigana
            Kirigami.FormData.label: i18n("Readings:")
            text: i18n("Show furigana")
        }
        QQC2.ComboBox {
            id: panelFuriganaStyle
            Kirigami.FormData.label: i18n("Furigana in the panel:")
            enabled: furigana.checked
            implicitContentWidthPolicy: QQC2.ComboBox.WidestText
            model: [i18n("Above the kanji"), i18n("In parentheses: 漢字(かんじ)")]
        }
        QQC2.ComboBox {
            id: translation
            Kirigami.FormData.label: i18n("Translation:")
            model: [i18n("Beside the lyric"), i18n("Below the lyric"), i18n("Hidden")]
        }
        QQC2.SpinBox {
            id: panelWidth
            Kirigami.FormData.label: i18n("Width in a panel:")
            from: 120
            to: 3000
            stepSize: 20
            textFromValue: (value) => i18n("%1 px", value)
            valueFromText: (text) => parseInt(text)
        }
        QQC2.CheckBox {
            id: fitToText
            text: i18n("Shrink to each line's length")
        }
        QQC2.CheckBox {
            id: showTitle
            text: i18n("Show the song's title when it has no synced lyrics")
        }
        QQC2.CheckBox {
            id: wordBreakdown
            Kirigami.FormData.label: i18n("Popup:")
            text: i18n("Word breakdown under the line being sung")
        }
        QQC2.Label {
            Layout.maximumWidth: Kirigami.Units.gridUnit * 22
            wrapMode: Text.Wrap
            opacity: 0.7
            text: i18n("Needs learning mode on in Spotify. A song's word meanings come in one request, made the first time you open the popup during it.")
        }
        QQC2.Label {
            Layout.fillWidth: true
            Kirigami.FormData.isSection: true
        }
        QQC2.CheckBox {
            id: customFont
            Kirigami.FormData.label: i18n("Font:")
            text: i18n("Custom font")
        }
        QQC2.Label {
            visible: !customFont.checked
            text: i18n("When off, lyrics use the panel's font, like its other text (%1 %2 pt).", Kirigami.Theme.defaultFont.family, Math.round(Kirigami.Theme.defaultFont.pointSize))
            opacity: 0.7
        }
        QQC2.ComboBox {
            id: fontFamily
            Kirigami.FormData.label: i18n("Family:")
            Layout.preferredWidth: Kirigami.Units.gridUnit * 14
            visible: customFont.checked
            model: page.families
            currentIndex: page.families.indexOf(page.cfg_fontFamily || Kirigami.Theme.defaultFont.family)
            onActivated: page.cfg_fontFamily = currentText
        }
        QQC2.SpinBox {
            Kirigami.FormData.label: i18n("Size:")
            visible: customFont.checked
            from: 6
            to: 72
            value: page.cfg_fontSize > 0 ? page.cfg_fontSize : Math.round(Kirigami.Theme.defaultFont.pointSize)
            onValueModified: page.cfg_fontSize = value
            textFromValue: (value) => i18n("%1 pt", value)
            valueFromText: (text) => parseInt(text)
        }
        QQC2.CheckBox {
            id: fontBold
            visible: customFont.checked
            text: i18n("Bold")
        }
        QQC2.Label {
            Layout.fillWidth: true
            Kirigami.FormData.isSection: true
        }
        QQC2.Label {
            Kirigami.FormData.label: i18n("Lyrics:")
            Layout.maximumWidth: Kirigami.Units.gridUnit * 22
            wrapMode: Text.Wrap
            text: i18n("They come from Spotify through the furiganaLyrics Spicetify extension. Furigana and translation follow its settings in Spotify's profile menu.")
        }
    }
}
