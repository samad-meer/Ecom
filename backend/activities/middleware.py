"""
Per-request context for the activity log, and what it notices on the way out.

1. Notes whether the request came from the mobile app or a browser, so every
   log() call during the request can file it without being told.
2. Keeps each signed-in person's last-seen time, and the app build on their
   phone, in UserPresence: written at most every few minutes per person.
3. When an API request ends in a server error (5xx), writes an 'error' row
   naming who hit it and where. Otherwise the only trace is a line in a server
   log nobody reads, and the admin hears about it only if someone rings up.
4. When the server turns down something a person tried to do (an order, a
   sign-up, a delivery update), writes an 'error' row with the reason they
   were shown, so the admin sees who got stuck and why without being told.
"""

import hashlib
import logging

from django.core.cache import cache
from django.utils import timezone

from .models import ActivityLog, UserPresence
from .service import (
    begin_request, end_request, log, parse_client_header, problem_logged, role_for, source_of,
)

logger = logging.getLogger(__name__)

# A person's last-seen time is written at most once per this many seconds per
# client, so a busy app costs one small write every few minutes, not one per
# request.
PRESENCE_EVERY = 300

# One refused-action or server-error row per person (or address), path and
# answer per this many seconds: a screen that retries in a loop must not fill
# the log.
REFUSAL_REPEAT_SECONDS = 60
REFUSED_STATUSES = {400, 403, 404, 409, 422, 429}
WRITE_METHODS = {'POST', 'PUT', 'PATCH', 'DELETE'}

# Refusals here are either recorded by the view itself or routine.
QUIET_PATHS = (
    '/api/auth/login/',            # 'Login Failed' is written by the view
    '/api/auth/token/refresh/',    # a lapsed sign-in, handled by the app
    '/api/auth/device/',           # push token, retried quietly
    '/api/auth/rider/location/',   # location pings
    '/api/activities/',            # the reports themselves
)

EXACT_ACTIONS = {
    '/api/orders/': 'Order Failed',
    '/api/orders/admin/': 'Order Failed',
}
# First match wins, so the longer prefixes come first.
PREFIX_ACTIONS = (
    ('/api/orders/delivery/visits/', 'Visit Not Saved'),
    ('/api/orders/delivery/', 'Delivery Update Refused'),
    ('/api/orders/', 'Order Change Refused'),
    ('/api/auth/register/', 'Sign Up Failed'),
    ('/api/auth/google/', 'Google Sign-In Failed'),
    ('/api/auth/addresses/', 'Address Not Saved'),
    ('/api/auth/profile/', 'Profile Not Saved'),
    ('/api/auth/change-password/', 'Password Change Failed'),
    ('/api/support/complaints/', 'Complaint Not Sent'),
    ('/api/ledger/', 'Payment Action Refused'),
)

# Keys whose text is the message itself, shown without the key in front.
_PLAIN_KEYS = {'detail', 'non_field_errors', 'error', 'message'}


def refusal_action(path: str) -> str:
    if path in EXACT_ACTIONS:
        return EXACT_ACTIONS[path]
    for prefix, action in PREFIX_ACTIONS:
        if path.startswith(prefix):
            return action
    return 'Action Refused'


def reason_text(data, limit=300) -> str:
    """A DRF error body as one line: "phone_number: Already registered; …"."""
    def walk(value):
        if isinstance(value, dict):
            parts = []
            for key, inner in value.items():
                if key == 'code':
                    continue
                text = walk(inner)
                if text:
                    parts.append(text if key in _PLAIN_KEYS else f'{key}: {text}')
            return '; '.join(parts)
        if isinstance(value, (list, tuple)):
            return '; '.join(text for text in (walk(v) for v in value) if text)
        return '' if value is None else str(value)
    return walk(data)[:limit]


def _attempted_name(response) -> str:
    """For someone not signed in (a sign-up), the name or number they typed."""
    try:
        drf_request = (getattr(response, 'renderer_context', None) or {}).get('request')
        data = getattr(drf_request, 'data', None)
        if hasattr(data, 'get'):
            for key in ('username', 'phone_number', 'phone', 'email'):
                value = data.get(key)
                if isinstance(value, str) and value.strip():
                    return value.strip()[:150]
    except Exception:
        pass
    return ''


