import { describe, expect, test } from 'bun:test';

const css = await Bun.file(new URL('../../src/styles.css', import.meta.url)).text();

type Rgb = [number, number, number];

function tokens(selector: string) {
    const block = css.slice(css.indexOf(selector)).match(/\{([^}]*)\}/)![1]!;
    return Object.fromEntries(
        [...block.matchAll(/--([a-z-]+): oklch\(([\d.]+%?) ([\d.]+) ([\d.]+)\);/g)].map(
            ([, name, light, chroma, hue]) => [
                name!,
                toRgb(
                    light!.endsWith('%') ? Number.parseFloat(light!) / 100 : Number(light),
                    Number(chroma),
                    Number(hue)
                )
            ]
        )
    );
}

/** OKLCH para sRGB linear, com as matrizes da especificação CSS Color 4. */
function toRgb(light: number, chroma: number, hue: number): Rgb {
    const a = chroma * Math.cos((hue * Math.PI) / 180);
    const b = chroma * Math.sin((hue * Math.PI) / 180);
    const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    ].map((value) => Math.min(1, Math.max(0, value))) as Rgb;
}

const encode = (value: number) =>
    value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
const decode = (value: number) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

/** O navegador mistura a transparência em sRGB, não em luz linear. */
const tint = (color: Rgb, alpha: number, below: Rgb) =>
    color.map((value, i) => decode(encode(value) * alpha + encode(below[i]!) * (1 - alpha))) as Rgb;

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function contrast(text: Rgb, background: Rgb) {
    const [bright, dark] = [luminance(text), luminance(background)].toSorted((a, b) => b - a);
    return (bright! + 0.05) / (dark! + 0.05);
}

const TONES = ['primary', 'destructive', 'warning', 'success', 'info'];
const MINIMUM = 4.5;

describe.each([
    ['claro', "[data-theme='light'] {"],
    ['escuro', "[data-theme='dark'] {"]
])('tema %s', (_, selector) => {
    const theme = tokens(selector);

    test('texto secundário se lê sobre cartão, fundo neutro e fundos coloridos', () => {
        const text = theme['muted-foreground']!;
        const backgrounds = [
            theme.background!,
            theme.card!,
            theme.muted!,
            ...TONES.map((tone) => tint(theme[tone]!, 0.1, theme.card!))
        ];
        for (const background of backgrounds)
            expect(contrast(text, background)).toBeGreaterThanOrEqual(MINIMUM);
    });

    test.each(TONES)('%s se lê sobre cartão e sobre o próprio tom claro', (tone) => {
        const color = theme[tone]!;
        for (const background of [
            theme.background!,
            theme.card!,
            tint(color, 0.1, theme.card!),
            tint(color, 0.15, theme.card!)
        ])
            expect(contrast(color, background)).toBeGreaterThanOrEqual(MINIMUM);
    });

    test('texto do botão principal se lê sobre o verde', () => {
        expect(contrast(theme['primary-foreground']!, theme.primary!)).toBeGreaterThanOrEqual(
            MINIMUM
        );
    });
});

describe.each([
    ['claro', 0],
    ['escuro', 1]
])('painel no tema %s', (_, theme) => {
    test('textos e cores se leem sobre os fundos em que aparecem', async () => {
        const panel = await Bun.file(
            new URL('../../../api/api/modules/admin/dashboard.css', import.meta.url)
        ).text();
        const colors = Object.fromEntries(
            [...panel.matchAll(/--([a-z-]+): light-dark\((#\w+), (#\w+)\);/g)].map((found) => {
                const hex = found[2 + theme]!.slice(1).replace(/^(\w)(\w)(\w)$/, '$1$1$2$2$3$3');
                const rgb = [0, 2, 4].map((at) =>
                    decode(parseInt(hex.slice(at, at + 2), 16) / 255)
                );
                return [found[1]!, rgb as Rgb];
            })
        );
        for (const [text, backgrounds] of [
            ['fg', ['bg', 'panel', 'side']],
            ['muted', ['bg', 'panel', 'side']],
            ['primary', ['bg', 'panel', 'side', 'primary-soft']],
            ['warn', ['panel', 'warn-soft']],
            ['danger', ['panel']],
            ['primary-ink', ['primary']]
        ] as const)
            for (const background of backgrounds)
                expect(contrast(colors[text]!, colors[background]!)).toBeGreaterThanOrEqual(
                    MINIMUM
                );
    });
});
