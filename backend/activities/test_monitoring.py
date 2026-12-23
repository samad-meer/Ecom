"""
Monitoring through the activity log: who did what, from the app or the website,
what customers search for and order, and the errors they run into.
"""

from datetime import timedelta
from decimal import Decimal
from unittest import mock

from django.contrib.auth.models import User
from django.core.cache import cache
from django.http import HttpResponse
from django.test import RequestFactory, TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from activities.middleware import ActivityContextMiddleware, reason_text, refusal_action
from activities.models import ActivityLog, UserPresence
from activities.service import log, parse_client_header, role_for
from orders.models import Order, OrderItem
from products.models import Product

APP_AGENT = 'okhttp/4.12.0'
WEB_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0'
NEW_APP = 'century-app/1.1.0 (android 14; samsung SM-A245F)'
LIST_URL = '/api/activities/'
EVENTS_URL = '/api/activities/events/'
INSIGHTS_URL = '/api/activities/insights/'
PEOPLE_URL = '/api/activities/people/'
EXPORT_URL = '/api/activities/export/'


def make_user(username, user_type='customer', is_staff=False, **extra):
    user = User.objects.create_user(
        username=username, password='Password123!', is_staff=is_staff, **extra,
    )
    user.profile.user_type = user_type
    user.profile.save()
    return user


class MonitoringTestBase(TestCase):
    def setUp(self):
        cache.clear()  # the throttle counters live in the cache
        self.customer = make_user('cust', first_name='Bilal', last_name='Ahmed')
        self.rider = make_user('rider', 'delivery_boy')
        self.staff = make_user('desk', 'staff')
        self.admin = make_user('boss', 'admin', is_staff=True)
        self.refill = Product.objects.create(name='19L Refill', price=Decimal('180.00'))
        self.tap = Product.objects.create(name='Water Tap', price=Decimal('350.00'))

    def client_for(self, user=None, agent=APP_AGENT):
        client = APIClient(HTTP_USER_AGENT=agent)
        if user:
            client.force_authenticate(user)
        return client


class WhoAndWhereTests(MonitoringTestBase):
    def test_roles(self):
        self.assertEqual(role_for(self.customer), 'customer')
        self.assertEqual(role_for(self.rider), 'rider')
        self.assertEqual(role_for(self.staff), 'staff')
        self.assertEqual(role_for(self.admin), 'admin')
        self.assertEqual(role_for(None), 'guest')

    def test_customer_order_from_the_app_is_logged_with_what_was_ordered(self):
        res = self.client_for(self.customer).post('/api/orders/', {
            'items': [
                {'product_id': self.refill.pk, 'quantity': 2, 'price': '180.00'},
                {'product_id': self.tap.pk, 'quantity': 1, 'price': '350.00'},
            ],
            'shipping_address': 'H-12',
        }, format='json')
        self.assertEqual(res.status_code, 201)
        row = ActivityLog.objects.get(action='Order Placed')
        self.assertEqual(row.actor, self.customer)
        self.assertEqual(row.actor_role, 'customer')
        self.assertEqual(row.source, 'app')
        self.assertEqual(row.target_id, res.data['id'])
        self.assertEqual(row.details['items'], '2 × 19L Refill, 1 × Water Tap')

    def test_new_app_builds_are_recognised_by_their_header(self):
        client = APIClient(HTTP_X_CLIENT='century-app/1.0.4 (android)', HTTP_USER_AGENT='')
        client.force_authenticate(self.rider)
        client.post('/api/orders/delivery/availability/', {'is_available': False}, format='json')
        row = ActivityLog.objects.get(action='Went Offline')
        self.assertEqual((row.actor_role, row.source), ('rider', 'app'))

    def test_admin_action_from_a_browser_is_filed_as_website(self):
        self.client_for(self.admin, WEB_AGENT).post('/api/products/', {
            'name': 'Bottle Stand', 'price': '350.00',
        }, format='json')
        row = ActivityLog.objects.get(action='Product Added')
        self.assertEqual((row.actor_role, row.source, row.category), ('admin', 'web', 'product'))
        self.assertEqual(row.target_label, 'Bottle Stand')

    def test_product_price_change_says_what_changed(self):
        self.client_for(self.admin, WEB_AGENT).patch(
            f'/api/products/{self.refill.pk}/', {'price': '200.00'}, format='json',
        )
        row = ActivityLog.objects.get(action='Product Updated')
        self.assertEqual(row.details, {'price': '180.00 → 200.00'})

    def test_sign_in_success_and_failure(self):
        client = APIClient(HTTP_USER_AGENT=APP_AGENT)
        ok = client.post('/api/auth/login/', {'username': 'cust', 'password': 'Password123!'})
        self.assertEqual(ok.status_code, 200)
        self.assertIn('access', ok.data)
        bad = client.post('/api/auth/login/', {'username': 'cust', 'password': 'wrong'})
        self.assertEqual(bad.status_code, 401)

        logged_in = ActivityLog.objects.get(action='Logged In')
        self.assertEqual((logged_in.actor, logged_in.actor_role), (self.customer, 'customer'))
        failed = ActivityLog.objects.get(action='Login Failed')
        self.assertIsNone(failed.actor)
        self.assertEqual((failed.actor_role, failed.target_label, failed.actor_name), ('guest', 'cust', 'cust'))

    def test_complaint_from_a_customer_is_logged(self):
        self.client_for(self.customer).post('/api/support/complaints/', {
            'subject': 'Bottle leaking', 'description': 'The new bottle leaks at the cap.',
        })
        row = ActivityLog.objects.get(action='Complaint Submitted')
        self.assertEqual(row.target_label, 'Bottle leaking')
        self.assertEqual(row.actor_role, 'customer')

    def test_server_errors_are_recorded_with_who_hit_them(self):
        request = RequestFactory().get('/api/orders/', HTTP_USER_AGENT=APP_AGENT)
        request.user = self.customer
        ActivityContextMiddleware(lambda r: HttpResponse(status=500))(request)
        row = ActivityLog.objects.get(category='error')
        self.assertEqual(row.action, 'Server Error')
        self.assertEqual((row.actor, row.source), (self.customer, 'app'))
        self.assertEqual(row.target_label, 'GET /api/orders/')

    def test_ordinary_responses_write_nothing(self):
        request = RequestFactory().get('/api/orders/')
        request.user = self.customer
        ActivityContextMiddleware(lambda r: HttpResponse(status=404))(request)
        self.assertFalse(ActivityLog.objects.exists())


