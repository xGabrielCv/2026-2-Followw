import pytest
from sqlalchemy import select

from api.db.models import (
    Classroom,
    Course,
    Curriculum,
    CurriculumComponent,
    Subject,
    Unit,
)
from api.sigaa import get_sigaa_public_client

URL = "/public/courses/77/curriculum"


def test_lista_cursos_com_ids_turnos_e_unidades(client, database):
    def forbidden():
        pytest.fail("A listagem de cursos não deve ir ao SIGAA")

    client.app.dependency_overrides[get_sigaa_public_client] = forbidden
    with database.begin() as session:
        session.add(Unit(id=999, name="UNIDADE SEM SIGLA"))
        session.flush()
        session.add_all(
            [
                Course(
                    id=50, sigaa_id=500, name="TURISMO", shift="INTEGRAL", unit_id=673
                ),
                Course(id=12, name="CRIADO NO SYNC", unit_id=999),
                Course(
                    id=11,
                    sigaa_id=101,
                    name="ADMINISTRAÇÃO",
                    shift="NOTURNO",
                    unit_id=673,
                ),
                Course(
                    id=10,
                    sigaa_id=100,
                    name="ADMINISTRAÇÃO",
                    shift="DIURNO",
                    unit_id=673,
                ),
            ]
        )
    response = client.get("/public/courses")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert "set-cookie" not in response.headers
    data = response.json()
    assert (data["total"], data["page"], data["page_size"]) == (4, 1, 25)
    assert data["items"] == [
        {
            "id": 10,
            "sigaa_id": 100,
            "name": "ADMINISTRAÇÃO",
            "shift": "DIURNO",
            "unit": {"id": 673, "code": "FCTE", "name": "CAMPUS UNB GAMA"},
            "degree": "Bacharelado",
            "level": "Graduação",
        },
        {
            "id": 11,
            "sigaa_id": 101,
            "name": "ADMINISTRAÇÃO",
            "shift": "NOTURNO",
            "unit": {"id": 673, "code": "FCTE", "name": "CAMPUS UNB GAMA"},
            "degree": "Bacharelado",
            "level": "Graduação",
        },
        {
            "id": 12,
            "sigaa_id": None,
            "name": "CRIADO NO SYNC",
            "shift": "DIURNO",
            "unit": {"id": 999, "code": None, "name": "UNIDADE SEM SIGLA"},
            "degree": "Bacharelado",
            "level": None,
        },
        {
            "id": 50,
            "sigaa_id": 500,
            "name": "TURISMO",
            "shift": "INTEGRAL",
            "unit": {"id": 673, "code": "FCTE", "name": "CAMPUS UNB GAMA"},
            "degree": "Bacharelado",
            "level": "Graduação",
        },
    ]


def test_lista_vazia_quando_nao_ha_cursos(client):
    response = client.get("/public/courses")
    assert response.status_code == 200
    assert response.json() == {"items": [], "total": 0, "page": 1, "page_size": 25}


@pytest.fixture
def courses(database):
    with database.begin() as session:
        session.add(Unit(id=518, code="FCE", name="CAMPUS UNB CEILÂNDIA"))
        session.flush()
        session.add_all(
            [
                Course(id=1, sigaa_id=10, name="ENGENHARIA DE SOFTWARE", unit_id=673),
                Course(id=2, sigaa_id=20, name="ENGENHARIA ELETRÔNICA", unit_id=673),
                Course(id=3, sigaa_id=30, name="FARMÁCIA", unit_id=518),
            ]
        )


@pytest.mark.parametrize(
    "params,expected",
    [
        ({"q": "eng software"}, [1]),
        ({"q": "  ELETRONICA  "}, [2]),
        ({"q": "engenharia"}, [1, 2]),
        ({"q": "farmacia eng"}, []),
        ({"q": "___"}, []),
        ({"unit": "fce"}, [3]),
        ({"unit": "673", "q": "eletrô"}, [2]),
        ({}, [1, 2, 3]),
    ],
)
def test_q_e_unit_filtram_cursos_por_termos(client, courses, params, expected):
    response = client.get("/public/courses", params=params)
    assert response.status_code == 200
    data = response.json()
    assert [course["id"] for course in data["items"]] == expected
    assert data["total"] == len(expected)


