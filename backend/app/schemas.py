from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class PostCreate(BaseModel):
    caption: str = Field(default="", max_length=2200)
    scheduled_at: datetime | None = None


class PostUpdate(BaseModel):
    caption: str | None = Field(default=None, max_length=2200)
    scheduled_at: datetime | None = None
    status: str | None = None


class PostRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    caption: str
    image_url: str
    status: str
    scheduled_at: datetime | None
    published_at: datetime | None
    instagram_media_id: str | None
    error_message: str | None
    created_at: datetime


class CaptionRequest(BaseModel):
    subject: str = Field(min_length=2, max_length=300)
    tone: str = Field(default="chaleureux", max_length=60)
    call_to_action: str = Field(default="", max_length=200)


class CaptionResponse(BaseModel):
    caption: str
    cached: bool = False


class SystemPromptUpdate(BaseModel):
    prompt: str = Field(min_length=20, max_length=10000)


class SystemPromptResponse(BaseModel):
    prompt: str


class MediaAssetRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    image_url: str
    filename: str
    width: int
    height: int
    created_at: datetime


class TriptychGenerateItem(BaseModel):
    asset_id: int
    subject: str = Field(default="", max_length=300)
    scale: float = Field(default=1, ge=0.01, le=20)
    offset_x: float = Field(default=0, ge=-100, le=100)
    offset_y: float = Field(default=0, ge=-100, le=100)


class TriptychGenerateRequest(BaseModel):
    theme: str = Field(min_length=2, max_length=300)
    items: list[TriptychGenerateItem] = Field(min_length=3, max_length=3)


class TriptychCaption(BaseModel):
    asset_id: int
    caption: str
    cached: bool = False


class TriptychGenerateResponse(BaseModel):
    items: list[TriptychCaption]


class TriptychScheduleItem(BaseModel):
    asset_id: int
    caption: str = Field(default="", max_length=2200)
    scheduled_at: datetime
    scale: float = Field(default=1, ge=0.01, le=20)
    offset_x: float = Field(default=0, ge=-100, le=100)
    offset_y: float = Field(default=0, ge=-100, le=100)


class TriptychScheduleRequest(BaseModel):
    items: list[TriptychScheduleItem] = Field(min_length=3, max_length=3)
