import { readFile, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { buildSite } from './build.ts'

const target = process.argv[2]
if (!target) throw new Error('npm run export:blog -- /path/to/rionlyu-tech-blog')
const root = await realpath(target)
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
if (pkg.name !== 'rionlyu-tech-blog-assets') throw new Error('Expected the Rionlyu blog checkout')
await buildSite(join(root, 'web/assets/src/pierogi'), true)
