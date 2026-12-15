/**
 * @purpose Regression sensor for ParticleDissolve DOM ownership and cleanup.
 * @role    Ensures unmounting the dissolve layer while its host dialog stays mounted never throws
 *          a NotFoundError from removing a reparented node, and leaves no orphan canvas on body.
 * @deps    React DOM client, Vitest, jsdom, and ParticleDissolve.
 * @gotcha  jsdom has no real 2D canvas implementation, so the test stubs `getContext("2d")` and
 *          `getBoundingClientRect` to exercise the full mount -> animate -> `onDone` -> unmount
 *          lifecycle that HeroUI modals run on close.
 */

import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ParticleDissolve } from "./ParticleDissolve"

function makeStubContext(): CanvasRenderingContext2D {
  const gradient = { addColorStop: vi.fn() }
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    globalAlpha: 1,
    lineWidth: 1,
    font: "",
    textBaseline: "alphabetic",
    imageSmoothingEnabled: true,
    setTransform: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    clip: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    fillText: vi.fn(),
    drawImage: vi.fn(),
    putImageData: vi.fn(),
    createRadialGradient: vi.fn(() => gradient),
    createImageData: vi.fn((width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    })),
    getImageData: vi.fn((_x: number, _y: number, width: number, height: number) => {
      const data = new Uint8ClampedArray(width * height * 4)
      // Fill opaque pixels so `buildParticles` produces grains and enters the rAF loop.
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 200
        data[i + 1] = 180
        data[i + 2] = 160
        data[i + 3] = 255
      }
      return { width, height, data }
    }),
  }
  return ctx as unknown as CanvasRenderingContext2D
}

describe("ParticleDissolve", () => {
  let host: HTMLDivElement
  let root: Root
  let rafQueue: FrameRequestCallback[]
  let originalGetContext: typeof HTMLCanvasElement.prototype.getContext
  let originalGetBoundingClientRect: typeof HTMLElement.prototype.getBoundingClientRect
  let originalGetClientRects: typeof Range.prototype.getClientRects

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement("div")
    document.body.appendChild(host)
    root = createRoot(host)
    rafQueue = []

    originalGetContext = HTMLCanvasElement.prototype.getContext
    originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect
    originalGetClientRects = Range.prototype.getClientRects

    HTMLCanvasElement.prototype.getContext = vi.fn(() =>
      makeStubContext(),
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext
    HTMLElement.prototype.getBoundingClientRect = vi.fn(() => ({
      left: 100,
      top: 80,
      right: 220,
      bottom: 160,
      width: 120,
      height: 80,
      x: 100,
      y: 80,
      toJSON: () => ({}),
    }))
    Range.prototype.getClientRects = vi.fn(() => [] as unknown as DOMRectList)

    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((cb: FrameRequestCallback) => {
        rafQueue.push(cb)
        return rafQueue.length
      }),
    )
    vi.stubGlobal("cancelAnimationFrame", vi.fn())
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    host.remove()
    document.querySelectorAll(".bubo-dissolve__canvas").forEach((node) => node.remove())
    HTMLCanvasElement.prototype.getContext = originalGetContext
    HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect
    Range.prototype.getClientRects = originalGetClientRects
    vi.unstubAllGlobals()
  })

  it.each(["owl", "pixel-sand"] as const)(
    "unmounts cleanly inside a still-mounted dialog after onDone fires (%s)",
    (variant) => {
      let doneCount = 0

      function HostDialog() {
        const [celebrating, setCelebrating] = useState(true)
        return (
          <div data-testid="dialog" style={{ backgroundColor: "rgb(30, 30, 30)" }}>
            <p>批量录入</p>
            {celebrating && (
              <ParticleDissolve
                variant={variant}
                tuning={{ duration: 0.6, grainStep: 10 }}
                onDone={() => {
                  doneCount += 1
                  // Mirrors VoiceCaptureSheet toggling celebrating off while the HeroUI dialog
                  // is still mounted for its closing transition.
                  setCelebrating(false)
                }}
              />
            )}
          </div>
        )
      }

      act(() => {
        root.render(<HostDialog />)
      })

      const dialog = host.querySelector('[data-testid="dialog"]') as HTMLElement
      expect(dialog.classList.contains("bubo-dissolve")).toBe(true)
      expect(document.body.querySelectorAll(".bubo-dissolve__canvas")).toHaveLength(1)

      // Step animation start -> finish past duration (600ms).
      expect(() => {
        act(() => {
          const first = rafQueue.shift()
          first?.(1000)
        })
        act(() => {
          const last = rafQueue.shift()
          last?.(2000)
        })
      }).not.toThrow()

      expect(doneCount).toBe(1)
      expect(dialog.classList.contains("bubo-dissolve")).toBe(false)
      expect(document.body.querySelectorAll(".bubo-dissolve__canvas")).toHaveLength(0)
    },
  )
})
