"""
Central logging service. Import and call log() from any Django view or signal.

Usage:
    from activities.service import log

    log(request.user, 'order', 'Order Created', target_type='order',
        target_id=order.id, target_label=f'Order #{order.id}',
        details={'customer': order.customer_name, 'total': str(order.total_price)})

Every row also records the actor's role (customer, rider, staff, admin, or
guest when nobody is signed in) and whether the request came from the mobile
app or the website, so the activity page can filter by who did what and where.
"""

import contextvars
import logging
import re

from .models import ActivityLog

logger = logging.getLogger(__name__)

# Set for the length of each request by activities.middleware, so log() calls
# deep inside a view know where the request came from without being told, and
# the middleware knows afterwards whether the view already recorded a problem.
# A dict rather than separate values: a flag set inside the view must be seen
# by the middleware even if the view ran in a copied context.
_request_state = contextvars.ContextVar('activity_request', default=None)

_PROBLEM_CATEGORIES = {ActivityLog.CATEGORY_DATA, ActivityLog.CATEGORY_ERROR}

# New app builds send "century-app/1.1.0 (android 14; samsung SM-A245F)".
_CLIENT_HEADER = re.compile(r'^century-app/(?P<version>[^\s(;]+)\s*(?:\((?P<inside>[^)]*)\))?', re.I)


def role_for(user) -> str:
    """The role a person acts in: admin, staff, rider, customer, or guest."""
    if user is None or not getattr(user, 'is_authenticated', False):
        return ActivityLog.ROLE_GUEST
    if user.is_staff or user.is_superuser:
        return ActivityLog.ROLE_ADMIN
    profile = getattr(user, 'profile', None)
    user_type = getattr(profile, 'user_type', '') or ''
    return {
        'delivery_boy': ActivityLog.ROLE_RIDER,
        'staff': ActivityLog.ROLE_STAFF,
        'admin': ActivityLog.ROLE_ADMIN,
    }.get(user_type, ActivityLog.ROLE_CUSTOMER)


def source_of(request) -> str:
    """'app' for the mobile app, 'web' for a browser, '' when it cannot tell.

    New app builds say so in an X-Client header. Builds already on phones do
    not, but React Native's HTTP stack has its own user agent (okhttp on
    Android, CFNetwork on iOS), which no browser sends.
    """
    meta = getattr(request, 'META', {}) or {}
    if meta.get('HTTP_X_CLIENT', '').lower().startswith('century-app'):
        return ActivityLog.SOURCE_APP
    agent = meta.get('HTTP_USER_AGENT', '').lower()
    if any(mark in agent for mark in ('okhttp', 'cfnetwork', 'dalvik', 'expo')):
        return ActivityLog.SOURCE_APP
    if 'mozilla' in agent:
        return ActivityLog.SOURCE_WEB
    return ''


def parse_client_header(value: str) -> dict:
    """{'version', 'platform', 'device'} from the app's X-Client header, or {}."""
    match = _CLIENT_HEADER.match((value or '').strip())
    if not match:
        return {}
    parts = [part.strip() for part in (match.group('inside') or '').split(';')]
    return {
        'version': match.group('version')[:20],
        'platform': parts[0][:40] if parts else '',
        'device': parts[1][:60] if len(parts) > 1 else '',
    }


def begin_request(source: str):
    """Returns a token for end_request. Used by the middleware."""
    return _request_state.set({'source': source, 'problem': False})


def end_request(token) -> None:
    _request_state.reset(token)


def current_source() -> str:
    state = _request_state.get()
    return state['source'] if state else ''


def problem_logged() -> bool:
    """Whether this request has already written a data-issue or error row."""
    state = _request_state.get()
    return bool(state and state['problem'])


def display_name(user) -> str:
    if not user:
        return ''
    return user.get_full_name() or user.username


def log(
    actor,
    category: str,
    action: str,
    *,
    target_type: str = '',
    target_id: int | None = None,
    target_label: str = '',
    details: dict | None = None,
    actor_name: str | None = None,
) -> ActivityLog | None:
    """Write one row. Never raises: a failed log must not fail the request."""
    try:
        if actor is not None and not getattr(actor, 'is_authenticated', False):
            actor = None
        state = _request_state.get()
        if state is not None and category in _PROBLEM_CATEGORIES:
            state['problem'] = True
        return ActivityLog.objects.create(
            actor=actor,
            actor_name=(actor_name if actor_name is not None else display_name(actor))[:150],
            actor_role=role_for(actor),
            source=current_source(),
            category=category,
            action=action[:100],
            target_type=target_type,
            target_id=target_id,
            target_label=(target_label or '')[:250],
            details=details or {},
        )
    except Exception:
        logger.exception('Failed to write activity log')
        return None


def log_data_issue(
    actor,
    action: str,
    *,
    target_type: str = '',
    target_id: int | None = None,
    target_label: str = '',
    details: dict | None = None,
) -> ActivityLog | None:
    """
    Record a record that arrived wrong, so an admin can go and fix it.

    Separate from log() only to keep the category off every call site — these
    are written from validation paths where the request is about to fail, and
    the point is that the failure leaves a trace instead of vanishing into a
    400 that only the person typing ever sees.

    `actor` is None for signup, where nobody is logged in yet; the attempted
    name travels in `details` instead so the row still says who it was.
    """
    return log(
        actor,
        ActivityLog.CATEGORY_DATA,
        action,
        target_type=target_type,
        target_id=target_id,
        target_label=target_label,
        details=details,
    )