def test_paginas_de_cursos_seguem_a_ordem_por_nome(client, courses):
    page = client.get("/public/courses", params={"page": 2, "page_size": 2}).json()
    assert [course["id"] for course in page["items"]] == [3]
    assert (page["total"], page["page"], page["page_size"]) == (3, 2, 2)
    beyond = client.get("/public/courses?page=9223372036854775808").json()
    assert beyond["total"] == 3
    assert beyond["items"] == []


@pytest.mark.parametrize(
    "params",
    [
        {"q": "ab"},
        {"q": "a" * 33},
        {"unit": ""},
        {"unit": "XYZ"},
        {"page": 0},
        {"page_size": 0},
        {"page_size": 101},
    ],
)
def test_filtros_invalidos_de_cursos_retornam_422(client, courses, params):
    assert client.get("/public/courses", params=params).status_code == 422


def test_consulta_curso_pelo_id(client, courses):
    response = client.get("/public/courses/3")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "id": 3,
        "sigaa_id": 30,
        "name": "FARMÁCIA",
        "shift": "DIURNO",
        "unit": {"id": 518, "code": "FCE", "name": "CAMPUS UNB CEILÂNDIA"},
        "degree": "Bacharelado",
        "level": "Graduação",
    }
    assert client.get("/public/courses/99").status_code == 404
    assert client.get("/public/courses/0").status_code == 422
    assert client.get("/public/courses/2147483648").status_code == 422


def test_id_da_listagem_pode_ser_usado_para_consultar_curriculo(catalog):
    response = catalog.get("/public/courses")
    assert response.status_code == 200
    courses = response.json()["items"]
    assert [course["id"] for course in courses] == [77, 78, 79]
    selected = next(course for course in courses if course["sigaa_id"] == 414924)
    curriculum = catalog.get(
        f"/public/courses/{selected['id']}/curriculum",
        params={"entry_semester": "2026.1"},
    )
    assert curriculum.status_code == 200
    assert curriculum.json()["course_id"] == selected["id"]


def test_openapi_documenta_listagem_publica_de_cursos(client):
    schema = client.get("/openapi.json").json()
    operation = schema["paths"]["/public/courses"]["get"]
    assert operation["tags"] == ["Public Courses"]
    result = operation["responses"]["200"]["content"]["application/json"]["schema"]
    assert result["$ref"].endswith("/CoursePage")
    params = {param["name"]: param for param in operation["parameters"]}
    assert params["page_size"]["schema"]["default"] == 25
    assert params["page_size"]["schema"]["maximum"] == 100


@pytest.fixture
def catalog(client, database):
    def forbidden():
        pytest.fail("A consulta de currículo não deve ir ao SIGAA")

    client.app.dependency_overrides[get_sigaa_public_client] = forbidden
    with database.begin() as session:
        session.add_all(
            [
                Course(
                    id=77, sigaa_id=414924, name="ENGENHARIA DE SOFTWARE", unit_id=673
                ),
                Course(
                    id=78, sigaa_id=414926, name="ENGENHARIA ELETRÔNICA", unit_id=673
                ),
                Course(id=79, name="SEM CURRÍCULO", unit_id=673),
            ]
        )
        session.add_all(
            [
                Subject(
                    code="FGA0001",
                    name="INTRODUÇÃO",
                    hours=60,
                    unit_id=673,
                    prerequisites=[["MAT0001", "MAT0002"], ["MAT0003"]],
                    corequisites=[["FGA0002"]],
                    equivalences=[["CIC0001"]],
                ),
                Subject(code="FGA0002", name="OPTATIVA", hours=30),
            ]
        )
        session.flush()
        matrices = [
            Curriculum(
                course_id=77,
                sigaa_id=101,
                code="ANTIGA",
                valid_from="2022.2",
                created_year=2022,
                active=True,
                shift="D",
                matrix="SOFTWARE - ANTIGA",
            ),
            Curriculum(
                course_id=77,
                sigaa_id=201,
                code="ATUAL",
                valid_from="2024.2",
                created_year=2024,
                active=True,
                shift="D",
                matrix="SOFTWARE - ATUAL",
            ),
            Curriculum(
                course_id=77,
                sigaa_id=301,
                code="FUTURA",
                valid_from="2028.1",
                created_year=2028,
                active=True,
                shift="D",
                matrix="SOFTWARE - FUTURA",
            ),
            Curriculum(
                course_id=77,
                sigaa_id=401,
                code="INATIVA",
                valid_from="2025.1",
                created_year=2025,
                active=False,
                shift="D",
                matrix="SOFTWARE - INATIVA",
            ),
            Curriculum(
                course_id=78,
                sigaa_id=501,
                code="OUTRO",
                valid_from="2024.2",
                created_year=2024,
                active=True,
                shift="N",
                matrix="ELETRÔNICA",
            ),
        ]
        session.add_all(matrices)
        session.flush()
        for matrix in matrices:
            session.add(
                CurriculumComponent(
                    curriculum_id=matrix.id,
                    subject_code="FGA0001",
                    kind="required",
                    period=1,
                )
            )
        selected = matrices[1]
        session.add_all(
            [
                CurriculumComponent(
                    curriculum_id=selected.id,
                    subject_code="SEM_CATALOGO",
                    kind="required",
                    period=3,
                ),
                CurriculumComponent(
                    curriculum_id=selected.id,
                    subject_code="FGA0002",
                    kind="optional",
                    period=0,
                ),
                CurriculumComponent(
                    curriculum_id=selected.id,
                    subject_code="COMPLEMENTAR",
                    kind="complementary",
                    period=None,
                ),
            ]
        )
    return client


