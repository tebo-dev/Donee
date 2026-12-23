"""Temporary mailbox verification; no account exists until registration completes."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, Integer, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class RegistrationChallenge(Base):
    __tablename__ = "registration_challenges"

    email: Mapped[str] = mapped_column(String(320), primary_key=True)
    challenge_id: Mapped[UUID] = mapped_column(Uuid(), unique=True, nullable=False)
    code_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )
    failed_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    grant_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
