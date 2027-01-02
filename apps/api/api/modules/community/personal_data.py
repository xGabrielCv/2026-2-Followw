"""Barra o que identifica uma pessoa antes de qualquer publicação ser guardada.

Cada grafia é uma regra própria, ligada e desligada em "Aprovação de envios": CPF, matrícula,
e-mail e telefone com ou sem pontuação, com espaços, "arroba"/"ponto" e dígitos "de enfeite".
Nomes próprios não dá para reconhecer com segurança.
"""

import re
import unicodedata
from collections.abc import Iterator
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

Type = Literal["cpf", "registration", "email", "phone"]
Format = Literal[
    "cpf_formatted",
    "cpf_bare",
    "cpf_spaced",
    "cpf_labeled",
    "reg_bare",
    "reg_slash",
    "reg_separated",
    "reg_labeled",
    "email_standard",
    "email_written",
    "phone_ddd",
    "phone_local",
    "phone_whatsapp",
    "phone_landline",
]
TYPES: dict[Type, str] = {
    "cpf": "CPF",
    "registration": "matrícula",
    "email": "e-mail",
    "phone": "telefone",
}
# (tipo, nome no painel, exemplo que o administrador lê)
FORMATS: dict[Format, tuple[Type, str, str]] = {
    "cpf_formatted": ("cpf", "Com pontos e traço", "000.000.000-00"),
    "cpf_bare": ("cpf", "Só os 11 números", "00000000000"),
    "cpf_spaced": (
        "cpf",
        "Separado de outro jeito",
        "000 000 000 00 ou 000-000-000-00",
    ),
    "cpf_labeled": ("cpf", "Depois da palavra CPF", "CPF: 000 000 000"),
    "reg_bare": ("registration", "9 números seguidos", "251000000"),
    "reg_slash": ("registration", "Com barra", "19/0012345"),
    "reg_separated": ("registration", "Com ponto, traço ou espaço", "19.0012345"),
    "reg_labeled": ("registration", "Depois da palavra matrícula", "matrícula 1900123"),
    "email_standard": ("email", "Escrita normal", "nome@site.com"),
    "email_written": (
        "email",
        "Com espaços ou por extenso",
        "nome arroba site ponto com",
    ),
    "phone_ddd": ("phone", "Celular com DDD ou +55", "(61) 99999-0000"),
    "phone_local": ("phone", "Celular sem DDD", "99999-0000"),
    "phone_whatsapp": ("phone", "Link de conversa do WhatsApp", "wa.me/5561999990000"),
    "phone_landline": ("phone", "Telefone fixo", "(61) 3107-0000"),
}


_IN_FILES = frozenset({"cpf_formatted", "cpf_labeled", "reg_labeled"})


