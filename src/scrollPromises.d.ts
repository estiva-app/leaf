/**
 * A scroll call answers with a Promise in browsers of 2026 (Edge and Chrome 159) and with nothing in older ones.
 * TypeScript's own types still say `void`, so an effect could return one as its clean-up and fail the page when
 * React called it (LFB-33). With the true type that no longer compiles. Gone once TypeScript's DOM types say it.
 */
type ScrollAnswer = Promise<void> | void

interface Element {
  scrollIntoView(arg?: boolean | ScrollIntoViewOptions): ScrollAnswer
  scroll(options?: ScrollToOptions): ScrollAnswer
  scroll(x: number, y: number): ScrollAnswer
  scrollTo(options?: ScrollToOptions): ScrollAnswer
  scrollTo(x: number, y: number): ScrollAnswer
  scrollBy(options?: ScrollToOptions): ScrollAnswer
  scrollBy(x: number, y: number): ScrollAnswer
}

interface Window {
  scroll(options?: ScrollToOptions): ScrollAnswer
  scroll(x: number, y: number): ScrollAnswer
  scrollTo(options?: ScrollToOptions): ScrollAnswer
  scrollTo(x: number, y: number): ScrollAnswer
  scrollBy(options?: ScrollToOptions): ScrollAnswer
  scrollBy(x: number, y: number): ScrollAnswer
}
