// 离线验收打包器：用仓库已有的 esbuild（不新增依赖）把 TS + @ 别名打成单文件后在 Node 运行。
// 用法：node scripts/run-verify.mjs
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outfile = path.join(root, 'node_modules', '.verify-bundle.mjs')

try {
  await build({
    entryPoints: [path.join(root, 'scripts', 'verify-vital-report.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    outfile,
    alias: {
      '@': path.join(root, 'src'),
    },
    // inject 会把垫片模块打进产物最前面，先于 local-store 访问 localStorage 执行。
    inject: [path.join(root, 'scripts', 'local-storage-shim.ts')],
    logLevel: 'warning',
  })

  const result = spawnSync(process.execPath, [outfile], {
    cwd: root,
    stdio: 'inherit',
  })
  process.exitCode = result.status ?? 1
} finally {
  try {
    rmSync(outfile, { force: true })
  } catch {
    // 忽略清理失败
  }
}
