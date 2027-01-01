"""Notificações: mensagens simples, proteções contra excesso e vigia."""

import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from pydantic import ValidationError

from api import notify, notify_watch
from api.core.config import settings
from api.notify import CATALOG, Notifier, NotifyConfig
from api.notify_watch import Probes, step, tick

JARGAO = (
    "docker",
    "container",
    "contêiner",
    "http",
    "timeout",
    "5xx",
    "exception",
    "traceback",
    "rate limit",
    "uptime",
    "deploy ",
    "payload",
    "healthcheck",
)


@pytest.fixture(autouse=True)
def servidor(monkeypatch, tmp_path):
    notify._MEMORY_STATE.clear()

    async def ligado(self):
        return NotifyConfig(enabled=True)

    monkeypatch.setattr(Notifier, "config", ligado)
    monkeypatch.setattr(settings, "ntfy_url", "http://ntfy.test")
    # nunca ler o resultado real da checagem de links deste computador
    monkeypatch.setattr("api.link_health.read_results", dict)
    monkeypatch.setattr(settings, "ntfy_password", "segredo")
    monkeypatch.setattr(settings, "deploy_status_dir", str(tmp_path / "status"))
    yield
    notify._MEMORY_STATE.clear()


def _cliente(enviados, status=200):
    def responder(request: httpx.Request) -> httpx.Response:
        enviados.append((request, json.loads(request.content)))
        if status != 200:
            return httpx.Response(status)
        return httpx.Response(200, json={"id": "abc123"})

    return httpx.AsyncClient(transport=httpx.MockTransport(responder))


def test_toda_mensagem_e_simples_e_diz_o_que_fazer():
    for chave, definicao in CATALOG.items():
        modos = ["alert"] + (["recovered"] if definicao.has_recovery else [])
        for modo in modos:
            msg = notify.render(chave, notify.sample_context(chave), modo)
            assert msg.title.strip() and msg.body.strip()
            texto = (msg.title + msg.body).lower()
            assert not [w for w in JARGAO if w in texto], (chave, modo)
            if not definicao.report:
                assert "👉" in msg.body, chave
            assert len(msg.body) < 900
            assert "None" not in msg.body and "{" not in msg.body


def test_mensagem_de_volta_vai_para_avisos_e_nao_toca():
    msg = notify.render("site_fora", notify.sample_context("site_fora"), "recovered")
    assert msg.topic == "avisos" and msg.priority == 3
    alerta = notify.render("site_fora", notify.sample_context("site_fora"))
    assert alerta.topic == "urgente" and alerta.priority == 5


def test_relatorio_diario_tem_tudo_em_palavras():
    msg = notify.render("relatorio_diario", notify.sample_context("relatorio_diario"))
    for parte in ("O site", "Uso", "servidor", "Backup", "Links do app"):
        assert parte in msg.body
    assert "Tudo certo" in msg.body
    assert msg.title.startswith("📋 Resumo de ontem")


@pytest.mark.parametrize("evento", ["relatorio_diario", "relatorio_semanal"])
def test_relatorio_concorda_com_uma_pessoa_so(evento):
    ctx = notify.sample_context(evento)
    assert "• 1 pessoa usou o app" in notify.render(evento, ctx | {"users": 1}).body
    assert "• 2 pessoas usaram o app" in notify.render(evento, ctx | {"users": 2}).body


def test_relatorio_destaca_problemas():
    ctx = notify.sample_context("relatorio_diario") | {
        "checks_ok": 1300,
        "disk_percent": 95,
        "backup_old": True,
        "links_broken": 2,
        "incidents": ["quinta às 14:32, por 18 minutos"],
    }
    corpo = notify.render("relatorio_diario", ctx).body
    assert corpo.startswith("🟠 Atenção")
    assert "o site caiu" in corpo and "tem link quebrado" in corpo
    assert "quinta às 14:32" in corpo
    assert "Ficou no ar 90,3% do tempo" in corpo


def test_vem_desligado_por_padrao_e_com_protecoes_ligadas():
    padrao = NotifyConfig()
    assert padrao.enabled is False
    assert padrao.identical_hours == 6 and padrao.pause_keeps_urgent is True
    assert padrao.burst_limit >= 3 and padrao.daily_cap >= 1


