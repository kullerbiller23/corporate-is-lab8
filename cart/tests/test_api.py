from decimal import Decimal

from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from catalog.models import Category, Product

User = get_user_model()


class CartApiStockLimitTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        category = Category.objects.create(name="Книги", slug="api-books")
        cls.product = Product.objects.create(
            category=category,
            name="Книга API",
            slug="api-book",
            sku="API-BK-1",
            price=Decimal("1000"),
            stock=3,
        )
        cls.buyer = User.objects.create_user("api_stock_buyer", password="pass12345")

    def test_patch_quantity_more_than_stock_is_limited(self):
        self.client.force_authenticate(self.buyer)
        response = self.client.post("/api/cart/items/", {"product": self.product.pk, "quantity": 1})
        self.assertEqual(response.status_code, 200)

        response = self.client.patch(
            f"/api/cart/items/{self.product.pk}/", {"quantity": 999}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 3)
        self.assertEqual(response.data["items"][0]["quantity"], 3)
        self.assertEqual(response.data["total"], "3000.00")

        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 3)
