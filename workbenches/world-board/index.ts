import type { WorkbenchPackage, WorkbenchResponse } from "@prismshadow/penguin-server/plugin";

type ArtifactKind = "markdown" | "html" | "code" | "json";

type Artifact = {
  id: string;
  title: string;
  kind: ArtifactKind;
  content: string;
};

type ThreadReply = {
  id: string;
  seq: number;
  role: "user" | "agent" | "system";
  author: string;
  text: string;
  artifact?: Artifact;
  at: string;
};

type BoardThread = {
  id: string;
  channelId: string;
  seq: number;
  title: string;
  author: string;
  role: "user" | "agent";
  body: string;
  artifact?: Artifact;
  sourceRef?: {
    platform: string;
    scopeKey: string;
    chatLabel: string;
    messageId?: number | string;
  };
  pinned: boolean;
  sessionId?: string;
  runStatus: "idle" | "running" | "failed";
  runError?: string | null;
  replies: ThreadReply[];
  createdAt: string;
  updatedAt: string;
};

type BoardChannel = {
  id: string;
  name: string;
  description: string;
  createdAt: string;
};

type BoardSummary = {
  id: string;
  targetType: "channel" | "thread" | "world_scope";
  targetId: string;
  targetLabel: string;
  status: "running" | "ready" | "failed";
  sessionId: string;
  body: string;
  error?: string | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
};

type BoardTask = {
  id: string;
  threadId?: string;
  channelId?: string;
  sourceLabel: string;
  question: string;
  options: string[];
  status: "pending" | "answered";
  answer?: string;
  createdAt: string;
  updatedAt: string;
};

type BoardState = {
  version: 1;
  nextSeq: number;
  channels: BoardChannel[];
  threads: BoardThread[];
  summaries: BoardSummary[];
  tasks: BoardTask[];
};

type Subscribe = (
  sessionId: string,
  listener: (record: {
    origin?: string[];
    payload: { type?: unknown; error_code?: unknown };
  }) => void,
) => () => void;

