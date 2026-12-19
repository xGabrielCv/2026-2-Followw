import { Link } from '@tanstack/react-router';

import type { Wrapped } from '#/lib/wrapped/types';

/** De onde sai o número de cada cartão: SIGAA, calendário do Followw ou dado público (DPO). */
const SOURCES: { card: string; source: string; detail: string }[] = [
    { card: 'Ano na UnB', source: 'SIGAA', detail: 'semestre de ingresso do perfil' },
    {
        card: 'Matérias e horas',
        source: 'SIGAA',
        detail: 'lista de turmas (sem trancadas, negadas e pendentes) e carga horária da matéria'
    },
    {
        card: 'Integralização e avanço',
        source: 'SIGAA',
        detail: 'horas já contadas pelo SIGAA e menções do período; turmas em curso entram como previsão'
    },
    {
        card: 'Ritmo contra o fluxo padrão',
        source: 'Matriz do curso',
        detail: 'duração mínima da matriz (catálogo público de currículos); não usa o DPO'
    },
    {
        card: 'Presença, dia mais difícil, mais e menos amadas',
        source: 'SIGAA',
        detail: 'frequência de cada turma (chamada lançada pelo professor)'
    },
    {
        card: 'Aulas de manhã e à noite',
        source: 'Calendário + SIGAA',
        detail: 'horário das turmas e dias letivos do calendário acadêmico, sem feriados'
    },
    { card: 'Professores', source: 'SIGAA', detail: 'docentes das turmas do período' },
    { card: 'Colegas', source: 'SIGAA', detail: 'lista de participantes de cada turma' },
    {
        card: 'Menções',
        source: 'SIGAA',
        detail: 'relatório de notas (menção lançada pelo professor)'
    },
    {
        card: 'Comparação com as mesmas turmas',
        source: 'Cache coletivo / SIGAA',
        detail: 'percentual agregado de aprovação das turmas encerradas (sem identificar alunos)'
    },
    {
        card: 'Comparação de aprovação',
        source: 'DPO (Anuário)',
        detail: 'único cartão com dado do DPO: taxa de aprovação das disciplinas do curso, do último ano publicado'
    },
    {
        card: 'Personalidade',
        source: 'Derivada',
        detail: 'regras sobre os cartões acima; nenhuma fonte nova'
    }
];

const cell = 'border-b border-border px-2 py-1.5 text-left align-top';

/** Conferência do Wrapped: os números de entrada, só no aparelho, para comparar com o SIGAA. */
export function WrappedAuditPanel({ wrapped, back }: { wrapped: Wrapped; back: string }) {
    const audit = wrapped.audit;
    return (
        <main className="mx-auto flex max-w-4xl flex-col gap-6 p-4 text-sm">
            <header className="flex flex-col gap-1">
                <Link to="/wrapped" search={{ periodo: back }} className="text-primary underline">
                    Voltar ao Wrapped
                </Link>
                <h1 className="text-xl font-semibold">
                    Conferência do Wrapped {wrapped.periodLabel}
                </h1>
                <p className="text-muted-foreground">
                    Os números abaixo ficam só neste aparelho. Compare com o SIGAA: se algo estiver
                    diferente, o problema está na leitura e não no cartão.
                </p>
            </header>

            <section className="flex flex-col gap-2">
                <h2 className="font-semibold">Turmas lidas</h2>
                {audit ? (
                    <div className="overflow-x-auto rounded-xl border border-border bg-card">
                        <table className="w-full min-w-[44rem] text-xs">
                            <thead>
                                <tr className="bg-muted/60">
                                    {[
                                        'Turma',
                                        'Semestre',
                                        'Situação',
                                        'Menção usada',
                                        'Menção da lista',
                                        'Menção do relatório',
                                        'Aprovação da turma',
                                        'Aulas',
                                        'Com chamada',
                                        'Sem chamada',
                                        'Canceladas',
                                        'Chamada confiável',
                                        'Colegas',
                                        'Leitura'
                                    ].map((title) => (
                                        <th key={title} className={cell}>
                                            {title}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {audit.classrooms.map((item) => (
                                    <tr
                                        key={`${item.semester}-${item.code}-${item.name}-${item.status ?? 'atual'}-${item.lessons}`}
                                    >
                                        <td className={cell}>
                                            {item.code} · {item.name}
                                        </td>
                                        <td className={cell}>{item.semester}</td>
                                        <td className={cell}>
                                            {item.current ? 'atual no SIGAA' : (item.status ?? '-')}
                                        </td>
                                        <td className={cell}>{item.grade ?? 'sem menção'}</td>
                                        <td className={cell}>{item.listedGrade ?? '-'}</td>
                                        <td className={cell}>{item.reportedGrade ?? '-'}</td>
                                        <td className={cell}>
                                            {item.cohortApproval != null
                                                ? `${item.cohortApproval}%`
                                                : '-'}
                                        </td>
                                        <td className={cell}>{item.lessons}</td>
                                        <td className={cell}>{item.registered}</td>
                                        <td className={cell}>{item.notRegistered}</td>
                                        <td className={cell}>{item.canceled}</td>
                                        <td className={cell}>
                                            {item.reliableAttendance ? 'sim' : 'não'}
                                        </td>
                                        <td className={cell}>{item.students}</td>
                                        <td className={cell}>
                                            {item.incomplete ? 'incompleta' : 'completa'}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <p className="text-muted-foreground">
                        Este resultado foi salvo antes da conferência existir. Abra o Wrapped de
                        novo para recalcular.
                    </p>
                )}
                {audit?.publicMetrics ? (
                    <p>
                        Dado público do curso: aprovação nas disciplinas{' '}
                        {audit.publicMetrics.approvalRate ?? 'sem dado'}% (Anuário{' '}
                        {audit.publicMetrics.year ?? '?'}).
                    </p>
                ) : (
                    <p>Sem dado público do curso: a comparação de aprovação não aparece.</p>
                )}
                {audit && (
                    <p className="text-muted-foreground">
                        Conferido em {audit.today}. Uma turma "atual no SIGAA" com menção só no
                        relatório já foi encerrada pelo professor.
                    </p>
                )}
            </section>

            <section className="flex flex-col gap-2">
                <h2 className="font-semibold">De onde vem cada cartão</h2>
                <div className="overflow-x-auto rounded-xl border border-border bg-card">
                    <table className="w-full text-xs">
                        <thead>
                            <tr className="bg-muted/60">
                                <th className={cell}>Cartão</th>
                                <th className={cell}>Fonte</th>
                                <th className={cell}>Como</th>
                            </tr>
                        </thead>
                        <tbody>
                            {SOURCES.map((row) => (
                                <tr key={row.card}>
                                    <td className={cell}>{row.card}</td>
                                    <td className={cell}>{row.source}</td>
                                    <td className={cell}>{row.detail}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </section>
        </main>
    );
}
