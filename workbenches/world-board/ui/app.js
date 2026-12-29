import { esc, fmtTime, platformShort, renderMarkdown } from "./render.js";

const $ = (id) => document.getElementById(id);

const store = {
  board: { channels: [], threads: [], summaries: [], tasks: [] },
  world: {
    bots: [],
    scopes: [],
    approvals: [],
    questions: [],
    messagesByScope: new Map(),
  },
  platformFilter: "all",
  activeView: { kind: "channel", id: "ch_general" }, // channel | world_scope | tasks | saved
  detail: {
    open: false,
    tab: "thread", // thread | preview | summary
    threadId: null,
    artifact: null,
    summaryId: null,
  },
  highlightSeq: null,
  pollTimer: null,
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
    throw new Error(`HTTP ${res.status}`);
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
    throw new Error(`World API HTTP ${res.status}`);
  }
  if (!res.ok) throw new Error(data.error?.message || data.error || `World API HTTP ${res.status}`);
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

async function loadBoardState() {
  const data = await wbApi("/state");
  store.board = data;
  if (
    store.activeView.kind === "channel" &&
    !store.board.channels.some((c) => c.id === store.activeView.id) &&
    store.board.channels[0]
  ) {
    store.activeView = { kind: "channel", id: store.board.channels[0].id };
  }
}

async function loadWorldOverview() {
  try {
    const [ov, apr, qs] = await Promise.all([
      worldApi("/overview"),
      worldApi("/approvals?status=pending").catch(() => ({ approvals: [] })),
      worldApi("/runtime/questions?status=pending").catch(() => ({ questions: [] })),
    ]);
    store.world.bots = Array.isArray(ov.bots) ? ov.bots : [];
    store.world.scopes = Array.isArray(ov.scopes) ? ov.scopes : [];
    store.world.approvals = Array.isArray(apr.approvals) ? apr.approvals : [];
    store.world.questions = Array.isArray(qs.questions) ? qs.questions : [];
    const onlineCount = store.world.bots.filter((b) => b.state === "connected").length;
    const pill = $("world-online-pill");
    pill.textContent = `${onlineCount}/${store.world.bots.length} 平台在线`;
  } catch (err) {
    $("world-online-pill").textContent = "World 未连接";
    console.warn("World overview unavailable:", err);
  }
}

async function loadScopeMessages(scopeKey) {
  const res = await worldApi(`/messages?scopeKey=${encodeURIComponent(scopeKey)}&limit=40`);
  store.world.messagesByScope.set(scopeKey, res);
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

function pendingTasksCount() {
  const nativePending = store.board.tasks.filter((t) => t.status === "pending").length;
  return nativePending + store.world.approvals.length + store.world.questions.length;
}

function renderRail() {
  const tasksCount = pendingTasksCount();
  const badgeTasks = $("badge-tasks");
  badgeTasks.textContent = String(tasksCount);
  badgeTasks.hidden = tasksCount === 0;

  const savedCount = store.board.threads.filter((t) => t.pinned).length;
  const badgeSaved = $("badge-saved");
  badgeSaved.textContent = String(savedCount);
  badgeSaved.hidden = savedCount === 0;

  $("nav-tasks").classList.toggle("active", store.activeView.kind === "tasks");
  $("nav-saved").classList.toggle("active", store.activeView.kind === "saved");

  // Native channels
  const chList = $("channel-list");
  chList.innerHTML = store.board.channels
    .map((ch) => {
      const count = store.board.threads.filter((t) => t.channelId === ch.id).length;
      const active = store.activeView.kind === "channel" && store.activeView.id === ch.id;
      return `<button type="button" class="nav-row ${active ? "active" : ""}" data-open-channel="${esc(ch.id)}">
        <span class="nav-label"># ${esc(ch.name)}</span>
        <span class="muted-xs">${count}</span>
      </button>`;
    })
    .join("");

  // World 5-platform scopes
  const filteredScopes = store.world.scopes.filter((s) =>
    store.platformFilter === "all" ? true : s.platform === store.platformFilter,
  );
  $("scope-count").textContent = String(filteredScopes.length);
  const scopeList = $("scope-list");
  if (filteredScopes.length === 0) {
    scopeList.innerHTML = `<div class="muted-xs" style="padding:8px">暂无匹配空间</div>`;
  } else {
    scopeList.innerHTML = filteredScopes
      .slice(0, 30)
      .map((s) => {
        const active = store.activeView.kind === "world_scope" && store.activeView.id === s.scopeKey;
        const label = s.topicLabel ? `${s.chatLabel} / ${s.topicLabel}` : s.chatLabel || s.scopeKey;
        return `<button type="button" class="nav-row ${active ? "active" : ""}" data-open-scope="${esc(s.scopeKey)}" title="${esc(label)}">
          <span class="nav-label">
            <span class="pf-tag">${esc(platformShort(s.platform))}</span>
            <span>${esc(label)}</span>
          </span>
        </button>`;
      })
      .join("");
  }

  document.querySelectorAll("#platform-filter .pf-chip").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.pf === store.platformFilter);
  });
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
      const label =
        s.status === "running"
          ? "⏳ 正在生成共享摘要…"
          : s.status === "failed"
            ? "⚠️ 摘要失败"
            : `✨ 共享摘要 (${s.messageCount} 条 · ${fmtTime(s.updatedAt)})`;
      return `<button type="button" class="summary-chip" data-open-summary="${esc(s.id)}">${esc(label)}</button>`;
    })
    .join("");
}