def test_config_recusa_topicos_repetidos_ruins_e_tipos_desconhecidos():
    assert NotifyConfig().topics == {
        "urgente": "urgente",
        "avisos": "avisos",
        "relatorios": "relatorios",
    }
    for topicos in (
        {"urgente": "a", "avisos": "a", "relatorios": "b"},
        {"urgente": "Maiúscula", "avisos": "b", "relatorios": "c"},
        {"urgente": "a b", "avisos": "b", "relatorios": "c"},
        {"urgente": "a/../x", "avisos": "b", "relatorios": "c"},
    ):
        with pytest.raises(ValidationError):
            NotifyConfig(topics=topicos)
    with pytest.raises(ValidationError):
        NotifyConfig(events={"inventado": {}})
    with pytest.raises(ValidationError):
        NotifyConfig(quiet_start="25:00")
    assert NotifyConfig(events={"deploy_ok": {"enabled": False}}).events["site_fora"]


async def test_sem_servidor_nada_sai(monkeypatch):
    monkeypatch.setattr(settings, "ntfy_url", "")
    assert await Notifier().publish("site_fora", {}) == "sem_servidor"


async def test_publica_em_json_com_senha_no_topico_certo():
    enviados = []
    async with _cliente(enviados) as cliente:
        resultado = await Notifier().publish(
            "site_fora", notify.sample_context("site_fora"), client=cliente
        )
    assert resultado == "enviada"
    pedido, corpo = enviados[0]
    assert corpo["topic"] == "followw-urgente" and corpo["priority"] == 5
    assert "Authorization" in pedido.headers
    assert corpo["title"].startswith("🔴")
    ledger = notify._MEMORY_STATE["state"]["ledger"]
    assert ledger[-1]["state"] == "enviada"
    assert "message" not in ledger[-1] and "body" not in ledger[-1]


async def test_mesmo_aviso_nao_repete_dentro_do_prazo():
    enviados = []
    async with _cliente(enviados) as cliente:
        notifier = Notifier()
        primeiro = await notifier.publish(
            "disco_cheio", {"percent": 95}, client=cliente
        )
        segundo = await notifier.publish("disco_cheio", {"percent": 95}, client=cliente)
    assert (primeiro, segundo) == ("enviada", "repetida")
    assert len(enviados) == 1


async def test_desligado_nao_envia_mas_teste_manual_passa():
    enviados = []
    config = NotifyConfig(enabled=True, events={"deploy_ok": {"enabled": False}})
    async with _cliente(enviados) as cliente:
        notifier = Notifier()
        assert (
            await notifier.publish("deploy_ok", {}, client=cliente, config=config)
            == "desligada"
        )
        assert (
            await notifier.publish(
                "deploy_ok", {}, client=cliente, config=config, manual=True
            )
            == "enviada"
        )
        todos = NotifyConfig(enabled=False)
        assert (
            await notifier.publish("deploy_ok", {}, client=cliente, config=todos)
            == "desligada"
        )
    assert enviados[0][1]["title"].startswith("🧪 TESTE")


async def test_horario_de_silencio_guarda_o_comum_e_deixa_passar_o_urgente(monkeypatch):
    madrugada = datetime(2026, 12, 19, 5, 0, tzinfo=notify.BRASILIA)
    assert notify.in_quiet_hours(NotifyConfig(), madrugada)
    assert not notify.in_quiet_hours(NotifyConfig(), madrugada.replace(hour=12))
    assert not notify.in_quiet_hours(NotifyConfig(quiet_enabled=False), madrugada)
    monkeypatch.setattr(notify, "in_quiet_hours", lambda *_: True)
    enviados = []
    async with _cliente(enviados) as cliente:
        notifier = Notifier()
        assert await notifier.publish("deploy_ok", {}, client=cliente) == "guardada"
        assert await notifier.publish("site_fora", {}, client=cliente) == "enviada"
    assert [e[1]["topic"] for e in enviados] == ["followw-urgente"]


async def test_limite_por_hora_agrupa_o_excesso():
    enviados = []
    config = NotifyConfig(enabled=True, quiet_enabled=False, hourly_cap=2)
    async with _cliente(enviados) as cliente:
        notifier = Notifier()
        resultados = [
            await notifier.publish(
                "deploy_ok", {"subject": f"v{i}"}, client=cliente, config=config
            )
            for i in range(4)
        ]
    assert resultados == ["enviada", "enviada", "agrupada", "agrupada"]
    assert len(enviados) == 2


