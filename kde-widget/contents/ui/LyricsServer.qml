import QtQuick
import QtWebSockets

// Receives the song and the line being sung from the furiganaLyrics Spicetify extension, on this computer
// only. Qt doesn't say which program or web page connected, so every message is checked strictly and the
// widget shows its strings only as plain text.
WebSocketServer {
    id: server

    signal received(var lyrics) // where the song is: { playing, track, song, index, prev, current, next }
    signal songReceived(var song) // all of the song's lines: { id, track, lines }
    signal lost() // no connection left (Spotify quit)

    // Whether the popup shows word breakdowns right now; the extension sends them only then.
    property bool breakdown: false

    property var sockets: []
    readonly property bool connected: sockets.length > 0

    host: "127.0.0.1"
    port: 41847
    listen: true
    accept: true

    onBreakdownChanged: tell({ type: "view", breakdown: breakdown })

    onClientConnected: (socket) => {
        sockets = sockets.concat([socket]);
        socket.textMessageReceived.connect((text) => {
            if (socket !== sockets[sockets.length - 1]) return; // the newest connection wins (Spotify reloaded)
            const message = parse(text);
            if (!message) return;
            if (message.type === "song") songReceived(message);
            else received(message);
        });
        socket.statusChanged.connect((status) => {
            if (status !== WebSocket.Closed && status !== WebSocket.Error) return;
            if (!sockets.includes(socket)) return;
            const wasNewest = socket === sockets[sockets.length - 1];
            sockets = sockets.filter((s) => s !== socket);
            if (!wasNewest) return;
            // Another connection is still open (Spotify reloaded): ask it for everything again.
            if (sockets.length) {
                tell({ type: "view", breakdown: breakdown });
                tell({ type: "resend" });
            } else {
                lost();
            }
        });
        if (breakdown) tell({ type: "view", breakdown: true });
    }

    /** Ask Spotify to jump to a line of the song it sent (`song` is that song's id). */
    function seek(song, line) {
        tell({ type: "seek", song: song, line: line });
    }

    function tell(message) {
        if (!sockets.length) return;
        message.app = "furigana-lyrics";
        message.v = 1;
        sockets[sockets.length - 1].sendTextMessage(JSON.stringify(message));
    }

    function text(value, max) {
        return typeof value === "string" ? value.slice(0, max) : "";
    }

    function segments(value, full) {
        const list = (Array.isArray(value) ? value.slice(0, 300) : [])
            .map((s) => ({ text: text(s && s.text, 500), ruby: text(s && s.ruby, 60) }))
            .filter((s) => s.text);
        return list.length ? list : full ? [{ text: full, ruby: "" }] : [];
    }

    function units(value) {
        return (Array.isArray(value) ? value.slice(0, 80) : [])
            .map((u) => u && typeof u === "object"
                ? { segments: segments(u.segments, ""), meaning: text(u.meaning, 200), details: text(u.details, 200), grammar: u.grammar === true }
                : null)
            .filter((u) => u && u.segments.length);
    }

    function line(value) {
        if (!value || typeof value !== "object") return null;
        const full = text(value.text, 500);
        if (!full) return null;
        return { text: full, segments: segments(value.segments, full), translation: text(value.translation, 500), units: units(value.units) };
    }

    function track(value) {
        return value && typeof value === "object" ? { title: text(value.title, 300), artist: text(value.artist, 300) } : null;
    }

    /** The message as the views use it, or null if it isn't one. */
    function parse(message) {
        if (message.length > 2000000) return null;
        let data;
        try {
            data = JSON.parse(message);
        } catch (err) {
            return null;
        }
        if (!data || data.app !== "furigana-lyrics" || data.v !== 1) return null;
        if (data.type === "song") {
            // Breaks between sung lines are null.
            const lines = (Array.isArray(data.lines) ? data.lines.slice(0, 2000) : []).map(line);
            return { type: "song", id: text(data.id, 300), track: track(data.track), lines: lines };
        }
        if (data.type !== "now") return null;
        const lines = data.lines && typeof data.lines === "object" ? data.lines : {};
        return {
            type: "now",
            playing: data.playing === true,
            track: track(data.track),
            song: text(data.song, 300),
            index: Number.isInteger(data.index) ? data.index : -1,
            prev: line(lines.prev),
            current: line(lines.current),
            next: line(lines.next),
        };
    }
}
