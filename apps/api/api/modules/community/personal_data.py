"""Barra o que identifica uma pessoa antes de qualquer publicação ser guardada.

Só padrões inequívocos: CPF, matrícula, e-mail pessoal e celular. Endereços
institucionais (saa@unb.br) continuam permitidos, porque os guias os citam.
"""

import re

from fastapi import HTTPException

_LINKS = re.compile(r"https?://\S+", re.IGNORECASE)
_PERSONAL = re.compile(
    r"\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b\d{11}\b"  # CPF
    r"|\b(?:1[5-9]|2\d)\d{7}\b|\b\d{2}/\d{7}\b"  # matrícula
    r"|[\w.+-]+@(?:aluno\.unb\.br|(?:gmail|hotmail|outlook|yahoo|icloud|live|proton|protonmail)\.[\w.]+)"
    r"|(?:\(\d{2}\)\s*|\b\d{2}\s)9\d{4}[-\s]?\d{4}\b"  # celular com DDD
    r"|\b9\d{4}-\d{4}\b",
    re.IGNORECASE,
)

MESSAGE = (
    "Tire matrícula, CPF, e-mail pessoal ou telefone antes de publicar. "
    "O Followw não guarda dados que identifiquem alguém."
)


def has_personal_data(*texts: str | None) -> bool:
    return any(text and _PERSONAL.search(_LINKS.sub(" ", text)) for text in texts)


def reject_identifiable(*texts: str | None) -> None:
    if has_personal_data(*texts):
        raise HTTPException(422, MESSAGE)
