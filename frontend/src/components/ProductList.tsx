import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { productsQuery } from '../api/queries'
import { formatPrice } from '../lib/format'

export default function ProductList({ category }: { category: string }) {
  const { data, isPending, isError, refetch } = useQuery(productsQuery({ category }))
  if (isPending) return <p className="muted">Загрузка…</p>
  if (isError) return <button onClick={() => void refetch()}>Повторить</button>
  const totalKopecks = data.results.reduce(
    (sum, product) => sum + Math.round(Number(product.price) * 100),
    0,
  )
  return (
    <>
      <p>Итого по странице: {formatPrice((totalKopecks / 100).toFixed(2))}</p>
      <ul>
        {data.results.map((product) => (
          <li key={product.id}>
            <Link to={`/products/${product.slug}`}>{product.name}</Link> —{' '}
            {formatPrice(product.price)}
          </li>
        ))}
      </ul>
    </>
  )
}
