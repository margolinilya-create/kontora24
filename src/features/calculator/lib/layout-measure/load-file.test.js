import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  layoutFileKind, validateLayoutFile, loadLayoutFile,
  LAYOUT_READ_ERROR, LAYOUT_TOO_LARGE, MAX_LAYOUT_BYTES,
} from './load-file'

const file = (name, type, size = 10) => {
  const f = new File([new Uint8Array(1)], name, { type })
  if (size !== 1) Object.defineProperty(f, 'size', { value: size })
  return f
}

describe('layoutFileKind', () => {
  it('картинки и PDF по типу', () => {
    expect(layoutFileKind(file('a.png', 'image/png'))).toBe('image')
    expect(layoutFileKind(file('a.jpg', 'image/jpeg'))).toBe('image')
    expect(layoutFileKind(file('a.webp', 'image/webp'))).toBe('image')
    expect(layoutFileKind(file('a.pdf', 'application/pdf'))).toBe('pdf')
  })
  it('без типа — по расширению', () => {
    expect(layoutFileKind(file('макет.PDF', ''))).toBe('pdf')
    expect(layoutFileKind(file('макет.jpeg', ''))).toBe('image')
  })
  it('прочее не подходит', () => {
    expect(layoutFileKind(file('a.ai', 'application/postscript'))).toBeNull()
    expect(layoutFileKind(file('a.gif', 'image/gif'))).toBeNull()
    expect(layoutFileKind(file('a.svg', 'image/svg+xml'))).toBeNull()
    expect(layoutFileKind(null)).toBeNull()
  })
})

describe('validateLayoutFile / loadLayoutFile', () => {
  it('файл больше 20 МБ', () => {
    expect(validateLayoutFile(file('a.png', 'image/png', MAX_LAYOUT_BYTES + 1))).toBe(LAYOUT_TOO_LARGE)
    expect(validateLayoutFile(file('a.png', 'image/png', MAX_LAYOUT_BYTES))).toBeNull()
  })

  it('неподходящий файл — ошибка с текстом из ТЗ, ожидаемая (без Sentry)', async () => {
    const err = await loadLayoutFile(file('a.txt', 'text/plain')).catch((e) => e)
    expect(err.message).toBe(LAYOUT_READ_ERROR)
    expect(err.code).toBe('unsupported')
    expect(err.expected).toBe(true)
  })

  it('слишком большой файл — тот же текст ошибки, code=too_large', async () => {
    const err = await loadLayoutFile(file('a.png', 'image/png', MAX_LAYOUT_BYTES + 1)).catch((e) => e)
    expect(err.message).toBe(LAYOUT_READ_ERROR)
    expect(err.code).toBe('too_large')
  })

  afterEach(() => vi.unstubAllGlobals())

  it('битая картинка — ошибка чтения (unreadable)', async () => {
    // Браузер не смог декодировать: createImageBitmap отклоняется, <img> — onerror.
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('decode')))
    vi.stubGlobal('Image', class {
      set src(_v) { setTimeout(() => this.onerror?.(new Event('error')), 0) }
    })
    const saved = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
    URL.createObjectURL = () => 'blob:x'
    URL.revokeObjectURL = () => {}
    const err = await loadLayoutFile(file('a.png', 'image/png')).catch((e) => e)
    URL.createObjectURL = saved.create
    URL.revokeObjectURL = saved.revoke
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe(LAYOUT_READ_ERROR)
    expect(err.code).toBe('unreadable')
    expect(err.expected).toBe(false)
  })
})
