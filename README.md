# OpenWord v4 — Complete Store-Ready Physical Bible & Carecell App

Built with **React Native (Expo)** and **Supabase**.

## Screenshots

<p align="center">
  <img src="docs/screenshots/signin.png" width="200" alt="Sign-in screen" />
  <img src="docs/screenshots/today.png" width="200" alt="Today's reading" />
  <img src="docs/screenshots/carecell.png" width="200" alt="Carecell group" />
  <img src="docs/screenshots/plan.png" width="200" alt="Yearly reading plan" />
</p>

<sub>Previews rendered with sample data; names are fictional.</sub>

Screen layouts and navigation flow: [docs/WIREFRAMES.md](docs/WIREFRAMES.md)


## What's New in v4
- **1024×1024 App Icons & Native Splash Screen Configured:** Includes `assets/images/icon.png` (opaque 1024×1024 PNG for iOS App Store), `assets/images/adaptive-icon.png` (transparent 1024×1024 PNG for Android), and `assets/images/splash-icon.png` wired into `app.json` via `expo-splash-screen`.
- **Carecell Leader Tools (`carecell.tsx` + `schema.sql`):**
  - **Rename Carecell:** Leaders can tap `Manage` on their Carecell to fix typos or rename their group.
  - **Remove Accidental Joiners:** Leaders can remove a member from the Carecell roster with confirmation.
  - **Safe Leader Hand-Off:** If a leader leaves a Carecell that still has members, leadership automatically promotes the longest-standing member (or deletes the empty Carecell if nobody remains) via the `leave_carecell_safely` RPC so groups are never orphaned.
- **Ready-to-Host Privacy Policy & Web Deletion Page (`PRIVACY_POLICY.md` + in-app link):** Includes both Apple Guideline 5.1.1(v) in-app deletion and Google Play Data Safety web deletion instructions, plus a clickable Privacy Policy link inside **Plan → Settings**.

## Quick Start
1. `npm install`
2. Run `supabase/schema.sql` in the **Supabase SQL Editor**.
3. Copy `.env.example` to `.env` and fill in `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, and your hosted `EXPO_PUBLIC_PRIVACY_POLICY_URL`.
4. Deploy push notifications: `npx supabase functions deploy send-push`
5. Test locally: `npx expo start`
6. Build for phones / stores: `npx eas build --profile preview` (or `--profile production`)
