import { useState } from "react";
import { Check, FileStack, Pencil, Search } from "lucide-react";
import { Modal } from "./Modal";
import type { SecretsTemplate } from "./idb";
import { openTemplate, sealTemplate } from "./backup";

type TemplateData = Pick<SecretsTemplate, "name" | "json">;

export function TemplatePicker({ rows, active, choose, edit, close }: {
  rows: SecretsTemplate[];
  active: string;
  choose: (id: string) => void;
  edit: (row?: SecretsTemplate) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = rows.filter(t => t.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <Modal title="选择模板" close={close}>
      <div className="search-box"><Search />
        <input autoFocus placeholder="搜索模板" aria-label="搜索模板" value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && filtered.length) choose(filtered[0].id);
          }} />
      </div>
      <div className="template-options">
        {!query && <button onClick={() => choose("")}>不使用模板{!active && <Check />}</button>}
        {!!filtered.length && <p className="hint">{query ? "搜索结果" : "最近使用"}</p>}
        {filtered.map(t => <div className="row" key={t.id}>
          <button onClick={() => choose(t.id)}><FileStack />{t.name}{t.id === active && <Check />}</button>
          <button className="icon" title="编辑模板" aria-label={`编辑 ${t.name}`} onClick={() => edit(t)}><Pencil /></button>
        </div>)}
        {!filtered.length && <p className="hint">{query ? "没有匹配的模板" : "还没有模板"}</p>}
      </div>
      <button className="link" onClick={() => edit()}>＋ 新建模板</button>
    </Modal>
  );
}

export function TemplateTransfer({ source, imported, close }: {
  source?: TemplateData;
  imported: (data: TemplateData) => void;
  close: () => void;
}) {
  const [file, setFile] = useState<File>();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (source && password !== repeat) return setError("两次密码不一致");
    setWorking(true);
    try {
      if (source) {
        const blob = await sealTemplate(source.name, source.json, password);
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = "template.inception";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
        close();
      } else if (file) {
        const data = await openTemplate(file, password);
        imported(data);
      }
    } catch {
      setError(source ? "无法加密，请检查浏览器支持" : "无法导入，请检查文件与密码");
    } finally {
      setWorking(false);
    }
  }

  return (
    <Modal title={source ? "加密导出模板" : "导入加密模板"} close={() => { if (!working) close(); }}>
      <p className="hint">{source ? `将导出「${source.name}」的名称和内容。请保管好密码，遗失后无法找回。`
        : "解密后可预览，保存为新模板后才会写入此浏览器。"}</p>
      <form className="transfer" onSubmit={e => { e.preventDefault(); void submit(); }}>
        {!source && <input type="file" required aria-label="加密模板文件" accept=".inception"
          onChange={e => setFile(e.target.files?.[0])} />}
        <input type="password" required minLength={12} autoComplete="new-password" aria-label="文件密码"
          placeholder="文件密码（至少 12 位）" value={password} onChange={e => setPassword(e.target.value)} />
        {source && <input type="password" required autoComplete="new-password" aria-label="确认密码"
          placeholder="再次输入密码" value={repeat} onChange={e => setRepeat(e.target.value)} />}
        {error && <p className="status-err" role="alert">{error}</p>}
        <button className="btn primary" disabled={working}>{working ? "处理中…" : source ? "加密并下载" : "解密并预览"}</button>
      </form>
    </Modal>
  );
}
