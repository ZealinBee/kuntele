from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.models import User


def test_health(client: TestClient) -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_settings_have_sensible_defaults(client: TestClient) -> None:
    body = client.get("/api/settings").json()
    assert body["test_date"] == "2027-01-16"
    assert body["extensive_target_pct"] == 65
    assert body["playback_speed"] == 1.0
    assert body["theme"] == "system"


def test_default_user_is_created_once(client: TestClient, session: Session) -> None:
    client.get("/api/settings")
    client.get("/api/settings")
    assert len(session.exec(select(User)).all()) == 1


def test_update_changes_only_the_fields_sent(client: TestClient) -> None:
    response = client.patch("/api/settings", json={"theme": "dark", "test_date": "2027-03-20"})
    assert response.status_code == 200
    body = client.get("/api/settings").json()
    assert body["theme"] == "dark"
    assert body["test_date"] == "2027-03-20"
    assert body["extensive_target_pct"] == 65


def test_update_rejects_invalid_values(client: TestClient) -> None:
    assert client.patch("/api/settings", json={"playback_speed": 3}).status_code == 422
    assert client.patch("/api/settings", json={"theme": "neon"}).status_code == 422
    assert client.patch("/api/settings", json={"extensive_target_pct": 140}).status_code == 422


def test_system_status_reports_keys_without_revealing_them(client: TestClient) -> None:
    body = client.get("/api/system/status").json()
    assert body["anthropic_key"] is False
    assert body["claude_model"] == "claude-haiku-5-5"
    assert all(not isinstance(value, str) or "sk-" not in value for value in body.values())
