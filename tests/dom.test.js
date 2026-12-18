const fs = require("fs");
const path = require("path");
const { JSDOM, VirtualConsole } = require("jsdom");
const ext = fs.readFileSync(path.join(__dirname, "../extension/furiganaLyrics.js"), "utf8");
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const until = async (cond, ms = 90000) => { const t = Date.now(); while (!cond() && Date.now() - t < ms) await tick(100); return cond(); };
let failures = 0;
const check = (cond, msg) => { console.log(cond ? "ok  " : "FAIL", msg); if (!cond) failures++; };
const section = (name) => console.log(`\n== ${name} ==`);

// A stand-in for Google's translate_a/single endpoint.
const DICT = {
  "光よ踊れ踊れ虹の華": "Light, dance, dance, rainbow flower", "いつまでも": "forever", "君の名前を呼んでいた": "was calling your name",
  "我们在雨中慢慢地走": "We walk slowly in the rain",
  光: "light", 踊る: "dance", 踊れる: "can dance", 虹: "rainbow", 華: "Flower", 君: "You", 名前: "name", 呼ぶ: "call",
};
function mockGoogle(q, tl) {
  const lines = q.split("\n");
  const out = lines.map((l) => DICT[l] ?? (/^[\x00-\x7F]*$/.test(l) ? l : `[${tl}] ${l}`));
  const lang = /[ぁ-ヺ]/.test(q) ? "ja" : /[一-鿿]/.test(q) ? "zh-CN" : "en";
  return [out.map((t, i) => [t + (i < out.length - 1 ? "\n" : ""), lines[i]]), null, lang];
}

// A stand-in for OpenAI's Responses API. "merge-once": the first multi-item answer is one item short.
function mockOpenAI(body, mode, state) {
  const items = JSON.parse(body.input);
  const meaning = body.instructions.includes("dictionary");
  let out = items.map((x) => (meaning ? DICT[x] ?? `(${x})` : /^[\x00-\x7F]*$/.test(x) ? "" : DICT[x] ?? `EN ${x}`));
  if (mode === "merge-once" && !state.merged && items.length > 1) { state.merged = true; out = out.slice(1); }
  return { id: "resp_test", object: "response", status: "completed",
    output: [{ type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: JSON.stringify({ items: out }), annotations: [] }] }] };
}

// A stand-in for the browser WebSocket the extension opens to the KDE panel widget.
function fakeSocketClass(sockets, widget) {
  return class FakeSocket {
    static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
    constructor(url) {
      Object.assign(this, { url, readyState: 0, sent: [] });
      sockets.push(this);
      setTimeout(() => {
        if (widget.up) { this.readyState = 1; this.onopen?.(); }
        else { this.readyState = 3; this.onerror?.(); this.onclose?.(); }
      }, 20);
    }
    send(message) { if (this.readyState !== 1) throw new Error("not open"); this.sent.push(JSON.parse(message)); }
    close() { if (this.readyState === 3) return; this.readyState = 3; setTimeout(() => this.onclose?.(), 0); }
    widgetQuit() { this.readyState = 3; this.onclose?.(); }
  };
}

