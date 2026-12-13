import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { CustomFieldInput } from "./CustomFieldInput";
import { DateField } from "./DateField";
import { formatFieldDate, resolveFieldLanguage } from "./fieldCopy";
import { createGafaSdk, type GafaSdk } from "../runtime";
import { createMockGafaClient } from "../client/gafaClient";
import type { CustomField, GafaClient, Meeting } from "../client/types";
import { toIsoDate } from "./calendarRange";

const selectField = {
  id: 11,
  name: "How did you hear about us",
  type: "select",
  required: false,
  options: [{ id: 1, name: "Instagram" }],
} as CustomField;

const birthField = { id: 12, name: "Birthday", type: "date", required: true, options: [] } as unknown as CustomField;

describe("campos de registro en ES, EN y FR", () => {
  afterEach(() => cleanup());

  it.each([
    ["es", "Selecciona una opción", "Elegir fecha"],
    ["en", "Select an option", "Choose a date"],
    ["fr", "Sélectionnez une option", "Choisir une date"],
  ])("%s: placeholder del select y del campo de fecha", (language, select, pick) => {
    render(
      <>
        <CustomFieldInput field={selectField} name="cf-1" value="" onChange={() => undefined} language={language} />
        <CustomFieldInput field={birthField} name="cf-2" value="" onChange={() => undefined} language={language} />
      </>,
    );
    expect(screen.getByRole("option", { name: select })).toBeTruthy();
    expect(screen.getByText(pick)).toBeTruthy();
  });

  it("sin idioma cae a español", () => {
    render(<CustomFieldInput field={selectField} name="cf-1" value="" onChange={() => undefined} />);
    expect(screen.getByRole("option", { name: "Selecciona una opción" })).toBeTruthy();
  });

  it("la fecha elegida sigue el locale y, si falta, el idioma", () => {
    const { rerender } = render(<DateField label="Birthday" value="1990-03-07" onChange={() => undefined} language="en" />);
    expect(screen.getByText("March 7, 1990")).toBeTruthy();
    rerender(<DateField label="Anniversaire" value="1990-03-07" onChange={() => undefined} language="fr" />);
    expect(screen.getByText("7 mars 1990")).toBeTruthy();
    rerender(<DateField label="Cumpleaños" value="1990-03-07" onChange={() => undefined} language="es" locale="es-GT" />);
    expect(screen.getByText("7 de marzo de 1990")).toBeTruthy();
  });

  it("resuelve idioma y locale con la regla del SDK", () => {
    expect(resolveFieldLanguage("es").locale).toBe("es-MX");
    expect(resolveFieldLanguage("es", "es-GT").locale).toBe("es-GT");
    expect(resolveFieldLanguage("en-US").lang).toBe("en");
    expect(formatFieldDate("2026-12-13", "en")).toBe("December 13, 2026");
    expect(formatFieldDate("no-es-fecha", "es-MX")).toBe("no-es-fecha");
  });
});

describe("hora del calendario", () => {
  let sdk: GafaSdk | null = null;
  afterEach(() => {
    sdk?.unmountAll();
    sdk = null;
    document.body.innerHTML = "";
  });

  it.each([
    ["en", "7:00 AM", "07:00 AM"],
    ["fr", "07:00", ""],
  ])("%s muestra %s", async (language, expected, absent) => {
    const iso = toIsoDate(new Date());
    const meeting: Meeting = {
      id: 1,
      name: "Ride",
      startsAt: iso + "T07:00:00-06:00",
      timezone: "America/Mexico_City",
      passed: false,
      brandSlug: "bikla",
      availability: "available",
      available: 6,
      capacity: 12,
      location: { id: 355, name: "Centro", slug: "centro", brandSlug: "bikla", calendarDays: 9 },
      service: { id: 1, name: "Ride" },
    };
    const client: GafaClient = {
      ...createMockGafaClient(),
      listBrands: async () => [{ id: 1, name: "Bikla", slug: "bikla", timeZone: "America/Mexico_City" }],
      listLocations: async () => [{ id: 355, name: "Centro", slug: "centro", brandSlug: "bikla", calendarDays: 9 }],
      listMeetings: async () => [meeting],
    };
    sdk = createGafaSdk({ apiBaseUrl: "https://example.gafa.fit", companyId: 80, publicClientId: "demo", language }, { client });
    const root = document.createElement("div");
    document.body.appendChild(root);
    sdk.mountCalendar(root, { view: "day", allowViewChange: false });
    await waitFor(() => expect(root.textContent).toContain(expected));
    if (absent) expect(root.textContent).not.toContain(absent);
  });
});
