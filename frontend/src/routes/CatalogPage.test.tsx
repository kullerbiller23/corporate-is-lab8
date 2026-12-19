import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { makePage, makeProduct } from '../test/fixtures'
import { server } from '../test/server'
import { renderRoute } from '../test/render'
import CatalogPage from './CatalogPage'

test('показывает товары и их количество', async () => {
  renderRoute(<CatalogPage />)
  expect(await screen.findByText('Книга «Канбан»')).toBeInTheDocument()
  expect(screen.getByText('Найдено: 2')).toBeInTheDocument()
  expect(screen.getByText('1 290 ₽')).toBeInTheDocument()
})

test('передаёт фильтры из адреса в запрос к API', async () => {
  let requested = ''
  server.use(
    http.get('*/api/catalog/products/', ({ request }) => {
      requested = new URL(request.url).search
      return HttpResponse.json({ count: 0, next: null, previous: null, results: [] })
    }),
  )
  renderRoute(<CatalogPage />, '/?category=books&ordering=-price&in_stock=true')
  expect(await screen.findByText(/Ничего не найдено/)).toBeInTheDocument()
  expect(new URLSearchParams(requested).get('category')).toBe('books')
  expect(new URLSearchParams(requested).get('ordering')).toBe('-price')
})

test('сортировка меняет адрес и сбрасывает страницу', async () => {
  renderRoute(<CatalogPage />, '/?page=2')
  await screen.findByText('Книга «Канбан»')
  await userEvent.selectOptions(screen.getByLabelText('Сортировка'), '-price')
  expect(screen.getByTestId('location')).toHaveTextContent('/?ordering=-price')
})

test('при ошибке сервера показывает сообщение и кнопку повтора', async () => {
  server.use(
    http.get('*/api/catalog/products/', () =>
      HttpResponse.json({ detail: 'Сервис недоступен' }, { status: 503 }),
    ),
  )
  renderRoute(<CatalogPage />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Сервис недоступен')
  expect(screen.getByRole('button', { name: 'Повторить' })).toBeInTheDocument()
})

test('при пустом результате показывает подсказку и ведёт на найденный товар', async () => {
  server.use(
    http.get('*/api/catalog/products/', () =>
      HttpResponse.json({ count: 0, next: null, previous: null, results: [] }),
    ),
    http.get('*/api/catalog/suggest/', ({ request }) => {
      expect(new URL(request.url).searchParams.get('q')).toBe('канбон')
      return HttpResponse.json({ suggestion: 'Книга «Канбан»', slug: 'bk-007' })
    }),
  )
  renderRoute(<CatalogPage />, '/?q=канбон')

  expect(await screen.findByText(/Ничего не найдено/)).toBeInTheDocument()
  const link = await screen.findByRole('link', { name: 'Книга «Канбан»' })
  expect(link).toHaveAttribute('href', '/products/bk-007')
  expect(screen.getByText(/Возможно, вы искали/)).toBeInTheDocument()
})

test('текстовые фильтры цены отправляют один запрос после задержки 300 мс', async () => {
  let requested: string[] = []
  server.use(
    http.get('*/api/catalog/products/', ({ request }) => {
      requested.push(new URL(request.url).search)
      return HttpResponse.json(makePage([makeProduct()]))
    }),
  )
  renderRoute(<CatalogPage />)
  await screen.findByText('Книга «Чистый код»')
  requested = []
  const input = screen.getByLabelText('Цена от')
  fireEvent.change(input, { target: { value: '1' } })
  fireEvent.change(input, { target: { value: '10' } })
  fireEvent.change(input, { target: { value: '1000' } })

  expect(requested).toHaveLength(0)
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150))
  })
  expect(requested).toHaveLength(0)
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 250))
  })

  expect(requested).toHaveLength(1)
  expect(new URLSearchParams(requested[0]).get('price_min')).toBe('1000')
  expect(screen.getByTestId('location')).toHaveTextContent('/?price_min=1000')
})
