import type { Run } from "./catalog";
import { TRACKING_BATCH_SIZE, trackShipments } from "./novaposhta";
import { setState } from "./sync-state";

const CURSOR = "np_tracking_cursor";

// Одна невелика пачка за годину. Якщо активних ТТН більше, курсор забезпечує обхід без голодування.
export async function syncNpTracking(run: Run, track = trackShipments) {
  const rows = await run(
    `SELECT s.id, s."trackingId" AS ttn, s.status AS "shipmentStatus", o.status::text AS "orderStatus"
     FROM "Shipment" s JOIN "Order" o ON o.id = s."orderId"
     WHERE s.carrier = 'NOVA_POSHTA' AND s."trackingId" ~ '^[0-9]{14}$'
       AND o.status NOT IN ('DELIVERED', 'CANCELLED')
     ORDER BY (s.id <= COALESCE((SELECT value FROM "SyncState" WHERE key = $1), '')), s.id
     LIMIT $2`, [CURSOR, TRACKING_BATCH_SIZE + 1]
  );
  const batch = rows.slice(0, TRACKING_BATCH_SIZE);
  if (!batch.length) return { checked: 0, shipments: 0, delivered: 0 };

  const tracking = await track([...new Set(batch.map(r => String(r.ttn)))]);
  const byNumber = new Map(tracking.map(r => [r.number, r]));
  const changes = batch.flatMap(row => {
    const status = byNumber.get(String(row.ttn));
    if (!status || (!status.delivered && status.status === row.shipmentStatus)) return [];
    return [{ id: String(row.id), ttn: String(row.ttn), status: status.status,
      delivered: status.delivered, orderStatus: String(row.orderStatus) }];
  });
  let shipments = 0, delivered = 0;
  if (changes.length) {
    // Одне атомарне SQL-оновлення. Повторно перевіряємо ТТН, перевізника та стан
    // замовлення, якщо менеджер змінив їх між читанням і відповіддю API.
    const result = await run(
      `WITH input AS (
         SELECT * FROM jsonb_to_recordset($1::jsonb)
           AS x(id text, ttn text, status text, delivered boolean, "orderStatus" text)
       ), matched AS MATERIALIZED (
         SELECT s.id, s."orderId", i.status, i.delivered
         FROM input i JOIN "Shipment" s ON s.id = i.id
         JOIN "Order" o ON o.id = s."orderId"
         WHERE s."trackingId" = i.ttn AND s.carrier = 'NOVA_POSHTA'
           AND o.status::text = i."orderStatus" AND o.status NOT IN ('DELIVERED', 'CANCELLED')
         FOR UPDATE OF o, s
       ), updated_shipments AS (
         UPDATE "Shipment" s SET status = m.status FROM matched m
         WHERE s.id = m.id AND s.status IS DISTINCT FROM m.status RETURNING s.id
       ), updated_orders AS (
         UPDATE "Order" o SET status = 'DELIVERED', "updatedAt" = now() FROM matched m
         WHERE o.id = m."orderId" AND m.delivered RETURNING o.id
       )
       SELECT (SELECT count(*)::int FROM updated_shipments) AS shipments,
              (SELECT count(*)::int FROM updated_orders) AS delivered`,
      [JSON.stringify(changes)]
    );
    shipments = Number(result[0]?.shipments ?? 0);
    delivered = Number(result[0]?.delivered ?? 0);
  }
  if (rows.length > TRACKING_BATCH_SIZE) await setState(run, CURSOR, String(batch[batch.length - 1].id));
  return { checked: batch.length, shipments, delivered };
}
