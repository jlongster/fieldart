import { Database } from "bun:sqlite"
import { mkdir, readdir, rm, writeFile } from "node:fs/promises"
import path from "node:path"

const dataDirectory = path.resolve(process.env.FIELDART_DATA_DIR ?? "data")
const destination = path.resolve(process.env.FIELDART_BACKUP_DIR ?? path.join(dataDirectory, "backups"))
const source = path.join(dataDirectory, "users")
const stamp = new Date().toISOString().replaceAll(":", "-")
const target = path.join(destination, stamp)

await mkdir(target, { recursive: true })
for (const entry of await readdir(source, { withFileTypes: true }).catch(() => [])) {
  if (!entry.isFile() || !entry.name.endsWith(".sqlite")) continue
  const database = new Database(path.join(source, entry.name), { readonly: true })
  try {
    await writeFile(path.join(target, entry.name), database.serialize())
  } finally {
    database.close()
  }
}
console.log(`Backup written to ${target}`)

const retention = Math.max(Number.parseInt(process.env.FIELDART_BACKUP_RETENTION ?? "28", 10), 1)
const snapshots = (await readdir(destination, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}T/.test(entry.name))
  .map((entry) => entry.name)
  .sort()
for (const expired of snapshots.slice(0, -retention)) {
  await rm(path.join(destination, expired), { recursive: true })
}
