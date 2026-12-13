import { execFileSync } from 'node:child_process'
import path from 'node:path'

export default function setup() {
  if (process.env.SKIP_DB_RESET) return
  const root = path.resolve(import.meta.dirname, '../..')
  execFileSync(path.join(root, 'scripts/db.sh'), ['reset'], { stdio: 'inherit' })
}
