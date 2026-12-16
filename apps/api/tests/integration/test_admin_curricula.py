"""Matrizes curriculares no painel do admin."""

import importlib.util
import pathlib
import uuid

import pytest

from api.db.models import Course, Curriculum, CurriculumComponent, Subject
from api.modules.admin.curricula import automatic_ranges, matrix_issues

_spec = importlib.util.spec_from_file_location(
    "admin_security_fixtures",
    pathlib.Path(__file__).with_name("test_admin_security.py"),
)
_fixtures = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_fixtures)
HEADERS, owner, roles = _fixtures.HEADERS, _fixtures.owner, _fixtures.roles


def _matrix(valid_from="2020.1", active=True, code="1/1", **fields):
    return Curriculum(
        id=uuid.uuid4(),
        sigaa_id=int(valid_from[:4]),
        code=code,
        valid_from=valid_from,
        shift="D",
        active=active,
        **fields,
    )


def test_cada_matriz_diz_em_quais_ingressos_e_a_escolhida():
    old, new = _matrix("2017.1", active=False), _matrix("2024.2")
    entries = ["2016.1", "2017.1", "2024.1", "2024.2", "2025.1"]
    assert automatic_ranges([new, old], "DIURNO", entries) == {
        old.id: ("2016.1", "2024.1"),
        new.id: ("2024.2", "2025.1"),
    }


def test_problemas_apontam_o_que_falta_e_o_que_diverge():
    matrix = _matrix(total_workload=None, required_workload=None)
    kinds = [
        issue.kind
        for issue in matrix_issues(
            matrix, [("A", 1, "required"), ("B", 0, "optional")], {}, False
        )
    ]
    assert kinds == ["required", "optional", "workload", "hidden"]

    matrix = _matrix(total_workload=200, required_workload=90)
    components = [("A", 1, "required")]
    (issue,) = matrix_issues(matrix, components, {"A": 60}, True)
    assert (issue.level, issue.kind) == ("warning", "mismatch")
    assert "60h" in issue.text and "90h" in issue.text
    assert matrix_issues(matrix, components, {"A": 90}, True) == []
    assert [i.kind for i in matrix_issues(matrix, [], {}, True)] == ["empty"]


@pytest.mark.parametrize(
    ("cargo", "esperado"), [("moderator", 403), ("administrator", 200)]
)
def test_lista_e_materias_da_matriz(roles, database, cargo, esperado):
    client, cookies, _ = roles
    with database.begin() as session:
        # a unidade 673 já vem no banco de teste
        course = Course(sigaa_id=414924, name="SOFTWARE", unit_id=673)
        matrix = _matrix(
            course=course, matrix="SOFTWARE", total_workload=3480, created_year=2020
        )
        session.add_all([course, matrix, Subject(code="FGA1", name="A", hours=60)])
        session.flush()
        for code in ("FGA1", "FGA2"):
            session.add(
                CurriculumComponent(
                    curriculum_id=matrix.id,
                    subject_code=code,
                    period=1,
                    kind="required",
                )
            )
        identifier = matrix.id
    client.cookies.clear()
    client.cookies.update(cookies[cargo])
    response = client.get("/admin/api/curricula", headers=HEADERS)
    assert response.status_code == esperado
    detail = client.get(f"/admin/api/curricula/{identifier}", headers=HEADERS)
    assert detail.status_code == esperado
    if esperado != 200:
        return
    (row,) = response.json()["rows"]
    assert (row["course"], row["active"], row["in_selector"], row["required"]) == (
        "SOFTWARE",
        True,
        True,
        2,
    )
    assert row["level"] == "problem"
    assert [issue["kind"] for issue in row["issues"]] == ["required"]
    assert row["sigaa_url"].endswith("id=414924")
    assert [(s["code"], s["name"]) for s in detail.json()["subjects"]] == [
        ("FGA1", "A"),
        ("FGA2", None),
    ]
    missing = client.get(f"/admin/api/curricula/{uuid.uuid4()}", headers=HEADERS)
    assert missing.status_code == 404
