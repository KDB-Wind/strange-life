import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { record } from './input.ts'

const TIMEOUT_MS = 12_000
const MAX_REPLY_BYTES = 12 * 1024 * 1024

export function resolveExecutable(): string | null {
  const base = dirname(process.execPath)
  const win = process.platform === 'win32'
  const filename = win ? 'orca.exe' : process.platform === 'linux' ? 'orca-ide' : 'orca'
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: unknown }).resourcesPath
  const bundledCandidates: string[] = []
  if (typeof resourcesPath === 'string' && resourcesPath) {
    bundledCandidates.push(join(resourcesPath, 'bin', filename))
  }
  if (process.platform === 'darwin') {
    bundledCandidates.push(
      resolve(base, '../Resources/bin/orca'),
      resolve(base, '../../../../Resources/bin/orca')
    )
  } else {
    bundledCandidates.push(join(base, 'resources', 'bin', filename))
  }
  for (const candidate of bundledCandidates) {
    if (existsSync(candidate)) {
      return candidate
    }
  }
  for (const directory of (process.env.PATH ?? '').split(win ? ';' : ':')) {
    if (!directory) {
      continue
    }
    const path = resolve(directory.replace(/^"|"$/g, ''), filename)
    if (existsSync(path)) {
      return path
    }
  }
  const fallbacks: string[] = win
    ? [
        join(
          process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
          'Programs',
          'orca',
          'resources',
          'bin',
          'orca.exe'
        )
      ]
    : process.platform === 'darwin'
      ? [
          '/Applications/Orca.app/Contents/Resources/bin/orca',
          join(homedir(), 'Applications', 'Orca.app', 'Contents', 'Resources', 'bin', 'orca'),
          '/opt/homebrew/bin/orca',
          '/usr/local/bin/orca'
        ]
      : [
          '/opt/Orca/resources/bin/orca-ide',
          '/opt/orca-ide/resources/bin/orca-ide',
          '/opt/orca/resources/bin/orca-ide',
          '/usr/local/bin/orca-ide',
          '/usr/bin/orca-ide'
        ]
  for (const fallback of fallbacks) {
    if (existsSync(fallback)) {
      return fallback
    }
  }
  return null
}

function executable(): string {
  const path = resolveExecutable()
  if (!path) {
    throw new Error('找不到 Orca CLI。请检查 Orca 安装和 PATH。')
  }
  return path
}

export type RunCli = (
  args: string[],
  signal: AbortSignal,
  options?: { timeoutMs?: number }
) => Promise<unknown>

export const runCli: RunCli = async (args, signal, options) => {
  const path = executable()
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => {
      const upper = key.toUpperCase()
      return (
        (!upper.startsWith('ORCA_') || upper === 'ORCA_USER_DATA_PATH') &&
        upper !== 'ELECTRON_RUN_AS_NODE'
      )
    })
  )
  return new Promise((resolveReply, reject) => {
    execFile(
      path,
      [...args, '--environment', 'local', '--json'],
      {
        env,
        cwd: homedir(),
        signal,
        timeout: options?.timeoutMs ?? TIMEOUT_MS,
        windowsHide: true,
        maxBuffer: MAX_REPLY_BYTES,
        encoding: 'utf8'
      },
      (error, stdout) => {
        try {
          if (stdout.trim()) {
            const parsed: unknown = JSON.parse(stdout)
            if (!error || record(parsed).ok === false) {
              resolveReply(parsed)
              return
            }
          }
        } catch {
          reject(new Error('Orca CLI 返回了无效的 JSON。'))
          return
        }
        const message =
          error?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
            ? 'Orca CLI 返回数据超出单次读取上限。'
            : error?.killed
              ? 'Orca CLI 读取超时。'
              : 'Orca CLI 无法读取本机 Orca。'
        reject(new Error(message))
      }
    )
  })
}
