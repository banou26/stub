# AniList's relations, for the Relation graph

Asked signed out on 2026-12-13 of `https://graphql.anilist.co`, with a plain client and no cookie. Each file is the
answer the extractor's `GetMedia` gets for one work, cut to its relations: the work, the works it names, and the
works each of those names.

Most of that day's answers were batches of up to 50 works, each with its own relations
(`Page(perPage: 50) { media(id_in: $ids) { ... relations { edges { relationType(version: 2) node { ... } } } } }`).
A file marked "batches" is put together from them in `GetMedia`'s shape, each work's relations in AniList's order.
Nine works were also asked with `GetMedia` itself, and the graph built of each of those answers had the same works
and arrows as the one built of the batches.

## The trimming

- Every work is cut to its `id`, `format`, `startDate` and one title: `english`, or `romaji` where AniList names none
  in English. Every kept value is as AniList sent it.
- No relation is removed, the ones the graph never follows (`CHARACTER`, `OTHER`) included, and each `relationType`
  is as AniList sent it.

| File | Work | Asked with | Relations it names | Relations those works name |
| --- | --- | --- | --- | --- |
| `fullmetal-alchemist-121.json` | Fullmetal Alchemist, the 2003 series (121) | batches | 6 | 19 |
| `made-in-abyss-97986.json` | Made in Abyss, the first season (97986) | batches | 4 | 20 |
| `20th-century-boys-30003.json` | 20th Century Boys, a manga (30003) | `GetMedia` | 4 | 4 |
| `haikyu-20464.json` | Haikyu, the first season (20464) | batches | 7 | 39 |
