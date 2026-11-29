from pathlib import Path
from uuid import uuid4

from app.core.config import settings

_EXT_BY_MEDIA = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}


def detect_image_media_type(data: bytes) -> str | None:
    """Sniff image type from magic bytes instead of trusting client headers (S9)."""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    return None


def ext_for_media(media_type: str) -> str:
    return _EXT_BY_MEDIA.get(media_type.lower(), ".bin")


def save_receipt(image_bytes: bytes, media_type: str) -> str:
    """Simpan foto struk ke direktori receipts, kembalikan path absolut."""
    directory = Path(settings.receipts_dir)
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{uuid4().hex}{ext_for_media(media_type)}"
    path.write_bytes(image_bytes)
    return str(path)


def delete_receipt_file(path: str | None) -> None:
    """Remove an orphaned receipt photo from disk (S7); ignore missing files."""
    if not path:
        return
    try:
        Path(path).unlink(missing_ok=True)
    except OSError:
        pass
