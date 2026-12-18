const fs = require("fs"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "../extension/furiganaLyrics.js"), "utf8");
const core = src.slice(src.indexOf("// #region core"), src.indexOf("// #endregion core"));
const { buildUnits: rawBuildUnits, parseGoogle, parseOpenAI, activeLineIndex } = new Function(core + "; return { buildUnits, parseGoogle, parseOpenAI, activeLineIndex };")();
const kuromoji = require("kuromoji");
const DICT_PATH = path.join(path.dirname(require.resolve("kuromoji/package.json")), "dict");
let fail = 0;
const check = (c, m) => { console.log(c ? "ok  " : "FAIL", m); if (!c) fail++; };
const ruby = (u) => u.segments.map((s) => (s.ruby ? `${s.text}[${s.ruby}]` : s.text)).join("");
kuromoji.builder({ dicPath: DICT_PATH }).build((err, tk) => {
  const isGodanVerb = (word) => { const t = tk.tokenize(word); return t.length === 1 && t[0].pos === "動詞" && t[0].basic_form === word && t[0].conjugated_type.startsWith("五段"); };
  const buildUnits = (tokens) => rawBuildUnits(tokens, isGodanVerb);
  const units = (line) => buildUnits(tk.tokenize(line));
  for (const line of ["君の名前を呼んでいた", "一人で泣いた夜", "愛してる", "夢だった", "生きている 忘れちゃう 泣かない 歌いたい", "光よ踊れ踊れ虹の華"]) {
    console.log(`  ${line}`);
    for (const u of units(line)) console.log(`     ${ruby(u).padEnd(10, "　")} ${u.note !== null ? `[${u.note}]` : `lookup ${u.meaningKey}`} — ${u.details}`);
  }
  const by = (line) => Object.fromEntries(units(line).map((u) => [u.surface, u]));
  const a = by("君の名前を呼んでいた");
  check(Object.keys(a).join(" ") === "君 の 名前 を 呼んでいた", "verb and its endings grouped into one unit");
  check(a["呼んでいた"].details === "verb · 呼ぶ · te + -ing + past" && a["呼んでいた"].meaningKey === "呼ぶ" && ruby(a["呼んでいた"]) === "呼[よ]んでいた", "ending chain explained, reading only on the kanji");
  check(a["の"].note === "'s, of" && a["を"].note === "object marker" && a["君"].details === "pronoun", "particles and noun kinds");
  const b = by("一人で泣いた夜");
  check(b["一人"] && ruby(b["一人"]) === "一人[ひとり]" && b["泣いた"].details === "verb · 泣く · past", "一人 as ひとり; 泣いた = past");
  check(by("愛してる")["愛してる"]?.details === "verb · 愛す · -ing", "愛してる = 愛す + -ing");
  check(by("夢だった")["夢だった"]?.details === "noun · is + past", `夢だった = is + past (${by("夢だった")["夢だった"]?.details})`);
  check(by("光よ")["光"]?.details === "noun", "dictionary form not repeated when it's the word itself");
  const c = by("生きている 忘れちゃう 泣かない 歌いたい");
  check(c["生きている"]?.details.endsWith("te + -ing") && c["忘れちゃう"]?.details.endsWith("completely") && c["泣かない"]?.details.endsWith("not") && c["歌いたい"]?.details.endsWith("want to"), "te-iru, chau, nai, tai");
  const cmd = (line, word) => by(line)[word]?.details;
  check(cmd("光よ踊れ踊れ虹の華", "踊れ") === "verb · 踊る · imperative" && by("光よ踊れ踊れ虹の華")["踊れ"].meaningKey === "踊る", `踊れ read as the command "dance!" (${cmd("光よ踊れ踊れ虹の華", "踊れ")})`);
  check(cmd("前を向け", "向け") === "verb · 向く · imperative" && cmd("泣け 笑え", "泣け") === "verb · 泣く · imperative" && cmd("走れ、もっと遠くへ", "走れ") === "verb · 走る · imperative", "向け, 泣け, 走れ are commands too");
  check(cmd("もう踊れない", "踊れない") === "verb · 踊れる · not" && cmd("夢を見せて", "見せて") === "verb · 見せる · te", "with an ending after it, the stem stays as it is (踊れない = can't dance)");
  const passive = by("部屋に閉じ込められた")["閉じ込められた"]?.details, causative = by("弟を行かせる")["行かせる"]?.details;
  check(passive === "verb · 閉じ込める · passive / can + past" && causative === "verb · 行く · make / let", `passive and causative are endings, not words of their own (${passive}; ${causative})`);
  check(by("晴れの日に")["晴れ"]?.details !== "verb · 晴る · imperative" && by("食べ物")["食べ物"] !== undefined, "lookalikes untouched (晴れ, 食べ物)");
  const g = parseGoogle([[["Light, dance", "光よ踊れ", null], ["\nforever", "\nいつまでも", null]], null, "ja"]);
  check(g.text === "Light, dance\nforever" && g.lang === "ja", "Google response parsed");

  // OpenAI Responses API answers
  const msg = (text) => ({ type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] });
  check(JSON.stringify(parseOpenAI({ status: "completed", output: [{ type: "reasoning", summary: [] }, msg('{"items": [" light ", "dance"]}')] })) === '["light","dance"]', "OpenAI: items read from the message, reasoning item skipped, trimmed");
  check(JSON.stringify(parseOpenAI({ status: "completed", output: [], output_text: '{"items":["a"]}' })) === '["a"]', "OpenAI: top-level output_text accepted too");
  check(parseOpenAI({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [msg('{"items": ["a", "b')] }) === null, "OpenAI: cut-short answer -> null (asked again in smaller batches)");
  check(parseOpenAI({ status: "completed", output: [msg("not json")] }) === null && parseOpenAI({ output: [msg('{"other": 1}')] }) === null && parseOpenAI(null) === null, "OpenAI: malformed answers -> null");
  let refused = "";
  try { parseOpenAI({ status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "I can't help with that." }] }] }); } catch (e) { refused = e.message; }
  check(refused === "OpenAI declined: I can't help with that.", "OpenAI: refusal reported as an error");
  check(JSON.stringify(parseOpenAI({ output: [msg('{"items": ["a", 3, null]}')] })) === '["a","",""]', "OpenAI: non-string entries become empty");

  // active line: Spotify's timing mapped onto the lines on screen
  const timing = [{ start: 0, text: "" }, { start: 1000, text: "君の名前" }, { start: 3000, text: "ラララ" }, { start: 5000, text: "♪" }, { start: 7000, text: "ラララ" }, { start: 9000, text: "夢を見た" }];
  const screen = ["君の名前", "ラララ", "♪", "ラララ", "夢を見た"]; // Spotify doesn't render the empty first line
  check(activeLineIndex(timing, screen, 500) === -1, "before the first sung line: none");
  check(activeLineIndex(timing, screen, 1500) === 0, "first line");
  check(activeLineIndex(timing, screen, 3500) === 1 && activeLineIndex(timing, screen, 7500) === 3, "repeated chorus lines map to the right copy");
  check(activeLineIndex(timing, screen, 5500) === -1, "instrumental break: none");
  check(activeLineIndex(timing, screen, 99999) === 4, "last line");
  check(activeLineIndex([{ start: 0, text: "kimi no namae" }, { start: 2000, text: "yume" }], ["君の名前", "夢"], 2500) === 1, "text differs but counts agree: by position");
  check(activeLineIndex([{ start: 0, text: "a" }, { start: 2000, text: "b" }], ["x"], 2500) === -1, "no match and counts differ: none");
  console.log(fail ? `${fail} failures` : "all passed");
  process.exit(fail ? 1 : 0);
});
