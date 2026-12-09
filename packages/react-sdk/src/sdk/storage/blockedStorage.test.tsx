import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { GafaSdk } from "../runtime";

let sdk: GafaSdk | undefined;

afterEach(() => {
  act(() => sdk?.unmountAll());
  sdk = undefined;
  cleanup();
  vi.restoreAllMocks();
  delete window.GafaThemeSDK;
  delete window.GafaSdk;
  delete window.GafaSdkReady;
  document.body.innerHTML = "";
});

it.each(["throwing", "null"] as const)("%s storage lets the SDK import and mount a calendar", async (mode) => {
  vi.resetModules();
  for (const kind of ["localStorage", "sessionStorage"] as const) {
    vi.spyOn(window, kind, "get").mockImplementation(() => {
      if (mode === "throwing") throw new DOMException("The operation is insecure", "SecurityError");
      return null as unknown as Storage;
    });
  }

  await expect(import("../images/ImagesProvider")).resolves.toHaveProperty("ImagesProvider");
  await expect(import("../index")).resolves.toHaveProperty("createGafaSdk");
  const { bootGafaSdkFromDom } = await import("../embed");
  document.body.innerHTML = `
    <script type="application/json" data-gf-options>{"COMPANY_ID": 1, "ANALYTICS": false, "language": "en"}</script>
    <div data-gf-theme="meetings-calendar"></div>
  `;
  act(() => {
    sdk = bootGafaSdkFromDom(document, window, { useMockClient: true });
  });
  expect(window.GafaThemeSDK).toBe(sdk);
  await waitFor(() => expect(document.querySelector(".gafa-calendar-toolbar")).not.toBeNull());
  expect(screen.getByRole("region", { name: "Open in your browser" })).toBeDefined();

  const { ThemeProvider, ColorSchemeToggle, useGafaTheme } = await import("../theme/theme");
  function Preference() {
    return <output>{useGafaTheme().preference}</output>;
  }
  const theme = { colorScheme: "light", allowUserColorScheme: true } as const;
  const first = render(
    <ThemeProvider storageScope="blocked-theme" theme={theme}>
      <ColorSchemeToggle />
      <Preference />
    </ThemeProvider>,
  );
  expect(within(first.container).getByRole("status").textContent).toBe("light");
  fireEvent.click(within(first.container).getByRole("button"));
  expect(within(first.container).getByRole("status").textContent).toBe("dark");
  first.unmount();

  const second = render(<ThemeProvider storageScope="blocked-theme" theme={theme}><Preference /></ThemeProvider>);
  expect(within(second.container).getByRole("status").textContent).toBe("dark");

  const { readStoredToken, writeStoredToken, clearStoredToken, subscribeToAuthChanges } =
    await import("../client/tokenStorage");
  const onAuthChange = vi.fn();
  const unsubscribe = subscribeToAuthChanges(onAuthChange);
  try {
    writeStoredToken("test-token");
    expect(readStoredToken()).toBe("test-token");
    clearStoredToken();
    expect(readStoredToken()).toBeNull();
    expect(onAuthChange).toHaveBeenCalledTimes(2);
  } finally {
    unsubscribe();
  }
});
