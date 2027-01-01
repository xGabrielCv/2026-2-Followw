"""Material compartilhado por matéria: provas, listas e resumos, anônimos.

O material é da matéria, não da turma: quem cursa com outro docente também vê, sabendo de qual
turma e docentes ele veio. Limites por aluno, por matéria e de espaço; só os últimos semestres
ficam guardados e os mais antigos são apagados sozinhos.
"""

import hashlib
import re
import unicodedata
import uuid
from functools import partial
from typing import Annotated, Literal

from anyio import CapacityLimiter, to_thread
from fastapi import HTTPException
from pydantic import BaseModel
from sqlalchemy import delete, func, insert, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from api import academic_calendar
from api.anonymous import owns, resource_key
from api.community_limits import CommunityLimits, read_limits
from api.db.context import set_context, use_context
from api.db.main import DatabaseDep, after_commit, after_rollback
from api.db.models import Classroom, Material, MaterialRejection, Subject
from api.db.search import contains_term
from api.inline import inline
from api.modules.community.quotas import MAX_DAILY_UPLOAD_ATTEMPTS
from api.modules.community.review_queue import (
    Held,
    discard,
    hold,
    hold_hours,
    pending,
    reject_personal_file,
)
from api.modules.materials import av, scanner
from api.modules.materials.requests import fulfill, reopen
from api.modules.materials.sanitize import EXTENSIONS, InvalidFile, sanitize, sniff
from api.modules.materials.text import extract
from api.schemas import SubjectReference
from api.storage import LocalStorage, material_storage

MaterialKind = Literal["prova", "lista", "resumo", "anotacao", "outro"]

MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_PER_SUBJECT = 30
MAX_SUBJECT_BYTES = 30 * 1024 * 1024
# O semestre atual e os cinco anteriores.
KEEP_SEMESTERS = 6
_SANITIZERS = CapacityLimiter(2)


class Limits(BaseModel):
    max_file_bytes: int = MAX_FILE_BYTES
    max_daily_upload_attempts: int = MAX_DAILY_UPLOAD_ATTEMPTS
    max_per_subject: int = MAX_PER_SUBJECT
    max_subject_bytes: int = MAX_SUBJECT_BYTES
    keep_semesters: int = KEEP_SEMESTERS


class Usage(BaseModel):
    files: int
    bytes: int
    mine: int


class MaterialItem(BaseModel):
    id: uuid.UUID
    title: str
    kind: MaterialKind
    semester: str
    classroom_number: str | None
    professors: list[str]
    filename: str
    mime: str
    size: int
    # Só mês e ano do envio.
    month: str
    mine: bool


class SubjectMaterials(BaseModel):
    subject: SubjectReference
    oldest_semester: str
    limits: Limits
    usage: Usage
    items: list[MaterialItem]


class SubjectWithMaterials(BaseModel):
    code: str
    name: str
    files: int


class MaterialUpload(BaseModel):
    title: str
    kind: MaterialKind
    semester: str
    classroom_number: str | None
    # Pedido de material que este envio atende (opcional).
    request_id: str | None = None


def total_cap(limits: CommunityLimits) -> int:
    """Espaço de todos os materiais juntos, como está no painel."""
    return limits.materials_total_gb * 1024**3


def oldest_semester() -> str:
    current = academic_calendar.current_regular_semester()
    return academic_calendar.shift_regular_semester(current, 1 - KEEP_SEMESTERS)


def _scope(code: str) -> str:
    return f"material:{code}"


def safe_filename(name: str, mime: str) -> str:
    """Nome para o download: sem pasta, sem caracteres estranhos e com a extensão do tipo real."""
    stem = re.split(r"[\\/]", name)[-1].rsplit(".", 1)[0]
    stem = unicodedata.normalize("NFKD", stem).encode("ascii", "ignore").decode()
    stem = re.sub(r"[^A-Za-z0-9 _-]+", "", stem).strip()[:60] or "material"
    return f"{stem}{EXTENSIONS[mime]}"


