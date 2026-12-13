from django.contrib import admin
from .models import ActivityLog, UserPresence


@admin.register(ActivityLog)
class ActivityLogAdmin(admin.ModelAdmin):
    list_display = ('timestamp', 'category', 'action', 'actor_name', 'actor_role', 'source', 'target_label')
    list_filter = ('category', 'actor_role', 'source', 'action')
    search_fields = ('actor_name', 'action', 'target_label')
    readonly_fields = ('timestamp', 'actor', 'actor_name', 'actor_role', 'source', 'category', 'action',
                       'target_type', 'target_id', 'target_label', 'details')
    ordering = ('-timestamp',)


@admin.register(UserPresence)
class UserPresenceAdmin(admin.ModelAdmin):
    list_display = ('user', 'last_seen_at', 'last_source', 'app_version', 'platform', 'device', 'web_seen_at')
    list_filter = ('last_source', 'app_version')
    search_fields = ('user__username', 'user__first_name', 'user__last_name', 'device')
    readonly_fields = ('user', 'last_seen_at', 'last_source', 'app_seen_at', 'app_version',
                       'platform', 'device', 'web_seen_at')
    ordering = ('-last_seen_at',)
