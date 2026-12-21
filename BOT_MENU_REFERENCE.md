# Ntando Ladybug Mini — Full `.menu` Command Reference

**Bot:** Ladybug Mini Beta `v2.1.0-beta` · **Brand:** Ntandomods · **Prefix:** `.`  
**Commands:** 210 · **Sections:** 15

---

## How `.menu` works

| Command | What it does |
|---|---|
| `.menu` | Home card — every section, numbered |
| `.menu <section>` | Opens one section with every command and its description (e.g. `.menu general`, `.menu games`) |
| `.menu all` | The full index — every section, every command name, compact (same as `.list`) |
| `.menu search <term>` | Find a command by name, alias or description (e.g. `.menu search sticker`) |
| `.menu page <n>` | Paged home when there are more sections than fit one card |
| `.menu beta` | The beta identity card (also `.menu logo`, `.menu about`) |
| `.help <command>` | One command in detail: usage, aliases, category |

**Reply-a-number navigation:** reply to the home card with a section number (e.g. `3`) to open that section. In a direct chat a bare number works too. Inside a section, reply `0` to go back to the main menu. In groups only an actual reply to the card counts. The menu state expires after 10 minutes. The `owner` section is hidden from non-owners.

**Start here:** `.menu` · `.ping` · `.sticker` · `.ai` · `.play` · `.song` · `.daily` · `.tagall` · `.antilink` · `.welcome` · `.help`

## Sections at a glance

| # | Section | Emoji | Commands | Open with |
|---:|---|---|---:|---|
| 01 | General | 🧭 | 37 | `.menu general` |
| 02 | Group Admin | 🛡️ | 29 | `.menu admin` |
| 03 | Games | 🎮 | 5 | `.menu games` |
| 04 | Fun | 🎭 | 17 | `.menu fun` |
| 05 | Festive | 🎄 | 1 | `.menu festive` |
| 06 | Prank | 🃏 | 2 | `.menu prank` |
| 07 | Ladybug | 🐞 | 9 | `.menu ladybug` |
| 08 | Premium | ⭐ | 4 | `.menu premium` |
| 09 | Media | 🎬 | 21 | `.menu media` |
| 10 | Utility | 🔧 | 13 | `.menu utility` |
| 11 | AI | 🤖 | 7 | `.menu ai` |
| 12 | Info & Jobs | 🔍 | 11 | `.menu info` |
| 13 | Anime | 👾 | 5 | `.menu anime` |
| 14 | Textmaker | 🖋️ | 18 | `.menu textmaker` |
| 15 | Owner | 👑 | 31 | `.menu owner` |
| | **Total** | | **210** | |

---

## Commands by section

