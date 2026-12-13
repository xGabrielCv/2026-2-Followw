import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';

import { MinHint } from '#/components/MinHint';
import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { Input } from '#/components/ui/input';
import { CAMPUSES, CAMPUS_LABELS } from '#/lib/campus';
import { addDays, nowInBrasilia } from '#/lib/schedule';
import { ApiError } from '#/queries/errors';
import {
    type Submission,
    useNoticeActions,
    photoLimitsOptions,
    photoExtension
} from '#/queries/lost-items';

export const sites = [...CAMPUSES, 'other'] as const;
export const siteLabels = { ...CAMPUS_LABELS, other: 'Outro campus' };
const items = [
    'Bolsa',
    'Caderno',
    'Calculadora',
    'Carteira',
    'Cartão',
    'Celular',
    'Chaves',
    'Carregador',
    'Documento',
    'Estojo',
    'Fones de ouvido',
    'Garrafa',
    'Guarda-chuva',
    'Livro',
    'Mochila',
    'Notebook',
    'Óculos',
    'Relógio',
    'Roupa',
    'Outro objeto'
] as const satisfies readonly Submission['item'][];
const colors = [
    'Não informada',
    'Amarela',
    'Azul',
    'Branca',
    'Cinza',
    'Laranja',
    'Marrom',
    'Preta',
    'Rosa',
    'Roxa',
    'Verde',
    'Vermelha',
    'Outra'
] as const satisfies readonly Submission['color'][];
const places = [
    'Bloco de aulas',
    'Biblioteca',
    'Estacionamento',
    'Laboratório',
    'Parada de ônibus',
    'Restaurante universitário',
    'Área externa',
    'Outro local'
] as const satisfies readonly Submission['place'][];
export const handoffs = {
    portaria: 'Portaria ou segurança local',
    central: 'Central da DISEG · OCA 2',
    other: 'Outro local de entrega'
};
const source =
    'https://prefeitura.unb.br/2026/04/22/servico-de-achados-e-perdidos-da-universidade-de-brasilia/';
type Kind = Submission['kind'];

export function Options<T extends string>({
    label,
    values,
    value,
    onChange,
    labels,
    empty
}: {
    label: string;
    values: readonly T[];
    value: T | '';
    onChange: (next: T) => void;
    labels?: Partial<Record<T, string>>;
    empty?: string;
}) {
    return (
        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
            {label}
            <select
                aria-label={label}
                required
                className="h-10 w-full min-w-0 rounded-lg border bg-background px-2 text-sm font-normal text-foreground"
                value={value}
                onChange={(event) => {
                    const next = values.find((option) => option === event.target.value);
                    if (next) onChange(next);
                }}
            >
                {empty && (
                    <option value="" disabled>
                        {empty}
                    </option>
                )}
                {values.map((option) => (
                    <option key={option} value={option}>
                        {labels?.[option] ?? option}
                    </option>
                ))}
            </select>
        </label>
    );
}

export function Guidance() {
    return (
        <details className="rounded-2xl border bg-card p-4 text-sm">
            <summary className="cursor-pointer font-semibold">
                <ShieldCheck className="mr-2 inline size-4 text-primary" />
                Onde entregar ou procurar?
            </summary>
            <div className="mt-3 flex flex-col gap-2 text-muted-foreground">
                <p>
                    Procure a portaria ou a segurança mais próxima. Se encontrou um objeto,
                    entregue-o à equipe. Por segurança, não combine encontros nem faça a devolução
                    diretamente.
                </p>
                <p>
                    No Darcy Ribeiro, os objetos recolhidos seguem para a Central da DISEG na OCA 2,
                    em frente à Faculdade de Educação. Nos demais campi, confirme o destino com a
                    segurança local.
                </p>
                <p>
                    Na Central, só o titular retira o objeto. Leve um documento original com foto,
                    comprove a posse e assine a declaração de devolução.
                </p>
                <a
                    href={source}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-primary underline"
                >
                    Orientações da Prefeitura da UnB
                </a>
            </div>
        </details>
    );
}

