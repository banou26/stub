/**
 * Group a whole reading list or tracker import by shared ids. A later item can bridge two
 * existing groups. Keep the order of each group's last appearance without rescanning the
 * entire list for every item.
 */
export const joinOnIds = <T>(members: readonly T[], idsOf: (member: T) => readonly string[]) => {
  type Group = { ids: string[], members: T[], last: number }
  const groups = new Set<Group>()
  const byId = new Map<string, Group>()
  for (const [last, member] of members.entries()) {
    const ids = idsOf(member)
    const joined = [...new Set(ids.flatMap(id => byId.get(id) ?? []))].sort((a, b) => a.last - b.last)
    const group = joined[0] ?? { ids: [], members: [], last }
    for (const other of joined) {
      groups.delete(other)
      if (other === group) continue
      group.members.push(...other.members)
      for (const id of other.ids) {
        group.ids.push(id)
        byId.set(id, group)
      }
    }
    for (const id of ids) {
      if (byId.has(id)) continue
      group.ids.push(id)
      byId.set(id, group)
    }
    group.last = last
    group.members.push(member)
    groups.add(group)
  }
  return [...groups].map(({ ids, members }) => ({ ids, members }))
}
