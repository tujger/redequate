import { closeSync, openSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createConnection } from 'node:net'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { readProcessTable, sameProcess } from '../app/processes.mjs'
import { CORE_READY, CORE_PROTOCOL, HANDSHAKE_TIMEOUT, readCoreLock } from './protocol.mjs'

export { CORE_READY }
const libraryRoot = fileURLToPath(new URL('../..', import.meta.url))
const watcherScript = fileURLToPath(new URL('./index.mjs', import.meta.url))
const restartTimeout = 10000
const interrupted = (code = 130) => Object.assign(new Error('Core build interrupted.'), { exitCode: code })

export function connectCoreWatcher(owner, { onState = message => console.info(message), onBuildError } = {}) {
  const socket = createConnection({ host: '127.0.0.1', port: owner.port })
  const startup = new AbortController()
  let resolveReady, rejectReady, finish
  let authenticated = false
  let released = false
  let buffer = ''
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject })
  const completed = new Promise(resolve => { finish = resolve })
  const fail = error => { startup.abort(); rejectReady(error); socket.destroy() }
  const timeout = setTimeout(() => fail(new Error(`Core watcher PID ${owner.pid} did not authenticate within 2 seconds. Restart that watcher; its lock has been preserved.`)), HANDSHAKE_TIMEOUT)
  socket.on('connect', () => socket.write(JSON.stringify({ version: CORE_PROTOCOL, root: owner.root, token: owner.token }) + '\n'))
  socket.on('error', () => fail(new Error(`Cannot connect to core watcher PID ${owner.pid}. Restart that watcher; its lock has been preserved.`)))
  socket.on('data', chunk => {
    buffer += chunk
    if (buffer.length > 65536) return fail(new Error('Invalid core watcher response.'))
    let index
    while ((index = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, index)
      buffer = buffer.slice(index + 1)
      let message
      try { message = JSON.parse(line) } catch { return fail(new Error('Invalid core watcher response.')) }
      if (!message || typeof message !== 'object') return fail(new Error('Invalid core watcher response.'))
      if (!authenticated) {
        if (message.type !== 'hello' || message.version !== CORE_PROTOCOL || message.root !== owner.root || message.pid !== owner.pid || message.token !== owner.token) return fail(new Error('Core watcher identity mismatch; its lock has been preserved.'))
        authenticated = true
        clearTimeout(timeout)
        onState(`[Core watch] Connected to PID ${owner.pid} (${owner.mode}).`)
      } else if (message.type !== 'state') return fail(new Error('Invalid core watcher response.'))
      if (message.status === 'ready') {
        startup.abort()
        onState(CORE_READY)
        resolveReady()
      } else if (message.status === 'error') {
        onState(`[Core watch] Build failed: ${message.message}`)
        if (!startup.signal.aborted) onBuildError?.(message.message, startup.signal)
      }
      else if (message.status === 'fatal' || message.status === 'stopping') fail(new Error(`Core watcher stopped: ${message.message || message.status}`))
      else if (message.status !== 'building') return fail(new Error('Invalid core watcher state.'))
    }
  })
  socket.on('close', () => {
    clearTimeout(timeout)
    startup.abort()
    rejectReady(new Error(released ? 'Core watcher connection released.' : 'Core watcher disconnected before its first successful build.'))
    finish({ code: released ? 0 : 1 })
  })
  const release = () => { released = true; startup.abort(); socket.destroy() }
  return { ready, completed, release }
}

async function confirmRestart(pid, input, output, signal) {
  const prompt = createInterface({ input, output })
  const close = () => prompt.close()
  signal.addEventListener('abort', close, { once: true })
  try {
    return await new Promise((resolve, reject) => {
      prompt.once('close', () => resolve(false))
      prompt.once('SIGINT', () => reject(interrupted()))
      prompt.question(`Stop shared Redequate watcher PID ${pid} and retry? Other sessions using it may stop. [y/N] `,
        answer => resolve(/^y(?:es)?$/i.test(answer.trim())))
    })
  } finally {
    signal.removeEventListener('abort', close)
    close()
  }
}

