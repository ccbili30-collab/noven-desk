/** Compare the actual local client's input, work, permission and disk write across viewing choices. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { question, answer } from "./local-model.mjs";

const fingerprint = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

// Only volatile envelope fields vary across a new, private home per run. Keep all tool payloads.
function content(row, replacePaths, times) {
  if (row.type === "function_call_output" || row.type === "custom_tool_call_output") {
    const report = replacePaths(String(row.output));
    const end = report.indexOf("\nOutput:\n");
    if (end < 0) return report;
    const header = report.slice(0, end + 1);
    const stable = header
      .replace(/^Chunk ID: [\w-]+\n/m, "")
      .replace(/^Wall time: ([\d.]+) seconds?\n/m, (_, elapsed) => {
        times[row.call_id] = Number(elapsed);
        return "";
      });
    return stable + report.slice(end + 1);
  }
  if (row.type === "function_call") return replacePaths(row.arguments);
  if (row.type === "custom_tool_call") return replacePaths(row.input);
  const body = replacePaths(JSON.stringify(row.content));
  if (row.role !== "user" || !body.includes("<environment_context>")) return body;
  // Each isolated conversation has a new scratch directory. Compare the root and permission verbatim.
  return body.replace(
    /(<root>\$HOME\/Library\/Application Support\/Noven (?:Source|Desk)\/chat-scratch\/)[0-9a-f]{32}(<\/root>)/g,
    "$1$CHAT$2",
  );
}

export function observeTurn(home, session, viewing) {
  assert(["follow", "off", "hold"].includes(viewing));
  const trace = [];
  const times = {};
  const replacePaths = (text) => text.replaceAll(session, "$SESSION").replaceAll(home, "$HOME");
  const receive = (call) => {
    trace.push({
      model: call.model,
      parallel: call.parallel_tool_calls,
      instructions: fingerprint(replacePaths(call.instructions || "")),
      tools: fingerprint(replacePaths(JSON.stringify(call.tools))),
      rows: call.input.map((row) => ({
        kind: row.role || row.type,
        call: row.call_id,
        tool: row.name,
        data: fingerprint(content(row, replacePaths, times)),
      })),
    });
  };
  async function compare({ page, editor, file, save }, model) {
    const before = readFileSync(file, "utf8");
    const status = page.locator(".studio-follow:visible");
    const button = (name) => status.getByRole("button", { name, exact: true });
    await editor.click();
    await page.keyboard.insertText(question);
    await page.locator("[data-studio-key]:visible").last().click();
    await status.waitFor({ timeout: 30000 });
    if (viewing === "off") {
      await button("退出跟随").click();
      await status.waitFor({ state: "hidden" });
    }
    if (viewing === "hold") {
      await page
        .locator("[data-work-stage] .stage-return")
        .filter({ hasText: "雪白的电灯" })
        .waitFor({ timeout: 30000 });
      await button("停在这里看").click();
    }
    const ask = page.getByText("应用文件更改？", { exact: true });
    await ask.waitFor({ timeout: 40000 });
    assert.equal(await ask.count(), 1);
    assert.equal(readFileSync(file, "utf8"), before);
    assert.equal(model.seen.size, 2);
    await save("同一处待授权");
    await page.getByRole("button", { name: /^允许/ }).click();
    await page.getByText(answer, { exact: true }).last().waitFor({ timeout: 30000 });
    const after = readFileSync(file, "utf8");
    assert.equal(after, before.replace("雪白的电灯", "橘红色的煤油灯"));
    assert.deepEqual([...model.seen.keys()], ["call_nv1", "call_nv2", "call_nv3", "call_nv4"]);
    assert(trace.length >= 5);
    assert.deepEqual(
      trace[4].rows.filter((row) => row.call).map(({ call, kind }) => [call, kind]),
      [
        ["call_nv1", "function_call"],
        ["call_nv1", "function_call_output"],
        ["call_nv2", "function_call"],
        ["call_nv2", "function_call_output"],
        ["call_nv3", "custom_tool_call"],
        ["call_nv3", "custom_tool_call_output"],
        ["call_nv4", "function_call"],
        ["call_nv4", "function_call_output"],
      ],
    );
    assert.match(model.seen.get("call_nv4"), /9:桥头挂着一盏橘红色的煤油灯。/);
    await save("同一份结果");
    console.log("viewing-time " + JSON.stringify(times));
    console.log(
      "viewing-result " +
        JSON.stringify({ trace, before: fingerprint(before), after: fingerprint(after) }),
    );
  }
  return { receive, compare };
}
