"""Turmas do aluno: lidas do SIGAA a cada pedido, sem nada do aluno no banco."""

from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, time, timedelta
from uuid import uuid4

import pytest
from pydantic import SecretStr
from sigaa_client import (
    AttendanceEntry,
    AttendanceStatus,
    Classroom,
    ClassroomAttendance,
    ClassroomFrequency,
    ClassroomGrade,
    ClassroomMember,
    ClassroomNotFound,
    ClassroomPost,
    ClassroomProgress,
    ClassroomRole,
    ClassroomTeachingPlan,
    Credentials,
    Grade,
    MaterialFile,
    News,
    PostType,
    SigaaError,
    SigaaParseError,
    StatisticsShare,
    StudentSituation,
    Subject,
    TeachingPlanAssessment,
    TeachingPlanReference,
    TeachingPlanScheduleEntry,
)
from sqlalchemy import func, inspect, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateTable

from api import academic_calendar
from api.academic_calendar import class_days
from api.db.enums import LessonStatus
from api.db.models import Classroom as ClassroomRow
from api.db.models import Course, Curriculum, CurriculumComponent, Lesson, Professor
from api.db.professors import SeenProfessor, _complete, save_professors
from api.modules.classrooms.lessons import (
    Attendance,
    ClassroomFrequencyView,
    FrequencySummary,
    FrequencyTotals,
    Period,
    Timetable,
    hours,
    max_absences,
    positioned,
)
from api.modules.classrooms.repository import ClassroomRepository

CREDENCIAIS = Credentials(registration="251000000", password=SecretStr("senha123"))

FREQUENCY = ClassroomFrequency(
    progress=ClassroomProgress(taught=30, total=90, percentage=33),
    frequency=ClassroomAttendance(
        entries=(
            AttendanceEntry(
                occurred_on=date(2026, 9, 20), status=AttendanceStatus.PRESENTE
            ),
            AttendanceEntry(
                occurred_on=date(2026, 9, 22), status=AttendanceStatus.FALTA, absences=2
            ),
            AttendanceEntry(
                occurred_on=date(2026, 9, 24), status=AttendanceStatus.NAO_REGISTRADA
            ),
        ),
        attended=28,
        registered=30,
        registered_percentage=93,
        total=90,
        total_percentage=31,
    ),
)
NOT_REGISTERED = ClassroomFrequency(progress=FREQUENCY.progress)


# Aulas da tarde pelas horas-aula.
_ENDS = {1: time(14, 55), 2: time(15, 50), 3: time(16, 55)}


def _row(
    day: date,
    status: LessonStatus | None = None,
    *,
    marked: bool = False,
    absences: int | None = None,
    hours: int = 2,
    scheduled: bool = True,
) -> tuple[Lesson, Attendance | None]:
    lesson = Lesson(
        id=uuid4(),
        occurred_on=day,
        start_time=time(14),
        end_time=_ENDS[hours],
        scheduled=scheduled,
    )
    if status is None:
        return lesson, None
    return lesson, Attendance(status=status, absences=absences, marked=marked)


def _sigaa_rows() -> list[tuple[Lesson, Attendance | None]]:
    """As aulas com chamada em FREQUENCY, de duas horas-aula."""
    return [
        _row(date(2026, 9, 20), LessonStatus.PRESENTE, absences=0),
        _row(date(2026, 9, 22), LessonStatus.FALTA, absences=2),
    ]


def _view(
    rows,
    summary: ClassroomFrequency = FREQUENCY,
    now: datetime = datetime(2026, 10, 1),
    workload: int | None = 60,
) -> ClassroomFrequencyView:
    return ClassroomFrequencyView.build(
        FrequencySummary.of(summary), rows, now=now, workload=workload
    )


def _hours(schedule: str) -> dict[int, tuple[int, ...]]:
    sessions = Timetable.parse(schedule).sessions
    return {
        day: tuple(hours(period.start, period.end) for period in day_sessions)
        for day, day_sessions in sessions.items()
    }


def test_horario_vira_aulas_por_dia_com_inicio_e_fim():
    assert Timetable.parse("35T23").sessions == {
        1: (Period(time(14), time(15, 50)),),
        3: (Period(time(14), time(15, 50)),),
    }
    # Horários consecutivos são uma aula só, mesmo entre turnos ou blocos; separados, duas.
    assert Timetable.parse("35M5 35T1").sessions[1] == (Period(time(12), time(13, 50)),)
    assert _hours("3M12 3M34") == {1: (4,)}
    assert Timetable.parse("3M12 3T45").sessions[1] == (
        Period(time(8), time(9, 50)),
        Period(time(16), time(17, 50)),
    )
    assert _hours("6M1234 6M12") == {4: (4,)}
    assert Timetable.parse(None).sessions == {}
    assert Timetable.parse("99Z9 2N6").sessions == {}


def test_horas_aula_pelo_inicio_e_fim():
    assert hours(time(8), time(9, 50)) == 2
    assert hours(time(19), time(22, 30)) == 4
    assert hours(None, None) == 1


def test_aula_fora_do_horario_fica_sem_horario():
    timetable = Timetable.parse("2M12 4M123 6M123")
    assert timetable.period(date(2026, 8, 10), 0) == Period(time(8), time(9, 50))
    assert timetable.period(date(2026, 8, 10), 1) is None
    assert timetable.period(date(2026, 8, 15), 0) is None
    assert Timetable.parse(None).period(date(2026, 8, 10), 0) is None


def test_banco_aceita_uma_so_aula_sem_horario_por_dia():
    ddl = str(CreateTable(Lesson.__table__).compile(dialect=postgresql.dialect()))
    assert "NULLS NOT DISTINCT (classroom_id, occurred_on, start_time)" in ddl


def test_plano_cobre_o_semestre_pelo_horario_sem_feriados():
    plan = Timetable.parse("35M5 35T1").plan(class_days("2026.2"))
    assert plan[0] == (date(2026, 8, 11), Period(time(12), time(13, 50)))
    assert date(2026, 9, 22) not in {day for day, _ in plan}
    assert {day.weekday() for day, _ in plan} == {1, 3}
    assert plan[-1][0] == date(2026, 12, 10)
    assert Timetable.parse("3M12 3T45").plan([date(2026, 8, 11)]) == [
        (date(2026, 8, 11), Period(time(8), time(9, 50))),
        (date(2026, 8, 11), Period(time(16), time(17, 50))),
    ]
    assert Timetable.parse(None).plan(class_days("2026.2")) == []


