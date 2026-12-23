from django.db import models
from django.contrib.auth.models import User
from django.utils import timezone


class ActivityLog(models.Model):
    CATEGORY_ORDER = 'order'
    CATEGORY_RIDER = 'rider'
    CATEGORY_CUSTOMER = 'customer'
    CATEGORY_USER = 'user'
    CATEGORY_SETTINGS = 'settings'
    # Records that arrived wrong rather than actions somebody took: a number
    # already on file, a number that is not a number, an address with no house
    # on it. Kept apart from 'customer' because the admin reads this tab to find
    # work to do, and mixing it into the ordinary customer stream buries it.
    CATEGORY_DATA = 'data'
    # Shop catalogue edits: products and categories added, changed, removed.
    CATEGORY_PRODUCT = 'product'
    # What customers look at before they order: searches, product views,
    # add-to-cart. Reported by the app and the website, not by a server action.
    CATEGORY_SHOPPING = 'shopping'
    # Crashes and errors a person ran into: app crashes, server errors, offline
    # changes the server refused.
    CATEGORY_ERROR = 'error'
    # Screens and pages people opened, for following how far they get (shop,
    # product, cart, checkout). Many rows and individually dull, so the "All"
    # list leaves them out unless one person is being looked at.
    CATEGORY_SCREEN = 'screen'
    # Requests that never reached the server, or reached it too slowly: no
    # signal, server unreachable, timed out. Reported by the app and website
    # once the connection is back, since the server never saw them.
    CATEGORY_NETWORK = 'network'

    CATEGORIES = [
        (CATEGORY_ORDER, 'Order'),
        (CATEGORY_RIDER, 'Rider'),
        (CATEGORY_CUSTOMER, 'Customer'),
        (CATEGORY_USER, 'User'),
        (CATEGORY_SETTINGS, 'Settings'),
        (CATEGORY_DATA, 'Data Issue'),
        (CATEGORY_PRODUCT, 'Product'),
        (CATEGORY_SHOPPING, 'Shopping'),
        (CATEGORY_ERROR, 'Error'),
        (CATEGORY_SCREEN, 'Screen Visit'),
        (CATEGORY_NETWORK, 'Connection'),
    ]

    # Who the actor was when they did it. Stored rather than looked up, so the
    # filter stays one indexed column and a later role change does not rewrite
    # history. "guest" is nobody signed in: a failed login, a sign-up, a crash
    # on the login screen.
    ROLE_ADMIN = 'admin'
    ROLE_STAFF = 'staff'
    ROLE_RIDER = 'rider'
    ROLE_CUSTOMER = 'customer'
    ROLE_GUEST = 'guest'
    ROLES = [
        (ROLE_ADMIN, 'Admin'),
        (ROLE_STAFF, 'Staff'),
        (ROLE_RIDER, 'Rider'),
        (ROLE_CUSTOMER, 'Customer'),
        (ROLE_GUEST, 'Not signed in'),
    ]

    SOURCE_APP = 'app'
    SOURCE_WEB = 'web'
    SOURCES = [
        (SOURCE_APP, 'Mobile app'),
        (SOURCE_WEB, 'Website'),
    ]

    # A default rather than auto_now_add: events the app saved while offline
    # are filed at the time they happened, not the time they arrived.
    timestamp = models.DateTimeField(default=timezone.now, db_index=True)
    actor = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='activity_logs',
    )
    actor_name = models.CharField(max_length=150, blank=True)
    actor_role = models.CharField(max_length=10, choices=ROLES, blank=True)
    source = models.CharField(max_length=10, choices=SOURCES, blank=True)
    category = models.CharField(max_length=20, choices=CATEGORIES, db_index=True)
    action = models.CharField(max_length=100, db_index=True)
    target_type = models.CharField(max_length=50, blank=True)
    target_id = models.IntegerField(null=True, blank=True)
    target_label = models.CharField(max_length=250, blank=True)
    details = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ['-timestamp']
        indexes = [
            models.Index(fields=['category', 'timestamp']),
            models.Index(fields=['target_type', 'target_id']),
            models.Index(fields=['actor_role', 'timestamp']),
            models.Index(fields=['actor', 'timestamp']),
        ]

    def __str__(self):
        return f'[{self.category}] {self.action} by {self.actor_name} at {self.timestamp:%Y-%m-%d %H:%M}'


class UserPresence(models.Model):
    """
    When each person was last seen, and with what.

    One row per person, updated by activities.middleware at most every few
    minutes, so "who is using the app, and on which build" is one indexed
    read instead of a scan of the log. An empty app_version with app_seen_at
    set means an app build too old to say (from before version reporting).
    """
    user = models.OneToOneField(
        User, on_delete=models.CASCADE, primary_key=True, related_name='presence',
    )
    last_seen_at = models.DateTimeField(db_index=True)
    last_source = models.CharField(max_length=10, blank=True)
    app_seen_at = models.DateTimeField(null=True, blank=True)
    app_version = models.CharField(max_length=20, blank=True)
    # "android 14", "ios 17.5"
    platform = models.CharField(max_length=40, blank=True)
    # Phone model, e.g. "SM-A245F"
    device = models.CharField(max_length=60, blank=True)
    web_seen_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f'{self.user} last seen {self.last_seen_at:%Y-%m-%d %H:%M}'
