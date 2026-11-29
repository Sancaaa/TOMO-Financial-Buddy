from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Database: one SQLite file (D-28). The default is the path inside the container;
    # for local work set DATABASE_URL=sqlite:///./dev.db in .env.
    database_url: str = "sqlite:////data/tomo.db"

    # The web app's own origin, e.g. https://tomo.sanca.site (D-30). POST/PUT/PATCH/
    # DELETE must come from it. Empty = local development (localhost allowed).
    public_origin: str = ""

    # User awal (di-seed sekali saat startup jika tabel users kosong)
    initial_username: str = "admin"
    initial_password: str = "changeme"
    telegram_chat_id: str | None = None

    # Telegram bot
    telegram_bot_token: str = ""
    telegram_webhook_secret: str = ""

    # Zona waktu lokal untuk batas hari & backdate (WIB = +7)
    tz_offset_hours: int = 7

    # OCR (LLM Vision via Google Gemini)
    gemini_api_key: str = ""
    # Alias "-latest" biar tak perlu ganti kode saat versi lama di-pensiun Google.
    # Untuk akurasi maksimal pakai gemini-pro-latest.
    ocr_model: str = "gemini-flash-latest"
    receipts_dir: str = "/data/receipts"
    ocr_max_image_mb: int = 10

    # Where scripts.backup writes database copies and receipt archives (D-35).
    backup_dir: str = "/data/backups"

    # Folder build web PWA yang disajikan FastAPI (kosong = tidak disajikan)
    static_dir: str = ""

    # Scheduler (recurring tx, digest harian, alert budget, review periode)
    scheduler_enabled: bool = True
    digest_hour: int = 8  # jam lokal untuk digest harian (rekap kemarin) + cek alert


settings = Settings()
