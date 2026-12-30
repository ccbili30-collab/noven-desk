import { launchTestBrowser } from "../../../noven/tests/test-browser.mjs";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";
const app = createServer((req, res) => {
  res.setHeader("Content-Type", "text/html;charset=utf-8");
  res.end(`<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:26px system-ui;background:${req.url.startsWith("/1") ? "#D8F6F2" : "#FFF6E1"};color:#183b3b;display:grid;place-content:center}button{background:#055945;color:#fff;border:0;border-radius:20px;font:22px system-ui;cursor:pointer;padding:16px}</style>
  <h1>${req.url.startsWith("/1") ? "航海手记" : "北岸灯塔"}</h1><button onclick="this.textContent='已点亮 '+(++n)">点亮</button><script>let n=0</script>`);
});
app.listen(0, "127.0.0.1");
await once(app, "listening");
const browser = await launchTestBrowser();
try {
  const tabs = await Promise.all(
    [1, 2].map(async (i) => {
      const mobile = i === 2;
      const viewport = mobile ? { width: 390, height: 844 } : { width: 720, height: 500 };
      const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile });
      await page.goto("http://127.0.0.1:" + app.address().port + "/" + i);
      return page;
    }),
  );

  const count = process.argv.includes("--twelve") ? 12 : 55;
  for (let i = 0; i < count && !existsSync(join(process.env.HOME, "done")); i++) {
    if (existsSync(join(process.env.HOME, "blank"))) break;
    const tab = tabs[i % 2];
    const button = tab.locator("button");
    if (i % 2) await button.tap();
    else await button.click();
    if (i === 2 || i === 3) {
      // The viewer must not resize the screen or steal the test's own screenshot.
      const box = await button.boundingBox();
      const png = await button.screenshot();
      assert.ok(Math.abs(png.readUInt32BE(16) - box.width) < 2);
      assert.ok(Math.abs(png.readUInt32BE(20) - box.height) < 2);
    }
    assert.deepEqual(
      await tab.evaluate(() => ({ width: innerWidth, height: innerHeight })),
      tab.viewportSize(),
    );
    await delay(500);
  }
  const result = await Promise.all(tabs.map((p) => p.locator("button").innerText()));
  if (existsSync(join(process.env.HOME, "blank"))) {
    await tabs[1].goto("about:blank");
    for (let i = 0; i < 100 && !existsSync(join(process.env.HOME, "done")); i++) await delay(100);
  }
  console.log(result);
} finally {
  await browser.close();
  app.close();
}
