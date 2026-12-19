import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};
const SPREADSHEET_ID = '1mhXxr7cfdnS-A_gJ6E4aixGRSzINdGP94orr-2lL45o';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type SheetSnapshot = { name: string; columns: string[]; rows: unknown[][] };

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function unwrapGviz(text: string): any {
  const open = text.indexOf('(');
  const close = text.lastIndexOf(')');
  if (open < 0 || close <= open) throw new Error('invalid_gviz_response');
  return JSON.parse(text.slice(open + 1, close));
}

async function fetchSheet(name: string): Promise<SheetSnapshot> {
  const url = new URL(`https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq`);
  url.searchParams.set('tqx', 'out:json');
  url.searchParams.set('sheet', name);
  const response = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(90000),
    headers: { Accept: 'text/plain, application/json' },
  });
  if (!response.ok) throw new Error(`google_http_${response.status}`);
  const payload = unwrapGviz(await response.text());
  if (payload?.status === 'error' || !payload?.table?.cols || !Array.isArray(payload.table.rows)) {
    throw new Error('google_sheet_payload_invalid');
  }
  const columns = payload.table.cols.map((column: any) => String(column.label || column.id || '').trim());
  const rows = payload.table.rows.map((row: any) => {
    const cells = Array.isArray(row?.c) ? row.c : [];
    return columns.map((_column: string, index: number) => {
      const value = cells[index]?.v;
      return value === undefined ? null : value;
    });
  });
  if (!columns.length || !rows.length || columns.some((column: string) => !column)) {
    throw new Error('google_sheet_empty_or_headers_missing');
  }
  const required = name === 'ZPAS637'
    ? ['Date', 'Wilayah', 'Engine', 'Luas Siram', 'Operating Time']
    : ['Kode Engine', 'Tanggal Siram', 'Pemakaian Solar'];
  if (required.some((column) => !columns.includes(column))) throw new Error(`google_sheet_schema_changed_${name.replace(/\W/g, '_').toLowerCase()}`);
  return { name, columns, rows };
}

async function rpc<T = any>(name: string, args: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(`database_${name}_${error.code || 'error'}`);
  return data as T;
}

async function stageSheet(runId: string, sheet: SheetSnapshot): Promise<number> {
  const { data: snapshotId, error: createError } = await supabase.rpc('irrigation_create_snapshot', {
    p_run_id: runId,
    p_source_name: sheet.name,
    p_columns: sheet.columns,
    p_expected_rows: sheet.rows.length,
    p_notes: 'Captured by server-side Google Visualization API sync.',
  });
  if (createError || snapshotId == null) throw new Error(`database_snapshot_${sheet.name.replace(/\W/g, '_').toLowerCase()}`);

  const batchSize = 500; // SQL RPC batas maksimum 500 baris per pemanggilan.
  const batchConcurrency = 3;
  const batchStride = batchSize * batchConcurrency;
  for (let windowStart = 0; windowStart < sheet.rows.length; windowStart += batchStride) {
    const inserts = [];
    for (let batchStart = windowStart; batchStart < Math.min(windowStart + batchStride, sheet.rows.length); batchStart += batchSize) {
      const batch = sheet.rows.slice(batchStart, batchStart + batchSize).map((values, offset) => ({
        source_row_number: batchStart + offset + 2,
        values_json: values,
      }));
      inserts.push(rpc('irrigation_insert_snapshot_rows', {
        p_snapshot_id: snapshotId,
        p_rows: batch,
      }));
    }
    await Promise.all(inserts);
  }
  return Number(snapshotId);
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json(405, { status: 'method_not_allowed' });

  let token: string | null = null;
  let runId: string | null = null;
  const syncStartedAt = performance.now();
  const timing = { source_ms: 0, staging_ms: 0, promote_ms: 0 };
  try {
    let body: any = {};
    try { body = await request.json(); } catch { /* empty POST is treated as a manual sync */ }
    // This label is informational only: all callers, including the daily job, use the same 5-minute lock.
    const trigger = body?.trigger === 'daily' ? 'daily' : 'manual';

    const claimRows = await rpc<any[]>('irrigation_claim_sync', {});
    const claim = Array.isArray(claimRows) ? claimRows[0] : claimRows;
    if (!claim || claim.status !== 'claimed' || !claim.token) {
      const retry = Math.max(1, Number(claim?.retry_after_seconds) || 300);
      return json(claim?.status === 'running' ? 409 : 429, {
        status: claim?.status || 'unavailable',
        retry_after_seconds: retry,
      });
    }
    token = String(claim.token);
    runId = await rpc<string>('irrigation_create_run', { p_trigger_kind: trigger });

    // Both sheets must be captured before either becomes active.
    let phaseStartedAt = performance.now();
    const [activities, index] = await Promise.all([
      fetchSheet('ZPAS637'),
      fetchSheet('Index Solar'),
    ]);
    timing.source_ms = Math.round(performance.now() - phaseStartedAt);
    if (activities.rows.length < 10000 || index.rows.length < 1) throw new Error('source_row_count_below_safety_floor');

    phaseStartedAt = performance.now();
    const [activitySnapshotId, indexSnapshotId] = await Promise.all([
      stageSheet(runId, activities),
      stageSheet(runId, index),
    ]);
    timing.staging_ms = Math.round(performance.now() - phaseStartedAt);
    phaseStartedAt = performance.now();
    await rpc('irrigation_promote_sync', {
      p_run_id: runId,
      p_activity_snapshot_id: activitySnapshotId,
      p_index_snapshot_id: indexSnapshotId,
      p_token: token,
    });
    timing.promote_ms = Math.round(performance.now() - phaseStartedAt);
    const totalMs = Math.round(performance.now() - syncStartedAt);
    console.info('[irrigation-sync] promoted', { runId, activityRows: activities.rows.length, indexRows: index.rows.length, ...timing, total_ms: totalMs });

    return json(200, {
      status: 'promoted',
      run_id: runId,
      activity_rows: activities.rows.length,
      index_rows: index.rows.length,
      timings_ms: { ...timing, total: totalMs },
      completed_at: new Date().toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'sync_failed';
    const errorCode = message.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 64) || 'sync_failed';
    if (token && runId) {
      try {
        await rpc('irrigation_fail_sync', {
          p_run_id: runId,
          p_token: token,
          p_error_code: errorCode,
        });
      } catch { /* lease expiry remains the final safety net */ }
    }
    console.error('[irrigation-sync]', { errorCode, ...timing, elapsed_ms: Math.round(performance.now() - syncStartedAt) });
    return json(502, { status: 'failed', error_code: errorCode, timings_ms: { ...timing, elapsed: Math.round(performance.now() - syncStartedAt) } });
  }
});
