/** Copia e diz se deu certo: o navegador pode negar, e em página sem HTTPS `clipboard` nem existe. */
export async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
}
