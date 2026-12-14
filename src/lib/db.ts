import { neon } from "@neondatabase/serverless";
// Берём только клиент (без пула pg-pool и «нативных» привязок): так в воркере меньше кода
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore: у подпути pg/lib/client нет описания типов, используем типы основного пакета
import PgClient from "pg/lib/client.js";
import type { Client as PgClientType, ClientConfig } from "pg";
const Client = PgClient as unknown as new (config: ClientConfig) => PgClientType;
import { markDbError } from "./db-health";
import { withScopedPgClients, type ScopedPgClient, type PgPhase } from "./pg-request-scope";

// Все обращения к базе в проекте идут через один интерфейс: вызов sql(запрос, параметры) (и sql`...` в legacy-redirects.ts).
// Драйвер выбирается переменной DB_DRIVER, поэтому смена базы не требует правок остального кода:
//   neon       (по умолчанию) — HTTP-драйвер Neon, строка подключения DATABASE_URL
//   hyperdrive — Supabase (или любой Postgres) через Cloudflare Hyperdrive, привязка HYPERDRIVE в wrangler.json
//   postgres   — прямое TCP-подключение по DATABASE_URL: для тестов и локальной работы. Шифрованное (TLS) подключение из Workers напрямую
//                к Supabase на проверке не пройдено — на сайте использовать hyperdrive
// Структура таблиц описана в prisma/schema.prisma и sql/: запросы пишутся как обычный SQL, без ORM.
//
// getSql() создаёт подключение лениво (не при импорте файла), чтобы сборка не падала, если переменная DATABASE_URL
// временно не задана (например, при локальной сборке без .env).
//
// Любой сбой базы — и при создании подключения (нет привязки HYPERDRIVE, нет DATABASE_URL, неверный DB_DRIVER),
// и при подключении/выполнении запроса — отмечается флагом markDbError(): кэш страниц (page-cache.ts) по нему
// не запоминает страницу-заглушку и отвечает 503 вместо 200.

type Sql = ReturnType<typeof neon>;
type Rows = Record<string, unknown>[];

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

// Привязки Cloudflare (Hyperdrive) приходят в env воркера; worker.ts кладёт его сюда перед обработкой каждого запроса
function workerEnv(): Record<string, unknown> {
  return ((globalThis as unknown as { __FIRMA_ENV?: Record<string, unknown> }).__FIRMA_ENV ?? {}) as Record<string, unknown>;
}

// Запрос в виде sql(текст, параметры) или sql`текст ${значение}`
function parseCall(args: unknown[]): { text: string; params: unknown[] | undefined } {
  const first = args[0];
  if (Array.isArray(first) && "raw" in (first as object)) {
    const strings = first as unknown as string[];
    const values = args.slice(1);
    return { text: strings.reduce((acc, s, i) => acc + s + (i < values.length ? `$${i + 1}` : ""), ""), params: values };
  }
  return { text: String(first), params: args[1] as unknown[] | undefined };
}

const MAX_PARALLEL = 4; // одновременных соединений на один runner: в Workers одновременно открытых соединений не больше 6

// Postgres по TCP (pg). На каждый запрос — своё короткое соединение: в Cloudflare Workers соединение нельзя
// переиспользовать между запросами сайта, а Hyperdrive держит пул у себя, поэтому открывать соединение дёшево.
function pgRunner(config: () => ClientConfig): Sql {
  let active = 0;
  const waiters: (() => void)[] = [];
  const acquire = async () => {
    if (active >= MAX_PARALLEL) await new Promise<void>((r) => waiters.push(r));
    active++;
  };
  const release = () => {
    active--;
    waiters.shift()?.();
  };
  const exec = async (text: string, params: unknown[] | undefined): Promise<Rows> => {
    await acquire();
    let client: PgClientType | undefined;
    let phase: "connect" | "query" | "cleanup" = "connect";
    try {
      // Клиент создаётся внутри try: если конструктор бросит исключение (например, неверная строка подключения),
      // слот всё равно освободится, иначе после нескольких таких сбоев все запросы встали бы в очередь навсегда
      client = new Client(config());
      // node-postgres emits socket errors as events, sometimes outside connect/query promises.
      // Handle them to avoid an unhandled EventEmitter 'error' and log only safe diagnostics:
      // never log connection strings, SQL texts, parameter values or customer data.
      client.on("error", (err: Error & { code?: string }) => {
        const code = typeof err.code === "string" && /^[A-Z0-9_]{1,20}$/.test(err.code) ? err.code : "UNKNOWN";
        if (phase === "cleanup") {
          // Hyperdrive/Cloudflare may emit a socket error while client.end() is
          // closing an ALREADY successful query. This is not evidence that the
          // database read failed: marking dbHealth here turns valid HTML into 503.
          // Connect/query failures remain fatal and are caught by exec() below.
          console.warn("[firma-db] pg socket cleanup event", { phase, code });
          return;
        }
        markDbError();
        console.error("[firma-db] pg client socket error", { phase, code });
      });
      await client.connect();
      phase = "query";
      const r = await client.query(text, params as unknown[]);
      return Array.isArray(r) ? (r[r.length - 1]?.rows ?? []) : r.rows; // несколько команд в одном запросе — результат последней
    } catch (err) {
      markDbError();
      const code = typeof (err as { code?: unknown })?.code === "string"
        && /^[A-Z0-9_]{1,20}$/.test((err as { code: string }).code)
        ? (err as { code: string }).code : "UNKNOWN";
      console.error("[firma-db] pg operation failed", { phase, code });
      throw err;
    } finally {
      phase = "cleanup";
      // Keep existing connection lifecycle unchanged in this diagnostic-only PR.
      // Cloudflare suggests per-invocation clients without end() for Hyperdrive;
      // changing that requires request-scoped pooling to stay within socket limits.
      await client?.end().catch(() => undefined);
      release();
    }
  };
  const run = ((...args: unknown[]) => {
    const { text, params } = parseCall(args);
    return exec(text, params);
  }) as unknown as Sql;
  return run;
}

