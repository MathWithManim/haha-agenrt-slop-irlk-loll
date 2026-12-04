/* eslint-disable @typescript-eslint/no-explicit-any */
// Web Worker wrapper for the ChillyOctopus/ultimateTTT WebAssembly engine.
//
// Protocol (from web/engine/lib.rs):
//   buffer()        -> pointer to shared IO buffer (64 KiB)
//   net_buffer(n)   -> allocate buffer for net.bin weights, return ptr
//   net_load()      -> load net.bin, return answer length
//   state(len)      -> write "moves" into buffer, call, read JSON:
//                      {cells, boards, next, board, legal, result}
//   bot(len)        -> "moves;depth;ms;slack;blunder;seed;visits;prove"
//                      -> {move, value, visits, ...}
//   net(len)        -> "moves" -> {value, policy:[[square,prob],...]}
//   think(len)      -> "moves;visits;seed" -> {visits, value, moves:[...]}
//   prove(len)      -> "moves;ms" -> {result, ms}
//
// The page writes the request string into the buffer at buffer(),
// calls the exported function with the byte length, then reads the
// JSON answer back from the same buffer.

let wasmInstance: WebAssembly.Instance | null = null
let memory: WebAssembly.Memory | null = null
let bufferPtr = 0
let netLoaded = false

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
      const wasmResponse = await fetch(wasmUrl)
      if (!wasmResponse.ok) throw new Error(`Wasm fetch failed: ${wasmResponse.status}`)
      const wasmModule = await WebAssembly.compileStreaming(wasmResponse)
      wasmInstance = await WebAssembly.instantiate(wasmModule, {
        env: { now_ms: () => Date.now() },
      })
      memory = wasmInstance.exports.memory as WebAssembly.Memory
      bufferPtr = (wasmInstance.exports.buffer as Function)() as number

      // Load net.bin weights
      const netResponse = await fetch(netUrl)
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
    const results: Array<{ index: number; value?: number; policy?: any; error?: string; result?: string }> = []

    for (let i = 0; i <= moves.length; i++) {
      const positionMoves = moves.slice(0, i).join(' ')
      try {
        const state = callEngine('state', positionMoves)
        if (state.error || state.result !== null) {
          results.push({ index: i, error: state.error || 'game over', result: state.result })
          continue
        }
        const netEval = callEngine('net', positionMoves)
        results.push({ index: i, value: netEval.value ?? 0, policy: netEval.policy })
      } catch (err) {
        results.push({ index: i, error: String(err) })
      }
    }

    self.postMessage({ type: 'ANALYZE_RESULT', results })
  }
}

// Signal that this module is a worker
export {}