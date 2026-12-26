from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit


def normalize_database_url(raw_url: str) -> tuple[str, dict]:
    """Normalize Render/Neon Postgres URLs for asyncpg and return connect_args."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://") :]

    parts = urlsplit(url)
    connect_args: dict = {}
    if parts.query:
        filtered: list[tuple[str, str]] = []
        for k, v in parse_qsl(parts.query, keep_blank_values=True):
            lower_k = k.lower()
            if lower_k == "sslmode":
                if v.lower() in ("require", "verify-ca", "verify-full", "prefer"):
                    connect_args["ssl"] = "require"
            elif lower_k == "channel_binding":
                continue
            else:
                filtered.append((k, v))
        url = urlunsplit(parts._replace(query=urlencode(filtered)))

    if ":6543" in url:
        # Disable asyncpg prepared statement cache for PgBouncer transaction mode.
        connect_args["statement_cache_size"] = 0

    return url, connect_args
