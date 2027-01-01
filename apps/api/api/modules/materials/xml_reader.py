"""Leitura do XML de um arquivo enviado, em tempo proporcional ao tamanho dele.

Expressão regular sobre XML de terceiros tem dois problemas: um documento montado de propósito a faz
voltar atrás sem fim (e, enquanto ela trabalha, a API inteira para), e escrever o mesmo conteúdo de
outro jeito (aspas simples, CDATA, `&#68;`, outro prefixo) passa por ela sem ser visto.
"""

from collections.abc import Callable
from xml.parsers import expat

# Um documento de verdade fica muito abaixo: isto só segura a memória de um feito para gastá-la.
_MAX_DEPTH = 256
_MAX_ELEMENTS = 2_000_000


class InvalidXml(ValueError):
    pass


def walk(
    content: bytes,
    start: Callable[[str, dict[str, str]], None],
    end: Callable[[str], None] | None = None,
    text: Callable[[str], None] | None = None,
) -> None:
    """Percorre os elementos na ordem. Os nomes chegam sem o prefixo (`w:p` é `p`)."""
    # Pelo padrão, um pacote Office é UTF-8 ou UTF-16, e todos os programas gravam UTF-8. Nos dois
    # casos recusados aqui, as outras conferências (que leem os bytes) não veriam o conteúdo.
    if b"\x00" in content:
        raise InvalidXml("codificação não aceita")
    depth = 0
    elements = 0

    def opened(tag: str, attributes: dict[str, str]) -> None:
        nonlocal depth, elements
        depth += 1
        elements += 1
        if depth > _MAX_DEPTH or elements > _MAX_ELEMENTS:
            raise InvalidXml("estrutura grande demais")
        start(tag.rpartition(":")[2], attributes)

    def closed(tag: str) -> None:
        nonlocal depth
        depth -= 1
        if end is not None:
            end(tag.rpartition(":")[2])

    def declared(_version: str, encoding: str | None, _standalone: int) -> None:
        if encoding and encoding.lower() not in {"utf-8", "us-ascii"}:
            raise InvalidXml("codificação não aceita")

    def refused(*_args: object) -> None:
        raise InvalidXml("declaração não aceita")

    parser = expat.ParserCreate()
    parser.buffer_text = True
    parser.XmlDeclHandler = declared
    parser.StartDoctypeDeclHandler = refused
    parser.StartElementHandler = opened
    parser.EndElementHandler = closed
    if text is not None:
        parser.CharacterDataHandler = text
    try:
        parser.Parse(content, True)
    except expat.ExpatError as error:
        raise InvalidXml("XML malformado") from error
