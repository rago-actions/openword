# Contributing to OpenWord

OpenWord is maintained by Ramesh Jonathan Godishela (jonathan@godishela.com)
and released under the [MIT License](LICENSE). By submitting a contribution,
you agree it is licensed under the same MIT License.

## Ground rules

- **Never commit secrets.** No `.env`, Supabase `service_role` key, Apple `.p8`
  key, or keystores. Only `EXPO_PUBLIC_*` values belong in the app, and only in
  your local `.env` (copy from `.env.example`). Server secrets go in
  `supabase secrets set`.
- **Never commit user data.** No database dumps, screenshots with real names, or
  push tokens.
- **Keep it small.** One change per pull request. Don't refactor code you
  didn't need to touch.
- **The app is 18+ and India-only.** Don't add features that collect more
  personal data (phone numbers, location, contacts) without updating
  `PRIVACY_POLICY.md` and discussing it first.

## Setup

Requirements: Node 20+, npm, an Expo account, and a physical phone. Google and
Apple sign-in do **not** work in Expo Go or most simulators.

```bash
npm run setup                 # checks Node, installs deps, creates .env, validates it
# fill in .env with your own dev Supabase + Google values, then:
npm run check:env
npx eas-cli login
npm run build:dev:android     # or build:dev:ios — once, install it on your phone
npm run dev                   # start the dev server
```

Use your **own** Supabase project for development, not production. Full
backend and sign-in setup is in `DEPLOYMENT.md`.

## Workflow

1. Branch from `main`: `feature/short-name` or `fix/short-name`.
2. Make the change.
3. Run `npm run check`. It must pass.
4. Open a pull request into `main` with:
   - what changed and why
   - how you tested it (device + OS)
   - screenshots for UI changes
5. The maintainer reviews and merges. Don't merge your own PR.

Don't push directly to `main`.

## Checks before opening a PR

```bash
npm run check         # typecheck + expo-doctor + Android bundle; must pass
```

Then test on a real phone:

- Sign in (Google, and Apple on iOS) and sign out
- Mark today / yesterday as read, with and without a note
- Turn on airplane mode, mark a day, reconnect — it should sync
- Create, join, rename, and leave a Carecell
- Change the reminder time

## Database changes

- All schema lives in `supabase/schema.sql`. Once production is live, put
  changes in a new file under `supabase/migrations/` named
  `YYYYMMDD_description.sql` instead of editing old SQL.
- Every new table needs **row level security enabled** and explicit policies.
  Default to "users can only see their own rows".
- Writes that need to bypass RLS go through a `security definer` function with
  `set search_path = public`, a check that `auth.uid()` is not null,
  `revoke all ... from public`, and `grant execute ... to authenticated`.
  Follow `create_carecell` / `join_carecell` as examples.
- Never trust IDs or names sent from the app in edge functions — look them up
  from the database (see `supabase/functions/send-push`).

## Handy commands

| Command | What it does |
| --- | --- |
| `npm run setup` | First-time setup (safe to re-run) |
| `npm run dev` | Start the dev server for your dev build |
| `npm run check:env` | Validate `.env` (missing values, placeholders, leaked secret keys) |
| `npm run typecheck` | TypeScript check |
| `npm run doctor` | Expo SDK / dependency health check |
| `npm run check` | Everything required before a PR |
| `npm run build:dev:android` / `build:dev:ios` | Build a dev app with EAS |
| `npm run wireframes` | Regenerate `docs/wireframes/*.svg` after editing `scripts/wireframes.py` (needs Python 3) |

## Code style

- TypeScript, functional React components, hooks.
- Supabase calls go through `lib/supabase.ts`; sign-in code lives in
  `lib/socialAuth.ts`.
- Handle the offline case for anything that writes reading progress (see
  `lib/offlineQueue.ts`).
- Install packages with `npx expo install <pkg>` so versions match the Expo SDK.
- Comments explain *why*, not *what*.

## Commits

- Present tense, short summary: `Fix streak reset at midnight`.
- One logical change per commit.
- No AI attribution lines (`Co-authored-by`, `Assisted-by`, etc.).

## Releases

Only the maintainer builds and submits to the stores. When a change should ship,
bump `version` in `app.json` (and `package.json`) in the PR.

## Reporting problems

Open a GitHub issue with steps to reproduce, device and OS, and app version
(from the store listing or the build you installed). For security issues, email jonathan@godishela.com instead of
opening a public issue.