def _item(material: Material, author: str) -> MaterialItem:
    return MaterialItem(
        id=material.id,
        title=material.title,
        kind=material.kind,
        semester=material.semester,
        classroom_number=material.classroom_number,
        professors=material.professors,
        filename=material.filename,
        mime=material.mime,
        size=material.size,
        month=material.created_at.strftime("%Y-%m"),
        mine=owns(material.uploader_key, author, _scope(material.subject_code)),
    )


async def _subject(session: AsyncSession, code: str) -> Subject:
    subject = await session.get(Subject, code)
    if subject is None:
        raise HTTPException(404, "Matéria não encontrada.")
    return subject


async def _discard_edits(
    session: AsyncSession, code: str, material_id: uuid.UUID
) -> None:
    for row, item in await pending(session, "material", code):
        if row.action == "edit" and item["material_id"] == str(material_id):
            await discard(session, row)


async def purge_expired(session: AsyncSession, storage: LocalStorage) -> int:
    """Apaga os materiais de semestres que já saíram da janela guardada."""
    expired = list(
        await session.scalars(
            select(Material).where(Material.semester < oldest_semester())
        )
    )
    for material in expired:
        after_commit(session, partial(storage.delete, material.storage_key))
        await session.delete(material)
    await session.flush()
    return len(expired)


