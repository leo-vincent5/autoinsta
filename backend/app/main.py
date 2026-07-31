import asyncio
import hashlib
from io import BytesIO
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path

from apscheduler.schedulers.background import BackgroundScheduler
import httpx
from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select
from sqlalchemy.orm import Session
from PIL import Image

from .config import settings
from .database import Base, SessionLocal, engine, get_db
from .models import AppSetting, CaptionGeneration, MediaAsset, Post
from .schemas import (
    CaptionRequest,
    CaptionResponse,
    PostRead,
    PostUpdate,
    MediaAssetRead,
    SystemPromptResponse,
    SystemPromptUpdate,
    TriptychCaption,
    TriptychGenerateRequest,
    TriptychGenerateResponse,
    TriptychScheduleRequest,
)
from .services import (
    DEFAULT_SYSTEM_PROMPT,
    GENERATION_PROMPT_VERSION,
    generate_caption,
    prepare_image,
    prepare_square_image,
    render_square_image,
    publish_to_instagram,
    utc_now,
)

UPLOAD_DIR = Path("uploads")
LIBRARY_DIR = UPLOAD_DIR / "library"
ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp"}
SYSTEM_PROMPT_KEY = "mistral_system_prompt"

app = FastAPI(title=settings.app_name, version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")
scheduler = BackgroundScheduler(timezone="UTC")


@app.on_event("startup")
def startup() -> None:
    LIBRARY_DIR.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(engine)
    if not scheduler.running:
        scheduler.add_job(process_due_posts, "interval", seconds=30, id="publisher", replace_existing=True)
        scheduler.start()


@app.on_event("shutdown")
def shutdown() -> None:
    if scheduler.running:
        scheduler.shutdown(wait=False)


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "instagram_mode": settings.instagram_mode,
        "caption_provider": "mistral" if settings.mistral_api_key else "local",
    }


@app.get("/api/posts", response_model=list[PostRead])
def list_posts(db: Session = Depends(get_db)) -> list[Post]:
    return list(db.scalars(select(Post).order_by(Post.created_at.desc())))


@app.get("/api/library", response_model=list[MediaAssetRead])
def list_media_assets(db: Session = Depends(get_db)) -> list[MediaAsset]:
    return list(db.scalars(select(MediaAsset).order_by(MediaAsset.created_at.desc())))


@app.post("/api/library", response_model=MediaAssetRead, status_code=201)
async def upload_media_asset(
    image: UploadFile = File(...), db: Session = Depends(get_db)
) -> MediaAsset:
    if image.content_type not in ALLOWED_TYPES:
        raise HTTPException(415, "Format accepté : JPEG, PNG ou WebP.")
    LIBRARY_DIR.mkdir(parents=True, exist_ok=True)
    token = uuid.uuid4().hex
    destination = LIBRARY_DIR / f"{token}.jpg"
    try:
        with Image.open(image.file) as source:
            source = source.convert("RGB")
            width, height = source.size
            source.save(destination, "JPEG", quality=94, optimize=True)
    except Exception as exc:
        destination.unlink(missing_ok=True)
        raise HTTPException(400, "L’image n’a pas pu être enregistrée.") from exc
    asset = MediaAsset(
        original_path=str(destination),
        image_url=f"{settings.public_base_url}/uploads/library/{destination.name}",
        filename=image.filename or destination.name,
        width=width,
        height=height,
    )
    db.add(asset)
    db.commit()
    db.refresh(asset)
    return asset


