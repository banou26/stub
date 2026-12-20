/** A catalogue GET or POST. The worker and the embedded player supply their own transport. */
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>
