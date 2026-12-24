/**
 * Surgical wrangler.jsonc rewrites (D1 id, dropping a failed custom-domain
 * route) must never omit Version URL disablement. If preview_urls is missing
 * after a rewrite, put it back; if it is true, force false.
 */
export function ensurePreviewUrlsDisabled(text) {
  const envKey = text.search(/\n  "env"\s*:/);
  if (envKey < 0) throw new Error("Could not find top-level env in wrangler.jsonc");
  const head = upsertPreviewUrls(text.slice(0, envKey), "  ", /("compatibility_flags"\s*:\s*\[[^\]]*\])/);
  let next = head + text.slice(envKey);
  next = upsertEnvPreviewUrls(next, "staging");
  next = upsertEnvPreviewUrls(next, "production");
  return next;
}

function upsertPreviewUrls(block, indent, insertAfter) {
  if (/"preview_urls"\s*:/.test(block)) {
    return block.replace(/"preview_urls"\s*:\s*(true|false)/, '"preview_urls": false');
  }
  if (!insertAfter.test(block)) {
    throw new Error("Could not find insertion point for preview_urls in wrangler.jsonc");
  }
  return block.replace(insertAfter, `$1,\n${indent}"preview_urls": false`);
}

function upsertEnvPreviewUrls(text, name) {
  const re = new RegExp(`("${name}"\\s*:\\s*\\{)([\\s\\S]*?)(\\n    \\})`);
  if (!re.test(text)) throw new Error(`Could not find env.${name} in wrangler.jsonc`);
  return text.replace(re, (_, open, body, close) => {
    const updated = upsertPreviewUrls(body, "      ", /("workers_dev"\s*:\s*(?:true|false))/);
    return open + updated + close;
  });
}
