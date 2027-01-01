import { createContext } from 'preact'
import type { Face } from './card-motion'

export const MotionCards = createContext<WeakMap<HTMLElement, (face: Face | null) => void> | null>(null)
