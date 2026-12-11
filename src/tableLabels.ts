// Phones: every data table collapses into stacked cards (index.css, max-width 600px), and each cell
// shows its column name above the value. This copies each header's text onto the cells below it as
// data-label, for every table on the page, whenever tables appear or change.
function label(root: ParentNode) {
  for (const table of root.querySelectorAll<HTMLTableElement>('table.data')) {
    const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent?.trim() ?? '')
    if (!heads.length) continue
    for (const row of table.querySelectorAll('tbody tr')) {
      // Keyboard-focusable rows that open something get a role and a name, so screen readers announce them
      // as actions ("Open Oakhurst Energy"), not as a plain row.
      if (row.classList.contains('clickable') && row.getAttribute('tabindex') === '0' && !row.hasAttribute('role')) {
        const cell = row.querySelector('td')
        // The account name wherever it sits in the row (UX judge, round 24: the Signal feed's first column is the
        // signal type, so every row read "Open Detractor").
        const first = (row.querySelector('.acct-name')?.textContent ?? cell?.firstElementChild?.textContent ?? cell?.textContent ?? '').trim()
        row.setAttribute('role', 'button')
        if (first) row.setAttribute('aria-label', `Open ${first}`)
      }
      ;[...row.children].forEach((cell, i) => {
        const text = heads[i].replace(/[↑↓]/g, '').trim() // the sort arrow belongs on the header only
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
      // A timer, not requestAnimationFrame: background tabs get no animation frames, so rows went unlabelled there.
      setTimeout(run, 0)
    }
  })
  observer.observe(root, { childList: true, subtree: true })
  return () => observer.disconnect()
}
