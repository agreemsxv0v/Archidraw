import type { Component } from './icons'

export default function Glyph({ icon, color }: Pick<Component, 'icon' | 'color'>) {
  if ('path' in icon) {
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="22" height="22" fill={color} aria-hidden="true">
        <path d={icon.path} />
      </svg>
    )
  }
  const Icon = icon
  return <Icon size={22} strokeWidth={1.75} color={color} aria-hidden="true" />
}
