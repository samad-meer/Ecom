import csv
import time
from collections import Counter, defaultdict
from datetime import timedelta, timezone as dt_timezone

from django.contrib.auth.models import User
from django.db.models import Count, Max, Q, Sum
from django.http import HttpResponse
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from core.timeframes import scope_to_days
from .models import ActivityLog, UserPresence
from .serializers import ActivityLogSerializer
from .service import current_source, display_name, role_for


class IsStaff(BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.is_staff)


def _date_range(params):
    return (
        parse_date(params['date_from']) if params.get('date_from') else None,
        parse_date(params['date_to']) if params.get('date_to') else None,
    )


def _paging(params, default, most):
    try:
        limit = max(min(int(params.get('limit', default)), most), 1)
        offset = max(int(params.get('offset', 0)), 0)
    except (ValueError, TypeError):
        limit, offset = default, 0
    return limit, offset


def _roles(params):
    return [r for r in (params.get('role') or '').split(',') if r]


def _filtered_logs(params):
    """The rows the activity page's filters select, apart from category and
    role (the page counts those separately). Shared with the CSV export so the
    file holds exactly what the page shows."""
    qs = ActivityLog.objects.all()
    term = (params.get('q') or params.get('action') or '').strip()
    if term:
        qs = qs.filter(
            Q(action__icontains=term)
            | Q(actor_name__icontains=term)
            | Q(target_label__icontains=term)
        )
    if params.get('actor_id'):
        qs = qs.filter(actor_id=params['actor_id'])
    if params.get('source'):
        qs = qs.filter(source=params['source'])
    if params.get('target_type'):
        qs = qs.filter(target_type=params['target_type'])
    if params.get('target_id'):
        qs = qs.filter(target_id=params['target_id'])
    return scope_to_days(qs, 'timestamp', *_date_range(params))


class ActivityLogListView(APIView):
    """
    GET /api/activities/
    Query params:
        category    — order | rider | customer | user | settings | data |
                      product | shopping | error
        role        — who did it: admin | staff | rider | customer | guest
                      (comma-separated for several)
        source      — app | web
        q           — matches the action, the person's name or the target
        action      — same as q (older app builds send this one)
        actor_id    — one person's activity
        target_type — order | staff | customer | …
        target_id   — filter by target object id
        date_from   — YYYY-MM-DD
        date_to     — YYYY-MM-DD
        limit       — default 100, max 500
        offset      — default 0

    `counts` (per category) ignores the category filter and `role_counts` (per
    role) ignores the role filter, so the badges on both rows of tabs say how
    many rows each tab would show with everything else as it is.
    """
    permission_classes = [IsStaff]

    def get(self, request):
        p = request.query_params
        qs = _filtered_logs(p)
        roles = _roles(p)
        category = p.get('category') or ''

        by_role = qs.filter(actor_role__in=roles) if roles else qs
        counts = {
            row['category']: row['n']
            for row in by_role.values('category').annotate(n=Count('id'))
        }
        by_category = qs.filter(category=category) if category else qs
        role_counts = {
            (row['actor_role'] or ActivityLog.ROLE_GUEST): row['n']
            for row in by_category.values('actor_role').annotate(n=Count('id'))
        }

        qs = by_category.filter(actor_role__in=roles) if roles else by_category
        limit, offset = _paging(p, 100, 500)

        total = qs.count()
        data = ActivityLogSerializer(qs[offset:offset + limit], many=True).data
        return Response({
            'count': total,
            'counts': counts,
            'role_counts': role_counts,
            'total_all': sum(counts.values()),
            'results': data,
        })


def _csv_cell(value):
    """Text as it should sit in a spreadsheet cell. A leading = + - @ would make
    Excel run it as a formula, and search words are typed by anyone."""
    text = '' if value is None else str(value)
    if text[:1] in ('=', '+', '-', '@', '\t', '\r'):
        return "'" + text
    return text


def _details_text(details):
    if not isinstance(details, dict):
        return ''
    return '; '.join(
        f'{key}: {value}' for key, value in details.items()
        if key != 'stack' and value not in (None, '')
    )


