import { Link } from '@tanstack/react-router';
import { Coffee, Soup, UtensilsCrossed } from 'lucide-react';

import type { Day } from '#/lib/schedule';
import type { Campus, DailyMenu } from '#/queries/restaurant';

import { LoadingText } from '#/components/LoadingText';
import { SectionHeader } from '#/components/SectionHeader';
import { Card } from '#/components/ui/card';
import { formatMenuDay, mainMenuDish, previewMenuMeals } from '#/lib/restaurant';
import { CAMPUS_LABELS } from '#/queries/restaurant';

interface PublicInfoSectionProps {
    campus: Campus;
    menu?: DailyMenu;
    isLoading?: boolean;
    // rótulo do dia exibido: "Hoje", "Quarta-feira"...
    day: string;
    menus?: DailyMenu[];
    date?: string;
    now?: Day & { time: string };
}

const MEAL_ICONS = { breakfast: Coffee, lunch: UtensilsCrossed, dinner: Soup };

export const PublicInfoSection: React.FC<PublicInfoSectionProps> = ({
    campus,
    menu,
    isLoading,
    day,
    menus,
    date,
    now
}) => {
    const preview = menus && date && now ? previewMenuMeals(menus, date, now) : null;
    const meals = (
        preview
            ? preview.map((meal) => ({
                  label: meal.key === 'breakfast' ? 'Café' : meal.label,
                  icon: MEAL_ICONS[meal.key],
                  dish: meal.dish
              }))
            : [
                  { label: 'Café', icon: Coffee, dish: mainMenuDish(menu?.breakfast) },
                  { label: 'Almoço', icon: UtensilsCrossed, dish: mainMenuDish(menu?.lunch) },
                  { label: 'Jantar', icon: Soup, dish: mainMenuDish(menu?.dinner) }
              ]
    ).filter((meal) => meal.dish);
    const currentMeal = preview?.[0];
    const isToday = date !== undefined && date === now?.date;
    const mealLabel = currentMeal
        ? currentMeal.date === date
            ? currentMeal.label
            : `${currentMeal.label} · ${formatMenuDay(currentMeal.date, now?.date ?? currentMeal.date)}`
        : null;
    const target =
        isToday && currentMeal ? { date: currentMeal.date, meal: currentMeal.key } : { date };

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
                        {isToday && mealLabel ? mealLabel : `Pratos principais · ${day}`}
                    </span>
                    <span className="ml-auto min-w-0 font-medium text-muted-foreground">
                        Campus {CAMPUS_LABELS[campus]}
                    </span>
                </div>
                {isToday && currentMeal?.dish ? (
                    <p className="pointer-events-none relative min-w-0 text-lg leading-tight font-semibold">
                        {currentMeal.dish}
                    </p>
                ) : meals.length > 0 ? (
                    <dl className="pointer-events-none relative flex flex-col gap-1.5">
                        {meals.map((meal) => (
                            <div key={meal.label} className="flex items-center gap-2">
                                <meal.icon
                                    className="size-3.5 shrink-0 text-muted-foreground"
                                    aria-hidden="true"
                                />
                                <dt className="w-12 shrink-0 text-xs text-muted-foreground">
                                    {meal.label}
                                </dt>
                                <dd className="min-w-0 text-sm font-semibold">{meal.dish}</dd>
                            </div>
                        ))}
                    </dl>
                ) : (
                    <p className="pointer-events-none relative text-xs text-muted-foreground">
                        {isLoading ? (
                            <LoadingText>Carregando cardápio...</LoadingText>
                        ) : (
                            `Cardápio de ${day.toLowerCase()} não publicado.`
                        )}
                    </p>
                )}
            </Card>
        </section>
    );
};
