/**
 * Official-geometry platform vector marks (aligned with WorldPlatformIcon.tsx),
 * monochrome UI icons, and reusable `/api/world/avatar` image + fallback rendering.
 */
import { esc } from "./render.js";

export const ICO = {
  hash: '<svg class="nav-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></svg>',
  thread: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
  doc: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  spark: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  arrow: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/></svg>',
  check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  bot: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="12" rx="3"/><path d="M12 2v6"/><circle cx="9" cy="14" r="1.2" fill="currentColor"/><circle cx="15" cy="14" r="1.2" fill="currentColor"/></svg>',
  send: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>',
};

const PLATFORM_BRANDS = {
  qq: {
    viewBox: "0 0 24 24",
    body: '<path fill="#1EBAFC" d="M21.395 15.035a40 40 0 0 0-.803-2.264l-1.079-2.695c.001-.032.014-.562.014-.836C19.526 4.632 17.351 0 12 0S4.474 4.632 4.474 9.241c0 .274.013.804.014.836l-1.08 2.695a39 39 0 0 0-.802 2.264c-1.021 3.283-.69 4.643-.438 4.673.54.065 2.103-2.472 2.103-2.472 0 1.469.756 3.387 2.394 4.771-.612.188-1.363.479-1.845.835-.434.32-.379.646-.301.778.343.578 5.883.369 7.482.189 1.6.18 7.14.389 7.483-.189.078-.132.132-.458-.301-.778-.483-.356-1.233-.646-1.846-.836 1.637-1.384 2.393-3.302 2.393-4.771 0 0 1.563 2.537 2.103 2.472.251-.03.581-1.39-.438-4.673z"/>',
  },
  feishu: {
    viewBox: "0 0 16 16",
    body: '<path fill="#00D6B9" d="M8.56 8.26L9.81 7.03c.3-.29.66-.56 1.07-.77.22-.11.46-.21.7-.29-.27-1.07-.77-2.06-1.46-2.92-.13-.17-.34-.26-.55-.26H3.95c-.06 0-.11.05-.11.11 0 .03.02.06.04.08 1.92 1.41 3.52 3.22 4.67 5.3z"/><path fill="#3370FF" d="M6.32 13.22c2.91 0 5.44-1.6 6.76-3.97l.14-.26c-.28.53-.69.96-1.22 1.27-.58.33-1.25.44-1.91.35-.73-.1-1.56-.37-2.48-.76l-1.08-.49c-1.73-.86-3.29-2.02-4.61-3.43-.04-.04-.11-.04-.15 0-.02.02-.03.05-.03.08v5.37c0 .23.12.45.31.58 1.26.85 2.75 1.29 4.27 1.29z"/><path fill="#133C9A" d="M14.87 6.22c-.98-.48-2.1-.58-3.16-.29-.52.14-1.01.36-1.46.65-.22.14-.42.31-.61.49L8.51 8.31c-.48.44-1.03.84-1.66 1.18l.75.34c.84.36 1.62.62 2.34.76.76.14 1.54.03 2.21-.38.45-.27.83-.69 1.07-1.22l.75-1.5c.22-.48.52-.91.9-1.27z"/>',
  },
  telegram: {
    viewBox: "0 0 256 256",
    body: '<circle cx="128" cy="128" r="128" fill="#229ED9"/><path fill="#FFFFFF" d="M57.94 126.65q55.98-24.38 74.64-32.15c35.56-14.79 42.94-17.35 47.76-17.44 1.06-.02 3.42.25 4.96 1.49 1.28 1.05 1.64 2.47 1.82 3.47.16 1 .38 3.27.2 5.04-1.92 20.24-10.26 69.36-14.5 92.03-1.78 9.59-5.32 12.81-8.74 13.12-7.44.68-13.08-4.91-20.28-9.63-11.26-7.39-17.62-11.98-28.56-19.19-12.64-8.33-4.44-12.91 2.76-20.39 1.88-1.96 34.64-31.75 35.26-34.45.08-.34.16-1.6-.6-2.26-.74-.67-1.84-.44-2.64-.26-1.14.26-19.12 12.15-54 35.69-5.1 3.51-9.72 5.22-13.88 5.13-4.56-.1-13.36-2.58-19.9-4.71-8-2.61-14.38-3.98-13.82-8.41.28-2.3 3.46-4.66 9.52-7.07z"/>',
  },
  discord: {
    viewBox: "0 0 256 256",
    body: '<g transform="translate(0 28)"><path fill="#5865F2" d="M216.86 16.6A208.5 208.5 0 0 0 164.04 0c-2.28 4.11-4.93 9.65-6.77 14.05q-29.54-4.44-58.53 0C96.91 9.65 94.19 4.11 91.89 0a207.8 207.8 0 0 0-52.86 16.64C5.62 67.15-3.44 116.4 1.09 164.96c22.17 16.56 43.65 26.61 64.78 33.19A161 161 0 0 0 79.74 175.3a136.4 136.4 0 0 1-21.85-10.63 109 109 0 0 0 5.36-4.24c42.12 19.7 87.89 19.7 129.51 0a132 132 0 0 0 5.36 4.24 136 136 0 0 1-21.89 10.65c4.01 8.02 8.64 15.67 13.87 22.85 21.14-6.58 42.65-16.64 64.82-33.21 5.32-56.29-9.08-105.09-38.06-148.36zM85.47 135.1c-12.65 0-23.02-11.81-23.02-26.18s10.15-26.2 23.02-26.2 23.24 11.8 23.02 26.2c.02 14.38-10.15 26.18-23.02 26.18zm85.05 0c-12.65 0-23.01-11.81-23.01-26.18s10.15-26.2 23.01-26.2c12.87 0 23.24 11.8 23.02 26.2 0 14.38-10.15 26.18-23.02 26.18z"/></g>',
  },
  github: {
    viewBox: "0 0 24 24",
    body: '<path fill="currentColor" d="M12 2A10 10 0 0 0 2 12c0 4.42 2.87 8.17 6.84 9.5.5.08.66-.23.66-.5v-1.69c-2.77.6-3.36-1.34-3.36-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.87 1.52 2.34 1.07 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.92 0-1.11.38-2 1.03-2.71-.1-.25-.45-1.29.1-2.64 0 0 .84-.27 2.75 1.02.79-.22 1.65-.33 2.5-.33s1.71.11 2.5.33c1.91-1.29 2.75-1.02 2.75-1.02.55 1.35.2 2.39.1 2.64.65.71 1.03 1.6 1.03 2.71 0 3.82-2.34 4.66-4.57 4.91.36.31.69.92.69 1.85V21c0 .27.16.59.67.5C19.14 20.16 22 16.42 22 12A10 10 0 0 0 12 2z"/>',
  },
  wechat: {
    viewBox: "0 0 24 24",
    body: '<path fill="#07C160" d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.33.33 0 0 0 .167-.054l1.903-1.114a.86.86 0 0 1 .717-.098 10.2 10.2 0 0 0 2.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348M5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178 1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18m5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.72.72 0 0 1 .598.082l1.584.926a.3.3 0 0 0 .14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.327-1.233a.6.6 0 0 1-.023-.156.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.088V8.89c-.135-.01-.27-.027-.407-.03zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982z"/>',
  },
};

