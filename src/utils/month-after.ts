/** One calendar month after a timestamp, in UTC. Clamp the day to the target month's last day. */
export const monthAfter = (ms: number): number => {
  const date = new Date(ms)
  const day = date.getUTCDate()
  date.setUTCMonth(date.getUTCMonth() + 2, 0)
  date.setUTCDate(Math.min(day, date.getUTCDate()))
  return date.getTime()
}