def _get(client, entry="2026.1", **params):
    return client.get(URL, params={"entry_semester": entry, **params})


def test_curriculo_por_ingresso_traz_materias_agrupadas_e_requisitos(catalog):
    response = _get(catalog)
    assert response.status_code == 200, response.text
    assert "no-store" in response.headers["cache-control"]
    assert "set-cookie" not in response.headers
    result = response.json()
    assert result == {
        "course_id": 77,
        "sigaa_id": 201,
        "code": "ATUAL",
        "matrix": "SOFTWARE - ATUAL",
        # as demais matrizes do curso, para consulta
        "alternatives": [
            {
                "sigaa_id": sigaa_id,
                "code": code,
                "valid_from": valid_from,
                "matrix": f"SOFTWARE - {code}",
                "shift": "D",
                "active": active,
            }
            for sigaa_id, code, valid_from, active in [
                (301, "FUTURA", "2028.1", True),
                (401, "INATIVA", "2025.1", False),
                (101, "ANTIGA", "2022.2", True),
            ]
        ],
        "active": True,
        "valid_from": "2024.2",
        "shift": "D",
        "degree": "Bacharelado",
        "modality": "Presencial",
        "total_workload": None,
        "required_workload": None,
        "optional_min_workload": None,
        "complementary_min_workload": None,
        "elective_max_workload": None,
        "period_max_workload": None,
        "min_semesters": None,
        "max_semesters": None,
        "entry_semester": "2026.1",
        "periods": [
            {
                "period": 0,
                "subjects": [
                    {
                        "code": "FGA0002",
                        "name": "OPTATIVA",
                        "hours": 30,
                        "unit": None,
                        "prerequisites": None,
                        "corequisites": None,
                        "equivalences": None,
                        "specific_equivalences": None,
                        "specific_equivalences_end_semester": None,
                        "curriculum_prerequisites": None,
                        "curriculum_corequisites": None,
                        "offered_prerequisites": None,
                        "offered_corequisites": None,
                        "offered_equivalences": None,
                        "offered_specific_equivalences": None,
                        "offered_as": [],
                    }
                ],
            },
            {
                "period": 1,
                "subjects": [
                    {
                        "code": "FGA0001",
                        "name": "INTRODUÇÃO",
                        "hours": 60,
                        "unit": {"id": 673, "code": "FCTE", "name": "CAMPUS UNB GAMA"},
                        "prerequisites": [
                            [
                                {"code": "MAT0001", "subject": None},
                                {"code": "MAT0002", "subject": None},
                            ],
                            [{"code": "MAT0003", "subject": None}],
                        ],
                        "corequisites": [
                            [
                                {
                                    "code": "FGA0002",
                                    "subject": {"code": "FGA0002", "name": "OPTATIVA"},
                                }
                            ]
                        ],
                        "equivalences": [[{"code": "CIC0001", "subject": None}]],
                        "specific_equivalences": None,
                        "specific_equivalences_end_semester": None,
                        "curriculum_prerequisites": [],
                        "curriculum_corequisites": [
                            [
                                {
                                    "code": "FGA0002",
                                    "subject": {"code": "FGA0002", "name": "OPTATIVA"},
                                }
                            ]
                        ],
                        "offered_prerequisites": [],
                        "offered_corequisites": [],
                        "offered_equivalences": [],
                        "offered_specific_equivalences": None,
                        "offered_as": [],
                    }
                ],
            },
            {
                "period": 3,
                "subjects": [
                    {
                        "code": "SEM_CATALOGO",
                        "name": None,
                        "hours": None,
                        "unit": None,
                        "prerequisites": None,
                        "corequisites": None,
                        "equivalences": None,
                        "specific_equivalences": None,
                        "specific_equivalences_end_semester": None,
                        "curriculum_prerequisites": None,
                        "curriculum_corequisites": None,
                        "offered_prerequisites": None,
                        "offered_corequisites": None,
                        "offered_equivalences": None,
                        "offered_specific_equivalences": None,
                        "offered_as": [],
                    }
                ],
            },
        ],
        "outside_equivalences": {},
        "complementary": [
            {
                "code": "COMPLEMENTAR",
                "name": None,
                "hours": None,
                "unit": None,
                "prerequisites": None,
                "corequisites": None,
                "equivalences": None,
                "specific_equivalences": None,
                "specific_equivalences_end_semester": None,
                "curriculum_prerequisites": None,
                "curriculum_corequisites": None,
                "offered_prerequisites": None,
                "offered_corequisites": None,
                "offered_equivalences": None,
                "offered_specific_equivalences": None,
                "offered_as": [],
            }
        ],
    }


