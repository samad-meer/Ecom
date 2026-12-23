"""
Filters on the receivables list and the statement — the ways the office finds
who to chase: by name, by address, by area, by how much and how long.
"""

from datetime import timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import CustomerAddress, UserProfile

from . import service
from .models import LedgerEntry
from .tests import LedgerTestMixin


class ReceivableFilterTests(LedgerTestMixin, TestCase):

    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        # Staff are not customers; left at the default they would be listed.
        UserProfile.objects.filter(user=self.admin).update(user_type='admin')

        # cust1: Ali, owes 1000, Johar Town, holds 3 bottles, paid long ago.
        self.customer.first_name, self.customer.last_name = 'Ali', 'Raza'
        self.customer.save()
        UserProfile.objects.filter(user=self.customer).update(
            user_type='customer', phone_number='03001234567',
            address='House 12, Block C, Johar Town', area='Johar Town',
            customer_code='00011',
        )
        service.post_entry(
            customer=self.customer, entry_type=LedgerEntry.ORDER_CHARGE,
            amount=-1500, bottles_out=3,
        )
        service.record_payment(
            customer=self.customer, amount=500,
            entry_date=timezone.localdate() - timedelta(days=40),
        )

        # cust2: Bilal, in credit 200, Wapda Town only on a saved address.
        self.other.first_name = 'Bilal'
        self.other.save()
        UserProfile.objects.filter(user=self.other).update(
            user_type='customer', phone_number='03119876543', address='',
            customer_code='00022',
        )
        CustomerAddress.objects.create(
            user=self.other, house_number='7', block='F', area='Wapda Town',
            address='House 7, Block F, Wapda Town',
        )
        service.record_payment(customer=self.other, amount=200)

        # cust3: Zara, settled, never paid, no bottles.
        self.third = User.objects.create_user(username='cust3', password='Pass1234!', first_name='Zara')
        UserProfile.objects.filter(user=self.third).update(
            user_type='customer', address='Model Town', area='Model Town',
        )

    def ids(self, query=''):
        res = self.client.get(f'/api/ledger/customers/{query}')
        self.assertEqual(res.status_code, 200, res.data)
        return [r['id'] for r in res.data['results']]

    def test_customer_search_matches_name_phone_and_code_not_address(self):
        self.assertEqual(self.ids('?customer=ali'), [self.customer.pk])
        self.assertEqual(self.ids('?customer=0311'), [self.other.pk])
        self.assertEqual(self.ids('?customer=00022'), [self.other.pk])
        self.assertEqual(self.ids('?customer=johar'), [])

    def test_address_search_reads_profile_and_saved_addresses(self):
        self.assertEqual(self.ids('?address=block c'), [self.customer.pk])
        # Only on a saved address, never on the profile.
        self.assertEqual(self.ids('?address=wapda'), [self.other.pk])

    def test_customer_with_two_matching_addresses_is_listed_once(self):
        CustomerAddress.objects.create(user=self.other, area='Wapda Town', address='Shop, Wapda Town')
        self.assertEqual(self.ids('?address=wapda'), [self.other.pk])

    def test_area_is_an_exact_match(self):
        self.assertEqual(self.ids('?area=johar town'), [self.customer.pk])
        self.assertEqual(self.ids('?area=Wapda Town'), [self.other.pk])
        self.assertEqual(self.ids('?area=Johar'), [])

    def test_status_filters(self):
        self.assertEqual(self.ids('?status=owing'), [self.customer.pk])
        self.assertEqual(self.ids('?status=credit'), [self.other.pk])
        self.assertEqual(self.ids('?status=settled'), [self.third.pk])
        self.assertEqual(len(self.ids('?status=all')), 3)

    def test_only_owing_still_works_for_installed_builds(self):
        self.assertEqual(self.ids('?only_owing=true'), [self.customer.pk])

    def test_balance_range(self):
        self.assertEqual(self.ids('?min_balance=500'), [self.customer.pk])
        self.assertEqual(self.ids('?min_balance=1001'), [])
        self.assertEqual(sorted(self.ids('?max_balance=0')), sorted([self.other.pk, self.third.pk]))

    def test_bottles_held(self):
        self.assertEqual(self.ids('?bottles=held'), [self.customer.pk])
        self.assertNotIn(self.customer.pk, self.ids('?bottles=none'))

    def test_no_payment_in_days_includes_never_paid(self):
        found = self.ids('?no_payment_days=30')
        self.assertIn(self.customer.pk, found)   # paid 40 days ago
        self.assertIn(self.third.pk, found)      # never paid
        self.assertNotIn(self.other.pk, found)   # paid today

    def test_filters_combine(self):
        self.assertEqual(self.ids('?status=owing&area=Wapda Town'), [])
        self.assertEqual(self.ids('?status=owing&address=johar&bottles=held'), [self.customer.pk])

    def test_sorts(self):
        self.assertEqual(self.ids('?sort=name'), [self.customer.pk, self.other.pk, self.third.pk])
        self.assertEqual(self.ids('?sort=balance_asc')[0], self.other.pk)
        # Never paid first, then the longest wait.
        self.assertEqual(self.ids('?sort=last_payment')[:2], [self.third.pk, self.customer.pk])

    def test_summary_totals_every_match(self):
        res = self.client.get('/api/ledger/customers/?status=all&limit=1')
        self.assertEqual(len(res.data['results']), 1)
        summary = res.data['summary']
        self.assertEqual(Decimal(summary['total_owed']), Decimal('1000'))
        self.assertEqual(Decimal(summary['total_credit']), Decimal('200'))
        self.assertEqual(summary['owing_count'], 1)
        self.assertEqual(summary['credit_count'], 1)

    def test_rows_carry_area(self):
        res = self.client.get('/api/ledger/customers/?customer=ali')
        self.assertEqual(res.data['results'][0]['area'], 'Johar Town')

    def test_junk_numbers_are_ignored(self):
        self.assertEqual(len(self.ids('?min_balance=abc&no_payment_days=-3&sort=zzz')), 3)


class StatementKindFilterTests(LedgerTestMixin, TestCase):

    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        service.post_entry(customer=self.customer, entry_type=LedgerEntry.ORDER_CHARGE, amount=-900)
        service.record_payment(customer=self.customer, amount=300)

    def test_charges_only(self):
        res = self.client.get(f'/api/ledger/customers/{self.customer.pk}/statement/?kind=charges')
        self.assertEqual([Decimal(r['amount']) for r in res.data['results']], [Decimal('-900')])
        # The account's balance does not change with what is displayed.
        self.assertEqual(Decimal(res.data['closing_balance']), Decimal('600'))

    def test_payments_only(self):
        res = self.client.get(f'/api/ledger/customers/{self.customer.pk}/statement/?kind=payments')
        self.assertEqual([Decimal(r['amount']) for r in res.data['results']], [Decimal('300')])

    def test_pdf_accepts_the_same_filter(self):
        res = self.client.get(f'/api/ledger/customers/{self.customer.pk}/statement.pdf?kind=payments')
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.content.startswith(b'%PDF'))
