import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Evaluate = (expression: string) => Promise<unknown>;
type Send = (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>;

// Independent CSV parser, including embedded newlines and escaped quotes.
function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (c === ',' && !quoted) { row.push(cell); cell = ""; }
    else if ((c === '\r' || c === '\n') && !quoted) { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (row.length || cell) rows.push([...row, cell]);
  assert.equal(quoted, false, "CSV quotes balance");
  return rows;
}

export async function tableCsvBrowser(send: Send, evaluate: Evaluate, variant: string) {
  const directory = await mkdtemp(join(tmpdir(), "table-csv-downloads-"));
  const evidence: Array<{ stage: string; width: number; name: string; filename: string; rows: number; sha256: string }> = [];
  await send("Page.bringToFront");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: directory });
  const check = async (stage: string) => {
    await evaluate(`document.querySelectorAll('details').forEach(d => { d.open = true; })`);
    for (const width of [1440, 390]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: 1, mobile: width === 390 });
      const tables = await evaluate(`(() => {
        const scope = document.querySelector('.explanation-drawer') || document;
        return [...scope.querySelectorAll('table')].filter(t => t.checkVisibility()).map(t => {
          const cell = t.querySelector('th,td');
          if (cell && !cell.querySelector('[data-csv-marker]')) { const marker = document.createElement('span'); marker.hidden = true; marker.dataset.csvMarker = 'true'; marker.textContent = 'hidden-csv-private-marker'; cell.append(marker); }
          const buttons = [...document.querySelectorAll('.table-download button')].filter(b => b.getAttribute('aria-controls') === t.id);
          if (buttons.length !== 1) throw Error('Each table needs exactly one CSV action');
          return { id: t.id, name: buttons[0].getAttribute('aria-label'), rows: [...t.rows].filter(r => !r.hasAttribute('data-empty-row') && r.checkVisibility()).map(r => [...r.cells].filter(c => c.checkVisibility()).map(c => c.innerText.trim())).filter(r => r.length > 0) };
        });
      })()`) as Array<{ id: string; name: string; rows: string[][] }>;
      for (const table of tables) {
        // Keep real browser downloads below Chromium's burst rate limit.
        await new Promise(resolve => setTimeout(resolve, 150));
        for (const file of await readdir(directory)) await rm(join(directory, file));
        assert.equal(await evaluate(`(() => {
          const b = [...document.querySelectorAll('.table-download button')].find(b => b.getAttribute('aria-controls') === ${JSON.stringify(table.id)});
          b.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'}); b.focus();
          const r = b.getBoundingClientRect();
          return document.activeElement === b && !b.disabled && b.tabIndex === 0 && r.width > 0 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
        })()`), true, `Keyboard accessible at ${width}px: ${table.name}`);
        if (variant === "funded" && stage === "saved-real" && table.name.includes("Projection")) {
          await mkdir(process.env.TABLE_CSV_EVIDENCE_DIR!, { recursive: true });
          const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
          await writeFile(join(process.env.TABLE_CSV_EVIDENCE_DIR!, `projection-${width}.png`), Buffer.from(String(shot.data), "base64"));
        }
        await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", windowsVirtualKeyCode: 13 });
        await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
        let files: string[] = [];
        for (let i = 0; i < 500; i++) {
          files = (await readdir(directory)).filter(f => f.endsWith('.csv'));
          if (files.length) break;
          await new Promise(r => setTimeout(r, 20));
        }
        assert.equal(files.length, 1, `One actual download for ${table.name}`);
        assert.match(files[0], /^retirement-.+-\d{4}-\d{2}-\d{2}\.csv$/);
        const csv = await readFile(join(directory, files[0]), "utf8");
        const normalize = (rows: string[][]) => rows.map(row => row.map(c => c.replace(/\s+/g, ' ').trim()));
        assert.deepEqual(normalize(parseCsv(csv)), normalize(table.rows), `CSV matches ${stage}: ${table.name}`);
        assert.ok(!csv.includes('hidden-csv-private-marker'), 'No hidden source metadata');
        evidence.push({ stage, width, name: table.name, filename: files[0], rows: Math.max(0, table.rows.length - 1), sha256: createHash('sha256').update(csv).digest('hex') });
      }
    }
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1200, deviceScaleFactor: 1, mobile: false });
  };
  const dashboard = async (stage: string) => {
    await evaluate(`location.hash = '/overview'`);
    await new Promise(r => setTimeout(r, 150));
    await evaluate(`document.querySelectorAll('details').forEach(d => { d.open = true; })`);
    await check(stage);
    const count = await evaluate(`document.querySelectorAll('.explain-control').length`) as number;
    for (let i = 0; i < count; i++) {
      await evaluate(`document.querySelectorAll('.explain-control')[${i}].click()`);
      await new Promise(r => setTimeout(r, 20));
      await check(`${stage}-explain-${i}`);
      await evaluate(`document.querySelector('[aria-label="Close explanation"]').click()`);
    }
  };
  return { check, dashboard, assertCoverage: (prefixes = ["projection-ledger", "scenario-scorecard", "scenario-cash-flow", "scenario-trajectory", "career-fire", "career-income", "fire-progress", "fire-funded-spending", "spending-capacity", "risk-matrix", "risk-mitigations", "risk-monthly-detail", "explain"]) => {
    for (const prefix of prefixes) {
      for (const width of [1440, 390]) assert.ok(evidence.some(d => d.width === width && d.filename.startsWith(`retirement-${prefix}-`)), `Missing ${prefix} at ${width}px`);
    }
  }, close: async () => {
    if (process.env.TABLE_CSV_EVIDENCE_DIR) {
      await mkdir(process.env.TABLE_CSV_EVIDENCE_DIR, { recursive: true });
      await writeFile(join(process.env.TABLE_CSV_EVIDENCE_DIR, `${variant}-csv.json`), JSON.stringify({ synthetic: true, downloads: evidence }, null, 2) + '\n');
    }
    await rm(directory, { recursive: true, force: true });
  } };
}
