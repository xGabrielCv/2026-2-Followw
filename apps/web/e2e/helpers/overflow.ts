import type { Page } from '@playwright/test';

/** Mede texto pintado; scrollWidth sozinho não detecta conteúdo cortado pelo body. */
export async function overflowingText(page: Page, selector = 'main') {
    return page.locator(selector).evaluateAll((roots) => {
        const found: string[] = [];
        for (const root of roots) {
            const boundary = root.getBoundingClientRect();
            const left = Math.max(0, boundary.left);
            const right = Math.min(innerWidth, boundary.right);
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            let node: Node | null;
            while ((node = walker.nextNode())) {
                if (!node.textContent?.trim()) continue;
                let element = node.parentElement;
                let intentional = false;
                while (element && element !== root) {
                    const style = getComputedStyle(element);
                    if (
                        style.clipPath === 'inset(50%)' ||
                        style.visibility === 'hidden' ||
                        style.display === 'none' ||
                        element.classList.contains('sr-only') ||
                        // o letreiro da capa do Wrapped é decorativo e sangra de propósito
                        element.classList.contains('wrapped-cover-pattern') ||
                        style.textOverflow === 'ellipsis' ||
                        (style.getPropertyValue('-webkit-line-clamp') !== 'none' &&
                            style.getPropertyValue('-webkit-line-clamp') !== '') ||
                        ['auto', 'scroll'].includes(style.overflowX)
                    ) {
                        intentional = true;
                        break;
                    }
                    element = element.parentElement;
                }
                if (intentional) continue;
                const range = document.createRange();
                range.selectNodeContents(node);
                if (
                    [...range.getClientRects()].some(
                        (rect) => rect.width > 0 && (rect.left < left - 1 || rect.right > right + 1)
                    )
                )
                    found.push(
                        node.textContent.trim().slice(0, 100) +
                            ' | ' +
                            node.parentElement?.outerHTML.slice(0, 500)
                    );
            }
        }
        return found;
    });
}

/** Texto cortado no meio da palavra: maior que a caixa que o esconde, sem reticências. */
export async function clippedText(page: Page) {
    return page.evaluate(() => {
        const found: string[] = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let node: Node | null;
        while ((node = walker.nextNode())) {
            const text = node.textContent?.trim();
            if (!text || node.parentElement?.closest('.sr-only, [aria-hidden="true"]')) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            const painted = range.getBoundingClientRect();
            if (painted.width < 3) continue;
            let box = node.parentElement;
            while (box && box !== document.body) {
                const { clipPath, overflowX, textOverflow } = getComputedStyle(box);
                if (
                    clipPath === 'inset(50%)' ||
                    textOverflow === 'ellipsis' ||
                    ['auto', 'scroll'].includes(overflowX)
                )
                    break;
                const { left, right } = box.getBoundingClientRect();
                if (
                    ['hidden', 'clip'].includes(overflowX) &&
                    (painted.right > right + 1.5 || painted.left < left - 1.5)
                ) {
                    found.push(`${text.slice(0, 100)} | ${box.outerHTML.slice(0, 500)}`);
                    break;
                }
                box = box.parentElement;
            }
        }
        return found;
    });
}
