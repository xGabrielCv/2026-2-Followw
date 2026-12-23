from datetime import UTC, datetime

from api.modules.admin import protections


def _sistema(arquivos: dict[str, str]):
    return arquivos.get


def _estados(linhas: list[dict]) -> dict[str, str]:
    return {linha["label"]: linha["state"] for linha in linhas}


def test_servidor_preparado_aparece_protegido(monkeypatch) -> None:
    monkeypatch.setattr(protections.settings, "brazil_only", True)
    monkeypatch.setattr(protections.settings, "environment", "production")
    monkeypatch.setattr(protections.settings, "rate_limit_backend", "postgres")
    linhas = protections.report(
        1200,
        datetime(2026, 12, 23, tzinfo=UTC),
        read=_sistema(
            {
                "/proc/sys/kernel/yama/ptrace_scope": "3",
                "/proc/cmdline": "root=/dev/sda1 lockdown=confidentiality",
                "/sys/fs/cgroup/memory.swap.max": "0",
            }
        ),
    )
    estados = _estados(linhas)

    assert estados["Depurador bloqueado no sistema"] == "ok"
    assert estados["Kernel travado"] == "ok"
    assert estados["Sem swap"] == "ok"
    assert estados["Só endereços do Brasil (exigido pela implantação)"] == "ok"
    assert "1200 faixas" in str(linhas)


def test_o_que_esta_aberto_vira_aviso(monkeypatch) -> None:
    monkeypatch.setattr(protections.settings, "brazil_only", True)
    estados = _estados(
        protections.report(
            0,
            None,
            read=_sistema(
                {
                    "/proc/sys/kernel/yama/ptrace_scope": "1",
                    "/sys/kernel/security/lockdown": "[none] integrity confidentiality",
                    "/proc/meminfo": "MemTotal: 100 kB\nSwapTotal:       2048 kB",
                }
            ),
        )
    )

    assert estados["Depurador bloqueado no sistema"] == "warn"
    assert estados["Kernel travado"] == "warn"
    assert estados["Sem swap"] == "warn"
    assert estados["Só endereços do Brasil (exigido pela implantação)"] == "warn"


def test_fora_do_linux_nao_afirma_nada() -> None:
    estados = _estados(protections.report(0, None, read=_sistema({})))

    assert estados["Depurador bloqueado no sistema"] == "unknown"
    assert estados["Kernel travado"] == "unknown"
    assert estados["Sem swap"] == "unknown"
