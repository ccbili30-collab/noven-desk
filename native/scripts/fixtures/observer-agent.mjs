/** Commands run against a disposable project. Only the provider and the conversation are scripted. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const home = process.env.HOME;
async function wait(key) {
  for (let i = 0; i < 250 && !existsSync(join(home, key)); i++) await delay(100);
  assert(existsSync(join(home, key)), key);
}

export async function observeCase(config, notify, turnId) {
  const { kind, cwd, browsers } = JSON.parse(readFileSync(join(home, "observe-case"), "utf8"));
  let serial = 0;
  function begin(fields) {
    const item = { id: "observation-" + ++serial, ...fields };
    notify("item/started", { turnId, item: { ...item, status: "inProgress" } });
    return item;
  }
  function end(item, fields) {
    notify("item/completed", { turnId, item: { ...item, status: "completed", ...fields } });
  }
  const command = (text, web = false) => {
    const item = begin({ type: "commandExecution", command: text, cwd, commandActions: [] });
    const run = web ? [process.execPath, ["试用.mjs"]] : ["/bin/sh", ["-c", text]];
    const result = spawnSync(...run, {
      cwd,
      encoding: "utf8",
      timeout: web ? 40000 : 6000,
      env: web
        ? { ...process.env, CODEX_TOOL_CALL_ID: item.id, PLAYWRIGHT_BROWSERS_PATH: browsers }
        : process.env,
    });
    end(item, {
      status: result.status === 0 ? "completed" : "failed",
      exitCode: result.status,
      aggregatedOutput: result.stdout || result.stderr,
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  if (kind === "edit" || kind === "replace") {
    command("cat 灯塔.md");
    if (kind === "replace") await wait("replace");
    command("sed -i '' 's/白天/夜里/g' 灯塔.md");
    command('export TOOLS="$(command -v sips)"; sips -Z 312 插画/海风.png --out 插画/预览.png');
    await wait("done");
  } else if (kind === "display") {
    const { windowTool } = await import("./window-agent.mjs");
    const { rpc } = windowTool(config);
    const name = "noven_display";
    const request = async (args, failure = false) => {
      const item = begin({ type: "mcpToolCall", server: "noven", tool: name, arguments: args });
      const result = await rpc("tools/call", { name, arguments: args });
      end(item, { status: result.isError ? "failed" : "completed", result });
      assert.equal(!!result.isError, failure);
      if (!failure) return JSON.parse(result.content[0].text);
    };
    const resize = (size) =>
      command("sips -Z " + size + " 插画/海风.png --out 插画/预览" + size + ".png");
    resize(320);
    await wait("saw");
    const list = await request({ op: "inspect" });
    const family = list.examples.find((x) => x.family === "resize")?.family;
    assert(family);
    const style = { layout: "focus", accent: "dimensions", motion: "rise" };
    await request({ op: "preview", family: "program.nothing", style }, true);
    await request({ op: "preview", family, style: { ...style, path: "error" } }, true);
    const trial = await request({ op: "preview", family, style });
    await wait("previewed");
    const apply = { op: "apply", preview: trial.preview };
    await request(apply);
    await request(apply, true);
    resize(260);
    await wait("saw-again");
    await request({ op: "restore" });
    resize(96);
    await wait("done");
  } else if (kind === "web") {
    const result = command("node 试用.mjs", true);
    assert.match(result, /已点亮/);
    writeFileSync(join(home, "web-completed"), result);
  } else {
    assert.equal(kind, "images");
    const scratch = process.env.ORCA_CHAT_SCRATCH_DIR;
    assert(scratch && scratch.startsWith(home + "/"));
    const cover = join(scratch, "封面.png");
    copyFileSync(join(home, "封面.png"), cover);
    writeFileSync(join(home, "cover-source"), cover);
    const project = join(cwd, "插画", "海风.png");
    for (const path of [cover, project]) {
      const item = begin({ type: "imageView", path });
      await delay(220);
      end(item, {});
      await wait(path === cover ? "cover" : "project");
    }
    return (
      "![临时海景](<" +
      cover +
      ">)\n\n[临时图片入口](<" +
      cover +
      ">)\n\n![项目海景](<" +
      project +
      ">)\n\n[项目图片入口](<" +
      project +
      ">)"
    );
  }
  return "试用结束。";
}
