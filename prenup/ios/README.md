# Prenuptials Now! for iPhone

A native iPhone shell around the same web app as the site and the Android version. The iPhone does the ID
reading (Apple Vision), voice typing, payment (Apple in-app purchase), saving, printing and sharing.

- Bundle ID: `squeezeproductions.prenuptialsnow` (can't be changed once the app is on App Store Connect)
- `prepare.sh` copies the web app in and makes the Xcode project from `project.yml` (XcodeGen).
- Every push runs the app in Apple's iPhone simulator (workflow `Prenup iPhone check`). The Apple purchase itself is skipped
  there when Apple's test store has no products (a known Apple bug), so check a purchase in TestFlight.
- `codemagic.yaml` at the top of the repo makes the signed build and uploads it to TestFlight. It only runs when
  someone presses Start new build, and it never sends the app to App Store review.

## First-time setup
1. developer.apple.com > Identifiers: add App ID `squeezeproductions.prenuptialsnow`.
2. developer.apple.com > Profiles: add an App Store Connect profile for it, with the certificate Divorce Me! uses.
3. App Store Connect > Apps > New App: iOS, "Prenuptials Now!", that bundle ID.
4. Codemagic: add this repository, then Team settings > codemagic.yaml settings > Code signing identities >
   iOS provisioning profiles > Fetch profiles, and pick the new one. Start the build
   "Prenuptials Now! to TestFlight".

## Payments
Four consumable in-app purchases, with exactly these product IDs:
`prenup_agreement` $19.99, `postnup_agreement` $22.99, `prenup_vault_addon` $19.99, `postnup_vault_addon` $22.99.
They need the Paid Apps agreement, tax and bank details in App Store Connect. Until they exist, TestFlight copies
show the practice payment (no charge). An App Store copy never does; it says payment isn't available. Send the four
products to review together with the app.

`APP_STORE_ID` in `project.yml` is the app's Apple ID number from App Store Connect, so Share and Rate open the App Store.

Vault purchases are checked with Apple by the Supabase function `verify-vault-purchase-apple` (in the app source,
`vault/functions`). Deploy it before switching on `require_play_check`, or iPhone vault codes won't be able to upload.