export function platformIconSvg(platform, size = 15) {
  const brand = PLATFORM_BRANDS[platform] || PLATFORM_BRANDS.telegram;
  return `<svg class="pf-svg" width="${size}" height="${size}" viewBox="${brand.viewBox}" fill="none" aria-hidden="true">${brand.body}</svg>`;
}

const AVATAR_TONES = [
  ["#e8f1fb", "#25578f"],
  ["#ebf6ee", "#24643b"],
  ["#f6efe6", "#7a4e1d"],
  ["#f3ebf8", "#5f3280"],
  ["#e8f5f5", "#1c6266"],
  ["#faecee", "#873241"],
];

function hashSeed(text) {
  let h = 0;
  const s = String(text || "?");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function monogramChar(name) {
  const cleaned = String(name || "").replace(/^[@#\s]+/, "").trim();
  return cleaned ? Array.from(cleaned)[0].toUpperCase() : "?";
}

export function extractScopeChatId(scopeKey) {
  const parts = String(scopeKey || "").split("/");
  if (parts[0] === "github") {
    return parts[3] && parts[4] ? `${parts[3]}/${parts[4]}` : parts[3] || "";
  }
  return parts[3] || "";
}

export const failedAvatarUrls = new Set();

let avatarRevision = 2;

export function bumpAvatarRevision() {
  avatarRevision += 1;
  failedAvatarUrls.clear();
}

export function buildWorldAvatarUrl({ platform, botId, kind, targetId, scopeKey }) {
  if (!platform || !botId) return "";
  const qs = new URLSearchParams({ platform, botId, kind });
  if (targetId) qs.set("targetId", String(targetId));
  if (scopeKey) qs.set("scopeKey", String(scopeKey));
  qs.set("v", String(avatarRevision));
  if (avatarRevision > 2) qs.set("refresh", "1");
  return `/api/world/avatar?${qs.toString()}`;
}

/**
 * Renders a real platform avatar via `/api/world/avatar` with an instant,
 * zero-layout-shift fallback underneath (official platform icon or soft monogram).
 */
export function renderAvatar({
  platform,
  botId,
  kind,
  targetId,
  scopeKey,
  label = "",
  size = 24,
  isBot = false,
  showBadge = false,
}) {
  const url =
    platform && botId && (kind === "bot" || targetId)
      ? buildWorldAvatarUrl({ platform, botId, kind, targetId, scopeKey })
      : "";
  const shapeClass = kind === "chat" ? "av-square" : "av-circle";
  const tone = AVATAR_TONES[hashSeed(label || targetId || platform) % AVATAR_TONES.length];
  const fallbackHtml =
    kind === "chat" && platform
      ? `<span class="av-fallback av-pf">${platformIconSvg(platform, Math.max(12, Math.round(size * 0.68)))}</span>`
      : isBot
        ? `<span class="av-fallback av-bot">${platform ? platformIconSvg(platform, Math.max(12, Math.round(size * 0.62))) : ICO.bot}</span>`
        : `<span class="av-fallback av-mono" style="background:${tone[0]};color:${tone[1]}">${esc(monogramChar(label))}</span>`;

  const imgHtml =
    url && !failedAvatarUrls.has(url)
      ? `<img class="av-img" src="${esc(url)}" alt="${esc(label)}" loading="lazy" data-avatar-url="${esc(url)}" />`
      : "";
  const badgeHtml =
    showBadge && platform
      ? `<span class="av-badge">${platformIconSvg(platform, Math.max(9, Math.round(size * 0.46)))}</span>`
      : "";

  return `<span class="av-wrap ${shapeClass}" style="width:${size}px;height:${size}px" title="${esc(label)}">${fallbackHtml}${imgHtml}${badgeHtml}</span>`;
}