function makeDom(body, { bodyClass = "", before, settings, store = {}, google = "mock", lyrics = { lyrics: null }, openai = "mock", widget = "down" } = {}) {
  const vc = new VirtualConsole();
  const requests = [], fetches = [], googleCalls = [], openaiCalls = [], openaiState = {};
  vc.on("jsdomError", (e) => console.log("jsdomError:", e.message));
  vc.on("error", (...a) => console.log("console.error:", ...a));
  const dom = new JSDOM(`<!DOCTYPE html><html><head></head><body class="${bodyClass}">${body}</body></html>`, {
    url: "https://xpui.app.spotify.com/index.html", runScripts: "dangerously", resources: "usable", virtualConsole: vc,
  });
  const w = dom.window;
  const realOpen = w.XMLHttpRequest.prototype.open;
  const spy = function (m, url, ...r) { requests.push(String(url)); return realOpen.call(this, m, url, ...r); };
  w.XMLHttpRequest.prototype.open = spy;
  // browser APIs jsdom lacks: fetch, SubtleCrypto, checkVisibility (no layout engine)
  w.fetch = async (url, init = {}) => {
    url = String(url);
    if (url.startsWith("https://translate.googleapis.com/")) {
      const params = new URL(url).searchParams, q = new URLSearchParams(String(init.body)).get("q");
      googleCalls.push({ sl: params.get("sl"), tl: params.get("tl"), q });
      if (google === "real") return fetch(url, { method: "POST", headers: init.headers, body: String(init.body) });
      if (google === "fail") return { ok: false, status: 429, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => mockGoogle(q, params.get("tl")) };
    }
    if (url.startsWith("https://api.openai.com/")) {
      const body = JSON.parse(init.body);
      openaiCalls.push({ url, auth: init.headers.Authorization, body, kind: body.instructions.includes("dictionary") ? "meaning" : "translation", input: JSON.parse(body.input) });
      if (openai === "401") return { ok: false, status: 401, json: async () => ({ error: { message: "Incorrect API key provided: sk-test***1234.", type: "invalid_request_error", code: "invalid_api_key", param: null } }) };
      return { ok: true, status: 200, json: async () => mockOpenAI(body, openai, openaiState) };
    }
    fetches.push(url);
    return fetch(url, init);
  };
  Object.defineProperty(w.crypto, "subtle", { value: require("crypto").webcrypto.subtle });
  w.TextDecoder = TextDecoder;
  w.Element.prototype.checkVisibility = function () {
    for (let e = this; e; e = e.parentElement) if (w.getComputedStyle(e).display === "none") return false;
    return true;
  };
  before?.(w);
  if (settings) store["furigana-lyrics:settings"] = JSON.stringify(settings);
  const notes = [], menus = [], lyricsCalls = [], modal = { open: null };
  const player = { uri: "spotify:track:abc123", progress: 0, paused: false, name: "虹の歌", artists: ["日高零奈"], lyrics, seeks: [] };
  const sockets = [], widgetState = { up: widget === "up" }, playerEvents = {};
  w.WebSocket = fakeSocketClass(sockets, widgetState);
  w.Spicetify = {
    Player: {
      get data() { return { item: { uri: player.uri, name: player.name, artists: player.artists.map((name) => ({ name })) }, isPaused: player.paused }; },
      getProgress: () => player.progress,
      seek: (ms) => player.seeks.push(ms),
      addEventListener: (type, fn) => (playerEvents[type] ??= []).push(fn),
    },
    CosmosAsync: { get: async (url) => { lyricsCalls.push(url); if (player.lyrics === "fail") throw new Error("lyrics API down"); return typeof player.lyrics === "function" ? player.lyrics(url) : player.lyrics; } },
    LocalStorage: { get: (k) => store[k] ?? null, set: (k, v) => (store[k] = v), remove: (k) => delete store[k] },
    showNotification: (m, isErr) => notes.push([m, isErr]),
    PopupModal: { display: (c) => (modal.open = c), hide: () => (modal.open = null) },
    Menu: {
      Item: class { constructor(name, on, click) { Object.assign(this, { name, isEnabled: on, click }); } setState(v) { this.isEnabled = v; } },
      SubMenu: class { constructor(name, items) { Object.assign(this, { name, items }); } register() { menus.push(this); } },
    },
  };
  w.eval(ext);
  const item = (name) => menus[0]?.items.find((i) => i.name === name);
  const click = (name) => { const i = item(name); i.click(i); };
  const hover = (el) => el.dispatchEvent(new w.MouseEvent("mouseover", { bubbles: true }));
    const sent = () => sockets.flatMap((socket) => socket.sent);
  const songchange = (uri) => { if (uri) player.uri = uri; (playerEvents.songchange ?? []).forEach((fn) => fn({ data: {} })); };
  return { w, doc: w.document, requests, notes, menus, store, spy, fetches, googleCalls, openaiCalls, modal, item, click, hover, player, lyricsCalls, sockets, widgetState, sent, songchange, popup: () => w.document.getElementById("fl-learn-popup") };
}
const visible = (el) => { const c = el.cloneNode(true); c.querySelectorAll("rt, rp, .fl-translation, .fl-learn").forEach((n) => n.remove()); return c.textContent; };
const rubyStr = (el) => [...el.querySelectorAll(".fl-furigana ruby")].map((r) => `${r.firstChild.nodeValue}[${r.querySelector("rt").textContent}]`).join(" ");
const translationOf = (el) => [...el.children].find((c) => c.classList.contains("fl-translation"))?.textContent;
const lyricLine = (text, state = "loNizikBbaCKyI9Gv8xg") => `<div class="rzOQhNuCNTsDR8rE8ss1 ${state}"><div class="_3s1DGSMxRHUVPuxgkoss">${text}</div></div>`;
const synced = (...pairs) => ({ lyrics: { syncType: "LINE_SYNCED", lines: pairs.map(([ms, words]) => ({ startTimeMs: String(ms), words })) } });
const unitsIn = (box) => [...(box?.querySelectorAll(".fl-unit") ?? [])].map((u) => {
  const text = u.querySelector(".fl-unit-text").cloneNode(true);
  const ruby = [...text.querySelectorAll("ruby")].map((r) => `${r.firstChild.nodeValue}[${r.querySelector("rt").textContent}]`).join("");
  text.querySelectorAll("rt, rp").forEach((n) => n.remove());
  return { surface: text.textContent, ruby, meaning: u.querySelector(".fl-unit-meaning").textContent, meta: u.querySelector(".fl-unit-meta").textContent };
});
const showUnits = (units) => units.map((u) => `${u.surface}=${u.meaning || "-"} [${u.meta}]`).join("  ");
const SIDEBAR = (lines) => `<div class="Root__right-sidebar"><aside id="Desktop_PanelContainer_Id"><div data-testid="NPV_Panel_OpenDiv"><div data-testid="lyrics-npv-section"><div class="sidebar-lines">${lines}</div></div></div></aside></div>`;
const SPOTIFY_134 = (lines, sidebar = "") => `
  <div class="main-rootlist-wrapper"><div class="main-useDropTarget-base main-yourLibraryX-listItem"><p class="e-10860-legacy-list-row-title"><span class="e-10860-line-clamp">ホロライブ全楽曲(最新版)</span></p></div></div>
  <div class="GaKgrG1UVbShZBzw2cCk WK5Wn2lyxh9gxQ4UHq6R"><div class="WCfsW4a6JVlKYVF34a1A"><div class="bqldaBkacR41KxR2Z0jY"><div class="NAOY0Orzgl4rd4__VtAw"><div class="l2GQ00sPnkqe8YLHcfzL"><div>
    ${lines}
  </div></div></div></div></div></div>
  <div class="main-nowPlayingWidget-trackInfo"><div class="main-trackInfo-artists"><a>日高零奈 (CV: 蔀 祐佳)</a></div></div>${sidebar}`;

