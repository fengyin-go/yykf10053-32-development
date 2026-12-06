// 仅用于 Node 离线验收：local-service 依赖浏览器 localStorage，这里用内存 Map 模拟，
// 语义与浏览器一致：同一 key 的写入在后续读取中仍然可见，可验证「刷新/重进」持久化。
const memory = new Map<string, string>()

const storage = {
  getItem(key: string): string | null {
    return memory.has(key) ? memory.get(key)! : null
  },
  setItem(key: string, value: string): void {
    memory.set(key, String(value))
  },
  removeItem(key: string): void {
    memory.delete(key)
  },
  clear(): void {
    memory.clear()
  },
  key(index: number): string | null {
    return Array.from(memory.keys())[index] ?? null
  },
  get length(): number {
    return memory.size
  },
}

Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
Object.defineProperty(globalThis, 'window', {
  value: { localStorage: storage, addEventListener() {}, removeEventListener() {} },
  configurable: true,
})
Object.defineProperty(globalThis, 'document', {
  value: {
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {},
  },
  configurable: true,
})
Object.defineProperty(globalThis, '__localStorage__', { value: memory, configurable: true })
