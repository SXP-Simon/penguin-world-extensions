/**
 * Safe zero-dependency Markdown renderer (XSS-escaped) + `[#seq]` message anchor links.
 */
export function esc(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function fmtTime(isoOrMs) {
  if (!isoOrMs) return "";
  const d = typeof isoOrMs === "number" ? new Date(isoOrMs) : new Date(String(isoOrMs));
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function platformShort(pf) {
  const map = { qq: "QQ", feishu: "飞书", github: "GH", discord: "DC", telegram: "TG", wechat: "微信" };
  return map[pf] || String(pf || "IM").toUpperCase();
}

function renderInline(line) {
  let out = esc(line);
  // Inline code
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  // Bold
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  // Clickable [#seq] anchors (e.g. [#1810])
  out = out.replace(
    /\[#([A-Za-z0-9_-]+)\]/g,
    '<button type="button" class="anchor-link" data-jump-seq="$1">#$1</button>',
  );
  return out;
}

export function renderMarkdown(raw) {
  const src = String(raw || "").replace(/\r\n?/g, "\n");
  const lines = src.split("\n");
  const parts = [];
  let inCode = false;
  let codeBuf = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      parts.push("</ul>");
      inList = false;
    }
  };

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      closeList();
      if (!inCode) {
        inCode = true;
        codeBuf = [];
      } else {
        inCode = false;
        parts.push(`<pre><code>${esc(codeBuf.join("\n"))}</code></pre>`);
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }
    const hMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      closeList();
      const lvl = hMatch[1].length;
      parts.push(`<h${lvl}>${renderInline(hMatch[2])}</h${lvl}>`);
      continue;
    }
    const liMatch = /^(?:[-*]|\d+\.)\s+(.+)$/.exec(trimmed);
    if (liMatch) {
      if (!inList) {
        parts.push("<ul>");
        inList = true;
      }
      parts.push(`<li>${renderInline(liMatch[1])}</li>`);
      continue;
    }
    closeList();
    parts.push(`<p>${renderInline(trimmed)}</p>`);
  }
  closeList();
  if (inCode) {
    parts.push(`<pre><code>${esc(codeBuf.join("\n"))}</code></pre>`);
  }
  return parts.join("");
}
