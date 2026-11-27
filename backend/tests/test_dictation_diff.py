"""The Finnish-aware dictation diff: alignment, equivalence and error categories."""

import pytest

from app.finnish.align import AlignedPair, align_words, diff_characters
from app.finnish.dictation import (
    CORRECT,
    EQUIVALENT,
    ERROR,
    NOTE_NUMBER,
    NOTE_REGISTER,
    NOTE_SPACING,
    check_dictation,
    classify_pair,
)
from app.finnish.puhekieli import are_equivalent


def verdicts(reference: str, answer: str, **helpers) -> list[tuple]:
    """A compact view of the result: (kind, expected, actual, categories)."""
    result = check_dictation(reference, answer, **helpers)
    return [(word.kind, word.expected, word.actual, word.categories) for word in result.words]


def categories_of(reference: str, answer: str, **helpers) -> list[list[str]]:
    return [word.categories for word in check_dictation(reference, answer, **helpers).errors]


# --- Normalization -----------------------------------------------------------


def test_identical_answer_is_fully_correct() -> None:
    result = check_dictation("Mä oon menossa kauppaan.", "Mä oon menossa kauppaan.")
    assert result.accuracy == 1.0
    assert all(word.kind == CORRECT for word in result.words)


def test_case_and_punctuation_are_ignored() -> None:
    result = check_dictation("No, mä en tiedä – ehkä huomenna?", "no mä en tiedä ehkä huomenna")
    assert result.accuracy == 1.0
    assert result.errors == []


def test_quotes_and_typographic_apostrophes_are_ignored() -> None:
    assert check_dictation("Hän sanoi: ”Tule!”", 'hän sanoi "tule"').accuracy == 1.0
    assert check_dictation("vaa’an", "vaa'an").accuracy == 1.0


def test_empty_answer_misses_every_word() -> None:
    result = check_dictation("Moi vaan.", "")
    assert result.accuracy == 0.0
    assert [word.categories for word in result.words] == [["missing_word"], ["missing_word"]]


# --- Alignment ---------------------------------------------------------------


def test_alignment_pairs_similar_words_and_marks_gaps() -> None:
    pairs = align_words(["mä", "oon", "menossa", "kauppaan"], ["mä", "menossa", "kaupan"])
    assert pairs == [
        AlignedPair(0, 0),
        AlignedPair(1, None),
        AlignedPair(2, 1),
        AlignedPair(3, 2),
    ]


def test_alignment_of_an_extra_word() -> None:
    pairs = align_words(["mä", "oon"], ["mä", "nyt", "oon"])
    assert pairs == [AlignedPair(0, 0), AlignedPair(None, 1), AlignedPair(1, 2)]


def test_a_missing_word_does_not_shift_the_rest() -> None:
    assert verdicts("Sää on tänään tosi kaunis.", "Sää on tosi kaunis.") == [
        (CORRECT, "Sää", "Sää", []),
        (CORRECT, "on", "on", []),
        (ERROR, "tänään", None, ["missing_word"]),
        (CORRECT, "tosi", "tosi", []),
        (CORRECT, "kaunis.", "kaunis.", []),
    ]


def test_an_extra_word_is_reported_once() -> None:
    assert verdicts("Mä tuun kotiin.", "Mä tuun nyt kotiin.") == [
        (CORRECT, "Mä", "Mä", []),
        (CORRECT, "tuun", "tuun", []),
        (ERROR, None, "nyt", ["extra_word"]),
        (CORRECT, "kotiin.", "kotiin.", []),
    ]


def test_character_diff_marks_what_differs() -> None:
    expected, actual = diff_characters("kauppaan", "kaupan")
    assert "".join(text for text, _ in expected) == "kauppaan"
    assert "".join(text for text, _ in actual) == "kaupan"
    assert "".join(text for text, same in expected if not same) == "pa"
    assert all(same for _, same in actual)


def test_diff_segments_keep_the_capital_letter_of_the_transcript() -> None:
    result = check_dictation("Kauppaan mennään.", "kaupaan mennään")
    word = result.words[0]
    assert "".join(text for text, _ in word.expected_segments) == "Kauppaan"


# --- Error categories --------------------------------------------------------


@pytest.mark.parametrize(
    ("reference", "answer"),
    [
        ("tuuli", "tuli"),
        ("tapaan", "tapan"),
        ("kaatuu", "katuu"),
        ("määrä", "märä"),
        ("sataa", "sata"),
        ("tili", "tiili"),
        ("väärin", "värin"),
    ],
)
def test_vowel_length(reference: str, answer: str) -> None:
    assert classify_pair(reference, answer) == (ERROR, ["vowel_length"], None)


