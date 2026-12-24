from django.db.models.signals import post_save, post_delete
from django.dispatch import receiver
from django.contrib.auth import get_user_model
from apps.restaurants.models import Restaurant, StoreSector, DeliveryZone
from apps.menus.models import MenuItem
from apps.promotions.models import PromoBanner, Coupon
from apps.notifications.models import Notification
from core.cache_utils import (
    invalidate_sectors_cache,
    invalidate_zones_cache,
    invalidate_catalog_versions,
    invalidate_coupons_cache,
    invalidate_auth_user_cache,
    invalidate_unread_notif_cache,
)
from apps.menus.meilisearch_service import (
    sync_restaurant_to_meili,
    delete_restaurant_from_meili,
    sync_menu_item_to_meili,
    delete_menu_item_from_meili,
)


@receiver(post_save, sender=Restaurant)
def on_restaurant_save(sender, instance, **kwargs):
    sync_restaurant_to_meili(instance)


@receiver(post_delete, sender=Restaurant)
def on_restaurant_delete(sender, instance, **kwargs):
    delete_restaurant_from_meili(instance.id)


@receiver(post_save, sender=MenuItem)
def on_menu_item_save(sender, instance, **kwargs):
    sync_menu_item_to_meili(instance)


@receiver(post_delete, sender=MenuItem)
def on_menu_item_delete(sender, instance, **kwargs):
    delete_menu_item_from_meili(instance.id)


@receiver([post_save, post_delete], sender=StoreSector)
def on_sector_change(sender, instance, **kwargs):
    invalidate_sectors_cache()


@receiver([post_save, post_delete], sender=DeliveryZone)
def on_zone_change(sender, instance, **kwargs):
    invalidate_zones_cache()


@receiver([post_save, post_delete], sender=PromoBanner)
def on_banner_change(sender, instance, **kwargs):
    invalidate_catalog_versions(search=False, home=True, restaurants=False)


@receiver([post_save, post_delete], sender=Coupon)
def on_coupon_change(sender, instance, **kwargs):
    invalidate_coupons_cache()


@receiver([post_save, post_delete], sender=Notification)
def on_notification_change(sender, instance, **kwargs):
    invalidate_unread_notif_cache(instance.user_id)


@receiver([post_save, post_delete], sender=get_user_model())
def on_user_change(sender, instance, **kwargs):
    invalidate_auth_user_cache(instance.id)
