import { useEffect, useState } from "react";
import { FolderGit2, LoaderCircle } from "lucide-react";
import { listSecretNames, requestError, type Target } from "./github";
import { Modal } from "./Modal";

type Props = {
  token: string;
  targets: Target[];
  empty: string[];
  close: () => void;
  confirm?: () => void;
};

export function Preview({ token, targets, empty, close, confirm }: Props) {
  const [lists, setLists] = useState<Record<string, Set<string> | string>>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      for (const { repo } of targets) {
        const result = await listSecretNames(token, repo, controller.signal).catch(requestError);
        if (controller.signal.aborted) return;
        setLists(prev => ({ ...prev, [repo]: result }));
      }
    }
    void load();
    return () => controller.abort();
  }, [token, targets, attempt]);

  const loading = targets.some(t => !lists[t.repo]);
  const failed = Object.values(lists).some(list => typeof list === "string");
  const count = targets.reduce((n, t) => n + t.keys.length, 0);
  return (
    <Modal title={confirm ? "确认注入" : "仓库已有密钥"} close={close}>
      {confirm && <p>将向 {targets.length} 个仓库写入 {count} 项，同名密钥将被覆盖。</p>}
      <div className="preview">
        {targets.map(({ repo, keys }) => {
          const list = lists[repo];
          return (
            <section key={repo}>
              <strong><FolderGit2 />{repo}</strong>
              {!list ? <p className="hint"><LoaderCircle className="spin" />正在读取…</p>
                : typeof list === "string" ? <p className="status-err">{list}</p>
                : confirm ? <>
                  {keys.map(key => {
                    const exists = list.has(key.toUpperCase());
                    return <div className="row" key={key}>
                      <code>{key}</code>
                      <span className={exists ? "replace" : "create"}>{exists ? "覆盖" : "新增"}</span>
                    </div>;
                  })}
                  {empty.map(key => <div key={key} className="row muted"><code>{key}</code><span>跳过空值</span></div>)}
                </> : list.size ? [...list].sort().map(key => <div key={key}><code>{key}</code></div>)
                  : <p className="hint">还没有密钥</p>}
            </section>
          );
        })}
      </div>
      <div className="actions">
        <button className="btn" onClick={close}>{confirm ? "取消" : "完成"}</button>
        {failed ? <button className="btn primary" disabled={loading} onClick={() => {
          setLists({});
          setAttempt(a => a + 1);
        }}>重新读取</button> : confirm &&
          <button className="btn primary" disabled={loading} onClick={confirm}>确认注入 · {count}</button>}
      </div>
    </Modal>
  );
}
