// Pure Ranked XP scoring rules. No Deno or npm imports: Vitest imports this
// file from src/test/xpScoring.test.ts, and daily-xp-evaluation imports it too.

export const NUTRITION_XP = {
  calories_on_target: 7,
  protein_on_target: 1,
  carbs_on_target: 1,
  fats_on_target: 1,
  calories_off_300: -5,
} as const;

export const CALORIE_TOLERANCE = 100;
export const CALORIE_PENALTY_THRESHOLD = 300;
export const MACRO_TOLERANCE_G = 5;

export interface WorkoutEventRow {
  linked_workout_id?: string | null;
  workouts?: { is_accessory?: boolean | null } | { is_accessory?: boolean | null }[] | null;
}

/** Accessory workouts (vacuums, stretches, mobility) are not real training. */
export function isAccessoryEvent(event: WorkoutEventRow): boolean {
  if (!event.linked_workout_id) return false;
  const linked = Array.isArray(event.workouts) ? event.workouts[0] : event.workouts;
  return linked?.is_accessory === true;
}

/**
 * Mirrors src/utils/resolveDayType.ts: a day is a training day only when it
 * has a workout event that is not an accessory workout.
 */
export function isTrainingDay(workoutEvents: WorkoutEventRow[] | null | undefined): boolean {
  return (workoutEvents || []).some((e) => !isAccessoryEvent(e));
}

export interface MacroTargetRow {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  rest_calories?: number | null;
  rest_protein?: number | null;
  rest_carbs?: number | null;
  rest_fat?: number | null;
}

export interface Macros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** Mirrors resolveTargetsForDayType in src/utils/resolveDayType.ts. */
export function resolveTargets(target: MacroTargetRow, trainingDay: boolean): Macros {
  if (!trainingDay && target.rest_calories != null) {
    return {
      calories: Number(target.rest_calories),
      protein: Number(target.rest_protein ?? target.protein),
      carbs: Number(target.rest_carbs ?? target.carbs),
      fat: Number(target.rest_fat ?? target.fat),
    };
  }
  return {
    calories: Number(target.calories),
    protein: Number(target.protein),
    carbs: Number(target.carbs),
    fat: Number(target.fat),
  };
}

export interface ScoredTx {
  txType: string;
  base: number;
  desc: string;
}

/** Nutrition XP for one day's logged totals against that day's targets. */
export function scoreNutrition(totals: Macros, targets: Macros, evalDate: string): ScoredTx[] {
  const out: ScoredTx[] = [];
  const calDiff = Math.abs(totals.calories - targets.calories);
  if (calDiff <= CALORIE_TOLERANCE) {
    out.push({
      txType: "calories_on_target",
      base: NUTRITION_XP.calories_on_target,
      desc: `Calories on target (±${Math.round(calDiff)}): ${evalDate}`,
    });
  } else if (calDiff >= CALORIE_PENALTY_THRESHOLD) {
    out.push({
      txType: "calories_off_300",
      base: NUTRITION_XP.calories_off_300,
      desc: `Calories off by ${Math.round(calDiff)}: ${evalDate}`,
    });
  }
  if (Math.abs(totals.protein - targets.protein) <= MACRO_TOLERANCE_G) {
    out.push({ txType: "protein_on_target", base: NUTRITION_XP.protein_on_target, desc: `Protein on target: ${evalDate}` });
  }
  if (Math.abs(totals.carbs - targets.carbs) <= MACRO_TOLERANCE_G) {
    out.push({ txType: "carbs_on_target", base: NUTRITION_XP.carbs_on_target, desc: `Carbs on target: ${evalDate}` });
  }
  if (Math.abs(totals.fat - targets.fat) <= MACRO_TOLERANCE_G) {
    out.push({ txType: "fats_on_target", base: NUTRITION_XP.fats_on_target, desc: `Fats on target: ${evalDate}` });
  }
  return out;
}
