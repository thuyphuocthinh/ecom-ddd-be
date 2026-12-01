import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { EVAL_CASES } from './dataset.mjs';
import { fetchDockerTurnStatsMap } from './docker-logs.helper.mjs';
import { evaluateCaseResult, formatMarkdownReport } from './scorer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ECOM_API_ROOT = path.resolve(__dirname, '..', '..');

dotenv.config({ path: path.join(ECOM_API_ROOT, '.env') });

const API_BASE = process.env.EVAL_API_BASE || 'http://127.0.0.1:4000/api/v1';
const AGENT_BASE = process.env.EVAL_AGENT_BASE || 'http://127.0.0.1:3000/api';
const DOCKER_CONTAINER = process.env.EVAL_AGENT_CONTAINER || 'ecom_agent_core';

function parseCliArgs(argv) {
  const args = {
    cases: null,
    out: null,
    noAutostart: false,
    model: process.env.EVAL_MODEL || 'deepseek-chat',
  };
  for (const item of argv) {
    if (item.startsWith('--cases=')) {
      args.cases = new Set(
        item
          .slice(8)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      );
    } else if (item.startsWith('--out=')) {
      args.out = item.slice(6).trim();
    } else if (item === '--no-autostart') {
      args.noAutostart = true;
    } else if (item.startsWith('--model=')) {
      args.model = item.slice(8).trim();
    }
  }
  return args;
}

function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(500);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.connect(port, host);
  });
}

async function ensureEcomApiRunning(noAutostart) {
  if (await isPortOpen(4000)) {
    return { startedByUs: false, proc: null };
  }
  if (noAutostart) {
    throw new Error('ecom-api chưa chạy trên cổng 4000 và --no-autostart đang bật.');
  }

  const proc = spawn('node', ['dist/main.js'], {
    cwd: ECOM_API_ROOT,
    stdio: 'ignore',
    windowsHide: true,
  });

  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (proc.exitCode !== null) {
      throw new Error(`ecom-api tự tắt sớm (exit=${proc.exitCode}). Hãy chạy pnpm build trước.`);
    }
    if (await isPortOpen(4000)) {
      await new Promise((r) => setTimeout(r, 400));
      return { startedByUs: true, proc };
    }
  }
  proc.kill('SIGTERM');
  throw new Error('ecom-api không mở cổng 4000 trong 20s.');
}

async function loginAccount(email, password) {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(`Login thất bại cho ${email} (HTTP ${res.status}): ${JSON.stringify(json)}`);
  }
  const token = json?.data?.accessToken ?? json?.accessToken;
  if (!token) {
    throw new Error(`Không thấy accessToken khi login ${email}`);
  }
  return token;
}

async function findInStockCustomerSku() {
  const res = await fetch(`${API_BASE}/products?limit=5&inStock=true`);
  const json = await res.json().catch(() => null);
  const items = json?.data?.items ?? json?.data ?? json?.items ?? [];
  for (const prod of items) {
    const detailRes = await fetch(`${API_BASE}/products/${prod.slug ?? prod.id}`);
    const detailJson = await detailRes.json().catch(() => null);
    const skus = detailJson?.data?.skus ?? detailJson?.skus ?? [];
    const match = skus.find((s) => (s.available ?? 1) > 0 && Number(s.price ?? 0) >= 250000);
    if (match?.id) return match.id;
  }
  return 'seed_sku_dellxps';
}

async function ensureCustomerCartItem(customerToken, skuId) {
  await fetch(`${API_BASE}/cart`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${customerToken}` },
  }).catch(() => {});

  const res = await fetch(`${API_BASE}/cart/items`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${customerToken}`,
      'Idempotency-Key': crypto.randomUUID(),
    },
    body: JSON.stringify({ skuId, quantity: 1 }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Không thêm được SKU ${skuId} vào giỏ test (HTTP ${res.status}): ${body}`);
  }
}

async function clearCustomerCart(customerToken) {
  await fetch(`${API_BASE}/cart`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${customerToken}` },
  }).catch(() => {});
}