function renderChannelView(channelId) {
  const ch = store.board.channels.find((c) => c.id === channelId) || store.board.channels[0];
  if (!ch) return;
  $("view-title").textContent = `# ${ch.name}`;
  $("view-sub").textContent = ch.description || "原生人机协作频道";
  const threads = store.board.threads.filter((t) => t.channelId === ch.id);

  $("view-actions").innerHTML = `
    <button type="button" class="chip-btn" id="btn-channel-summary" ${threads.length === 0 ? "disabled" : ""}>✨ 生成共享摘要</button>
    <button type="button" class="chip-btn" id="btn-add-task">+ 添加决策任务</button>
  `;
  renderSummaryStrip(ch.id);

  const stream = $("stream-body");
  if (threads.length === 0) {
    stream.innerHTML = `<div class="empty-box">频道 #${esc(ch.name)} 还没有帖子，在下方发一条消息或附带 Markdown / HTML 产物开始协作吧。</div>`;
  } else {
    stream.innerHTML = threads
      .map((t) => {
        const hl = store.highlightSeq === String(t.seq) ? "highlight" : "";
        const sourceBadge = t.sourceRef
          ? `<span class="badge-soft">${esc(platformShort(t.sourceRef.platform))} · ${esc(t.sourceRef.chatLabel)}</span>`
          : "";
        const statusBadge =
          t.runStatus === "running"
            ? `<span class="badge-soft running">Agent 运行中…</span>`
            : t.runStatus === "failed"
              ? `<span class="badge-soft danger">执行失败</span>`
              : "";
        return `<article class="card ${hl}" data-msg-seq="${esc(t.seq)}">
          <div class="card-head">
            <div class="card-meta">
              <span class="author">${esc(t.author)}</span>
              <span class="seq-tag">#${t.seq}</span>
              <span class="time-tag">${esc(fmtTime(t.createdAt))}</span>
              ${sourceBadge}
              ${statusBadge}
            </div>
            <button type="button" class="text-btn" data-pin-thread="${esc(t.id)}">${t.pinned ? "★ 已收藏" : "☆ 收藏"}</button>
          </div>
          <h3 class="card-title">${esc(t.title)}</h3>
          <div class="card-text">${esc(t.body)}</div>
          <div class="card-foot">
            <button type="button" class="chip-btn" data-open-thread="${esc(t.id)}">🧵 线程 (${t.replies.length})</button>
            ${
              t.artifact
                ? `<button type="button" class="chip-btn" data-preview-thread="${esc(t.id)}">📄 预览 ${esc(t.artifact.title)}</button>`
                : ""
            }
          </div>
        </article>`;
      })
      .join("");
  }

  const slot = $("composer-slot");
  slot.hidden = false;
  slot.innerHTML = `
    <form id="form-new-thread" class="composer-form">
      <textarea name="body" rows="2" placeholder="在 #${esc(ch.name)} 发布消息或提问…" required></textarea>
      ${
        store.showArtifactForm
          ? `<div class="artifact-drawer">
              <div class="artifact-grid">
                <input name="artTitle" placeholder="产物文件名（如 report.md / preview.html）" />
                <select name="artKind">
                  <option value="markdown">Markdown</option>
                  <option value="html">HTML 预览</option>
                  <option value="code">Code</option>
                  <option value="json">JSON</option>
                </select>
              </div>
              <textarea name="artContent" rows="4" placeholder="粘贴 Markdown / HTML / 代码内容，将在右侧与线程并排预览…"></textarea>
            </div>`
          : ""
      }
      <div class="composer-row">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <label class="check-label">
            <input type="checkbox" name="invokeAgent" checked />
            <span>同时唤醒 Penguin Agent 在线程内回复</span>
          </label>
          <button type="button" class="text-btn" id="btn-toggle-artifact">${store.showArtifactForm ? "收起产物附件" : "+ 附带并排预览产物"}</button>
        </div>
        <button type="submit" class="chip-btn primary">发布帖子</button>
      </div>
    </form>
  `;
}

