import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import { useState } from 'react';

import type { TutorialLevel } from '#/lib/tutorials';
import type { TutorialCategory } from '#/queries/community';

import { PausedNotice } from '#/components/community/PausedNotice';
import { ErrorState } from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';
import { LoginPromptCard } from '#/components/home/LoginPromptCard';
import { MinHint } from '#/components/MinHint';
import { TabFilter } from '#/components/TabFilter';
import { Button, buttonVariants } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import { Input } from '#/components/ui/input';
import { Label } from '#/components/ui/label';
import { Textarea } from '#/components/ui/textarea';
import { Markdown } from '#/lib/markdown';
import { useOnline } from '#/lib/online';
import {
    TUTORIAL_CATEGORIES,
    TUTORIAL_CATEGORY_LABELS,
    TUTORIAL_LEVEL_LABELS,
    TUTORIAL_LEVELS
} from '#/lib/tutorials';
import { useFeaturePaused } from '#/queries/app-config';
import { apiMessage, useSubmitTutorial } from '#/queries/community';
import { meQueryOptions } from '#/queries/me';

export const Route = createFileRoute('/_app/guias_/novo')({
    head: () => ({ meta: [{ title: 'Escrever guia | Followw' }] }),
    staticData: {
        header: () => <BackHeader to="/guias" title="Escrever guia" />
    },
    errorComponent: ErrorState,
    component: NovoGuiaPage
});

function NovoGuiaPage() {
    const { data: user } = useSuspenseQuery(meQueryOptions);
    return user ? <TutorialForm /> : <LoginPromptCard />;
}

function TutorialForm() {
    const [title, setTitle] = useState('');
    const [summary, setSummary] = useState('');
    const [body, setBody] = useState('');
    const [category, setCategory] = useState<TutorialCategory>('matricula');
    const [level, setLevel] = useState<TutorialLevel>('todos');
    const [preview, setPreview] = useState(false);
    const submit = useSubmitTutorial();
    const online = useOnline();
    // quem já estava escrevendo não perde o texto: só não consegue enviar
    const paused = useFeaturePaused('tutorials');
    const valid =
        title.trim().length >= 5 && summary.trim().length >= 10 && body.trim().length >= 50;

    if (submit.isSuccess)
        return (
            <div className="flex flex-col items-center gap-3 rounded-2xl bg-card p-6 text-center">
                <CheckCircle2 className="size-8 text-primary" aria-hidden="true" />
                <p className="text-sm font-semibold">
                    {submit.data?.status === 'approved'
                        ? 'Guia publicado!'
                        : 'Guia enviado para a moderação!'}
                </p>
                <p className="text-sm text-muted-foreground">
                    {submit.data?.status === 'approved'
                        ? 'Ele já está na lista. '
                        : 'Ele aparece na lista assim que for aprovado. '}
                    Obrigado por ajudar quem está chegando.
                </p>
                <Link to="/guias" className={buttonVariants({ variant: 'outline' })}>
                    Voltar aos guias
                </Link>
            </div>
        );

    return (
        <form
            className="flex flex-col gap-4 pb-8"
            onSubmit={(event) => {
                event.preventDefault();
                if (!valid || submit.isPending) return;
                submit.mutate({
                    body: {
                        title: title.trim(),
                        summary: summary.trim(),
                        body: body.trim(),
                        category,
                        level
                    }
                });
            }}
        >
            {paused && <PausedNotice feature="tutorials" />}
            <Card className="flex-row gap-3 bg-primary/5 p-3 text-sm ring-primary/20">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <p className="text-muted-foreground">
                    <strong className="font-semibold">O guia não leva seu nome.</strong> Escreva o
                    passo a passo como você gostaria de ter lido quando entrou.
                </p>
            </Card>
            <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">Categoria</span>
                <TabFilter
                    label="Categoria"
                    value={category}
                    options={TUTORIAL_CATEGORIES}
                    labels={TUTORIAL_CATEGORY_LABELS}
                    onChange={setCategory}
                    className="flex-wrap"
                />
            </div>
            <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">Para quem é</span>
                <TabFilter
                    label="Fase do curso"
                    value={level}
                    options={TUTORIAL_LEVELS}
                    labels={TUTORIAL_LEVEL_LABELS}
                    onChange={setLevel}
                    className="flex-wrap"
                />
            </div>
            <div className="flex flex-col gap-2">
                <Label htmlFor="tutorial-title">Título</Label>
                <Input
                    id="tutorial-title"
                    value={title}
                    maxLength={100}
                    placeholder="Ex.: Como pedir dispensa do estágio obrigatório"
                    onChange={(event) => setTitle(event.target.value)}
                />
                <MinHint value={title} min={5} />
            </div>
            <div className="flex flex-col gap-2">
                <Label htmlFor="tutorial-summary">Resumo</Label>
                <Input
                    id="tutorial-summary"
                    value={summary}
                    maxLength={240}
                    placeholder="Em uma frase, do que o guia trata"
                    onChange={(event) => setSummary(event.target.value)}
                />
                <MinHint value={summary} min={10} />
            </div>
            <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                    <Label htmlFor="tutorial-body">Passo a passo</Label>
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setPreview(!preview)}
                    >
                        {preview ? 'Editar' : 'Ver como fica'}
                    </Button>
                </div>
                {preview ? (
                    <div className="min-h-40 rounded-xl bg-card p-3 text-sm ring-1 ring-foreground/8">
                        <Markdown community>{body || '_Nada escrito ainda._'}</Markdown>
                    </div>
                ) : (
                    <Textarea
                        id="tutorial-body"
                        value={body}
                        maxLength={20000}
                        className="min-h-56"
                        placeholder={
                            '## Antes de começar\n\n1. Primeiro passo...\n2. Segundo passo...'
                        }
                        onChange={(event) => setBody(event.target.value)}
                    />
                )}
                <span className="text-xs text-muted-foreground">
                    Aceita Markdown: ## título, **negrito**, listas com 1. ou -.
                </span>
                <MinHint value={body} min={50} />
            </div>
            {submit.isError && (
                <p role="alert" className="text-xs text-destructive">
                    {apiMessage(submit.error, 'Não foi possível enviar. Tente novamente.')}
                </p>
            )}
            <Button type="submit" disabled={!valid || paused || submit.isPending || !online}>
                {submit.isPending ? 'Enviando...' : 'Enviar para aprovação'}
            </Button>
        </form>
    );
}
