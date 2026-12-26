from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.config import settings
from app.db.url import normalize_database_url


_db_url, _connect_args = normalize_database_url(settings.DATABASE_URL)
_is_sqlite = _db_url.startswith("sqlite")

_engine_kwargs: dict = {"echo": False}
if not _is_sqlite:
    # Keep per-process pool small to stay well under Supabase Session Mode's
    # 15-client limit across FastAPI, Celery workers, and reloads.
    _engine_kwargs.update(
        pool_size=3,
        max_overflow=2,
        pool_timeout=15,
        pool_recycle=300,
        pool_pre_ping=True,
    )
    if _connect_args:
        _engine_kwargs["connect_args"] = _connect_args

engine = create_async_engine(_db_url, **_engine_kwargs)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    autocommit=False,
    autoflush=False,
    expire_on_commit=False,
)


async def get_db():
    async with AsyncSessionLocal() as session:
        yield session