def test_entradas_do_mesmo_dia_ganham_posicoes_em_ordem():
    entries = [
        AttendanceEntry(occurred_on=date(2026, 9, 15), status=AttendanceStatus.FALTA),
        AttendanceEntry(
            occurred_on=date(2026, 9, 15), status=AttendanceStatus.PRESENTE
        ),
        AttendanceEntry(occurred_on=date(2026, 9, 17), status=AttendanceStatus.FALTA),
    ]
    assert [slot for slot, _ in positioned(entries)] == [
        (date(2026, 9, 15), 0),
        (date(2026, 9, 15), 1),
        (date(2026, 9, 17), 0),
    ]


def test_mostra_previstas_ja_comecadas_e_sempre_as_publicadas_ou_com_situacao():
    rows = [
        _row(date(2026, 9, 21)),
        _row(date(2026, 9, 22)),
        _row(date(2026, 9, 24), scheduled=False),
        _row(date(2026, 9, 23), LessonStatus.CANCELADA, marked=True),
    ]
    view = _view(rows, NOT_REGISTERED, now=datetime(2026, 9, 22, 13, 59))
    assert [(lesson.occurred_on, lesson.status) for lesson in view.lessons] == [
        (date(2026, 9, 24), LessonStatus.NAO_REGISTRADA),
        (date(2026, 9, 23), LessonStatus.CANCELADA),
        (date(2026, 9, 21), LessonStatus.NAO_REGISTRADA),
    ]


def test_aula_de_hoje_aparece_assim_que_comeca():
    rows = [_row(date(2026, 9, 21)), _row(date(2026, 9, 22))]
    view = _view(rows, NOT_REGISTERED, now=datetime(2026, 9, 22, 14))
    assert [lesson.occurred_on for lesson in view.lessons] == [
        date(2026, 9, 22),
        date(2026, 9, 21),
    ]


def test_falta_marcada_conta_a_aula_toda_e_a_do_sigaa_suas_horas():
    rows = [
        *_sigaa_rows(),
        _row(date(2026, 9, 24)),
        _row(date(2026, 9, 25), LessonStatus.FALTA, marked=True, hours=3),
    ]
    assert [
        (lesson.occurred_on, lesson.status, lesson.absences, lesson.marked)
        for lesson in _view(rows).lessons
    ] == [
        (date(2026, 9, 25), LessonStatus.FALTA, 3, True),
        (date(2026, 9, 24), LessonStatus.NAO_REGISTRADA, 0, False),
        (date(2026, 9, 22), LessonStatus.FALTA, 2, False),
        (date(2026, 9, 20), LessonStatus.PRESENTE, 0, False),
    ]


def test_totais_contam_aulas_com_marcacoes():
    marks = [
        _row(date(2026, 9, 24), LessonStatus.FALTA, marked=True),
        _row(date(2026, 9, 25), LessonStatus.PRESENTE, marked=True),
        _row(date(2026, 9, 28), LessonStatus.CANCELADA, marked=True),
        _row(date(2026, 9, 29)),
    ]
    # 12 horas-aula, 4 de falta: 8 / 12.
    assert _view([*_sigaa_rows(), *marks]).totals == FrequencyTotals(
        presences=4, absences=4, percentage=66.7, max_absences=15, estimated=True
    )


@pytest.mark.parametrize(
    "workload,expected", [(60, 15), (90, 22), (30, 7), (None, None)]
)
def test_maximo_de_faltas_e_um_quarto_da_carga_horaria(workload, expected):
    assert max_absences(workload) == expected


def test_totais_contam_horas_aula_de_cada_dia():
    rows = [
        _row(date(2026, 9, d), LessonStatus.PRESENTE, absences=0) for d in range(1, 20)
    ]
    rows.append(_row(date(2026, 9, 21), LessonStatus.FALTA, absences=2))
    rows.append(_row(date(2026, 9, 22), LessonStatus.FALTA, absences=2))
    assert _view(rows).totals == FrequencyTotals(
        presences=38, absences=4, percentage=90.5, max_absences=15, estimated=False
    )


def test_turma_sem_carga_horaria_nao_tem_maximo_de_faltas():
    assert _view(_sigaa_rows(), workload=None).totals.max_absences is None


def test_turma_sem_horario_nao_tem_maximo_de_faltas():
    rows = [_row(date(2026, 9, 20), LessonStatus.PRESENTE, scheduled=False)]
    assert _view(rows).totals.max_absences is None


def test_aula_sem_chamada_ou_cancelada_conta_como_presenca_so_na_porcentagem():
    totals = _view([*_sigaa_rows(), _row(date(2026, 9, 24))]).totals
    assert (totals.presences, totals.absences, totals.percentage) == (2, 2, 66.7)
    cancelada = _row(date(2026, 9, 24), LessonStatus.CANCELADA, marked=True)
    assert _view([*_sigaa_rows(), cancelada]).totals == totals


def test_falta_parcial_do_sigaa_conta_so_as_horas_de_falta():
    rows = [
        _row(date(2026, 9, 20), LessonStatus.PRESENTE, absences=0),
        _row(date(2026, 9, 22), LessonStatus.FALTA, absences=1, hours=3),
    ]
    totals = _view(rows).totals
    assert (totals.presences, totals.absences, totals.percentage) == (4, 1, 80)


def test_totais_sem_chamada_do_sigaa_vem_so_das_marcacoes():
    marks = [
        _row(date(2026, 9, 24), LessonStatus.PRESENTE, marked=True),
        _row(date(2026, 9, 25), LessonStatus.FALTA, marked=True),
    ]
    assert _view(marks, NOT_REGISTERED).totals == FrequencyTotals(
        presences=2, absences=2, percentage=50, max_absences=15, estimated=True
    )
    cancelada = _row(date(2026, 9, 24), LessonStatus.CANCELADA, marked=True)
    assert _view([cancelada], NOT_REGISTERED).totals is None


def test_previstas_futuras_ficam_em_upcoming():
    rows = [_row(date(2026, 9, 21)), _row(date(2026, 9, 24)), _row(date(2026, 9, 23))]
    view = _view(rows, NOT_REGISTERED, now=datetime(2026, 9, 22, 13, 59))
    assert [lesson.occurred_on for lesson in view.upcoming] == [
        date(2026, 9, 23),
        date(2026, 9, 24),
    ]


def test_complete_professores_rejeita_email_nao_institucional():
    professor = Professor(siape=1, name="DOCENTE")
    seen_pessoal = SeenProfessor(name="DOCENTE", email="docente@gmail.com")
    _complete(professor, seen_pessoal)
    assert professor.email is None

    seen_institucional = SeenProfessor(name="DOCENTE", email="docente@unb.br")
    _complete(professor, seen_institucional)
    assert professor.email == "docente@unb.br"

    seen_subdominio = SeenProfessor(name="DOCENTE", email="docente@mat.unb.br")
    professor_sub = Professor(siape=2, name="DOCENTE 2")
    _complete(professor_sub, seen_subdominio)
    assert professor_sub.email == "docente@mat.unb.br"


