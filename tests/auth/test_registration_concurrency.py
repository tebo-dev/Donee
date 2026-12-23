"""Concurrent completion cannot create two accounts from one registration proof."""

from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.orm import Session

from app.db.base import Base
from app.models import RegistrationChallenge, User
from app.schemas.auth.user import RegistrationCode, UserCreate
from app.services.auth.auth_service import register_user
from app.services.auth.registration_service import (
    request_registration_code,
    verify_registration_code,
)


def test_registration_proof_is_consumed_once_under_concurrency(tmp_path):
    engine = create_engine(
        "sqlite:///" + str(tmp_path / "registration.sqlite"),
        connect_args={"check_same_thread": False, "timeout": 10},
    )

    @event.listens_for(engine, "connect")
    def foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine)
    email = f"race-{uuid4().hex}@example.com"
    with Session(engine, autoflush=False) as db:
        challenge = request_registration_code(db, email)
        grant = verify_registration_code(
            db, RegistrationCode(email=email, challenge_id=challenge, code="654321")
        )
    data = UserCreate(
        email=email,
        username="race",
        password="password123",
        registration_token=grant.registration_token,
        terms_accepted=True,
        terms_version="2026-10-26",
        acceptable_use_version="2026-10-26",
    )

    def finish(_):
        with Session(engine, autoflush=False) as db:
            try:
                register_user(db, data)
                return 201
            except HTTPException as error:
                db.rollback()
                return error.status_code

    with ThreadPoolExecutor(max_workers=2) as workers:
        assert sorted(workers.map(finish, range(2))) == [201, 400]
    with Session(engine) as db:
        assert db.scalar(select(func.count()).select_from(User)) == 1
        assert db.get(RegistrationChallenge, email) is None
    engine.dispose()
