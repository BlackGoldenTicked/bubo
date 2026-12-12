/**
 * @purpose Check image import, motion controls, preview, persistence and removal of the navigation background.
 * @role    Regression tests for the settings-to-window preference lifecycle.
 * @deps    Vitest, Jotai stores, jsdom and the renderer image helper.
 * @gotcha  A fresh store simulates reopening the app without reusing in-memory drafts.
 */

import { createStore, Provider } from "jotai"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { NavigationBackgroundRow } from "../settings/NavigationBackgroundRow"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  backgroundDraftAtom,
  navigationBackgroundAtom,
  prepareBackground,
  visibleBackgroundAtom,
} from "../lib/navigationBackground"

const original = {
  src: "data:image/jpeg;base64,YWJj",
  position: 24,
  strength: 70,
  scrolling: false,
  speed: 16,
}
const replacement = { ...original, position: 80, strength: 41, scrolling: true, speed: 32 }

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe("navigation background", () => {
  it("previews without saving, cancels, commits and restores the default", () => {
    const store = createStore()
    store.set(navigationBackgroundAtom, original)
    store.set(backgroundDraftAtom, replacement)
    expect(store.get(visibleBackgroundAtom)).toEqual(replacement)
    expect(createStore().get(visibleBackgroundAtom)).toEqual(original)
    store.set(backgroundDraftAtom, null)
    expect(store.get(visibleBackgroundAtom)).toEqual(original)

    store.set(backgroundDraftAtom, replacement)
    store.set(navigationBackgroundAtom, replacement)
    expect(store.get(backgroundDraftAtom)).toBeNull()
    expect(createStore().get(visibleBackgroundAtom)).toEqual(replacement)
    store.set(navigationBackgroundAtom, null)
    expect(createStore().get(visibleBackgroundAtom)).toBeNull()
    expect(localStorage.getItem("bubo.navigationBackground")).toBeNull()
  })

  it("keeps pre-motion wallpapers static and ignores invalid animation fields", () => {
    const { src, position, strength } = original
    for (const motion of [{}, { scrolling: "true", speed: 0 }, { scrolling: 1, speed: 900 }]) {
      localStorage.setItem(
        "bubo.navigationBackground",
        JSON.stringify({ src, position, strength, ...motion }),
      )
      expect(createStore().get(visibleBackgroundAtom)).toEqual(original)
    }
  })

  it("keeps the previous choice and draft when the storage quota is exhausted", () => {
    const store = createStore()
    store.set(navigationBackgroundAtom, original)
    store.set(backgroundDraftAtom, replacement)
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Full", "QuotaExceededError")
    })
    expect(() => store.set(navigationBackgroundAtom, replacement)).toThrow("存储空间")
    expect(store.get(navigationBackgroundAtom)).toEqual(original)
    expect(store.get(visibleBackgroundAtom)).toEqual(replacement)
    expect(createStore().get(visibleBackgroundAtom)).toEqual(original)
  })

  it.each([
    "{",
    JSON.stringify({ ...original, src: "https://example.org/photo.jpg" }),
    JSON.stringify({ ...original, position: 101 }),
    JSON.stringify({ ...original, strength: "90" }),
  ])("ignores corrupt or nonlocal settings %s", (value) => {
    localStorage.setItem("bubo.navigationBackground", value)
    expect(createStore().get(visibleBackgroundAtom)).toBeNull()
  })

  it("previews the chosen file, scales down large photos and discards edits on unmount", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    vi.stubGlobal("URL", { createObjectURL: () => "blob:test", revokeObjectURL: vi.fn() })
    vi.stubGlobal(
      "Image",
      class {
        naturalWidth = 6400
        naturalHeight = 1600
        decode = async () => {}
      },
    )
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(original.src)
    const store = createStore()
    const host = document.createElement("div")
    const root = createRoot(host)
    await act(async () =>
      root.render(
        <Provider store={store}>
          <NavigationBackgroundRow />
        </Provider>,
      ),
    )
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
    const file = new File(["photo"], "photo.jpg", { type: "image/jpeg" })
    Object.defineProperty(input, "files", { value: [file] })
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }))
    })
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 3200, 800)
    expect(store.get(visibleBackgroundAtom)?.src).toBe(original.src)
    expect(store.get(navigationBackgroundAtom)).toBeNull()
    expect(host.textContent).toContain("应用")
    const toggle = host.querySelector<HTMLButtonElement>('[role="switch"]')!
    expect(toggle.getAttribute("aria-checked")).toBe("false")
    await act(async () => toggle.click())
    expect(store.get(visibleBackgroundAtom)?.scrolling).toBe(true)
    expect(host.textContent).toContain("滚动速度")
    expect(host.textContent).not.toContain("画面位置")
    await act(async () => toggle.click())
    expect(host.textContent).toContain("画面位置")
    expect(store.get(visibleBackgroundAtom)?.position).toBe(50)
    await act(async () => root.unmount())
    expect(store.get(visibleBackgroundAtom)).toBeNull()
  })

  it("rejects unsupported or oversized files before decoding", async () => {
    await expect(
      prepareBackground(new File(["<svg/>"], "x.svg", { type: "image/svg+xml" })),
    ).rejects.toThrow("JPG")
    const file = new File([], "x.png", { type: "image/png" })
    Object.defineProperty(file, "size", { value: 21 * 1024 * 1024 })
    await expect(prepareBackground(file)).rejects.toThrow("20 MB")
  })

  it("releases the temporary object URL even if decoding fails", async () => {
    const revoke = vi.fn()
    vi.stubGlobal("URL", { createObjectURL: () => "blob:test", revokeObjectURL: revoke })
    vi.stubGlobal(
      "Image",
      class {
        async decode() {
          throw new Error("bad image")
        }
      },
    )
    await expect(
      prepareBackground(new File(["bad"], "x.png", { type: "image/png" })),
    ).rejects.toThrow("无法读取")
    expect(revoke).toHaveBeenCalledWith("blob:test")
  })
})
