import { esc, fmtTime, platformShort, renderMarkdown } from "./render.js";
import {
  ICO,
  bumpAvatarRevision,
  extractScopeChatId,
  failedAvatarUrls,
  platformIconSvg,
  renderAvatar,
} from "./icons.js";

const $ = (id) => document.getElementById(id);
const READ_CURSOR_KEY = "world_board_read_cursors_v1";

function loadReadCursors() {
  try {
    const raw = window.localStorage.getItem(READ_CURSOR_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveReadCursors(map) {
  try {
    window.localStorage.setItem(READ_CURSOR_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota issues
  }
}

const store = {
  board: { channels: [], threads: [], summaries: [], tasks: [] },
  world: {
    bots: [],
    scopes: [],
    approvals: [],
    questions: [],
    workers: [],
    messagesByScope: new Map(),
  },
  readCursors: loadReadCursors(),
  platformFilter: "all",
  scopeSearch: "",
  showAllScopes: false,
  activeView: { kind: "home", id: "home" }, // home | channel | world_scope | tasks | saved
  detail: {
    open: false,
    wide: false,
    tab: "thread", // thread | preview | summary
    threadId: null,
    artifact: null,
    summaryId: null,
  },
  summaryPendingTarget: null,
  highlightSeq: null,
  showArtifactForm: false,
};

async function wbApi(path, body) {
  const res = await fetch(
    "../api" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const text = await res.text();
  let data = {};
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`服务响应异常 (HTTP ${res.status})`);
  }
  if (!res.ok) throw new Error(data.error?.message || data.error || `HTTP ${res.status}`);
  return data;
}

async function worldApi(path, body) {
  const res = await fetch(
    "/api/world" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const text = await res.text();
  let data = {};
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`World 接口响应异常 (HTTP ${res.status})`);
  }
  if (!res.ok) throw new Error(data.error?.message || data.error || `World HTTP ${res.status}`);
  return data;
}

function showError(msg) {
  const el = $("banner-error");
  if (!msg) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  el.textContent = msg;
  el.hidden = false;
}

function scopeDisplayName(scope) {
  if (!scope) return "";
  const base = scope.chatLabel || scope.scopeKey;
  return scope.topicLabel ? `${base} / ${scope.topicLabel}` : base;
}

function scopeHistoryCount(scope) {
  return Number(scope?.capabilities?.localHistoryCount || 0);
}

function scopeLatestSeq(scope) {
  const cached = store.world.messagesByScope.get(scope.scopeKey);
  if (cached && typeof cached.latestSeq === "number" && cached.latestSeq > 0) {
    return cached.latestSeq;
  }
  return scopeHistoryCount(scope);
}

function isScopeUnread(scope) {
  const count = scopeLatestSeq(scope);
  if (count <= 0) return false;
  const seen = Number(store.readCursors[scope.scopeKey] || 0);
  return seen > 0 ? count > seen : count > 0;
}

function markScopeRead(scopeKey, seq) {
  const prev = Number(store.readCursors[scopeKey] || 0);
  const next = Math.max(prev, Number(seq || 0));
  if (next > prev) {
    store.readCursors[scopeKey] = next;
    saveReadCursors(store.readCursors);
  }
}

function markAllScopesRead() {
  let changed = false;
  for (const s of store.world.scopes) {
    const seq = scopeLatestSeq(s);
    if (seq > Number(store.readCursors[s.scopeKey] || 0)) {
      store.readCursors[s.scopeKey] = seq;
      changed = true;
    }
  }
  if (changed) saveReadCursors(store.readCursors);
}

function scopeModeLabel(scope) {
  if (!scope?.capabilities) return "";
  if (scope.capabilities.observeAll) return "全量";
  if (scope.capabilities.mentionOnly) return "仅 @";
  return "";
}

function pendingTasksCount() {
  return (
    store.board.tasks.filter((t) => t.status === "pending").length +
    store.world.approvals.length +
    store.world.questions.length
  );
}

async function loadBoardState() {
  store.board = await wbApi("/state");
}

async function loadWorldOverview() {
  try {
    const [ov, apr, qs, wrk] = await Promise.all([
      worldApi("/overview"),
      worldApi("/approvals?status=pending").catch(() => ({ approvals: [] })),
      worldApi("/runtime/questions?status=pending").catch(() => ({ questions: [] })),
      worldApi("/runtime/workers").catch(() => ({ workers: [] })),
    ]);
    store.world.bots = Array.isArray(ov.bots) ? ov.bots : [];
    const rawScopes = Array.isArray(ov.scopes) ? ov.scopes : [];
    store.world.scopes = [...rawScopes].sort((a, b) => {
      const ua = isScopeUnread(a) ? 1 : 0;
      const ub = isScopeUnread(b) ? 1 : 0;
      if (ub !== ua) return ub - ua;
      const ca = scopeHistoryCount(a);
      const cb = scopeHistoryCount(b);
      if (cb !== ca) return cb - ca;
      const ba = Array.isArray(a.boundSessionIds) ? a.boundSessionIds.length : 0;
      const bb = Array.isArray(b.boundSessionIds) ? b.boundSessionIds.length : 0;
      return bb - ba;
    });
    store.world.approvals = Array.isArray(apr.approvals) ? apr.approvals : [];
    store.world.questions = Array.isArray(qs.questions) ? qs.questions : [];
    store.world.workers = Array.isArray(wrk.workers) ? wrk.workers : [];
    const online = store.world.bots.filter((b) => b.state === "connected").length;
    const total = store.world.bots.length;
    $("live-dot").classList.toggle("online", online > 0);
    $("world-status-text").textContent =
      online > 0
        ? `已实时连通 ${online} 个外部平台`
        : total > 0
          ? "外部平台暂未在线"
          : "尚未接入外部平台";
  } catch {
    $("live-dot").classList.remove("online");
    $("world-status-text").textContent = "本地独立模式（未检测到 World 插件）";
  }
}

async function loadScopeMessages(scopeKey) {
  const res = await worldApi(`/messages?scopeKey=${encodeURIComponent(scopeKey)}&limit=40`);
  store.world.messagesByScope.set(scopeKey, res);
  const scope = store.world.scopes.find((s) => s.scopeKey === scopeKey);
  const latest = Number(res.latestSeq || scopeHistoryCount(scope) || 0);
  if (latest > 0) markScopeRead(scopeKey, latest);
  return res;
}

async function refreshAll() {
  showError("");
  try {
    await Promise.all([loadBoardState(), loadWorldOverview()]);
    if (store.activeView.kind === "world_scope") {
      await loadScopeMessages(store.activeView.id).catch(() => {});
    }
    renderAll();
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  }
}

function renderSidebar() {
  const tasksCount = pendingTasksCount();
  $("badge-tasks").textContent = String(tasksCount);
  $("badge-tasks").hidden = tasksCount === 0;

  const savedCount = store.board.threads.filter((t) => t.pinned).length;
  $("badge-saved").textContent = String(savedCount);
  $("badge-saved").hidden = savedCount === 0;

  $("nav-home").classList.toggle("active", store.activeView.kind === "home");
  $("nav-tasks").classList.toggle("active", store.activeView.kind === "tasks");
  $("nav-saved").classList.toggle("active", store.activeView.kind === "saved");

  $("channel-list").innerHTML = store.board.channels
    .map((ch) => {
      const active = store.activeView.kind === "channel" && store.activeView.id === ch.id;
      const count = store.board.threads.filter((t) => t.channelId === ch.id).length;
      return `<button type="button" class="nav-item ${active ? "active" : ""}" data-open-channel="${esc(ch.id)}">
        <span class="nav-item-left">${ICO.hash}<span>${esc(ch.name)}</span></span>
        <span class="wb-muted" style="font-size:0.74rem">${count}</span>
      </button>`;
    })
    .join("");

  const needle = store.scopeSearch.trim().toLowerCase();
  const filtered = store.world.scopes.filter((s) => {
    if (store.platformFilter !== "all" && s.platform !== store.platformFilter) return false;
    if (!needle) return true;
    return scopeDisplayName(s).toLowerCase().includes(needle);
  });
  $("scope-summary-count").textContent = String(filtered.length);

  const visibleLimit = store.showAllScopes ? 60 : 10;
  const shown = filtered.slice(0, visibleLimit);
  const scopeList = $("scope-list");
  if (shown.length === 0) {
    scopeList.innerHTML = `<div class="wb-muted" style="padding:8px 10px;font-size:0.78rem">没有匹配的群聊</div>`;
  } else {
    const rows = shown.map((s) => {
      const active = store.activeView.kind === "world_scope" && store.activeView.id === s.scopeKey;
      const label = scopeDisplayName(s);
      const histCount = scopeHistoryCount(s);
      const unread = !active && isScopeUnread(s);
      const avatarHtml = renderAvatar({
        platform: s.platform,
        botId: s.botId,
        kind: "chat",
        targetId: extractScopeChatId(s.scopeKey),
        scopeKey: s.scopeKey,
        label,
        size: 20,
        showBadge: true,
      });
      return `<button type="button" class="nav-item ${active ? "active" : ""}" data-open-scope="${esc(s.scopeKey)}" title="${esc(label)}">
        <span class="nav-item-left">
          ${avatarHtml}
          <span>${esc(label)}</span>
        </span>
        <span class="scope-tail">
          ${unread ? '<span class="unread-dot" title="有未读消息"></span>' : ""}
          ${histCount > 0 ? `<span class="wb-muted" style="font-size:0.72rem">${histCount}</span>` : ""}
        </span>
      </button>`;
    });
    if (filtered.length > visibleLimit) {
      rows.push(
        `<button type="button" class="link-btn" id="btn-more-scopes" style="padding:6px 10px;text-align:left">展开其余 ${filtered.length - visibleLimit} 个群聊…</button>`,
      );
    }
    scopeList.innerHTML = rows.join("");
  }
}

function renderSummaryStrip(targetId) {
  const strip = $("summary-strip");
  const matches = store.board.summaries.filter((s) => s.targetId === targetId);
  if (matches.length === 0) {
    strip.hidden = true;
    strip.innerHTML = "";
    return;
  }
  strip.hidden = false;
  strip.innerHTML = matches
    .slice(0, 4)
    .map((s) => {
      const text =
        s.status === "running"
          ? "正在生成私密摘要…"
          : s.status === "failed"
            ? "摘要生成失败"
            : `私密摘要（${s.messageCount} 条 · ${fmtTime(s.updatedAt)}）`;
      return `<button type="button" class="summary-link" data-open-summary="${esc(s.id)}">${ICO.spark}<span>${esc(text)}</span></button>`;
    })
    .join("");
}

function renderHomeView() {
  const unreadScopesCount = store.world.scopes.filter((s) => isScopeUnread(s)).length;
  $("view-title").textContent = "项目概览";
  $("view-sub").textContent = "聚焦需要你拍板的事项、后台推进中的线程与近期交付物，其余噪音留在各自群聊";
  $("view-actions").innerHTML = `
    ${unreadScopesCount > 0 ? `<button type="button" id="btn-mark-all-read">全部标为已读 (${unreadScopesCount})</button>` : ""}
    <button type="button" id="btn-open-guide">使用说明</button>
  `;
  $("summary-strip").hidden = true;
  $("composer-slot").hidden = true;

  const firstScope =
    store.world.scopes.find((s) => scopeHistoryCount(s) > 0) ||
    store.world.scopes[0];
  const tasksCount = pendingTasksCount();
  const generalCh = store.board.channels[0];

  // 1. Needs You (approvals + questions + pending local tasks, top 3 inline actionable)
  const needsRows = [];
  for (const apr of store.world.approvals.slice(0, 2)) {
    needsRows.push(`<article class="row-item">
      <div class="row-head">
        <div class="row-meta">
          <span class="wb-badge" data-tone="attention">待审批 · ${esc(apr.kindLabel || apr.kind)}</span>
          <span class="wb-muted">${esc(fmtTime(apr.createdAt))}</span>
        </div>
      </div>
      <div class="row-title">${esc(apr.title || apr.summary)}</div>
      <div class="wb-muted" style="font-size:0.82rem">${esc((apr.impact || apr.summary || "").slice(0, 140))}</div>
      <div class="row-actions">
        <button type="button" class="btn-approve" data-resolve-apr="${esc(apr.id)}" data-decision="approved">批准</button>
        <button type="button" class="btn-reject" data-resolve-apr="${esc(apr.id)}" data-decision="rejected">拒绝</button>
      </div>
    </article>`);
  }
  for (const q of store.world.questions.slice(0, 1)) {
    const opts = Array.isArray(q.options) ? q.options : [];
    const sc = store.world.scopes.find((s) => s.scopeKey === q.scopeKey);
    needsRows.push(`<article class="row-item">
      <div class="row-head">
        <div class="row-meta">
          <span class="wb-badge" data-tone="attention">跨群提问</span>
          <span class="wb-muted inline-meta">${sc ? `${platformIconSvg(sc.platform, 13)}<span>${esc(scopeDisplayName(sc))}</span>` : "<span>外部会话</span>"}<span>· ${esc(fmtTime(q.createdAt))}</span></span>
        </div>
      </div>
      <div class="row-title">${esc(q.question)}</div>
      <div class="row-actions">
        ${opts.map((o) => `<button type="button" class="choice-btn" data-answer-q="${esc(q.id)}" data-opt="${esc(o.id || o.label)}">${esc(o.label)}</button>`).join("")}
      </div>
    </article>`);
  }
  for (const t of store.board.tasks.filter((x) => x.status === "pending").slice(0, Math.max(0, 3 - needsRows.length))) {
    needsRows.push(`<article class="row-item">
      <div class="row-head">
        <div class="row-meta">
          <span class="wb-badge" data-tone="attention">待决定</span>
          <span class="wb-muted">${esc(t.sourceLabel)} · ${esc(fmtTime(t.createdAt))}</span>
        </div>
      </div>
      <div class="row-title">${esc(t.question)}</div>
      <div class="row-actions">
        ${(t.options || []).map((opt) => `<button type="button" class="choice-btn" data-answer-task="${esc(t.id)}" data-val="${esc(opt)}">${esc(opt)}</button>`).join("")}
      </div>
    </article>`);
  }

  // 2. Active Threads & Background Workers
  const runningThreads = store.board.threads.filter((t) => t.runStatus === "running");
  const meaningfulWorkers = [];
  const seenWorkerPr = new Set();
  for (const w of store.world.workers) {
    if (!w.summary && w.status !== "running" && w.status !== "awaiting_human") continue;
    const dedupeKey = w.prUrl ? `${w.prUrl}:${w.status}` : w.sessionId;
    if (seenWorkerPr.has(dedupeKey)) continue;
    seenWorkerPr.add(dedupeKey);
    meaningfulWorkers.push(w);
    if (meaningfulWorkers.length >= 4) break;
  }
  const activeCount =
    runningThreads.length +
    store.world.workers.filter((w) => w.status === "running" || w.status === "awaiting_human").length;

  const workerRows = [
    ...runningThreads.map((t) => `<article class="row-item">
      <div class="row-head">
        <div class="row-meta">
          <span class="status-dot running"></span>
          <span class="row-author">${esc(t.title)}</span>
          <span class="wb-badge" data-tone="success">本地线程思考中</span>
        </div>
        <button type="button" class="subtle-btn" data-open-thread="${esc(t.id)}">${ICO.thread}<span>查看</span></button>
      </div>
    </article>`),
    ...meaningfulWorkers.map((w) => {
      const dotCls =
        w.status === "running"
          ? "running"
          : w.status === "awaiting_human"
            ? "attention"
            : w.status === "failed"
              ? "danger"
              : "";
      const stLabel =
        w.status === "running"
          ? "后台推进中"
          : w.status === "awaiting_human"
            ? "待人工确认"
            : w.status === "failed"
              ? "执行失败"
              : "近期完成";
      const stTone =
        w.status === "running"
          ? "success"
          : w.status === "awaiting_human"
            ? "attention"
            : w.status === "failed"
              ? "danger"
              : "neutral";
      const sc = store.world.scopes.find((s) => s.scopeKey === w.scopeKey);
      const scopeLabel = sc ? scopeDisplayName(sc) : w.branch || w.sessionId.slice(-12);
      const firstLine = (w.summary || w.promptPreview || "")
        .split(/\r?\n/)[0]
        .replace(/https?:\/\/\S+/g, "")
        .replace(/[`*_#]+/g, "")
        .replace(/[（(]\s*[)）]/g, "")
        .replace(/[：:]\s*$/, "")
        .trim()
        .slice(0, 120);
      return `<article class="row-item">
        <div class="row-head">
          <div class="row-meta">
            <span class="inline-meta"><span class="status-dot ${dotCls}"></span><span class="row-author">${esc(scopeLabel)}</span></span>
            <span class="wb-badge" data-tone="${stTone}">${stLabel}</span>
            ${w.branch ? `<span class="row-seq">${esc(w.branch)}</span>` : ""}
            <span class="wb-muted">${esc(fmtTime(w.updatedAt))}</span>
          </div>
          ${w.prUrl ? `<a class="link-btn" href="${esc(w.prUrl)}" target="_blank" rel="noreferrer">查看 PR ↗</a>` : ""}
        </div>
        ${firstLine ? `<div class="wb-muted" style="font-size:0.82rem">${esc(firstLine)}</div>` : ""}
      </article>`;
    }),
  ];

  // 3. Recent Deliverables (thread artifacts + worker PRs)
  const deliverables = [];
  for (const t of store.board.threads) {
    if (t.artifact) {
      deliverables.push({
        kind: "artifact",
        title: t.artifact.title,
        sub: `${t.title} · ${fmtTime(t.updatedAt)}`,
        badge: t.artifact.kind.toUpperCase(),
        threadId: t.id,
      });
    }
    for (const r of t.replies) {
      if (r.artifact) {
        deliverables.push({
          kind: "artifact",
          title: r.artifact.title,
          sub: `${r.author} · ${fmtTime(r.at)}`,
          badge: r.artifact.kind.toUpperCase(),
          threadId: t.id,
          replyId: r.id,
        });
      }
    }
  }
  const seenPrLinks = new Set();
  for (const w of store.world.workers) {
    if (w.prUrl && !seenPrLinks.has(w.prUrl)) {
      seenPrLinks.add(w.prUrl);
      const prTail = w.prUrl.replace(/^https?:\/\/github\.com\//i, "");
      deliverables.push({
        kind: "pr",
        title: prTail,
        sub: `${w.branch ? `分支 ${w.branch} · ` : ""}${fmtTime(w.updatedAt)}`,
        badge: "PR",
        url: w.prUrl,
      });
    }
  }

  const onlineBots = store.world.bots.filter((b) => b.state === "connected");
  const offlineCount = store.world.bots.length - onlineBots.length;
  const botsHtml =
    onlineBots.length > 0
      ? onlineBots
          .map((b) => {
            const cleanName = (b.label || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
            const pfLabel = b.platformLabel || platformShort(b.platform);
            const showSub = cleanName && cleanName.toLowerCase() !== pfLabel.toLowerCase();
            const av = renderAvatar({
              platform: b.platform,
              botId: b.botId,
              kind: "bot",
              label: cleanName || pfLabel,
              size: 20,
              isBot: true,
              showBadge: true,
            });
            return `<span class="bot-pill">
              ${av}
              <strong>${esc(pfLabel)}</strong>
              ${showSub ? `<span class="wb-muted">${esc(cleanName)}</span>` : ""}
            </span>`;
          })
          .join("") +
        (offlineCount > 0
          ? `<span class="bot-pill"><span class="bot-dot off"></span><span class="wb-muted">另有 ${offlineCount} 个未启用</span></span>`
          : "")
      : `<span class="wb-muted">暂未检测到已连接的外部平台，你仍可使用本地协作频道与 AI 对话。</span>`;

  $("stream-body").innerHTML = `
    <div class="ov-metrics">
      <span class="ov-metric"><strong>${tasksCount}</strong><span>需要拍板</span></span>
      <span class="ov-metric"><strong>${activeCount}</strong><span>后台推进中</span></span>
      <span class="ov-metric"><strong>${deliverables.length}</strong><span>近期交付物</span></span>
      <span class="ov-metric"><strong>${onlineBots.length}</strong><span>在线外部平台</span></span>
    </div>

    <div class="quick-strip">
      ${
        firstScope
          ? `<button type="button" class="wb-primary" data-quick-summary="${esc(firstScope.scopeKey)}">私密总结「${esc(scopeDisplayName(firstScope))}」</button>`
          : ""
      }
      <button type="button" class="choice-btn" data-open-channel="${esc(generalCh?.id || "ch_general")}">进入 #${esc(generalCh?.name || "general")}</button>
      <button type="button" class="choice-btn" id="btn-go-tasks">全部待办 (${tasksCount})</button>
      <button type="button" class="choice-btn" id="btn-add-task">新建待办</button>
    </div>

    <section class="ov-section">
      <div class="ov-section-head">
        <h3>需要你拍板（Needs You）</h3>
        ${tasksCount > needsRows.length ? `<button type="button" class="link-btn" id="btn-go-tasks">查看全部 ${tasksCount} 项 →</button>` : ""}
      </div>
      ${
        needsRows.length > 0
          ? `<div class="row-list">${needsRows.join("")}</div>`
          : `<div class="ov-calm-line">目前没有阻塞你的事项，后台任务正安静推进。</div>`
      }
    </section>

    <section class="ov-section">
      <div class="ov-section-head">
        <h3>后台线程与 Worker 动态</h3>
        <span class="wb-muted" style="font-size:0.78rem">普通过程噪音已静默隔离，仅展示关键状态</span>
      </div>
      ${
        workerRows.length > 0
          ? `<div class="row-list">${workerRows.join("")}</div>`
          : `<div class="ov-calm-line">暂无运行中的后台线程或 Worktree Worker。</div>`
      }
    </section>

    <section class="ov-section">
      <div class="ov-section-head">
        <h3>近期交付物（Deliverables）</h3>
      </div>
      ${
        deliverables.length > 0
          ? `<div class="deliverable-grid">${deliverables
              .slice(0, 6)
              .map((d) =>
                d.kind === "artifact"
                  ? `<div class="deliverable-item">
                      <div>
                        <div class="deliverable-title">${ICO.doc}<span>${esc(d.title)}</span><span class="wb-badge" data-tone="neutral">${esc(d.badge)}</span></div>
                        <div class="deliverable-meta">${esc(d.sub)}</div>
                      </div>
                      <div><button type="button" class="choice-btn" ${d.replyId ? `data-preview-reply-from="${esc(d.threadId)}:${esc(d.replyId)}"` : `data-preview-thread="${esc(d.threadId)}"`}>右侧预览</button></div>
                    </div>`
                  : `<div class="deliverable-item">
                      <div>
                        <div class="deliverable-title">${platformIconSvg("github", 14)}<span>${esc(d.title)}</span><span class="wb-badge" data-tone="neutral">PR</span></div>
                        <div class="deliverable-meta">${esc(d.sub)}</div>
                      </div>
                      <div><a class="link-btn" href="${esc(d.url)}" target="_blank" rel="noreferrer">打开 GitHub PR ↗</a></div>
                    </div>`,
              )
              .join("")}</div>`
          : `<div class="ov-calm-line">产出 Markdown 报告、HTML 预览或 GitHub PR 后会自动归集到这里。</div>`
      }
    </section>

    <section class="ov-section">
      <div class="ov-section-head">
        <h3>已连通的外部平台</h3>
      </div>
      <div class="platform-strip">${botsHtml}</div>
    </section>
  `;
}

function renderChannelView(channelId) {
  const ch = store.board.channels.find((c) => c.id === channelId) || store.board.channels[0];
  if (!ch) return;
  const threads = store.board.threads.filter((t) => t.channelId === ch.id);

  $("view-title").textContent = `# ${ch.name}`;
  $("view-sub").textContent = ch.description || "本地人机协作频道";
  $("view-actions").innerHTML = `
    <button type="button" id="btn-channel-summary" ${threads.length === 0 ? "disabled" : ""}>生成私密摘要</button>
    <button type="button" id="btn-add-task">添加任务</button>
  `;
  renderSummaryStrip(ch.id);

  const stream = $("stream-body");
  if (threads.length === 0) {
    stream.innerHTML = `<div class="empty-state">
      <strong>#${esc(ch.name)} 还是空的</strong>
      <p>在下方输入框写下想讨论的话题，勾选「同时让 AI 回复」即可自动在线程里开启一次协作。</p>
    </div>`;
  } else {
    stream.innerHTML = `<div class="row-list">${threads
      .map((t) => {
        const hl = store.highlightSeq === String(t.seq) ? "highlight" : "";
        const sourceBadge = t.sourceRef
          ? `<span class="wb-badge" data-tone="info">${platformIconSvg(t.sourceRef.platform, 12)} 来自 ${esc(t.sourceRef.chatLabel)}</span>`
          : "";
        const statusBadge =
          t.runStatus === "running"
            ? `<span class="wb-badge" data-tone="success">AI 思考中</span>`
            : t.runStatus === "failed"
              ? `<span class="wb-badge" data-tone="danger">执行失败</span>`
              : "";
        const av = renderAvatar({
          label: t.author,
          size: 28,
          isBot: t.role === "agent",
          platform: t.sourceRef?.platform,
        });
        return `<article class="row-item ${hl}" data-msg-seq="${esc(t.seq)}">
          <div class="msg-row">
            ${av}
            <div class="msg-main">
              <div class="row-head">
                <div class="row-meta">
                  <span class="row-author">${esc(t.author)}</span>
                  <span class="row-seq">#${t.seq}</span>
                  <span class="wb-muted">${esc(fmtTime(t.createdAt))}</span>
                  ${sourceBadge}
                  ${statusBadge}
                </div>
                <button type="button" class="link-btn hover-action" data-pin-thread="${esc(t.id)}">${t.pinned ? "已收藏" : "收藏"}</button>
              </div>
              ${t.title.trim() && !t.body.trim().startsWith(t.title.trim()) ? `<h3 class="row-title">${esc(t.title)}</h3>` : ""}
              <div class="md-view">${renderMarkdown(t.body)}</div>
              <div class="row-actions">
                <button type="button" class="subtle-btn" data-open-thread="${esc(t.id)}">${ICO.thread}<span>讨论线程 (${t.replies.length})</span></button>
                ${
                  t.artifact
                    ? `<button type="button" class="subtle-btn" data-preview-thread="${esc(t.id)}">${ICO.doc}<span>预览 ${esc(t.artifact.title)}</span></button>`
                    : ""
                }
              </div>
            </div>
          </div>
        </article>`;
      })
      .join("")}</div>`;
  }

  const slot = $("composer-slot");
  slot.hidden = false;
  slot.innerHTML = `
    <form id="form-new-thread" class="composer-box">
      <textarea name="body" rows="2" placeholder="在 #${esc(ch.name)} 发一条新讨论或向 AI 提问…（Ctrl+Enter 发送）" required></textarea>
      ${
        store.showArtifactForm
          ? `<div class="artifact-box">
              <div class="artifact-top">
                <input name="artTitle" placeholder="文档名（如 方案.md 或 页面.html）" />
                <select name="artKind">
                  <option value="markdown">Markdown</option>
                  <option value="html">HTML 网页</option>
                  <option value="code">代码片段</option>
                  <option value="json">JSON</option>
                </select>
              </div>
              <textarea name="artContent" rows="4" placeholder="粘贴文档或网页内容，可在右侧与讨论并排预览…"></textarea>
            </div>`
          : ""
      }
      <div class="composer-bar">
        <div class="composer-left">
          <label class="toggle-check">
            <input type="checkbox" name="invokeAgent" checked />
            <span>同时让 AI 回复</span>
          </label>
          <button type="button" class="link-btn" id="btn-toggle-artifact">${store.showArtifactForm ? "收起文档附件" : "+ 附加文档 / HTML"}</button>
        </div>
        <button type="submit" class="wb-primary">发布</button>
      </div>
    </form>
  `;
}

function renderWorldScopeView(scopeKey) {
  const scope = store.world.scopes.find((s) => s.scopeKey === scopeKey);
  const label = scopeDisplayName(scope) || scopeKey;
  const pf = scope?.platform || scopeKey.split("/")[0] || "im";
  const botId = scope?.botId || scopeKey.split("/")[1] || "";
  const msgResp = store.world.messagesByScope.get(scopeKey);
  const messages = Array.isArray(msgResp?.messages) ? msgResp.messages : [];
  const modeTxt = scopeModeLabel(scope);

  $("view-title").innerHTML = `<span style="display:inline-flex;align-items:center;gap:8px">${renderAvatar({
    platform: pf,
    botId,
    kind: "chat",
    targetId: extractScopeChatId(scopeKey),
    scopeKey,
    label,
    size: 24,
    showBadge: true,
  })}<span>${esc(label)}</span></span>`;
  $("view-sub").textContent = `${platformShort(pf)}${modeTxt ? ` · ${modeTxt}` : ""} · 默认安全只读，下方输入默认仅在本地问 AI`;
  $("view-actions").innerHTML = `
    <button type="button" class="wb-primary" id="btn-scope-summary" ${messages.length === 0 ? "disabled" : ""}>生成私密摘要</button>
    <button type="button" id="btn-reload-scope">刷新消息</button>
  `;
  renderSummaryStrip(scopeKey);

  const stream = $("stream-body");
  const guideStrip = `<div class="notice-strip">
    <span>此视图默认只读，不会打扰原群；点击顶部「生成私密摘要」只在右侧栏展示，点击某条消息「带去和 AI 聊」可拉回本地线程深挖。</span>
  </div>`;

  if (!msgResp) {
    stream.innerHTML = `${guideStrip}<div class="empty-state"><strong>正在读取聊天记录…</strong><p>正在加载「${esc(label)}」的近期消息。</p></div>`;
  } else if (messages.length === 0) {
    stream.innerHTML = `${guideStrip}<div class="empty-state"><strong>暂时没有留存的历史消息</strong><p>该群目前未留存本机记录，或还没有收到新消息。</p></div>`;
  } else {
    stream.innerHTML = `${guideStrip}<div class="row-list">${messages
      .map((m) => {
        const hl = store.highlightSeq === String(m.id) ? "highlight" : "";
        const isOut = m.direction === "outbound";
        const sender = m.senderLabel || m.senderId || (isOut ? "机器人" : "群成员");
        const attCount = Array.isArray(m.attachments) ? m.attachments.length : 0;
        const rawSenderId = String(m.senderId || "").trim();
        const isGenericBotSender =
          !rawSenderId ||
          rawSenderId === botId ||
          rawSenderId === "bot" ||
          rawSenderId === "assistant" ||
          rawSenderId === "system";
        const useSelfBotAvatar = isOut && isGenericBotSender;
        const avatarHtml = renderAvatar({
          platform: pf,
          botId,
          kind: useSelfBotAvatar ? "bot" : "user",
          targetId: useSelfBotAvatar ? botId : rawSenderId,
          scopeKey,
          label: sender,
          size: 28,
          isBot: isOut,
        });
        const isExplicitBot = isOut || /\[bot\]$/i.test(sender);
        const roleBadge = isExplicitBot
          ? `<span class="wb-badge" data-tone="neutral">Bot</span>`
          : "";
        return `<article class="row-item ${hl}" data-msg-seq="${esc(m.id)}">
          <div class="msg-row">
            ${avatarHtml}
            <div class="msg-main">
              <div class="row-head">
                <div class="row-meta">
                  <span class="row-author">${esc(sender)}</span>
                  <span class="row-seq">#${esc(m.id)}</span>
                  <span class="wb-muted">${esc(fmtTime(m.createdAtMs))}</span>
                  ${roleBadge}
                  ${attCount > 0 ? `<span class="wb-badge" data-tone="neutral">${attCount} 个附件</span>` : ""}
                </div>
                <button type="button" class="link-btn hover-action" data-promote-msg="${esc(m.id)}">带去和 AI 聊 ${ICO.arrow}</button>
              </div>
              <div class="row-body">${esc(m.body || "(附件消息)")}</div>
            </div>
          </div>
        </article>`;
      })
      .join("")}</div>`;
  }

  const slot = $("composer-slot");
  slot.hidden = false;
  slot.innerHTML = `
    <form id="form-world-send" class="composer-box">
      <textarea name="text" rows="2" placeholder="围绕「${esc(label)}」写下问题，默认只在本地问 AI（Ctrl+Enter 本地发送，不会进群）…"></textarea>
      <div class="composer-bar">
        <span class="wb-muted" style="font-size:0.78rem">默认本地私密讨论；如需发进原群请点右侧平台发送按钮</span>
        <div style="display:flex;gap:8px;align-items:center">
          <button type="button" class="wb-primary" id="btn-discuss-locally">仅本地问 AI</button>
          <button type="submit" class="send-ext-btn">${platformIconSvg(pf, 14)}<span>发送到 ${esc(platformShort(pf))}</span></button>
        </div>
      </div>
    </form>
  `;
}

function renderTasksView() {
  $("view-title").textContent = "待处理任务";
  $("view-sub").textContent = "集中批复各平台审批、跨群提问与本地看板任务（支持行内直接回复）";
  $("view-actions").innerHTML = `<button type="button" class="wb-primary" id="btn-add-task">新建任务</button>`;
  $("summary-strip").hidden = true;
  $("composer-slot").hidden = true;

  const rows = [];

  for (const apr of store.world.approvals) {
    rows.push(`<article class="row-item">
      <div class="row-head">
        <div class="row-meta">
          <span class="wb-badge" data-tone="attention">待审批 · ${esc(apr.kindLabel || apr.kind)}</span>
          <span class="wb-muted">${esc(fmtTime(apr.createdAt))}</span>
        </div>
      </div>
      <h3 class="row-title">${esc(apr.title || apr.summary)}</h3>
      <div class="row-body">${esc(apr.summary || "")}${apr.impact ? `\n\n影响说明：${esc(apr.impact)}` : ""}</div>
      <div class="row-actions">
        <button type="button" class="btn-approve" data-resolve-apr="${esc(apr.id)}" data-decision="approved">批准</button>
        <button type="button" class="btn-reject" data-resolve-apr="${esc(apr.id)}" data-decision="rejected">拒绝</button>
      </div>
    </article>`);
  }

  for (const q of store.world.questions) {
    const opts = Array.isArray(q.options) ? q.options : [];
    const sc = store.world.scopes.find((s) => s.scopeKey === q.scopeKey);
    rows.push(`<article class="row-item">
      <div class="row-head">
        <div class="row-meta">
          <span class="wb-badge" data-tone="attention">跨群提问</span>
          <span class="wb-muted inline-meta">${sc ? `${platformIconSvg(sc.platform, 13)}<span>${esc(scopeDisplayName(sc))}</span>` : "<span>外部会话</span>"}<span>· ${esc(fmtTime(q.createdAt))}</span></span>
        </div>
      </div>
      <h3 class="row-title">${esc(q.question)}</h3>
      <div class="row-actions">
        ${opts
          .map(
            (o) =>
              `<button type="button" class="choice-btn" data-answer-q="${esc(q.id)}" data-opt="${esc(o.id || o.label)}">${esc(o.label)}</button>`,
          )
          .join("")}
      </div>
    </article>`);
  }

  for (const t of store.board.tasks) {
    const done = t.status === "answered";
    rows.push(`<article class="row-item">
      <div class="row-head">
        <div class="row-meta">
          <span class="wb-badge" data-tone="${done ? "done" : "attention"}">${done ? "已处理" : "待决定"}</span>
          <span class="wb-muted">${esc(t.sourceLabel)} · ${esc(fmtTime(t.createdAt))}</span>
        </div>
        ${t.threadId ? `<button type="button" class="link-btn" data-open-thread="${esc(t.threadId)}">查看关联讨论</button>` : ""}
      </div>
      <h3 class="row-title">${esc(t.question)}</h3>
      ${
        done
          ? `<div class="wb-muted">已答复：${esc(t.answer)}</div>`
          : `<div class="row-actions">
              ${(t.options || [])
                .map(
                  (opt) =>
                    `<button type="button" class="choice-btn" data-answer-task="${esc(t.id)}" data-val="${esc(opt)}">${esc(opt)}</button>`,
                )
                .join("")}
              <form class="inline-answer-form" data-inline-task-form="${esc(t.id)}">
                <input name="answer" placeholder="直接输入答复并回车提交…" required />
                <button type="submit">回复</button>
              </form>
            </div>`
      }
    </article>`);
  }

  $("stream-body").innerHTML =
    rows.length > 0
      ? `<div class="row-list">${rows.join("")}</div>`
      : `<div class="empty-state"><strong>所有待办都已处理完毕</strong><p>当外部群聊或 AI 发起新的审批和提问时，会自动出现在这里。</p></div>`;
}

function renderSavedView() {
  $("view-title").textContent = "已收藏讨论";
  $("view-sub").textContent = "固定保存的重要线程与 AI 分析，随时在右侧并排打开";
  $("view-actions").innerHTML = "";
  $("summary-strip").hidden = true;
  $("composer-slot").hidden = true;

  const pinned = store.board.threads.filter((t) => t.pinned);
  $("stream-body").innerHTML =
    pinned.length === 0
      ? `<div class="empty-state"><strong>还没有收藏的讨论</strong><p>在任意本地频道帖子右上角点「收藏」，即可固定到这里方便回看。</p></div>`
      : `<div class="row-list">${pinned
          .map((t) => {
            const ch = store.board.channels.find((c) => c.id === t.channelId);
            const av = renderAvatar({
              label: t.author,
              size: 26,
              isBot: t.role === "agent",
              platform: t.sourceRef?.platform,
            });
            return `<article class="row-item">
              <div class="msg-row">
                ${av}
                <div class="msg-main">
                  <div class="row-head">
                    <div class="row-meta">
                      <span class="wb-badge" data-tone="neutral"># ${esc(ch?.name || "general")}</span>
                      <span class="row-author">${esc(t.author)}</span>
                      <span class="wb-muted">${esc(fmtTime(t.updatedAt))}</span>
                    </div>
                    <button type="button" class="link-btn hover-action" data-pin-thread="${esc(t.id)}">取消收藏</button>
                  </div>
                  <h3 class="row-title">${esc(t.title)}</h3>
                  <div class="wb-muted">${esc(t.body.slice(0, 180))}</div>
                  <div class="row-actions">
                    <button type="button" class="subtle-btn" data-open-thread="${esc(t.id)}">${ICO.thread}<span>打开讨论 (${t.replies.length})</span></button>
                    ${t.artifact ? `<button type="button" class="subtle-btn" data-preview-thread="${esc(t.id)}">${ICO.doc}<span>预览文档</span></button>` : ""}
                  </div>
                </div>
              </div>
            </article>`;
          })
          .join("")}</div>`;
}

function renderReplyBodyWithArtifact(text, artifact) {
  if (!artifact) return `<div class="md-view">${renderMarkdown(text)}</div>`;
  const fenceRe = /```(?:html|markdown)\s*\n[\s\S]{40,}?\n```/i;
  const match = fenceRe.exec(text);
  if (!match) return `<div class="md-view">${renderMarkdown(text)}</div>`;
  const prose = text.replace(fenceRe, "").trim();
  return [
    prose ? `<div class="md-view">${renderMarkdown(prose)}</div>` : "",
    `<details class="code-fold"><summary>查看源码（${esc(artifact.title)}）</summary><pre style="margin-top:8px"><code>${esc(artifact.content)}</code></pre></details>`,
  ].join("");
}

function renderDetailPane() {
  $("shell").classList.toggle("has-detail", store.detail.open);
  $("shell").classList.toggle("wide-detail", store.detail.open && store.detail.wide);
  $("detail-pane").hidden = !store.detail.open;
  if (!store.detail.open) return;

  document.querySelectorAll("#detail-tabs .seg-tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === store.detail.tab);
  });

  const body = $("detail-body");
  const footer = $("detail-footer");
  footer.hidden = true;
  footer.innerHTML = "";

  if (store.detail.tab === "thread") {
    const th = store.board.threads.find((t) => t.id === store.detail.threadId);
    if (!th) {
      body.innerHTML = `<div class="empty-state"><strong>未选择讨论</strong><p>点击左侧任意帖子的「讨论线程」即可在此展开对话。</p></div>`;
      return;
    }

    const showThTitle = Boolean(th.title.trim() && !th.body.trim().startsWith(th.title.trim()));
    const blocks = [
      `<article class="row-item" style="padding-top:0">
        <div class="msg-row">
          ${renderAvatar({ label: th.author, size: 26, isBot: th.role === "agent", platform: th.sourceRef?.platform })}
          <div class="msg-main">
            <div class="row-head">
              <div class="row-meta">
                <span class="row-author">${esc(th.author)}</span>
                <span class="wb-muted">${esc(fmtTime(th.createdAt))}</span>
              </div>
              <button type="button" class="link-btn" data-pin-thread="${esc(th.id)}">${th.pinned ? "已收藏" : "收藏"}</button>
            </div>
            ${showThTitle ? `<h3 class="row-title">${esc(th.title)}</h3>` : ""}
            ${
              th.artifact
                ? `<div class="row-actions" style="margin:6px 0 8px"><button type="button" class="choice-btn" data-preview-artifact-inline="root">${ICO.doc}<span>并排预览 ${esc(th.artifact.title)}</span></button></div>`
                : ""
            }
            <div class="md-view">${renderMarkdown(th.body)}</div>
          </div>
        </div>
      </article>`,
    ];

    for (const r of th.replies) {
      blocks.push(`<article class="row-item">
        <div class="msg-row">
          ${renderAvatar({ label: r.author, size: 24, isBot: r.role !== "user" })}
          <div class="msg-main">
            <div class="row-head">
              <div class="row-meta">
                <span class="row-author">${esc(r.author)}</span>
                <span class="wb-muted">${esc(fmtTime(r.at))}</span>
              </div>
            </div>
            ${
              r.artifact
                ? `<div class="row-actions" style="margin:6px 0 8px"><button type="button" class="choice-btn" data-preview-reply="${esc(r.id)}">${ICO.doc}<span>预览 ${esc(r.artifact.title)}</span></button></div>`
                : ""
            }
            ${renderReplyBodyWithArtifact(r.text, r.artifact)}
          </div>
        </div>
      </article>`);
    }

    if (th.runStatus === "running") {
      blocks.push(`<div class="running-line">Penguin AI 正在思考与整理回复…</div>`);
    } else if (th.runStatus === "failed") {
      blocks.push(`<div class="alert-bar" style="margin:10px 0 0">执行失败：${esc(th.runError || "请重试")}</div>`);
    }
    body.innerHTML = `<div class="row-list">${blocks.join("")}</div>`;

    footer.hidden = false;
    footer.innerHTML = `
      <form id="form-thread-reply" class="composer-box">
        <textarea name="text" rows="2" placeholder="继续追问或补充结论…（Ctrl+Enter 发送）" required></textarea>
        <div class="composer-bar">
          <label class="toggle-check">
            <input type="checkbox" name="invokeAgent" checked />
            <span>让 AI 回复</span>
          </label>
          <button type="submit" class="wb-primary" ${th.runStatus === "running" ? "disabled" : ""}>发送</button>
        </div>
      </form>
    `;
    return;
  }

  if (store.detail.tab === "preview") {
    const art = store.detail.artifact;
    if (!art) {
      body.innerHTML = `<div class="empty-state"><strong>暂无预览内容</strong><p>点击帖子或 AI 回复里的「预览文档」，即可在这里并排阅读 Markdown、网页或代码。</p></div>`;
      return;
    }
    const contentHtml =
      art.kind === "html"
        ? `<iframe class="html-sandbox" sandbox="" srcdoc="${esc(art.content)}"></iframe>`
        : art.kind === "markdown"
          ? `<div class="md-view">${renderMarkdown(art.content)}</div>`
          : `<pre><code>${esc(art.content)}</code></pre>`;
    body.innerHTML = `
      <div class="preview-head">
        <div class="row-meta">
          <strong>${esc(art.title)}</strong>
          <span class="wb-badge" data-tone="neutral">${esc(art.kind.toUpperCase())}</span>
        </div>
        <button type="button" class="link-btn" id="btn-copy-artifact">复制</button>
      </div>
      ${contentHtml}
    `;
    return;
  }

  if (store.detail.tab === "summary") {
    if (store.summaryPendingTarget) {
      body.innerHTML = `<div class="running-line">正在读取近期消息并启动私密摘要，绝不向外部群发送消息…</div>`;
      return;
    }
    const sum = store.board.summaries.find((s) => s.id === store.detail.summaryId) || store.board.summaries[0];
    if (!sum) {
      body.innerHTML = `<div class="empty-state"><strong>还没有私密摘要</strong><p>打开任意外部群聊或本地频道，点右上角「生成私密摘要」即可在这里查看，不会打扰群友。</p></div>`;
      return;
    }
    body.innerHTML = `
      <div class="preview-head">
        <div class="row-meta">
          <strong>${esc(sum.targetLabel)}</strong>
          <span class="wb-badge" data-tone="${sum.status === "running" ? "success" : sum.status === "failed" ? "danger" : "neutral"}">${
            sum.status === "running" ? "生成中" : sum.status === "failed" ? "失败" : `${sum.messageCount} 条记录`
          }</span>
        </div>
        <span class="wb-muted" style="font-size:0.75rem">${esc(fmtTime(sum.updatedAt))}</span>
      </div>
      ${
        sum.status === "running"
          ? `<div class="running-line">正在提炼核心话题与原文定位，绝不向外部群发送消息…</div>`
          : sum.status === "failed"
            ? `<div class="alert-bar" style="margin:0">${esc(sum.error || "摘要生成失败")}</div>`
            : `<div class="md-view">${renderMarkdown(sum.body)}</div>`
      }
    `;
  }
}

function renderAll() {
  renderSidebar();
  if (store.activeView.kind === "home") renderHomeView();
  else if (store.activeView.kind === "channel") renderChannelView(store.activeView.id);
  else if (store.activeView.kind === "world_scope") renderWorldScopeView(store.activeView.id);
  else if (store.activeView.kind === "tasks") renderTasksView();
  else if (store.activeView.kind === "saved") renderSavedView();
  renderDetailPane();
}

function jumpToSeq(seq) {
  store.highlightSeq = String(seq);
  renderAll();
  const el = document.querySelector(`[data-msg-seq="${CSS.escape(String(seq))}"]`);
  if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function triggerLocalDiscussionFromScope() {
  if (store.activeView.kind !== "world_scope") return;
  const ta = document.querySelector("#form-world-send textarea");
  const text = ta ? ta.value.trim() : "";
  if (!text) return;
  const scopeKey = store.activeView.id;
  const scope = store.world.scopes.find((s) => s.scopeKey === scopeKey);
  try {
    const res = await wbApi("/threads", {
      channelId: store.board.channels[0]?.id || "ch_general",
      title: `围绕「${scopeDisplayName(scope)}」的讨论`,
      body: text,
      sourceRef: { platform: scope?.platform || "world", scopeKey, chatLabel: scopeDisplayName(scope) },
      invokeAgent: true,
    });
    if (ta) ta.value = "";
    store.board = res.state;
    store.detail = { open: true, tab: "thread", threadId: res.thread.id, artifact: null, summaryId: store.detail.summaryId };
    renderAll();
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  }
}

async function triggerSummaryForCurrentView() {
  showError("");
  const currentTargetId = store.activeView.id;
  const existingRunning = store.board.summaries.find(
    (s) => s.targetId === currentTargetId && s.status === "running",
  );
  if (existingRunning) {
    store.detail = { ...store.detail, open: true, tab: "summary", summaryId: existingRunning.id };
    renderDetailPane();
    return;
  }
  if (store.summaryPendingTarget === currentTargetId) return;

  try {
    let payload;
    if (store.activeView.kind === "world_scope") {
      const scopeKey = store.activeView.id;
      const scope = store.world.scopes.find((s) => s.scopeKey === scopeKey);
      let msgs = store.world.messagesByScope.get(scopeKey)?.messages;
      if (!Array.isArray(msgs)) {
        store.summaryPendingTarget = scopeKey;
        store.detail = { ...store.detail, open: true, tab: "summary" };
        renderDetailPane();
        const loaded = await loadScopeMessages(scopeKey);
        msgs = loaded?.messages || [];
      }
      payload = {
        targetType: "world_scope",
        targetId: scopeKey,
        targetLabel: scope ? scopeDisplayName(scope) : scopeKey,
        messages: msgs.map((m) => ({
          id: m.id,
          sender: m.senderLabel || m.senderId || "群成员",
          body: m.body || "(附件)",
        })),
      };
    } else if (store.activeView.kind === "channel") {
      const ch = store.board.channels.find((c) => c.id === store.activeView.id);
      const threads = store.board.threads.filter((t) => t.channelId === store.activeView.id);
      const flat = [];
      for (const t of threads) {
        flat.push({ id: t.seq, sender: t.author, body: `${t.title}: ${t.body}` });
        for (const r of t.replies) flat.push({ id: r.seq, sender: r.author, body: r.text });
      }
      payload = {
        targetType: "channel",
        targetId: store.activeView.id,
        targetLabel: `#${ch?.name || store.activeView.id}`,
        messages: flat,
      };
    }
    if (!payload || payload.messages.length === 0) {
      store.summaryPendingTarget = null;
      showError("当前视图暂无可读历史消息，请先选择已有聊天记录的群聊或频道。");
      renderDetailPane();
      return;
    }
    store.summaryPendingTarget = payload.targetId;
    store.detail = { ...store.detail, open: true, tab: "summary" };
    renderDetailPane();
    const res = await wbApi("/summaries", payload);
    store.summaryPendingTarget = null;
    store.board = res.state;
    store.detail = {
      ...store.detail,
      open: true,
      tab: "summary",
      summaryId: res.summary.id,
    };
    renderAll();
  } catch (err) {
    store.summaryPendingTarget = null;
    showError(err instanceof Error ? err.message : String(err));
    renderDetailPane();
  }
}

function bindAvatarImageEvents() {
  document.addEventListener(
    "load",
    (e) => {
      const el = e.target;
      if (el instanceof HTMLImageElement && el.classList.contains("av-img")) {
        el.classList.add("loaded");
      }
    },
    true,
  );
  document.addEventListener(
    "error",
    (e) => {
      const el = e.target;
      if (el instanceof HTMLImageElement && el.classList.contains("av-img")) {
        const url = el.dataset.avatarUrl;
        if (url) {
          if (failedAvatarUrls.size > 500) failedAvatarUrls.clear();
          failedAvatarUrls.add(url);
        }
        el.remove();
      }
    },
    true,
  );
}

function bindEvents() {
  bindAvatarImageEvents();

  $("btn-refresh-all").addEventListener("click", () => {
    bumpAvatarRevision();
    void refreshAll();
  });
  $("btn-help").addEventListener("click", () => $("modal-help").showModal());
  $("close-help").addEventListener("click", () => $("modal-help").close());
  $("close-help-x").addEventListener("click", () => $("modal-help").close());

  $("nav-home").addEventListener("click", () => {
    store.activeView = { kind: "home", id: "home" };
    if (store.detail.tab === "summary") store.detail.open = false;
    renderAll();
  });
  $("nav-tasks").addEventListener("click", () => {
    store.activeView = { kind: "tasks", id: "tasks" };
    store.detail.open = false;
    renderAll();
  });
  $("nav-saved").addEventListener("click", () => {
    store.activeView = { kind: "saved", id: "saved" };
    if (store.detail.tab === "summary") store.detail.open = false;
    renderAll();
  });
  $("btn-toggle-wide").addEventListener("click", () => {
    store.detail.wide = !store.detail.wide;
    renderDetailPane();
  });
  $("btn-close-detail").addEventListener("click", () => {
    store.detail.open = false;
    store.detail.wide = false;
    renderDetailPane();
  });

  $("scope-search").addEventListener("input", (e) => {
    store.scopeSearch = e.target.value;
    renderSidebar();
  });
  $("platform-select").addEventListener("change", (e) => {
    store.platformFilter = e.target.value;
    store.showAllScopes = false;
    renderSidebar();
  });

  $("detail-tabs").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tab]");
    if (!btn) return;
    store.detail.tab = btn.dataset.tab;
    renderDetailPane();
  });

  $("btn-new-channel").addEventListener("click", () => $("modal-channel").showModal());
  $("cancel-channel").addEventListener("click", () => $("modal-channel").close());
  $("cancel-channel-x").addEventListener("click", () => $("modal-channel").close());
  $("form-channel").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await wbApi("/channels", {
        name: String(fd.get("name") || ""),
        description: String(fd.get("description") || ""),
      });
      store.board = res.state;
      store.activeView = { kind: "channel", id: res.channel.id };
      e.target.reset();
      $("modal-channel").close();
      renderAll();
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
    }
  });

  $("cancel-task").addEventListener("click", () => $("modal-task").close());
  $("cancel-task-x").addEventListener("click", () => $("modal-task").close());
  $("form-task").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const opts = String(fd.get("options") || "")
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      const res = await wbApi("/tasks", {
        question: String(fd.get("question") || ""),
        options: opts,
        threadId: store.detail.open && store.detail.threadId ? store.detail.threadId : undefined,
        sourceLabel:
          store.activeView.kind === "channel"
            ? `#${store.board.channels.find((c) => c.id === store.activeView.id)?.name || "general"}`
            : "协作看板",
      });
      store.board = res.state;
      e.target.reset();
      $("modal-task").close();
      renderAll();
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
    }
  });

  // Keyboard shortcuts: Esc closes drawer; Ctrl/Cmd+Enter submits safely
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.querySelector("dialog[open]") && store.detail.open) {
      store.detail.open = false;
      renderDetailPane();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && e.target instanceof HTMLTextAreaElement) {
      const form = e.target.closest("form");
      if (!form) return;
      e.preventDefault();
      if (form.id === "form-world-send") {
        // Safe default: keyboard shortcut asks AI locally, NEVER accidentally sends to external group!
        void triggerLocalDiscussionFromScope();
      } else {
        form.requestSubmit();
      }
    }
  });

  document.body.addEventListener("click", async (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    if (target.closest("#btn-open-guide")) {
      $("modal-help").showModal();
      return;
    }
    if (target.closest("#btn-mark-all-read")) {
      markAllScopesRead();
      renderAll();
      return;
    }
    if (target.closest("#btn-go-tasks")) {
      store.activeView = { kind: "tasks", id: "tasks" };
      renderAll();
      return;
    }
    if (target.closest("#btn-more-scopes")) {
      store.showAllScopes = true;
      renderSidebar();
      return;
    }

    const quickSum = target.closest("[data-quick-summary]");
    if (quickSum) {
      const scopeKey = quickSum.dataset.quickSummary;
      store.activeView = { kind: "world_scope", id: scopeKey };
      store.highlightSeq = null;
      store.summaryPendingTarget = scopeKey;
      store.detail = { ...store.detail, open: true, tab: "summary" };
      renderAll();
      try {
        await loadScopeMessages(scopeKey);
        store.summaryPendingTarget = null;
        renderAll();
        await triggerSummaryForCurrentView();
      } catch (err) {
        store.summaryPendingTarget = null;
        showError(err instanceof Error ? err.message : String(err));
        renderAll();
      }
      return;
    }

    const chBtn = target.closest("[data-open-channel]");
    if (chBtn) {
      store.activeView = { kind: "channel", id: chBtn.dataset.openChannel };
      store.highlightSeq = null;
      store.detail.open = false;
      renderAll();
      return;
    }

    const scBtn = target.closest("[data-open-scope]");
    if (scBtn) {
      const scopeKey = scBtn.dataset.openScope;
      store.activeView = { kind: "world_scope", id: scopeKey };
      store.highlightSeq = null;
      store.detail.open = false;
      const scope = store.world.scopes.find((s) => s.scopeKey === scopeKey);
      if (scope) markScopeRead(scopeKey, scopeHistoryCount(scope));
      renderAll();
      try {
        await loadScopeMessages(scopeKey);
        renderAll();
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    const thBtn = target.closest("[data-open-thread]");
    if (thBtn) {
      store.detail.open = true;
      store.detail.tab = "thread";
      store.detail.threadId = thBtn.dataset.openThread;
      renderDetailPane();
      return;
    }

    const pinBtn = target.closest("[data-pin-thread]");
    if (pinBtn) {
      try {
        const res = await wbApi(`/threads/${encodeURIComponent(pinBtn.dataset.pinThread)}/pin`, {});
        store.board = res.state;
        renderAll();
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    const prevTh = target.closest("[data-preview-thread]");
    if (prevTh) {
      const th = store.board.threads.find((t) => t.id === prevTh.dataset.previewThread);
      if (th?.artifact) {
        store.detail = { open: true, tab: "preview", threadId: th.id, artifact: th.artifact, summaryId: store.detail.summaryId };
        renderDetailPane();
      }
      return;
    }

    const prevInline = target.closest("[data-preview-artifact-inline]");
    if (prevInline) {
      const th = store.board.threads.find((t) => t.id === store.detail.threadId);
      if (th?.artifact) {
        store.detail.tab = "preview";
        store.detail.artifact = th.artifact;
        renderDetailPane();
      }
      return;
    }

    const prevRepFrom = target.closest("[data-preview-reply-from]");
    if (prevRepFrom) {
      const [tid, rid] = String(prevRepFrom.dataset.previewReplyFrom || "").split(":");
      const th = store.board.threads.find((t) => t.id === tid);
      const rep = th?.replies.find((r) => r.id === rid);
      if (rep?.artifact) {
        store.detail = { open: true, tab: "preview", threadId: th.id, artifact: rep.artifact, summaryId: store.detail.summaryId };
        renderDetailPane();
      }
      return;
    }

    const prevRep = target.closest("[data-preview-reply]");
    if (prevRep) {
      const th = store.board.threads.find((t) => t.id === store.detail.threadId);
      const rep = th?.replies.find((r) => r.id === prevRep.dataset.previewReply);
      if (rep?.artifact) {
        store.detail.tab = "preview";
        store.detail.artifact = rep.artifact;
        renderDetailPane();
      }
      return;
    }

    const sumBtn = target.closest("[data-open-summary]");
    if (sumBtn) {
      store.detail.open = true;
      store.detail.tab = "summary";
      store.detail.summaryId = sumBtn.dataset.openSummary;
      renderDetailPane();
      return;
    }

    const jumpBtn = target.closest("[data-jump-seq]");
    if (jumpBtn) {
      jumpToSeq(jumpBtn.dataset.jumpSeq);
      return;
    }

    if (target.closest("#btn-channel-summary") || target.closest("#btn-scope-summary")) {
      await triggerSummaryForCurrentView();
      return;
    }

    if (target.closest("#btn-reload-scope") && store.activeView.kind === "world_scope") {
      await loadScopeMessages(store.activeView.id).catch((err) => showError(String(err)));
      renderAll();
      return;
    }

    if (target.closest("#btn-add-task")) {
      $("modal-task").showModal();
      return;
    }

    if (target.closest("#btn-toggle-artifact")) {
      store.showArtifactForm = !store.showArtifactForm;
      renderAll();
      return;
    }

    const copyBtn = target.closest("#btn-copy-artifact");
    if (copyBtn && store.detail.artifact) {
      await navigator.clipboard?.writeText(store.detail.artifact.content).catch(() => {});
      copyBtn.textContent = "已复制";
      setTimeout(() => {
        copyBtn.textContent = "复制";
      }, 1200);
      return;
    }

    const promoteBtn = target.closest("[data-promote-msg]");
    if (promoteBtn && store.activeView.kind === "world_scope") {
      const scopeKey = store.activeView.id;
      const scope = store.world.scopes.find((s) => s.scopeKey === scopeKey);
      const msgs = store.world.messagesByScope.get(scopeKey)?.messages || [];
      const m = msgs.find((x) => String(x.id) === promoteBtn.dataset.promoteMsg);
      if (m) {
        try {
          const res = await wbApi("/threads", {
            channelId: store.board.channels[0]?.id || "ch_general",
            title: `来自「${scopeDisplayName(scope)}」：${m.senderLabel || "群成员"} 的消息`,
            body: m.body || "(附件消息)",
            sourceRef: {
              platform: scope?.platform || "world",
              scopeKey,
              chatLabel: scopeDisplayName(scope),
              messageId: m.id,
            },
            invokeAgent: true,
          });
          store.board = res.state;
          store.detail = { open: true, tab: "thread", threadId: res.thread.id, artifact: null, summaryId: store.detail.summaryId };
          renderAll();
        } catch (err) {
          showError(err instanceof Error ? err.message : String(err));
        }
      }
      return;
    }

    if (target.closest("#btn-discuss-locally") && store.activeView.kind === "world_scope") {
      await triggerLocalDiscussionFromScope();
      return;
    }

    const aprBtn = target.closest("[data-resolve-apr]");
    if (aprBtn) {
      try {
        await worldApi(`/approvals/${encodeURIComponent(aprBtn.dataset.resolveApr)}/resolve`, {
          decision: aprBtn.dataset.decision,
          resolvedBy: "world-board",
        });
        await loadWorldOverview();
        renderAll();
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    const qBtn = target.closest("[data-answer-q]");
    if (qBtn) {
      try {
        await worldApi(`/runtime/questions/${encodeURIComponent(qBtn.dataset.answerQ)}/answer`, {
          optionId: qBtn.dataset.opt,
          answeredBy: "world-board",
        });
        await loadWorldOverview();
        renderAll();
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    const tBtn = target.closest("[data-answer-task]");
    if (tBtn) {
      try {
        const res = await wbApi(`/tasks/${encodeURIComponent(tBtn.dataset.answerTask)}/answer`, {
          answer: tBtn.dataset.val,
        });
        store.board = res.state;
        renderAll();
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
    }
  });

  document.body.addEventListener("submit", async (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement)) return;

    const inlineTaskId = form.dataset.inlineTaskForm;
    if (inlineTaskId) {
      e.preventDefault();
      const fd = new FormData(form);
      const answer = String(fd.get("answer") || "").trim();
      if (!answer) return;
      try {
        const res = await wbApi(`/tasks/${encodeURIComponent(inlineTaskId)}/answer`, { answer });
        store.board = res.state;
        renderAll();
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    if (form.id === "form-new-thread" && store.activeView.kind === "channel") {
      e.preventDefault();
      showError("");
      const fd = new FormData(form);
      const artContent = String(fd.get("artContent") || "").trim();
      const payload = {
        channelId: store.activeView.id,
        body: String(fd.get("body") || ""),
        invokeAgent: fd.get("invokeAgent") === "on",
        ...(artContent
          ? {
              artifact: {
                title: String(fd.get("artTitle") || "").trim(),
                kind: String(fd.get("artKind") || "markdown"),
                content: artContent,
              },
            }
          : {}),
      };
      try {
        const res = await wbApi("/threads", payload);
        store.board = res.state;
        store.showArtifactForm = false;
        if (payload.invokeAgent) {
          store.detail = {
            open: true,
            tab: "thread",
            threadId: res.thread.id,
            artifact: res.thread.artifact || null,
            summaryId: store.detail.summaryId,
          };
        }
        renderAll();
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    if (form.id === "form-thread-reply" && store.detail.threadId) {
      e.preventDefault();
      showError("");
      const fd = new FormData(form);
      try {
        const res = await wbApi(`/threads/${encodeURIComponent(store.detail.threadId)}/replies`, {
          text: String(fd.get("text") || ""),
          invokeAgent: fd.get("invokeAgent") === "on",
        });
        store.board = res.state;
        renderAll();
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    if (form.id === "form-world-send" && store.activeView.kind === "world_scope") {
      e.preventDefault();
      showError("");
      const fd = new FormData(form);
      const text = String(fd.get("text") || "").trim();
      if (!text) return;
      const scopeKey = store.activeView.id;
      const scope = store.world.scopes.find((s) => s.scopeKey === scopeKey);
      if (!window.confirm(`确认向外部群「${scopeDisplayName(scope) || scopeKey}」发送这条消息吗？`)) return;
      try {
        await worldApi("/runtime/send", { scopeKey, text });
        form.reset();
        await loadScopeMessages(scopeKey);
        renderAll();
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
    }
  });
}

async function boot() {
  bindEvents();
  await refreshAll();
  window.setInterval(() => {
    const hasRunning =
      store.board.threads.some((t) => t.runStatus === "running") ||
      store.board.summaries.some((s) => s.status === "running");
    if (hasRunning) {
      void loadBoardState().then(() => renderAll()).catch(() => {});
    }
  }, 2500);
}

void boot();