class PersonalDataRules(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool = True
    cpf: bool = True
    registration: bool = True
    email: bool = True
    # Endereços de setores (saa@unb.br) aparecem nos guias; @aluno.unb.br nunca passa.
    allow_unb_email: bool = True
    phone: bool = True
    landline: bool = False
    formats: dict[Format, bool] = Field(default_factory=dict)
    # Lê também o texto de dentro dos materiais enviados.
    scan_files: bool = True
    file_formats: list[Format] = Field(default_factory=lambda: sorted(_IN_FILES))
    # Trechos que nunca contam (um número de processo, um contato oficial).
    exceptions: list[str] = Field(default_factory=list, max_length=100)

    @field_validator("file_formats")
    @classmethod
    def clean_file_formats(cls, value: list[Format]) -> list[Format]:
        seen: list[Format] = []
        for code in value:
            if code in FORMATS and code not in seen:
                seen.append(code)
        return seen

    @field_validator("exceptions")
    @classmethod
    def clean_exceptions(cls, value: list[str]) -> list[str]:
        items = sorted({" ".join(item.split()) for item in value if item.strip()})
        if any(not 3 <= len(item) <= 80 for item in items):
            raise ValueError("Cada exceção precisa de 3 a 80 caracteres.")
        return items

    def for_files(self) -> PersonalDataRules:
        """Dentro de arquivos, só o que quase nunca é coincidência: provas estão cheias de números."""
        allowed = set(self.file_formats)
        return self.model_copy(
            update={
                "enabled": self.enabled and self.scan_files,
                "landline": False,
                "formats": {
                    code: code in allowed and self.formats.get(code, True)
                    for code in FORMATS
                },
            }
        )

    def active(self, code: Format) -> bool:
        kind = FORMATS[code][0]
        if not (self.enabled and getattr(self, kind)):
            return False
        if code == "phone_landline":
            return self.landline
        return self.formats.get(code, True)


class Found(BaseModel):
    types: list[Type]
    formats: list[Format]
    # O desenho do trecho (###.###.###-##), nunca o dado.
    shapes: list[str]


_LINKS = re.compile(r"(?:https?://\S+|www\.[a-z][^\s]*)", re.IGNORECASE)

# Um grupo de números inteiro: nem começa nem termina no meio de outro.
_START = r"(?<!\d)(?<!\d[.\-/])"
_END = r"(?![.\-/]?\d)"

_CPF_FORMATTED = re.compile(_START + r"\d{3}\.\d{3}\.\d{3}\s?-\s?\d{2}" + _END)
_CPF_BARE = re.compile(r"(?<!\d)\d{11}(?!\d)")
_CPF_LOOSE = re.compile(_START + r"\d(?:[\s.\-/_,]{0,3}\d){10}" + _END)
_CPF_LABEL = re.compile(r"\bcpf\b\D{0,15}\d(?:[\s.\-/_,]{0,3}\d){8,}", re.IGNORECASE)

_YEAR = r"(?:0\d|1\d|2\d)"
_PREFIX = r"(?:0[5-9]|1\d|2\d)"
_REG_BARE = (re.compile(_START + _PREFIX + r"\d{7}" + _END),)
_REG_SLASH = (
    re.compile(_START + _PREFIX + r"\s?/\s?\d{7}" + _END),
    re.compile(r"(?<![\d/])" + _YEAR + r"\s?/\s?\d{5,7}(?![\d/])"),
)
_REG_SEPARATED = (re.compile(_START + _PREFIX + r"(?:\s?[.\-]\s?|\s)\d{7}" + _END),)
_REG_LABEL = (
    re.compile(
        r"(?:matr[ií]cula|\bmat[.:])\D{0,20}\d(?:[\s.\-/_,]{0,3}\d){6,}",
        re.IGNORECASE,
    ),
)

_PHONE_DDD = re.compile(
    r"(?<!\d)(?:\+?55[\s.\-]{0,2})?(?:\(\s?0?[1-9]\d\s?\)|0?[1-9]\d)[\s.\-]{0,2}"
    r"9[\s.\-]?\d{4}[\s.\-]?\d{4}(?!\d)"
)
_PHONE_LOCAL = re.compile(
    r"(?<!\d)(?<!\d[\s.\-])(?<!\))(?<!\)\s)9[\s.\-]?\d{4}[\s.\-]?\d{4}(?!\d)"
)
_WHATSAPP = re.compile(
    r"(?:wa\.me/|whatsapp\.com/send\?phone=|t\.me/\+)\+?\d{8,}", re.IGNORECASE
)
_LANDLINE = re.compile(
    r"(?<!\d)(?:\(\s?0?[1-9]\d\s?\)\s?|0?[1-9]\d[\s.\-])?[2-5]\d{3}[\s.\-]\d{4}(?!\d)"
)

_TLD = r"(?:com|br|org|net|edu|gov|io|me)\b"
_AT = r"(?:\(\s*(?:at|arroba)\s*\)|\[\s*(?:at|arroba)\s*\]|\{\s*(?:at|arroba)\s*\}|\barroba\b|@)"
_DOT = r"(?:\(\s*(?:dot|ponto)\s*\)|\[\s*(?:dot|ponto)\s*\]|\bponto\b|\bdot\b|\.)"
_EMAIL = re.compile(r"[\w.+%\-]+@[\w\-]+(?:\.[\w\-]+)+")
# com espaços ou por extenso: exige terminação conhecida para não pegar "@fulano. Oi"
_EMAIL_WRITTEN = re.compile(
    rf"(?<![\w.+%\-])[\w.+%\-]{{1,64}}\s*{_AT}\s*[\w\-]{{1,63}}(?:\s*{_DOT}\s*[\w\-]{{1,63}}){{0,5}}\s*{_DOT}\s*{_TLD}",
    re.IGNORECASE,
)


def _normalize(text: str) -> str:
    # NFKC traz dígitos "de enfeite" para o normal; os invisíveis e traços especiais saem.
    text = unicodedata.normalize("NFKC", text)
    return "".join(
        "-" if unicodedata.category(char) == "Pd" else char
        for char in text
        if unicodedata.category(char) != "Cf"
    )


def _valid_cpf(digits: str) -> bool:
    if len(digits) != 11 or len(set(digits)) == 1:
        return False
    for size in (9, 10):
        total = sum(int(digits[i]) * (size + 1 - i) for i in range(size))
        if int(digits[size]) != total * 10 % 11 % 10:
            return False
    return True


def _official_unb(address: str) -> bool:
    address = re.sub(rf"\s*{_AT}\s*", "@", address, flags=re.IGNORECASE)
    address = re.sub(rf"\s*{_DOT}\s*", ".", address, flags=re.IGNORECASE)
    local, _, domain = address.casefold().rpartition("@")
    return (
        (domain == "unb.br" or domain.endswith(".unb.br"))
        and domain != "aluno.unb.br"
        and not any(char.isdigit() for char in local)
    )


def _matches(
    code: Format, text: str, without_links: str, rules: PersonalDataRules
) -> Iterator[str]:
    def found(patterns: tuple[re.Pattern[str], ...], where: str) -> Iterator[str]:
        for pattern in patterns:
            yield from (match.group() for match in pattern.finditer(where))

    match code:
        case "cpf_formatted":
            yield from found((_CPF_FORMATTED,), without_links)
        case "cpf_bare":
            yield from (
                value
                for value in found((_CPF_BARE,), without_links)
                if _valid_cpf(value)
            )
        case "cpf_spaced":
            for value in found((_CPF_LOOSE,), without_links):
                # as outras duas grafias têm chave própria
                if (
                    not _CPF_FORMATTED.fullmatch(value)
                    and not value.isdigit()
                    and _valid_cpf(re.sub(r"\D", "", value))
                ):
                    yield value
        case "cpf_labeled":
            yield from found((_CPF_LABEL,), without_links)
        case "reg_bare":
            yield from found(_REG_BARE, without_links)
        case "reg_slash":
            yield from found(_REG_SLASH, without_links)
        case "reg_separated":
            yield from found(_REG_SEPARATED, without_links)
        case "reg_labeled":
            yield from found(_REG_LABEL, without_links)
        case "email_standard" | "email_written":
            pattern = _EMAIL if code == "email_standard" else _EMAIL_WRITTEN
            for value in found((pattern,), text):
                if code == "email_written" and _EMAIL.fullmatch(value):
                    continue
                if not (rules.allow_unb_email and _official_unb(value)):
                    yield value
        case "phone_ddd":
            yield from found((_PHONE_DDD,), without_links)
        case "phone_local":
            yield from found((_PHONE_LOCAL,), without_links)
        case "phone_whatsapp":
            yield from found((_WHATSAPP,), text)
        case "phone_landline":
            yield from found((_LANDLINE,), without_links)


def _shape(value: str) -> str:
    return "".join(
        "#" if char.isdigit() else "x" if char.isalpha() else char
        for char in " ".join(value.split())
        if char.isalnum() or char in " .-/_,()+:[]{}@?="
    )[:80]


def find_personal_data(rules: PersonalDataRules, *texts: str | None) -> Found:
    empty = Found(types=[], formats=[], shapes=[])
    if not rules.enabled:
        return empty
    text = _normalize("\n".join(value for value in texts if value))
    for allowed in rules.exceptions:
        text = re.sub(re.escape(_normalize(allowed)), " ", text, flags=re.IGNORECASE)
    without_links = _LINKS.sub(" ", text)
    formats: list[Format] = []
    shapes: list[str] = []
    for code in FORMATS:
        if not rules.active(code):
            continue
        value = next(_matches(code, text, without_links, rules), None)
        if value is not None:
            formats.append(code)
            shapes.append(_shape(value))
    types = [kind for kind in TYPES if any(FORMATS[c][0] == kind for c in formats)]
    return Found(types=types, formats=formats, shapes=shapes[:5])


class PersonalDataFound(HTTPException):
    def __init__(self, found: Found, inside_file: bool = False) -> None:
        names = [TYPES[kind] for kind in found.types]
        listed = (
            " e ".join(names)
            if len(names) < 3
            else f"{', '.join(names[:-1])} e {names[-1]}"
        )
        super().__init__(
            422,
            f"Tire {listed}{' de dentro do arquivo' if inside_file else ''} antes de publicar. "
            "O Followw não guarda dados que identifiquem alguém.",
        )
        self.found = found


def reject_identifiable(rules: PersonalDataRules, *texts: str | None) -> None:
    found = find_personal_data(rules, *texts)
    if found.formats:
        raise PersonalDataFound(found)


def reject_identifiable_file(rules: PersonalDataRules, text: str) -> None:
    found = find_personal_data(rules.for_files(), text)
    if found.formats:
        raise PersonalDataFound(found, inside_file=True)
