pragma ComponentBehavior: Bound
import QtQuick
import org.kde.plasma.plasmoid
import org.kde.plasma.core as PlasmaCore
import org.kde.kirigami as Kirigami
import org.kde.kquickcontrolsaddons as KQuickControlsAddons

// Furigana Lyrics: the line playing in Spotify, sent by the furiganaLyrics Spicetify extension.
PlasmoidItem {
    id: root

    property var lyrics: null // the extension's last "now" message, checked by LyricsServer
    property var song: null // its last "song" message: all of the song's lines
    readonly property var current: lyrics ? lyrics.current : null
    readonly property var shown: lyrics ? lyrics.current || lyrics.next : null // the line in the panel
    readonly property bool hasLyrics: !!lyrics && !!(lyrics.prev || lyrics.current || lyrics.next)
    readonly property bool paused: !!lyrics && !!lyrics.track && !lyrics.playing
    readonly property string trackTitle: !lyrics || !lyrics.track ? ""
        : lyrics.track.artist ? lyrics.track.title + " — " + lyrics.track.artist : lyrics.track.title
    readonly property string status: server.errorString !== "" ? i18n("Can't receive lyrics from Spotify: %1", server.errorString)
        : !server.connected ? i18n("Waiting for Spotify with the furiganaLyrics extension…")
        : !lyrics || !lyrics.track ? i18n("Nothing is playing.")
        : !hasLyrics ? i18n("No synced lyrics for this song.")
        : trackTitle

    readonly property bool onDesktop: Plasmoid.formFactor === PlasmaCore.Types.Planar
    // On the desktop with "No background" or "Shadow" chosen: light, outlined text, like subtitles.
    readonly property bool overlay: onDesktop
        && !(Plasmoid.effectiveBackgroundHints & (PlasmaCore.Types.StandardBackground | PlasmaCore.Types.TranslucentBackground))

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
        // Word breakdowns (and the one request for a song's word meanings) only while the popup is showing.
        breakdown: Plasmoid.configuration.wordBreakdown && (root.expanded || root.onDesktop)
        onReceived: (lyrics) => root.lyrics = lyrics
        onSongReceived: (song) => root.song = song
        onLost: {
            root.lyrics = null;
            root.song = null;
        }
    }

    KQuickControlsAddons.Clipboard {
        id: clipboard
    }

    Plasmoid.status: hasLyrics ? PlasmaCore.Types.ActiveStatus : PlasmaCore.Types.PassiveStatus
    // On the desktop, Plasma's own menu offers a background, a shadow or none.
    Plasmoid.backgroundHints: PlasmaCore.Types.DefaultBackground | PlasmaCore.Types.ConfigurableBackground
    Plasmoid.contextualActions: [
        PlasmaCore.Action {
            text: i18n("Copy Line")
            icon.name: "edit-copy"
            enabled: !!root.shown
            onTriggered: clipboard.content = root.shown.text
        },
        PlasmaCore.Action {
            text: i18n("Copy Line and Translation")
            icon.name: "edit-copy"
            enabled: !!root.shown && root.shown.translation !== ""
            onTriggered: clipboard.content = root.shown.text + "\n" + root.shown.translation
        }
    ]

    preferredRepresentation: onDesktop ? fullRepresentation : compactRepresentation
    toolTipMainText: current ? current.text : i18n("Furigana Lyrics")
    toolTipSubText: current ? current.translation : status

    compactRepresentation: CompactView {
        lyrics: root.lyrics
        connected: server.connected
        furigana: Plasmoid.configuration.showFurigana
        inlineFurigana: Plasmoid.configuration.panelFuriganaStyle === 1
        translationPosition: Plasmoid.configuration.translationPosition
        panelWidth: Plasmoid.configuration.panelWidth
        fitToText: Plasmoid.configuration.fitToText
        showTitle: Plasmoid.configuration.showTitle
        lyricFont: root.lyricFont
        vertical: Plasmoid.formFactor === PlasmaCore.Types.Vertical
        expanded: root.expanded
        onToggled: (open) => root.expanded = open
    }

    fullRepresentation: FullView {
        lyrics: root.lyrics
        song: root.song
        title: root.hasLyrics ? root.trackTitle : ""
        paused: root.paused
        status: root.status
        furigana: Plasmoid.configuration.showFurigana
        showTranslation: Plasmoid.configuration.translationPosition !== 2
        breakdown: Plasmoid.configuration.wordBreakdown
        overlay: root.overlay
        active: root.expanded || root.onDesktop
        textColor: root.overlay ? "white" : Kirigami.Theme.textColor
        lyricFont: root.lyricFont
        onSeek: (song, line) => server.seek(song, line)
    }
}
