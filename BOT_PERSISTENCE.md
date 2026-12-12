# Bot persistence, themes and festive pack

- **Uptime** continues after restarts (lib/bot-shims/preload.js + bot.uptimeCarry in the database).
- **Media** (photos, voice notes, videos, stickers, docs up to 16 MB) is saved on arrival to data_<id>/media and mirrored to MongoDB GridFS (MEDIA_CLOUD_MB, default 400).
- **Bot state** (session keys + data_<id>) is zipped to MongoDB when it changes and restored on boot (lib/persist.js). Set MONGODB_URI on Render, or use a persistent disk.
- **Site themes**: Admin > Appearance > Site themes (Christmas is live by default).
- **Festive bot commands**: .festive .christmas .newyear .santa .xmasgreet .giftidea .wishlist .secretsanta .advent .xmasjoke .xmasquote .snow
