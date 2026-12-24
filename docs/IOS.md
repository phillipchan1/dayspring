# iOS (Tauri) — App Store, TestFlight, IAP, Sign in with Apple

Dayspring on iPhone/iPad is the same Vite app wrapped by **Tauri 2**, not Capacitor.
Bundle ID: `com.phillipchan.dayspring` · Team: `4629AQ24Z2`

Product IDs (must match App Store Connect + code):

| Plan | Product ID | App Store price | Web (Stripe) price |
|---|---|---|---|
| Monthly | `dayspring_monthly` | **$7.99/mo** | $7/mo |
| Annual | `dayspring_annual` | **$69.99/yr** | $64/yr |

The two columns differ on purpose — Apple's price tiers are .99-based, so there is no
$7.00 tier. Nothing in the app renders the web figure on iOS: `displayPrice()`
(`src/features/paywall/prices.ts`) returns StoreKit's localised `displayPrice`, or null
while it loads, and the buttons drop the price rather than print one Apple won't honour.
If you change pricing, update App Store Connect **and** `PREVIEW_PRODUCTS` in
`src/lib/appleIap.ts`, then re-run `npm run screenshots:appstore`.

In-app, the first-run trial is the **app-managed reverse trial** (`ONBOARDING_REQUIRE_CARD=false`)
— never enable card-first on iOS builds.

> ⚠️ **Decide before you create the products: do NOT add a 14-day introductory
> offer on top of the app-managed trial.**
>
> Every new account already gets 14 free days in-app, granted by `ensureProfile()`
> with no card and no store involved. If the App Store products *also* carry a
> 14-day free trial, an iOS user gets **28 free days** and reaches the paywall
> having paid nothing, while a web user on Stripe converts straight to paid at
> day 14. Same product, double the free runway, entirely by accident.
>
> Recommended: create both products with **no introductory offer**, matching
> Stripe. The subscribe button then charges immediately — which is exactly what
> the paywall copy now says on iOS.
>
> If you decide you *do* want an Apple intro offer, the code already handles it
> correctly (`appleStatusToPlan` maps a `FREE_TRIAL` offer to `plan = 'trialing'`
> and records `trial_ends_at`) — but shorten the app-managed trial to match, or
> you are giving away the difference.

**IAP architecture:** StoreKit 2 on device (`tauri-plugin-purchases`) → `/api/apple/verify` (JWS + App Store Server API) → `profiles`. Lifecycle: App Store Server Notifications V2 → `/api/webhooks/apple`. RevenueCat is optional (legacy webhook at `/api/webhooks/revenuecat`); prefer the first-party Apple path.

---

## Phase A — External setup (you must do this in dashboards)

### A1. App Store Connect