### 01. 🧭 General — `.menu general` (37 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.attp` | `.ttp` | Create animated text sticker | `.<text>` |
| `.bratgpt` | `.brat`, `.bratvid` | Generate animated brat text sticker | `.bratgpt <text>` |
| `.bug` | `.reportbug`, `.report`, `.issue`, `.broken` | Report a bug to the bot owner | `.bug <what went wrong>` |
| `.crop` | `.square`, `.cropper` | Crop sticker/image/video to a perfect square sticker (animated for videos) | `.crop (reply to sticker/image/video)` |
| `.define` | `.dict`, `.meaning`, `.dictionary` | Look up a word in the dictionary | `.define <word>` |
| `.diag` | `.health`, `.doctor`, `.selfcheck`, `.diagnostics` | Run a live self-diagnostics health check on the bot | `.diag` |
| `.getpp` | `.gp`, `.getpic` | Get profile picture of a user | `.getpp (reply to message or tag user)` |
| `.github` | `.repo`, `.git`, `.source`, `.sc`, `.script` | Show bot GitHub repository and statistics | `.github` |
| `.groupinfo` | `.info`, `.ginfo` | Show group information | `.groupinfo` |
| `.groupstats` | `.stats`, `.leaderboard`, `.gstats`, `.topmembers`, `.msgs`, `.messagestats` | Show today\ | `.groupstats` |
| `.help` | `.h`, `.howto` | Show detailed help for one command | `.help <command>` |
| `.id` | `.jid`, `.chatid`, `.whoami` | Show the JIDs for this chat and sender | `.id (or reply to someone)` |
| `.ladybug` | `.about`, `.botinfo`, `.info`, `.lb`, `.ntandomods` | Show information about Ladybug Mini | `.ladybug` |
| `.lbstatus` | `.lbapi`, `.apiping` | Check Ladybug API health and your API key | `.lbstatus` |
| `.lbtts` | `.fastvoice`, `.lbvoice` | Convert text to speech via the Ladybug API | `.lbtts <text>` |
| `.list` | — | Full command index (same as .menu all) | `.list` |
| `.menu` | `.help`, `.commands` | Browse every command \u2014 sections, search, full index | `.menu [section\|all\|beta\|search <term>]` |
| `.myactivity` | `.mystats`, `.mymsgs`, `.rank` | Check your activity stats for today | `.myactivity` |
| `.owner` | `.creator`, `.dev`, `.botowner`, `.ntandomods` | Show bot owner contact information | `.owner` |
| `.ping` | `.p`, `.latency` | Check bot response time and live health | `.ping` |
| `.poll` | `.vote`, `.survey` | Create a native WhatsApp poll | `.poll Question \| option 1 \| option 2 \| ...` |
| `.qr` | `.qrcode` | Generate QR code from text | `.qr <text>` |
| `.rate` | `.rateus`, `.rating`, `.stars` | Rate the bot from 1 to 5 stars | `.rate <1-5> [comment]` |
| `.simage` | `.toimg`, `.stickertoimg`, `.sticker2img`, `.svideo` | Convert sticker to image (PNG) | `.simage (reply to sticker)` |
| `.ssweb` | `.screenshot`, `.ss`, `.webss` | Take a screenshot of a website | `.ssweb <url>` |
| `.status` | `.settings`, `.botstatus`, `.config` | Show bot status and current settings | `.status [group]` |
| `.sticker` | `.s`, `.stiker`, `.stc` | Convert image or video to sticker (auto compression) | `.sticker (reply to media)` |
| `.take` | `.steal` | Steal a sticker and change its packname | `.take [packname] (reply to sticker)` |
| `.tgsticker` | `.tg`, `.tgs`, `.telegramsticker` | Download Telegram sticker pack (all or by number) | `.tg <url> [numbers]` |
| `.translate` | `.tr`, `.trt`, `.trans` | Translate text to another language (reply or inline, multi-provider) | `.translate <lang> <text> \| .translate <text> <lang> \| reply + .translate <lang>` |
| `.tts` | `.speak`, `.say` | Convert text to speech | `.tts [lang] <text>` |
| `.uptime` | `.runtime`, `.botuptime`, `.alive`, `.ladybuguptime` | Show how long the bot has been running | `.uptime` |
| `.viewonce` | `.readvo`, `.read`, `.vv`, `.readviewonce` | Reveal view-once messages (images/videos/audio) | `.viewonce (reply to view-once message)` |
| `.vv2` | — | Reveal a view-once message into your DM | `.vv2 (reply to view-once message)` |
| `.weekly` | `.songoftheweek`, `.weeklysong`, `.drop`, `.sotw` | One song a week — love, zim, gospel, amapiano and more | `.weekly \| .weekly love \| .weekly zim \| .weekly next \| .weekly on\|off` |
| `.wiki` | `.wikipedia`, `.wik` | Look up a topic on Wikipedia | `.wiki <topic>` |
| `.zoom` | `.zoomin` | Zoom a sticker in from all four sides. Run it again to zoom further. Stays 512x512. | `.,zoom (reply to a sticker)` |

