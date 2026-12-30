/**
 * [设计意图] 正在试玩的本地网页可以交出自己的画面。父窗口不能读取隔离网页的文档。
 * 仅对明确请求试玩的网页响应追加，不改磁盘文件，不启动静态卡面，不放宽隔离。
 * 只接受直接父窗口发来的单次消息端口。画面不可读就回空，不借用封面或其他游戏。
 * 在下一绘制帧内取图，兼容绘制完成后就清空缓冲的三维画布。
 */
export const LIVE_CAPTURE_BRIDGE = Buffer.from(String.raw
  `<script data-noven-live>
(() => {
  document.currentScript?.remove();
  addEventListener('message', event => {
    const port = event.ports[0];
    if (event.source !== parent || event.data?.noven !== 'capture' || !port) return;
    const cover = event.data.cover === true;
    let attempts = 4;
    const finish = data => { port.postMessage({ noven: 'screenshot', data }); port.close(); };
    function capture() {
      try {
        const canvas = [...document.querySelectorAll('canvas')].find(item => item.width && item.height && item.getClientRects().length);
        if (!canvas) return finish('');
        const scale = Math.min(1, (cover ? 640 : 960) / Math.max(canvas.width, canvas.height));
        const out = document.createElement('canvas');
        out.width = Math.max(1, Math.round(canvas.width * scale));
        out.height = Math.max(1, Math.round(canvas.height * scale));
        const ctx = out.getContext('2d');
        ctx.drawImage(canvas, 0, 0, out.width, out.height);
        const pixels = ctx.getImageData(0, 0, out.width, out.height).data;
        let visible = false;
        for (let a = 3; a < pixels.length; a += 4) {
          if (pixels[a] > 20 && (!cover || pixels[a-3] + pixels[a-2] + pixels[a-1] > 24)) { visible = true; break; }
        }
        if (!visible && --attempts > 0) return requestAnimationFrame(capture);
        finish(!visible ? '' : cover ? out.toDataURL('image/jpeg', 0.72) : out.toDataURL('image/png'));
      } catch { finish(''); }
    }
    requestAnimationFrame(capture);
  });
})();
</script>`)
