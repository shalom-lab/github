# Inception

在线工具：[https://shalom-lab.github.io/github/](https://shalom-lab.github.io/github/)

GitHub Pages 上的 **Actions Secrets 注入台**。连接 GitHub 后，搜索目标仓库，编辑键值对并确认写入 GitHub Actions Secrets。

## 功能

- **BYOK**：PAT 存本机 `localStorage`，启动自动读取
- **搜索仓库**：按用户名、组织名或仓库名筛选已加载的仓库，不区分大小写。点击或用方向键和 Enter 选择，Esc 取消。首次连接、切换 Token 或上次的仓库不可用时需手动选择。
- **键值编辑**：支持 `KEY=VALUE` 多行（`#` 行为注释），或 JSON 对象 `{"A":"B"}`
- **注入**：对选中仓库创建/更新 Actions Secrets（libsodium sealed box）；注释与空值不注入
- **模板页**：多个命名模板以**编辑原文**存 IndexedDB（注释保留），可选用 / 更新 / 删除

## 使用流程

1. 在「设置」保存 Token，连接时验证身份并加载仓库。再次打开页面会读取本地配置并加载仓库列表，无需单独验证身份。搜索仓库时，默认单选。点击「批量选择」可勾选多个仓库，刷新后只恢复第一个仓库。
2. 粘贴内容或导入不超过 1 MB 的 `.env` / JSON 文本。注释行可带前导空格，值内的 `#` 和 `=` 会保留。空值不写入。重名（忽略大小写）、保留前缀和格式错误会阻止提交。支持单行键值和扁平 JSON 对象，不展开变量。
3. 「已有密钥」只读取仓库密钥名称。「预览并注入」按仓库标出新增、覆盖和跳过空值。列表读取失败时需重试或调整选择。预览是读取时的快照，确认写入前请核对目标仓库。
4. 确认后按仓库逐项加密写入。各项独立执行，失败不会回滚已完成的写入。「仅重试失败项」会再次预览。修改输入或切换仓库后，旧结果清除。

## 模板和备份

- 编辑区可直接另存为模板。模板选择器按最近使用排序，支持按名称搜索与编辑。已保存的内容默认遮罩，点「显示并编辑」可查看原文。
- 在模板页使用「加密导出」，输入至少 12 位密码，下载单个模板的 `.inception` 文件。文件只包含模板名称和原文，不附带连接 GitHub 的登录配置。导入解密后先预览，再保存为新模板。
- 备份使用浏览器 Web Crypto（PBKDF2-SHA256，600,000 次迭代，随机 16 字节盐，AES-256-GCM，随机 12 字节 IV）。请妥善保管密码，遗失无法恢复。
- **本机模板和 Token 仍以明文保存在浏览器中**。遮罩只用于屏幕隐私，加密仅用于导出的备份文件和写入 GitHub 的密钥。请在可信设备上使用。

## localStorage 键名

| 键 | 含义 |
| --- | --- |
| `gh-inception-theme` | 默认浅色，顶栏可手动切换并记住选择（`light` / `dark`） |
| `gh-inception-token` | GitHub PAT |
| `gh-inception-repo` | 上次选中的 `owner/repo` |

可在页面填写，也可事先写入 localStorage；启动会自动读。  
（旧键 `gh-highutb-*` 会在首次读取时自动迁移。）

## 权限要求

需要对目标仓库有管理 Actions Secrets 的权限。能看到仓库并不代表有权写入。

- Classic：勾选 `repo`
- Fine-grained：目标仓库 + **Secrets: Read and write**（Metadata: Read）

## 本地开发

```bash
npm ci
npm test  # Node.js 22.18+
npm run dev
```

开发地址：`http://127.0.0.1:5173/github/`

## 部署

仓库：`https://github.com/shalom-lab/github.git`（默认分支 `main`，Vite `base` 为 `/github/`）。

1. Push 到 `main`
2. Settings → Pages → Source: **GitHub Actions**
3. 站点：`https://shalom-lab.github.io/github/`

## 安全说明

- Token 与模板只留在浏览器本地，注入时直连 `api.github.com`
- 不要把真实 PAT / Secret 值提交进仓库
