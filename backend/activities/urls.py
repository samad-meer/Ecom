from django.urls import path
from .views import (
    ActivityExportView, ActivityInsightsView, ActivityLogListView, ClientEventView, PeopleView,
)

urlpatterns = [
    path('', ActivityLogListView.as_view(), name='activity-log-list'),
    path('export/', ActivityExportView.as_view(), name='activity-export'),
    path('insights/', ActivityInsightsView.as_view(), name='activity-insights'),
    path('people/', PeopleView.as_view(), name='activity-people'),
    path('events/', ClientEventView.as_view(), name='activity-events'),
]
