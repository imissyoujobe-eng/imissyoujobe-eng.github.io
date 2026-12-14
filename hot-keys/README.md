# Hot Keys

Shortcuts, commands and tricks for Windows, Mac, Linux, iPhone, iPad and popular apps, in one searchable app.

- `index.html`, `data.json`, `fonts/`: the web app. Live at https://imissyoujobe-eng.github.io/hot-keys/
- `privacy.html`: the privacy policy for the Play listing.
- `data-src/`: the shortcut lists. Edit a `.txt` file, then run `python3 data-src/build.py data.json` to rebuild `data.json`.
- `android/`: the Play Store app, a small WebView shell with the whole web app built in (works offline, no permissions).

## Android build
- GitHub builds it on every push that touches `hot-keys/` (workflow `Hot Keys Android build`). Download `hot-keys-aab` and `hot-keys-apk` from the run's Artifacts.
- Package `io.github.imissyoujobe.hotkeys`. Raise `versionCode` in `android/app/build.gradle` for every Play upload (1 = 1.0.0).
- Local build: JDK 17 and the Android SDK (platform 36, build-tools 36.0.0), then `./gradlew bundleRelease` in `android/`.

## Sign
- Sign the unsigned `app-release.aab` with your upload key before uploading, the same way as Joystik:
  https://imissyoujobe-eng.github.io/pocket-arcade/sign/ (in the browser, nothing is uploaded), or
  `jarsigner -keystore signing.keystore -digestalg SHA-256 -sigalg SHA256withRSA app-release.aab my-key-alias`
- Never commit the key or its passwords.