function renderWorldScopeView(scopeKey) {
  const scope = store.world.scopes.find((s) => s.scopeKey === scopeKey);
  const label = scope
    ? scope.topicLabel
      ? `${scope.chatLabel} / ${scope.topicLabel}`
      : scope.chatLabel
    : scopeKey;
  const pf = scope?.platform || scopeKey.split("/")[0] || "im";

  $("view-title").textContent = `[${platformShort(pf)}] ${label}`;
  $("view-sub").textContent = `${scopeKey} · 实时桥接只读视图（按需生成摘要不刷屏）`;

  const msgResp = store.world.messagesByScope.get(scopeKey);
  const messages = Array.isArray(msgResp?.messages) ? msgResp.messages : [];

  $("view-actions").innerHTML = `
    <button type="button" class="chip-btn primary" id="btn-scope-summary" ${messages.length === 0 ? "disabled" : ""}>✨ 生成共享摘要（不刷屏）</button>
    <button type="button" class="chip-btn" id="btn-reload-scope">刷新记录</button>
  `;
  renderSummaryStrip(scopeKey);

  const stream = $("stream-body");
  if (!msgResp) {
    stream.innerHTML = `<div class="empty-box">正在从本机 World 引擎读取「${esc(label)}」近期消息…</div>`;
  } else if (messages.length === 0) {
    stream.innerHTML = `<div class="empty-box">该空间暂无已留存的历史记录（请确认空间开启了消息留存）。</div>`;
  } else {
    stream.innerHTML = messages
      .map((m) => {
        const hl = store.highlightSeq === String(m.id) ? "highlight" : "";
        const isOut = m.direction === "outbound";
        const sender = m.senderLabel || m.senderId || (isOut ? "机器人回复" : "群成员");
        const attCount = Array.isArray(m.attachments) ? m.attachments.length : 0;
        return `<article class="card ${hl}" data-msg-seq="${esc(m.id)}">
          <div class="card-head">
            <div class="card-meta">
              <span class="author">${esc(sender)}</span>
              <span class="seq-tag">#${esc(m.id)}</span>
              <span class="time-tag">${esc(fmtTime(m.createdAtMs))}</span>
              ${isOut ? `<span class="badge-soft">Bot 回复</span>` : ""}
              ${attCount > 0 ? `<span class="badge-soft">📎 ${attCount} 附件</span>` : ""}
            </div>
            <button type="button" class="text-btn" data-promote-msg="${esc(m.id)}">拉入本地线程 ↗</button>
          </div>
          <div class="card-text">${esc(m.body || "(附件消息)")}</div>
        </article>`;
      })
      .join("");
  }

  const slot = $("composer-slot");
  slot.hidden = false;
  slot.innerHTML = `
    <form id="form-world-send" class="composer-form">
      <textarea name="text" rows="2" placeholder="输入内容：可选择「仅在本地线程分析」或「显式发送到该外部平台」…"></textarea>
      <div class="composer-row">
        <span class="muted-xs">默认安全隔离：不会自动向外部群刷屏</span>
        <div style="display:flex;gap:8px">
          <button type="button" class="chip-btn" id="btn-discuss-locally">在本地频道问 Agent</button>
          <button type="submit" class="chip-btn primary">显式发送到 ${esc(platformShort(pf))}</button>
        </div>
      </div>
    </form>
  `;
}