export async function startCoreWatcher(group, options, {
  root = libraryRoot, onState = message => console.info(message), input = process.stdin, output = process.stdout,
} = {}) {
  root = realpathSync(root)
  let lease
  let cancelled = false
  let restarted = false
  let timer
  const waitForReady = async (owner, canRestart) => {
    let offered = false
    let resolveRestart, rejectRestart
    const restart = new Promise((resolve, reject) => { resolveRestart = resolve; rejectRestart = reject })
    const onBuildError = async (message, signal) => {
      if (offered || typeof message !== 'string' || !message.startsWith('Could not resolve entry module ')) return
      offered = true
      if (!input.isTTY || !output.isTTY) {
        onState(`[Core watch] To restart the shared watcher, run kill -TERM ${owner.pid} and start the app again. Other sessions using it may stop.`)
        return
      }
      try {
        const identity = readProcessTable().get(owner.pid)
        const confirmed = await confirmRestart(owner.pid, input, output, signal)
        if (!confirmed || signal.aborted || group.stopping) return
        const current = readCoreLock(root)
        if (current?.token !== owner.token || current.pid !== owner.pid || current.port !== owner.port || current.mode !== 'shared') {
          throw new Error(`Core watcher PID ${owner.pid} no longer owns the shared lock. Start the app again.`)
        }
        if (!identity?.command.includes(watcherScript) || !sameProcess(identity, readProcessTable().get(owner.pid))) {
          throw new Error(`Cannot verify shared core watcher PID ${owner.pid}. Start the app again.`)
        }
        process.kill(owner.pid, 'SIGTERM')
        resolveRestart(identity)
      } catch (error) {
        if (!signal.aborted) rejectRestart(error)
      }
    }
    lease = connectCoreWatcher(owner, { onState, onBuildError: canRestart ? onBuildError : undefined })
    const previous = await Promise.race([lease.ready, restart])
    if (!previous) return true

    restarted = true
    lease.release()
    const deadline = Date.now() + restartTimeout
    while (!cancelled) {
      const lockReleased = readCoreLock(root)?.token !== owner.token
      if (lockReleased && !sameProcess(previous, readProcessTable().get(owner.pid))) return false
      if (Date.now() >= deadline) throw new Error(`Core watcher PID ${owner.pid} did not shut down within 10 seconds. Start the app again after it exits.`)
      await delay(100)
    }
    return false
  }
  const acquire = async () => {
    let child
    let childFailed = false
    let bootstrapExited = false
    let daemonPid
    while (true) {
      if (cancelled) return
      if (daemonPid && bootstrapExited) {
        try { process.kill(daemonPid, 0) } catch (error) { if (error.code === 'ESRCH') childFailed = true; else throw error }
      }
      const owner = (!child || bootstrapExited) && readCoreLock(root)
      if (owner) {
        if (await waitForReady(owner, !child && !restarted && owner.mode === 'shared')) return lease
        continue
      }
      if (childFailed) throw new Error(`Core watcher exited before its first successful build. See ${join(root, 'node_modules/.redequate-core-watch.log')}`)
      if (!child) {
        const log = openSync(join(root, 'node_modules/.redequate-core-watch.log'), 'a', 0o600)
        try {
          child = spawn(process.execPath, [fileURLToPath(new URL('./bootstrap.mjs', import.meta.url)), root], {
            cwd: root,
            env: { ...options.env, NODE_OPTIONS: `${options.env?.NODE_OPTIONS || ''} --openssl-legacy-provider`.trim() },
            detached: true,
            stdio: ['ignore', log, log, 'ipc']
          })
          child.on('error', () => { childFailed = true })
          child.on('message', message => { if (Number.isSafeInteger(message?.pid) && message.pid > 0) daemonPid = message.pid })
          child.on('exit', code => { bootstrapExited = true; if (code !== 0 || !daemonPid) childFailed = true })
          child.unref()
        } finally { closeSync(log) }
      }
      await delay(100)
    }
  }
  try {
    return await Promise.race([
      acquire(),
      new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('Core watcher was not ready within 180 seconds.')), 180000) }),
      group.interrupted.then(({ code }) => { throw interrupted(code) })
    ])
  } catch (error) {
    cancelled = true
    lease?.release()
    throw error
  } finally { clearTimeout(timer) }
}