@app.post("/api/triptychs/generate", response_model=TriptychGenerateResponse)
async def generate_triptych(
    payload: TriptychGenerateRequest, db: Session = Depends(get_db)
) -> TriptychGenerateResponse:
    setting = db.get(AppSetting, SYSTEM_PROMPT_KEY)
    system_prompt = setting.value if setting else DEFAULT_SYSTEM_PROMPT
    results: list[TriptychCaption] = []
    for index, item in enumerate(payload.items):
        asset = db.get(MediaAsset, item.asset_id)
        if not asset or not Path(asset.original_path).is_file():
            raise HTTPException(404, f"Image {item.asset_id} introuvable.")
        rendered = render_square_image(
            Path(asset.original_path), item.scale, item.offset_x, item.offset_y
        )
        rendered_bytes = BytesIO()
        rendered.save(rendered_bytes, "JPEG", quality=82, optimize=True)
        image_bytes = rendered_bytes.getvalue()
        image_hash = hashlib.sha256(image_bytes).hexdigest()
        subject = item.subject.strip() or payload.theme.strip()
        signature = "\n".join(
            [
                image_hash,
                subject,
                payload.theme.strip(),
                system_prompt,
                settings.mistral_model,
                GENERATION_PROMPT_VERSION,
            ]
        )
        request_hash = hashlib.sha256(signature.encode("utf-8")).hexdigest()
        cached = db.scalar(
            select(CaptionGeneration).where(CaptionGeneration.request_hash == request_hash)
        )
        if cached:
            results.append(TriptychCaption(asset_id=asset.id, caption=cached.caption, cached=True))
            continue
        if index and settings.mistral_api_key:
            await asyncio.sleep(34)
        caption = await generate_caption(
            f"Thème du triptyque : {payload.theme.strip()}\nSujet de cette photo : {subject}",
            "chaleureux",
            "",
            system_prompt,
            image_bytes,
        )
        db.add(
            CaptionGeneration(
                request_hash=request_hash,
                image_hash=image_hash,
                subject=subject,
                caption=caption,
                model=settings.mistral_model,
            )
        )
        db.commit()
        results.append(TriptychCaption(asset_id=asset.id, caption=caption, cached=False))
    return TriptychGenerateResponse(items=results)


@app.post("/api/triptychs/schedule", response_model=list[PostRead], status_code=201)
def schedule_triptych(
    payload: TriptychScheduleRequest, db: Session = Depends(get_db)
) -> list[Post]:
    posts: list[Post] = []
    for item in payload.items:
        asset = db.get(MediaAsset, item.asset_id)
        if not asset or not Path(asset.original_path).is_file():
            raise HTTPException(404, f"Image {item.asset_id} introuvable.")
        destination = UPLOAD_DIR / f"{uuid.uuid4().hex}.jpg"
        prepare_square_image(
            Path(asset.original_path),
            destination,
            item.scale,
            item.offset_x,
            item.offset_y,
        )
        post = Post(
            caption=item.caption,
            image_path=str(destination),
            image_url=f"{settings.public_base_url}/uploads/{destination.name}",
            scheduled_at=item.scheduled_at,
            status="scheduled",
        )
        db.add(post)
        posts.append(post)
    db.commit()
    for post in posts:
        db.refresh(post)
    return posts


@app.get("/api/posts/{post_id}/image")
def get_post_image(post_id: int, db: Session = Depends(get_db)) -> FileResponse:
    post = db.get(Post, post_id)
    if not post:
        raise HTTPException(404, "Publication introuvable.")
    image_path = Path(post.image_path)
    if not image_path.is_file():
        raise HTTPException(404, "Image du brouillon introuvable.")
    return FileResponse(image_path, media_type="image/jpeg", filename=f"brouillon-{post_id}.jpg")


@app.get("/api/settings/system-prompt", response_model=SystemPromptResponse)
def get_system_prompt(db: Session = Depends(get_db)) -> SystemPromptResponse:
    setting = db.get(AppSetting, SYSTEM_PROMPT_KEY)
    return SystemPromptResponse(prompt=setting.value if setting else DEFAULT_SYSTEM_PROMPT)


@app.put("/api/settings/system-prompt", response_model=SystemPromptResponse)
def update_system_prompt(
    payload: SystemPromptUpdate, db: Session = Depends(get_db)
) -> SystemPromptResponse:
    prompt = payload.prompt.strip()
    setting = db.get(AppSetting, SYSTEM_PROMPT_KEY)
    if setting:
        setting.value = prompt
    else:
        db.add(AppSetting(key=SYSTEM_PROMPT_KEY, value=prompt))
    db.commit()
    return SystemPromptResponse(prompt=prompt)


