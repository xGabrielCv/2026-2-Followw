import {
    Accessibility,
    Archive,
    ArrowLeftRight,
    BookCheck,
    BookOpen,
    BriefcaseBusiness,
    Bus,
    BusFront,
    CalendarDays,
    CalendarX,
    ClipboardList,
    Dumbbell,
    FileInput,
    FileText,
    Files,
    FlaskConical,
    Globe,
    GraduationCap,
    HandCoins,
    HandHeart,
    HeartHandshake,
    House,
    IdCard,
    Landmark,
    Languages,
    Layers,
    LibraryBig,
    ListChecks,
    Mail,
    MapPin,
    Megaphone,
    MessageSquareText,
    MessagesSquare,
    MonitorPlay,
    Newspaper,
    NotebookPen,
    PackageSearch,
    Presentation,
    Route,
    Scale,
    ScrollText,
    Shield,
    ShieldAlert,
    Sparkles,
    Ticket,
    Tickets,
    University,
    UsersRound,
    Utensils,
    Wifi
} from 'lucide-react';

export const MURAL_CARDS = {
    unb_calouros: {
        title: 'Boas-vindas aos calouros',
        description: 'Primeiros passos na UnB.',
        details:
            'A programação de acolhimento reúne atividades de recepção e orientações sobre registro, matrícula e identidade estudantil. Confira a programação do seu semestre.',
        icon: Sparkles,
        tone: 'bg-flow-3/15 text-flow-3'
    },
    unb_calendario: {
        title: 'Calendário da graduação',
        description: 'Aulas, matrículas e períodos de verão.',
        details:
            'Na Secretaria de Administração Acadêmica você pode conferir datas por atividade e os calendários de matrícula. Consulte o documento do período em que vai estudar.',
        icon: CalendarDays,
        tone: 'bg-info/15 text-info'
    },
    unb_canais: {
        title: 'Canais oficiais da UnB',
        description: 'Grupos, avisos e contatos institucionais.',
        details:
            'Acompanhe canais e contatos divulgados pela própria UnB. A lista é gerenciada pelo painel do Followw.',
        icon: MessagesSquare,
        tone: 'bg-flow-5/15 text-flow-5'
    },
    unb_matricula: {
        title: 'Matrícula em disciplinas',
        description: 'Etapas e critérios de matrícula.',
        details:
            'Veja como as solicitações são processadas e onde conferir os critérios de prioridade. Consulte o calendário para as datas do seu semestre.',
        icon: ListChecks,
        tone: 'bg-flow-1/15 text-flow-1'
    },
    unb_assistencia: {
        title: 'Assistência estudantil',
        description: 'Programas e canais de atendimento.',
        details:
            'Veja os serviços de assistência e saiba qual unidade procurar para orientações sobre apoio à permanência. Consulte as condições de cada programa antes de se inscrever.',
        icon: HandHeart,
        tone: 'bg-flow-5/15 text-flow-5'
    },
    unb_moradia: {
        title: 'Moradia estudantil',
        description: 'Casa do Estudante Universitário.',
        details:
            'A DDS publica as orientações sobre a Casa do Estudante e os critérios do programa. Confira o público atendido e a seleção vigente no portal da Universidade.',
        icon: House,
        tone: 'bg-flow-2/15 text-flow-2'
    },
    unb_auxilios: {
        title: 'Auxílios estudantis',
        description: 'Alimentação, transporte, creche e outros programas.',
        details:
            'A DDS reúne as modalidades de auxílio e as orientações de participação. Veja a documentação e os editais de cada programa antes de enviar um pedido.',
        icon: HandCoins,
        tone: 'bg-warning/15 text-warning'
    },
    unb_mapas: {
        title: 'Mapas dos campi',
        description: 'Endereços e localização dos quatro campi.',
        details:
            'O portal Vem pra UnB reúne a localização de Darcy Ribeiro, Gama, Ceilândia e Planaltina. Confirme o prédio com a unidade responsável se o mapa não apontar a sala.',
        icon: MapPin,
        tone: 'bg-flow-2/15 text-flow-2'
    },
    unb_curriculos: {
        title: 'Currículo e integralização',
        description: 'Matrizes e projetos pedagógicos dos cursos.',
        details:
            'Selecione seu curso no SIGAA público e abra a estrutura curricular ou o projeto pedagógico. Use a matriz que se aplica ao seu ingresso para conferir carga horária, componentes obrigatórios e requisitos de conclusão, incluindo TCC e estágio quando previstos.',
        icon: GraduationCap,
        tone: 'bg-flow-6/15 text-flow-6'
    },
    unb_normas: {
        title: 'Normas da graduação',
        description: 'Regimento e normas acadêmicas por assunto.',
        details:
            'O DEG reúne referências sobre matrícula, revisão de menção, mudança de curso e outros procedimentos. Consulte a norma aplicável e confirme prazos com a secretaria do seu curso.',
        icon: Scale,
        tone: 'bg-flow-4/15 text-flow-4'
    },
    unb_formularios: {
        title: 'Formulários acadêmicos',
        description: 'Documentos para solicitações à SAA.',
        details:
            'Encontre formulários para revisão de menção, aproveitamento, exercícios domiciliares e outros pedidos. Confira na página da SAA como encaminhar o documento escolhido.',
        icon: Files,
        tone: 'bg-flow-6/15 text-flow-6'
    },
    unb_sei: {
        title: 'Peticionamento no SEI',
        description: 'Como protocolar solicitações acadêmicas.',
        details:
            'A SAA indica quais pedidos podem ser protocolados eletronicamente e orienta sobre documentação e acesso ao SEI-UnB.',
        icon: FileInput,
        tone: 'bg-info/15 text-info'
    },
    unb_regras: {
        title: 'Manual e serviços da UnB',
        description: 'Serviços para o dia a dia no campus.',
        details:
            'Veja orientações sobre alimentação, transporte e outras estruturas de apoio. O portal de boas-vindas também dá acesso ao manual e às plataformas da Universidade.',
        icon: FileText,
        tone: 'bg-flow-1/15 text-flow-1'
    },
    unb_identidade: {
        title: 'Identidade estudantil',
        description: 'Orientações sobre a carteirinha da UnB.',
        details:
            'O portal de boas-vindas explica onde encontrar a identificação estudantil e como usá-la nos serviços da Universidade.',
        icon: IdCard,
        tone: 'bg-flow-3/15 text-flow-3'
    },
    unb_aprender: {
        title: 'Aprender 3',
        description: 'Salas virtuais, materiais e atividades.',
        details:
            'Acesse o ambiente Moodle da UnB para encontrar os espaços das disciplinas que usam a plataforma. O acesso é feito diretamente no site da Universidade.',
        icon: MonitorPlay,
        tone: 'bg-info/15 text-info'
    },
    unb_conta_digital: {
        title: 'Conta e e-mail institucional',
        description: 'Acesso ao e-mail, Teams e serviços digitais.',
        details:
            'Consulte a STI para ativar ou recuperar o acesso de estudante e encontrar orientações para Outlook, Teams e outros serviços.',
        icon: Mail,
        tone: 'bg-flow-6/15 text-flow-6'
    },
    unb_passe: {
        title: 'Passe Livre Estudantil',
        description: 'Orientações sobre cadastro e renovação.',
        details:
            'A Secretaria de Administração Acadêmica explica como solicitar o benefício, regravar o cartão e resolver pendências de cadastro.',
        icon: Ticket,
        tone: 'bg-warning/15 text-warning'
    },
    unb_transporte: {
        title: 'Transporte intercampi',
        description: 'Onde consultar o transporte entre campi.',
        details:
            'O portal da UnB indica o serviço de transporte entre os campi. A página de apresentação está disponível, mas confirme os horários vigentes com o canal oficial antes de viajar.',
        icon: Bus,
        tone: 'bg-flow-5/15 text-flow-5'
    },
    unb_circular: {
        title: 'Circular Darcy Ribeiro',
        description: 'Horários publicados pela Prefeitura da UnB.',
        details:
            'A página da Prefeitura informa itinerários e pontos de parada do circular. Confira alterações no site oficial antes de sair.',
        icon: Bus,
        tone: 'bg-info/15 text-info'
    },
    unb_ru_unidades: {
        title: 'Restaurantes universitários',
        description: 'Endereços e informações por unidade.',
        details:
            'Conheça as unidades do RU e consulte as informações de cada campus. O site institucional também reúne os canais de atendimento do restaurante.',
        icon: Utensils,
        tone: 'bg-warning/15 text-warning'
    },
    unb_biblioteca: {
        title: 'Biblioteca e espaços de estudo',
        description: 'Salões e espaços da Biblioteca Central.',
        details:
            'Confira as salas de estudo individual e em grupo e as orientações de uso. Veja a disponibilidade e o horário da unidade antes de se deslocar.',
        icon: BookOpen,
        tone: 'bg-flow-3/15 text-flow-3'
    },
    unb_acervo: {
        title: 'Empréstimos da biblioteca',
        description: 'Prazos, retiradas e renovações.',
        details:
            'Consulte a Biblioteca Central para saber como retirar materiais e quais regras de prazo, renovação e devolução se aplicam ao seu vínculo.',
        icon: LibraryBig,
        tone: 'bg-flow-4/15 text-flow-4'
    },
    unb_revistas: {
        title: 'Periódicos científicos da UnB',
        description: 'Revistas acadêmicas de acesso aberto.',
        details:
            'Encontre a coleção de periódicos digitais publicados pela Universidade e consulte a revista ou a área de pesquisa de seu interesse.',
        icon: Newspaper,
        tone: 'bg-flow-5/15 text-flow-5'
    },
    unb_repositorio: {
        title: 'Repositório da pós-graduação',
        description: 'Produção acadêmica por programa.',
        details:
            'O DPG organiza atalhos para a produção dos programas da UnB. Use-os para localizar dissertações e teses na sua área.',
        icon: Archive,
        tone: 'bg-flow-2/15 text-flow-2'
    },
    unb_rede: {
        title: 'Wi-Fi e serviços digitais',
        description: 'Eduroam, UnB Wireless e serviços da STI.',
        details:
            'A Secretaria de Tecnologia da Informação fornece instruções de conexão por dispositivo e orientações sobre o acesso aos serviços digitais da Universidade.',
        icon: Wifi,
        tone: 'bg-flow-6/15 text-flow-6'
    },
    unb_acessibilidade: {
        title: 'Acessibilidade',
        description: 'Como solicitar apoio e adaptações.',
        details:
            'A DACES descreve os serviços para discentes, incluindo atendimento, recursos de acessibilidade e articulação com unidades acadêmicas. Use o canal oficial indicado para solicitar apoio.',
        icon: Accessibility,
        tone: 'bg-success/15 text-success'
    },
    unb_transporte_acessivel: {
        title: 'Transporte acessível',
        description: 'Solicitação de transporte adaptado.',
        details:
            'A Diretoria de Acessibilidade explica como solicitar o veículo adaptado e informa os canais do serviço no campus Darcy Ribeiro.',
        icon: BusFront,
        tone: 'bg-flow-6/15 text-flow-6'
    },
    unb_saude: {
        title: 'Acolhimento psicossocial',
        description: 'Atendimento e orientações da DASU.',
        details:
            'A página da Coordenação de Atenção Psicossocial explica os tipos de acolhimento e como entrar em contato para saber qual atendimento procurar.',
        icon: HeartHandshake,
        tone: 'bg-flow-2/15 text-flow-2'
    },
    unb_direitos: {
        title: 'Direitos humanos e acolhimento',
        description: 'Apoio em casos de violência ou discriminação.',
        details:
            'Encontre na Secretaria de Direitos Humanos os canais de acolhimento e orientações institucionais para situações de assédio, discriminação e outras violações.',
        icon: ShieldAlert,
        tone: 'bg-flow-1/15 text-flow-1'
    },
    unb_seguranca: {
        title: 'Segurança nos campi',
        description: 'Portarias, plantão e canais da Prefeitura.',
        details:
            'Consulte os contatos e a área de atuação da Diretoria de Segurança para saber qual canal procurar em cada situação.',
        icon: Shield,
        tone: 'bg-info/15 text-info'
    },
    unb_perdidos_oficial: {
        title: 'Achados e perdidos oficial',
        description: 'Como localizar ou entregar objetos na UnB.',
        details:
            'A Prefeitura explica como procurar a portaria e como funciona o atendimento central. Consulte o procedimento de devolução antes de ir buscar um objeto.',
        icon: PackageSearch,
        tone: 'bg-flow-3/15 text-flow-3'
    },
    unb_estagio: {
        title: 'Regras de estágio',
        description: 'Estágio obrigatório e não obrigatório.',
        details:
            'O DEG reúne o regulamento geral e as instruções de formalização. Para saber quais atividades podem contar na integralização, consulte o projeto pedagógico e a coordenação do seu curso.',
        icon: BriefcaseBusiness,
        tone: 'bg-flow-4/15 text-flow-4'
    },
    unb_estagio_documentos: {
        title: 'Documentos de estágio',
        description: 'Termo de compromisso, plano e relatórios.',
        details:
            'O FAQ do DEG orienta sobre assinaturas, cadastro no SIGAA, aditivos e relatórios. Consulte a coordenação para confirmar se um estágio não obrigatório pode contar na carga horária do seu curso.',
        icon: ClipboardList,
        tone: 'bg-info/15 text-info'
    },
    unb_aproveitamento: {
        title: 'Aproveitamento de estudos',
        description: 'Regras para dispensa e registro de créditos.',
        details:
            'Encontre as normas para solicitar aproveitamento de estudos ou dispensa de componentes. Para carga horária de estágio, consulte também as regras do curso e a coordenação.',
        icon: Layers,
        tone: 'bg-flow-3/15 text-flow-3'
    },
    unb_trancamento: {
        title: 'Trancamento de matrícula',
        description: 'Normas para trancamento de disciplina ou semestre.',
        details:
            'O DEG reúne as regras e as diferenças entre modalidades de trancamento. Confira os prazos no calendário da graduação antes de solicitar.',
        icon: CalendarX,
        tone: 'bg-flow-2/15 text-flow-2'
    },
    unb_mudanca_curso: {
        title: 'Mudança de curso e dupla diplomação',
        description: 'Orientações, editais e condições.',
        details:
            'Veja as modalidades e os editais publicados pela SAA. Os critérios e as datas de inscrição dependem da chamada e do curso de destino.',
        icon: ArrowLeftRight,
        tone: 'bg-flow-4/15 text-flow-4'
    },
    unb_tcc: {
        title: 'TCC e depósito na biblioteca',
        description: 'Entrega do trabalho e termos da Biblioteca Central.',
        details:
            'Confira as instruções da BCE para entregar a versão final à secretaria e preencher o termo de autorização. Consulte o projeto pedagógico ou a coordenação do seu curso para saber os requisitos de matrícula, orientação, defesa e integralização.',
        icon: BookCheck,
        tone: 'bg-flow-6/15 text-flow-6'
    },
    unb_diplomas: {
        title: 'Colação de grau e diplomas',
        description: 'Orientações para a conclusão do curso.',
        details:
            'A SAA responde dúvidas sobre a expedição de diplomas e certificados, a relação com a colação de grau e os canais para acompanhar a emissão.',
        icon: ScrollText,
        tone: 'bg-flow-3/15 text-flow-3'
    },
    unb_monitoria: {
        title: 'Monitoria',
        description: 'Regras, orientações e seleções.',
        details:
            'Encontre as orientações do DEG e confira com sua unidade as vagas e o edital do período antes de se inscrever.',
        icon: Presentation,
        tone: 'bg-warning/15 text-warning'
    },
    unb_proic: {
        title: 'Iniciação científica',
        description: 'Programas e editais de pesquisa.',
        details:
            'O ProIC reúne chamadas, orientações para submissão e informações sobre projetos de iniciação científica. Confira o edital do ciclo em que pretende participar.',
        icon: FlaskConical,
        tone: 'bg-flow-2/15 text-flow-2'
    },
    unb_pet: {
        title: 'Programa de Educação Tutorial',
        description: 'Grupos PET, atividades e seleções.',
        details:
            'O DEG apresenta os grupos e o programa que reúne ensino, pesquisa e extensão. Consulte o grupo e as chamadas de seleção para saber como participar.',
        icon: UsersRound,
        tone: 'bg-success/15 text-success'
    },
    unb_extensao: {
        title: 'Extensão e bolsas',
        description: 'Projetos, atividades e seleções do DEX.',
        details:
            'Veja como participar de ações de extensão e encontre editais e oportunidades. Cada seleção publica seus próprios requisitos e prazos.',
        icon: University,
        tone: 'bg-flow-5/15 text-flow-5'
    },
    unb_semana_universitaria: {
        title: 'Semana Universitária',
        description: 'Atividades abertas e programação de extensão.',
        details:
            'O DEX publica a programação, os editais e as orientações para quem deseja participar ou propor atividades na edição vigente.',
        icon: Megaphone,
        tone: 'bg-flow-6/15 text-flow-6'
    },
    unb_idiomas: {
        title: 'UnB Idiomas',
        description: 'Cursos, inscrições e exames de língua.',
        details:
            'Confira turmas, datas de inscrição e chamadas do programa, além das informações sobre exames de competência leitora.',
        icon: Languages,
        tone: 'bg-flow-3/15 text-flow-3'
    },
    unb_intercambio: {
        title: 'Intercâmbio',
        description: 'Mobilidade acadêmica e editais da INT.',
        details:
            'Conheça o programa de mobilidade, as formas de candidatura e os documentos da Secretaria de Assuntos Internacionais. Os requisitos variam por edital.',
        icon: Globe,
        tone: 'bg-info/15 text-info'
    },
    unb_mobilidade_nacional: {
        title: 'Mobilidade acadêmica nacional',
        description: 'Como cursar um período em outra instituição.',
        details:
            'O DEG explica os requisitos, documentos e etapas para participar de mobilidade entre instituições federais no Brasil.',
        icon: Route,
        tone: 'bg-warning/15 text-warning'
    },
    unb_eventos: {
        title: 'Apoio para eventos',
        description: 'Auxílio para participação em eventos acadêmicos.',
        details:
            'O DEG reúne resultados, editais e orientações para estudantes de graduação que vão participar de eventos no Brasil ou no exterior. Confira os critérios e o calendário da chamada.',
        icon: Tickets,
        tone: 'bg-flow-1/15 text-flow-1'
    },
    unb_esporte: {
        title: 'Esporte e lazer',
        description: 'Programas e atividades da UnB.',
        details:
            'Explore os projetos da Coordenação de Esporte e Lazer e consulte as orientações para participar das atividades oferecidas.',
        icon: Dumbbell,
        tone: 'bg-success/15 text-success'
    },
    unb_representacao: {
        title: 'Representação estudantil',
        description: 'Centros acadêmicos, DCE e participação.',
        details:
            'A Coordenação de Organizações Comunitárias apresenta o apoio institucional à representação e orienta sobre o registro de centros acadêmicos.',
        icon: MessagesSquare,
        tone: 'bg-flow-5/15 text-flow-5'
    },
    unb_ouvidoria: {
        title: 'Ouvidoria da UnB',
        description: 'Canais oficiais de manifestação e contato.',
        details:
            'A Ouvidoria orienta como encaminhar pedidos, sugestões, reclamações e denúncias institucionais pelos canais oficiais.',
        icon: MessageSquareText,
        tone: 'bg-flow-2/15 text-flow-2'
    },
    unb_vestibular: {
        title: 'Vestibular UnB',
        description: 'Publicações oficiais no Cebraspe.',
        details:
            'Consulte as publicações por edição para encontrar boletins e materiais do processo seletivo. Confira o ano indicado na publicação.',
        icon: NotebookPen,
        tone: 'bg-flow-4/15 text-flow-4'
    },
    unb_transparencia: {
        title: 'Portal da Transparência',
        description: 'Consultas públicas sobre a Fundação Universidade de Brasília.',
        details:
            'O portal da CGU permite consultar orçamento, gastos e remuneração de docentes da UnB. O Followw apenas abre o portal. A consulta e o uso das informações são de sua responsabilidade e seguem as regras do serviço oficial.',
        icon: Landmark,
        tone: 'bg-flow-3/15 text-flow-3'
    }
} as const;
