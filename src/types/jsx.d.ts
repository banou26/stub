import type { ComponentType, JSX as PreactJSX } from 'preact'

// @emotion/react's JSX namespace (our jsxImportSource) reads Preact's two-argument FunctionComponent as
// React 18 and so builds on the GLOBAL `JSX`, which only @types/react 18 declares. Missing, it resolves
// under a @ts-ignore to `any`, and no prop on any element or component is checked.
declare global {
  export import JSX = PreactJSX
}

// Emotion checks this React type to decide whether a function can be used in JSX.
// Preact's compatibility layer omits it. Keep Preact's original component return type.
declare module 'react' {
  export type JSXElementConstructor<P> = ComponentType<P>
}
