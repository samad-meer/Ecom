"""
Logging for the admin's own settings screens: areas, discount tiers, delivery
statuses, plant prices, the shop catalogue.

Put LoggedWritesMixin before the DRF view class and every create, edit and
delete through that view lands in the activity log, naming what changed:

    class AdminAreaDetailView(LoggedWritesMixin, generics.RetrieveUpdateDestroyAPIView):
        log_noun = 'Area'
        watched_fields = ('name', 'is_active')

The actions read "Area Added", "Area Updated", "Area Deleted".
"""

from .models import ActivityLog
from .service import log


def changes(before: dict, obj, fields) -> dict:
    """{'price': '180.00 → 200.00'} for each field that changed."""
    return {
        field: f'{before[field]} → {getattr(obj, field, None)}'
        for field in fields
        if before.get(field) != getattr(obj, field, None)
    }


class LoggedWritesMixin:
    log_category = ActivityLog.CATEGORY_SETTINGS
    log_noun = ''
    # Fields worth naming when they change; the rest are noted only as edited.
    watched_fields = ()

    def _log(self, action, obj, details=None, pk=None):
        log(
            self.request.user, self.log_category, f'{self.log_noun} {action}',
            target_type=self.log_noun.lower().replace(' ', '_'), target_id=pk or obj.pk,
            target_label=str(getattr(obj, 'name', None) or obj)[:250],
            details=details or {},
        )

    def perform_create(self, serializer):
        self._log('Added', serializer.save())

    def perform_update(self, serializer):
        before = {f: getattr(serializer.instance, f, None) for f in self.watched_fields}
        obj = serializer.save()
        self._log('Updated', obj, changes(before, obj, self.watched_fields))

    def perform_destroy(self, instance):
        pk = instance.pk
        instance.delete()  # logged after, so a refused delete leaves no false record
        self._log('Deleted', instance, pk=pk)
