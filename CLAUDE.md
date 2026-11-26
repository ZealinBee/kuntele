# Project: "Kuuntele" — a Finnish listening & dictation trainer

## Context
I'm a full-stack developer learning Finnish, going from B1 to B2 listening. I'm sitting the YKI intermediate test (target level 4) on 16 January 2027. I want a personal tool built around a research-backed intensive listening cycle, with dictation as the core exercise. It runs locally first but must be architected so I can deploy it later as a multi-user web app without a rewrite.

Before writing any code: read this whole brief, then present an implementation plan (architecture, data model, milestones, open questions). Wait for my approval. Ask me if anything is ambiguous rather than guessing.

## Tech stack
- **Frontend:** Vite + React + TypeScript, Tailwind CSS, shadcn/ui, Framer Motion for motion, wavesurfer.js (with the regions plugin) for audio, Recharts for stats. TanStack Query for server state.
- **Backend:** Python, FastAPI, SQLModel + Alembic migrations, SQLite for now (must work unchanged on Postgres later).
- **Media:** yt-dlp + ffmpeg for URL ingestion and audio extraction/normalization.
- **Transcription:** a provider interface with switchable implementations:
  - Local: faster-whisper (large-v3 default, model size configurable). Detect hardware and pick a sensible compute type. If on Apple Silicon, consider mlx-whisper as an alternative implementation.
  - Hosted: OpenAI Whisper API and Groq Whisper API.
  - The provider is chosen per import, with a default in settings. All providers must return word-level timestamps; if one doesn't, run forced alignment or fall back gracefully.
- **AI explanations:** Anthropic Claude API (model name configurable via env) for puhekieli explanations and error classification. Cache every response in the DB keyed by input hash.
- **Morphology:** libvoikko (Python bindings) for lemmatizing Finnish words. Degrade gracefully if it's not installed, and document how to install it.
- **Background jobs:** a simple job queue (start with an in-process worker or arq/RQ, behind an interface) with progress reported to the UI via SSE or polling.
- Docker Compose setup for one-command start. `.env.example` with all keys.

## Deployability requirements (build now, use later)
- Every user-owned table has a `user_id`. Locally there's a single default user; no login screen.
- A storage adapter for media files (local disk now, S3-compatible later).
- All secrets and provider choices come from env/config. No hardcoded paths.
- API keys stay server-side only.

## Core features

### 1. Library & import
- Import by **file upload** (audio or video; drag and drop) or by **URL** (Yle Areena, YouTube, anything yt-dlp supports). Show a clear error if a URL is geo-blocked or unsupported.
- Import pipeline as a background job with visible stages: download → extract audio → transcribe → segment → done.
- Segment the transcript into sentences using punctuation plus word-timestamp gaps. Each sentence stores start/end times and words with timestamps.
- A **transcript editor**: Whisper makes mistakes, so I need to fix words, and merge, split, or nudge sentence boundaries while hearing the audio. Corrections are saved.
- Clip metadata: title, source, duration, tags, words-per-minute (computed), and my difficulty rating. The library is a card grid with search and filters by tag, difficulty, and status.

### 2. The listening cycle (the heart of the app)
Each clip is worked through as a guided 5-step session with a progress stepper:
1. **Gist listen:** play the whole clip, no text shown. Afterwards, an optional text box to write a one-line gist (in Finnish or English).
2. **Detail listen:** play again, no text. I press a hotkey (e.g. `F`) to flag the current sentence as "hard". The waveform marks flagged regions.
3. **Reveal:** transcript appears with karaoke-style word highlighting synced to playback. Click any sentence to play it; click a word to see its lemma (Voikko) and a short gloss (Claude, cached), and to save it to my vocabulary.
4. **Dictate:** dictation runs on the flagged sentences only (option to add more or do all).
5. **Final listen:** play the whole clip once more without text, then self-rate comprehension 1–5.

Sessions can be paused and resumed. Show my gist from step 1 next to the transcript at the end so I can compare.

### 3. Dictation mode
- Plays one sentence at a time. Controls with keyboard shortcuts: play/replay, rewind 2 s, loop sentence, speed (0.75 / 0.85 / 1.0 / 1.15 / 1.25), next/previous.
- Hint ladder, each use recorded: show word count → show first letters → reveal one word.
- Check my answer with a **Finnish-aware word-level diff**:
  - Normalize case and punctuation before comparing.
  - Word alignment (Levenshtein/Needleman-Wunsch at word level), then character-level diff inside mismatched words.
  - Classify each error with rules first: missing word, extra word, wrong ending (stem matches but suffix differs; use Voikko lemmas when available), vowel length (aa/a etc.), consonant length/gradation (kk/k, tt/t), ä/a and ö/o confusion, number error, completely wrong word.
  - **Puhekieli handling:** Whisper sometimes writes spoken forms and sometimes normalizes them to written Finnish. If my answer is the kirjakieli or puhekieli equivalent of the transcript (mä/minä, oon/olen, mennään/menemme, etc.), mark it as "equivalent form", not an error. Keep a seed mapping table and use Claude for cases outside it.
  - For any sentence with errors, a "Why?" button asks Claude to explain: the written-Finnish version, the puhekieli reductions in it, what grammar the missed endings carry, and a short English gloss. Cache the explanation.
