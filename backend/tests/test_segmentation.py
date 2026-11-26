import pytest

from app.finnish.segmentation import (
    MAX_SENTENCE_WORDS,
    ends_sentence,
    segment_sentences,
    words_per_minute,
)
from app.transcription.base import Word


def make_words(text: str, word_seconds: float = 0.3, gap: float = 0.05) -> list[Word]:
    """Evenly spaced words. A token "<1.5>" inserts a pause of that many seconds."""
    words: list[Word] = []
    cursor = 0.0
    for token in text.split():
        if token.startswith("<") and token.endswith(">"):
            cursor += float(token[1:-1])
            continue
        words.append(Word(text=token, start=cursor, end=cursor + word_seconds))
        cursor += word_seconds + gap
    return words


def sentence_texts(text: str) -> list[str]:
    return [sentence.text for sentence in segment_sentences(make_words(text))]


def test_splits_on_sentence_punctuation() -> None:
    assert sentence_texts("Moi! Mitä kuuluu? Ihan hyvää kuuluu. Kiitos kysymästä.") == [
        "Moi!",
        "Mitä kuuluu?",
        "Ihan hyvää kuuluu.",
        "Kiitos kysymästä.",
    ]


def test_commas_do_not_split() -> None:
    assert sentence_texts("No, mä en tiedä, ehkä huomenna.") == ["No, mä en tiedä, ehkä huomenna."]


def test_long_pause_splits_even_without_punctuation() -> None:
    assert sentence_texts("no joo <1.2> mennään sitten") == ["no joo", "mennään sitten"]


def test_short_pause_does_not_split() -> None:
    assert sentence_texts("no joo <0.4> mennään sitten") == ["no joo mennään sitten"]


def test_a_pause_after_a_comma_or_ordinal_does_not_split() -> None:
    assert sentence_texts("Tänään on torstai, 26. <1.0> marraskuuta.") == [
        "Tänään on torstai, 26. marraskuuta."
    ]
    assert sentence_texts("Mä ajattelin, <1.2> että mennään huomenna.") == [
        "Mä ajattelin, että mennään huomenna."
    ]


def test_a_very_long_pause_splits_even_after_a_comma() -> None:
    assert sentence_texts("Mä ajattelin, <2.5> että mennään huomenna.") == [
        "Mä ajattelin,",
        "että mennään huomenna.",
    ]


def test_dates_and_ordinals_stay_in_one_sentence() -> None:
    assert sentence_texts("Testi on 16. tammikuuta. Se alkaa kello 9.") == [
        "Testi on 16. tammikuuta.",
        "Se alkaa kello 9.",
    ]
    assert sentence_texts("Asun 3. kerroksessa.") == ["Asun 3. kerroksessa."]


def test_a_number_can_still_end_a_sentence() -> None:
    assert sentence_texts("Meitä oli 16. Kaikki tulivat ajoissa.") == [
        "Meitä oli 16.",
        "Kaikki tulivat ajoissa.",
    ]


def test_abbreviations_do_not_split() -> None:
    assert sentence_texts("Ostin esim. maitoa ja leipää. Se maksoi n. viisi euroa.") == [
        "Ostin esim. maitoa ja leipää.",
        "Se maksoi n. viisi euroa.",
    ]


def test_abbreviation_before_a_capital_ends_the_sentence() -> None:
    assert sentence_texts("Ostin maitoa, leipää jne. Sitten menin kotiin.") == [
        "Ostin maitoa, leipää jne.",
        "Sitten menin kotiin.",
    ]


def test_initials_do_not_split() -> None:
    assert sentence_texts("Presidentti J. K. Paasikivi puhui.") == [
        "Presidentti J. K. Paasikivi puhui."
    ]


def test_closing_quotes_after_punctuation() -> None:
    assert sentence_texts('Hän sanoi: "Tule tänne!" Minä menin.') == [
        'Hän sanoi: "Tule tänne!"',
        "Minä menin.",
    ]


def test_ellipsis_ends_a_sentence() -> None:
    assert sentence_texts("En mä tiiä… Ehkä joo.") == ["En mä tiiä…", "Ehkä joo."]


def test_overlong_run_is_split_at_a_comma() -> None:
    first = " ".join(["sana"] * 14) + ","
    second = " ".join(["toinen"] * 20)
    sentences = segment_sentences(make_words(f"{first} {second}"))
    assert len(sentences) == 2
    assert sentences[0].text.endswith(",")
    assert all(len(sentence.words) <= MAX_SENTENCE_WORDS for sentence in sentences)


def test_overlong_run_without_commas_is_split_at_the_longest_pause() -> None:
    text = " ".join(["sana"] * 18) + " <0.5> " + " ".join(["toinen"] * 18)
    sentences = segment_sentences(make_words(text))
    assert [len(sentence.words) for sentence in sentences] == [18, 18]


def test_sentence_times_come_from_first_and_last_word() -> None:
    sentences = segment_sentences(make_words("Moi vaan! Terve."))
    assert sentences[0].start == 0.0
    assert sentences[0].end == pytest.approx(0.65)
    assert sentences[1].start == pytest.approx(0.70)


def test_empty_input() -> None:
    assert segment_sentences([]) == []


@pytest.mark.parametrize(
    ("word", "next_word", "expected"),
    [
        ("kuuluu?", "Ihan", True),
        ("hyvää.", "Kiitos", True),
        ("hyvää,", "kiitos", False),
        ("16.", "tammikuuta", False),
        ("16.", "Tammikuu", True),
        ("klo.", "9", False),
        ("loppu.", None, True),
        ('tänne!"', "Minä", True),
    ],
)
def test_ends_sentence(word: str, next_word: str | None, expected: bool) -> None:
    assert ends_sentence(word, next_word) is expected


def test_words_per_minute_ignores_pauses_between_sentences() -> None:
    # Two sentences of 3 words, each taking 1.0 s, with a 10 s pause between.
    words = make_words("yksi kaksi kolme. <10> neljä viisi kuusi.", word_seconds=0.3, gap=0.05)
    assert words_per_minute(segment_sentences(words)) == pytest.approx(6 / (2.0 / 60), rel=0.01)


def test_words_per_minute_of_nothing_is_none() -> None:
    assert words_per_minute([]) is None
