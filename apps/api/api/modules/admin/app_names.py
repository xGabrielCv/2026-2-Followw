"""Como o aplicativo escreve, na tela, o que é guardado com código.

O painel mostra o envio do aluno com as mesmas palavras que o aluno viu ao preencher.
"""

CATEGORIES = {
    "matricula": "Matrícula",
    "estagio": "Estágio",
    "documentos": "Documentos",
    "auxilios": "Auxílios",
    "sigaa": "SIGAA",
    "campus": "Campus",
    "intercambio": "Intercâmbio",
    "pesquisa": "Pesquisa e IC",
    "extensao": "Extensão",
    "bolsas": "Bolsas",
    "saude": "Saúde e apoio",
    "vida": "Vida no campus",
    "outros": "Outros",
}
CAMPUSES = {
    "darcy": "Darcy Ribeiro",
    "gama": "Gama",
    "ceilandia": "Ceilândia",
    "planaltina": "Planaltina",
    "other": "Outro",
}
MATERIAL_KINDS = {
    "prova": "Prova",
    "lista": "Lista",
    "resumo": "Resumo",
    "anotacao": "Anotação",
    "outro": "Outro",
}
HANDOFFS = {
    "portaria": "Portaria ou segurança local",
    "central": "Central da DISEG · OCA 2",
    "other": "Outro local de entrega",
}
POST_KINDS = {
    "duvida": "Dúvida",
    "dica": "Dica de matéria",
    "experiencia": "Experiência",
    "recurso": "Indicação de material",
}
TOPICS = {
    "provas": "Provas",
    "listas": "Listas e trabalhos",
    "didatica": "Didática e aulas",
    "estudo": "Como estudar",
    "material": "Livros e materiais",
    "preparacao": "Pré-requisitos",
    "carga": "Carga de trabalho",
    "outros": "Outros",
}
ATTENDANCE = {"cobra": "cobra chamada", "nao_cobra": "não cobra", "varia": "varia"}
RETAKE = {"sim": "Sim", "talvez": "Talvez", "nao": "Não"}
MODALITIES = {"presencial": "Presencial", "hibrido": "Híbrido", "remoto": "Remoto"}
ASSESSMENTS = {
    "prova": "Provas",
    "lista": "Listas de exercícios",
    "trabalho": "Trabalhos",
    "projeto": "Projeto",
    "seminario": "Seminário",
    "participacao": "Participação",
    "quiz": "Quizzes",
}
TAGS = {
    "aulas_dinamicas": "Aulas dinâmicas",
    "didatica_excelente": "Ótima didática",
    "explica_com_exemplos": "Explica com exemplos",
    "material_completo": "Material completo",
    "boa_com_duvidas": "Paciente com dúvidas",
    "respeita_os_alunos": "Respeita os alunos",
    "flexivel_com_prazos": "Flexível com prazos",
    "prova_justa": "Prova justa",
    "prova_dificil": "Prova difícil",
    "cobra_muita_leitura": "Muita leitura",
    "muitos_trabalhos": "Muitos trabalhos",
    "exige_presenca": "Exige presença",
    "corrige_rapido": "Corrige rápido",
    "atrasa_conteudo": "Atrasa o conteúdo",
    "aula_cansativa": "Aula cansativa",
}
# Nome curto de cada critério: no painel ele fica ao lado da nota.
CRITERIA = {
    "clarity": "clareza",
    "organization": "organização",
    "punctuality": "pontualidade",
    "assessment": "critérios de avaliação",
    "feedback": "retorno",
    "availability": "disponibilidade",
    "respect": "respeito",
    "difficulty": "dificuldade",
    "workload": "carga",
}


def several(names: dict[str, str], codes: list[str] | None) -> str:
    return ", ".join(names.get(code, code) for code in codes or [])
