const fs = require("fs");
const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "../extension/furiganaLyrics.js"), "utf8");
const core = src.slice(src.indexOf("// #region core"), src.indexOf("// #endregion core"));
const { toSegments, alignReading } = new Function(core + "; return { toSegments, alignReading };")();
const kuromoji = require("kuromoji");
const DICT_PATH = path.join(path.dirname(require.resolve("kuromoji/package.json")), "dict");

const lines = [
  "君の名前を呼んでいた",
  "夢ならばどんなに嬉しかったでしょう",
  "今でもあなたの声を夢にみる",
  "取り消しできない思い出",
  "人々の心に響く歌",
  "一ヶ月後、また会おうね",
  "明日の空は晴れるかな？",
  "I love you 愛してる 3人で",
  "  打ち上げ花火、下から見るか？横から見るか？  ",
  "",
];
kuromoji.builder({ dicPath: DICT_PATH }).build((err, tk) => {
  if (err) throw err;
  let fail = 0;
  for (const line of lines) {
    const segs = toSegments(tk.tokenize(line));
    const rebuilt = segs.map((s) => s.text).join("");
    const ok = rebuilt === line;
    if (!ok) fail++;
    console.log(ok ? "ok  " : "FAIL", segs.map((s) => (s.ruby ? `${s.text}[${s.ruby}]` : s.text)).join(""));
  }
  // direct alignment checks
  const cases = [["食べる", "タベル", "食[た]べる"], ["取り消し", "トリケシ", "取[と]り消[け]し"], ["ヶ月", "カゲツ", "ヶ月[かげつ]"], ["2人", "フタリ", "2人[ふたり]"]];
  for (const [s, r, want] of cases) {
    const got = alignReading(s, r).map((x) => (x.ruby ? `${x.text}[${x.ruby}]` : x.text)).join("");
    if (got !== want) fail++;
    console.log(got === want ? "ok  " : "FAIL", `${s}/${r} -> ${got}`);
  }
  console.log(fail ? `${fail} failures` : "all passed");
  process.exit(fail ? 1 : 0);
});
