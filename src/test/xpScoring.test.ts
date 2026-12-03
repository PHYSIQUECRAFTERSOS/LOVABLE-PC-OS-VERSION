import { describe, it, expect } from "vitest";
import {
  isTrainingDay,
  resolveTargets,
  scoreNutrition,
} from "../../supabase/functions/_shared/xp-scoring-core";

const target = {
  calories: 2230, protein: 179, carbs: 293, fat: 48,
  rest_calories: 2124, rest_protein: 177, rest_carbs: 215, rest_fat: 57,
};
const accessory = { linked_workout_id: "vacuum", workouts: { is_accessory: true } };
const realWorkout = { linked_workout_id: "push", workouts: { is_accessory: false } };
const base = (txs: { base: number }[]) => txs.reduce((s, t) => s + t.base, 0);

describe("Ranked XP day type", () => {
  it("treats a day with only an accessory workout as a rest day", () => {
    expect(isTrainingDay([accessory])).toBe(false);
  });
  it("treats a day with no workout as a rest day", () => {
    expect(isTrainingDay([])).toBe(false);
  });
  it("treats a real workout, or an unlinked manual workout, as a training day", () => {
    expect(isTrainingDay([accessory, realWorkout])).toBe(true);
    expect(isTrainingDay([{ linked_workout_id: null }])).toBe(true);
  });
});

describe("Ranked XP nutrition scoring", () => {
  // Zane, Dec 2: rest-day eating on a day whose only "workout" was a vacuum.
  const eaten = { calories: 2084.6, protein: 176.7, carbs: 214.4, fat: 57.2 };

  it("awards calories and all three macros on an accessory-only rest day", () => {
    const targets = resolveTargets(target, isTrainingDay([accessory]));
    expect(targets.calories).toBe(2124);
    const txs = scoreNutrition(eaten, targets, "2026-12-02");
    expect(txs.map((t) => t.txType)).toEqual([
      "calories_on_target", "protein_on_target", "carbs_on_target", "fats_on_target",
    ]);
    expect(base(txs)).toBe(10);
  });

  it("uses training-day targets when a real workout is scheduled", () => {
    const targets = resolveTargets(target, isTrainingDay([realWorkout]));
    const txs = scoreNutrition({ calories: 2325.7, protein: 177.9, carbs: 293.2, fat: 48.3 }, targets, "2026-12-01");
    expect(base(txs)).toBe(10);
  });

  it("gives nothing for calories between 100 and 300 off, and -5 at 300 or more", () => {
    const t = resolveTargets(target, true);
    expect(scoreNutrition({ calories: 2230 + 150, protein: 0, carbs: 0, fat: 0 }, t, "d")).toEqual([]);
    expect(base(scoreNutrition({ calories: 2230 + 300, protein: 0, carbs: 0, fat: 0 }, t, "d"))).toBe(-5);
  });

  it("falls back to training targets when no rest-day targets are set", () => {
    const t = resolveTargets({ calories: 2000, protein: 150, carbs: 200, fat: 60 }, false);
    expect(t).toEqual({ calories: 2000, protein: 150, carbs: 200, fat: 60 });
  });
});
