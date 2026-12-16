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
