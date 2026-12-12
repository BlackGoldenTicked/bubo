/**
 * @purpose Pan one photograph vertically inside the fixed title and navigation strip.
 * @role    Decorative layer beneath the draggable shell and interactive controls.
 * @deps    React layout effects, ResizeObserver and the Web Animations API.
 * @gotcha  Move only the image. The crop, readability mask and drag hit areas stay fixed.
 */

import { useLayoutEffect, useRef } from "react"
import { PAN_SPEED, type NavigationBackground } from "../../lib/navigationBackground"

export function NavigationWallpaper({ background }: { background: NavigationBackground }) {
  const { src, position, strength, scrolling, speed } = background
  const imageRef = useRef<HTMLImageElement>(null)
  const animationRef = useRef<Animation | null>(null)
  const rate = useRef(1)

  useLayoutEffect(() => {
    rate.current = speed / PAN_SPEED.initial
    animationRef.current?.updatePlaybackRate(rate.current)
  }, [speed])

  useLayoutEffect(() => {
    const image = imageRef.current
    const frame = image?.parentElement
    if (!scrolling || !image || !frame) return

    let duration = 0
    function syncVisibility() {
      if (document.hidden) animationRef.current?.pause()
      else animationRef.current?.play()
    }

    const observer = new ResizeObserver(() => {
      const travel = image.getBoundingClientRect().height - frame.getBoundingClientRect().height
      const nextDuration = (Math.max(0, travel) * 1000) / PAN_SPEED.initial
      if (nextDuration === duration) return

      // Keep the direction as well as the position across live window resizes.
      const previous = animationRef.current
      const phase = previous && duration ? (Number(previous.currentTime) / duration) % 2 : 0
      previous?.cancel()
      animationRef.current = null
      duration = nextDuration
      if (!duration) return

      const animation = image.animate(
        [{ transform: "translateY(0px)" }, { transform: `translateY(${-travel}px)` }],
        { duration, direction: "alternate", easing: "linear", iterations: Infinity },
      )
      animation.playbackRate = rate.current
      animation.currentTime = phase * duration
      animationRef.current = animation
      if (document.hidden) animation.pause()
    })
    observer.observe(frame)
    observer.observe(image)
    document.addEventListener("visibilitychange", syncVisibility)
    return () => {
      observer.disconnect()
      document.removeEventListener("visibilitychange", syncVisibility)
      animationRef.current?.cancel()
      animationRef.current = null
    }
  }, [src, scrolling])

  return (
    <div
      aria-hidden="true"
      className="navigation-wallpaper pointer-events-none absolute inset-0 overflow-hidden select-none"
      style={{ opacity: strength / 100 }}
    >
      <img
        ref={imageRef}
        alt=""
        draggable={false}
        className={
          scrolling ? "block h-auto min-h-full w-full object-cover" : "block size-full object-cover"
        }
        src={src}
        style={{ objectPosition: `${position}% ${position}%` }}
      />
    </div>
  )
}
