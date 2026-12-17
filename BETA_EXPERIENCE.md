# Ladybug Cloud — the Beta Experience

**Channel:** `beta` · **Version:** `1.4.0-beta.1` · **Build:** `v1.4.0-beta.1+2026-12-17`

This release promotes the beta from a skin to a programme. Before it, `public/css/beta.css` gave the product the beta *look* — deep indigo ink, violet brand, amber accents, glass headers, a 3px amber-to-violet hairline across the top of the window. That layer is still the foundation and it is still loaded last among the design files, so seasonal themes set by `js/theme.js` keep working on top of it. What was missing was the rest of the experience: a way to tell a visitor that they are on a beta channel, a way to explain what that means without a wall of release notes, and a way to send a report that a maintainer can actually reproduce.

## What the beta experience adds

The new layer is two files. `public/css/beta-experience.css` carries the programme's design tokens and the components that only exist in beta: the ribbon, the welcome sheet, the feedback launcher, the beta chips, the status strip and the offline screens. It is loaded after `beta.css` and before nothing else, so it is the final word, and it declares its own `--bx-*` variables rather than re-declaring brand tokens — a Christmas theme cannot turn the feedback button into a warning colour, while buttons and links still follow the theme.

`public/js/beta-experience.js` is the runtime. It is dependency-free, about three hundred lines, and it does five things. It marks the document with `data-beta="1"`, `data-beta-channel` and `data-beta-version` so CSS and tests can hook onto the channel. It injects a dismissible ribbon at the top of every marketing and console page that says, in as many words, that you are on the beta channel and that everything is live but some things may still change. It shows a first-run welcome sheet that explains the beta in five cards — the calmer console, the faster surfaces, the AI that stays on-brand, the fact that beta features ship behind a pass or an admin gate, and the feedback loop — and remembers that you have seen it. It adds a floating feedback launcher in the bottom-right corner. And it exposes `window.LB_BETA` with the version, channel, repository, build stamp, and the `welcome()`, `feedback()`, `issueUrl()` and `reset()` functions, so the console can open either sheet from anywhere.

The ribbon is deliberately in flow rather than fixed. The site header is `position: sticky; top: 0`, so a fixed bar would either cover the header or force a padding hack on every page. In flow, the ribbon sits above the header, scrolls away as you move down the page, and the sticky header takes the top of the window exactly as it always did. The feedback launcher is fixed, because it has to be reachable from the bottom of a long console page, and it is hidden in print.

## Where it stays out of the way

Inside the installed app (`html[data-app="1"]`), the app-web shell (`html[data-appweb="1"]`) and the full-screen WhatsApp client (`body[data-page="/web"]`, or any `#/web` route), the ribbon, the launcher and the welcome sheet are all suppressed. In those contexts the chrome is the product; a marketing banner would be noise. The beta identity still comes through, because the accent tokens are global. The same rule is enforced twice — once in CSS and once in the runtime's `isChromeFree()` check — so a late route change cannot leave a ribbon stranded inside the client.

## Feedback that can be reproduced

The feedback sheet is a textarea, a build strip and two actions. *Open GitHub issue* opens `https://github.com/xofcntando/Ladybug-Cloud-Platform/issues/new` with the `beta-feedback` label, a title stamped with the version, and a body that already contains the channel, version, page, build stamp, timestamp and browser. *Copy report* puts the same block on the clipboard for anyone who would rather paste it into a chat. Nothing is sent silently: the user always sees the textarea and always presses the button.

## Offline and loading screens

The three standalone shells — `desktop/offline.html`, `ios/www/index.html` and `android-whatsapp/app/assets/offline.html` — used the old blue `#050a1a` palette with a `#2f6bff` button. They are now on the beta palette, with the hairline, the amber `BETA` chip, a glass card, and the version stamp in the footer. They remain fully self-contained: no external stylesheet, no font request, no script beyond the retry handler, because an offline page that needs the network is not an offline page. The iOS loading shell gained a breathing mark and an indeterminate progress bar; the Android shell keeps its "Can't reach WhatsApp" copy and its deep link back to `#/web`.

## Version and cache

`package.json` and `package-lock.json` move to `1.4.0-beta.1`. The service worker moves to `ladybug-v39-beta` and precaches both new files, so an installed app picks the layer up on the next activation instead of serving a stale shell. `public/downloads/version.json` is intentionally untouched: it describes the signed APK artifact, including its size and SHA-256, and bumping the string without rebuilding and re-signing the binary would make the download metadata lie. The APK will be rebuilt and that file regenerated with the next mobile build.

## Using it from code

`window.LB_BETA` is available on every page outside the app shell. `LB_BETA.welcome()` opens the welcome sheet, `LB_BETA.feedback()` opens the report sheet, `LB_BETA.issueUrl('Bug', 'text')` returns a prefilled issue URL, and `LB_BETA.reset()` clears the two `localStorage` keys (`lb.beta.ribbon.v140`, `lb.beta.welcome.v140`) and reloads, which is the fastest way to see the first-run flow again. The runtime is idempotent: it checks for an existing `LB_BETA.__ready` before doing anything, so a second script tag cannot produce two ribbons.
