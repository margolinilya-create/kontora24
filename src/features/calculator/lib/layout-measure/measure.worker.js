// R29: замер стикеров в фоновом потоке, чтобы страница не подвисала на больших макетах.
// Запускается из run-detect.js как module worker (файл того же домена — CSP script-src 'self').

import { detect } from './detect'

self.onmessage = (event) => {
  const { id, buffer, width, height, opts } = event.data || {}
  try {
    const result = detect(new Uint8ClampedArray(buffer), width, height, opts)
    self.postMessage({ id, result })
  } catch (err) {
    self.postMessage({ id, error: (err && err.message) || String(err) })
  }
}