@pytest.mark.parametrize(
    ("reference", "answer"),
    [
        ("kukka", "kuka"),
        ("takka", "taka"),
        ("matto", "mato"),
        ("kissa", "kisa"),
        ("tullee", "tulee"),
        ("kaupassa", "kaupasa"),
        ("pappi", "papi"),
        ("kanna", "kana"),
    ],
)
def test_consonant_length(reference: str, answer: str) -> None:
    assert classify_pair(reference, answer) == (ERROR, ["consonant_length"], None)


@pytest.mark.parametrize(
    ("reference", "answer"),
    [
        ("sää", "saa"),
        ("pöytä", "poyta"),
        ("näin", "nain"),
        ("hän", "han"),
        ("yö", "yo"),
        ("käsi", "kasi"),
        ("syödä", "syoda"),
    ],
)
def test_umlaut_confusion(reference: str, answer: str) -> None:
    assert classify_pair(reference, answer) == (ERROR, ["umlaut"], None)


def test_several_spelling_problems_in_one_word_are_all_named() -> None:
    # "tapaan" heard as "tappan": consonant doubled, vowel shortened.
    kind, categories, _ = classify_pair("tapaan", "tappan")
    assert kind == ERROR
    assert sorted(categories) == ["consonant_length", "vowel_length"]

    # "määrää" heard as "mara": vowels shortened and dots missing.
    kind, categories, _ = classify_pair("määrää", "mara")
    assert sorted(categories) == ["umlaut", "vowel_length"]


@pytest.mark.parametrize(
    ("reference", "answer"),
    [
        ("talossa", "talosta"),
        ("kauppaan", "kaupassa"),
        ("menen", "menet"),
        ("koiran", "koiraa"),
        ("suomalaisia", "suomalaiset"),
        ("opiskelen", "opiskelee"),
        ("kirjoittanut", "kirjoitti"),
        ("ystävälle", "ystävältä"),
    ],
)
def test_wrong_ending_by_the_stem_rule(reference: str, answer: str) -> None:
    assert classify_pair(reference, answer) == (ERROR, ["wrong_ending"], None)


@pytest.mark.parametrize(
    ("reference", "answer"),
    [
        ("kissa", "koira"),
        ("kissa", "kisko"),
        ("auto", "talo"),
        ("mennä", "tulla"),
        ("huomenna", "eilen"),
        ("suomi", "suola"),
    ],
)
def test_completely_wrong_word(reference: str, answer: str) -> None:
    assert classify_pair(reference, answer) == (ERROR, ["wrong_word"], None)


def test_a_lemmatizer_recognizes_endings_the_stem_rule_cannot() -> None:
    # "katu" -> "kadun": the stem itself changes, so the letters barely overlap.
    lemmas = {"kadun": {"katu"}, "katu": {"katu"}, "kato": {"kato"}}

    def lemmatize(word: str) -> set[str]:
        return lemmas.get(word, {word})

    assert classify_pair("kadun", "katu")[1] == ["wrong_word"]
    assert classify_pair("kadun", "katu", lemmatize=lemmatize)[1] == ["wrong_ending"]
    # ...and stops the stem rule from seeing a shared stem that is not there.
    assert classify_pair("kadun", "kato", lemmatize=lemmatize)[1] == ["wrong_word"]


def test_with_lemmas_a_real_other_form_is_a_wrong_ending_not_a_length_slip() -> None:
    lemmas = {"kauppaan": {"kauppa"}, "kaupan": {"kauppa"}, "tuuli": {"tuuli"}, "tuli": {"tuli"}}

    def lemmatize(word: str) -> set[str]:
        return lemmas.get(word, {word})

    # "kaupan" is the genitive of the same word: the ending is what is wrong.
    assert classify_pair("kauppaan", "kaupan", lemmatize=lemmatize)[1] == ["wrong_ending"]
    # "kaupaan" is not a word at all: that is a spelling slip.
    assert classify_pair("kauppaan", "kaupaan", lemmatize=lemmatize)[1] == ["consonant_length"]
    # "tuuli" and "tuli" are different words that differ only in length.
    assert classify_pair("tuuli", "tuli", lemmatize=lemmatize)[1] == ["vowel_length"]


# --- Numbers -----------------------------------------------------------------


