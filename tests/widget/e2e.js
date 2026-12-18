// The extension (in jsdom, with jsdom's real WebSocket) feeding the widget's real QML server and views.
const fs = require("fs");
const path = require("path");
const OUT = __dirname; // harness.qml saves its screenshots here
const { JSDOM, VirtualConsole } = require("jsdom");
// A test port, so the test never reaches a widget installed in the real panel (41847).
const PORT = 41899;
const ext = fs.readFileSync(path.join(__dirname, "../../extension/furiganaLyrics.js"), "utf8").replace("ws://127.0.0.1:41847", `ws://127.0.0.1:${PORT}`);
if (!ext.includes(`:${PORT}"`)) throw new Error("widget URL not found in the extension");
const tick = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (cond, ms) => { const t = Date.now(); while (!cond() && Date.now() - t < ms) await tick(100); return cond(); };
const DICT = { "光よ踊れ踊れ虹の華": "Light, dance, dance, rainbow flower", "いつまでも": "forever", "君の名前を呼んでいた": "I was calling your name", "夢を見ていた": "I was dreaming",
  夢: "dream", 見る: "see", 光: "light", 踊る: "dance", 虹: "rainbow", 華: "flower", 君: "you", 名前: "name", 呼ぶ: "call" };
const SONG = [[0, ""], [1000, "夢を見ていた"], [4000, "光よ踊れ踊れ虹の華"], [8000, "♪"], [11000, "いつまでも"], [14000, "君の名前を呼んでいた"], [20000, ""]];
(async () => {
  const dom = new JSDOM(`<!DOCTYPE html><body><div>lyrics view closed</div></body>`, { url: "https://xpui.app.spotify.com/", runScripts: "dangerously", virtualConsole: new VirtualConsole() });
  const w = dom.window, player = { progress: 0, seeks: [] }, store = {};
  w.fetch = async (url, init = {}) => {
    if (String(url).startsWith("https://translate.googleapis.com/")) {
      const lines = new URLSearchParams(String(init.body)).get("q").split("\n");
      return { ok: true, json: async () => [lines.map((l, i) => [(DICT[l] ?? l) + (i < lines.length - 1 ? "\n" : ""), l]), null, "ja"] };
    }
    return fetch(url, init);
  };
  Object.defineProperty(w.crypto, "subtle", { value: require("crypto").webcrypto.subtle });
  w.TextDecoder = TextDecoder;
  w.Spicetify = {
    LocalStorage: { get: (k) => store[k] ?? null, set: (k, v) => (store[k] = v), remove: (k) => delete store[k] }, showNotification() {},
    Menu: { Item: class { setState() {} }, SubMenu: class { register() {} } },
    Player: { data: { item: { uri: "spotify:track:abc123", name: "虹の歌", artists: [{ name: "日高零奈" }] }, isPaused: false }, getProgress: () => player.progress, addEventListener() {},
      seek: (ms) => player.seeks.push(ms) },
    CosmosAsync: { get: async (url) => (url.includes("abc123") ? { lyrics: { syncType: "LINE_SYNCED", lines: SONG.map(([ms, words]) => ({ startTimeMs: String(ms), words })) } } : { lyrics: null }) },
  };
  w.eval(ext);
  const shot = (n) => fs.existsSync(`${OUT}/shot-${n}.png`);
  const hold = Number(process.env.HOLD_MS || 0); // feed only: hold each position this long, for outside screenshots
  for (const [n, progress] of [[1, 1500], [2, 4500], [3, 8500], [4, 14500]]) {
    player.progress = progress;
    if (hold) { console.log(`holding ${progress} ms`); await tick(hold); continue; }
    const ok = await until(() => shot(n), 90000);
    console.log(`${ok ? "ok  " : "FAIL"} shot ${n} at ${progress} ms`);
  }
  if (hold) process.exit(0);
  console.log(`${player.seeks.join() === "4010" ? "ok  " : "FAIL"} the widget asked to jump to the third line: seek(${player.seeks.join()})`);
  w.Spicetify.Player.data.isPaused = true;
  console.log(`${(await until(() => shot(5), 5000)) ? "ok  " : "FAIL"} shot 5: paused`);
  w.Spicetify.Player.data.isPaused = false;
  player.progress = 20500;
  console.log(`${(await until(() => shot(6), 5000)) ? "ok  " : "FAIL"} shot 6: after the last line (the panel shrinks to its icon)`);
  w.Spicetify.Player.data = { item: { uri: "spotify:track:nolyrics00000000000000", name: "Instrumental", artists: [{ name: "Neko Hacker" }] }, isPaused: false };
  console.log(`${(await until(() => shot(7), 5000)) ? "ok  " : "FAIL"} shot 7: a song without lyrics`);
  // Something else on this computer connecting: a broken message is ignored, markup is shown as plain text.
  const intruder = new WebSocket(`ws://127.0.0.1:${PORT}`);
  await new Promise((r) => (intruder.onopen = r));
  intruder.send("{not json");
  intruder.send(JSON.stringify({ app: "other", v: 1, type: "now", lines: {} }));
  intruder.send(JSON.stringify({ app: "furigana-lyrics", v: 1, type: "now", playing: true, track: { title: "<b>x</b>", artist: "" },
    lines: { current: { text: "<b>bold</b> <img src='http://127.0.0.1:9/x.png'>", segments: [{ text: "<b>bold</b> <img src='http://127.0.0.1:9/x.png'>", ruby: "<i>r</i>" }], translation: "<font color=red>red</font>" } } }));
  const ok8 = await until(() => shot(8), 5000);
  console.log(`${ok8 ? "ok  " : "FAIL"} shot 8: markup from another program`);
  intruder.close();
  await tick(1500); // the widget asks the extension to resend
  console.log("done");
  process.exit(0);
})();
