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

## Milestone 2: import pipeline and library

- **Jobs run on one worker thread inside the API server**
  (`app/jobs/inprocess.py`), behind a small `JobQueue` interface. One at a time
  is deliberate: two Whisper models at once would fight over memory. Jobs live
  in the `jobs` table, so they survive a restart: waiting jobs are picked up
  again, and a job that was running is marked failed with a "Try again" button
  (a half-finished transcription cannot be resumed).
- **Progress is polled, not pushed.** The library refetches once a second
  while anything is importing, and stops when nothing is. This was simpler and
  sturdier than SSE for a single user; the endpoint shape would not change if
  SSE were added later.
- **mlx-whisper is the local default on Apple Silicon**; faster-whisper has no
  Metal backend. Both are optional extras, so a deployment that only uses
  hosted transcription does not install PyTorch.
- **mlx-whisper reports progress only through a tqdm bar**, so the provider
  swaps that bar for a stand-in during the call (`_TqdmStandIn` in
  `app/transcription/local.py`). It is the one hack in the pipeline. Progress
  moves once per 30-second window, so very short clips jump from 25% to done.
- **A colloquial Finnish prompt** is given to Whisper so it writes what was
  said (mä, oon) instead of tidying it into written Finnish. Each window is
  conditioned on the previous text so the style carries through the clip.
- **Hosted providers** (OpenAI, Groq) share one class, since both speak the
  OpenAI transcription API. Audio is cut at pauses into chunks of up to 10
  minutes to stay under the 25 MB upload limit. They are covered by unit
  tests but have not been run against the live services (no keys yet).
- **If a provider returns no word timestamps**, word times are estimated by
  spreading each segment's words over its duration in proportion to their
  length. Rough, but sentence playback keeps working.
- **Sentence segmentation** (`app/finnish/segmentation.py`) splits on
  sentence punctuation or a pause of 0.9 s, with Finnish exceptions: ordinals
  and dates ("16. tammikuuta"), dotted abbreviations ("esim."), initials. A
  pause after a comma or ordinal needs 2 s to split. Runs longer than 28 words
  or 14 s are cut at a comma, or else at the longest pause.
- **Words per minute** counts only time spent speaking (the sum of sentence
  durations), so music or silence does not make a speaker look slow.
- **Audio is stored as mono AAC (.m4a), loudness-normalized.** The original
  upload is deleted once the import succeeds, and kept if it fails so it can
  be retried.
- **The waveform outline is computed at import** (20 points per second) and
  stored next to the audio, so the player can draw long clips instantly.
- **Tags are lowercased** so "Uutiset" and "uutiset" are the same tag.
- **The clip page uses the browser's built-in audio player for now.** The
  waveform player and transcript editor replace it in milestone 3.

## Milestone 3: player and transcript editor

- **The audio engine is separate from the waveform**
  (`frontend/src/features/player/engine.ts`). It wraps one `<audio>` element
  and adds what a listening trainer needs: time updated every animation frame,
  playing one stretch and stopping or looping at its end, and speed. The
  waveform (wavesurfer.js) only draws and seeks. Dictation and review can
  therefore reuse the engine without a waveform.
- **Reading the player's time does not re-render the page.** Components
  subscribe to one value with `usePlayerState(selector)`; only the active
  sentence and the active word re-render as audio plays.
- **Playing "one sentence" adds 50 ms before and 120 ms after** so no syllable
  is clipped. The editor plays the exact stretch instead (`exact: true`), since
  there the point is to hear where the boundary falls.
- **Between two sentences, the earlier one stays current.** A pause belongs to
  the sentence before it.
- **Editing text keeps word timings** (`backend/app/finnish/realign.py`): the
  old and new words are aligned, unchanged words keep their times, and changed
  or added words share the time of the words they replace. Karaoke
  highlighting therefore still works after a correction.
- **Moving a boundary does not move word times**; words are only clamped to
  stay inside the sentence.
- **Boundaries may overlap a neighbour slightly.** Pulling an edge outward to
  rescue a clipped syllable is more useful than forbidding overlap.
- **Merge keeps the first sentence's id; split keeps it for the first half.**
  As agreed, the review card stays with that sentence and is reset. A "hard"
  flag on the second sentence of a merge moves to the merged sentence.
- **Every edit endpoint returns the whole clip**, which replaces the cached
  copy. Merges and splits change several sentences, so this is simpler than
  patching the cache.
- **After a nudge, the audio next to that boundary plays** (1.2 s), so each
  adjustment is heard immediately.
- **Space always means play/pause** on a clip, even when a button has focus.
  Enter still activates the focused button.
