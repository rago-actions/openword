# OpenWord — Deployment Guide (iOS & Android)

## 1. Prerequisites
- Node.js (LTS) & npm
- A free **Supabase** account (`https://supabase.com`)
- An **Expo** account (`https://expo.dev`)
- For Android Play Store: Google Play Developer account ($25 one-time)
- For iOS App Store / TestFlight: Apple Developer Program ($99/year)

## 2. Backend Setup (Supabase)
1. Create a new Supabase project and copy your **Project URL** and **anon public key** from **Project Settings -> API**.
2. Open **SQL Editor**, paste `supabase/schema.sql`, and run it.
3. In **Authentication -> Providers -> Email**, **disable** the Email provider. Sign-in is Google / Apple only.
4. Create `.env` from `.env.example` and fill in every value:
   ```bash
   cp .env.example .env
   ```

## 3. Sign-in Setup (Google + Apple)

### Google (Google Cloud Console -> APIs & Services)
1. Create a project, then configure the **OAuth consent screen** (External, app name "OpenWord", your support email, privacy policy URL). Publish it to **In production** so any Google account can sign in.
2. Create three **OAuth client IDs** under **Credentials**:
   - **Web application**: no redirect URIs needed. Put it in `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`.
   - **iOS**: bundle ID `com.godishela.openword`. Put it in `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`, then copy its **iOS URL scheme** (`com.googleusercontent.apps....`) into `app.json` and replace `com.googleusercontent.apps.REPLACE_WITH_IOS_CLIENT_ID`.
   - **Android**: package `com.godishela.openword` plus a **SHA-1 fingerprint**. Create one Android client per SHA-1:
     - the EAS signing key: `eas credentials -p android` shows the SHA-1
     - the **Play App Signing** key: Play Console -> Test and release -> App integrity -> App signing
     > If you skip the Play App Signing SHA-1, Google login works in EAS builds but fails with `DEVELOPER_ERROR` in the Play Store build.
3. Supabase -> **Authentication -> Providers -> Google**: enable it. Under **Client IDs**, add the Web client ID and the iOS client ID, comma-separated. Turn on **Skip nonce checks**, which iOS Google Sign-In needs. No client secret is needed for native sign-in.

### Apple
1. In Apple Developer -> **Identifiers**, the App ID `com.godishela.openword` needs the **Sign in with Apple** capability. EAS enables it automatically on the first iOS build because `ios.usesAppleSignIn` is `true`.
2. Supabase -> **Authentication -> Providers -> Apple**: enable it and add `com.godishela.openword` under **Client IDs**. No secret key is needed for native iOS sign-in.
3. **Token revocation on account deletion** (required by Apple): in Apple Developer -> **Keys**, create a key with **Sign in with Apple** enabled for the App ID and download the `.p8` (it can be downloaded only once). Then:
   ```bash
   npx supabase secrets set APPLE_TEAM_ID=XXXXXXXXXX APPLE_KEY_ID=XXXXXXXXXX APPLE_BUNDLE_ID=com.godishela.openword
   npx supabase secrets set APPLE_PRIVATE_KEY="$(cat AuthKey_XXXXXXXXXX.p8)"
   ```
   Never commit the `.p8` file.

## 4. Deploy Edge Functions
```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase functions deploy send-push
npx supabase functions deploy revoke-apple
```
`send-push` only delivers Carecell encouragements. Daily reading reminders are scheduled on each phone, so no server cron job is needed.

## 5. Install & Test on a Device (Development Build)
Google and Apple sign-in are native modules, so **Expo Go cannot sign in**. Build a development client once:
```bash
npm install
npm install -g eas-cli
eas login
eas init
eas build --profile development --platform android   # install the APK on your phone
eas build --profile development --platform ios       # register devices first: eas device:create
npx expo start --dev-client
```
Verify: sign in with Google (Android + iOS) and Apple (iOS); create a Carecell on one account and join it from another; check the roster, check-ins and encouragements; then test **Plan -> Settings -> Delete Account** with an Apple account.

## 6. Build Installable Preview Apps (Test Push Notifications)
```bash
npm install -g eas-cli
eas login
eas init
eas build --profile preview --platform android
eas build --profile preview --platform ios
```
- Android `preview` outputs an `.apk` link you can share directly for testing.
- iOS `preview` builds for internal distribution / TestFlight registration.

## 7. Production Store Submission
1. Host `PRIVACY_POLICY.md` at a public URL (no login wall) and set it in `EXPO_PUBLIC_PRIVACY_POLICY_URL`.
2. Build production binaries:
   ```bash
   eas build --profile production --platform all
   ```
3. Submit:
   - **Google Play:** Upload the `.aab` in Play Console, complete **Data safety** (include your web account-deletion URL), set **Target audience** to **18 and over** only, and submit. New personal developer accounts must first run a **closed test with 12+ testers for 14 days**.
   - **Apple App Store:** Upload via App Store Connect / `eas submit`, set the age rating questionnaire to match an 18+ audience, verify **Plan -> Settings -> Delete Account** works for reviewers, and submit.
