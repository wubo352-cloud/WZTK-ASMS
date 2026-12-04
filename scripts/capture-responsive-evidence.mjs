import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const edge =
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const outputDirectory = resolve(
  'docs/delivery/evidence/WZTK-ASMS-P3-LOCAL-TRIAL-001',
);
async function main() {
  const profile = await mkdtemp(join(tmpdir(), 'wztk-edge-'));
  const port = 9333;
  const browser = spawn(
    edge,
    [
      '--headless=new',
      '--disable-gpu',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  try {
    await mkdir(outputDirectory, { recursive: true });
    const target = await waitForTarget(port);
    const cdp = connect(target.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Fetch.enable', {
      patterns: [{ urlPattern: '*://127.0.0.1:5173/api/v1/*' }],
    });
    cdp.on('Fetch.requestPaused', ({ requestId, request }) => {
      const response = fixtureResponse(request.url, request.method);
      void cdp.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: response.status,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
        body: Buffer.from(JSON.stringify(response.body)).toString('base64'),
      });
    });

    const viewports = [
      { name: 'phone-390x844', width: 390, height: 844 },
      { name: 'tablet-768x1024', width: 768, height: 1024 },
      { name: 'desktop-1440x900', width: 1440, height: 900 },
    ];
    const results = [];
    for (const viewport of viewports) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: 1,
        mobile: viewport.width < 768,
        screenWidth: viewport.width,
        screenHeight: viewport.height,
      });
      await cdp.send('Page.navigate', {
        url: 'http://127.0.0.1:5173/projects/demo-project-1',
      });
      await delay(1400);
      const metrics = await evaluate(
        cdp,
        `(() => {
      const interactive = [...document.querySelectorAll('button,a,input,select,textarea')];
      const hiddenActions = interactive.filter((element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return rect.right > innerWidth + 1 || rect.left < -1 || style.visibility === 'hidden';
      }).map((element) => element.textContent?.trim() || element.getAttribute('name'));
      return {
        viewport: { width: innerWidth, height: innerHeight },
        documentWidth: document.documentElement.scrollWidth,
        bodyWidth: document.body.scrollWidth,
        horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
        hiddenActions,
        localDataLabelVisible: [...document.querySelectorAll('*')].some(
          (element) => element.textContent?.trim() === '仅限本地试用数据' &&
            element.getBoundingClientRect().width > 0
        ),
      };
    })()`,
      );
      const screenshot = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: false,
      });
      await writeFile(
        join(outputDirectory, `${viewport.name}.png`),
        Buffer.from(screenshot.data, 'base64'),
      );
      results.push({ name: viewport.name, ...metrics });
    }
    await writeFile(
      join(outputDirectory, 'responsive-metrics.json'),
      `${JSON.stringify({ evidenceMode: 'mock-assisted-layout-only', results }, null, 2)}\n`,
    );
    console.log(JSON.stringify(results, null, 2));
    await cdp.send('Browser.close');
    await cdp.close();
  } finally {
    if (browser.exitCode === null) {
      browser.kill();
      browser.unref();
      await delay(500);
    }
    if (profile.startsWith(tmpdir())) {
      try {
        await rm(profile, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 250,
        });
      } catch (error) {
        console.warn(
          `Temporary browser profile cleanup was incomplete (${error?.code ?? 'unknown'}); evidence capture still completed.`,
        );
      }
    }
  }
}

function connect(url) {
  const socket = new WebSocket(url);
  let sequence = 0;
  const pending = new Map();
  const listeners = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const request = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) request?.reject(new Error(message.error.message));
      else request?.resolve(message.result);
      return;
    }
    for (const listener of listeners.get(message.method) ?? []) {
      listener(message.params);
    }
  });
  return {
    ready: new Promise((resolveReady, rejectReady) => {
      socket.addEventListener('open', resolveReady, { once: true });
      socket.addEventListener('error', rejectReady, { once: true });
    }),
    send(method, params = {}) {
      return new Promise((resolveRequest, rejectRequest) => {
        const id = ++sequence;
        pending.set(id, { resolve: resolveRequest, reject: rejectRequest });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    on(method, listener) {
      listeners.set(method, [...(listeners.get(method) ?? []), listener]);
    },
    close() {
      socket.close();
    },
  };
}

async function waitForTarget(debugPort) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const targets = await (
        await fetch(`http://127.0.0.1:${debugPort}/json`)
      ).json();
      const page = targets.find((target) => target.type === 'page');
      if (page) return page;
    } catch {
      // Browser startup is still in progress.
    }
    await delay(100);
  }
  throw new Error('Timed out waiting for Edge DevTools endpoint');
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  return result.result.value;
}

