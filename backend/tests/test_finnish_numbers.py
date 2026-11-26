import pytest

from app.finnish.normalize import normalize_word, tokenize
from app.finnish.numbers import number_value, parse_cardinal, parse_ordinal


@pytest.mark.parametrize(
    ("word", "value"),
    [
        ("nolla", 0),
        ("yksi", 1),
        ("kaksi", 2),
        ("kymmenen", 10),
        ("yksitoista", 11),
        ("kaksitoista", 12),
        ("yhdeksäntoista", 19),
        ("kaksikymmentä", 20),
        ("kaksikymmentäkuusi", 26),
        ("kolmekymmentäviisi", 35),
        ("yhdeksänkymmentäyhdeksän", 99),
        ("sata", 100),
        ("sataviisi", 105),
        ("kaksisataa", 200),
        ("kolmesataaneljäkymmentäkaksi", 342),
        ("tuhat", 1000),
        ("tuhatyhdeksänsataa", 1900),
        ("kaksituhatta", 2000),
        ("kaksituhattakaksikymmentäseitsemän", 2027),
        ("satatuhatta", 100000),
    ],
)
def test_cardinals(word: str, value: int) -> None:
    assert parse_cardinal(word) == value


@pytest.mark.parametrize(
    ("word", "value"),
    [
        ("yks", 1),
        ("kaks", 2),
        ("viis", 5),
        ("kakstoista", 12),
        ("kakskyt", 20),
        ("kakskytkuus", 26),
        ("kolkyt", 30),
        ("nelkytviis", 45),
        ("viiskyt", 50),
        ("seittemän", 7),
        ("kaheksan", 8),
        ("kakssataa", 200),
    ],
)
def test_colloquial_cardinals(word: str, value: int) -> None:
    assert parse_cardinal(word) == value


@pytest.mark.parametrize(
    ("word", "value"),
    [
        ("ensimmäinen", 1),
        ("toinen", 2),
        ("kolmas", 3),
        ("kymmenes", 10),
        ("yhdestoista", 11),
        ("kahdestoista", 12),
        ("kuudestoista", 16),
        ("kahdeskymmenes", 20),
        ("kahdeskymmenesyhdes", 21),
        ("kahdeskymmeneskuudes", 26),
        ("kolmaskymmenesyhdes", 31),
        ("sadas", 100),
    ],
)
def test_ordinals(word: str, value: int) -> None:
    assert parse_ordinal(word) == value


@pytest.mark.parametrize(
    "word",
    ["talo", "kaksio", "kolmeen", "sataa", "tuhatta", "yksin", "kuusikko", "kymmentä", ""],
)
def test_ordinary_words_are_not_numbers(word: str) -> None:
    # Only exact number forms count. "sataa" alone means "it rains", and
    # inflected forms such as "kolmeen" are left to the ordinary rules.
    assert number_value(word) is None


def test_number_value_reads_digits_and_words() -> None:
    assert number_value("26") == 26
    assert number_value("kaksikymmentäkuusi") == 26
    assert number_value("kahdeskymmeneskuudes") == 26


@pytest.mark.parametrize(
    ("word", "expected"),
    [
        ("Kauppaan,", "kauppaan"),
        ("“Moi!”", "moi"),
        ("EU:n", "eu:n"),
        ("linja-auto", "linja-auto"),
        ("vaa’an", "vaa'an"),
        ("26.", "26"),
        ("–", ""),
        ("-kin", "kin"),
        ("ÄITI", "äiti"),
        ("...", ""),
    ],
)
def test_normalize_word(word: str, expected: str) -> None:
    assert normalize_word(word) == expected


def test_normalize_treats_composed_and_decomposed_umlauts_alike() -> None:
    decomposed = "äiti"  # "a" followed by a combining diaeresis
    assert normalize_word(decomposed) == "äiti"


def test_tokenize_drops_bare_punctuation_and_keeps_surface_forms() -> None:
    tokens = tokenize("No – mä oon menossa, eiks niin?")
    assert [token.norm for token in tokens] == ["no", "mä", "oon", "menossa", "eiks", "niin"]
    assert [token.surface for token in tokens] == ["No", "mä", "oon", "menossa,", "eiks", "niin?"]
