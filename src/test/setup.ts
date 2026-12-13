import '@testing-library/jest-dom/vitest'
import '@/i18n'

// jsdom lacks these browser APIs; the floor plan uses both.
class ResizeObserverStub {
  constructor(private cb: ResizeObserverCallback) {}
  observe(el: Element) {
    this.cb([{ contentRect: { width: 900 } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver)
    void el
  }
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver
window.matchMedia ??= ((query: string) =>
  ({ matches: query.includes('min-width: 1024px'), media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList)
