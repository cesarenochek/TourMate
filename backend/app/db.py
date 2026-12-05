from sqlalchemy import create_engine, event


def make_engine(database_url: str):
    engine = create_engine(database_url, pool_pre_ping=True)
    if engine.dialect.name == "sqlite":
        @event.listens_for(engine, "connect")
        def set_foreign_keys(connection, _):
            connection.execute("PRAGMA foreign_keys=ON")

    return engine
