from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "postgresql+asyncpg://rahyab:change-me-locally@localhost:5432/rahyab"
    jwt_secret: str = "development-only-change-this-secret"
    access_token_expire_seconds: int = 900
    auth_cookie_name: str = "rahyab_access_token"
    auth_cookie_secure: bool = False
    cors_origins: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    event_relay_interval_seconds: float = 0.25
    event_stream_poll_interval_seconds: float = 0.25
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", case_sensitive=False)


settings = Settings()
_loopback_aliases = {
    "http://localhost:5173": "http://127.0.0.1:5173",
    "http://127.0.0.1:5173": "http://localhost:5173",
}
for _origin, _alias in _loopback_aliases.items():
    if _origin in settings.cors_origins and _alias not in settings.cors_origins:
        settings.cors_origins.append(_alias)