def test_complete_preserva_email_pessoal_vindo_do_catalogo_publico():
    professor = Professor(siape=1, name="DOCENTE", email="docente@gmail.com")

    _complete(professor, SeenProfessor(name="DOCENTE", email="docente@unb.br"))

    assert professor.email == "docente@gmail.com"


def test_complete_nao_troca_person_id_de_docente_fora_do_catalogo():
    professor = Professor(name="DOCENTE", person_id=10)

    _complete(professor, SeenProfessor(name="DOCENTE", person_id=20))

    assert professor.person_id == 10


# --- Pelas rotas, com o SIGAA trocado por dublês -----------------------------------------

ATUAL = Classroom(
    id="AAA111",
    sigaa_id=1614141,
    number="12",
    semester="2026.2",
    current=True,
    # Terças e quintas, de duas horas-aula.
    schedule="35T23",
    subject=Subject(code="MAT0027", name="CÁLCULO 3", hours=90),
)
PASSADA = Classroom(
    id="BBB222",
    number="01",
    semester="2025.2",
    subject=Subject(code="MAT0001", name="CÁLCULO 1", hours=90),
)


@pytest.fixture
def aluno(client, cookies, stub_sigaa):
    stub_sigaa.classrooms.list_classrooms.return_value = [ATUAL, PASSADA]
    stub_sigaa.classrooms.list_grades.return_value = [
        ClassroomGrade(subject_code="mat0001", semester="2025.2", grade=Grade.MS)
    ]
    client.cookies.update(cookies(refresh=CREDENCIAIS))
    return client


def test_mencao_ja_lancada_aparece_em_turma_ainda_atual_depois_do_fim_do_semestre(
    aluno, stub_sigaa, monkeypatch
):
    stub_sigaa.classrooms.list_grades.return_value = [
        ClassroomGrade(subject_code="mat0027", semester="2026.2", grade=Grade.SS)
    ]
    # depois do fim do semestre o SIGAA ainda lista a turma como atual
    monkeypatch.setattr(academic_calendar, "today", lambda: date(2027, 6, 1))
    atual = aluno.get("/classrooms").json()[0]
    assert atual["status"] == "cursando"
    # `grade` continua vazio nas atuais; a menção do relatório vem à parte
    assert atual["grade"] is None
    assert atual["reported_grade"] == "SS"
    stub_sigaa.classrooms.list_grades.assert_awaited()


def test_turma_atual_no_meio_do_semestre_nao_vai_ao_relatorio_de_notas(
    aluno, stub_sigaa, monkeypatch
):
    monkeypatch.setattr(academic_calendar, "today", lambda: date(2026, 10, 1))
    atual = aluno.get("/classrooms").json()[0]
    assert atual["reported_grade"] is None
    stub_sigaa.classrooms.list_grades.assert_not_awaited()


def _tabelas(database) -> set[str]:
    with database() as session:
        return set(inspect(session.get_bind()).get_table_names())


def test_lista_vem_do_sigaa_e_o_banco_so_guarda_a_turma_publica(
    aluno, database, stub_sigaa, monkeypatch
):
    # no meio do semestre: o resultado não depende do dia em que o teste roda
    monkeypatch.setattr(academic_calendar, "today", lambda: date(2026, 10, 1))
    atuais = aluno.get("/classrooms")
    assert atuais.status_code == 200
    assert [c["id"] for c in atuais.json()] == ["AAA111"]
    # Só as atuais: nem vai ao relatório de notas.
    stub_sigaa.classrooms.list_grades.assert_not_awaited()

    todas = aluno.get("/classrooms", params={"semester": "all"}).json()
    assert [(c["id"], c["grade"], c["status"]) for c in todas] == [
        ("AAA111", None, "cursando"),
        ("BBB222", "MS", "concluido"),
    ]
    assert (
        aluno.get("/classrooms", params={"semester": "2025.2"}).json()[0]["id"]
        == "BBB222"
    )

    with database() as session:
        turmas = session.scalars(
            select(ClassroomRow).order_by(ClassroomRow.semester)
        ).all()
        assert [(t.subject_code, t.front_end_id) for t in turmas] == [
            ("MAT0001", "BBB222"),
            ("MAT0027", "AAA111"),
        ]
        # a turma atual ganha as aulas previstas pelo horário
        assert session.scalar(select(func.count(Lesson.id))) > 20
    assert not _tabelas(database) & {
        "users",
        "classroom_participants",
        "lesson_attendances",
        "classroom_posts",
    }


@pytest.mark.parametrize(
    "kind,expected",
    [
        ("required", "mandatory"),
        ("optional", "optional"),
        ("complementary", "complementary"),
        (None, "free"),
    ],
)
def test_tipo_da_turma_usa_matriz_publica_sem_gravar_perfil(
    aluno, stub_sigaa, database, kind, expected
):
    stub_sigaa.profile.get_profile.return_value = (
        stub_sigaa.profile.get_profile.return_value.model_copy(
            update={"entry_semester": "2025.1"}
        )
    )
    assert aluno.get("/me").status_code == 200
    with database.begin() as session:
        course = session.scalars(select(Course)).one()
        curriculum = Curriculum(
            course_id=course.id,
            sigaa_id=1234,
            code="MATRIZ",
            valid_from="2025.1",
            created_year=2025,
            active=True,
            matrix="MATRIZ",
        )
        session.add(curriculum)
        session.flush()
        session.add(
            CurriculumComponent(
                curriculum_id=curriculum.id,
                subject_code="MAT0027" if kind else "OUTRA001",
                kind=kind or "required",
                period=1,
            )
        )
    response = aluno.get("/classrooms")
    assert response.status_code == 200
    assert response.json()[0]["subject"]["kind"] == expected
    assert not _tabelas(database) & {"users", "students", "classroom_participants"}


def test_turma_sem_matriz_nao_inventa_categoria(aluno):
    assert aluno.get("/classrooms").json()[0]["subject"]["kind"] is None


def test_turma_desconhecida_consulta_a_lista_e_a_de_outro_aluno_e_404(
    aluno, stub_sigaa
):
    stub_sigaa.classrooms.get_classroom_statistics.return_value = ()
    assert aluno.get("/classrooms/AAA111/statistics").json() == []
    assert stub_sigaa.classrooms.list_classrooms.await_count == 1
    # Mesmo já conhecida, confere vínculo na sessão atual.
    aluno.get("/classrooms/1614141/statistics")
    assert stub_sigaa.classrooms.list_classrooms.await_count == 2

    resposta = aluno.get("/classrooms/CCC333/members")
    assert resposta.status_code == 404
    assert aluno.get("/classrooms/a b/members").status_code == 422


