import { screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { categories } from '../test/fixtures'
import { renderRoute } from '../test/render'
import Breadcrumbs from './Breadcrumbs'

test('хлебные крошки строят цепочку родителей из кэша категорий', async () => {
  renderRoute(<Breadcrumbs category={categories[1]} productName="Книга «Чистый код»" />)

  expect(await screen.findByRole('navigation', { name: 'Хлебные крошки' })).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'Книги' })).toHaveAttribute(
    'href',
    '/?category=books',
  )
  expect(screen.getByRole('link', { name: 'Программирование' })).toHaveAttribute(
    'href',
    '/?category=programming',
  )
  expect(screen.getByText('Книга «Чистый код»')).toHaveAttribute('aria-current', 'page')
})
