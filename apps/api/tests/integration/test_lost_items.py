import json
from datetime import date, timedelta
from io import BytesIO

from PIL import Image, PngImagePlugin

from api.db.main import Database
from api.modules.lost_items.retention import months_after, purge

from . import test_admin_security as admin

owner, roles = admin.owner, admin.roles

import pytest
from sqlalchemy import text

from api.academic_calendar import today
from api.modules.community.permissions import issue_permission

PATH = "/lost-items"


def notice(**changes):
    return {
        "item": "Garrafa",
        "color": "Azul",
        "place": "Biblioteca",
        "campus": "darcy",
        "day": today().isoformat(),
        "kind": "found",
        "handoff": "portaria",
        "confirmed": True,
    } | changes


def headers(path=PATH, key="b"):
    return {
        "X-Followw-Author": key * 64,
        "X-Followw-Permit": issue_permission(
            "POST" if path == PATH else "DELETE", path
        ),
    }


def test_visitante_consulta_sem_publicar_e_so_autor_remove(client, database):
    assert (
        client.post(
            PATH, json=notice(), headers={"X-Followw-Author": "b" * 64}
        ).status_code
        == 401
    )
    permit = headers()
    result = client.post(PATH, json=notice(), headers=permit)
    assert result.status_code == 201, result.text
    assert client.post(PATH, json=notice(), headers=permit).status_code == 403
    row = result.json()
    assert not ({"confirmed", "privacy_confirmed", "author_key"} & row.keys())
    assert row["status"] == "open"
    assert result.headers["X-Created-Id"] == row["id"]
    with database.begin() as session:
        encrypted, verifier = session.execute(
            text("select details, author_key from lost_items")
        ).one()
        assert "Garrafa" not in str(encrypted)
        assert verifier != "b" * 64
    assert client.get(PATH, params={"kind": "lost"}).json()["items"] == []
    assert client.get(PATH, params={"campus": "gama"}).json()["items"] == []
    assert client.get(PATH, params={"campus": "darcy", "kind": "found"}).json()[
        "items"
    ] == [row]
    path = f"{PATH}/{row['id']}"
    assert client.delete(path, headers=headers(path, "c")).status_code == 404
    assert client.delete(path, headers=headers(path)).status_code == 204
    assert client.get(PATH).json()["items"] == []


@pytest.mark.parametrize(
    "changes",
    [
        {"item": "Nome livre"},
        {"contact": "email"},
        {"photo": "x"},
        {"confirmed": False},
        {"handoff": None},
        {"campus": "gama", "handoff": "central"},
        {"kind": "lost"},
    ],
)
def test_recusa_dados_livres_e_destino_invalido(client, changes):
    assert (
        client.post(PATH, json=notice(**changes), headers=headers()).status_code == 422
    )


def test_aviso_perdido_expira_e_respeita_cartao_oculto(client, database):
    from api.db.models import SystemFlag

    for offset in (-30, 1):
        assert (
            client.post(
                PATH,
                json=notice(day=(today() + timedelta(days=offset)).isoformat()),
                headers=headers(),
            ).status_code
            == 422
        )
    body = notice(kind="lost", handoff=None)
    assert client.post(PATH, json=body, headers=headers()).status_code == 201
    with database.begin() as session:
        session.execute(
            text("update lost_items set archive_on = :day"),
            {"day": today() - timedelta(days=35)},
        )
    assert client.get(PATH).json()["items"] == []
    assert client.post(PATH, json=body, headers=headers()).status_code == 201
    with database.begin() as session:
        assert session.scalar(text("select count(*) from lost_items")) == 2
        session.add(SystemFlag(key="menu.achados", enabled=False))
    assert client.get(PATH).status_code == 404
    assert client.post(PATH, json=body, headers=headers()).status_code == 404


def test_rls_exige_operacao_autoria_e_id_do_aviso(client, postgres):
    from api.anonymous import resource_key

    from .test_rls import as_app

    published = client.post(PATH, json=notice(), headers=headers()).json()
    context = {
        "scope": "community_write",
        "author_key": resource_key("b" * 64),
        "community_operation": "lost-items_delete",
        "lost_item": published["id"],
    }
    for mismatch in [
        {"scope": "public"},
        {"author_key": resource_key("a" * 64)},
        {"lost_item": ""},
        {"community_operation": "forum_delete"},
        {},
    ]:
        with postgres.begin() as conn:
            as_app(conn, **(context | mismatch))
            assert conn.execute(text("DELETE FROM lost_items")).rowcount == (
                0 if mismatch else 1
            )


