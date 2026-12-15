import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';

import type { PostKind, PostTopic } from '#/lib/forum-kinds';
import type { Campus } from '#/queries/groups';

import { MinHint } from '#/components/MinHint';
import { TabFilter } from '#/components/TabFilter';
import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { Input } from '#/components/ui/input';
import { Label } from '#/components/ui/label';
import { Textarea } from '#/components/ui/textarea';
import { CAMPUS_LABELS, CAMPUSES } from '#/lib/campus';
import {
    DIFFICULTY_LABELS,
    POST_KIND_HINTS,
    POST_KIND_LABELS,
    recentSemesters,
    SUBJECT_KINDS,
    TOPIC_LABELS,
    TOPICS
} from '#/lib/forum-kinds';
import { isHeld } from '#/lib/held-submission';
import { useOnline } from '#/lib/online';
import { nowInBrasilia } from '#/lib/schedule';
import { cn } from '#/lib/shadcn';
import { classroomsQueryOptions } from '#/queries/classrooms';
import { apiMessage, useCreatePost } from '#/queries/community';
import { meQueryOptions } from '#/queries/me';

export { POST_KIND_LABELS };
const KIND_OPTIONS = ['duvida', 'dica', 'experiencia', 'recurso', 'post'] as const;
const NONE = 'none';

interface NewPostDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    campus?: Campus;
    hasCourse: boolean;
}

export function NewPostDialog({ open, onOpenChange, ...props }: NewPostDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Nova publicação</DialogTitle>
                    <DialogDescription>
                        Dúvida, dica de matéria, experiência, indicação de material ou recado para
                        outros alunos.
                    </DialogDescription>
                </DialogHeader>
                {open && <NewPostForm {...props} onDone={() => onOpenChange(false)} />}
            </DialogContent>
        </Dialog>
    );
}

