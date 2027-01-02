"""Perfil: grupos e opções da Conta, na ordem e com o nome do painel, e o convite para instalar."""

import json
from typing import Annotated, Any, Literal, NamedTuple, get_args

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    model_validator,
)
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import SystemText
from api.db.texts import read_text

KEY = "account_menu"

GroupKey = Literal[
    "edit_profile",
    "course",
    "documents",
    "recaps",
    "statistics",
    "appearance",
    "data",
    "whats_new",
]
ItemKey = Literal[
    "flow",
    "grades",
    "switch_link",
    "student_card",
    "transcript",
    "enrollment",
    "wrapped",
    "recap",
    "share_statistics",
    "statistics_source",
    "dpo_preview",
    "theme",
    "layout",
    "scale",
    "data_usage",
    "backup",
]
Color = Literal["green", "blue", "purple", "amber", "pink", "gray"]
# onde fica, no Perfil, o cartão "Tenha o Followw na sua tela inicial"
InstallCard = Literal["top", "bottom", "off"]


class GroupDefault(NamedTuple):
    label: str
    color: Color
    items: tuple[ItemKey, ...]


# os mesmos nomes de `lib/account-menu.ts`; um teste do site compara
GROUPS: dict[GroupKey, GroupDefault] = {
    "edit_profile": GroupDefault("Editar perfil", "green", ()),
    "course": GroupDefault("Meu curso", "green", ("flow", "grades", "switch_link")),
    "documents": GroupDefault(
        "Documentos acadêmicos", "green", ("student_card", "transcript", "enrollment")
    ),
    "recaps": GroupDefault("Retrospectivas", "purple", ("wrapped", "recap")),
    "statistics": GroupDefault(
        "Estatísticas acadêmicas",
        "purple",
        ("share_statistics", "statistics_source", "dpo_preview"),
    ),
    "appearance": GroupDefault(
        "Aparência e visualização", "blue", ("theme", "layout", "scale")
    ),
    "data": GroupDefault("Dados e privacidade", "blue", ("data_usage", "backup")),
    "whats_new": GroupDefault("O que há de novo", "blue", ()),
}
# nome inteiro e a palavra que entra no resumo do grupo
ITEMS: dict[ItemKey, tuple[str, str]] = {
    "flow": ("Fluxo acadêmico", "fluxo acadêmico"),
    "grades": ("Minhas notas", "minhas notas"),
    "switch_link": ("Trocar de vínculo", "troca de vínculo"),
    "student_card": ("Carteirinha estudantil", "carteirinha"),
    "transcript": ("Histórico acadêmico", "histórico"),
    "enrollment": ("Atestado de matrícula", "atestado de matrícula"),
    "wrapped": ("Wrapped", "Wrapped"),
    "recap": ("Recap do mês", "recap do mês"),
    "share_statistics": ("Compartilhar índices das turmas", "compartilhamento"),
    "statistics_source": ("Fonte das estatísticas públicas", "fonte dos dados"),
    "dpo_preview": ("Prévia do Anuário DPO", "prévia do DPO"),
    "theme": ("Tema", "tema"),
    "layout": ("Visualização", "visualização"),
    "scale": ("Tamanho da tela", "tamanho da tela"),
    "data_usage": ("Uso de dados", "uso de dados"),
    "backup": ("Backup das configurações", "backup"),
}
# linhas que abrem direto, sem opções dentro
DIRECT = frozenset(key for key, group in GROUPS.items() if not group.items)
# a política de privacidade promete este caminho para ver, exportar e apagar os dados
LOCKED: dict[ItemKey, GroupKey] = {"data_usage": "data"}
# têm data para abrir e fechar, e podem aparecer só nela
WINDOWED: frozenset[ItemKey] = frozenset({"wrapped", "recap"})

Line = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[^\r\n]*$")]


class AccountItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: ItemKey
    visible: bool = True
    when: Literal["always", "open"] = "always"

    @model_validator(mode="after")
    def _check(self):
        if self.when == "open" and self.key not in WINDOWED:
            raise ValueError("Só as retrospectivas têm período para abrir.")
        if self.key in LOCKED and not self.visible:
            raise ValueError("Uso de dados precisa continuar visível.")
        return self


