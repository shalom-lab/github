import { useEffect, useRef, useState } from "react";
import { Check, FolderGit2, LockKeyhole, Search, SearchX, X } from "lucide-react";
import type { RepoItem } from "./github";

type Props = {
  repos: RepoItem[];
  selected: string[];
  disabled: boolean;
  inspect: () => void;
  placeholder: string;
  onSelect: (names: string[]) => void;
};

export function RepoPicker({ repos, selected, disabled, placeholder, inspect, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <div className="field">
      <div className="row">
        <span id="repo-label">目标仓库</span>
        {selected.length > 0 && <button className="link" disabled={disabled} onClick={inspect}>已有密钥</button>}
      </div>
      <button
        className="repo-trigger"
        aria-labelledby="repo-label repo-name repo-search"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <FolderGit2 />
        <span id="repo-name" className={selected.length ? "" : "muted"} title={selected.join(", ")}>
          {selected.length > 1 ? `已选 ${selected.length} 个仓库` : selected[0] || placeholder}
        </span>
        <span id="repo-search"><Search />搜索仓库</span>
      </button>
      {open && (
        <RepoSearch
          repos={repos}
          selected={selected}
          onClose={() => setOpen(false)}
          onSelect={onSelect}
        />
      )}
    </div>
  );
}

function RepoSearch({ repos, selected, onClose, onSelect }: Pick<Props, "repos" | "selected" | "onSelect"> & {
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(() => Math.max(0, repos.findIndex(r => r.full_name === selected[0])));
  const [multi, setMulti] = useState(selected.length > 1);
  const [chosen, setChosen] = useState(selected);
  const term = query.trim().toLowerCase();
  const results = term ? repos.filter(r => r.full_name.toLowerCase().includes(term)) : repos;

  useEffect(() => {
    dialog.current?.showModal();
    input.current?.focus();
  }, []);

  useEffect(() => {
    document.getElementById(`repo-${index}`)?.scrollIntoView({ block: "nearest" });
  }, [index, query]);

  function search(value: string) {
    setQuery(value);
    setIndex(0);
  }

  function choose(repo: RepoItem) {
    if (multi) {
      setChosen(prev => prev.includes(repo.full_name)
        ? prev.filter(n => n !== repo.full_name) : [...prev, repo.full_name]);
      return;
    }
    onSelect([repo.full_name]);
    dialog.current?.close();
  }

  return (
    <dialog ref={dialog} aria-labelledby="search-title" onClose={onClose}
      onClick={e => { if (e.target === dialog.current) dialog.current.close(); }}>
      <div className="picker">
        <div className="row">
          <h2 id="search-title">搜索仓库</h2>
          <button className="icon" aria-label="关闭" onClick={() => dialog.current?.close()}><X /></button>
        </div>
        <div className="search-box">
          <Search />
          <input ref={input} value={query} role="combobox" aria-label="仓库名或所有者" enterKeyHint="search"
            placeholder="输入仓库名、用户名或组织名" autoComplete="off" spellCheck={false}
            aria-controls="repo-results" aria-expanded="true" aria-autocomplete="list"
            aria-activedescendant={results[index] ? `repo-${index}` : undefined}
            onChange={e => search(e.target.value)}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || !results.length) return;
              if (e.key === "Enter") {
                e.preventDefault();
                if (!e.repeat) choose(results[index]);
              } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((index + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
              }
            }}
          />
          {query && <button className="icon" aria-label="清空搜索" onClick={() => {
            search("");
            input.current?.focus();
          }}><X /></button>}
        </div>
        <div className="row hint">
          <span role="status">共 {results.length} 个仓库</span>
          <button className="link" aria-pressed={multi} onClick={() => setMulti(!multi)}>
            {multi ? "切换单选" : "批量选择"}
          </button>
          <span className="shortcuts">↑ ↓ 切换　Enter 选择　Esc 关闭</span>
        </div>
        <ul id="repo-results" role="listbox" aria-multiselectable={multi} aria-label="仓库列表">
          {results.map((repo, i) => (
            <li id={`repo-${i}`} role="option" key={repo.full_name}
              aria-selected={(multi ? chosen : selected.slice(0, 1)).includes(repo.full_name)}
              className={index === i ? "highlight" : ""}
              onClick={() => choose(repo)}>
              <FolderGit2 />
              <span className="repo-full">{repo.full_name}</span>
              {repo.private && <LockKeyhole aria-label="私有" />}
              {repo.permissions?.admin && <small>管理员</small>}
              {(multi ? chosen : selected.slice(0, 1)).includes(repo.full_name) && <Check aria-label="已选" />}
            </li>
          ))}
        </ul>
        {!results.length && (
          <div className="empty">
            <SearchX />
            <strong>没有匹配的仓库</strong>
            <span>请更换关键词，或检查 Token 的仓库访问范围。</span>
          </div>
        )}
        {multi && <div className="row">
          <button className="link" onClick={() => setChosen([])}>清空选择</button>
          <button className="btn primary" disabled={!chosen.length}
            onClick={() => { onSelect(chosen); dialog.current?.close(); }}>确定 · {chosen.length} 个仓库</button>
        </div>}
      </div>
    </dialog>
  );
}
