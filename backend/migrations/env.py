from alembic import context

from app.db import engine
from app.models import Base

if context.is_offline_mode():
    raise SystemExit("Migrations need a database connection.")

with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
