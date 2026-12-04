// Shared WASM engine wrapper for the ChillyOctopus/ultimateTTT engine.
type MoveRecord = { cell: number; player: 'X' | 'O'; ts: string }

let engineWorker: Worker | null = null
let workerReady = false
let workerInitError: string | null = null
let workerAnalyzeResolve: ((results: any[]) => void) | null = null
let initResolve: ((v: void) => void) | null = null
let initErrorFn: ((e: unknown) => void) | null = null

const initPromise = new Promise<void>((resolve, reject) => {
  initResolve = resolve
  initErrorFn = reject
})

function getWorker(): Worker {
  if (!engineWorker) {
    engineWorker = new Worker(new URL('./engineWorker.ts', import.meta.url), { type: 'module' })
    engineWorker.onmessage = (e: MessageEvent) => {
      const data = e.data as { type: string; payload?: any; results?: any[]; error?: string }
      const type = data.type
      const payload = data.payload
      if (type === 'READY') {
        workerReady = true
        initResolve?.()
      } else if (type === 'ERROR') {
        const msg = data.error ?? payload?.error ?? 'Engine error'
        workerInitError = msg
        workerReady = false
        initErrorFn?.(new Error(msg))
      } else if (type === 'ANALYZE_RESULT') {
        const resolve = workerAnalyzeResolve
        if (resolve) {
          workerAnalyzeResolve = null
          resolve(data.results ?? payload?.results ?? [])
        }
      }
    }
    engineWorker.onerror = (err) => {
      workerInitError = err.message
      workerReady = false
      initErrorFn?.(new Error(err.message))
    }
  }
  return engineWorker
}

export function initEngine(wasmUrl: string = '/engine.wasm', netUrl: string = '/net.bin'): Promise<void> {
  if (workerReady) return Promise.resolve()
  if (workerInitError) return Promise.reject(new Error(workerInitError))
  getWorker().postMessage({ type: 'INIT', payload: { wasmUrl, netUrl } })
  return initPromise
}

export function analyzeMoves(moves: MoveRecord[]): Promise<any[]> {
  return new Promise((resolve) => {
    workerAnalyzeResolve = resolve
    getWorker().postMessage({ type: 'ANALYZE', payload: { moves } })
  })
}
