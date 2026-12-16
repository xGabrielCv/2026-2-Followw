import asyncio
import importlib
import sys
from collections import Counter
from datetime import date
from pathlib import Path

from api.modules.sync.schedule import SOURCES, SyncSettings
from api.modules.sync.sources import cause


def test_equivalencias_sao_uma_fonte_configuravel():
    settings = SyncSettings(equivalences_time="04:30", equivalences_enabled=False)
    assert "equivalences" in SOURCES
    assert settings.times_for("equivalences") == ["04:30"]
    assert not settings.enabled_for("equivalences")


def test_causa_da_falha_vem_da_excecao_do_coletor_sem_credenciais():
    output = """Traceback (most recent call last):
  File "collect_curricula.py", line 1, in <module>
RuntimeError: Falha no curso 414924: http://aluno:segredo@proxy fora do ar
subprocess.CalledProcessError: Command returned non-zero exit status 1.
"""
    assert cause(output) == (
        "RuntimeError: Falha no curso 414924: http://aluno:***@proxy fora do ar"
    )
    assert cause("tudo certo") == ""


def _coletor():
    scripts = Path(__file__).parents[4] / "packages" / "sigaa-client" / "scripts"
    sys.path.insert(0, str(scripts))
    return importlib.import_module("collect_subjects")


def test_componente_sem_turma_e_relido_quatro_vezes_menos():
    coletor = _coletor()
    codigos = {f"XYZ{n:04d}" for n in range(280)}
    com_turma = {code for code in codigos if code.endswith(("0", "1"))}
    dias = [date.fromordinal(739000 + n) for n in range(28)]
    vezes: Counter[str] = Counter()
    for dia in dias:
        fatia = (dia.toordinal() % 7, 7)
        vezes.update(coletor.due_codes(codigos, fatia, com_turma, dia))
    assert {vezes[code] for code in com_turma} == {4}
    assert {vezes[code] for code in codigos - com_turma} == {1}


def test_codigo_ausente_recente_nao_e_perguntado_de_novo(monkeypatch):
    coletor = _coletor()
    pedidos: list[set[str]] = []

    async def catalogo(codes, failed, workers=1):
        pedidos.append(set(codes))
        return []

    async def matrizes(codes, sources, failed, workers=1):
        return []

    monkeypatch.setattr(coletor, "from_catalog", catalogo)
    monkeypatch.setattr(coletor, "from_matrices", matrizes)
    hoje = date(2026, 12, 16)
    ausentes = {"OLD0001": "2026-12-01", "OLD0002": "2026-10-01"}
    linhas = [{"code": "AAA0001", "prerequisites": "OLD0001 E OLD0002"}]
    asyncio.run(
        coletor.resolve_catalog(linhas, set(), {}, {}, absent=ausentes, today=hoje)
    )
    assert pedidos == [{"OLD0002"}]
    assert ausentes["OLD0002"] == "2026-12-16"
