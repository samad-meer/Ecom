"""Dynamic receipt permissions and order receipt PDF endpoint tests."""

from decimal import Decimal

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from activities.models import ActivityLog
from ledger import service as ledger_service
from ledger.pdf import render_order_receipt
from orders.models import DeliverySettings, Order, OrderItem
from products.models import Category, Product


class ReceiptPermissionsAndPDFTests(TestCase):
    def setUp(self):
        self.client = APIClient()

        self.admin = User.objects.create_user(
            username='rcpt_admin', password='AdminPass1!', is_staff=True,
        )
        self.admin.profile.user_type = 'admin'
        self.admin.profile.save()

        self.customer = User.objects.create_user(
            username='rcpt_cust', password='CustPass1!',
            first_name='Hiba', last_name='Khan',
        )
        self.customer.profile.user_type = 'customer'
        self.customer.profile.phone_number = '03001234567'
        self.customer.profile.save()

        self.rider = User.objects.create_user(
            username='rcpt_rider', password='RiderPass1!',
            first_name='Ali', last_name='Rider',
        )
        self.rider.profile.user_type = 'delivery_boy'
        self.rider.profile.is_rider = True
        self.rider.profile.save()

        self.other_rider = User.objects.create_user(
            username='rcpt_rider2', password='RiderPass1!',
        )
        self.other_rider.profile.user_type = 'delivery_boy'
        self.other_rider.profile.is_rider = True
        self.other_rider.profile.save()

        self.staff_user = User.objects.create_user(
            username='rcpt_staff', password='StaffPass1!',
            first_name='Sara', last_name='Desk',
        )
        self.staff_user.profile.user_type = 'staff'
        self.staff_user.profile.is_rider = False
        self.staff_user.profile.save()

        self.category = Category.objects.create(name='Water', slug='water')
        self.product = Product.objects.create(
            category=self.category, name='19L Refill', description='Pure water',
            price=Decimal('180.00'), is_active=True,
        )

        self.order = Order.objects.create(
            user=self.customer,
            total_price=Decimal('360.00'),
            gross_amount=Decimal('360.00'),
            shipping_address='76, Upper, Umer, Dawood',
            status='Processing',
            assigned_delivery_boy=self.rider.profile,
            show_to_rider=True,
        )
        OrderItem.objects.create(
            order=self.order, product=self.product, quantity=2, price=Decimal('180.00'),
        )

    def test_admin_can_create_staff_and_rider_with_receipt_permissions(self):
        self.client.force_authenticate(self.admin)
        res = self.client.post('/api/auth/admin/staff/', {
            'username': 'new_rider_perm',
            'password': 'StrongPass1!',
            'first_name': 'Zain',
            'is_rider': True,
            'can_print_receipt': True,
            'can_share_receipt': False,
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        self.assertTrue(res.data['can_print_receipt'])
        self.assertFalse(res.data['can_share_receipt'])

        created = User.objects.get(username='new_rider_perm')
        self.assertEqual(created.profile.user_type, 'delivery_boy')
        self.assertTrue(created.profile.can_print_receipt)
        self.assertFalse(created.profile.can_share_receipt)

    def test_admin_can_toggle_receipt_permissions_dynamically(self):
        self.client.force_authenticate(self.admin)
        res = self.client.patch(f'/api/auth/admin/staff/{self.rider.profile.id}/', {
            'can_print_receipt': True,
            'can_share_receipt': True,
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(res.data['can_print_receipt'])
        self.assertTrue(res.data['can_share_receipt'])

        # Logged-in rider's own /profile/ reflects permissions dynamically
        self.client.force_authenticate(User.objects.get(pk=self.rider.pk))
        prof = self.client.get('/api/auth/profile/')
        self.assertTrue(prof.data['can_print_receipt'])
        self.assertTrue(prof.data['can_share_receipt'])

        # And rider orders payload includes live receipt_permissions
        orders_res = self.client.get(f'/api/orders/delivery/orders/{self.order.id}/')
        self.assertEqual(orders_res.status_code, status.HTTP_200_OK)
        self.assertEqual(
            orders_res.data['receipt_permissions'],
            {'can_print_receipt': True, 'can_share_receipt': True},
        )

        # Admin revokes print right -> immediately enforced
        self.client.force_authenticate(User.objects.get(pk=self.admin.pk))
        self.client.patch(f'/api/auth/admin/staff/{self.rider.profile.id}/', {
            'can_print_receipt': False,
        }, format='json')

        self.assertTrue(
            ActivityLog.objects.filter(action='Receipt Permissions Updated', target_id=self.rider.profile.id).exists()
        )

        self.client.force_authenticate(User.objects.get(pk=self.rider.pk))
        self.assertEqual(
            self.client.get(f'/api/orders/{self.order.id}/receipt/?action=print').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        share_res = self.client.get(f'/api/orders/{self.order.id}/receipt/?action=share')
        self.assertEqual(share_res.status_code, status.HTTP_200_OK)
        self.assertEqual(share_res['Content-Type'], 'application/pdf')
        self.assertTrue(share_res.content.startswith(b'%PDF'))

    def test_rider_cannot_pull_other_riders_or_hidden_order_receipt(self):
        self.rider.profile.can_print_receipt = True
        self.rider.profile.can_share_receipt = True
        self.rider.profile.save()

        other_order = Order.objects.create(
            user=self.customer,
            total_price=Decimal('180.00'),
            shipping_address='Other St',
            assigned_delivery_boy=self.other_rider.profile,
            show_to_rider=True,
        )
        hidden_order = Order.objects.create(
            user=self.customer,
            total_price=Decimal('180.00'),
            shipping_address='Hidden St',
            assigned_delivery_boy=self.rider.profile,
            show_to_rider=False,
        )

        self.client.force_authenticate(self.rider)
        self.assertEqual(
            self.client.get(f'/api/orders/{other_order.id}/receipt/?action=print').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.get(f'/api/orders/{hidden_order.id}/receipt/?action=print').status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_staff_scoped_receipts_and_orders_access(self):
        # Staff without permission cannot access staff orders or receipts
        self.client.force_authenticate(self.staff_user)
        self.assertEqual(self.client.get('/api/orders/staff/orders/').status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(
            self.client.get(f'/api/orders/{self.order.id}/receipt/?action=print').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Grant print permission to staff user
        self.staff_user.profile.can_print_receipt = True
        self.staff_user.profile.save()

        list_res = self.client.get('/api/orders/staff/orders/')
        self.assertEqual(list_res.status_code, status.HTTP_200_OK)
        # Print allowed, Share still forbidden, Admin management still forbidden
        print_res = self.client.get(f'/api/orders/{self.order.id}/receipt/?action=print')
        self.assertEqual(print_res.status_code, status.HTTP_200_OK)
        self.assertIn('inline;', print_res['Content-Disposition'])
        self.assertEqual(
            self.client.get(f'/api/orders/{self.order.id}/receipt/?action=share').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.get('/api/orders/admin/').status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_customer_cannot_access_receipt_or_staff_orders(self):
        self.client.force_authenticate(self.customer)
        self.assertEqual(
            self.client.get(f'/api/orders/{self.order.id}/receipt/').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.get('/api/orders/staff/orders/').status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_admin_can_always_print_and_share_and_render_edge_cases(self):
        guest_order = Order.objects.create(
            user=None,
            guest_name='Salman & Co',
            guest_phone='03211234567',
            total_price=Decimal('500.00'),
            gross_amount=Decimal('600.00'),
            discount_amount=Decimal('100.00'),
            discount_category_name='VIP',
            shipping_address='House <5>, Street 2',
            status='Cancelled',
        )
        OrderItem.objects.create(
            order=guest_order, product=self.product, quantity=3, price=Decimal('200.00'),
        )
        pdf_bytes = render_order_receipt(guest_order, issued_by=self.admin)
        self.assertTrue(pdf_bytes.startswith(b'%PDF'))

        self.client.force_authenticate(self.admin)
        res = self.client.get(f'/api/orders/{guest_order.id}/receipt/?action=share')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res['Content-Type'], 'application/pdf')
        self.assertTrue(res.content.startswith(b'%PDF'))

    def test_ledger_receipt_respects_dynamic_permissions(self):
        entry = ledger_service.record_payment(
            customer=self.customer,
            amount=Decimal('360.00'),
            payment_method='Cash',
        )

        # Non-ledger staff user (is_staff=False) cannot access ledger endpoint even with receipt flag
        self.staff_user.profile.can_print_receipt = True
        self.staff_user.profile.save()
        self.client.force_authenticate(User.objects.get(pk=self.staff_user.pk))
        self.assertEqual(
            self.client.get(f'/api/ledger/entries/{entry.id}/receipt/?action=print').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Staff user with ledger access (is_staff=True, user_type='staff') is still gated dynamically
        self.staff_user.is_staff = True
        self.staff_user.save()
        self.staff_user.profile.can_print_receipt = False
        self.staff_user.profile.can_share_receipt = False
        self.staff_user.profile.save()
        fresh_staff = User.objects.get(pk=self.staff_user.pk)
        self.client.force_authenticate(fresh_staff)
        self.assertEqual(
            self.client.get(f'/api/ledger/entries/{entry.id}/receipt/?action=print').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.get(f'/api/ledger/entries/{entry.id}/receipt/?action=share').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Print right only -> print 200 inline, share 403
        self.staff_user.profile.can_print_receipt = True
        self.staff_user.profile.save()
        fresh_staff = User.objects.get(pk=self.staff_user.pk)
        self.client.force_authenticate(fresh_staff)
        print_res = self.client.get(f'/api/ledger/entries/{entry.id}/receipt/?action=print')
        self.assertEqual(print_res.status_code, status.HTTP_200_OK)
        self.assertIn('inline;', print_res['Content-Disposition'])
        self.assertTrue(print_res.content.startswith(b'%PDF'))
        self.assertEqual(
            self.client.get(f'/api/ledger/entries/{entry.id}/receipt/?action=share').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Flip dynamically to share-only -> share 200 attachment, print 403
        self.staff_user.profile.can_print_receipt = False
        self.staff_user.profile.can_share_receipt = True
        self.staff_user.profile.save()
        fresh_staff = User.objects.get(pk=self.staff_user.pk)
        self.client.force_authenticate(fresh_staff)
        share_res = self.client.get(f'/api/ledger/entries/{entry.id}/receipt/?action=share')
        self.assertEqual(share_res.status_code, status.HTTP_200_OK)
        self.assertIn('attachment;', share_res['Content-Disposition'])
        self.assertEqual(
            self.client.get(f'/api/ledger/entries/{entry.id}/receipt/?action=print').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Admin always allowed
        self.client.force_authenticate(self.admin)
        self.assertEqual(
            self.client.get(f'/api/ledger/entries/{entry.id}/receipt/?action=print').status_code,
            status.HTTP_200_OK,
        )
        self.assertEqual(
            self.client.get(f'/api/ledger/entries/{entry.id}/receipt/?action=share').status_code,
            status.HTTP_200_OK,
        )

    def test_rider_customer_history_and_balance_dynamic_permissions(self):
        # Seed customer remaining balance + prior order + payment
        self.customer.profile.account_balance = Decimal('-720.00')
        self.customer.profile.save()
        ledger_service.record_payment(
            customer=self.customer,
            amount=Decimal('200.00'),
            payment_method='Cash',
        )

        # Second customer NOT assigned to self.rider
        unassigned_customer = User.objects.create_user(
            username='rcpt_other_cust', password='CustPass1!',
        )
        unassigned_customer.profile.user_type = 'customer'
        unassigned_customer.profile.account_balance = Decimal('-999.00')
        unassigned_customer.profile.save()
        Order.objects.create(
            user=unassigned_customer,
            total_price=Decimal('180.00'),
            shipping_address='Unassigned St',
            assigned_delivery_boy=self.other_rider.profile,
            show_to_rider=True,
        )

        # By default (both DeliverySettings & UserProfile enabled), rider sees balance & history
        self.client.force_authenticate(User.objects.get(pk=self.rider.pk))
        detail_res = self.client.get(f'/api/orders/delivery/orders/{self.order.id}/')
        self.assertEqual(detail_res.status_code, status.HTTP_200_OK)
        self.assertTrue(detail_res.data['can_view_customer_history'])
        self.assertEqual(detail_res.data['customer']['account_balance'], '520.00')
        self.assertTrue(detail_res.data['customer']['history_allowed'])

        hist_res = self.client.get(f'/api/orders/delivery/customers/{self.customer.id}/history/')
        self.assertEqual(hist_res.status_code, status.HTTP_200_OK)
        self.assertEqual(hist_res.data['customer']['remaining_previous_balance'], '520.00')
        self.assertGreaterEqual(len(hist_res.data['recent_orders']), 1)
        self.assertEqual(len(hist_res.data['recent_orders'][0]['items']), 1)
        self.assertEqual(len(hist_res.data['recent_payments']), 1)

        # Even when allowed, rider cannot inspect an unassigned customer
        self.assertEqual(
            self.client.get(f'/api/orders/delivery/customers/{unassigned_customer.id}/history/').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Per-rider revoke via Admin Staff API
        self.client.force_authenticate(self.admin)
        revoke_res = self.client.patch(
            f'/api/auth/admin/staff/{self.rider.profile.id}/',
            {'can_view_customer_history': False},
            format='json',
        )
        self.assertEqual(revoke_res.status_code, status.HTTP_200_OK)
        self.assertFalse(revoke_res.data['can_view_customer_history'])
        self.assertTrue(
            ActivityLog.objects.filter(
                action='Customer History Permission Updated',
                target_id=self.rider.profile.id,
            ).exists()
        )

        # Rider no longer sees balance or history endpoint
        self.client.force_authenticate(User.objects.get(pk=self.rider.pk))
        detail_revoked = self.client.get(f'/api/orders/delivery/orders/{self.order.id}/')
        self.assertEqual(detail_revoked.status_code, status.HTTP_200_OK)
        self.assertFalse(detail_revoked.data['can_view_customer_history'])
        self.assertFalse(detail_revoked.data['customer']['history_allowed'])
        self.assertIsNone(detail_revoked.data['customer']['account_balance'])
        self.assertIsNone(detail_revoked.data['customer']['bottles_held'])
        self.assertEqual(
            self.client.get(f'/api/orders/delivery/customers/{self.customer.id}/history/').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Re-enable per-rider, then turn OFF global DeliverySettings master toggle -> still blocked
        self.client.force_authenticate(self.admin)
        self.client.patch(
            f'/api/auth/admin/staff/{self.rider.profile.id}/',
            {'can_view_customer_history': True},
            format='json',
        )
        ds_res = self.client.patch(
            '/api/orders/delivery/settings/',
            {'rider_can_view_customer_history': False},
            format='json',
        )
        self.assertEqual(ds_res.status_code, status.HTTP_200_OK)
        self.assertFalse(ds_res.data['rider_can_view_customer_history'])

        self.client.force_authenticate(User.objects.get(pk=self.rider.pk))
        detail_global_off = self.client.get(f'/api/orders/delivery/orders/{self.order.id}/')
        self.assertEqual(detail_global_off.status_code, status.HTTP_200_OK)
        self.assertFalse(detail_global_off.data['can_view_customer_history'])
        self.assertIsNone(detail_global_off.data['customer']['account_balance'])
        self.assertEqual(
            self.client.get(f'/api/orders/delivery/customers/{self.customer.id}/history/').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Even if receipt PDF generation runs while history is hidden, it succeeds cleanly without leaking balance
        pdf_no_bal = render_order_receipt(self.order, issued_by=self.rider, include_balance=False)
        self.assertTrue(pdf_no_bal.startswith(b'%PDF'))

        # Customer is always denied
        self.client.force_authenticate(self.customer)
        self.assertEqual(
            self.client.get(f'/api/orders/delivery/customers/{self.customer.id}/history/').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Re-enable global toggle for cleanliness
        DeliverySettings.objects.filter(pk=1).update(rider_can_view_customer_history=True)
