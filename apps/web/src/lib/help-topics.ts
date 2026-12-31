export interface HelpTopic {
    id: string;
    title: string;
    summary: string;
    formula?: string;
    unit?: string;
    source?: string;
    limitations?: string;
    officialUrl?: string;
    officialLabel?: string;
}

export const PAS_HELP_TOPICS: Record<string, HelpTopic> = {
    ap1_ap2_ap3: {
        id: 'ap1_ap2_ap3',
        title: 'AP1, AP2 e AP3 (Argumentos Padronizados)',
        summary:
            'Representam seu desempenho padronizado em cada uma das três etapas do PAS (1º, 2º e 3º anos do Ensino Médio) em relação à média e ao desvio-padrão dos candidatos não eliminados daquela etapa.',
        formula:
            'AP_j = 0,072 × APP1 + 0,828 × APP2 + 0,1 × APNR (arredondado em 3 casas decimais)',
        unit: 'Escala padronizada Z × 10 (aceita valores negativos)',
        source: 'Edital PAS/UnB — Anexo V (Cebraspe)',
        limitations:
            'Um argumento negativo é válido nas três etapas e entra com o sinal no AF. O piso de 0,000 da 1ª etapa vale para os escores brutos EBP1 e EBP2, não para o AP1.',
        officialUrl: 'https://pas.unb.br/calculo-da-nota',
        officialLabel: 'Cálculo oficial da nota — PAS/UnB'
    },
    af: {
        id: 'af',
        title: 'Argumento Final (AF)',
        summary:
            'Nota final de classificação do PAS UnB utilizada para concorrência às vagas do Sistema Universal e das Cotas.',
        formula: 'AF = AP1 + 2 × AP2 + 3 × AP3',
        unit: 'Pontos de Argumento Final (3 casas decimais)',
        source: 'Cebraspe / UnB — Editais do PAS',
        limitations:
            'Se houver critério eliminatório (falta em etapa obrigatória, EBP1 <= 0 ou EBP2 <= 0 na 3ª etapa, ou soma ponderada das redações < 20), o candidato não é classificado mesmo com AF calculável.',
        officialUrl: 'https://pas.unb.br/calculo-da-nota',
        officialLabel: 'Fórmula oficial no site do PAS/UnB'
    },
    app1_app2_apnr: {
        id: 'app1_app2_apnr',
        title: 'APP1, APP2 e APNR (Argumentos Parciais Padronizados)',
        summary:
            'Padronizam separadamente a Parte 1 (Língua Estrangeira), a Parte 2 (Conhecimentos Gerais) e a Redação em Língua Portuguesa usando média e desvio-padrão oficiais do subprograma.',
        formula:
            'APP1(Y) = 10 × (EBP1(Y) − M_P1(Y)) / DP_P1(Y) · APP2 = 10 × (EBP2 − M_P2) / DP_P2 · APNR = 10 × (NR − M_NR) / DP_NR',
        unit: 'Subescalas padronizadas (peso 7,2% Parte 1; 82,8% Parte 2; 10% Redação)',
        source: 'Cebraspe — Anexo V do Edital do PAS',
        limitations:
            'Nos subprogramas mais recentes com microdados públicos (2021–2023 a 2023–2025), média e desvio-padrão da Parte 1 são divulgados de forma agrupada; em 2018–2020 há tabelas por idioma.'
    },
    ebp1_ebp2: {
        id: 'ebp1_ebp2',
        title: 'Escore Bruto (EBP1 e EBP2)',
        summary:
            'Pontuação bruta obtida antes da padronização estatística. EBP1 corresponde à Parte 1 (Língua Estrangeira: Inglês, Espanhol ou Francês) e EBP2 à Parte 2 (demais áreas + questão discursiva tipo D).',
        formula: 'EBP = [NAC − NAD + 2×NBC + 2×NCC − 0,667×NCD] × X + ND (quando aplicável)',
        unit: 'Pontos brutos da prova (máximo de 100 pontos objetivos ponderados por X + discursivas)',
        source: 'Edital PAS/UnB — Anexo V',
        limitations:
            'Na 3ª etapa, obter EBP1 <= 0,000 ou EBP2 <= 0,000 acarreta eliminação automática do subprograma segundo os editais vigentes.'
    },
    redacao_nr: {
        id: 'redacao_nr',
        title: 'Nota de Redação (NR) e Regra Mínima',
        summary:
            'Nota final da prova de redação em Língua Portuguesa (escala de 0 a 10 pontos por etapa), resultante da nota de conteúdo/macroestrutura descontada pelos erros gramaticais por linha.',
        formula:
            'NR = NC − 2 × (NE / TL), com TL = total de linhas efetivamente escritas (máx. 30)',
        unit: 'Pontos de 0,000 a 10,000',
        source: 'Edital PAS/UnB — Critérios de correção da redação',
        limitations:
            'Regra eliminatória oficial: a soma ponderada das redações nas três etapas (NR1 + 2×NR2 + 3×NR3) não pode ser inferior a 20,000 pontos.'
    },
    itens_abcd: {
        id: 'itens_abcd',
        title: 'Tipos de Itens (A, B, C e D)',
        summary:
            'As provas objetivas e discursivas do PAS combinam quatro formatos oficiais de cobrança com pesos e penalidades diferentes.',
        formula:
            'Tipo A (Certo/Errado): +1×X ou −1×X · Tipo B (numérico): +2×X (sem desconto) · Tipo C (múltipla escolha): +2×X ou −0,667×X · Tipo D (discursiva): soma direta sem fator X',
        source: 'Guia da Prova — PAS/UnB (Cebraspe)',
        officialUrl: 'https://pas.unb.br/prova',
        officialLabel: 'Estrutura da prova — PAS/UnB'
    },
    parametro_x: {
        id: 'parametro_x',
        title: 'Parâmetro X e Pesos da Prova',
        summary:
            'Multiplicador que equaliza a pontuação máxima objetiva da prova para exatamente 100 pontos independentemente de pequenas variações ou questões anuladas.',
        formula:
            'X = 100 / (NA + 2×NB + 2×NC + 3×ND), com os itens das duas partes e 3 casas decimais',
        unit: 'Fator multiplicador adimensional',
        limitations:
            'Quando uma questão objetiva é anulada em favor de todos, a pontuação integral daquele item é atribuída a todos os candidatos presentes; itens em branco sempre pontuam zero.'
    },
    penalidade_anuladas: {
        id: 'penalidade_anuladas',
        title: 'Penalidade, Branco e Anuladas',
        summary:
            'Marcações divergentes do gabarito descontam pontos nos itens Tipo A (−1×X) e Tipo C (−0,667×X). Itens em branco não somam nem subtraem (0). Itens Tipo B e D não aplicam fator negativo.',
        limitations:
            'Deixar questões incertas em branco pode evitar EBP negativa na 3ª etapa, mas reduz o teto potencial do escore bruto.'
    },
    etapa1_clamping: {
        id: 'etapa1_clamping',
        title: 'Regras só da 1ª Etapa',
        summary:
            'Na 1ª etapa, EBP1 ou EBP2 negativo é trocado por 0,000. Quem faltou recebe 0,000 em EBP1, EBP2 e na redação, e não é eliminado por isso. O AP1 é calculado com esses valores e pode ser negativo.',
        unit: 'Piso oficial dos escores brutos da Etapa 1',
        officialUrl: 'https://pas.unb.br/calculo-da-nota',
        officialLabel: 'Cálculo oficial da nota — PAS/UnB'
    },
    subprograma_media_dp: {
        id: 'subprograma_media_dp',
        title: 'Média e Desvio-Padrão por Subprograma',
        summary:
            'Cada triênio (ex.: 2021–2023, 2022–2024, 2023–2025) possui médias e desvios-padrão próprios calculados sobre os participantes não eliminados de cada etapa.',
        source: 'Cebraspe — Editais de Resultado Final / Microdados',
        limitations:
            'Para subprogramas futuros sem média e desvio publicados pelo Cebraspe, qualquer simulação por boletim usa o subprograma histórico escolhido apenas como referência explícita.'
    }
};

