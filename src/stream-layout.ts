// Maximize the visible size of a 16:9 picture without cropping or scrolling.
export function streamLayout(count: number, width: number, height: number) {
  let best = { columns: 1, rows: Math.max(1, count) }
  let largest = 0
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns)
    const w = (width - (columns - 1) * 8) / columns
    const h = (height - (rows - 1) * 8) / rows
    const size = Math.min(w, h * 16 / 9)
    if (size > largest) {
      best = { columns, rows }
      largest = size
    }
  }
  return best
}
