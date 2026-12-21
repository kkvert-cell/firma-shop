// Довідники Нової пошти (міста й відділення). Ключ живе лише на сервері (секрет NOVAPOSHTA_API_KEY).

const DEFAULT_URL = "https://api.novaposhta.ua/v2.0/json/";

export class NpUnavailable extends Error {}

type NpResponse = { success?: boolean; data?: unknown; errors?: unknown };

async function npCall(modelName: string, calledMethod: string, methodProperties: Record<string, unknown>) {
  const apiKey = process.env.NOVAPOSHTA_API_KEY;
  if (!apiKey) throw new NpUnavailable("NOVAPOSHTA_API_KEY не задано");
  const res = await fetch(process.env.NOVAPOSHTA_BASE_URL ?? DEFAULT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey, modelName, calledMethod, methodProperties }),
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`Нова пошта відповіла ${res.status}`);
  const json = (await res.json()) as NpResponse;
  if (!json.success) throw new Error("Нова пошта повернула помилку");
  return json.data;
}

export type NpCity = { ref: string; name: string };
export type NpWarehouse = { ref: string; label: string; kind: "branch" | "postomat" | "other" };

type Rec = Record<string, unknown>;

export async function searchCities(query: string): Promise<NpCity[]> {
  const data = (await npCall("Address", "searchSettlements", { CityName: query, Limit: "10" })) as Rec[];
  const addresses = (data?.[0]?.Addresses ?? []) as Rec[];
  return addresses
    .filter((a) => a.DeliveryCity && Number(a.Warehouses ?? 1) > 0) // тільки де є відділення
    .map((a) => ({ ref: String(a.DeliveryCity), name: String(a.Present) }));
}

export async function searchWarehouses(cityRef: string, query: string): Promise<NpWarehouse[]> {
  const data = (await npCall("AddressGeneral", "getWarehouses", {
    CityRef: cityRef,
    FindByString: query,
    Limit: "40",
    Page: "1",
    Language: "UA",
  })) as Rec[];
  return (Array.isArray(data) ? data : []).map((w) => {
    const cat = String(w.CategoryOfWarehouse ?? "");
    return {
      ref: String(w.Ref),
      label: String(w.Description),
      kind: cat === "Postomat" ? "postomat" : cat === "Branch" ? "branch" : "other",
    };
  });
}

export const TRACKING_BATCH_SIZE = 20;
export type NpTracking = { number: string; status: string; delivered: boolean };

const TRACKING_STATUS: Record<string, string> = {
  "1": "Очікує відправлення", "12": "Комплектується",
  "4": "В дорозі", "41": "В дорозі", "5": "В дорозі", "6": "В дорозі", "101": "В дорозі",
  "7": "Очікує отримання", "8": "Очікує отримання",
  "9": "Отримано", "10": "Отримано", "11": "Отримано", "106": "Отримано",
  "102": "Повернення", "103": "Відмова від отримання",
  "104": "Переадресовано", "105": "Припинено зберігання",
  "111": "Невдала спроба доставки", "112": "Дату доставки перенесено",
};

// Довіряємо тільки відомим кодам API, не тексту відповіді чи статусу переказу коштів.
export function parseTracking(data: unknown, numbers: string[]): NpTracking[] {
  const requested = new Set(numbers);
  const found = new Map<string, NpTracking>();
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  if (!Array.isArray(data)) return [];
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const number = String(row.Number ?? "");
    if (!requested.has(number)) continue;
    if (seen.has(number)) { duplicates.add(number); continue; }
    seen.add(number);
    const status = TRACKING_STATUS[String(row.StatusCode ?? "")];
    if (!status || !Object.hasOwn(TRACKING_STATUS, String(row.StatusCode ?? ""))) continue;
    found.set(number, { number, status, delivered: status === "Отримано" });
  }
  return [...found.values()].filter(r => !duplicates.has(r.number));
}

export async function trackShipments(numbers: string[]): Promise<NpTracking[]> {
  const unique = [...new Set(numbers)];
  if (!unique.length) return [];
  if (unique.length > TRACKING_BATCH_SIZE || unique.some(n => !/^\d{14}$/.test(n))) {
    throw new Error("Invalid Nova Poshta tracking batch");
  }
  const data = await npCall("TrackingDocument", "getStatusDocuments", {
    Documents: unique.map(DocumentNumber => ({ DocumentNumber })),
  });
  return parseTracking(data, unique);
}
