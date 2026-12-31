/** Número com casas fixas e vírgula ("0,735"); sem valor, um travessão. */
export function fixed(value: number | null | undefined, decimals = 3): string {
    return value == null ? '—' : value.toFixed(decimals).replace('.', ',');
}
