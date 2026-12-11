/**
 * Read the Next.js build identifier for Cloudflare's page-cache key.
 *
 * Important: Workers cannot share live I/O (including a pending ASSETS.fetch
 * Promise) between separate HTTP invocations. Only a fully validated, resolved
 * build ID string may be reused across invocations.
 *
 * When an asset is unavailable or slow, return "" to disable page-cache reads
 * and writes for that request. Never reuse a stale build ID.
 */
export type AssetBinding = { fetch(req: Request): Promise<Response> };

export function createBuildVersionReader(timeoutMs = 2_000) {
  let cachedBuildId = "";

  return async (request: Request, assets?: AssetBinding): Promise<string> => {
    if (cachedBuildId) return cachedBuildId;
    if (!assets) return "";

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const nextId = await Promise.race([
        assets.fetch(new Request(new URL("/BUILD_ID", request.url)))
          .then(async (response) => response.ok ? (await response.text()).trim() : ""),
        new Promise<string>((resolve) => {
          timer = setTimeout(() => resolve(""), timeoutMs);
        }),
      ]);
      if (/^[A-Za-z0-9_-]{4,64}$/.test(nextId)) cachedBuildId = nextId;
    } catch {
      // A missing BUILD_ID must not turn a public page into HTTP 500.
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    return cachedBuildId;
  };
}
