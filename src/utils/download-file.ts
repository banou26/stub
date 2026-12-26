/** Hand a short-lived file to the browser, then release its object URL after the click is dispatched. */
export const downloadFile = (filename: string, blob: Blob) => {
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  try {
    link.href = url
    link.download = filename
    link.hidden = true
    document.body.append(link)
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1_000)
  }
}
