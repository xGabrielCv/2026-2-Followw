from io import BytesIO

import pytest
from PIL import Image
from pydantic import SecretStr
from pypdf import PdfReader, PdfWriter
from pypdf.actions import JavaScript
from sigaa_client import Credentials
from sqlalchemy import inspect, select

from api.core.config import settings
from api.db.models import (
    Classroom,
    ClassroomProfessor,
    Material,
    Professor,
    Subject,
    SystemText,
)
from api.modules.community.review_queue import SETTINGS_KEY, ModerationSettings
from api.modules.community.spam import SpamRules
from api.modules.materials import service as materials

ANA = Credentials(registration="251000000", password=SecretStr("senha123"))
BIA = Credentials(registration="252000000", password=SecretStr("senha456"))
URL = "/materials/FGA0030"


def _png(color=(200, 10, 10), size=(40, 30), exif=False) -> bytes:
    image = Image.new("RGB", size, color)
    output = BytesIO()
    if exif:
        data = Image.Exif()
        data[0x010F] = "Celular da Ana"  # fabricante
        image.save(output, format="JPEG", exif=data)
    else:
        image.save(output, format="PNG")
    return output.getvalue()


def _pdf(author="Ana Souza") -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.add_metadata({"/Author": author, "/Title": "Prova"})
    writer.add_open_action(JavaScript("app.alert('oi');"))
    output = BytesIO()
    writer.write(output)
    return output.getvalue()


@pytest.fixture
def materia(database, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "materials_dir", str(tmp_path))
    with database.begin() as session:
        session.add(Subject(code="FGA0030", name="ESTRUTURAS DE DADOS 2"))
        professor = Professor(name="MAURICIO SERRANO")
        turma = Classroom(subject_code="FGA0030", number="02", semester="2026.2")
        session.add_all([professor, turma])
        session.flush()
        session.add(
            ClassroomProfessor(classroom_id=turma.id, professor_id=professor.id)
        )
    return tmp_path


@pytest.fixture
def logado(client, cookies):
    client.cookies.update(cookies(refresh=ANA))
    return client


def _enviar(client, data, name="prova.png", **form):
    fields = {"title": "Prova 1", "kind": "prova", "semester": "2026.2", **form}
    return client.post(URL, files={"file": (name, data)}, data=fields)


def test_materiais_permite_leitura_e_exige_login_no_envio(client, materia):
    assert client.get(URL).status_code == 200
    assert _enviar(client, _png()).status_code == 401


def test_envia_imagem_sem_metadados_com_turma_e_docentes(logado, materia, database):
    response = _enviar(
        logado, _png(exif=True), name="../../foto da prova.jpg", classroom_number="02"
    )
    assert response.status_code == 201, response.text
    item = response.json()
    assert item["mime"] == "image/jpeg"
    # nome sem pasta nem caracteres estranhos, com a extensão do tipo real
    assert item["filename"] == "foto da prova.jpg"
    assert item["professors"] == ["MAURICIO SERRANO"]
    assert item["mine"] is True

    download = logado.get(f"{URL}/{item['id']}")
    assert download.status_code == 200
    assert download.headers["x-content-type-options"] == "nosniff"
    assert "attachment" in download.headers["content-disposition"]
    assert "sandbox" in download.headers["content-security-policy"]
    # o EXIF (aparelho, GPS) não sobrevive
    assert not Image.open(BytesIO(download.content)).getexif()

    listing = logado.get(URL).json()
    assert listing["usage"] == {"files": 1, "bytes": item["size"], "mine": 1}
    assert listing["oldest_semester"] == "2024.1"
    assert listing["limits"]["max_daily_upload_attempts"] == 10

    # nenhuma coluna guarda a matrícula ou o nome de quem enviou
    with database() as session:
        material = session.scalar(select(Material))
    assert "251000000" not in material.uploader_key
    assert {c.key for c in inspect(Material).columns} >= {"uploader_key"}
    assert not {"user_id", "registration", "author"} & {
        c.key for c in inspect(Material).columns
    }


def test_pdf_perde_autor_e_javascript(logado, materia):
    item = _enviar(logado, _pdf(), name="lista.pdf", kind="lista").json()
    content = logado.get(f"{URL}/{item['id']}").content
    reader = PdfReader(BytesIO(content))
    assert not (reader.metadata or {}).get("/Author")
    assert "/JavaScript" not in str(reader.trailer["/Root"])
    assert "/OpenAction" not in reader.trailer["/Root"]