1. [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list) — ensure App ID `com.phillipchan.dayspring` exists with **Sign in with Apple** and **In-App Purchase** enabled.
2. [App Store Connect](https://appstoreconnect.apple.com) → **My Apps → +** → New App
   - Platforms: iOS
   - Name: Dayspring
   - Bundle ID: `com.phillipchan.dayspring`
   - SKU: `dayspring-ios`
3. **Subscriptions** → create group **Dayspring Premium**:
   - `dayspring_monthly` — $7.99 / month, **no introductory offer** (see the warning above)
   - `dayspring_annual` — $69.99 / year, **no introductory offer**
4. **Users and Access → Integrations → In-App Purchase** — create an API key (.p8). Note Key ID + Issuer ID.
5. **App Information** — note the numeric **Apple ID** (for production JWS verification).
6. **App Store Server Notifications V2** → Production + Sandbox URL:
   `https://dayspring-eosin.vercel.app/api/webhooks/apple`

### A2. Sign in with Apple (Apple Developer)

1. App ID → enable **Sign in with Apple**.
2. Create a **Services ID** e.g. `com.phillipchan.dayspring.auth`:
   - Domains: `dayspring-eosin.vercel.app`
   - Return URL: `https://<your-project-ref>.supabase.co/auth/v1/callback`
3. Create a **Sign in with Apple Key** (.p8) → note Key ID + Team ID. Never commit the `.p8`.

### A3. Supabase Auth

Dashboard → Authentication → Providers → **Apple**:

- Enable
- Client IDs: Services ID **and** App ID `com.phillipchan.dayspring` as required
- Secret: JWT from the Sign in with Apple `.p8`
- Redirect allowlist: `https://dayspring-eosin.vercel.app/auth/callback` + web origin

Dashboard → Authentication → Sign In / Up → **Allow manual linking: on**.

Offering both Google and Apple means the same person can end up with two
accounts. Supabase links identities automatically when both providers report the
same *verified* email, which covers most of it — but Apple's "Hide My Email"
issues a per-app relay address that can never match the Google one, so that sign-in
silently starts a second, empty account instead. Manual linking powers Settings →
Account → **Add Apple / Add Google**, which attaches the second provider to the
session that is already signed in, so it works through the relay. Without the
switch the button is there but Supabase rejects the call.

It prevents the split; it cannot merge two accounts that already hold entries.
Ownership is spread across ~20 tables plus Stripe and a unique
`apple_original_txn`, so there is deliberately no merge path — prevention only.

The native apps (iOS + Mac) register the `dayspring` custom scheme — iOS via
`Info.ios.plist` `CFBundleURLSchemes`, both via `tauri.conf.json`
`plugins.deep-link`. `@tauri-apps/plugin-deep-link` delivers the URL to
`initDeepLinkAuth` (`src/lib/auth.ts`): `onOpenUrl` while the process is
already running, `getCurrent` when the link cold-launched the app.

| URL | Effect |
|---|---|
| `dayspring://auth-callback?code=…` | Finish OAuth. Highest priority if a batch also contains `open`. |
| `dayspring://open` | Open the installed app. Trailing slash / empty query are fine. No navigation (not the paywall). |

On Mac a warm `open` shows, unminimizes, and focuses the main window (the same
APIs as the Dock-reopen path, so a ⌘W-hidden window comes back). On iOS the OS
activates the app when it delivers the scheme; the listener only has to ignore
OAuth. Web ignores these URLs. Universal links / AASA are out of scope.

### A4. Vercel environment variables

| Variable | Purpose |
|---|---|
| `APPLE_ISSUER_ID` | App Store Connect API issuer |
| `APPLE_KEY_ID` | In-App Purchase key id |
| `APPLE_PRIVATE_KEY` | Full `.p8` PEM contents |
| `APPLE_APP_APPLE_ID` | Numeric App Store app id (production verify) |
| `APPLE_BUNDLE_ID` | Optional; defaults to `com.phillipchan.dayspring` |
| `REVENUECAT_WEBHOOK_SECRET` | Legacy — unused by the first-party Apple path |

Also ensure iOS **build-time** `.env.local` has `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

Optional client overrides:

| Variable | Default |
|---|---|
| `VITE_APPLE_IAP_MONTHLY_PRODUCT_ID` | `dayspring_monthly` |
| `VITE_APPLE_IAP_ANNUAL_PRODUCT_ID` | `dayspring_annual` |
| `VITE_TERMS_URL` | `/terms` (served from `public/legal/terms.html`) |
| `VITE_PRIVACY_URL` | `/privacy` (served from `public/legal/privacy.html`) |

The legal pages are hosted by our own Vercel app — `dayspring.app` does **not** resolve, so
any link pointing there is dead and would fail review. `vercel.json` rewrites `/terms` and
`/privacy` to the static files; `lib/legal.ts` makes them absolute inside Tauri.

Apply BOTH migrations to Supabase, in order:

1. `20260730120000_apple_iap_columns.sql` — extra Apple columns on `profiles`
2. `20260730130000_apple_original_txn_unique.sql` — makes `apple_original_txn` **unique**, so one
   App Store subscription can never entitle two Dayspring accounts (the classic
   "signed in with Google, then with Apple, then tapped Restore" double-entitlement).
   It aborts with the offending ids if duplicates already exist.

Per the memory note on this project: apply these in the Supabase **SQL editor**, not via `db push`.

---

## Automated TestFlight builds

`.github/workflows/ios-release.yml` builds a signed IPA and uploads it to
TestFlight on **every push to `master`** (and on manual **Run workflow**), in
parallel with the macOS alpha build and the Vercel deploy. ~20–30 min on
`macos-latest`; concurrency group `ios-testflight`, so a newer push cancels an
in-flight build. Pushes that only touch `docs/`, `api/`, `supabase/` or Markdown
don't trigger it — none of that reaches the IPA.

What it does:

1. Stamps the version as `<major>.<minor>` from `package.json` + the **commit
   count** on the ref (`git rev-list --count HEAD`) as the patch, used for both
   `CFBundleShortVersionString` and `CFBundleVersion`. Not `github.run_number`
   (what `release.yml` uses for desktop) — this workflow's counter starts at 1
   and would collide with the builds already uploaded by hand.
2. Asks App Store Connect whether that build number is already taken for this
   marketing version and bumps past it if so
   (`scripts/appstore-next-build-number.mjs`). No-op in the normal case; it only
   matters when re-running the workflow on an already-uploaded commit.
3. `tauri ios init --ci` → `scripts/ios-postinit.sh`.
4. `tauri ios build --export-method app-store-connect` — signed IPA, automatic
   signing via the App Store Connect API key.
5. `xcrun altool --upload-app` → App Store Connect → TestFlight.

**Why there's a postinit step.** Unlike most Tauri projects, `src-tauri/gen/apple/`
is committed here — icons, `Info.plist`, `project.yml` and all. `tauri ios init`
regenerates that tree (Tauri's placeholder icon catalog; a plist merged from
`Info.ios.plist` that has historically dropped keys), so `scripts/ios-postinit.sh`
restores the committed icon catalog, re-asserts the plist keys that matter
(export compliance, the three usage strings, the `dayspring://` scheme, the
orientation lock) and fails the build if any icon still carries an alpha channel.
Init is still needed for what *isn't* committed: Pods, `Externals/`, the workspace.

