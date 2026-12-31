import { expect, test } from 'bun:test';

import { contentSecurityPolicy } from '#/lib/http-policy';

const policy = contentSecurityPolicy('A'.repeat(24)).split('; ');

test('outro site não exibe o Followw, mas a página exibe os próprios documentos', () => {
    // o atestado abre num `blob:`, que no Safari herda a política da página: com 'none', em branco
    expect(policy).toContain("frame-src 'self' blob:");
    expect(policy).toContain("frame-ancestors 'self'");
});

test('só o código do próprio site roda', () => {
    const scripts = policy.find((rule) => rule.startsWith('script-src'));
    expect(scripts).toBe(`script-src 'self' 'nonce-${'A'.repeat(24)}'`);
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("base-uri 'none'");
});