@app.post("/api/posts", response_model=PostRead, status_code=201)
async def create_post(
    image: UploadFile = File(...),
    caption: str = Form(""),
    scheduled_at: datetime | None = Form(None),
    db: Session = Depends(get_db),
) -> Post:
    if image.content_type not in ALLOWED_TYPES:
        raise HTTPException(415, "Format accepté : JPEG, PNG ou WebP.")

    token = uuid.uuid4().hex
    source = UPLOAD_DIR / f"{token}.source"
    destination = UPLOAD_DIR / f"{token}.jpg"
    try:
        with source.open("wb") as output:
            shutil.copyfileobj(image.file, output)
        prepare_image(source, destination)
    except Exception as exc:
        destination.unlink(missing_ok=True)
        raise HTTPException(400, "L’image n’a pas pu être traitée.") from exc
    finally:
        source.unlink(missing_ok=True)

    status = "scheduled" if scheduled_at else "draft"
    post = Post(
        caption=caption,
        image_path=str(destination),
        image_url=f"{settings.public_base_url}/uploads/{destination.name}",
        scheduled_at=scheduled_at,
        status=status,
    )
    db.add(post)
    db.commit()
    db.refresh(post)
    return post


@app.put("/api/posts/{post_id}", response_model=PostRead)
async def replace_post(
    post_id: int,
    image: UploadFile = File(...),
    caption: str = Form(""),
    scheduled_at: datetime | None = Form(None),
    db: Session = Depends(get_db),
) -> Post:
    post = db.get(Post, post_id)
    if not post:
        raise HTTPException(404, "Publication introuvable.")
    if image.content_type not in ALLOWED_TYPES:
        raise HTTPException(415, "Format accepté : JPEG, PNG ou WebP.")

    token = uuid.uuid4().hex
    source = UPLOAD_DIR / f"{token}.source"
    destination = UPLOAD_DIR / f"{token}.jpg"
    old_image = Path(post.image_path)
    try:
        with source.open("wb") as output:
            shutil.copyfileobj(image.file, output)
        prepare_image(source, destination)
    except Exception as exc:
        destination.unlink(missing_ok=True)
        raise HTTPException(400, "L’image n’a pas pu être traitée.") from exc
    finally:
        source.unlink(missing_ok=True)

    post.caption = caption
    post.image_path = str(destination)
    post.image_url = f"{settings.public_base_url}/uploads/{destination.name}"
    post.scheduled_at = scheduled_at
    post.status = "scheduled" if scheduled_at else "draft"
    post.error_message = None
    db.commit()
    db.refresh(post)
    if old_image != destination:
        old_image.unlink(missing_ok=True)
    return post


@app.patch("/api/posts/{post_id}", response_model=PostRead)
def update_post(post_id: int, payload: PostUpdate, db: Session = Depends(get_db)) -> Post:
    post = db.get(Post, post_id)
    if not post:
        raise HTTPException(404, "Publication introuvable.")
    values = payload.model_dump(exclude_unset=True)
    for key, value in values.items():
        setattr(post, key, value)
    if "scheduled_at" in values and post.scheduled_at and "status" not in values:
        post.status = "scheduled"
    db.commit()
    db.refresh(post)
    return post


@app.delete("/api/posts/{post_id}", status_code=204)
def delete_post(post_id: int, db: Session = Depends(get_db)) -> None:
    post = db.get(Post, post_id)
    if not post:
        raise HTTPException(404, "Publication introuvable.")
    if post.status == "published":
        raise HTTPException(409, "Une publication déjà publiée ne peut pas être supprimée ici.")
    image_path = Path(post.image_path)
    db.delete(post)
    db.commit()
    image_path.unlink(missing_ok=True)


@app.post("/api/posts/{post_id}/archive", response_model=PostRead)
def archive_post(post_id: int, db: Session = Depends(get_db)) -> Post:
    post = db.get(Post, post_id)
    if not post:
        raise HTTPException(404, "Publication introuvable.")
    if post.status != "published":
        raise HTTPException(409, "Seule une publication déjà publiée peut être archivée.")
    post.status = "archived"
    db.commit()
    db.refresh(post)
    return post


