"""O texto da notificação, com o horário do SIGAA já traduzido."""

from api.modules.classrooms.lessons import weekly_periods

_DAYS = ("Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom")


def describe_schedule(code: str | None) -> str:
    """`35T23` -> `Ter, Qui 14:00–15:50`."""
    ranges: dict[str, list[str]] = {}
    for weekday, periods in weekly_periods(code).items():
        for period in periods:
            span = f"{period.start:%H:%M}–{period.end:%H:%M}"
            ranges.setdefault(span, []).append(_DAYS[weekday])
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
