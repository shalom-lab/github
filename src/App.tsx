import { useEffect, useRef, useState } from "react";
import {
  clearRepo,
  clearToken,
  readRepo,
  readToken,
  saveRepo,
  saveToken,
} from "./lib/byok";
import {
  ConfirmDialog,
  type ConfirmRequest,
} from "./lib/ConfirmDialog";
import {
  injectSecrets,
  listRepos,
  type RepoItem,
  verifyToken,
} from "./lib/github";
import {
  deleteTemplate,
  getActiveTemplateId,
  listTemplates,
  saveNamedTemplate,
  setActiveTemplateId,
  type SecretsTemplate,
} from "./lib/idb";
import { parseSecretsText } from "./lib/parseSecrets";

import {
  ArrowRight, BookOpen, Check, ChevronDown, Eye, EyeOff, FileCode, FileStack,
  KeyRound, Maximize2, Minimize2, Settings2, ShieldCheck, SquareTerminal, Trash2,
} from "lucide-react";
import { RepoPicker } from "./lib/RepoPicker";

type Status = { kind: "idle" | "ok" | "err" | "busy"; text: string };
type TabId = "inject" | "templates" | "settings" | "help";

const NAV = {
  inject: { label: "注入", icon: SquareTerminal, title: "注入 Secrets", hint: "选择目标仓库，批量写入 GitHub Actions Secrets。" },
  templates: { label: "模板", icon: FileStack, title: "密钥模板", hint: "模板仅保存在当前浏览器，保留注释和空行。" },
  settings: { label: "设置", icon: Settings2, title: "连接 GitHub", hint: "使用个人访问令牌（PAT）获取可访问的仓库。" },
  help: { label: "说明", icon: BookOpen, title: "使用说明", hint: "从连接 GitHub 到首次写入密钥。" },
};

