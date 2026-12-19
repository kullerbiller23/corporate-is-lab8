import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { orderingOptions } from '../lib/catalogParams'

const INPUT_DELAY = 300
type TextField = 'q' | 'price_min' | 'price_max'

export default function Filters() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [values, setValues] = useState<Record<TextField, string>>(() => ({
    q: searchParams.get('q') ?? '',
    price_min: searchParams.get('price_min') ?? '',
    price_max: searchParams.get('price_max') ?? '',
  }))
  const timers = useRef<Partial<Record<TextField, number>>>({})

  useEffect(
    () => () => {
      for (const timer of Object.values(timers.current)) window.clearTimeout(timer)
    },
    [],
  )

  function update(name: string, value: string) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value) next.set(name, value)
        else next.delete(name)
        next.delete('page')
        return next
      },
      { replace: name === 'q' },
    )
  }

  function scheduleUpdate(name: TextField, value: string) {
    setValues((prev) => ({ ...prev, [name]: value }))
    window.clearTimeout(timers.current[name])
    timers.current[name] = window.setTimeout(() => update(name, value.trim()), INPUT_DELAY)
  }

  return (
    <form className="filters" role="search" onSubmit={(e) => e.preventDefault()}>
      <label>
        Поиск
        <input
          type="search"
          value={values.q}
          onChange={(e) => scheduleUpdate('q', e.target.value)}
        />
      </label>
      <label>
        Цена от
        <input
          type="number"
          min={0}
          value={values.price_min}
          onChange={(e) => scheduleUpdate('price_min', e.target.value)}
        />
      </label>
      <label>
        до
        <input
          type="number"
          min={0}
          value={values.price_max}
          onChange={(e) => scheduleUpdate('price_max', e.target.value)}
        />
      </label>
      <label className="inline">
        <input
          type="checkbox"
          checked={searchParams.get('in_stock') === 'true'}
          onChange={(e) => update('in_stock', e.target.checked ? 'true' : '')}
        />
        В наличии
      </label>
      <label className="inline">
        <input
          type="checkbox"
          checked={searchParams.get('on_sale') === 'true'}
          onChange={(e) => update('on_sale', e.target.checked ? 'true' : '')}
        />
        Со скидкой
      </label>
      <label>
        Сортировка
        <select
          value={searchParams.get('ordering') ?? ''}
          onChange={(e) => update('ordering', e.target.value)}
        >
          {orderingOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </form>
  )
}
