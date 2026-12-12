// Fotos e arquivos enviados pelos alunos, abertos dentro do painel.
import { base, call, el, notice } from './dashboard-core.js';

/** Baixa um arquivo protegido pela sessão e devolve um endereço local (`blob:`). */
async function localUrl(path) {
    const response = await fetch(base + path, { headers: { 'X-Admin-Request': '1' }, credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) throw new Error('Não foi possível abrir o arquivo.');
    return URL.createObjectURL(await response.blob());
}

function photo(path, position) {
    const figure = el('button', { type: 'button', class: 'thumb', 'aria-label': `Ampliar foto ${position}` }, el('span', { class: 'muted' }, 'Carregando…'));
    call(path).then(({ png }) => {
        figure.replaceChildren(el('img', { src: `data:image/png;base64,${png}`, alt: `Foto ${position}` }));
        figure.addEventListener('click', () => figure.classList.toggle('large'));
    }).catch(() => figure.replaceChildren(el('span', { class: 'muted' }, 'Foto indisponível')));
    return figure;
}

/** Só imagem e PDF abrem no navegador; documentos de escritório apenas baixam. */
function fileBlock({ url, mime, name, label }) {
    const holder = el('div', { class: 'attachment' });
    const download = el('button', { type: 'button', onclick: async () => {
        try {
            const href = await localUrl(url);
            const link = el('a', { href, download: name });
            document.body.append(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(href), 1000);
        } catch (error) { notice(error.message, true); }
    } }, 'Baixar');
    const view = mime.startsWith('image/') || mime === 'application/pdf' ? el('button', { type: 'button', class: 'primary', onclick: async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
            const href = await localUrl(url);
            if (mime === 'application/pdf') {
                holder.append(el('a', { class: 'btn-link', href, target: '_blank', rel: 'noopener' }, 'Abrir o PDF em outra aba'), el('iframe', { src: href, title: name, class: 'pdf' }));
            } else {
                holder.append(el('img', { src: href, alt: name, class: 'preview' }));
            }
        } catch (error) { button.disabled = false; notice(error.message, true); }
    } }, mime === 'application/pdf' ? 'Ver PDF' : 'Ver imagem') : null;
    holder.append(el('div', { class: 'toolbar' }, el('span', { class: 'muted grow' }, label || name), view, download));
    return holder;
}

export function attachments({ file, photos = 0, photoUrl }) {
    if (!file && !photos) return null;
    return el('div', { class: 'field-stack' },
        photos ? el('div', { class: 'thumbs' }, Array.from({ length: photos }, (_, index) => photo(photoUrl(index + 1), index + 1))) : null,
        file ? fileBlock(file) : null);
}
