"""Leitura de PDFs devolvidos pelo SIGAA"""

from io import BytesIO

import zxingcpp
from pypdf import PdfReader

from ..exceptions import SigaaParseError


def extract_text(pdf: bytes, *, layout: bool = False) -> str:
    try:
        mode = "layout" if layout else "plain"
        return "\n".join(
            page.extract_text(extraction_mode=mode)
            for page in PdfReader(BytesIO(pdf)).pages
        )
    except Exception as error:  # noqa: BLE001 — a causa pode expor conteúdo do PDF.
        raise SigaaParseError(
            f"PDF do SIGAA não pôde ser lido ({type(error).__name__})."
        ) from None


_MAX_QR_PIXELS = 25_000_000


def find_qr_code(pdf: bytes) -> str | None:
    try:
        for page in PdfReader(BytesIO(pdf)).pages:
            for image in page.images:
                if image.image is None:
                    continue
                width, height = image.image.size
                if width <= 0 or height <= 0 or width * height > _MAX_QR_PIXELS:
                    continue
                for barcode in zxingcpp.read_barcodes(image.image.convert("L")):
                    if barcode.format == zxingcpp.BarcodeFormat.QRCode:
                        return barcode.text
        return None
    except Exception as error:  # noqa: BLE001 — a causa pode expor conteúdo do PDF.
        raise SigaaParseError(
            f"PDF do SIGAA não pôde ser lido ({type(error).__name__})."
        ) from None
