import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Đọc `docker logs --since <iso>` của container `ecom_agent_core` và ánh xạ
 * từng block Job -> turn (messageId) để gom usage & steps chính xác cho mỗi test case.
 */
export async function fetchDockerTurnStatsMap(containerName, sinceIso) {
  const { stdout, stderr } = await execFileAsync(
    'docker',
    ['logs', '--since', sinceIso, containerName],
    { maxBuffer: 10 * 1024 * 1024 },
  );
  const raw = `${stdout}\n${stderr}`;
  return parseAgentCoreLogs(raw);
}

export function parseAgentCoreLogs(rawLog) {
  const jobs = new Map();
  const byMessageId = new Map();

  let activeJobId = null;
  const ensureJob = (jobId) => {
    if (!jobs.has(jobId)) {
      jobs.set(jobId, {
        jobId,
        messageId: null,
        triggerMessageId: null,
        mode: null,
        engineLayer: null,
        model: null,
        llmCalls: 0,
        inputTokens: 0,
        cachedTokens: 0,
        outputTokens: 0,
        steps: 0,
        toolCalls: 0,
        stoppedByCancel: false,
      });
    }
    return jobs.get(jobId);
  };

  for (const line of rawLog.split(/\r?\n/)) {
    const startJob = line.match(/Processing job (\d+) of type process_ai_trigger/);
    if (startJob) {
      activeJobId = startJob[1];
      ensureJob(activeJobId);
      continue;
    }

    const doneJob = line.match(/Completed job (\d+) of type process_ai_trigger/);
    if (doneJob) {
      if (activeJobId === doneJob[1]) {
        activeJobId = null;
      }
      continue;
    }

    if (!activeJobId) continue;
    const stats = ensureJob(activeJobId);

    const claimMatch = line.match(/claim\(\) triggerMessageId=([0-9a-f-]+)/i);
    if (claimMatch) {
      stats.triggerMessageId = claimMatch[1];
    }

    const turnMatch = line.match(/\[Router\] turn=([0-9a-f-]+) mode=(\S+)/i);
    if (turnMatch) {
      stats.messageId = turnMatch[1];
      stats.mode = turnMatch[2];
      byMessageId.set(stats.messageId, stats);
    }

    if (line.includes('Kích hoạt Tầng 1: Frontline ReAct')) {
      stats.engineLayer = 'Frontline ReAct';
    } else if (line.includes('Kích hoạt Tầng 2: Dynamic Supervisor')) {
      stats.engineLayer = 'Supervisor';
    }

    const reactRunMatch = line.match(/\[ReactLoopService\] run\(\).*model=(\S+)/);
    if (reactRunMatch) {
      stats.model = reactRunMatch[1];
    }

    const usageMatch = line.match(
      /sendMessage\(\) usage model=(\S+) input=(\d+) cached=(\d+) output=(\d+)/,
    );
    if (usageMatch) {
      stats.model = stats.model ?? usageMatch[1];
      stats.llmCalls += 1;
      stats.inputTokens += Number(usageMatch[2]);
      stats.cachedTokens += Number(usageMatch[3]);
      stats.outputTokens += Number(usageMatch[4]);
    }

    const doneMatch = line.match(/run\(\) done at step=(\d+) toolCalls=(\d+)/);
    if (doneMatch) {
      stats.steps = Number(doneMatch[1]);
      stats.toolCalls = Number(doneMatch[2]);
    }

    if (line.includes('bị huỷ theo yêu cầu (Stop)')) {
      stats.stoppedByCancel = true;
    }
  }

  for (const job of jobs.values()) {
    if (job.messageId) {
      job.cacheHitRate =
        job.inputTokens > 0
          ? Number(((job.cachedTokens / job.inputTokens) * 100).toFixed(1))
          : 0;
    }
  }

  return byMessageId;
}
