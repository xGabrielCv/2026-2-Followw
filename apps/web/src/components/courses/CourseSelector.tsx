/* oxlint-disable jsx-a11y/prefer-tag-over-role -- campo com lista própria: `select` e `datalist` não filtram nem mostram os detalhes do curso */
import { cn } from 'cn';
import { Check, ChevronDown, GraduationCap, MapPin, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import type { PublicCourse } from '#/queries/courses';
import type { CourseIndicatorSummary } from '#/queries/indicators';

import { SearchField } from '#/components/SearchField';
import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { courseCampusLabel, searchCourses } from '#/lib/course-search';
import { titleCase } from '#/lib/profile';

const EMPTY_IDS: number[] = [];

interface CourseSelectorProps {
    label: string;
    courses: PublicCourse[];
    value: PublicCourse | null;
    onChange: (course: PublicCourse | null) => void;
    indicatorsMap?: Record<string, CourseIndicatorSummary>;
    disabledIds?: number[];
    placeholder?: string;
    loading?: boolean;
    allowClear?: boolean;
    emptyHint?: string;
    className?: string;
}

export function CourseSelector({
    label,
    courses,
    value,
    onChange,
    indicatorsMap,
    disabledIds = EMPTY_IDS,
    placeholder = 'Buscar curso, sigla, turno ou campus…',
    loading = false,
    allowClear = true,
    emptyHint = 'Nenhum curso encontrado com esse termo.',
    className
}: CourseSelectorProps) {
    const inputId = useId();
    const listId = useId();
    const containerRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);

    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState(0);

    const isOpen = open;
    const disabledSet = useMemo(() => new Set(disabledIds), [disabledIds]);

    const results = useMemo(
        () => searchCourses(courses, query, indicatorsMap),
        [courses, query, indicatorsMap]
    );

    useEffect(() => {
        if (!isOpen) return undefined;
        const onPointerDown = (ev: MouseEvent | TouchEvent) => {
            if (ev.target instanceof Node && !containerRef.current?.contains(ev.target)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('touchstart', onPointerDown);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('touchstart', onPointerDown);
        };
    }, [isOpen]);

    const selectCourse = (course: PublicCourse) => {
        if (disabledSet.has(course.id)) return;
        onChange(course);
        setQuery('');
        setActiveIndex(0);
        setOpen(false);
    };

    const startEditing = () => {
        setQuery('');
        setActiveIndex(0);
        setOpen(true);
        requestAnimationFrame(() => inputRef.current?.focus());
    };

    const safeActiveIdx = Math.min(activeIndex, Math.max(0, results.length - 1));
    const listRef = useRef<HTMLDivElement | null>(null);
    const activeCourseId = results[safeActiveIdx]?.id;

    useEffect(() => {
        if (!isOpen || activeCourseId === undefined) return;
        const list = listRef.current;
        const active = list?.querySelector<HTMLElement>(`[data-course-id="${activeCourseId}"]`);
        if (!list || !active) return;
        const listRect = list.getBoundingClientRect();
        const activeRect = active.getBoundingClientRect();
        if (activeRect.top < listRect.top) list.scrollTop -= listRect.top - activeRect.top;
        if (activeRect.bottom > listRect.bottom)
            list.scrollTop += activeRect.bottom - listRect.bottom;
    }, [isOpen, activeCourseId]);

    return (
        <div ref={containerRef} className={cn('flex flex-col gap-2', className)}>
            <div className="flex items-center justify-between gap-2">
                <label
                    htmlFor={inputId}
                    className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                >
                    {label}
                </label>
                {value && !isOpen && (
                    <div className="flex items-center gap-1">
                        <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={startEditing}
                            className="h-6 px-2 text-[11px]"
                        >
                            Trocar
                        </Button>
                        {allowClear && (
                            <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                onClick={() => {
                                    onChange(null);
                                    setQuery('');
                                    setActiveIndex(0);
                                    setOpen(true);
                                    requestAnimationFrame(() => inputRef.current?.focus());
                                }}
                                aria-label={`Limpar seleção de ${label}`}
                                className="h-6 px-2 text-[11px] text-muted-foreground"
                            >
                                Limpar
                            </Button>
                        )}
                    </div>
                )}
            </div>

            {value && !isOpen ? (
                <button
                    type="button"
                    id={inputId}
                    onClick={startEditing}
                    className="flex w-full items-start justify-between gap-3 rounded-xl border border-primary/30 bg-primary/[0.04] px-3.5 py-2.5 text-left transition-colors hover:border-primary/60 hover:bg-primary/[0.08] focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:outline-none"
                >
                    <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-sm leading-snug font-semibold break-words text-foreground">
                            {value.name}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                                <GraduationCap className="size-3.5 shrink-0" aria-hidden="true" />
                                {value.degree}
                            </span>
                            {value.shift && <span>· {titleCase(value.shift)}</span>}
                            <span className="inline-flex items-center gap-1">
                                · <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                                {value.unit.code} ({courseCampusLabel(value)})
                            </span>
                        </div>
                    </div>
                    <ChevronDown
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                    />
                </button>
            ) : (
                <div className="flex flex-col gap-1.5">
                    <div className="relative">
                        <SearchField
                            ref={inputRef}
                            id={inputId}
                            type="text"
                            role="combobox"
                            aria-autocomplete="list"
                            aria-expanded={isOpen && results.length > 0}
                            aria-controls={listId}
                            aria-activedescendant={
                                isOpen && activeCourseId !== undefined
                                    ? `${listId}-${activeCourseId}`
                                    : undefined
                            }
                            aria-label={label}
                            value={query}
                            onFocus={() => setOpen(true)}
                            onChange={(e) => {
                                setQuery(e.target.value);
                                setActiveIndex(0);
                                setOpen(true);
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'ArrowDown') {
                                    e.preventDefault();
                                    setOpen(true);
                                    setActiveIndex((prev) =>
                                        Math.min(prev + 1, Math.max(0, results.length - 1))
                                    );
                                } else if (e.key === 'ArrowUp') {
                                    e.preventDefault();
                                    setActiveIndex((prev) => Math.max(prev - 1, 0));
                                } else if (e.key === 'Enter' && isOpen && results[safeActiveIdx]) {
                                    e.preventDefault();
                                    selectCourse(results[safeActiveIdx]);
                                } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    setOpen(false);
                                }
                            }}
                            placeholder={placeholder}
                            className="pr-9"
                        />
                        {(query || (value && isOpen)) && (
                            <button
                                type="button"
                                aria-label={query ? 'Limpar busca de curso' : 'Fechar lista'}
                                onClick={() => {
                                    if (query) {
                                        setQuery('');
                                        setActiveIndex(0);
                                        inputRef.current?.focus();
                                    } else if (value) {
                                        setOpen(false);
                                    }
                                }}
                                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                                <X className="size-3.5" aria-hidden="true" />
                            </button>
                        )}
                    </div>

                    {isOpen && (
                        <div
                            ref={listRef}
                            className="max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-border bg-card shadow-sm"
                        >
                            {loading && courses.length === 0 ? (
                                <output className="block px-3.5 py-4 text-center text-xs text-muted-foreground">
                                    Carregando catálogo completo da UnB…
                                </output>
                            ) : results.length === 0 ? (
                                <output className="block px-3.5 py-4 text-center text-xs text-muted-foreground">
                                    {emptyHint}
                                </output>
                            ) : (
                                <div
                                    id={listId}
                                    role="listbox"
                                    aria-label={`Cursos para ${label}`}
                                    className="divide-y divide-border/50"
                                >
                                    {results.map((course, idx) => {
                                        const isSelected = value?.id === course.id;
                                        const isDisabled = disabledSet.has(course.id);
                                        const isActive = idx === safeActiveIdx;
                                        const summary = indicatorsMap?.[String(course.id)];
                                        const hasPas = summary?.pas_latest != null;
                                        const hasDpo = summary?.latest_metrics != null;
                                        return (
                                            <button
                                                key={course.id}
                                                type="button"
                                                // o foco fica no campo: as setas escolhem e o Enter confirma
                                                role="option"
                                                id={`${listId}-${course.id}`}
                                                tabIndex={-1}
                                                aria-selected={isSelected}
                                                data-course-id={course.id}
                                                disabled={isDisabled}
                                                onClick={() => selectCourse(course)}
                                                className={cn(
                                                    'flex w-full items-start justify-between gap-2 px-3.5 py-2.5 text-left transition-colors',
                                                    isActive && 'bg-muted/70',
                                                    isSelected && 'bg-primary/10',
                                                    isDisabled
                                                        ? 'cursor-not-allowed opacity-45'
                                                        : 'hover:bg-muted/60'
                                                )}
                                            >
                                                <div className="min-w-0 flex-1 space-y-1">
                                                    <div className="flex items-start gap-1.5">
                                                        {isSelected && (
                                                            <Check
                                                                className="mt-0.5 size-3.5 shrink-0 text-primary"
                                                                aria-hidden="true"
                                                            />
                                                        )}
                                                        <span className="text-sm leading-snug font-medium break-words text-foreground">
                                                            {course.name}
                                                        </span>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                                        <span>{course.degree}</span>
                                                        {course.shift && (
                                                            <span>· {titleCase(course.shift)}</span>
                                                        )}
                                                        <span>· {course.unit.code}</span>
                                                        <span>· {courseCampusLabel(course)}</span>
                                                    </div>
                                                </div>
                                                <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
                                                    {isDisabled ? (
                                                        <Badge
                                                            variant="outline"
                                                            className="text-[10px]"
                                                        >
                                                            Em uso
                                                        </Badge>
                                                    ) : indicatorsMap ? (
                                                        hasPas || hasDpo ? (
                                                            <Badge
                                                                variant="secondary"
                                                                className="text-[10px]"
                                                            >
                                                                {[
                                                                    hasPas ? 'PAS' : '',
                                                                    hasDpo ? 'DPO' : ''
                                                                ]
                                                                    .filter(Boolean)
                                                                    .join(' + ')}
                                                            </Badge>
                                                        ) : (
                                                            <Badge
                                                                variant="outline"
                                                                className="text-[10px] text-muted-foreground"
                                                            >
                                                                Só currículo
                                                            </Badge>
                                                        )
                                                    ) : null}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
