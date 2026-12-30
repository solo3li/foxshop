from django.urls import path
from .views_supervisor import (
    SupervisorStatsView,
    SupervisorDriverRadarView,
    SupervisorLiveOrdersDispatchView,
    SupervisorManualDispatchView,
    SupervisorDispatchSettingsView,
    SupervisorCashReconciliationView,
    SupervisorPayoutActionView,
    SupervisorRecordSettlementView,
    SupervisorDriversRosterView,
    SupervisorDriverActionView,
    SupervisorSettlementRoutesView,
    SupervisorToggleLargeOrderView,
    SupervisorAssignTeamView,
    SupervisorReviewAssistanceRequestView,
)
from .views_driver_detail import (
    SupervisorDriverDetailView,
    SupervisorDriverProfileUpdateView,
)
from .views_users import (
    SupervisorUsersDirectoryView,
    SupervisorUserDetailView,
)
from .views_agencies import (
    SupervisorFleetAgenciesView,
    SupervisorFleetAgencyDetailView,
    SupervisorAgencyActionView,
    SupervisorAgencyAssignDriverView,
    SupervisorAgencyCreateDriverView,
    SupervisorOwnFleetStoreDetailView,
    SupervisorAgencySettlementsListView,
    SupervisorAgencySettleView,
    SupervisorAgencySettlementReviewView,
    SupervisorStoreDeliveryModeView,
)
from .views_ops import (
    SupervisorTeamView,
    SupervisorTeamMemberDetailView,
    SupervisorAuditLogView,
    SupervisorPendingApprovalsView,
    SupervisorOpsAnalyticsView,
    SupervisorDeliveryZonesView,
    SupervisorMapSettingsView,
)

urlpatterns = [
    # Dashboard Fleet Overview Stats
    path('stats/', SupervisorStatsView.as_view(), name='supervisor-stats'),

    # Driver Radar & Live GPS Locations
    path('radar/', SupervisorDriverRadarView.as_view(), name='supervisor-driver-radar'),
    path('drivers/locations/', SupervisorDriverRadarView.as_view(), name='supervisor-drivers-locations'),

    # Live Orders Dispatch
    path('dispatch/orders/', SupervisorLiveOrdersDispatchView.as_view(), name='supervisor-dispatch-orders'),
    path('live-orders/', SupervisorLiveOrdersDispatchView.as_view(), name='supervisor-live-orders'),
    path('dispatch/assign/', SupervisorManualDispatchView.as_view(), name='supervisor-manual-dispatch'),
    path('dispatch/settings/', SupervisorDispatchSettingsView.as_view(), name='supervisor-dispatch-settings'),

    # Cash Reconciliation & Settlements
    path('cash/reconciliation/', SupervisorCashReconciliationView.as_view(), name='supervisor-cash-reconciliation'),
    path('cash/settle/', SupervisorRecordSettlementView.as_view(), name='supervisor-record-settlement'),
    path('cash/payouts/<uuid:payout_id>/action/', SupervisorPayoutActionView.as_view(), name='supervisor-payout-action'),

    # Drivers Roster & Management
    path('drivers/', SupervisorDriversRosterView.as_view(), name='supervisor-drivers-roster'),
    path('drivers/<str:driver_id>/detail/', SupervisorDriverDetailView.as_view(), name='supervisor-driver-detail'),
    path('drivers/<str:driver_id>/profile/', SupervisorDriverProfileUpdateView.as_view(), name='supervisor-driver-profile-update'),
    path('drivers/<str:driver_id>/action/', SupervisorDriverActionView.as_view(), name='supervisor-driver-action'),

    #  Ops Manager / Director Exclusive Endpoints (Talabat Architecture)
    path('ops/team/', SupervisorTeamView.as_view(), name='ops-team-list-create'),
    path('ops/team/<uuid:user_id>/', SupervisorTeamMemberDetailView.as_view(), name='ops-team-member-detail'),
    path('ops/users/', SupervisorUsersDirectoryView.as_view(), name='ops-users-directory'),
    path('ops/users/<uuid:user_id>/', SupervisorUserDetailView.as_view(), name='ops-user-detail'),
    path('agencies/', SupervisorFleetAgenciesView.as_view(), name='supervisor-agencies-list'),
    path('agencies/settlements/', SupervisorAgencySettlementsListView.as_view(), name='supervisor-agency-settlements-list'),
    path('agencies/settlements/<uuid:settlement_id>/review/', SupervisorAgencySettlementReviewView.as_view(), name='supervisor-agency-settlement-review'),
    path('agencies/<uuid:agency_id>/', SupervisorFleetAgencyDetailView.as_view(), name='supervisor-agency-detail'),
    path('agencies/<uuid:agency_id>/action/', SupervisorAgencyActionView.as_view(), name='supervisor-agency-action'),
    path('agencies/<uuid:agency_id>/assign-driver/', SupervisorAgencyAssignDriverView.as_view(), name='supervisor-agency-assign-driver'),
    path('agencies/<uuid:agency_id>/create-driver/', SupervisorAgencyCreateDriverView.as_view(), name='supervisor-agency-create-driver'),
    path('agencies/<uuid:agency_id>/settle/', SupervisorAgencySettleView.as_view(), name='supervisor-agency-settle'),
    path('own-fleet-stores/<uuid:store_id>/', SupervisorOwnFleetStoreDetailView.as_view(), name='supervisor-own-fleet-store-detail'),
    path('ops/audit-log/', SupervisorAuditLogView.as_view(), name='ops-audit-log'),
    path('ops/approvals/', SupervisorPendingApprovalsView.as_view(), name='ops-pending-approvals'),
    path('ops/approvals/<uuid:settlement_id>/', SupervisorPendingApprovalsView.as_view(), name='ops-approval-decision'),
    path('ops/analytics/', SupervisorOpsAnalyticsView.as_view(), name='ops-analytics-kpis'),
    path('ops/zones/', SupervisorDeliveryZonesView.as_view(), name='ops-delivery-zones'),
    path('ops/map-settings/', SupervisorMapSettingsView.as_view(), name='ops-map-settings'),
]

