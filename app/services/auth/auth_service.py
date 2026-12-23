"""Import necessary libraries for authentication service."""

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.domain_errors.auth_domain_errors import (
    ExistingEmail,
    InvalidCredentials,
    UsernameTaken,
)
from app.core.security import hash_password, verify_password
from app.models.auth.policy_acceptance import PolicyAcceptance
from app.models.auth.user import User
from app.schemas.auth.user import Token, UserCreate
from app.services.auth.email_service import send_email
from app.services.auth.registration_service import consume_registration
from app.services.auth.session_service import create_session, lock_user
from app.services.workspace.workspace_service import create_default_workspace_for_user

# Helpers


def get_user_by_email(db: Session, email: str) -> User | None:
    """Get an user by their email."""

    stmt = select(User).where(User.email == email)
    return db.execute(stmt).scalars().first()


def get_user_by_username(db: Session, username: str) -> User | None:
    """Get an user by their username."""

    stmt = select(User).where(User.username == username)
    return db.execute(stmt).scalars().first()


# Main service


def register_user(db: Session, user_create: UserCreate) -> User:
    """Create a new user."""

    consume_registration(db, str(user_create.email), user_create.registration_token)

    if get_user_by_email(db, user_create.email):
        raise ExistingEmail()

    if get_user_by_username(db, user_create.username):
        raise UsernameTaken()

    hashed = hash_password(user_create.password)

    user = User(
        email=user_create.email,
        username=user_create.username,
        password_hash=hashed,
        is_active=True,
        email_verified_at=datetime.now(timezone.utc),
    )

    db.add(user)
    db.flush()

    db.add(
        PolicyAcceptance(
            user_id=user.id,
            terms_version=user_create.terms_version,
            acceptable_use_version=user_create.acceptable_use_version,
        )
    )
    db.flush()

    create_default_workspace_for_user(db, user.id)

    send_email(user.email, "Welcome to Donee", "Your Donee account has been created.")

    db.commit()
    db.refresh(user)

    return user


def authenticate_user(db: Session, email: str, password: str) -> User | None:
    """Validate credentials."""

    user = get_user_by_email(db, email)

    if not user:
        return None

    if not user.is_active:
        return None

    if not verify_password(password, user.password_hash):
        return None

    return user


def login_user(db: Session, email: str, password: str) -> Token:
    """Authenticate user and return a JWT token schema."""

    user = authenticate_user(db, email, password)

    if not user:
        raise InvalidCredentials()

    # Lock and recheck the password in case a reset completed during hashing.
    user = lock_user(db, user.id)
    if (
        not user
        or not user.is_active
        or not verify_password(password, user.password_hash)
    ):
        raise InvalidCredentials()
    pair = create_session(db, user)
    db.commit()
    return pair