class ActivityExportView(APIView):
    """
    GET /api/activities/export/ — the activity log as a CSV file for Excel.

    Takes the same filters as GET /api/activities/ (category, role, source, q,
    actor_id, dates), newest first, at most MAX_ROWS rows. Times are local.
    """
    permission_classes = [IsStaff]
    MAX_ROWS = 20000

    def get(self, request):
        p = request.query_params
        qs = _filtered_logs(p)
        if p.get('category'):
            qs = qs.filter(category=p['category'])
        roles = _roles(p)
        if roles:
            qs = qs.filter(actor_role__in=roles)

        roles_text = dict(ActivityLog.ROLES)
        sources_text = dict(ActivityLog.SOURCES)
        categories_text = dict(ActivityLog.CATEGORIES)

        response = HttpResponse(content_type='text/csv; charset=utf-8')
        response['Content-Disposition'] = (
            f'attachment; filename="activity-log-{timezone.localdate():%Y-%m-%d}.csv"'
        )
        # The byte-order mark tells Excel the file is UTF-8 (Urdu names, ₨, →).
        response.write('﻿')
        writer = csv.writer(response)
        writer.writerow(['Time', 'Person', 'Role', 'Used', 'Type', 'Action', 'About', 'Details'])
        rows = qs.order_by('-timestamp').values_list(
            'timestamp', 'actor_name', 'actor_role', 'source', 'category',
            'action', 'target_label', 'details',
        )[:self.MAX_ROWS]
        for when, name, role, source, category, action, label, details in rows.iterator():
            writer.writerow([
                timezone.localtime(when).strftime('%Y-%m-%d %H:%M:%S'),
                _csv_cell(name or 'Not signed in'),
                roles_text.get(role or ActivityLog.ROLE_GUEST, role),
                sources_text.get(source, ''),
                categories_text.get(category, category),
                _csv_cell(action),
                _csv_cell(label),
                _csv_cell(_details_text(details)),
            ])
        return response


class PeopleView(APIView):
    """
    GET /api/activities/people/?role=&q=&date_from=&date_to=&limit=&offset=

    Everyone seen in the period (they did something, or just opened the app or
    the website), most recently seen first: when and where, the app build on
    their phone, and how much they did. No dates means all time.

        {"count": 41, "role_counts": {"customer": 35, "rider": 4, …},
         "app_people": 30, "web_people": 12,
         "versions": [{"version": "1.1.0", "people": 18}, {"version": "", "people": 12}],
         "results": [{"id", "name", "username", "phone", "role", "last_seen_at",
                      "last_source", "app_seen_at", "app_version", "platform",
                      "device", "web_seen_at", "last_activity_at", "actions",
                      "orders", "searches", "errors"}, …]}

    An app_version of "" with app_seen_at set is a build from before version
    reporting: that person has not installed the new app yet.
    """
    permission_classes = [IsStaff]

    def get(self, request):
        p = request.query_params
        date_from, date_to = _date_range(p)

        logs = scope_to_days(ActivityLog.objects.exclude(actor=None), 'timestamp', date_from, date_to)
        activity = {
            row['actor']: row
            for row in logs.order_by().values('actor').annotate(
                actions=Count('id'),
                orders=Count('id', filter=Q(action='Order Placed')),
                searches=Count('id', filter=Q(action='Searched')),
                errors=Count('id', filter=Q(category=ActivityLog.CATEGORY_ERROR)),
                last_at=Max('timestamp'),
            )
        }
        seen = scope_to_days(UserPresence.objects.all(), 'last_seen_at', date_from, date_to)
        ids = set(activity) | set(seen.values_list('user_id', flat=True))

        people = User.objects.filter(id__in=ids).select_related('profile', 'presence')
        term = (p.get('q') or '').strip()
        if term:
            people = people.filter(
                Q(username__icontains=term) | Q(first_name__icontains=term)
                | Q(last_name__icontains=term) | Q(profile__phone_number__icontains=term)
            )

        role_counts = Counter()
        rows = []
        wanted = set(_roles(p))
        for person in people:
            role = role_for(person)
            role_counts[role] += 1
            if wanted and role not in wanted:
                continue
            rows.append(self._row(person, role, activity.get(person.pk)))

        epoch = timezone.now() - timedelta(days=36500)
        rows.sort(key=lambda r: r['last_seen_at'] or epoch, reverse=True)

        on_app = [r for r in rows if r['app_seen_at']]
        versions = Counter(r['app_version'] for r in on_app)
        limit, offset = _paging(p, 50, 200)
        return Response({
            'count': len(rows),
            'role_counts': dict(role_counts),
            'app_people': len(on_app),
            'web_people': sum(1 for r in rows if r['web_seen_at']),
            'versions': [
                {'version': version, 'people': n}
                for version, n in sorted(versions.items(), key=lambda item: (-item[1], item[0]))
            ],
            'results': rows[offset:offset + limit],
        })

    @staticmethod
    def _row(person, role, activity):
        presence = getattr(person, 'presence', None)
        profile = getattr(person, 'profile', None)
        last_activity = activity['last_at'] if activity else None
        last_seen = max(
            (t for t in (getattr(presence, 'last_seen_at', None), last_activity) if t),
            default=None,
        )
        return {
            'id': person.pk,
            'name': display_name(person),
            'username': person.username,
            'phone': getattr(profile, 'phone_number', '') or '',
            'role': role,
            'last_seen_at': last_seen,
            'last_source': getattr(presence, 'last_source', '') or '',
            'app_seen_at': getattr(presence, 'app_seen_at', None),
            'app_version': getattr(presence, 'app_version', '') or '',
            'platform': getattr(presence, 'platform', '') or '',
            'device': getattr(presence, 'device', '') or '',
            'web_seen_at': getattr(presence, 'web_seen_at', None),
            'last_activity_at': last_activity,
            'actions': activity['actions'] if activity else 0,
            'orders': activity['orders'] if activity else 0,
            'searches': activity['searches'] if activity else 0,
            'errors': activity['errors'] if activity else 0,
        }


