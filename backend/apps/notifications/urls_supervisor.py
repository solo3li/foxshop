from django.urls import path
from .views_supervisor import (
    SupervisorPushBroadcastView,
    SupervisorPushUsersSearchView,
)

urlpatterns = [
    path('broadcast/', SupervisorPushBroadcastView.as_view(), name='supervisor-push-broadcast'),
    path('users/', SupervisorPushUsersSearchView.as_view(), name='supervisor-push-users'),
]