- **shadcn's CLI quirk:** `npx shadcn add` writes `import { cn } from "cn"` and
  installs a stray `cn` package (it does not resolve the `@/lib/utils` alias
  with TypeScript 7). After adding a component, change the import to
  `@/lib/utils` and run `npm uninstall cn`.

## Milestone 4: dictation and the Finnish-aware diff

The diff lives in `backend/app/finnish/` as pure functions (no database, no
network), with about 200 test cases.

- **Pipeline:** normalize (`normalize.py`) → align words (`align.py`) →
  classify each pair (`dictation.py`).
- **Alignment is Needleman-Wunsch with a similarity-based cost.** Pairing two
  words costs less the more alike they are, so "kauppaan" lines up with
  "kaupassa" rather than being reported as one missing and one extra word.
- **Every word gets one of three verdicts:** correct, equivalent (different
  letters, but not a listening error) or error with categories.
- **Equivalent means one of three things:** a spoken/written variant
  (mä/minä), a number written the other way (26 / kaksikymmentäkuusi /
  kahdeskymmeneskuudes), or a compound written apart (koulu matka). These
  count as right in the score.
- **Puhekieli equivalence** (`puhekieli.py`) is a seed table of about 170
  pairs plus a handful of regular sound patterns (miks/miksi, onks/onko,
  sanonu/sanonut, punanen/punainen, vaikee/vaikea, talos/talossa,
  kouluu/kouluun). Two words are equivalent when they can stand for the same
  written form. The participle rule is deliberately narrow so a missed plural
  (koulu/koulut) is still an error. Phrases of unequal length (niinku / niin
  kuin, emmä / en minä) are listed separately.
- **Spelling categories are found by "folding":** if two words become equal
  once doubled vowels are collapsed, it is a vowel-length error; likewise
  doubled consonants and ä/ö. A word can have more than one (tapaan/tappan).
- **Wrong ending without Voikko is a guess:** the words must share their
  first four letters (after collapsing doubles, since stems change that way).
  Stem changes like katu/kadun are missed until Voikko supplies real lemmas
  (milestone 5); `classify_pair` already accepts a lemmatizer.
- **Number error** means both sides are numbers with different values, or one
  side is digits and the other is not a number.
- **Accuracy = right words / (transcript words + extra words).** Equivalent
  words count as right. No partial credit for near misses.
- **Hints are recorded but do not lower the score.** They will lower the
  review rating instead (milestone 7).
- **"The transcript is wrong"** marks the attempt as not counted, deletes its
  error rows so they stay out of statistics, and opens the sentence for
  correction on the spot.
- **Each error category has its own colour and its own mark** (underline
  style, strike-through, box or fill), defined once in `index.css`, so they
  can be told apart without colour.
- **No waveform in dictation:** its shape would give away the number of
  words. A plain progress bar shows the position in the sentence.
- **Shortcuts while typing use modifiers** (plain keys go into the answer).
  Option combinations are matched by physical key (`event.code`), because on
  macOS Option+L types "¬" rather than "l".
- **Speed keys changed from `[` `]` to `,` `.`** because brackets need a
  modifier on Finnish keyboards.

## Milestone 5: Claude, Voikko and vocabulary

- **Voikko is not installed on the development machine.** Homebrew cannot
  build libvoikko on macOS 14 (a dependency fails to compile). The Voikko code
  path is therefore covered by tests with a stand-in lemmatizer but has not
  been run against the real library. Everything degrades as designed: the
  Settings page reports Voikko as missing, and Claude supplies lemmas.
- **Claude is called through one function**, `AIClient.complete_json`
  (`backend/app/ai/client.py`), which always asks for JSON matching a schema
  (structured outputs). Prompts are in `ai/tasks.py`, caching in `ai/cache.py`.
- **Model and effort:** `claude-haiku-5-5` at `effort: "low"`. These are
  small, well-defined tasks.
- **The cache key** is a hash of the task kind, the model, a prompt version
  and the inputs. Changing a prompt means bumping its `VERSION` constant so
  old answers are not reused.
- **Glosses are contextual:** the word is explained as used in its sentence,
  so the cache key includes the sentence.
- **Which lemma is shown:** Voikko's when it gives exactly one; otherwise
  Claude's, which knows the context and handles colloquial forms.
- **The equivalence judge is rationed.** Claude is only asked about word pairs
  that look alike (similarity of 0.5 or more), at most three per attempt, and
  never for pairs the rules already settled. A failed request counts as "not
  equivalent" so a network problem cannot block a dictation.
- **With real lemmas, "same lemma" outranks spelling slips.** "kauppaan" /
  "kaupan" is a wrong ending (both are forms of kauppa), although it also
  looks like a length error; "kauppaan" / "kaupaan" stays a length error
  because "kaupaan" is not a word.