@pytest.mark.parametrize(
    "resource",
    [
        "members",
        "frequency",
        "posts",
        "statistics",
        "teaching-plan",
        "posts/news:1",
    ],
)
@pytest.mark.parametrize("identifier", ["AAA111", "1614141"])
def test_catalogo_de_outro_aluno_nao_autoriza_dados_privados(
    aluno, stub_sigaa, resource, identifier
):
    assert aluno.get("/classrooms").status_code == 200
    stub_sigaa.classrooms.list_classrooms.return_value = [PASSADA]
    outra = Credentials(registration="252000000", password=SecretStr("sintetica123"))
    from fastapi import Response

    from api.cookies import set_refresh_cookie

    response = Response()
    set_refresh_cookie(response, outra)
    from http.cookies import SimpleCookie

    jar = SimpleCookie()
    for header in response.headers.getlist("set-cookie"):
        jar.load(header)
    aluno.cookies.clear()
    aluno.cookies.update({name: value.value for name, value in jar.items()})
    assert aluno.get(f"/classrooms/{identifier}/{resource}").status_code == 404
    stub_sigaa.classrooms.list_classroom_members.assert_not_awaited()
    stub_sigaa.classrooms.get_classroom_frequency.assert_not_awaited()
    stub_sigaa.classrooms.list_classroom_posts.assert_not_awaited()
    stub_sigaa.classrooms.get_classroom_statistics.assert_not_awaited()
    stub_sigaa.classrooms.get_classroom_teaching_plan.assert_not_awaited()


def test_participantes_vem_do_sigaa_e_so_os_docentes_ficam_no_banco(
    aluno, database, stub_sigaa
):
    stub_sigaa.classrooms.list_classroom_members.return_value = [
        ClassroomMember(
            name="NOME DOCENTE",
            role=ClassroomRole.PROFESSOR,
            email="docente@unb.br",
            unit="CAMPUS UNB GAMA: FCTE",
        ),
        ClassroomMember(
            name="Colega Dois",
            role=ClassroomRole.ALUNO,
            registration="252000000",
            course="ENGENHARIA DE SOFTWARE",
            unit="FCTE",
        ),
        ClassroomMember(
            name="Colega Um", role=ClassroomRole.MONITOR, registration="253000000"
        ),
    ]
    membros = aluno.get("/classrooms/AAA111/members").json()
    assert [m["name"] for m in membros["students"]] == ["Colega Dois"]
    assert membros["students"][0]["course"]["name"] == "ENGENHARIA DE SOFTWARE"
    assert [m["name"] for m in membros["monitors"]] == ["Colega Um"]
    assert [p["name"] for p in membros["professors"]] == ["NOME DOCENTE"]
    with database() as session:
        assert session.scalar(select(Professor.name)) == "NOME DOCENTE"
        despejo = " ".join(
            str(row)
            for tabela in ("classrooms", "professors", "courses")
            for row in session.execute(
                select(ClassroomRow.__table__.metadata.tables[tabela])
            ).all()
        )
    assert "252000000" not in despejo and "Colega" not in despejo


def test_indice_da_turma_encerrada_fica_publico_e_o_da_atual_nem_e_buscado(
    aluno, database, stub_sigaa
):
    stub_sigaa.classrooms.get_classroom_statistics.return_value = (
        StatisticsShare(situation=StudentSituation.APROVADO, percentage=80),
        StatisticsShare(situation=StudentSituation.REPROVADO, percentage=20),
    )
    aluno.get("/classrooms", params={"semester": "all"})
    assert aluno.get("/classrooms/AAA111/statistics").json() == []
    stub_sigaa.classrooms.get_classroom_statistics.assert_not_awaited()
    passada = aluno.get("/classrooms/BBB222/statistics").json()
    assert [s["percentage"] for s in passada] == [80, 20]
    with database() as session:
        turma = session.scalar(
            select(ClassroomRow).where(ClassroomRow.front_end_id == "BBB222")
        )
        assert turma.statistics_synced_at is not None


INDICE = (
    StatisticsShare(situation=StudentSituation.APROVADO, percentage=80),
    StatisticsShare(situation=StudentSituation.REPROVADO, percentage=20),
)


def test_indice_ja_guardado_e_fechado_nao_volta_ao_sigaa(aluno, stub_sigaa):
    stub_sigaa.classrooms.get_classroom_statistics.return_value = INDICE
    aluno.get("/classrooms", params={"semester": "all"})
    primeira = aluno.get("/classrooms/BBB222/statistics").json()
    segunda = aluno.get("/classrooms/BBB222/statistics").json()
    assert primeira == segunda
    assert [s["percentage"] for s in segunda] == [80, 20]
    # a segunda leitura veio do banco, que o primeiro aluno da turma já tinha preenchido
    assert stub_sigaa.classrooms.get_classroom_statistics.await_count == 1


def test_indice_ainda_na_janela_de_consolidacao_e_lido_de_novo(
    aluno, stub_sigaa, monkeypatch
):
    monkeypatch.setattr(academic_calendar, "grades_frozen", lambda *args, **kw: False)
    stub_sigaa.classrooms.get_classroom_statistics.return_value = INDICE
    aluno.get("/classrooms", params={"semester": "all"})
    aluno.get("/classrooms/BBB222/statistics")
    aluno.get("/classrooms/BBB222/statistics")
    assert stub_sigaa.classrooms.get_classroom_statistics.await_count == 2


def _encerrada_em_2026_1(stub_sigaa):
    # 2025.2 está fora do calendário local: lá, tudo já conta como encerrado há muito tempo
    stub_sigaa.classrooms.list_classrooms.return_value = [
        ATUAL,
        PASSADA.model_copy(update={"semester": "2026.1"}),
    ]


def test_indice_igual_renova_a_data_e_passa_a_valer(aluno, stub_sigaa, database, hoje):
    """Lido um dia antes de a tolerância acabar, o índice não podia ficar "aberto" para sempre."""
    from sqlalchemy import update

    hoje(datetime(2026, 7, 30, 12))
    _encerrada_em_2026_1(stub_sigaa)
    stub_sigaa.classrooms.get_classroom_statistics.return_value = INDICE
    aluno.get("/classrooms", params={"semester": "all"})
    aluno.get("/classrooms/BBB222/statistics")
    with database.begin() as session:
        session.execute(
            update(ClassroomRow)
            .where(ClassroomRow.front_end_id == "BBB222")
            .values(statistics_synced_at=datetime(2026, 7, 24, 15, tzinfo=UTC))
        )
    for _ in range(3):
        assert aluno.get("/classrooms/BBB222/statistics").status_code == 200
    # só a primeira voltou ao SIGAA; o índice igual renovou a data e fechou
    assert stub_sigaa.classrooms.get_classroom_statistics.await_count == 2


