import { Link } from '@tanstack/react-router';
import { Coffee, Soup, UtensilsCrossed } from 'lucide-react';

import type { RestaurantSettings } from '#/lib/restaurant';
import type { Day } from '#/lib/schedule';
import type { Campus, DailyMenu } from '#/queries/restaurant';

import { LoadingText } from '#/components/LoadingText';
import { SectionHeader } from '#/components/SectionHeader';
import { Card } from '#/components/ui/card';
import {
    currentOrNextMeal,
    emptyMenuReason,
    emptyMenuText,
    formatMenuDay,
    previewMenuMeals
} from '#/lib/restaurant';
import { CAMPUS_LABELS } from '#/queries/restaurant';

interface PublicInfoSectionProps {
    campus: Campus;
    menus: DailyMenu[];
    date: string;
    now: Day & { time: string };
    settings?: RestaurantSettings;
    isLoading?: boolean;
    isLoadingError?: boolean;
    // rótulo do dia exibido: "Hoje", "Quarta-feira"...
    day: string;
}

const MEAL_ICONS = { breakfast: Coffee, lunch: UtensilsCrossed, dinner: Soup };

/** Por que o cartão está sem pratos: o motivo da refeição da vez, ou do dia inteiro nos outros dias. */
function emptyReason({ campus, menus, date, now, settings }: PublicInfoSectionProps) {
    const next = date === now.date ? currentOrNextMeal(now, settings) : undefined;
    const day = next?.date ?? date;
    const menu = menus.find((item) => item.date === day);
    const reason = emptyMenuReason(menu, campus, day, next?.meal.key, settings);
    return emptyMenuText(reason, campus, day, next?.meal, settings).description;
}

export const PublicInfoSection: React.FC<PublicInfoSectionProps> = (props) => {
    const { campus, menus, date, now, isLoading, isLoadingError, day, settings } = props;
    const preview = previewMenuMeals(menus, date, now, campus, settings);
    const meals = preview.filter((meal) => meal.dish);
    const isToday = date === now.date;
    const currentMeal = isToday ? preview[0] : undefined;
    const mealLabel =
        currentMeal &&
        (currentMeal.date === date
            ? currentMeal.label
            : `${currentMeal.label} · ${formatMenuDay(currentMeal.date, now.date)}`);
    const target = currentMeal ? { date: currentMeal.date, meal: currentMeal.key } : { date };

    return (
        <section aria-label="RU">
            <SectionHeader title="RU" actionLabel="Ver Cardápio" actionTo="/ru" />
            <Card size="sm" className="relative min-w-0 gap-3 p-4">
                <Link
                    to="/ru"
                    search={target}
                    aria-label="Ver cardápio do RU"
                    className="absolute inset-0 rounded-2xl transition-colors hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-ring"
                />
                <div className="pointer-events-none relative flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
                    <span className="font-semibold text-primary">
                        {mealLabel ?? `Pratos principais · ${day}`}
                    </span>
                    <span className="ml-auto min-w-0 font-medium text-muted-foreground">
                        Campus {CAMPUS_LABELS[campus]}
                    </span>
                </div>
                {currentMeal?.dish ? (
                    <p className="pointer-events-none relative min-w-0 text-lg leading-tight font-semibold">
                        {currentMeal.dish}
                    </p>
                ) : meals.length > 0 ? (
                    <dl className="pointer-events-none relative flex flex-col gap-1.5">
                        {meals.map((meal) => {
                            const Icon = MEAL_ICONS[meal.key];
                            return (
                                <div key={meal.key} className="flex items-center gap-2">
                                    <Icon
                                        className="size-3.5 shrink-0 text-muted-foreground"
                                        aria-hidden="true"
                                    />
                                    <dt className="w-12 shrink-0 text-xs text-muted-foreground">
                                        {meal.key === 'breakfast' ? 'Café' : meal.label}
                                    </dt>
                                    <dd className="min-w-0 text-sm font-semibold">{meal.dish}</dd>
                                </div>
                            );
                        })}
                    </dl>
                ) : (
                    <p className="pointer-events-none relative text-xs text-muted-foreground">
                        {isLoading ? (
                            <LoadingText>Carregando cardápio...</LoadingText>
                        ) : isLoadingError ? (
                            'Não foi possível carregar o cardápio.'
                        ) : (
                            emptyReason(props)
                        )}
                    </p>
                )}
            </Card>
        </section>
    );
};