### One-time setup

The App Store Connect app record already exists (builds were uploaded by hand
through 1.0.224.207), so this is just secrets.

| Secret / variable | Status | Value |
|---|---|---|
| `VITE_API_BASE_URL` | **repo variable** | Empty → `https://dayspring-eosin.vercel.app`. Set to a `*.workers.dev` origin only for a Workers preview IPA. |
| `VITE_BACKEND` | optional repo variable | `workers` only for that preview IPA. Leave unset in production. |
| `VITE_SUPABASE_URL` | ✅ already set | same as the desktop build |
| `VITE_SUPABASE_ANON_KEY` | ✅ already set | same as the desktop build |
| `APPLE_TEAM_ID` | ✅ already set | `4629AQ24Z2` |
| `APPSTORE_KEY_ID` | **add** | App Store Connect API **Key ID** |
| `APPSTORE_ISSUER_ID` | **add** | App Store Connect API **Issuer ID** |
| `APPSTORE_PRIVATE_KEY` | **add** | **base64** of the `AuthKey_XXXX.p8` |
| `IOS_CERTIFICATE` | optional | base64 of an Apple **Distribution** `.p12` |
| `IOS_CERTIFICATE_PASSWORD` | optional | that `.p12`'s export password |
| `IOS_MOBILE_PROVISION` | optional | base64 of an App Store `.mobileprovision` |

The three `APPSTORE_*` values come from the **Team Keys** tab (key `JY2WZLDR95`,
"Github Actions", role Admin). An App Store Connect API team key is scoped to the
Apple Developer *account* (everything is under Phillip Chan / `4629AQ24Z2`), not
to one app, so the same key serves nuvo and Dayspring — mint a second only if you
want to revoke them independently.

**Set them by pipe, never by paste.** A trailing newline on the Key ID or Issuer
ID goes straight into the JWT and Apple answers 401 — the same 401 a completely
wrong key gives:

```bash
printf '%s' 'JY2WZLDR95' | gh secret set APPSTORE_KEY_ID --repo phillipchan1/dayspring
```

```bash
base64 -i ~/Downloads/AuthKey_JY2WZLDR95.p8 | tr -d '\n' | gh secret set APPSTORE_PRIVATE_KEY --repo phillipchan1/dayspring
```

⚠️ **These are not the `APPLE_KEY_ID` / `APPLE_ISSUER_ID` / `APPLE_PRIVATE_KEY`
already in Vercel.** Those are an **In-App Purchase** key (Users and Access →
Integrations → *In-App Purchase* tab) used by `/api/apple/verify` and
`scripts/asc-setup-iap.mjs`; it has its own issuer and cannot upload builds or
read `/v1/apps`. The upload key is the **App Store Connect API** tab, role
**Admin** or **App Manager**. If you ever need to mint a fresh one, download the
`.p8` (once only) and `base64 -i AuthKey_XXXXXXXXXX.p8 | pbcopy`.