def _client_ip(request) -> str:
    forwarded = request.META.get('HTTP_X_FORWARDED_FOR', '')
    return (forwarded.split(',')[0].strip() if forwarded else request.META.get('REMOTE_ADDR', '')) or '?'


class ActivityContextMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        source = source_of(request)
        token = begin_request(source)
        try:
            response = self.get_response(request)
            if request.path.startswith('/api/'):
                # Bookkeeping only: whatever goes wrong here must not change
                # the answer the person gets.
                try:
                    self._take_note(request, response, source)
                except Exception:
                    logger.exception('Activity bookkeeping failed for %s', request.path)
            return response
        finally:
            end_request(token)

    def _take_note(self, request, response, source):
        # DRF copies the user it authenticated onto the Django request, so the
        # person is known here even though JWT is checked inside the view.
        user = getattr(request, 'user', None)
        if not getattr(user, 'is_authenticated', False):
            user = None
        if user is not None:
            self._note_presence(request, user, source)
        if response.status_code >= 500:
            if self._first_in_a_while(request, response, user):
                self._record_server_error(request, response, user)
        elif self._is_refusal(request, response, user):
            if self._first_in_a_while(request, response, user):
                self._record_refusal(request, response, user)

    @staticmethod
    def _first_in_a_while(request, response, user) -> bool:
        """False when the same person met the same answer here a moment ago."""
        who = user.pk if user is not None else _client_ip(request)
        # Hashed: a path can be long or hold characters a cache key cannot.
        key = hashlib.sha1(
            f'{who}|{request.method}|{request.path}|{response.status_code}'.encode()
        ).hexdigest()
        return cache.add(f'refused:{key}', 1, REFUSAL_REPEAT_SECONDS)

    # ── Last seen ────────────────────────────────────────────────────────────

    @staticmethod
    def _note_presence(request, user, source):
        client = parse_client_header(request.META.get('HTTP_X_CLIENT', ''))
        version = client.get('version', '')
        if not cache.add(f'presence:{user.pk}:{source}:{version}', 1, PRESENCE_EVERY):
            return
        now = timezone.now()
        values = {'last_seen_at': now, 'last_source': source}
        if source == ActivityLog.SOURCE_APP:
            values['app_seen_at'] = now
            # Builds from before version reporting send no header: leave what
            # is on file rather than blank out a version seen earlier.
            if version:
                values['app_version'] = version
                values['platform'] = client.get('platform', '')
                values['device'] = client.get('device', '')
        elif source == ActivityLog.SOURCE_WEB:
            values['web_seen_at'] = now
        try:
            UserPresence.objects.update_or_create(user=user, defaults=values)
        except Exception:
            logger.exception('Failed to note when %s was last seen', user.pk)

    # ── Server errors ────────────────────────────────────────────────────────

    @staticmethod
    def _record_server_error(request, response, user):
        log(
            user,
            ActivityLog.CATEGORY_ERROR,
            'Server Error',
            target_type='request',
            target_label=f'{request.method} {request.path}'[:250],
            details={
                'status': response.status_code,
                'method': request.method,
                'path': request.path[:200],
            },
        )

    # ── Refused actions ──────────────────────────────────────────────────────

    @staticmethod
    def _is_refusal(request, response, user) -> bool:
        if request.method not in WRITE_METHODS or response.status_code not in REFUSED_STATUSES:
            return False
        # Only answers a view gave on purpose carry .data; a replayed offline
        # write or an Idempotency-Key clash is a plain response and is skipped.
        if not hasattr(response, 'data'):
            return False
        if request.path.startswith(QUIET_PATHS):
            return False
        # Admins see the message on their own screen; the log is for watching
        # everyone else.
        if role_for(user) == ActivityLog.ROLE_ADMIN:
            return False
        # The view already wrote a data-issue or error row for this request.
        return not problem_logged()

    @staticmethod
    def _record_refusal(request, response, user):
        action = refusal_action(request.path)
        attempted = '' if user is not None else _attempted_name(response)
        log(
            user,
            ActivityLog.CATEGORY_ERROR,
            action,
            target_type='request',
            target_label=f'{request.method} {request.path}'[:250],
            details={
                'reason': reason_text(response.data) or f'Refused ({response.status_code})',
                'status': response.status_code,
                'path': request.path[:200],
            },
            actor_name=attempted or None,
        )