- The result view shows the diff beautifully: correct words neutral, errors highlighted by category with a legend, and a per-sentence accuracy score.
- A "transcript is wrong" button opens the transcript editor for that sentence and doesn't count the attempt.
- Unit tests for the diff and error-classification logic, with a good set of Finnish test cases.

### 4. Review (spaced repetition)
- Failed sentences (accuracy below a configurable threshold) enter a review queue scheduled with FSRS (use a maintained library if one is available; otherwise SM-2).
- A daily review screen shows the due count; review is dictation of single sentences in random order.

### 5. Extensive listening log
- A simple timer or manual log for easy "volume" listening outside the app (podcasts, Yle, TV), with source and minutes.
- The dashboard shows the extensive vs intensive ratio against a target I can set (default 65% extensive / 35% intensive).

### 6. Dashboard
- A countdown to the YKI test on 16.1.2027 (date configurable).
- Today: due reviews, minutes listened, streak.
- Charts: dictation accuracy over time; errors by category per week (stacked) so I can see which patterns are improving; listening minutes split extensive/intensive; WPM of clips I can handle vs accuracy.
- A "focus suggestion" card: my top 2 error categories this week, with a one-line tip.

### 7. Vocabulary
- Saved words with lemma, gloss, the source sentence and its audio snippet.
- Export vocabulary and failed sentences to Anki-compatible CSV (include the audio clip filename for sentences, and export the audio snippets as files).

### 8. Settings
- Default transcription provider and model, API keys status (configured or not, never displaying the keys), default playback speed, accuracy threshold for review, extensive/intensive target, test date, theme.

## Design & aesthetics
I want this to feel beautiful and calm, like a premium, modern Nordic product, not a generic admin dashboard.
- **Direction:** Nordic editorial. Lots of whitespace, a restrained palette inspired by Finnish lakes and birch: warm off-white background, deep ink-blue primary, a soft lake-teal accent, a muted birch-bark neutral. A full dark mode with deep navy-charcoal (not pure black). Define everything as design tokens / CSS variables.
- **Typography:** a characterful serif for headings (e.g. Fraunces or Instrument Serif) paired with a clean sans for UI (e.g. Inter or Geist). Generous line height on transcripts; Finnish text must be very readable, since it's what I look at most.
- **Error colors:** each error category gets a distinct but harmonious color (soft tints, readable in both themes, not alarm-red everywhere). Must stay distinguishable for colorblind users; also use underline styles or icons, not color alone.
- **Motion:** subtle and purposeful. Smooth step transitions in the cycle, a satisfying reveal animation when the diff appears, gentle hover states. Respect `prefers-reduced-motion`.
- **Waveform:** the centerpiece of the player. Styled in theme colors, with sentence regions, flagged regions tinted, and a smooth playhead.
- **Keyboard-first:** everything in the cycle and dictation is doable without the mouse. A `?` overlay lists all shortcuts. A command palette (`⌘K`) for navigation.
- Responsive enough to use on a tablet; desktop is the priority.
- Empty states, loading skeletons, and error states should all be designed, not afterthoughts.

## Milestones (adjust in your plan if needed)
1. Scaffolding, Docker Compose, DB models + migrations, design tokens, theme, app shell with navigation.
2. Import pipeline (upload + URL), transcription providers, segmentation, library view, job progress.
3. Player with waveform + transcript editor.
4. Dictation mode with Finnish-aware diff, error classification, tests.
5. The 5-step listening cycle.
6. Claude explanations, Voikko lemmas, vocabulary.
7. Spaced-repetition review.
8. Dashboard, extensive listening log, Anki export, settings.
9. Polish pass: animations, empty states, accessibility, shortcuts overlay, README.

After each milestone, make sure it runs, commit with a clear message, and give me a short summary of what to test. Keep a `README.md` with setup steps (including installing ffmpeg, yt-dlp, Voikko, and local Whisper models) and a `NOTES.md` with any decisions you made.

## Notes
- This is for personal study; downloaded media stays local and private.
- Prefer clarity over cleverness in code; I'll maintain it.
- If a library choice here turns out to be a poor fit, propose an alternative in your plan instead of forcing it.