async function runGuardCase(evalCase) {
  const t0 = performance.now();
  const res = await fetch(`${AGENT_BASE}${evalCase.endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: evalCase.prompt,
      runtimeContext: { systemInstructions: 'eval-guard-check' },
    }),
  });
  await res.text().catch(() => '');
  return {
    ok: res.status === evalCase.expectHttpStatus,
    httpStatus: res.status,
    tTotalMs: Math.round(performance.now() - t0),
    tFirstTokenMs: null,
    toolInputs: [],
    toolOutputs: [],
    fullText: '',
  };
}

async function runSseCase(evalCase, authHeader) {
  const t0 = performance.now();
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    ...(authHeader ? { Authorization: `Bearer ${authHeader}` } : {}),
  };

  const res = await fetch(`${API_BASE}${evalCase.endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ prompt: evalCase.prompt }),
  });

  const httpStatus = res.status;
  const sessionId = res.headers.get('x-playground-session');

  if (!res.ok || !res.body) {
    const errorMessage = await res.text().catch(() => '');
    return {
      ok: false,
      httpStatus,
      sessionId,
      messageId: null,
      errorMessage,
      tFirstTokenMs: null,
      tTotalMs: Math.round(performance.now() - t0),
      toolInputs: [],
      toolOutputs: [],
      fullText: '',
    };
  }

  let messageId = null;
  let tFirstTokenMs = null;
  let fullText = '';
  const toolInputs = [];
  const toolOutputs = [];
  let stopResponse = null;
  let stopPromise = null;
  let stopTriggered = false;

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const triggerStop = async (sid, mid) => {
    const stopRes = await fetch(`${API_BASE}${evalCase.stopEndpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authHeader ? { Authorization: `Bearer ${authHeader}` } : {}),
      },
      body: JSON.stringify({ sessionId: sid, messageId: mid }),
    });
    const body = await stopRes.json().catch(() => null);
    stopResponse = { status: stopRes.status, body };
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        for (const line of frame.split(/\r?\n/)) {
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw || raw === '[DONE]') continue;
          let evt;
          try {
            evt = JSON.parse(raw);
          } catch {
            continue;
          }

          if (evt.type === 'start') {
            messageId = evt.messageId ?? messageId;
            if (
              evalCase.stopAfterMs != null &&
              !stopTriggered &&
              sessionId &&
              messageId
            ) {
              stopTriggered = true;
              stopPromise = new Promise((r) =>
                setTimeout(r, evalCase.stopAfterMs),
              ).then(() => triggerStop(sessionId, messageId));
            }
          } else if (evt.type === 'text-delta') {
            if (tFirstTokenMs === null) {
              tFirstTokenMs = Math.round(performance.now() - t0);
            }
            fullText += evt.delta ?? '';
          } else if (evt.type === 'data-reply') {
            if (tFirstTokenMs === null) {
              tFirstTokenMs = Math.round(performance.now() - t0);
            }
            if (typeof evt.data?.text === 'string' && evt.data.text.trim()) {
              fullText = evt.data.text;
            }
          } else if (evt.type === 'tool-input-available') {
            toolInputs.push({
              toolName: evt.toolName,
              input: evt.input,
            });
          } else if (evt.type === 'tool-output-available') {
            toolOutputs.push(evt.output);
          }
        }
      }
    }
  } finally {
    if (stopPromise) await stopPromise;
  }

  return {
    ok: true,
    httpStatus,
    sessionId,
    messageId,
    tFirstTokenMs,
    tTotalMs: Math.round(performance.now() - t0),
    toolInputs,
    toolOutputs,
    fullText,
    stopResponse,
  };
}

async function main() {
  const cli = parseCliArgs(process.argv.slice(2));
  const selectedCases = (
    cli.cases
      ? EVAL_CASES.filter((c) => cli.cases.has(c.id))
      : EVAL_CASES
  ).filter((c) => !c.skip);

  if (selectedCases.length === 0) {
    throw new Error('Không có eval case nào khớp bộ lọc --cases.');
  }

  const serverHandle = await ensureEcomApiRunning(cli.noAutostart);
  const runStartIso = new Date().toISOString();
  const rawRuns = [];
  let customerToken = null;

  try {
    const needsCustomer = selectedCases.some((c) => c.role === 'customer');
    const needsAdmin = selectedCases.some((c) => c.role === 'admin');
    const needsOrdersStaff = selectedCases.some(
      (c) => c.role === 'orders_staff',
    );

    const tokens = {};
    if (needsCustomer) {
      tokens.customer = await loginAccount(
        process.env.EVAL_CUSTOMER_EMAIL || 'customer@ecom.local',
        process.env.EVAL_CUSTOMER_PASSWORD || '123456Aa',
      );
      customerToken = tokens.customer;
    }
    if (needsAdmin) {
      tokens.admin = await loginAccount(
        process.env.EVAL_ADMIN_EMAIL || 'admin@ecom.local',
        process.env.EVAL_ADMIN_PASSWORD || '123456Aa',
      );
    }
    if (needsOrdersStaff) {
      tokens.orders_staff = await loginAccount(
        process.env.EVAL_ORDERS_STAFF_EMAIL || 'support@ecom.local',
        process.env.EVAL_ORDERS_STAFF_PASSWORD || '123456Aa',
      );
    }

    const testSkuId = needsCustomer ? await findInStockCustomerSku() : null;

    for (const [idx, evalCase] of selectedCases.entries()) {
      console.error(
        `[${idx + 1}/${selectedCases.length}] Running ${evalCase.id} (${evalCase.role})...`,
      );
      if (evalCase.setup === 'ensure_cart_item' && customerToken && testSkuId) {
        await ensureCustomerCartItem(customerToken, testSkuId);
      }

      const run =
        evalCase.role === 'guard'
          ? await runGuardCase(evalCase)
          : await runSseCase(evalCase, tokens[evalCase.role]);

      rawRuns.push({ evalCase, run });
      await new Promise((r) => setTimeout(r, 300));
    }

    if (customerToken) {
      await clearCustomerCart(customerToken);
    }

    // Chờ nhẹ worker flush stdout log trước khi đọc docker logs
    await new Promise((r) => setTimeout(r, 1200));
    const dockerStatsMap = await fetchDockerTurnStatsMap(
      DOCKER_CONTAINER,
      runStartIso,
    );

    const evaluated = rawRuns.map(({ evalCase, run }) =>
      evaluateCaseResult(
        evalCase,
        run,
        run.messageId ? dockerStatsMap.get(run.messageId) : undefined,
      ),
    );

    const { markdown, summary } = formatMarkdownReport(cli.model, evaluated);

    if (cli.out) {
      await fs.mkdir(path.dirname(path.resolve(cli.out)), { recursive: true });
      await fs.writeFile(path.resolve(cli.out), markdown, 'utf8');
      console.error(`Report saved to ${path.resolve(cli.out)}`);
    }

    console.log(markdown);
    if (summary.passed < summary.total) {
      process.exitCode = 1;
    }
  } finally {
    if (serverHandle.startedByUs && serverHandle.proc) {
      serverHandle.proc.kill('SIGTERM');
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
