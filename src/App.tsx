import { useEffect, useLayoutEffect, useMemo, useState } from "react";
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
  requestError,
  type Outcome,
  type Target,
} from "./lib/github";
import {
  deleteTemplate,
  getActiveTemplateId,
  listTemplates,
  saveNamedTemplate,
  setActiveTemplateId,
  type SecretsTemplate,
} from "./lib/idb";
import { inspectSecrets, parseSecretsText } from "./lib/parseSecrets";

import {
  ArrowRight, BookOpen, Check, ChevronDown, BookmarkPlus, Download, FileStack, Share2, Upload,
  KeyRound, Moon, Sun, Settings2, ShieldCheck, SquareTerminal, Trash2,
} from "lucide-react";
import { RepoPicker } from "./lib/RepoPicker";

import { Editor } from "./lib/Editor";
import { Modal } from "./lib/Modal";
import { Preview } from "./lib/Preview";
import { TemplatePicker, TemplateTransfer } from "./lib/TemplateTools";

const site = "https://shalom-lab.github.io/github/";
type Status = { kind: "idle" | "ok" | "err" | "busy"; text: string };
type TabId = "inject" | "templates" | "settings" | "help";

const NAV = {
  inject: { label: "注入", icon: SquareTerminal, title: "注入 Secrets", hint: "管理 GitHub Actions 仓库密钥" },
  templates: { label: "模板", icon: FileStack, title: "密钥模板", hint: "模板仅保存在当前浏览器，保留注释和空行。" },
  settings: { label: "设置", icon: Settings2, title: "连接 GitHub", hint: "使用个人访问令牌（PAT）获取可访问的仓库。" },
  help: { label: "说明", icon: BookOpen, title: "使用说明", hint: "从连接 GitHub 到首次写入密钥。" },
};

const themeKey = "gh-inception-theme";

function ThemeToggle() {
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem(themeKey) === "dark"; }
    catch { return false; }
  });
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);

  function toggle() {
    setDark(!dark);
    try { localStorage.setItem(themeKey, dark ? "light" : "dark"); }
    catch { /* Keep the choice for this session when storage is unavailable. */ }
  }

  const label = dark ? "切换到浅色" : "切换到深色";
  return (
    <button className="icon" title={label} aria-label={label} onClick={toggle}>
      {dark ? <Sun /> : <Moon />}
    </button>
  );
}

