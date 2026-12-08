// Phones: every data table collapses into stacked cards (index.css, max-width 600px), and each cell
// shows its column name above the value. This copies each header's text onto the cells below it as
// data-label, for every table on the page, whenever tables appear or change.
function label(root: ParentNode) {
  for (const table of root.querySelectorAll<HTMLTableElement>('table.data')) {
    const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent?.trim() ?? '')
    if (!heads.length) continue
    for (const row of table.querySelectorAll('tbody tr')) {
      ;[...row.children].forEach((cell, i) => {
        const text = heads[i]
        if (text && cell.getAttribute('data-label') !== text) cell.setAttribute('data-label', text)
      })
    }
  }
}

export function watchTableLabels(root: HTMLElement = document.body) {
  let queued = false
  const run = () => {
    queued = false
    label(root)
  }
  run()
  const observer = new MutationObserver(() => {
    if (!queued) {
      queued = true
      requestAnimationFrame(run)
    }
  })
  observer.observe(root, { childList: true, subtree: true })
  return () => observer.disconnect()
}
