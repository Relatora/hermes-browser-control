// Renders src/static/icons/icon.svg to the PNG sizes the manifest needs. Run it after editing the
// SVG; the PNGs are committed so that a normal build needs no browser.
import { readFile, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const DIR = 'src/static/icons';
const svg = await readFile(`${DIR}/icon.svg`, 'utf8');
const browser = await puppeteer.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const size of [16, 32, 48, 128]) {
  await page.setViewport({ width: size, height: size });
  await page.setContent(
    `<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`,
  );
  await writeFile(`${DIR}/${size}.png`, await page.screenshot({ omitBackground: true }));
}
await browser.close();