from apps.orders.views_returns import (
    SupervisorReturnsListView,
    SupervisorAssignReturnDriverView,
    SupervisorOrdersListView,
    SupervisorOrderDetailView,
    SupervisorOrderCreateReturnView,
    SupervisorReturnAssignTeamView,
)
from .views_stores import (
    SupervisorStoresListView,
    SupervisorStoresAnalyticsView,
    SupervisorStoreApplicationsView,
    SupervisorStoreDetailView,
    SupervisorStoreActionView,
    SupervisorZonePricingView,
    SupervisorZoneDetailActionView,
    SupervisorZoneSyncStoresView,
)

urlpatterns += [
    path('orders/', SupervisorOrdersListView.as_view(), name='supervisor-orders-list'),
    path('orders/<uuid:order_id>/', SupervisorOrderDetailView.as_view(), name='supervisor-order-detail'),
    path('orders/<uuid:order_id>/toggle-large/', SupervisorToggleLargeOrderView.as_view(), name='supervisor-order-toggle-large'),
    path('trips/<uuid:trip_id>/assign-team/', SupervisorAssignTeamView.as_view(), name='supervisor-trip-assign-team'),
    path('assistance-requests/<uuid:req_id>/review/', SupervisorReviewAssistanceRequestView.as_view(), name='supervisor-assistance-review'),
    path('orders/<uuid:order_id>/create-return/', SupervisorOrderCreateReturnView.as_view(), name='supervisor-order-create-return'),
    path('returns/', SupervisorReturnsListView.as_view(), name='supervisor-returns-list'),
    path('returns/<uuid:return_id>/assign-driver/', SupervisorAssignReturnDriverView.as_view(), name='supervisor-return-assign-driver'),
    path('returns/<uuid:return_id>/assign-team/', SupervisorReturnAssignTeamView.as_view(), name='supervisor-return-assign-team'),
    path('settlement-routes/', SupervisorSettlementRoutesView.as_view(), name='supervisor-settlement-routes'),
    path('stores/', SupervisorStoresListView.as_view(), name='supervisor-stores-list'),
    path('stores/analytics/', SupervisorStoresAnalyticsView.as_view(), name='supervisor-stores-analytics'),
    path('store-applications/', SupervisorStoreApplicationsView.as_view(), name='supervisor-store-applications'),
    path('stores/<uuid:store_id>/', SupervisorStoreDetailView.as_view(), name='supervisor-store-detail'),
    path('stores/<uuid:store_id>/action/', SupervisorStoreActionView.as_view(), name='supervisor-store-action'),
    path('stores/<uuid:store_id>/delivery-mode/', SupervisorStoreDeliveryModeView.as_view(), name='supervisor-store-delivery-mode'),
    path('pricing/zones/', SupervisorZonePricingView.as_view(), name='supervisor-zone-pricing'),
    path('pricing/zones/<uuid:zone_id>/', SupervisorZoneDetailActionView.as_view(), name='supervisor-zone-pricing-detail'),
    path('pricing/zones/<uuid:zone_id>/sync-stores/', SupervisorZoneSyncStoresView.as_view(), name='supervisor-zone-sync-stores'),
]