export function LostItemDialog({
    kind,
    close,
    done
}: {
    kind: Kind;
    close: () => void;
    done: () => void;
}) {
    const found = kind === 'found';
    const [intro, setIntro] = useState(found);
    const { publish } = useNoticeActions();
    const today = nowInBrasilia().date;
    const [day, setDay] = useState(today);
    const [campus, setCampus] = useState<Submission['campus'] | ''>('');
    const [item, setItem] = useState<Submission['item'] | ''>('');
    const [color, setColor] = useState<Submission['color']>('Não informada');
    const [place, setPlace] = useState<Submission['place'] | ''>('');
    const [handoff, setHandoff] = useState<'portaria' | 'central' | 'other' | ''>('');
    const [otherHandoff, setOtherHandoff] = useState('');
    const { data: limits } = useQuery(photoLimitsOptions);
    const [fileError, setFileError] = useState('');
    const [files, setFiles] = useState<File[]>([]);
    const [otherItem, setOtherItem] = useState('');
    const [otherColor, setOtherColor] = useState('');
    const [otherSite, setOtherSite] = useState('');
    const [otherPlace, setOtherPlace] = useState('');
    const [description, setDescription] = useState('');
    const custom =
        item === 'Outro objeto' ||
        color === 'Outra' ||
        campus === 'other' ||
        place === 'Outro local' ||
        handoff === 'other' ||
        Boolean(description.trim());
    const needsPrivacy = custom || files.length > 0;
    const [privacy, setPrivacy] = useState(false);
    const invalid =
        files.length > 0 &&
        (!limits ||
            files.length > limits.count ||
            files.reduce((sum, file) => sum + file.size, 0) > limits.total_mb * 1024 ** 2);
    const [confirmed, setConfirmed] = useState(false);
    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open && !publish.isPending) close();
            }}
        >
            <DialogContent className="overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>
                        {intro
                            ? 'Entregue o objeto à segurança'
                            : found
                              ? 'Encontrei um objeto'
                              : 'Perdi um objeto'}
                    </DialogTitle>
                    <DialogDescription>
                        {intro
                            ? 'Procure a portaria ou o balcão de segurança mais próximo. Publique o aviso depois de entregar o objeto.'
                            : 'O aviso é público. Não informe dados pessoais nem detalhes exclusivos do objeto.'}
                    </DialogDescription>
                </DialogHeader>
                {intro ? (
                    <div className="flex flex-col gap-4">
                        <div className="flex items-start gap-3 rounded-xl bg-primary/10 p-3">
                            <ShieldCheck className="size-5 shrink-0 text-primary" />
                            <p>
                                Não marque encontros nem entregue o objeto diretamente a quem disser
                                que é o dono.
                            </p>
                        </div>
                        <p>
                            Na Central da UnB, a equipe confere o documento original com foto e a
                            prova de posse do titular antes da devolução. No Darcy Ribeiro, a
                            Central fica na OCA 2. Nos demais campi, peça orientação à segurança
                            local.
                        </p>
                        <a
                            href={source}
                            className="text-primary underline"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            Ver orientação oficial da UnB
                        </a>
                        <Button size="lg" onClick={() => setIntro(false)}>
                            Já entreguei, continuar
                        </Button>
                    </div>
                ) : (
                    <form
                        className="flex min-w-0 flex-col gap-3"
                        onChange={(event) => {
                            if (
                                (event.target instanceof HTMLInputElement &&
                                    event.target.type !== 'checkbox') ||
                                event.target instanceof HTMLSelectElement
                            )
                                setPrivacy(false);
                        }}
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (
                                !campus ||
                                !place ||
                                !item ||
                                !confirmed ||
                                invalid ||
                                (needsPrivacy && !privacy) ||
                                (found && !handoff) ||
                                publish.isPending
                            )
                                return;
                            publish.mutate(
                                {
                                    files,
                                    body: {
                                        other_item: item === 'Outro objeto' ? otherItem : null,
                                        other_color: color === 'Outra' ? otherColor : null,
                                        other_campus: campus === 'other' ? otherSite : null,
                                        other_place: place === 'Outro local' ? otherPlace : null,
                                        description: description.trim() || null,
                                        privacy_confirmed: needsPrivacy && privacy,
                                        kind,
                                        campus,
                                        item,
                                        place,
                                        color,
                                        day,
                                        confirmed,
                                        handoff: handoff || null,
                                        other_handoff:
                                            handoff === 'other' ? otherHandoff.trim() : null
                                    }
                                },
                                { onSuccess: done }
                            );
                        }}
                    >
                        <Options
                            label="Objeto"
                            empty="Selecione o objeto"
                            values={items}
                            value={item}
                            onChange={setItem}
                        />
                        {item === 'Outro objeto' && (
                            <CustomField
                                label="Qual objeto?"
                                value={otherItem}
                                change={setOtherItem}
                            />
                        )}
                        <Options
                            label="Cor predominante"
                            values={colors}
                            value={color}
                            onChange={setColor}
                        />
                        {color === 'Outra' && (
                            <CustomField
                                label="Qual cor?"
                                value={otherColor}
                                change={setOtherColor}
                            />
                        )}
                        <Options
                            label="Campus"
                            values={sites}
                            labels={siteLabels}
                            empty="Selecione o campus"
                            value={campus}
                            onChange={(next) => {
                                setCampus(next);
                                setHandoff('');
                                setOtherHandoff('');
                            }}
                        />
                        {campus === 'other' && (
                            <CustomField
                                label="Qual campus?"
                                value={otherSite}
                                change={setOtherSite}
                            />
                        )}
                        <Options
                            label={found ? 'Onde encontrou?' : 'Onde perdeu?'}
                            values={places}
                            empty="Selecione o local"
                            value={place}
                            onChange={setPlace}
                        />
                        {place === 'Outro local' && (
                            <CustomField
                                label="Qual local?"
                                value={otherPlace}
                                change={setOtherPlace}
                            />
                        )}
                        <label
                            htmlFor="notice-day"
                            className="flex min-w-0 flex-col gap-1 font-medium"
                        >
                            Data do ocorrido{' '}
                            <span className="text-xs font-normal text-muted-foreground">
                                Escolha um dos últimos 30 dias.
                            </span>
                            <Input
                                id="notice-day"
                                type="date"
                                min={addDays(today, -29)}
                                max={today}
                                required
                                value={day}
                                onChange={(event) => setDay(event.target.value)}
                            />
                        </label>
                        {found && (
                            <Options
                                label="Onde entregou?"
                                values={
                                    campus === 'darcy'
                                        ? (['portaria', 'central', 'other'] as const)
                                        : (['portaria', 'other'] as const)
                                }
                                labels={handoffs}
                                empty="Selecione a entrega"
                                value={handoff}
                                onChange={setHandoff}
                            />
                        )}
                        {handoff === 'other' && (
                            <>
                                <CustomField
                                    label="Local de entrega"
                                    value={otherHandoff}
                                    change={setOtherHandoff}
                                />
                                <p className="text-xs text-muted-foreground">
                                    Informe apenas a unidade da UnB que recebeu o objeto, como o
                                    balcão da biblioteca. Não cite o nome de quem recebeu.
                                </p>
                            </>
                        )}
                        <CustomField
                            label="Características do objeto (opcional)"
                            value={description}
                            change={setDescription}
                            optional
                        />
                        <div className="flex flex-col gap-2 rounded-xl border p-3">
                            <span className="font-semibold">Fotos do objeto</span>
                            {limits ? (
                                limits.count > 0 ? (
                                    <>
                                        <p className="text-xs text-muted-foreground">
                                            Até {limits.count}{' '}
                                            {limits.count === 1 ? 'foto' : 'fotos'} PNG, JPEG ou
                                            WebP · {limits.total_mb} MB no total. Apenas imagens
                                            estáticas de até 16 MP. Se faltar espaço, as fotos mais
                                            antigas serão removidas sem apagar o aviso.
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            Mostre apenas o objeto. Oculte rostos, documentos,
                                            cartões, etiquetas com nomes, números de série e QR
                                            codes.
                                        </p>
                                        <Input
                                            type="file"
                                            aria-label="Adicionar fotos"
                                            accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                                            multiple
                                            disabled={files.length >= limits.count}
                                            onChange={(event) => {
                                                const incoming = Array.from(
                                                    event.target.files ?? []
                                                );
                                                event.target.value = '';
                                                const next = [...files, ...incoming];
                                                if (
                                                    next.length > limits.count ||
                                                    next.reduce((sum, file) => sum + file.size, 0) >
                                                        limits.total_mb * 1024 ** 2
                                                ) {
                                                    setFileError(
                                                        'Seleção recusada. Confira a quantidade e o tamanho total das fotos.'
                                                    );
                                                    return;
                                                }
                                                if (
                                                    incoming.some((file) => !photoExtension(file))
                                                ) {
                                                    setFileError(
                                                        'Seleção recusada. Escolha fotos PNG, JPEG ou WebP.'
                                                    );
                                                    return;
                                                }
                                                setFileError('');
                                                setFiles(next);
                                            }}
                                        />
                                    </>
                                ) : (
                                    <p>Envio de fotos desativado pela administração.</p>
                                )
                            ) : (
                                <p>Limites de fotos indisponíveis no momento.</p>
                            )}
                            {fileError && (
                                <p role="alert" className="text-destructive">
                                    {fileError}
                                </p>
                            )}
                            {files.length > 0 && (
                                <div className="grid grid-cols-2 gap-2">
                                    {files.map((file, index) => (
                                        <Preview
                                            key={[
                                                file.name,
                                                file.lastModified,
                                                file.size,
                                                index
                                            ].join('-')}
                                            file={file}
                                            remove={() => {
                                                setFileError('');
                                                setFiles(files.filter((_, i) => i !== index));
                                                setPrivacy(false);
                                            }}
                                        />
                                    ))}
                                </div>
                            )}
                            {invalid && (
                                <p role="alert" className="text-destructive">
                                    Remova arquivos fora do formato ou acima dos limites.
                                </p>
                            )}
                        </div>
                        {needsPrivacy && (
                            <div className="flex flex-col gap-2 rounded-xl bg-secondary p-3">
                                <p>
                                    {custom ? 'Você usou campos personalizados. ' : ''}Este conteúdo
                                    ficará público. Não inclua nomes, matrícula, contatos ou
                                    qualquer detalhe que identifique alguém.
                                </p>
                                <label className="flex items-start gap-2 font-medium">
                                    <input
                                        type="checkbox"
                                        required
                                        className="mt-1 size-4 shrink-0 accent-primary"
                                        checked={privacy}
                                        onChange={(event) => setPrivacy(event.target.checked)}
                                    />
                                    Confirmo que não incluí informações pessoais no texto nem nas
                                    fotos.
                                </label>
                            </div>
                        )}
                        <label className="flex items-start gap-2">
                            <input
                                className="mt-1 size-4 shrink-0 accent-primary"
                                type="checkbox"
                                required
                                checked={confirmed}
                                onChange={(event) => setConfirmed(event.target.checked)}
                            />
                            {found
                                ? 'Confirmo que entreguei o objeto à equipe indicada.'
                                : 'Vou procurar a portaria ou a segurança para recuperar o objeto.'}
                        </label>
                        {publish.isError && (
                            <p role="alert" className="text-destructive">
                                {publish.error instanceof ApiError &&
                                typeof publish.error.detail === 'string'
                                    ? publish.error.detail
                                    : 'Revise os campos. Não inclua dados pessoais, links ou contatos.'}
                            </p>
                        )}
                        <Button
                            type="submit"
                            size="lg"
                            disabled={
                                publish.isPending ||
                                !confirmed ||
                                invalid ||
                                (needsPrivacy && !privacy)
                            }
                        >
                            {publish.isPending ? 'Publicando…' : 'Publicar aviso'}
                        </Button>
                    </form>
                )}
            </DialogContent>
        </Dialog>
    );
}

