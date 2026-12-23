"""Verify mailbox ownership before new account creation.

Revision ID: 6c5ab4466702
Revises: 63a9c72d8e10
"""

import sqlalchemy as sa

from alembic import op

revision = "6c5ab4466702"
down_revision = "63a9c72d8e10"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "users",
        sa.Column("email_verified_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_table(
        "registration_challenges",
        sa.Column("email", sa.String(320), primary_key=True),
        sa.Column("challenge_id", sa.Uuid(), nullable=False, unique=True),
        sa.Column("code_hash", sa.String(255), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("failed_attempts", sa.Integer(), nullable=False),
        sa.Column("grant_hash", sa.String(64), nullable=True),
    )
    op.create_index(
        "ix_registration_challenges_expires_at",
        "registration_challenges",
        ["expires_at"],
    )


def downgrade():
    op.drop_table("registration_challenges")
    op.drop_column("users", "email_verified_at")
