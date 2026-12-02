"""
Make a repeated write harmless.

The phone app keeps orders, deliveries and payments in an outbox while it is
offline and sends them when the signal comes back. Every one of them carries an
``Idempotency-Key`` header: a random id the phone made when the write was first
saved, and which it reuses for every later attempt at that same write.

Why the repeat is needed at all: a send can reach the server, be saved, and then
lose its answer on the way back. The phone cannot tell that apart from a send
that never arrived, so it must try again. Without this middleware that second
try would create a second order, or record the same cash twice.

What happens to a write that carries the header:

* First time the key is seen, the request runs as normal. A 2xx answer is
  stored against the key. Anything else (validation errors, server errors)
  leaves nothing stored, so a later try runs again from scratch; those answers
  mean nothing was saved.
* The key is seen again after a stored 2xx: the stored answer is sent back and
  the view does not run. The response carries ``Idempotent-Replayed: true``.
* The key is seen again while the first copy is still running: 409, and the
  phone tries again a little later.

Requests without the header (the web admin, older app builds) are untouched.
"""

import logging
import re
import time
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.http import HttpResponse, JsonResponse
from django.utils import timezone

logger = logging.getLogger('api')

WRITE_METHODS = {'POST', 'PUT', 'PATCH', 'DELETE'}
KEY_PATTERN = re.compile(r'^[A-Za-z0-9_-]{8,64}$')

# Answers bigger than this are not kept. Order and payment answers are a few
# kilobytes; this only stops something unexpected from filling the table.
MAX_STORED_BYTES = 512 * 1024

# How long a key is remembered. The phone stops retrying long before this.
KEEP_FOR = timedelta(days=7)

# A record left "in progress" this long belongs to a request that died
# (the worker was killed mid-request). Its key may be used again.
STALE_AFTER = timedelta(minutes=10)

_CLEANUP_EVERY_SECONDS = 3600
_last_cleanup = 0.0


def _user_id(request):
    """
    The id of the user the request's bearer token belongs to, or None.

    This runs before DRF, so ``request.user`` is still anonymous here; the
    token has to be read the same way DRF will read it.
    """
    from rest_framework_simplejwt.authentication import JWTAuthentication

    try:
        result = JWTAuthentication().authenticate(request)
    except Exception:
        return None
    if not result:
        return None
    user, _token = result
    return user.pk


def _cleanup_old_records():
    """Delete expired keys, at most once an hour per worker process."""
    global _last_cleanup
    now = time.monotonic()
    if now - _last_cleanup < _CLEANUP_EVERY_SECONDS:
        return
    _last_cleanup = now
    from orders.models import IdempotencyRecord

    try:
        IdempotencyRecord.objects.filter(created_at__lt=timezone.now() - KEEP_FOR).delete()
    except Exception:
        logger.exception('Could not delete old idempotency records')


def _replay(record):
    response = HttpResponse(
        record.response_body,
        status=record.status_code or 200,
        content_type=record.content_type or 'application/json',
    )
    response['Idempotent-Replayed'] = 'true'
    return response


class IdempotencyMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        key = request.META.get('HTTP_IDEMPOTENCY_KEY', '').strip()
        if not key or request.method not in WRITE_METHODS or not request.path.startswith('/api/'):
            return self.get_response(request)

        if not KEY_PATTERN.match(key):
            return JsonResponse({'detail': 'Invalid Idempotency-Key header.'}, status=400)

        user_id = _user_id(request)
        if user_id is None:
            # Not signed in, or the token has expired. The view answers 401 and
            # the phone refreshes its token and sends the same key again, so
            # there is nothing to remember yet.
            return self.get_response(request)

        from orders.models import IdempotencyRecord

        _cleanup_old_records()

        try:
            with transaction.atomic():
                record = IdempotencyRecord.objects.create(
                    key=key,
                    user_id=user_id,
                    method=request.method,
                    path=request.path[:255],
                )
        except IntegrityError:
            existing = IdempotencyRecord.objects.filter(key=key).first()
            if existing is None:
                # Deleted between our insert and this read (its first copy
                # failed). Ask the phone to send it again.
                return JsonResponse({'detail': 'Please retry.'}, status=409)
            if (existing.user_id != user_id
                    or existing.method != request.method
                    or existing.path != request.path[:255]):
                return JsonResponse(
                    {'detail': 'This request id was already used for a different request.'},
                    status=422,
                )
            if existing.state == IdempotencyRecord.DONE:
                return _replay(existing)
            if existing.created_at < timezone.now() - STALE_AFTER:
                # The first copy never finished. Run this one in its place.
                existing.delete()
                return self.__call__(request)
            return JsonResponse(
                {'detail': 'This change is still being saved. Please wait.'},
                status=409,
            )

        try:
            response = self.get_response(request)
        except Exception:
            record.delete()
            raise

        if not 200 <= response.status_code < 300:
            # An error means nothing was saved. Forget the key so a later try
            # runs the request again from scratch.
            record.delete()
            return response

        content_type = (response.get('Content-Type') or '')[:100]
        content = '{}'
        if not getattr(response, 'streaming', False) and len(response.content) <= MAX_STORED_BYTES:
            try:
                content = response.content.decode('utf-8')
            except UnicodeDecodeError:
                pass
        if content == '{}':
            # The write did happen, so the key must still block a second copy,
            # even though this answer is not kept word for word.
            content_type = 'application/json'

        record.state = IdempotencyRecord.DONE
        record.status_code = response.status_code
        record.content_type = content_type
        record.response_body = content
        record.save(update_fields=['state', 'status_code', 'content_type', 'response_body'])
        return response
