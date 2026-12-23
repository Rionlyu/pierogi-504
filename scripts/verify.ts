import { readArchive } from '../src/archive.ts'
import { christmas, report } from '../src/series.ts'

const file = process.argv[2]
const { header, runs } = await readArchive(file ?? 'results/christmas.jsonl', file ? undefined : christmas)
console.log(`Replayed ${runs.length} runs · ${header.started} · Ollama ${header.ollama.version}`)
console.table(report(runs))