### 02. 🛡️ Group Admin — `.menu admin` (29 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.antibadword` | `.antibad`, `.nobadword` | Configure antibadword protection (delete/kick/warn) | `.antibadword <on/off/set/get>` |
| `.antibot` | `.nobot` | Kick/warn other bots that post in the group (Baileys ID heuristic) | `.antibot <on/off/set/get>` |
| `.antigroupmention` | `.agm` | Configure antigroupmention protection (delete/kick) | `.antigroupmention <on/off/set/get>` |
| `.antigroupstatus` | `.antigstatus`, `.ags` | Block group status posts (delete/kick) | `.antigroupstatus <on/off/set/get>` |
| `.antilink` | — | Configure antilink protection (delete/kick) | `.antilink <on/off/set/get>` |
| `.antispam` | `.nospam` | Delete fast message bursts and warn or kick the sender | `.antispam <on/off/set/get>` |
| `.antisticker` | `.nosticker` | Configure antisticker protection (stickers not allowed) | `.antisticker <on/off/set/get>` |
| `.antitag` | `.antimention`, `.at` | Configure anti-tag protection (tagall/hidetag) | `.antitag <on/off/set/get>` |
| `.autosticker` | `.autos`, `.asticker` | Enable or disable auto-sticker conversion (images/videos automatically become stickers) | `.autosticker <on/off>` |
| `.chatbot` | `.cb` | AI chatbot — tag bot, reply to it, or auto-respond to every message | `.chatbot [on\|mention\|auto\|off]` |
| `.clean` | `.purge`, `.clear` | Clean messages (all or from specific user if replied) | `.clean <number>` |
| `.delete` | `.del` | Delete a replied message | `.delete (reply to a message)` |
| `.delgcstatus` | `.delgstatus`, `.delgs` | Delete existing group status posts for everyone | `.delgcstatus (or reply to a group status)` |
| `.demote` | `.removeadmin` | Remove admin privileges from member | `.demote @user` |
| `.goodbye` | `.goodbyeon`, `.goodbyeoff` | Enable/disable goodbye messages | `.goodbye on/off` |
| `.grouplink` | `.link`, `.invite` | Get group invite link | `.grouplink` |
| `.groupstatus` | `.togstatus`, `.swgc`, `.gs`, `.gstatus` | Post replied or attached media/text as a WhatsApp group status. | `.groupstatus` |
| `.hidetag` | `.tag` | Silently tag all members in the group | `.tag <message> (or reply to media)` |
| `.kick` | `.remove`, `.fuck` | Kick mentioned/replied members from the group | `.kick @user` |
| `.mute` | `.close`, `.closegroup` | Close group (only admins can send messages) | `.mute` |
| `.pending` | `.pendingrequests`, `.joinrequests`, `.listpending` | List all pending member join requests in the group | `.pending` |
| `.promote` | `.makeadmin` | Promote member to admin | `.promote @user` |
| `.resetwarn` | `.resetwarning`, `.clearwarn`, `.unwarn`, `.delwarn` | Reset all warnings for a user | `.resetwarn @user` |
| `.setgoodbye` | `.goodbyetext` | Set custom goodbye message | `.setgoodbye <message> (use @user for member mention)` |
| `.setwelcome` | `.welcometext` | Set custom welcome message | `.setwelcome <message> (use @user for member mention)` |
| `.tagall` | `.mentionall`, `.everyone` | Tag all group members | `.tagall <message>` |
| `.unmute` | `.open`, `.opengroup` | Open group (all members can send messages) | `.unmute` |
| `.warn` | `.warning` | Warn a user | `.warn @user <reason>` |
| `.welcome` | `.welcomeon`, `.welcomeoff` | Enable/disable welcome messages | `.welcome on/off` |

