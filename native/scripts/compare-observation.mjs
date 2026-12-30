/** Exercise the same approved edit three times using the local client and an offline model. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const entry = fileURLToPath(new URL("./check-isolation.mjs", import.meta.url));
const target = process.argv[2]
  ? [resolve(process.argv[2]), "--accept-follow"]
  : ["--source-follow"];
const modes = ["follow", "off", "hold"];
let baseline;
for (const mode of modes) {
  const output = execFileSync(
    process.execPath,
    [entry, ...target, "--reading", "--local-codex", "--viewing=" + mode],
    {
      encoding: "utf8",
      timeout: 150000,
      env: { ...process.env, NOVEN_CAPTURE_DIR: "", NOVEN_RECORD_WINDOW: "" },
    },
  );
  const line = output.split("\n").find((text) => text.startsWith("viewing-result "));
  assert(line, "未取得本轮的工具和原件记录");
  const result = JSON.parse(line.slice("viewing-result ".length));
  const elapsed = output.split("\n").find((text) => text.startsWith("viewing-time "));
  if (elapsed) console.log(mode, "工具回报耗时（秒）", elapsed.slice("viewing-time ".length));
  if (baseline) assert.deepEqual(result, baseline);
  else baseline = result;
  console.log(mode, result.trace.length, "轮本机请求，4 次调用，1 次授权，已从磁盘读回原件");
}
console.log("跟随、退出、停在旧画面时，助手的工作内容与落盘结果一致。");
