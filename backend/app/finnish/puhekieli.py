"""Spoken Finnish (puhekieli) and written Finnish (kirjakieli) equivalents.

Whisper sometimes writes what was said ("mä oon") and sometimes tidies it
into written Finnish ("minä olen"). If my dictation answer is the other
variant of the same words, that is not a listening error.

Two sources of equivalence:

1. A seed table of common pairs (pronouns, "olla", frequent verbs, ...).
2. A few regular sound patterns (final -i dropped after -ks, participles
   losing -t, -ea becoming -ee, ...), applied as rules.

Anything outside these can be judged by Claude (see milestone 5).
"""

# Each line: written form, then its spoken variants.
_SEED = """
minä: mä mie
sinä: sä sie
hän: se
he: ne
minun: mun
sinun: sun
hänen: sen
meidän: meiän
teidän: teiän
heidän: heiän niiden
minulla: mulla
sinulla: sulla
hänellä: sillä
meillä: meil
teillä: teil
minulle: mulle
sinulle: sulle
hänelle: sille
minulta: multa
sinulta: sulta
minua: mua
sinua: sua
minut: mut
sinut: sut
minusta: musta
sinusta: susta
minuun: muhun
sinuun: suhun
minussa: mussa
sinussa: sussa
olen: oon
olet: oot
olemme: ollaan
olette: ootte
ole: oo
olisi: ois
olisin: oisin
olisit: oisit
olisiko: oisko
olisimme: oltais oltaisiin
oletko: ootko ooksä ootsä
onko: onks
eikö: eiks
enkö: enks
etkö: etks
tulen: tuun
tulet: tuut
tule: tuu
tuletko: tuutko tuuksä
tulemme: tullaan
menen: meen
menet: meet
mene: mee
menemme: mennään
panen: paan
panet: paat
pane: paa
teemme: tehdään
otamme: otetaan
katsomme: katotaan
näemme: nähdään
syömme: syödään
juomme: juodaan
lähdemme: lähetään lähdetään
saamme: saadaan
käymme: käydään
puhumme: puhutaan
asumme: asutaan
voimme: voidaan
haluamme: halutaan
tiedän: tiiän
tiedät: tiiät
tiedä: tiiä
tarvitsee: tarvii tarttee
tarvitse: tartte tarvi
tarvitsen: tarviin tartten
tarvitsetko: tarviitko tartteksä
katso: kato
katsoo: kattoo
katsoa: kattoa
katson: katon
katsotaan: katotaan
katsoin: katoin
etsiä: ettiä
etsin: etin
etsii: ettii
itse: ite
itselle: itelle
itseni: iteni
viitsi: viitti
tämä: tää
tuo: toi
nämä: nää
nuo: noi
tämän: tän
tuon: ton
tässä: täs
tuossa: tos
siinä: siin
tähän: tähä
tuohon: tohon
siihen: siihe
tältä: tält
täällä: tääl
tuolla: tuol
siellä: siel
täältä: täält
sieltä: sielt
tuolta: tuolt
missä: mis
mistä: mist
mihin: mihi mihkä
miksi: miks
kuinka: kui
että: et
mutta: mut
kun: ku
kuin: ku
vaikka: vaik
sitten: sit sitte
kyllä: kyl
vielä: viel
niin: nii
näin: näi
noin: noi
kanssa: kans kaa
ainakin: ainaki
ehkä: ehk
vähän: vähä
paljon: paljo
enää: enään
vain: vaan
tänään: tänää
huomenna: huomen
eilen: eile
aina: ain
ihan: iha
semmoinen: semmonen
tämmöinen: tämmönen
tuommoinen: tommonen
sellainen: sellanen
tällainen: tällanen
tuollainen: tollanen
millainen: millanen
yksi: yks
kaksi: kaks
viisi: viis
kuusi: kuus
seitsemän: seittemän
kahdeksan: kaheksan
yhdeksän: yheksän
kahden: kahen
yhden: yhen
kahdestaan: kahestaan
uusi: uus
vuosi: vuos
kotiin: kotii
takaisin: takasin
"""

# Phrases where the number of words differs: (written, spoken).
# Pairs with the same number of words ("ei ole" / "ei oo") need no entry here;
# the word table above already covers them one word at a time.
_PHRASES: list[tuple[str, str]] = [
    ("niin kuin", "niinku"),
    ("niin kuin", "niinkun"),
    ("en minä", "emmä"),
    ("et sinä", "etsä"),
    ("että ei", "ettei"),
    ("että en", "etten"),
    ("että et", "ettet"),
    ("oletko sinä", "ooksä"),
    ("oletko sinä", "ootsä"),
    ("tuletko sinä", "tuuksä"),
    ("menetkö sinä", "meeksä"),
    ("tiedätkö sinä", "tiiäksä"),
    ("tarvitsetko sinä", "tartteksä"),
    ("onko sinulla", "onksulla"),
    ("minkä takia", "minkätakia"),
    ("sen takia", "sentakia"),
]

