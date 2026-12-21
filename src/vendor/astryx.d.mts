import type * as ReactNS from 'react'
import type { ReactNode } from 'react'

export const React: typeof ReactNS
export const createElement: typeof ReactNS.createElement
export const Fragment: typeof ReactNS.Fragment
export const useState: typeof ReactNS.useState
export const useEffect: typeof ReactNS.useEffect
export const useMemo: typeof ReactNS.useMemo
export const useCallback: typeof ReactNS.useCallback
export const useRef: typeof ReactNS.useRef
export function createRoot(container: Element | DocumentFragment): {
  render(children: ReactNode): void
  unmount(): void
}

export const neutralTheme: Record<string, unknown>

export function Theme(props: {
  theme: Record<string, unknown>
  mode?: 'system' | 'light' | 'dark'
  children?: ReactNode
}): ReactNode

export function TabList(props: {
  value: string
  onChange: (value: string) => void
  size?: 'sm' | 'md' | 'lg'
  layout?: 'hug' | 'fill'
  hasDivider?: boolean
  role?: string
  children?: ReactNode
}): ReactNode

export function Tab(props: {
  value: string
  label: string
  panelId?: string
  isDisabled?: boolean
}): ReactNode

export function Banner(props: {
  status: 'info' | 'warning' | 'error' | 'success'
  title: ReactNode
  description?: ReactNode
  isDismissable?: boolean
  onDismiss?: () => void
  dismissLabel?: string
  container?: 'card' | 'section'
  actions?: ReactNode
}): ReactNode

export function Card(props: {
  variant?: 'default' | 'transparent' | 'muted'
  padding?: 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6
  width?: number | string
  children?: ReactNode
}): ReactNode

export function Button(props: {
  label: string
  variant?: 'primary' | 'secondary' | 'ghost' | 'destructive'
  size?: 'sm' | 'md' | 'lg'
  icon?: ReactNode
  isIconOnly?: boolean
  tooltip?: string
  isDisabled?: boolean
  isLoading?: boolean
  href?: string
  target?: string
  rel?: string
  onClick?: (e: ReactNS.MouseEvent<HTMLButtonElement>) => void
}): ReactNode

export function IconButton(props: {
  label: string
  icon?: ReactNode
  variant?: 'primary' | 'secondary' | 'ghost'
  size?: 'sm' | 'md' | 'lg'
  isDisabled?: boolean
  onClick?: (e: ReactNS.MouseEvent<HTMLButtonElement>) => void
}): ReactNode

export function Badge(props: {
  label: ReactNode
  variant?: 'neutral' | 'info' | 'success' | 'warning' | 'error' | 'blue' | 'cyan' | 'green' | 'orange' | 'purple'
}): ReactNode

export function Switch(props: {
  label: string
  description?: string
  value: boolean
  labelPosition?: 'start' | 'end'
  labelSpacing?: 'hug' | 'spread'
  width?: number | string
  isDisabled?: boolean
  disabledMessage?: string
  onChange?: (checked: boolean) => void
}): ReactNode

export function Selector(props: {
  label: string
  description?: string
  value?: string
  options: Array<{ value: string; label?: string; description?: ReactNode; disabled?: boolean }>
  size?: 'sm' | 'md' | 'lg'
  width?: number | string
  isDisabled?: boolean
  disabledMessage?: string
  onChange?: (value: string) => void
}): ReactNode

export function TextInput(props: {
  label: string
  isLabelHidden?: boolean
  type?: 'text' | 'search'
  size?: 'sm' | 'md' | 'lg'
  width?: number | string
  value: string
  placeholder?: string
  onChange?: (value: string) => void
}): ReactNode

export function EmptyState(props: {
  title: string
  description?: string
  isCompact?: boolean
  actions?: ReactNode
}): ReactNode

export function Divider(props: { orientation?: 'horizontal' | 'vertical' }): ReactNode

export function VStack(props: {
  gap?: 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6
  padding?: 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6
  paddingInline?: 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6
  paddingBlock?: 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6
  width?: number | string
  align?: 'start' | 'center' | 'end' | 'stretch'
  children?: ReactNode
}): ReactNode

export function HStack(props: {
  gap?: 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6
  width?: number | string
  align?: 'start' | 'center' | 'end' | 'stretch'
  justify?: 'start' | 'center' | 'end' | 'between'
  wrap?: 'wrap' | 'nowrap'
  children?: ReactNode
}): ReactNode

export function Text(props: {
  type?: 'body' | 'large' | 'label' | 'supporting' | 'code' | 'inherit'
  size?: '3xs' | '2xs' | 'xsm' | 'sm' | 'base' | 'lg'
  color?: 'primary' | 'secondary' | 'disabled' | 'accent' | 'inherit'
  weight?: 'normal' | 'medium' | 'semibold' | 'bold'
  display?: 'inline' | 'block'
  maxLines?: number
  children?: ReactNode
}): ReactNode
