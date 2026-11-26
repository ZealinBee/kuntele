# Kuuntele

A personal Finnish listening and dictation trainer, built around an intensive
listening cycle: gist listen → detail listen → reveal → dictate → final listen.

It runs locally. The code is laid out so it can later be deployed as a
multi-user web app without a rewrite (see `NOTES.md`).

## What it does

- **Library:** import audio or video by file or by link (Yle Areena, YouTube,
  anything yt-dlp supports). Clips are transcribed with Whisper and split into
  sentences with word timings.
- **Listening cycle:** work through a clip in five steps: gist, detail (flag
  hard sentences), reveal (read along, look words up), dictate, final listen.
  Before it starts you choose how much of the clip to work on (a few minutes,
  or all of it) and where; the next cycle picks up where the last one ended.
- **Dictation:** write what you hear, one sentence at a time. Mistakes are
  shown by kind (missing word, wrong ending, vowel length, ...), and spoken
  and written forms of the same word (mä / minä) are accepted as equal.
- **Review:** sentences you got wrong come back on a spaced schedule (FSRS).
- **Vocabulary:** save words with their dictionary form, a gloss and the
  sentence they came from; export to Anki with audio.
- **Listening log and dashboard:** log easy listening outside the app, and see
  accuracy, error patterns and the balance of extensive and intensive
  listening, with a countdown to the YKI test.

Not built yet: Docker Compose and deployment (see `NOTES.md`).

## Requirements

