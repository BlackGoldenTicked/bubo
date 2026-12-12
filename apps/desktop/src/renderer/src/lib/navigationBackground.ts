/**
 * @purpose Prepare and store the main window's navigation photograph and its optional vertical motion.
 * @role    Renderer-only appearance preference and transient settings preview.
 * @deps    Jotai, Web Storage and the browser image decoder.
 * @gotcha  Persist only a bounded re-encoding. Never retain the original file, its path or metadata.
 */

import { atom } from "jotai"
import { atomWithLazy } from "jotai/utils"

export interface NavigationBackground {
  src: string
  position: number
  strength: number
  scrolling: boolean
  speed: number
}

export const PAN_SPEED = { min: 4, max: 40, initial: 16 } as const

const STORAGE_KEY = "bubo.navigationBackground"
const MAX_URL_LENGTH = 1_500_000
const MAX_FILE_SIZE = 20 * 1024 * 1024
export const BACKGROUND_TYPES = ["image/jpeg", "image/png", "image/webp"]

function readBackground(): NavigationBackground | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")
    if (
      typeof saved?.src === "string" &&
      saved.src.length <= MAX_URL_LENGTH &&
      /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/]+=*$/.test(saved.src) &&
      Number.isFinite(saved.position) &&
      saved.position >= 0 &&
      saved.position <= 100 &&
      Number.isFinite(saved.strength) &&
      saved.strength >= 10 &&
      saved.strength <= 100
    ) {
      // Existing photos predate motion. No stored value except explicit opt-in starts it.
      const speed =
        Number.isFinite(saved.speed) && saved.speed >= PAN_SPEED.min && saved.speed <= PAN_SPEED.max
          ? saved.speed
          : PAN_SPEED.initial
      return { ...saved, scrolling: saved.scrolling === true, speed }
    }
  } catch {
    // Unavailable or malformed preferences must never block startup.
  }
  return null
}

const savedAtom = atomWithLazy(readBackground)
export const backgroundDraftAtom = atom<NavigationBackground | null>(null)
export const visibleBackgroundAtom = atom((get) => get(backgroundDraftAtom) ?? get(savedAtom))

export const navigationBackgroundAtom = atom(
  (get) => get(savedAtom),
  (_get, set, next: NavigationBackground | null) => {
    // Commit to disk first so a quota failure leaves the previous choice intact.
    try {
      if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      else localStorage.removeItem(STORAGE_KEY)
    } catch {
      throw new Error("无法保存顶部背景，请检查本机存储空间后重试。")
    }
    set(savedAtom, next)
    set(backgroundDraftAtom, null)
  },
)

export async function prepareBackground(file: File): Promise<NavigationBackground> {
  if (!BACKGROUND_TYPES.includes(file.type)) throw new Error("请选择 JPG、PNG 或 WebP 图片。")
  if (file.size > MAX_FILE_SIZE) throw new Error("请选择不超过 20 MB 的图片。")
  const image = new Image()
  const url = URL.createObjectURL(file)
  try {
    image.src = url
    await image.decode()
    const { naturalWidth: width, naturalHeight: height } = image
    if (!width || !height) throw new Error()
    const canvas = document.createElement("canvas")
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error()
    // Retain the whole composition for repositioning while bounding the decoded surface.
    const scale = Math.min(
      1,
      3200 / Math.max(width, height),
      Math.sqrt(4_000_000 / (width * height)),
    )
    for (const factor of [1, 0.72, 0.48, 0.32]) {
      canvas.width = Math.max(1, Math.round(width * scale * factor))
      canvas.height = Math.max(1, Math.round(height * scale * factor))
      ctx.imageSmoothingQuality = "high"
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      // WebKit may fall back to PNG for WebP, so use JPEG for opaque photographs.
      const type = file.type === "image/jpeg" ? "image/jpeg" : "image/webp"
      const src = canvas.toDataURL(type, 0.88)
      if (src.startsWith("data:image/") && src.length <= MAX_URL_LENGTH) {
        return { src, position: 50, strength: 80, scrolling: false, speed: PAN_SPEED.initial }
      }
    }
  } catch {
    throw new Error("无法读取这张图片，请换一张试试。")
  } finally {
    URL.revokeObjectURL(url)
  }
  throw new Error("图片压缩后仍然过大，请选择较小的图片。")
}