class MaterialService:
    def __init__(self, db: DatabaseDep) -> None:
        self._db = db
        self._storage = material_storage()

    async def _record_rejection(
        self,
        code: str,
        filename: str,
        data: bytes,
        mime: str | None,
        engine: str,
        reason_code: str,
        reason_detail: str,
    ) -> None:
        raw_ext = (
            ("." + filename.rsplit(".", 1)[-1].lower())
            if "." in filename.rsplit("/", 1)[-1].rsplit("\\", 1)[-1]
            else ""
        )
        safe_ext = re.sub(r"[^a-z0-9.]", "", raw_ext)[:16] or "sem-ext"
        digest_prefix = hashlib.sha256(data).hexdigest()[:16]

        async def record(session: AsyncSession) -> None:
            # Core INSERT sem RETURNING mantém a política SELECT restrita ao escopo admin.
            await session.execute(
                insert(MaterialRejection).values(
                    id=uuid.uuid4(),
                    subject_code=code,
                    detected_mime=(mime or "unknown")[:120],
                    file_ext=safe_ext,
                    engine=engine[:40],
                    reason_code=reason_code[:60],
                    reason_detail=reason_detail[:240],
                    sha256_prefix=digest_prefix,
                    size_bytes=len(data),
                )
            )

        with use_context(scope="materials_security"):
            await self._db.write(record)

    async def subjects(self, q: str | None) -> list[SubjectWithMaterials]:
        async def load(session: AsyncSession) -> list[SubjectWithMaterials]:
            query = (
                select(Subject.code, Subject.name, func.count(Material.id))
                .join(Material, Material.subject_code == Subject.code)
                .where(Material.semester >= oldest_semester())
                .group_by(Subject.code, Subject.name)
                .order_by(func.count(Material.id).desc(), Subject.name)
                .limit(100)
            )
            if q:
                query = query.where(
                    (Subject.code.contains(q.upper(), autoescape=True))
                    | contains_term(Subject.name, q)
                )
            rows = await session.execute(query)
            return [
                SubjectWithMaterials(code=code, name=name, files=files)
                for code, name, files in rows
            ]

        return await self._db.read(load)

    async def list(self, code: str, author: str) -> SubjectMaterials:
        async def load(session: AsyncSession) -> SubjectMaterials:
            subject = await _subject(session, code)
            oldest = oldest_semester()
            materials = list(
                await session.scalars(
                    select(Material)
                    .where(Material.subject_code == code, Material.semester >= oldest)
                    .order_by(Material.semester.desc(), Material.created_at.desc())
                )
            )
            items = [_item(material, author) for material in materials]
            return SubjectMaterials(
                subject=SubjectReference(code=subject.code, name=subject.name),
                oldest_semester=oldest,
                limits=await effective_limits(session),
                usage=Usage(
                    files=len(items),
                    bytes=sum(item.size for item in items),
                    mine=sum(item.mine for item in items),
                ),
                items=items,
            )

        return await self._db.read(load)

    async def upload(
        self,
        code: str,
        author: str,
        meta: MaterialUpload,
        filename: str,
        data: bytes,
    ) -> MaterialItem | Held:
        oldest = oldest_semester()
        newest = academic_calendar.shift_regular_semester(
            academic_calendar.current_regular_semester(), 1
        )
        if not oldest <= meta.semester <= newest:
            raise HTTPException(
                422, f"O semestre precisa estar entre {oldest} e {newest}."
            )
        if len(data) > MAX_FILE_BYTES:
            await self._record_rejection(
                code,
                filename,
                data,
                None,
                "size-guard",
                "file_too_large",
                "Arquivo maior que o teto máximo permitido.",
            )
            raise HTTPException(413, "Arquivo maior que 20 MB.")
        mime = sniff(data, filename)
        try:
            await to_thread.run_sync(scanner.scan_raw, data, mime, limiter=_SANITIZERS)
        except scanner.ScanRejected as error:
            await self._record_rejection(
                code,
                filename,
                data,
                mime,
                error.engine,
                error.reason_code,
                error.detail,
            )
            raise HTTPException(error.status_code, error.detail) from error
        if mime is None:
            await self._record_rejection(
                code,
                filename,
                data,
                None,
                "mime-sniff",
                "unsupported_mime",
                "Formato de arquivo não suportado.",
            )
            raise HTTPException(
                415,
                "Envie PDF, imagem (PNG, JPEG ou WebP), documento Office (DOCX, PPTX ou XLSX) ou texto (.txt).",
            )
        try:
            clean = await to_thread.run_sync(sanitize, data, mime, limiter=_SANITIZERS)
            await to_thread.run_sync(
                scanner.verify_clean, clean, mime, limiter=_SANITIZERS
            )
        except scanner.ScanRejected as error:
            await self._record_rejection(
                code,
                filename,
                data,
                mime,
                error.engine,
                error.reason_code,
                error.detail,
            )
            raise HTTPException(error.status_code, error.detail) from error
        except InvalidFile as error:
            await self._record_rejection(
                code,
                filename,
                data,
                mime,
                "sanitizer",
                "invalid_or_corrupted_file",
                str(error),
            )
            raise HTTPException(422, str(error)) from error
        if len(clean) > MAX_FILE_BYTES:
            raise HTTPException(413, "Arquivo maior que 20 MB.")
        try:
            # o enviado e o reconstruído: quem manda ameaça é recusado mesmo que a limpeza a tirasse
            await av.scan(data)
            await av.scan(clean)
        except HTTPException as error:
            if error.status_code == 422:
                await self._record_rejection(
                    code,
                    filename,
                    data,
                    mime,
                    "clamav",
                    "clamav_found",
                    str(error.detail),
                )
            raise
        digest = hashlib.sha256(clean).hexdigest()
        content_text = await to_thread.run_sync(
            extract, clean, mime, limiter=_SANITIZERS
        )
        key = resource_key(author)
        storage_key = uuid.uuid4().hex
        set_context(oldest_semester=oldest_semester())

        entered_session = False

        async def write(session: AsyncSession) -> MaterialItem | Held:
            nonlocal entered_session
            entered_session = True
            after_rollback(session, partial(self._storage.delete, storage_key))
            await _subject(session, code)
            raw_limits = await read_limits(session)
            configured = await effective_limits(session)
            if max(len(data), len(clean)) > configured.max_file_bytes:
                raise HTTPException(
                    413,
                    f"O limite atual por arquivo é {configured.max_file_bytes // 1024**2} MB.",
                )
            # A cota global precisa serializar envios até de matérias diferentes.
            await session.execute(
                text("SELECT pg_advisory_xact_lock(hashtext('materials:global'))")
            )
            await session.execute(
                text("SELECT pg_advisory_xact_lock(hashtext(:scope))"),
                {"scope": _scope(code)},
            )
            await purge_expired(session, self._storage)
            total_bytes = (
                await session.scalar(select(func.coalesce(func.sum(Material.size), 0)))
                or 0
            )
            # O que espera aprovação já ocupa disco e vaga na matéria.
            queued = await pending(session, "material")
            waiting = [(row, item) for row, item in queued if row.target_id == code]
            total_bytes += sum(row.size for row, _ in queued if row.action == "new")
            if total_bytes + len(clean) > total_cap(raw_limits):
                raise HTTPException(
                    409,
                    "Limite global de armazenamento de materiais atingido no momento.",
                )
            files, size, duplicate = (
                await session.execute(
                    select(
                        func.count(Material.id),
                        func.coalesce(func.sum(Material.size), 0),
                        func.count(Material.id).filter(Material.sha256 == digest),
                    ).where(Material.subject_code == code)
                )
            ).one()
            if duplicate:
                raise HTTPException(409, "Esse arquivo já foi enviado nesta matéria.")
            if any(item.get("sha256") == digest for _, item in waiting):
                raise HTTPException(409, "Esse arquivo já está em análise.")
            files += sum(row.action == "new" for row, _ in waiting)
            size += sum(row.size for row, _ in waiting if row.action == "new")
            if files >= configured.max_per_subject:
                raise HTTPException(
                    409,
                    f"A matéria já tem {configured.max_per_subject} arquivos, o limite.",
                )
            if size + len(clean) > configured.max_subject_bytes:
                raise HTTPException(
                    409, "A matéria não tem mais espaço dentro do limite atual."
                )
            professors: list[str] = []
            if meta.classroom_number:
                classroom = await session.scalar(
                    select(Classroom).where(
                        Classroom.subject_code == code,
                        Classroom.semester == meta.semester,
                        Classroom.number == meta.classroom_number,
                    )
                )
                if classroom is not None:
                    professors = [professor.name for professor in classroom.professors]
            hours = await hold_hours(
                session,
                "material",
                meta.title,
                filename,
                scan_only=(content_text[:4000],),
            )
            if hours:
                return await hold(
                    session,
                    "material",
                    meta.model_dump()
                    | {
                        "professors": professors,
                        "filename": safe_filename(filename, mime),
                        "mime": mime,
                        "sha256": digest,
                    },
                    hours=hours,
                    target_id=code,
                    owner_key=key,
                    storage_key=storage_key,
                    size=len(clean),
                )
            material = Material(
                subject_code=code,
                semester=meta.semester,
                classroom_number=meta.classroom_number,
                professors=professors,
                title=meta.title,
                kind=meta.kind,
                filename=safe_filename(filename, mime),
                mime=mime,
                size=len(clean),
                sha256=digest,
                storage_key=storage_key,
                uploader_key=key,
            )
            session.add(material)
            await session.flush()
            await fulfill(session, meta.request_id, code, material.id)
            await session.refresh(material)
            return _item(material, author)

        async def check_personal_file(session: AsyncSession) -> None:
            await reject_personal_file(session, content_text)

        await self._db.read(check_personal_file)
        await self._storage.save(storage_key, clean)
        try:
            return await self._db.write(write)
        except BaseException:
            # Se falhou antes mesmo de abrir sessão (ex.: pool cheio ou cancelamento), `after_rollback` não rodou.
            if not entered_session:
                await self._storage.delete(storage_key)
            raise

    async def download(
        self, code: str, material_id: uuid.UUID
    ) -> tuple[Material, bytes]:
        async def load(session: AsyncSession) -> Material | None:
            material = await session.get(Material, material_id)
            if (
                material is None
                or material.subject_code != code
                or material.semester < oldest_semester()
            ):
                return None
            return material

        material = await self._db.read(load)
        data = await self._storage.read(material.storage_key) if material else None
        if material is None or data is None:
            raise HTTPException(404, "Material não encontrado.")
        return material, data

    async def update(
        self,
        code: str,
        material_id: uuid.UUID,
        author: str,
        meta: MaterialUpload,
    ) -> MaterialItem | Held:
        oldest = oldest_semester()
        newest = academic_calendar.shift_regular_semester(
            academic_calendar.current_regular_semester(), 1
        )
        if not oldest <= meta.semester <= newest:
            raise HTTPException(
                422, f"O semestre precisa estar entre {oldest} e {newest}."
            )

        async def write(session: AsyncSession) -> MaterialItem | Held:
            material = await session.get(Material, material_id)
            if (
                material is None
                or material.subject_code != code
                or material.semester < oldest
                or not owns(material.uploader_key, author, _scope(code))
            ):
                raise HTTPException(404, "Material não encontrado.")
            professors: list[str] = []
            if meta.classroom_number:
                classroom = await session.scalar(
                    select(Classroom).where(
                        Classroom.subject_code == code,
                        Classroom.semester == meta.semester,
                        Classroom.number == meta.classroom_number,
                    )
                )
                if classroom is not None:
                    professors = [professor.name for professor in classroom.professors]
            hours = meta.title != material.title and await hold_hours(
                session, "material", meta.title
            )
            await _discard_edits(session, code, material_id)
            if hours:
                return await hold(
                    session,
                    "material",
                    meta.model_dump()
                    | {"professors": professors, "material_id": str(material_id)},
                    hours=hours,
                    action="edit",
                    target_id=code,
                    owner_key=material.uploader_key,
                )
            material.title = meta.title
            material.kind = meta.kind
            material.semester = meta.semester
            material.classroom_number = meta.classroom_number
            material.professors = professors
            await session.flush()
            await session.refresh(material)
            return _item(material, author)

        return await self._db.write(write)

    async def delete(self, code: str, material_id: uuid.UUID, author: str) -> None:
        async def write(session: AsyncSession) -> str:
            material = await session.get(Material, material_id)
            if (
                material is None
                or material.subject_code != code
                or not owns(material.uploader_key, author, _scope(code))
            ):
                raise HTTPException(404, "Material não encontrado.")
            await reopen(session, material_id)
            await session.delete(material)
            await _discard_edits(session, code, material_id)
            from api.modules.community.activity import record_deletion

            await record_deletion(session, "materials")
            return material.storage_key

        storage_key = await self._db.write(write)
        await self._storage.delete(storage_key)


async def delete_material(session: AsyncSession, material_id: uuid.UUID) -> bool:
    """Apaga pela moderação, com o arquivo."""
    material = await session.get(Material, material_id)
    if material is None:
        return False
    after_commit(session, partial(material_storage().delete, material.storage_key))
    await reopen(session, material_id)
    await session.execute(delete(Material).where(Material.id == material_id))
    await _discard_edits(session, material.subject_code, material_id)
    from api.modules.community.activity import record_deletion

    await record_deletion(session, "materials")
    return True


MaterialServiceDep = Annotated[MaterialService, inline(MaterialService)]


async def effective_limits(session: AsyncSession) -> Limits:
    configured = await read_limits(session)
    return Limits(
        max_file_bytes=min(MAX_FILE_BYTES, configured.materials_file_mb * 1024**2),
        max_daily_upload_attempts=min(
            MAX_DAILY_UPLOAD_ATTEMPTS, configured.upload_attempts_per_day
        ),
        max_per_subject=min(MAX_PER_SUBJECT, configured.materials_per_subject),
        max_subject_bytes=min(
            MAX_SUBJECT_BYTES, configured.materials_subject_mb * 1024**2
        ),
    )