export default function App() {
  const [tab, setTab] = useState<TabId>("inject");
  const [savedToken, setSavedToken] = useState(readToken);
  const [tokenInput, setTokenInput] = useState(savedToken);
  const [login, setLogin] = useState("");
  const [repos, setRepos] = useState<RepoItem[]>([]);
  const [selectedRepo, setSelectedRepo] = useState("");
  const [secretsText, setSecretsText] = useState("");
  const [templateText, setTemplateText] = useState("");
  const [templates, setTemplates] = useState<SecretsTemplate[]>([]);
  const [activeTemplateId, setActiveId] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [previewId, setPreviewId] = useState("");
  const [settingsStatus, setSettingsStatus] = useState<Status>(
    savedToken ? { kind: "busy", text: "正在验证 Token…" } : { kind: "idle", text: "" },
  );
  const [injectStatus, setInjectStatus] = useState<Status>({
    kind: "idle",
    text: "",
  });
  const [idbStatus, setIdbStatus] = useState<Status>({ kind: "idle", text: "" });
  const [showToken, setShowToken] = useState(false);
  const [confirmState, setConfirmState] = useState<
    (ConfirmRequest & { resolve: (ok: boolean) => void }) | null
  >(null);

  function askConfirm(req: ConfirmRequest) {
    return new Promise<boolean>(resolve => setConfirmState({ ...req, resolve }));
  }

  function closeConfirm(ok: boolean) {
    confirmState?.resolve(ok);
    setConfirmState(null);
  }

  function editTemplate(row?: SecretsTemplate) {
    setPreviewId(row?.id ?? "");
    setTemplateName(row?.name ?? "");
    setTemplateText(row?.json ?? "");
  }

  function applyTemplate(row?: SecretsTemplate) {
    setActiveId(row?.id ?? "");
    if (row) setSecretsText(row.json);
    setInjectStatus({ kind: "idle", text: "" });
  }

  function connect(token: string, signal?: AbortSignal) {
    return verifyToken(token, signal).then(async user => {
      if (signal?.aborted) return;
      setSettingsStatus({ kind: "busy", text: "正在加载仓库…" });
      const list = await listRepos(token, signal);
      if (signal?.aborted) return;
      const preferred = token === readToken() ? readRepo() : "";
      const selected = list.find(r => r.full_name === preferred);
      if (!selected) clearRepo();
      if (!signal) {
        saveToken(token);
        setSavedToken(token);
        setShowToken(false);
        setTab("inject");
      }
      setSelectedRepo(selected?.full_name ?? "");
      setLogin(user.login);
      setRepos(list);
      setSettingsStatus({ kind: "ok", text: `已连接 @${user.login}，共 ${list.length} 个仓库` });
      setInjectStatus({ kind: "idle", text: "" });
    }).catch((e: unknown) => {
      if (signal?.aborted) return;
      setLogin("");
      setRepos([]);
      setSelectedRepo("");
      setSettingsStatus({ kind: "err", text: e instanceof Error ? e.message : String(e) });
      setTab("settings");
    });
  }

  useEffect(() => {
    const controller = new AbortController();
    const token = readToken();
    if (token) void connect(token, controller.signal);
    Promise.all([listTemplates(), getActiveTemplateId()]).then(([rows, active]) => {
      if (controller.signal.aborted) return;
      setTemplates(rows);
      const chosen = active === "__none__" ? undefined : rows.find(t => t.id === active) ?? rows[0];
      editTemplate(chosen);
      applyTemplate(chosen);
    }).catch(() => {
      if (controller.signal.aborted) return;
      setIdbStatus({ kind: "err", text: "无法读取本地模板，请检查浏览器存储权限。" });
    });
    return () => controller.abort();
  }, []);

  async function onClearToken() {
    const ok = await askConfirm({
      title: "清除 Token",
      message: "确定清除本机保存的 GitHub PAT？仓库列表也会一并清空。",
      confirmLabel: "清除",
      danger: true,
    });
    if (!ok) return;
    clearToken();
    clearRepo();
    setShowToken(false);
    setInjectStatus({ kind: "idle", text: "" });
    setSavedToken("");
    setTokenInput("");
    setLogin("");
    setRepos([]);
    setSelectedRepo("");
    setSettingsStatus({ kind: "ok", text: "已清除 Token" });
  }

  async function onSelectTemplate(id: string) {
    const row = templates.find(t => t.id === id);
    setIdbStatus({ kind: "busy", text: "正在选用模板…" });
    try {
      await setActiveTemplateId(id || "__none__");
      applyTemplate(row);
      if (row) editTemplate(row);
      setIdbStatus({ kind: "idle", text: "" });
      setTab("inject");
    } catch {
      setIdbStatus({ kind: "err", text: "无法保存模板选择，请检查浏览器存储权限。" });
    }
  }

  async function onSaveTemplate(asNew: boolean) {
    setIdbStatus({ kind: "busy", text: "保存中…" });
    try {
      parseSecretsText(templateText);
      const name = templateName.trim() || `模板 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;
      const saved = await saveNamedTemplate(name, templateText, asNew ? undefined : previewId);
      setTemplates([saved, ...templates.filter(t => t.id !== saved.id)]);
      editTemplate(saved);
      applyTemplate(saved);
      setIdbStatus({ kind: "ok", text: `已保存并选用「${saved.name}」` });
    } catch (e) {
      setIdbStatus({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    }
  }

  async function onDeleteTemplate(id: string) {
    const row = templates.find((t) => t.id === id);
    if (!row) return;
    const ok = await askConfirm({
      title: "删除模板",
      message: `确定删除模板「${row.name}」？此操作不可恢复。`,
      confirmLabel: "删除",
      danger: true,
    });
    if (!ok) return;
    setIdbStatus({ kind: "busy", text: "删除中…" });
    try {
      await deleteTemplate(id);
      const remaining = templates.filter((t) => t.id !== id);
      setTemplates(remaining);
      if (previewId === id) editTemplate(remaining[0]);
      if (activeTemplateId === id) {
        applyTemplate();
        if (secretsText === row.json) setSecretsText("");
      }
      setIdbStatus({ kind: "ok", text: `已删除「${row.name}」` });
    } catch (e) {
      setIdbStatus({
        kind: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    }
  }

  async function onInject() {
    const token = savedToken;
    if (!token) {
      setInjectStatus({ kind: "err", text: "请先到「设置」保存 GitHub PAT" });
      setTab("settings");
      return;
    }
    if (!repos.some(r => r.full_name === selectedRepo)) {
      setInjectStatus({ kind: "err", text: "请选择目标仓库" });
      return;
    }
    let secrets: Record<string, string>;
    try {
      // # comments ignored; empty values skipped so blanks in templates don't overwrite.
      secrets = parseSecretsText(secretsText, { skipEmpty: true });
    } catch (e) {
      setInjectStatus({
        kind: "err",
        text: e instanceof Error ? e.message : String(e),
      });
      return;
    }
    const keys = Object.keys(secrets);
    if (!keys.length) {
      setInjectStatus({
        kind: "err",
        text: "没有可注入的键值对（# 注释与空值已忽略）",
      });
      return;
    }
    const ok = await askConfirm({
      title: "确认注入",
      message: `将向 ${selectedRepo} 写入 ${keys.length} 个密钥，已有同名密钥将被覆盖。`,
      detail: keys.join("\n"),
      confirmLabel: "注入",
    });
    if (!ok) return;

    setInjectStatus({ kind: "busy", text: `正在注入 ${keys.length} 个 Secret…` });
    try {
      const results = await injectSecrets(token, selectedRepo, secrets);
      const failed = results.filter((r) => !r.ok);
      if (failed.length) {
        setInjectStatus({
          kind: "err",
          text: `完成但有失败：${failed.map((f) => `${f.name}(${f.error})`).join("；")}`,
        });
      } else {
        setInjectStatus({
          kind: "ok",
          text: `已注入 ${results.length} 个 Secret 到 ${selectedRepo}`,
        });
      }
    } catch (e) {
      setInjectStatus({
        kind: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    }
  }

  const connecting = settingsStatus.kind === "busy";
  const busy = connecting || injectStatus.kind === "busy" || idbStatus.kind === "busy";
  const page = NAV[tab];
  const placeholder = connecting ? "正在加载仓库…" : !login ? "请先连接 GitHub" :
    repos.length ? "选择目标仓库" : "暂无可访问的仓库";

  function navigate(id: TabId) {
    if (id === "templates" && tab === "inject") {
      editTemplate(templates.find(t => t.id === activeTemplateId));
      setTemplateText(secretsText);
      setIdbStatus({ kind: "idle", text: "" });
    }
    if (id !== "settings") setShowToken(false);
    setTab(id);
  }

  return (
    <>
      <header>
        <div className="wrap top">
          <div className="brand"><img alt="" src={import.meta.env.BASE_URL + "favicon.svg"} />Inception</div>
          <nav aria-label="主导航">
            {(Object.keys(NAV) as TabId[]).map(id => {
              const { label, icon: Icon } = NAV[id];
              return (
                <button key={id} onClick={() => navigate(id)} aria-current={tab === id ? "page" : undefined}>
                  <Icon />{label}
                </button>
              );
            })}
          </nav>
          <div className="account">
            <button className="connection" onClick={() => navigate("settings")}>
              <span className={login && !connecting ? "online" : ""} />
              {connecting ? "连接中…" : login ? `@${login}` : "未连接"}
            </button>
            <a href="https://github.com/shalom-lab/github" target="_blank" rel="noreferrer"
              title="shalom-lab/github" aria-label="打开 GitHub 项目仓库">
              <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
              <path
                fill="currentColor"
                d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"
              />
            </svg>
            </a>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="intro">
          <h1>{page.title}</h1>
          <p>{page.hint}</p>
        </div>
        {tab === "inject" && (
          <section className="pane" aria-label="注入">
            {!connecting && !repos.length && (
              <div className="banner">
                <KeyRound />
                <span>{login ? "当前 Token 没有可访问的仓库，请检查授权范围。" : "连接 GitHub 后即可搜索仓库并注入密钥。"}</span>
                <button className="link" onClick={() => navigate("settings")}>
                  {login ? "检查设置" : "去连接"}<ArrowRight />
                </button>
              </div>
            )}
            <div className="controls">
              <RepoPicker repos={repos} selected={selectedRepo} disabled={busy || !repos.length}
                placeholder={placeholder} onSelect={name => {
                  setSelectedRepo(name);
                  saveRepo(name);
                  setInjectStatus({ kind: "idle", text: "" });
                }} />
              <div className="field">
                <div className="row">
                  <label htmlFor="template">密钥模板 <span className="muted">（可选）</span></label>
                  <button className="link" onClick={() => navigate("templates")}>管理模板</button>
                </div>
                <div className="select">
                  <FileStack />
                  <select id="template" value={activeTemplateId}
                    onChange={e => void onSelectTemplate(e.target.value)} disabled={busy}>
                    <option value="">不使用模板</option>
                    {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                  <ChevronDown />
                </div>
              </div>
            </div>
            <Editor text={secretsText} disabled={busy} onChange={value => {
              setSecretsText(value);
              setInjectStatus({ kind: "idle", text: "" });
            }} />
            <div className="actions">
              <span className="hint"><ShieldCheck />密钥在本机加密后直传 GitHub</span>
              <button className="btn primary" onClick={onInject}
                disabled={busy || !login || !selectedRepo || !secretsText.trim()}>
                {injectStatus.kind === "busy" ? "正在注入…" : "注入 Secrets"}<ArrowRight />
              </button>
            </div>
            <StatusLine status={injectStatus} />
            {idbStatus.kind === "err" && <StatusLine status={idbStatus} />}
          </section>
        )}

        {tab === "templates" && (
          <section className="pane tmpl-layout" aria-label="模板">
            <div className="tmpl-list">
              <strong>我的模板 · {templates.length}</strong>
              {!templates.length && <p className="hint">暂无模板，填写名称和内容后即可新建。</p>}
              {templates.map(t => (
                <div key={t.id} className={previewId === t.id ? "tmpl-item current" : "tmpl-item"}>
                  <button disabled={busy} onClick={() => {
                    editTemplate(t);
                    setIdbStatus({ kind: "idle", text: "" });
                  }}>
                    <strong>{t.name}</strong>
                    <span>{new Date(t.updatedAt).toLocaleDateString("zh-CN")}
                      {activeTemplateId === t.id && " · 选用中"}</span>
                  </button>
                  <button className="icon" aria-label={`删除 ${t.name}`} disabled={busy}
                    onClick={() => void onDeleteTemplate(t.id)}><Trash2 /></button>
                </div>
              ))}
            </div>
            <div className="tmpl-editor">
              <label className="field">
                <span>模板名称</span>
                <input value={templateName} onChange={e => setTemplateName(e.target.value)}
                  placeholder="例如：生产环境" disabled={busy} />
              </label>
              <Editor text={templateText} onChange={setTemplateText} disabled={busy} />
              <div className="actions">
                <button className="btn primary" disabled={busy || !templateText.trim()}
                  onClick={() => void onSaveTemplate(true)}>新建模板</button>
                <button className="btn" disabled={busy || !previewId}
                  onClick={() => void onSaveTemplate(false)}>更新当前</button>
                <button className="link" disabled={busy || !previewId}
                  onClick={() => void onSelectTemplate(previewId)}>选用并去注入<ArrowRight /></button>
              </div>
              <StatusLine status={idbStatus} />
            </div>
          </section>
        )}

        {tab === "settings" && (
          <form className="pane" onSubmit={e => {
            e.preventDefault();
            if (busy || !tokenInput.trim()) return;
            setSettingsStatus({ kind: "busy", text: "正在验证 Token…" });
            void connect(tokenInput.trim());
          }}>
            <div className="field">
              <label htmlFor="pat">Personal Access Token</label>
              <div className="token">
                <input id="pat" type={showToken ? "text" : "password"} autoComplete="off"
                  spellCheck={false} placeholder="ghp_… 或 github_pat_…"
                  value={tokenInput} onChange={e => setTokenInput(e.target.value)} disabled={busy} />
                <button type="button" className="icon" aria-label={showToken ? "隐藏 Token" : "显示 Token"}
                  onClick={() => setShowToken(v => !v)}>{showToken ? <EyeOff /> : <Eye />}</button>
              </div>
              <p className="hint">请为目标仓库授予 Secrets 读写权限。Token 保存在此浏览器，请勿在公共设备上保存。</p>
            </div>
            <div className="actions">
              <button className="btn primary" disabled={busy || !tokenInput.trim()}>
                <Check />{connecting ? "连接中…" : "保存并连接"}
              </button>
              {savedToken && <button type="button" className="btn danger" onClick={onClearToken} disabled={busy}>清除 Token</button>}
            </div>
            <StatusLine status={settingsStatus} />
          </form>
        )}

        {tab === "help" && (
          <section className="pane help">
            <h2>1　连接 GitHub</h2>
            <p>在「设置」保存 PAT。Fine-grained Token 请选择目标仓库并授予 Secrets 读写权限，Classic Token 需勾选 <code>repo</code>。</p>
            <h2>2　搜索仓库</h2>
            <p>点击「搜索仓库」，按名称、用户名或组织名筛选。点击结果或按回车选择，按 Esc 取消。新授权的仓库可在「设置」重新连接后获取。</p>
            <h2>3　编辑并注入</h2>
            <p>每行输入一组 <code>KEY=VALUE</code>，或粘贴完整 JSON 对象。核对目标仓库和密钥名后确认写入。同名密钥会被覆盖。</p>
            <p className="hint">模板以原文存放在本机 IndexedDB，Token 存放在 localStorage。编辑注入内容不会自动修改已保存的模板。</p>
          </section>
        )}
      </main>

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ""}
        message={confirmState?.message ?? ""}
        detail={confirmState?.detail}
        confirmLabel={confirmState?.confirmLabel}
        cancelLabel={confirmState?.cancelLabel}
        danger={confirmState?.danger}
        onConfirm={() => closeConfirm(true)}
        onCancel={() => closeConfirm(false)}
      />
    </>
  );
}

function StatusLine({ status }: { status: Status }) {
  if (status.kind === "idle" || !status.text) return null;
  return (
    <p className={`status status-${status.kind}`} role="status">
      {status.text}
    </p>
  );
}

function Editor({ text, onChange, disabled }: {
  text: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const gutter = useRef<HTMLPreElement>(null);
  const example = "# 示例：每行一个密钥\nAPI_KEY=\nDEPLOY_TOKEN=";
  const lines = (text || example).split("\n").length;
  let count: number | undefined;
  try {
    count = Object.keys(parseSecretsText(text, { skipEmpty: true })).length;
  } catch {
    // The user may still be typing. Show the detailed error on submit.
  }

  return (
    <div className="editor">
      <div className="row">
        <FileCode /><strong>Secrets</strong>
        <span>KEY=VALUE / JSON</span>
        <button className="icon" aria-label={expanded ? "收起编辑器" : "展开编辑器"}
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
      <div className="code">
        <pre aria-hidden ref={gutter}>{Array.from({ length: lines }, (_, i) => i + 1).join("\n")}</pre>
        <textarea aria-label="Secrets 内容" value={text} disabled={disabled} wrap="off" spellCheck={false}
          placeholder={example} onChange={e => onChange(e.target.value)}
          onScroll={e => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }} />
      </div>
      <div className="row">
        <span>忽略 # 注释行和空值</span>
        <span>{count === undefined ? "请检查格式" : `${count} 个有效密钥`}</span>
      </div>
    </div>
  );
}
