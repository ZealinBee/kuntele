"""Finnish numbers: digits and number words.

Whisper often writes "26" where the speaker said "kaksikymmentäkuusi". In a
dictation, writing either is correct, so both are reduced to the same value.
"""

_UNITS = {
    "nolla": 0, "yksi": 1, "kaksi": 2, "kolme": 3, "neljä": 4, "viisi": 5,
    "kuusi": 6, "seitsemän": 7, "kahdeksan": 8, "yhdeksän": 9, "kymmenen": 10,
}  # fmt: skip

# Spoken short forms: "yks", "kaks", "viis", "kuus", "seittemän", ...
_COLLOQUIAL_UNITS = {
    "yks": 1, "kaks": 2, "kol": 3, "nel": 4, "viis": 5, "kuus": 6,
    "seittemän": 7, "seitsemä": 7, "seittemä": 7, "kaheksan": 8, "kaheksa": 8,
    "kahdeksa": 8, "yheksän": 9, "yheksä": 9, "yhdeksä": 9, "kymmene": 10, "kymppi": 10,
}  # fmt: skip

_ORDINAL_UNITS = {
    "ensimmäinen": 1, "toinen": 2, "kolmas": 3, "neljäs": 4, "viides": 5,
    "kuudes": 6, "seitsemäs": 7, "kahdeksas": 8, "yhdeksäs": 9, "kymmenes": 10,
    # Inside compound ordinals, 1 and 2 take different forms: "kahdeskymmenesyhdes".
    "yhdes": 1, "kahdes": 2,
}  # fmt: skip

_ALL_UNITS = {**_UNITS, **_COLLOQUIAL_UNITS}

_TEEN = "toista"
_TENS = ("kymmentä", "kymment", "kyt")
_ORDINAL_TEEN = "toista"
_ORDINAL_TENS = "kymmenes"
_ORDINAL_HUNDRED = "sadas"


def _take_unit(text: str, units: dict[str, int]) -> tuple[int, str] | None:
    """If `text` starts with a unit word, return its value and the rest."""
    # Longest first, so "kahdeksan" is not read as "kahde...".
    for word in sorted(units, key=len, reverse=True):
        if text.startswith(word):
            return units[word], text[len(word) :]
    return None


def _parse_below_100(text: str) -> tuple[int, str] | None:
    """Parse a cardinal from 1 to 99 at the start of `text`."""
    unit = _take_unit(text, _ALL_UNITS)
    if unit is None:
        return None
    value, rest = unit
    if value == 10:
        return 10, rest
    if rest.startswith(_TEEN):
        return 10 + value, rest[len(_TEEN) :]
    for tens in _TENS:
        if rest.startswith(tens):
            rest = rest[len(tens) :]
            ones = _take_unit(rest, _ALL_UNITS)
            if ones and 1 <= ones[0] <= 9:
                return value * 10 + ones[0], ones[1]
            return value * 10, rest
    return value, rest


def _parse_below_1000(text: str) -> tuple[int, str] | None:
    total = 0
    unit = _take_unit(text, _ALL_UNITS)
    if text.startswith("sata") and not text.startswith("sataa"):
        # One hundred is plain "sata"; "sataa" alone means "it rains".
        total, text = 100, text[len("sata") :]
    elif unit and 2 <= unit[0] <= 9 and unit[1].startswith("sataa"):
        # Several hundreds take the partitive: "kaksisataa".
        total, text = unit[0] * 100, unit[1][len("sataa") :]
    below = _parse_below_100(text)
    if below:
        return total + below[0], below[1]
    return (total, text) if total else None


def parse_cardinal(word: str) -> int | None:
    """The value of a Finnish cardinal written as one word, up to 999 999."""
    text = word.lower()
    if text == "nolla":
        return 0
    total = 0
    head = _parse_below_1000(text)
    if text.startswith("tuhat") and not text.startswith("tuhatta"):
        # One thousand is plain "tuhat".
        total, text = 1000, text[len("tuhat") :]
    elif head and head[0] >= 2 and head[1].startswith("tuhatta"):
        # Several thousands take the partitive: "kaksituhatta", "satatuhatta".
        total, text = head[0] * 1000, head[1][len("tuhatta") :]
    if not text:
        return total or None
    rest = _parse_below_1000(text)
    if rest and not rest[1]:
        return total + rest[0]
    return None


def parse_ordinal(word: str) -> int | None:
    """The value of a Finnish ordinal in its basic form, from 1 to 199."""
    text = word.lower()
    total = 0
    if text.startswith(_ORDINAL_HUNDRED):
        total, text = 100, text[len(_ORDINAL_HUNDRED) :]
        if not text:
            return total

    unit = _take_unit(text, _ORDINAL_UNITS)
    if unit is None:
        return None
    value, rest = unit
    if not rest:
        return total + value
    if rest == _ORDINAL_TEEN and 1 <= value <= 9:
        return total + 10 + value
    if rest.startswith(_ORDINAL_TENS) and 2 <= value <= 9:
        rest = rest[len(_ORDINAL_TENS) :]
        if not rest:
            return total + value * 10
        ones = _take_unit(rest, _ORDINAL_UNITS)
        if ones and not ones[1] and 1 <= ones[0] <= 9:
            return total + value * 10 + ones[0]
    return None


def number_value(word: str) -> int | None:
    """The number a normalized word stands for, or None if it is not a number.

    Accepts digits ("26"), cardinals ("kaksikymmentäkuusi", "kakskyt") and
    ordinals ("kahdeskymmeneskuudes"). Dates and ordinals lose their full stop
    during normalization, so "26." arrives here as "26".
    """
    if not word:
        return None
    if word.isdigit():
        return int(word)
    cardinal = parse_cardinal(word)
    if cardinal is not None:
        return cardinal
    return parse_ordinal(word)


def is_number(word: str) -> bool:
    return number_value(word) is not None
