"""Dependências que só montam um objeto, sem banco nem rede, rodam no próprio laço.

O FastAPI manda toda dependência síncrona (e toda classe) para uma thread. Para ler um cabeçalho ou
guardar a sessão num serviço, a ida e a volta custam mais do que o trabalho.
"""

import inspect
from collections.abc import Callable
from typing import Any

from fastapi import Depends


def inline(build: Callable[..., Any]) -> Any:
    async def run(*args: Any, **values: Any) -> Any:
        return build(*args, **values)

    run.__name__ = run.__qualname__ = build.__name__
    run.__signature__ = inspect.signature(build)  # type: ignore[attr-defined]
    return Depends(run)
