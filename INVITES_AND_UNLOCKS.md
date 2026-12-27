# Invite gifts, saved numbers and unlocks

## Saved numbers (before the bot answers)
`bots/ladybug/utils/contactBook.js` keeps `database/contacts.json`. On every incoming message the handler calls
`contactBook.ensureSaved()` **before** the PM blocker, AFK, auto-reply or any command runs:

- the bot's own number (plus LID and name) is saved, also when the connection opens
- the sender's number is saved (phone JID, LID, name, first/last seen, message counts)
- new numbers are written synchronously (temp file, rename, read-back, one retry); repeat messages flush every 30s
- LID-only senders are kept and mapped to the phone number as soon as it is known

`.botcontact` sends the bot's contact card. Owner: `.contacts`, `.contacts check <number>`, `.contacts export` (a .vcf).

## Invite gifts
| Command | What it does |
|---|---|
| `.invitebot` | your code + wa.me link (aliases `.myinvite`, `.refer`) |
| `.usecode LB-XXXXXX` | a new user enters who invited them (a first DM containing the code works too) |
| `.invitestats` | your count, earnings, next milestone |
| `.invitegifts` | reward table |
| `.invitetop` | leaderboard |
| `.claimgift` | pays your pending coins/diamonds into the wallet of the chat you send it in |
| Owner `.setinvite` | coins, diamonds, cap, groups on/off, on/off (env: `INVITE_COINS`, `INVITE_DIAMONDS`, `INVITE_DAILY_CAP`) |
| Owner `.invitebonus @user 1000 [diamonds]` | extra gift |

Adding a new person to a group the bot is in also counts. Rules: once per person ever, never self or in a loop,
invitee must be new (first seen within 72h), daily cap per inviter (default 20).

## Unlocks (invites + activity)
`.unlocks` shows everything with progress bars. Perks:

| Perk | Command | Needs |
|---|---|---|
| Daily Check-in Streak | `.checkin` | 20 messages |
| Lucky Spin (24h) | `.luckyspin` | 1 invite |
| Inviter Daily Gift | `.dailygift` | 3 invites |
| Custom Title | `.settitle` | 5 invites |
| Mystery Box (3 days) | `.mysterybox` | 10 invites + 100 messages |
| Legend Crate (weekly) | `.legendcrate` | 50 invites + 500 messages |

Also `.badges` (9 collectible badges) and `.ladybugcard` (profile). The inviter is told when an invite opens a perk,
and a person is told when their activity opens one. Tests: `node test/invite-gifts.test.js`.
