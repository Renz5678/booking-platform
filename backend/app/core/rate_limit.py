import ipaddress

from fastapi import Request
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.config import settings


_TRUSTED_PROXY_NETWORKS = (
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("169.254.0.0/16"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
)


def _is_trusted_proxy_peer(host: str | None) -> bool:
    if not host:
        return False
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False
    return any(ip in net for net in _TRUSTED_PROXY_NETWORKS)


def get_client_ip(request: Request) -> str:
    peer_host = request.client.host if request.client else None
    forwarded_for = request.headers.get("x-forwarded-for")
    if forwarded_for and _is_trusted_proxy_peer(peer_host):
        parts = [part.strip() for part in forwarded_for.split(",") if part.strip()]
        if parts:
            hops = max(1, settings.TRUSTED_PROXY_HOPS)
            idx = max(0, len(parts) - hops)
            return parts[idx]
    return get_remote_address(request)


limiter = Limiter(
    key_func=get_client_ip,
    default_limits=["120/minute"],
    storage_uri=settings.REDIS_URL if settings.ENVIRONMENT == "production" else None,
    storage_options={"socket_connect_timeout": 2, "socket_timeout": 2}
    if settings.ENVIRONMENT == "production"
    else {},
    swallow_errors=True,
    in_memory_fallback_enabled=True,
)
