"""Backend-only provider settings, loaded explicitly by the caller."""

from typing import Literal

from pydantic import AnyHttpUrl, SecretStr, ValidationInfo, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class AISettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore",
        case_sensitive=False,
        frozen=True,
        hide_input_in_errors=True,
        validate_default=True,
        str_strip_whitespace=True,
    )

    # Field validators below depend on mode being validated first.
    llm_mode: Literal["mock", "real"] = "mock"
    llm_base_url: str = ""
    llm_api_key: SecretStr = SecretStr("")
    llm_model: str = ""

    @field_validator("llm_base_url")
    @classmethod
    def validate_url(cls, value: str, info: ValidationInfo) -> str:
        if info.data.get("llm_mode") != "real":
            return ""
        if not value:
            raise ValueError("LLM_BASE_URL is required in real mode.")
        url = AnyHttpUrl(value)
        if url.scheme != "https" or url.username or url.password or url.query or url.fragment:
            raise ValueError("Use an HTTPS API base URL without credentials, query or fragment.")
        if (url.path or "").rstrip("/").endswith("/chat/completions"):
            raise ValueError("Provide the API base URL without the completion endpoint.")
        return str(url)

    @field_validator("llm_api_key")
    @classmethod
    def validate_key(cls, value: SecretStr, info: ValidationInfo) -> SecretStr:
        if info.data.get("llm_mode") != "real":
            return SecretStr("")
        key = value.get_secret_value().strip()
        if (
            not key
            or not key.isascii()
            or not key.isprintable()
            or " " in key
            or key.startswith("<")
        ):
            raise ValueError("LLM_API_KEY must be a valid token in real mode.")
        return SecretStr(key)

    @field_validator("llm_model")
    @classmethod
    def validate_model(cls, value: str, info: ValidationInfo) -> str:
        if info.data.get("llm_mode") != "real":
            return ""
        if not value:
            raise ValueError("LLM_MODEL is required in real mode.")
        return value