- **AI features switch off cleanly without a key:** lookups return what
  Voikko knows, "Why?" answers with a message saying which key to add, and
  dictation uses the rules alone.
- **Tests never call Claude.** The test client replaces the AI client and the
  lemmatizer with `None` unless a test installs a fake.
- **A vocabulary entry keeps a snapshot** of its sentence and timing, so it
  survives transcript edits, and survives deletion of the clip (without audio).
- **Clicking a word looks it up; clicking a sentence's time plays it.**
  Before this milestone the whole row played the sentence.

## Milestone 6: the listening cycle

- **A session is one pass through the five steps for a clip.** It stores the
  current step, the gist, the flags and the active time. A clip has at most
  one unfinished session; opening the cycle resumes it. "Start over" deletes
  it and begins again. A finished clip can be worked through again.
- **Steps can be revisited** from the stepper, back to any step already
  reached. Moving forward happens with "Continue".
- **No text before step 3.** Steps 1, 2 and 5 show only the waveform. Flagged
  sentences are tinted on it in steps 2 and 3, not in the final listen.
- **Flags can be added in Reveal too** (stored with source "manual"), which is
  how "add more sentences to dictate" works. Dictation offers the flagged
  sentences, or all of them.
- **A resumed session skips sentences already dictated** in that session.
- **Intensive time** is measured in the browser: a second counts when the tab
  is visible and either audio is playing or there was a key press or pointer
  movement in the last minute. It is reported every 20 seconds and added to
  one `listening_logs` row per day and clip (kind "intensive"). One report is
  capped at five minutes, in case a sleeping laptop reports a huge number.
- **Dictation outside the cycle** (free practice, review) adds its own
  duration to the same daily row. Inside the cycle it does not, because the
  session already counts that time.
- **Completing a cycle marks the clip "Completed"**; starting one marks a new
  clip "In progress".
- **The player's keys live in one hook** (`usePlayerControls`), shared by the
  clip page and the cycle, so they cannot drift apart.

## Imports and server restarts (found the hard way)

While milestones 5 and 6 were being written, two real imports failed five
times: the development server restarts on every backend edit, and a restart
used to mark the running import as failed. Now:

- An import interrupted by a restart **goes back in the queue and starts
  again**, up to three times, before it is marked as failed.
- The dev server reloads only for changes under `backend/app` (installing a
  package no longer restarts it).

A transcription still cannot resume halfway; it starts over. For long clips
that is the remaining cost of a restart.

## Milestone 7: review

- **FSRS through the `fsrs` package** (version 6), with whole-day intervals.
  The short "learning steps" (1 and 10 minutes) are switched off: typing a
  sentence again a minute after seeing the answer tests memory of the answer,
  not listening.
- **A sentence enters review the first time a dictation of it scores below the
  threshold**, in the cycle or in free practice. Its first review is due about
  a day later (20 hours).
- **Reviewing is dictating.** The rating is derived, not chosen: below the
  threshold is "again"; passed with mistakes or with hints is "hard"; 95% or
  better without hints is "good"; perfect on the first listen is "easy".
- **Hints never lower the accuracy score**, but they cap the rating at "hard".
- **Discarding an attempt undoes its effect on the schedule.** Each review log
  stores the card as it was before, so a review made against a wrong
  transcript can be rolled back.
- **The review session takes a snapshot of the due sentences** when it starts
  and shuffles them. Cards reviewed elsewhere meanwhile cannot shift the list.
- **The dictation session is no longer tied to one clip.** It takes a list of
  sentences with their clips and switches the audio source between them.

## Milestone 8: dashboard, listening log, export, settings

- **One request feeds the dashboard** (`GET /api/dashboard`). Everything is
  bucketed by local calendar day in Python, not SQL, so SQLite and Postgres
  give the same answers.
- **Streak:** consecutive days with any listening or dictation. If today has
  nothing yet, yesterday's streak still stands.
- **The extensive/intensive balance is judged over the last 14 days** and shown
  as a meter with the target as a tick. Within five points of the target
  counts as on target.
- **Focus card:** the two commonest error kinds of the last seven days, each
  with a fixed tip (the tips are in `features/dictation/categories.ts`).
- **Chart colours were validated, and changed.** The first error-category
  colours failed a colour-blindness check (brick and brown were
  indistinguishable for protan vision; olive and green were too close for
  anyone). The palette in `index.css` now passes in both themes for
  neighbouring segments. In the diff, the text keeps its normal colour and the
  tint and underline carry the category.
- **Chart conventions** (top of `features/dashboard/charts.tsx`): thin marks, a
  2 px gap in the card colour between stacked segments, quiet grid, a legend
  whenever there are two or more series, a tooltip on every chart, and a
  screen-reader table of the same data.
