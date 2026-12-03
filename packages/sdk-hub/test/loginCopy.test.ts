import { describe, expect, it } from "vitest";
import { resolveLoginCopy } from "../public/loginCopy.js?v=hub-login-1";

describe("Hub login copy", () => {
  it.each([
    [["es-MX"], "es", "Llave de operación", "Entrar"],
    [["en-GB"], "en", "Operation key", "Sign in"],
    [["de-DE", "fr-CA"], "fr", "Clé d’opération", "Se connecter"],
    [["de-DE"], "es", "Llave de operación", "Entrar"],
  ] as const)("uses the first supported browser language from %j", (languages, lang, label, submit) => {
    expect(resolveLoginCopy(languages)).toMatchObject({ lang, label, submit });
  });
});
