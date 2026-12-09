import { describe, expect, it } from "vitest";
import type { Meeting } from "../client/types";
import { meetingsFromHorizon } from "./calendarHorizon";

function meeting(id: number, day: string, locationId = 1): Meeting {
  return {
    id,
    name: `Clase ${id}`,
    startsAt: `${day}T08:00:00-06:00`,
    location: { id: locationId, name: `Sede ${locationId}`, slug: `s${locationId}`, brandSlug: "b" },
  };
}
const dayOf = (m: Meeting) => m.startsAt.slice(0, 10);

const horizon = [
  meeting(1, "2026-12-08"),
  meeting(2, "2026-12-09"),
  meeting(3, "2026-12-10"),
  meeting(4, "2026-12-15"),
  meeting(5, "2026-12-09", 2),
];

describe("meetingsFromHorizon", () => {
  const windows = { 1: { from: "2026-12-08", to: "2026-12-17" }, 2: { from: "2026-12-08", to: "2026-12-12" } };

  it("devuelve solo la sede y los dias pedidos cuando el horizonte los cubre", () => {
    const result = meetingsFromHorizon({
      horizonMeetings: horizon,
      windows,
      locationIds: [1],
      fetchRange: { from: "2026-12-08", to: "2026-12-10" },
      dayOf,
    });
    expect(result?.map((m) => m.id)).toEqual([1, 2, 3]);
  });

  it("agrupa varias sedes", () => {
    const result = meetingsFromHorizon({
      horizonMeetings: horizon,
      windows,
      locationIds: [1, 2],
      fetchRange: { from: "2026-12-09", to: "2026-12-11" },
      dayOf,
    });
    expect(result?.map((m) => m.id).sort()).toEqual([2, 3, 5]);
  });

  it("devuelve null si la ventana sobrepasa el horizonte (hay que pedirla al API)", () => {
    expect(
      meetingsFromHorizon({
        horizonMeetings: horizon,
        windows,
        locationIds: [1],
        fetchRange: { from: "2026-12-14", to: "2026-12-20" },
        dayOf,
      }),
    ).toBeNull();
    expect(
      meetingsFromHorizon({
        horizonMeetings: horizon,
        windows,
        locationIds: [1],
        fetchRange: { from: "2026-12-07", to: "2026-12-10" },
        dayOf,
      }),
    ).toBeNull();
  });

  it("devuelve null si alguna sede del grupo no estuvo en el horizonte", () => {
    expect(
      meetingsFromHorizon({
        horizonMeetings: horizon,
        windows,
        locationIds: [1, 99],
        fetchRange: { from: "2026-12-08", to: "2026-12-10" },
        dayOf,
      }),
    ).toBeNull();
    expect(
      meetingsFromHorizon({
        horizonMeetings: horizon,
        windows: undefined,
        locationIds: [1],
        fetchRange: { from: "2026-12-08", to: "2026-12-10" },
        dayOf,
      }),
    ).toBeNull();
  });
});
