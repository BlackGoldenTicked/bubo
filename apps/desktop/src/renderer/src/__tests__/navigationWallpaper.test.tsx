/**
 * @purpose Check the moving wallpaper's range, rate, resize continuity and cleanup.
 * @role    Exercise the mounted layer with controlled image and viewport measurements.
 * @deps    React DOM, Vitest and browser animation doubles.
 * @gotcha  jsdom has no layout or animation timeline. A phase above one is the return leg.
 */

import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, it, vi } from "vitest"
import { NavigationWallpaper } from "../components/layout/NavigationWallpaper"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it("pans only the overflow and preserves the return leg when retimed or resized", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  let resize!: () => void
  const disconnect = vi.fn()
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback
      }
      observe() {}
      disconnect = disconnect
    },
  )
  const host = document.createElement("div")
  const root = createRoot(host)
  const background = {
    src: "data:image/png;base64,YWJj",
    position: 37,
    strength: 80,
    speed: 16,
    scrolling: true,
  }
  const render = (options = background) =>
    act(async () => root.render(<NavigationWallpaper background={options} />))
  await render()
  const image = host.querySelector("img")!
  const animate = vi.fn(() => ({
    playbackRate: 1,
    currentTime: 0,
    cancel: vi.fn(),
    pause: vi.fn(),
    play: vi.fn(),
    updatePlaybackRate: vi.fn(),
  }))
  Object.defineProperty(image, "animate", { value: animate })
  const rect = (height: number) => ({ height }) as DOMRect
  vi.spyOn(image.parentElement!, "getBoundingClientRect").mockReturnValue(rect(76))
  const measure = vi.spyOn(image, "getBoundingClientRect").mockReturnValue(rect(76))
  resize()
  expect(animate).not.toHaveBeenCalled()

  measure.mockReturnValue(rect(876))
  resize()
  expect(animate).toHaveBeenCalledWith(
    [{ transform: "translateY(0px)" }, { transform: "translateY(-800px)" }],
    { duration: 50000, direction: "alternate", easing: "linear", iterations: Infinity },
  )
  const first = animate.mock.results[0]!.value
  first.currentTime = 75000
  await render({ ...background, speed: 32, strength: 50 })
  expect(first.updatePlaybackRate).toHaveBeenCalledWith(2)
  expect(animate).toHaveBeenCalledTimes(1)
  measure.mockReturnValue(rect(476))
  resize()
  expect(first.cancel).toHaveBeenCalledOnce()
  const second = animate.mock.results[1]!.value
  expect(second.currentTime).toBe(37500)
  expect(second.playbackRate).toBe(2)

  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true)
  document.dispatchEvent(new Event("visibilitychange"))
  expect(second.pause).toHaveBeenCalledOnce()
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event("visibilitychange"))
  expect(second.play).toHaveBeenCalledOnce()
  await render({ ...background, scrolling: false })
  expect(second.cancel).toHaveBeenCalledOnce()
  expect(disconnect).toHaveBeenCalledOnce()
  expect(image.style.objectPosition).toBe("37% 37%")
  await act(async () => root.unmount())
})