const IDLE_CHECK_MS = 50;
const IDLE_CHECKS = 40;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function createInitialState(): BoardState {
  const now = new Date().toISOString();
  return {
    version: 1,
    nextSeq: 3,
    channels: [
      {
        id: "ch_general",
        name: "general",
        description: "主协作频道：记录进展、与 AI 深入讨论或承接外部群聊的话题",
        createdAt: now,
      },
      {
        id: "ch_research",
        name: "research",
        description: "调研与文档审阅：适合并排查看长文报告、代码片段与 HTML 预览",
        createdAt: now,
      },
    ],
    threads: [
      {
        id: "th_welcome",
        channelId: "ch_general",
        seq: 1,
        title: "欢迎来到协作看板",
        author: "Penguin",
        role: "agent",
        body:
          "这里把你的本地 AI 协作和已接入的多平台群聊收进同一个安静工作台：\n" +
          "- 在左侧任选一个已接入的外部群聊，点击「生成私密摘要」，AI 只在右侧栏为你提炼重点，不会往群里刷屏；\n" +
          "- 看到想深挖的群消息，点击「带去和 AI 聊」，即可拉回本地独立线程讨论；\n" +
          "- 帖子或 AI 生成的 Markdown 报告与 HTML 网页，可以直接在右侧「文档预览」并排查看；\n" +
          "- 左侧「待处理任务」统一汇集各平台的审批请求与提问，点一下完成批复。",
        artifact: {
          id: "art_welcome_guide",
          title: "快速上手指南.md",
          kind: "markdown",
          content:
            "# 协作看板快速上手\n\n" +
            "## 常用场景\n" +
            "1. **安静看群与私密摘要**：打开任意 QQ / 飞书 / GitHub / Discord / Telegram 群聊，一键提炼重点并附带原消息跳转定位，不打扰群友。\n" +
            "2. **把长话题拉回本地深聊**：点任意群消息右上角的「带去和 AI 聊」，自动建线程并唤醒 AI，支持持续追问。\n" +
            "3. **文档与网页并排预览**：支持 `Markdown`、`HTML`、`Code`、`JSON` 与讨论线程并排阅读。\n" +
            "4. **集中处理审批与提问**：所有待拍板事项统一收口在「待处理任务」，批复后自动回流原对话。\n",
        },
        pinned: true,
        runStatus: "idle",
        runError: null,
        replies: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
    summaries: [],
    tasks: [],
  };
}

function asString(v: unknown, maxLen = 20000): string {
  return typeof v === "string" ? v.trim().slice(0, maxLen) : "";
}

function parseArtifact(raw: unknown): Artifact | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  const content = typeof obj.content === "string" ? obj.content.trim() : "";
  if (!content) return undefined;
  const rawKind = asString(obj.kind, 20).toLowerCase();
  const kind: ArtifactKind =
    rawKind === "html" || rawKind === "code" || rawKind === "json" ? rawKind : "markdown";
  const defaultTitle =
    kind === "html" ? "preview.html" : kind === "json" ? "data.json" : kind === "code" ? "snippet.txt" : "note.md";
  return {
    id: "art_" + crypto.randomUUID().slice(0, 8),
    title: asString(obj.title, 120) || defaultTitle,
    kind,
    content: content.slice(0, 120000),
  };
}

function detectArtifactInAgentReply(text: string): Artifact | undefined {
  const htmlMatch = /```html\s*\n([\s\S]{40,}?)\n```/i.exec(text);
  if (htmlMatch?.[1]) {
    return {
      id: "art_" + crypto.randomUUID().slice(0, 8),
      title: "agent-preview.html",
      kind: "html",
      content: htmlMatch[1].trim(),
    };
  }
  const mdMatch = /```markdown\s*\n([\s\S]{40,}?)\n```/i.exec(text);
  if (mdMatch?.[1]) {
    return {
      id: "art_" + crypto.randomUUID().slice(0, 8),
      title: "agent-report.md",
      kind: "markdown",
      content: mdMatch[1].trim(),
    };
  }
  return undefined;
}

export default {
  modules: {
    Workbench: {
      create({ use }) {
        const host = use.host;
        let pending: Promise<unknown> = Promise.resolve();
        const locked = <T>(fn: () => Promise<T>): Promise<T> => {
          const next = pending.then(fn);
          pending = next.catch(() => undefined);
          return next;
        };

        const read = (): BoardState => {
          const raw = host.getState() as Partial<BoardState> | null;
          if (!raw || raw.version !== 1 || !Array.isArray(raw.channels)) {
            return createInitialState();
          }
          const state: BoardState = structuredClone({
            version: 1 as const,
            nextSeq: typeof raw.nextSeq === "number" ? raw.nextSeq : 10,
            channels: raw.channels,
            threads: Array.isArray(raw.threads) ? raw.threads : [],
            summaries: Array.isArray(raw.summaries) ? raw.summaries : [],
            tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
          });
          // Smoothly refresh the untouched initial welcome seed if it came from an older template
          const welcome = state.threads.find((t) => t.id === "th_welcome");
          if (welcome && welcome.author === "System" && welcome.replies.length === 0) {
            const fresh = createInitialState().threads[0];
            welcome.title = fresh.title;
            welcome.author = fresh.author;
            welcome.body = fresh.body;
            welcome.artifact = fresh.artifact;
          }
          return state;
        };

        const save = (state: BoardState) => host.setState(state);

        const subscribe = (host as unknown as { subscribe?: unknown }).subscribe;
        const live = typeof subscribe === "function" ? (subscribe as Subscribe).bind(host) : null;
        const following = new Map<string, () => void>();

        const unfollow = (sessionId: string) => {
          following.get(sessionId)?.();
          following.delete(sessionId);
        };

        const isIdle = (sessionId: string) => {
          try {
            return host.sessionStatus(sessionId) === "idle";
          } catch {
            return true;
          }
        };

        const reconcileThread = async (state: BoardState, thread: BoardThread): Promise<boolean> => {
          if (thread.runStatus !== "running" || !thread.sessionId) return false;
          try {
            const res = await host.sessionResult(thread.sessionId);
            if (res.status === "running") return false;
            const now = new Date().toISOString();
            if (res.status === "completed") {
              const replyText = res.text.trim() || "(已完成，无正文输出)";
              const detected = detectArtifactInAgentReply(replyText);
              thread.replies.push({
                id: "rep_" + crypto.randomUUID().slice(0, 8),
                seq: state.nextSeq++,
                role: "agent",
                author: "Penguin Agent",
                text: replyText,
                ...(detected ? { artifact: detected } : {}),
                at: now,
              });
              thread.runStatus = "idle";
              thread.runError = null;
            } else {
              thread.runStatus = "failed";
              thread.runError = res.error || "Agent 执行失败";
            }
            thread.updatedAt = now;
            unfollow(thread.sessionId);
            return true;
          } catch (err) {
            thread.runStatus = "failed";
            thread.runError = err instanceof Error ? err.message : String(err);
            thread.updatedAt = new Date().toISOString();
            unfollow(thread.sessionId);
            return true;
          }
        };

        const reconcileSummary = async (summary: BoardSummary): Promise<boolean> => {
          if (summary.status !== "running") return false;
          try {
            const res = await host.sessionResult(summary.sessionId);
            if (res.status === "running") return false;
            const now = new Date().toISOString();
            if (res.status === "completed") {
              summary.status = "ready";
              summary.body = res.text.trim() || "(无摘要输出)";
              summary.error = null;
            } else {
              summary.status = "failed";
              summary.error = res.error || "摘要生成失败";
            }
            summary.updatedAt = now;
            unfollow(summary.sessionId);
            return true;
          } catch (err) {
            summary.status = "failed";
            summary.error = err instanceof Error ? err.message : String(err);
            summary.updatedAt = new Date().toISOString();
            unfollow(summary.sessionId);
            return true;
          }
        };

        const settleSession = async (sessionId: string) => {
          for (let i = 0; i < IDLE_CHECKS && !isIdle(sessionId); i++) await sleep(IDLE_CHECK_MS);
          await locked(async () => {
            const state = read();
            let changed = false;
            const th = state.threads.find((t) => t.sessionId === sessionId && t.runStatus === "running");
            if (th && (await reconcileThread(state, th))) changed = true;
            const sum = state.summaries.find((s) => s.sessionId === sessionId && s.status === "running");
            if (sum && (await reconcileSummary(sum))) changed = true;
            if (!th && !sum) unfollow(sessionId);
            if (changed) await save(state);
          });
        };

        const followSession = (sessionId: string) => {
          if (!live || following.has(sessionId)) return;
          try {
            const stop = live(sessionId, (record) => {
              if (record.origin?.length) return;
              if (record.payload.type !== "task_end") return;
              settleSession(sessionId).catch((e) => host.log(`board settle failed: ${String(e)}`));
            });
            following.set(sessionId, stop);
          } catch {
            // GET /state reconciles as fallback
          }
        };

        const boot = read();
        for (const t of boot.threads) if (t.runStatus === "running" && t.sessionId) followSession(t.sessionId);
        for (const s of boot.summaries) if (s.status === "running") followSession(s.sessionId);

        const runAgentForThread = async (state: BoardState, thread: BoardThread, promptText: string) => {
          if (!thread.sessionId) {
            const created = await host.createSession();
            thread.sessionId = created.sessionId;
          }
          thread.runStatus = "running";
          thread.runError = null;
          thread.updatedAt = new Date().toISOString();
          await save(state);
          followSession(thread.sessionId);
          try {
            await host.run(thread.sessionId, [{ text: promptText }]);
          } catch (err) {
            unfollow(thread.sessionId);
            thread.runStatus = "failed";
            thread.runError = err instanceof Error ? err.message : String(err);
            await save(state);
          }
        };

        return {
          api: {
            main: {
              async handle(req): Promise<WorkbenchResponse> {
                return locked(async () => {
                  const state = read();

                  if (req.method === "GET" && req.path === "/state") {
                    let changed = false;
                    for (const t of state.threads) {
                      if (t.runStatus === "running" && (await reconcileThread(state, t))) changed = true;
                    }
                    for (const s of state.summaries) {
                      if (s.status === "running" && (await reconcileSummary(s))) changed = true;
                    }
                    if (changed || host.getState() === null) await save(state);
                    return { body: state };
                  }

                  const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;

                  if (req.method === "POST" && req.path === "/channels") {
                    const rawName = asString(body.name, 40)
                      .toLowerCase()
                      .replace(/[^a-z0-9_\u4e00-\u9fa5-]+/g, "-")
                      .replace(/^-+|-+$/g, "");
                    if (!rawName) return { status: 400, body: { error: "频道名称不能为空" } };
                    if (state.channels.some((c) => c.name === rawName)) {
                      return { status: 409, body: { error: `频道 #${rawName} 已存在` } };
                    }
                    const ch: BoardChannel = {
                      id: "ch_" + crypto.randomUUID().slice(0, 8),
                      name: rawName,
                      description: asString(body.description, 160) || "人机协作频道",
                      createdAt: new Date().toISOString(),
                    };
                    state.channels.push(ch);
                    await save(state);
                    return { status: 201, body: { channel: ch, state } };
                  }

                  if (req.method === "POST" && req.path === "/threads") {
                    const channelId = asString(body.channelId, 80) || state.channels[0]?.id || "ch_general";
                    const text = asString(body.body, 20000);
                    if (!text) return { status: 400, body: { error: "消息内容不能为空" } };
                    const title = asString(body.title, 120) || text.split(/\r?\n/)[0].slice(0, 60);
                    const artifact = parseArtifact(body.artifact);
                    const invokeAgent = body.invokeAgent === true;
                    const now = new Date().toISOString();
                    const rawRef =
                      body.sourceRef && typeof body.sourceRef === "object"
                        ? (body.sourceRef as Record<string, unknown>)
                        : null;
                    const sourceRef =
                      rawRef && typeof rawRef.scopeKey === "string"
                        ? {
                            platform: asString(rawRef.platform, 32) || "world",
                            scopeKey: asString(rawRef.scopeKey, 240),
                            chatLabel: asString(rawRef.chatLabel, 120) || asString(rawRef.scopeKey, 120),
                            ...(rawRef.messageId !== undefined ? { messageId: rawRef.messageId as number | string } : {}),
                          }
                        : undefined;

                    const thread: BoardThread = {
                      id: "th_" + crypto.randomUUID().slice(0, 8),
                      channelId,
                      seq: state.nextSeq++,
                      title,
                      author: asString(body.author, 60) || "Owner",
                      role: "user",
                      body: text,
                      ...(artifact ? { artifact } : {}),
                      ...(sourceRef ? { sourceRef } : {}),
                      pinned: body.pinned === true,
                      runStatus: "idle",
                      runError: null,
                      replies: [],
                      createdAt: now,
                      updatedAt: now,
                    };
                    state.threads.unshift(thread);
                    await save(state);

                    if (invokeAgent) {
                      const prompt = [
                        `你正在 Penguin 协作看板（#${state.channels.find((c) => c.id === channelId)?.name || channelId}）的一个线程中协作。`,
                        ...(sourceRef ? [`来源外部空间：${sourceRef.platform} · ${sourceRef.chatLabel} (${sourceRef.scopeKey})`] : []),
                        `线程标题：${title}`,
                        "",
                        text,
                        ...(artifact ? ["", `附带产物（${artifact.title} / ${artifact.kind}）：`, artifact.content.slice(0, 12000)] : []),
                        "",
                        "请给出清晰、结构化、可直接落地的回答。如需展示网页预览，可输出单个 ```html 代码块，界面会自动在侧栏安全渲染。",
                      ].join("\n");
                      await runAgentForThread(state, thread, prompt);
                    }
                    return { status: 201, body: { thread, state } };
                  }

                  const replyMatch = /^\/threads\/([^/]+)\/replies$/.exec(req.path);
                  if (req.method === "POST" && replyMatch) {
                    const thread = state.threads.find((t) => t.id === replyMatch[1]);
                    if (!thread) return { status: 404, body: { error: "未找到该线程" } };
                    const text = asString(body.text, 20000);
                    if (!text) return { status: 400, body: { error: "回复内容不能为空" } };
                    const artifact = parseArtifact(body.artifact);
                    const now = new Date().toISOString();
                    const reply: ThreadReply = {
                      id: "rep_" + crypto.randomUUID().slice(0, 8),
                      seq: state.nextSeq++,
                      role: "user",
                      author: asString(body.author, 60) || "Owner",
                      text,
                      ...(artifact ? { artifact } : {}),
                      at: now,
                    };
                    thread.replies.push(reply);
                    thread.updatedAt = now;
                    await save(state);

                    if (body.invokeAgent === true) {
                      if (thread.runStatus === "running") {
                        return { status: 409, body: { error: "该线程的 Agent 仍在运行中，请稍候" } };
                      }
                      const prompt = thread.sessionId
                        ? [
                            text,
                            ...(artifact ? ["", `附带产物（${artifact.title}）：`, artifact.content.slice(0, 10000)] : []),
                          ].join("\n")
                        : [
                            `线程标题：${thread.title}`,
                            `原帖内容：${thread.body}`,
                            ...thread.replies.slice(-6).map((r) => `[${r.author}] ${r.text}`),
                            "",
                            "请基于以上线程上下文回复最新追问。",
                          ].join("\n");
                      await runAgentForThread(state, thread, prompt);
                    }
                    return { status: 201, body: { thread, reply, state } };
                  }

                  const pinMatch = /^\/threads\/([^/]+)\/pin$/.exec(req.path);
                  if (req.method === "POST" && pinMatch) {
                    const thread = state.threads.find((t) => t.id === pinMatch[1]);
                    if (!thread) return { status: 404, body: { error: "未找到该线程" } };
                    thread.pinned = typeof body.pinned === "boolean" ? body.pinned : !thread.pinned;
                    thread.updatedAt = new Date().toISOString();
                    await save(state);
                    return { body: { thread, state } };
                  }

                  if (req.method === "POST" && req.path === "/summaries") {
                    const targetType =
                      body.targetType === "channel" || body.targetType === "thread" ? body.targetType : "world_scope";
                    const targetId = asString(body.targetId, 300);
                    const targetLabel = asString(body.targetLabel, 140) || targetId;
                    const rawMsgs = Array.isArray(body.messages) ? body.messages : [];
                    if (!targetId || rawMsgs.length === 0) {
                      return { status: 400, body: { error: "缺少待摘要的消息列表" } };
                    }
                    const lines = rawMsgs.slice(-60).map((m) => {
                      const rec = (m && typeof m === "object" ? m : {}) as Record<string, unknown>;
                      const id = rec.id ?? rec.seq ?? "?";
                      const sender = asString(rec.sender, 40) || "成员";
                      const msgText = asString(rec.body, 400).replace(/\s+/g, " ");
                      return `[#${id}] ${sender}: ${msgText}`;
                    });
                    const customFocus = asString(body.prompt, 500);
                    const prompt = [
                      `请为「${targetLabel}」的以下 ${lines.length} 条记录生成一份简洁、结构化的 Markdown 共享摘要（仅供工作台展示，不要调用任何外部发送工具）。`,
                      "要求：",
                      "1. 开头用 1 句话给出核心结论；",
                      "2. 用要点列出关键议题、共识决定和待跟进项（没有则省略，严禁编造）；",
                      "3. 引用具体发言时保留 `[#消息编号]` 锚点格式（例如 `[#1810]`），方便工作台点击跳转到原消息。",
                      ...(customFocus ? [`4. 额外关注方向：${customFocus}`] : []),
                      "",
                      "【原始消息】",
                      ...lines,
                    ].join("\n");

                    const { sessionId } = await host.createSession();
                    const now = new Date().toISOString();
                    const summary: BoardSummary = {
                      id: "sum_" + crypto.randomUUID().slice(0, 8),
                      targetType,
                      targetId,
                      targetLabel,
                      status: "running",
                      sessionId,
                      body: "",
                      error: null,
                      messageCount: lines.length,
                      createdAt: now,
                      updatedAt: now,
                    };
                    state.summaries.unshift(summary);
                    if (state.summaries.length > 40) state.summaries.length = 40;
                    await save(state);
                    followSession(sessionId);
                    try {
                      await host.run(sessionId, [{ text: prompt }]);
                    } catch (err) {
                      unfollow(sessionId);
                      summary.status = "failed";
                      summary.error = err instanceof Error ? err.message : String(err);
                      await save(state);
                    }
                    return { status: 201, body: { summary, state } };
                  }

                  if (req.method === "POST" && req.path === "/tasks") {
                    const question = asString(body.question, 1000);
                    if (!question) return { status: 400, body: { error: "决策问题描述不能为空" } };
                    const options = Array.isArray(body.options)
                      ? body.options.map((o) => asString(o, 80)).filter(Boolean).slice(0, 5)
                      : [];
                    const now = new Date().toISOString();
                    const task: BoardTask = {
                      id: "tsk_" + crypto.randomUUID().slice(0, 8),
                      ...(asString(body.threadId, 80) ? { threadId: asString(body.threadId, 80) } : {}),
                      ...(asString(body.channelId, 80) ? { channelId: asString(body.channelId, 80) } : {}),
                      sourceLabel: asString(body.sourceLabel, 100) || "协作看板",
                      question,
                      options,
                      status: "pending",
                      createdAt: now,
                      updatedAt: now,
                    };
                    state.tasks.unshift(task);
                    await save(state);
                    return { status: 201, body: { task, state } };
                  }

                  const answerMatch = /^\/tasks\/([^/]+)\/answer$/.exec(req.path);
                  if (req.method === "POST" && answerMatch) {
                    const task = state.tasks.find((t) => t.id === answerMatch[1]);
                    if (!task) return { status: 404, body: { error: "未找到该任务" } };
                    const answer = asString(body.answer, 4000);
                    if (!answer) return { status: 400, body: { error: "回答内容不能为空" } };
                    const now = new Date().toISOString();
                    task.status = "answered";
                    task.answer = answer;
                    task.updatedAt = now;
                    if (task.threadId) {
                      const th = state.threads.find((t) => t.id === task.threadId);
                      if (th) {
                        th.replies.push({
                          id: "rep_" + crypto.randomUUID().slice(0, 8),
                          seq: state.nextSeq++,
                          role: "system",
                          author: "决策收件箱回流",
                          text: `已答复任务「${task.question}」：\n${answer}`,
                          at: now,
                        });
                        th.updatedAt = now;
                      }
                    }
                    await save(state);
                    return { body: { task, state } };
                  }

                  return { status: 404, body: { error: `Unknown route: ${req.method} ${req.path}` } };
                });
              },
            },
          },
        };
      },
    },
  },
} satisfies WorkbenchPackage;