class ActivityInsightsView(APIView):
    """
    GET /api/activities/insights/?date_from=&date_to=

    The questions the log answers most often, already counted: what people
    search for (and find nothing for), which products sell and which get
    looked at, who has been active, and how many errors people ran into.
    """
    permission_classes = [IsStaff]

    # The searches and errors are tallied in Python (their counts live in JSON
    # details). This bounds the work for "All time" on a busy log.
    MAX_ROWS = 20000

    def get(self, request):
        date_from, date_to = _date_range(request.query_params)
        logs = scope_to_days(ActivityLog.objects.all(), 'timestamp', date_from, date_to)

        searches = Counter()
        empty = Counter()
        rows = (
            logs.filter(category=ActivityLog.CATEGORY_SHOPPING, action='Searched')
            .values_list('target_label', 'details')[:self.MAX_ROWS]
        )
        for label, details in rows:
            term = (label or '').strip().lower()
            if not term:
                continue
            searches[term] += 1
            if isinstance(details, dict) and details.get('results') == 0:
                empty[term] += 1

        viewed = list(
            logs.filter(category=ActivityLog.CATEGORY_SHOPPING, action='Viewed Product')
            .values('target_id', 'target_label')
            .annotate(count=Count('id'))
            .order_by('-count')[:10]
        )
        added = list(
            logs.filter(category=ActivityLog.CATEGORY_SHOPPING, action='Added To Cart')
            .values('target_id', 'target_label')
            .annotate(count=Count('id'), people=Count('actor', distinct=True))
            .order_by('-count')[:10]
        )

        from orders.models import OrderItem  # local import keeps activities import-light
        items = scope_to_days(
            OrderItem.objects.exclude(order__status='Cancelled'),
            'order__created_at', date_from, date_to,
        )
        ordered = [
            {
                'product_id': row['product_id'],
                'product': row['product__name'] or 'Removed product',
                'quantity': row['quantity'] or 0,
                'orders': row['orders'],
            }
            for row in items.values('product_id', 'product__name')
            .annotate(quantity=Sum('quantity'), orders=Count('order', distinct=True))
            .order_by('-quantity')[:10]
        ]

        errors = logs.filter(category=ActivityLog.CATEGORY_ERROR)
        error_messages = Counter()
        for action, label, details in errors.values_list('action', 'target_label', 'details')[:self.MAX_ROWS]:
            message = details.get('message') if isinstance(details, dict) else ''
            error_messages[f'{action}: {(message or label or "")[:120]}'] += 1

        active = {
            (row['actor_role'] or ActivityLog.ROLE_GUEST): row['n']
            for row in logs.exclude(actor=None).values('actor_role')
            .annotate(n=Count('actor', distinct=True))
        }

        return Response({
            'top_searches': [
                {'query': term, 'count': n, 'no_results': empty.get(term, 0)}
                for term, n in searches.most_common(10)
            ],
            'searches_with_no_results': [
                {'query': term, 'count': n} for term, n in empty.most_common(10)
            ],
            'top_viewed': [
                {'product_id': row['target_id'], 'product': row['target_label'], 'count': row['count']}
                for row in viewed
            ],
            'top_added': [
                {
                    'product_id': row['target_id'], 'product': row['target_label'],
                    'count': row['count'], 'people': row['people'],
                }
                for row in added
            ],
            'abandoned_carts': self._abandoned_carts(logs),
            'top_ordered': ordered,
            'errors': {
                'count': errors.count(),
                'people': errors.exclude(actor=None).values('actor').distinct().count(),
                'top': [{'error': text, 'count': n} for text, n in error_messages.most_common(5)],
            },
            'active_people': active,
        })

    # A cart counts as left behind once this long has passed since anything
    # was last added to it, with no order since.
    ABANDONED_AFTER = timedelta(minutes=30)
    # Order times are the server's, add-to-cart times the phone's (sent up to
    # a minute later, or after a spell offline): an order placed up to this
    # long before the last add still counts as the order for that cart.
    CLOCK_SLACK = timedelta(minutes=30)
    ABANDONED_SHOWN = 15

    def _abandoned_carts(self, logs):
        """Customers who added products to the cart and did not order."""
        adds = (
            logs.filter(
                category=ActivityLog.CATEGORY_SHOPPING, action='Added To Cart',
                actor_role=ActivityLog.ROLE_CUSTOMER,
            )
            .exclude(actor=None)
            .order_by('-timestamp')
            .values_list('actor_id', 'actor_name', 'target_label', 'timestamp')[:self.MAX_ROWS]
        )
        carts = {}
        for actor_id, name, label, at in adds:  # newest first
            cart = carts.setdefault(actor_id, {'name': name, 'last_add_at': at, 'adds': []})
            cart['adds'].append((at, label))
        if not carts:
            return {'count': 0, 'people': []}

        from orders.models import Order  # local import keeps activities import-light
        last_order = dict(
            Order.objects.filter(user_id__in=carts).order_by().values('user_id')
            .annotate(last=Max('created_at')).values_list('user_id', 'last')
        )
        cutoff = timezone.now() - self.ABANDONED_AFTER
        left = []
        for actor_id, cart in carts.items():
            if cart['last_add_at'] > cutoff:
                continue  # perhaps still shopping
            ordered_at = last_order.get(actor_id)
            if ordered_at and ordered_at >= cart['last_add_at'] - self.CLOCK_SLACK:
                continue
            since = [(at, label) for at, label in cart['adds'] if not ordered_at or at > ordered_at]
            left.append({
                'actor_id': actor_id,
                'name': cart['name'],
                'products': list(dict.fromkeys(label for _, label in since))[:5],
                'adds': len(since),
                'last_add_at': cart['last_add_at'],
                'last_order_at': ordered_at,
            })

        left.sort(key=lambda cart: cart['last_add_at'], reverse=True)
        shown = left[:self.ABANDONED_SHOWN]
        phones = dict(
            User.objects.filter(id__in=[cart['actor_id'] for cart in shown])
            .values_list('id', 'profile__phone_number')
        )
        for cart in shown:
            cart['phone'] = phones.get(cart['actor_id']) or ''
        return {'count': len(left), 'people': shown}