def test_equivalencia_citada_so_pela_materia_antiga_entra_no_curriculo(
    catalog, database
):
    with database.begin() as session:
        session.add_all(
            [
                # código antigo cita o atual, que não cita de volta
                Subject(code="FGA0161", name="ANTIGA", equivalences=[["FGA0001"]]),
                Subject(code="CIC0001", name="JÁ CITADA", equivalences=[["FGA0001"]]),
                # conjunto não vale ao contrário
                Subject(
                    code="FGA0900", name="CONJUNTO", equivalences=[["FGA0001", "X"]]
                ),
            ]
        )
    subject = _get(catalog).json()["periods"][1]["subjects"][0]
    assert subject["equivalences"] == [
        [{"code": "CIC0001", "subject": {"code": "CIC0001", "name": "JÁ CITADA"}}],
        [{"code": "FGA0161", "subject": {"code": "FGA0161", "name": "ANTIGA"}}],
    ]


def test_requisito_fora_da_matriz_diz_quem_vale_por_ele(catalog, database):
    assert _get(catalog).json()["outside_equivalences"] == {}
    with database.begin() as session:
        session.add_all(
            [
                Subject(
                    code="MAT0003",
                    name="ANTIGA",
                    equivalences=[["FGA0001"], ["FGA0002", "MAT0009"]],
                ),
                # sem equivalente, não há o que dizer
                Subject(code="MAT0001", name="SEM EQUIVALENTE", equivalences=None),
                Subject(code="MAT0002", name="VAZIA", equivalences=[]),
                # ninguém a exige nesta matriz
                Subject(code="MAT0777", name="ALHEIA", equivalences=[["FGA0001"]]),
            ]
        )
    assert _get(catalog).json()["outside_equivalences"] == {
        "MAT0003": [["FGA0001"], ["FGA0002", "MAT0009"]]
    }


def _displayed(client):
    subject = _get(client).json()["periods"][1]["subjects"][0]
    return {
        field: [[item["code"] for item in group] for group in subject[field]]
        for field in ("curriculum_prerequisites", "offered_equivalences")
    }


