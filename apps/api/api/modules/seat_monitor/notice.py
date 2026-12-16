"""O texto da notificação, com o horário do SIGAA já traduzido."""

import re

_SLOTS = {
    "M": ("08:00-08:55", "08:55-09:50", "10:00-10:55", "10:55-11:50", "12:00-12:55"),
    "T": (
        "12:55-13:50",
        "14:00-14:55",
        "14:55-15:50",
        "16:00-16:55",
        "16:55-17:50",
        "18:00-18:55",
    ),
    "N": ("19:00-19:50", "19:50-20:40", "20:50-21:40", "21:40-22:30"),
}
_DAYS = {"2": "Seg", "3": "Ter", "4": "Qua", "5": "Qui", "6": "Sex", "7": "Sáb"}


def describe_schedule(code: str | None) -> str:
    """`35T23` -> `Ter, Qui 14:00–15:50`."""
    ranges: dict[str, list[str]] = {}
    for days, shift, slots in re.findall(r"([2-7]+)([MTN])([1-6]+)", code or ""):
        times = [
            _SLOTS[shift][int(s) - 1] for s in slots if int(s) <= len(_SLOTS[shift])
        ]
        if not times:
            continue
        span = f"{min(times)[:5]}–{max(times)[-5:]}"
        ranges.setdefault(span, []).extend(_DAYS[d] for d in days)
    return " | ".join(f"{', '.join(days)} {span}" for span, days in ranges.items())


_SMALL = {"a", "o", "e", "de", "da", "do", "das", "dos", "em", "à", "para"}
_ROMAN = {"i", "ii", "iii", "iv", "v", "vi"}


def title_case(text: str) -> str:
    """Os nomes do SIGAA vêm em maiúsculas."""
    words = text.lower().split()
    return " ".join(
        word.upper()
        if word in _ROMAN and index
        else word
        if word in _SMALL and index
        else word.capitalize()
        for index, word in enumerate(words)
    )


def seats_text(vacancies: int, occupied: int) -> str:
    free = max(vacancies - occupied, 0)
    return f"{free} vaga{'s' if free != 1 else ''}"


def render(template: str, values: dict[str, str]) -> str:
    """Troca os campos conhecidos e tira as linhas que ficaram vazias."""
    for name, value in values.items():
        template = template.replace("{" + name + "}", value)
    return "\n".join(line for line in template.split("\n") if line.strip(" ·"))


SAMPLE = {
    "materia": "Algoritmos e Programação de Computadores",
    "codigo": "CIC0004",
    "turma": "01",
    "vagas": "1 vaga",
    "horario": "Ter, Qui, Sex 14:00–15:50",
    "professor": "Nome do Docente",
    "hora": "14:07",
}