### 03. 🎮 Games — `.menu games` (5 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.bomb` | `.bom`, `.bet` | 8💣 · 1💎 · any stake 500+ | `.bomb` |
| `.horse` | `.derby`, `.race`, `.horserace` | Bet on a horse race — 4× payout if your horse wins | `.horse` |
| `.coinflip` | `.cf`, `.flip`, `.coin` | Bet on heads or tails — 2× payout | `.coinflip` |
| `.tictactoe` | `.ttt`, `.xo` | Play TicTacToe with another player - Type .ttt to start or join a game | `.ttt [room name]` |
| `.roll` | `.dice`, `.d6`, `.rolldice` | Roll dice (e.g. 2d6, d20+3) | `.roll [NdM[+K]]` |

### 04. 🎭 Fun — `.menu fun` (17 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.8ball` | `.magic8`, `.eightball`, `.ask8` | Ask the Magic 8 Ball a yes/no question | `.8ball <question>` |
| `.compliment` | `.praise`, `.compliment` | Get a random compliment | `.compliment [@user]` |
| `.dare` | — | Get a random dare challenge | `.dare` |
| `.flirt` | `.pickup`, `.pickupline` | Get a random flirty pickup line | `.flirt [@user]` |
| `.gayrate` | `.gay` | Playful gay percentage. Reply or mention a user. | `.gayrate (reply or @user)` |
| `.gift` | `.sendgift`, `.give`, `.giftcoins` | Send coins or items to another member | `.gift` |
| `.insult` | `.insultme`, `.burn` | Give a silly insult to a user. Reply or mention to target someone. | `.insult (reply or @user)` |
| `.jail` | `.arrest`, `.lockup` | Jail mugshot card of a user | `.jail @user [crime]` |
| `.joke` | `.jokes` | Get random joke | `.joke` |
| `.meme` | `.memes` | Get random memes | `.meme` |
| `.memegen` | `.makememe` | Make a meme with top (and optional bottom) text | `.memegen top text \| bottom text` |
| `.memesearch` | `.memes`, `.sm`, `.smeme`, `.gifsearch`, `.gif` | Search and get memes | `.memesearch <query>` |
| `.pies` | `.pie`, `.india`, `.malaysia`, `.thailand`, `.china`, `.indonesia`, `.japan`, `.korea`, `.vietnam` | Get random pies images by country | `.pies <country>` |
| `.ship` | `.shipit`, `.match` | Ship two users randomly or mention/reply to specific users. | `.ship (random) OR .ship @user1 @user2 OR reply with .ship` |
| `.truth` | — | Get a random truth question | `.truth` |
| `.wanted` | `.poster` | Wanted poster card of a user | `.wanted @user [crime]` |
| `.wyr` | `.wouldyourather`, `.dilemma` | Would you rather — a random dilemma | `.wyr   \|   .wyr add <A> \| <B>` |

### 05. 🎄 Festive — `.menu festive` (1 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.christmas` | `.xmas`, `.xmascountdown` | Days left until Christmas | `.christmas` |

### 06. 🃏 Prank — `.menu prank` (2 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.crush` | `.secretcrush`, `.wholikesyou` | Fake reveal: someone in this group has a crush on you | `.crush` |
| `.fakecrash` | `.crashscreen`, `.anr` | Send a fake \ | `.fakecrash [app name]` |

### 07. 🐞 Ladybug — `.menu ladybug` (9 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.bug` | `.ladybugfact`, `.bugfact`, `.fact` | Get a random ladybug fact | `.bug` |
| `.crawl` | `.crawlrace`, `.bugrace` | Race a ladybug across the garden | `.crawl` |
| `.garden` | `.ladybuggarden`, `.mygarden` | Show a themed overview of this group | `.garden` |
| `.ladybugfact` | `.bugfact`, `.ladybugfacts`, `.fact` | Get a random ladybug fact | `.ladybugfact` |
| `.speed` | `.nettest`, `.netspeed`, `.lagtest` | Run a multi-sample latency test against WhatsApp | `.speed` |
| `.spots` | `.luck`, `.spotcheck`, `.ladybugluck` | Read your ladybug spots for luck | `.spots` |
| `.swarm` | `.colony`, `.bugswarm` | Show how active this group is today | `.swarm` |
| `.sysinfo` | `.botstat`, `.specs`, `.sysstats` | Show the server and runtime the bot lives on | `.sysinfo` |
| `.wings` | `.flutter`, `.fly`, `.openwings` | Open the wings and see the bot status | `.wings` |