function delay(milliseconds) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

function fixtureResponse(url, method) {
  const path = new URL(url).pathname;
  if (path.endsWith('/auth/refresh'))
    return ok({ access_token: 'layout-token', expires_in: 900 });
  if (path.endsWith('/users/me')) return ok(user);
  if (path === '/api/v1/projects') return ok([project]);
  if (path === '/api/v1/projects/demo-project-1') return ok(projectDetail);
  if (path.endsWith('/daily-reports') && method === 'GET') return ok([report]);
  if (path.endsWith('/issues') && method === 'GET') return ok([issue]);
  if (path.endsWith('/dashboard')) return ok(dashboard);
  return {
    status: 404,
    body: { error: { code: 'NOT_FOUND', message: 'layout fixture missing' } },
  };
}

function ok(data) {
  return {
    status: 200,
    body: { data, meta: { request_id: 'layout-evidence' } },
  };
}

const user = {
  id: 'demo-manager',
  employee_no: 'L004',
  login_name: 'manager.local',
  display_name: '项目经理',
  role_code: 'PROJECT_MANAGER',
  status: 'ACTIVE',
};
const project = {
  id: 'demo-project-1',
  project_no: 'LOCAL-P001',
  name: '装配线交付试运行',
  customer_id: 'demo-customer',
  manager_id: user.id,
  status: 'RISK',
  risk_level: 'HIGH',
  planned_end_on: '2026-09-30',
  version: 1,
};
const projectDetail = {
  ...project,
  description: '仅供本地试用的虚构项目。',
  customer: {
    id: 'demo-customer',
    customer_code: 'LOCAL-C001',
    name: '本地示例客户 A',
  },
  manager: { id: user.id, display_name: user.display_name },
  members: [
    {
      id: 'member-1',
      project_id: project.id,
      user_id: user.id,
      display_name: user.display_name,
      member_role: 'PROJECT_MANAGER',
      joined_on: '2026-09-01',
    },
  ],
  stages: [
    {
      id: 'stage-1',
      sequence: 1,
      name: '联机试运行',
      status: 'IN_PROGRESS',
      planned_end_on: '2026-09-20',
    },
  ],
};
const report = {
  id: 'report-1',
  project_id: project.id,
  stage_id: 'stage-1',
  author_id: user.id,
  report_date: '2026-09-12',
  work_type: 'ONSITE',
  content: '完成输送线空载试运行并记录节拍。',
  progress_percent: 62,
  problem_flag: true,
  tomorrow_plan: '复核安全互锁并进行带料测试。',
  submitted_at: '2026-09-12T08:00:00.000Z',
  version: 1,
};
const issue = {
  id: 'issue-1',
  issue_no: 'LOCAL-ISS-001',
  project_id: project.id,
  creator_id: user.id,
  title: '安全门互锁信号偶发延迟',
  description: '本地试用虚构问题，不代表真实设备。',
  status: 'VERIFYING',
  category: 'ELECTRICAL',
  risk_level: 'HIGH',
  version: 1,
};
const dashboard = {
  business_date: '2026-09-12',
  timezone: 'Asia/Shanghai',
  project_total: 1,
  normal_project_total: 0,
  risk_project_total: 1,
  abnormal_project_total: 0,
  today_report_total: 1,
  open_issue_total: 1,
  overdue_task_total: 1,
  risk_projects: [project],
  project_status_counts: {
    NORMAL: 0,
    RISK: 1,
    ABNORMAL: 0,
    COMPLETED: 0,
    ARCHIVED: 0,
  },
  issue_status_counts: {
    OPEN: 0,
    ANALYZING: 0,
    RESOLVING: 0,
    VERIFYING: 1,
    CLOSED: 0,
  },
  report_activity: Array.from({ length: 7 }, (_, offset) => ({
    business_date: `2026-09-${String(6 + offset).padStart(2, '0')}`,
    report_total: offset === 6 ? 1 : 0,
  })),
};

await main();