def test_requisitos_exibidos_preferem_a_matriz_e_depois_os_com_turmas(
    catalog, database
):
    codes = ("MAT0001", "MAT0002", "MAT0003", "CIC0001")
    with database.begin() as session:
        session.add_all(Subject(code=code, name=code) for code in codes)
        session.flush()
        session.add_all(
            [
                Classroom(subject_code="MAT0003", number="01", semester="2026.2"),
                Classroom(subject_code="CIC0001", number="01", semester="2026.2"),
                # só o semestre mais recente conta como oferta
                Classroom(subject_code="MAT0001", number="01", semester="2026.1"),
                Classroom(subject_code="MAT0002", number="01", semester="2026.1"),
            ]
        )
    assert _displayed(catalog) == {
        "curriculum_prerequisites": [["MAT0003"]],
        "offered_equivalences": [["CIC0001"]],
    }

    with database.begin() as session:
        matrix = session.query(Curriculum).filter_by(sigaa_id=201).one()
        session.add_all(
            CurriculumComponent(
                curriculum_id=matrix.id, subject_code=code, kind="optional", period=0
            )
            for code in ("MAT0001", "MAT0002")
        )
    assert _displayed(catalog)["curriculum_prerequisites"] == [["MAT0001", "MAT0002"]]


@pytest.mark.parametrize(
    ("degree", "modality"),
    [
        ("Bacharelado", "Presencial"),
        ("Engenheiro de Controle e Automação", "Presencial"),
        ("Licenciatura", "A Distância"),
    ],
)
def test_grau_e_modalidade_vem_do_curso(catalog, database, degree, modality):
    with database.begin() as session:
        course = session.get(Course, 77)
        course.degree = degree
        course.modality = modality
    result = _get(catalog).json()
    assert (result["degree"], result["modality"]) == (degree, modality)


def _selected_id(session):
    return session.query(Curriculum).filter_by(sigaa_id=201).one().id


@pytest.mark.parametrize(
    ("entry", "expected"),
    [
        ("2021.1", 101),
        ("2022.2", 101),
        ("2024.1", 101),
        ("2024.2", 201),
        ("2027.2", 201),
        ("2028.1", 301),
    ],
)
def test_selecao_pela_maior_vigencia_ate_o_ingresso_ou_a_mais_antiga(
    catalog, entry, expected
):
    response = _get(catalog, entry)
    assert response.status_code == 200
    assert response.json()["sigaa_id"] == expected
    assert "fallback_used" not in response.json()


def test_todo_semestre_tem_curriculo(catalog, database):
    _add_tie(database, code="HABILITAÇÃO/2")
    for year in range(2000, 2031):
        for period in range(10):
            assert _get(catalog, f"{year}.{period}").status_code == 200


def test_fluxo_usa_matriz_historica_quando_as_ativas_sao_posteriores(catalog, database):
    with database.begin() as session:
        session.query(Curriculum).filter_by(sigaa_id=101).one().active = False

    assert _get(catalog, "2023.1").json()["sigaa_id"] == 101
    assert _get(catalog, "2026.1").json()["sigaa_id"] == 201


def _add_tie(database, *, code, oldest=False):
    with database.begin() as session:
        matrix = Curriculum(
            course_id=77,
            sigaa_id=202,
            code=code,
            valid_from="2022.2" if oldest else "2024.2",
            created_year=2022 if oldest else 2024,
            active=True,
            shift="D",
            matrix="OUTRA HABILITAÇÃO",
        )
        session.add(matrix)
        session.flush()
        session.add(
            CurriculumComponent(
                curriculum_id=matrix.id,
                subject_code="EXCLUSIVA",
                kind="required",
                period=2,
            )
        )


@pytest.mark.parametrize(
    ("code", "oldest", "expected"),
    [
        ("HABILITAÇÃO/2", False, 202),
        ("HABILITAÇÃO/2", True, 202),
        ("HABILITAÇÃO/-2", False, 201),
        ("HABILITAÇÃO/-2", True, 101),
    ],
)
def test_empate_usa_maior_revisao_e_permite_escolher_matriz(
    catalog, database, code, oldest, expected
):
    _add_tie(database, code=code, oldest=oldest)
    entry = "2021.1" if oldest else "2026.1"
    response = _get(catalog, entry)
    assert response.status_code == 200
    assert response.json()["sigaa_id"] == expected
    other = 202 if expected != 202 else (101 if oldest else 201)
    assert other in [m["sigaa_id"] for m in response.json()["alternatives"]]
    selected = _get(catalog, entry, curriculum_sigaa_id=other)
    assert selected.status_code == 200
    assert selected.json()["sigaa_id"] == other
    exclusive = _get(catalog, entry, curriculum_sigaa_id=202).json()
    assert exclusive["periods"][0] == {"period": 0, "subjects": []}
    assert exclusive["periods"][1]["subjects"][0]["code"] == "EXCLUSIVA"