export function NewPostForm({
    campus: defaultCampus,
    hasCourse,
    onDone
}: Omit<NewPostDialogProps, 'open' | 'onOpenChange'> & { onDone: () => void }) {
    const navigate = useNavigate();
    const [kind, setKind] = useState<PostKind>('duvida');
    const [title, setTitle] = useState('');
    const [body, setBody] = useState('');
    const [campus, setCampus] = useState<Campus | typeof NONE>(defaultCampus ?? NONE);
    const [subject, setSubject] = useState('');
    const [tagCourse, setTagCourse] = useState(false);
    const [topic, setTopic] = useState<PostTopic | typeof NONE>(NONE);
    const [difficulty, setDifficulty] = useState(0);
    const [semester, setSemester] = useState('');
    const aboutSubject = SUBJECT_KINDS.includes(kind);
    const create = useCreatePost();
    const { data: user } = useQuery(meQueryOptions);
    const online = useOnline();
    const code = subject.trim().toUpperCase();
    // as matérias que o aluno cursa vêm das turmas salvas no navegador
    const { data: current } = useQuery(classroomsQueryOptions);
    const mine = [...new Map((current ?? []).map((c) => [c.subject.code, c.subject])).values()];
    const validCode = !code || /^[A-Z0-9]{3,16}$/.test(code);
    const needsSubject = kind === 'dica' && !code;
    const valid = title.trim().length >= 5 && body.trim().length > 0 && validCode && !needsSubject;

    return (
        <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
                event.preventDefault();
                if (!valid || create.isPending) return;
                create.mutate(
                    {
                        body: {
                            kind,
                            title: title.trim(),
                            body: body.trim(),
                            campus: campus === NONE ? null : campus,
                            subject: code || null,
                            course_id: tagCourse ? (user?.course?.id ?? null) : null,
                            topic: kind !== 'duvida' && topic !== NONE ? topic : null,
                            difficulty: aboutSubject && difficulty > 0 ? difficulty : null,
                            semester: aboutSubject && semester ? semester : null
                        }
                    },
                    {
                        onSuccess: (post) => {
                            onDone();
                            // em análise ainda não há página para abrir
                            if (post && !isHeld(post))
                                void navigate({ to: '/comunidade/$id', params: { id: post.id } });
                        }
                    }
                );
            }}
        >
            <p className="flex gap-2 rounded-xl bg-primary/10 p-3 text-xs">
                <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>
                    <strong className="font-semibold">Ninguém vê quem publicou.</strong> Nem nome,
                    nem matrícula. Só não escreva nada que identifique você ou outra pessoa.
                </span>
            </p>
            <TabFilter
                label="Tipo"
                value={kind}
                options={KIND_OPTIONS}
                labels={POST_KIND_LABELS}
                onChange={setKind}
            />
            <div className="flex flex-col gap-2">
                <Label htmlFor="post-title">Título</Label>
                <Input
                    id="post-title"
                    value={title}
                    maxLength={120}
                    placeholder={POST_KIND_HINTS[kind].title}
                    onChange={(event) => setTitle(event.target.value)}
                />
                <MinHint value={title} min={5} />
            </div>
            <div className="flex flex-col gap-2">
                <Label htmlFor="post-body">Texto</Label>
                <Textarea
                    id="post-body"
                    value={body}
                    maxLength={4000}
                    placeholder={POST_KIND_HINTS[kind].body}
                    className="min-h-28"
                    onChange={(event) => setBody(event.target.value)}
                />
                <span className="self-end text-xs text-muted-foreground tabular-nums">
                    {body.length}/4000
                </span>
            </div>
            <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">Campus</span>
                <TabFilter
                    label="Campus da publicação"
                    value={campus}
                    options={[NONE, ...CAMPUSES]}
                    labels={{ none: 'Todos', ...CAMPUS_LABELS }}
                    onChange={setCampus}
                    className="flex-wrap"
                />
            </div>
            <div className="flex flex-col gap-2">
                <Label htmlFor="post-subject">
                    {kind === 'dica'
                        ? 'Matéria (código, obrigatório)'
                        : 'Matéria (código, opcional)'}
                </Label>
                <Input
                    id="post-subject"
                    value={subject}
                    maxLength={16}
                    placeholder="Ex.: FGA0030"
                    aria-invalid={!validCode}
                    onChange={(event) => setSubject(event.target.value)}
                />
                {mine.length > 0 && (
                    <div className="flex flex-wrap gap-1.5" aria-label="Suas matérias">
                        {mine.map((item) => (
                            <button
                                key={item.code}
                                type="button"
                                aria-pressed={code === item.code}
                                onClick={() => setSubject(code === item.code ? '' : item.code)}
                                className={
                                    code === item.code
                                        ? 'rounded-full bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground'
                                        : 'rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground'
                                }
                                title={item.name}
                            >
                                {item.code}
                            </button>
                        ))}
                    </div>
                )}
            </div>
            {kind !== 'duvida' && (
                <div className="flex flex-col gap-1">
                    <span className="text-sm font-medium">Assunto (opcional)</span>
                    <TabFilter
                        label="Assunto da publicação"
                        value={topic}
                        options={[NONE, ...TOPICS]}
                        labels={{ none: 'Nenhum', ...TOPIC_LABELS }}
                        onChange={setTopic}
                        className="flex-wrap"
                    />
                </div>
            )}
            {aboutSubject && (
                <>
                    <fieldset className="flex flex-col gap-1.5">
                        <legend className="text-sm font-medium">
                            Dificuldade da matéria (opcional)
                        </legend>
                        <div className="flex flex-wrap gap-1.5">
                            {[1, 2, 3, 4, 5].map((value) => (
                                <button
                                    key={value}
                                    type="button"
                                    aria-pressed={difficulty === value}
                                    onClick={() => setDifficulty(difficulty === value ? 0 : value)}
                                    className={cn(
                                        'rounded-full px-2.5 py-1 text-xs font-medium',
                                        difficulty === value
                                            ? 'bg-primary text-primary-foreground'
                                            : 'bg-muted text-muted-foreground hover:text-foreground'
                                    )}
                                >
                                    {value} · {DIFFICULTY_LABELS[value]}
                                </button>
                            ))}
                        </div>
                    </fieldset>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="post-semester">Semestre em que cursou (opcional)</Label>
                        <select
                            id="post-semester"
                            className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                            value={semester}
                            onChange={(event) => setSemester(event.target.value)}
                        >
                            <option value="">Não informar</option>
                            {recentSemesters(nowInBrasilia().date).map((value) => (
                                <option key={value} value={value}>
                                    {value}
                                </option>
                            ))}
                        </select>
                    </div>
                </>
            )}
            {hasCourse && (
                <label className="flex items-start gap-2 text-sm">
                    <input
                        type="checkbox"
                        className="mt-0.5 size-4 accent-primary"
                        checked={tagCourse}
                        onChange={(event) => setTagCourse(event.target.checked)}
                    />
                    <span>
                        Marcar meu curso, para quem filtra pelo curso
                        <span className="block text-xs text-muted-foreground">
                            Em curso pequeno, isso pode ajudar a descobrir quem é você.
                        </span>
                    </span>
                </label>
            )}
            {create.isError && (
                <p role="alert" className="text-xs text-destructive">
                    {apiMessage(create.error, 'Não foi possível publicar. Confira os campos.')}
                </p>
            )}
            <DialogFooter>
                <Button type="button" variant="ghost" onClick={onDone}>
                    Cancelar
                </Button>
                <Button type="submit" disabled={!valid || create.isPending || !online}>
                    {create.isPending ? 'Publicando...' : 'Publicar'}
                </Button>
            </DialogFooter>
        </form>
    );
}
