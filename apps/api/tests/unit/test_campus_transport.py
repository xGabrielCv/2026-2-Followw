from datetime import UTC, datetime

import httpx
import pytest

from api import campus_transport

PAGE = """<h3>Circular Diurno</h3><h6>07:00 — 17:00 · de hora em hora</h6>
<h3>Circular Noturno</h3><h6><span>18:00 — 23:00 · de hora em hora.</span></h6>"""


def test_extrai_so_os_horarios_do_circular():
    now = datetime.now(UTC)
    snapshot = campus_transport.parse_transport(PAGE, now)
    assert snapshot.daytime == "07:00–17:00"
    assert snapshot.evening == "18:00–23:00"
    assert snapshot.checked_at == now


@pytest.mark.asyncio
async def test_sincronizacao_preserva_a_ultima_copia_ao_mudar_o_formato(
    tmp_path, monkeypatch, respx_mock
):
    monkeypatch.setenv("CAMPUS_TRANSPORT_DATA_DIR", str(tmp_path / "publico"))
    route = respx_mock.get(campus_transport.SOURCE)
    route.mock(return_value=httpx.Response(200, text=PAGE))
    assert (await campus_transport.sync_transport()).status == "success"
    assert (tmp_path / "publico" / "campus-transport.json").is_file()
    previous = campus_transport.read_transport()
    assert previous and previous.evening == "18:00–23:00"
    route.mock(return_value=httpx.Response(200, text="<html>Indisponível</html>"))
    assert (await campus_transport.sync_transport()).status == "failed"
    assert campus_transport.read_transport() == previous