def test_indice_parcial_e_relido_depois_de_um_dia(aluno, stub_sigaa, database, hoje):
    """O docente consolidou com atraso: 90% "matriculado" não pode valer como índice final."""
    from sqlalchemy import update

    parcial = (
        StatisticsShare(situation=StudentSituation.APROVADO, percentage=10),
        StatisticsShare(situation=StudentSituation.MATRICULADO, percentage=90),
    )
    stub_sigaa.classrooms.get_classroom_statistics.return_value = parcial
    agora = datetime(2026, 7, 30, 15, tzinfo=UTC)

    def lido_em(quando):
        with database.begin() as session:
            session.execute(
                update(ClassroomRow)
                .where(ClassroomRow.front_end_id == "BBB222")
                .values(statistics_synced_at=quando)
            )

    leituras = stub_sigaa.classrooms.get_classroom_statistics
    hoje(datetime(2026, 7, 30, 12))
    _encerrada_em_2026_1(stub_sigaa)
    aluno.get("/classrooms", params={"semester": "all"})
    aluno.get("/classrooms/BBB222/statistics")
    lido_em(agora - timedelta(hours=20))
    aluno.get("/classrooms/BBB222/statistics")
    assert leituras.await_count == 1
    lido_em(agora - timedelta(hours=25))
    leituras.return_value = INDICE
    certo = aluno.get("/classrooms/BBB222/statistics").json()
    assert leituras.await_count == 2 and [s["percentage"] for s in certo] == [80, 20]


def test_notas_em_processamento_so_barram_a_lista_com_historico(
    aluno, stub_sigaa, monkeypatch
):
    from sigaa_client import GradesUnavailable

    stub_sigaa.classrooms.list_grades.side_effect = GradesUnavailable("processando")
    todas = aluno.get("/classrooms", params={"semester": "all"})
    assert todas.status_code == 409 and "matrículas" in todas.json()["detail"]
    # as turmas atuais seguem: nelas a menção é acessória
    monkeypatch.setattr(academic_calendar, "today", lambda: date(2027, 6, 1))
    atuais = aluno.get("/classrooms")
    assert atuais.status_code == 200, atuais.text
    assert atuais.json()[0]["reported_grade"] is None


def test_horario_com_varios_intervalos_planeja_cada_trecho_no_seu():
    horario = "2M12 (11/01/2027 - 15/01/2027), 2M34 3M12 (18/01/2027 - 22/01/2027)"
    timetable = Timetable.parse(horario)
    dias = [date(2027, 1, dia) for dia in (11, 12, 18, 19, 25, 26)]
    assert timetable.plan(dias) == [
        (date(2027, 1, 11), Period(time(8), time(9, 50))),
        (date(2027, 1, 18), Period(time(10), time(11, 50))),
        (date(2027, 1, 19), Period(time(8), time(9, 50))),
    ]
    assert timetable.period(date(2027, 1, 12), 0) is None
    # sem datas, tudo continua semanal
    assert len(Timetable.parse("2M12 3M12").plan(dias)) == 6


def test_indice_vazio_guardado_nunca_vale(aluno, stub_sigaa):
    stub_sigaa.classrooms.get_classroom_statistics.return_value = ()
    aluno.get("/classrooms", params={"semester": "all"})
    aluno.get("/classrooms/BBB222/statistics")
    aluno.get("/classrooms/BBB222/statistics")
    assert stub_sigaa.classrooms.get_classroom_statistics.await_count == 2


def test_lote_le_a_lista_uma_vez_e_diz_de_onde_veio_cada_indice(aluno, stub_sigaa):
    stub_sigaa.classrooms.get_classroom_statistics.return_value = INDICE
    antes = stub_sigaa.classrooms.list_classrooms.await_count
    primeira = aluno.get(
        "/classrooms/statistics", params=[("ids", "AAA111"), ("ids", "BBB222")]
    )
    assert primeira.status_code == 200, primeira.text
    por_id = {item["classroom_id"]: item for item in primeira.json()}
    # a atual nem é buscada; a encerrada veio do SIGAA na primeira vez
    assert por_id["AAA111"]["shares"] == []
    assert por_id["BBB222"]["source"] == "sigaa"
    assert stub_sigaa.classrooms.list_classrooms.await_count - antes == 1

    segunda = aluno.get("/classrooms/statistics", params=[("ids", "BBB222")]).json()
    assert segunda[0]["source"] == "servidor"
    assert [s["percentage"] for s in segunda[0]["shares"]] == [80, 20]
    assert stub_sigaa.classrooms.get_classroom_statistics.await_count == 1


def test_lote_omite_turma_de_outro_aluno_e_recusa_id_invalido(aluno, stub_sigaa):
    stub_sigaa.classrooms.get_classroom_statistics.return_value = INDICE
    resposta = aluno.get(
        "/classrooms/statistics", params=[("ids", "ZZZ999"), ("ids", "BBB222")]
    ).json()
    assert [item["classroom_id"] for item in resposta] == ["BBB222"]
    assert (
        aluno.get("/classrooms/statistics", params=[("ids", "a b")]).status_code == 422
    )
    assert aluno.get("/classrooms/statistics").status_code == 422


def test_lote_reduz_as_idas_ao_sigaa_e_o_segundo_aluno_nem_busca_o_grafico(
    client, cookies, stub_sigaa
):
    """Seis turmas encerradas: antes eram 6 leituras da lista e 6 gráficos; agora 1 e, na segunda vez, 0."""
    turmas = [
        Classroom(
            id=f"T{n:02d}",
            number="01",
            semester="2025.2",
            subject=Subject(code=f"MAT{n:04d}", name=f"MATERIA {n}", hours=60),
        )
        for n in range(6)
    ]
    stub_sigaa.classrooms.list_classrooms.return_value = turmas
    stub_sigaa.classrooms.get_classroom_statistics.return_value = INDICE
    client.cookies.update(cookies(refresh=CREDENCIAIS))
    ids = [("ids", turma.id) for turma in turmas]

    listas = stub_sigaa.classrooms.list_classrooms.await_count
    graficos = stub_sigaa.classrooms.get_classroom_statistics.await_count
    primeira = client.get("/classrooms/statistics", params=ids).json()
    assert {item["source"] for item in primeira} == {"sigaa"}
    assert stub_sigaa.classrooms.list_classrooms.await_count - listas == 1
    assert stub_sigaa.classrooms.get_classroom_statistics.await_count - graficos == 6

    # outro aluno das mesmas turmas: tudo sai do banco
    listas = stub_sigaa.classrooms.list_classrooms.await_count
    graficos = stub_sigaa.classrooms.get_classroom_statistics.await_count
    segunda = client.get("/classrooms/statistics", params=ids).json()
    assert {item["source"] for item in segunda} == {"servidor"}
    assert stub_sigaa.classrooms.list_classrooms.await_count - listas == 1
    assert stub_sigaa.classrooms.get_classroom_statistics.await_count - graficos == 0