class ClientEventTests(MonitoringTestBase):
    def post(self, events, user=None, **extra):
        return self.client_for(user).post(EVENTS_URL, {'events': events, **extra}, format='json')

    def test_search_view_and_add_to_cart(self):
        res = self.post([
            {'type': 'search', 'query': 'refill', 'results': 1},
            {'type': 'product_view', 'product_id': self.refill.pk},
            {'type': 'add_to_cart', 'product_id': self.refill.pk, 'quantity': 3},
        ], self.customer)
        self.assertEqual(res.data, {'accepted': 3})
        rows = {r.action: r for r in ActivityLog.objects.filter(category='shopping')}
        self.assertEqual(rows['Searched'].target_label, 'refill')
        self.assertEqual(rows['Searched'].details, {'query': 'refill', 'results': 1})
        self.assertEqual(rows['Viewed Product'].target_label, '19L Refill')
        self.assertEqual(rows['Added To Cart'].details, {'quantity': 3})
        for row in rows.values():
            self.assertEqual((row.actor, row.actor_role, row.source), (self.customer, 'customer', 'app'))

    def test_product_names_come_from_the_database(self):
        res = self.post([
            {'type': 'product_view', 'product_id': self.tap.pk, 'name': 'Made up name'},
            {'type': 'product_view', 'product_id': 999999},
        ], self.customer)
        self.assertEqual(res.data, {'accepted': 1})
        self.assertEqual(ActivityLog.objects.get().target_label, 'Water Tap')

    def test_junk_is_skipped_not_refused(self):
        res = self.post([
            {'type': 'search', 'query': 'a'},          # too short to mean anything
            {'type': 'teleport'},                      # unknown
            'not an event',
            {'type': 'search', 'query': 'tap', 'results': 0},
        ], self.customer)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data, {'accepted': 1})

    def test_a_crash_on_the_login_screen_is_accepted_without_signing_in(self):
        res = self.post([{
            'type': 'error', 'kind': 'render', 'fatal': False,
            'message': "Cannot read property 'name' of undefined",
            'screen': 'Login', 'stack': 'at LoginScreen (bundle:1:2)\n' * 400,
        }], app={'version': '1.0.4', 'platform': 'android', 'os': '14'})
        self.assertEqual(res.data, {'accepted': 1})
        row = ActivityLog.objects.get()
        self.assertEqual((row.category, row.action, row.actor_role), ('error', 'Screen Crashed', 'guest'))
        self.assertEqual(row.target_label, 'Login')
        self.assertEqual(row.details['version'], '1.0.4')
        self.assertEqual(len(row.details['stack']), 3000)

    def test_fatal_crash_and_refused_offline_change(self):
        self.post([
            {'type': 'error', 'kind': 'js', 'fatal': True, 'message': 'boom'},
            {'type': 'error', 'kind': 'sync', 'message': 'Order #12 delivered: This delivery is complete.'},
        ], self.rider)
        actions = set(ActivityLog.objects.values_list('action', flat=True))
        self.assertEqual(actions, {'App Crashed', 'Offline Change Refused'})

    def test_events_saved_offline_keep_their_time_within_reason(self):
        now = timezone.now()
        two_hours_ago = now - timedelta(hours=2)
        self.post([
            {'type': 'search', 'query': 'old', 'at': two_hours_ago.isoformat()},
            {'type': 'search', 'query': 'future', 'at': (now + timedelta(days=30)).isoformat()},
            {'type': 'search', 'query': 'ancient', 'at': (now - timedelta(days=60)).isoformat()},
        ], self.customer)
        times = dict(ActivityLog.objects.values_list('target_label', 'timestamp'))
        self.assertAlmostEqual(times['old'].timestamp(), two_hours_ago.timestamp(), delta=1)
        for label in ('future', 'ancient'):
            self.assertAlmostEqual(times[label].timestamp(), now.timestamp(), delta=30)

    def test_bad_body_is_refused(self):
        res = self.client_for(self.customer).post(EVENTS_URL, {'nope': 1}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_a_crash_carries_the_screens_before_it_and_the_phone(self):
        self.post([{
            'type': 'error', 'kind': 'render', 'message': 'boom', 'screen': 'Checkout',
            'trail': ['Home', 'ProductDetail', 'Cart', 42, ''],
        }], self.customer, app={'version': '1.1.0', 'platform': 'android', 'os': '14',
                                'device': 'samsung SM-A245F'})
        row = ActivityLog.objects.get()
        self.assertEqual(row.details['trail'], 'Home → ProductDetail → Cart')
        self.assertEqual(row.details['device'], 'samsung SM-A245F')


class FilterAndInsightTests(MonitoringTestBase):
    def setUp(self):
        super().setUp()
        log(self.customer, 'order', 'Order Placed', target_label='Order #1')
        log(self.customer, 'shopping', 'Searched', target_label='refill', details={'results': 1})
        log(self.rider, 'rider', 'Delivery Completed', target_label='Order #1')
        log(self.admin, 'order', 'Rider Assigned', target_label='Order #1')
        log(None, 'user', 'Login Failed', target_label='someone')
        self.client = self.client_for(self.admin, WEB_AGENT)

    def test_role_filter_and_badges(self):
        res = self.client.get(LIST_URL, {'role': 'customer'})
        self.assertEqual(res.data['count'], 2)
        self.assertEqual({r['actor_role'] for r in res.data['results']}, {'customer'})
        # Role badges ignore the role filter, category badges respect it.
        self.assertEqual(res.data['role_counts'], {'customer': 2, 'rider': 1, 'admin': 1, 'guest': 1})
        self.assertEqual(res.data['counts'], {'order': 1, 'shopping': 1})

    def test_several_roles_and_a_category(self):
        res = self.client.get(LIST_URL, {'role': 'customer,rider', 'category': 'order'})
        self.assertEqual([r['action'] for r in res.data['results']], ['Order Placed'])
        self.assertEqual(res.data['role_counts'], {'customer': 1, 'admin': 1})

    def test_search_matches_the_person_too(self):
        res = self.client.get(LIST_URL, {'q': 'Bilal'})
        self.assertEqual(res.data['count'], 2)
        # Older app builds send the same search as `action`.
        self.assertEqual(self.client.get(LIST_URL, {'action': 'Bilal'}).data['count'], 2)

    def test_one_persons_activity(self):
        res = self.client.get(LIST_URL, {'actor_id': self.rider.pk})
        self.assertEqual([r['actor_id'] for r in res.data['results']], [self.rider.pk])

    def test_customers_cannot_read_the_log(self):
        self.assertEqual(self.client_for(self.customer).get(LIST_URL).status_code, 403)
        self.assertEqual(self.client_for(self.customer).get(INSIGHTS_URL).status_code, 403)

    def test_insights(self):
        log(self.customer, 'shopping', 'Searched', target_label='Refill ', details={'results': 1})
        log(self.customer, 'shopping', 'Searched', target_label='mineral', details={'results': 0})
        log(self.customer, 'shopping', 'Viewed Product', target_id=self.tap.pk, target_label='Water Tap')
        log(self.customer, 'error', 'App Crashed', details={'message': 'boom'})
        order = Order.objects.create(user=self.customer, total_price=Decimal('360'), shipping_address='H-12')
        OrderItem.objects.create(order=order, product=self.refill, quantity=2, price=Decimal('180'))
        cancelled = Order.objects.create(
            user=self.customer, total_price=Decimal('350'), shipping_address='H-12', status='Cancelled',
        )
        OrderItem.objects.create(order=cancelled, product=self.tap, quantity=1, price=Decimal('350'))

        data = self.client.get(INSIGHTS_URL).data
        self.assertEqual(data['top_searches'][0], {'query': 'refill', 'count': 2, 'no_results': 0})
        self.assertEqual(data['searches_with_no_results'], [{'query': 'mineral', 'count': 1}])
        self.assertEqual(data['top_viewed'], [{'product_id': self.tap.pk, 'product': 'Water Tap', 'count': 1}])
        self.assertEqual(data['top_ordered'], [
            {'product_id': self.refill.pk, 'product': '19L Refill', 'quantity': 2, 'orders': 1},
        ])
        self.assertEqual(data['errors']['count'], 1)
        self.assertEqual(data['errors']['top'], [{'error': 'App Crashed: boom', 'count': 1}])
        self.assertEqual(data['active_people'], {'customer': 1, 'rider': 1, 'admin': 1})


class PresenceTests(MonitoringTestBase):
    def test_the_header_is_read(self):
        self.assertEqual(parse_client_header(NEW_APP), {
            'version': '1.1.0', 'platform': 'android 14', 'device': 'samsung SM-A245F',
        })
        self.assertEqual(parse_client_header('century-app/1.0.0 (android)'), {
            'version': '1.0.0', 'platform': 'android', 'device': '',
        })
        self.assertEqual(parse_client_header('Mozilla/5.0'), {})

    def test_new_app_build_is_noted_with_its_version_and_phone(self):
        client = APIClient(HTTP_X_CLIENT=NEW_APP, HTTP_USER_AGENT='okhttp/4.12.0')
        client.force_authenticate(self.customer)
        client.get('/api/orders/')
        seen = UserPresence.objects.get(user=self.customer)
        self.assertEqual(seen.last_source, 'app')
        self.assertEqual((seen.app_version, seen.platform, seen.device),
                         ('1.1.0', 'android 14', 'samsung SM-A245F'))
        self.assertIsNotNone(seen.app_seen_at)
        self.assertIsNone(seen.web_seen_at)

    def test_old_builds_are_noted_without_blanking_a_known_version(self):
        UserPresence.objects.create(
            user=self.rider, last_seen_at=timezone.now() - timedelta(days=1),
            app_version='1.1.0', platform='android 14',
        )
        self.client_for(self.rider).get('/api/orders/delivery/orders/')
        seen = UserPresence.objects.get(user=self.rider)
        self.assertEqual(seen.app_version, '1.1.0')
        self.assertAlmostEqual(seen.app_seen_at.timestamp(), timezone.now().timestamp(), delta=30)

    def test_website_visits_are_noted(self):
        self.client_for(self.admin, WEB_AGENT).get(LIST_URL)
        seen = UserPresence.objects.get(user=self.admin)
        self.assertEqual(seen.last_source, 'web')
        self.assertIsNotNone(seen.web_seen_at)
        self.assertIsNone(seen.app_seen_at)

    def test_written_at_most_every_few_minutes(self):
        client = self.client_for(self.customer)
        client.get('/api/orders/')
        hour_ago = timezone.now() - timedelta(hours=1)
        UserPresence.objects.filter(user=self.customer).update(last_seen_at=hour_ago)
        client.get('/api/orders/')
        self.assertEqual(UserPresence.objects.get(user=self.customer).last_seen_at, hour_ago)

    def test_nobody_signed_in_leaves_no_trace(self):
        APIClient(HTTP_USER_AGENT=APP_AGENT).get('/api/products/')
        self.assertFalse(UserPresence.objects.exists())


class RefusalTests(MonitoringTestBase):
    def test_reason_and_action_names(self):
        self.assertEqual(
            reason_text({'items': ['This field is required.'], 'non_field_errors': ['Closed today.']}),
            'items: This field is required.; Closed today.',
        )
        self.assertEqual(reason_text({'detail': 'Not found.', 'code': 'not_found'}), 'Not found.')
        self.assertEqual(refusal_action('/api/orders/'), 'Order Failed')
        self.assertEqual(refusal_action('/api/orders/12/'), 'Order Change Refused')
        self.assertEqual(refusal_action('/api/orders/delivery/orders/12/'), 'Delivery Update Refused')
        self.assertEqual(refusal_action('/api/orders/delivery/visits/'), 'Visit Not Saved')
        self.assertEqual(refusal_action('/api/auth/register/'), 'Sign Up Failed')
        self.assertEqual(refusal_action('/api/plant/records/'), 'Action Refused')

    def test_a_refused_order_is_logged_with_the_reason_once_a_minute(self):
        client = self.client_for(self.customer)
        for _ in range(3):
            res = client.post('/api/orders/', {
                'items': [{'product_id': self.refill.pk, 'quantity': 1, 'price': '180.00'}],
            }, format='json')
            self.assertEqual(res.status_code, 400)
        row = ActivityLog.objects.get(category='error')
        self.assertEqual((row.action, row.actor, row.actor_role, row.source),
                         ('Order Failed', self.customer, 'customer', 'app'))
        self.assertEqual(row.target_label, 'POST /api/orders/')
        self.assertEqual(row.details['status'], 400)
        self.assertEqual(row.details['reason'], 'shipping_address: Choose a saved address or provide one.')

    def test_a_failed_sign_up_names_who_tried(self):
        res = APIClient(HTTP_USER_AGENT=APP_AGENT).post('/api/auth/register/', {
            'username': 'newbie', 'password': 'x', 'password_confirm': 'y',
        }, format='json')
        self.assertEqual(res.status_code, 400)
        row = ActivityLog.objects.get(category='error')
        self.assertEqual((row.action, row.actor, row.actor_role, row.actor_name),
                         ('Sign Up Failed', None, 'guest', 'newbie'))
        self.assertIn('password', row.details['reason'])

    def test_a_refusal_the_view_already_explained_is_not_logged_twice(self):
        self.customer.profile.phone_number = '03001234567'
        self.customer.profile.save()
        res = APIClient(HTTP_USER_AGENT=APP_AGENT).post('/api/auth/register/', {
            'username': 'again', 'password': 'Password123!', 'password_confirm': 'Password123!',
            'phone_number': '03001234567', 'house_number': '12', 'area': 'Gulshan',
        }, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(list(ActivityLog.objects.values_list('category', 'action')),
                         [('data', 'Existing Customer Tried To Sign Up')])

    def test_admins_and_wrong_passwords_are_not_logged_here(self):
        self.client_for(self.admin, WEB_AGENT).post('/api/products/', {'name': ''}, format='json')
        APIClient(HTTP_USER_AGENT=APP_AGENT).post('/api/auth/login/', {'username': 'cust', 'password': 'no'})
        self.assertFalse(ActivityLog.objects.filter(category='error').exists())
        self.assertTrue(ActivityLog.objects.filter(action='Login Failed').exists())

    def test_a_fault_in_the_bookkeeping_never_breaks_the_answer(self):
        request = RequestFactory().post('/api/orders/', HTTP_USER_AGENT=APP_AGENT)
        request.user = self.customer
        with mock.patch('activities.middleware.cache.add', side_effect=RuntimeError('cache down')):
            response = ActivityContextMiddleware(lambda r: HttpResponse(status=500))(request)
        self.assertEqual(response.status_code, 500)

    def test_reads_are_not_refusals(self):
        self.client_for(self.customer).get('/api/orders/999999/')
        self.assertFalse(ActivityLog.objects.exists())


class PeopleTests(MonitoringTestBase):
    def setUp(self):
        super().setUp()
        now = timezone.now()
        self.customer.profile.phone_number = '03001234567'
        self.customer.profile.save()
        UserPresence.objects.create(
            user=self.customer, last_seen_at=now - timedelta(minutes=5), last_source='app',
            app_seen_at=now - timedelta(minutes=5), app_version='1.1.0',
            platform='android 14', device='samsung SM-A245F',
        )
        UserPresence.objects.create(
            user=self.rider, last_seen_at=now - timedelta(hours=2), last_source='app',
            app_seen_at=now - timedelta(hours=2),
        )
        log(self.customer, 'order', 'Order Placed', target_label='Order #1')
        log(self.customer, 'shopping', 'Searched', target_label='refill')
        log(self.customer, 'error', 'App Crashed', details={'message': 'boom'})
        log(self.staff, 'customer', 'Customer Updated', target_label='Someone')
        self.admin_client = self.client_for(self.admin, WEB_AGENT)

    def test_everyone_seen_most_recent_first(self):
        data = self.admin_client.get(PEOPLE_URL).data
        names = [p['username'] for p in data['results']]
        # Both acted just now (the staff member last); the rider was seen two
        # hours ago. The admin's own visit is noted after this answer.
        self.assertEqual(names, ['desk', 'cust', 'rider'])
        cust = next(p for p in data['results'] if p['username'] == 'cust')
        self.assertEqual((cust['actions'], cust['orders'], cust['searches'], cust['errors']), (3, 1, 1, 1))
        self.assertEqual((cust['app_version'], cust['device'], cust['phone']),
                         ('1.1.0', 'samsung SM-A245F', '03001234567'))
        self.assertEqual(data['role_counts'], {'customer': 1, 'rider': 1, 'staff': 1})
        self.assertIn('boss', [p['username'] for p in self.admin_client.get(PEOPLE_URL).data['results']])
        # The rider's phone has a build from before version reporting.
        self.assertEqual(data['versions'], [{'version': '', 'people': 1}, {'version': '1.1.0', 'people': 1}])
        self.assertEqual(data['app_people'], 2)

    def test_filters(self):
        riders = self.admin_client.get(PEOPLE_URL, {'role': 'rider'}).data
        self.assertEqual([p['username'] for p in riders['results']], ['rider'])
        self.assertEqual(riders['count'], 1)
        by_phone = self.admin_client.get(PEOPLE_URL, {'q': '0300123'}).data
        self.assertEqual([p['username'] for p in by_phone['results']], ['cust'])
        # Three days back: everyone here was seen within the last two hours,
        # which is yesterday when the suite runs just after midnight.
        quiet_day = (timezone.localdate() - timedelta(days=3)).isoformat()
        old = self.admin_client.get(PEOPLE_URL, {'date_from': quiet_day, 'date_to': quiet_day}).data
        self.assertEqual(old['count'], 0)

    def test_only_admins(self):
        self.assertEqual(self.client_for(self.customer).get(PEOPLE_URL).status_code, 403)


class ExportTests(MonitoringTestBase):
    def test_csv_for_excel(self):
        log(self.customer, 'shopping', 'Searched', target_label='=HYPERLINK("http://x")')
        log(self.customer, 'error', 'App Crashed', details={'message': 'boom', 'stack': 'at x'})
        log(self.rider, 'rider', 'Went Online')
        res = self.client_for(self.admin, WEB_AGENT).get(EXPORT_URL, {'role': 'customer'})
        self.assertEqual(res.status_code, 200)
        self.assertIn('attachment; filename="activity-log-', res['Content-Disposition'])
        text = res.content.decode('utf-8')
        self.assertTrue(text.startswith('\ufeff'))
        lines = text.lstrip('\ufeff').splitlines()
        self.assertEqual(lines[0], 'Time,Person,Role,Used,Type,Action,About,Details')
        self.assertEqual(len(lines), 3)  # the rider's row is filtered out
        self.assertIn('App Crashed', lines[1])
        self.assertIn('message: boom', lines[1])
        self.assertNotIn('at x', lines[1])
        self.assertIn('"\'=HYPERLINK(""http://x"")"', lines[2])

    def test_only_admins(self):
        self.assertEqual(self.client_for(self.customer).get(EXPORT_URL).status_code, 403)


class CartInsightTests(MonitoringTestBase):
    def add(self, user, product, ago):
        ActivityLog.objects.create(
            timestamp=timezone.now() - ago, actor=user, actor_name=user.username,
            actor_role=role_for(user), category='shopping', action='Added To Cart',
            target_type='product', target_id=product.pk, target_label=product.name,
            details={'quantity': 1},
        )

    def order(self, user, ago):
        order = Order.objects.create(user=user, total_price=Decimal('180'), shipping_address='H-12')
        Order.objects.filter(pk=order.pk).update(created_at=timezone.now() - ago)

    def test_most_added_and_carts_left_without_ordering(self):
        left = make_user('left', first_name='Left', last_name='Behind')
        left.profile.phone_number = '03110000000'
        left.profile.save()
        ordered = make_user('ordered')
        shopping = make_user('shopping')
        returning = make_user('returning')

        self.add(left, self.refill, timedelta(hours=3))
        self.add(left, self.tap, timedelta(hours=2))
        self.add(ordered, self.refill, timedelta(hours=2))
        self.order(ordered, timedelta(hours=1, minutes=50))
        self.add(shopping, self.refill, timedelta(minutes=5))
        self.add(returning, self.tap, timedelta(days=3))
        self.order(returning, timedelta(days=2))
        self.add(returning, self.refill, timedelta(hours=4))

        data = self.client_for(self.admin, WEB_AGENT).get(INSIGHTS_URL).data
        self.assertEqual(data['top_added'][0], {
            'product_id': self.refill.pk, 'product': '19L Refill', 'count': 4, 'people': 4,
        })
        carts = data['abandoned_carts']
        self.assertEqual(carts['count'], 2)
        first, second = carts['people']
        self.assertEqual((first['name'], first['phone'], first['products'], first['adds']),
                         ('left', '03110000000', ['Water Tap', '19L Refill'], 2))
        self.assertIsNone(first['last_order_at'])
        # Only what was added after the last order counts as the cart.
        self.assertEqual((second['name'], second['products']), ('returning', ['19L Refill']))


class ScreenAndConnectionTests(MonitoringTestBase):
    def post(self, events, user=None, **extra):
        return self.client_for(user).post(EVENTS_URL, {'events': events, **extra}, format='json')

    def test_screens_opened(self):
        self.post([
            {'type': 'screen_view', 'screen': 'Cart', 'from': 'ProductDetail'},
            {'type': 'screen_view', 'screen': ''},  # nothing to record
        ], self.customer)
        row = ActivityLog.objects.get()
        self.assertEqual((row.category, row.action, row.target_label), ('screen', 'Opened Screen', 'Cart'))
        self.assertEqual(row.details, {'from': 'ProductDetail'})

    def test_failures_that_never_reached_the_server(self):
        res = self.post([
            {'type': 'network', 'kind': 'offline', 'seconds': 720, 'failed': 4, 'screen': 'Orders'},
            {'type': 'network', 'kind': 'unreachable', 'request': 'POST /auth/login/',
             'message': 'Network request failed', 'screen': 'Login'},
            {'type': 'network', 'kind': 'timeout', 'request': 'GET /orders/', 'seconds': 25},
            {'type': 'network', 'kind': 'teleport'},  # unknown: skipped
        ], app={'version': '1.1.0', 'platform': 'android'})
        self.assertEqual(res.data, {'accepted': 3})
        rows = {r.action: r for r in ActivityLog.objects.filter(category='network')}
        offline = rows['No Internet']
        self.assertEqual(offline.target_label, '12 min without internet')
        self.assertEqual((offline.details['seconds'], offline.details['failed_requests']), (720, 4))
        login = rows['Could Not Reach Server']
        self.assertEqual((login.target_label, login.actor_role), ('POST /auth/login/', 'guest'))
        self.assertEqual(login.details['error'], 'Network request failed')
        self.assertEqual(login.details['version'], '1.1.0')
        self.assertEqual(rows['Server Too Slow'].details['seconds'], 25)

    def test_errors_the_person_was_shown(self):
        self.post([
            {'type': 'error', 'kind': 'alert', 'message': 'Login Failed: The server is busy (HTTP 503)',
             'screen': 'Login', 'request': 'POST /auth/login/', 'status': 503, 'trail': ['Home', 'Login']},
            {'type': 'error', 'kind': 'web_page', 'message': '503 Service Unavailable',
             'request': 'POST /auth/login/', 'status': 503},
        ], self.customer)
        shown = ActivityLog.objects.get(action='Error Shown')
        self.assertEqual(shown.details['shown_as'], 'message box')
        self.assertEqual((shown.details['request'], shown.details['status']), ('POST /auth/login/', 503))
        self.assertEqual(shown.details['trail'], 'Home → Login')
        page = ActivityLog.objects.get(action='Server Sent a Web Page')
        self.assertEqual(page.category, 'error')

    def test_screen_visits_stay_out_of_all_unless_one_person_is_shown(self):
        log(self.customer, 'screen', 'Opened Screen', target_label='Home')
        log(self.customer, 'order', 'Order Placed', target_label='Order #1')
        admin = self.client_for(self.admin, WEB_AGENT)

        everything = admin.get(LIST_URL).data
        self.assertEqual([r['action'] for r in everything['results']], ['Order Placed'])
        self.assertEqual(everything['total_all'], 1)
        self.assertEqual(everything['counts']['screen'], 1)  # its own tab still counts it

        screens = admin.get(LIST_URL, {'category': 'screen'}).data
        self.assertEqual(screens['count'], 1)

        one_person = admin.get(LIST_URL, {'actor_id': self.customer.pk}).data
        self.assertEqual(one_person['count'], 2)

        csv_lines = admin.get(EXPORT_URL).content.decode('utf-8').splitlines()
        self.assertEqual(len(csv_lines), 2)  # header + the order

    def test_funnel_screens_and_connection_insights(self):
        other = make_user('other')
        for user in (self.customer, other):
            log(user, 'screen', 'Opened Screen', target_label='Home')
            log(user, 'shopping', 'Viewed Product', target_label='19L Refill')
        log(self.customer, 'shopping', 'Added To Cart', target_label='19L Refill')
        log(self.customer, 'screen', 'Opened Screen', target_label='/cart')
        log(self.customer, 'screen', 'Opened Screen', target_label='Checkout')
        log(self.customer, 'order', 'Order Placed', target_label='Order #1')
        log(self.rider, 'network', 'No Internet', target_label='3 min without internet')
        log(self.customer, 'network', 'Could Not Reach Server', target_label='GET /orders/',
            details={'request': 'GET /orders/'})

        data = self.client_for(self.admin, WEB_AGENT).get(INSIGHTS_URL).data
        self.assertEqual([(s['step'], s['people']) for s in data['funnel']], [
            ('Opened the shop', 2), ('Looked at a product', 2), ('Added to cart', 1),
            ('Opened the cart', 1), ('Opened checkout', 1), ('Placed an order', 1),
        ])
        self.assertEqual(data['top_screens'][0], {'screen': 'Home', 'count': 2, 'people': 2})
        self.assertEqual(data['connection']['count'], 2)
        self.assertEqual(data['connection']['people'], 2)
        self.assertEqual(data['connection']['by_action'], {'No Internet': 1, 'Could Not Reach Server': 1})
        self.assertEqual(data['connection']['top_requests'], [{'request': 'GET /orders/', 'count': 1}])


class SettingsChangesAreLoggedTests(MonitoringTestBase):
    def setUp(self):
        super().setUp()
        self.admin_client = self.client_for(self.admin, WEB_AGENT)

    def actions(self):
        return list(ActivityLog.objects.order_by('id').values_list('category', 'action', 'details'))

    def test_delivery_areas(self):
        res = self.admin_client.post('/api/auth/admin/areas/', {'name': 'Johar Town'}, format='json')
        self.admin_client.patch(f"/api/auth/admin/areas/{res.data['id']}/", {'is_active': False}, format='json')
        self.admin_client.delete(f"/api/auth/admin/areas/{res.data['id']}/")
        self.assertEqual(self.actions(), [
            ('settings', 'Area Added', {}),
            ('settings', 'Area Updated', {'is_active': 'True → False'}),
            ('settings', 'Area Deleted', {}),
        ])

    def test_discount_rates(self):
        res = self.admin_client.post('/api/auth/admin/discount-categories/', {
            'name': 'Masjid', 'discount_type': 'fixed', 'discount_value': '10.00',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        url = f"/api/auth/admin/discount-categories/{res.data['id']}/"
        self.admin_client.patch(url, {'discount_value': '15.00'}, format='json')
        self.admin_client.delete(url)
        self.assertEqual([a for _, a, _ in self.actions()], [
            'Discount Category Added', 'Discount Category Updated', 'Discount Category Deleted',
        ])
        self.assertEqual(self.actions()[1][2], {'discount_value': '10.00 → 15.00'})

    def test_plant_prices(self):
        self.admin_client.patch('/api/plant/settings/', {'standard_unit_price': '120.00'}, format='json')
        self.admin_client.patch('/api/plant/settings/', {'standard_unit_price': '120.00'}, format='json')
        res = self.admin_client.post('/api/plant/customer-types/', {
            'name': 'Shop', 'default_price': '100.00',
        }, format='json')
        self.admin_client.patch(f"/api/plant/customer-types/{res.data['id']}/", {'default_price': '110.00'}, format='json')
        self.assertEqual(self.actions(), [
            ('settings', 'Plant Price Changed', {'standard_unit_price': '0.00 → 120.00'}),
            ('settings', 'Plant Customer Type Added', {}),
            ('settings', 'Plant Customer Type Updated', {'default_price': '100.00 → 110.00'}),
        ])

    def test_language_access_and_delivery_statuses(self):
        self.admin_client.patch('/api/localization/language-access/', {'urdu_enabled': False}, format='json')
        self.admin_client.post('/api/orders/admin/delivery-statuses/', {'name': 'Gate Locked'}, format='json')
        actions = [a for _, a, _ in self.actions()]
        self.assertEqual(actions, ['Language Access Changed', 'Delivery Status Added'])
        self.assertEqual(self.actions()[0][2], {'urdu_enabled': 'True → False'})

    def test_complaint_edit(self):
        from support.models import Complaint
        complaint = Complaint.objects.create(user=self.customer, subject='Leak', description='Cap leaks')
        self.admin_client.put(f'/api/support/complaints/{complaint.pk}/', {
            'subject': 'Bottle leak', 'description': 'Cap leaks',
        }, format='json')
        row = ActivityLog.objects.get(action='Complaint Edited')
        self.assertEqual(row.details['edited'], 'subject')

    def test_catalogue_still_logged_as_products(self):
        self.admin_client.post('/api/products/', {'name': 'Stand', 'price': '350.00'}, format='json')
        self.assertEqual(self.actions(), [('product', 'Product Added', {})])