@pytest.mark.parametrize(
    ("data", "status"),
    [
        (b"MZ\x90\x00 executavel", 415),
        (b"<html><script>alert(1)</script></html>", 415),
        (b"%PDF-1.7 quebrado", 422),
        (b"\x89PNG\r\n\x1a\n quebrado", 422),
    ],
)
def test_tipo_e_conteudo_invalidos(logado, materia, data, status):
    assert _enviar(logado, data, name="prova.png").status_code == status


def test_arquivo_grande_demais(logado, materia, monkeypatch):
    monkeypatch.setattr(materials, "MAX_FILE_BYTES", 100)
    monkeypatch.setattr("api.modules.materials.router.MAX_FILE_BYTES", 100)
    assert _enviar(logado, _png(size=(400, 400))).status_code == 413


def test_semestre_fora_da_janela_e_campos_invalidos(logado, materia):
    assert _enviar(logado, _png(), semester="2023.2").status_code == 422
    assert _enviar(logado, _png(), semester="2027.2").status_code == 422
    assert _enviar(logado, _png(), kind="meme").status_code == 422
    assert _enviar(logado, _png(), title="a").status_code == 422
    assert logado.get("/materials/XYZ0001").status_code == 404


def test_limites_por_materia_e_espaco(logado, materia, monkeypatch, cookies):
    monkeypatch.setattr(materials, "MAX_PER_SUBJECT", 3)
    assert _enviar(logado, _png((1, 1, 1))).status_code == 201
    # o mesmo arquivo de novo não entra
    assert _enviar(logado, _png((1, 1, 1))).status_code == 409
    assert _enviar(logado, _png((2, 2, 2))).status_code == 201

    logado.cookies.clear()
    logado.cookies.update(cookies(refresh=BIA))
    # outro aluno, noutro aparelho: a autoria vem do segredo do aparelho
    logado.headers["X-Followw-Author"] = "b" * 64
    assert _enviar(logado, _png((4, 4, 4))).status_code == 201
    cheia = _enviar(logado, _png((5, 5, 5)))
    assert cheia.status_code == 409
    assert "3 arquivos" in cheia.json()["detail"]

    monkeypatch.setattr(materials, "MAX_PER_SUBJECT", 50)
    monkeypatch.setattr(materials, "MAX_SUBJECT_BYTES", 10)
    assert "espaço" in _enviar(logado, _png((6, 6, 6))).json()["detail"]


def test_so_quem_enviou_apaga_e_o_arquivo_some(logado, materia, cookies):
    item = _enviar(logado, _png()).json()
    assert (
        len(list(materia.rglob("*.*")) + [f for f in materia.rglob("*") if f.is_file()])
        >= 1
    )

    logado.cookies.clear()
    logado.cookies.update(cookies(refresh=BIA))
    # outro aluno, noutro aparelho: a autoria vem do segredo do aparelho
    logado.headers["X-Followw-Author"] = "b" * 64
    assert logado.get(URL).json()["items"][0]["mine"] is False
    assert logado.delete(f"{URL}/{item['id']}").status_code == 404

    logado.cookies.clear()
    logado.cookies.update(cookies(refresh=ANA))
    logado.headers["X-Followw-Author"] = "a" * 64
    assert logado.delete(f"{URL}/{item['id']}").status_code == 204
    assert logado.get(f"{URL}/{item['id']}").status_code == 404
    assert not [f for f in materia.rglob("*") if f.is_file()]


def test_semestres_antigos_saem_sozinhos(logado, materia, database, hoje):
    from datetime import date

    antigo = _enviar(logado, _png((7, 7, 7)), semester="2024.1").json()
    _enviar(logado, _png((8, 8, 8)), semester="2026.2")
    # três anos depois, 2024.1 sai da janela dos 6 semestres
    hoje(date(2027, 3, 20))
    listing = logado.get(URL).json()
    assert [item["semester"] for item in listing["items"]] == ["2026.2"]
    assert logado.get(f"{URL}/{antigo['id']}").status_code == 404
    # o próximo envio apaga de vez, com o arquivo
    _enviar(logado, _png((9, 9, 9)), semester="2027.1")
    with database() as session:
        semesters = session.scalars(select(Material.semester)).all()
    assert "2024.1" not in semesters