def test_lote_de_participantes_le_a_lista_uma_vez_e_so_docente_fica_no_banco(
    aluno, database, stub_sigaa
):
    stub_sigaa.classrooms.list_classroom_members.return_value = [
        ClassroomMember(
            name="NOME DOCENTE", role=ClassroomRole.PROFESSOR, email="docente@unb.br"
        ),
        ClassroomMember(
            name="Colega Dois",
            role=ClassroomRole.ALUNO,
            registration="252000000",
            course="ENGENHARIA DE SOFTWARE",
            unit="FCTE",
        ),
    ]
    listas = stub_sigaa.classrooms.list_classrooms.await_count
    resposta = aluno.get(
        "/classrooms/members",
        params=[("ids", "AAA111"), ("ids", "BBB222"), ("ids", "ZZZ999")],
    )
    assert resposta.status_code == 200, resposta.text
    por_id = {item["classroom_id"]: item["members"] for item in resposta.json()}
    # ZZZ999 não é do aluno e fica de fora
    assert set(por_id) == {"AAA111", "BBB222"}
    assert [m["name"] for m in por_id["AAA111"]["students"]] == ["Colega Dois"]
    assert stub_sigaa.classrooms.list_classrooms.await_count - listas == 1
    assert stub_sigaa.classrooms.list_classroom_members.await_count == 2
    with database() as session:
        despejo = " ".join(
            str(row)
            for tabela in ("classrooms", "professors", "courses", "lessons")
            for row in session.execute(
                select(ClassroomRow.__table__.metadata.tables[tabela])
            ).all()
        )
    assert "252000000" not in despejo and "Colega" not in despejo


def test_lote_de_participantes_pula_a_turma_que_falhou(aluno, stub_sigaa):
    stub_sigaa.classrooms.list_classroom_members.side_effect = [
        SigaaError("fora do ar"),
        [ClassroomMember(name="Docente", role=ClassroomRole.PROFESSOR)],
    ]
    resposta = aluno.get(
        "/classrooms/members", params=[("ids", "AAA111"), ("ids", "BBB222")]
    ).json()
    assert [item["classroom_id"] for item in resposta] == ["BBB222"]


def test_lote_de_frequencia_nao_grava_a_presenca_e_le_a_lista_uma_vez(
    aluno, stub_sigaa, hoje
):
    hoje(datetime(2026, 9, 25, 18))
    stub_sigaa.classrooms.get_classroom_frequency.return_value = _frequencia(
        AttendanceEntry(
            occurred_on=date(2026, 9, 22), status=AttendanceStatus.FALTA, absences=2
        ),
    )
    listas = stub_sigaa.classrooms.list_classrooms.await_count
    resposta = aluno.get(
        "/classrooms/frequencies", params=[("ids", "AAA111"), ("ids", "ZZZ999")]
    )
    assert resposta.status_code == 200, resposta.text
    itens = resposta.json()
    assert [item["classroom"]["id"] for item in itens] == ["AAA111"]
    assert ("2026-09-22", "falta") in {
        (l["occurred_on"], l["status"]) for l in itens[0]["frequency"]["lessons"]
    }
    assert stub_sigaa.classrooms.list_classrooms.await_count - listas == 1
    assert aluno.get("/classrooms/frequencies").status_code == 422
    assert (
        aluno.get("/classrooms/frequencies", params=[("ids", "a b")]).status_code == 422
    )
    # a situação da aula (falta) é do aluno: a tabela de aulas nem tem onde guardá-la
    colunas = {c.name for c in Lesson.__table__.columns}
    assert not colunas & {"status", "absences", "registration", "student_id"}


def _frequencia(*entries):
    return ClassroomFrequency(
        progress=ClassroomProgress(taught=30, total=90, percentage=33),
        frequency=ClassroomAttendance(
            entries=entries,
            attended=1,
            registered=2,
            registered_percentage=50,
            total=90,
            total_percentage=2,
        ),
    )


def test_frequencia_vem_do_sigaa_e_nao_fica_no_banco(aluno, database, stub_sigaa, hoje):
    hoje(datetime(2026, 9, 25, 18))
    stub_sigaa.classrooms.get_classroom_frequency.return_value = _frequencia(
        AttendanceEntry(
            occurred_on=date(2026, 9, 22), status=AttendanceStatus.FALTA, absences=2
        ),
        AttendanceEntry(
            occurred_on=date(2026, 9, 24), status=AttendanceStatus.PRESENTE
        ),
        # reposição num sábado, fora do horário
        AttendanceEntry(
            occurred_on=date(2026, 9, 19), status=AttendanceStatus.PRESENTE
        ),
    )
    resposta = aluno.get("/classrooms/AAA111/frequency")
    assert resposta.status_code == 200
    view = resposta.json()
    por_dia = {(l["occurred_on"], l["status"]) for l in view["lessons"]}
    assert ("2026-09-22", "falta") in por_dia
    assert ("2026-09-24", "presente") in por_dia
    assert ("2026-09-19", "presente") in por_dia
    assert view["progress"] == {"taught": 30, "total": 90, "percentage": 33}
    assert view["totals"]["max_absences"] == 22
    assert all(l["marked"] is False for l in view["lessons"])
    assert view["upcoming"][0]["occurred_on"] == "2026-09-29"

    with database() as session:
        turma = session.scalar(
            select(ClassroomRow).where(ClassroomRow.front_end_id == "AAA111")
        )
        assert turma.progress_taught == 30
        fora_do_plano = session.scalars(
            select(Lesson.occurred_on).where(Lesson.scheduled.is_(False))
        ).all()
        # 19 é sábado e 22 e 24 caem na semana universitária: fora do plano
        assert sorted(fora_do_plano) == [
            date(2026, 9, 19),
            date(2026, 9, 22),
            date(2026, 9, 24),
        ]

    # o SIGAA retirou a reposição: a aula fora do plano some
    stub_sigaa.classrooms.get_classroom_frequency.return_value = _frequencia(
        AttendanceEntry(
            occurred_on=date(2026, 9, 22), status=AttendanceStatus.FALTA, absences=2
        ),
    )
    view = aluno.get("/classrooms/AAA111/frequency").json()
    assert "2026-09-19" not in {l["occurred_on"] for l in view["lessons"]}
    # a presença de antes não ficou guardada em lugar nenhum
    assert ("2026-09-24", "presente") not in {
        (l["occurred_on"], l["status"]) for l in view["lessons"]
    }
    # marcar aula no servidor não existe mais: as marcações ficam no navegador
    assert aluno.patch("/classrooms/AAA111/frequency/lessons", json=[]).status_code in (
        404,
        405,
    )


