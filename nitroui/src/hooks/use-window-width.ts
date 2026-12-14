import { useEffect, useState } from 'react'
import { useRootContext } from 'nitro-ui-renderer'

/** Root-view width in points (nitro-ui-renderer has no useWindowDimensions). */
export function useWindowWidth(): number {
  const controller = useRootContext()
  const [width, setWidth] = useState<number>(() => {
    try {
      return controller.view.getFrame().width
    } catch {
      return 0
    }
  })
  useEffect(() => {
    const initial = controller.view.getFrame().width
    if (initial > 0) setWidth(initial)
    const subscription = controller.addOnSizeChangedListener((size) => setWidth(size.width))
    return () => subscription.remove()
  }, [controller])
  return width
}
