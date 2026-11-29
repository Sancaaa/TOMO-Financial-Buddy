from urllib.parse import urlsplit

import bcrypt


def hash_password(password: str) -> str:
    # bcrypt membatasi input 72 byte; encode lalu potong agar aman.
    return bcrypt.hashpw(password.encode()[:72], bcrypt.gensalt()).decode()


def verify_password(password: str, password_hash: str) -> bool:
    return bcrypt.checkpw(password.encode()[:72], password_hash.encode())


def origin_allowed(origin: str | None, public_origin: str) -> bool:
    """Is this `Origin` header allowed on a state-changing request? (D-30)

    Only the site's own origin is. When PUBLIC_ORIGIN is empty (local
    development) plain-http localhost / 127.0.0.1 on any port is allowed too, so
    the Vite dev server works. In production that exception must not exist: a
    page on another local port would otherwise pass. A missing or "null" Origin
    is refused: browsers always send Origin on these methods.
    """
    if not origin or origin == "null":
        return False
    if public_origin:
        return origin == public_origin.rstrip("/")
    parts = urlsplit(origin)
    try:
        parts.port  # raises ValueError on a bad port
    except ValueError:
        return False
    return (
        parts.scheme == "http"
        and parts.hostname in ("localhost", "127.0.0.1")
        and parts.path == ""
        and not parts.query
        and not parts.fragment
        and parts.username is None
    )
