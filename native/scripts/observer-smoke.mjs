/** Exercise the normal observer in a hidden, disposable desktop session. Never enable a renderer test path. */
import assert from "node:assert/strict";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const fixture = (name) => new URL("./fixtures/" + name + ".mjs", import.meta.url);

/** Package the disposable browser test with local dependencies so its child process needs only the test folder. */
export function prepareBrowser(project) {
  const root = join(dirname(project), ".noven-browser");
  const resolver = createRequire(new URL("../../noven/package.json", import.meta.url));
  cpSync(
    dirname(resolver.resolve("playwright-core/package.json")),
    join(root, "node_modules/playwright-core"),
    { recursive: true },
  );
  for (const file of [
    "noven/scripts/observe-run.mjs",
    "noven/tests/test-browser.mjs",
    "native/scripts/fixtures/observer-browser.mjs",
  ]) {
    const target = join(root, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(new URL("../../" + file, import.meta.url), target);
  }
  const path = relative(project, join(root, "native/scripts/fixtures/observer-browser.mjs"));
  writeFileSync(join(project, "试用.mjs"), "import " + JSON.stringify(path.split(sep).join("/")) + "\n");
  return root;
}

export function prepareObservation({ home, project, observation }) {
  const art = join(project, "插画");
  mkdirSync(art);
  copyFileSync(
    new URL("../../noven/assets/first-afternoon.png", import.meta.url),
    join(art, "海风.png"),
  );
  copyFileSync(
    new URL("../../noven/assets/noven-icon.png", import.meta.url),
    join(home, "封面.png"),
  );
  writeFileSync(join(project, "灯塔.md"), "# 灯塔\n\n白天，海风仍在。\n");
  for (const name of ["observer-agent", "window-agent"])
    copyFileSync(fixture(name), join(home, name + ".mjs"));
  writeFileSync(
    join(home, "observe-case"),
    JSON.stringify({
      kind: observation,
      cwd: project,
      browsers:
        process.env.PLAYWRIGHT_BROWSERS_PATH ||
        join(process.env.HOME, "Library/Caches/ms-playwright"),
    }),
  );
  if (observation === "web") prepareBrowser(project);
}

async function verifyEdit({ page, studio, project, save, observation, send }) {
  const title = page.locator(".watch-matched summary");
  const sheet = studio.locator('[data-walk-file="灯塔.md"][data-walk-view=editing]');
  const source = studio.locator('.nv-stree-scroll [data-entry-path="灯塔.md"]').first();
  let previous;
  if (observation === "replace") {
    // Hold just the fixture's second command until the old file is already on the canvas.
    await sheet.and(studio.locator("[data-phase=read]")).waitFor();
    previous = await source.getAttribute("data-entry-id");
    assert(previous);
    assert.match(await sheet.innerText(), /白天，海风仍在/);
    await save("00-替换前的原稿");
    send("replace");
  }
  const [caption] = await Promise.all([
    title.filter({ hasText: /已在原件里找到新文字/ }).innerText(),
    sheet.and(studio.locator("[data-phase=changed]")).waitFor(),
  ]);
  assert.match(caption, /白天\s*夜里/);
  if (previous) {
    const current = await source.getAttribute("data-entry-id");
    assert(current && current !== previous, "原件替换后，指针应继续跟随新一次操作");
    console.log("旧稿失效，未触发接手。跟随已核对到新稿。");
  }
  assert.match(await sheet.innerText(), /夜里，海风仍在/);
  await save("01-命令落到原件");
  const pictures = page.locator(".stage-request-images img");
  await pictures.nth(1).waitFor({ timeout: 13000 });
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".stage-request-images img")].filter((x) => x.naturalWidth > 0)
        .length === 2,
  );
  assert.equal(readFileSync(join(project, "灯塔.md"), "utf8"), "# 灯塔\n\n夜里，海风仍在。\n");
  assert(existsSync(join(project, "插画", "预览.png")));
  assert.match(await page.locator(".stage-request-images").first().innerText(), /312/);
  const view = page.locator("[data-work-stage]").filter({ has: pictures.first() }).first();
  assert.equal(await view.locator(".stage-entry").count(), 0);
  assert.doesNotMatch(await view.innerText(), /sips -Z/);
  await save("02-原图与输出");
  const prior = await pictures.nth(1).getAttribute("src");
  copyFileSync(join(project, "插画", "海风.png"), join(project, "插画", "预览.png"));
  await page.getByRole("button", {name:"查看这次操作的各个步骤"}).first().click();
  const records = page.locator("[data-studio-receipts]");
  await records.locator(".record-row[data-current] button").last().click();
  const photo = records.locator('.stage-observed').filter({hasText:"预览.png"});
  await photo.waitFor();
  await delay(400);
  const shown = await photo.locator("img").count();
  if (shown) {
    assert.equal(await photo.locator("img").getAttribute("src"), prior);
    assert.match(await photo.innerText(), /312/);
  } else {
    assert.match(await photo.innerText(), /没有保留/);
  }
  console.log("原件已换图，记录未借用当前文件。");
  await page.keyboard.press("Escape");
}