def test_lista_materias_com_material(logado, materia):
    _enviar(logado, _png())
    assert logado.get("/materials", params={"q": "estruturas"}).json() == [
        {"code": "FGA0030", "name": "ESTRUTURAS DE DADOS 2", "files": 1}
    ]
    assert logado.get("/materials", params={"q": "calculo"}).json() == []


def test_visitante_baixa_material_mas_nao_pode_apagar(logado, materia):
    uploaded = _enviar(logado, _png()).json()
    logado.cookies.clear()
    assert logado.get("/materials").status_code == 200
    assert logado.get(URL).json()["items"][0]["id"] == uploaded["id"]
    assert logado.get(f"{URL}/{uploaded['id']}").content.startswith(b"\x89PNG")
    assert logado.delete(f"{URL}/{uploaded['id']}").status_code == 401


def test_rollback_de_envio_nao_apaga_arquivo_antigo(logado, materia, database, hoje):
    from datetime import date

    old = _enviar(logado, _png((7, 7, 7)), semester="2024.1").json()
    assert _enviar(logado, _png((8, 8, 8)), semester="2026.2").status_code == 201
    with database() as session:
        row = session.get(Material, old["id"])
        key = row.storage_key
    path = materia / key[:2] / key
    encrypted = path.read_bytes()
    hoje(date(2027, 3, 20))
    # A limpeza executa antes de detectar a duplicata; o rollback precisa manter o arquivo.
    assert _enviar(logado, _png((8, 8, 8)), semester="2027.1").status_code == 409
    assert path.read_bytes() == encrypted
    with database() as session:
        assert session.get(Material, old["id"]) is not None


async def test_rollback_de_moderacao_preserva_arquivo(logado, materia, database):
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import NullPool

    from api.db.context import set_context
    from api.db.main import Database
    from api.modules.materials.service import delete_material

    uploaded = _enviar(logado, _png()).json()
    with database() as session:
        material = session.get(Material, uploaded["id"])
        key, material_id = material.storage_key, material.id
    path = materia / key[:2] / key
    encrypted = path.read_bytes()
    set_context(scope="admin")

    async def reject(session):
        assert await delete_material(session, material_id)
        raise ValueError("Rejeição sintética depois da exclusão")

    engine = create_async_engine(
        database.kw["bind"].url.set(drivername="postgresql+asyncpg"), poolclass=NullPool
    )
    try:
        with pytest.raises(ValueError):
            await Database(async_sessionmaker(engine)).write(reject)
    finally:
        await engine.dispose()
    assert path.read_bytes() == encrypted
    with database() as session:
        assert session.get(Material, material_id) is not None


def _office(main="word/document.xml", extra=None):
    import zipfile

    saida = BytesIO()
    with zipfile.ZipFile(saida, "w", zipfile.ZIP_DEFLATED) as arquivo:
        arquivo.writestr(
            "[Content_Types].xml",
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
        )
        arquivo.writestr("docProps/core.xml", "<c><creator>Fulana</creator></c>")
        arquivo.writestr(main, "<a>conteudo</a>")
        for nome, dados in (extra or {}).items():
            arquivo.writestr(nome, dados)
    return saida.getvalue()


def test_envia_docx_e_texto_e_baixa_como_anexo_sem_metadados(logado, materia):
    docx = _enviar(logado, _office(), name="resumo.docx", kind="resumo")
    assert docx.status_code == 201, docx.text
    assert docx.json()["mime"].endswith("wordprocessingml.document")
    assert docx.json()["filename"].endswith(".docx")
    texto = _enviar(logado, b"linha 1\r\nlinha 2", name="notas.txt", title="Anotações")
    assert texto.status_code == 201, texto.text
    assert texto.json()["mime"] == "text/plain"
    baixado = logado.get(f"{URL}/{texto.json()['id']}")
    assert baixado.content == b"linha 1\nlinha 2"
    assert baixado.headers["content-disposition"].startswith("attachment")
    assert baixado.headers["x-content-type-options"] == "nosniff"
    pacote = logado.get(f"{URL}/{docx.json()['id']}").content
    import zipfile

    with zipfile.ZipFile(BytesIO(pacote)) as arquivo:
        assert b"Fulana" not in arquivo.read("docProps/core.xml")
        assert b"conteudo" in arquivo.read("word/document.xml")


