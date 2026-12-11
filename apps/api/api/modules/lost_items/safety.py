import re
import unicodedata
from base64 import b64encode
from io import BytesIO

from fastapi import HTTPException
from PIL import Image, ImageOps

from api.modules.materials.scanner import ScanRejected, scan_raw, verify_clean


def private_text(value: str) -> bool:
    text = unicodedata.normalize("NFKC", value).lower()
    return bool(
        re.search(
            r"@|https?:|www\.|(?:\w+\.)+(?:com|br|org|net|me|io)\b|\b(?:cpf|rg|matr[ií]cula|whats(?:app)?|telefone|instagram|telegram|pix|e-?mail|meu nome|me chamo|ligue|contato|nome|dono|dona)\b",
            text,
        )
        or len(re.findall(r"\d", text)) >= 7
        or any(unicodedata.category(c).startswith("C") for c in text)
    )


FORMATS = {
    "image/png": ("PNG", (".png",)),
    "image/jpeg": ("JPEG", (".jpg", ".jpeg")),
    "image/webp": ("WEBP", (".webp",)),
}


def clean_photo(data: bytes, mime: str | None, filename: str | None) -> str:
    if (
        mime not in FORMATS
        or not filename
        or not filename.lower().endswith(FORMATS[mime][1])
    ):
        raise HTTPException(415, "Envie apenas fotos PNG, JPEG ou WebP.")
    fmt = FORMATS[mime][0]
    try:
        if fmt == "PNG" and not data.endswith(b"\x00\x00\x00\x00IEND\xaeB\x60\x82"):
            raise ValueError
        if fmt == "JPEG" and not data.endswith(b"\xff\xd9"):
            raise ValueError
        if fmt == "WEBP" and int.from_bytes(data[4:8], "little") + 8 != len(data):
            raise ValueError
        scan_raw(data, mime)
        with Image.open(BytesIO(data), formats=[fmt]) as probe:
            if probe.width * probe.height > 16000000 or getattr(
                probe, "is_animated", False
            ):
                raise ValueError
            probe.verify()
        with Image.open(BytesIO(data), formats=[fmt]) as source:
            source.thumbnail((1200, 1200))
            pixels = ImageOps.exif_transpose(source).convert("RGBA")
            clean = Image.new("RGB", pixels.size, "white")
            clean.paste(pixels, mask=pixels.getchannel("A"))
            buf = BytesIO()
            clean.save(buf, format="PNG")
            encoded = buf.getvalue()
            verify_clean(encoded, "image/png")
            return b64encode(encoded).decode("ascii")
    except (
        ScanRejected,
        ValueError,
        SyntaxError,
        OSError,
        Image.DecompressionBombError,
        OverflowError,
    ):
        raise HTTPException(
            415, "Foto inválida, animada, insegura ou acima de 16 megapixels."
        ) from None