export function CustomField({
    label,
    value,
    change,
    optional = false
}: {
    label: string;
    value: string;
    change: (text: string) => void;
    optional?: boolean;
}) {
    const id = 'notice-' + label.split(' ').join('-');
    return (
        <div className="flex min-w-0 flex-col gap-1 font-medium">
            <label htmlFor={id}>{label}</label>
            <Input
                id={id}
                value={value}
                placeholder={
                    optional
                        ? 'Ex. tecido liso com zíper lateral'
                        : 'Descreva sem identificar pessoas'
                }
                minLength={2}
                maxLength={optional ? 180 : 50}
                required={!optional}
                onChange={(event) => change(event.target.value)}
            />
            <MinHint value={value} min={2} className="font-normal" />
        </div>
    );
}
function Preview({ file, remove }: { file: File; remove: () => void }) {
    const preview = useRef<HTMLImageElement>(null);
    useEffect(() => {
        const node = preview.current;
        if (!node || !photoExtension(file) || file.size > 20 * 1024 ** 2) return undefined;
        const local = URL.createObjectURL(file);
        node.src = local;
        return () => URL.revokeObjectURL(local);
    }, [file]);
    return (
        <div className="flex min-w-0 flex-col gap-1">
            <img ref={preview} className="h-20 rounded-lg object-contain" alt="Prévia do objeto" />
            <Button type="button" size="sm" variant="outline" onClick={remove}>
                Remover
            </Button>
        </div>
    );
}
