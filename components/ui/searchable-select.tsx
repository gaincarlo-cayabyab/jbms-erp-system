'use client'

import { useState, useRef, useEffect, useMemo, useCallback, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Search, ChevronDown, Check, X } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface SearchableSelectOption {
  value: string
  label: string
  sublabel?: string
  searchText?: string
  badge?: string
}

interface SearchableSelectProps {
  value: string
  onChange: (value: string) => void
  options: SearchableSelectOption[]
  placeholder?: string
  searchPlaceholder?: string
  emptyOptionLabel?: string
  emptyOptionValue?: string
  leadingIcon?: ReactNode
  required?: boolean
  disabled?: boolean
  maxVisible?: number
  className?: string
  buttonClassName?: string
  compact?: boolean
}

export default function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = 'Select an option…',
  searchPlaceholder = 'Type to search…',
  emptyOptionLabel,
  emptyOptionValue = '',
  leadingIcon,
  required = false,
  disabled = false,
  maxVisible = 15,
  className,
  buttonClassName,
  compact = false,
}: SearchableSelectProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlightedIdx, setHighlightedIdx] = useState(0)
  const [coords, setCoords] = useState<{
    top: number
    left: number
    width: number
    openUpward: boolean
  } | null>(null)

  const containerRef = useRef<HTMLDivElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  )

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    const tokens = q.split(/\s+/).filter(Boolean)
    return options.filter((opt) => {
      const haystack = `${opt.label} ${opt.sublabel || ''} ${opt.searchText || ''}`.toLowerCase()
      return tokens.every((t) => haystack.includes(t))
    })
  }, [options, query])

  const visibleLimit = query.trim() ? Math.max(maxVisible, 25) : maxVisible
  const visibleOptions = useMemo(
    () => filteredOptions.slice(0, visibleLimit),
    [filteredOptions, visibleLimit]
  )

  const updatePosition = useCallback(() => {
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const spaceBelow = window.innerHeight - rect.bottom
    const spaceAbove = rect.top
    const openUpward = spaceBelow < 280 && spaceAbove > spaceBelow
    const width = Math.max(rect.width, 250)
    const maxLeft = Math.max(8, window.innerWidth - width - 8)
    const left = Math.min(rect.left, maxLeft)
    setCoords({
      top: openUpward ? rect.top - 6 : rect.bottom + 6,
      left,
      width,
      openUpward,
    })
  }, [])

  useEffect(() => {
    setHighlightedIdx(0)
  }, [query, isOpen])

  useEffect(() => {
    if (!isOpen) {
      setQuery('')
      setCoords(null)
      return
    }
    updatePosition()
    const focusId = window.setTimeout(() => {
      searchInputRef.current?.focus()
    }, 10)
    const onScrollOrResize = () => updatePosition()
    window.addEventListener('resize', onScrollOrResize)
    window.addEventListener('scroll', onScrollOrResize, true)
    return () => {
      window.clearTimeout(focusId)
      window.removeEventListener('resize', onScrollOrResize)
      window.removeEventListener('scroll', onScrollOrResize, true)
    }
  }, [isOpen, updatePosition])

  useEffect(() => {
    if (!isOpen) return
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!dropdownRef.current || !dropdownRef.current.contains(target))
      ) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [isOpen])

  const handleSelect = (val: string) => {
    onChange(val)
    setIsOpen(false)
    setQuery('')
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      setIsOpen(false)
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlightedIdx((prev) => Math.min(prev + 1, Math.max(0, visibleOptions.length - 1)))
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlightedIdx((prev) => Math.max(prev - 1, 0))
      return
    }
    if (e.key === 'Enter' && visibleOptions[highlightedIdx]) {
      e.preventDefault()
      handleSelect(visibleOptions[highlightedIdx].value)
    }
  }

  const displayText = selectedOption
    ? selectedOption.label
    : emptyOptionLabel && value === emptyOptionValue
    ? emptyOptionLabel
    : placeholder

  const isPlaceholderShown = !selectedOption && !(emptyOptionLabel && value === emptyOptionValue)

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      {required && (
        <input
          type="text"
          tabIndex={-1}
          required
          value={value}
          onChange={() => {}}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0"
        />
      )}

      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen((prev) => !prev)}
        className={cn(
          'w-full flex items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white text-left transition',
          'hover:border-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs sm:text-sm',
          buttonClassName
        )}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {leadingIcon && <span className="shrink-0 text-slate-400">{leadingIcon}</span>}
          <span
            className={cn(
              'truncate font-medium',
              isPlaceholderShown ? 'text-slate-400' : 'text-slate-900'
            )}
          >
            {displayText}
          </span>
        </span>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150',
            isOpen && 'rotate-180 text-indigo-600'
          )}
        />
      </button>

      {isOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={dropdownRef}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleKeyDown}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              transform: coords.openUpward ? 'translateY(-100%)' : undefined,
              zIndex: 9999,
            }}
            className="rounded-2xl border border-slate-200 bg-white shadow-2xl ring-1 ring-slate-900/5 overflow-hidden animate-in fade-in zoom-in-95 duration-100"
          >
            {/* Sticky Light Search Box */}
            <div className="p-2 border-b border-slate-100 bg-slate-50 flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5 text-slate-400 ml-1 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent px-1.5 py-1 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="rounded-md p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                  title="Clear search"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Capped DOM List (zero lag on large datasets) */}
            <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5 bg-white">
              {emptyOptionLabel !== undefined && !query.trim() && (
                <button
                  type="button"
                  onClick={() => handleSelect(emptyOptionValue)}
                  className={cn(
                    'w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition',
                    value === emptyOptionValue
                      ? 'bg-indigo-50 text-indigo-800 font-bold'
                      : 'text-slate-600 hover:bg-slate-50 font-medium'
                  )}
                >
                  <span className="truncate">{emptyOptionLabel}</span>
                  {value === emptyOptionValue && <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600" />}
                </button>
              )}

              {visibleOptions.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-slate-400">
                  No matches found for &ldquo;{query}&rdquo;
                </div>
              ) : (
                visibleOptions.map((opt, idx) => {
                  const isSelected = opt.value === value
                  const isActive = idx === highlightedIdx
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      onClick={() => handleSelect(opt.value)}
                      className={cn(
                        'w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition',
                        isSelected
                          ? 'bg-indigo-50 text-indigo-900 font-bold'
                          : isActive
                          ? 'bg-slate-100 text-slate-900'
                          : 'text-slate-700 hover:bg-slate-50'
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-semibold">{opt.label}</span>
                          {opt.badge && (
                            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                              {opt.badge}
                            </span>
                          )}
                        </div>
                        {opt.sublabel && (
                          <p className="truncate text-[10px] text-slate-500 mt-0.5">{opt.sublabel}</p>
                        )}
                      </div>
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600" />}
                    </button>
                  )
                })
              )}
            </div>

            {/* Count Indicator Footer */}
            {filteredOptions.length > visibleLimit && (
              <div className="border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] font-medium text-slate-500 flex items-center justify-between">
                <span>Showing top {visibleLimit} of {filteredOptions.length.toLocaleString()}</span>
                <span className="text-indigo-600 font-semibold">Type to narrow</span>
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  )
}