@pytest.mark.parametrize(
    ("reference", "answer"),
    [
        ("26", "kaksikymmentäkuusi"),
        ("kaksi", "2"),
        ("5", "viis"),
        ("26", "kahdeskymmeneskuudes"),
        ("kakskyt", "20"),
        ("sata", "100"),
    ],
)
def test_a_number_written_the_other_way_is_equivalent(reference: str, answer: str) -> None:
    assert classify_pair(reference, answer) == (EQUIVALENT, [], NOTE_NUMBER)


@pytest.mark.parametrize(
    ("reference", "answer"),
    [("26", "27"), ("kaksi", "kolme"), ("15", "viisikymmentä"), ("2", "kahden"), ("kello", "7")],
)
def test_number_errors(reference: str, answer: str) -> None:
    assert classify_pair(reference, answer) == (ERROR, ["number"], None)


def test_a_date_in_a_sentence() -> None:
    result = check_dictation("Testi on 16. tammikuuta.", "testi on kuudestoista tammikuuta")
    assert result.accuracy == 1.0
    assert result.words[2].kind == EQUIVALENT
    assert result.words[2].note == NOTE_NUMBER


# --- Puhekieli ---------------------------------------------------------------


@pytest.mark.parametrize(
    ("spoken", "written"),
    [
        ("mä", "minä"),
        ("sä", "sinä"),
        ("mun", "minun"),
        ("mulla", "minulla"),
        ("sulle", "sinulle"),
        ("oon", "olen"),
        ("oot", "olet"),
        ("ollaan", "olemme"),
        ("mennään", "menemme"),
        ("tuun", "tulen"),
        ("meen", "menen"),
        ("tää", "tämä"),
        ("toi", "tuo"),
        ("nää", "nämä"),
        ("täs", "tässä"),
        ("siel", "siellä"),
        ("mis", "missä"),
        ("miks", "miksi"),
        ("et", "että"),
        ("mut", "mutta"),
        ("ku", "kun"),
        ("sit", "sitten"),
        ("kyl", "kyllä"),
        ("kans", "kanssa"),
        ("kaa", "kanssa"),
        ("yks", "yksi"),
        ("kaks", "kaksi"),
        ("uus", "uusi"),
        ("anteeks", "anteeksi"),
        ("onks", "onko"),
        ("tuleeks", "tuleeko"),
        ("ootko", "oletko"),
        ("ois", "olisi"),
        ("tarvii", "tarvitsee"),
        ("kattoo", "katsoo"),
        ("kato", "katso"),
        ("tiiän", "tiedän"),
        ("meiän", "meidän"),
        ("kahen", "kahden"),
        ("ite", "itse"),
        ("semmonen", "semmoinen"),
        ("sellanen", "sellainen"),
        ("punanen", "punainen"),
        ("vaikee", "vaikea"),
        ("pimee", "pimeä"),
        ("maitoo", "maitoa"),
        ("kahvii", "kahvia"),
        ("sanonu", "sanonut"),
        ("ollu", "ollut"),
        ("menny", "mennyt"),
        ("talos", "talossa"),
        ("koulust", "koulusta"),
        ("pöydäl", "pöydällä"),
        ("kouluu", "kouluun"),
    ],
)
def test_spoken_and_written_forms_are_equivalent_both_ways(spoken: str, written: str) -> None:
    assert classify_pair(written, spoken) == (EQUIVALENT, [], NOTE_REGISTER)
    assert classify_pair(spoken, written) == (EQUIVALENT, [], NOTE_REGISTER)


@pytest.mark.parametrize(
    ("first", "second"),
    [
        ("minut", "mutta"),  # both shorten to "mut", but they are different words
        ("kun", "kuin"),
        ("koulu", "koulut"),  # a missed plural is a real error
        ("talo", "talon"),
        ("minä", "sinä"),
        ("olen", "olet"),
        ("tämä", "tuo"),
        ("kissa", "kissan"),
    ],
)
def test_real_differences_are_not_excused_as_register(first: str, second: str) -> None:
    assert not are_equivalent(first, second)
    assert classify_pair(first, second)[0] == ERROR


def test_a_whole_sentence_in_the_other_register_is_fully_accepted() -> None:
    result = check_dictation(
        "Mä oon sitä mieltä, et tää on ihan hyvä juttu.",
        "Minä olen sitä mieltä, että tämä on ihan hyvä juttu.",
    )
    assert result.accuracy == 1.0
    assert [word.kind for word in result.words] == [
        EQUIVALENT, EQUIVALENT, CORRECT, CORRECT, EQUIVALENT, EQUIVALENT,
        CORRECT, CORRECT, CORRECT, CORRECT,
    ]  # fmt: skip
    assert result.errors == []


