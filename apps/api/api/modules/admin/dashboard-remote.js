import { call, confirmation, el, notice, when } from './dashboard-core.js';
import { pageHeader } from './dashboard-ui.js';

const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const DURATIONS = [['', 'Sem prazo (fica ligado)'], ['1', '1 hora'], ['8', '8 horas'], ['24', '1 dia'], ['168', '7 dias']];
const DELAYS = [['0', 'Agora'], ['15', 'Em 15 segundos'], ['30', 'Em 30 segundos'], ['60', 'Em 1 minuto']];

/** O QR vem pronto do servidor; entra como imagem SVG, sem HTML solto. */
function qr(svg, label) {
    if (!svg) return null;
    const drawn = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
    return el('figure', { class: 'qr-box' }, document.importNode(drawn, true), el('figcaption', {}, label));
}

const select = (name, options) => el('select', { name }, options.map(([value, text]) => el('option', { value }, text)));
const check = (ok, text, help) => el('li', { class: ok ? 'ok' : 'missing' }, el('strong', {}, `${ok ? '✓' : '•'} ${text}`), ok || !help ? null : el('small', { class: 'muted' }, help));
const copy = (text) => navigator.clipboard.writeText(text).then(() => notice('Endereço copiado.'));

export async function devicesView(render) {
    const data = await call('/remote-access');
    const ready = data.allowed && data.installed && data.connected && local;

    const send = async (path, body, done, method = 'PUT') => {
        try {
            const result = await call(path, { method, body: body ? JSON.stringify(body) : undefined });
            notice(typeof done === 'function' ? done(result) : done);
        } catch (error) {
            notice(error.message, true);
        }
        render();
    };
    const change = (extra, done) => send('/remote-access', { enabled: true, allow_admin: data.allow_admin, ...extra }, done);
    const turnOff = async () => {
        if (await confirmation('Desligar o acesso?', 'Os outros aparelhos deixam de abrir este Followw até você ligar de novo.'))
            await send('/remote-access', { enabled: false, allow_admin: data.allow_admin }, 'Acesso desligado.');
    };
    const renew = async () => {
        if (await confirmation('Criar um endereço novo?', 'O endereço atual para de funcionar. Nos aparelhos será preciso abrir o novo (e reinstalar o app, se instalou).'))
            await change({ new_link: true }, 'Endereço novo criado.');
    };
    const flip = (label, checked, disabled, onChange) => {
        const input = el('input', { type: 'checkbox', checked, disabled });
        input.addEventListener('change', () => onChange(input.checked));
        return el('label', { class: 'switch' }, el('span', {}, label), input);
    };

    const blocked = !data.allowed ? 'Só existe no ambiente local.'
        : !local ? 'Para mudar estas opções, abra o painel no próprio computador (localhost).'
        : !data.installed ? 'Instale o Tailscale neste computador (tailscale.com/download) e atualize esta tela.'
        : !data.connected ? 'Abra o Tailscale neste computador e entre na sua conta.' : null;

    const duration = select('hours', DURATIONS);
    const port = el('input', { name: 'port', type: 'number', min: 1024, max: 65535, placeholder: 'automática', disabled: !ready });
    const delay = select('delay', DELAYS);
    delay.value = '15';

    return [
        pageHeader('Outros aparelhos', 'Abra este Followw no celular, no tablet ou em outro computador. Só os aparelhos da sua conta do Tailscale entram; nada vai para a internet.'),
        el('section', { class: 'panel' },
            el('h3', {}, data.active ? 'Ligado' : data.wanted ? 'Ligado, aguardando publicação' : 'Desligado'),
            data.url ? el('p', {}, el('a', { href: data.url, target: '_blank', rel: 'noopener' }, data.url), ' ',
                el('button', { type: 'button', onclick: () => copy(data.url) }, 'Copiar')) : null,
            data.expires_at ? el('p', { class: 'muted' }, `Acesso temporário: desliga sozinho em ${when(data.expires_at)}.`) : null,
            blocked ? el('p', { class: 'error' }, blocked) : null,
            data.error ? el('p', { class: 'error' }, data.error) : null,
            qr(data.qr_app, 'Aponte a câmera para abrir o app'),
            el('div', { class: 'tabs' },
                el('button', { type: 'button', class: data.active ? 'danger' : 'primary', disabled: !ready, onclick: () => (data.active ? turnOff() : change({ hours: Number(duration.value) || null }, 'Acesso ligado.')) }, data.active ? 'Desligar' : 'Ligar'),
                data.active ? el('button', { type: 'button', disabled: !ready, onclick: renew }, 'Gerar endereço novo') : null),
            el('ul', { class: 'checklist' },
                check(data.installed, 'Tailscale instalado', 'Baixe em tailscale.com/download.'),
                check(data.connected, 'Tailscale conectado', 'Abra o Tailscale e entre na sua conta.'),
                check(data.https, 'Certificado HTTPS habilitado', 'No console do Tailscale: DNS > MagicDNS e HTTPS Certificates.'),
                check(data.app_running, 'Followw rodando neste computador', 'Suba o app (scripts\\run.ps1).'),
                check(data.active, 'Publicado para os seus aparelhos', 'Toque em "Ligar".'))),
        el('section', { class: 'panel' },
            el('h3', {}, 'Endereço e prazo'),
            el('p', { class: 'muted' }, 'Escolha por quanto tempo vale e, se quiser, a porta. "Aplicar" publica com essas opções.'),
            el('div', { class: 'grid g2' },
                el('label', { class: 'form-field' }, 'Duração do acesso', duration, el('small', { class: 'muted' }, 'Ao vencer, desliga sozinho.')),
                el('label', { class: 'form-field' }, 'Porta do endereço', port, el('small', { class: 'muted' }, data.others.length ? `Já usadas por outros programas: ${data.others.join(', ')}.` : 'Em branco, escolhe sozinho.'))),
            el('button', { type: 'button', class: 'primary', disabled: !ready, onclick: () => change({ hours: Number(duration.value) || null, port: Number(port.value) || null }, 'Aplicado.') }, 'Aplicar')),
        el('section', { class: 'panel' },
            el('h3', {}, 'Automático'),
            el('p', { class: 'muted' }, 'Ligado uma vez, o acesso volta sozinho sempre que o Followw subir, com o código mais recente. Mudanças do painel valem nos aparelhos em poucos segundos.'),
            flip('Abrir o Followw quando o Windows ligar', data.autostart.enabled, !data.autostart.supported || !local,
                (enabled) => send('/remote-access/autostart', { enabled }, enabled ? 'O Followw vai subir junto com o Windows.' : 'Não sobe mais sozinho.')),
            flip('Permitir o painel do admin nos outros aparelhos', data.allow_admin, !local || !data.allowed,
                async (allowed) => {
                    if (allowed && !await confirmation('Liberar o painel para os outros aparelhos?', 'Quem estiver na sua rede Tailscale poderá tentar entrar (continua exigindo senha e MFA).')) return render();
                    await send('/remote-access/admin-access', { allow_admin: allowed }, 'Salvo.');
                })),
        el('section', { class: 'panel' },
            el('h3', {}, 'Testar notificações'),
            el('p', { class: 'muted' }, 'No aparelho, abra a página de teste (QR abaixo) e toque em "Receber testes". Depois feche o navegador e envie daqui. Só o endereço lacrado fica na memória, por até 24 h; some ao reiniciar o app.'),
            data.url ? el('p', {}, el('a', { href: `${data.url}/teste-aviso`, target: '_blank', rel: 'noopener' }, `${data.url}/teste-aviso`), ' ',
                el('button', { type: 'button', onclick: () => copy(`${data.url}/teste-aviso`) }, 'Copiar')) : null,
            qr(data.qr, 'Página de teste no aparelho'),
            el('p', {}, el('a', { href: '/teste-aviso', target: '_blank', rel: 'noopener' }, 'Abrir a página de teste neste computador')),
            el('p', {}, `Aparelhos prontos para receber: ${data.trial_devices}.`),
            el('label', { class: 'form-field' }, 'Quando enviar', delay, el('small', { class: 'muted' }, 'A espera dá tempo de fechar o navegador.')),
            el('div', { class: 'tabs' },
                el('button', { type: 'button', class: 'primary', onclick: () => send('/remote-access/notify', { delay: Number(delay.value) },
                    (result) => (result.scheduled ? `Vai sair em ${result.scheduled} s para ${result.devices} aparelho(s). Feche o navegador agora.` : `Enviado para ${result.sent} de ${result.devices} aparelho(s).`), 'POST') }, 'Enviar aviso de teste'),
                el('button', { type: 'button', onclick: () => render() }, 'Atualizar lista'),
                el('button', { type: 'button', onclick: () => send('/remote-access/devices', null, 'Aparelhos esquecidos.', 'DELETE') }, 'Esquecer aparelhos'))),
        el('section', { class: 'panel' },
            el('h3', {}, 'Aparelhos na sua rede'),
            data.devices.length ? el('table', {},
                el('thead', {}, el('tr', {}, ['Nome', 'Sistema', 'Agora'].map((name) => el('th', {}, name)))),
                el('tbody', {}, data.devices.map((device) => el('tr', {}, el('td', {}, device.name), el('td', {}, device.system), el('td', {}, device.online ? 'conectado' : 'desconectado')))))
                : el('p', { class: 'muted' }, 'Nenhum outro aparelho na sua conta do Tailscale.')),
        el('section', { class: 'panel guide' },
            el('h3', {}, 'Guia completo'),
            guide('1. Preparar este computador (uma vez)', [
                'Instale o Tailscale (tailscale.com/download) e entre com a sua conta.',
                'No console do Tailscale (login.tailscale.com), aba DNS: ligue "MagicDNS" e "HTTPS Certificates".',
                'Volte aqui e toque em "Ligar". Os cinco itens acima ficam marcados.',
                'Para não precisar abrir nada depois, ligue "Abrir o Followw quando o Windows ligar".']),
            guide('2. Preparar o celular ou tablet', [
                'Instale o Tailscale pela loja e entre com a mesma conta.',
                'Com o Tailscale ligado, aponte a câmera para o QR "abrir o app".',
                'Android (Chrome): menu ⋮ > "Adicionar à tela inicial" para usar como app.',
                'iPhone (Safari): Compartilhar > "Adicionar à Tela de Início" (obrigatório para receber avisos).']),
            guide('3. Receber avisos com o navegador fechado (Android)', [
                'Fechar o app ou deslizar para fora dos recentes não impede o aviso.',
                '"Forçar parada" impede: os avisos só voltam quando o Chrome for aberto.',
                'Ajustes > Apps > Chrome > Notificações: permitir, sem silenciar.',
                'Ajustes > Apps > Chrome > Bateria: "Sem restrições".',
                'Xiaomi, Redmi e POCO: Ajustes > Apps > Chrome > ligue "Inicialização automática" e deixe a bateria "Sem restrições".',
                'Samsung: Ajustes > Bateria > Limites em segundo plano: tire o Chrome dos apps em suspensão.']),
            guide('4. Receber avisos no computador', [
                'Chrome: Configurações > Sistema > "Continuar executando apps em segundo plano".',
                'Edge: Configurações > Sistema > "Continuar executando extensões e apps em segundo plano".',
                'Windows: Configurações > Sistema > Notificações, permitir o navegador e desligar "Não incomodar".']),
            guide('Se não abrir', [
                'Confira se o Tailscale está conectado no aparelho e neste computador.',
                'O computador precisa estar ligado, sem suspender, com o Followw rodando.',
                'Depois de "Gerar endereço novo", use o QR novo.',
                'A primeira abertura depois de mudar o código pode demorar alguns segundos.'])),
    ];
}

const guide = (title, steps) => el('details', {}, el('summary', {}, title), el('ol', {}, steps.map((step) => el('li', {}, step))));
