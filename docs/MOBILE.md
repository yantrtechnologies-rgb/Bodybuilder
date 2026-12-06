# Bodybuilder for Android and iOS

`mobile/` holds one app for everyone: **Bodybuilder**, app ID `in.xolnet.bodybuilder`. Owners, staff and members of
every gym sign in to the same app and see their own gym's name, logo and colour, exactly as on the website.

It is a Capacitor shell that opens https://bodybuilder.xolnet.in. So:

- **Website changes reach app users at once, with no store update.** A new store build is needed only when `mobile/`
  changes (icon, splash, permissions, plugins, version).
- Sign-in works as on the website (the session is kept in the app's own storage; no cookies, no server change).
- The app-only features below are in the website's code (`src/lib/native.ts`) and switch on only inside the app.
  **They appear in the app after the next normal deploy of the website.**

Where it stands (4 December 2026): the Android test build (APK) and Play build (AAB, unsigned) build on this PC. The
APK was run in an Android emulator: it opens the live site; and against a local copy of the server with the new code,
sign-in, staying signed in after closing, the share sheet, links opening the right page, the back button and the camera
scanner (up to Android's camera permission question) all worked. Not tested: a real phone, scanning a real QR code,
a real payment from inside the app, and anything on iOS — the iOS project is prepared but has never been compiled.

Why this way, and not the alternatives:

| Option | Verdict |
|---|---|
| **Capacitor, one app, loads the live site** (chosen) | Android and iOS from one project, same pattern as Superstar, no server changes, instant updates. |
| Capacitor with the website copied inside the app | Opens a little faster, but every website change needs a store update and review, and the server needs a new setting (`CORS_ORIGINS`). Can be switched to later. |
| Trusted Web Activity | Android only, no camera scanner or share sheet, and nothing for the App Store. |
| One app per gym (white-label) | A separate listing, build and review for each gym, and Apple rejects look-alike apps from one developer (guideline 4.2.6). Not needed: the single app already shows each gym's branding. |

## What the app adds to the website

Describe these in the App Store review notes; Apple rejects apps that are only a website in a frame (guideline 4.2).

- **Camera scanner.** Members tap **Scan** on their home screen to scan the gym's entrance QR and check in. Front-desk
  staff tap **Scan with camera** on Attendance to scan a membership card with the phone, with no USB scanner.
- **Vibration** when a check-in goes through or is refused.
- **Payments on top of the app.** Razorpay's page opens in a browser sheet over the app, where UPI apps and saved
  cards work; closing it returns to the same screen, which refreshes itself.
- **Share sheet.** "Share link" for member referrals opens WhatsApp, Messages and so on.
- **Links open in the app** (after the set-up in "Links that open the app"): the entrance QR scanned with the phone's
  own camera, a gym's public page, password-reset links, invoices, and the return from a plan payment.
- **Android back button**, a branded splash screen and icon, and a plain "You're offline" page with Try again.

**Honest view of the Apple risk:** this list is real but modest. The strongest addition would be **push notifications**
(payment due, membership expiring, class reminders); the server already produces these reminders, but push needs a
Firebase project and an Apple push key, so it is a separate piece of work. If Apple rejects under 4.2, push is the
first thing to add. Google does not have this rule.

## Store rules that decide whether the app is accepted

### 1. Gym owners paying for their Bodybuilder plan — hidden in the app (decided 6 December 2026)

Owners can pay for Starter / Professional / Premium through Razorpay in **Settings → Subscription**. That is a
digital subscription to software. Apple (guideline 3.1.1) and Google (Payments policy) require such purchases made
inside an app to go through **their** billing, where they keep 15–30%. An app that sells it through Razorpay instead
is normally **rejected by Apple**, and can be removed by Google.

Decision: **option A**. Inside the app, Settings → Subscription shows the plan, its end date, usage and past
payments, and lets an owner stop an autopay that is already running. It shows no prices, no Pay or autopay buttons
and no hint about where to pay. The website is unchanged. This takes effect in the app with the next website deploy;
**do not submit to the stores before that deploy.** The options that were considered:

| Option | What it means | Risk |
|---|---|---|
| **A. Hide plan purchase in the app** (chosen) | In the app only, the Subscription tab shows the plan and its end date but no prices, no Pay buttons and no "pay on the website" hint. Owners pay on the website in a browser, as now. Apple allows this for apps that go with a paid web service (3.1.3(f)). | Lowest. A small code change. |
| B. Leave it as it is | Nothing to build. | Apple will very likely reject. Google may accept at first, but can remove the app later. |
| C. Add Apple and Google billing | Owners could buy in the app. | Weeks of work, 15–30% of every plan payment, and autopay would have to be rebuilt on each store's system. |
| D. Google only: alternative billing in India | Google lets Indian developers offer their own payment next to Google's, for a reduced fee, after enrolling. | Paperwork with Google, still a fee, does not help with Apple. |

### 2. Members paying their gym — allowed

A gym membership is a real-world service, used outside the app. Both stores allow (Apple in fact requires) payment
for such things by an outside gateway (Apple 3.1.3(e); Google's policy names gym memberships as an example). The
member "Pay online" button can stay in both store builds. Say so in the review notes.

### 3. Deleting an account — not built yet, both stores ask for it

- **Apple** (5.1.1(v)): an app where people can create an account must let them start deleting it from inside the app.
  Gym owners can register in the app, so this applies.
- **Google**: the listing needs a web address where a user can ask for their account and data to be deleted.

Bodybuilder has no deletion feature today (`STATUS.md`: "Member data deletion workflow" is open). Smallest thing that
satisfies both: a "Delete my account" request in Profile / Settings that records the request and e-mails you, plus a
page on www.xolnet.in describing it. This should be done before submitting to Apple.

### 4. Other things reviewers check

- A working **test login** (below). Without one Apple rejects straight away.
- The privacy policy must be reachable from the listing and should mention what the app collects (see Data safety).
- New **personal** Google accounts must run a closed test with at least 12 testers for 14 days before going public.
  An **organisation** account (XOLNET TECHNOLOGIES PRIVATE LIMITED, with its D-U-N-S number) skips this. Use that.
- Store rules change. Check the current wording on the day you submit.

## Building

The Android builds can be made on this PC or by GitHub; the iOS build needs a Mac, and GitHub's cloud Mac does it.

### On this PC (Android)

Needs Android Studio (installed) and Node. In PowerShell, from the `mobile` folder:

```powershell
npm install
```

```powershell
npx cap sync
```

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"; $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"; cd android; .\gradlew assembleDebug bundleRelease
```

- Test build: `mobile/android/app/build/outputs/apk/debug/app-debug.apk` — copy to any Android phone and install.
- Play build: `mobile/android/app/build/outputs/bundle/release/app-release.aab`.

The first build downloads Gradle and a Java 21 toolchain by itself and takes several minutes. The test APK is
about 44 MB and the Play bundle about 17 MB; most of that is the camera scanner.

Every upload to Google Play needs a higher version number. Before building, set it, counting up each time:

```powershell
$env:APP_VERSION_CODE = "2"; $env:APP_VERSION_NAME = "1.0.2"
```

### On GitHub (Android and iOS)

`.github/workflows/mobile.yml` runs when `mobile/` changes on `main`, or on demand: GitHub → **Actions → Mobile
apps → Run workflow**. Each run's **Artifacts** hold the test APK, the Play AAB and an iPhone-simulator build.
Version numbers come from the run number, so every build can be uploaded. Cloud Mac minutes are charged at ten times
the normal rate on a private repository, which is why it does not run on every push.

### Signing — only you do this, and nothing secret goes in the repo or in a chat

**Android upload key** (once). In PowerShell, in a folder outside the project, e.g. `D:\Keys`:

```powershell
& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -v -keystore bodybuilder-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
```

It asks you to choose a password. Keep the file and the password somewhere safe and backed up (a password manager).
With Play App Signing (the default), a lost upload key can be replaced by Google; the file should still never be shared.

Then either:

- **Sign on this PC:** create `mobile/android/keystore.properties` (git ignores it) with these four lines, and build
  as above. The AAB comes out signed.

  ```
  storeFile=D:/Keys/bodybuilder-upload.jks
  storePassword=<your password>
  keyAlias=upload
  keyPassword=<your password>
  ```

- **Sign on GitHub:** repository → Settings → Secrets and variables → Actions → add `ANDROID_KEYSTORE_BASE64`,
  `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`upload`), `ANDROID_KEY_PASSWORD`. To copy the key file as text:

  ```powershell
  [Convert]::ToBase64String([IO.File]::ReadAllBytes("D:\Keys\bodybuilder-upload.jks")) | Set-Clipboard
  ```

**iOS signing** is done by Apple's servers during the GitHub build, with an App Store Connect API key (below).
There is no certificate to make by hand.

## Google Play — checklist

1. **Account.** https://play.google.com/console → create a developer account as an **organisation**. One-time
   **US$25**. Needs the company's D-U-N-S number, a phone and e-mail to verify, and the website.
2. **Create app.** Name `Bodybuilder`, default language English (India), App, Free.
3. **Upload** the signed `app-release.aab` under Testing → **Internal testing**, add your own e-mail as a tester,
   install it from the link and try it. Then promote to Production.
4. **Store listing.**
   - Short description (80 characters max): `Gym management: members, check-ins, payments and classes in one app.`
   - Full description: who it is for (gym owners, staff, members), then the features: member records and plans,
     QR check-in, invoices and online payment of gym fees, classes and personal training, workouts and weight
     tracking, reminders. Say that a gym must be registered on Bodybuilder and that members get their login from
     their gym.
   - App icon 512×512: `mobile/assets/icon-only.png` resized. Feature graphic 1024×500: to be made.
   - Screenshots: at least 2 phone screenshots (4–8 is better): member home with the membership card, check-in
     success, payments, owner dashboard, attendance, members list. Take them on a phone or the emulator.
   - Category: Health & Fitness (or Business). Contact e-mail and website.
5. **Privacy policy:** https://www.xolnet.in/privacy-policy
6. **Data safety** — suggested answers, check them against the privacy policy:
   - Collects data: **Yes**. Encrypted in transit: **Yes**. Users can request deletion: **Yes** (once rule 3 is done).
   - Shared with third parties: **No** (Razorpay, the e-mail and SMS senders act as service providers).
   - Personal info — name, e-mail, phone, date of birth, gender: collected, for app functionality and account management.
   - Health and fitness — weight, workout logs, health notes entered by the gym: collected, app functionality.
   - Financial info — purchase history (invoices and payments). Card and UPI details are entered on Razorpay's
     page and never reach Bodybuilder.
   - Photos — profile photo, optional. App activity — check-ins and bookings.
   - Location, contacts, advertising ID, tracking: **not collected**. No ads.
7. **App access:** "All or some functionality is restricted" → give the test logins (below).
8. **Content rating** questionnaire (no violence, no user-to-user chat → rated for everyone), **Target audience**
   18+ (simplest), **Ads:** none, **Account deletion** web address (rule 3).
9. **Payments declaration:** state that members pay gyms for physical gym services, and what you decided for rule 1.
10. After the first upload: Play Console → Test and release → App integrity → App signing → copy both **SHA-256**
    fingerprints (app signing key and upload key) for "Links that open the app".

## Apple App Store — checklist (no Mac needed)

1. **Account.** https://developer.apple.com/programs/enroll/ → enrol as an **organisation**. **US$99 per year**.
   Needs the D-U-N-S number and someone with authority to sign for the company. Approval can take days.
2. **Register the app ID.** developer.apple.com → Certificates, Identifiers & Profiles → Identifiers → **+** → App IDs
   → Bundle ID `in.xolnet.bodybuilder`, tick **Associated Domains**.
3. **Create the app.** App Store Connect → Apps → **+** → New App: iOS, name `Bodybuilder` (if taken, e.g.
   `Bodybuilder Gym CRM`), bundle ID as above, SKU `bodybuilder-ios`.
4. **API key for the cloud build.** App Store Connect → Users and Access → Integrations → App Store Connect API →
   Generate API Key, role **App Manager**. Download the `.p8` file (offered only once); note the Key ID and Issuer ID.
5. **GitHub secrets:** `APPLE_TEAM_ID` (developer.apple.com → Membership), `ASC_KEY_ID`, `ASC_ISSUER_ID`,
   `ASC_KEY_P8_BASE64` (the `.p8` file as text, same PowerShell command as for the Android key).
6. **Build.** GitHub → Actions → Mobile apps → Run workflow. The cloud Mac builds, signs and uploads. After Apple
   processes it (10–30 minutes) it appears under **TestFlight**; install the TestFlight app on an iPhone to try it.
7. **Listing.** Subtitle (30 characters): `Gym members, check-ins, fees`. Description and keywords as for Google.
   Screenshots for the 6.9-inch iPhone size (required) — from TestFlight on a recent iPhone, or from the simulator
   build. Support URL https://www.xolnet.in/contact, privacy policy URL https://www.xolnet.in/privacy-policy.
8. **App Privacy** answers: same facts as Google's Data safety. Contact info, health & fitness, purchase history,
   photos, user ID — all "linked to the user", none "used to track you".
9. **Review notes** — paste something like this, with the test logins:
   > Bodybuilder is the companion app for gyms that use the Bodybuilder service. Native features: camera scanner for
   > QR check-in (member home → Scan; staff → Attendance → Scan with camera), haptic feedback, share sheet, universal
   > links. Payments made in the app are members paying their gym for a physical gym membership (guideline 3.1.3(e)),
   > processed by the gym's own Razorpay account. The app does not sell digital content.

   The last sentence is true once the website has been deployed with rule 1 in place.
10. Export compliance: the app declares it uses only standard HTTPS encryption, so there is no extra form.

**With a Mac instead of GitHub:** install Xcode and Node, then in `mobile`: `npm install`, `npx cap sync ios`,
`npx cap open ios`. In Xcode pick the App target → Signing & Capabilities → choose your team, then Product → Archive
→ Distribute App → App Store Connect.

## Test login for reviewers

Both stores need working logins. On the live site, register a gym kept only for review (e.g. "Review Gym"), approve
it in the platform console, give it a plan with all features, add a few sample members, and create three logins:
an **owner**, a **receptionist** and a **member**. Print that gym's entrance QR (Attendance → Gym QR) and attach the
image to the review notes so the reviewer can try the scanner. Type the passwords only into the stores' own forms.
Leave two-step login off for these accounts.

## Links that open the app (after the first store upload)

Until this is done everything still works; links to the site simply open in the phone's browser instead of the app.

1. Deploy the website once (the server answers `/.well-known/assetlinks.json` and
   `/.well-known/apple-app-site-association` from this version on).
2. Add two settings the usual way (`AWS.md` → Server settings), then run the sync command there:
   - `/bodybuilder/env/ANDROID_APP_CERT_SHA256` — the SHA-256 fingerprints from Play Console, separated by a comma
   - `/bodybuilder/env/APPLE_TEAM_ID` — the 10-character Team ID
3. Check: https://bodybuilder.xolnet.in/.well-known/assetlinks.json shows the fingerprints.

These are public identifiers, not secrets.

## Changing the app

- Icon or splash: edit `mobile/scripts/make-assets.mjs` (it draws them from the dumbbell mark), run `npm run assets`
  in `mobile/`, commit.
- Permissions and app links: `mobile/android/app/src/main/AndroidManifest.xml`, `mobile/ios/App/App/Info.plist`,
  `mobile/ios/App/App/App.entitlements`. The list of pages that open in the app is in three places that must match:
  the manifest, `APP_LINK_PATHS` in `server/src/app.js`, and `LINKABLE` in `src/lib/native.ts`.
- Plugins or app name: `mobile/package.json`, `mobile/capacitor.config.json`, then `npx cap sync`.

## What only the owner can do

1. Say yes to building account deletion (rule 3) and to deploying the website with the app features.
2. Open the Google Play account (US$25 once) and the Apple developer account (US$99 a year), both as the company.
3. Make the Android upload key and keep it and its password safe; create the App Store Connect API key.
4. Enter the signing secrets in GitHub (or `keystore.properties` on this PC).
5. Create the review gym and its three logins.
6. Fill in the listings, data-safety and privacy forms, accept the stores' agreements, and press Submit.
