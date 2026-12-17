pragma ComponentBehavior: Bound
import QtQuick
import org.kde.plasma.plasmoid
import org.kde.plasma.core as PlasmaCore
import org.kde.kirigami as Kirigami

// Furigana Lyrics: the line playing in Spotify, sent by the furiganaLyrics Spicetify extension.
PlasmoidItem {
    id: root

    property var lyrics: null // the extension's last message, checked by LyricsServer
    readonly property var current: lyrics ? lyrics.current : null
    readonly property bool hasLyrics: !!lyrics && !!(lyrics.prev || lyrics.current || lyrics.next)
    readonly property string status: server.errorString !== "" ? i18n("Can't receive lyrics from Spotify: %1", server.errorString)
        : !server.connected ? i18n("Waiting for Spotify with the furiganaLyrics extension…")
        : !lyrics || !lyrics.track ? i18n("Nothing is playing.")
        : !hasLyrics ? i18n("No synced lyrics for this song.")
        : lyrics.track.artist ? lyrics.track.title + " — " + lyrics.track.artist : lyrics.track.title

    // The panel's own font (as on the panel's other text) unless a custom one is set.
    readonly property font lyricFont: {
        const panel = Kirigami.Theme.defaultFont;
        const config = Plasmoid.configuration;
        if (!config.customFont) return panel;
        const font = { family: config.fontFamily || panel.family, bold: config.fontBold };
        if (config.fontSize > 0) font.pointSize = config.fontSize;
        else if (panel.pointSize > 0) font.pointSize = panel.pointSize;
        else font.pixelSize = panel.pixelSize;
        return Qt.font(font);
    }

    LyricsServer {
        id: server
        onReceived: (lyrics) => root.lyrics = lyrics
        onLost: root.lyrics = null
    }

    Plasmoid.status: hasLyrics ? PlasmaCore.Types.ActiveStatus : PlasmaCore.Types.PassiveStatus
    preferredRepresentation: Plasmoid.formFactor === PlasmaCore.Types.Planar ? fullRepresentation : compactRepresentation
    toolTipMainText: current ? current.text : i18n("Furigana Lyrics")
    toolTipSubText: current ? current.translation : status

    compactRepresentation: CompactView {
        lyrics: root.lyrics
        connected: server.connected
        furigana: Plasmoid.configuration.showFurigana
        translationPosition: Plasmoid.configuration.translationPosition
        panelWidth: Plasmoid.configuration.panelWidth
        fitToText: Plasmoid.configuration.fitToText
        lyricFont: root.lyricFont
        vertical: Plasmoid.formFactor === PlasmaCore.Types.Vertical
        expanded: root.expanded
        onToggled: (open) => root.expanded = open
    }

    fullRepresentation: FullView {
        lyrics: root.lyrics
        status: root.status
        furigana: Plasmoid.configuration.showFurigana
        showTranslation: Plasmoid.configuration.translationPosition !== 2
        lyricFont: root.lyricFont
    }
}