async def test_falha_de_entrega_nao_gasta_o_prazo():
    enviados = []
    async with _cliente(enviados, status=500) as ruim:
        assert await Notifier().publish("disco_cheio", {}, client=ruim) == "falhou"
    async with _cliente(enviados) as bom:
        assert await Notifier().publish("disco_cheio", {}, client=bom) == "enviada"


class _SemRelatorio(Notifier):
    """Notifier com o resumo do dia só às 23:59, para os testes do meio-dia não o receberem."""

    async def config(self):
        return NotifyConfig(enabled=True, report_time="23:59")


def _estado():
    return {"checks": {}}


def test_problema_so_vira_aviso_depois_de_confirmado_e_so_volta_depois_de_estavel():
    cfg = NotifyConfig(confirm_minutes=3)
    estado = _estado()
    agora = datetime(2026, 12, 19, 12, 0, tzinfo=UTC)
    acoes = []
    for minuto in range(8):
        ruim = minuto < 4
        acoes.append(step(estado, "x", ruim, agora + timedelta(minutes=minuto), cfg))
    assert acoes == [None, None, "alerta", None, None, "voltou", None, None]


def test_nao_sei_nao_conta_como_voltou():
    cfg = NotifyConfig(confirm_minutes=1)
    estado = _estado()
    agora = datetime(2026, 12, 19, 12, 0, tzinfo=UTC)
    assert step(estado, "x", True, agora, cfg) == "alerta"
    for minuto in range(1, 6):
        assert step(estado, "x", None, agora + timedelta(minutes=minuto), cfg) is None
    assert estado["checks"]["x"]["alerted"] is True


def test_problema_aberto_lembra_so_depois_do_prazo():
    cfg = NotifyConfig(confirm_minutes=1, reminder_hours=3)
    estado = _estado()
    agora = datetime(2026, 12, 19, 12, 0, tzinfo=UTC)
    assert step(estado, "x", True, agora, cfg) == "alerta"
    assert step(estado, "x", True, agora + timedelta(hours=2), cfg) is None
    assert step(estado, "x", True, agora + timedelta(hours=3), cfg) == "lembrete"
    assert step(estado, "x", True, agora + timedelta(hours=4), cfg) is None


async def test_vigia_avisa_a_queda_uma_vez_e_depois_a_volta():
    enviados = []
    inicio = datetime(2026, 12, 19, 15, 0, tzinfo=UTC)  # 12h em Brasília
    notifier = _SemRelatorio()
    async with _cliente(enviados) as cliente:
        for minuto in range(6):
            await tick(
                notifier,
                Probes(site_ok=False, db_ok=True, memory=40, disk=40, bans=0),
                inicio + timedelta(minutes=minuto),
                client=cliente,
            )
        for minuto in range(6, 10):
            await tick(
                notifier,
                Probes(site_ok=True, db_ok=True, memory=40, disk=40, bans=0),
                inicio + timedelta(minutes=minuto),
                client=cliente,
            )
    titulos = [corpo["title"] for _, corpo in enviados]
    assert titulos == ["🔴 O Followw saiu do ar", "🟢 O Followw voltou"]
    assert enviados[1][1]["topic"] == "followw-avisos"
    assert "Ficou fora do ar" in enviados[1][1]["message"]
    dia = next(iter(notify._MEMORY_STATE["state"]["days"].values()))
    assert dia["incidents"] and dia["checks"] == 10 and dia["ok"] == 4


async def test_teste_antes_da_primeira_medicao_nao_quebra_o_vigia_do_dia():
    """Quem testa o aviso antes de ligar a vigia cria o dia; as medições seguem contando."""
    agora = datetime(2026, 12, 19, 15, 0, tzinfo=UTC)
    async with _cliente([]) as cliente:
        notifier = _SemRelatorio()
        await notifier.publish("teste", manual=True, client=cliente, now=agora)
        for minuto in range(1, 4):
            await tick(
                notifier,
                Probes(site_ok=True, db_ok=True, memory=40, disk=40, bans=0),
                agora + timedelta(minutes=minuto),
                client=cliente,
            )
    dia = next(iter(notify._MEMORY_STATE["state"]["days"].values()))
    assert (dia["checks"], dia["ok"], dia["incidents"]) == (3, 3, [])