This is the one mistake that actually happened (run 32039640943, 2026-08-17), and
it is nasty because both key types sign a valid JWT — only Apple's 401 tells them
apart, and it used to surface eight minutes in, at `exportArchive`, disguised as a
missing provisioning profile. Check a key before trusting it:

```bash
node scripts/asc-auth-check.mjs --key-id XXXXXXXXXX --issuer-id YYYY-YYYY --key-path ~/Downloads/AuthKey_XXXXXXXXXX.p8
```

CI now runs the same check right after decoding the key, so a bad credential fails
in about a minute with the reason spelled out.

The `IOS_*` trio is a fallback for when automatic signing fails; leave them unset
and the API key handles signing. **Never point them at `APPLE_CERTIFICATE`** —
that's the Developer ID cert `release.yml` uses for the DMG, and TestFlight
requires an Apple Distribution cert instead.

**Target signing** (what new iOS CI should converge on; today's job still uses
`tauri ios build --export-method app-store-connect`):

```text
xcodebuild archive / -exportArchive
  -allowProvisioningUpdates
  -authenticationKeyPath $APPLE_API_KEY_PATH
  -authenticationKeyID $APPLE_API_KEY
  -authenticationKeyIssuerID $APPLE_API_ISSUER
  CODE_SIGN_STYLE=Automatic
```

Required secrets for that path: `APPSTORE_KEY_ID`, `APPSTORE_ISSUER_ID`,
`APPSTORE_PRIVATE_KEY`, `APPLE_TEAM_ID`. No `.p12`, no hand-made provisioning
profile. See `docs/cloudflare-migration/cutover.md`.

After the first green run: App Store Connect → TestFlight → Internal Testing →
add yourself; then enable **Automatic Updates** in the TestFlight app.

## Xcode Cloud

