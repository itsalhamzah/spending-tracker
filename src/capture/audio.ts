const SAMPLE_RATE = 16_000
const MAX_SECONDS = 60

/** Mono 16-bit PCM WAV. Samples outside -1..1 are clamped. */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const dataBytes = samples.length * 2
  const view = new DataView(new ArrayBuffer(44 + dataBytes))
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i))
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true) // fmt chunk size
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // bytes per second
  view.setUint16(32, 2, true) // bytes per sample frame
  view.setUint16(34, 16, true) // bits per sample
  text(36, 'data')
  view.setUint32(40, dataBytes, true)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), true)
  }
  return view.buffer
}

/** Decodes a recording (audio/mp4 on iOS, webm in Chrome) and resamples it to 16 kHz mono WAV. */
async function toWav(recording: Blob): Promise<Blob> {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  const context = new Ctx()
  try {
    const decoded = await context.decodeAudioData(await recording.arrayBuffer())
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * SAMPLE_RATE)), SAMPLE_RATE)
    const source = offline.createBufferSource()
    source.buffer = decoded
    source.connect(offline.destination) // stereo is mixed down to the mono destination
    source.start()
    const rendered = await offline.startRendering()
    return new Blob([encodeWav(rendered.getChannelData(0), SAMPLE_RATE)], { type: 'audio/wav' })
  } finally {
    void context.close()
  }
}

/**
 * Starts recording. Call it from the tap handler so iOS allows the microphone. Recording stops by itself
 * after 60 s (onLimit is then called); stop() returns the recording as 16 kHz mono WAV.
 */
export async function recordVoice(opts: { onLimit?: () => void } = {}): Promise<{ stop(): Promise<Blob>; cancel(): void }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const recorder = new MediaRecorder(stream)
  const chunks: Blob[] = []
  const releaseMic = () => stream.getTracks().forEach((t) => t.stop())
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => {
      releaseMic()
      resolve()
    }
  })
  recorder.start()
  const limit = setTimeout(() => {
    if (recorder.state !== 'inactive') recorder.stop()
    opts.onLimit?.()
  }, MAX_SECONDS * 1000)

  let result: Promise<Blob> | null = null
  return {
    stop() {
      result ??= (async () => {
        clearTimeout(limit)
        if (recorder.state !== 'inactive') recorder.stop()
        await stopped
        return toWav(new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || 'audio/mp4' }))
      })()
      return result
    },
    cancel() {
      clearTimeout(limit)
      if (recorder.state !== 'inactive') recorder.stop()
      releaseMic()
    },
  }
}
