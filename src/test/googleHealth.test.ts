import { describe, it, expect } from "vitest";
import {
  buildSleepFilter,
  buildStepsRollupBody,
  GOOGLE_HEALTH_SCOPE_SLEEP,
  GOOGLE_HEALTH_SCOPE_STEPS,
  mapDailySteps,
  mapSleepNights,
  parseGrantedPermissions,
  signState,
  STATE_TTL_SECONDS,
  verifyState,
} from "../../supabase/functions/_shared/google-health-core";

const SECRET = "test-secret";

describe("Fitbit connect link", () => {
  it("is accepted for the client it was made for", async () => {
    const state = await signState("client-1", SECRET);
    expect(await verifyState(state, SECRET)).toEqual({ ok: true, userId: "client-1" });
  });

  it("is rejected once it is older than 10 minutes", async () => {
    const now = Date.now();
    const state = await signState("client-1", SECRET, now);
    expect(await verifyState(state, SECRET, now + (STATE_TTL_SECONDS + 1) * 1000)).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it("is rejected when someone swaps in another client's ID", async () => {
    const state = await signState("client-1", SECRET);
    const sig = state.split(".")[1];
    const forged = Buffer.from(JSON.stringify({ uid: "client-2", exp: Math.floor(Date.now() / 1000) + 600, n: "x" }))
      .toString("base64url");
    expect(await verifyState(`${forged}.${sig}`, SECRET)).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("is rejected when signed with a different key or malformed", async () => {
    const state = await signState("client-1", "other-secret");
    expect((await verifyState(state, SECRET)).ok).toBe(false);
    expect(await verifyState("not-a-token", SECRET)).toEqual({ ok: false, reason: "malformed" });
  });
});

describe("partial permission", () => {
  it("steps only: sleep is reported as not shared", () => {
    expect(parseGrantedPermissions(`openid ${GOOGLE_HEALTH_SCOPE_STEPS}`)).toEqual({ steps: true, sleep: false });
  });
  it("sleep only, and nothing at all", () => {
    expect(parseGrantedPermissions([GOOGLE_HEALTH_SCOPE_SLEEP])).toEqual({ steps: false, sleep: true });
    expect(parseGrantedPermissions("")).toEqual({ steps: false, sleep: false });
  });
});

describe("steps by local calendar day", () => {
  it("asks Google for whole local days, ending the day after the last one", () => {
    const body = buildStepsRollupBody("2026-11-28", "2026-12-01") as any;
    expect(body.range.start.date).toEqual({ year: 2026, month: 11, day: 28 });
    expect(body.range.end.date).toEqual({ year: 2026, month: 12, day: 2 });
    expect(body.windowSizeDays).toBe(1);
  });

  it("uses the client's own calendar date, and skips days the device was not worn", () => {
    const rows = mapDailySteps({
      rollupDataPoints: [
        { civilStartTime: { date: { year: 2026, month: 12, day: 1 }, time: {} }, steps: { countSum: "3822" } },
        { civilStartTime: { date: { year: 2026, month: 11, day: 30 }, time: {} } },
        { civilStartTime: { date: { year: 2026, month: 11, day: 9 }, time: {} }, steps: { countSum: "0" } },
      ],
    });
    expect(rows).toEqual([
      { date: "2026-12-01", steps: 3822 },
      { date: "2026-11-09", steps: 0 },
    ]);
  });
});

describe("sleep nights", () => {
  const session = (over: any) => ({
    sleep: {
      interval: { startTime: "2026-03-03T20:57:30Z", startUtcOffset: "0s", endTime: "2026-03-04T04:41:30Z", endUtcOffset: "0s" },
      metadata: { mainSleep: true },
      summary: {
        minutesInSleepPeriod: "464",
        minutesAsleep: "407",
        minutesAwake: "57",
        stagesSummary: [
          { type: "AWAKE", minutes: "56" },
          { type: "LIGHT", minutes: "198" },
          { type: "DEEP", minutes: "114" },
          { type: "REM", minutes: "94" },
        ],
      },
      ...over,
    },
  });

  it("maps Google's totals to one night on the wake-up date", () => {
    expect(mapSleepNights({ dataPoints: [session({})] })).toEqual([
      {
        date: "2026-03-04",
        total_minutes: 407,
        in_bed_minutes: 464,
        asleep_minutes: 407,
        deep_minutes: 114,
        rem_minutes: 94,
        light_minutes: 198,
        awake_minutes: 57,
        bedtime_at: "2026-03-03T20:57:30.000Z",
        wake_at: "2026-03-04T04:41:30.000Z",
      },
    ]);
  });

  it("files the night under the client's local wake-up date, not the UTC date", () => {
    // Sydney (UTC+11): wakes 06:30 on Dec 2 local, which is still Dec 1 in UTC.
    const [night] = mapSleepNights({
      dataPoints: [
        session({
          interval: { startTime: "2026-12-01T11:30:00Z", startUtcOffset: "39600s", endTime: "2026-12-01T19:30:00Z", endUtcOffset: "39600s" },
        }),
      ],
    });
    expect(night.date).toBe("2026-12-02");
    // Vancouver (UTC-8): wakes 06:00 on Dec 1 local, already 14:00 UTC the same day.
    const [west] = mapSleepNights({
      dataPoints: [
        session({
          interval: { startTime: "2026-12-01T06:00:00Z", startUtcOffset: "-28800s", endTime: "2026-12-01T14:00:00Z", endUtcOffset: "-28800s" },
        }),
      ],
    });
    expect(west.date).toBe("2026-12-01");
  });

  it("keeps the main sleep when a nap ends on the same day", () => {
    const nap = session({
      interval: { startTime: "2026-03-04T13:00:00Z", startUtcOffset: "0s", endTime: "2026-03-04T13:40:00Z", endUtcOffset: "0s" },
      metadata: { mainSleep: false },
      summary: { minutesInSleepPeriod: "40", minutesAsleep: "35", minutesAwake: "5" },
    });
    const nights = mapSleepNights({ dataPoints: [nap, session({})] });
    expect(nights).toHaveLength(1);
    expect(nights[0].total_minutes).toBe(407);
  });

  it("asks for nights by wake-up date, including the last day", () => {
    expect(buildSleepFilter("2026-11-24", "2026-12-01")).toBe(
      'sleep.interval.civil_end_time >= "2026-11-24" AND sleep.interval.civil_end_time < "2026-12-02"',
    );
  });
});