### 08. ⭐ Premium — `.menu premium` (4 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.base64` | `.b64`, `.encode` | Encode text to Base64 (premium) | `.<text>` |
| `.font` | `.fancy`, `.style` | Restyle text in a unicode font (premium) | `.<bold\|italic\|mono\|sans\|wide\|small\|circle\|leet> <text>` |
| `.glitchtext` | `.zalgo`, `.cursed` | Glitch out any text (premium) | `.<text>` |
| `.media:${path}` | `.fast`, `.fdl`, `.quickdl` | Fastest downloader — auto-detects platform (premium) | `.<url>` |

### 09. 🎬 Media — `.menu media` (21 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.M4A/MP4` | `.music`, `.yta`, `.mp3`, `.songdl` | Download audio from YouTube | `.song <name or link>  \|  .song doc <name>  \|  .song voice <name>` |
| `.cardigan` | `.cardigansong` | Taylor Swift — cardigan (song) | `.cardigan` |
| `.download` | `.dl`, `.downloader`, `.media` | Route a media link to the right downloader | `.download <url>  \|  .download` |
| `.facebook` | `.fb`, `.fbdl`, `.facebookdl` | Download Facebook videos | `.,facebook <Facebook URL>` |
| `.igs` | `.igsticker` | Convert Instagram post/reel to sticker (maintains aspect ratio with padding) | `.igs <Instagram URL>` |
| `.igsc` | `.igstickercrop` | Convert Instagram post/reel to a cropped square sticker (short clip) | `.,igsc <Instagram URL>` |
| `.instagram` | `.ig`, `.insta`, `.igdl`, `.reels` | Download Instagram photos/videos/reels | `.<Instagram URL>` |
| `.lbdl` | `.lbfast`, `.fastlink`, `.quickmedia` | Fast downloader (YouTube audio/video and direct links) via Ladybug API | `.lbdl <link>` |
| `.lblyrics` | `.fastlyrics`, `.lblyric` | Find song lyrics via Ladybug API | `.lblyrics <song name>` |
| `.lbmusic` | `.fastmusic`, `.lbmp3`, `.fmp3` | Fast YouTube audio download via Ladybug API | `.lbmusic <song name or link>` |
| `.lbsearch` | `.ytfind`, `.fastsearch`, `.lbsearchyt` | Search YouTube quickly via Ladybug API | `.lbsearch <query>` |
| `.lbtranscript` | `.lbtrans`, `.yttranscript` | Fetch a YouTube transcript via Ladybug API | `.lbtranscript <link or id>` |
| `.lbvideo` | `.fastvideo`, `.lbmp4`, `.fmp4` | Fast YouTube video download via Ladybug API | `.lbvideo [quality] <video name or link>` |
| `.lyrics` | `.lyric`, `.lirik` | Get lyrics of a song | `.<song name>` |
| `.pinterest` | `.pin`, `.pindl`, `.pinterestdl` | Download images/videos from Pinterest | `.pinterest <Pinterest URL>` |
| `.play` | `.playsong`, `.playaudio` | Play a song, or a video with -v, straight from YouTube | `.play <song name or link>  •  .play -v <video name or link>` |
| `.shazam` | `.whatsong`, `.findsong`, `.identify`, `.songid`, `.recognize` | Identify a song from audio, a voice note, a video or a link | `.shazam (reply to audio/video) [start second] \| .shazam <url> \| .shazam status` |
| `.tiktok` | `.tt`, `.ttdl`, `.tiktokdl` | Download TikTok videos | `.,tiktok <TikTok URL>` |
| `.twitter` | `.x`, `.xdl`, `.twitterdl`, `.twdl` | Download Twitter / X videos and images | `.,twitter <X URL>` |
| `.video` | `.ytvideo`, `.ytmp4`, `.mp4` | Download video from YouTube | `.video <name or link>  \|  .video doc <name or link>` |
| `.yts` | `.ytsearch`, `.youtubesearch`, `.yt` | Search YouTube and list the top results | `.yts [count] <search words>` |

