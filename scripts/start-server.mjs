import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const root = process.cwd()
const standaloneDir = path.join(root, '.next', 'standalone')
const standaloneServer = path.join(standaloneDir, 'server.js')

function ensureCopied(src, dest) {
  if (!fs.existsSync(src) || fs.existsSync(dest)) return
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.cpSync(src, dest, { recursive: true, force: false })
}

if (fs.existsSync(standaloneServer)) {
  ensureCopied(path.join(root, '.next', 'static'), path.join(standaloneDir, '.next', 'static'))
  ensureCopied(path.join(root, 'public'), path.join(standaloneDir, 'public'))
  process.env.HOSTNAME = process.env.HOSTNAME || '0.0.0.0'
  process.env.PORT = process.env.PORT || '3000'
  await import(pathToFileURL(standaloneServer).href)
} else {
  const port = process.env.PORT || '3000'
  const child = spawn('npx', ['next', 'start', '-p', port], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  child.on('exit', (code) => process.exit(code ?? 0))
}
