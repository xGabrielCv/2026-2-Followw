import { ChevronDown, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useState } from 'react';

import type { AssessmentKind, Modality, Retake, ReviewTag } from '#/lib/reviews';
import type { Attendance } from '#/queries/reviews';
import type { components } from '#/queries/schema.gen';

import { PausedNotice } from '#/components/community/PausedNotice';
import { ChipPicker, ScaleField } from '#/components/community/ReviewScale';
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
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue
} from '#/components/ui/select';
import { Textarea } from '#/components/ui/textarea';
import { currentRegularSemester } from '#/lib/offer';
import { titleCase } from '#/lib/profile';
import {
    ASSESSMENT_LABELS,
    ASSESSMENT_OPTIONS,
    ATTENDANCE_LABELS,
    ATTENDANCE_OPTIONS,
    CRITERIA_GROUPS,
    maskSemester,
    MAX_TAGS,
    MAX_TIPS,
    MODALITY_LABELS,
    MODALITY_OPTIONS,
    NEGATIVE_TAGS,
    ratingLabel,
    RETAKE_LABELS,
    RETAKE_OPTIONS,
    SCALE_HINT,
    SEMESTER_PATTERN,
    TAG_LABELS,
    TAG_OPTIONS
} from '#/lib/reviews';
import { nowInBrasilia } from '#/lib/schedule';
import { cn } from '#/lib/shadcn';
import { useFeaturePaused } from '#/queries/app-config';
import { apiMessage } from '#/queries/community';
import { useDeleteReview, useOwnReview, useSaveReview } from '#/queries/reviews';

export interface ReviewedProfessor {
    siape: number;
    name: string;
}