### 10. 🔧 Utility — `.menu utility` (13 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.age` | `.datecalc`, `.daysbetween`, `.howold` | Calculate age or days between two dates | `.age <YYYY-MM-DD>  \|  .age <from> <to>` |
| `.bmi` | `.bodycheck`, `.bmicalc` | Calculate BMI from weight (kg) and height (cm) | `.bmi <weight kg> <height cm>` |
| `.calc` | `.calculate`, `.math` | Calculate math expressions | `.calc <expression>` |
| `.clock` | `.worldclock`, `.timezone`, `.whattime` | Show the current time in world timezones | `.clock [city or Area/City]` |
| `.hash` | `.checksum`, `.digest` | Hash text with MD5, SHA1 or SHA256 | `.hash [md5\|sha1\|sha256] <text>` |
| `.json` | `.jsonfmt`, `.formatjson`, `.jsonpretty` | Format, validate or minify JSON | `.json [pretty\|min] <json>` |
| `.jwt` | `.jwtdecode`, `.decodejwt` | Decode a JWT header and payload (does not verify signature) | `.jwt <token>` |
| `.note` | `.notes`, `.memo` | Save, list and delete personal notes | `.note add <text> \| .note list \| .note del <id>` |
| `.pick` | `.choose`, `.decide`, `.pickone` | Pick one option at random from a list | `.pick a \| b \| c   or   .pick a, b, c` |
| `.remind` | `.reminder`, `.remindme` | Set, list, snooze or cancel reminders that ping this chat | `.remind <10s\|5m\|1h\|1d> <what> \| list \| cancel [id] \| snooze <id> <time>` |
| `.tip` | `.tipcalc`, `.splitbill` | Calculate a tip and split a bill | `.tip <bill> [tip %] [people]` |
| `.unit` | `.units`, `.convertunit` | Convert units (length, weight, temperature, data, speed) | `.unit <value> <from> <to>   e.g. .unit 10 km mi` |
| `.weather` | `.w`, `.clima` | Get weather for a city | `.weather <city>` |

### 11. 🤖 AI — `.menu ai` (7 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.ai` | `.gpt`, `.chatgpt`, `.ask` | Chat with AI (ChatGPT-style) | `.ai <question>` |
| `.chatgpt` | `.gpt`, `.gpt4`, `.gpt4o`, `.openai` | Ask ChatGPT (GPT-4o) anything | `.chatgpt <question> [--web] [--model=gpt-4o-mini]` |
| `.imagine` | `.magic`, `.magicai`, `.aiimage`, `.generate` | Generate AI art from text prompt | `.imagine <prompt>` |
| `.img` | `.image`, `.imagine`, `.draw`, `.art`, `.pic`, `.gen`, `.magic`, `.aiimage`, `.generate` | Generate an image from a text prompt | `.img <prompt> [--wide\|--tall\|--square] [--seed=123]` |
| `.lbai` | `.lbask`, `.fastai` | Ask a question via the Ladybug API AI endpoint | `.lbai <question>` |
| `.lbimage` | `.fastimage`, `.lbimg` | Generate an image via the Ladybug API | `.lbimage <prompt>` |
| `.summarize` | `.summary`, `.tldr`, `.brief` | Summarize long text or a replied message | `.summarize <text>  \|  reply to a message with .summarize` |

