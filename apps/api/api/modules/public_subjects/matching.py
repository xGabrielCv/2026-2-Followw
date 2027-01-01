"""Como o texto digitado casa com as matérias e em que ordem elas saem."""

import re
from collections.abc import Collection

from sigaa_client import lookup_key

from api.db.models import Subject
from api.schemas import normalize

_ROMANS = ("i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x")
_ARABIC = {roman: str(number) for number, roman in enumerate(_ROMANS, 1)}
_EITHER = {
    written: f"{arabic}|{roman}"
    for roman, arabic in _ARABIC.items()
    for written in (arabic, roman)
}

# palavras que ninguém conta ao formar a sigla
_SMALL_WORDS = "a|à|ao|às|as|com|da|das|de|do|dos|e|em|na|nas|no|nos|o|os|para|por"
_ACCENTED = {"a": "aáàâã", "c": "cç", "e": "eéê", "i": "ií", "o": "oóôõ", "u": "uúü"}
_INITIALS = re.compile(r"[a-z]{3,4}")


def numeral(term: str) -> str | None:
    """`2` e `ii` viram `2|ii`: o catálogo escreve dos dois jeitos. Outro termo, nulo."""
    return _EITHER.get(term)


def has_numeral(q: str) -> bool:
    return any(numeral(term) for term in lookup_key(q).split())


def initials_pattern(q: str) -> str | None:
    """`apc` casa com ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES, com ou sem número no fim.

    Vale para o nome como está gravado: tirar os acentos do catálogo inteiro custa quatro vezes mais.
    """
    letters, *rest = lookup_key(q).split() or [""]
    if not _INITIALS.fullmatch(letters) or len(rest) > 1:
        return None
    if rest and (number := numeral(rest[0])) is None:
        return None
    last = (
        rf"\s+(?:{number}|{number.upper()})" if rest else r"(?:\s+(?:\d+|[ivxIVX]+))?"
    )
    small = rf"\s+(?:(?:{_SMALL_WORDS}|{_SMALL_WORDS.upper()})\s+)*"
    words = small.join(
        rf"[{(same := _ACCENTED.get(letter, letter))}{same.upper()}]\S*"
        for letter in letters
    )
    return rf"^\s*{words}{last}\s*$"


def _comparable(text: str) -> str:
    """Sem acento nem caixa, e com os números sempre em algarismo."""
    return " ".join(_ARABIC.get(word, word) for word in lookup_key(text).split())


def _closeness(query: str, name: str, code: str) -> int | None:
    """Quanto menor, mais perto do que foi digitado; nulo quando não foi pelo nome nem pelo código."""
    if query in (name, code) or query.replace(" ", "") == code:
        return 0
    terms, words = query.split(), name.split()
    # "estrutura de dados" também é o começo de "estruturas de dados 2"
    if len(words) >= len(terms) and all(map(str.startswith, words, terms)):
        return 1 if len(words) == len(terms) else 2
    if f" {query}" in f" {name}":
        return 3
    if all(any(word.startswith(term) for word in words) for term in terms):
        return 4
    return None


def by_closeness(
    q: str, subjects: Collection[Subject], curriculum: Collection[str] | None = None
) -> list[Subject]:
    """Da mais parecida com `q` à menos; no empate, primeiro as da matriz de quem busca."""
    query = _comparable(q)
    pattern = initials_pattern(q)
    initials = re.compile(pattern) if pattern else None

    def key(subject: Subject) -> tuple[int, bool, str, str]:
        name = _comparable(subject.name)
        closeness = _closeness(query, name, subject.code.lower())
        if closeness is None:
            if initials and initials.match(subject.name):
                closeness = 5
            # no meio de uma palavra; por último, pelo docente, pela equivalência ou pelo código
            else:
                closeness = 6 if all(term in name for term in query.split()) else 7
        return (
            closeness,
            curriculum is not None and normalize(subject.code) not in curriculum,
            name,
            subject.code,
        )

    return sorted(subjects, key=key)
