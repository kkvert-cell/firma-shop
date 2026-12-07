import { neon } from "@neondatabase/serverless";
// Берём только клиент (без пула pg-pool и «нативных» привязок): так в воркере меньше кода
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore: у подпути pg/lib/client нет описания типов, используем типы основного пакета
import PgClient from "pg/lib/client.js";
import type { Client as PgClientType, ClientConfig } from "pg";
const Client = PgClient as unknown as new (config: ClientConfig) => PgClientType;
import { markDbError } from "./db-health";
import { requestDbScope } from "./request-db-context";
import { createHyperdriveExecutor } from "./hyperdrive-executor";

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

// Локальний/direct postgres: коротке з'єднання на кожен запит із явним end().
// Hyperdrive використовує окремий executor нижче: один pg.Client на SSR/cron
// invocation без end(), згідно з актуальними рекомендаціями Cloudflare.
// Ніколи не переносимо TCP-клієнти між HTTP-запитами.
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
    try {
      // Клиент создаётся внутри try: если конструктор бросит исключение (например, неверная строка подключения),
      // слот всё равно освободится, иначе после нескольких таких сбоев все запросы встали бы в очередь навсегда
      client = new Client(config());
      await client.connect();
      const r = await client.query(text, params as unknown[]);
      return Array.isArray(r) ? (r[r.length - 1]?.rows ?? []) : r.rows; // несколько команд в одном запросе — результат последней
    } finally {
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
    // Hyperdrive reuses connections to Supabase at the edge. Using client.end()
    // for every SQL statement can generate late pg-cloudflare socket read
    // rejections, even when the HTTP response is 200. Cloudflare cleans up the
    // Worker-side connection when this invocation ends: do NOT call end().
    // Each getSql()/getRunner() constructs its own request-local executor.
    const exec = createHyperdriveExecutor(() => {
      const client = new Client({ connectionString: cs, ...timeouts });
      // node-postgres emits an EventEmitter "error" for unexpected idle
      // disconnects. Without a listener, Node treats that as an uncaught
      // exception. Query errors still reject their own Promises and are
      // recorded by watched(); this handler only logs idle socket failures.
      client.on("error", (error: Error) => {
        const message = error instanceof Error ? error.message : String(error);
        console.error("[hyperdrive] PostgreSQL client socket error:", message.slice(0, 300));
      });
      return client;
    });
    return ((...args: unknown[]) => {
      const { text, params } = parseCall(args);
      return exec(text, params);
    }) as unknown as Sql;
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
  const context = requestDbScope.getStore();
  if (context?.sql) return context.sql as Sql;
  try {
    const sql = watched(createDriver(process.env.DB_DRIVER || "neon"));
    // Share the same runner and its single Hyperdrive socket only within
    // this HTTP/cron invocation. No cross-request connection reuse.
    if (context) context.sql = sql;
    return sql;
  } catch (e) {
    // Не удалось даже создать подключение (нет привязки HYPERDRIVE, нет DATABASE_URL, неверный DB_DRIVER):
    // это такой же сбой базы, как недоступный Supabase. Вне запроса к сайту (cron, сборка) markDbError ничего не делает.
    markDbError();
    throw e;
  }
}