def test_arquiva_por_inatividade_sem_prorrogar_o_ano(client, database):
    assert months_after(date(2024, 2, 29), 12) == date(2025, 2, 28)
    assert months_after(date(2025, 8, 31), 6) == date(2026, 2, 28)
    original = client.post(PATH, json=notice(), headers=headers()).json()
    assert original["archive_on"] == months_after(today(), 3).isoformat()
    assert original["expires_on"] == months_after(today(), 6).isoformat()
    path = PATH + "/" + original["id"]

    def change(action, key="b"):
        return client.patch(
            path,
            json={"action": action},
            headers={
                "X-Followw-Author": key * 64,
                "X-Followw-Permit": issue_permission("PATCH", path),
            },
        )

    assert change("close", "c").status_code == 404
    with database.begin() as session:
        session.execute(text("update lost_items set archive_on=:d"), {"d": today()})
    assert not client.get(PATH).json()["items"]
    assert client.get(PATH + "?archived=true").json()["items"][0]["archived"]
    for action, status in [
        ("renew", "open"),
        ("resolve", "resolved"),
        ("renew", "open"),
        ("close", "closed"),
    ]:
        result = change(action).json()
        assert result["status"] == status
        assert result["expires_on"] == original["expires_on"]
        assert result["archived"] == (status != "open")


@pytest.mark.parametrize(
    "value",
    [
        "99999-1234",
        "texto@exemplo.com",
        "CPF 123",
        "nome do aluno",
        "https://teste.org",
        "123.456.789-10",
    ],
)
def test_bloqueia_identificadores_nas_opcoes_livres(client, value):
    body = notice(other_place=value, place="Outro local", privacy_confirmed=True)
    assert client.post(PATH, json=body, headers=headers()).status_code == 422


def test_personalizado_exige_confirmacao(client):
    body = notice(
        item="Outro objeto",
        other_item="Tripé",
        campus="other",
        other_campus="Fazenda",
        color="Outra",
        other_color="Cobre",
        place="Outro local",
        other_place="Ginásio",
    )
    assert client.post(PATH, json=body, headers=headers()).status_code == 422
    response = client.post(
        PATH, json={**body, "privacy_confirmed": True}, headers=headers()
    )
    assert response.status_code == 201
    assert response.json()["other_item"] == "Tripé"


def png():
    output = BytesIO()
    meta = PngImagePlugin.PngInfo()
    meta.add_text("Author", "EXEMPLO_REMOVER")
    Image.new("RGB", (32, 32), "blue").save(output, format="PNG", pnginfo=meta)
    return output.getvalue()


def upload(client, files, confirmed=True, ext="png", mime="image/png"):
    path = PATH + "/photos"
    return client.post(
        path,
        data={"metadata": json.dumps(notice(privacy_confirmed=confirmed))},
        files=[("photos", ("foto." + ext, file, mime)) for file in files],
        headers={
            "X-Followw-Author": "b" * 64,
            "X-Followw-Permit": issue_permission("POST", path),
        },
    )


async def test_fotos_cifradas_sem_metadados_expiram_em_cascata(
    client, database, async_database
):
    assert upload(client, [png()], False).status_code == 422
    assert upload(client, [b"arquivo falso"]).status_code == 415
    assert upload(client, [png()] * 5).status_code == 413
    created = upload(client, [png()] * 4)
    assert created.status_code == 201, created.text
    row = created.json()
    assert row["photo_count"] == 4
    photo = PATH + "/" + row["id"] + "/photos/4"
    response = client.get(photo)
    assert response.status_code == 200
    assert b"EXEMPLO_REMOVER" not in response.content
    assert Image.open(BytesIO(response.content)).format == "PNG"
    with database.begin() as session:
        assert not session.scalar(
            text("select content from lost_photos limit 1")
        ).startswith("iVBOR")
        session.execute(text("update lost_items set expires_on=DATE '2000-01-01'"))
    assert client.get(photo).status_code == 404
    await purge(Database(async_database))
    with database.begin() as session:
        assert session.scalar(text("select count(*) from lost_photos")) == 0
        assert session.scalar(text("select count(*) from lost_items")) == 0


