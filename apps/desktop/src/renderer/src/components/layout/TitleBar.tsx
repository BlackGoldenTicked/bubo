/**
 * @purpose Own the outermost desktop shell and its stable native window drag band.
 * @role    Root DOM boundary that keeps macOS traffic lights above the route UI.
 * @deps    TopNavigation, the local background preference and shared drag-region utilities.
 * @gotcha  Do not put a no-drag region around the route tree: app-region cannot be reliably
 *          restored by a draggable descendant. Mark only concrete interactive controls no-drag.
 */

import type { ReactNode } from "react"
import { useAtomValue } from "jotai"
import { visibleBackgroundAtom } from "@/lib/navigationBackground"
import { TopNavigation } from "./TopNavigation"

interface TitleBarProps {
  children: ReactNode
}

export function TitleBar({ children }: TitleBarProps) {
  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg)]">
      <WindowHeader />
      {children}
    </div>
  )
}

function WindowHeader() {
  const background = useAtomValue(visibleBackgroundAtom)
  return (
    <div
      className="relative shrink-0 bg-[var(--surface)]"
      data-custom-background={background ? "" : undefined}
    >
      {background && (
        <img
          alt=""
          draggable={false}
          className="pointer-events-none absolute inset-0 size-full select-none object-cover"
          src={background.src}
          style={{
            objectPosition: `${background.position}% ${background.position}%`,
            opacity: background.strength / 100,
          }}
        />
      )}
      <div
        data-tauri-drag-region
        data-window-drag-handle
        className="drag-region h-6 shrink-0 relative bg-[var(--surface-1)]"
      />
      <TopNavigation />
    </div>
  )
}
