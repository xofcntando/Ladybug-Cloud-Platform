# Ladybug WhatsApp (Android)

A native WebView app that shows only the WhatsApp console of Ladybug Cloud (`https://lbcloud.ntando.bot.cd/#/web`).
The user agent contains `LadybugWA/1.0`, which switches the site into WhatsApp-only mode (`public/js/waonly.js`,
`public/css/waonly.css`): no dashboard, storage, pay or admin pages, no app bar or tab bar.

Native features: real Android notifications (the web Notification API is bridged), tap opens the exact chat, a foreground
service keeps the connection alive in the background (switchable in console Settings), file attachments, voice notes
(mic permission), downloads, offline screen, back button minimises.

## Build (no Gradle needed)
Needs a JDK 17 and the Android SDK (platform android-34, build-tools 34.0.0), then:

    KS=/path/to/ladybugwa.jks KSPASS=... VC=2 VN=1.1 ./build.sh   # edit the SDK paths at the top of build.sh

Output: `build/ladybug-whatsapp.apk`. Copy it to `public/downloads/ladybug-whatsapp.apk`. Always sign updates with the
same keystore (never commit it) or Android refuses to update the app. Bump `VC` for every release.
The site serves it at `/download/whatsapp`.