### 12. 🔍 Info & Jobs — `.menu info` (11 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.bible` | `.verse`, `.scripture`, `.bibleverse` | Read Bible verses, chapters or a random verse | `.bible` |
| `.book` | `.books`, `.booksearch` | Search books by title, author or ISBN | `.<title / author / ISBN>` |
| `.crypto` | `.btc`, `.cryptoprice`, `.coinprice` | Crypto price with 24h change | `.[coin ...] [in usd\|eur\|zar]` |
| `.hn` | `.hackernews` | Hacker News stories (top, new, best, ask, show, job) | `.[top\|new\|best\|ask\|show\|job]` |
| `.hnjobs` | `.hnhiring`, `.whoishiring` | Jobs from the Hacker News "Who is hiring?" thread | `.<keywords>` |
| `.holidays` | `.holiday`, `.publicholidays` | Upcoming public holidays for a country | `.<country code, e.g. US, DE, ZA> [year]` |
| `.ip` | `.iplookup`, `.ipinfo` | Location and ISP of a public IP address | `.<ip address>` |
| `.jobs` | `.jobsearch`, `.findjob`, `.vacancies` | Find jobs on remote job boards | `.<keywords> [remote] [in <place>] [min:60k] [7d] [src:remoteok]` |
| `.jobstats` | `.salary`, `.jobmarket` | Openings, top skills and pay for a role | `.<role or skill> [remote]` |
| `.weather` | `.w`, `.clima`, `.forecast` | Weather and 3-day forecast for a city | `.<city> [imperial]` |
| `.wiki` | `.wikipedia`, `.whatis` | Wikipedia summary of a topic | `.<topic>` |

### 13. 👾 Anime — `.menu anime` (5 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.konachan` | `.konachansfw` | Get random konachan SFW anime images | `.konachan` |
| `.neko` | `.nekosfw` | Get random neko SFW anime images | `.neko` |
| `.quote` | `.animequote`, `.aq` | A random anime quote with the character and show | `.quote` |
| `.random` | `.animerandom`, `.randomanime` | Get random anime data | `.random` |
| `.waifu` | `.waifusfw` | Get random waifu SFW anime images | `.waifu` |

### 14. 🖋️ Textmaker — `.menu textmaker` (18 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.1917` | — | Create 1917 style text effect | `.1917 <text>` |
| `.arena` | — | Create arena text effect | `.arena <text>` |
| `.blackpink` | — | Create blackpink text effect | `.blackpink <text>` |
| `.devil` | — | Create devil text effect | `.devil <text>` |
| `.fire` | — | Create fire text effect | `.fire <text>` |
| `.glitch` | — | Create glitch text effect | `.glitch <text>` |
| `.hacker` | — | Create hacker text effect | `.hacker <text>` |
| `.ice` | — | Create ice text effect | `.ice <text>` |
| `.impressive` | — | Create impre  ssive text effect | `.impressive <text>` |
| `.leaves` | — | Create leaves text effect | `.leaves <text>` |
| `.light` | — | Create light text effect | `.light <text>` |
| `.matrix` | — | Create matrix text effect | `.matrix <text>` |
| `.metallic` | — | Create metallic text effect | `.metallic <text>` |
| `.neon` | — | Create neon text effect | `.neon <text>` |
| `.purple` | — | Create purple text effect | `.purple <text>` |
| `.sand` | — | Create sand text effect | `.sand <text>` |
| `.snow` | — | Create snow text effect | `.snow <text>` |
| `.thunder` | — | Create thunder text effect | `.thunder <text>` |

### 15. 👑 Owner — `.menu owner` (31 commands)