function renderTasksView() {
  $("view-title").textContent = "统一决策收件箱（Tasks）";
  $("view-sub").textContent = "汇总 5 平台待审批、跨群 Agent 提问与本地看板任务；答复后自动回流原上下文";
  $("view-actions").innerHTML = `<button type="button" class="chip-btn primary" id="btn-add-task">+ 新建本地任务</button>`;
  $("summary-strip").hidden = true;
  $("composer-slot").hidden = true;

  const cards = [];

  // 1. World pending approvals
  for (const apr of store.world.approvals) {
    cards.push(`<article class="card">
      <div class="card-head">
        <div class="card-meta">
          <span class="badge-soft attention">World 审批 · ${esc(apr.kindLabel || apr.kind)}</span>
          <span class="time-tag">${esc(fmtTime(apr.createdAt))}</span>
        </div>
      </div>
      <h3 class="card-title">${esc(apr.title || apr.summary)}</h3>
      <div class="card-text">${esc(apr.summary || "")}${apr.impact ? `\n影响：${esc(apr.impact)}` : ""}</div>
      <div class="card-foot">
        <button type="button" class="chip-btn primary" data-resolve-apr="${esc(apr.id)}" data-decision="approved">批准执行</button>
        <button type="button" class="chip-btn danger" data-resolve-apr="${esc(apr.id)}" data-decision="rejected">拒绝</button>
      </div>
    </article>`);
  }

  // 2. World pending questions (world_ask_user)
  for (const q of store.world.questions) {
    const opts = Array.isArray(q.options) ? q.options : [];
    cards.push(`<article class="card">
      <div class="card-head">
        <div class="card-meta">
          <span class="badge-soft attention">跨平台提问</span>
          <span class="seq-tag">${esc(q.scopeKey || "")}</span>
          <span class="time-tag">${esc(fmtTime(q.createdAt))}</span>
        </div>
      </div>
      <h3 class="card-title">${esc(q.question)}</h3>
      <div class="card-foot">
        ${opts
          .map(
            (o) =>
              `<button type="button" class="chip-btn primary" data-answer-q="${esc(q.id)}" data-opt="${esc(o.id || o.label)}">${esc(o.label)}</button>`,
          )
          .join("")}
      </div>
    </article>`);
  }

  // 3. Native Workbench tasks
  for (const t of store.board.tasks) {
    const isDone = t.status === "answered";
    cards.push(`<article class="card">
      <div class="card-head">
        <div class="card-meta">
          <span class="badge-soft ${isDone ? "" : "attention"}">${isDone ? "已答复" : "看板待决策"} · ${esc(t.sourceLabel)}</span>
          <span class="time-tag">${esc(fmtTime(t.createdAt))}</span>
        </div>
        ${t.threadId ? `<button type="button" class="text-btn" data-open-thread="${esc(t.threadId)}">打开关联线程 ↗</button>` : ""}
      </div>
      <h3 class="card-title">${esc(t.question)}</h3>
      ${
        isDone
          ? `<div class="card-text">✅ 答复：${esc(t.answer)}</div>`
          : `<div class="card-foot">
              ${(t.options || [])
                .map(
                  (opt) =>
                    `<button type="button" class="chip-btn primary" data-answer-task="${esc(t.id)}" data-val="${esc(opt)}">${esc(opt)}</button>`,
                )
                .join("")}
              <button type="button" class="chip-btn" data-answer-task-custom="${esc(t.id)}">自定义答复…</button>
            </div>`
      }
    </article>`);
  }

  $("stream-body").innerHTML =
    cards.length > 0
      ? cards.join("")
      : `<div class="empty-box">当前 5 平台与本地看板均无待处理决策任务 🎉</div>`;
}

function renderSavedView() {
  $("view-title").textContent = "收藏线程（Saved Threads）";
  $("view-sub").textContent = "置顶保存的重要讨论与 Agent 分析，随时在右侧并排打开";
  $("view-actions").innerHTML = "";
  $("summary-strip").hidden = true;
  $("composer-slot").hidden = true;

  const pinned = store.board.threads.filter((t) => t.pinned);
  $("stream-body").innerHTML =
    pinned.length === 0
      ? `<div class="empty-box">暂无收藏线程。在频道帖子右上角点击「☆ 收藏」即可固定到这里。</div>`
      : pinned
          .map((t) => {
            const ch = store.board.channels.find((c) => c.id === t.channelId);
            return `<article class="card">
              <div class="card-head">
                <div class="card-meta">
                  <span class="badge-soft">#${esc(ch?.name || "general")}</span>
                  <span class="author">${esc(t.author)}</span>
                  <span class="time-tag">${esc(fmtTime(t.updatedAt))}</span>
                </div>
                <button type="button" class="text-btn" data-pin-thread="${esc(t.id)}">取消收藏</button>
              </div>
              <h3 class="card-title">${esc(t.title)}</h3>
              <div class="card-text">${esc(t.body.slice(0, 220))}</div>
              <div class="card-foot">
                <button type="button" class="chip-btn primary" data-open-thread="${esc(t.id)}">打开线程 (${t.replies.length})</button>
                ${t.artifact ? `<button type="button" class="chip-btn" data-preview-thread="${esc(t.id)}">📄 预览产物</button>` : ""}
              </div>
            </article>`;
          })
          .join("");
}

