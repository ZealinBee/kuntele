# Decisions

A running log of choices made while building, and why. Newest milestone last.

## Agreed before starting

- **Local first, deployment later.** Development runs natively on the Mac
  (`make dev`). Docker Compose is deferred: Docker on macOS cannot use the GPU,
  so local Whisper inside a container would be CPU-only and slow. The seams
  needed for deployment (user ownership, storage adapter, config from env,
  provider interfaces) are built now regardless.
- **Claude model: the lightest one.** `CLAUDE_MODEL` defaults to
  `claude-haiku-5-5` for every AI call, to keep costs low. Every response is
  cached in the `ai_cache` table.
- **Intensive minutes** are counted as active time in sessions, dictation and
  review, with an idle cutoff (not just audio played).
- **Merging or splitting a sentence that has a review card:** the card stays on
  the first resulting sentence and its schedule is reset.
- **Milestone order changed:** Claude, Voikko and vocabulary (was 6) now come
  before the listening cycle (was 5), so the Reveal step is complete when it
  lands. Dictation (4) ships with rules and the seed puhekieli table; the
  Claude and Voikko fallbacks plug in one milestone later.

## Milestone 1: scaffolding

### Backend

- **Python 3.13, pinned.** The machine's default is 3.14, but the ML packages
  needed in milestone 2 (mlx, ctranslate2) are safer on 3.13.
- **`ANTHROPICS_API_KEY` is accepted as an alias** for `ANTHROPIC_API_KEY`,
  because the existing `.env` spells it that way.
- **Integer primary keys**, not UUIDs. Simpler to read and debug. Every query
  filters by `user_id`, so ids being guessable does not expose other users'
  data.
- **Enums are stored as strings**, not database enum types, so adding a value
  never needs a migration. The allowed values live in `app/models/enums.py`.
- **`UTCDateTime` column type.** SQLite drops timezones and Postgres keeps
  them. This type makes every datetime timezone-aware UTC in Python on both.
- **Named constraints** (a naming convention on the metadata) so migrations are
  identical on SQLite and Postgres. Alembic runs in batch mode because SQLite
  cannot alter tables in place.
- **Migrations are applied by `make dev`**, not by the app on startup. If the
  database is missing, the app stops with a message saying what to run.
- **A test checks that migrations and models agree**
  (`tests/test_migrations.py`). If a model changes without a migration, it
  fails.
- **Single user without login:** `get_current_user` in `app/deps.py` always
  returns the default user. Adding authentication later means changing that one
  function.
- **`ai_cache` has no `user_id`** on purpose: a gloss for a Finnish word is the
  same for everyone.
- **All tables were created up front**, including those used by later
  milestones, since the data model was agreed in the plan. Later milestones may
  add columns through new migrations.
- **Dictation attempts store a snapshot of the reference text**, and their
  links to sentences are `SET NULL` on delete, so history survives transcript
  edits.

### Frontend

- **shadcn/ui components are vendored in `src/components/ui`** and themed
  entirely by the tokens in `src/index.css`. `next-themes` was removed in
  favour of a 60-line theme provider (`src/lib/theme.tsx`).
- **shadcn's `accent` token means "hover surface"**, so the brand accent has
  its own token, `lake` (teal). `feature` is the one deep-ink hero surface (the
  countdown); it stays dark in both themes.
- **Theme is stored in `localStorage`** so it applies before first paint (an
  inline script in `index.html`). The Settings page also saves it to the
  server.
- **One shortcut registry** (`src/lib/shortcuts.ts`). Components declare
  shortcuts with `useShortcut`; the `?` overlay lists whatever is registered,
  so it can never go out of date. Supports sequences such as `g d`.
- **TypeScript types for the API are written by hand** for now, next to the
  hooks that use them (`src/features/*/api.ts`). They could be generated from
  the OpenAPI schema later if they become a burden.
- **Fonts are bundled** (Fraunces and Inter via Fontsource), so the app works
  offline and makes no third-party requests.
- **Finnish page names** appear as small labels above the English titles
  (Kirjasto, Kertaus, Sanasto, …).