def test_frequencia_de_todas_as_atuais_em_sequencia(aluno, stub_sigaa):
    stub_sigaa.classrooms.get_classroom_frequency.return_value = _frequencia()
    resultado = aluno.get("/classrooms/frequency").json()
    assert [item["classroom"]["id"] for item in resultado] == ["AAA111"]
    stub_sigaa.classrooms.get_classroom_frequency.assert_awaited_once_with("AAA111")


def test_erro_do_sigaa_nao_vira_frequencia_vazia(aluno, stub_sigaa):
    stub_sigaa.classrooms.get_classroom_frequency.side_effect = ClassroomNotFound("x")
    assert aluno.get("/classrooms/AAA111/frequency").status_code == 404


def test_frequencia_exige_login(client, stub_sigaa):
    assert client.get("/classrooms/AAA111/frequency").status_code == 401
    assert client.get("/classrooms").status_code == 401


def _post(id_, type_, title, day, **fields):
    return ClassroomPost(id=id_, type=type_, title=title, published_on=day, **fields)


def test_postagens_vem_do_sigaa_e_a_noticia_traz_o_texto_so_no_detalhe(
    aluno, stub_sigaa
):
    stub_sigaa.classrooms.list_classroom_posts.return_value = [
        _post("news:1", PostType.NEWS, "Aviso", date(2026, 9, 1), content="resumo"),
        _post(
            "topic:" + "a" * 64,
            PostType.TOPIC,
            "Tópico",
            date(2026, 9, 3),
            content="Texto",
        ),
    ]
    stub_sigaa.classrooms.get_classroom_news.return_value = News(
        id=1, title="Aviso", published_on=date(2026, 9, 1), content="Texto completo"
    )
    lista = aluno.get("/classrooms/AAA111/posts").json()
    assert [(p["title"], p["content"]) for p in lista] == [
        ("Tópico", "Texto"),
        ("Aviso", None),
    ]
    assert all(p["classroom_sigaa_id"] == 1614141 for p in lista)
    assert [
        p["id"]
        for p in aluno.get("/classrooms/AAA111/posts", params={"type": "news"}).json()
    ] == ["news:1"]

    detalhe = aluno.get("/classrooms/AAA111/posts/news:1").json()
    assert detalhe["content"] == "Texto completo"
    stub_sigaa.classrooms.get_classroom_news.assert_awaited_once_with("AAA111", 1)
    assert (
        aluno.get(f"/classrooms/AAA111/posts/topic:{'a' * 64}").json()["title"]
        == "Tópico"
    )
    assert aluno.get(f"/classrooms/AAA111/posts/topic:{'b' * 64}").status_code == 404


def test_noticias_recentes_das_turmas_atuais(aluno, stub_sigaa):
    stub_sigaa.classrooms.list_classroom_posts.return_value = [
        _post(f"news:{n}", PostType.NEWS, f"Aviso {n}", date(2026, 9, n))
        for n in range(1, 8)
    ]
    feed = aluno.get("/posts/news").json()
    assert [item["post"]["title"] for item in feed["items"]] == [
        "Aviso 7",
        "Aviso 6",
        "Aviso 5",
        "Aviso 4",
        "Aviso 3",
    ]
    assert feed["items"][0]["classroom"]["id"] == "AAA111"


# --- Docentes da lista de participantes ---------------------------------------------------


async def _turma_publica(async_database) -> ClassroomRow:
    async with async_database() as session:
        rows = await ClassroomRepository(session).save_public([ATUAL], datetime.now())
        await session.commit()
        return rows["AAA111"]


async def _salvar_docentes(async_database, classroom_id, members):
    async with async_database() as session:
        await ClassroomRepository(session).save_professor_members(classroom_id, members)
        await session.commit()


async def _docentes(async_database, classroom_id) -> list[Professor]:
    async with async_database() as session:
        classroom = await session.get_one(ClassroomRow, classroom_id)
        return list(classroom.professors)


def _docente(name, **fields):
    return ClassroomMember(name=name, role=ClassroomRole.PROFESSOR, **fields)


async def test_docente_fora_do_catalogo_e_criado_e_atualizado_pela_turma(
    async_database,
):
    turma = await _turma_publica(async_database)
    docente = _docente(
        "NOME DOCENTE", person_id=42, photo="a.jpg", unit="CAMPUS UNB GAMA: FCTE"
    )
    await _salvar_docentes(async_database, turma.id, [docente])
    await _salvar_docentes(
        async_database, turma.id, [docente.model_copy(update={"photo": "b.jpg"})]
    )
    (achado,) = await _docentes(async_database, turma.id)
    assert (achado.siape, achado.person_id, achado.photo, achado.unit_id) == (
        None,
        42,
        "b.jpg",
        673,
    )


async def test_docente_casa_com_o_catalogo_pelo_nome_sem_acento_nem_caixa(
    async_database,
):
    async with async_database() as session:
        session.add(Professor(siape=1, name="José  Araújo", unit_id=673))
        await session.commit()
    turma = await _turma_publica(async_database)
    await _salvar_docentes(
        async_database, turma.id, [_docente("JOSE ARAUJO", email="j@unb.br")]
    )
    (achado,) = await _docentes(async_database, turma.id)
    assert (achado.siape, achado.email) == (1, "j@unb.br")


async def test_docente_nao_completa_email_pessoal_da_turma(async_database):
    async with async_database() as session:
        session.add(Professor(siape=1, name="José Araújo", unit_id=673))
        await session.commit()
    turma = await _turma_publica(async_database)
    await _salvar_docentes(
        async_database, turma.id, [_docente("JOSE ARAUJO", email="j@gmail.com")]
    )
    (achado,) = await _docentes(async_database, turma.id)
    assert achado.email is None
    async with async_database() as session:
        (institucional,) = await save_professors(
            session, [SeenProfessor(name="JOSE ARAUJO", email="j@unb.br")]
        )
        assert institucional.email == "j@unb.br"


PLANO_DE_ENSINO = ClassroomTeachingPlan(
    methodology="Aulas **práticas**.",
    assessment_procedures="Média das provas.",
    office_hours=None,
    schedule=(
        TeachingPlanScheduleEntry(
            start_date=date(2026, 8, 11),
            end_date=date(2026, 9, 17),
            description="Material A1",
        ),
    ),
    assessments=(
        TeachingPlanAssessment(date=date(2026, 10, 29), description="Avaliação A2"),
    ),
    basic_references=(
        TeachingPlanReference(material_type="Outros", description="Álgebra."),
    ),
    complementary_references=(),
)