export const COMPARATOR_HELP_TOPICS: Record<string, HelpTopic> = {
    nome_sigaa: {
        id: 'nome_sigaa',
        title: 'Nome completo no SIGAA',
        summary:
            'É o nome usado no catálogo oficial da UnB. Cursos com o mesmo nome podem ter registros diferentes conforme o campus, o turno ou o grau.'
    },
    grau_turno: {
        id: 'grau_turno',
        title: 'Grau e turno',
        summary:
            'O grau indica o tipo de formação, como bacharelado ou licenciatura. O turno indica o período em que o curso é ofertado, como diurno ou noturno. Consulte a oferta de turmas para saber os horários de cada disciplina.'
    },
    campus_unidade: {
        id: 'campus_unidade',
        title: 'Campus e unidade acadêmica',
        summary:
            'O campus indica a localização do curso. A unidade é a faculdade, o instituto ou o centro responsável pelo curso. As duas informações vêm do cadastro acadêmico. Uma disciplina específica pode ter aula em outro local.'
    },
    modalidade_ingresso: {
        id: 'modalidade_ingresso',
        title: 'Modalidade de concorrência',
        summary:
            'Escolha o sistema de concorrência usado na leitura das notas de corte. Universal é a categoria de ampla concorrência. As outras opções usam os cortes de suas respectivas cotas, quando disponíveis na fonte.'
    },
    nota_corte: {
        id: 'nota_corte',
        title: 'Nota de corte do PAS',
        summary:
            'O Programa de Avaliação Seriada (PAS) é uma forma de ingresso na UnB com três provas, uma por etapa do ensino médio. O desempenho em cada etapa é padronizado e entra, com pesos 1, 2 e 3, no Argumento Final (AF) usado na classificação.',
        formula: 'AF = AP1 + 2 × AP2 + 3 × AP3',
        unit: 'Pontos de Argumento Final. A escala admite valores negativos.',
        source: 'Boletins de Desempenho oficiais do Cebraspe',
        limitations:
            'O corte é a menor pontuação entre os selecionados no recorte publicado. Se aparecem 61 e 135 em Universal no mesmo subprograma, a menor pontuação selecionada foi de 61 pontos para o primeiro curso e 135 para o segundo na ampla concorrência. Os valores são históricos e mudam com o ciclo, o curso e a modalidade.',
        officialUrl: 'https://pas.unb.br/calculo-da-nota',
        officialLabel: 'Como a UnB calcula a nota do PAS'
    },
    corte_vestibular: {
        id: 'corte_vestibular',
        title: 'Nota de corte do Vestibular Tradicional',
        summary:
            'É o menor Escore Final entre os candidatos selecionados na edição e na modalidade de concorrência exibidas. Por exemplo, um corte de 80 indica que 80 pontos foi o menor escore publicado entre os selecionados naquele recorte.',
        unit: 'Pontos de Escore Final do Vestibular',
        source: 'Boletins de Desempenho oficiais do Cebraspe',
        limitations:
            'Compare cursos na mesma edição e modalidade. A escala do Vestibular é diferente da escala do PAS.'
    },
    vagas_pas: {
        id: 'vagas_pas',
        title: 'Vagas ofertadas e não preenchidas no PAS',
        summary:
            'O primeiro número é a quantidade de vagas oferecidas para o curso no subprograma exibido. O número entre parênteses indica quantas ficaram sem preenchimento no boletim publicado. Por exemplo, 30 (2 sobras) indica 30 vagas ofertadas e 2 sem preenchimento.',
        source: 'Boletins de Desempenho oficiais do Cebraspe'
    },
    demanda_vagas: {
        id: 'demanda_vagas',
        title: 'Demanda (Candidato/Vaga) e Vagas Não Preenchidas',
        summary:
            'Relação entre total de inscritos com opção pelo curso e total de vagas ofertadas na edição/subprograma do Cebraspe, além das eventuais vagas que sobraram após as convocações.',
        formula: 'Demanda = Inscritos / Vagas ofertadas',
        unit: 'Candidatos por vaga',
        source: 'Demanda de candidatos por vaga e Boletins oficiais do Cebraspe',
        limitations:
            'Mesmo em cursos com demanda superior a 1, eliminações por redação ou nota mínima podem gerar vagas não preenchidas.'
    },
    carga_horaria: {
        id: 'carga_horaria',
        title: 'Estrutura Curricular e Cargas Horárias',
        summary:
            'Distribuição oficial da carga horária exigida na matriz curricular vigente do curso no SIGAA: obrigatórias, mínimo de optativas, atividades complementares e prazos.',
        unit: 'Horas-aula (cada 15h equivale geralmente a 1 crédito acadêmico)',
        source: 'Matrizes curriculares sincronizadas do SIGAA UnB',
        limitations:
            'Disciplinas como TCC e Estágio Supervisionado dependem das regras do Projeto Pedagógico do Curso (PPC) e do histórico.'
    },
    matriz_vigente: {
        id: 'matriz_vigente',
        title: 'Matriz curricular vigente',
        summary:
            'É a versão da grade de requisitos usada para comparar os cursos. A tela mostra o código da matriz e o semestre em que ela passou a valer. Quem já cursa a graduação pode seguir a matriz vinculada ao seu ingresso.',
        source: 'Matrizes curriculares do SIGAA UnB'
    },
    obrigatorias_optativas: {
        id: 'obrigatorias_optativas',
        title: 'Obrigatórias e optativas mínimas',
        summary:
            'O primeiro número é a carga de componentes que a matriz exige de todos os estudantes. O segundo é a carga mínima que você deve completar escolhendo entre as optativas aceitas pelo curso.',
        unit: 'Horas'
    },
    complementares_modulo_livre: {
        id: 'complementares_modulo_livre',
        title: 'Complementares e módulo livre',
        summary:
            'O mínimo de complementares indica quantas horas de atividades aceitas pelo curso precisam ser comprovadas. O máximo de módulo livre indica quanto de componentes fora da lista de obrigatórias e optativas pode ser aproveitado, conforme as regras da matriz.',
        unit: 'Horas'
    },
    duracao_curso: {
        id: 'duracao_curso',
        title: 'Duração prevista do curso',
        summary:
            'São os prazos mínimo e máximo em semestres indicados na matriz. Eles orientam o planejamento do curso. O tempo individual também depende da oferta de disciplinas e das regras que se aplicam ao estudante.'
    },
    tcc_estagio: {
        id: 'tcc_estagio',
        title: 'TCC e estágio na matriz obrigatória',
        summary:
            'Indica se a matriz lista Trabalho de Conclusão de Curso e estágio como componentes obrigatórios. Consulte o projeto pedagógico do curso para saber o formato, os pré-requisitos e como cumprir cada obrigação.'
    },
    aprovacao_disciplinas: {
        id: 'aprovacao_disciplinas',
        title: 'Taxas de Aprovação, Reprovação e Trancamento',
        summary:
            'Percentual consolidado de aprovações, reprovações e trancamentos nas matrículas em disciplinas vinculadas ao curso no ano-base publicado pelo Anuário Estatístico.',
        unit: 'Percentual (%) sobre matrículas em disciplinas',
        source: 'DPO/UnB — Anuário Estatístico',
        limitations:
            'Edições preliminares ainda não consolidam integralmente o 2º semestre e podem variar até o fechamento oficial.'
    },
    reprovacao_disciplinas: {
        id: 'reprovacao_disciplinas',
        title: 'Reprovação em disciplinas',
        summary:
            'É a parcela das matrículas em disciplinas registrada como reprovada no ano-base. Uma taxa de 15% corresponde a 15 reprovações a cada 100 matrículas nesse recorte. Um estudante pode aparecer em mais de uma matrícula.',
        source: 'DPO/UnB — Anuário Estatístico'
    },
    trancamento_disciplinas: {
        id: 'trancamento_disciplinas',
        title: 'Trancamento de disciplinas',
        summary:
            'É a parcela das matrículas em disciplinas registrada como trancada no ano-base. O indicador conta trancamentos de componentes. A evasão do curso é apresentada em outra linha.',
        source: 'DPO/UnB — Anuário Estatístico'
    },
    matriculas_disciplinas: {
        id: 'matriculas_disciplinas',
        title: 'Total de matrículas em disciplinas',
        summary:
            'É a quantidade de registros de matrícula em disciplinas no ano-base. Uma pessoa matriculada em cinco disciplinas contribui com cinco registros. Esse total ajuda a interpretar a base das taxas acadêmicas.'
    },
    matriculados_ativos: {
        id: 'matriculados_ativos',
        title: 'Matriculados ativos',
        summary:
            'É o número de estudantes que constam como matriculados no curso no recorte publicado do ano-base. Esse indicador ajuda a entender o tamanho do curso.'
    },
    ingressantes_concluintes: {
        id: 'ingressantes_concluintes',
        title: 'Ingressantes e concluintes no ano',
        summary:
            'O primeiro valor é o número de estudantes que entraram naquele ano. O segundo é o número de estudantes que se formaram no mesmo ano, com ingressos de períodos diferentes.'
    },
    pcd_bolsas: {
        id: 'pcd_bolsas',
        title: 'Estudantes PcD e bolsas de pesquisa',
        summary:
            'O primeiro número conta estudantes com deficiência no recorte publicado. O segundo mostra a contagem de bolsas de pesquisa informada para o curso no mesmo ano. Um traço indica que a fonte não trouxe o valor.',
        source: 'DPO/UnB — Anuário Estatístico'
    },
    formados_por_100: {
        id: 'formados_por_100',
        title: 'Formados por 100 ingressantes (NÃO é taxa de conclusão de turma)',
        summary:
            'Razão transversal entre concluintes e ingressantes do mesmo ano-base multiplicada por 100. Compara duas populações distintas (quem entrou agora vs. quem se formou agora).',
        formula: '(Concluintes do ano X / Ingressantes do ano X) × 100',
        unit: 'Formados para cada 100 ingressantes no mesmo ano',
        source: 'DPO/UnB — Anuário Estatístico',
        limitations:
            'ATENÇÃO: este indicador NÃO mede quantos alunos de uma mesma turma concluem o curso ao longo do tempo (coorte longitudinal). Pode ultrapassar 100% ou oscilar por variação de vagas.'
    },
    evasao_anual: {
        id: 'evasao_anual',
        title: 'Evasão Anual (Desvinculados por 100 matrículas)',
        summary:
            'Proporção de estudantes desvinculados (desligamento, abandono, desistência ou transferência de curso) sobre o total de registrados no ano.',
        formula: '(Desvinculados no ano / Matriculados no ano) × 100',
        unit: 'Percentual anual (%)',
        source: 'DPO/UnB — Anuário Estatístico',
        limitations:
            'Em anos preliminares, o DPO costuma repetir temporariamente o dado de evasão ou omitir desligamentos até o fechamento anual.'
    },
    ingresso_conjunto_abi: {
        id: 'ingresso_conjunto_abi',
        title: 'Ingresso Conjunto / ABI',
        summary:
            'Cursos com entrada unificada em Área Básica de Ingresso (como Engenharias na FCTE/Gama), nos quais o estudante opta pela habilitação específica após os semestres iniciais.',
        source: 'DPO/UnB e Editais do Cebraspe',
        limitations:
            'Nos editais de entrada e em parte dos registros DPO, os números de vagas, corte e ingressantes pertencem à área conjunta de ingresso.'
    },
    dado_preliminar: {
        id: 'dado_preliminar',
        title: 'Prévia / Edição Preliminar do DPO',
        summary:
            'Indica que os números provêm da edição preliminar mais recente do Anuário Estatístico da UnB (geralmente ano-base em consolidação), sujeita a revisão no fechamento oficial.',
        limitations:
            'Por transparência e rigor estatístico, o Followw não destaca como vantagem/desvantagem comparações entre um ano preliminar e outro ano fechado de base distinta.'
    }
};
