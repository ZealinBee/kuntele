import pytest

from app.finnish.realign import realign_words


def words(*items: tuple[str, float, float]) -> list[dict]:
    return [{"text": text, "start": start, "end": end, "prob": 0.9} for text, start, end in items]


OLD = words(("Mä", 0.0, 0.2), ("oon", 0.2, 0.5), ("menossa", 0.5, 1.1), ("kauttaan.", 1.1, 1.8))


def times(result: list[dict]) -> list[tuple[str, float, float]]:
    return [(word["text"], word["start"], word["end"]) for word in result]


def test_fixing_one_word_keeps_every_timing() -> None:
    result = realign_words(OLD, "Mä oon menossa kauppaan.", 0.0, 1.8)
    assert times(result) == [
        ("Mä", 0.0, 0.2),
        ("oon", 0.2, 0.5),
        ("menossa", 0.5, 1.1),
        ("kauppaan.", 1.1, 1.8),
    ]


def test_changing_only_punctuation_or_case_keeps_timings_and_confidence() -> None:
    result = realign_words(OLD, "mä oon, menossa kauttaan!", 0.0, 1.8)
    assert [word["text"] for word in result] == ["mä", "oon,", "menossa", "kauttaan!"]
    assert [word["start"] for word in result] == [0.0, 0.2, 0.5, 1.1]
    assert all(word["prob"] == 0.9 for word in result)


def test_deleting_a_word_leaves_the_others_untouched() -> None:
    result = realign_words(OLD, "Mä oon kauttaan.", 0.0, 1.8)
    assert times(result) == [("Mä", 0.0, 0.2), ("oon", 0.2, 0.5), ("kauttaan.", 1.1, 1.8)]


def test_an_added_word_shares_time_with_the_word_before_it() -> None:
    result = realign_words(OLD, "Mä oon nyt menossa kauttaan.", 0.0, 1.8)
    assert [word["text"] for word in result] == ["Mä", "oon", "nyt", "menossa", "kauttaan."]
    oon, nyt = result[1], result[2]
    assert oon["start"] == 0.2
    assert nyt["end"] == 0.5
    assert oon["end"] == pytest.approx(nyt["start"])
    assert times(result)[3:] == [("menossa", 0.5, 1.1), ("kauttaan.", 1.1, 1.8)]


def test_a_word_added_at_the_start_shares_time_with_the_first_word() -> None:
    result = realign_words(OLD, "No mä oon menossa kauttaan.", 0.0, 1.8)
    assert [word["text"] for word in result][:2] == ["No", "mä"]
    assert result[0]["start"] == 0.0
    assert result[1]["end"] == 0.2
    assert times(result)[2] == ("oon", 0.2, 0.5)


def test_splitting_one_word_into_two_divides_its_time_by_length() -> None:
    old = words(("Hyvää", 0.0, 0.3), ("huomentapäivää.", 0.3, 1.5))
    result = realign_words(old, "Hyvää huomenta päivää.", 0.0, 1.5)
    assert times(result)[0] == ("Hyvää", 0.0, 0.3)
    huomenta, paivaa = result[1], result[2]
    assert huomenta["start"] == 0.3
    assert paivaa["end"] == 1.5
    assert huomenta["end"] == pytest.approx(paivaa["start"])
    # "huomenta" (8 letters) gets a little more than "päivää." (7 characters).
    assert huomenta["end"] - huomenta["start"] > paivaa["end"] - paivaa["start"]


def test_joining_two_words_spans_both_of_their_times() -> None:
    old = words(("huomen", 0.0, 0.4), ("ta", 0.4, 0.6), ("kaikille", 0.6, 1.2))
    result = realign_words(old, "huomenta kaikille", 0.0, 1.2)
    assert times(result) == [("huomenta", 0.0, 0.6), ("kaikille", 0.6, 1.2)]


def test_rewriting_everything_spreads_words_over_the_old_span() -> None:
    result = realign_words(OLD, "Tämä on aivan toinen lause nyt", 0.0, 1.8)
    assert len(result) == 6
    assert result[0]["start"] == 0.0
    assert result[-1]["end"] == pytest.approx(1.8)
    for earlier, later in zip(result, result[1:], strict=False):
        assert earlier["end"] == pytest.approx(later["start"], abs=0.002)


def test_no_old_words_spreads_over_the_sentence() -> None:
    result = realign_words([], "moi vaan", 5.0, 6.0)
    assert [word["text"] for word in result] == ["moi", "vaan"]
    assert result[0]["start"] == 5.0
    assert result[-1]["end"] == pytest.approx(6.0)


def test_empty_text_gives_no_words() -> None:
    assert realign_words(OLD, "   ", 0.0, 1.8) == []