def test_limites_e_denuncia_no_painel(owner, client):
    config = client.get("/admin/api/limits", headers=admin.HEADERS).json()
    assert (
        client.put(
            "/admin/api/limits",
            json={**config, "lost_photos": 1, "lost_total_mb": 1},
            headers=admin.HEADERS,
        ).status_code
        == 200
    )
    assert client.get(PATH + "/limits").json() == {"count": 1, "total_mb": 1}
    assert upload(client, [png(), png()]).status_code == 413
    assert upload(client, [bytes(1024**2 + 1)]).status_code == 413
    row = upload(client, [png()]).json()
    assert (
        client.post(
            "/reports",
            json={
                "target_type": "notice",
                "target_id": row["id"],
                "reason": "dados_pessoais",
                "message": "texto livre",
            },
        ).status_code
        == 422
    )
    report = client.post(
        "/reports",
        json={
            "target_type": "notice",
            "target_id": row["id"],
            "reason": "dados_pessoais",
        },
    )
    assert report.status_code == 201
    result = client.get(
        "/admin/api/reports?target=notice", headers=admin.HEADERS
    ).json()["items"][0]
    assert "Garrafa" in result["preview"]
    assert result["photos"] == 1
    decision = client.post(
        "/admin/api/reports/" + result["id"],
        json={"action": "accept", "reason": "Exposição indevida"},
        headers=admin.HEADERS,
    )
    assert decision.status_code == 204
    assert not client.get(PATH).json()["items"]


def test_limpeza_manual_preserva_os_avisos_e_as_imagens_recentes(client, owner):
    first = upload(client, [png(), png()]).json()
    last = upload(client, [png()]).json()
    admin_path = "/admin/api/limits/notice-photos"
    detail = "/admin/api/content/notice/" + first["id"]
    assert (
        client.get(detail + "/photos/2", headers=admin.HEADERS)
        .json()["png"]
        .startswith("iVBOR")
    )
    assert client.get(admin_path, headers=admin.HEADERS).json()["photos"] == 3
    result = client.post(
        admin_path + "/cleanup", json={"count": 1}, headers=admin.HEADERS
    )
    assert result.json() == {"removed": 1}
    assert client.get(detail, headers=admin.HEADERS).json()["photo_count"] == 1
    rows = client.get(PATH).json()["items"]
    assert rows[0]["id"] == last["id"] and not rows[0]["photos_removed"]
    assert rows[1]["photos_removed"] and rows[1]["photo_count"] == 1
    assert client.get(PATH + "/" + first["id"] + "/photos/1").status_code == 200
    assert client.get(PATH + "/" + first["id"] + "/photos/2").status_code == 404


def test_rotacao_automatica_na_publicacao_preserva_o_texto(client, monkeypatch):
    from api.modules.lost_items import router
    from api.modules.lost_items.storage import trim, usage

    old = upload(client, [png()]).json()

    async def limite_reduzido(session, *, budget):
        assert budget == 5 * 1024**3
        used = await usage(session)
        return await trim(session, budget=used["used_bytes"] - 1)

    monkeypatch.setattr(router, "trim", limite_reduzido)
    assert upload(client, [png()]).status_code == 201
    recent, previous = client.get(PATH).json()["items"]
    assert (
        previous["id"] == old["id"]
        and previous["photos_removed"]
        and previous["photo_count"] == 0
    )
    assert recent["photo_count"] == 1 and not recent["photos_removed"]


def test_recusa_ameaca_e_indisponibilidade_do_antivirus(client, monkeypatch):
    from fastapi import HTTPException

    from api.modules.materials import av

    async def reject(data):
        raise HTTPException(status_code=status)

    monkeypatch.setattr(av, "scan", reject)
    for status in (422, 503):
        assert upload(client, [png()]).status_code == status
    assert client.get(PATH).json()["items"] == []


@pytest.mark.parametrize(
    ("fmt", "ext", "mime"),
    [
        ("JPEG", "jpg", "image/jpeg"),
        ("JPEG", "jpeg", "image/jpeg"),
        ("WEBP", "webp", "image/webp"),
    ],
)
def test_reconstroi_foto_sem_metadados_e_rejeita_disfarce(client, fmt, ext, mime):
    stream = BytesIO()
    image = Image.new("RGB", (16, 12), "red")
    exif = Image.Exif()
    exif[315] = "EXEMPLO_REMOVER"
    image.save(stream, format=fmt, exif=exif)
    raw = stream.getvalue()
    assert upload(client, [raw]).status_code == 415
    assert upload(client, [raw + b"extra"], True, ext, mime).status_code == 415
    result = upload(client, [raw], True, ext, mime)
    assert result.status_code == 201, result.text
    content = client.get(PATH + "/" + result.json()["id"] + "/photos/1").content
    clean = Image.open(BytesIO(content))
    assert clean.format == "PNG" and not clean.getexif()
    assert b"EXEMPLO_REMOVER" not in content


