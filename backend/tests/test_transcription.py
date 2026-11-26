import pytest

from app.media.download import friendly_download_error, validate_url
from app.media.ffmpeg import MediaError
from app.transcription.base import Segment, TranscriptionResult, ensure_word_timestamps
from app.transcription.hosted import parse_verbose_json, plan_chunks


def test_short_audio_is_one_chunk() -> None:
    assert plan_chunks(120.0, [], max_chunk=600) == [(0.0, 120.0)]


def test_long_audio_is_cut_in_the_middle_of_a_pause_near_the_limit() -> None:
    silences = [(100.0, 101.0), (590.0, 592.0), (1180.0, 1181.0)]
    chunks = plan_chunks(1500.0, silences, max_chunk=600, window=30)
    assert chunks == [(0.0, 591.0), (591.0, 1180.5), (1180.5, 1500.0)]


def test_without_a_pause_it_cuts_at_the_limit() -> None:
    assert plan_chunks(1300.0, [], max_chunk=600) == [
        (0.0, 600.0),
        (600.0, 1200.0),
        (1200.0, 1300.0),
    ]


def test_chunks_cover_the_audio_without_gaps_or_overlap() -> None:
    silences = [(float(t), t + 0.6) for t in range(50, 4000, 97)]
    chunks = plan_chunks(4000.0, silences, max_chunk=600, window=30)
    assert chunks[0][0] == 0.0
    assert chunks[-1][1] == 4000.0
    for (_, end), (start, _) in zip(chunks, chunks[1:], strict=False):
        assert end == start
    assert all(end - start <= 600 for start, end in chunks)


def test_parse_verbose_json_files_words_under_their_segments_and_applies_offset() -> None:
    body = {
        "text": "Moi vaan. Mitä kuuluu?",
        "segments": [
            {"text": " Moi vaan.", "start": 0.0, "end": 1.0},
            {"text": " Mitä kuuluu?", "start": 1.4, "end": 2.6},
        ],
        "words": [
            {"word": "Moi", "start": 0.0, "end": 0.4},
            {"word": "vaan.", "start": 0.4, "end": 1.0},
            {"word": "Mitä", "start": 1.4, "end": 1.8},
            {"word": "kuuluu?", "start": 1.8, "end": 2.6},
        ],
    }
    segments = parse_verbose_json(body, offset=600.0)

    assert [segment.text for segment in segments] == ["Moi vaan.", "Mitä kuuluu?"]
    assert [word.text for word in segments[0].words] == ["Moi", "vaan."]
    assert [word.text for word in segments[1].words] == ["Mitä", "kuuluu?"]
    assert segments[1].words[0].start == pytest.approx(601.4)
    assert segments[1].end == pytest.approx(602.6)


def test_parse_verbose_json_without_segments_still_returns_the_text() -> None:
    body = {
        "text": "Moi vaan.",
        "duration": 1.0,
        "words": [{"word": "Moi", "start": 0, "end": 0.4}],
    }
    segments = parse_verbose_json(body)
    assert len(segments) == 1
    assert segments[0].text == "Moi vaan."
    assert [word.text for word in segments[0].words] == ["Moi"]


def test_missing_word_timestamps_are_estimated_from_word_length() -> None:
    result = TranscriptionResult(
        segments=[Segment(text="no niin mennään", start=10.0, end=13.0)],
        provider="test",
        model="test",
    )
    words = ensure_word_timestamps(result).words

    assert [word.text for word in words] == ["no", "niin", "mennään"]
    assert words[0].start == 10.0
    assert words[-1].end == pytest.approx(13.0)
    # Longer words get more time.
    assert words[2].end - words[2].start > words[0].end - words[0].start
    # Words follow each other without gaps.
    assert words[1].start == pytest.approx(words[0].end)


def test_existing_word_timestamps_are_left_alone() -> None:
    from app.transcription.base import Word

    segment = Segment(text="moi", start=0.0, end=5.0, words=[Word("moi", 1.0, 1.5)])
    result = ensure_word_timestamps(TranscriptionResult([segment], "test", "test"))
    assert result.words == [Word("moi", 1.0, 1.5)]


def test_validate_url_accepts_web_links_only() -> None:
    assert validate_url("  https://areena.yle.fi/1-234 ") == "https://areena.yle.fi/1-234"
    for bad in ("areena.yle.fi/1-234", "file:///etc/passwd", "javascript:alert(1)", ""):
        with pytest.raises(MediaError):
            validate_url(bad)


@pytest.mark.parametrize(
    ("message", "expected"),
    [
        ("ERROR: [yle] Not available from your location due to geo restriction", "geo-blocked"),
        ("ERROR: Unsupported URL: https://example.com/page", "not supported"),
        ("ERROR: This video is DRM protected", "copy-protected"),
        ("ERROR: Private video. Sign in if you've been granted access", "needs a login"),
        ("ERROR: Video unavailable", "Nothing was found"),
        ("ERROR: Unable to download webpage: <urlopen error timed out>", "Could not connect"),
        ("ERROR: Something unusual happened", "The download failed: Something unusual"),
    ],
)  # fmt: skip
def test_download_errors_are_explained(message: str, expected: str) -> None:
    assert expected in friendly_download_error(Exception(message))