@app.post("/api/posts/{post_id}/publish", response_model=PostRead)
async def publish_now(post_id: int, db: Session = Depends(get_db)) -> Post:
    post = db.get(Post, post_id)
    if not post:
        raise HTTPException(404, "Publication introuvable.")
    try:
        post.status = "publishing"
        db.commit()
        post.instagram_media_id = await publish_to_instagram(post.image_url, post.caption)
        post.status = "published"
        post.published_at = utc_now()
        post.error_message = None
    except Exception as exc:
        post.status = "failed"
        post.error_message = str(exc)
    db.commit()
    db.refresh(post)
    return post


@app.post("/api/captions/generate", response_model=CaptionResponse)
async def create_caption(
    subject: str = Form(...),
    tone: str = Form("chaleureux"),
    call_to_action: str = Form(""),
    image: UploadFile | None = File(None),
    db: Session = Depends(get_db),
) -> CaptionResponse:
    if not 2 <= len(subject.strip()) <= 300:
        raise HTTPException(422, "Le sujet doit contenir entre 2 et 300 caractères.")
    if image and image.content_type not in ALLOWED_TYPES:
        raise HTTPException(415, "Format accepté : JPEG, PNG ou WebP.")
    image_bytes = await image.read() if image else b""
    image_hash = hashlib.sha256(image_bytes).hexdigest()
    try:
        setting = db.get(AppSetting, SYSTEM_PROMPT_KEY)
        system_prompt = setting.value if setting else DEFAULT_SYSTEM_PROMPT
        request_signature = "\n".join(
            [
                image_hash,
                subject.strip(),
                tone[:60].strip(),
                call_to_action[:200].strip(),
                system_prompt,
                settings.mistral_model,
                GENERATION_PROMPT_VERSION,
            ]
        )
        request_hash = hashlib.sha256(request_signature.encode("utf-8")).hexdigest()
        cached_generation = db.scalar(
            select(CaptionGeneration).where(
                CaptionGeneration.request_hash == request_hash
            )
        )
        if cached_generation:
            return CaptionResponse(caption=cached_generation.caption, cached=True)

        caption = await generate_caption(
            subject,
            tone[:60],
            call_to_action[:200],
            system_prompt,
            image_bytes or None,
        )
    except httpx.HTTPStatusError as exc:
        status = exc.response.status_code
        detail = {
            401: "La clé API Mistral est invalide.",
            402: "Le compte Mistral nécessite des crédits ou un moyen de paiement.",
            429: "La limite de requêtes Mistral est atteinte. Réessaie dans un instant.",
        }.get(status, f"L’API Mistral a répondu avec l’erreur {status}.")
        raise HTTPException(502, detail) from exc
    except (httpx.HTTPError, KeyError, IndexError, RuntimeError) as exc:
        raise HTTPException(502, f"La génération Mistral a échoué : {exc}") from exc
    db.add(
        CaptionGeneration(
            request_hash=request_hash,
            image_hash=image_hash,
            subject=subject.strip(),
            caption=caption,
            model=settings.mistral_model,
        )
    )
    db.commit()
    return CaptionResponse(caption=caption, cached=False)


def process_due_posts() -> None:
    async def run() -> None:
        with SessionLocal() as db:
            now = datetime.now(timezone.utc)
            posts = list(
                db.scalars(
                    select(Post).where(Post.status == "scheduled", Post.scheduled_at <= now)
                )
            )
            for post in posts:
                try:
                    post.status = "publishing"
                    db.commit()
                    post.instagram_media_id = await publish_to_instagram(
                        post.image_url, post.caption
                    )
                    post.status = "published"
                    post.published_at = utc_now()
                    post.error_message = None
                except Exception as exc:
                    post.status = "failed"
                    post.error_message = str(exc)
                db.commit()

    asyncio.run(run())
