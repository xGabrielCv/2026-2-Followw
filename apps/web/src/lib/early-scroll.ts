/**
 * Diz ao roteador se ele deve posicionar a rolagem da tela que acabou de aparecer.
 *
 * Ao abrir o site, um script da própria página já a deixou no lugar certo, e quem está numa rede
 * lenta pode ter rolado desde então: reposicionar jogaria a pessoa de volta ao topo no meio da
 * leitura, e o toque seguinte cairia em outro botão. Nas trocas de tela seguintes, sempre deve.
 */
export function keepEarlyScroll() {
    let opening = true;
    return () => {
        const scrolled = opening && typeof window !== 'undefined' && window.scrollY > 0;
        opening = false;
        // sem este aviso, o roteador não guardaria a posição para quando a pessoa voltar
        if (scrolled) document.dispatchEvent(new Event('scroll'));
        return !scrolled;
    };
}