# ─── Events reported by the app and the website ──────────────────────────────

MAX_EVENTS_PER_REQUEST = 50
# Events the app saved while offline keep their own time, within reason: a
# phone with its clock set wrong must not file a crash in 2031.
MAX_EVENT_AGE = timedelta(days=7)
MAX_CLOCK_AHEAD = timedelta(minutes=5)
# Shopping events are many and only interesting while fresh; errors a little
# longer, for comparing builds. Pruned at most once an hour.
SHOPPING_KEEP_DAYS = 90
ERROR_KEEP_DAYS = 180
_last_prune = 0.0

ERROR_ACTIONS = {
    'fatal': 'App Crashed',
    'render': 'Screen Crashed',
    'sync': 'Offline Change Refused',
    'js': 'App Error',
}


def _text(value, limit):
    return str(value if value is not None else '').strip()[:limit]


def _int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _prune_old_events():
    global _last_prune
    now = time.monotonic()
    if _last_prune and now - _last_prune < 3600:
        return
    _last_prune = now
    cutoff = timezone.now()
    ActivityLog.objects.filter(
        category=ActivityLog.CATEGORY_SHOPPING,
        timestamp__lt=cutoff - timedelta(days=SHOPPING_KEEP_DAYS),
    ).delete()
    ActivityLog.objects.filter(
        category=ActivityLog.CATEGORY_ERROR,
        timestamp__lt=cutoff - timedelta(days=ERROR_KEEP_DAYS),
    ).delete()