interface ReviewDialogProps {
    professors: ReviewedProfessor[];
    // matéria em que o aluno teve aula com o docente
    subject?: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

/** Avaliação anônima do docente: nota de 0 a 100, se cobra chamada e um comentário. */
export function ReviewDialog({ professors, subject, open, onOpenChange }: ReviewDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[calc(100dvh-2rem)] min-w-0 flex-col overflow-x-hidden overflow-y-auto desk:max-w-lg forced-mobile:max-w-[min(calc(100vw-2rem),26rem)]">
                <DialogHeader>
                    <DialogTitle>Avaliar professor</DialogTitle>
                    <DialogDescription>
                        Ajude outros alunos a escolherem suas turmas.
                    </DialogDescription>
                </DialogHeader>
                {/* remonta a cada abertura para começar da avaliação salva */}
                {open && (
                    <ReviewPanel
                        professors={professors}
                        subject={subject}
                        onDone={() => onOpenChange(false)}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

/** O aviso de anonimato, a escolha do docente e o formulário. */
export function ReviewPanel({
    professors,
    subject,
    onDone
}: {
    professors: ReviewedProfessor[];
    subject?: string;
    onDone: () => void;
}) {
    const [siape, setSiape] = useState(professors[0]?.siape);
    const professor = professors.find((item) => item.siape === siape) ?? professors[0];
    const own = useOwnReview(professor?.siape ?? 0, subject);
    const paused = useFeaturePaused('reviews');
    // a pausa que chega no meio não apaga o que a pessoa escreveu: só o envio sai
    const [writing, setWriting] = useState(false);

    return (
        <>
            {paused && <PausedNotice feature="reviews" />}
            <div className="flex gap-2 rounded-xl bg-primary/10 p-3 text-xs text-foreground">
                <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <p>
                    <strong className="font-semibold">
                        Avaliação sem identificação de autoria.
                    </strong>{' '}
                    O login do SIGAA autoriza a publicação; nome e matrícula não são associados à
                    avaliação. Nota, chamada e comentário são públicos. Não escreva dados pessoais.
                </p>
            </div>
            {professors.length > 1 && (
                <div className="flex flex-col gap-2">
                    <Label htmlFor="review-professor">Docente</Label>
                    <Select
                        items={professors.map((item) => ({
                            value: String(item.siape),
                            label: titleCase(item.name)
                        }))}
                        value={String(professor?.siape)}
                        onValueChange={(value) => {
                            if (!value) return;
                            setSiape(Number(value));
                            setWriting(false);
                        }}
                    >
                        <SelectTrigger id="review-professor" className="w-full">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {professors.map((item) => (
                                <SelectItem key={item.siape} value={String(item.siape)}>
                                    {titleCase(item.name)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            )}
            {professor && (!paused || own || writing) && (
                <ReviewFields
                    key={`${professor.siape}:${subject ?? ''}`}
                    own={own}
                    professor={professor}
                    subject={subject}
                    paused={paused}
                    writing={writing}
                    onWrite={paused || writing ? undefined : () => setWriting(true)}
                    onDone={onDone}
                />
            )}
        </>
    );
}

type ReviewValues = components['schemas']['ReviewInput'];

/** A avaliação de outra pessoa, aberta no mesmo formulário, só para ler. */
export function ReviewReadOnly({ review, name }: { review: ReviewValues; name: string }) {
    return (
        <ReviewFields
            own={review}
            professor={{ siape: 0, name }}
            readOnly
            onDone={() => undefined}
        />
    );
}

function ReviewFields({
    own,
    professor,
    subject,
    readOnly = false,
    paused = false,
    writing = false,
    onWrite,
    onDone
}: {
    own?: ReviewValues;
    professor: ReviewedProfessor;
    subject?: string;
    readOnly?: boolean;
    /** Pausada pelo painel: a própria avaliação só pode ser lida e apagada. */
    paused?: boolean;
    /** Já mexeu antes da pausa: o texto continua à mão, para copiar ou enviar depois. */
    writing?: boolean;
    onWrite?: () => void;
    onDone: () => void;
}) {
    const [rating, setRating] = useState(own?.rating ?? 70);
    const [semester, setSemester] = useState(own?.semester ?? '');
    const [criteria, setCriteria] = useState(own?.criteria ?? {});
    const [attendance, setAttendance] = useState<Attendance | null>(own?.attendance ?? null);
    const [comment, setComment] = useState(own?.comment ?? '');
    const [tips, setTips] = useState(own?.tips ?? '');
    const [assessmentNotes, setAssessmentNotes] = useState(own?.assessment_notes ?? '');
    const [retake, setRetake] = useState<Retake | null>(own?.would_retake ?? null);
    const [modality, setModality] = useState<Modality | null>(own?.modality ?? null);
    const [kinds, setKinds] = useState<AssessmentKind[]>(own?.assessment_types ?? []);
    const [tags, setTags] = useState<ReviewTag[]>(own?.tags ?? []);
    const save = useSaveReview();
    const remove = useDeleteReview();
    const pending = save.isPending || remove.isPending;
    const semesterInvalid = semester !== '' && !SEMESTER_PATTERN.test(semester);
    const filled = Object.keys(criteria).length;

    return (
        <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
                event.preventDefault();
                if (pending || readOnly || paused || semesterInvalid) return;
                save.mutate(
                    {
                        siape: professor.siape,
                        body: {
                            rating,
                            semester: semester || null,
                            criteria: Object.keys(criteria).length ? criteria : null,
                            attendance,
                            comment: comment.trim() || null,
                            tips: tips.trim() || null,
                            assessment_notes: assessmentNotes.trim() || null,
                            would_retake: retake,
                            modality,
                            assessment_types: kinds,
                            tags,
                            subject: own?.subject ?? subject ?? null
                        }
                    },
                    { onSuccess: onDone }
                );
            }}
        >
            <fieldset
                disabled={readOnly || (paused && !writing)}
                className="flex min-w-0 flex-col gap-4"
                onInput={onWrite}
                onClickCapture={onWrite}
            >
                {own && !readOnly && !paused && (
                    <p className="text-xs text-muted-foreground">
                        Você já avaliou {titleCase(professor.name)} neste aparelho: salvar troca a
                        avaliação anterior.
                    </p>
                )}
                <div className="flex flex-col gap-2">
                    <div className="flex items-baseline justify-between gap-2">
                        <Label htmlFor="review-rating">Nota{professorLabel(professor)}</Label>
                        <span className="text-sm text-muted-foreground">
                            <span className="text-2xl font-bold text-foreground tabular-nums">
                                {rating}
                            </span>
                            /100 · {ratingLabel(rating)}
                        </span>
                    </div>
                    <input
                        id="review-rating"
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={rating}
                        onChange={(event) => setRating(Number(event.target.value))}
                        className="h-6 w-full cursor-pointer accent-primary"
                    />
                </div>
                <section className="flex flex-col gap-3" aria-label="Como foi a experiência">
                    <h3 className="text-sm font-semibold">Como foi a experiência</h3>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm font-medium">Cobra chamada?</span>
                        <TabFilter<Attendance>
                            label="Cobra chamada"
                            value={attendance ?? undefined}
                            options={ATTENDANCE_OPTIONS}
                            labels={ATTENDANCE_LABELS}
                            onChange={(value) => setAttendance(value === attendance ? null : value)}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm font-medium">
                            Faria outra matéria com este docente?
                        </span>
                        <TabFilter<Retake>
                            label="Faria outra matéria com este docente"
                            value={retake ?? undefined}
                            options={RETAKE_OPTIONS}
                            labels={RETAKE_LABELS}
                            onChange={(value) => setRetake(value === retake ? null : value)}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm font-medium">Formato das aulas</span>
                        <TabFilter<Modality>
                            label="Formato das aulas"
                            value={modality ?? undefined}
                            options={MODALITY_OPTIONS}
                            labels={MODALITY_LABELS}
                            onChange={(value) => setModality(value === modality ? null : value)}
                        />
                    </div>
                    <div className="flex flex-col gap-2">
                        <Label htmlFor="review-semester">Semestre da experiência (opcional)</Label>
                        <Input
                            id="review-semester"
                            value={semester}
                            inputMode="decimal"
                            autoComplete="off"
                            placeholder={currentRegularSemester(nowInBrasilia().date)}
                            maxLength={6}
                            aria-invalid={semesterInvalid}
                            aria-describedby="review-semester-help"
                            onChange={(event) => setSemester(maskSemester(event.target.value))}
                        />
                        <p
                            id="review-semester-help"
                            className={cn(
                                'text-xs',
                                semesterInvalid ? 'text-destructive' : 'text-muted-foreground'
                            )}
                        >
                            Só neste formato: ano, ponto e 1 ou 2 (por exemplo, 2026.2).
                        </p>
                    </div>
                </section>
                <ChipPicker<AssessmentKind>
                    label="Como o docente avalia"
                    options={ASSESSMENT_OPTIONS}
                    labels={ASSESSMENT_LABELS}
                    value={kinds}
                    onChange={setKinds}
                />
                <div className="flex flex-col gap-2">
                    <Label htmlFor="review-assessment-notes">
                        Como o docente avalia, em suas palavras (opcional)
                    </Label>
                    <Textarea
                        id="review-assessment-notes"
                        value={assessmentNotes}
                        maxLength={MAX_TIPS}
                        rows={2}
                        placeholder="Provas objetivas ou discursivas, peso dos trabalhos, se há recuperação..."
                        onChange={(event) => setAssessmentNotes(event.target.value)}
                    />
                </div>
                <details
                    className="group rounded-xl border bg-muted/30"
                    open={readOnly ? filled > 0 : undefined}
                >
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-semibold">
                        <span>
                            Critérios opcionais · de 1 a 5
                            {filled > 0 && (
                                <span className="font-normal text-muted-foreground">
                                    {' '}
                                    · {filled} preenchido{filled === 1 ? '' : 's'}
                                </span>
                            )}
                        </span>
                        <ChevronDown
                            aria-hidden="true"
                            className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                        />
                    </summary>
                    <div className="flex flex-col gap-3 border-t px-3 py-3">
                        <p className="text-xs text-muted-foreground">
                            {SCALE_HINT.quality}. Em dificuldade e carga: {SCALE_HINT.load}.
                        </p>
                        {CRITERIA_GROUPS.map((group) => (
                            <div key={group.title} className="flex flex-col gap-2">
                                <p className="text-xs font-semibold tracking-wide text-foreground uppercase">
                                    {group.title}
                                </p>
                                {group.items.map(([key, label]) => (
                                    <ScaleField
                                        key={key}
                                        label={label}
                                        value={criteria[key]}
                                        onChange={(value) => {
                                            const next = { ...criteria };
                                            if (value === null) delete next[key];
                                            else next[key] = value;
                                            setCriteria(next);
                                        }}
                                    />
                                ))}
                            </div>
                        ))}
                    </div>
                </details>
                <ChipPicker<ReviewTag>
                    label="O que mais marcou"
                    options={TAG_OPTIONS}
                    labels={TAG_LABELS}
                    value={tags}
                    max={MAX_TAGS}
                    onChange={setTags}
                    isNegative={(tag) => NEGATIVE_TAGS.has(tag)}
                />
                <div className="flex flex-col gap-2">
                    <Label htmlFor="review-comment">Comentário (opcional)</Label>
                    <Textarea
                        id="review-comment"
                        value={comment}
                        maxLength={1000}
                        placeholder="Didática, provas, trabalhos, como é a aula..."
                        onChange={(event) => setComment(event.target.value)}
                    />
                </div>
                <div className="flex flex-col gap-2">
                    <Label htmlFor="review-tips">Dica para quem vai cursar (opcional)</Label>
                    <Textarea
                        id="review-tips"
                        value={tips}
                        maxLength={MAX_TIPS}
                        placeholder="Como se preparar, o que estudar antes, o que evitar..."
                        onChange={(event) => setTips(event.target.value)}
                    />
                    <p className="flex gap-1.5 text-xs text-warning">
                        <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                        <span>
                            Seu nome não vai junto, mas o que você escreve pode te identificar. Não
                            cite sua nota, datas, conversas ou situações que só você viveu. Se
                            aparecer CPF, matrícula, e-mail ou telefone, o envio é barrado.
                        </span>
                    </p>
                </div>
            </fieldset>
            {(save.isError || remove.isError) && (
                <p role="alert" className="text-xs text-destructive">
                    {apiMessage(
                        save.error ?? remove.error,
                        'Não foi possível salvar. Verifique a conexão e tente novamente.'
                    )}
                </p>
            )}
            {paused && writing && <PausedNotice feature="reviews" />}
            {!readOnly && (
                <DialogFooter>
                    {own && (
                        <Button
                            type="button"
                            variant="outline"
                            className={cn('text-destructive')}
                            disabled={pending}
                            onClick={() => {
                                if (!window.confirm('Apagar sua avaliação? Não dá para desfazer.'))
                                    return;
                                // na pausa o formulário sai da tela ao apagar: o fechamento não
                                // pode depender dele
                                remove
                                    .mutateAsync({ siape: professor.siape, subject })
                                    .then(onDone, () => undefined);
                            }}
                        >
                            Apagar avaliação
                        </Button>
                    )}
                    {!paused && (
                        <Button type="submit" disabled={pending || semesterInvalid}>
                            {save.isPending
                                ? 'Enviando...'
                                : own
                                  ? 'Atualizar avaliação'
                                  : 'Enviar avaliação'}
                        </Button>
                    )}
                </DialogFooter>
            )}
        </form>
    );
}

const professorLabel = (professor: ReviewedProfessor) => ` de ${titleCase(professor.name)}`;
