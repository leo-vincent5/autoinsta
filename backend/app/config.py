from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


PROJECT_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    app_name: str = "AutoInsta"
    database_url: str = "sqlite:///./data/autoinsta.db"
    public_base_url: str = "http://localhost:8000"
    cors_origins: str = "http://localhost:5173,http://localhost:3000"
    instagram_mode: str = "mock"
    meta_api_version: str = "v23.0"
    meta_graph_base_url: str = "https://graph.instagram.com"
    meta_instagram_account_id: str = ""
    meta_access_token: str = ""
    mistral_api_key: str = ""
    mistral_model: str = "mistral-small-latest"

    model_config = SettingsConfigDict(env_file=PROJECT_ROOT / ".env", extra="ignore")

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
Path("data").mkdir(exist_ok=True)
Path("uploads").mkdir(exist_ok=True)
