import { call, confirmation, el, notice } from './dashboard-core.js';
import { pageHeader } from './dashboard-ui.js';

const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

export async function devicesView(render) {
    const data = await call('/remote-access');
    const apply = async (enabled, allowAdmin, question) => {
        if (question && !await confirmation(question.title, question.text)) return render();
        try {
            await call('/remote-access', { method: 'PUT', body: JSON.stringify({ enabled, allow_admin: allowAdmin }) });
            notice(enabled ? 'Acesso ligado.' : 'Acesso desligado.');
        } catch (error) {
            notice(error.message, true);
        }
        render();
    };
    const blocked = !data.allowed ? 'Só existe no ambiente local.'
        : !data.installed ? 'O Tailscale não está instalado neste computador (tailscale.com/download).'
        : !data.connected ? 'Abra o Tailscale neste computador e entre na sua conta.'
        : !local ? 'Altere isto no próprio computador.' : null;
    const admin = el('input', { type: 'checkbox', checked: data.allow_admin, disabled: Boolean(blocked) });
    admin.addEventListener('change', () => apply(data.active, admin.checked, admin.checked
        ? { title: 'Liberar o painel para os outros aparelhos?', text: 'Quem estiver na sua rede Tailscale poderá tentar entrar no painel (continua exigindo senha e MFA).' } : null));
    return [
        pageHeader('Outros aparelhos', 'Teste este Followw no celular ou no tablet. Só os aparelhos da sua conta do Tailscale acessam; nada vai para a internet.'),
        el('section', { class: 'panel' },
            el('h3', {}, 'Acesso pela sua rede'),
            el('p', {}, data.active ? 'Ligado' : data.wanted ? 'Ligado, mas sem publicação agora' : 'Desligado'),
            data.url ? el('p', {},
                el('a', { href: data.url, target: '_blank', rel: 'noopener' }, data.url), ' ',
                el('button', { type: 'button', onclick: () => navigator.clipboard.writeText(data.url).then(() => notice('Endereço copiado.')) }, 'Copiar')) : null,
            blocked ? el('p', { class: 'error' }, blocked) : null,
            data.error ? el('p', { class: 'error' }, data.error) : null,
            el('label', { class: 'switch' }, el('span', {}, 'Permitir o painel nos outros aparelhos'), admin),
            blocked ? null : el('button', { type: 'button', class: data.active ? 'danger' : 'primary', onclick: () => apply(!data.active, data.allow_admin) }, data.active ? 'Desligar' : 'Ligar')),
        el('section', { class: 'panel' },
            el('h3', {}, 'Como configurar'),
            el('ol', {},
                el('li', {}, 'Instale o Tailscale neste computador e em cada aparelho, com a mesma conta.'),
                el('li', {}, 'No console do Tailscale (DNS), ligue "MagicDNS" e "HTTPS Certificates".'),
                el('li', {}, 'Deixe o Followw rodando e toque em "Ligar" aqui (ou rode scripts\\conexao-celular.ps1).'),
                el('li', {}, 'No aparelho, com o Tailscale conectado, abra o endereço acima.'),
                el('li', {}, 'iPhone: adicione à tela de início antes de ativar as notificações.')),
            el('p', { class: 'muted' }, 'O computador precisa estar ligado e com o app aberto. Ao parar o Followw a publicação sai, e volta quando ele subir de novo.')),
    ];
}
