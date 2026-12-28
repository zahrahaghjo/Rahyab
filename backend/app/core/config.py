from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "postgresql+asyncpg://rahyab:change-me-locally@localhost:5432/rahyab"
    jwt_secret: str = "development-only-change-this-secret"
    access_token_expire_seconds: int = 900
    cors_origins: list[str] = ["http://localhost:5173"]
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", case_sensitive=False)


settings = Settings()