async def test_banco_fora_nao_gera_aviso_duplicado_de_site_fora():
    enviados = []
    inicio = datetime(2026, 12, 19, 15, 0, tzinfo=UTC)
    async with _cliente(enviados) as cliente:
        for minuto in range(5):
            await tick(
                _SemRelatorio(),
                Probes(site_ok=False, db_ok=False, memory=40, disk=40),
                inicio + timedelta(minutes=minuto),
                client=cliente,
            )
    assert [c["title"] for _, c in enviados] == ["🔴 O banco de dados parou"]


async def test_pico_de_bloqueios_avisa_e_disco_apertado_nao_e_urgente():
    enviados = []
    inicio = datetime(2026, 12, 19, 15, 0, tzinfo=UTC)
    async with _cliente(enviados) as cliente:
        notifier = _SemRelatorio()
        await tick(notifier, Probes(bans=1, disk=85), inicio, client=cliente)
        await tick(
            notifier,
            Probes(bans=20, disk=85),
            inicio + timedelta(minutes=1),
            client=cliente,
        )
        await tick(
            notifier,
            Probes(bans=20, disk=85),
            inicio + timedelta(minutes=2),
            client=cliente,
        )
    por_titulo = {c["title"]: c for _, c in enviados}
    assert "🛡️ Muitos acessos suspeitos" in por_titulo
    assert por_titulo["🟠 O espaço do servidor está acabando"]["priority"] == 3


async def test_relatorio_do_dia_sai_uma_vez_depois_da_hora_e_sem_dados_pessoais():
    enviados = []
    manha = datetime(2026, 12, 19, 12, 30, tzinfo=UTC)  # 09:30 em Brasília (sábado)
    async with _cliente(enviados) as cliente:
        notifier = Notifier()
        for minuto in range(3):
            await tick(
                notifier,
                Probes(site_ok=True, db_ok=True, memory=40, disk=40, bans=0),
                manha + timedelta(minutes=minuto),
                client=cliente,
            )
    titulos = [c["title"] for _, c in enviados]
    assert len(titulos) == 1 and titulos[0].startswith("📋 Resumo de ontem")
    assert enviados[0][1]["topic"] == "followw-relatorios"
    assert enviados[0][1]["priority"] == 2


async def test_segunda_manda_tambem_o_resumo_da_semana():
    enviados = []
    segunda = datetime(2026, 12, 21, 12, 30, tzinfo=UTC)
    async with _cliente(enviados) as cliente:
        await tick(
            Notifier(),
            Probes(site_ok=True, db_ok=True, memory=40, disk=40, bans=0),
            segunda,
            client=cliente,
        )
    titulos = [c["title"] for _, c in enviados]
    assert len(titulos) == 2
    assert titulos[0].startswith("📋 Resumo de ontem")
    assert titulos[1].startswith("📋 Resumo da semana — 14/12 a 20/12")


async def test_publicacao_nova_vira_aviso_e_a_primeira_leitura_nao(tmp_path):
    status = tmp_path / "status"
    status.mkdir()
    registro = {
        "state": "sucesso",
        "message": "No ar",
        "commit": "a" * 40,
        "subject": "Muda a tela",
        "started_at": "2026-12-19T15:00:00Z",
        "finished_at": "2026-12-19T15:03:10Z",
    }
    (status / "last-deploy.json").write_text(json.dumps(registro), encoding="utf-8")
    (status / "last-backup").write_text("2026-12-19T14:00:00Z", encoding="utf-8")
    enviados = []
    inicio = datetime(2026, 12, 19, 15, 10, tzinfo=UTC)
    probes = Probes(site_ok=True, db_ok=True, memory=40, disk=40, bans=0)
    notifier = _SemRelatorio()
    async with _cliente(enviados) as cliente:
        await tick(notifier, probes, inicio, client=cliente)
        assert enviados == []
        registro |= {"finished_at": "2026-12-19T16:00:00Z", "commit": "b" * 40}
        (status / "last-deploy.json").write_text(json.dumps(registro), encoding="utf-8")
        await tick(notifier, probes, inicio + timedelta(minutes=1), client=cliente)
        registro |= {
            "state": "falhou",
            "message": "Backup anterior falhou; nada foi atualizado",
            "finished_at": "2026-12-19T17:00:00Z",
        }
        (status / "last-deploy.json").write_text(json.dumps(registro), encoding="utf-8")
        await tick(notifier, probes, inicio + timedelta(minutes=2), client=cliente)
    titulos = [c["title"] for _, c in enviados]
    assert titulos == ["✅ Atualização publicada", "🔴 O backup falhou"]
    assert "Muda a tela" in enviados[0][1]["message"]
    assert "Demorou 1 hora" in enviados[0][1]["message"]
    assert "\n" in enviados[0][1]["message"]


