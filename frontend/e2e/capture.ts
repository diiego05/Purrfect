import type { Page, TestInfo } from '@playwright/test';
import { appendFile } from 'node:fs/promises';

export async function captureUI(
  page: Page,
  info: TestInfo,
  name = 'Giao diện sau kiểm tra',
) {
  const fullPage = new URL(page.url()).pathname === '/instructor/apply';
  if (fullPage)
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.evaluate(async () => {
    await document.fonts.ready;
    const visibleImages = [...document.images].filter((image) => {
      const r = image.getBoundingClientRect();
      return r.width && r.height && r.top < innerHeight && r.bottom > 0;
    });
    await Promise.allSettled(visibleImages.map((image) => image.decode()));
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  // The application form has an in-flow header. Dashboards have fixed sidebars.
  const body = await page.screenshot({ animations: 'disabled', fullPage });
  await info.attach(name, { body, contentType: 'image/png' });
  if (!process.env.PURR_REAL) return;
  // Flag candidates for visual inspection. Exclude text behind overlays or outside scroll panels.
  const flags = await page.evaluate((wholeDocument) => {
    const found = new Set<string>();
    if (document.documentElement.scrollWidth > innerWidth + 1)
      found.add('horizontal overflow');
    const visible = (r: DOMRect) =>
      r.right > 0 &&
      r.bottom > 0 &&
      (wholeDocument || r.top < innerHeight) &&
      r.left < innerWidth;
    for (const image of document.images) {
      const rect = image.getBoundingClientRect();
      if (!image.naturalWidth && rect.width && visible(rect))
        found.add('image: ' + image.alt.slice(0, 45));
    }
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    const range = document.createRange();
    const lines: { box: DOMRect; label: string }[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const el = node.parentElement;
      const label = node.textContent?.trim().slice(0, 40);
      if (!el || !label || el.closest('script,style,select,svg,textarea'))
        continue;
      range.selectNodeContents(node);
      for (const box of range.getClientRects()) {
        if (!visible(box) || box.width < 2 || box.height < 5) continue;
        const hit = document.elementFromPoint(
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
        if (hit ? !(el.contains(hit) || hit.contains(el)) : !wholeDocument)
          continue;
        const style = getComputedStyle(el);
        if (
          style.overflowX === 'hidden' &&
          style.textOverflow !== 'ellipsis' &&
          el.scrollWidth > el.clientWidth + 2
        )
          found.add('clipped: ' + label);
        for (const line of lines) {
          const b = line.box;
          const x = Math.min(box.right, b.right) - Math.max(box.left, b.left);
          const y = Math.min(box.bottom, b.bottom) - Math.max(box.top, b.top);
          if (x > 3 && y > Math.min(box.height, b.height) * 0.35)
            found.add('overlap: ' + label + ' / ' + line.label);
        }
        lines.push({ box, label });
      }
    }
    return [...found];
  }, fullPage);
  await appendFile(
    info.outputPath('layout.jsonl'),
    JSON.stringify({ test: info.title.split(' ')[0], name, flags }) + '\n',
  );
}
