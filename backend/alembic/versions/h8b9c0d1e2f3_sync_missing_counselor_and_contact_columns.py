"""sync_missing_counselor_and_contact_columns

Revision ID: h8b9c0d1e2f3
Revises: g7a8b9c0d1e2
Create Date: 2026-12-26 11:20:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "h8b9c0d1e2f3"
down_revision: str | None = "g7a8b9c0d1e2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    counselor_cols = {col["name"] for col in inspector.get_columns("counselor_profiles")}
    if "google_calendar_connected" not in counselor_cols:
        op.add_column(
            "counselor_profiles",
            sa.Column(
                "google_calendar_connected",
                sa.Boolean(),
                nullable=True,
                server_default=sa.false(),
            ),
        )
    if "google_refresh_token" not in counselor_cols:
        op.add_column(
            "counselor_profiles",
            sa.Column("google_refresh_token", sa.String(), nullable=True),
        )
    if "google_calendar_id" not in counselor_cols:
        op.add_column(
            "counselor_profiles",
            sa.Column("google_calendar_id", sa.String(), nullable=True),
        )

    if not inspector.has_table("contact_messages"):
        op.create_table(
            "contact_messages",
            sa.Column("id", sa.String(), nullable=False),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("email", sa.String(), nullable=False),
            sa.Column("message", sa.Text(), nullable=False),
            sa.Column(
                "is_read",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            ),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=True,
                server_default=sa.func.now(),
            ),
            sa.PrimaryKeyConstraint("id"),
        )
    else:
        contact_cols = {col["name"] for col in inspector.get_columns("contact_messages")}
        if "is_read" not in contact_cols:
            op.add_column(
                "contact_messages",
                sa.Column(
                    "is_read",
                    sa.Boolean(),
                    nullable=False,
                    server_default=sa.false(),
                ),
            )
        if "subject" in contact_cols:
            op.drop_column("contact_messages", "subject")

    booking_cols = {col["name"] for col in inspector.get_columns("bookings")}
    if "client_google_calendar_event_id" not in booking_cols:
        op.add_column(
            "bookings",
            sa.Column("client_google_calendar_event_id", sa.String(), nullable=True),
        )
    if "reminder_24h_sent_at" not in booking_cols:
        op.add_column(
            "bookings",
            sa.Column("reminder_24h_sent_at", sa.DateTime(timezone=True), nullable=True),
        )
    if "reminder_1h_sent_at" not in booking_cols:
        op.add_column(
            "bookings",
            sa.Column("reminder_1h_sent_at", sa.DateTime(timezone=True), nullable=True),
        )

    if bind.dialect.name == "postgresql":
        # Align payments.amount to exact Numeric(10, 2) for currency math
        payment_cols = {c["name"]: c for c in inspector.get_columns("payments")}
        if "amount" in payment_cols and not isinstance(payment_cols["amount"]["type"], sa.Numeric):
            op.alter_column(
                "payments",
                "amount",
                type_=sa.Numeric(10, 2),
                postgresql_using="amount::numeric(10, 2)",
            )

        # Align availability.is_recurring to NOT NULL with false default
        avail_cols = {c["name"]: c for c in inspector.get_columns("availability")}
        if "is_recurring" in avail_cols and avail_cols["is_recurring"].get("nullable", True):
            op.execute("UPDATE availability SET is_recurring = false WHERE is_recurring IS NULL")
            op.alter_column(
                "availability",
                "is_recurring",
                existing_type=sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )

        # Convert any legacy native Postgres enum columns to VARCHAR matching native_enum=False
        for table_name, col_name, type_name in (
            ("users", "role", "roleenum"),
            ("bookings", "status", "bookingstatus"),
            ("payments", "status", "paymentstatus"),
            ("payments", "payment_method", "paymentmethod"),
        ):
            cols = {c["name"]: c for c in inspector.get_columns(table_name)}
            if col_name in cols and isinstance(cols[col_name]["type"], sa.Enum):
                op.alter_column(
                    table_name,
                    col_name,
                    type_=sa.String(length=50),
                    postgresql_using=f"{col_name}::text",
                )
                op.execute(f"DROP TYPE IF EXISTS {type_name}")


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    booking_cols = {col["name"] for col in inspector.get_columns("bookings")}
    if "reminder_1h_sent_at" in booking_cols:
        op.drop_column("bookings", "reminder_1h_sent_at")
    if "reminder_24h_sent_at" in booking_cols:
        op.drop_column("bookings", "reminder_24h_sent_at")
    if "client_google_calendar_event_id" in booking_cols:
        op.drop_column("bookings", "client_google_calendar_event_id")

    if inspector.has_table("contact_messages"):
        contact_cols = {col["name"] for col in inspector.get_columns("contact_messages")}
        if "subject" not in contact_cols:
            op.add_column(
                "contact_messages",
                sa.Column("subject", sa.String(), nullable=False, server_default=""),
            )
        if "is_read" in contact_cols:
            op.drop_column("contact_messages", "is_read")

    counselor_cols = {col["name"] for col in inspector.get_columns("counselor_profiles")}
    if "google_calendar_id" in counselor_cols:
        op.drop_column("counselor_profiles", "google_calendar_id")
    if "google_refresh_token" in counselor_cols:
        op.drop_column("counselor_profiles", "google_refresh_token")
    if "google_calendar_connected" in counselor_cols:
        op.drop_column("counselor_profiles", "google_calendar_connected")
