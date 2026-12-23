"""Registration requires mailbox proof before any account state is created."""

import importlib.util
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import Mock
from uuid import uuid4

import pytest
import sqlalchemy as sa
from fastapi import HTTPException
from sqlalchemy import func, select

from app.models import PolicyAcceptance, RegistrationChallenge, User, Workspace
from app.schemas.auth.user import RegistrationCode
from app.services.auth.registration_service import (
    request_registration_code,
    verify_registration_code,
)
from tests.utils import registration_token

EMAIL = "verify@example.com"


def payload(token="x" * 64, email=EMAIL):
    return {
        "email": email,
        "username": "verified",
        "password": " password123 ",
        "registration_token": token,
        "terms_accepted": True,
        "terms_version": "2026-10-26",
        "acceptable_use_version": "2026-10-26",
    }


def start(client, email=EMAIL):
    response = client.post("/auth/registration-code", json={"email": email})
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    return response.json()["challenge_id"]


def verify(client, challenge, code="654321", email=EMAIL):
    return client.post(
        "/auth/verify-registration-code",
        json={"email": email, "challenge_id": challenge, "code": code},
    )


def test_proof_required_and_account_created_only_after_verified_completion(
    client, db_session, mailbox
):
    assert client.post("/auth/register", json=payload()).status_code == 400
    data = payload()
    data.pop("registration_token")
    assert client.post("/auth/register", json=data).status_code == 422
    challenge = start(client)
    for model in (User, Workspace, PolicyAcceptance):
        assert db_session.scalar(select(func.count()).select_from(model)) == 0
    assert "654321" in mailbox[-1]["body"]
    record = db_session.get(RegistrationChallenge, EMAIL)
    assert record.code_hash != "654321" and record.grant_hash is None
    response = verify(client, challenge)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    proof = response.json()["registration_token"]
    assert record.grant_hash != proof
    assert verify(client, challenge).status_code == 400
    # A registration proof is neither an access credential nor a recovery code.
    assert (
        client.get("/auth/me", headers={"Authorization": "Bearer " + proof}).status_code
        == 401
    )
    assert (
        client.post(
            "/auth/reset-password",
            json={"email": EMAIL, "code": "654321", "new_password": "password123"},
        ).status_code
        == 400
    )
    result = client.post("/auth/register", json=payload(proof))
    assert result.status_code == 201
    user = db_session.scalar(select(User))
    assert user.email_verified_at is not None
    assert db_session.get(RegistrationChallenge, EMAIL) is None
    assert client.post("/auth/register", json=payload(proof)).status_code == 400
    assert db_session.scalar(select(func.count()).select_from(User)) == 1


def test_proof_is_bound_to_email_and_expires(client, db_session):
    proof = registration_token(client, EMAIL)
    assert (
        client.post(
            "/auth/register", json=payload(proof, "other@example.com")
        ).status_code
        == 400
    )
    record = db_session.get(RegistrationChallenge, EMAIL)
    record.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db_session.commit()
    assert client.post("/auth/register", json=payload(proof)).status_code == 400
    assert db_session.scalar(select(func.count()).select_from(User)) == 0


def test_code_expiry_and_wrong_challenge_do_not_verify(client, db_session):
    challenge = start(client)
    assert verify(client, str(uuid4())).status_code == 400
    assert verify(client, challenge, email="other@example.com").status_code == 400
    record = db_session.get(RegistrationChallenge, EMAIL)
    record.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db_session.commit()
    assert verify(client, challenge).status_code == 400


def test_three_wrong_attempts_are_persisted_without_route_limits(db_session):
    challenge = request_registration_code(db_session, EMAIL)
    for _ in range(3):
        with pytest.raises(HTTPException):
            verify_registration_code(
                db_session,
                RegistrationCode(email=EMAIL, challenge_id=challenge, code="000000"),
            )
    assert db_session.get(RegistrationChallenge, EMAIL).failed_attempts == 3
    with pytest.raises(HTTPException):
        verify_registration_code(
            db_session,
            RegistrationCode(email=EMAIL, challenge_id=challenge, code="654321"),
        )
    db_session.rollback()
    assert db_session.get(RegistrationChallenge, EMAIL).grant_hash is None


