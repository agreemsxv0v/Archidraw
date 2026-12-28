"""share links"""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("share_id", sa.String(length=64), nullable=True))
    op.create_unique_constraint(op.f("uq_projects_share_id"), "projects", ["share_id"])


def downgrade() -> None:
    op.drop_constraint(op.f("uq_projects_share_id"), "projects", type_="unique")
    op.drop_column("projects", "share_id")