export default function App() {
  const [initial] = useState(() => {
    try { return { token: readToken(), error: "" }; }
    catch { return { token: "", error: "无法读取配置，请检查浏览器存储权限后重试。" }; }
  });
  const [tab, setTab] = useState<TabId>(initial.error ? "settings" : "inject");
  const [savedToken, setSavedToken] = useState(initial.token);
  const [tokenInput, setTokenInput] = useState("");
  const [login, setLogin] = useState("");
  const [repos, setRepos] = useState<RepoItem[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<{ targets: Target[]; data: ReturnType<typeof inspectSecrets>; inspect?: boolean; retry?: boolean }>();
  const [failures, setFailures] = useState<Outcome[]>([]);
  const [popup, setPopup] = useState<"picker" | "save" | "share" | "export" | "import">();
  const [saveName, setSaveName] = useState("");
  const [toasts, setToasts] = useState<string[]>([]);
  const [editorVersion, setEditorVersion] = useState(0);
  const [editVersion, setEditVersion] = useState(0);
  const [hydrating, setHydrating] = useState(true);
  const [secretsText, setSecretsText] = useState("");
  const [templateText, setTemplateText] = useState("");
  const [templates, setTemplates] = useState<SecretsTemplate[]>([]);
  const [activeTemplateId, setActiveId] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [previewId, setPreviewId] = useState("");
  const [settingsStatus, setSettingsStatus] = useState<Status>(
    initial.error ? { kind: "err", text: initial.error }
      : savedToken ? { kind: "busy", text: "正在加载仓库…" } : { kind: "idle", text: "" },
  );
  const [injectStatus, setInjectStatus] = useState<Status>({
    kind: "idle",
    text: "",
  });
  const [idbStatus, setIdbStatus] = useState<Status>({ kind: "idle", text: "" });
  const [confirmState, setConfirmState] = useState<
    (ConfirmRequest & { resolve: (ok: boolean) => void }) | null
  >(null);
  const active = templates.find(t => t.id === activeTemplateId);
  const editing = templates.find(t => t.id === previewId);
  const draftChanged = templateText !== (editing?.json ?? "") || templateName !== (editing?.name ?? "");
  const parsed = useMemo(() => inspectSecrets(secretsText), [secretsText]);

  function notify(text: string) {
    setToasts(queue => [...queue, text]);
  }

  useEffect(() => {
    if (!toasts.length) return;
    const handle = setTimeout(() => setToasts(queue => queue.slice(1)), 3200);
    return () => clearTimeout(handle);
  }, [toasts]);

  function resetResults() {
    setFailures([]);
    setInjectStatus({ kind: "idle", text: "" });
  }

  function canReplace(dirty: boolean) {
    return !dirty || askConfirm({
      title: "替换编辑内容",
      message: "当前内容尚未保存，继续会丢失这些修改。",
      danger: true,
      confirmLabel: "替换",
    });
  }

  function askConfirm(req: ConfirmRequest) {
    return new Promise<boolean>(resolve => setConfirmState({ ...req, resolve }));
  }

  function closeConfirm(ok: boolean) {
    confirmState?.resolve(ok);
    setConfirmState(null);
  }

  function editTemplate(row?: SecretsTemplate) {
    setEditVersion(v => v + 1);
    setPreviewId(row?.id ?? "");
    setTemplateName(row?.name ?? "");
    setTemplateText(row?.json ?? "");
  }

  function applyTemplate(row?: SecretsTemplate) {
    setActiveId(row?.id ?? "");
    if (row) {
      setSecretsText(row.json);
      setEditorVersion(v => v + 1);
    }
    resetResults();
  }

  function connect(token: string, signal?: AbortSignal) {
    const identity = signal ? Promise.resolve(null) : verifyToken(token);
    return identity.then(async user => {
      if (signal?.aborted) return;
      setSettingsStatus({ kind: "busy", text: "正在加载仓库…" });
      const list = await listRepos(token, signal);
      if (signal?.aborted) return;
      const preferred = token === readToken() ? readRepo() : "";
      const selected = list.find(r => r.full_name === preferred);
      if (!selected && !signal) clearRepo();
      if (!signal) {
        saveToken(token);
        setSavedToken(token);
        setTokenInput("");
        setTab("inject");
      }
      setSelected(selected ? [selected.full_name] : []);
      setLogin(user ? "@" + user.login : "已连接");
      setRepos(list);
      setSettingsStatus({ kind: "ok", text: `已连接 ${user ? "@" + user.login : "GitHub"}，共 ${list.length} 个仓库` });
      resetResults();
    }).catch((e: unknown) => {
      if (signal?.aborted) return;
      setSettingsStatus({ kind: "err", text: requestError(e) });
      setTab("settings");
    });
  }

  useEffect(() => {
    const controller = new AbortController();
    if (initial.token) void connect(initial.token, controller.signal);
    Promise.all([listTemplates(), getActiveTemplateId()]).then(([rows, active]) => {
      if (controller.signal.aborted) return;
      setTemplates(rows);
      const chosen = active === "__none__" ? undefined : rows.find(t => t.id === active) ?? rows[0];
      editTemplate(chosen);
      applyTemplate(chosen);
    }).catch(() => {
      if (controller.signal.aborted) return;
      setIdbStatus({ kind: "err", text: "无法读取本地模板，请检查浏览器存储权限。" });
    }).finally(() => { if (!controller.signal.aborted) setHydrating(false); });
    return () => controller.abort();
  }, [initial]);

  async function onClearToken() {
    const ok = await askConfirm({
      title: "清除 Token",
      message: "确定清除本机保存的 GitHub PAT？仓库列表也会一并清空。",
      confirmLabel: "清除",
      danger: true,
    });
    if (!ok) return;
    try {
      clearRepo();
      clearToken();
    } catch {
      setSettingsStatus({ kind: "err", text: "无法清除配置，请检查浏览器存储权限。" });
      return;
    }
    resetResults();
    setSavedToken("");
    setTokenInput("");
    setLogin("");
    setRepos([]);
    setSelected([]);
    setSettingsStatus({ kind: "ok", text: "已清除 Token" });
  }

  async function onSelectTemplate(id: string) {
    const row = templates.find(t => t.id === id);
    setPopup(undefined);
    if (row && !await canReplace(Boolean(secretsText && secretsText !== active?.json && secretsText !== row.json))) return;
    setIdbStatus({ kind: "busy", text: "正在选用模板…" });
    try {
      await setActiveTemplateId(id || "__none__");
      applyTemplate(row);
      if (row) {
        if (!draftChanged) editTemplate(row);
        setTemplates([row, ...templates.filter(t => t.id !== id)]);
      }
      setIdbStatus({ kind: "idle", text: "" });
      setTab("inject");
    } catch {
      setIdbStatus({ kind: "err", text: "无法保存模板选择，请检查浏览器存储权限。" });
    }
  }

  async function onSaveTemplate(asNew: boolean, quick = false) {
    const raw = quick ? secretsText : templateText;
    const label = quick ? saveName : templateName;
    if (!quick && !await canReplace(Boolean(secretsText && secretsText !== active?.json && secretsText !== raw))) return;
    setIdbStatus({ kind: "busy", text: "保存中…" });
    try {
      parseSecretsText(raw);
      const name = label.trim() || `模板 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;
      const saved = await saveNamedTemplate(name, raw, asNew ? undefined : previewId);
      setTemplates([saved, ...templates.filter(t => t.id !== saved.id)]);
      if (!quick || !draftChanged) editTemplate(saved);
      applyTemplate(saved);
      setPopup(undefined);
      setIdbStatus({ kind: "idle", text: "" });
      notify(`已保存并选用「${saved.name}」`);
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
        if (secretsText === row.json) { setSecretsText(""); setEditorVersion(v => v + 1); }
      }
      setIdbStatus({ kind: "ok", text: `已删除「${row.name}」` });
    } catch (e) {
      setIdbStatus({
        kind: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    }
  }

  function review(inspect = false, retry = false) {
    const targets = selected.map(repo => ({
      repo,
      keys: retry ? failures.filter(f => f.repo === repo).map(f => f.name) : parsed.keys,
    })).filter(t => inspect || t.keys.length);
    setPreview({ targets, data: parsed, inspect, retry });
  }

  async function write(targets: Target[], values: Record<string, string>) {
    setPreview(undefined);
    setFailures([]);
    const count = targets.reduce((n, t) => n + t.keys.length, 0);
    const progress = (n: number) => setInjectStatus({ kind: "busy", text: `正在注入 · ${n} / ${count}` });
    progress(0);
    const results = await injectSecrets(savedToken, targets, values, progress);
    const failed = results.filter(item => !item.ok);
    setFailures(failed);
    const text = failed.length ? `已写入 ${count - failed.length} 项，${failed.length} 项失败`
      : `已向 ${targets.length} 个仓库写入 ${count} 项密钥`;
    setInjectStatus({ kind: failed.length ? "err" : "idle", text });
    notify(text);
  }

  const connecting = settingsStatus.kind === "busy";
  const busy = hydrating || connecting || injectStatus.kind === "busy" || idbStatus.kind === "busy";
  const page = NAV[tab];
  const placeholder = connecting ? "正在加载仓库…" : !login ? "请先连接 GitHub" :
    repos.length ? "选择目标仓库" : "暂无可访问的仓库";

  function navigate(id: TabId) {
    if (id === "templates" && tab === "inject") {
      if (!draftChanged) {
        editTemplate(active);
        setTemplateText(secretsText);
      }
      setIdbStatus({ kind: "idle", text: "" });
    }
    if (id !== "settings") setTokenInput("");
    setTab(id);
  }

  return (
    <>
      {toasts.length > 0 && <div className="toast" role="status">{toasts[0]}</div>}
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
              {connecting ? "连接中…" : login || "未连接"}
            </button>
            <ThemeToggle />
            <button className="icon" title="分享" aria-label="分享" onClick={() => setPopup("share")}><Share2 /></button>
            <a href={selected.length === 1 ? "https://github.com/" + selected[0] : "https://github.com/shalom-lab/github"} target="_blank" rel="noreferrer"
              title={selected.length === 1 ? selected[0] : "shalom-lab/github"} aria-label="打开 GitHub 仓库">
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
              <RepoPicker repos={repos} selected={selected} disabled={busy || !repos.length}
                placeholder={placeholder} inspect={() => review(true)} onSelect={names => {
                  setSelected(names);
                  try { saveRepo(names[0]); } catch { notify("本次已选中，无法记住仓库"); }
                  resetResults();
                }} />
              <div className="field">
                <div className="row">
                  <span>密钥模板 <span className="muted">（可选）</span></span>
                  <button className="link" onClick={() => navigate("templates")}>管理模板</button>
                </div>
                <button className="repo-trigger" id="template" disabled={busy} aria-haspopup="dialog"
                  onClick={() => setPopup("picker")}>
                  <FileStack /><span>{active?.name || "不使用模板"}</span><ChevronDown />
                </button>
              </div>
            </div>
            <Editor key={editorVersion} text={secretsText} disabled={busy} replace={async raw => {
              if (!await canReplace(Boolean(secretsText && secretsText !== active?.json))) return false;
              setSecretsText(raw);
              resetResults();
              return true;
            }} onChange={value => {
              setSecretsText(value);
              resetResults();
            }}>
              <button className="icon with-text" aria-label="另存为模板" title="另存为模板"
                disabled={busy || !secretsText.trim() || !!parsed.error}
                onClick={() => {
                  setSaveName("");
                  setIdbStatus({ kind: "idle", text: "" });
                  setPopup("save");
                }}><BookmarkPlus /><span>另存为模板</span></button>
            </Editor>
            <div className="actions">
              <span className="hint"><ShieldCheck />本机加密，直传 GitHub</span>
              <button className="btn primary" onClick={() => review()}
                disabled={busy || !login || !selected.length || !parsed.keys.length}>
                {injectStatus.kind === "busy" ? injectStatus.text : "预览并注入"}<ArrowRight />
              </button>
            </div>
            {failures.length > 0 && <div className="status status-err">
              <div className="row"><strong>{injectStatus.text}</strong>
                <button className="link" disabled={busy} onClick={() => review(false, true)}>仅重试失败项</button>
              </div>
              {failures.map(f => <div key={f.repo + "/" + f.name}>{f.repo} · {f.name} · {f.error}</div>)}
            </div>}
            {idbStatus.kind === "err" && <StatusLine status={idbStatus} />}
          </section>
        )}

        {tab === "templates" && (
          <section className="pane tmpl-layout" aria-label="模板">
            <div className="tmpl-list">
              <div className="row"><strong>我的模板 · {templates.length}</strong>
                <button className="link" disabled={busy} onClick={async () => {
                  if (await canReplace(draftChanged)) editTemplate();
                }}>＋ 新建</button>
              </div>
              {!templates.length && <p className="hint">暂无模板，填写名称和内容后即可新建。</p>}
              {templates.map(t => (
                <div key={t.id} className={previewId === t.id ? "tmpl-item current" : "tmpl-item"}>
                  <button disabled={busy} onClick={async () => {
                    if (!await canReplace(draftChanged)) return;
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
              <Editor key={editVersion} text={templateText} onChange={setTemplateText} disabled={busy}
                replace={async raw => {
                  if (!await canReplace(draftChanged)) return false;
                  setTemplateText(raw);
                  return true;
                }} />
              <div className="actions">
                <button className="btn primary" disabled={busy || !templateText.trim()}
                  onClick={() => void onSaveTemplate(!previewId)}>{previewId ? "更新当前" : "新建模板"}</button>
                {previewId && <button className="btn" disabled={busy || !templateText.trim()}
                  onClick={() => void onSaveTemplate(true)}>另存为</button>}
                <button className="link" disabled={busy || !previewId || draftChanged}
                  onClick={() => void onSelectTemplate(previewId)}>选用并去注入<ArrowRight /></button>
              </div>
              <div className="transfer-actions">
                <button className="link" disabled={busy} onClick={() => setPopup("import")}><Upload />导入加密模板</button>
                <button className="link" disabled={busy || !templateName.trim() || !templateText.trim() || !!inspectSecrets(templateText).error}
                  onClick={() => setPopup("export")}><Download />加密导出</button>
              </div>
              <StatusLine status={idbStatus} />
            </div>
          </section>
        )}

        {tab === "settings" && (
          <form className="pane" onSubmit={e => {
            e.preventDefault();
            if (busy || !(tokenInput.trim() || savedToken)) return;
            setSettingsStatus({ kind: "busy", text: "正在验证 Token…" });
            void connect(tokenInput.trim() || savedToken);
          }}>
            <div className="field">
              <label htmlFor="pat">Personal Access Token</label>
              <div className="token">
                <input id="pat" type="password" autoComplete="off" spellCheck={false}
                  placeholder={savedToken ? "已保存 · ••••" + (savedToken.length > 4 ? savedToken.slice(-4) : "") : "ghp_… 或 github_pat_…"}
                  value={tokenInput} onChange={e => setTokenInput(e.target.value)} disabled={busy} />
              </div>
              <p className="hint">请为目标仓库授予 Secrets 读写权限。Token 保存在此浏览器，请勿在公共设备上保存。</p>
            </div>
            <div className="actions">
              <button className="btn primary" disabled={busy || !(tokenInput.trim() || savedToken)}>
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
            <p>点击「搜索仓库」，按名称、用户名或组织名筛选。点击结果或按回车选择。需要写入多个仓库时，点「批量选择」。新授权的仓库可在「设置」重新连接后获取。</p>
            <h2>3　编辑并注入</h2>
            <p>每行输入一组 <code>KEY=VALUE</code>，或粘贴完整 JSON 对象。核对目标仓库和密钥名后确认写入。同名密钥会被覆盖，空值与 # 注释行会跳过。</p>
            <p className="hint">模板与令牌以明文保存在此浏览器。编辑注入内容不会自动修改已保存的模板。</p>
          </section>
        )}
      </main>

      {preview && <Preview token={savedToken} targets={preview.targets} empty={preview.retry ? [] : preview.data.empty}
        close={() => setPreview(undefined)} confirm={preview.inspect ? undefined : () => void write(preview.targets, preview.data.values)} />}
      {popup === "picker" && <TemplatePicker rows={templates} active={activeTemplateId}
        close={() => setPopup(undefined)} choose={id => void onSelectTemplate(id)}
        edit={async row => {
          setPopup(undefined);
          if (!await canReplace(draftChanged)) return;
          editTemplate(row);
          setTab("templates");
        }} />}
      {popup === "save" && <Modal title="另存为模板" close={() => setPopup(undefined)}>
        <form className="transfer" onSubmit={e => { e.preventDefault(); void onSaveTemplate(true, true); }}>
          <input autoFocus required aria-label="模板名称" placeholder="模板名称" value={saveName}
            onChange={e => setSaveName(e.target.value)} />
          <p className="hint">原文和注释将以明文保存在此浏览器。</p>
          <StatusLine status={idbStatus} />
          <button className="btn primary" disabled={busy || !saveName.trim()}>保存并选用</button>
        </form>
      </Modal>}
      {(popup === "export" || popup === "import") && <TemplateTransfer
        source={popup === "export" ? { name: templateName, json: templateText } : undefined}
        close={() => setPopup(undefined)} imported={async data => {
          setPopup(undefined);
          if (!await canReplace(draftChanged)) return;
          editTemplate();
          setTemplateName(data.name);
          setTemplateText(data.json);
          setIdbStatus({ kind: "idle", text: "" });
        }} />}
      {popup === "share" && <Modal title="分享 Inception" close={() => setPopup(undefined)}>
        <p>只分享工具链接，不包含仓库、模板或密钥。</p>
        <div className="actions">
          <a href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(site)}`} target="_blank" rel="noreferrer">X</a>
          <a href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(site)}`} target="_blank" rel="noreferrer">LinkedIn</a>
          <button className="btn primary" onClick={async () => {
            try { await navigator.clipboard.writeText(site); notify("已复制工具链接"); }
            catch { notify("无法复制，请检查剪贴板权限"); }
            setPopup(undefined);
          }}>复制链接</button>
        </div>
      </Modal>}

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