function renderDetailPane() {
  const shell = $("shell");
  const pane = $("detail-pane");
  shell.classList.toggle("has-detail", store.detail.open);
  pane.hidden = !store.detail.open;
  if (!store.detail.open) return;

  document.querySelectorAll("#detail-tabs .detail-tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === store.detail.tab);
  });

  const body = $("detail-body");
  const footer = $("detail-footer");
  footer.hidden = true;
  footer.innerHTML = "";

  if (store.detail.tab === "thread") {
    const th = store.board.threads.find((t) => t.id === store.detail.threadId);
    if (!th) {
      body.innerHTML = `<div class="empty-box">请选择一条消息打开线程讨论。</div>`;
      return;
    }
    const items = [
      `<article class="card">
        <div class="card-head">
          <div class="card-meta">
            <span class="author">${esc(th.author)}</span>
            <span class="seq-tag">#${th.seq}</span>
            <span class="time-tag">${esc(fmtTime(th.createdAt))}</span>
          </div>
          <button type="button" class="text-btn" data-pin-thread="${esc(th.id)}">${th.pinned ? "★ 已收藏" : "☆ 收藏"}</button>
        </div>
        <h3 class="card-title">${esc(th.title)}</h3>
        <div class="md-view">${renderMarkdown(th.body)}</div>
        ${
          th.artifact
            ? `<div class="card-foot"><button type="button" class="chip-btn" data-preview-artifact-inline="root">📄 并排预览 ${esc(th.artifact.title)}</button></div>`
            : ""
        }
      </article>`,
    ];

    for (const r of th.replies) {
      items.push(`<article class="card">
        <div class="card-head">
          <div class="card-meta">
            <span class="author">${esc(r.author)}</span>
            <span class="seq-tag">#${r.seq}</span>
            <span class="time-tag">${esc(fmtTime(r.at))}</span>
          </div>
        </div>
        <div class="md-view">${renderMarkdown(r.text)}</div>
        ${
          r.artifact
            ? `<div class="card-foot"><button type="button" class="chip-btn" data-preview-reply="${esc(r.id)}">📄 预览 ${esc(r.artifact.title)}</button></div>`
            : ""
        }
      </article>`);
    }

    if (th.runStatus === "running") {
      items.push(`<div class="card"><span class="badge-soft running">⏳ Penguin Agent 正在该线程中思考与执行…</span></div>`);
    } else if (th.runStatus === "failed") {
      items.push(`<div class="card"><span class="badge-soft danger">⚠️ 执行失败：${esc(th.runError || "未知错误")}</span></div>`);
    }
    body.innerHTML = items.join("");

    footer.hidden = false;
    footer.innerHTML = `
      <form id="form-thread-reply" class="composer-form">
        <textarea name="text" rows="2" placeholder="在线程内追问或补充结论…" required></textarea>
        <div class="composer-row">
          <label class="check-label">
            <input type="checkbox" name="invokeAgent" checked />
            <span>唤醒 Agent 回复</span>
          </label>
          <button type="submit" class="chip-btn primary" ${th.runStatus === "running" ? "disabled" : ""}>发送回复</button>
        </div>
      </form>
    `;
    return;
  }

  if (store.detail.tab === "preview") {
    const art = store.detail.artifact;
    if (!art) {
      body.innerHTML = `<div class="empty-box">点击任意帖子或回复里的「📄 预览」即可在此与线程并排阅读 Markdown / HTML / 代码。</div>`;
      return;
    }
    let contentHtml = "";
    if (art.kind === "html") {
      contentHtml = `<iframe class="html-sandbox" sandbox="" srcdoc="${esc(art.content)}"></iframe>`;
    } else if (art.kind === "markdown") {
      contentHtml = `<div class="card md-view">${renderMarkdown(art.content)}</div>`;
    } else {
      contentHtml = `<pre class="code-preview">${esc(art.content)}</pre>`;
    }
    body.innerHTML = `
      <div class="card-head" style="margin:0">
        <div class="card-meta">
          <span class="author">${esc(art.title)}</span>
          <span class="badge-soft">${esc(art.kind.toUpperCase())}</span>
        </div>
        <button type="button" class="text-btn" id="btn-copy-artifact">复制内容</button>
      </div>
      ${contentHtml}
    `;
    return;
  }

  if (store.detail.tab === "summary") {
    const sum = store.board.summaries.find((s) => s.id === store.detail.summaryId) || store.board.summaries[0];
    if (!sum) {
      body.innerHTML = `<div class="empty-box">点击顶部「✨ 生成共享摘要」即可由隔离 Agent 产出带原消息锚点的结构化摘要，绝不刷屏。</div>`;
      return;
    }
    body.innerHTML = `
      <article class="card">
        <div class="card-head">
          <div class="card-meta">
            <span class="author">${esc(sum.targetLabel)}</span>
            <span class="badge-soft ${sum.status === "running" ? "running" : sum.status === "failed" ? "danger" : ""}">${
              sum.status === "running" ? "生成中…" : sum.status === "failed" ? "失败" : `基于 ${sum.messageCount} 条记录`
            }</span>
          </div>
          <span class="time-tag">${esc(fmtTime(sum.updatedAt))}</span>
        </div>
        ${
          sum.status === "running"
            ? `<p class="muted-xs">正在隔离会话中提炼议题、结论与原消息锚点（不向外部群发消息）…</p>`
            : sum.status === "failed"
              ? `<p class="card-text">⚠️ ${esc(sum.error || "摘要生成失败")}</p>`
              : `<div class="md-view">${renderMarkdown(sum.body)}</div>`
        }
      </article>
    `;
  }
}

