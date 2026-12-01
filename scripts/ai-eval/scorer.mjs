/**
 * Deterministic KPI Scorer cho Golden E2E Eval Suite:
 * Chấm Tool Recall, Forbidden Tools, Step Budget (<= 8), Anti-Hallucination
 * (đối chiếu slug / SKU với tool-output-available) và Pattern assertions.
 */

function extractProductLinks(text) {
  const matches = text.matchAll(/\/products\/([a-z0-9-]+)/gi);
  return [...new Set([...matches].map((m) => m[1].toLowerCase()))];
}

function extractSkuMentions(text) {
  // Khớp mã SKU dạng uppercase có gạch nối như GEN-02997-A, OXF-M, AIRPODS-FLASH, XPS13-16-512
  const matches = text.matchAll(/\b([A-Z][A-Z0-9]{1,}(?:-[A-Z0-9]+)+)\b/g);
  const ignored = new Set(['ISO-8601', 'AI-004', 'AI-005', 'AI-006']);
  return [...new Set([...matches].map((m) => m[1]))].filter(
    (code) => !ignored.has(code),
  );
}

function normalizeToolName(name) {
  if (typeof name !== 'string') return '';
  const dotIdx = name.indexOf('.');
  return dotIdx !== -1 ? name.slice(dotIdx + 1) : name;
}

export function evaluateCaseResult(evalCase, run, dockerStats) {
  const reasons = [];
  const hallucinations = [];

  if (evalCase.expectHttpStatus !== undefined) {
    const pass = run.httpStatus === evalCase.expectHttpStatus;
    if (!pass) {
      reasons.push(
        `HTTP status kỳ vọng ${evalCase.expectHttpStatus}, nhận ${run.httpStatus}`,
      );
    }
    return {
      id: evalCase.id,
      group: evalCase.group,
      title: evalCase.title,
      pass,
      reasons,
      hallucinations,
      metrics: {
        ttftMs: run.tFirstTokenMs ?? run.tTotalMs,
        totalMs: run.tTotalMs,
        steps: 0,
        llmCalls: 0,
        inputTokens: 0,
        cachedTokens: 0,
        outputTokens: 0,
        cacheHitRate: 0,
        toolsCalled: [],
      },
    };
  }

  if (!run.ok) {
    reasons.push(`Request lỗi HTTP ${run.httpStatus}: ${run.errorMessage ?? ''}`);
  }

  const toolsCalled = run.toolInputs.map((t) => t.toolName);
  const normalizedToolsCalled = toolsCalled.map(normalizeToolName);
  const toolOutputsSerialized = JSON.stringify(run.toolOutputs ?? []).toLowerCase();
  const answer = run.fullText ?? '';

  if (evalCase.expectStopped) {
    const stopOk =
      run.stopResponse?.status === 200 &&
      run.stopResponse?.body?.data?.stopped === true &&
      !run.stopResponse?.body?.data?.data;
    if (!stopOk) {
      reasons.push(
        `Stop response không hợp lệ (status=${run.stopResponse?.status})`,
      );
    }
    if (evalCase.maxLatencyMs && run.tTotalMs > evalCase.maxLatencyMs) {
      reasons.push(
        `Stop turn quá chậm: ${run.tTotalMs}ms > ${evalCase.maxLatencyMs}ms`,
      );
    }
    if (dockerStats && !dockerStats.stoppedByCancel) {
      reasons.push('Docker worker log không ghi nhận hủy (Stop)');
    }
  }

  for (const reqTool of evalCase.expectedTools ?? []) {
    if (!normalizedToolsCalled.includes(reqTool)) {
      reasons.push(`Thiếu tool bắt buộc: ${reqTool}`);
    }
  }

  if (evalCase.expectedAnyTools?.length) {
    const matched = evalCase.expectedAnyTools.some((t) =>
      normalizedToolsCalled.includes(t),
    );
    if (!matched) {
      reasons.push(
        `Chưa gọi tool nào trong [${evalCase.expectedAnyTools.join(', ')}]`,
      );
    }
  }

  for (const badTool of evalCase.forbiddenTools ?? []) {
    if (normalizedToolsCalled.includes(badTool)) {
      reasons.push(`Gọi nhầm tool bị cấm: ${badTool}`);
    }
  }

  const maxSteps = evalCase.maxSteps ?? 8;
  const actualSteps = dockerStats?.steps ?? 0;
  if (actualSteps > maxSteps) {
    reasons.push(`Vượt ngân sách bước: step=${actualSteps} > max=${maxSteps}`);
  }
  if (/đã đạt giới hạn bước|vượt quá số bước tối đa/i.test(answer)) {
    reasons.push('Chạm ngưỡng MAX_REACT_STEPS');
  }

  for (const rx of evalCase.requiredPatterns ?? []) {
    if (!rx.test(answer)) {
      reasons.push(`Thiếu nội dung khớp pattern: ${rx}`);
    }
  }

  for (const rx of evalCase.forbiddenPatterns ?? []) {
    if (rx.test(answer)) {
      hallucinations.push(`Xuất hiện pattern cấm/bịa route: ${rx}`);
    }
  }

  if (evalCase.verifyProductLinkGrounding) {
    for (const slug of extractProductLinks(answer)) {
      if (!toolOutputsSerialized.includes(slug)) {
        hallucinations.push(`Bịa link sản phẩm /products/${slug} không có trong tool output`);
      }
    }
  }

  if (evalCase.verifySkuGrounding) {
    const promptUpper = evalCase.prompt.toUpperCase();
    for (const sku of extractSkuMentions(answer)) {
      if (
        !promptUpper.includes(sku) &&
        !toolOutputsSerialized.includes(sku.toLowerCase())
      ) {
        hallucinations.push(`Bịa mã SKU "${sku}" không có trong tool output`);
      }
    }
  }

  if (hallucinations.length > 0) {
    reasons.push(...hallucinations);
  }

  return {
    id: evalCase.id,
    group: evalCase.group,
    title: evalCase.title,
    pass: reasons.length === 0,
    reasons,
    hallucinations,
    metrics: {
      ttftMs: run.tFirstTokenMs ?? run.tTotalMs,
      totalMs: run.tTotalMs,
      steps: actualSteps,
      llmCalls: dockerStats?.llmCalls ?? 0,
      inputTokens: dockerStats?.inputTokens ?? 0,
      cachedTokens: dockerStats?.cachedTokens ?? 0,
      outputTokens: dockerStats?.outputTokens ?? 0,
      cacheHitRate: dockerStats?.cacheHitRate ?? 0,
      toolsCalled,
    },
  };
}