@pytest.mark.parametrize(
    "extra",
    [
        {"word/vbaProject.bin": b"x"},
        {"word/embeddings/oleObject1.bin": b"x"},
        {"word/activeX/activeX1.xml": "<a/>"},
    ],
)
def test_docx_com_macro_ou_objeto_embutido_e_recusado(logado, materia, extra):
    resposta = _enviar(logado, _office(extra=extra), name="macro.docx")
    assert resposta.status_code == 422
    assert "macros" in resposta.json()["detail"]


def test_zip_comum_e_texto_sem_extensao_txt_continuam_recusados(logado, materia):
    import zipfile

    saida = BytesIO()
    with zipfile.ZipFile(saida, "w") as arquivo:
        arquivo.writestr("a.txt", "x")
    assert _enviar(logado, saida.getvalue(), name="coisa.zip").status_code == 415
    assert _enviar(logado, b"so texto", name="notas.md").status_code == 415


def test_pdf_com_arquivos_embutidos_ou_launch_e_recusado(logado, materia):
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.add_attachment("payload.txt", b"conteudo oculto")
    saida = BytesIO()
    writer.write(saida)
    resposta = _enviar(logado, saida.getvalue(), name="embutido.pdf")
    assert resposta.status_code == 422


def test_clamav_configurado_rejeita_arquivo_infectado_e_permite_limpo(
    logado, materia, monkeypatch
):
    from api.modules.materials import av

    monkeypatch.setattr(settings, "clamav_host", "127.0.0.1")

    def _fake_conn(reply: bytes):
        class _Reader:
            async def readuntil(self, _sep):
                return reply

        class _Writer:
            def write(self, _data):
                pass

            async def drain(self):
                pass

            def close(self):
                pass

        async def _open(_host, _port):
            return _Reader(), _Writer()

        return _open

    monkeypatch.setattr(
        av.asyncio,
        "open_connection",
        _fake_conn(b"stream: Eicar-Test-Signature FOUND\x00"),
    )
    infectado = _enviar(logado, _png(), name="eicar.png")
    assert infectado.status_code == 422

    monkeypatch.setattr(av.asyncio, "open_connection", _fake_conn(b"stream: OK\x00"))
    limpo = _enviar(logado, _png(), name="limpo.png")
    assert limpo.status_code == 201


def test_envio_com_eicar_e_recusado_e_registrado_sem_pii_no_admin(
    logado, materia, database
):
    from api.db.models import MaterialRejection

    eicar = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
    recusado = _enviar(logado, eicar, name="Gabriel_251000000_prova.txt")
    assert recusado.status_code == 422
    assert "EICAR" in recusado.json()["detail"]

    with database() as session:
        rows = list(session.scalars(select(MaterialRejection)))
    assert len(rows) == 1
    row = rows[0]
    assert row.subject_code == "FGA0030"
    assert row.engine == "yara-x"
    assert row.reason_code == "eicar_signature"
    # Só a extensão entra; o nome original do estudante nunca é salvo.
    assert row.file_ext == ".txt"
    assert "Gabriel" not in row.reason_detail
    assert "251000000" not in row.reason_detail


def test_limites_editados_refletem_imediato_e_mudam_versao_config(
    client, logado, materia, database
):
    from api.community_limits import KEY, CommunityLimits

    v_antes = client.get("/public/config/version").json()["parts"]["config"]
    with database.begin() as session:
        session.add(
            SystemText(
                key=KEY,
                value=CommunityLimits(materials_per_subject=3).model_dump_json(),
            )
        )
    v_depois = client.get("/public/config/version").json()["parts"]["config"]
    assert v_depois != v_antes
    listing = logado.get(URL).json()
    assert listing["limits"]["max_per_subject"] == 3


def test_limite_global_recusa_novo_envio_preserva_material_e_exibe_mensagem(
    logado, materia, monkeypatch
):
    primeiro = _enviar(logado, _png()).json()
    monkeypatch.setattr(materials, "total_cap", lambda _: primeiro["size"])
    resposta = _enviar(logado, _png(color=(5, 6, 7)))
    assert resposta.status_code == 409
    assert "global" in resposta.json()["detail"]
    assert logado.get(URL).json()["usage"]["files"] == 1
    assert logado.get(f"{URL}/{primeiro['id']}").status_code == 200


