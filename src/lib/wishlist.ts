// «Обране» зберігається в браузері (localStorage), як і кошик: працює без реєстрації.
// Якщо покупець увійшов у кабінет, список ще й зберігається на сервері (див. syncWish) і доступний на всіх пристроях.
// Ціни й наявність береться свіжими з сервера на сторінці /wishlist.

const KEY = "firma-wish-v1";
const SYNC_KEY = "firma-wish-sync"; // id кабінету, з яким список уже синхронізовано
const EVENT = "firma-wish";
export const MAX_WISH = 60;

const valid = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string" && /^[0-9a-zA-Z-]{6,64}$/.test(x)).slice(0, MAX_WISH) : [];

export function readWish(): string[] {
  if (typeof window === "undefined") return [];
  try {
    return valid(JSON.parse(window.localStorage.getItem(KEY) ?? "[]"));
  } catch {
    return [];
  }
}

function writeLocal(ids: string[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(ids.slice(0, MAX_WISH)));
  } catch {
    // приватний режим / переповнення — обране просто не збережеться
  }
  window.dispatchEvent(new Event(EVENT));
}

const hasHint = () => document.cookie.split("; ").some((c) => c.startsWith("firma_cust_hint="));
const getFlag = () => {
  try {
    return window.localStorage.getItem(SYNC_KEY);
  } catch {
    return null;
  }
};
const setFlag = (v: string | null) => {
  try {
    if (v) window.localStorage.setItem(SYNC_KEY, v);
    else window.localStorage.removeItem(SYNC_KEY);
  } catch {
    // ігноруємо
  }
};

let syncing: Promise<void> | null = null;
let dirty = false; // покупець змінив список, поки йшла синхронізація
let chain: Promise<void> = Promise.resolve();

// Надсилає поточний список на сервер (по черзі, після початкової синхронізації)
function pushServer() {
  if (!hasHint()) return;
  chain = chain.then(async () => {
    await (syncing ?? Promise.resolve());
    try {
      await fetch("/api/account/wishlist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: readWish() }) });
    } catch {
      // без зв'язку: список лишається в браузері, наступна зміна його надішле
    }
  });
}

// Викликається при відкритті сторінок з «Обраним». Для гостей нічого не робить (без запитів до сервера).
export function syncWish(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  const flag = getFlag();
  if (!hasHint() && !flag) return Promise.resolve();
  syncing ??= (async () => {
    try {
      const r = await fetch("/api/account/wishlist", { cache: "no-store" });
      if (!r.ok) return;
      const d = (await r.json()) as { auth: boolean; uid?: string; ids?: unknown };
      if (!d.auth || !d.uid) {
        // вийшов із кабінету: прибираємо чужий список із цього пристрою
        if (flag) {
          setFlag(null);
          writeLocal([]);
        }
        return;
      }
      const server = valid(d.ids);
      const local = readWish();
      if (flag === d.uid && !dirty) {
        writeLocal(server); // сервер — головне джерело
        return;
      }
      // перший вхід на цьому пристрої (або зміна під час синхронізації): об'єднуємо
      const merged = dirty && flag === d.uid ? local : [...local, ...server.filter((x) => !local.includes(x))].slice(0, MAX_WISH);
      writeLocal(merged);
      setFlag(d.uid);
      if (merged.join() !== server.join()) {
        await fetch("/api/account/wishlist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: merged }) }).catch(() => {});
      }
    } catch {
      // сервер недоступний: працюємо з локальним списком
    }
  })();
  return syncing;
}

function write(ids: string[]) {
  dirty = true;
  writeLocal(ids);
  pushServer();
}

export function toggleWish(id: string): boolean {
  const ids = readWish();
  const has = ids.includes(id);
  write(has ? ids.filter((x) => x !== id) : [id, ...ids]);
  return !has;
}

export const removeWish = (id: string) => write(readWish().filter((x) => x !== id));

export function subscribeWish(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}
