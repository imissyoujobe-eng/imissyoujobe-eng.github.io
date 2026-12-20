# Prenuptial Agreements

Same order as Divorce Me!: quick walkthrough, state and county, ID scan (fills in name and address), pay, then the rest of the questions in English or Spanish (type or talk). It builds a printable prenuptial or postnuptial agreement for the user's state, with signing and filing instructions. This folder is the test version: the PDF is made on the phone and no payment is taken.

- Live: https://imissyoujobe-eng.github.io/prenup/ (on a phone: Add to Home Screen / Install app)
- Source: the private `prenup-app` repo. These files are generated there with `node build-static.js <this folder>`; edit there, not here.
- `android/`: a WebView shell with the whole web app built in (works offline, no permissions). Saving uses the system "Save to" screen; the mic uses the phone's voice typing.

## Android build
- GitHub builds it on every push that touches `prenup/` (workflow `Prenup Android build`). The test APK is on the Releases page as `Prenup-test-N.apk`.
- Package `io.github.imissyoujobe.prenup`. Raise `versionCode` in `android/app/build.gradle` for every Play upload.
- Sign the `.aab` the same way as Hot Keys before uploading to Play.
