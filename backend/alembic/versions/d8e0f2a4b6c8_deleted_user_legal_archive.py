"""Preserve restricted financial identities independently of viewer lifetimes."""

from alembic import op
import sqlalchemy as sa

revision = "d8e0f2a4b6c8"
down_revision = "c7d9e1f3a5b7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if "deleted_at" not in {column["name"] for column in inspector.get_columns("end_users")}:
        op.add_column("end_users", sa.Column("deleted_at", sa.DateTime(timezone=True)))
    if not inspector.has_table("deleted_user_legal_archive"):
        op.create_table("deleted_user_legal_archive",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("client_id", sa.Uuid(), nullable=False),
            sa.Column("user_id", sa.Uuid(), nullable=False),
            sa.Column("ciphertext", sa.Text(), nullable=False),
            sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("legal_hold", sa.Boolean(), nullable=False),
            sa.UniqueConstraint("client_id", "user_id", name="uq_legal_archive_viewer"),
        )
        op.create_index("ix_legal_archive_expiry", "deleted_user_legal_archive", ["expires_at"])
    if not inspector.has_table("deleted_user_legal_audit"):
        op.create_table("deleted_user_legal_audit",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("client_id", sa.Uuid(), nullable=False),
            sa.Column("archive_id", sa.Uuid(), nullable=False),
            sa.Column("actor_id", sa.Uuid()),
            sa.Column("action", sa.String(32), nullable=False),
            sa.Column("reason", sa.String(500), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        )
        op.create_index("ix_legal_audit_request", "deleted_user_legal_audit", ["client_id", "archive_id", "created_at"])
    op.execute("""CREATE OR REPLACE FUNCTION protect_legal_audit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Legal audit records are append-only'; END; $$""")
    op.execute("DROP TRIGGER IF EXISTS legal_audit_append_only ON deleted_user_legal_audit")
    op.execute("""CREATE TRIGGER legal_audit_append_only BEFORE UPDATE OR DELETE OR TRUNCATE
        ON deleted_user_legal_audit FOR EACH STATEMENT EXECUTE FUNCTION protect_legal_audit()""")


def downgrade() -> None:
    raise RuntimeError("Legal archives and audit records require an approved retention migration.")