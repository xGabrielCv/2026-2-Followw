"""Acompanhamento da publicação: lê o registro do update.sh e confere o GitHub, só em leitura."""

import json
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from pydantic import ValidationError

from api import deploy_watch
from api.deploy_watch import DeployWatchConfig

NOVO = "b" * 40
VELHO = "a" * 40
CONFIG = DeployWatchConfig()


def _registro(tmp_path, **extra):
    item = {
        "state": "sucesso",
        "message": "No ar",
        "from": "aaaaaaaa",
        "to": "bbbbbbbb",
        "commit": VELHO,
        "subject": "Ajusta o painel",
        "mode": "tunnel",
        "branch": "main",
        "started_at": "2026-12-19T10:00:00Z",
        "finished_at": "2026-12-19T10:03:00Z",
        **extra,
    }
    (tmp_path / "last-deploy.json").write_text(json.dumps(item), encoding="utf-8")
    (tmp_path / "running-commit").write_text(VELHO + "\n", encoding="utf-8")
    return item


def test_sem_pasta_de_registro_nao_ha_o_que_mostrar(tmp_path):
    status = deploy_watch.read_deploy_status(tmp_path / "nao-existe")
    assert status == {
        "schedule": None,
        "available": False,
        "last": None,
        "history": [],
        "running": None,
        "backup_at": None,
    }


def test_le_ultimo_resultado_historico_e_commit_no_ar(tmp_path):
    item = _registro(tmp_path)
    linhas = [json.dumps({**item, "subject": f"v{n}"}) for n in range(3)]
    (tmp_path / "history.jsonl").write_text("\n".join(linhas) + "\n", encoding="utf-8")
    status = deploy_watch.read_deploy_status(tmp_path)
    assert status["available"] and status["running"] == VELHO
    assert status["last"]["state"] == "sucesso"
    # mais novo primeiro
    assert [h["subject"] for h in status["history"]] == ["v2", "v1", "v0"]


def test_letra_cortada_no_meio_nao_derruba_a_tela(tmp_path):
    item = _registro(tmp_path)
    linha = json.dumps({**item, "subject": "Descri@@"}, ensure_ascii=False)
    # "ç" cortado no meio, como um corte por bytes deixa
    cortada = linha.encode().replace(b"@@", "ç".encode()[:1]) + b"\n"
    (tmp_path / "history.jsonl").write_bytes(cortada)
    (tmp_path / "last-deploy.json").write_bytes(cortada)
    status = deploy_watch.read_deploy_status(tmp_path)
    assert status["last"]["state"] == "sucesso"
    assert [entry["state"] for entry in status["history"]] == ["sucesso"]


def test_aviso_de_banco_acompanha_os_arquivos_que_existem():
    raiz = Path(__file__).resolve().parents[4]
    modelos = [
        str(path.relative_to(raiz)).replace("\\", "/")
        for path in (raiz / "apps/api/api").rglob("*.py")
        if re.search(
            r"^class \w+\(.*\bBase\b.*\):",
            path.read_text(encoding="utf-8"),
            re.MULTILINE,
        )
        and path.name != "base.py"
    ]
    esperados = [*modelos, "apps/api/api/db/updates.py", "apps/api/api/db/security.py"]
    arquivos = [{"filename": name} for name in [*esperados, "apps/api/api/main.py"]]
    resumo = deploy_watch._summarize_compare({"files": arquivos})
    assert len(modelos) > 3 and resumo["migrations"] == esperados
    muitos = {"files": [{"filename": f"a/{i}.ts"} for i in range(300)]}
    assert deploy_watch._summarize_compare(muitos)["files_capped"] is True


def test_registro_com_lixo_e_ignorado_sem_quebrar(tmp_path):
    (tmp_path / "last-deploy.json").write_text("{nao é json", encoding="utf-8")
    (tmp_path / "running-commit").write_text("não-é-um-commit", encoding="utf-8")
    (tmp_path / "history.jsonl").write_text(
        'lixo\n{"state":"qualquer"}\n["lista"]\n', encoding="utf-8"
    )
    status = deploy_watch.read_deploy_status(tmp_path)
    assert status["last"] is None and status["running"] is None
    assert status["history"] == []