- **No dual axes.** Speech rate against accuracy is a scatter plot with one
  dot per clip.
- **The listening timer keeps its start time in the browser's storage**, so it
  survives leaving the page or closing the tab.
- **Intensive time cannot be deleted from the log**; it is measured, not
  entered.
- **Anki export is a zip**: two CSV files with the header lines Anki reads
  (`#separator`, `#columns`) and one MP3 snippet per row, cut with ffmpeg.
  "Failed sentences" means the sentences that have a review card. A snippet
  that cannot be cut leaves its audio field empty; the export still succeeds.
- **Settings save on change**; there is no Save button.
- **Pages that use the chart or waveform libraries load on demand**, to keep
  the first page light.

## Working on part of a clip (added after milestone 8)

Requested once real clips were in the library: a 46-minute broadcast is far
too long for one listening cycle.

- **A setup screen comes before every new cycle.** It offers 1, 2, 3, 5 or 10
  minutes (those shorter than the clip) or the whole clip, and defaults to 2
  minutes for anything longer than 90 seconds.
- **The start defaults to where the last finished cycle on that clip ended**,
  so a long clip can be worked through piece by piece. Clicking the waveform
  moves it.
- **The excerpt snaps to whole sentences** (`features/cycle/excerpt.ts`): it
  begins with the sentence being spoken at the chosen time and takes as many
  whole sentences as fit, with 0.3 s of padding that never reaches into a
  neighbouring sentence.
- **A session stores `start_s` and `end_s`**; both are null for the whole
  clip. A resumed session keeps its excerpt.
- **Inside the cycle everything is limited to the excerpt.** The workspace
  builds a clip containing only the excerpt's sentences, so the transcript,
  flags and dictation need no special cases. The audio engine has "bounds":
  playback starts there, stops at the end, and a seek outside snaps back in.
  The waveform is fitted to the excerpt and dims anything outside it.
- **"Choose another part"** in the cycle discards the unfinished session and
  returns to the setup screen. "Start over" on the clip page does the same.
- **Finishing an excerpt leaves the clip "In progress"** unless the excerpt
  reaches the end of the clip.
- **A layout trap worth remembering:** the waveform's width must be measured
  on a frame that clips its content (`overflow-hidden`, `min-w-0`). Measuring
  the zoomed waveform itself fed its width back into the zoom and froze the
  page. Grids that contain it use `grid-cols-1` for the same reason.
- **Very long clips drop the lines between sentences** on the full-width
  waveform (more than one sentence per 12 px), since they would hide it.

## Replay key in dictation (changed after first real use)

- **Tab replays the sentence** while the cursor is in the answer box. It
  replaced Shift+Enter: replay is the most used key in dictation and deserves
  a single key that is never needed for typing.
- **Tab is only taken over inside the answer box.** Esc leaves the box, and
  Tab then moves the focus as usual, so keyboard navigation still works. The
  shortcut registry gained a `when` condition for this.
- **Clicking an audio control no longer takes the cursor out of the answer
  box** (play, back, repeat, speed and hint keep the focus where it was).
- **Enter checks the answer with or without Shift.**
- **Shift+Tab goes back two seconds** (it was Option+←). Option+arrows are
  left alone in the answer box, because there they move the cursor by a word,
  which is needed when correcting an answer.
- **While reading a result**, where there is no text box, `←` goes back two
  seconds and `l` repeats, matching the player.

## Total listening time on the dashboard

- **"Total listened"** sits between "Listened today" and "Streak": everything
  ever recorded, extensive and intensive, shown in hours and minutes with the
  split underneath. It is summed in the database over all time, unlike the
  charts, which look back a fixed number of days.

## Playing from a sentence in the transcript

- **Clicking a sentence's time plays from that sentence onwards** and keeps
  going (it used to play that one sentence and stop). Reading along is the
  point of the transcript, so stopping after every sentence got in the way.
- **One sentence on its own** is still available from the player: `r` replays
  the current sentence and `l` repeats it.
- Inside a cycle on an excerpt, playback still stops at the end of the excerpt.

## Looking words up from a dictation result

- **The transcript words in a dictation result are clickable**, opening the
  same popover as in a transcript (dictionary form, gloss, save to
  vocabulary). This includes words that were missed entirely. An extra word
  has no place in the transcript, so it is not clickable.
- **A result now records each word's position in the transcript**
  (`reference_index` counts every space-separated piece, including ones that
  are only punctuation), which is what the lookup needs. Attempts stored
  before this change counted only real words; that matters only for sentences
  containing a bare dash or similar.
- **Hovering still explains the kind of mistake**; clicking looks the word up.
