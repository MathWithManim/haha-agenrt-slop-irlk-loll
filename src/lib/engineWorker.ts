// Web Worker wrapper for the ChillyOctopus/ultimateTTT WASM engine.
let wasmInstance: WebAssembly.Instance | null = null
let memory: WebAssembly.Memory | null = null
let bufferPtr = 0
let netLoaded = false

const CACHE_NAME = 'uttt-engine-v1'

async function cachedFetch(url: string): Promise<Response> {
  if (typeof caches !== 'undefined') {
    const cache = await caches.open(CACHE_NAME)
    const cached = await cache.match(url)
    if (cached) return cached
    const response = await fetch(url)
    if (response.ok) await cache.put(url, response.clone())
    return response
  }
  return fetch(url)
}

function writeStringToBuffer(str: string, ptr: number, mem: WebAssembly.Memory): number {
  const bytes = new TextEncoder().encode(str)
  new Uint8Array(mem.buffer).set(bytes, ptr)
  return bytes.length
}

function readStringFromBuffer(ptr: number, len: number, mem: WebAssembly.Memory): string {
  return new TextDecoder().decode(new Uint8Array(mem.buffer, ptr, len))
}

function callEngine(funcName: string, request: string): any {
  if (!wasmInstance || !memory) throw new Error('Engine not initialized')
  const len = writeStringToBuffer(request, bufferPtr, memory)
  const answerLen = (wasmInstance.exports[funcName] as Function)(len)
  return JSON.parse(readStringFromBuffer(bufferPtr, answerLen, memory))
}

self.onmessage = async (e: MessageEvent) => {
  const { type, payload } = e.data as { type: string; payload: any }

  if (type === 'INIT') {
    try {
      const { wasmUrl, netUrl } = payload
      const wasmResponse = await cachedFetch(wasmUrl)
      if (!wasmResponse.ok) throw new Error(`Wasm fetch failed: ${wasmResponse.status}`)
      const wasmModule = await WebAssembly.compile(await wasmResponse.arrayBuffer())
      wasmInstance = await WebAssembly.instantiate(wasmModule, { env: { now_ms: () => Date.now() } })
      memory = wasmInstance.exports.memory as WebAssembly.Memory
      bufferPtr = (wasmInstance.exports.buffer as Function)() as number

      const netResponse = await cachedFetch(netUrl)
      if (!netResponse.ok) throw new Error(`Net fetch failed: ${netResponse.status}`)
      const netBytes = await netResponse.arrayBuffer()
      const netBufPtr = (wasmInstance.exports.net_buffer as Function)(netBytes.byteLength)
      new Uint8Array(memory.buffer).set(new Uint8Array(netBytes), netBufPtr)
      const loadResult = (wasmInstance.exports.net_load as Function)()
      const loadJson = JSON.parse(readStringFromBuffer(bufferPtr, loadResult, memory))
      if (loadJson.error) throw new Error(`Net load failed: ${loadJson.error}`)
      netLoaded = true
      self.postMessage({ type: 'READY' })
    } catch (err) {
      self.postMessage({ type: 'ERROR', error: String(err) })
    }
    return
  }

  if (type === 'ANALYZE' && netLoaded && wasmInstance) {
    const { moves }: { moves: Array<{ cell: number; player: string; ts: string }> } = payload
    const results: Array<{ index: number; value?: number; bestValue?: number; playedMean?: number; error?: string }> = []

    for (let i = 0; i <= moves.length; i++) {
      const positionMoves = moves.slice(0, i).join(' ')
      try {
        const state = callEngine('state', positionMoves)
        if (state.error) {
          results.push({ index: i, error: state.error })
          continue
        }
        if (state.result !== null) {
          results.push({ index: i, value: state.result === 'X' ? 1 : state.result === 'O' ? -1 : 0 })
          continue
        }
        // think() gives per-move mean values from the network-guided search
        const think = callEngine('think', [positionMoves, 500, 1].join(';'))
        const moveMeans: Array<{ sq: number; mean: number }> = (think.moves ?? [])
          .filter((m: any[]) => m[3] != null)
          .map((m: any[]) => ({ sq: m[0], mean: m[3] as number }))
        const bestValue = moveMeans.length > 0 ? Math.max(...moveMeans.map(m => m.mean)) : 0
        // The move that was actually played at position i-1 (i.e. reaching this position)
        const playedCell = i > 0 ? moves[i - 1].cell : -1
        const playedMean = moveMeans.find(m => m.sq === playedCell)?.mean ?? bestValue
        // Eval of current position for the side to move = root value (scaled up for visibility)
        const raw = think.value ?? 0
        const scaled = Math.max(-1, Math.min(1, raw * 5))
        const xVal = state.next === 'X' ? scaled : -scaled
        results.push({ index: i, value: xVal, bestValue, playedMean })
      } catch (err) {
        results.push({ index: i, error: String(err) })
      }
    }
    self.postMessage({ type: 'ANALYZE_RESULT', results })
  }
}