def test_campos_do_registro_sao_aparados_e_commit_invalido_some(tmp_path):
    _registro(tmp_path, message="x" * 5000, commit="<script>")
    last = deploy_watch.read_deploy_status(tmp_path)["last"]
    assert len(last["message"]) == 300 and last["commit"] == ""


@pytest.mark.parametrize(
    "campos",
    [
        {"repo": "so-um-nome"},
        {"repo": "dono/nome; rm -rf /"},
        {"repo": "dono/nome/extra"},
        {"repo": "https://github.com/dono/nome"},
        {"branch": "main;ls"},
        {"branch": "a b"},
        {"branch": "a..b"},
        {"branch": "/main"},
        {"repo": "dono/.."},
        {"interval_minutes": 1},
        {"interval_minutes": 99999},
        {"url": "https://exemplo.com"},
    ],
)
def test_configuracao_recusa_valores_perigosos(campos):
    with pytest.raises(ValidationError):
        DeployWatchConfig(**campos)


def _cliente(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def _commit(sha, mensagem="Titulo\n\ncorpo longo"):
    return {
        "sha": sha,
        "html_url": f"https://github.com/dono/nome/commit/{sha}",
        "commit": {"message": mensagem, "committer": {"date": "2026-12-19T12:00:00Z"}},
    }


async def test_igual_ao_que_esta_no_ar_nao_pede_comparacao():
    chamadas = []

    def handler(request):
        chamadas.append(request.url.path)
        return httpx.Response(200, json=_commit(NOVO))

    async with _cliente(handler) as client:
        result = await deploy_watch.fetch_github(CONFIG, NOVO, client)
    assert result["head"]["message"] == "Titulo"
    assert result["compare"]["status"] == "identical"
    assert len(chamadas) == 1 and chamadas[0].endswith("/commits/main")


async def test_atrasado_traz_commits_arquivos_e_migracoes():
    def handler(request):
        if "/compare/" in request.url.path:
            assert request.url.path.endswith(f"{VELHO}...{NOVO}")
            return httpx.Response(
                200,
                json={
                    "status": "ahead",
                    "ahead_by": 2,
                    "behind_by": 0,
                    "total_files": 3,
                    "commits": [
                        {
                            "sha": "1" * 40,
                            "commit": {
                                "message": "Primeiro\n\nx",
                                "committer": {"date": "d1"},
                            },
                        },
                        {
                            "sha": "2" * 40,
                            "commit": {
                                "message": "Segundo",
                                "committer": {"date": "d2"},
                            },
                        },
                    ],
                    "files": [
                        {"filename": "apps/api/api/db/updates.py"},
                        {"filename": "deploy/update.sh"},
                        {"filename": "apps/web/src/x.ts"},
                    ],
                },
            )
        return httpx.Response(200, json=_commit(NOVO))

    async with _cliente(handler) as client:
        result = await deploy_watch.fetch_github(CONFIG, VELHO, client)
    compare = result["compare"]
    assert compare["ahead_by"] == 2 and compare["files"] == 3
    assert [c["message"] for c in compare["commits"]] == ["Segundo", "Primeiro"]
    assert compare["migrations"] == ["apps/api/api/db/updates.py"]
    assert compare["files_capped"] is False
    assert compare["touches_deploy"] is True
    assert compare["areas"] == {"apps/api": 1, "deploy": 1, "apps/web": 1}


async def test_limite_do_github_vira_mensagem_e_nao_excecao():
    def handler(request):
        return httpx.Response(
            403,
            headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": "1893456000"},
        )

    async with _cliente(handler) as client:
        result = await deploy_watch.fetch_github(CONFIG, VELHO, client)
    assert "limitou" in result["error"]


async def test_repositorio_inexistente_e_falha_de_rede_sao_erros_amigaveis():
    async with _cliente(lambda r: httpx.Response(404)) as client:
        assert (
            "não encontrado"
            in (await deploy_watch.fetch_github(CONFIG, None, client))["error"]
        )

    def cai(request):
        raise httpx.ConnectError("sem rede")

    async with _cliente(cai) as client:
        assert (
            "Não consegui"
            in (await deploy_watch.fetch_github(CONFIG, None, client))["error"]
        )


async def test_consulta_so_vai_ao_github_e_nunca_leva_credencial():
    vistos = []

    def handler(request):
        vistos.append(request)
        return httpx.Response(200, json=_commit(NOVO))

    async with _cliente(handler) as client:
        await deploy_watch.fetch_github(CONFIG, None, client)
    (pedido,) = vistos
    assert pedido.url.host == "api.github.com" and pedido.method == "GET"
    assert "authorization" not in pedido.headers and "cookie" not in pedido.headers


@pytest.mark.parametrize(
    ("running", "head", "compare", "esperado"),
    [
        (NOVO, NOVO, {"status": "identical"}, "em_dia"),
        (VELHO, NOVO, {"status": "ahead"}, "atrasado"),
        (NOVO, VELHO, {"status": "behind"}, "adiantado"),
        (VELHO, NOVO, {"status": "diverged"}, "divergente"),
        (None, NOVO, None, "sem_registro"),
    ],
)
def test_situacao(running, head, compare, esperado):
    github = {"head": {"sha": head}, "compare": compare}
    assert deploy_watch.verdict_of(CONFIG, {"running": running}, github) == esperado


def test_situacao_de_erro_e_de_desligado():
    assert deploy_watch.verdict_of(CONFIG, {"running": VELHO}, {"error": "x"}) == "erro"
    off = DeployWatchConfig(enabled=False)
    assert deploy_watch.verdict_of(off, {"running": VELHO}, {}) == "desligado"


def test_intervalo_escolhido_manda_quando_consultar(tmp_path, monkeypatch):
    monkeypatch.setattr(deploy_watch, "RESULT_FILE", tmp_path / "r.json")
    agora = datetime(2026, 12, 19, 12, 0, tzinfo=UTC)
    assert deploy_watch.is_due(CONFIG, agora)  # nunca consultou
    deploy_watch._write_result(
        {"repo": CONFIG.repo, "branch": CONFIG.branch, "checked_at": agora.isoformat()}
    )
    assert not deploy_watch.is_due(CONFIG, agora + timedelta(minutes=29))
    assert deploy_watch.is_due(CONFIG, agora + timedelta(minutes=30))
    outro = DeployWatchConfig(repo="outro/repo")
    assert deploy_watch.is_due(outro, agora + timedelta(minutes=1))


def test_falha_na_consulta_mantem_o_ultimo_dado_bom_marcado_como_antigo(
    tmp_path, monkeypatch
):
    monkeypatch.setattr(deploy_watch, "RESULT_FILE", tmp_path / "r.json")
    monkeypatch.setattr(deploy_watch.settings, "deploy_status_dir", str(tmp_path))
    _registro(tmp_path)
    bom = {
        "head": {"sha": NOVO, "message": "m"},
        "compare": {"status": "ahead", "ahead_by": 1, "commits": []},
    }
    deploy_watch._write_result(
        {
            "repo": CONFIG.repo,
            "branch": CONFIG.branch,
            "checked_at": "2026-12-19T12:00:00+00:00",
            "github": {"error": "Não consegui falar com o GitHub agora."},
            "last_good": bom,
            "last_good_at": "2026-12-19T11:00:00+00:00",
        }
    )
    resumo = deploy_watch.summarize(CONFIG)
    assert resumo["stale"] is True and resumo["verdict"] == "atrasado"
    assert resumo["github_error"].startswith("Não consegui")


def test_agendamento_anotado_pela_vps_aparece_so_para_leitura(tmp_path):
    (tmp_path / "schedule.json").write_text(
        json.dumps(
            {
                "mode": "daily",
                "at": "00:00",
                "timezone": "America/Sao_Paulo",
                "next": "2026-12-20T03:00:00Z",
                "saved_at": "2026-12-19T20:00:00Z",
                "lixo": "ignorado",
            }
        ),
        encoding="utf-8",
    )
    plano = deploy_watch.read_deploy_status(tmp_path)["schedule"]
    assert plano["mode"] == "daily" and plano["at"] == "00:00" and "lixo" not in plano
    (tmp_path / "schedule.json").write_text('{"mode":"rm -rf"}', encoding="utf-8")
    assert deploy_watch.read_deploy_status(tmp_path)["schedule"] is None
    assert deploy_watch.read_deploy_status(tmp_path / "nada")["schedule"] is None