@pytest.mark.parametrize("wanted", [101, 301, 401])
def test_qualquer_matriz_do_curso_pode_ser_consultada(catalog, wanted):
    response = _get(catalog, curriculum_sigaa_id=wanted)
    assert response.status_code == 200
    assert response.json()["sigaa_id"] == wanted
    # consultar outra não muda a automática
    assert _get(catalog).json()["sigaa_id"] == 201


@pytest.mark.parametrize("wanted", [501, 999])
def test_id_escolhido_deve_ser_do_curso(catalog, wanted):
    assert _get(catalog, curriculum_sigaa_id=wanted).status_code == 404


def test_materia_sem_turma_mostra_a_equivalente_ofertada(catalog, database):
    with database.begin() as session:
        session.add(Subject(code="CIC0001", name="NOVA"))
        session.flush()
        session.add(Classroom(subject_code="CIC0001", number="01", semester="2026.2"))
    subject = _get(catalog).json()["periods"][1]["subjects"][0]
    assert subject["offered_as"] == [{"code": "CIC0001", "name": "NOVA"}]
    with database.begin() as session:
        session.add(Classroom(subject_code="FGA0001", number="01", semester="2026.2"))
    subject = _get(catalog).json()["periods"][1]["subjects"][0]
    assert subject["offered_as"] == []


@pytest.mark.parametrize("course", [79, 999, 414924])
def test_curso_sem_matriz_ou_inexistente_retorna_404(catalog, course):
    assert (
        catalog.get(
            f"/public/courses/{course}/curriculum", params={"entry_semester": "2026.1"}
        ).status_code
        == 404
    )


@pytest.mark.parametrize(
    "params",
    [
        {},
        {"entry_semester": "2026"},
        {"entry_semester": "2026-1"},
        {"entry_semester": "2026.11"},
        {"entry_semester": "2026.1", "curriculum_sigaa_id": 0},
    ],
)
def test_parametros_invalidos_retorna_422(client, params):
    assert client.get(URL, params=params).status_code == 422


def test_id_local_deve_ser_positivo(client):
    assert (
        client.get(
            "/public/courses/0/curriculum", params={"entry_semester": "2026.1"}
        ).status_code
        == 422
    )


def test_openapi_documenta_selecao(client):
    schema = client.get("/openapi.json").json()
    path = schema["paths"]["/public/courses/{course_id}/curriculum"]
    assert set(path) == {"get"}
    operation = path["get"]
    assert operation["tags"] == ["Public Courses"]
    assert set(operation["responses"]) == {"200", "404", "422"}
    assert {item["name"] for item in operation["parameters"] if item["required"]} == {
        "course_id",
        "entry_semester",
    }


def test_post_nao_e_permitido(client):
    response = client.post(URL, params={"entry_semester": "2026.1"})
    assert response.status_code == 405
    assert response.headers["allow"] == "GET"


@pytest.mark.parametrize(
    "name,unit,code",
    [
        ("HISTORIA", 518, "HIS0001"),
        ("LETRAS", 673, "LET0001"),
        ("ENFERMAGEM", 518, "ENF0001"),
    ],
)
def test_fluxo_usa_matriz_do_curso_independente_de_nome_e_campus(
    client, database, name, unit, code
):
    with database.begin() as session:
        if session.get(Unit, unit) is None:
            session.add(Unit(id=unit, name="CAMPUS SINTÉTICO"))
            session.flush()
        session.add(Course(id=901, sigaa_id=9001, name=name, unit_id=unit))
        session.add(
            Subject(
                code=code, name="Introducao", hours=60, prerequisites=[["BASE0001"]]
            )
        )
        session.add(Subject(code="BASE0001", name="Fundamentos", hours=60))
        session.flush()
        curriculum = Curriculum(
            course_id=901,
            sigaa_id=9101,
            code="MATRIZ",
            valid_from="2033.1",
            created_year=2033,
            active=True,
            shift="D",
            matrix=name,
        )
        session.add(curriculum)
        session.flush()
        session.add(
            CurriculumComponent(
                curriculum_id=curriculum.id,
                subject_code="BASE0001",
                kind="required",
                period=1,
            )
        )
        session.add(
            CurriculumComponent(
                curriculum_id=curriculum.id,
                subject_code=code,
                kind="required",
                period=2,
            )
        )
    response = client.get(
        "/public/courses/901/curriculum", params={"entry_semester": "2034.2"}
    )
    assert response.status_code == 200
    periods = {item["period"]: item["subjects"] for item in response.json()["periods"]}
    assert periods[1][0]["code"] == "BASE0001"
    assert periods[2][0]["code"] == code
    assert periods[2][0]["prerequisites"][0][0]["code"] == "BASE0001"


