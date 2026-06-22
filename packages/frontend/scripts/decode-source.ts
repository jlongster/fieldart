import { decodeSource } from '../app/assets/source-codec.ts'

let input = Bun.argv[2]

if (!input) {
  console.error('Usage: bun run scripts/decode-source.ts <Fieldnote URL or source parameter>')
  process.exit(1)
}

let value = input

try {
  let url = new URL(input)
  value = url.searchParams.get('source') ?? ''
} catch {
  // The input is already a source parameter.
}

if (!value) {
  console.error('The URL does not contain a source parameter')
  process.exit(1)
}

process.stdout.write(decodeSource(value))