def test_estado_guarda_so_o_necessario_e_poda_o_que_e_velho():
    estado = notify._empty_state()
    antigo = (datetime.now(UTC) - timedelta(days=30)).isoformat()
    estado["sent"] = {"a": antigo, "b": datetime.now(UTC).isoformat()}
    notify._trim(estado)
    assert list(estado["sent"]) == ["b"]
    assert notify_watch.BANS_SPIKE >= 5


async def test_mensagem_identica_nao_sai_de_novo_mesmo_por_outro_caminho():
    enviados = []
    cfg = NotifyConfig(enabled=True, quiet_enabled=False)
    async with _cliente(enviados) as cliente:
        n = Notifier()
        a = await n.publish(
            "deploy_ok", {"subject": "x"}, client=cliente, config=cfg, dedupe="1"
        )
        b = await n.publish(
            "deploy_ok", {"subject": "x"}, client=cliente, config=cfg, dedupe="2"
        )
        c = await n.publish(
            "deploy_ok", {"subject": "y"}, client=cliente, config=cfg, dedupe="3"
        )
    assert (a, b, c) == ("enviada", "repetida", "enviada")
    dia = next(iter(notify._MEMORY_STATE["state"]["days"].values()))
    assert dia["blocked"]["repetida"] == 1


async def test_teste_manual_nao_conta_nos_limites_nem_trava_o_aviso_real():
    enviados = []
    cfg = NotifyConfig(enabled=True)
    async with _cliente(enviados) as cliente:
        n = Notifier()
        ctx = {"percent": 95}
        assert (
            await n.publish("disco_cheio", ctx, client=cliente, config=cfg, manual=True)
            == "enviada"
        )
        assert (
            await n.publish("disco_cheio", ctx, client=cliente, config=cfg) == "enviada"
        )


async def test_pausa_segura_o_comum_deixa_o_urgente_e_retoma():
    enviados = []
    cfg = NotifyConfig(enabled=True, quiet_enabled=False)
    async with _cliente(enviados) as cliente:
        n = Notifier()
        assert await notify.set_pause(None, 60)
        assert await n.publish("deploy_ok", {}, client=cliente, config=cfg) == "pausada"
        assert await n.publish("site_fora", {}, client=cliente, config=cfg) == "enviada"
        sem = NotifyConfig(enabled=True, quiet_enabled=False, pause_keeps_urgent=False)
        assert (
            await n.publish("banco_fora", {}, client=cliente, config=sem) == "pausada"
        )
        assert await notify.set_pause(None, 0) is None
        assert await n.publish("deploy_ok", {}, client=cliente, config=cfg) == "enviada"


async def test_teto_diario_disjuntor_e_teto_de_urgentes():
    enviados = []
    async with _cliente(enviados) as cliente:
        n = Notifier()
        diario = NotifyConfig(
            enabled=True,
            quiet_enabled=False,
            daily_cap=2,
            hourly_cap=60,
            burst_limit=60,
        )
        r = [
            await n.publish(
                "deploy_ok", {"subject": str(i)}, client=cliente, config=diario
            )
            for i in range(4)
        ]
        assert r == ["enviada", "enviada", "limite", "limite"]
    notify._MEMORY_STATE.clear()
    enviados.clear()
    async with _cliente(enviados) as cliente:
        n = Notifier()
        rajada = NotifyConfig(
            enabled=True,
            quiet_enabled=False,
            burst_limit=3,
            hourly_cap=60,
            daily_cap=500,
        )
        r = [
            await n.publish(
                "deploy_ok", {"subject": str(i)}, client=cliente, config=rajada
            )
            for i in range(5)
        ]
        assert r == ["enviada"] * 3 + ["agrupada"] * 2
    notify._MEMORY_STATE.clear()
    enviados.clear()
    async with _cliente(enviados) as cliente:
        n = Notifier()
        urg = NotifyConfig(enabled=True, urgent_hourly_cap=2)
        r = [
            await n.publish(
                "disco_cheio",
                {"percent": 91 + i},
                client=cliente,
                config=urg,
                dedupe=str(i),
            )
            for i in range(4)
        ]
        assert r == ["enviada", "enviada", "limite", "limite"]


