# Furigana Lyrics

A [Spicetify](https://spicetify.app) extension that adds furigana (readings over kanji), translations and a word-by-word learning mode to Spotify's own lyrics view. It comes with an optional KDE Plasma 6 panel widget that shows the line being sung.

![Spotify's lyrics view with furigana over the kanji, an English translation under each line, and learning mode's word-by-word breakdown under the line being sung](docs/screenshot.png)

<sub>Shown: “Crystal World feat. somunia & をとは” by Neko Hacker.</sub>

## Features

- **Furigana** over the kanji in Japanese lyrics, in the full lyrics view and in the lyrics preview in the sidebar. Readings come from [kuromoji.js](https://github.com/takuyaa/kuromoji.js) and sit only over the kanji (食[た]べる, not over the whole word).
- **Translation** under each line, into the language you choose. It uses OpenAI (`gpt-6-luna`) with your own API key, or Google's free translation endpoint when no key is set. Translations are cached on your computer, and a new song costs one request for its lines.
- **Learning mode**: under the line being sung, each word with its reading, its dictionary form, what its ending does (te-form, past, -ing…) and its meaning. Hover any other line to see the same breakdown in a popup. Word meanings for a whole song come in one more request.
- **KDE Plasma panel widget**: the line being sung, with furigana and translation, in your panel; it dims while Spotify is paused. Click it for the whole song, scrolling along, with the word breakdown under the line being sung; click a line to jump there. Right-click it to copy the line. On the desktop it shows the whole song, and with its background hidden the lyrics sit on the wallpaper like subtitles. It works with the lyrics view closed.
- Works alongside Spicy Lyrics (it leaves Spicy Lyrics' page alone) and with Kamiloo13's [More Lyrics](https://github.com/Kamiloo13/spicetify-extensions), whose lyrics and timing offsets it picks up.

## Install the extension

1. Copy `extension/furiganaLyrics.js` into Spicetify's `Extensions` folder: `~/.config/spicetify/Extensions/` on Linux, `%appdata%\spicetify\Extensions\` on Windows.
2. Enable it and apply:

   ```sh
   spicetify config extensions furiganaLyrics.js
   spicetify apply
   ```

Settings are in Spotify's profile menu, under **Furigana & translation**: furigana and its size, translation and the target language, learning mode, the panel widget, the OpenAI API key, and clearing the translation cache.

To use OpenAI, choose **OpenAI API key…** in that menu and paste your key there. It's stored only in Spotify's local storage on this computer.

## Install the KDE panel widget

![The panel widget at several panel sizes; its popup with the whole song and the word breakdown; and the widget on the desktop with its background hidden](docs/panel-preview.png)

Needs KDE Plasma 6 and the extension above, running in Spotify.

```sh
kpackagetool6 -t Plasma/Applet -i kde-widget
```

Then right-click the panel, choose **Add Widgets…**, and add **Furigana Lyrics**.

To update it later:

```sh
kpackagetool6 -t Plasma/Applet -u kde-widget
systemctl --user restart plasma-plasmashell
```

The restart is needed because Plasma keeps running the old widget code until it restarts.

Right-click the widget and choose **Configure** for its settings: furigana, above the kanji or after them in parentheses (漢字(かんじ), panel only), the translation beside the line, below it or hidden, the width in the panel, the song's title for songs without synced lyrics, the word breakdown in the popup, and the font. By default it uses the panel's font, like the panel's other text.

- **Popup**: the whole song, following the line being sung. Scroll it by hand and it waits a few seconds before following again. Click a line to make Spotify jump there.
- **Word breakdown**: needs learning mode on in Spotify's menu. A song's word meanings come in one request, made the first time you open the popup during that song; with the popup closed, none are asked for.
- **Copying**: right-click the widget for **Copy Line** or **Copy Line and Translation**.
- **On the desktop**: add the widget to the desktop for the whole song in a box. In edit mode, the widget's **Hide Background** button puts the lyrics straight on the wallpaper, in white with a dark outline.

## Privacy

- Lyrics are sent to OpenAI (with a key) or Google (without one) to be translated. Furigana is worked out on your computer.
- The extension sends the song's lines and the current line to the widget over `ws://127.0.0.1:41847`, which only programs on this computer can reach. Any program on this computer could send the widget text, so the widget shows what it receives as plain text only.
- The widget can ask the extension for only three things: to send everything again, whether to include word breakdowns, and to jump to a line of the song it was sent. A program on this computer holding that port could do the same, which is no more than any program here can already do through Spotify's media controls.

## Notes

- Made for Spotify 1.3.4. A Spotify update can rename the lyrics view's elements, and then furigana stops appearing until the extension is updated.
- Only one copy of the widget can receive lyrics at a time.
- Google's free endpoint rate-limits heavy use. The extension backs off and retries, and shows one notice while it's failing.

## Development

```
extension/furiganaLyrics.js   the Spicetify extension
kde-widget/                   the Plasma 6 widget package (QML)
tests/                        tests for the extension, in Node with jsdom
tests/widget/                 end-to-end test: the extension feeding the real widget QML
```

```sh
npm install
npm test             # core, learning mode, and the extension in a simulated Spotify page
npm run test:live    # the same, plus one scenario against Google's real endpoint
npm run test:widget  # needs Qt 6 (qml6) and KDE's Kirigami; saves screenshots in tests/widget/
```

The simulated-page tests download kuromoji from jsDelivr, so they need an internet connection. The widget test uses port 41899, so it never reaches a widget installed in your real panel.

## Credits

- [kuromoji.js](https://github.com/takuyaa/kuromoji.js) 0.1.2 (Apache-2.0) and its IPADIC dictionary, loaded from jsDelivr when first needed. The script is checked against a fixed hash before it runs.
