from django.core.management.base import BaseCommand
from apps.accounts.verified_archive import upsert_verified_point
from apps.orders.models import Order


class Command(BaseCommand):
    help = "Seeds VerifiedDeliveryAddress archive from completed orders and active restaurants."

    def handle(self, *args, **options):
        count = 0
        delivered = (
            Order.objects.filter(status=Order.Status.DELIVERED)
            .select_related('delivery_address', 'delivery_zone')
            .order_by('created_at')
        )
        for order in delivered:
            snap = order.delivery_address_snapshot or {}
            addr = order.delivery_address
            lat = snap.get('latitude') if snap.get('latitude') is not None else getattr(addr, 'latitude', None)
            lng = snap.get('longitude') if snap.get('longitude') is not None else getattr(addr, 'longitude', None)
            street = (snap.get('street') or getattr(addr, 'street', '') or '').strip()
            bldg = (snap.get('building_number') or getattr(addr, 'building_number', '') or '').strip()
            if lat is None or lng is None or not street:
                continue
            zone = order.delivery_zone
            rec = upsert_verified_point(
                lat=float(lat),
                lng=float(lng),
                street=street,
                building_number=bldg,
                district=(zone.name if zone else ''),
                city=(zone.city if zone else ''),
            )
            if rec:
                count += 1

        self.stdout.write(self.style.SUCCESS(f"SEEDED_VERIFIED_ARCHIVE count={count}"))
