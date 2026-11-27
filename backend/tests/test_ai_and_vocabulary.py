"""Word lookup, explanations, the equivalence judge and vocabulary, with a fake Claude."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.ai.cache import cache_key
from app.ai.client import AIError, get_ai_client
from app.config import Settings
from app.deps import ensure_default_user
from app.finnish.lemmas import get_lemmatizer
from app.models import AICache, Clip, Sentence


class FakeClaude:
    """Answers from a script and records what it was asked."""

    model = "fake-model"

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.fail_with: str | None = None

    def complete_json(self, *, system: str, user: str, schema: dict, max_tokens: int = 4000):
        self.calls.append({"system": system, "user": user})
        if self.fail_with:
            raise AIError(self.fail_with)
        properties = schema["properties"]
        if "gloss" in properties:
            return {"lemma": "kauppa", "gloss": "to the shop", "note": "illative singular"}
        if "equivalent" in properties:
            return {"equivalent": "tota" in user and "tuota" in user}
        return {
            "written_finnish": "Minä olen menossa kauppaan.",
            "reductions": [{"spoken": "mä", "written": "minä", "note": "pronoun shortened"}],
            "endings": [{"word": "kauppaan", "explanation": "illative: into the shop"}],
            "listening_tip": "Listen for the long vowel before -n.",
            "english": "I'm going to the shop.",
        }


class FakeLemmatizer:
    def lemmas(self, word: str) -> set[str]:
        return {"kauppaan": {"kauppa"}, "kaupan": {"kauppa"}, "kuusi": {"kuusi", "kuu"}}.get(
            word, {word}
        )


@pytest.fixture
def claude(client: TestClient) -> FakeClaude:
    fake = FakeClaude()
    client.app.dependency_overrides[get_ai_client] = lambda: fake
    return fake


@pytest.fixture
def sentence_id(session: Session, settings: Settings) -> int:
    user = ensure_default_user(session, settings)
    clip = Clip(user_id=user.id, title="Arki", source_type="upload", status="ready", duration_s=9)
    session.add(clip)
    session.flush()
    text = "Mä oon menossa kauppaan, tota noin."
    words = [
        {"text": token, "start": index * 0.4, "end": index * 0.4 + 0.3, "prob": 0.9}
        for index, token in enumerate(text.split())
    ]
    sentence = Sentence(
        user_id=user.id, clip_id=clip.id, position=0, start_s=0.0, end_s=2.4,
        text=text, original_text=text, words=words,
    )  # fmt: skip
    session.add(sentence)
    session.commit()
    return sentence.id


# --- Word lookup -------------------------------------------------------------


def test_lookup_without_ai_or_voikko_still_answers(client, sentence_id) -> None:
    body = client.get(f"/api/sentences/{sentence_id}/words/3").json()
    assert body == {
        "word": "kauppaan",
        "lemmas": [],
        "lemma": None,
        "gloss": None,
        "note": None,
        "ai_available": False,
        "error": None,
        "saved_id": None,
    }


def test_lookup_uses_claude_for_the_gloss_and_strips_punctuation(
    client, claude, sentence_id
) -> None:
    body = client.get(f"/api/sentences/{sentence_id}/words/3").json()
    assert body["word"] == "kauppaan"
    assert body["gloss"] == "to the shop"
    assert body["note"] == "illative singular"
    assert body["lemma"] == "kauppa", "Claude's lemma is used when Voikko is absent"
    assert "Word: kauppaan" in claude.calls[0]["user"]
    assert "Mä oon menossa kauppaan" in claude.calls[0]["user"]


def test_lookup_is_cached(client, claude, sentence_id, session: Session) -> None:
    client.get(f"/api/sentences/{sentence_id}/words/3")
    client.get(f"/api/sentences/{sentence_id}/words/3")
    assert len(claude.calls) == 1
    assert len(session.exec(select(AICache)).all()) == 1


def test_lookup_prefers_an_unambiguous_voikko_lemma(client, claude, sentence_id) -> None:
    client.app.dependency_overrides[get_lemmatizer] = lambda: FakeLemmatizer()
    body = client.get(f"/api/sentences/{sentence_id}/words/3").json()
    assert body["lemmas"] == ["kauppa"]
    assert body["lemma"] == "kauppa"


def test_lookup_reports_a_claude_failure_without_failing(client, claude, sentence_id) -> None:
    claude.fail_with = "Claude is rate limited right now. Try again in a minute."
    response = client.get(f"/api/sentences/{sentence_id}/words/3")
    assert response.status_code == 200
    assert response.json()["gloss"] is None
    assert "rate limited" in response.json()["error"]


def test_lookup_of_a_missing_word_is_404(client, sentence_id) -> None:
    assert client.get(f"/api/sentences/{sentence_id}/words/99").status_code == 404


# --- Explanations ------------------------------------------------------------


def attempt(client: TestClient, sentence_id: int, answer: str) -> dict:
    return client.post(
        "/api/dictation/check", json={"sentence_id": sentence_id, "answer": answer}
    ).json()


def test_explain_needs_an_api_key(client, sentence_id) -> None:
    attempt_id = attempt(client, sentence_id, "mä oon menossa kaupan")["id"]
    response = client.post(f"/api/dictation/attempts/{attempt_id}/explain")
    assert response.status_code == 503
    assert "ANTHROPIC_API_KEY" in response.json()["detail"]


def test_explain_sends_the_errors_and_caches_the_answer(client, claude, sentence_id) -> None:
    attempt_id = attempt(client, sentence_id, "mä oon menossa kaupassa tota noin")["id"]
    claude.calls.clear()

    first = client.post(f"/api/dictation/attempts/{attempt_id}/explain")
    second = client.post(f"/api/dictation/attempts/{attempt_id}/explain")

    assert first.status_code == 200
    assert first.json()["written_finnish"] == "Minä olen menossa kauppaan."
    assert first.json()["endings"][0]["word"] == "kauppaan"
    assert first.json() == second.json()
    assert len(claude.calls) == 1, "the second request is served from the cache"
    prompt = claude.calls[0]["user"]
    assert "said: kauppaan, | wrote: kaupassa | wrong_ending" in prompt


def test_explain_reports_a_claude_failure(client, claude, sentence_id) -> None:
    attempt_id = attempt(client, sentence_id, "mä oon menossa kaupan")["id"]
    claude.fail_with = "Could not reach Claude. Check your internet connection."
    response = client.post(f"/api/dictation/attempts/{attempt_id}/explain")
    assert response.status_code == 502
    assert "Could not reach Claude" in response.json()["detail"]


# --- The equivalence judge and the lemmatizer in a real check ----------------


def test_claude_accepts_a_variant_the_table_does_not_know(client, claude, sentence_id) -> None:
    body = attempt(client, sentence_id, "mä oon menossa kauppaan tuota noin")
    assert body["accuracy"] == 1.0
    assert body["words"][4]["kind"] == "equivalent"
    assert len(claude.calls) == 1


def test_claude_is_not_asked_about_words_that_look_nothing_alike(
    client, claude, sentence_id
) -> None:
    body = attempt(client, sentence_id, "mä oon menossa kauppaan koira noin")
    assert body["words"][4]["categories"] == ["wrong_word"]
    assert claude.calls == []


def test_a_claude_failure_does_not_break_the_check(client, claude, sentence_id) -> None:
    claude.fail_with = "Claude is having trouble right now."
    body = attempt(client, sentence_id, "mä oon menossa kauppaan tuota noin")
    assert body["words"][4]["kind"] == "error"


def test_voikko_lemmas_decide_wrong_ending(client, sentence_id) -> None:
    client.app.dependency_overrides[get_lemmatizer] = lambda: FakeLemmatizer()
    body = attempt(client, sentence_id, "mä oon menossa kaupan tota noin")
    assert body["words"][3]["categories"] == ["wrong_ending"]


# --- Vocabulary --------------------------------------------------------------


def test_save_list_edit_and_delete_a_word(client, sentence_id) -> None:
    saved = client.post(
        "/api/vocab",
        json={"sentence_id": sentence_id, "word_index": 3, "lemma": "kauppa", "gloss": "shop"},
    )
    assert saved.status_code == 201
    item = saved.json()
    assert item["surface"] == "kauppaan"
    assert item["context_text"] == "Mä oon menossa kauppaan, tota noin."
    assert (item["context_start_s"], item["context_end_s"]) == (0.0, 2.4)
    assert item["clip_title"] == "Arki"

    assert [word["lemma"] for word in client.get("/api/vocab").json()] == ["kauppa"]
    assert client.get(f"/api/sentences/{sentence_id}/words/3").json()["saved_id"] == item["id"]

    edited = client.patch(f"/api/vocab/{item['id']}", json={"gloss": "shop, store"}).json()
    assert edited["gloss"] == "shop, store"
    assert edited["lemma"] == "kauppa"

    assert client.delete(f"/api/vocab/{item['id']}").status_code == 204
    assert client.get("/api/vocab").json() == []


def test_saving_the_same_word_twice_keeps_one_entry(client, sentence_id) -> None:
    first = client.post("/api/vocab", json={"sentence_id": sentence_id, "word_index": 3}).json()
    second = client.post("/api/vocab", json={"sentence_id": sentence_id, "word_index": 3}).json()
    assert first["id"] == second["id"]
    assert len(client.get("/api/vocab").json()) == 1


def test_vocabulary_search(client, sentence_id) -> None:
    client.post(
        "/api/vocab",
        json={"sentence_id": sentence_id, "word_index": 3, "lemma": "kauppa", "gloss": "shop"},
    )
    client.post(
        "/api/vocab",
        json={"sentence_id": sentence_id, "word_index": 2, "lemma": "meno", "gloss": "going"},
    )

    def found(q: str) -> list[str]:
        return [word["surface"] for word in client.get("/api/vocab", params={"q": q}).json()]

    assert found("shop") == ["kauppaan"]
    assert found("MENO") == ["menossa"]
    assert found("kaup") == ["kauppaan"]
    assert found("zzz") == []


def test_a_saved_word_survives_deleting_its_clip(client, sentence_id, session: Session) -> None:
    client.post("/api/vocab", json={"sentence_id": sentence_id, "word_index": 3})
    clip_id = session.exec(select(Clip)).one().id
    client.delete(f"/api/clips/{clip_id}")

    item = client.get("/api/vocab").json()[0]
    assert item["surface"] == "kauppaan"
    assert item["clip_id"] is None
    assert item["context_text"].startswith("Mä oon menossa")


def test_cache_key_depends_on_everything_that_matters() -> None:
    base = cache_key("gloss", "model-a", 1, {"word": "talo"})
    assert base == cache_key("gloss", "model-a", 1, {"word": "talo"})
    assert base != cache_key("gloss", "model-b", 1, {"word": "talo"})
    assert base != cache_key("gloss", "model-a", 2, {"word": "talo"})
    assert base != cache_key("explain", "model-a", 1, {"word": "talo"})
    assert base != cache_key("gloss", "model-a", 1, {"word": "talon"})


def test_a_word_from_a_dictation_result_can_be_looked_up_and_saved(
    client, claude, sentence_id
) -> None:
    # The result of a dictation says where each transcript word sits...
    body = attempt(client, sentence_id, "mä oon menossa tota noin")
    missing = next(word for word in body["words"] if word["categories"] == ["missing_word"])
    assert missing["expected"] == "kauppaan,"

    # ...and that position works for looking the word up and saving it.
    index = missing["reference_index"]
    looked_up = client.get(f"/api/sentences/{sentence_id}/words/{index}").json()
    assert looked_up["word"] == "kauppaan"
    saved = client.post("/api/vocab", json={"sentence_id": sentence_id, "word_index": index})
    assert saved.json()["surface"] == "kauppaan"


def test_lookup_works_for_a_sentence_without_word_timings(
    client, sentence_id, session: Session
) -> None:
    sentence = session.get(Sentence, sentence_id)
    sentence.words = []
    session.add(sentence)
    session.commit()
    assert client.get(f"/api/sentences/{sentence_id}/words/3").json()["word"] == "kauppaan"
