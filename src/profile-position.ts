export function profilePosition(anchor: Pick<DOMRect, 'left'|'right'|'top'>, width: number, height: number, viewportWidth: number, viewportHeight: number) {
  const gap = 10
  const right = anchor.right + gap
  const left = right + width + gap <= viewportWidth ? right : anchor.left - gap - width
  return {
    left: Math.max(gap, Math.min(left, viewportWidth - width - gap)),
    top: Math.max(gap, Math.min(anchor.top - 8, viewportHeight - height - gap)),
  }
}