async function verifyDisplay({ page, send, save }) {
  const see = (size) =>
    page.locator(".stage-request-images", { hasText: size }).last().waitFor({ timeout: 20000 });
  await see("320");
  send("saw");
  await page
    .locator(".stage-appearance [data-display-layout=focus]")
    .first()
    .waitFor({ timeout: 20000 });
  await save("01-显示预览");
  send("previewed");
  await see("260");
  const showing = page.locator("[data-display-layout=focus] .stage-request-images");
  assert.equal(await showing.count(), 1);
  await save("02-换显示");
  send("saw-again");
  await see("96");
  assert.equal(await showing.count(), 0);
  await save("03-恢复");
}

async function verifyWeb({ page, studio, editor, save, send }) {
  const views = page.locator(".run-screen");
  await views.nth(1).waitFor({ timeout: 16000 });
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".run-screen .run-pixel img")].filter(
        (el) => el.naturalWidth > 0,
      ).length === 2,
  );
  await page.locator(".run-contact").first().waitFor({ timeout: 6500 });
  await save("01-两页实况");
  const old = views.first().locator("input");
  await page.waitForFunction(() => document.querySelector(".run-screen input")?.valueAsNumber >= 2);
  await old.press("Home");
  await views.first().getByText(/回看/).first().waitFor();
  await save("02-回看");
  const previous = await views.first().locator("img").getAttribute("src");
  const held = async () => {
    const view = views.first();
    assert.equal(await view.locator("[title='回到最新画面']").count(), 1, "切换布局后仍停在回看的那一刻");
    assert.equal(await view.locator("img").getAttribute("src"), previous);
  };
  await views.nth(1).getByRole("button", { name: "单看这扇窗口" }).click();
  await views.first().getByRole("button", { name: "返回并排" }).click();
  await views.nth(1).waitFor();
  await held();
  await page.locator('.studio-follow button[aria-label="放大工作画面"]').click();
  const pane = page.locator('[data-work-pane="main"]');
  const track = pane.locator(".run-screen").first();
  await track.locator("input").waitFor();
  await held();
  await track.getByText(/回看/).first().waitFor();
  const src = await track.locator("img").getAttribute("src");
  assert(src.length > 3200);
  await pane.locator('[aria-label="保留这一刻"]').click();
  const pinned = page.locator("[data-peer-held]").first();
  const kept = pinned.locator(".run-screen img").first();
  assert.equal(await kept.getAttribute("src"), src);
  await page.locator('.studio-follow button[aria-label="并排查看工作"]').click();
  await page.locator("[data-work-windows=grid]").waitFor();
  await page.waitForFunction(
    (src) => document.querySelector("[data-work-pane=main] .run-screen img")?.src !== src,
    src,
  );
  await delay(500);
  assert.equal(await kept.getAttribute("src"), src);
  assert.notEqual(await pane.locator(".run-screen img").first().getAttribute("src"), src);
  await pane.locator(".run-contact").first().waitFor({ timeout: 4800 });
  const atContact = await page.evaluate(() => ({
    touch: document.querySelectorAll("[data-work-pane=main] .run-contact").length,
    extra: [...document.querySelectorAll("[data-studio-cursor]")].filter((p) =>
      p.checkVisibility({ visibilityProperty: true }),
    ).length,
  }));
  assert.ok(atContact.touch > 0);
  assert.equal(atContact.extra, 0, "点击时只保留真实落点，不再叠一只命令指针");
  const pinnedTime = pinned.locator(".run-screen time").first();
  assert.match(await pinnedTime.innerText(), /\d+:\d+:\d+/);
  assert.equal(await pinned.locator(".run-screen:not([data-history])").count(), 0);
  await save("03-并排保留");
  await page.waitForFunction(
    () =>
      !document.querySelector("[data-work-pane=main] .run-contact") &&
      [...document.querySelectorAll("[data-studio-cursor]")].some((p) =>
        p.checkVisibility({ visibilityProperty: true }),
      ),
    null,
    { timeout: 4800 },
  );
  const bar=page.locator('.studio-follow .watch-controls')
  await bar.getByRole('button',{name:'停在这里看',exact:true}).click()
  const mainImages=()=>pane.locator('.run-screen img').evaluateAll(nodes=>nodes.map(node=>node.src))
  await pane.locator('.run-screen[data-ended]').nth(1).waitFor({timeout:2600})
  const paused=await mainImages()
  assert.equal(paused.length,2)
  await pane.getByRole('button',{name:'单独查看'}).click()
  await delay(1200)
  assert.deepEqual(await mainImages(),paused,'单看保留按下暂停时的两页')
  await bar.getByRole('button',{name:'缩回小窗'}).click()
  await bar.getByRole('button',{name:'并排查看工作'}).click()
  await pane.locator('.run-screen[data-ended]').nth(1).waitFor({timeout:2600})
  assert.deepEqual(await mainImages(),paused,'换回并排也没有越过暂停处')
  await delay(260)
  for (const view of [pane, pinned]) {
    const visible = await view.locator('.run-screen').evaluateAll(nodes => {
      const area = nodes[0].closest('.work-pane-content').getBoundingClientRect()
      const [first, second] = nodes.map(node => node.getBoundingClientRect())
      return second.top >= first.bottom && second.bottom <= area.bottom &&
        first.width > area.width * 0.9 && second.width > area.width * 0.9
    })
    assert(visible, '窄长的并排视窗中，两页上下排列，回看与操作条都看得见')
  }
  await save('04-换位仍停在原处')
  const { checkMode } = await import('./mode-smoke.mjs')
  await checkMode({ page, studio, editor, save }, true, '04a-两组网页随画布靠右')
  assert.deepEqual(await mainImages(), paused, '画布靠右时保留暂停的两页')
  assert.equal(await kept.getAttribute('src'), src)
  for (const view of [pane, pinned]) {
    const visible = await view.locator('.run-screen').evaluateAll(nodes => {
      const area = nodes[0].closest('.work-pane-content').getBoundingClientRect()
      const [first, second] = nodes.map(node => node.getBoundingClientRect())
      return second.left >= first.right && second.right <= area.right &&
        first.bottom <= area.bottom && second.bottom <= area.bottom
    })
    assert(visible, '每扇横向视窗中的两页都应可见')
  }
  await checkMode({ page, studio, editor, save }, false, '04b-回看和实况一起换回')
  assert.deepEqual(await mainImages(), paused)
  assert.equal(await kept.getAttribute('src'), src)
  await bar.getByRole('button',{name:'继续看',exact:true}).click()
  await pane.locator('.run-screen:not([data-ended])').nth(1).waitFor({timeout:4000})
  await page.waitForFunction(old=>[...document.querySelectorAll('[data-work-pane=main] .run-screen img')].some((node,n)=>node.src!==old[n]),paused,{timeout:3200})
  await pinned.locator('[aria-label="取消保留"]').click();
  await page.locator('.studio-follow button[aria-label="缩回小窗"]').click();
  send("blank");
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".run-screen[data-ended]").length === 1 &&
      document.querySelectorAll(".run-screen:not([data-ended])").length === 1,
    null,
    { timeout: 8500 },
  );
}

