// Vínculos: quem tem mais de um vínculo na UnB escolhe qual usar.
import { call, el, hasPermission, notice } from './dashboard-core.js';
import { pageHeader } from './dashboard-ui.js';

const SWITCHES = [
    ['multiple_links', 'Escolha de vínculo no login', 'Ligado: quem tem mais de um vínculo escolhe qual usar ao entrar. Desligado: a entrada dessas contas falha, como antes.'],
    ['test_account', 'Conta de teste com dois vínculos', 'Ligado: a matrícula 000000000 com a senha teste123 entra numa conta falsa e vazia, sem consultar o SIGAA. Nunca funciona em produção.'],
];

const OPTIONS = [
    ['allow_switch', 'Permitir trocar de vínculo no Perfil', 'O botão aparece só para quem tem dois ou mais vínculos que o app consegue usar. A troca não pede a senha nem estende a sessão.'],
    ['auto_single', 'Entrar direto quando só um vínculo ativo puder ser usado', 'Ligado: se apenas um vínculo ativo funciona no app, ele é aberto sem perguntar.'],
    ['hide_unsupported', 'Esconder vínculos ainda não suportados', 'Desligado: docente e servidor aparecem na lista, sem poder ser escolhidos.'],
    ['hide_inactive', 'Esconder vínculos inativos', 'Ligado: vínculos encerrados não aparecem na lista.'],
];

const BEHAVIOR = [
    ['Quem tem um vínculo só', 'Entra como sempre. Não vê janela de escolha nem botão de troca.'],
    ['Quem tem dois ou mais', 'Escolhe no login. A escolha fica só em cookies cifrados do navegador.'],
    ['Próxima entrada', 'Com a lembrança ligada, o mesmo vínculo abre sozinho neste aparelho. Sair pelo botão do app esquece a escolha.'],
    ['Dados de cada vínculo', 'Cada um tem a sua matrícula. Planos, marcações e cache no aparelho ficam separados por ela.'],
    ['Vínculo que deixou de existir', 'A sessão é encerrada e a pessoa entra de novo.'],
    ['No servidor', 'Nada da escolha é gravado no banco nem nos registros.'],
];

export async function vinculosView(render) {
    const [flags, config] = await Promise.all([call('/flags'), call('/vinculos')]);
    const editable = hasPermission('configure');
    const draft = { ...config };
    const flag = ([key, label, help]) => el('label', { class: 'switch', 'data-help': help },
        el('span', {}, label),
        el('input', {
            type: 'checkbox', role: 'switch', checked: Boolean(flags[key]), disabled: !editable, 'aria-label': label,
            onchange: async (event) => {
                const input = event.currentTarget;
                input.disabled = true;
                try {
                    await call(`/flags/${key}`, { method: 'PUT', body: JSON.stringify({ enabled: input.checked }) });
                    notice(`${label}: ${input.checked ? 'ligado' : 'desligado'}.`);
                    render();
                } catch (error) {
                    input.checked = !input.checked;
                    input.disabled = false;
                    notice(error.message, true);
                }
            },
        }));
    const option = ([key, label, help]) => el('label', { class: 'switch', 'data-help': help },
        el('span', {}, label),
        el('input', { type: 'checkbox', role: 'switch', checked: Boolean(draft[key]), disabled: !editable, 'aria-label': label, onchange: (event) => { draft[key] = event.target.checked; } }));
    const remember = el('input', { type: 'number', min: 0, max: 365, step: 1, value: draft.remember_days, disabled: !editable,
        oninput: (event) => { draft.remember_days = Math.max(0, Math.min(365, Math.round(Number(event.target.value) || 0))); },
        onchange: (event) => { event.target.value = draft.remember_days; } });
    const message = el('input', { type: 'text', maxlength: 200, value: draft.message, placeholder: 'Escolha o vínculo para entrar.', disabled: !editable,
        oninput: (event) => { draft.message = event.target.value; } });
    const field = (label, control, help) => el('label', { class: 'form-field', 'data-help': help }, label, control);
    return [
        pageHeader('Vínculos', 'Para quem tem mais de um vínculo na UnB, por exemplo graduação e mestrado.'),
        el('section', { class: 'panel' },
            el('h3', {}, 'Ligar e testar'),
            SWITCHES.map(flag),
            el('p', { class: 'alert-status', role: 'status' }, flags.multiple_links ? 'A escolha de vínculo está ligada.' : 'A escolha de vínculo está desligada.'),
            el('p', { class: 'muted' }, 'Para testar: ligue as duas opções e entre no app com a matrícula 000000000 e a senha teste123. Os dois vínculos de teste são graduação e mestrado, sem turmas.'),
            el('div', { class: 'toolbar' }, el('a', { href: '/login', target: '_blank', rel: 'noopener', 'data-help': 'Abre a entrada do app numa aba nova.' }, 'Abrir a tela de entrada'))),
        el('form', { class: 'panel', onsubmit: async (event) => {
            event.preventDefault();
            const submit = event.submitter;
            if (submit) submit.disabled = true;
            try {
                await call('/vinculos', { method: 'PUT', body: JSON.stringify(draft) });
                notice('Vínculos salvos e registrados na auditoria.');
                render();
            } catch (error) {
                notice(error.message, true);
            } finally {
                if (submit) submit.disabled = false;
            }
        } },
        el('h3', {}, 'Como a escolha funciona'),
        OPTIONS.map(option),
        field('Lembrar o vínculo neste aparelho por (dias)', remember, 'Na próxima entrada, o último vínculo usado abre sozinho. Zero pergunta sempre.'),
        field('Texto da janela de escolha (opcional)', message, 'Aparece acima da lista de vínculos. Não escreva dados de pessoas.'),
        editable ? el('div', { class: 'toolbar' }, el('button', { type: 'submit', class: 'primary' }, 'Salvar configuração')) : null),
        el('section', { class: 'panel' },
            el('h3', {}, 'O que acontece em cada caso'),
            BEHAVIOR.map(([name, how]) => el('details', { class: 'alert-version' }, el('summary', {}, name), el('p', {}, how)))),
    ];
}
