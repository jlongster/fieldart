import { access, mkdir } from "node:fs/promises"
import path from "node:path"

const revision = "b696a681cb98a7204bddc6e2f49570812ae93367"
const root = process.env.OPENCODE_ROOT ?? path.resolve(import.meta.dir, "../.opencode")
const managed = process.env.OPENCODE_ROOT === undefined

const run = async (command: string[], cwd?: string) => {
  const process = Bun.spawn(command, { cwd, stdin: "inherit", stdout: "inherit", stderr: "inherit" })
  if (await process.exited !== 0) throw new Error(`${command.join(" ")} failed`)
}

const exists = (filename: string) => access(filename).then(() => true, () => false)

const initialized = !(await exists(path.join(root, ".git")))
if (initialized) {
  await mkdir(root, { recursive: true })
  await run(["git", "init"], root)
  await run(["git", "remote", "add", "origin", "https://github.com/anomalyco/opencode.git"], root)
}
if (initialized || (managed && (await Bun.$`git rev-parse HEAD`.cwd(root).quiet().nothrow()).text().trim() !== revision)) {
  await run(["git", "fetch", "--depth=1", "origin", revision], root)
  await run(["git", "checkout", "--detach", "FETCH_HEAD"], root)
}

await run(["bun", "install", "--frozen-lockfile"], root)
const installed = (await Bun.$`git rev-parse HEAD`.cwd(root).quiet()).text().trim()
console.log(`OpenCode ${installed} ready at ${root}`)
