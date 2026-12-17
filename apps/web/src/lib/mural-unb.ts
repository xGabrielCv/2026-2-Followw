import {
    Accessibility,
    Archive,
    ArrowLeftRight,
    Award,
    BadgeCheck,
    BarChart3,
    BookCheck,
    BookOpen,
    BriefcaseBusiness,
    Building2,
    Bus,
    BusFront,
    CalendarDays,
    CalendarX,
    Clapperboard,
    ClipboardCheck,
    ClipboardList,
    Compass,
    Database,
    DoorOpen,
    Dumbbell,
    FileCheck2,
    FileInput,
    Files,
    FileText,
    FlaskConical,
    Globe,
    GraduationCap,
    HandCoins,
    HandHeart,
    Headset,
    HeartHandshake,
    Hospital,
    House,
    IdCard,
    Landmark,
    Languages,
    Laptop,
    Layers,
    LibraryBig,
    Lightbulb,
    ListChecks,
    Mail,
    MapPin,
    Megaphone,
    MessageSquareText,
    MessagesSquare,
    Microscope,
    MonitorPlay,
    Newspaper,
    NotebookPen,
    PackageSearch,
    Palette,
    Presentation,
    Radio,
    Route,
    Scale,
    ScanBarcode,
    ScrollText,
    Search,
    Shield,
    ShieldAlert,
    ShieldCheck,
    Sparkles,
    Ticket,
    Tickets,
    University,
    UserCheck,
    UserPlus,
    UsersRound,
    Utensils,
    Wifi
} from 'lucide-react';

// Paleta ampla para distinguir cartões vizinhos no grid (claro e escuro).
const TONES = {
    purple: 'bg-purple-500/15 text-purple-700 dark:text-purple-300',
    teal: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
    blue: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
    amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    indigo: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
    sky: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
    rose: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
    orange: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
    yellow: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300',
    lime: 'bg-lime-500/15 text-lime-700 dark:text-lime-300',
    violet: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
    fuchsia: 'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300',
    cyan: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
    pink: 'bg-pink-500/15 text-pink-700 dark:text-pink-300',
    red: 'bg-red-500/15 text-red-700 dark:text-red-300'
} as const;