function createDriver(kind: string): Sql {
  const timeouts = { connectionTimeoutMillis: num(process.env.DB_CONNECT_TIMEOUT_MS, 8000), query_timeout: num(process.env.DB_QUERY_TIMEOUT_MS, 25000) };
  if (kind === "neon") {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL не задана — перевірте .env / налаштування хостингу");
    return neon(process.env.DATABASE_URL);
  }
  if (kind === "hyperdrive") {
    const cs = (workerEnv().HYPERDRIVE as { connectionString?: string } | undefined)?.connectionString;
    if (!cs) throw new Error("DB_DRIVER=hyperdrive, але привʼязку HYPERDRIVE не знайдено (wrangler.json → hyperdrive)");
    return pgRunner(() => ({ connectionString: cs, ...timeouts })); // Hyperdrive сам шифрует канал до базы
  }
  if (kind === "postgres") {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL не задана — перевірте .env / налаштування хостингу");
    // Шифрование: DB_SSL=off — без него, DB_SSL=on — всегда; по умолчанию включено для всех адресов, кроме локальных
    const local = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
    const ssl = process.env.DB_SSL === "off" ? false : process.env.DB_SSL === "on" || !local ? { rejectUnauthorized: false } : false;
    return pgRunner(() => ({ connectionString: url, ssl, ...timeouts }));
  }
  throw new Error(`DB_DRIVER="${kind}" не підтримується (доступно: neon, hyperdrive, postgres)`);
}

// Запоминаем, что запрос не удался (для кэша страниц), не меняя результат: вызывающий код получает тот же промис
function watched(sql: Sql): Sql {
  const w = ((...args: unknown[]) => {
    let r: unknown;
    try {
      r = (sql as unknown as (...a: unknown[]) => unknown)(...args);
    } catch (e) {
      markDbError(); // драйвер мог выбросить ошибку сразу, не вернув промис
      throw e;
    }
    if (r && typeof (r as Promise<unknown>).then === "function") (r as Promise<unknown>).then(undefined, markDbError);
    return r;
  }) as unknown as Sql;
  return Object.assign(w, sql);
}

export function getSql() {
  try {
    const runtimeDriver = workerEnv().DB_DRIVER;
    // Preview must use the explicit runtime binding, not a build-time DATABASE_URL or old Neon fallback.
    return watched(createDriver(typeof runtimeDriver === "string" ? runtimeDriver : (process.env.DB_DRIVER || "neon")));
  } catch (e) {
    // Не удалось даже создать подключение (нет привязки HYPERDRIVE, нет DATABASE_URL, неверный DB_DRIVER):
    // это такой же сбой базы, как недоступный Supabase. Вне запроса к сайту (cron, сборка) markDbError ничего не делает.
    markDbError();
    throw e;
  }
}

// Opt-in experiment for the PUBLIC product loader only. Connections remain
// local to this one awaited page-data load: never global, never cross-request.
// Keep existing getSql() and all admin/checkout/background paths unchanged.
export async function withProductSqlRunner<T>(callback: (sql: Sql) => Promise<T>): Promise<T> {
  const runtimeDriver = workerEnv().DB_DRIVER;
  const kind = typeof runtimeDriver === "string" ? runtimeDriver : (process.env.DB_DRIVER || "neon");
  if (kind !== "hyperdrive") return callback(getSql());

  try {
    const cs = (workerEnv().HYPERDRIVE as { connectionString?: string } | undefined)?.connectionString;
    if (!cs) throw new Error("Hyperdrive binding missing for scoped product query");
    const config: ClientConfig = {
      connectionString: cs,
      connectionTimeoutMillis: num(process.env.DB_CONNECT_TIMEOUT_MS, 8000),
      query_timeout: num(process.env.DB_QUERY_TIMEOUT_MS, 25000),
    };
    const safeFault = (err: unknown, phase: PgPhase) => {
      if (phase === "cleanup") return;
      markDbError();
      const code = typeof (err as { code?: unknown })?.code === "string"
        && /^[A-Z0-9_]{1,20}$/.test((err as { code: string }).code)
        ? (err as { code: string }).code : "UNKNOWN";
      console.error("[firma-db] scoped pg operation failed", { phase, code });
    };
    return await withScopedPgClients(
      () => new Client(config) as unknown as ScopedPgClient,
      async (query) => {
        const run = ((...args: unknown[]) => {
          const { text, params } = parseCall(args);
          return query(text, params);
        }) as unknown as Sql;
        return callback(watched(run));
      },
      safeFault,
      2,
    );
  } catch (err) {
    markDbError();
    throw err;
  }
}
