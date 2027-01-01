from fastapi import Request
from slowapi import Limiter
from slowapi.util import get_remote_address


def get_client_ip(request: Request) -> str:
    """Extract the real client IP behind Cloudflare/reverse proxies."""
    cf_ip = request.headers.get("CF-Connecting-IP")
    if cf_ip and cf_ip.strip():
        return cf_ip.strip()
    xff = request.headers.get("X-Forwarded-For")
    if xff:
        first_ip = xff.split(",")[0].strip()
        if first_ip:
            return first_ip
    return get_remote_address(request)


# Define the central limiter instance with a conservative global default
limiter = Limiter(key_func=get_client_ip, default_limits=["240/minute"])
