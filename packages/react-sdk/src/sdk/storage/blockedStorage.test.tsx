import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const securityError = () => {
  throw new DOMException("The operation is insecure", "SecurityError");
};

describe.each([
  { name: "throwing accessors", read: securityError },
  { name: "null storage objects", read: () => null as unknown as Storage },
])("SDK with $name", ({ read }) => {
  beforeEach(() => {
    vi.resetModules();
    vi.spyOn(window, "localStorage", "get").mockImplementation(read);
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(read);
  });

  afterEach(async () => {
    await act(() => window.GafaThemeSDK?.unmountAll());
    delete window.GafaThemeSDK;
    delete window.GafaSdk;
    delete window.GafaSdkReady;
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("imports ImagesProvider without touching session storage, then mounts the calendar", async () => {
    const readSessionStorage = vi.mocked(Object.getOwnPropertyDescriptor(window, "sessionStorage")!.get!);
    await expect(import("../images/ImagesProvider")).resolves.toHaveProperty("ImagesProvider");
    expect(readSessionStorage).not.toHaveBeenCalled();
    await expect(import("../index")).resolves.toHaveProperty("createGafaSdk");
    const { bootGafaSdkFromDom } = await import("../embed");

    // Blocked storage alone should show the banner, independent of UA detection.
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 Version/18.0 Safari/605.1.15");
    document.body.innerHTML = `
      <script data-gf-options type="application/json">
        {"COMPANY_ID":80,"API_CLIENT":"demo-client","ANALYTICS":false,"language":"en-US"}
      </script>
      <section data-gafa-v2="meetings-calendar"></section>
    `;
    await act(() => {
      bootGafaSdkFromDom(document, window, { useMockClient: true });
    });

    const calendar = document.querySelector<HTMLElement>('[data-gafa-v2="meetings-calendar"]')!;
    expect(window.GafaThemeSDK?.mount).toBeTypeOf("function");
    expect(calendar.getAttribute("data-gafa-sdk-root")).toBe("1");
    await waitFor(() => {
      expect(calendar.querySelector(".gafa-meeting-name")?.textContent).toMatch(/Training|Wellness/);
    });
    expect(screen.getByRole("region", { name: "Open in your browser" })).toBeTruthy();
  });

  it("keeps the theme preference across provider mounts", async () => {
    const { ColorSchemeToggle, ThemeProvider, useGafaTheme } = await import("../theme/theme");
    function Preference() {
      return <span>{useGafaTheme().preference}</span>;
    }
    const theme = { colorScheme: "light" as const, allowUserColorScheme: true };
    const view = render(
      <ThemeProvider theme={theme} storageScope="blocked-storage-test">
        <Preference />
        <ColorSchemeToggle />
      </ThemeProvider>,
    );

    expect(screen.getByText("light")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cambiar a tema oscuro" }));
    view.unmount();
    render(
      <ThemeProvider theme={theme} storageScope="blocked-storage-test">
        <Preference />
      </ThemeProvider>,
    );
    expect(screen.getByText("dark")).toBeTruthy();
  });

  it("reads, writes and clears tokens in memory, with legacy sync and auth events", async () => {
    const { configureTokenStorage, readStoredToken, writeStoredToken, clearStoredToken, subscribeToAuthChanges } =
      await import("../client/tokenStorage");
    const legacy = { setAutorization: vi.fn(), logout: vi.fn() };
    vi.stubGlobal("GafaFitSDK", legacy);
    const changed = vi.fn();
    const unsubscribe = subscribeToAuthChanges(changed);

    try {
      configureTokenStorage("https://buq.partners");
      expect(readStoredToken()).toBeNull();
      writeStoredToken("production-token");
      expect(readStoredToken()).toBe("production-token");
      expect(legacy.setAutorization).toHaveBeenCalledWith("production-token");

      configureTokenStorage("https://staging.example");
      expect(readStoredToken()).toBeNull();
      writeStoredToken("staging-token");
      expect(readStoredToken()).toBe("staging-token");
      expect(legacy.setAutorization).toHaveBeenCalledTimes(1);

      configureTokenStorage("https://buq.partners");
      expect(readStoredToken()).toBe("production-token");
      clearStoredToken();
      expect(readStoredToken()).toBeNull();
      expect(legacy.logout).toHaveBeenCalledOnce();
      expect(changed).toHaveBeenCalledTimes(3);
    } finally {
      unsubscribe();
    }
  });
});