VOWELS = "aeiouyäö"


def _parse_seed(text: str) -> list[tuple[str, list[str]]]:
    entries = []
    for line in text.strip().splitlines():
        written, _, spoken = line.partition(":")
        entries.append((written.strip(), spoken.split()))
    return entries


def _build_groups(entries: list[tuple[str, list[str]]]) -> dict[str, frozenset[str]]:
    """Map every form to the set of written forms it can stand for."""
    groups: dict[str, set[str]] = {}
    for written, spoken_forms in entries:
        for form in [written, *spoken_forms]:
            groups.setdefault(form, set()).add(written)
    return {form: frozenset(written) for form, written in groups.items()}


_WORD_GROUPS = _build_groups(_parse_seed(_SEED))

_PHRASE_PAIRS: frozenset[frozenset[str]] = frozenset(
    frozenset({written, spoken}) for written, spoken in _PHRASES
)


def _rule_variants(word: str) -> set[str]:
    """Written-Finnish candidates for a spoken form, from regular sound patterns."""
    variants: set[str] = set()

    # Final -i dropped after "ks": miks -> miksi, anteeks -> anteeksi, yks -> yksi.
    if word.endswith("ks") and len(word) > 3:
        variants.add(word + "i")
        # Question ending: onks -> onko, tuleeks -> tuleeko, meneeks -> meneekö.
        variants.add(word[:-1] + "o")
        variants.add(word[:-1] + "ö")

    # Participles lose their final -t: sanonu -> sanonut, menny -> mennyt,
    # ollu -> ollut. Limited to -nu/-ny and doubled consonants, so that an
    # ordinary plural such as "koulut" is not mistaken for one.
    if len(word) > 3 and word[-1] in "uy":
        doubled = word[-2] == word[-3] and word[-2] in "lnrs"
        if word[-2] == "n" or doubled:
            variants.add(word + "t")

    # -inen adjectives: punanen -> punainen, semmonen -> semmoinen.
    if word.endswith("nen") and len(word) > 4 and word[-4] in VOWELS and word[-4] != "i":
        variants.add(word[:-3] + "inen")

    # Vowel pairs levelled to a long vowel: vaikee -> vaikea, maitoo -> maitoa,
    # kahvii -> kahvia, pimee -> pimeä, tyttöö -> tyttöä.
    if len(word) > 3 and word[-1] == word[-2] and word[-1] in "eoöiuy":
        back = any(char in "aou" for char in word[:-2])
        variants.add(word[:-1] + ("a" if back else "ä"))

    # Final vowel dropped from case endings: talos -> talossa, koulust -> koulusta,
    # pöydäl -> pöydällä, kaupalt -> kaupalta.
    back = any(char in "aou" for char in word)
    ending_vowel = "a" if back else "ä"
    if len(word) > 3 and word[-2] in VOWELS:
        if word.endswith("s"):
            variants.add(word + "s" + ending_vowel)
        if word.endswith("l"):
            variants.add(word + "l" + ending_vowel)
    if len(word) > 4 and word.endswith(("st", "lt")) and word[-3] in VOWELS:
        variants.add(word + ending_vowel)

    # Final -n dropped from the illative and similar: kouluu -> kouluun.
    if len(word) > 3 and word[-1] == word[-2] and word[-1] in VOWELS:
        variants.add(word + "n")

    return variants


def written_forms(word: str) -> frozenset[str]:
    """Every written-Finnish form that `word` may stand for, including itself."""
    forms = {word} | _rule_variants(word)
    forms |= _WORD_GROUPS.get(word, frozenset())
    return frozenset(forms)


def are_equivalent(first: str, second: str) -> bool:
    """Are two normalized words spoken/written variants of each other?"""
    if first == second:
        return True
    return bool(written_forms(first) & written_forms(second))


def are_equivalent_phrases(first: list[str], second: list[str]) -> bool:
    """Are two short runs of words variants of each other?

    Covers cases where the number of words differs ("niinku" / "niin kuin"),
    and compounds written apart or together ("koulu matka" / "koulumatka").
    """
    joined_first, joined_second = " ".join(first), " ".join(second)
    if joined_first == joined_second:
        return True
    if frozenset({joined_first, joined_second}) in _PHRASE_PAIRS:
        return True
    return "".join(first).replace("-", "") == "".join(second).replace("-", "")
