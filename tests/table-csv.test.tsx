// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync, readdirSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DownloadableTable, tableCsv } from "../components/downloadable-table";
import { ExplanationDataTable } from "../components/explanations";
import { tableCsvFilename, projectionCsvFilename, projectionJsonFilename } from "../src/domain/projection/filenames";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

// jsdom has no layout/innerText; real visibility and text are checked in Chromium.
function layout(table: HTMLTableElement) {
  for (const row of table.rows) {
    row.checkVisibility = () => !row.hidden;
    for (const cell of row.cells) {
      cell.checkVisibility = () => !cell.hidden;
      Object.defineProperty(cell, "innerText", { configurable: true, get: () => cell.textContent });
    }
  }
}

describe("table CSV", () => {
  it("quotes displayed text, preserves order, Unicode, newlines, negatives, zero and unavailable cells", () => {
    render(<DownloadableTable name="Synthetic" filename="synthetic"><thead><tr><th>Period</th><th>Value</th></tr></thead><tbody>
      <tr><td>{'2026, partial "year"\nÉté'}</td><td>-12.50</td></tr>
      <tr><td>0</td><td>—</td></tr><tr><td>Selected</td><td><button data-private-id="hidden-id" aria-label="Hidden reason">Goal maintained</button></td></tr>
      <tr hidden><td>Hidden private marker</td></tr>
    </tbody></DownloadableTable>);
    const table = screen.getByRole("table") as HTMLTableElement; layout(table);
    expect(tableCsv(table)).toBe('"Period","Value"\r\n"2026, partial ""year""\nÉté","-12.50"\r\n"0","—"\r\n"Selected","Goal maintained"');
  });
  it("exports headers only for an empty Explain table", () => {
    render(<ExplanationDataTable section={{ title: "Empty synthetic", initiallyExpanded: true, columns: [{ key: "a", label: "A" }, { key: "b", label: "B" }], rows: [] }} />);
    const table = screen.getByRole("table") as HTMLTableElement; layout(table);
    expect(tableCsv(table)).toBe('"A","B"');
    expect(screen.getByRole("button", { name: "Download table CSV: Empty synthetic" })).toHaveAttribute("aria-controls", table.id);
  });
  it("does not fabricate a CSV record when an Explain section has no columns", () => {
    render(<ExplanationDataTable section={{ title: "No columns", initiallyExpanded: true, columns: [], rows: [] }} />);
    const table = screen.getByRole("table") as HTMLTableElement; layout(table);
    expect(tableCsv(table)).toBe("");
  });
  it("reads the current table on each click and releases each object URL", async () => {
    const blobs: Blob[] = [];
    vi.stubGlobal("URL", { createObjectURL: (blob: Blob) => { blobs.push(blob); return "blob:synthetic"; }, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const contents = (value: string) => <DownloadableTable name="Current" filename="current"><thead><tr><th>Amount</th></tr></thead><tbody><tr><td>{value}</td></tr></tbody></DownloadableTable>;
    const view = render(contents("$1"));
    layout(screen.getByRole("table") as HTMLTableElement);
    fireEvent.click(screen.getByRole("button"));
    view.rerender(contents("$2"));
    fireEvent.click(screen.getByRole("button"));
    const read = (blob: Blob) => new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsText(blob); });
    expect(await Promise.all(blobs.map(read))).toEqual(['"Amount"\r\n"$1"', '"Amount"\r\n"$2"']);
    expect(click).toHaveBeenCalledTimes(2);
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
  it("uses stable dated filenames without changing projection filenames", () => {
    expect(tableCsvFilename('Explain / "Été", accounts', "2026-12-06T12:00:00Z")).toBe("retirement-explain-t-accounts-2026-12-06.csv");
    expect(projectionCsvFilename("2026-12-06", "real")).toBe("retirement-projection-real-2026-12-06.csv");
    expect(projectionJsonFilename("2026-12-06")).toBe("retirement-projection-2026-12-06.json");
  });
  it("inventories every table render site so future tables must inherit downloads", () => {
    const counts: Record<string, number> = {};
    for (const file of readdirSync("components").filter(f => f.endsWith(".tsx"))) {
      const text = readFileSync(`components/${file}`, "utf8");
      if (file !== "downloadable-table.tsx") expect(text, file).not.toMatch(/<table\b/);
      const count = (text.match(/<DownloadableTable\b/g) ?? []).length;
      if (count) counts[file] = count;
    }
    expect(counts).toEqual({ "career-fire.tsx": 1, "employment-income.tsx": 1, "explanations.tsx": 1, "fire-milestones.tsx": 2, "planner-dashboard.tsx": 5, "risk-resilience.tsx": 3, "scenario-comparison.tsx": 3, "spending-capacity.tsx": 1 });
  });
});
