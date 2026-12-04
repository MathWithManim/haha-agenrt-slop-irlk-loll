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
      const wasmBytes = await wasmResponse.arrayBuffer()
      const wasmModule = await WebAssembly.compile(wasmBytes)
      wasmInstance = await WebAssembly.instantiate(wasmModule, {
        env: { now_ms: () => Date.now() },
      })
      memory = wasmInstance.exports.memory as WebAssembly.Memory
      bufferPtr = (wasmInstance.exports.buffer as Function)() as number

      // Load net.bin weights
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
    const results: Array<{ index: number; value?: number; error?: string; result?: string }> = []

    for (let i = 0; i <= moves.length; i++) {
      const positionMoves = moves.slice(0, i).join(' ')
      try {
        const state = callEngine('state', positionMoves)
        if (state.error) {
          results.push({ index: i, error: state.error })
          continue
        }
        let xVal = 0
        if (state.result !== null) {
          xVal = state.result === 'X' ? 1 : state.result === 'O' ? -1 : 0
        } else {
          // Real MCTS search (not the raw net, which returns value 0)
          const search = callEngine('bot', [positionMoves, 0, 0, 0, 0, 1, 300, 0].join(';'))
          const raw = search.value ?? 0
          xVal = state.next === 'X' ? raw : -raw
        }
        results.push({ index: i, value: xVal })
      } catch (err) {
        results.push({ index: i, error: String(err) })
      }
    }

    self.postMessage({ type: 'ANALYZE_RESULT', results })
  }
}