(async () => {
  section("furigana only (translation and learning off), older Spotify markup");
  const L1 = "君の名前を呼んでいた", L2 = "一人で泣いた夜", NPV = "愛してる";
  const ja = makeDom(`
    <div class="lyrics-lyrics-contentWrapper">
      <div class="lyrics-lyricsContent-lyric"><div class="lyrics-lyricsContent-text">${L1}</div></div>
      <div data-testid="lyrics-line">${L2}</div>
      <div class="lyrics-lyricsContent-provider">歌詞提供: 音楽会社</div>
    </div>
    <aside><div class="main-nowPlayingView-lyricsContent"><p>${NPV}</p></div></aside>`, { settings: { translate: false, learning: false } });
  const { doc } = ja;
  const t0 = Date.now();
  await until(() => doc.querySelector(".fl-furigana") || ja.notes.length);
  console.log(`dictionary ready after ${((Date.now() - t0) / 1000).toFixed(1)}s; notifications: ${JSON.stringify(ja.notes)}`);
  const dictReqs = ja.requests.filter((u) => u.includes("dict"));
  check(dictReqs.length === 12 && dictReqs.every((u) => u.startsWith("https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/dict/")), `all 12 dict files requested with a mended https:// URL`);
  check(ja.w.XMLHttpRequest.prototype.open === ja.spy, "XMLHttpRequest.open restored after the dictionary loaded");
  check(ja.w.kuromoji === undefined && !Object.keys(ja.w).some((k) => k.startsWith("__furigana")), "window.kuromoji never set; no leftover globals");
  check(!doc.querySelector("script"), "no script elements left behind");
  const line1 = doc.querySelector(".lyrics-lyricsContent-text"), line2 = doc.querySelector("[data-testid=lyrics-line]");
  const npv = doc.querySelector(".main-nowPlayingView-lyricsContent p");
  check(rubyStr(line1) === "君[きみ] 名前[なまえ] 呼[よ]", `line 1: ${rubyStr(line1)}`);
  check(rubyStr(line2) === "一人[ひとり] 泣[な] 夜[よる]", `line 2: ${rubyStr(line2)}`);
  check(rubyStr(npv) === "愛[あい]", `now-playing card: ${rubyStr(npv)}`);
  check(visible(line1) === L1 && visible(line2) === L2, "visible text without readings equals the original lines");
  check(!doc.querySelector(".lyrics-lyricsContent-provider .fl-furigana"), "provider credit left alone");
  check(line1.querySelectorAll(".fl-furigana").length === 1, "exactly one wrap per text node (no double processing)");
  check(ja.googleCalls.length === 0 && !doc.querySelector(".fl-translation"), "translation off: nothing sent to Google");

  const src1 = [...line1.childNodes].find((n) => n.nodeType === 3);
  src1.nodeValue = "空を見上げて";
  await tick();
  check(line1.querySelectorAll(".fl-furigana").length === 1 && rubyStr(line1) === "空[そら] 見上[みあ]" && visible(line1) === "空を見上げて", `nodeValue update re-annotated: ${rubyStr(line1)}`);
  line2.textContent = "涙が溢れる";
  await tick();
  check(rubyStr(line2) === "涙[なみだ] 溢[あふ]" && visible(line2) === "涙が溢れる", `textContent update re-annotated: ${rubyStr(line2)}`);
  line1.removeChild([...line1.childNodes].find((n) => n.nodeType === 3));
  await tick();
  check(!line1.querySelector(".fl-furigana"), "wrap removed when React removes its text node");
  const fresh = doc.createElement("div"); fresh.className = "lyrics-lyricsContent-lyric"; fresh.textContent = "傍にいて";
  doc.querySelector(".lyrics-lyrics-contentWrapper").append(fresh);
  await tick();
  check(rubyStr(fresh) === "傍[そば]", `newly mounted line annotated: ${rubyStr(fresh)}`);

  const names = ja.menus[0]?.items.map((i) => i.name);
  check(ja.menus[0]?.name === "Furigana & translation" && names.join("|") === "Furigana|Furigana size: Small|Furigana size: Medium|Furigana size: Large|Translation|Translate to English|Learning mode|KDE panel widget|OpenAI API key…|Clear translation cache", `menu: ${names.join(", ")}`);
  ja.click("Furigana");
  await tick();
  check(!doc.querySelector(".fl-furigana") && line2.textContent === "涙が溢れる" && fresh.textContent === "傍にいて" && npv.textContent === NPV, "turning furigana off restores the original text");
  check(JSON.parse(ja.store["furigana-lyrics:settings"]).enabled === false, "setting persisted");
  ja.click("Furigana");
  await tick();
  check(doc.querySelectorAll(".fl-furigana").length === 3, "turning it back on annotates again");
  ja.click("Furigana size: Large");
  check(doc.documentElement.style.getPropertyValue("--fl-rt-size") === "0.6em" && ja.item("Furigana size: Large").isEnabled && !ja.item("Furigana size: Medium").isEnabled, "size option applied");

  section("Spotify 1.3.4 markup with translation and learning mode (defaults)");
  const store = {};
  const songLines = lyricLine("光よ踊れ踊れ虹の華") + lyricLine("いつまでも", "MZZCOz_ImVH1skMtX3aI") + lyricLine("君の名前を呼んでいた");
  const real = makeDom(SPOTIFY_134(songLines, SIDEBAR(songLines)),
    { bodyClass: "SpicyLyrics_PopupLyricsEnabled SpicyLyrics_NPVCardEnabled slt-overlay-active", store,
      lyrics: synced([0, ""], [1000, "光よ踊れ踊れ虹の華"], [4000, "いつまでも"], [6000, "♪"], [8000, "君の名前を呼んでいた"]) });
  const lines = [...real.doc.querySelectorAll(".rzOQhNuCNTsDR8rE8ss1")].filter((l) => !l.closest(".Root__right-sidebar"));
  const sideLines = [...real.doc.querySelectorAll(".Root__right-sidebar .rzOQhNuCNTsDR8rE8ss1")];
  await until(() => (real.doc.querySelectorAll(".fl-furigana").length >= 2 && lines.every(translationOf)) || real.notes.length);
  console.log("     lines:", lines.map((l) => `${rubyStr(l) || "(no kanji)"} -> "${translationOf(l)}"`).join("  |  "));
  check(translationOf(lines[0]) === "Light, dance, dance, rainbow flower" && translationOf(lines[1]) === "forever" && translationOf(lines[2]) === "was calling your name", "translation under each line");
  check(lines.every((l, i) => visible(l) === ["光よ踊れ踊れ虹の華", "いつまでも", "君の名前を呼んでいた"][i]), "original text unchanged under the readings and translation");
  check(lines[0].querySelector(".fl-furigana") && lines[2].querySelector(".fl-furigana") && !lines[1].querySelector(".fl-furigana"), "furigana on kanji lines, kana-only line left as is");
  check(!real.doc.querySelector(".main-rootlist-wrapper .fl-translation, .main-trackInfo-artists .fl-translation, .main-rootlist-wrapper .fl-furigana"), "library titles and artist names untouched");
  const lineCalls = real.googleCalls.filter((c) => c.sl === "auto"), wordCalls = real.googleCalls.filter((c) => c.sl === "ja");
  check(lineCalls.length === 1 && lineCalls[0].q.split("\n").length === 3 && lineCalls[0].tl === "en", "whole song translated in one request (sidebar copy shares it)");
  check(sideLines.every(translationOf) && sideLines[0].querySelector(".fl-furigana"), "sidebar preview still gets furigana and translations");
  await until(() => wordCalls.length || real.googleCalls.some((c) => c.sl === "ja"), 3000);
  const wc = real.googleCalls.filter((c) => c.sl === "ja");
  check(wc.length === 1 && ["光", "虹", "華", "君", "名前", "呼ぶ"].every((w) => wc[0].q.split("\n").includes(w)) && !wc[0].q.split("\n").includes("の"), `word meanings fetched ahead in one request, grammar words not sent (${wc[0]?.q.split("\n").join(",")})`);

  lines[0].className = "rzOQhNuCNTsDR8rE8ss1 MZZCOz_ImVH1skMtX3aI";
  await tick();
  check(lines[0].querySelectorAll(".fl-furigana").length === 1 && lines[0].querySelectorAll(".fl-translation").length === 1, "active-line class change keeps one reading set and one translation");

  const boxes = () => [...real.doc.querySelectorAll(".fl-learn")];
  real.player.progress = 8500; // third sung line
  await until(() => lines[2].querySelector(".fl-learn") && unitsIn(lines[2].querySelector(".fl-learn")).every((u) => u.meaning !== "…"), 3000);
  const units = unitsIn(lines[2].querySelector(".fl-learn"));
  console.log("     under the playing line:", showUnits(units));
  const u = Object.fromEntries(units.map((x) => [x.surface, x]));
  check(real.lyricsCalls.length === 1 && real.lyricsCalls[0].includes("/color-lyrics/v2/track/abc123"), "Spotify's line timing fetched once for the track");
  check(boxes().length === 1, "breakdown under the playing line, nowhere else");
  check(Object.keys(u).join(" ") === "君 の 名前 を 呼んでいた", "words grouped: 呼んでいた is one unit");
  check(u["君"].meaning === "you" && u["君"].ruby === "君[きみ]" && u["名前"].meaning === "name", "content words: reading and meaning (Google's capital dropped)");
  check(u["呼んでいた"].meaning === "call" && u["呼んでいた"].meta === "verb · 呼ぶ · te + -ing + past" && u["呼んでいた"].ruby === "呼[よ]", "verb with its endings explained");
  check(u["の"].meaning === "'s, of" && u["を"].meaning === "object marker", "grammar words explained");
  check([...lines[2].children].map((c) => c.className.split(" ")[0]).join(">") === "_3s1DGSMxRHUVPuxgkoss>fl-translation>fl-learn", "order inside the line: lyric, translation, breakdown");
  check(!sideLines.some((l) => l.querySelector(".fl-learn")), "no learning breakdown in the sidebar preview");
  check(visible(lines[2]) === "君の名前を呼んでいた", "line text unchanged by the breakdown");

  real.player.progress = 1500;
  await until(() => lines[0].querySelector(".fl-learn"), 2000);
  check(lines[0].querySelector(".fl-learn") && boxes().length === 1, "seeking back moves the breakdown to the first line");
  console.log("     first line:", showUnits(unitsIn(lines[0].querySelector(".fl-learn"))));
  real.player.progress = 4500;
  await until(() => lines[1].querySelector(".fl-learn"), 2000);
  check(unitsIn(lines[1].querySelector(".fl-learn")).map((x) => x.surface).join(" ") === "いつ まで も" && boxes().length === 1, "kana-only line gets a breakdown too");
  real.player.progress = 6500;
  await until(() => !boxes().length, 2000);
  check(!boxes().length, "instrumental break: no breakdown");
  real.player.progress = 500;
  await tick(400);
  check(!boxes().length, "before the first line: no breakdown");

  real.player.progress = 8500;
  await until(() => lines[2].querySelector(".fl-learn"), 2000);
  real.hover(lines[0].firstElementChild);
  check(!real.popup().hidden && unitsIn(real.popup()).map((x) => x.surface).join(" ") === "光 よ 踊れ 踊れ 虹 の 華" && boxes().length === 1, "synced song: hovering another line shows its popup, the playing line keeps its breakdown");
  real.hover(lines[2].querySelector(".fl-learn"));
  await tick(300);
  check(real.popup().hidden, "hovering the playing line (or its breakdown) shows no popup: it already has one");
  real.hover(sideLines[0].firstElementChild);
  await tick(300);
  check(real.popup().hidden, "hovering the sidebar preview shows no popup");
  real.hover(lines[1].firstElementChild);
  check(!real.popup().hidden, "popup for the upcoming line");
  real.player.progress = 4500; // the song reaches the hovered line
  await until(() => lines[1].querySelector(".fl-learn"), 2000);
  check(lines[1].querySelector(".fl-learn") && real.popup().hidden && boxes().length === 1, "when the song reaches the hovered line, the popup gives way to the inline breakdown");
  real.player.progress = 8500;
  await until(() => lines[2].querySelector(".fl-learn"), 2000);
  real.click("Learning mode");
  await tick(400);
  check(!boxes().length && JSON.parse(store["furigana-lyrics:settings"]).learning === false, "turning learning mode off removes the breakdown");
  real.click("Learning mode");
  await until(() => boxes().length, 2000);
  check(lines[2].querySelector(".fl-learn"), "turning it back on puts it under the playing line again");

  real.click("Translation");
  await tick();
  check(!real.doc.querySelector(".fl-translation"), "turning translation off removes it");
  real.click("Translation");
  await tick();
  check(lines.every(translationOf) && real.googleCalls.filter((c) => c.sl === "auto").length === 1, "turning it back on uses the cache, no new request");

  await tick(1200);
  const cached = JSON.parse(store["furigana-lyrics:translations"] || "[]"), cachedWords = JSON.parse(store["furigana-lyrics:meanings"] || "[]");
  check(cached.length === 3 && cachedWords.length >= 6, `cache saved on the device (${cached.length} lines, ${cachedWords.length} words)`);
  const again = makeDom(SPOTIFY_134(lyricLine("光よ踊れ踊れ虹の華") + lyricLine("いつまでも") + lyricLine("君の名前を呼んでいた")), { store });
  const againLines = [...again.doc.querySelectorAll(".rzOQhNuCNTsDR8rE8ss1")];
  await until(() => againLines.every(translationOf) && again.doc.querySelector(".fl-furigana"));
  await tick(200);
  check(againLines.every(translationOf) && again.googleCalls.length === 0, "after a restart everything comes from the cache: zero Google requests");

  if (process.env.SKIP_LIVE) console.log("\n(real Google scenario skipped)");
  else {
  section("real Google endpoint, translating to Indonesian");
  const live = makeDom(SPOTIFY_134(lyricLine("夢を見ていた") + lyricLine("君の声が聞こえる")), { google: "real", settings: { target: "id" } });
  const liveLines = [...live.doc.querySelectorAll(".rzOQhNuCNTsDR8rE8ss1")];
  await until(() => liveLines.every(translationOf) || live.notes.length, 30000);
  console.log("     ", liveLines.map((l) => `${visible(l)} -> "${translationOf(l)}"`).join("  |  "), live.notes.length ? JSON.stringify(live.notes) : "");
  check(liveLines.every((l) => translationOf(l) && translationOf(l) !== visible(l)) && live.googleCalls[0].tl === "id", "real translations shown");
  check(live.item("Translate to Indonesian")?.isEnabled && live.item("Translate to English") && !live.item("Translate to English").isEnabled, "saved target language offered and ticked");
  await until(() => live.googleCalls.some((c) => c.sl === "ja"), 30000);
  await tick(1500);
  live.hover(liveLines[1].firstElementChild);
  const liveUnits = unitsIn(live.popup());
  console.log("      popup (no timing):", showUnits(liveUnits));
  check(!live.popup().hidden && liveUnits.length && liveUnits.every((x) => x.meaning && x.meaning !== "…"), "real word meanings; song without timing falls back to the hover popup");

  }

  section("Spicy Lyrics installed");
  let spicyBuilderCalls = 0;
  const spicyKuromoji = { builder: () => { spicyBuilderCalls++; throw new Error("used Spicy's kuromoji"); } };
  const sp = makeDom(`
    <style>body.SpicyLyrics_NPVCardEnabled [data-testid="lyrics-npv-section"] { display: none !important; }</style>
    <div id="SpicyLyricsPage"><div class="LyricsContent">
      <div class="line"><span class="word">君の</span><span class="word">名前</span></div>
      <div class="lyrics-lyricsContent-lyric">夢を見た</div>
    </div></div>
    <aside class="NowPlayingView">
      <div id="SpicyLyricsNPVCard"><div class="line">一人で泣いた</div></div>
      <div data-testid="lyrics-npv-section"><div class="main-nowPlayingView-lyricsContent"><p>空を見上げて</p></div></div>
    </aside>`, { bodyClass: "SpicyLyrics_NPVCardEnabled", before: (w) => { w.kuromoji = spicyKuromoji; } });
  await tick(1500);
  check(!sp.doc.querySelector(".fl-furigana, .fl-translation"), "Spicy card on: nothing annotated or translated");
  check(sp.fetches.length === 0 && sp.requests.length === 0 && sp.googleCalls.length === 0, "Spicy card on: nothing downloaded or sent");
  sp.hover(sp.doc.querySelector("#SpicyLyricsPage .lyrics-lyricsContent-lyric"));
  check(sp.popup().hidden, "no learning popup over Spicy Lyrics' own lines");
  sp.doc.body.classList.remove("SpicyLyrics_NPVCardEnabled");
  await until(() => sp.doc.querySelector(".fl-furigana") || sp.notes.length);
  const nativeNpv = sp.doc.querySelector(".main-nowPlayingView-lyricsContent p");
  check(rubyStr(nativeNpv) === "空[そら] 見上[みあ]", `Spicy card off: native sidebar lyrics annotated once shown: ${rubyStr(nativeNpv)}`);
  check(!sp.doc.querySelector("#SpicyLyricsPage .fl-furigana, #SpicyLyricsNPVCard .fl-furigana, #SpicyLyricsPage .fl-translation, #SpicyLyricsNPVCard .fl-translation"), "Spicy Lyrics' own page and card never touched");
  check(sp.doc.querySelector("#SpicyLyricsPage").textContent.replace(/\s+/g, "") === "君の名前夢を見た", "Spicy page text unchanged");
  check(sp.w.kuromoji === spicyKuromoji && spicyBuilderCalls === 0, "Spicy's window.kuromoji neither replaced nor used");

  section("Chinese lyrics");
  const zh = makeDom(lyricLine("我们在雨中慢慢地走") + lyricLine("月光照亮回家的路"));
  const zhLines = [...zh.doc.querySelectorAll(".rzOQhNuCNTsDR8rE8ss1")];
  await until(() => zhLines.every(translationOf), 3000);
  await tick(500);
  check(translationOf(zhLines[0]) === "We walk slowly in the rain", "Chinese lyrics translated");
  check(!zh.doc.querySelector(".fl-furigana") && !zh.fetches.some((u) => u.includes("kuromoji")) && zh.requests.length === 0, "no furigana and no Japanese dictionary for Chinese lyrics");
  zh.hover(zhLines[0].firstElementChild);
  check(zh.popup().hidden && !zh.doc.querySelector(".fl-learn") && !zh.googleCalls.some((c) => c.sl === "ja"), "no Japanese word breakdown for Chinese lyrics");


  section("songs without line timing: hover popup, never in the sidebar");
  for (const [label, lyrics] of [["unsynced lyrics", { lyrics: { syncType: "UNSYNCED", lines: [{ startTimeMs: "0", words: "君の名前を呼んでいた" }] } }], ["lyrics API unavailable", "fail"]]) {
    const un = makeDom(SPOTIFY_134(lyricLine("君の名前を呼んでいた"), SIDEBAR(lyricLine("君の名前を呼んでいた"))), { lyrics });
    const [mainLine, sideLine] = [...un.doc.querySelectorAll(".rzOQhNuCNTsDR8rE8ss1")];
    await until(() => un.doc.querySelector(".fl-furigana") && un.lyricsCalls.length, 90000);
    await tick(400);
    check(!un.doc.querySelector(".fl-learn"), `${label}: no breakdown under any line`);
    un.hover(sideLine.firstElementChild);
    check(un.popup().hidden, `${label}: hovering the sidebar preview shows nothing`);
    un.hover(mainLine.firstElementChild);
    check(!un.popup().hidden && unitsIn(un.popup()).map((x) => x.surface).join(" ") === "君 の 名前 を 呼んでいた", `${label}: hovering the main view shows the popup`);
    check(un.notes.length === 0, `${label}: no error shown to the user`);
  }

  section("requests for a whole song (Google)");
  // An original 32-line song with a repeated chorus, about the size of a real one.
  const VERSE = ["夜明けの空に君を探して", "遠く光る星を数えた", "忘れないでと風が歌う", "この手を離さないで", "涙のあとに虹が出る",
    "明日へ続く道を走れ", "小さな花が咲いていた", "あの日の約束を覚えてる", "雨上がりの街を歩く", "胸の鼓動が止まらない",
    "さよならは言わないよ", "僕らはまだ旅の途中", "季節が巡り春が来る", "君と見た海の色", "時が流れても変わらない", "夢の中で会えたら"];
  const CHORUS = ["空高く飛んでいけ", "心の扉を開けて", "笑顔のままでいてほしい", "ずっとそばにいるから"];
  const SONG = [...VERSE.slice(0, 8), ...CHORUS, ...VERSE.slice(8), ...CHORUS, ...CHORUS];
  const songDom = (opts) => makeDom(SPOTIFY_134(SONG.map((l) => lyricLine(l)).join("")), { lyrics: synced(...SONG.map((l, i) => [i * 3000 + 1000, l])), ...opts });
  const g = songDom({});
  await until(() => g.doc.querySelectorAll(".fl-translation").length === SONG.length && g.googleCalls.some((c) => c.sl === "ja"), 90000);
  await tick(500);
  g.player.progress = 20000;
  for (let i = 0; i < 20; i++) { // the playing line moves: class changes and the breakdown moves with it
    g.doc.querySelectorAll(".rzOQhNuCNTsDR8rE8ss1").forEach((l, k) => l.classList.toggle("MZZCOz_ImVH1skMtX3aI", k === i));
    g.player.progress = i * 3000 + 1500;
    await tick(300);
  }
  const lineCallsG = g.googleCalls.filter((c) => c.sl === "auto"), wordCallsG = g.googleCalls.filter((c) => c.sl === "ja");
  const wordCount = wordCallsG.reduce((n, c) => n + c.q.split("\n").length, 0);
  console.log(`     ${SONG.length} lines (${new Set(SONG).size} distinct), ${wordCount} distinct words -> ${lineCallsG.length} line request + ${wordCallsG.length} word request(s)`);
  check(lineCallsG.length === 1 && lineCallsG[0].q.split("\n").length === new Set(SONG).size, "all lines in one request, repeated chorus lines sent once");
  check(wordCallsG.length === Math.ceil(wordCount / 100) && wordCount > 50, `all distinct words in ${wordCallsG.length} request(s), at most 100 words each`);
  check(new Set(wordCallsG.flatMap((c) => c.q.split("\n"))).size === wordCount, "no word asked twice");
  check(!wordCallsG.some((c) => c.q.split("\n").some((w) => ["の", "を", "は", "が", "て", "た"].includes(w))), "grammar words not sent");
  check(g.googleCalls.length === lineCallsG.length + wordCallsG.length, "no more requests while the song plays");
  const words = new Set(wordCallsG.flatMap((c) => c.q.split("\n")));

  // Another song sharing some words: only the new words are sent, the rest come from the cache.
  const next = makeDom(SPOTIFY_134(["君の名前を呼んでいた", "空高く飛んでいけ", "夢を見ていた"].map((l) => lyricLine(l)).join("")), { store: g.store });
  await until(() => next.doc.querySelectorAll(".fl-translation").length === 3 && next.googleCalls.some((c) => c.sl === "ja"), 90000);
  await tick(500);
  const asked = next.googleCalls.filter((c) => c.sl === "ja").flatMap((c) => c.q.split("\n"));
  check(asked.length && asked.every((w) => !words.has(w)) && !asked.includes("空") && !asked.includes("夢"), `next song: only its new words sent (${asked.join(",")})`);
  check(next.googleCalls.filter((c) => c.sl === "auto").length === 1 && !next.googleCalls.find((c) => c.sl === "auto").q.includes("空高く飛んでいけ"), "next song: lines already translated aren't sent again");

  section("OpenAI with an API key");
  const KEY = "sk-test-secret-1234";
  const o = songDom({ store: { "furigana-lyrics:openai-key": KEY } });
  await until(() => o.doc.querySelectorAll(".fl-translation").length === SONG.length && o.openaiCalls.some((c) => c.kind === "meaning"), 90000);
  o.player.progress = 1500;
  await until(() => o.doc.querySelector(".fl-learn") && !unitsIn(o.doc.querySelector(".fl-learn")).some((u) => u.meaning === "…"), 3000);
  await tick(500);
  const lineCallsO = o.openaiCalls.filter((c) => c.kind === "translation"), wordCallsO = o.openaiCalls.filter((c) => c.kind === "meaning");
  console.log(`     ${lineCallsO.length} line request (${lineCallsO[0]?.input.length} lines) + ${wordCallsO.length} word request (${wordCallsO[0]?.input.length} words)`);
  check(o.googleCalls.length === 0, "with a key, nothing goes to Google");
  check(lineCallsO.length === 1 && wordCallsO.length === 1 && wordCallsO[0].input.length > 50, "whole song: one request for the lines, one for all its words");
  const b = lineCallsO[0].body;
  check(o.openaiCalls.every((c) => c.url === "https://api.openai.com/v1/responses" && c.auth === `Bearer ${KEY}`), "Responses API, key sent as a bearer token");
  check(b.model === "gpt-6-luna" && b.reasoning?.effort === "none" && b.store === false, "gpt-6-luna, no reasoning, not stored by OpenAI");
  check(b.text?.format?.type === "json_schema" && b.text.format.strict === true && b.text.format.schema.required[0] === "items", "structured output: an items array");
  check(b.instructions.includes("into English") && wordCallsO[0].body.instructions.includes("for English speakers"), "target language named in the instructions");
  check(translationOf(o.doc.querySelector(".rzOQhNuCNTsDR8rE8ss1")) === `EN ${SONG[0]}`, "OpenAI's translation shown under the line");
  console.log("     breakdown:", showUnits(unitsIn(o.doc.querySelector(".fl-learn"))));
  check(unitsIn(o.doc.querySelector(".fl-learn")).every((u) => u.meaning && u.meaning !== "…"), "word meanings from OpenAI in the breakdown");
  check(Object.entries(o.store).every(([k, v]) => k === "furigana-lyrics:openai-key" || !String(v).includes(KEY)), "key stored only under its own entry");
  check(o.item("OpenAI API key…").isEnabled === true, "menu shows a key is saved");

  const merged = makeDom(SPOTIFY_134(["光よ踊れ踊れ虹の華", "いつまでも", "君の名前を呼んでいた", "Hello world"].map((l) => lyricLine(l)).join("")),
    { store: { "furigana-lyrics:openai-key": KEY }, settings: { enabled: false, learning: false, translate: true, size: "Medium", target: "en" }, openai: "merge-once" });
  await until(() => merged.doc.querySelectorAll(".fl-translation").length === 3 && merged.store["furigana-lyrics:translations"], 5000);
  await tick(300);
  const tr = [...merged.doc.querySelectorAll(".rzOQhNuCNTsDR8rE8ss1")].map(translationOf);
  check(tr[0] === "Light, dance, dance, rainbow flower" && tr[2] === "was calling your name" && merged.openaiCalls.length === 3, `answer one line short: split and asked again (${merged.openaiCalls.length} requests)`);
  check(tr[3] === undefined && merged.store["furigana-lyrics:translations"]?.includes('"en\\u0001Hello world",""'), "line already in English: nothing shown, not asked again");

  const bad = makeDom(SPOTIFY_134(lyricLine("夢を見ていた")), { store: { "furigana-lyrics:openai-key": "sk-wrong" }, settings: { enabled: false, learning: false, translate: true, size: "Medium", target: "en" }, openai: "401" });
  await until(() => bad.notes.length, 5000);
  await tick(300);
  check(bad.notes.length === 1 && bad.notes[0][0].includes("Incorrect API key provided") && bad.googleCalls.length === 0, `rejected key: one notice with OpenAI's reason, no fallback to Google (${bad.notes[0]?.[0]})`);

  section("saving and removing the key in Spotify");
  const d = makeDom(SPOTIFY_134(lyricLine("光よ踊れ踊れ虹の華")), { settings: { enabled: false, learning: false, translate: true, size: "Medium", target: "en" } });
  await until(() => d.doc.querySelector(".fl-translation"), 5000);
  check(d.googleCalls.length === 1 && d.openaiCalls.length === 0 && d.item("OpenAI API key…").isEnabled === false, "no key: Google is used");
  d.click("OpenAI API key…");
  const dialog = () => d.modal.open?.content;
  check(d.modal.open?.title === "Translate with OpenAI" && dialog().querySelector("input").type === "password" && dialog().textContent.includes("No key saved"), "dialog opens with a hidden-text key field");
  check(![...dialog().querySelectorAll("button")].some((x) => x.textContent === "Remove key"), "no Remove button when there's no key");
  [...dialog().querySelectorAll("button")].find((x) => x.textContent === "Save").click();
  check(d.modal.open && !d.store["furigana-lyrics:openai-key"], "saving an empty field does nothing");
  dialog().querySelector("input").value = `  ${KEY}  `;
  dialog().querySelector("input").dispatchEvent(new d.w.KeyboardEvent("keydown", { key: "Enter" }));
  check(d.store["furigana-lyrics:openai-key"] === KEY && !d.modal.open && d.item("OpenAI API key…").isEnabled === true && d.notes.at(-1)[0].includes("OpenAI"), "Enter saves the trimmed key, closes the dialog, ticks the menu item");
  const container = d.doc.querySelector(".rzOQhNuCNTsDR8rE8ss1").parentElement;
  container.insertAdjacentHTML("beforeend", lyricLine("夢を見ていた"));
  await until(() => d.doc.querySelectorAll(".fl-translation").length === 2, 5000);
  check(d.openaiCalls.length === 1 && d.googleCalls.length === 1 && d.openaiCalls[0].input.join() === "夢を見ていた", "new lines now go to OpenAI; cached ones aren't asked again");
  d.click("OpenAI API key…");
  check(dialog().textContent.includes("ending in …1234") && !dialog().textContent.includes(KEY), "dialog shows only the key's last 4 characters");
  [...dialog().querySelectorAll("button")].find((x) => x.textContent === "Remove key").click();
  check(!("furigana-lyrics:openai-key" in d.store) && d.item("OpenAI API key…").isEnabled === false && !d.modal.open, "Remove deletes the key");
  container.insertAdjacentHTML("beforeend", lyricLine("君の名前を呼んでいた"));
  await until(() => d.doc.querySelectorAll(".fl-translation").length === 3, 5000);
  check(d.googleCalls.length === 2 && d.openaiCalls.length === 1, "back to Google after removing the key");

  section("KDE panel widget, with Spotify's lyrics view closed");
  const WSONG = synced([0, ""], [1000, "光よ踊れ踊れ虹の華"], [4000, "いつまでも"], [6000, "♪"], [8000, "君の名前を呼んでいた"]);
  const wd = makeDom(`<div class="main-view">no lyrics on screen</div>`, { widget: "up", lyrics: WSONG });
  const last = () => wd.sent().filter((x) => x.type === "now").at(-1);
  const songs = () => wd.sent().filter((x) => x.type === "song");
  const tellExtension = (message) => wd.sockets.at(-1).onmessage({ data: JSON.stringify({ app: "furigana-lyrics", v: 1, ...message }) });
  const rubyOf = (line) => line?.segments.filter((x) => x.ruby).map((x) => `${x.text}[${x.ruby}]`).join(" ");
  wd.player.progress = 1500;
  await until(() => rubyOf(last()?.lines.current) && last().lines.current.translation, 90000);
  const m = last();
  console.log("     sent:", JSON.stringify(m.lines.current));
  check(m.app === "furigana-lyrics" && m.v === 1 && m.type === "now" && m.playing === true && m.track.title === "虹の歌" && m.track.artist === "日高零奈", "message carries the track and playing state");
  check(m.lines.current.text === "光よ踊れ踊れ虹の華" && rubyOf(m.lines.current) === "光[ひかり] 踊[おど] 踊[おど] 虹[にじ] 華[はな]", "current line with readings, without the lyrics view open");
  check(m.lines.current.translation === "Light, dance, dance, rainbow flower" && m.lines.prev === null && m.lines.next.text === "いつまでも", "translation, and the next line");
  check(wd.lyricsCalls.length === 1 && wd.googleCalls.filter((c) => c.sl === "auto").length === 1 && wd.googleCalls[0].q.split("\n").length === 3, "timing fetched once; the whole song translated in one request");
  const song = songs().at(-1);
  check(song.id === m.song && song.track.title === "虹の歌" && song.lines.length === 5 && song.lines[0] === null && song.lines[3] === null, "the whole song is sent too, breaks as null; the line message names it");
  check(rubyOf(song.lines[1]) === rubyOf(m.lines.current) && song.lines[1].translation === m.lines.current.translation && song.lines[4].text === "君の名前を呼んでいた" && m.index === 1, "song lines with readings and translations; the line message gives the index");
  check(!m.lines.current.units && wd.googleCalls.every((c) => c.sl !== "ja"), "no word breakdown, and no meanings asked for, until the widget's popup wants them");
  const count = wd.sent().length;
  await tick(1000);
  check(wd.sent().length === count, "nothing re-sent while the line stays the same");
  wd.player.progress = 4500;
  await until(() => last().index === 2, 2000);
  check(last().lines.current.text === "いつまでも" && wd.sent().length === count + 1, "the next line: one line message, the song isn't sent again");
  tellExtension({ type: "view", breakdown: true });
  wd.player.progress = 1500;
  await until(() => last().lines.current?.units?.length && last().lines.current.units.every((u) => u.meaning !== "…"), 5000);
  const cards = last().lines.current.units;
  console.log("     units:", JSON.stringify(cards.map((u) => [u.segments.map((x) => x.text).join(""), u.meaning, u.grammar])));
  check(cards.map((u) => u.segments.map((x) => x.text).join("")).join("|") === "光|よ|踊れ|踊れ|虹|の|華" && cards[0].meaning === "light" && cards[0].segments[0].ruby === "ひかり" && cards[1].grammar === true && cards[0].grammar === false, "popup open: the line comes with its word breakdown");
  check(wd.googleCalls.filter((c) => c.sl === "ja").length === 1 && wd.googleCalls.find((c) => c.sl === "ja").q.split("\n").includes("呼ぶ"), "word meanings: one request for the whole song");
  tellExtension({ type: "view", breakdown: false });
  await until(() => !last().lines.current.units, 2000);
  check(!last().lines.current.units, "popup closed: no breakdown");
  tellExtension({ type: "seek", song: song.id, line: 4 });
  tellExtension({ type: "seek", song: "spotify:track:other#1", line: 4 });
  tellExtension({ type: "seek", song: song.id, line: 9 });
  tellExtension({ type: "seek", song: song.id, line: "4" });
  tellExtension({ type: "seek", song: song.id, line: 1.5 });
  wd.sockets.at(-1).onmessage({ data: JSON.stringify({ app: "other", v: 1, type: "seek", song: song.id, line: 2 }) });
  check(wd.player.seeks.join() === "8010", "a click on a line jumps there; other songs, lines past the end and odd values are ignored");
  wd.player.progress = 6500;
  await until(() => last().lines.current === null, 2000);
  check(last().lines.current === null && last().lines.prev.text === "いつまでも" && last().lines.next.text === "君の名前を呼んでいた", "instrumental break: no current line, previous and next lyrics kept");
  wd.player.progress = 8500;
  await until(() => last().lines.current?.text === "君の名前を呼んでいた", 2000);
  check(rubyOf(last().lines.current) === "君[きみ] 名前[なまえ] 呼[よ]" && last().lines.prev.text === "いつまでも" && last().lines.next === null, "follows the playback position");
  wd.player.paused = true;
  await until(() => last().playing === false, 2000);
  check(last().playing === false && last().lines.current, "pausing is sent, the line stays");
  wd.player.paused = false;

  wd.click("Furigana");
  await until(() => !rubyOf(last().lines.current), 2000);
  check(JSON.stringify(last().lines.current.segments) === '[{"text":"君の名前を呼んでいた"}]', "furigana off: plain line");
  wd.click("Furigana");
  wd.click("Translation");
  await until(() => last().lines.current.translation === "", 2000);
  check(last().lines.current.translation === "" && rubyOf(last().lines.current), "translation off: none sent");
  wd.click("Translation");

  const sockets0 = wd.sockets.length;
  wd.click("KDE panel widget");
  await tick(2500);
  check(wd.sockets.at(-1).readyState === 3 && wd.sockets.length === sockets0 && JSON.parse(wd.store["furigana-lyrics:settings"]).widget === false, "turning the widget off closes the connection, no retries");
  wd.click("KDE panel widget");
  await until(() => wd.sockets.length === sockets0 + 1 && wd.sockets.at(-1).sent.length, 2000);
  const reopened = wd.sockets.at(-1).sent;
  check(reopened[0]?.type === "song" && reopened[0].lines.length === 5 && reopened[1]?.lines.current?.text === "君の名前を呼んでいた", "turning it back on reconnects and sends the song and the current line straight away");
  const before = wd.sockets.at(-1).sent.length;
  wd.sockets.at(-1).onmessage({ data: '{"app":"furigana-lyrics","v":1,"type":"resend"}' });
  wd.sockets.at(-1).onmessage({ data: "not json" });
  check(wd.sockets.at(-1).sent.length === before + 2, "widget asks for a resend: the song and the current line are sent again; junk ignored");
  wd.sockets.at(-1).widgetQuit();
  await tick(2600);
  check(wd.sockets.length === sockets0 + 2 && wd.sockets.at(-1).sent.length === 2, "widget restarted: reconnects after 2 s and resends");

  // Next track, not Japanese: timing fetched for it, plain lines, no dictionary needed.
  wd.player.lyrics = synced([0, "Hello from the other side"], [3000, "I must have called"]);
  wd.player.progress = 3500;
  wd.player.name = "Another song";
  wd.songchange("spotify:track:other00000000000000000");
  await until(() => last().lines.current?.text === "I must have called", 3000);
  check(wd.lyricsCalls.at(-1).includes("/track/other00000000000000000") && JSON.stringify(last().lines.current.segments) === '[{"text":"I must have called"}]' && last().track.title === "Another song", "next track: its own timing, plain segments");
  const calls = wd.lyricsCalls.length;
  wd.songchange(); // the same track played again
  await until(() => wd.lyricsCalls.length > calls, 2000);
  check(wd.lyricsCalls.length === calls + 1, "replaying a track fetches its timing again (picks up More Lyrics changes)");

  const absent = makeDom(`<div></div>`, { widget: "down", lyrics: WSONG });
  await tick(2600);
  check(absent.sockets.length === 2 && absent.lyricsCalls.length === 0, "widget not running: one retry after 2 s, and no lyrics fetched for it");

  section("timing fetched again when the lyrics view is rendered anew");
  const view = makeDom(SPOTIFY_134(lyricLine("光よ踊れ踊れ虹の華") + lyricLine("君の名前を呼んでいた")), { lyrics: synced([1000, "光よ踊れ踊れ虹の華"], [4000, "君の名前を呼んでいた"]) });
  await until(() => view.lyricsCalls.length === 1 && view.doc.querySelector(".fl-furigana"), 90000);
  await tick(500);
  check(view.lyricsCalls.length === 1, "one timing request while the view stays");
  const holder = view.doc.querySelector(".rzOQhNuCNTsDR8rE8ss1").parentElement;
  holder.innerHTML = lyricLine("光よ踊れ踊れ虹の華") + lyricLine("君の名前を呼んでいた"); // React mounts new line elements
  await until(() => view.lyricsCalls.length === 2, 3000);
  check(view.lyricsCalls.length === 2, "new line elements for the same track: timing fetched again");
  holder.firstElementChild.className += " MZZCOz_ImVH1skMtX3aI"; // only the active-line class changes
  await tick(800);
  check(view.lyricsCalls.length === 2, "the playing line moving doesn't refetch");

  section("Google unavailable");
  const down = makeDom(lyricLine("夢を見ていた"), { google: "fail", settings: { enabled: false, learning: false } });
  await until(() => down.notes.length, 3000);
  down.doc.querySelector("._3s1DGSMxRHUVPuxgkoss").append(" "); // more lyric mutations
  await tick(300);
  check(down.notes.length === 1 && down.notes[0][1] === true && down.googleCalls.length === 1, `one error notice, no retry storm (${JSON.stringify(down.notes[0])})`);
  check(!down.doc.querySelector(".fl-translation") && visible(down.doc.querySelector(".rzOQhNuCNTsDR8rE8ss1")).trim() === "夢を見ていた", "lyrics left intact when translation fails");
  let offset = 0;
  const realNow = down.w.Date.now;
  down.w.Date.now = () => realNow() + offset;
  const nudge = async () => { down.doc.querySelector("._3s1DGSMxRHUVPuxgkoss").append(" "); await tick(300); };
  offset = 61_000; await nudge();
  check(down.googleCalls.length === 2 && down.notes.length === 1, "retried after a minute, no second notice");
  offset = 61_000 + 100_000; await nudge();
  check(down.googleCalls.length === 2, "second failure: waits longer than a minute");
  offset = 61_000 + 121_000; await nudge();
  check(down.googleCalls.length === 3 && down.notes.length === 1, "then retries after two minutes, still one notice");
  offset = 10 * 3600_000; for (let i = 0; i < 6; i++) { offset += 31 * 60_000; await nudge(); }
  check(down.googleCalls.length === 9 && down.notes.length === 1, `waits never exceed 30 minutes (${down.googleCalls.length - 3} retries in 6 × 31 min)`);

  const both = makeDom(lyricLine("夢を見ていた"), { google: "fail" });
  await until(() => both.googleCalls.length >= 2, 90000);
  await tick(500);
  check(both.googleCalls.some((c) => c.sl === "ja") && both.notes.length === 1, `translation and word meanings failing together: one notice (${both.notes.length})`);

  console.log(failures ? `\n${failures} failures` : "\nall passed");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