def test_carga_total_do_aluno_leva_a_matriz_que_fecha_com_ela(catalog, database):
    """Quem segue numa matriz fora da janela do ingresso é reconhecido pela carga total."""
    _add_tie(database, code="HABILITAÇÃO/-2", oldest=True)
    with database.begin() as session:
        for matrix in session.scalars(select(Curriculum)):
            matrix.total_workload = 3480 if matrix.sigaa_id == 101 else 3525
    assert _get(catalog, "2026.1").json()["sigaa_id"] != 101
    response = _get(catalog, "2026.1", total_workload=3480)
    assert response.json()["sigaa_id"] == 101
    # total que nenhuma matriz tem: segue o ingresso
    assert _get(catalog, "2026.1", total_workload=1).status_code == 200


def test_catalogo_completo_e_parametros_pas_respondem_sem_dados_pessoais(
    catalog, monkeypatch
):
    from api import cebraspe

    all_courses = catalog.get("/public/courses/catalog")
    assert all_courses.status_code == 200
    items = all_courses.json()
    assert len(items) == 3
    names = {c["name"] for c in items}
    assert "SEM CURRÍCULO" in names
    assert all(
        "cpf" not in str(c).lower() and "matricula" not in str(c).lower() for c in items
    )

    monkeypatch.setattr(
        cebraspe,
        "pas_parameters",
        lambda: {
            "updated_at": "2026-12-17T00:00:00+00:00",
            "pas_parameters": [{"ciclo": "2023–2025", "etapas": {}}],
            "subprogramas_pas": [{"ciclo": "2023–2025"}],
        },
    )
    params_res = catalog.get("/public/courses/pas-parameters")
    assert params_res.status_code == 200
    assert params_res.json()["pas_parameters"][0]["ciclo"] == "2023–2025"


def test_catalogo_prioriza_a_ativa_mais_recente_so_quando_pedido(catalog):
    assert _get(catalog).json()["sigaa_id"] == 201
    assert _get(catalog, latest_active=True).json()["sigaa_id"] == 301
    escolhida = _get(catalog, latest_active=True, curriculum_sigaa_id=101)
    assert escolhida.json()["sigaa_id"] == 101


def test_inteiros_acima_de_32_bits_em_cursos_e_curriculo_retornam_422(client):
    enorme = 10**20
    assert (
        client.get(
            f"/public/courses/{enorme}/curriculum?entry_semester=2026.1"
        ).status_code
        == 422
    )
    assert (
        client.get(
            f"/public/courses/1/curriculum?entry_semester=2026.1&curriculum_sigaa_id={enorme}"
        ).status_code
        == 422
    )
    assert (
        client.get(
            f"/public/courses/1/curriculum?entry_semester=2026.1&total_workload={enorme}"
        ).status_code
        == 422
    )


def test_caches_publicos_de_cursos_e_comparacao_tem_teto_em_bytes():
    from api.modules.public_courses import router as courses_router
    from api.modules.public_subjects import router as subjects_router

    assert courses_router.COURSE_INDICATORS_CACHE._max_bytes == 16 * 1024 * 1024
    assert subjects_router.COMPARISON_RESPONSES._max_bytes == 16 * 1024 * 1024


def test_cache_hit_de_indicadores_nao_consulta_banco(catalog):
    from sqlalchemy import event

    from api.db.main import engine
    from api.modules.public_courses.service import invalidate_preliminary_policy

    invalidate_preliminary_policy()
    assert catalog.get("/public/courses/indicators").status_code == 200
    executed: list[str] = []

    def record(conn, cursor, statement, parameters, context, executemany):
        executed.append(statement)

    event.listen(engine.sync_engine, "before_cursor_execute", record)
    try:
        response = catalog.get("/public/courses/indicators")
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", record)
    assert response.status_code == 200
    assert executed == []