def test_entrega_personalizada_confirmada_e_sem_identificadores(client, owner):
    body = notice(handoff="other", other_handoff="Balcão da biblioteca")
    for changes in [
        {},
        {"privacy_confirmed": True, "other_handoff": "nome Fulano"},
        {"privacy_confirmed": True, "handoff": "central"},
        {"privacy_confirmed": True, "other_handoff": None},
    ]:
        assert (
            client.post(PATH, json=body | changes, headers=headers()).status_code == 422
        )
    res = client.post(PATH, json=body | {"privacy_confirmed": True}, headers=headers())
    assert res.status_code == 201
    assert res.json()["other_handoff"] == "Balcão da biblioteca"
    path = PATH + "/" + res.json()["id"]

    def change(key="b", **fields):
        return client.patch(
            path,
            json={"action": "renew", "handoff": "other", **fields},
            headers={
                "X-Followw-Author": key * 64,
                "X-Followw-Permit": issue_permission("PATCH", path),
            },
        )

    assert change(other_handoff="Secretaria").status_code == 422
    assert (
        change(other_handoff="nome Fulano", privacy_confirmed=True).status_code == 422
    )
    assert change("c", handoff="portaria").status_code == 404
    assert (
        change(other_handoff="Secretaria", privacy_confirmed=True).json()[
            "other_handoff"
        ]
        == "Secretaria"
    )
    assert change(handoff="portaria").json()["other_handoff"] is None
    assert client.get(PATH).json()["items"][0]["handoff"] == "portaria"
    context = client.get("/support/context/notice/" + res.json()["id"])
    assert context.status_code == 200
    assert body["item"] in context.json() and body["color"] in context.json()
    assert res.json()["id"] not in context.json()
    ticket = client.post(
        "/support/tickets",
        json={
            "credential": "a" * 64,
            "category": "lost_item_problem",
            "title": "Revisão de aviso",
            "body": "Perdi a chave e gostaria de pedir a retirada do aviso.",
            "related_type": "notice",
            "related_id": res.json()["id"],
        },
    )
    assert ticket.status_code == 201, ticket.text
    detail = client.get(
        "/admin/api/tickets/" + ticket.json()["id"], headers=admin.HEADERS
    ).json()
    assert detail["related_label"] == context.json()
    assert detail["related_id"] == res.json()["id"]
    assert not detail["appeal_author_proven"]


def test_painel_recalcula_prazos_sem_renovar_avisos(client, owner, database, hoje):
    from datetime import datetime
    from zoneinfo import ZoneInfo

    hoje(datetime.now(ZoneInfo("America/Sao_Paulo")).date())
    old = client.post(PATH, json=notice(), headers=headers()).json()
    limits = "/admin/api/limits"
    config = client.get(limits, headers=admin.HEADERS).json()

    def apply(archive, expiry):
        res = client.put(
            limits,
            json=config | {"lost_archive_days": archive, "lost_expiry_days": expiry},
            headers=admin.HEADERS,
        )
        assert res.status_code == 200, res.text

    apply(15, 30)
    result = client.get(PATH).json()
    item = result["items"][0]
    assert result["archive_days"] == 15 and result["expiry_days"] == 30
    assert item["updated_on"] == old["updated_on"]
    assert item["archive_on"] == (today() + timedelta(days=15)).isoformat()
    assert item["expires_on"] == (today() + timedelta(days=30)).isoformat()
    with database.begin() as session:
        session.execute(
            text(
                "update lost_items set created_at=created_at-interval '20 days',updated_at=updated_at-interval '20 days'"
            )
        )
    apply(10, 30)
    assert not client.get(PATH).json()["items"]
    assert len(client.get(PATH + "?archived=true").json()["items"]) == 1
    apply(30, 15)
    assert not client.get(PATH + "?archived=true").json()["items"]
    with database.begin() as session:
        assert session.scalar(text("select count(*) from lost_items")) == 0
