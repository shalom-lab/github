import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Eye, EyeOff, FileCode2, Maximize2, Minimize2, Upload } from "lucide-react";
import { inspectSecrets } from "./parseSecrets";

function highlight(text: string) {
  if (text.trimStart().startsWith("{")) {
    return text.split(/("(?:[^"\\]|\\.)*"(?=\s*:))/g).map((part, index) =>
      index % 2 ? <span className="syntax-key" key={index}>{part}</span> : part);
  }
  return text.split("\n").map((line, i) => {
    const eq = line.indexOf("=");
    return <span key={i}>{i > 0 && "\n"}{
      line.trimStart().startsWith("#") ? <span className="syntax-comment">{line}</span>
        : eq < 1 ? line : <>
          <span className="syntax-key">{line.slice(0, eq)}</span>
          <span className={line.slice(eq + 1).trim() ? "syntax-op" : "syntax-empty"}>=</span>
          {line.slice(eq + 1)}
        </>
    }</span>;
  });
}

type Props = {
  text: string;
  onChange: (text: string) => void;
  disabled: boolean;
  replace: (text: string) => Promise<boolean>;
  children?: ReactNode;
};

export function Editor({ text, onChange, disabled, replace, children }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [masked, setMasked] = useState(Boolean(text));
  const [fileError, setFileError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const gutter = useRef<HTMLPreElement>(null);
  const mirror = useRef<HTMLPreElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const { keys, empty, values, error } = useMemo(() => inspectSecrets(text), [text]);
  const hidden = masked && !!text;
  const example = "# 每行一个密钥，也可以粘贴 JSON\nAPI_KEY=\nDEPLOY_TOKEN=";
  // Never put unmasked values or comments in the DOM in privacy mode.
  const display = hidden ? error ? "内容已隐藏" : Object.entries(values)
    .map(([name, value]) => name + "=" + (String(value).trim() ? "••••••••" : "")).join("\n") || "注释已隐藏" : text;
  const lines = (display || example).split("\n").length;
  const syntax = useMemo(() => highlight(display || example), [display]);

  function sync() {
    if (mirror.current && gutter.current && input.current) {
      mirror.current.scrollTop = gutter.current.scrollTop = input.current.scrollTop;
      mirror.current.scrollLeft = input.current.scrollLeft;
    }
  }
  useLayoutEffect(sync, [display, expanded]);

  async function loadFile(f: File) {
    setFileError("");
    try {
      if (f.size > 1024 * 1024) throw new Error();
      const raw = (await f.text()).replace(/\r\n?/g, "\n");
      if (!raw.trim() || raw.includes("\0")) throw new Error();
      if (await replace(raw)) setMasked(true);
    } catch {
      setFileError("请选择不超过 1 MB 的非空文本文件");
    }
  }

  const toggle = hidden ? "显示并编辑密钥" : "隐藏密钥";
  const size = expanded ? "收起编辑器" : "展开编辑器";
  return (
    <div className={expanded ? "editor expanded" : "editor"}>
      <div className="row toolbar">
        <FileCode2 /><strong>Secrets</strong>
        <input type="file" hidden ref={file} onChange={e => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void loadFile(f);
        }} />
        <button className="icon with-text" aria-label="导入文件" title="导入 .env 或 JSON" disabled={disabled}
          onClick={() => file.current?.click()}><Upload /><span>导入</span></button>
        {children}
        <button className="icon" title={toggle} aria-label={toggle} disabled={!text}
          onClick={() => setMasked(!hidden)}>{hidden ? <Eye /> : <EyeOff />}</button>
        <button className="icon" aria-label={size} title={size}
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
      <div className="code">
        <pre aria-hidden ref={gutter}>{Array.from({ length: lines }, (_, i) => i + 1).join("\n")}</pre>
        <div className="source">
          <pre aria-hidden ref={mirror} className={display ? "mirror" : "mirror example"}>{syntax}{"\n"}</pre>
          <textarea key={hidden ? "masked" : "editable"} ref={input} aria-label="Secrets 内容" value={display} disabled={disabled}
            readOnly={hidden} autoComplete="off" autoCorrect="off" autoCapitalize="off" wrap="off" spellCheck={false}
            onChange={e => { setFileError(""); onChange(e.target.value); }} onScroll={sync} />
        </div>
      </div>
      <div className="row editor-info" role="status">
        {fileError || error ? <span className="problem">{fileError || error}</span> : <>
          {hidden ? <button onClick={() => setMasked(false)}>显示并编辑</button>
            : <span>{text.trimStart().startsWith("{") ? "JSON" : "KEY=VALUE · 忽略 # 注释"}</span>}
          <span>{empty.length > 0 && <em>跳过 {empty.length} 个空值　</em>}{keys.length} 个有效密钥</span>
        </>}
      </div>
    </div>
  );
}