class AccountGroup(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: GroupKey
    visible: bool = True
    # vazios: o nome padrão e a lista do que há dentro
    label: Line = Field(default="", max_length=32)
    description: Line = Field(default="", max_length=70)
    color: Color
    items: list[AccountItem] = Field(default_factory=list, max_length=len(ITEMS))

    @model_validator(mode="after")
    def _check(self):
        if self.key in DIRECT and self.items:
            raise ValueError("Esta linha abre direto e não recebe opções.")
        return self


class AccountMenu(BaseModel):
    """Cada grupo e cada opção aparece uma vez, mesmo escondido."""

    model_config = ConfigDict(extra="forbid")

    groups: list[AccountGroup] = Field(max_length=len(GROUPS))
    install_card: InstallCard = "top"

    @model_validator(mode="after")
    def _check(self):
        if sorted(group.key for group in self.groups) != sorted(GROUPS):
            raise ValueError("Envie cada grupo uma vez.")
        place = {item.key: group for group in self.groups for item in group.items}
        if sum(len(group.items) for group in self.groups) != len(ITEMS) or set(
            place
        ) != set(ITEMS):
            raise ValueError("Envie cada opção uma vez.")
        for key, group in LOCKED.items():
            if place[key].key != group or not place[key].visible:
                raise ValueError("Uso de dados fica em Dados e privacidade, visível.")
        return self


class PublicAccountItem(BaseModel):
    key: str
    when: Literal["always", "open"] = "always"


class PublicAccountGroup(BaseModel):
    """Só o que está à mostra; o que o painel esconde não vai para o app."""

    key: str
    label: str
    description: str = ""
    color: Color
    items: list[PublicAccountItem] = Field(default_factory=list)


def default_menu() -> AccountMenu:
    return AccountMenu(
        groups=[
            AccountGroup(
                key=key,
                color=group.color,
                items=[AccountItem(key=item) for item in group.items],
            )
            for key, group in GROUPS.items()
        ]
    )


def _complete(saved: Any) -> AccountMenu:
    """Junta o que foi salvo com as opções que surgiram depois e tira as que saíram."""
    base = default_menu().model_dump()["groups"]
    if not isinstance(saved, dict) or not isinstance(saved.get("groups"), list):
        return default_menu()
    known = [
        {
            **group,
            "items": [
                item for item in group.get("items", []) if item.get("key") in ITEMS
            ],
        }
        for group in saved["groups"]
        if group.get("key") in GROUPS
    ]
    placed = {item["key"] for group in known for item in group["items"]}
    present = {group["key"]: group for group in known}
    for group in base:
        missing = [item for item in group["items"] if item["key"] not in placed]
        if group["key"] in present:
            present[group["key"]]["items"].extend(missing)
        else:
            known.append({**group, "items": missing})
    place = saved.get("install_card")
    return AccountMenu.model_validate(
        {
            "groups": known,
            "install_card": place if place in get_args(InstallCard) else "top",
        }
    )


async def read_account_menu(session: AsyncSession) -> AccountMenu:
    raw = await read_text(session, KEY)
    if raw is None:
        return default_menu()
    try:
        return _complete(json.loads(raw))
    except AttributeError, KeyError, TypeError, ValidationError, ValueError:
        return default_menu()


async def save_account_menu(session: AsyncSession, config: AccountMenu) -> None:
    await session.merge(SystemText(key=KEY, value=config.model_dump_json()))


async def reset_account_menu(session: AsyncSession) -> None:
    row = await session.get(SystemText, KEY)
    if row is not None:
        await session.delete(row)


def public_menu(config: AccountMenu) -> list[PublicAccountGroup]:
    """Um grupo sem nenhuma opção à mostra some inteiro."""
    groups = []
    for group in config.groups:
        items = [
            PublicAccountItem(key=item.key, when=item.when)
            for item in group.items
            if item.visible
        ]
        if group.visible and (items or group.key in DIRECT):
            groups.append(
                PublicAccountGroup(
                    key=group.key,
                    label=group.label or GROUPS[group.key].label,
                    description=group.description,
                    color=group.color,
                    items=items,
                )
            )
    return groups
