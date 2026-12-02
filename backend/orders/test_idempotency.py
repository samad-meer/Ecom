"""
A write sent twice with the same Idempotency-Key must only happen once.

The phone app sends orders, deliveries and payments again when it cannot tell
whether the first copy arrived (see core/idempotency.py).
"""

from datetime import timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from orders.models import IdempotencyRecord, Order
from products.models import Category, Product

URL = '/api/orders/admin/'


def bearer(user):
    return f'Bearer {RefreshToken.for_user(user).access_token}'


class IdempotencyMiddlewareTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user(
            username='idem_admin', password='AdminPass1!', is_staff=True,
        )
        self.admin.profile.user_type = 'admin'
        self.admin.profile.save()

        self.other_admin = User.objects.create_user(
            username='idem_admin2', password='AdminPass1!', is_staff=True,
        )
        self.other_admin.profile.user_type = 'admin'
        self.other_admin.profile.save()

        category = Category.objects.create(name='Water', slug='water')
        self.product = Product.objects.create(
            category=category, name='19L Refill', description='Pure water',
            price=Decimal('180.00'), is_active=True,
        )
        self.payload = {
            'guest_name': 'Walk-in',
            'guest_phone': '03001234567',
            'shipping_address': '12 Main Road',
            'payment_method': 'COD',
            'items': [{'product_id': self.product.id, 'quantity': 2}],
        }

    def post(self, key=None, user=None, payload=None):
        headers = {'HTTP_AUTHORIZATION': bearer(user or self.admin)}
        if key:
            headers['HTTP_IDEMPOTENCY_KEY'] = key
        return self.client.post(URL, payload or self.payload, format='json', **headers)

    def test_same_key_twice_creates_one_order_and_replays_the_answer(self):
        first = self.post(key='phone-write-0001')
        self.assertEqual(first.status_code, 201, first.content)

        second = self.post(key='phone-write-0001')
        self.assertEqual(second.status_code, 201)
        self.assertEqual(second['Idempotent-Replayed'], 'true')
        self.assertEqual(second.json()['id'], first.json()['id'])
        self.assertEqual(Order.objects.count(), 1)

    def test_requests_without_a_key_are_untouched(self):
        self.assertEqual(self.post().status_code, 201)
        self.assertEqual(self.post().status_code, 201)
        self.assertEqual(Order.objects.count(), 2)
        self.assertFalse(IdempotencyRecord.objects.exists())

    def test_different_keys_are_different_writes(self):
        self.post(key='phone-write-0001')
        self.post(key='phone-write-0002')
        self.assertEqual(Order.objects.count(), 2)

    def test_a_refused_write_is_forgotten_so_it_can_be_sent_again(self):
        bad = dict(self.payload, shipping_address='')
        refused = self.post(key='phone-write-0003', payload=bad)
        self.assertEqual(refused.status_code, 400)
        self.assertFalse(IdempotencyRecord.objects.filter(key='phone-write-0003').exists())

        accepted = self.post(key='phone-write-0003')
        self.assertEqual(accepted.status_code, 201)
        self.assertEqual(Order.objects.count(), 1)

    def test_key_cannot_be_reused_by_another_user(self):
        self.post(key='phone-write-0004')
        other = self.post(key='phone-write-0004', user=self.other_admin)
        self.assertEqual(other.status_code, 422)
        self.assertEqual(Order.objects.count(), 1)

    def test_a_copy_still_running_answers_409(self):
        IdempotencyRecord.objects.create(
            key='phone-write-0005', user=self.admin, method='POST', path=URL,
        )
        response = self.post(key='phone-write-0005')
        self.assertEqual(response.status_code, 409)
        self.assertEqual(Order.objects.count(), 0)

    def test_a_copy_that_died_long_ago_no_longer_blocks_the_key(self):
        record = IdempotencyRecord.objects.create(
            key='phone-write-0006', user=self.admin, method='POST', path=URL,
        )
        IdempotencyRecord.objects.filter(pk=record.pk).update(
            created_at=timezone.now() - timedelta(minutes=30),
        )
        response = self.post(key='phone-write-0006')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(Order.objects.count(), 1)

    def test_malformed_key_is_rejected(self):
        response = self.post(key='bad key!')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(Order.objects.count(), 0)

    def test_without_a_valid_login_the_key_is_not_recorded(self):
        response = self.client.post(
            URL, self.payload, format='json', HTTP_IDEMPOTENCY_KEY='phone-write-0007',
        )
        self.assertEqual(response.status_code, 401)
        self.assertFalse(IdempotencyRecord.objects.exists())
