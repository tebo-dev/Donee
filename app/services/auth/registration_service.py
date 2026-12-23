"""Email-first registration with serialized challenge replacement and consumption."""

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.core.security import hash_reset_code, verify_reset_code
from app.models.auth.registration import RegistrationChallenge
from app.schemas.auth.user import RegistrationCode, RegistrationGrant
from app.services.auth.email_service import send_email
from app.utils.codes import gen_random_code
from app.utils.dates import normalize_utc


def _locked_challenge(db: Session, email: str):
    db.execute(
        update(RegistrationChallenge)
        .where(RegistrationChallenge.email == email)
        .values(email=RegistrationChallenge.email)
    )
    return db.scalar(
        select(RegistrationChallenge)
        .where(RegistrationChallenge.email == email)
        .execution_options(populate_existing=True)
    )


def request_registration_code(db: Session, email: str):
    now = datetime.now(timezone.utc)
    code = gen_random_code()
    # Insert establishes the per-email lock even on the first concurrent request.
    insert = pg_insert if db.bind.dialect.name == "postgresql" else sqlite_insert
    new_id = uuid4()
    inserted = db.execute(
        insert(RegistrationChallenge)
        .values(
            email=email,
            challenge_id=new_id,
            code_hash=hash_reset_code(code),
            sent_at=now,
            expires_at=now + timedelta(minutes=10),
            failed_attempts=0,
        )
        .on_conflict_do_nothing(index_elements=[RegistrationChallenge.email])
        .returning(RegistrationChallenge.email)
    ).scalar_one_or_none()
    challenge = _locked_challenge(db, email)
    if inserted is None:
        remaining = 60 - (now - normalize_utc(challenge.sent_at)).total_seconds()
        if remaining > 0:
            raise HTTPException(
                429,
                "Please wait before requesting another code.",
                headers={"Retry-After": str(int(remaining) + 1)},
            )
        challenge.challenge_id = new_id
        challenge.code_hash = hash_reset_code(code)
        challenge.sent_at = now
        challenge.expires_at = now + timedelta(minutes=10)
        challenge.failed_attempts = 0
        challenge.grant_hash = None
    send_email(
        email,
        "Verify your Donee email",
        f"Your Donee registration code is {code}. It expires in 10 minutes. "
        "If you did not request this, ignore this message.",
    )
    db.flush()
    # Skip locked rows so simultaneous resends cannot deadlock during cleanup.
    expired = (
        select(RegistrationChallenge.email)
        .where(RegistrationChallenge.expires_at <= now)
        .limit(100)
        .with_for_update(skip_locked=True)
    )
    db.execute(
        delete(RegistrationChallenge)
        .where(RegistrationChallenge.email.in_(expired))
        .execution_options(synchronize_session=False)
    )
    db.commit()
    return new_id


def verify_registration_code(
    db: Session, payload: RegistrationCode
) -> RegistrationGrant:
    challenge = _locked_challenge(db, str(payload.email))
    if (
        challenge is None
        or challenge.challenge_id != payload.challenge_id
        or normalize_utc(challenge.expires_at) <= datetime.now(timezone.utc)
        or challenge.failed_attempts >= 3
        or challenge.grant_hash is not None
    ):
        raise HTTPException(400, "Code is invalid or expired.")
    if not verify_reset_code(payload.code, challenge.code_hash):
        challenge.failed_attempts += 1
        db.commit()
        raise HTTPException(400, "Code is invalid or expired.")
    token = secrets.token_urlsafe(48)
    challenge.grant_hash = hashlib.sha256(token.encode()).hexdigest()
    challenge.expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)
    db.commit()
    return RegistrationGrant(registration_token=token, expires_in=600)


def consume_registration(db: Session, email: str, token: str) -> None:
    """Caller commits consumption atomically with user/workspace/policy creation."""
    challenge = _locked_challenge(db, email)
    if (
        challenge is None
        or challenge.grant_hash is None
        or normalize_utc(challenge.expires_at) <= datetime.now(timezone.utc)
        or not hmac.compare_digest(
            challenge.grant_hash, hashlib.sha256(token.encode()).hexdigest()
        )
    ):
        raise HTTPException(
            400, "Email verification is invalid or expired. Start registration again."
        )
    db.delete(challenge)
