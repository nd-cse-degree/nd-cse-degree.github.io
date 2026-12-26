// Minimal Chrome DevTools Protocol client — stdlib only (node >= 22 has a
// global WebSocket). Used by the e2e drivers; no Playwright/puppeteer needed
// for the Chrome run. The WebKit run (E2E_BROWSER=webkit, scripts/e2e/webkit.mjs)
// hands the drivers a session of the same shape; what both share — waiting,
// the loading card, the opening notice — lives in session-common.mjs.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sessionHelpers, settleIn } from './session-common.mjs';

const HEADED = process.env.E2E_HEADED === '1';

const CONNECTION_LOST = 'the browser closed the connection';
export const isConnectionLost = (err) => err instanceof Error && err.message.includes(CONNECTION_LOST);

export async function openSession(debugPort, outDir) {
  const target = await (
    await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  // Events by method (`Fetch.requestPaused`, …): `on` adds a handler and
  // returns the function that removes it (pageDate below, red-team RT-197).
  const handlers = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method) {
      for (const fn of handlers.get(msg.method) ?? []) fn(msg.params);
    }
  };
  const on = (method, fn) => {
    if (!handlers.has(method)) handlers.set(method, new Set());
    handlers.get(method).add(fn);
    return () => handlers.get(method).delete(fn);
  };
  // Chrome closes its sockets, this one too, when the Mac goes back to sleep, and every
  // notification wakes a sleeping Mac for thirty seconds. The commands in hand were then
  // never answered and the run stood still for good (2026-12-22 and 23; `pmset -g log`
  // has the second). They fail now, and run.mjs starts that driver again.
  let lost = false;
  ws.onclose = () => {
    lost = true;
    for (const answer of pending.values()) answer({ error: CONNECTION_LOST });
    pending.clear();
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const answer = (m) => (m.error ? reject(new Error(`${method}: ${JSON.stringify(m.error)}`)) : resolve(m.result));
      if (lost) return answer({ error: CONNECTION_LOST });
      const mid = ++id;
      pending.set(mid, answer);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });

  const evalJs = async (expression) => {
    // In a real window (E2E_HEADED=1) a click the driver makes by script is
    // no person's gesture, and the page may not write the clipboard: Opera
    // held the write open and the copy dialog never came (2026-10-10). Run as
    // a user gesture there, as headless Chrome already lets the page do.
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, ...(HEADED ? { userGesture: true } : {}) });
    if (r.exceptionDetails) {
      throw new Error(
        'page JS failed: ' +
          JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails),
      );
    }
    return r.result?.value;
  };

  const settle = settleIn(evalJs);
  const save = (name, base64) => {
    writeFileSync(join(outDir, `${name}.png`), Buffer.from(base64, 'base64'));
    console.log('  screenshot:', `${name}.png`);
  };

  const shot = async (name) => {
    await settle(120);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    save(name, data);
  };

  // A cropped screenshot of one element (a preview card, say): scrolled into
  // view, then clipped in page coordinates — the way puppeteer does it.
  const shotElement = async (name, selector) => {
    await settle(120);
    const rect = await evalJs(`(() => {
      const e = document.querySelector(${JSON.stringify(selector)});
      if (!e) return null;
      e.scrollIntoView({ block: 'start' });
      const r = e.getBoundingClientRect();
      return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
    })()`);
    if (!rect) throw new Error('shotElement: nothing matches ' + selector);
    const { data } = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip: { ...rect, scale: 1 },
    });
    save(name, data);
  };

  // Resize the viewport and let the layout catch up. `mobile` is Chrome's
  // touch/meta-viewport emulation; the app's breakpoints are width-only.
  const setViewport = async ({ width, height, mobile = false, settleMs = 150 }) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile, screenWidth: width, screenHeight: height });
    await settle(settleMs);
  };

  const setFileInput = async (selector, filePath) => {
    const doc = await send('DOM.getDocument');
    const node = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector });
    await send('DOM.setFileInputFiles', { files: [filePath], nodeId: node.nodeId });
  };

  const { waitFor, open } = sessionHelpers({
    navigate: (url) => send('Page.navigate', { url }),
    evalJs,
    shot,
  });

  await send('Page.enable');
  await send('DOM.enable');
  // Every Content-Security-Policy refusal, on any page this tab loads (red-team
  // RT-225): the pages ship a policy, and a flow it refuses is a broken flow.
  // run.mjs fails the driver on one. Chrome only (the Log domain).
  const cspRefusals = [];
  on('Log.entryAdded', ({ entry }) => {
    if (/Content Security Policy/i.test(entry.text ?? '')) cspRefusals.push(`${entry.text} (${entry.url ?? 'no url'})`);
  });
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1400,
    height: 1900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  /** Set the page's date: answer the page clock's same-origin HEAD (src/data/clock.ts)
   * with this instant as its Date header, until the returned function is called.
   * Every other request goes through untouched. Chrome only. */
  const pageDate = async (instant) => {
    const date = new Date(instant).toUTCString();
    const off = on('Fetch.requestPaused', (p) => {
      const answer = p.request.method === 'HEAD'
        ? send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Date', value: date }, { name: 'Cache-Control', value: 'no-store' }], body: '' })
        : send('Fetch.continueRequest', { requestId: p.requestId });
      answer.catch(() => {});
    });
    await send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
    return async () => {
      off();
      await send('Fetch.disable');
    };
  };

  /** Serve the page these texts as the rules sheet's tabs — `byGid` maps a tab's
   * published-CSV gid to its CSV — until the returned function is called: a
   * sheet the live one is not, offline too (red-team Q16, 2026-12-11). With an
   * `instant`, on that day too, as pageDate does it: one handler for both, since
   * each answers every request. Every other request goes through untouched.
   * Chrome only. */
  const serveSheetTabs = async (byGid, instant) => {
    const bodies = new Map(Object.entries(byGid).map(([gid, csv]) => [gid, Buffer.from(csv, 'utf8').toString('base64')]));
    const date = instant === undefined ? undefined : new Date(instant).toUTCString();
    const off = on('Fetch.requestPaused', (p) => {
      const gid = /[?&]gid=([0-9]+)/.exec(p.request.url)?.[1];
      const body = gid === undefined ? undefined : bodies.get(gid);
      const answer = date !== undefined && p.request.method === 'HEAD'
        ? send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Date', value: date }, { name: 'Cache-Control', value: 'no-store' }], body: '' })
        : body !== undefined
          ? send('Fetch.fulfillRequest', {
              requestId: p.requestId,
              responseCode: 200,
              responseHeaders: [
                { name: 'Content-Type', value: 'text/csv; charset=utf-8' },
                { name: 'Access-Control-Allow-Origin', value: '*' },
                { name: 'Cache-Control', value: 'no-store' },
              ],
              body,
            })
          : send('Fetch.continueRequest', { requestId: p.requestId });
      answer.catch(() => {});
    });
    await send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
    return async () => {
      off();
      await send('Fetch.disable');
    };
  };

  return { send, evalJs, waitFor, settle, setViewport, shot, shotElement, setFileInput, open, on, pageDate, serveSheetTabs, cspRefusals: () => [...cspRefusals], close: () => ws.close() };
}
