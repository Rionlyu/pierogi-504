import { deepStrictEqual, ok } from 'node:assert/strict'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build, transform } from 'esbuild'
import { readArchive } from '../src/archive.ts'
import { compact, replay } from '../src/replay.ts'
import { christmas } from '../src/series.ts'

const assets = [
  'pierogi.svg', 'pierogi.jpg', 'pierogi-display.woff2', 'pierogi-text.woff2', 'pierogi-mono.woff2',
]

export async function buildSite(out: string, blog = false, sample?: string) {
  ok(!blog || !sample, 'Sample runs are for local development only')
  const { header, runs } = await readArchive(sample ?? 'results/christmas.jsonl', christmas, !!sample)
  const recordings = runs.map(compact)
  ok(recordings.length)
  deepStrictEqual(recordings.map(replay), runs, 'Site replay differs from the original kitchen transcript')
  const [html, art, css, js] = await Promise.all([
    readFile('site/index.html', 'utf8'),
    readFile('site/mascot.svg', 'utf8'),
    readFile('site/style.css', 'utf8').then(text => transform(text, {
      loader: 'css', minify: true, target: ['es2022'],
    })),
    build({
      entryPoints: ['site/main.ts'], bundle: true, write: false, format: 'iife',
      minify: true, target: ['es2022'], platform: 'browser', legalComments: 'none',
      define: { ARCHIVE: JSON.stringify({ header, recordings }) },
    }),
  ])
  let page = html.replace('%%MASCOT%%', art.replace(/<!--.*?-->/gs, ''))
  if (!blog) {
    // The blog itself resolves these to /assets/<name>.<digest>.<ext>.
    page = page.replaceAll('@@ORIGIN@@', 'https://rionlyu.com')
      .replaceAll('@@CSS@@', '/pierogi.css').replaceAll('@@JS@@', '/pierogi.js')
      .replaceAll('@@CARD@@', '/pierogi.jpg').replaceAll('@@ICON@@', '/pierogi.svg')
    ok(!page.includes('@@'))
  }
  await mkdir(out, { recursive: true })
  await Promise.all([
    writeFile(join(out, 'index.html'), page),
    writeFile(join(out, 'pierogi.js'), js.outputFiles[0]!.contents),
    writeFile(join(out, 'pierogi.css'), css.code),
    ...assets.filter(name => !sample || name !== 'pierogi.jpg')
      .map(name => copyFile(join('public', name), join(out, name))),
  ])
  console.log(`Built ${out} with ${runs.length} verified ${sample ? 'development ' : ''}replays.`)
}

if (import.meta.main) await buildSite('dist', false, process.argv[2])