Xcode Cloud archives the committed Tauri project (`src-tauri/gen/apple/app.xcodeproj`,
scheme `app_iOS`, bundle `com.phillipchan.dayspring`) and uploads to TestFlight.
Custom scripts live next to that project at
[`src-tauri/gen/apple/ci_scripts/`](../src-tauri/gen/apple/ci_scripts/)
([Writing custom build scripts](https://developer.apple.com/documentation/xcode/writing-custom-build-scripts)).
They mirror the pre-archive half of `ios-release.yml` (Node 20, Rust stable +
`aarch64-apple-ios`, `npm install`, `pod install` if the Podfile lists pods,
`scripts/ios-postinit.sh`). Signing and the TestFlight upload are native Cloud
steps. **The GitHub workflow is still in place** until Cloud is proven.

The workflow itself is created in Xcode on a Mac (**Integrate → Create Workflow…**),
not in this repo. Leave **Manage Version and Build Number** on. Do **not** let
the scripts stamp `CFBundleVersion` / `CURRENT_PROJECT_VERSION` — set
**Next Build Number** in App Store Connect → Xcode Cloud → Settings above the
latest TestFlight build first
([docs](https://developer.apple.com/documentation/xcode/setting-the-next-build-number-for-xcode-cloud-builds)).

### Environment variables to set on the workflow

Secret values: mark **Secret**. Never commit them. Same names as
`.github/workflows/ios-release.yml`.

| Variable | Secret? | Value |
|---|---|---|
| `VITE_SUPABASE_URL` | yes | same as the desktop / GH iOS secret |
| `VITE_SUPABASE_ANON_KEY` | yes | same as the desktop / GH iOS secret |
| `VITE_API_BASE_URL` | no | `https://dayspring-eosin.vercel.app` |
| `VITE_RELEASE_CHANNEL` | no | `appstore` (required — a TestFlight IPA promoted to App Review is this binary) |
| `APPLE_DEVELOPMENT_TEAM` | no | `4629AQ24Z2` |

`ci_post_clone.sh` and `ci_pre_xcodebuild.sh` fail the build if any of these are
missing, or if `VITE_RELEASE_CHANNEL` is not `appstore`. They never print the
anon key.

Do **not** add the GH `APPSTORE_*` / `IOS_*` signing secrets — Xcode Cloud signs
and uploads. Xcode Cloud already provides `CI`, `CI_XCODE_CLOUD`,
`CI_BUILD_NUMBER`, `CI_PRIMARY_REPOSITORY_PATH`, `CI_XCODE_SCHEME`.

## Local / TestFlight commands

Building by hand is still supported (and is what to fall back on if CI is
broken), but merging to `master` is now the normal path.

```bash
# Dev on simulator or plugged-in device
npm run tauri:ios:dev

# Release IPA for App Store Connect / TestFlight
# Build number must exceed the last uploaded CFBundleVersion — CI now uses the
# commit count (488 and climbing), so a manual build must clear that too.
npm run tauri:ios:build -- --build-number "$(git rev-list --count HEAD)" --verbose
```

`CFBundleShortVersionString` comes from `src-tauri/tauri.conf.json`. CI rewrites
it in place (never committed); a local build uses whatever is committed, so check
it matches `package.json` first, or `scripts/ios-preflight.mjs` will say so.

IPA path: `src-tauri/gen/apple/build/arm64/Dayspring.ipa`

Upload with **Transporter**, then App Store Connect → TestFlight → Internal Testing.

> **Note:** If Xcode/Transporter says your Apple ID session expired, open Xcode → Settings → Accounts and re-sign in before uploading.

Sandbox IAP: iPhone Settings → App Store → Sandbox Account.

### Troubleshooting CI

| Symptom | Fix |
|---|---|
| Fails at "Configure App Store Connect API key" | One of the three `APPSTORE_*` secrets is missing or empty |
| Fails at "Verify App Store Connect credentials" with 401 | Wrong key *kind*, mismatched key/issuer, **or a trailing newline** in `APPSTORE_KEY_ID` / `APPSTORE_ISSUER_ID` — all four look identical to Apple. The workflow now trims; set secrets by pipe, not paste. `scripts/asc-auth-check.mjs` prints the causes |
| `No profiles for 'com.phillipchan.dayspring' were found` | Same 401, caught late (pre-2026-08-17 runs had no preflight). Not a provisioning problem |
| Upload rejected: build number already used | Shouldn't happen (step 2 resolves it); check the fallback warning in the log — the ASC lookup failed |
| Upload rejected: icon alpha channel (90717) | `ios-postinit.sh` should catch this first; regenerate icons and recommit `src-tauri/gen/apple/Assets.xcassets/` |
| Build not in TestFlight | App Store Connect → Activity; check email for compliance questions |
| Upload rejected (SDK too old) | Bump `runs-on:` to `macos-26` in `ios-release.yml` |

## Building with Xcode 27

The app builds with the iOS 27.3 SDK (Xcode 27.3) on tauri 2.13.1 / tao 0.38.0 / wry
0.58.2. In the iOS 27.3 simulator it launches on iPhone Duo, iPhone 17 and iPad, and on
the Duo it keeps running through every pose.

- **tauri 2.13 is the floor.** 2.11 does not compile with Xcode 27.3 (its Swift build
  step fails). 2.12 is on tao 0.37, which loses a `dayspring://` URL that *launches* the
  app; `initDeepLinkAuth` needs it. Fixed in tao 0.38 (tauri-apps/tao#1376).
- **UIScene.** The iOS 27 SDK requires the scene lifecycle. `UIApplicationSceneManifest`
  names tao's `TaoSceneDelegate`, with multiple scenes off. It lives in `project.yml` and
  `Info.ios.plist`, and `ios-postinit.sh` re-asserts it. The app also launched without it
  on iOS 27.3, but others report a launch abort (tauri-apps/tauri#15719), so keep it.
- **Release builds need Rust's `llvm-tools`** (`rustup component add llvm-tools`).
  Xcode 27 hides Swift entry points that are not `public`, and `tauri-plugin-purchases`
  0.2.1 has one. `swift-rs` repairs it only when `llvm-tools` is installed; without it,
  expect a link error for `_init_plugin_purchases`.

**CI is pinned** to the `xcode-27` runner with Xcode 27.3 selected in `ios-release.yml`,
because `macos-latest` changes Xcode by itself. When moving it, change the
`select-xcode` step, then run `node scripts/guard-public-ci.mjs --write-allowlist`:
`scripts/guard-public-ci.allowlist.json` hashes the workflow steps.

## App icons

The mark is a sunrise (amber `#e0a64e`) — `src-tauri/icon-appstore.svg`, rasterised to
`src-tauri/icon-1024.png`, which is the committed source of truth for every generated size.
Full-bleed square on purpose: Apple applies its own corner mask, so a rounded source leaves
transparent corners.

```bash
npx tauri icon src-tauri/icon-1024.png
python3 scripts/flatten-ios-icons.py
```

⚠️ **The second command is not optional.** `tauri icon` writes every PNG as RGBA even from an
opaque source, and Apple rejects an App Store icon that merely *has* an alpha channel —
upload fails with "Invalid Image Path ... can't be transparent nor contain an alpha channel",
and smaller slots render a black box behind the icon on device. The script is iOS-only:
Android adaptive icons need their transparency, and macOS ships as a DMG rather than through
the Mac App Store.

After `tauri ios init`, re-check `gen/apple/app_iOS/Info.plist` for the privacy keys and `dayspring://` URL scheme (Tauri merges `Info.ios.plist` inconsistently; the committed file is the source of truth — patch the generated plist if keys are missing before shipping).

### Pre-upload checklist

- [ ] Sign in with Apple (cold start + return from Safari)
- [ ] Google sign-in via deep link
- [ ] Mic / photo permission prompts (no crash)
- [ ] Photo picker offers videos: a short clip lands as a poster with a play mark and plays in the viewer; a clip over 40 MB is refused with the one-sentence notice; a photo still goes in as before (`ios_capture.rs`, D-037)
- [ ] Sandbox purchase monthly + annual unlock entitlement
- [ ] Restore purchases after reinstall
- [ ] No Stripe checkout links reachable on iOS
- [ ] App-managed 14-day trial still granted on first sign-in

**App Store Review Guideline 3.1.2** — the most common rejection reasons for a
subscription app. `AppleSubscriptionTerms` renders the disclosure and both links
on every screen that sells; verify they actually work on device:

- [ ] Paywall shows length, price and that it auto-renews, before purchase
- [ ] Prices come from StoreKit (not hardcoded `$64`/`$7`) — check on a non-US sandbox storefront
- [ ] `https://dayspring-eosin.vercel.app/terms` and `/privacy` both return 200 **after deploy**
- [ ] Both links open in Safari from the iOS paywall, not a dead tab inside the webview
- [ ] Swap the contact address in both pages if you don't want a personal Gmail public
- [ ] "Restore purchases" is visible without scrolling past the buy buttons

**Cross-platform entitlement** — guideline 3.1.3(b) lets us honour a web
purchase, but only if we never steer users off-platform to buy:

- [ ] A Stripe subscriber signing in on iPhone is entitled with no paywall shown
- [ ] An Apple subscriber on web/desktop sees "manage in App Store", never the Stripe portal
- [ ] `/api/stripe/checkout` returns 409 `managed_by_apple` for an Apple-billed account

## iPhone Duo

| Pose | Points | Safe area (top / right / bottom / left) | Layout |
|---|---|---|---|
| Closed | 466 × 678 | 0 / 84 / 34 / 0 | Phone: tab bar, one column |
| Open, wide | 951 × 669 | 0 / 84 / 34 / 0 | Rail |
| Open, upright | 669 × 951 | 82 / 0 / 34 / 0 | Rail, icons only; room controls under the title |

Measured on the iPhone Duo simulator (iOS 27.3, SDK 27.3) in a bare WKWebView app, not in
the Tauri build. Half-folded reports the same as open. Turned either way, the strip stays on
the right. A portrait-only orientation list does not stop the inner display going wide.

- The phone/rail line is **639px**, in `useIsMobile()` and every matching media query.
- Folding must never remount the editor. `JournalFrame` is one tree for both layouts,
  and `JournalFrame.test.ts` folds it to check.
- The status bar and camera can sit down one side, so left and right insets differ.
  Use `--safe-left` / `--safe-right`, never assume they match.
- Preview: `?__preview=screens&surface=editor` at the sizes above.

The native build needs the iOS 27.1 SDK or later to fill the inner display: see
[Building with Xcode 27](#building-with-xcode-27).

### Facing pages

Opened wide, Pages is a book: the wall and its tools left of the fold, a page
from top to bottom right of it (`useFacingPages`, `data-facing` on `.pg`). There
is always a page on the right. Until one is tapped it is the newest with words on
it, which is not a visit: it is not in the history, and folding shut returns to
the list. Reading only: Write still takes the whole screen. Ascent, Lamp and
Altar set their masthead across the fold (`.room-head` in global.css), and the
floating appearance button stays off everything but the writing page.

The app cannot ask WebKit about the hinge, so this goes by shape (landscape touch
screen, 900-999 wide, 600 or taller) and assumes the fold is the middle of the
screen. UIKit reports the hinge's angle (`UIHinge`) but not its position.