async function verifyImages({ page, studio, instance, canvas, save, send, project, home }) {
  for (const [name, key] of [
    ["封面.png", "cover"],
    ["海风.png", "project"],
  ]) {
    const picture = page.locator('.stage-observed img[alt="' + name + '"]').first();
    await picture.waitFor();
    await picture.evaluate((img) => img.decode());
    assert.doesNotMatch(await page.locator("body").innerText(), /Viewed image|未收到结果内容/);
    await save("查看-" + name.replace(".png", ""));
    send(key);
  }
  await page.getByText("临时图片入口", { exact: true }).first().waitFor();
  await page.getByText("临时图片入口", { exact: true }).first().scrollIntoViewIfNeeded();
  await delay(510);
  const drag = async (alt) => {
    const img = page.locator('img[alt*="' + alt + '"]').last();
    await img.scrollIntoViewIfNeeded();
    await delay(360);
    const box = await img.boundingBox();
    const target = await canvas.locator("#grid-board").boundingBox();
    assert(box && target);
    const x = box.x + box.width * 0.48,
      y = box.y + box.height * 0.46;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 20, y, { steps: 5 });
    await page.locator(".studio-lift").waitFor({ timeout: 1100 });
    await page.mouse.move(target.x + target.width * 0.61, 375, { steps: 19 });
    await page.locator(".studio-lift[data-open=true]").waitFor({ timeout: 1700 });
    await page.mouse.up();
  };
  await drag("临时海景");
  await page.locator(".studio-media img").first().waitFor();
  assert(!existsSync(join(project, "封面.png")));
  await save("临时图");
  await page.getByText("项目图片入口", { exact: true }).first().scrollIntoViewIfNeeded();
  await drag("项目海景");
  await studio.locator(".nv-sp-focus-panel").waitFor();
  await studio.locator(".nv-stree-row.is-active").filter({ hasText: "海风" }).waitFor();
  await save("定位原图");
  await page.getByText("临时图片入口", { exact: true }).first().click();
  const keep = async (target) => {
    await instance.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: !path, filePath: path });
    }, target);
    await page.locator('.studio-media [aria-label="存到…"]').click();
    await delay(360);
  };
  const occupied = join(project, "测试.png");
  writeFileSync(occupied, "保持");
  await keep("");
  await keep(occupied);
  assert.equal(readFileSync(occupied, "utf8"), "保持");
  const output = join(project, "保存.png");
  await keep(output);
  assert.deepEqual(readFileSync(output), readFileSync(join(home, "封面.png")));
  const original = readFileSync(join(home, "cover-source"), "utf8");
  assert(original.startsWith(home + "/") && original.endsWith("/封面.png"));
  copyFileSync(join(project, "插画", "海风.png"), original);
  const another = join(project, "不应另存.png");
  await keep(another);
  assert.equal(existsSync(another), false, "另存必须核对最初实际显示的那一版");
  await page.locator(".studio-media").getByText("原件已变化，请重新打开").waitFor();
  await save("换图拦截");
  console.log("同名换图后另存被拦截，已有文件未覆盖。");
}

const cases = {
  edit: ["把灯塔里的白天改成夜里，再把海风缩成预览。", verifyEdit],
  replace: ["读完灯塔，把白天改成夜里，再把海风缩成预览。", verifyEdit],
  display: ["为缩图换一种显示方式，比较一次，再恢复。", verifyDisplay],
  web: ["并排看看两个页面，再试试按钮。", verifyWeb],
  images: ["帮我看看对话和项目里的两张图。", verifyImages],
};
export async function exerciseObservation(context) {
  const { observation, home, page, editor } = context;
  const send = (key) => writeFileSync(join(home, key), "1");
  const [prompt, check] = cases[observation];
  await editor.click();
  await page.keyboard.insertText(prompt);
  await page.locator("[data-studio-key]:visible").last().click();
  try {
    await check({ ...context, send });
  } finally {
    send("done");
  }
  if (observation !== "images")
    await page.getByText("试用结束。", { exact: true }).first().waitFor({ timeout: 16000 });
  if (observation === "web")
    assert.match(readFileSync(join(home, "web-completed"), "utf8"), /已点亮/);
}
