import assert from "node:assert/strict";
import { chromium } from "playwright";

const targetUrl = process.env.FLOW_STUDIO_URL || "https://siddhant034.github.io/flow-studio/";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));

try {
  const response = await page.goto(targetUrl, { waitUntil: "networkidle", timeout: 60_000 });
  assert(response?.ok(), `Flow Studio did not load successfully: ${response?.status() ?? "no response"}`);

  const canvas = page.getByRole("region", { name: /Workflow canvas/ });
  await canvas.waitFor();
  const initialEdges = await page.locator(".graph-edge").count();
  assert(initialEdges >= 4, `Expected the starter workflow to contain at least four connections; found ${initialEdges}`);

  // Select and edit a node, then exercise undo and redo.
  await page.getByRole("group", { name: /Node Enrich lead data/ }).click();
  await page.getByLabel("Label").fill("Normalize lead data");
  await page.getByRole("group", { name: /Node Normalize lead data/ }).waitFor();

  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("group", { name: /Node Enrich lead data/ }).waitFor();
  await page.getByRole("button", { name: "Redo" }).click();
  await page.getByRole("group", { name: /Node Normalize lead data/ }).waitFor();

  // Node cards support keyboard movement as well as pointer dragging.
  const editableNode = page.getByRole("group", { name: /Node Normalize lead data/ });
  const initialLeft = await editableNode.evaluate((element) => Number.parseFloat(getComputedStyle(element).left));
  await editableNode.focus();
  await page.keyboard.press("ArrowRight");
  const movedLeft = await editableNode.evaluate((element) => Number.parseFloat(getComputedStyle(element).left));
  assert.equal(movedLeft, initialLeft + 10, "ArrowRight should move the focused node by 10 units");

  // Validate the starter graph and persist the edited workflow in browser storage.
  await page.getByRole("button", { name: /Validate/ }).click();
  await page.locator(".validation-panel").getByText("Workflow is valid").waitFor();
  await page.getByRole("button", { name: "Save" }).click();
  await page.locator(".saved-state").filter({ hasText: "Saved locally" }).waitFor();

  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("group", { name: /Node Normalize lead data/ }).waitFor();
  await page.locator(".saved-state").filter({ hasText: "Saved locally" }).waitFor();

  // The output and input controls provide a keyboard-only connection path.
  const output = page.getByRole("button", { name: /Start connection from New lead received, Next output/ });
  const input = page.getByRole("button", { name: /Connect to Send to sales, Input input/ });
  await output.focus();
  await page.keyboard.press("Enter");
  await input.click();
  await page.getByText("Connection created").waitFor();
  assert.equal(await page.locator(".graph-edge").count(), initialEdges + 1, "Keyboard connection should add one edge");

  // Export should produce a portable workflow JSON file.
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  const download = await downloadPromise;
  assert(download.suggestedFilename().endsWith(".json"), "Export should download a JSON workflow");

  assert.deepEqual(pageErrors, [], `Browser errors: ${pageErrors.join("; ")}`);
  console.log("Flow Studio live smoke passed: published page load, graph render, node edit, undo/redo, keyboard movement, validation, local save/restore, keyboard connection, JSON export.");
} finally {
  await browser.close();
}
