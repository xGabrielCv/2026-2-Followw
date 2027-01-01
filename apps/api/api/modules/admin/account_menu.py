"""Painel: o que a Conta do Perfil mostra."""

from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from api.account_menu import (
    DIRECT,
    GROUPS,
    ITEMS,
    LOCKED,
    WINDOWED,
    AccountMenu,
    default_menu,
    read_account_menu,
    reset_account_menu,
    save_account_menu,
)
from api.db.main import DatabaseDep
from api.flags import flags
from api.link_config import read_link_config
from api.modules.admin import auth
from api.modules.admin.service import log
from api.recap_config import read_recap
from api.whats_new import public as public_whats_new
from api.whats_new import read_config as read_whats_new

router = APIRouter()


class Note(BaseModel):
    """O que outra parte do painel muda nesta opção."""

    # off: não aparece; paused: aparece e avisa; depends: só para algumas pessoas
    state: Literal["off", "paused", "depends"]
    text: str
    # onde isso muda, no painel
    page: str


class ItemInfo(BaseModel):
    key: str
    label: str
    short: str
    locked: bool
    windowed: bool


class GroupInfo(BaseModel):
    key: str
    label: str
    direct: bool


class AccountMenuOverview(BaseModel):
    config: AccountMenu
    defaults: AccountMenu
    groups: list[GroupInfo]
    items: list[ItemInfo]
    notes: dict[str, Note]


_DOCUMENTS = {
    "student_card": "doc_student_card",
    "transcript": "doc_transcript",
    "enrollment": "doc_enrollment",
    "grades": "doc_grades",
}


async def _notes(session: AsyncSession) -> dict[str, Note]:
    on = await flags(session)
    notes = {
        item: Note(
            state="paused",
            text="Desligado em Sistema, Funções: aparece, mas avisa que está pausado.",
            page="system",
        )
        for item, flag in _DOCUMENTS.items()
        if not on[flag]
    }
    if not on["wrapped"]:
        notes["wrapped"] = Note(
            state="off", text="O Wrapped está desligado.", page="wrapped"
        )
    if not on["recap"]:
        notes["recap"] = Note(
            state="off", text="O Recap mensal está desligado.", page="recap"
        )
    elif not (await read_recap(session)).history:
        notes["recap"] = Note(
            state="depends",
            text="Rever meses anteriores está desligado em Recap mensal: aparece só com "
            "o recap do mês aberto.",
            page="recap",
        )
    if not on["multiple_links"]:
        notes["switch_link"] = Note(
            state="off",
            text="A escolha de vínculo está desligada em Vínculos.",
            page="vinculos",
        )
    elif not (await read_link_config(session)).allow_switch:
        notes["switch_link"] = Note(
            state="off",
            text="A troca no Perfil está desligada em Vínculos.",
            page="vinculos",
        )
    else:
        notes["switch_link"] = Note(
            state="depends",
            text="Aparece só para quem tem dois ou mais vínculos.",
            page="vinculos",
        )
    if not on["dpo_preliminar"]:
        notes["dpo_preview"] = Note(
            state="paused",
            text="Desligada em Sistema, Funções: aparece só o aviso, sem escolha.",
            page="system",
        )
    if public_whats_new(await read_whats_new(session)) is None:
        notes["whats_new"] = Note(
            state="off",
            text="Aparece quando houver um texto em Novidades.",
            page="whatsnew",
        )
    return notes


@router.get("", dependencies=[auth.require_permission("configure")])
async def overview(db: DatabaseDep) -> AccountMenuOverview:
    async def read(session: AsyncSession) -> AccountMenuOverview:
        return AccountMenuOverview(
            config=await read_account_menu(session),
            defaults=default_menu(),
            groups=[
                GroupInfo(key=key, label=group.label, direct=key in DIRECT)
                for key, group in GROUPS.items()
            ],
            items=[
                ItemInfo(
                    key=key,
                    label=label,
                    short=short,
                    locked=key in LOCKED,
                    windowed=key in WINDOWED,
                )
                for key, (label, short) in ITEMS.items()
            ],
            notes=await _notes(session),
        )

    return await db.read(read)


_INSTALL_CARD = {"top": "em cima", "bottom": "embaixo", "off": "não aparece"}


def _summary(config: AccountMenu) -> str:
    """O que ficou escondido, pelo nome; o resto é ordem, cor e texto."""
    hidden = [
        *(GROUPS[group.key].label for group in config.groups if not group.visible),
        *(
            ITEMS[item.key][0]
            for group in config.groups
            for item in group.items
            if not item.visible
        ),
    ]
    shown = "Escondidos: " + ", ".join(hidden) if hidden else "Tudo à mostra"
    return f"{shown}. Convite para instalar: {_INSTALL_CARD[config.install_card]}"


@router.put("", dependencies=[auth.require_permission("configure")])
async def change(body: AccountMenu, request: Request, db: DatabaseDep) -> AccountMenu:
    async def write(session: AsyncSession) -> None:
        await save_account_menu(session, body)
        await log(
            session,
            "account_menu.change",
            detail=_summary(body),
            actor=request.state.admin,
        )

    await db.write(write)
    return body


@router.delete("", dependencies=[auth.require_permission("configure")], status_code=204)
async def restore(request: Request, db: DatabaseDep) -> None:
    async def write(session: AsyncSession) -> None:
        await reset_account_menu(session)
        await log(session, "account_menu.reset", actor=request.state.admin)

    await db.write(write)