def test_envios_simultaneos_em_materias_distintas_respeitam_cota_global(
    logado, materia, database, monkeypatch
):
    import asyncio
    from concurrent.futures import ThreadPoolExecutor

    from sqlalchemy.ext.asyncio import AsyncSession

    from api.modules.materials.sanitize import sanitize

    with database.begin() as session:
        session.add(Subject(code="HIS0001", name="HISTÓRIA"))
    images = [_png((8, 8, 8)), _png((9, 9, 9))]
    cap = max(len(sanitize(image, "image/png")) for image in images) * 3 // 2
    monkeypatch.setattr(materials, "total_cap", lambda _: cap)
    original = AsyncSession.execute

    async def delayed(session, statement, *args, **kwargs):
        result = await original(session, statement, *args, **kwargs)
        if "sum(materials.size)" in str(statement):
            await asyncio.sleep(0.15)
        return result

    monkeypatch.setattr(AsyncSession, "execute", delayed)

    def upload(code, image):
        return logado.post(
            f"/materials/{code}",
            files={"file": ("teste.png", image)},
            data={
                "title": "Material sintético",
                "kind": "resumo",
                "semester": "2026.2",
            },
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(
            pool.map(
                lambda pair: upload(*pair),
                zip(["FGA0030", "HIS0001"], images, strict=True),
            )
        )
    assert sorted(result.status_code for result in results) == [201, 409]
    rejected = next(result for result in results if result.status_code == 409)
    assert "global" in rejected.json()["detail"]
    with database() as session:
        assert sum(item.size for item in session.scalars(select(Material))) <= cap


def test_clamav_indisponivel_nao_libera_upload_sem_verificacao(
    logado, materia, monkeypatch
):
    from api.modules.materials import av

    monkeypatch.setattr(settings, "clamav_host", "127.0.0.1")

    async def unavailable(*_args):
        raise OSError("Daemon de teste indisponível")

    monkeypatch.setattr(av.asyncio, "open_connection", unavailable)
    response = _enviar(logado, _png())
    assert response.status_code == 503
    assert logado.get(URL).json()["usage"]["files"] == 0


def test_so_quem_enviou_pode_editar_metadados_do_material(logado, materia, cookies):
    enviado = _enviar(logado, _png(), name="prova1.png").json()
    assert enviado["title"] == "Prova 1"
    assert enviado["professors"] == []

    # Outro aluno (outra chave anônima) não consegue editar
    logado.cookies.clear()
    logado.cookies.update(cookies(refresh=BIA))
    logado.headers["X-Followw-Author"] = "b" * 64
    negado = logado.patch(
        f"{URL}/{enviado['id']}",
        json={
            "title": "Tentativa alheia",
            "kind": "resumo",
            "semester": "2026.2",
            "classroom_number": "02",
        },
    )
    assert negado.status_code == 404

    # O autor edita título, tipo e vincula à turma 02 (puxando docentes do catálogo)
    logado.cookies.clear()
    logado.cookies.update(cookies(refresh=ANA))
    logado.headers["X-Followw-Author"] = "a" * 64
    invalido = logado.patch(
        f"{URL}/{enviado['id']}",
        json={
            "title": "Prova 1 corrigida",
            "kind": "lista",
            "semester": "2020.1",
            "classroom_number": None,
        },
    )
    assert invalido.status_code == 422

    editado = logado.patch(
        f"{URL}/{enviado['id']}",
        json={
            "title": "Prova 1 corrigida",
            "kind": "lista",
            "semester": "2026.2",
            "classroom_number": "02",
        },
    )
    assert editado.status_code == 200, editado.text
    corpo = editado.json()
    assert corpo["title"] == "Prova 1 corrigida"
    assert corpo["kind"] == "lista"
    assert corpo["classroom_number"] == "02"
    assert corpo["professors"] == ["MAURICIO SERRANO"]
    # O arquivo original permanece intacto
    assert logado.get(f"{URL}/{enviado['id']}").content.startswith(b"\x89PNG")


def test_pedido_de_material_so_aceita_escolhas_da_lista(logado, materia):
    pedidos = f"{URL}/requests"
    lista = logado.get(pedidos).json()
    assert lista["items"] == [] and lista["professors"] == ["MAURICIO SERRANO"]
    assert logado.post(pedidos, json={"kind": "texto livre"}).status_code == 422
    # docente que não deu a matéria e semestre fora da janela são recusados
    assert (
        logado.post(pedidos, json={"kind": "prova1", "professor": "FULANO"}).status_code
        == 422
    )
    assert (
        logado.post(pedidos, json={"kind": "prova1", "semester": "1999.1"}).status_code
        == 422
    )
    ok = logado.post(
        pedidos,
        json={"kind": "prova1", "semester": "2026.2", "professor": "MAURICIO SERRANO"},
    )
    assert ok.status_code == 201, ok.text
    assert ok.json()["mine"] and ok.json()["status"] == "open"
    # repetir o mesmo pedido aberto não duplica
    repetido = logado.post(
        pedidos,
        json={"kind": "prova1", "semester": "2026.2", "professor": "MAURICIO SERRANO"},
    )
    assert repetido.status_code == 409


def test_pedido_vira_atendido_quando_alguem_envia_o_material(
    logado, materia, cookies, database
):
    pedidos = f"{URL}/requests"
    pedido = logado.post(pedidos, json={"kind": "lista"}).json()
    # outra pessoa envia o material apontando para o pedido
    logado.cookies.clear()
    logado.cookies.update(cookies(refresh=BIA))
    logado.headers["X-Followw-Author"] = "b" * 64
    enviado = _enviar(logado, _png(), kind="lista", request_id=pedido["id"])
    assert enviado.status_code == 201, enviado.text
    item = logado.get(pedidos).json()["items"][0]
    assert item["status"] == "fulfilled"
    assert logado.get(f"{URL.rsplit('/', 1)[0]}/requests").json() == []
    atendidos = logado.get(f"{URL.rsplit('/', 1)[0]}/requests?status=fulfilled").json()
    assert [row["subject"]["code"] for row in atendidos] == ["FGA0030"]
    assert item["material_id"] == enviado.json()["id"]
    assert item["mine"] is False
    # o pedido atendido some de quem pediu só quando passa o prazo; quem não pediu não fecha
    assert logado.delete(f"{pedidos}/{pedido['id']}").status_code == 404
    # sem o material, o pedido volta à lista de abertos
    assert logado.delete(f"{URL}/{enviado.json()['id']}").status_code == 204
    item = logado.get(pedidos).json()["items"][0]
    assert (item["status"], item["material_id"]) == ("open", None)
    assert len(logado.get(f"{URL.rsplit('/', 1)[0]}/requests").json()) == 1


async def test_moderacao_que_apaga_o_material_reabre_o_pedido(
    logado, materia, database
):
    from uuid import UUID

    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import NullPool

    from api.db.context import set_context
    from api.db.main import Database
    from api.modules.materials.service import delete_material

    pedidos = f"{URL}/requests"
    pedido = logado.post(pedidos, json={"kind": "lista"}).json()
    enviado = _enviar(logado, _png(), kind="lista", request_id=pedido["id"]).json()

    set_context(scope="admin")
    engine = create_async_engine(
        database.kw["bind"].url.set(drivername="postgresql+asyncpg"), poolclass=NullPool
    )
    try:
        assert await Database(async_sessionmaker(engine)).write(
            lambda session: delete_material(session, UUID(enviado["id"]))
        )
    finally:
        await engine.dispose()
    assert logado.get(pedidos).json()["items"][0]["status"] == "open"


def test_so_quem_pediu_fecha_o_pedido(logado, materia, cookies):
    pedidos = f"{URL}/requests"
    primeiro = logado.post(pedidos, json={"kind": "prova1"}).json()
    dono = logado.headers["X-Followw-Author"]
    logado.headers["X-Followw-Author"] = "e" * 64
    assert logado.delete(f"{pedidos}/{primeiro['id']}").status_code == 404
    logado.headers["X-Followw-Author"] = dono
    assert logado.delete(f"{pedidos}/{primeiro['id']}").status_code == 204
    assert logado.get(pedidos).json()["items"] == []


def test_semestre_do_pedido_nao_vira_campo_de_texto_livre(logado, materia):
    for semestre in ("2026.2 me chama 61 99999-0000", "2026.3", "2026.2\n"):
        resposta = logado.post(
            f"{URL}/requests", json={"kind": "prova1", "semester": semestre}
        )
        assert resposta.status_code == 422, semestre


def test_pedido_de_outra_atividade_exige_texto_e_barra_dado_pessoal(logado, materia):
    pedidos = f"{URL}/requests"
    # sem texto, "outra atividade" não vale; texto em outro tipo também não
    assert logado.post(pedidos, json={"kind": "outro"}).status_code == 422
    assert (
        logado.post(pedidos, json={"kind": "prova1", "detail": "algo"}).status_code
        == 422
    )
    # CPF, link e contato são recusados
    cpf = logado.post(
        pedidos, json={"kind": "outro", "detail": "meu cpf 123.456.789-09"}
    )
    assert cpf.status_code == 422 and "personal_data" in cpf.json()
    assert (
        logado.post(
            pedidos, json={"kind": "outro", "detail": "veja www.exemplo.com"}
        ).status_code
        == 422
    )
    ok = logado.post(
        pedidos,
        json={
            "kind": "outro",
            "detail": "Seminário do módulo 3",
            "resolved": "em_branco",
            "need": "prova",
        },
    )
    assert ok.status_code == 201, ok.text
    item = ok.json()
    assert item["detail"] == "Seminário do módulo 3"
    assert (item["resolved"], item["need"]) == ("em_branco", "prova")
    # o mesmo texto não duplica o pedido
    assert (
        logado.post(
            pedidos,
            json={
                "kind": "outro",
                "detail": "seminário do módulo 3",
                "resolved": "em_branco",
            },
        ).status_code
        == 409
    )


def test_pedidos_urgentes_vem_primeiro_e_podem_ser_denunciados(logado, materia, client):
    pedidos = f"{URL}/requests"
    logado.post(pedidos, json={"kind": "lista"})
    urgente = logado.post(pedidos, json={"kind": "prova1", "need": "prova"}).json()
    ordem = [row["kind"] for row in logado.get(pedidos).json()["items"]]
    assert ordem == ["prova1", "lista"]
    logado.cookies.clear()
    denuncia = logado.post(
        "/reports",
        json={
            "target_type": "material_request",
            "target_id": urgente["id"],
            "reason": "spam",
        },
    )
    assert denuncia.status_code == 201, denuncia.text


def test_pedidos_desligados_no_painel_somem_e_nao_aceitam_atendimento(
    logado, materia, database
):
    from api.db.models import SystemFlag

    pedidos = f"{URL}/requests"
    pedido = logado.post(pedidos, json={"kind": "lista"}).json()
    with database.begin() as session:
        session.add(SystemFlag(key="material_requests", enabled=False))
    # a configuração pública avisa o app para esconder a aba
    assert logado.get("/public/config").json()["flags"]["material_requests"] is False
    assert logado.get(pedidos).status_code == 503
    assert logado.get("/materials/requests").status_code == 503
    assert logado.post(pedidos, json={"kind": "resumo"}).status_code == 503
    atender = logado.post(
        URL,
        data={
            "title": "Lista resolvida",
            "kind": "lista",
            "semester": "2026.2",
            "request_id": pedido["id"],
        },
        files={"file": ("lista.png", _png(), "image/png")},
    )
    assert atender.status_code == 503
    # o envio comum de material continua funcionando
    comum = logado.post(
        URL,
        data={"title": "Lista avulsa", "kind": "lista", "semester": "2026.2"},
        files={"file": ("lista.png", _png(), "image/png")},
    )
    assert comum.status_code == 201, comum.text


def test_pedido_com_texto_funciona_com_o_filtro_de_spam_em_recusar(
    logado, materia, database
):
    pedidos = f"{URL}/requests"
    regras = ModerationSettings(spam=SpamRules(mode="block", blocked_domains=["x.com"]))
    with database() as session:
        session.merge(SystemText(key=SETTINGS_KEY, value=regras.model_dump_json()))
        session.commit()
    pedido = {"kind": "outro", "detail": "roteiro do laboratório de circuitos"}
    aceito = logado.post(pedidos, json=pedido)
    assert aceito.status_code == 201, aceito.text