function renderAll() {
  renderRail();
  if (store.activeView.kind === "channel") renderChannelView(store.activeView.id);
  else if (store.activeView.kind === "world_scope") renderWorldScopeView(store.activeView.id);
  else if (store.activeView.kind === "tasks") renderTasksView();
  else if (store.activeView.kind === "saved") renderSavedView();
  renderDetailPane();
}

function jumpToSeq(seq) {
  store.highlightSeq = String(seq);
  renderAll();
  const target = document.querySelector(`[data-msg-seq="${CSS.escape(String(seq))}"]`);
  if (target) {
    target.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

async function triggerSummaryForCurrentView() {
  showError("");
  try {
    let payload;
    if (store.activeView.kind === "world_scope") {
      const scopeKey = store.activeView.id;
      const scope = store.world.scopes.find((s) => s.scopeKey === scopeKey);
      const msgs = store.world.messagesByScope.get(scopeKey)?.messages || [];
      payload = {
        targetType: "world_scope",
        targetId: scopeKey,
        targetLabel: scope ? `[${platformShort(scope.platform)}] ${scope.chatLabel}` : scopeKey,
        messages: msgs.map((m) => ({
          id: m.id,
          sender: m.senderLabel || m.senderId || "成员",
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
    if (!payload || payload.messages.length === 0) return;
    const res = await wbApi("/summaries", payload);
    store.board = res.state;
    store.detail = { open: true, tab: "summary", threadId: store.detail.threadId, artifact: store.detail.artifact, summaryId: res.summary.id };
    renderAll();
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  }
}

function bindEvents() {
  $("btn-refresh-all").addEventListener("click", () => void refreshAll());
  $("nav-tasks").addEventListener("click", () => {
    store.activeView = { kind: "tasks", id: "tasks" };
    renderAll();
  });
  $("nav-saved").addEventListener("click", () => {
    store.activeView = { kind: "saved", id: "saved" };
    renderAll();
  });
  $("btn-close-detail").addEventListener("click", () => {
    store.detail.open = false;
    renderDetailPane();
  });

  $("platform-filter").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pf]");
    if (!btn) return;
    store.platformFilter = btn.dataset.pf;
    renderRail();
  });

  $("detail-tabs").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tab]");
    if (!btn) return;
    store.detail.tab = btn.dataset.tab;
    renderDetailPane();
  });

  // Modals
  $("btn-new-channel").addEventListener("click", () => $("modal-channel").showModal());
  $("cancel-channel").addEventListener("click", () => $("modal-channel").close());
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

  // Global delegated click handler
  document.body.addEventListener("click", async (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const chBtn = target.closest("[data-open-channel]");
    if (chBtn) {
      store.activeView = { kind: "channel", id: chBtn.dataset.openChannel };
      store.highlightSeq = null;
      renderAll();
      return;
    }

    const scBtn = target.closest("[data-open-scope]");
    if (scBtn) {
      const scopeKey = scBtn.dataset.openScope;
      store.activeView = { kind: "world_scope", id: scopeKey };
      store.highlightSeq = null;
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

    if (target.id === "btn-channel-summary" || target.id === "btn-scope-summary") {
      await triggerSummaryForCurrentView();
      return;
    }

    if (target.id === "btn-reload-scope" && store.activeView.kind === "world_scope") {
      await loadScopeMessages(store.activeView.id).catch((err) => showError(String(err)));
      renderAll();
      return;
    }

    if (target.id === "btn-add-task") {
      $("modal-task").showModal();
      return;
    }

    if (target.id === "btn-toggle-artifact") {
      store.showArtifactForm = !store.showArtifactForm;
      renderAll();
      return;
    }

    if (target.id === "btn-copy-artifact" && store.detail.artifact) {
      await navigator.clipboard?.writeText(store.detail.artifact.content).catch(() => {});
      target.textContent = "已复制";
      setTimeout(() => {
        target.textContent = "复制内容";
      }, 1200);
      return;
    }

    // Promote an external World message into a native Workbench thread with Agent!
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
            title: `[${platformShort(scope?.platform || "im")}] ${m.senderLabel || "成员"} #${m.id}`,
            body: m.body || "(附件消息)",
            sourceRef: {
              platform: scope?.platform || "world",
              scopeKey,
              chatLabel: scope?.chatLabel || scopeKey,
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

    // Discuss current external scope locally in native thread (zero external send!)
    if (target.id === "btn-discuss-locally" && store.activeView.kind === "world_scope") {
      const ta = document.querySelector("#form-world-send textarea");
      const text = ta ? ta.value.trim() : "";
      if (!text) return;
      const scopeKey = store.activeView.id;
      const scope = store.world.scopes.find((s) => s.scopeKey === scopeKey);
      try {
        const res = await wbApi("/threads", {
          channelId: store.board.channels[0]?.id || "ch_general",
          title: `围绕「${scope?.chatLabel || scopeKey}」的本地讨论`,
          body: text,
          sourceRef: { platform: scope?.platform || "world", scopeKey, chatLabel: scope?.chatLabel || scopeKey },
          invokeAgent: true,
        });
        if (ta) ta.value = "";
        store.board = res.state;
        store.detail = { open: true, tab: "thread", threadId: res.thread.id, artifact: null, summaryId: store.detail.summaryId };
        renderAll();
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    // Resolve World approval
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

    // Answer World cross-platform question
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

    // Answer native Workbench task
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
      return;
    }

    const tCustom = target.closest("[data-answer-task-custom]");
    if (tCustom) {
      const answer = window.prompt("请输入你的决策答复（将自动回流至关联线程）：");
      if (!answer || !answer.trim()) return;
      try {
        const res = await wbApi(`/tasks/${encodeURIComponent(tCustom.dataset.answerTaskCustom)}/answer`, {
          answer: answer.trim(),
        });
        store.board = res.state;
        renderAll();
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
    }
  });

  // Delegated form submissions
  document.body.addEventListener("submit", async (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement)) return;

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
          store.detail = { open: true, tab: "thread", threadId: res.thread.id, artifact: res.thread.artifact || null, summaryId: store.detail.summaryId };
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
      if (!window.confirm(`确认向外部空间「${scopeKey}」发送这条消息吗？`)) return;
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
  // Lightweight polling only when an Agent thread or summary is actively running
  store.pollTimer = window.setInterval(() => {
    const hasRunning =
      store.board.threads.some((t) => t.runStatus === "running") ||
      store.board.summaries.some((s) => s.status === "running");
    if (hasRunning) {
      void loadBoardState().then(() => renderAll()).catch(() => {});
    }
  }, 2500);
}

void boot();
