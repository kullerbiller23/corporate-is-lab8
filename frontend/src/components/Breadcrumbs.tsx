import { useQuery } from '@tanstack/react-query'
import { Fragment } from 'react'
import { Link } from 'react-router'
import type { Category } from '../api/client'
import { categoriesQuery } from '../api/queries'

type Crumb = Pick<Category, 'name' | 'slug'>

function categoryChain(categories: Category[] | undefined, category: Category): Crumb[] {
  if (!categories) return [category]
  const bySlug = new Map(categories.map((item) => [item.slug, item]))
  const chain: Crumb[] = []
  const visited = new Set<string>()
  let current: Category | undefined = bySlug.get(category.slug) ?? category
  while (current && !visited.has(current.slug)) {
    visited.add(current.slug)
    chain.unshift(current)
    current = current.parent ? bySlug.get(current.parent) : undefined
  }
  return chain.length > 0 ? chain : [category]
}

export default function Breadcrumbs({
  category,
  productName,
}: {
  category: Category
  productName: string
}) {
  const { data: categories } = useQuery(categoriesQuery())
  const chain = categoryChain(categories, category)

  return (
    <nav aria-label="Хлебные крошки" className="breadcrumbs">
      <Link to="/">Главная</Link>
      {chain.map((item) => (
        <Fragment key={item.slug}>
          <span aria-hidden="true">→</span>
          <Link to={`/?category=${encodeURIComponent(item.slug)}`}>{item.name}</Link>
        </Fragment>
      ))}
      <span aria-hidden="true">→</span>
      <span aria-current="page">{productName}</span>
    </nav>
  )
}