def test_resend_cooldown_rotation_and_delivery_failure(client, db_session, monkeypatch):
    first = start(client)
    assert (
        client.post("/auth/registration-code", json={"email": EMAIL}).status_code == 429
    )
    record = db_session.get(RegistrationChallenge, EMAIL)
    record.sent_at = datetime.now(timezone.utc) - timedelta(seconds=61)
    db_session.commit()
    monkeypatch.setattr(
        "app.services.auth.registration_service.send_email",
        Mock(side_effect=HTTPException(503, "Unavailable")),
    )
    assert (
        client.post("/auth/registration-code", json={"email": EMAIL}).status_code == 503
    )
    db_session.expire_all()
    assert str(db_session.get(RegistrationChallenge, EMAIL).challenge_id) == first
    # Use the service to isolate cooldown behavior from request-rate counters.
    monkeypatch.setattr("app.services.auth.registration_service.send_email", Mock())
    monkeypatch.setattr(
        "app.services.auth.registration_service.gen_random_code", lambda: "111111"
    )
    second = request_registration_code(db_session, EMAIL)
    assert str(second) != first
    assert verify(client, first).status_code == 400
    assert verify(client, str(second), "654321").status_code == 400
    assert verify(client, str(second), "111111").status_code == 200


def test_new_code_invalidates_previous_grant_and_failed_completion_can_retry(
    client, db_session, monkeypatch
):
    proof = registration_token(client, EMAIL)
    record = db_session.get(RegistrationChallenge, EMAIL)
    record.sent_at = datetime.now(timezone.utc) - timedelta(seconds=61)
    db_session.commit()
    request_registration_code(db_session, EMAIL)
    assert client.post("/auth/register", json=payload(proof)).status_code == 400
    challenge = db_session.get(RegistrationChallenge, EMAIL).challenge_id
    grant = verify_registration_code(
        db_session, RegistrationCode(email=EMAIL, challenge_id=challenge, code="654321")
    )
    send = Mock(side_effect=HTTPException(503, "Unavailable"))
    monkeypatch.setattr("app.services.auth.auth_service.send_email", send)
    assert (
        client.post(
            "/auth/register", json=payload(grant.registration_token)
        ).status_code
        == 503
    )
    assert db_session.get(RegistrationChallenge, EMAIL) is not None
    assert db_session.scalar(select(func.count()).select_from(User)) == 0
    send.side_effect = None
    assert (
        client.post(
            "/auth/register", json=payload(grant.registration_token)
        ).status_code
        == 201
    )


def test_email_request_does_not_reveal_registered_status(client, db_session):
    proof = registration_token(client, EMAIL)
    assert client.post("/auth/register", json=payload(proof)).status_code == 201
    existing = client.post("/auth/registration-code", json={"email": EMAIL})
    new = client.post("/auth/registration-code", json={"email": "fresh@example.com"})
    assert existing.status_code == new.status_code == 200
    assert existing.json()["message"] == new.json()["message"]


def test_registration_migration_on_disposable_database():
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    path = next(
        (Path(__file__).resolve().parents[2] / "alembic/versions").glob("6c5ab4466702*")
    )
    spec = importlib.util.spec_from_file_location("verification_migration", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        connection.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY)")
        connection.exec_driver_sql("INSERT INTO users VALUES (1)")
        migration.op = Operations(MigrationContext.configure(connection))
        migration.upgrade()
        assert (
            connection.exec_driver_sql(
                "SELECT email_verified_at FROM users WHERE id=1"
            ).scalar()
            is None
        )
        assert "registration_challenges" in sa.inspect(connection).get_table_names()
        migration.downgrade()
        assert connection.exec_driver_sql("SELECT COUNT(*) FROM users").scalar() == 1
    engine.dispose()