| Command | Aliases | What it does | Usage |
|---|---|---|---|
| `.afk` | `.away` | Enable/disable AFK mode (owner offline auto-reply) | `.afk <on/off> [custom message]` |
| `.anticall` | — | Enable or disable anti-call system | `.anticall on/off` |
| `.antidelete` | `.ad`, `.antirevoke` | Send deleted group and DM messages to the owner | `.,antidelete <on/off>` |
| `.apistatus` | `.apicheck`, `.dlstatus` | Check the Ladybug download API health (owner only) | `.apistatus` |
| `.autobio` | `.setbio`, `.botbio` | Set or auto-rotate the bot's WhatsApp about line | `.autobio` |
| `.autoreact` | `.ar` | Configure automatic reactions to messages | `.autoreact <on/off/set bot/set all>` |
| `.autoread` | `.aread` | Read messages immediately when received (owner only) | `.autoread <on/off>` |
| `.autoreply` | `.autochat`, `.ar` | Toggle the AI auto-responder for DMs | `.autoreply [on\|off]` |
| `.autostatus` | `.astatus`, `.asv` | Auto view and react to status updates (owner only) | `.autostatus [view on/off] [react on/off] [reaction <emoji>]` |
| `.block` | — | Block a user | `.block @user or reply` |
| `.broadcast` | `.bc` | Broadcast message to all chats | `.broadcast <message>` |
| `.channeljid` | `.newsletterjid`, `.cjid` | Get the JID of a WhatsApp Channel from its link (owner only) | `.channeljid <channel link>` |
| `.human` | `.humanmode` | Human-like typing, read receipts, pacing and business presets (owner only) | `.human` |
| `.micro` | `.plus` | Micro Plus: pause pacing, per-chat modes, health check (owner only) | `.micro` |
| `.mode` | `.botmode`, `.privatemode`, `.publicmode` | Toggle bot between private and public mode | `.mode <private/public>` |
| `.newsletter` | `.channel`, `.channelinfo`, `.nl` | Get newsletter information from WhatsApp channel link | `.newsletter <channel link>` |
| `.pmblocker` | `.pmblock`, `.blockpm` | Auto-block users who DM the bot | `.pmblocker on\|off\|status\|setmsg <text>` |
| `.premium` | `.paid`, `.sub` | Manage premium (paid) command access | `.premium <add\|remove\|list> [jid] [days]` |
| `.reload` | `.reloadcmd`, `.reloadcommands` | Hot-reload all command modules without restarting | `.reload` |
| `.reports` | `.bugs`, `.requests`, `.inbox` | Read bug reports and feature requests | `.reports [bug\|feature\|feedback\|rating] \| .reports clear [kind]` |
| `.restart` | `.reboot`, `.restartserver`, `.restartbot` | Safely restart the bot process (owner only, needs confirmation) | `.restart  \|  .restart confirm` |
| `.savestatus` | `.savesm`, `.savest` | Save a replied status to your chat, or auto-save every status | `.,savestatus [on/off]` |
| `.setbotname` | `.setname`, `.botname` | Change bot name | `.setbotname <new name> or reply to a message with .setbotname` |
| `.setbotpp` | `.setppbot`, `.setpp` | Set bot profile picture from image or sticker | `.setbotpp (reply to image or sticker)` |
| `.setmenuimage` | `.setmenuimg`, `.changemenuimage` | Set or change the menu image (owner only) | `.setmenuimage (reply to image/sticker)` |
| `.setnewsletter` | `.setnl`, `.setchannel` | Set or change the newsletter JID for menu forwarding (owner only) | `.setnewsletter <newsletter JID>` |
| `.setprefix` | `.prefix` | Change bot command prefix | `.setprefix <new prefix>` |
| `.sudo` | `.sudouser` | Add or remove sudo users (owner-like privileges) | `.sudo add @user \| .sudo remove @user \| .sudo list` |
| `.suppress` | `.silence`, `.grpmute` | In this group, only owner and admins can use the bot. Other groups stay normal. | `.,suppress <on/off>` |
| `.unblock` | — | Unblock a user | `.unblock @user or reply` |
| `.update` | `.upgrade` | Update bot from configured ZIP URL (Owner Only) | `.update [optional_zip_url]` |

---

*Generated from `bots/ladybug/commands/` in the Ladybug Cloud Platform repository. Aliases work exactly like the main command name; the bot prefix is `.` unless `PREFIX` is changed in the environment.*