async def test_painel_conta_o_que_foi_contido_hoje():
    enviados = []
    cfg = NotifyConfig(enabled=True, quiet_enabled=False)
    async with _cliente(enviados) as cliente:
        n = Notifier()
        await n.publish("deploy_ok", {"subject": "x"}, client=cliente, config=cfg)
        await n.publish(
            "deploy_ok", {"subject": "x"}, client=cliente, config=cfg, dedupe="b"
        )
    dia = next(iter(notify._MEMORY_STATE["state"]["days"].values()))
    assert dia["sent"] == 1 and dia["blocked"] == {"repetida": 1}


async def test_teste_manual_nao_consome_teto_diario():
    enviados = []
    cfg = NotifyConfig(enabled=True, quiet_enabled=False, daily_cap=1)
    async with _cliente(enviados) as cliente:
        n = Notifier()
        assert (
            await n.publish(
                "deploy_ok", {"subject": "t"}, client=cliente, config=cfg, manual=True
            )
            == "enviada"
        )
        assert (
            await n.publish(
                "deploy_ok", {"subject": "real"}, client=cliente, config=cfg
            )
            == "enviada"
        )
    dia = next(iter(notify._MEMORY_STATE["state"]["days"].values()))
    assert dia["sent"] == 1


async def test_falha_de_envio_devolve_cota_e_rajada():
    enviados = []
    cfg = NotifyConfig(enabled=True, quiet_enabled=False, hourly_cap=1, burst_limit=3)
    async with _cliente(enviados, status=500) as ruim:
        assert (
            await Notifier().publish(
                "deploy_ok", {"subject": "a"}, client=ruim, config=cfg
            )
            == "falhou"
        )
    async with _cliente(enviados) as bom:
        assert (
            await Notifier().publish(
                "deploy_ok", {"subject": "a"}, client=bom, config=cfg
            )
            == "enviada"
        )
    assert notify._MEMORY_STATE["state"]["hour"]["count"] == 1
    assert len(notify._MEMORY_STATE["state"]["extra"]["burst"]) == 1


async def test_aviso_urgente_nao_consome_rajada_de_comuns():
    enviados = []
    cfg = NotifyConfig(
        enabled=True, quiet_enabled=False, burst_limit=3, urgent_hourly_cap=10
    )
    async with _cliente(enviados) as cliente:
        n = Notifier()
        for i in range(4):
            assert (
                await n.publish(
                    "disco_cheio",
                    {"percent": 91 + i},
                    client=cliente,
                    config=cfg,
                    dedupe=str(i),
                )
                == "enviada"
            )
    assert notify._MEMORY_STATE["state"]["extra"].get("burst", []) == []


def test_limites_de_disco_precisam_estar_em_ordem():
    with pytest.raises(ValidationError):
        NotifyConfig(disk_tight=90, disk_full=90)
    assert NotifyConfig(disk_tight=70, disk_full=80).disk_full == 80


async def test_limites_escolhidos_no_painel_decidem_quando_avisar():
    class Folgado(_SemRelatorio):
        async def config(self):
            return NotifyConfig(
                enabled=True,
                report_time="23:59",
                memory_limit=95,
                disk_tight=70,
                disk_full=80,
            )

    async def rodar(notifier):
        enviados = []
        inicio = datetime(2026, 12, 19, 15, 0, tzinfo=UTC)
        async with _cliente(enviados) as cliente:
            for minuto in range(4):
                await tick(
                    notifier,
                    Probes(memory=94, disk=85),
                    inicio + timedelta(minutes=minuto),
                    client=cliente,
                )
        return {c["title"] for _, c in enviados}

    assert await rodar(Folgado()) == {"🔴 O espaço do servidor está quase no fim"}


def test_resumo_usa_os_limites_escolhidos():
    ctx = notify.sample_context("relatorio_diario") | {
        "disk_percent": 85,
        "disk_tight": 88,
        "disk_full": 95,
        "backup_old": False,
        "links_broken": 0,
        "checks_ok": 1440,
    }
    corpo = notify.render("relatorio_diario", ctx).body
    assert "Tudo certo" in corpo and "apertando" not in corpo
    corpo = notify.render("relatorio_diario", ctx | {"disk_full": 84}).body
    assert "o disco está quase cheio" in corpo
