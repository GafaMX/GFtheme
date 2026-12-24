import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ensurePreviewUrlsDisabled } from "../scripts/previewUrls.mjs";

function parseJsonc(text: string) {
  const stripped = text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/,\s*([}\]])/g, "$1");
  return JSON.parse(stripped) as {
    preview_urls?: boolean;
    env?: Record<string, { preview_urls?: boolean }>;
  };
}

function flags(text: string) {
  const config = parseJsonc(text);
  return {
    top: config.preview_urls,
    staging: config.env?.staging?.preview_urls,
    production: config.env?.production?.preview_urls,
  };
}

describe("wrangler.jsonc preview_urls", () => {
  const configPath = join(dirname(fileURLToPath(import.meta.url)), "..", "wrangler.jsonc");
  const source = readFileSync(configPath, "utf8");

  it("disables Version URLs at top level and in every named env", () => {
    expect(flags(source)).toEqual({ top: false, staging: false, production: false });
  });

  it("is a no-op when the committed config already has preview_urls false", () => {
    expect(ensurePreviewUrlsDisabled(source)).toBe(source);
  });

  it("reinserts preview_urls after deploy.mjs D1 id rewrite and route strip", () => {
    let config = source.replace(/"preview_urls"\s*:\s*(true|false),?\n/g, "");
    expect(flags(config).top).toBeUndefined();

    const envName = "production";
    const dbName = "sdk-hub";
    const envBlock = new RegExp(
      `("${envName}"\\s*:\\s*\\{[\\s\\S]*?"database_name":\\s*"${dbName}"[\\s\\S]*?"database_id":\\s*")[^"]+(")`,
    );
    config = config.replace(envBlock, `$1rewritten-database-id$2`);
    config = config.replace(
      new RegExp(`("${envName}"\\s*:\\s*\\{[\\s\\S]*?)\\s*"routes":\\s*\\[[^\\]]*\\],?`),
      "$1",
    );
    config = ensurePreviewUrlsDisabled(config);

    const parsed = flags(config);
    expect(parsed).toEqual({ top: false, staging: false, production: false });
    expect(config).toContain("rewritten-database-id");
    expect(config).not.toMatch(/"pattern": "hub\.buq\.partners"/);
  });

  it("forces preview_urls true back to false", () => {
    const flipped = source.replace(/"preview_urls": false/g, '"preview_urls": true');
    expect(flags(flipped)).toEqual({ top: true, staging: true, production: true });
    expect(flags(ensurePreviewUrlsDisabled(flipped))).toEqual({
      top: false,
      staging: false,
      production: false,
    });
  });
});

