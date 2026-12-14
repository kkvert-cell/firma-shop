// Reproducible READ-ONLY comparison of two PINNED Cloudflare staging Previews.
// This measures HTTP time-to-headers and full-response duration, NOT CPU time.
// The baselines are pinned intentionally: diagnostic-only commits must not change
// which versions are being compared. Never point this script at production.
import { mkdirSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

const targets = [
  {
    name: "PR31_SQL_REDUCTION",
    base: "https://e164ec8d-firma-shop.kkvert.workers.dev",
    commit: "f0a985be6602286fba5ff7cfd5b077b64d4ccd59",
  },
  {
    name: "PR32_SCOPED_REUSE",
    base: "https://a5c318a4-firma-shop.kkvert.workers.dev",
    commit: "b9db2ac6d6cdb13c211430ea515f43823e1ccc13",
  },
];
const paths = [
  "/product/p2280913358-avtomobilnyj-diagnosticheskij-obd2",
  "/product/p1669135757-nabor-elektricheskij-payalnik",
  "/product/p1678791348-komplekt-elektricheskij-payalnik",
  "/product/p3278984860-payalnaya-nagrevalnaya-platforma",
  "/product/p3280140406-portativnaya-payalnaya-stantsiya",
];

const report = {
  scope: "Pinned, isolated staging Preview comparisons only; GET only; no orders, database writes, or production URLs",
  caveat: "Network + server + runtime timing, NOT Worker CPU, p95 server CPU, or a statistically representative user latency benchmark",
  targets: targets.map(({name,commit})=>({name,commit})),
  rows: [],
};

const summarize = (a) => {
  const sorted = a.toSorted((x,y)=>x-y);
  const percentile = (p) => sorted[Math.max(0, Math.ceil(sorted.length*p)-1)] ?? null;
  return {
    count: sorted.length,
    minMs: sorted[0] === undefined ? null : Math.round(sorted[0]),
    p50Ms: percentile(.5) === null ? null : Math.round(percentile(.5)),
    p90Ms: percentile(.9) === null ? null : Math.round(percentile(.9)),
    maxMs: sorted.at(-1) === undefined ? null : Math.round(sorted.at(-1)),
  };
};

async function get(target, path, phase) {
  const started = performance.now();
  let resp, headerMs = null;
  try {
    resp = await fetch(target.base + path, {
      method: "GET",
      redirect: "manual",
      headers: { "user-agent": "FirmaShop-ReadOnly-Preview-Audit/1.0" },
      signal: AbortSignal.timeout(30000),
    });
    headerMs = performance.now()-started;
    const body = await resp.arrayBuffer();
    const totalMs = performance.now()-started;
    const commit = resp.headers.get("x-firma-preview-commit");
    const cache = resp.headers.get("cache-control") ?? "";
    const robots = resp.headers.get("x-robots-tag") ?? "";
    const passed = resp.status===200 &&
      commit===target.commit &&
      /no-store/i.test(cache) &&
      /noindex/i.test(robots) &&
      body.byteLength > 1500;
    const row = {
      target: target.name, phase, path, status: resp.status,
      ttfbMs: Math.round(headerMs), totalMs: Math.round(totalMs),
      responseBytes: body.byteLength,
      commitMatch: commit===target.commit,
      previewNoStore: /no-store/i.test(cache), previewNoIndex: /noindex/i.test(robots),
      passed,
    };
    report.rows.push(row);
    console.log("PDP_BENCH_RESPONSE " + JSON.stringify({target:row.target,phase,path,status:row.status,ttfbMs:row.ttfbMs,totalMs:row.totalMs,passed}));
    if (!passed) throw Error("Unsafe or failed Preview response for "+target.name+" ("+resp.status+")");
  } catch (e) {
    if (!report.rows.some(r=>r.target===target.name&&r.phase===phase&&r.path===path)) {
      report.rows.push({ target:target.name,phase,path,status:null,ttfbMs:headerMs===null?null:Math.round(headerMs),passed:false,errorType:e?.name==="TimeoutError"?"TimeoutError":"RequestError" });
    }
    throw e;
  }
}

async function main() {
  // Preflight prevents accidentally comparing a Preview that changed its
  // deployment or lost isolation. robots.txt must disallow crawlers.
  for (const target of targets) {
    const resp = await fetch(target.base+"/robots.txt", {method:"GET",signal:AbortSignal.timeout(15000)});
    const text = await resp.text();
    if (resp.status!==200 ||
        // robots.txt intentionally has no commit header; product responses are pinned below.
        !/Disallow:\s*\//.test(text))
      throw Error("Failed isolated-preview preflight: "+target.name);
  }
  for (const target of targets) await get(target, paths[0], "warmup");
  // Interleave orders in an AB/BA pattern to limit temporal skew. Fifteen
  // samples per version: only a directional signal, not a release gate.
  for (let i=0;i<15;i++) {
    const path=paths[i%paths.length];
    const ordered=i%2===0?targets:[...targets].reverse();
    for (const target of ordered) await get(target,path,"sample-"+String(i+1).padStart(2,"0"));
  }
  report.summary=targets.map(t=>{
    const rows=report.rows.filter(r=>r.target===t.name&&r.phase.startsWith("sample-"));
    return {
      target:t.name,
      success:rows.filter(r=>r.passed).length,
      errors:rows.filter(r=>!r.passed).length,
      headers:summarize(rows.filter(r=>r.passed).map(r=>r.ttfbMs)),
      fullResponse:summarize(rows.filter(r=>r.passed).map(r=>r.totalMs)),
    };
  });
  console.log("PDP_BENCH_SUMMARY "+JSON.stringify(report.summary));
}

try { await main(); }
finally {
  mkdirSync("test-results", {recursive:true});
  writeFileSync("test-results/pdp-preview-ab-benchmark.json", JSON.stringify(report,null,2)+"\n");
}