class ClientEventView(APIView):
    """
    POST /api/activities/events/

        {"events": [{"type": "search", "query": "refill", "results": 2, "at": "<ISO time>"}, …],
         "app": {"version": "1.1.0", "platform": "android", "os": "14", "device": "samsung SM-A245F"}}

    Event types:
        search        query, results        → Shopping / Searched
        product_view  product_id            → Shopping / Viewed Product
        add_to_cart   product_id, quantity  → Shopping / Added To Cart
        error         message, kind, screen, trail (the screens before, oldest
                      first), stack, fatal  → Error / App Crashed, Screen Crashed, …

    Signed-in or not: a crash on the login screen still counts, and guests
    browse the website shop. Product names come from the database, never from
    the request, so nobody can write made-up names into the admin's log.
    Unknown types and malformed events are skipped, not refused, so one bad
    event cannot block the rest of a batch from leaving the phone.
    """
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'client_events'

    def post(self, request):
        events = request.data.get('events') if isinstance(request.data, dict) else None
        if not isinstance(events, list):
            return Response({'detail': 'Send {"events": [...]}.'}, status=400)
        events = [e for e in events[:MAX_EVENTS_PER_REQUEST] if isinstance(e, dict)]

        app = request.data.get('app') if isinstance(request.data.get('app'), dict) else {}
        app_info = {
            key: _text(app.get(key), 60 if key == 'device' else 40)
            for key in ('version', 'platform', 'os', 'device')
            if app.get(key)
        }

        user = request.user if request.user and request.user.is_authenticated else None
        base = {
            'actor': user,
            'actor_name': display_name(user)[:150],
            'actor_role': role_for(user),
            'source': current_source(),
        }

        from products.models import Product  # local import keeps activities import-light
        product_ids = {
            _int(e.get('product_id')) for e in events
            if e.get('type') in ('product_view', 'add_to_cart')
        } - {None}
        products = dict(
            Product.objects.filter(id__in=product_ids).values_list('id', 'name')
        ) if product_ids else {}

        now = timezone.now()
        rows = []
        for event in events:
            row = self._row(event, products, app_info)
            if row is None:
                continue
            at = parse_datetime(str(event.get('at') or ''))
            if at is not None and timezone.is_naive(at):
                at = at.replace(tzinfo=dt_timezone.utc)
            when = at if at is not None and now - MAX_EVENT_AGE <= at <= now + MAX_CLOCK_AHEAD else now
            rows.append(ActivityLog(timestamp=min(when, now), **base, **row))

        if rows:
            ActivityLog.objects.bulk_create(rows)
        _prune_old_events()
        return Response({'accepted': len(rows)})

    @staticmethod
    def _row(event, products, app_info):
        kind = event.get('type')

        if kind == 'search':
            query = _text(event.get('query'), 100)
            if len(query) < 2:
                return None
            results = _int(event.get('results'))
            return {
                'category': ActivityLog.CATEGORY_SHOPPING,
                'action': 'Searched',
                'target_type': 'search',
                'target_label': query,
                'details': {'query': query, 'results': results},
            }

        if kind in ('product_view', 'add_to_cart'):
            product_id = _int(event.get('product_id'))
            name = products.get(product_id)
            if name is None:
                return None
            details = {}
            if kind == 'add_to_cart':
                details['quantity'] = max(_int(event.get('quantity')) or 1, 1)
            return {
                'category': ActivityLog.CATEGORY_SHOPPING,
                'action': 'Viewed Product' if kind == 'product_view' else 'Added To Cart',
                'target_type': 'product',
                'target_id': product_id,
                'target_label': name[:250],
                'details': details,
            }

        if kind == 'error':
            error_kind = _text(event.get('kind'), 20)
            fatal = bool(event.get('fatal'))
            action = ERROR_ACTIONS['fatal'] if fatal else ERROR_ACTIONS.get(error_kind, 'App Error')
            message = _text(event.get('message'), 500)
            screen = _text(event.get('screen'), 60)
            details = {'message': message or 'No message', **app_info}
            if screen:
                details['screen'] = screen
            # The screens before it, oldest first: how the person got there.
            trail = event.get('trail')
            if isinstance(trail, list):
                steps = [_text(step, 40) for step in trail[-10:] if isinstance(step, str) and step.strip()]
                if steps:
                    details['trail'] = ' → '.join(steps)[:400]
            stack = _text(event.get('stack'), 3000)
            if stack:
                details['stack'] = stack
            return {
                'category': ActivityLog.CATEGORY_ERROR,
                'action': action,
                'target_type': 'screen' if screen else '',
                'target_label': screen or message[:250],
                'details': details,
            }

        return None
