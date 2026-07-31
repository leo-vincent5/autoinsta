import base64
from io import BytesIO
import secrets
from datetime import datetime, timezone
from pathlib import Path

import httpx
from PIL import Image, ImageOps

from .config import settings


DEFAULT_SYSTEM_PROMPT = """Tu es un rédacteur spécialisé dans les publications Instagram.
Tu écris en français et tu adaptes chaque légende à l'identité, au public cible et
au ton éditorial du compte. Tu n'inventes jamais de faits, de résultats, d'offres
ou de certifications absents des informations fournies. Tes textes sont naturels,
clairs, crédibles et adaptés à une lecture sur mobile."""
GENERATION_PROMPT_VERSION = "adult-natural-v2"


def prepare_image(source: Path, destination: Path) -> None:
    """Normalize an Instagram image without changing its selected aspect ratio."""
    with Image.open(source) as image:
        image = ImageOps.exif_transpose(image).convert("RGB")
        ratio = image.width / image.height
        if not 0.8 <= ratio <= 1.91:
            raise ValueError("Le ratio doit être compris entre 4:5 et 1.91:1.")
        if image.width > 1080:
            height = round(image.height * (1080 / image.width))
            image = image.resize((1080, height), Image.Resampling.LANCZOS)
        image.save(destination, "JPEG", quality=92, optimize=True)


def render_square_image(
    source: Path, scale: float = 1, offset_x: float = 0, offset_y: float = 0
) -> Image.Image:
    """Place the complete source image in a white Instagram square."""
    with Image.open(source) as image:
        image = ImageOps.exif_transpose(image).convert("RGB")
        contain_scale = min(1080 / image.width, 1080 / image.height)
        width = max(1, round(image.width * contain_scale * scale))
        height = max(1, round(image.height * contain_scale * scale))
        image = image.resize((width, height), Image.Resampling.LANCZOS)
        canvas = Image.new("RGB", (1080, 1080), "white")
        x = round((1080 - image.width) / 2 + 1080 * offset_x / 100)
        y = round((1080 - image.height) / 2 + 1080 * offset_y / 100)
        canvas.paste(image, (x, y))
        return canvas


def prepare_square_image(
    source: Path,
    destination: Path,
    scale: float = 1,
    offset_x: float = 0,
    offset_y: float = 0,
) -> None:
    canvas = render_square_image(source, scale, offset_x, offset_y)
    canvas.save(destination, "JPEG", quality=92, optimize=True)


def generate_local_caption(subject: str, tone: str, call_to_action: str) -> str:
    ending = f"\n\n{call_to_action.strip()}" if call_to_action.strip() else ""
    return f"{subject.strip()}.{ending}"


async def generate_caption(
    subject: str,
    tone: str,
    call_to_action: str,
    system_prompt: str = DEFAULT_SYSTEM_PROMPT,
    image_bytes: bytes | None = None,
) -> str:
    """Generate a French Instagram caption with Mistral or a local fallback."""
    if not settings.mistral_api_key:
        return generate_local_caption(subject, tone, call_to_action)

    prompt = (
        "Rédige une légende Instagram en français à partir des informations suivantes.\n"
        f"Sujet : {subject.strip()}\n"
        f"Ton : {tone.strip()}\n"
        f"Appel à l'action souhaité : {call_to_action.strip() or 'aucun'}\n\n"
        "Contraintes : écris comme une vraie personne qui publie spontanément. Reste "
        "sobre, adulte et précis, avec du vocabulaire naturel mais jamais enfantin. "
        "L’image est un contexte et une source d’ambiance, pas quelque chose à décrire "
        "méthodiquement. Trouve un angle ou un détail intéressant plutôt que d’énumérer "
        "les personnes, vêtements, objets et actions. Une à trois phrases courtes, "
        "idéalement entre 100 et 350 caractères. Évite les introductions, conclusions, "
        "listes, formules toutes faites, superlatifs et tournures publicitaires. "
        "Ne commence jamais par « Sur cette photo », « Sur cette image », « On voit », "
        "« Voici » ou une formulation équivalente. N’identifie jamais une personne par "
        "son nom si ce nom n’est pas explicitement donné dans le sujet. N’invente aucune "
        "identité, relation, intention, émotion, action ou contexte invisible. N’ajoute ni "
        "hashtag, ni appel à l’action, ni question, sauf demande explicite. Utilise au "
        "maximum un emoji seulement s’il paraît naturel. Ne donne aucune explication et "
        "renvoie uniquement la légende."
    )
    user_content: str | list[dict[str, object]] = prompt
    if image_bytes:
        with Image.open(BytesIO(image_bytes)) as source_image:
            source_image = ImageOps.exif_transpose(source_image).convert("RGB")
            source_image.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
            output = BytesIO()
            source_image.save(output, "JPEG", quality=82, optimize=True)
        encoded = base64.b64encode(output.getvalue()).decode("ascii")
        user_content = [
            {
                "type": "text",
                "text": (
                    f"{prompt}\n\nObserve la photo jointe uniquement pour comprendre son "
                    "ambiance et choisir un détail juste. Écris ensuite une vraie légende "
                    "Instagram personnelle, pas une description factuelle de l’image ni un "
                    "texte alternatif. Le sujet fourni reste la source de vérité."
                ),
            },
            {
                "type": "image_url",
                "image_url": f"data:image/jpeg;base64,{encoded}",
            },
        ]

    async with httpx.AsyncClient(timeout=45) as client:
        response = await client.post(
            "https://api.mistral.ai/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {settings.mistral_api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": settings.mistral_model,
                "messages": [
                    {
                        "role": "system",
                        "content": system_prompt,
                    },
                    {"role": "user", "content": user_content},
                ],
                "temperature": 0.6,
                "max_tokens": 600,
            },
        )
        response.raise_for_status()
        payload = response.json()

    content = payload["choices"][0]["message"]["content"]
    if not isinstance(content, str) or not content.strip():
        raise RuntimeError("Mistral a renvoyé une description vide.")
    return content.strip()


async def publish_to_instagram(image_url: str, caption: str) -> str:
    if settings.instagram_mode == "mock":
        return f"mock_{secrets.token_hex(6)}"

    if not settings.meta_instagram_account_id or not settings.meta_access_token:
        raise RuntimeError("Les identifiants Meta ne sont pas configurés.")

    base = f"{settings.meta_graph_base_url.rstrip('/')}/{settings.meta_api_version}"
    async with httpx.AsyncClient(timeout=60) as client:
        container = await client.post(
            f"{base}/{settings.meta_instagram_account_id}/media",
            data={
                "image_url": image_url,
                "caption": caption,
                "access_token": settings.meta_access_token,
            },
        )
        container_payload = container.json()
        if not container.is_success:
            message = container_payload.get("error", {}).get(
                "message", "Meta n'a pas pu préparer la publication."
            )
            raise RuntimeError(f"Instagram : {message}")

        creation_id = container_payload["id"]
        publish = await client.post(
            f"{base}/{settings.meta_instagram_account_id}/media_publish",
            data={"creation_id": creation_id, "access_token": settings.meta_access_token},
        )
        publish_payload = publish.json()
        if not publish.is_success:
            message = publish_payload.get("error", {}).get(
                "message", "Meta n'a pas pu publier l'image."
            )
            raise RuntimeError(f"Instagram : {message}")
        return publish_payload["id"]


def utc_now() -> datetime:
    return datetime.now(timezone.utc)
