const API = "https://api.github.com";

export type RepoItem = {
  full_name: string;
  private: boolean;
  permissions?: { admin?: boolean; push?: boolean };
};

export type InjectResult = {
  name: string;
  ok: boolean;
  error?: string;
};

async function gh<T>(
  token: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  if (!res.ok) {
    if (res.status === 401) throw new Error("认证失败，请检查 Token 是否有效");
    if (res.status === 403) throw new Error("请求被拒绝，请检查仓库权限或请求限额");
    if (res.status === 404) throw new Error("找不到仓库或没有密钥访问权限");
    if (res.status === 422) throw new Error("请检查密钥名称、长度及仓库密钥数量限制");
    throw new Error("GitHub 请求失败，请稍后重试");
  }
  if (res.status === 204 || init.method === "PUT") return undefined as T;
  return (await res.json()) as T;
}

/** Validate token by fetching the authenticated user. */
export async function verifyToken(token: string, signal?: AbortSignal): Promise<{ login: string }> {
  return gh<{ login: string }>(token, "/user", { signal });
}

/** De-duplicate entries if the updated order changes between pages. */
export async function listRepos(token: string, signal?: AbortSignal): Promise<RepoItem[]> {
  const all = new Map<string, RepoItem>();
  const perPage = 100;
  for (let page = 1; ; page++) {
    const batch = await gh<RepoItem[]>(
      token,
      `/user/repos?per_page=${perPage}&page=${page}&sort=updated&affiliation=owner,collaborator,organization_member`,
      { signal },
    );
    const count = all.size;
    for (const repo of batch) all.set(repo.full_name, repo);
    if (batch.length < perPage || all.size === count) break;
  }
  return [...all.values()];
}

type PublicKey = { key_id: string; key: string };

async function getActionsPublicKey(
  token: string,
  owner: string,
  repo: string,
): Promise<PublicKey> {
  return gh<PublicKey>(token, `/repos/${owner}/${repo}/actions/secrets/public-key`);
}

async function encryptSecret(secret: string, publicKeyB64: string): Promise<string> {
  const sodium = (await import("libsodium-wrappers")).default;
  await sodium.ready;
  const keyBytes = sodium.from_base64(publicKeyB64, sodium.base64_variants.ORIGINAL);
  const messageBytes = sodium.from_string(secret);
  const encryptedBytes = sodium.crypto_box_seal(messageBytes, keyBytes);
  return sodium.to_base64(encryptedBytes, sodium.base64_variants.ORIGINAL);
}

/** Create or update a single Actions secret. */
export async function putActionSecret(
  token: string,
  owner: string,
  repo: string,
  name: string,
  value: string,
  publicKey: PublicKey,
): Promise<void> {
  const encrypted_value = await encryptSecret(value, publicKey.key);
  await gh(token, `/repos/${owner}/${repo}/actions/secrets/${encodeURIComponent(name)}`, {
    method: "PUT",
    body: JSON.stringify({
      encrypted_value,
      key_id: publicKey.key_id,
    }),
  });
}

export async function listSecretNames(token: string, repo: string, signal: AbortSignal) {
  const names = new Set<string>();
  for (let page = 1; ; page++) {
    const batch = await gh<{ total_count: number; secrets: { name: string }[] }>(
      token, `/repos/${repo}/actions/secrets?per_page=100&page=${page}`,
      { signal, cache: "no-store" },
    );
    const before = names.size;
    for (const item of batch.secrets) names.add(item.name.toUpperCase());
    if (names.size >= batch.total_count) return names;
    if (names.size === before) throw new Error("仓库密钥列表有变动，请重试");
  }
}

export type Target = { repo: string; keys: string[] };
export type Outcome = InjectResult & { repo: string };

export async function injectSecrets(
  token: string,
  targets: Target[],
  values: Record<string, string>,
  progress: (completed: number) => void,
) {
  const results: Outcome[] = [];
  for (const { repo, keys } of targets) {
    const [owner, name] = repo.split("/");
    let publicKey: PublicKey;
    try {
      publicKey = await getActionsPublicKey(token, owner, name);
    } catch (error) {
      for (const key of keys) results.push({ repo, name: key, ok: false, error: requestError(error) });
      progress(results.length);
      continue;
    }
    for (const key of keys) {
      try {
        await putActionSecret(token, owner, name, key, values[key], publicKey);
        results.push({ repo, name: key, ok: true });
      } catch (error) {
        results.push({ repo, name: key, ok: false, error: requestError(error) });
      }
      progress(results.length);
    }
  }
  return results;
}

export function requestError(error: unknown) {
  if (error instanceof DOMException && error.name === "TimeoutError") return "请求超时，请重试";
  if (error instanceof TypeError) return "无法连接 GitHub，请检查网络";
  return error instanceof Error ? error.message : "请求失败，请重试";
}