| Tool | Why | Install (macOS) |
|---|---|---|
| Python 3.13 + [uv](https://docs.astral.sh/uv/) | Backend | `brew install uv` (uv fetches Python itself) |
| Node 22+ | Frontend | `brew install node` |
| ffmpeg | Audio extraction and normalization | `brew install ffmpeg` |
| yt-dlp | Importing from links (Yle Areena, YouTube, …) | `brew install yt-dlp` |
| libvoikko (optional) | Finnish dictionary forms of words | `brew install libvoikko` |

The Settings page in the app shows which of these are installed and which API
keys are configured.

### Transcription

Each import is transcribed by one of four providers. The default is set by
`TRANSCRIPTION_PROVIDER` (and can be chosen per import in the dialog):

| Provider | Runs | Needs |
|---|---|---|
| `mlx` | On this Mac's GPU (Apple Silicon) | `make setup` installs it |
| `faster_whisper` | On an NVIDIA GPU or any CPU | `cd backend && uv sync --extra faster` |
| `openai` | OpenAI's servers (`whisper-1`) | `OPENAI_API_KEY` |
| `groq` | Groq's servers (`whisper-large-v3`) | `GROQ_API_KEY` |

`auto` (the default) picks `mlx` on Apple Silicon and `faster_whisper`
elsewhere.

**Local models download themselves on first use.** The default,
`large-v3`, is about 3 GB and is stored in the Hugging Face cache
(`~/.cache/huggingface`; move it by setting `HF_HOME`). The first import
therefore takes a few minutes longer. To fetch it ahead of time:

```sh
cd backend && uv run python -c "from huggingface_hub import snapshot_download; snapshot_download('mlx-community/whisper-large-v3-mlx')"
```

Set `WHISPER_MODEL` to `large-v3-turbo`, `medium` or `small` for faster but
less accurate transcription. As a rough guide, on an M1 Pro a 19-second clip
took about 10 seconds with `large-v3`, including loading the model.

### Voikko (optional)

Voikko gives the dictionary form of Finnish words. With it, the dictation
check can tell "right word, wrong ending" exactly, and word lookups show a
dictionary form even without Claude. Without it the app still works: endings
are judged by a simpler rule, and Claude supplies dictionary forms.

It needs the native library and a Finnish dictionary:

```sh
# macOS (a macOS version that Homebrew still supports)
brew install libvoikko

# Debian / Ubuntu
sudo apt install libvoikko1 voikko-fi
```

On older macOS versions Homebrew has to compile libvoikko from source, which
can fail (it does on macOS 14). MacPorts (`port install libvoikko`) is an
alternative there.

Kuuntele finds Voikko by itself in the usual places. If yours is elsewhere,
set `VOIKKO_LIBRARY_PATH` and `VOIKKO_DICTIONARY_PATH` in `.env`. The Settings
page shows whether it was found.

### Claude

With `ANTHROPIC_API_KEY` set, Claude provides three things: a short gloss when
you click a word, the "Why?" explanation after a dictation, and a second
opinion on spoken/written word pairs that the built-in table does not know.
Every answer is stored in the database, so the same question is never paid for
twice. `CLAUDE_MODEL` defaults to the lightest model, `claude-haiku-5-5`.

## Setup

```sh
cp .env.example .env     # then add your keys (all optional)
make setup               # install backend and frontend dependencies
make dev                 # migrate the database, start backend + frontend
```

Open <http://localhost:5173>. The API runs on <http://localhost:8000>
(interactive docs at `/docs`).

All data (the SQLite database, media files, models) lives in `./data`, which is
not committed. Delete that folder to start from scratch.

## Everyday commands

```sh
make dev                      # run everything
make test                     # backend (pytest) and frontend (vitest) tests
make lint                     # ruff, TypeScript, oxlint
make format                   # auto-format the backend
make migration m="add x"      # create a migration after changing a model
make migrate                  # apply migrations
```

## Configuration

Everything is configured through environment variables, read from `.env` at the
repository root. See `.env.example` for the full list with explanations.

API keys are only ever read by the backend. They are never sent to the browser;
the Settings page shows only whether each one is configured.

## Project layout

```
backend/
  app/
    api/            HTTP routes (all under /api)
    models/         Database tables (SQLModel)
    services/       Multi-step operations, such as the import pipeline
    transcription/  Whisper providers behind one interface
    ai/             Claude client, prompts and the response cache
    media/          ffmpeg and yt-dlp wrappers
    finnish/        Finnish language logic (sentence segmentation, ...)
    jobs/           Background job queue behind an interface
    storage/        Media file storage behind an interface (local disk now)
    config.py       All settings, from environment variables
    db.py           Engine and sessions
    deps.py         Shared FastAPI dependencies, including the current user
  alembic/      Database migrations
  tests/
frontend/
  src/
    components/ Shared UI (ui/ holds the shadcn components)
    features/   API hooks and logic, grouped by feature
    lib/        Theme, shortcuts, API client, helpers
    routes/     One file per page
    index.css   Design tokens (colors, type, radii, shadows)
scripts/dev.sh  Runs backend and frontend together
```

## Keyboard

- `⌘K` opens the command palette.
- `?` lists every shortcut that works on the current screen.
- `g` then `d` / `l` / `r` / `e` / `v` / `s` jumps to Dashboard, Library, Review,
  Listening log, Vocabulary, Settings.
- In the library: `n` imports a clip, `/` focuses the search box. You can also
  drop a file anywhere on the page.
- On a clip: `space` plays or pauses, `←` `→` skip 2 seconds, `↑` `↓` move
  between sentences, `r` replays the sentence, `l` repeats it, `,` `.` change
  speed, `e` opens the transcript editor, `d` starts dictation.
- On a clip, `c` starts or resumes the listening cycle. In the cycle: the
  player keys above, `f` flags the current sentence as hard, `enter` continues
  to the next step, `1` to `5` rate comprehension at the end.
- In dictation, while typing: `tab` replays the sentence, `shift+tab` goes
  back 2 seconds, `enter` checks, `alt+l` repeats, `alt+,` `alt+.` change
  speed, `alt+h` gives the next hint, `alt+↑` `alt+↓` change sentence. `esc`
  leaves the answer box, after which `tab` moves the focus as usual. On the
  result: `enter` next, `space` hear it again, `←` back 2 seconds, `l` repeat,
  `r` try again, `y` asks why, `w` the transcript is wrong.
- In the transcript editor: `↑` `↓` select a sentence, `enter` edits its text,
  `shift+←/→` move its start, `alt+←/→` move its end, `s` splits it, `m` merges
  it with the next.
- On the Review page, `enter` starts the review; it then uses the dictation keys.

## Anki export

Settings and the Vocabulary page have an **Export for Anki** button. It
downloads a zip with `vocabulary.csv`, `sentences.csv` (the sentences in
review) and a `media` folder of audio snippets. The README inside the zip
explains the two import steps: copy the media files into Anki's media folder,
then import the CSV files.

## While developing

`make dev` restarts the backend whenever a file under `backend/app` changes. A
restart interrupts a running import; it starts again from the beginning by
itself afterwards. For a long import, avoid editing backend code until it has
finished, or run the backend without reloading:

```sh
cd backend && uv run uvicorn app.main:app --port 8000
```
