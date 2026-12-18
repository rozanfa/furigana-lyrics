// NAME: Furigana Lyrics
// DESCRIPTION: Furigana, translations (Google, or OpenAI with your API key) and a word-by-word learning mode for Spotify's own lyrics view, plus the line being sung for a KDE Plasma panel widget.
// VERSION: 2.4.0

(function furiganaLyrics() {
	"use strict";

	// #region core
	const KANJI_CLASS = "\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF\\u{20000}-\\u{2FA1F}々〆〇ヶ";
	const KANA_CLASS = "\\u3041-\\u3096\\u30A1-\\u30FA\\uFF66-\\uFF9D";
	const KANJI_RE = new RegExp(`[${KANJI_CLASS}]`, "u");
	const KANJI_SPLIT_RE = new RegExp(`([${KANJI_CLASS}]+)`, "u");
	const KANA_RE = new RegExp(`[${KANA_CLASS}]`, "u");
	const JAPANESE_RE = new RegExp(`[${KANJI_CLASS}${KANA_CLASS}]`, "u");
	const LETTER_RE = /\p{L}/u;

	const toHiragana = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
	const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

	/**
	 * Split one token into [{ text, ruby? }] so the reading sits only over the kanji,
	 * e.g. 食べる/タベル -> 食(た) べる. Falls back to the whole reading over the whole token.
	 */
	function alignReading(surface, reading) {
		const kana = toHiragana(reading);
		const parts = surface.split(KANJI_SPLIT_RE).filter(Boolean);
		const pattern = parts.map((p) => (KANJI_RE.test(p) ? "(.+?)" : escapeRegExp(toHiragana(p)))).join("");
		const match = new RegExp(`^${pattern}$`, "u").exec(kana);
		if (!match) return [{ text: surface, ruby: kana }];
		let group = 1;
		return parts.map((p) => (KANJI_RE.test(p) ? { text: p, ruby: match[group++] } : { text: p }));
	}

	/** Fix dictionary readings that are frequent in lyrics but wrong in IPADIC. */
	function fixReadings(tokens) {
		const fixed = [];
		for (let i = 0; i < tokens.length; i++) {
			const token = tokens[i];
			const next = tokens[i + 1];
			const surface = token.surface_form;
			if (
				(surface === "一" || surface === "二") &&
				next?.surface_form === "人" &&
				next.pos_detail_2 === "助数詞" &&
				tokens[i - 1]?.pos_detail_1 !== "数"
			) {
				// 一人/二人 are split as 一+人 (いち+にん); they're ひとり/ふたり (but not in 十一人).
				const word = `${surface}人`;
				fixed.push({ surface_form: word, basic_form: word, pos: "名詞", pos_detail_1: "一般", reading: surface === "一" ? "ヒトリ" : "フタリ" });
				i++;
			} else if (surface === "愛し" && token.pos === "形容詞" && next?.surface_form.startsWith("て")) {
				fixed.push({ ...token, pos: "動詞", pos_detail_1: "自立", basic_form: "愛す", conjugated_form: "連用形", reading: "アイシ" }); // 愛してる read as いとし
			} else if (surface === "傍" || (surface === "側" && token.pos_detail_1 === "一般")) {
				fixed.push({ ...token, reading: "ソバ" }); // 君の傍に / 君の側に; 向こう側 is a suffix and stays がわ
			} else {
				fixed.push(token);
			}
		}
		return fixed;
	}

	/** [{ text, ruby? }] for one token: readings over its kanji, if it has any. */
	const tokenSegments = (token) =>
		KANJI_RE.test(token.surface_form) && token.reading && token.reading !== "*" ? alignReading(token.surface_form, token.reading) : [{ text: token.surface_form }];

	/** Concatenate segment lists, merging neighbouring plain text. */
	function joinSegments(lists) {
		const segments = [];
		for (const segment of lists.flat()) {
			const last = segments[segments.length - 1];
			if (!segment.ruby && last && !last.ruby) last.text += segment.text;
			else segments.push({ ...segment });
		}
		return segments;
	}

	/** Turn kuromoji tokens into [{ text, ruby? }] for a whole line. */
	const toSegments = (tokens) => joinSegments(fixReadings(tokens).map(tokenSegments));

	// Learning mode explains grammar words itself: machine translation of は or てる on their own is useless.
	const PARTICLES = {
		は: "topic marker", が: "subject marker; but", を: "object marker", に: "to, at, in", へ: "toward", で: "at, by, with",
		と: "and, with; (quote)", の: "'s, of", も: "also, even", から: "from; because", まで: "until, as far as", より: "than; from",
		や: "and (among others)", か: "(question); or", ね: "right? (seeks agreement)", よ: "(emphasis)", な: "(emphasis); don't",
		ば: "if", けど: "but", けれど: "but", のに: "even though", ので: "because", ながら: "while", たり: "things like",
		だけ: "only", しか: "only (with a negative)", ばかり: "just, nothing but", さえ: "even", こそ: "precisely",
		って: "(quote); as for", ぞ: "(strong emphasis)", ぜ: "(casual emphasis)", わ: "(soft emphasis)", かな: "I wonder",
		なら: "if (that's so)", さ: "(casual emphasis)", し: "and (listing reasons)", ても: "even if", でも: "even; but",
		ほど: "to the extent", くらい: "about, at least", など: "and so on", ずつ: "each",
	};
	// Endings, for words on their own and in a chain after a verb (呼んでいた: te + -ing + past).
	const ENDINGS = {
		た: "past", だ: "is", です: "is (polite)", ます: "polite", ない: "not", ぬ: "not", ん: "not", たい: "want to",
		れる: "passive / can", られる: "passive / can", せる: "make / let", させる: "make / let", う: "let's / will",
		よう: "let's / will", まい: "won't", らしい: "seems", そうだ: "looks like", ようだ: "seems", べし: "should",
		たがる: "wants to", いる: "-ing", てる: "-ing", でる: "-ing", ある: "has been done", しまう: "completely",
		ちゃう: "completely", じゃう: "completely", おく: "in advance", とく: "in advance", みる: "try", くる: "come to",
		いく: "go on", くれる: "for me", あげる: "for someone", もらう: "have it done", ください: "please",
	};
	const POS_LABELS = {
		名詞: "noun", 動詞: "verb", 形容詞: "i-adjective", 副詞: "adverb", 助詞: "particle", 助動詞: "ending",
		連体詞: "pre-noun adjective", 接続詞: "conjunction", 感動詞: "interjection", 接頭詞: "prefix", フィラー: "filler",
	};
	const NOUN_KINDS = { 代名詞: "pronoun", 固有名詞: "proper noun", 数: "number", 形容動詞語幹: "na-adjective", 接尾: "suffix" };
	const FORMS = {
		命令ｅ: "imperative", 命令ｒｏ: "imperative", 命令ｙｏ: "imperative", 命令ｉ: "imperative",
		連用形: "stem form", 連用タ接続: "te/ta form", 連用テ接続: "te form", 未然形: "negative stem",
		未然ウ接続: "volitional stem", 仮定形: "conditional", 仮定縮約１: "conditional", 体言接続: "attributive",
	};

	const lemmaOf = (token) => (token.basic_form && token.basic_form !== "*" ? token.basic_form : token.surface_form);
	const isTeOrBa = (token) => token.pos === "助詞" && token.pos_detail_1 === "接続助詞" && ["て", "で", "ば"].includes(token.surface_form);
	// 助動詞, helper verbs (いる in 呼んでいる), and suffix verbs: passive and causative (閉じ込め+られ+た, 行か+せる).
	const isEnding = (token) => token.pos === "助動詞" || (token.pos === "動詞" && (token.pos_detail_1 === "非自立" || token.pos_detail_1 === "接尾")) || isTeOrBa(token);

	/**
	 * One token on its own: { label, lemma, form, note, meaningKey, properNoun }, or null for punctuation,
	 * spaces and non-Japanese words. `note` is a built-in explanation for grammar words; content words
	 * have `meaningKey`, the dictionary form to look up instead.
	 */
	function describeToken(token) {
		const { surface_form: surface, pos, pos_detail_1: kind, conjugated_form: form } = token;
		if (!JAPANESE_RE.test(surface) || pos === "記号") return null;
		const lemma = lemmaOf(token);
		const helper = pos === "動詞" && kind === "非自立";
		let note = null;
		if (pos === "助詞") note = isTeOrBa(token) && surface !== "ば" ? "te form: and, then" : PARTICLES[surface] ?? "";
		else if (pos === "助動詞") note = ENDINGS[lemma] ?? "";
		else if (helper && ENDINGS[lemma]) note = ENDINGS[lemma];
		return {
			label: pos === "名詞" ? NOUN_KINDS[kind] ?? "noun" : helper ? "helper verb" : POS_LABELS[pos] ?? "word",
			lemma,
			form: (pos === "動詞" || pos === "形容詞") && FORMS[form] ? FORMS[form] : "",
			note,
			meaningKey: note === null && kind !== "数" ? lemma : null,
			properNoun: kind === "固有名詞",
		};
	}

	function endingNote(token, previous) {
		if (token.pos === "助詞") return token.surface_form === "ば" ? "if" : "te";
		const lemma = lemmaOf(token);
		if (lemma === "だ" && previous?.conjugated_form === "連用タ接続") return "past"; // 読んだ
		return ENDINGS[lemma] ?? lemma;
	}

	const E_TO_U = { え: "う", け: "く", げ: "ぐ", せ: "す", て: "つ", ね: "ぬ", べ: "ぶ", め: "む", れ: "る" };

	/**
	 * Lyrics are full of commands (踊れ "dance!", 届け "reach!") that IPADIC reads as the stem of a
	 * 一段 verb (踊れる "can dance"). With no ending after it, read such a stem as the command of the
	 * matching 五段 verb, if `isGodanVerb` says that verb exists (晴れ and 食べ have none).
	 */
	function fixCommands(tokens, isGodanVerb) {
		return tokens.map((token, i) => {
			const base = token.basic_form ?? "";
			const godan = base.slice(0, -2) + (E_TO_U[base.at(-2)] ?? "");
			const bareStem = token.pos === "動詞" && token.conjugated_type === "一段" && token.conjugated_form === "連用形" && !(tokens[i + 1] && isEnding(tokens[i + 1]));
			return bareStem && base.endsWith("る") && E_TO_U[base.at(-2)] && isGodanVerb(godan) ? { ...token, basic_form: godan, conjugated_form: "命令ｅ" } : token;
		});
	}

	/**
	 * Group a line into the units a learner reads: a content word with the endings that follow it
	 * (呼ん+で+い+た -> 呼んでいた: verb · 呼ぶ · te + -ing + past), everything else on its own.
	 * Each unit: { surface, segments, details, note, meaningKey, properNoun }.
	 */
	function buildUnits(rawTokens, isGodanVerb = () => false) {
		const tokens = fixCommands(fixReadings(rawTokens), isGodanVerb);
		const units = [];
		for (let i = 0; i < tokens.length; i++) {
			const head = describeToken(tokens[i]);
			if (!head) continue;
			const parts = [tokens[i]];
			const endings = [];
			if (head.note === null) {
				while (tokens[i + 1] && isEnding(tokens[i + 1])) {
					endings.push(endingNote(tokens[i + 1], tokens[i]));
					parts.push(tokens[++i]);
				}
			}
			const surface = parts.map((t) => t.surface_form).join("");
			const details = [head.label];
			if (head.lemma !== parts[0].surface_form) details.push(head.lemma); // 呼ん -> 呼ぶ
			if (endings.length) details.push(endings.join(" + "));
			else if (head.form) details.push(head.form);
			units.push({
				surface,
				segments: joinSegments(parts.map(tokenSegments)),
				details: details.join(" · "),
				note: head.note,
				meaningKey: head.meaningKey,
				properNoun: head.properNoun,
			});
		}
		return units;
	}

	/** Join the sentences of a translate_a/single response. */
	function parseGoogle(data) {
		return { text: (data?.[0] ?? []).map((part) => part?.[0] ?? "").join(""), lang: data?.[2] ?? "" };
	}

	/**
	 * The `items` array of a Responses API answer made with the ITEMS_SCHEMA format; null when the
	 * answer was cut short (the caller then asks again in smaller batches). Throws on a refusal.
	 */
	function parseOpenAI(data) {
		if (data?.status === "incomplete") return null;
		let text = "";
		for (const item of data?.output ?? []) {
			if (item?.type !== "message") continue; // reasoning items carry no answer
			for (const part of item.content ?? []) {
				if (part?.type === "refusal") throw new Error(`OpenAI declined: ${part.refusal}`);
				if (part?.type === "output_text") text += part.text;
			}
		}
		if (!text && typeof data?.output_text === "string") text = data.output_text;
		let items;
		try {
			items = JSON.parse(text).items;
		} catch {
			return null;
		}
		return Array.isArray(items) ? items.map((x) => (typeof x === "string" ? x.trim() : "")) : null;
	}

	const normalizeLine = (s) => s.replace(/\s+/g, " ").trim();

	/** Index of the line in `timing` that has started by `progress` (ms), or -1 before the first. */
	function timingIndex(timing, progress) {
		let k = -1;
		while (k + 1 < timing.length && timing[k + 1].start <= progress) k++;
		return k;
	}

	/**
	 * The lyric line being sung: the index into `timing` ([{ start, text }], Spotify's synced lyrics),
	 * mapped onto the line elements on screen by matching text, counting repeats (choruses) in order.
	 * `texts` are the on-screen lines' texts. Returns an index into `texts`, or -1.
	 */
	function activeLineIndex(timing, texts, progress) {
		const k = timingIndex(timing, progress);
		if (k < 0) return -1;
		const wanted = normalizeLine(timing[k].text);
		if (!LETTER_RE.test(wanted)) return -1; // instrumental break
		const repeat = timing.slice(0, k).filter((line) => normalizeLine(line.text) === wanted).length;
		const onScreen = texts.map(normalizeLine);
		let seen = 0;
		for (let i = 0; i < onScreen.length; i++) {
			if (onScreen[i] === wanted && seen++ === repeat) return i;
		}
		// Text differs (romanised display, say): fall back to position when the line counts agree.
		return onScreen.length === timing.length ? k : -1;
	}
	// #endregion core

	const PREFIX = "furigana-lyrics:";
	const KUROMOJI_SRC = "https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/build/kuromoji.js";
	const KUROMOJI_SRI = "sha384-LCHxvFGxgpk9Bl+0+OaV6Rf24HQamJPrNHIo6VGkXkVgGWRvl68eqUwCW5PWqfwh";
	const DICT_PATH = "https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/dict/";
	const GOOGLE_URL = "https://translate.googleapis.com/translate_a/single";
	const OPENAI_URL = "https://api.openai.com/v1/responses";
	const OPENAI_MODEL = "gpt-6-luna";
	const KEY_STORAGE = `${PREFIX}openai-key`; // stored on its own, not inside the settings JSON
	const ITEMS_SCHEMA = {
		type: "object",
		properties: { items: { type: "array", items: { type: "string" } } },
		required: ["items"],
		additionalProperties: false,
	};
	const PROMPTS = {
		translation:
			"You translate song lyrics into {language}. The input is a JSON array of lyric lines from one song, in order. " +
			'Reply with {"items": [...]} holding exactly one string per input line, in the same order. ' +
			"Translate each line naturally, the way a lyrics translator would, using the other lines for context, but never merge, split or skip lines. " +
			"Keep names as they are. If a line is already in {language}, give an empty string for it. " +
			"Give only the translation: no notes, quotation marks or romanization.",
		meaning:
			"You are a Japanese dictionary for {language} speakers. The input is a JSON array of Japanese words in dictionary form, taken from song lyrics. " +
			'Reply with {"items": [...]} holding exactly one string per input word, in the same order: ' +
			"the word's most common meaning in {language}, as a short dictionary gloss of one to four words.",
	};
	const LYRICS_URL = "https://spclient.wg.spotify.com/color-lyrics/v2/track/";
	const ENGLISH = "en";

	// Lyric lines in Spotify's lyrics view, fullscreen lyrics and the Now Playing sidebar card.
	// Spicetify gives older Spotify builds readable class names. Newer builds keep hashed names, which
	// change between Spotify versions: after an update, find the new line class in DevTools and add it here.
	const LINE_SELECTOR = [
		".lyrics-lyricsContent-lyric",
		"[data-testid='lyrics-line']",
		"[data-testid='fullscreen-lyric']",
		".rzOQhNuCNTsDR8rE8ss1", // lyric line, Spotify 1.3.4
	].join(",");
	// Lyrics areas whose lines aren't known: furigana only.
	const AREA_SELECTOR = ".main-nowPlayingView-lyricsContent";
	const ROOT_SELECTOR = `${LINE_SELECTOR},${AREA_SELECTOR}`;
	// The right sidebar's lyrics preview: no learning mode there.
	const SIDEBAR_SELECTOR = [
		".Root__right-sidebar",
		"#Desktop_PanelContainer_Id",
		"aside.NowPlayingView",
		"[data-testid='NPV_Panel_OpenDiv']",
		"[data-testid='lyrics-npv-section']",
		".main-nowPlayingView-section",
	].join(",");
	// Never touch other lyrics extensions (Spicy Lyrics' page and its sidebar card).
	const OTHER_EXTENSIONS = "#SpicyLyricsPage, #SpicyLyricsNPVCard";
	const OURS = ".fl-furigana, .fl-translation, .fl-learn";
	const SKIP_SELECTOR = [
		`${OURS}, rt, rp, script, style`,
		".lyrics-lyricsContent-provider, .lyrics-lyricsContent-description",
		OTHER_EXTENSIONS,
	].join(",");
	const SIZES = { Small: "0.4em", Medium: "0.5em", Large: "0.6em" };

	// `enabled` is furigana (its name predates the other features).
	const settings = { enabled: true, size: "Medium", translate: true, target: "", learning: true, widget: true };
	const wraps = new WeakMap(); // our <span> -> { source: the emptied lyric Text node, text: its original value }
	const tokenCache = new Map(); // line text -> kuromoji tokens
	const timings = new Map(); // track URI -> { value: [{ start, text }], or null (unsynced or unavailable), or undefined (loading) }
	const inFlight = new Set();
	const blockedUntil = { translation: 0, meaning: 0 };
	const failures = { translation: 0, meaning: 0 }; // failed requests in a row
	let outageNoticed = false; // one notice per outage, not one per retry
	let translations = null; // `${target}\u0001${line}` -> translation, "" when there's nothing to show
	let meanings = null; // `${target}\u0001${word}` -> meaning
	let japaneseLyrics = false;
	let tokenizer = null;
	let loading = null;
	let retryAt = 0;
	let learnBox = null; // the breakdown under the line being sung
	let followed = null; // track and timing index learnBox was last placed for; null = check again
	let lastMainLine = null; // first line element of the lyrics view, to notice when the lyrics are rendered anew
	let lastMainTrack = "";
	let lastTimingReset = 0;
	let popup = null; // the breakdown for a hovered line, when the song has no timing
	let popupLine = null;
	let hideTimer = 0;

	function init() {
		if (!globalThis.Spicetify?.Menu || !Spicetify.LocalStorage || !Spicetify.Player || !document.body) {
			setTimeout(init, 300);
			return;
		}
		try {
			Object.assign(settings, JSON.parse(Spicetify.LocalStorage.get(`${PREFIX}settings`)));
		} catch {}
		if (!(settings.size in SIZES)) settings.size = "Medium";
		if (!settings.target) settings.target = spotifyLanguage();
		translations = createStore("translations", 5000);
		meanings = createStore("meanings", 8000);

		const style = document.createElement("style");
		style.id = "furigana-lyrics-style";
		style.textContent = STYLE;
		document.head.append(style);
		applySize();
		registerMenu();
		setUpLearning();
		setUpWidget();
		// Fetch the timing again for every play: More Lyrics' version or timing changes then apply on replays.
		Spicetify.Player.addEventListener("songchange", () => timings.delete(currentTrack()));

		new MutationObserver((mutations) => {
			if (mutations.some(touchesLyrics)) run();
		}).observe(document.body, { childList: true, subtree: true, characterData: true });
		// Extensions show and hide native lyrics with body classes (Spicy Lyrics: SpicyLyrics_NPVCardEnabled).
		new MutationObserver(() => run()).observe(document.body, { attributes: true, attributeFilter: ["class"] });
		run();
	}

	const STYLE = `
.fl-furigana ruby { ruby-position: over; }
.fl-furigana rt {
	font-size: var(--fl-rt-size, 0.5em);
	font-weight: inherit;
	line-height: 1.1;
	letter-spacing: 0;
	text-transform: none;
	user-select: none;
}
.fl-translation {
	display: block;
	width: 100%;
	margin-top: 0.2em;
	font-size: 0.55em;
	font-weight: 500;
	line-height: 1.3;
	letter-spacing: 0;
	opacity: 0.75;
	white-space: normal;
}
.fl-learn, #fl-learn-popup {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-start;
	gap: 6px 4px;
	font-size: 13px;
	font-weight: 500;
	line-height: 1.3;
	letter-spacing: 0;
	text-align: center;
	text-transform: none;
	white-space: normal;
}
.fl-learn {
	width: fit-content;
	max-width: 100%;
	margin: 12px 0 6px;
	padding: 8px;
	border-radius: 14px;
	background: color-mix(in srgb, currentColor 7%, transparent);
	box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 12%, transparent);
	cursor: default;
	animation: fl-learn-in 0.2s ease-out;
}
@keyframes fl-learn-in { from { opacity: 0; transform: translateY(-4px); } }
#fl-learn-popup {
	position: fixed;
	z-index: 10000;
	max-width: min(720px, calc(100vw - 24px));
	padding: 10px;
	border-radius: 14px;
	background: rgba(18, 18, 18, 0.95);
	box-shadow: 0 8px 28px rgba(0, 0, 0, 0.55);
	color: #fff;
	pointer-events: none;
}
#fl-learn-popup[hidden] { display: none; }
.fl-unit {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 2px;
	min-width: 3em;
	padding: 6px 10px;
	border-radius: 10px;
}
.fl-unit:not(.fl-unit-grammar) { background: color-mix(in srgb, currentColor 8%, transparent); }
.fl-unit-text { font-size: 20px; font-weight: 700; line-height: 1.5; }
.fl-unit-text rt { font-size: 0.5em; font-weight: 500; opacity: 0.85; }
.fl-unit-grammar .fl-unit-text { font-weight: 500; opacity: 0.75; }
.fl-unit-meaning { max-width: 14em; font-weight: 600; }
.fl-unit-grammar .fl-unit-meaning { font-weight: 500; opacity: 0.85; }
.fl-unit-meta { font-size: 11px; opacity: 0.65; }
.fl-key-dialog { display: flex; flex-direction: column; gap: 12px; max-width: 460px; font-size: 14px; line-height: 1.45; }
.fl-key-dialog p { margin: 0; }
.fl-key-status { opacity: 0.7; }
.fl-key-dialog input {
	padding: 10px 12px;
	border: 1px solid rgba(255, 255, 255, 0.2);
	border-radius: 6px;
	background: rgba(255, 255, 255, 0.07);
	color: inherit;
	font: inherit;
}
.fl-key-dialog input:focus { outline: none; border-color: rgba(255, 255, 255, 0.6); }
.fl-key-buttons { display: flex; gap: 8px; justify-content: flex-end; }
.fl-key-buttons button {
	padding: 8px 18px;
	border: 1px solid rgba(255, 255, 255, 0.35);
	border-radius: 999px;
	background: transparent;
	color: inherit;
	font: inherit;
	font-weight: 700;
	cursor: pointer;
}
.fl-key-buttons .fl-key-save { border-color: transparent; background: #fff; color: #000; }`;

	function spotifyLanguage() {
		const locale = (Spicetify.Locale?.getLocale?.() || navigator.language || ENGLISH).toLowerCase();
		if (locale.startsWith("zh")) return /tw|hk|hant/.test(locale) ? "zh-TW" : "zh-CN";
		const base = locale.split(/[-_]/)[0];
		return base === "ja" ? ENGLISH : base;
	}

	function languageName(code) {
		try {
			return new Intl.DisplayNames([ENGLISH], { type: "language" }).of(code) ?? code;
		} catch {
			return code;
		}
	}

	/** An LRU map kept in localStorage, so translations survive restarts on this device. */
	function createStore(name, limit) {
		const key = `${PREFIX}${name}`;
		let map;
		try {
			map = new Map(JSON.parse(Spicetify.LocalStorage.get(key)) ?? []);
		} catch {
			map = new Map();
		}
		let timer = 0;
		const save = () => {
			timer = 0;
			for (let attempt = 0; attempt < 3; attempt++) {
				try {
					Spicetify.LocalStorage.set(key, JSON.stringify([...map]));
					return;
				} catch {
					// Storage full: forget the older half and try again.
					map = new Map([...map].slice(Math.floor(map.size / 2)));
				}
			}
		};
		return {
			get(k) {
				const value = map.get(k);
				if (value !== undefined) {
					map.delete(k);
					map.set(k, value);
				}
				return value;
			},
			set(k, value) {
				map.delete(k);
				map.set(k, value);
				while (map.size > limit) map.delete(map.keys().next().value);
				timer ||= setTimeout(save, 1000);
			},
			clear() {
				map.clear();
				Spicetify.LocalStorage.remove(key);
			},
		};
	}

	const cacheKey = (item) => `${settings.target}\u0001${item}`;
	const openaiKey = () => Spicetify.LocalStorage.get(KEY_STORAGE) ?? "";

	function saveSettings() {
		Spicetify.LocalStorage.set(`${PREFIX}settings`, JSON.stringify(settings));
	}

	function applySize() {
		document.documentElement.style.setProperty("--fl-rt-size", SIZES[settings.size]);
	}

	function registerMenu() {
		const toggle = (name, key, after) =>
			new Spicetify.Menu.Item(name, settings[key], (item) => {
				settings[key] = !settings[key];
				item.setState(settings[key]);
				saveSettings();
				after();
			});
		const choices = (key, options, label, after) => {
			const items = options.map(
				(value) =>
					new Spicetify.Menu.Item(label(value), settings[key] === value, () => {
						settings[key] = value;
						items.forEach((item, i) => item.setState(options[i] === value));
						saveSettings();
						after();
					})
			);
			return items;
		};
		const resetTranslations = () => {
			document.querySelectorAll(".fl-translation").forEach((el) => el.remove());
			refreshLearning();
			run();
		};

		new Spicetify.Menu.SubMenu("Furigana & translation", [
			toggle("Furigana", "enabled", () => (settings.enabled ? run() : restoreAll())),
			...choices("size", Object.keys(SIZES), (size) => `Furigana size: ${size}`, applySize),
			toggle("Translation", "translate", resetTranslations),
			...choices("target", [...new Set([spotifyLanguage(), ENGLISH, settings.target])], (code) => `Translate to ${languageName(code)}`, resetTranslations),
			toggle("Learning mode", "learning", () => {
				refreshLearning();
				run();
			}),
			toggle("KDE panel widget", "widget", () => (settings.widget ? connectWidget() : disconnectWidget())),
			new Spicetify.Menu.Item("OpenAI API key…", Boolean(openaiKey()), openKeyDialog),
			new Spicetify.Menu.Item("Clear translation cache", false, () => {
				translations.clear();
				meanings.clear();
				Spicetify.showNotification("Furigana lyrics: translation cache cleared");
				resetTranslations();
			}),
		]).register();
	}

	function touchesLyrics(mutation) {
		const target = mutation.target.nodeType === Node.ELEMENT_NODE ? mutation.target : mutation.target.parentElement;
		if (target?.closest(ROOT_SELECTOR)) return true;
		for (const node of mutation.addedNodes) {
			if (node.nodeType === Node.ELEMENT_NODE && (node.matches(ROOT_SELECTOR) || node.querySelector(ROOT_SELECTOR))) return true;
		}
		return false;
	}

	const eligible = (el) => isShown(el) && !el.closest(OTHER_EXTENSIONS);

	/** Visible lyric lines, outermost only (a matched line can sit inside another). */
	const visibleLines = () => [...document.querySelectorAll(LINE_SELECTOR)].filter((el) => eligible(el) && !el.parentElement?.closest(LINE_SELECTOR));

	/**
	 * Spotify's lyrics are rendered by React, so its Text nodes are never removed or replaced.
	 * Each one is emptied and our ruby markup goes in a sibling <span> just before it. If React
	 * later rewrites or removes the Text node, dropStaleWraps() discards the span and the line is redone.
	 * Translations and the learning breakdown are elements appended to a line.
	 */
	function run() {
		followed = null; // the lyrics changed: place the breakdown again
		dropStaleWraps();
		if (popupLine && !popupLine.isConnected) hidePopup();
		// Hidden lyrics are skipped: Spicy Lyrics hides Spotify's sidebar lyrics while its own card is on.
		const lines = visibleLines();
		// The lyrics view was rendered anew for the same track (reopened, or More Lyrics swapped the lyrics or
		// their timing): fetch the timing again instead of trusting the cached one.
		const firstMain = lines.find((line) => !line.closest(SIDEBAR_SELECTOR));
		if (firstMain && firstMain !== lastMainLine) {
			const uri = currentTrack();
			if (lastMainLine && uri === lastMainTrack && Date.now() - lastTimingReset > 5000) {
				timings.delete(uri);
				lastTimingReset = Date.now();
			}
			lastMainLine = firstMain;
			lastMainTrack = uri;
		}
		const roots = [...lines, ...[...document.querySelectorAll(AREA_SELECTOR)].filter(eligible)];
		// Kanji alone could be Chinese; furigana and word breakdowns only when the lyrics also contain kana.
		japaneseLyrics = roots.some((root) => KANA_RE.test(originalText(root)));
		if (!roots.length) return;

		const untranslated = lines.map(showTranslation).filter(Boolean);
		if (untranslated.length) requestMissing("translation", translations, untranslated, "auto");

		if (!(settings.enabled || settings.learning) || !japaneseLyrics) return;
		if (!tokenizer) {
			loadTokenizer();
			return;
		}
		if (settings.enabled) {
			for (const node of new Set(roots.flatMap(kanjiTextNodes))) annotate(node);
		}
		if (settings.learning) {
			const keys = lines.flatMap((line) => unitsFor(originalText(line).trim())).map((unit) => unit.meaningKey);
			requestMissing("meaning", meanings, keys.filter((k) => k && meanings.get(cacheKey(k)) === undefined), "ja");
			timingFor(currentTrack()); // start fetching the song's timing
		}
	}

	function isShown(el) {
		return el.checkVisibility ? el.checkVisibility() : el.getClientRects().length > 0;
	}

	/** The line's own text: what Spotify rendered, without our readings, translation or breakdown. */
	function originalText(el) {
		const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
			acceptNode: (node) => (node.parentElement?.closest("rt, rp, .fl-translation, .fl-learn") ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT),
		});
		let text = "";
		while (walker.nextNode()) text += walker.currentNode.nodeValue;
		return text;
	}

	/** Show the cached translation under a line. Returns the line's text when it still needs translating. */
	function showTranslation(line) {
		const source = originalText(line).trim();
		const wanted = settings.translate && LETTER_RE.test(source);
		const value = wanted ? translations.get(cacheKey(source)) : "";
		let el = line.querySelector(":scope > .fl-translation");
		if (!value) {
			el?.remove();
			return wanted && value === undefined ? source : null;
		}
		if (!el) {
			el = document.createElement("div");
			el.className = "fl-translation";
			line.insertBefore(el, line.querySelector(":scope > .fl-learn")); // translation first, breakdown below it
		}
		if (el.textContent !== value) el.textContent = value;
		return null;
	}

	function kanjiTextNodes(root) {
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
			acceptNode: (node) =>
				KANJI_RE.test(node.nodeValue) && !node.parentElement?.closest(SKIP_SELECTOR) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
		});
		const nodes = [];
		while (walker.nextNode()) nodes.push(walker.currentNode);
		return nodes;
	}

	function tokensFor(text) {
		let tokens = tokenCache.get(text);
		if (!tokens) {
			if (tokenCache.size > 5000) tokenCache.clear();
			tokens = tokenizer.tokenize(text);
			tokenCache.set(text, tokens);
		}
		return tokens;
	}

	const unitsFor = (text) => (JAPANESE_RE.test(text) ? buildUnits(tokensFor(text), isGodanVerb) : []);

	const godanVerbs = new Map();
	/** Whether `word` is a modern 五段 verb in the dictionary (踊る yes; 晴る, 食ぶ no). */
	function isGodanVerb(word) {
		if (!godanVerbs.has(word)) {
			const tokens = tokenizer.tokenize(word);
			godanVerbs.set(word, tokens.length === 1 && tokens[0].pos === "動詞" && tokens[0].basic_form === word && tokens[0].conjugated_type.startsWith("五段"));
		}
		return godanVerbs.get(word);
	}

	function appendRuby(parent, segments) {
		for (const { text, ruby } of segments) {
			if (!ruby) {
				parent.append(text);
				continue;
			}
			const rubyEl = document.createElement("ruby");
			const open = document.createElement("rp");
			const rt = document.createElement("rt");
			const close = document.createElement("rp");
			open.textContent = "(";
			rt.textContent = ruby;
			close.textContent = ")";
			rubyEl.append(text, open, rt, close);
			parent.append(rubyEl);
		}
	}

	function annotate(source) {
		const text = source.nodeValue;
		const segments = toSegments(tokensFor(text));
		if (!segments.some((segment) => segment.ruby)) return;
		const wrap = document.createElement("span");
		wrap.className = "fl-furigana";
		appendRuby(wrap, segments);
		source.before(wrap);
		source.nodeValue = "";
		wraps.set(wrap, { source, text });
	}

	function dropStaleWraps() {
		for (const wrap of document.querySelectorAll(".fl-furigana")) {
			const info = wraps.get(wrap);
			if (!info || info.source.parentNode !== wrap.parentNode || info.source.nodeValue !== "") wrap.remove();
		}
	}

	function restoreAll() {
		for (const wrap of document.querySelectorAll(".fl-furigana")) {
			const info = wraps.get(wrap);
			if (info && info.source.parentNode === wrap.parentNode && info.source.nodeValue === "") info.source.nodeValue = info.text;
			wrap.remove();
		}
	}

	// --- Translation through Google's free endpoint (no key), cached on this device ---

	async function googleTranslate(text, from, to) {
		const response = await fetch(`${GOOGLE_URL}?client=gtx&dt=t&sl=${from}&tl=${encodeURIComponent(to)}`, {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
			body: new URLSearchParams({ q: text }),
		});
		if (!response.ok) throw new Error(`Google Translate answered HTTP ${response.status}`);
		return parseGoogle(await response.json());
	}

	/** Ask OpenAI for one answer per item: line translations, or word meanings. Null if it was cut short. */
	async function openaiTranslate(items, kind, to) {
		const response = await fetch(OPENAI_URL, {
			method: "POST",
			headers: { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey()}` },
			body: JSON.stringify({
				model: OPENAI_MODEL,
				reasoning: { effort: "none" }, // a lookup, not a puzzle: fastest and cheapest
				store: false, // don't keep the lyrics on OpenAI's side
				instructions: PROMPTS[kind].replaceAll("{language}", languageName(to)),
				input: JSON.stringify(items),
				text: { format: { type: "json_schema", name: "items", strict: true, schema: ITEMS_SCHEMA } },
			}),
		});
		const data = await response.json().catch(() => null);
		if (!response.ok) throw new Error(`OpenAI: ${data?.error?.message ?? `HTTP ${response.status}`}`);
		return parseOpenAI(data);
	}

	/**
	 * Translate many items in as few requests as possible: with OpenAI when the user saved a key,
	 * Google's free endpoint otherwise. Returns item -> { text, lang } (lang only from Google).
	 */
	async function translateList(items, kind, from, to) {
		const openai = Boolean(openaiKey());
		const [maxItems, maxChars] = openai ? [200, 8000] : [100, 3000];
		const results = new Map();
		const translate = async (batch) => {
			let lines;
			let lang = "";
			if (openai) {
				lines = await openaiTranslate(batch, kind, to);
			} else {
				const google = await googleTranslate(batch.map((item) => item.replace(/\s*\n\s*/g, " ")).join("\n"), from, to);
				lines = batch.length === 1 ? [google.text] : google.text.split("\n");
				lang = google.lang;
			}
			if (lines?.length === batch.length) {
				batch.forEach((item, i) => results.set(item, { text: lines[i].trim(), lang }));
			} else if (batch.length > 1) {
				// Lines came back merged or cut short: split the batch and try again.
				const half = Math.ceil(batch.length / 2);
				await translate(batch.slice(0, half));
				await translate(batch.slice(half));
			} else {
				throw new Error(`no usable answer for "${batch[0]}"`);
			}
		};
		let batch = [];
		let size = 0;
		for (const item of items) {
			if (batch.length && (batch.length >= maxItems || size + item.length > maxChars)) {
				await translate(batch);
				batch = [];
				size = 0;
			}
			batch.push(item);
			size += item.length + 1;
		}
		if (batch.length) await translate(batch);
		return results;
	}

	const comparable = (s) => s.replace(/[\s\p{P}\p{S}]/gu, "").toLowerCase();
	const sameLanguage = (a, b) => a.split("-")[0].toLowerCase() === b.split("-")[0].toLowerCase();

	function requestMissing(kind, store, items, from) {
		const target = settings.target;
		const todo = [...new Set(items)].filter((item) => !inFlight.has(`${kind}\u0001${target}\u0001${item}`));
		if (!todo.length || Date.now() < blockedUntil[kind]) return;
		const keys = todo.map((item) => `${kind}\u0001${target}\u0001${item}`);
		keys.forEach((key) => inFlight.add(key));
		translateList(todo, kind, from, target)
			.then((results) => {
				failures[kind] = 0;
				outageNoticed = false;
				for (const [item, { text, lang }] of results) {
					// Lines already in the target language get "" so they're neither shown nor asked again.
					const nothingNew = kind === "translation" && (!text || (lang && sameLanguage(lang, target)) || comparable(text) === comparable(item));
					store.set(`${target}\u0001${item}`, nothingNew ? "" : text);
				}
			})
			.catch((err) => {
				console.error(`[furigana-lyrics] ${kind}`, err);
				// Wait 1, 2, 4… minutes, up to 30: Google answers HTTP 429 for a while after too many requests.
				blockedUntil[kind] = Date.now() + Math.min(60_000 * 2 ** failures[kind]++, 30 * 60_000);
				const reason = String(err?.message ?? err).slice(0, 200);
				if (!outageNoticed) Spicetify.showNotification(`Furigana lyrics: translation isn't working (${reason}). Will keep retrying.`, true);
				outageNoticed = true;
			})
			.finally(() => {
				keys.forEach((key) => inFlight.delete(key));
				run();
				refreshLearning();
			});
	}

	/** A dialog to save or remove the OpenAI API key. It stays on this device, in Spotify's storage. */
	function openKeyDialog(menuItem) {
		if (!Spicetify.PopupModal) {
			Spicetify.showNotification("Furigana lyrics: this Spicetify version has no dialogs to enter a key", true);
			return;
		}
		const saved = openaiKey();
		const box = document.createElement("div");
		box.className = "fl-key-dialog";
		const intro = document.createElement("p");
		intro.textContent = `With a key, translations and word meanings come from OpenAI (${OPENAI_MODEL}) instead of Google Translate, and OpenAI bills your account. The key is stored in Spotify's storage on this computer and is sent only to api.openai.com.`;
		const status = document.createElement("p");
		status.className = "fl-key-status";
		status.textContent = saved ? `A key ending in …${saved.slice(-4)} is saved.` : "No key saved: Google Translate is used.";
		const input = document.createElement("input");
		input.type = "password";
		input.placeholder = saved ? "Paste a new key to replace it" : "sk-…";
		input.autocomplete = "off";
		input.spellcheck = false;
		const buttons = document.createElement("div");
		buttons.className = "fl-key-buttons";
		const button = (label, onClick) => {
			const el = document.createElement("button");
			el.type = "button";
			el.textContent = label;
			el.addEventListener("click", onClick);
			buttons.append(el);
			return el;
		};
		const save = () => {
			const key = input.value.trim();
			if (key) setKey(key, menuItem);
			else input.focus();
		};
		button("Save", save).className = "fl-key-save";
		if (saved) button("Remove key", () => setKey("", menuItem));
		input.addEventListener("keydown", (event) => event.key === "Enter" && save());
		box.append(intro, status, input, buttons);
		Spicetify.PopupModal.display({ title: "Translate with OpenAI", content: box });
		setTimeout(() => input.focus(), 50);
	}

	function setKey(key, menuItem) {
		if (key) Spicetify.LocalStorage.set(KEY_STORAGE, key);
		else Spicetify.LocalStorage.remove(KEY_STORAGE);
		menuItem.setState(Boolean(key));
		Spicetify.PopupModal.hide();
		// A new service: forget the previous one's failures and try straight away.
		for (const kind of Object.keys(failures)) failures[kind] = blockedUntil[kind] = 0;
		outageNoticed = false;
		Spicetify.showNotification(key ? `Furigana lyrics: translating with OpenAI (${OPENAI_MODEL})` : "Furigana lyrics: key removed, translating with Google again");
		run();
	}

	// --- Learning mode: a word-by-word breakdown under the line being sung ---

	const currentTrack = () => Spicetify.Player.data?.item?.uri ?? "";

	/**
	 * The line timing of a track's lyrics: an array, null when unsynced or unavailable, undefined while loading.
	 * It is the lyrics Spotify displays: CosmosAsync goes through window.fetch, where extensions such as
	 * More Lyrics answer Spotify's lyrics request with lyrics from other sources (timing offsets applied).
	 */
	function timingFor(uri) {
		if (!uri.startsWith("spotify:track:") || !Spicetify.CosmosAsync) return null;
		const known = timings.get(uri);
		if (known) return known.value;
		const entry = { value: undefined }; // replaced, not updated, when the timing is fetched again
		timings.set(uri, entry);
		Spicetify.CosmosAsync.get(`${LYRICS_URL}${uri.split(":")[2]}?format=json&vocalRemoval=false&market=from_token`)
			.then((body) => {
				const lyrics = body?.lyrics;
				const synced = lyrics?.syncType === "LINE_SYNCED" || lyrics?.syncType === "SYLLABLE_SYNCED";
				entry.value = synced ? lyrics.lines.map((line) => ({ start: Number(line.startTimeMs), text: line.words ?? "" })) : null;
			})
			.catch((err) => {
				console.warn("[furigana-lyrics] no line timing for this track", err);
				entry.value = null;
			});
		if (timings.size > 50) timings.delete(timings.keys().next().value);
		return undefined;
	}

	/** Lines of the main lyrics view (not the sidebar preview), in the biggest list if several are open. */
	function mainViewLines() {
		const groups = new Map();
		for (const line of visibleLines()) {
			if (line.closest(SIDEBAR_SELECTOR)) continue;
			const group = groups.get(line.parentElement) ?? [];
			group.push(line);
			groups.set(line.parentElement, group);
		}
		return [...groups.values()].sort((a, b) => b.length - a.length)[0] ?? [];
	}

	function setUpLearning() {
		learnBox = document.createElement("div");
		learnBox.className = "fl-learn";
		learnBox.addEventListener("click", (event) => event.stopPropagation()); // a click on the line seeks
		popup = document.createElement("div");
		popup.id = "fl-learn-popup";
		popup.hidden = true;
		document.body.append(popup);

		setInterval(followSong, 250);
		document.addEventListener("mouseover", onHover);
		document.addEventListener("scroll", () => popupLine && placePopup(), true);
		window.addEventListener("blur", hidePopup);
	}

	/** Keep the breakdown under the line being sung. */
	function followSong() {
		const uri = currentTrack();
		const timing = settings.learning && japaneseLyrics && tokenizer ? timingFor(uri) : null;
		const progress = timing ? Spicetify.Player.getProgress() : 0;
		const key = timing ? `${uri}#${timingIndex(timing, progress)}` : "none";
		if (key === followed) return; // same line as last time, and the lyrics haven't changed
		followed = key;
		const lines = timing ? mainViewLines() : [];
		const line = lines[lines.length ? activeLineIndex(timing, lines.map((l) => originalText(l)), progress) : -1];
		if (!line) {
			learnBox.remove();
			return;
		}
		const text = originalText(line).trim();
		if (learnBox.parentElement === line && learnBox.dataset.text === text) return;
		const units = unitsFor(text);
		if (!units.length) {
			learnBox.remove();
			return;
		}
		learnBox.dataset.text = text;
		learnBox.replaceChildren(...units.map(renderUnit));
		line.append(learnBox);
		if (popupLine === line) hidePopup(); // the song reached the hovered line: its breakdown is inline now
	}

	/**
	 * Hovering any other line of the main lyrics view shows its breakdown in a popup (for songs without
	 * line timing, this is the only breakdown). Not for the line being sung, which already has one.
	 */
	function onHover(event) {
		const line = event.target.closest?.(LINE_SELECTOR);
		const usable = settings.learning && line && !line.closest(OTHER_EXTENSIONS) && !line.closest(SIDEBAR_SELECTOR) && learnBox.parentElement !== line;
		if (usable) {
			clearTimeout(hideTimer);
			if (line !== popupLine) showPopup(line);
		} else if (popupLine) {
			clearTimeout(hideTimer);
			hideTimer = setTimeout(hidePopup, 200);
		}
	}

	function showPopup(line) {
		const text = originalText(line).trim();
		if (!japaneseLyrics || !JAPANESE_RE.test(text)) return hidePopup();
		if (!tokenizer) {
			loadTokenizer();
			return hidePopup();
		}
		const units = unitsFor(text);
		if (!units.length) return hidePopup();
		popup.replaceChildren(...units.map(renderUnit));
		popupLine = line;
		popup.hidden = false;
		placePopup();
	}

	function placePopup() {
		if (!popupLine?.isConnected) return hidePopup();
		const rect = popupLine.getBoundingClientRect();
		const left = Math.max(12, Math.min(rect.left, window.innerWidth - popup.offsetWidth - 12));
		let top = rect.bottom + 8;
		if (top + popup.offsetHeight > window.innerHeight - 12) top = Math.max(12, rect.top - popup.offsetHeight - 8);
		popup.style.left = `${left}px`;
		popup.style.top = `${top}px`;
	}

	function hidePopup() {
		if (popup) popup.hidden = true;
		popupLine = null;
	}

	/** Redraw the breakdowns, after new meanings arrive or a setting changes. */
	function refreshLearning() {
		learnBox.dataset.text = "";
		followed = null;
		followSong();
		const line = popupLine;
		if (!line || popup.hidden) return;
		popupLine = null;
		if (settings.learning) showPopup(line);
		else hidePopup();
	}

	function renderUnit(unit) {
		const box = document.createElement("div");
		box.className = unit.note === null ? "fl-unit" : "fl-unit fl-unit-grammar";
		const text = document.createElement("div");
		text.className = "fl-unit-text";
		appendRuby(text, unit.segments);
		const meaning = document.createElement("div");
		meaning.className = "fl-unit-meaning";
		meaning.textContent = unit.note ?? (unit.meaningKey ? displayMeaning(meanings.get(cacheKey(unit.meaningKey)), unit.properNoun) : "");
		const meta = document.createElement("div");
		meta.className = "fl-unit-meta";
		meta.textContent = unit.details;
		box.append(text, meaning, meta);
		return box;
	}

	function displayMeaning(meaning, properNoun) {
		if (meaning === undefined) return "…";
		// Google capitalises single words ("Flower"); keep capitals only for names.
		const rest = meaning.slice(1);
		return properNoun || rest !== rest.toLowerCase() ? meaning : meaning.charAt(0).toLowerCase() + rest;
	}

	// --- KDE Plasma panel widget ---
	// The "Furigana Lyrics" widget listens on this computer only. It gets the song's lines once, then where
	// the song is, worked out from the line timing and the playback position, so it follows the song with
	// Spotify's lyrics view closed. The widget may ask for everything again, say whether its popup wants
	// word breakdowns, and ask to jump to a line of the song it shows; nothing else.

	const WIDGET_URL = "ws://127.0.0.1:41847";
	let widgetSocket = null;
	let widgetDelay = 2000;
	let widgetTimer = 0;
	let widgetSent = ""; // the last "now" message
	let widgetSongSent = ""; // what the last "song" message was made from
	let widgetBreakdown = false; // the widget's popup is open and shows word breakdowns
	let songTiming = null; // the timing the song id below was given for
	let songSerial = 0;
	let songMeaningKeys = { id: "", keys: [] };

	function setUpWidget() {
		setInterval(feedWidget, 100);
		connectWidget();
	}

	function connectWidget() {
		clearTimeout(widgetTimer);
		if (!settings.widget || widgetSocket) return;
		let socket;
		try {
			socket = new WebSocket(WIDGET_URL);
		} catch (err) {
			console.warn("[furigana-lyrics] can't reach the panel widget", err);
			retryWidget();
			return;
		}
		widgetSocket = socket;
		socket.onopen = () => {
			widgetDelay = 2000;
			widgetBreakdown = false; // until the widget says otherwise
			resendWidget();
		};
		socket.onmessage = (event) => {
			if (widgetSocket !== socket) return;
			let data;
			try {
				data = JSON.parse(event.data);
			} catch {
				return;
			}
			if (data?.app !== "furigana-lyrics" || data.v !== 1) return;
			if (data.type === "resend") resendWidget();
			else if (data.type === "view") {
				widgetBreakdown = data.breakdown === true;
				widgetSent = "";
				feedWidget();
			} else if (data.type === "seek") seekToLine(data.song, data.line);
		};
		socket.onclose = () => {
			if (widgetSocket !== socket) return;
			widgetSocket = null;
			retryWidget();
		};
	}

	/** The widget isn't running (yet): try again after 2, 4 and 8 seconds, then every 15. */
	function retryWidget() {
		if (!settings.widget) return;
		clearTimeout(widgetTimer);
		widgetTimer = setTimeout(connectWidget, widgetDelay);
		widgetDelay = Math.min(widgetDelay * 2, 15_000);
	}

	function disconnectWidget() {
		clearTimeout(widgetTimer);
		const socket = widgetSocket;
		widgetSocket = null;
		widgetDelay = 2000;
		socket?.close();
	}

	function resendWidget() {
		widgetSent = "";
		widgetSongSent = "";
		feedWidget();
	}

	/** Send the widget what changed: the song's lines (rarely), and where the song is. */
	function feedWidget() {
		if (widgetSocket?.readyState !== WebSocket.OPEN) return;
		const song = widgetSong();
		if (song.key !== widgetSongSent) {
			widgetSongSent = song.key;
			widgetSocket.send(JSON.stringify(songMessage(song)));
		}
		const message = JSON.stringify(nowMessage(song));
		if (message === widgetSent) return;
		widgetSent = message;
		widgetSocket.send(message);
	}

	/** An id for the lyrics the widget is given: new for each track, and when its lyrics are fetched anew. */
	function songId(uri, timing) {
		if (timing !== songTiming) {
			songTiming = timing;
			songSerial++;
		}
		return `${uri}#${songSerial}`;
	}

	/** The playing track and its lyrics, as the widget gets them. */
	function widgetSong() {
		const data = Spicetify.Player.data;
		const item = data?.item;
		const uri = currentTrack();
		const timing = timingFor(uri);
		const texts = timing ? timing.map((line) => line.text.trim()) : [];
		const japanese = texts.some((text) => KANA_RE.test(text));
		const breakdown = widgetBreakdown && settings.learning && japanese;
		if (japanese && (settings.enabled || breakdown) && !tokenizer) loadTokenizer();
		if (settings.translate) {
			const missing = texts.filter((text) => LETTER_RE.test(text) && translations.get(cacheKey(text)) === undefined);
			if (missing.length) requestMissing("translation", translations, missing, "auto"); // the whole song at once
		}
		const track = item
			? { title: item.name || item.metadata?.title || "", artist: item.artists?.map((artist) => artist.name).join(", ") || item.metadata?.artist_name || "" }
			: null;
		const id = songId(uri, timing);
		const furigana = japanese && settings.enabled && Boolean(tokenizer);
		const translated = settings.translate ? texts.filter((text) => translations.get(cacheKey(text)) !== undefined).length : -1;
		const sung = (i) => LETTER_RE.test(texts[i] ?? "");
		const line = (i) =>
			sung(i)
				? {
						text: texts[i],
						segments: furigana && KANJI_RE.test(texts[i]) ? toSegments(tokensFor(texts[i])) : [{ text: texts[i] }],
						translation: (settings.translate && translations.get(cacheKey(texts[i]))) || "",
					}
				: null;
		return {
			id, uri, timing, texts, track, sung, line,
			breakdown: breakdown && Boolean(tokenizer),
			playing: Boolean(item) && !data.isPaused,
			key: JSON.stringify([id, track, furigana, settings.target, translated]),
		};
	}

	/** All of the song's lines: null for breaks between sung lines. Sent when the track or its lyrics change. */
	function songMessage(song) {
		return { app: "furigana-lyrics", v: 1, type: "song", id: song.id, track: song.track, lines: song.texts.map((_, i) => song.line(i)) };
	}

	/** The track, where the song is (index into the song's lines), and the sung lines before, at and after it. */
	function nowMessage(song) {
		const state = {
			app: "furigana-lyrics",
			v: 1,
			type: "now",
			playing: song.playing,
			track: song.track,
			song: song.id,
			index: -1,
			lines: { prev: null, current: null, next: null },
		};
		if (!song.timing) return state;
		const k = timingIndex(song.timing, Spicetify.Player.getProgress());
		let prev = k - 1;
		while (prev >= 0 && !song.sung(prev)) prev--;
		let next = k + 1;
		while (next < song.texts.length && !song.sung(next)) next++;
		state.index = k;
		state.lines = { prev: song.line(prev), current: song.line(k), next: song.line(next) }; // current is null between sung lines
		if (song.breakdown && state.lines.current) {
			requestSongMeanings(song); // one request for the whole song, like its translations
			state.lines.current.units = unitsFor(song.texts[k]).map((unit) => ({
				segments: unit.segments,
				meaning: unit.note ?? (unit.meaningKey ? displayMeaning(meanings.get(cacheKey(unit.meaningKey)), unit.properNoun) : ""),
				details: unit.details,
				grammar: unit.note !== null,
			}));
		}
		return state;
	}

	function requestSongMeanings(song) {
		if (songMeaningKeys.id !== song.id) {
			const keys = song.texts.flatMap((text) => unitsFor(text)).map((unit) => unit.meaningKey);
			songMeaningKeys = { id: song.id, keys: [...new Set(keys.filter(Boolean))] };
		}
		const missing = songMeaningKeys.keys.filter((key) => meanings.get(cacheKey(key)) === undefined);
		if (missing.length) requestMissing("meaning", meanings, missing, "ja");
	}

	/** The widget asks to jump to a line (one clicked in its popup), of the song it was sent. */
	function seekToLine(id, index) {
		const uri = currentTrack();
		const timing = timingFor(uri);
		if (!timing || id !== songId(uri, timing) || !Number.isInteger(index) || index < 0 || index >= timing.length) return;
		const start = timing[index].start;
		if (!Number.isFinite(start) || start < 0) return;
		Spicetify.Player.seek(start + 10); // ms; Spicetify reads values up to 1 as a fraction of the track
	}

	// --- kuromoji ---

	function loadTokenizer() {
		if (loading || Date.now() < retryAt) return;
		loading = (async () => {
			tokenizer = await buildTokenizer(await loadKuromoji());
		})()
			.then(run, (err) => {
				console.error("[furigana-lyrics]", err);
				retryAt = Date.now() + 60_000;
				Spicetify.showNotification("Furigana: couldn't load the Japanese dictionary", true);
			})
			.finally(() => {
				loading = null;
			});
	}

	/**
	 * Load a private copy of kuromoji, leaving window.kuromoji alone. Spicy Lyrics loads its own
	 * kuromoji and builds whatever window.kuromoji holds, so sharing that global breaks one of us.
	 */
	async function loadKuromoji() {
		const response = await fetch(KUROMOJI_SRC);
		if (!response.ok) throw new Error(`couldn't download kuromoji (HTTP ${response.status})`);
		const bytes = await response.arrayBuffer();
		const digest = new Uint8Array(await crypto.subtle.digest("SHA-384", bytes));
		if (`sha384-${btoa(String.fromCharCode(...digest))}` !== KUROMOJI_SRI) throw new Error("kuromoji failed its integrity check");

		// Its UMD wrapper exports to `module.exports` when `module` and `exports` are in scope.
		const key = `__furiganaLyricsKuromoji_${Math.random().toString(36).slice(2)}`;
		const script = document.createElement("script");
		script.textContent = `(function () { var module = { exports: {} }, exports = module.exports;\n${new TextDecoder().decode(bytes)}\n;window[${JSON.stringify(key)}] = module.exports; })();`;
		document.head.append(script); // an inline script runs as soon as it is inserted
		script.remove();
		const kuromoji = window[key];
		delete window[key];
		if (typeof kuromoji?.builder !== "function") throw new Error("kuromoji didn't start");
		return kuromoji;
	}

	/**
	 * kuromoji builds dictionary URLs with path.join, which turns "https://" into "https:/".
	 * Mend just those URLs while the dictionary downloads (about 12 MB, once per session).
	 */
	function buildTokenizer(kuromoji) {
		const broken = DICT_PATH.replace("https://", "https:/");
		const proto = XMLHttpRequest.prototype;
		const originalOpen = proto.open;
		function open(method, url, ...rest) {
			if (typeof url === "string" && url.startsWith(broken)) url = DICT_PATH + url.slice(broken.length);
			return originalOpen.call(this, method, url, ...rest);
		}
		proto.open = open;
		const restore = () => {
			if (proto.open === open) proto.open = originalOpen;
		};
		return new Promise((resolve, reject) => {
			try {
				kuromoji.builder({ dicPath: DICT_PATH }).build((err, built) => {
					restore();
					if (err) reject(err);
					else resolve(built);
				});
			} catch (err) {
				restore();
				reject(err);
			}
		});
	}

	init();
})();