export const MURAL_CARDS = {
    unb_calouros: {
        title: 'Boas-vindas aos calouros',
        description: 'Recepção e Manual do Calouro da UnB.',
        details:
            'A programação de acolhimento e o Manual do Calouro reúnem atividades de recepção e orientações sobre registro, matrícula e identidade estudantil.',
        icon: Sparkles,
        tone: TONES.purple
    },
    unb_confirmacao_curso: {
        title: 'Confirmação de curso',
        description: 'Procedimento obrigatório para ingressantes.',
        details:
            'Estudantes recém-ingressantes precisam confirmar o interesse na vaga junto à Secretaria de Administração Acadêmica no prazo do semestre.',
        icon: UserCheck,
        tone: TONES.teal
    },
    unb_calendario: {
        title: 'Calendário da graduação',
        description: 'Aulas, matrículas, pós e períodos de verão.',
        details:
            'Na Secretaria de Administração Acadêmica você confere datas por atividade e os calendários de graduação e pós-graduação. Consulte o documento do período em que vai estudar.',
        icon: CalendarDays,
        tone: TONES.blue
    },
    unb_canais: {
        title: 'Canais oficiais da UnB',
        description: 'Grupos, redes sociais e contatos institucionais.',
        details:
            'Acompanhe canais, perfis e contatos divulgados diretamente em páginas oficiais da UnB. A lista também é gerenciada pelo painel do Followw.',
        icon: Radio,
        tone: TONES.amber
    },
    unb_matricula: {
        title: 'Matrícula em disciplinas',
        description: 'Etapas, critérios da SAA e acesso ao SIGAA.',
        details:
            'Veja como as solicitações são processadas e onde conferir os critérios de prioridade na SAA, ou acesse diretamente o SIGAA para acompanhar sua matrícula.',
        icon: ListChecks,
        tone: TONES.emerald
    },
    unb_turmas_publicas: {
        title: 'Turmas e componentes (SIGAA público)',
        description: 'Consulte oferta, componentes e docentes sem login.',
        details:
            'O SIGAA público permite pesquisar turmas abertas, componentes curriculares e docentes sem entrar na sua conta. Use-o para conferir a oferta oficial e confirme horários e vagas antes da matrícula.',
        icon: Search,
        tone: TONES.cyan
    },
    unb_sigaa: {
        title: 'Portal SIGAA UnB',
        description: 'Acesso direto ao sistema acadêmico oficial.',
        details:
            'Abra a página oficial de autenticação integrada para acessar histórico, matrícula, atestados e turmas diretamente no SIGAA da UnB.',
        icon: GraduationCap,
        tone: TONES.indigo
    },
    unb_noticias: {
        title: 'UnB Notícias',
        description: 'Comunicados, agenda e reportagens da UnB.',
        details:
            'Portal oficial mantido pela Secretaria de Comunicação (Secom) com notas institucionais, eventos nos campi e boletins de serviço.',
        icon: Newspaper,
        tone: TONES.sky
    },
    unb_assistencia: {
        title: 'Assistência estudantil',
        description: 'Programas e canais de atendimento.',
        details:
            'Veja os serviços de assistência e saiba qual unidade procurar para orientações sobre apoio à permanência. Consulte as condições de cada programa antes de se inscrever.',
        icon: HandHeart,
        tone: TONES.rose
    },
    unb_moradia: {
        title: 'Moradia estudantil',
        description: 'Casa do Estudante Universitário.',
        details:
            'A DDS publica as orientações sobre a Casa do Estudante e os critérios do programa. Confira o público atendido e a seleção vigente no portal da Universidade.',
        icon: House,
        tone: TONES.orange
    },
    unb_auxilios: {
        title: 'Auxílios estudantis',
        description: 'Alimentação, transporte, creche e outros programas.',
        details:
            'A DDS reúne as modalidades de auxílio e as orientações de participação. Veja a documentação e os editais de cada programa antes de enviar um pedido.',
        icon: HandCoins,
        tone: TONES.yellow
    },
    unb_mapas: {
        title: 'Mapas dos campi',
        description: 'Endereços e localização dos quatro campi.',
        details:
            'O portal Vem pra UnB reúne a localização de Darcy Ribeiro, Gama, Ceilândia e Planaltina. Confirme o prédio com a unidade responsável se o mapa não apontar a sala.',
        icon: MapPin,
        tone: TONES.lime
    },
    unb_ensalamento: {
        title: 'Ensalamento e salas de uso comum',
        description: 'Salas de aula, equipamentos e orientações da Prefeitura.',
        details:
            'A Coordenadoria de Gestão de Espaços de Uso Comum da Prefeitura cuida do ensalamento das salas de aula de uso comum e publica a lista de salas e equipamentos. Em caso de dúvida sobre o local da aula, confirme com a sua unidade.',
        icon: DoorOpen,
        tone: TONES.amber
    },
    unb_curriculos: {
        title: 'Currículo e integralização',
        description: 'Matrizes e projetos pedagógicos dos cursos.',
        details:
            'Selecione seu curso no SIGAA público e abra a estrutura curricular ou o projeto pedagógico. Use a matriz que se aplica ao seu ingresso para conferir carga horária, componentes obrigatórios e requisitos de conclusão, incluindo TCC e estágio quando previstos.',
        icon: Award,
        tone: TONES.violet
    },
    unb_normas: {
        title: 'Normas da graduação',
        description: 'Regimento e normas acadêmicas por assunto.',
        details:
            'O DEG reúne referências sobre matrícula, revisão de menção, mudança de curso e outros procedimentos. Consulte a norma aplicável e confirme prazos com a secretaria do seu curso.',
        icon: Scale,
        tone: TONES.fuchsia
    },
    unb_formularios: {
        title: 'Formulários acadêmicos',
        description: 'Documentos para solicitações à SAA.',
        details:
            'Encontre formulários para revisão de menção, aproveitamento, exercícios domiciliares e outros pedidos. Confira na página da SAA como encaminhar o documento escolhido.',
        icon: Files,
        tone: TONES.cyan
    },
    unb_documentos: {
        title: 'Documentos acadêmicos',
        description: 'Histórico, declarações e atestados na SAA.',
        details:
            'Orientações da Secretaria de Administração Acadêmica para emissão de declarações, históricos e documentos escolares oficiais.',
        icon: FileCheck2,
        tone: TONES.pink
    },
    unb_conferir_documento: {
        title: 'Autenticidade de documentos',
        description: 'Confira documentos assinados no SEI-UnB.',
        details:
            'Use a conferência pública do SEI para verificar a autenticidade de um documento emitido pela UnB com o código de verificação impresso nele. O diploma digital tem validação própria, no cartão de colação de grau e diplomas.',
        icon: BadgeCheck,
        tone: TONES.blue
    },
    unb_sei: {
        title: 'Peticionamento no SEI',
        description: 'Como protocolar solicitações acadêmicas.',
        details:
            'A SAA indica quais pedidos podem ser protocolados eletronicamente e orienta sobre documentação e acesso ao SEI-UnB.',
        icon: FileInput,
        tone: TONES.red
    },
    unb_regras: {
        title: 'Manual e serviços da UnB',
        description: 'Serviços para o dia a dia no campus.',
        details:
            'Veja orientações sobre alimentação, transporte e outras estruturas de apoio. O portal de boas-vindas também dá acesso ao manual e às plataformas da Universidade.',
        icon: FileText,
        tone: TONES.teal
    },
    unb_identidade: {
        title: 'Identidade estudantil',
        description: 'Carteirinha física e versão digital (SAA).',
        details:
            'Consulte as orientações gerais de boas-vindas ou acesse a página da SAA para gerar e usar a identidade estudantil digital nos serviços da UnB.',
        icon: IdCard,
        tone: TONES.indigo
    },
    unb_aprender: {
        title: 'Aprender 3',
        description: 'Salas virtuais, materiais e atividades.',
        details:
            'Acesse o ambiente Moodle da UnB para encontrar os espaços das disciplinas que usam a plataforma. O acesso é feito diretamente no site da Universidade.',
        icon: MonitorPlay,
        tone: TONES.blue
    },
    unb_ead: {
        title: 'Educação a distância (CEAD)',
        description: 'Cursos, polos e orientações para estudar a distância.',
        details:
            'O CEAD reúne cursos a distância de graduação e pós-graduação, polos e orientações para quem estuda nessa modalidade. Veja também como usar os ambientes virtuais de aprendizagem da Universidade.',
        icon: Laptop,
        tone: TONES.violet
    },
    unb_conta_digital: {
        title: 'Conta e e-mail institucional',
        description: 'E-mail UnB, Teams, Office e sistemas.',
        details:
            'Consulte a STI para ativar ou recuperar seu acesso de estudante e veja o guia completo dos sistemas acadêmicos usados na graduação.',
        icon: Mail,
        tone: TONES.orange
    },
    unb_atendimento_ti: {
        title: 'Suporte e chamados de TI',
        description: 'Atendimento da STI para conta e sistemas.',
        details:
            'Portal oficial de chamados (GLPI) para solicitar suporte técnico de conta institucional, e-mail UnB, rede sem fio e plataformas acadêmicas.',
        icon: Headset,
        tone: TONES.emerald
    },
    unb_passe: {
        title: 'Passe Livre Estudantil',
        description: 'Orientações sobre cadastro e renovação.',
        details:
            'A Secretaria de Administração Acadêmica explica como solicitar o benefício, regravar o cartão e resolver pendências de cadastro.',
        icon: Ticket,
        tone: TONES.amber
    },
    unb_transporte: {
        title: 'Transporte intercampi',
        description: 'Onde consultar o transporte entre campi.',
        details:
            'O portal da UnB indica o serviço de transporte entre os campi. A página de apresentação está disponível, mas confirme os horários vigentes com o canal oficial antes de viajar.',
        icon: Bus,
        tone: TONES.purple
    },
    unb_circular: {
        title: 'Circular Darcy Ribeiro',
        description: 'Horários publicados pela Prefeitura da UnB.',
        details:
            'A página da Prefeitura informa itinerários e pontos de parada do circular. Confira alterações no site oficial antes de sair.',
        icon: BusFront,
        tone: TONES.sky
    },
    unb_ru_unidades: {
        title: 'Restaurantes universitários',
        description: 'Endereços e informações por unidade.',
        details:
            'Conheça as unidades do RU e consulte as informações de cada campus. O site institucional também reúne os canais de atendimento do restaurante.',
        icon: Utensils,
        tone: TONES.yellow
    },
    unb_biblioteca: {
        title: 'Biblioteca e espaços de estudo',
        description: 'Salões e espaços da Biblioteca Central.',
        details:
            'Confira as salas de estudo individual e em grupo e as orientações de uso. Veja a disponibilidade e o horário da unidade antes de se deslocar.',
        icon: BookOpen,
        tone: TONES.violet
    },
    unb_acervo: {
        title: 'Empréstimos e acervo da BCE',
        description: 'Empréstimos, bases digitais e e-books.',
        details:
            'Consulte as regras de empréstimo e devolução da Biblioteca Central ou acesse o portal de bases de dados e livros digitais gratuitos da UnB.',
        icon: LibraryBig,
        tone: TONES.rose
    },
    unb_biblioteca_autosservico: {
        title: 'Autosserviço da biblioteca',
        description: 'Autoempréstimo, devolução, guarda-volumes e scanner.',
        details:
            'Conheça os totens de autoempréstimo, autodevolução e os equipamentos de digitalização disponíveis para estudantes na Biblioteca Central.',
        icon: ScanBarcode,
        tone: TONES.teal
    },
    unb_revistas: {
        title: 'Periódicos científicos da UnB',
        description: 'Revistas acadêmicas de acesso aberto.',
        details:
            'Encontre a coleção de periódicos digitais publicados pela Universidade e consulte a revista ou a área de pesquisa de seu interesse.',
        icon: BookCheck,
        tone: TONES.fuchsia
    },
    unb_pos_graduacao: {
        title: 'Programas de pós-graduação',
        description: 'Programas, editais de seleção e contatos do DPG.',
        details:
            'O DPG reúne os programas de pós-graduação da UnB, com coordenação e contatos, e publica editais de seleção. Consulte o edital de cada programa para saber vagas, documentos e prazos.',
        icon: Microscope,
        tone: TONES.teal
    },
    unb_repositorio: {
        title: 'Repositório da pós-graduação',
        description: 'Produção acadêmica por programa.',
        details:
            'O DPG organiza atalhos para a produção dos programas da UnB. Use-os para localizar dissertações e teses na sua área.',
        icon: Archive,
        tone: TONES.lime
    },
    unb_rede: {
        title: 'Wi-Fi e serviços digitais',
        description: 'Eduroam, UnB Wireless e serviços da STI.',
        details:
            'A Secretaria de Tecnologia da Informação fornece instruções de conexão por dispositivo e orientações sobre o acesso aos serviços digitais da Universidade.',
        icon: Wifi,
        tone: TONES.cyan
    },
    unb_etir: {
        title: 'Segurança da informação (ETIR)',
        description: 'Prevenção e resposta a incidentes cibernéticos.',
        details:
            'A equipe de prevenção, tratamento e resposta a incidentes cibernéticos da STI publica orientações de segurança da informação. Proteja seus acessos e use os canais oficiais da STI para tratar problemas na sua conta.',
        icon: ShieldCheck,
        tone: TONES.red
    },
    unb_acessibilidade: {
        title: 'Acessibilidade',
        description: 'Como solicitar apoio e adaptações.',
        details:
            'A DACES descreve os serviços para discentes, incluindo atendimento, recursos de acessibilidade e articulação com unidades acadêmicas. Use o canal oficial indicado para solicitar apoio.',
        icon: Accessibility,
        tone: TONES.emerald
    },
    unb_transporte_acessivel: {
        title: 'Transporte acessível',
        description: 'Solicitação de transporte adaptado.',
        details:
            'A Diretoria de Acessibilidade explica como solicitar o veículo adaptado e informa os canais do serviço no campus Darcy Ribeiro.',
        icon: BusFront,
        tone: TONES.indigo
    },
    unb_saude: {
        title: 'Acolhimento psicossocial',
        description: 'Atendimento e orientações da DASU.',
        details:
            'A página da Coordenação de Atenção Psicossocial explica os tipos de acolhimento e como entrar em contato para saber qual atendimento procurar.',
        icon: HeartHandshake,
        tone: TONES.pink
    },
    unb_hub: {
        title: 'Hospital Universitário (HUB)',
        description: 'Atendimento, assistência e ensino em saúde.',
        details:
            'O Hospital Universitário de Brasília (HUB-UnB) integra assistência pelo SUS, ensino e pesquisa. Consulte informações de atendimento, contatos e serviços no portal oficial.',
        icon: Hospital,
        tone: TONES.teal
    },
    unb_direitos: {
        title: 'Direitos humanos e acolhimento',
        description: 'Apoio em casos de violência ou discriminação.',
        details:
            'Encontre na Secretaria de Direitos Humanos os canais de acolhimento e orientações institucionais para situações de assédio, discriminação e outras violações.',
        icon: ShieldAlert,
        tone: TONES.red
    },
    unb_seguranca: {
        title: 'Segurança nos campi',
        description: 'Portarias, plantão e canais da Prefeitura.',
        details:
            'Consulte os contatos e a área de atuação da Diretoria de Segurança para saber qual canal procurar em cada situação.',
        icon: Shield,
        tone: TONES.blue
    },
    unb_perdidos_oficial: {
        title: 'Achados e perdidos oficial',
        description: 'Como localizar ou entregar objetos na UnB.',
        details:
            'A Prefeitura explica como procurar a portaria e como funciona o atendimento central. Consulte o procedimento de devolução antes de ir buscar um objeto.',
        icon: PackageSearch,
        tone: TONES.orange
    },
    unb_estagio: {
        title: 'Regras de estágio',
        description: 'Estágio obrigatório e não obrigatório.',
        details:
            'O DEG reúne o regulamento geral e as instruções de formalização. Para saber quais atividades podem contar na integralização, consulte o projeto pedagógico e a coordenação do seu curso.',
        icon: BriefcaseBusiness,
        tone: TONES.amber
    },
    unb_estagio_documentos: {
        title: 'Documentos de estágio',
        description: 'Termo de compromisso, plano e relatórios.',
        details:
            'O FAQ do DEG orienta sobre assinaturas, cadastro no SIGAA, aditivos e relatórios. Consulte a coordenação para confirmar se um estágio não obrigatório pode contar na carga horária do seu curso.',
        icon: ClipboardList,
        tone: TONES.sky
    },
    unb_aproveitamento: {
        title: 'Aproveitamento de estudos',
        description: 'Regras para dispensa e registro de créditos.',
        details:
            'Encontre as normas para solicitar aproveitamento de estudos ou dispensa de componentes. Para carga horária de estágio, consulte também as regras do curso e a coordenação.',
        icon: Layers,
        tone: TONES.purple
    },
    unb_trancamento: {
        title: 'Trancamento de matrícula',
        description: 'Normas para trancamento de disciplina ou semestre.',
        details:
            'O DEG reúne as regras e as diferenças entre modalidades de trancamento. Confira os prazos no calendário da graduação antes de solicitar.',
        icon: CalendarX,
        tone: TONES.rose
    },
    unb_mudanca_curso: {
        title: 'Mudança de curso e dupla diplomação',
        description: 'Orientações, editais e condições.',
        details:
            'Veja as modalidades e os editais publicados pela SAA. Os critérios e as datas de inscrição dependem da chamada e do curso de destino.',
        icon: ArrowLeftRight,
        tone: TONES.teal
    },
    unb_aluno_especial: {
        title: 'Aluno especial',
        description: 'Cursar disciplinas sem ser aluno regular.',
        details:
            'A SAA explica o que é a matrícula como aluno especial, para quem se destina e como solicitar, na graduação ou na pós-graduação. A matrícula depende da existência de vaga e do calendário vigente.',
        icon: UserPlus,
        tone: TONES.sky
    },
    unb_tcc: {
        title: 'TCC e depósito na biblioteca',
        description: 'Entrega do trabalho e termos da Biblioteca Central.',
        details:
            'Confira as instruções da BCE para entregar a versão final à secretaria e preencher o termo de autorização. Consulte o projeto pedagógico ou a coordenação do seu curso para saber os requisitos de matrícula, orientação, defesa e integralização.',
        icon: BookCheck,
        tone: TONES.violet
    },
    unb_enade: {
        title: 'ENADE na UnB',
        description: 'Orientações sobre participação e regularidade.',
        details:
            'O Decanato de Ensino de Graduação reúne comunicados, critérios de enquadramento e orientações aos estudantes convocados para o Exame Nacional de Desempenho dos Estudantes.',
        icon: ClipboardCheck,
        tone: TONES.emerald
    },
    unb_diplomas: {
        title: 'Colação de grau e diplomas',
        description: 'Orientações na SAA e diploma digital.',
        details:
            'Consulte as instruções da SAA sobre colação de grau e emissão de diplomas, ou acesse o portal oficial de validação do diploma digital da UnB.',
        icon: ScrollText,
        tone: TONES.yellow
    },
    unb_monitoria: {
        title: 'Monitoria',
        description: 'Regras, orientações e seleções.',
        details:
            'Encontre as orientações do DEG e confira com sua unidade as vagas e o edital do período antes de se inscrever.',
        icon: Presentation,
        tone: TONES.lime
    },
    unb_proic: {
        title: 'Iniciação científica',
        description: 'Programas e editais de pesquisa.',
        details:
            'O ProIC reúne chamadas, orientações para submissão e informações sobre projetos de iniciação científica. Confira o edital do ciclo em que pretende participar.',
        icon: FlaskConical,
        tone: TONES.cyan
    },
    unb_pet: {
        title: 'Programa de Educação Tutorial',
        description: 'Grupos PET, atividades e seleções.',
        details:
            'O DEG apresenta os grupos e o programa que reúne ensino, pesquisa e extensão. Consulte o grupo e as chamadas de seleção para saber como participar.',
        icon: UsersRound,
        tone: TONES.emerald
    },
    unb_extensao: {
        title: 'Extensão e bolsas',
        description: 'Projetos, atividades e seleções do DEX.',
        details:
            'Veja como participar de ações de extensão e encontre editais e oportunidades. Cada seleção publica seus próprios requisitos e prazos.',
        icon: University,
        tone: TONES.indigo
    },
    unb_inovacao: {
        title: 'Inovação, CDT e PCTec',
        description: 'Empreendedorismo, propriedade intelectual e parque tecnológico.',
        details:
            'O Centro de Apoio ao Desenvolvimento Tecnológico (CDT) e o Parque Científico e Tecnológico (PCTec) apoiam projetos de inovação, empresas juniores, incubação e parcerias na UnB.',
        icon: Lightbulb,
        tone: TONES.cyan
    },
    unb_semana_universitaria: {
        title: 'Semana Universitária',
        description: 'Atividades abertas e programação de extensão.',
        details:
            'O DEX publica a programação, os editais e as orientações para quem deseja participar ou propor atividades na edição vigente.',
        icon: Megaphone,
        tone: TONES.fuchsia
    },
    unb_cultura: {
        title: 'Difusão cultural (DDC)',
        description: 'Exposições, concertos e espaços culturais.',
        details:
            'Programação artística e cultural promovida pela Diretoria de Difusão Cultural (DEX), incluindo a Casa da Cultura da América Latina.',
        icon: Palette,
        tone: TONES.pink
    },
    unb_midia: {
        title: 'UnBTV e Editora UnB',
        description: 'Programação audiovisual e livros da Universidade.',
        details:
            'A UnBTV, o canal universitário, divulga programação educativa e cultural, e a Editora UnB publica livros da Universidade. Os dois são serviços externos mantidos pela UnB.',
        icon: Clapperboard,
        tone: TONES.indigo
    },
    unb_idiomas: {
        title: 'UnB Idiomas',
        description: 'Cursos, inscrições e exames de língua.',
        details:
            'Confira turmas, datas de inscrição e chamadas do programa, além das informações sobre exames de competência leitora.',
        icon: Languages,
        tone: TONES.orange
    },
    unb_intercambio: {
        title: 'Intercâmbio',
        description: 'Mobilidade acadêmica e editais da INT.',
        details:
            'Conheça o programa de mobilidade, as formas de candidatura e os documentos da Secretaria de Assuntos Internacionais. Os requisitos variam por edital.',
        icon: Globe,
        tone: TONES.sky
    },
    unb_mobilidade_nacional: {
        title: 'Mobilidade acadêmica nacional',
        description: 'Como cursar um período em outra instituição.',
        details:
            'O DEG explica os requisitos, documentos e etapas para participar de mobilidade entre instituições federais no Brasil.',
        icon: Route,
        tone: TONES.amber
    },
    unb_eventos: {
        title: 'Apoio para eventos',
        description: 'Auxílio para participação em eventos acadêmicos.',
        details:
            'O DEG reúne resultados, editais e orientações para estudantes de graduação que vão participar de eventos no Brasil ou no exterior. Confira os critérios e o calendário da chamada.',
        icon: Tickets,
        tone: TONES.purple
    },
    unb_esporte: {
        title: 'Esporte e lazer',
        description: 'Programas e atividades da UnB.',
        details:
            'Explore os projetos da Coordenação de Esporte e Lazer e consulte as orientações para participar das atividades oferecidas.',
        icon: Dumbbell,
        tone: TONES.lime
    },
    unb_representacao: {
        title: 'Representação estudantil',
        description: 'Centros acadêmicos, DCE e participação.',
        details:
            'A Coordenação de Organizações Comunitárias apresenta o apoio institucional à representação e orienta sobre o registro de centros acadêmicos.',
        icon: MessagesSquare,
        tone: TONES.teal
    },
    unb_ouvidoria: {
        title: 'Ouvidoria da UnB',
        description: 'Canais oficiais de manifestação e contato.',
        details:
            'A Ouvidoria orienta como encaminhar pedidos, sugestões, reclamações e denúncias institucionais pelos canais oficiais.',
        icon: MessageSquareText,
        tone: TONES.rose
    },
    unb_formas_ingresso: {
        title: 'Formas de ingresso na UnB',
        description: 'PAS, Vestibular, ENEM e transferências.',
        details:
            'Veja na SAA todas as modalidades de ingresso disponíveis na Universidade de Brasília, incluindo chamadas de transferência e portador de diploma.',
        icon: GraduationCap,
        tone: TONES.blue
    },
    unb_vestibular: {
        title: 'Vestibular e PAS (Cebraspe)',
        description: 'Publicações do Vestibular e do PAS UnB.',
        details:
            'Escolha entre o portal de publicações do Vestibular ou a página oficial do Programa de Avaliação Seriada (PAS) no Cebraspe.',
        icon: NotebookPen,
        tone: TONES.violet
    },
    unb_transparencia: {
        title: 'Portal da Transparência',
        description: 'Consultas públicas sobre a Fundação Universidade de Brasília.',
        details:
            'O portal da CGU permite consultar orçamento, gastos e outras informações públicas da UnB. O Followw apenas abre o portal. A consulta e o uso das informações são de sua responsabilidade e seguem as regras do serviço oficial.',
        icon: Landmark,
        tone: TONES.indigo
    },
    unb_em_numeros: {
        title: 'UnB em números',
        description: 'Indicadores institucionais e dados da Universidade.',
        details:
            'Consulte o painel institucional com quantitativos de estudantes, docentes, cursos, estrutura e indicadores oficiais divulgados pela Universidade de Brasília.',
        icon: BarChart3,
        tone: TONES.amber
    },
    unb_dados_abertos: {
        title: 'Portal de Dados Abertos da UnB',
        description: 'Conjuntos de dados públicos e séries abertas da UnB.',
        details:
            'Acesse os catálogos públicos em dados.unb.br para consultar planilhas, microdados agregados e indicadores publicados pela Universidade de Brasília.',
        icon: Database,
        tone: TONES.cyan
    },
    unb_repositorio_dpo: {
        title: 'Repositório de Dados do DPO',
        description: 'Painéis e séries históricas oficiais do DPO/UnB.',
        details:
            'Explore o repositório oficial mantido pela Diretoria de Planejamento e Orçamento com séries históricas de graduação, vagas e evasão.',
        icon: Layers,
        tone: TONES.blue
    },
    unb_dpo: {
        title: 'Diretoria de Planejamento e Orçamento (DPO)',
        description: 'Planejamento, estatísticas e relatórios anuais da UnB.',
        details:
            'Portal institucional do DPO com notas metodológicas, Anuários Estatísticos e indicadores de acompanhamento acadêmico e orçamentário.',
        icon: Compass,
        tone: TONES.indigo
    },
    unb_anuario: {
        title: 'Anuário Estatístico da UnB',
        description: 'Quadros oficiais por curso, unidade e ano-base.',
        details:
            'Consulte a versão web do Anuário Estatístico da UnB com dados oficiais de ingressantes, matriculados, concluintes, evasão e rendimento por disciplina.',
        icon: BarChart3,
        tone: TONES.teal
    },
    unb_extensao_fazer: {
        title: 'Como fazer extensão na UnB (DEX)',
        description: 'Diretrizes, fluxos e registro de extensão para estudantes.',
        details:
            'Guia oficial do Decanato de Extensão (DEX) sobre como cumprir horas e atividades curriculares de extensão (ACE) em projetos e eventos da UnB.',
        icon: Sparkles,
        tone: TONES.emerald
    },
    unb_extensao_fcte: {
        title: 'Campus Gama (FCTE) — Portal e cursos',
        description: 'Informações acadêmicas, extensão e avisos da FCTE.',
        details:
            'Portal oficial da Faculdade de Ciências e Tecnologias em Engenharia (UnB Gama) com avisos acadêmicos, cursos de engenharia e ações da unidade.',
        icon: Building2,
        tone: TONES.sky
    },
    unb_extensao_fce: {
        title: 'Campus Ceilândia (FCE/FCTS) — Extensão',
        description: 'Projetos e orientações de extensão na FCTS.',
        details:
            'Página oficial da Faculdade de Ciências e Tecnologias em Saúde (UnB Ceilândia) dedicada a atividades, projetos e fluxos de extensão.',
        icon: Building2,
        tone: TONES.rose
    },
    unb_complementares_fce: {
        title: 'Atividades complementares (FCE/FCTS)',
        description: 'Regras e envio de atividades complementares na FCTS.',
        details:
            'Consulte normas, tabela de aproveitamento e orientações da FCTS/UnB Ceilândia para integralização de atividades complementares.',
        icon: ClipboardCheck,
        tone: TONES.violet
    },
    unb_extensao_sigaa: {
        title: 'Ações de extensão no SIGAA público',
        description: 'Busca pública de projetos, cursos e eventos de extensão.',
        details:
            'Lista aberta no SIGAA UnB de ações de extensão em andamento em todos os campi e unidades acadêmicas.',
        icon: Globe,
        tone: TONES.lime
    }
} as const;