@pytest.mark.parametrize("classroom_id", ["AAA111", "1614141"])
def test_consulta_plano_de_ensino_pelos_dois_identificadores_sem_gravar_no_banco(
    aluno, database, stub_sigaa, classroom_id
):
    stub_sigaa.classrooms.get_classroom_teaching_plan.return_value = PLANO_DE_ENSINO
    resposta = aluno.get(f"/classrooms/{classroom_id}/teaching-plan")
    assert resposta.status_code == 200
    assert resposta.json() == PLANO_DE_ENSINO.model_dump(mode="json")
    assert resposta.json()["schedule"][0]["start_date"] == "2026-08-11"
    stub_sigaa.classrooms.get_classroom_teaching_plan.assert_awaited_once_with("AAA111")
    with database() as session:
        colunas = set(ClassroomRow.__table__.columns.keys())
        assert "teaching_plan" not in colunas
        despejo = " ".join(
            str(row) for row in session.execute(select(ClassroomRow.__table__)).all()
        )
    assert "Material A1" not in despejo


def test_plano_de_ensino_ausente_retorna_200_com_null(aluno, stub_sigaa):
    stub_sigaa.classrooms.get_classroom_teaching_plan.return_value = None
    resposta = aluno.get("/classrooms/AAA111/teaching-plan")
    assert resposta.status_code == 200
    assert resposta.json() is None


def test_plano_de_ensino_exige_login_e_documenta_openapi(client):
    assert client.get("/classrooms/AAA111/teaching-plan").status_code == 401

    spec = client.get("/openapi.json").json()
    responses = spec["paths"]["/classrooms/{classroom_id}/teaching-plan"]["get"][
        "responses"
    ]
    assert responses["200"]["content"]["application/json"]["schema"]["anyOf"] == [
        {"$ref": "#/components/schemas/ClassroomTeachingPlan"},
        {"type": "null"},
    ]
    assert {"401", "404", "502"} <= responses.keys()


def test_plano_de_ensino_valida_turma_e_propaga_erro_de_parsing(aluno, stub_sigaa):
    assert aluno.get("/classrooms/CCC333/teaching-plan").status_code == 404
    stub_sigaa.classrooms.get_classroom_teaching_plan.assert_not_awaited()

    stub_sigaa.classrooms.get_classroom_teaching_plan.side_effect = SigaaParseError(
        "Layout mudou"
    )
    assert aluno.get("/classrooms/AAA111/teaching-plan").status_code == 502


@pytest.mark.parametrize("size, status", [(4, 200), (9, 413)])
def test_baixa_apenas_da_propria_turma_com_limite_e_sem_cache(
    aluno, stub_sigaa, monkeypatch, size, status
):
    monkeypatch.setattr("api.modules.classrooms.router._MAX_MATERIAL_BYTES", 8)
    post_id = f"material:{'a' * 64}"
    closed = []

    async def chunks():
        yield b"x" * size

    @asynccontextmanager
    async def download(classroom_id, material_id):
        assert (classroom_id, material_id) == ("AAA111", post_id)
        try:
            yield MaterialFile(
                content=chunks(), filename="Aula ç.pdf", content_type="application/pdf"
            )
        finally:
            closed.append(True)

    monkeypatch.setattr(
        stub_sigaa.classrooms, "download_classroom_material", download, raising=False
    )
    assert aluno.post(f"/classrooms/CCC333/posts/{post_id}/download").status_code == 404
    response = aluno.post(f"/classrooms/AAA111/posts/{post_id}/download")
    assert response.status_code == status
    assert response.headers["cache-control"] == "no-store"
    assert closed == [True]
    if status == 200:
        assert response.content == b"xxxx"
        assert response.headers["content-type"] == "application/octet-stream"
        assert (
            response.headers["content-disposition"]
            == "attachment; filename*=UTF-8''Aula%20%C3%A7.pdf"
        )


def test_download_do_topico_exige_login(client):
    assert (
        client.post(
            f"/classrooms/AAA111/posts/material:{'a' * 64}/download"
        ).status_code
        == 401
    )


async def test_aluno_na_lista_de_docentes_nao_entra_no_catalogo(async_database):
    turma = await _turma_publica(async_database)
    await _salvar_docentes(
        async_database,
        turma.id,
        [_docente("NOME DOCENTE"), _docente("COLEGA", registration="252000000")],
    )
    assert [p.name for p in await _docentes(async_database, turma.id)] == [
        "NOME DOCENTE"
    ]


def test_sem_secao_de_docentes_mostra_os_alunos_e_mantem_os_docentes_guardados(
    aluno, stub_sigaa
):
    colega = ClassroomMember(
        name="Colega Dois", role=ClassroomRole.ALUNO, registration="252000000"
    )
    stub_sigaa.classrooms.list_classroom_members.side_effect = [
        [ClassroomMember(name="NOME DOCENTE", role=ClassroomRole.PROFESSOR), colega],
        SigaaParseError("Lista de docentes não encontrada na turma."),
        [colega],
    ]
    antes = aluno.get("/classrooms/AAA111/members").json()
    depois = aluno.get("/classrooms/AAA111/members").json()
    assert antes == depois
    assert [p["name"] for p in depois["professors"]] == ["NOME DOCENTE"]
    assert stub_sigaa.classrooms.list_classroom_members.await_args.kwargs == {
        "allow_missing_faculty": True
    }


def test_turma_so_com_noticia_abre_na_segunda_leitura(aluno, stub_sigaa):
    noticia = _post("news:1", PostType.NEWS, "Aviso", date(2026, 9, 1))
    stub_sigaa.classrooms.list_classroom_posts.side_effect = [
        SigaaParseError("Página principal sem tópicos nem aviso de turma vazia."),
        [noticia],
    ]
    resposta = aluno.get("/classrooms/AAA111/posts")
    assert resposta.status_code == 200, resposta.text
    assert [p["title"] for p in resposta.json()] == ["Aviso"]


def test_lote_de_indices_pula_a_turma_que_falhou_e_a_consulta_unica_avisa(
    client, cookies, stub_sigaa
):
    stub_sigaa.classrooms.list_classrooms.return_value = [
        Classroom(
            id=f"T{n}",
            number="01",
            semester="2025.2",
            subject=Subject(code=f"MAT000{n}", name=f"MATERIA {n}", hours=60),
        )
        for n in range(2)
    ]
    client.cookies.update(cookies(refresh=CREDENCIAIS))
    stub_sigaa.classrooms.get_classroom_statistics.side_effect = [
        SigaaError("fora do ar"),
        INDICE,
    ]
    lote = client.get("/classrooms/statistics", params=[("ids", "T0"), ("ids", "T1")])
    assert lote.status_code == 200, lote.text
    assert [len(item["shares"]) for item in lote.json()] == [2]

    stub_sigaa.classrooms.get_classroom_statistics.side_effect = SigaaError("fora")
    falhou = "T0" if lote.json()[0]["classroom_id"] == "T1" else "T1"
    assert client.get(f"/classrooms/{falhou}/statistics").status_code == 502