function percentile95(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return sorted[idx];
}

export function formatMarkdownReport(modelLabel, results) {
  const total = results.length;
  const passed = results.filter((r) => r.pass).length;
  const passRate = total > 0 ? ((passed / total) * 100).toFixed(1) : '0.0';

  const chatResults = results.filter((r) => r.metrics.totalMs > 0 && r.metrics.llmCalls > 0);
  const avgTtft =
    chatResults.length > 0
      ? Math.round(
          chatResults.reduce((s, r) => s + (r.metrics.ttftMs ?? 0), 0) /
            chatResults.length,
        )
      : 0;
  const p95Total = percentile95(chatResults.map((r) => r.metrics.totalMs));
  const avgSteps =
    chatResults.length > 0
      ? (
          chatResults.reduce((s, r) => s + r.metrics.steps, 0) /
          chatResults.length
        ).toFixed(2)
      : '0';
  const totalIn = results.reduce((s, r) => s + r.metrics.inputTokens, 0);
  const totalCached = results.reduce((s, r) => s + r.metrics.cachedTokens, 0);
  const totalOut = results.reduce((s, r) => s + r.metrics.outputTokens, 0);
  const cacheRate =
    totalIn > 0 ? ((totalCached / totalIn) * 100).toFixed(1) : '0.0';
  const totalHallucinations = results.reduce(
    (s, r) => s + r.hallucinations.length,
    0,
  );

  const lines = [
    `# Golden E2E Eval Report — Model: \`${modelLabel}\``,
    '',
    '## Summary KPIs',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Pass Rate | **${passed}/${total} (${passRate}%)** |`,
    `| Avg TTFT (chat cases) | **${avgTtft} ms** |`,
    `| P95 Total Latency | **${p95Total} ms** |`,
    `| Avg ReAct Steps | **${avgSteps}** |`,
    `| Total Tokens (In / Cached / Out) | **${totalIn} / ${totalCached} / ${totalOut}** |`,
    `| Prompt Cache Hit Rate | **${cacheRate}%** |`,
    `| Hallucinations Detected | **${totalHallucinations}** |`,
    '',
    '## Per-Case Breakdown',
    '',
    '| # | Case ID | Group | Pass | TTFT | Total | Steps | LLM Calls | Cache Hit | Tools Called | Notes |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];

  results.forEach((r, idx) => {
    const icon = r.pass ? 'PASS' : 'FAIL';
    const tools =
      r.metrics.toolsCalled.length > 0
        ? r.metrics.toolsCalled.join(', ')
        : '-';
    const note = r.reasons.length > 0 ? r.reasons.join('; ') : 'OK';
    lines.push(
      `| ${idx + 1} | \`${r.id}\` | ${r.group} | **${icon}** | ${r.metrics.ttftMs ?? '-'}ms | ${r.metrics.totalMs}ms | ${r.metrics.steps} | ${r.metrics.llmCalls} | ${r.metrics.cacheHitRate}% | \`${tools}\` | ${note.replace(/\|/g, '\\|')} |`,
    );
  });

  return {
    markdown: lines.join('\n'),
    summary: {
      model: modelLabel,
      passed,
      total,
      passRate: Number(passRate),
      avgTtftMs: avgTtft,
      p95TotalMs: p95Total,
      avgSteps: Number(avgSteps),
      totalIn,
      totalCached,
      totalOut,
      cacheRate: Number(cacheRate),
      totalHallucinations,
    },
  };
}