def test_phrases_with_a_different_number_of_words() -> None:
    assert verdicts("Se oli niinku tosi hyvä.", "Se oli niin kuin tosi hyvä.") == [
        (CORRECT, "Se", "Se", []),
        (CORRECT, "oli", "oli", []),
        (EQUIVALENT, "niinku", "niin kuin", []),
        (CORRECT, "tosi", "tosi", []),
        (CORRECT, "hyvä.", "hyvä.", []),
    ]
    assert check_dictation("Emmä tiedä.", "En minä tiedä.").accuracy == 1.0
    assert check_dictation("En minä tiedä.", "Emmä tiedä.").accuracy == 1.0


def test_a_compound_written_apart_is_accepted_and_noted() -> None:
    result = check_dictation("Koulumatka on pitkä.", "Koulu matka on pitkä.")
    assert result.accuracy == 1.0
    assert result.words[0].kind == EQUIVALENT
    assert result.words[0].note == NOTE_SPACING
    assert check_dictation("Linja-auto tuli.", "Linja auto tuli.").accuracy == 1.0


def test_the_judge_is_consulted_only_when_the_rules_find_an_error() -> None:
    asked: list[tuple[str, str]] = []

    def judge(reference: str, answer: str) -> bool:
        asked.append((reference, answer))
        return (reference, answer) == ("tota", "tuota")

    assert classify_pair("mä", "minä", judge_equivalent=judge)[0] == EQUIVALENT
    assert classify_pair("tuuli", "tuli", judge_equivalent=judge)[1] == ["vowel_length"]
    assert asked == [], "known variants and spelling slips never reach the judge"

    assert classify_pair("tota", "tuota", judge_equivalent=judge) == (
        EQUIVALENT, [], NOTE_REGISTER,
    )  # fmt: skip
    assert classify_pair("kissa", "koira", judge_equivalent=judge)[1] == ["wrong_word"]
    assert asked == [("tota", "tuota"), ("kissa", "koira")]


# --- Whole sentences and scoring --------------------------------------------


def test_a_realistic_attempt_with_several_kinds_of_error() -> None:
    result = check_dictation(
        "Mä oon menossa kauppaan, koska meiltä on maito loppu.",
        "Minä oon menosa kaupassa koska meillä maito lopu.",
    )
    assert [(word.kind, word.categories) for word in result.words] == [
        (EQUIVALENT, []),                    # Mä / Minä
        (CORRECT, []),                       # oon
        (ERROR, ["consonant_length"]),       # menossa / menosa
        (ERROR, ["wrong_ending"]),           # kauppaan / kaupassa
        (CORRECT, []),                       # koska
        (ERROR, ["wrong_ending"]),           # meiltä / meillä
        (ERROR, ["missing_word"]),           # on
        (CORRECT, []),                       # maito
        (ERROR, ["consonant_length"]),       # loppu / lopu
    ]  # fmt: skip
    # 4 of 9 words are right.
    assert result.accuracy == pytest.approx(4 / 9, abs=0.001)
    assert result.reference_word_count == 9


def test_extra_words_lower_the_score() -> None:
    result = check_dictation("Moi vaan.", "Moi vaan sitten nyt.")
    # 2 right out of 2 transcript words + 2 extra words.
    assert result.accuracy == 0.5


def test_errors_point_at_their_transcript_word() -> None:
    result = check_dictation("Mä tuun huomenna kotiin.", "Mä tuun kotiin.")
    missing = result.errors[0]
    assert missing.expected == "huomenna"
    assert missing.reference_index == 2


def test_word_positions_count_punctuation_only_pieces_of_the_transcript() -> None:
    # The dash is not a word to compare, but it still occupies position 1 in
    # the transcript, so "tuun" is word 3 there (which is what a lookup needs).
    result = check_dictation("No – mä tuun kotiin.", "no mä tulen kotiin")
    assert [(word.expected, word.reference_index) for word in result.words] == [
        ("No", 0),
        ("mä", 2),
        ("tuun", 3),
        ("kotiin.", 4),
    ]


def test_result_serializes_to_plain_json() -> None:
    import json

    result = check_dictation("Mä tuun kotiin.", "Minä tulen koti")
    stored = json.loads(json.dumps(result.to_json()))
    assert stored[0]["kind"] == EQUIVALENT
    assert stored[2]["categories"] == ["wrong_ending"]
    assert stored[2]["expected_segments"][0] == ["koti", True]
