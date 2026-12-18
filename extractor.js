// Injected into the page by popup.js. Runs in the page, returns a plain object.
// Ported from extract_hash.py (HASH_RE, valid_hash, group_hashes).
(() => {
  const HASH_RE = /(?<![A-Za-z0-9])(?:[a-fA-F0-9]{64}|[a-fA-F0-9]{40}|[a-fA-F0-9]{32})(?![A-Za-z0-9])/g;
  const URL_RE = /https?:\/\/[^\s"'<>\\^`{|}]+/gi;

  function validHash(h) {
    h = h.toLowerCase();
    if (/^\d+$/.test(h)) return false;          // pure numbers are not hashes
    if (new Set(h).size < 4) return false;      // 0000..., aaaa...
    return true;
  }

  function classify(h) {
    return { 32: "MD5", 40: "SHA1", 64: "SHA256" }[h.length];
  }

  // Visible text of the whole page (innerText skips scripts, styles, hidden nodes)
  // plus textContent so collapsed / off-screen sections are also covered.
  function pageText() {
    const parts = [document.body ? document.body.innerText : ""];
    if (document.body) {
      const clone = document.body.cloneNode(true);
      clone.querySelectorAll("script, style, noscript, template").forEach(n => n.remove());
      parts.push(clone.textContent || "");
    }
    return parts.join("\n");
  }

  const text = pageText();

  // ---- hashes ----
  const found = new Set();
  for (const m of text.matchAll(HASH_RE)) {
    if (validHash(m[0])) found.add(m[0].toLowerCase());
  }
  const groups = { MD5: [], SHA1: [], SHA256: [] };
  [...found].sort().forEach(h => groups[classify(h)].push(h));

  // ---- links (all http/https; the popup decides which are external) ----
  const links = new Set();
  document.querySelectorAll("a[href]").forEach(a => {
    try {
      const u = new URL(a.href, location.href);
      if (u.protocol === "http:" || u.protocol === "https:") links.add(u.href);
    } catch (e) { /* ignore bad hrefs */ }
  });
  // URLs written as plain text (e.g. in code blocks or tables)
  for (const m of text.matchAll(URL_RE)) {
    const clean = m[0].replace(/[.,;:!?)\]]+$/, "");
    try {
      const u = new URL(clean);
      links.add(u.href);
    } catch (e) { /* ignore */ }
  }

  return {
    url: location.href,
    host: location.hostname,
    title: document.title,
    groups,
    total: found.size,
    links: [...links]
  };
})();
