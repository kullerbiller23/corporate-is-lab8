import { screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { makePage, makeProduct } from '../test/fixtures'
import { renderRoute } from '../test/render'
import { server } from '../test/server'
import ProductList from './ProductList'

test('ProductList показывает товары категории и сумму по странице', async () => {
  let requestedCategory = ''
  server.use(
    http.get('*/api/catalog/products/', ({ request }) => {
      requestedCategory = new URL(request.url).searchParams.get('category') ?? ''
      return HttpResponse.json(
        makePage([
          makeProduct(),
          makeProduct({ id: 2, name: 'Книга «Канбан»', slug: 'bk-007', price: '1190.00' }),
        ]),
      )
    }),
  )

  renderRoute(<ProductList category="books" />)

  expect(await screen.findByRole('link', { name: 'Книга «Чистый код»' })).toHaveAttribute(
    'href',
    '/products/bk-001',
  )
  expect(screen.getByRole('link', { name: 'Книга «Канбан»' })).toHaveAttribute(
    'href',
    '/products/bk-007',
  )
  expect(screen.getByText(/Итого по странице/)).toHaveTextContent(
    /Итого по странице:\s*2\s*480\s*₽/,
  )
  expect(requestedCategory).toBe('books')
})
