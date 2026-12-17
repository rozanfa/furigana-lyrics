import QtQuick
import QtWebSockets

// Receives the line being sung from the furiganaLyrics Spicetify extension, on this computer only.
// Qt doesn't say which program or web page connected, so every message is checked strictly and the
// widget shows its strings only as plain text.
WebSocketServer {
    id: server

    signal received(var lyrics)
    signal lost() // no connection left (Spotify quit)

    property var sockets: []
    readonly property bool connected: sockets.length > 0

    host: "127.0.0.1"
    port: 41847
    listen: true
    accept: true

    onClientConnected: (socket) => {
        sockets = sockets.concat([socket]);
        socket.textMessageReceived.connect((text) => {
            if (socket !== sockets[sockets.length - 1]) return; // the newest connection wins (Spotify reloaded)
            const lyrics = parse(text);
            if (lyrics) received(lyrics);
        });
        socket.statusChanged.connect((status) => {
            if (status !== WebSocket.Closed && status !== WebSocket.Error) return;
            if (!sockets.includes(socket)) return;
            const wasNewest = socket === sockets[sockets.length - 1];
            sockets = sockets.filter((s) => s !== socket);
            if (!wasNewest) return;
            // Another connection is still open (Spotify reloaded): ask it for the current line.
            if (sockets.length) sockets[sockets.length - 1].sendTextMessage(JSON.stringify({ app: "furigana-lyrics", v: 1, type: "resend" }));
            else lost();
        });
    }

    function text(value, max) {
        return typeof value === "string" ? value.slice(0, max) : "";
    }

    function line(value) {
        if (!value || typeof value !== "object") return null;
        const full = text(value.text, 500);
        if (!full) return null;
        const segments = (Array.isArray(value.segments) ? value.segments.slice(0, 300) : [])
            .map((s) => ({ text: text(s && s.text, 500), ruby: text(s && s.ruby, 60) }))
            .filter((s) => s.text);
        return { text: full, segments: segments.length ? segments : [{ text: full, ruby: "" }], translation: text(value.translation, 500) };
    }

    /** { playing, track: { title, artist } | null, prev, current, next } from a message, or null if it isn't one. */
    function parse(message) {
        if (message.length > 200000) return null;
        let data;
        try {
            data = JSON.parse(message);
        } catch (err) {
            return null;
        }
        if (!data || data.app !== "furigana-lyrics" || data.v !== 1 || data.type !== "now") return null;
        const lines = data.lines && typeof data.lines === "object" ? data.lines : {};
        const track = data.track && typeof data.track === "object" ? { title: text(data.track.title, 300), artist: text(data.track.artist, 300) } : null;
        return { playing: data.playing === true, track: track, prev: line(lines.prev), current: line(lines.current), next: line(lines.next) };
    }
}
