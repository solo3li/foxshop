import os
import uuid
import re
from io import BytesIO
from rest_framework import generics, viewsets, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from decimal import Decimal, InvalidOperation
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import InMemoryUploadedFile
from django.db import transaction
from django.db.models import Count, Q
from core.cache_utils import (
    PreSerializedJSONResponse,
    dumps_json_bytes,
    get_cached_bytes,
    get_menu_version,
    get_request_origin,
    get_search_version,
    hydrate_bytes_origin,
    normalize_bytes_origin,
    set_cached_bytes,
    strip_vary_cookie,
)
from core.image_utils import build_imgproxy_url
from .models import MenuCategory, MenuItem, ModifierGroup, Modifier
from .serializers import (
    MenuCategoryWithItemsSerializer,
    MenuItemSerializer,
    MenuCategorySerializer,
    MerchantModifierGroupSerializer,
)
from rest_framework.exceptions import ValidationError
from apps.restaurants.models import Restaurant
from apps.restaurants.views import invalidate_search_cache


class CustomerRestaurantMenuListView(generics.ListAPIView):
    serializer_class = MenuCategoryWithItemsSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        restaurant_id = self.kwargs.get('restaurant_id')
        return MenuCategory.objects.filter(restaurant_id=restaurant_id).select_related('restaurant').prefetch_related(
            'items__category__restaurant',
            'items__category__modifier_groups__modifiers',
            'items__modifier_groups__modifiers',
            'items__shared_modifier_groups__modifiers',
        )

    def list(self, request, *args, **kwargs):
        restaurant_id = str(self.kwargs.get('restaurant_id'))
        ver = get_menu_version(restaurant_id)
        origin = get_request_origin(request)
        cache_key = f'foxshop:menu:v{ver}:{restaurant_id}'

        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            resp = PreSerializedJSONResponse(
                hydrate_bytes_origin(cached_bytes, origin),
                status=status.HTTP_200_OK,
                headers={
                    'X-Cache': 'HIT',
                    'Cache-Control': 'public, max-age=120, stale-while-revalidate=300',
                },
            )
            return strip_vary_cookie(resp)

        queryset = self.filter_queryset(self.get_queryset())
        serializer = self.get_serializer(queryset, many=True)
        raw_bytes = dumps_json_bytes(serializer.data)
        set_cached_bytes(cache_key, normalize_bytes_origin(raw_bytes, origin), 300)

        resp = PreSerializedJSONResponse(
            raw_bytes,
            status=status.HTTP_200_OK,
            headers={
                'X-Cache': 'MISS',
                'Cache-Control': 'public, max-age=120, stale-while-revalidate=300',
            },
        )
        return strip_vary_cookie(resp)


class CustomerMenuItemDetailView(generics.RetrieveAPIView):
    serializer_class = MenuItemSerializer
    permission_classes = [permissions.AllowAny]
    queryset = MenuItem.objects.select_related('category__restaurant').prefetch_related(
        'modifier_groups__modifiers',
        'shared_modifier_groups__modifiers',
        'category__modifier_groups__modifiers',
    ).all()
    lookup_field = 'id'

    def retrieve(self, request, *args, **kwargs):
        item_id = str(kwargs.get(self.lookup_field))
        ver = get_search_version()
        origin = get_request_origin(request)
        cache_key = f'foxshop:menu_item:v{ver}:{item_id}'

        cached_bytes = get_cached_bytes(cache_key)
        if cached_bytes is not None:
            resp = PreSerializedJSONResponse(
                hydrate_bytes_origin(cached_bytes, origin),
                status=status.HTTP_200_OK,
                headers={
                    'X-Cache': 'HIT',
                    'Cache-Control': 'public, max-age=120, stale-while-revalidate=300',
                },
            )
            return strip_vary_cookie(resp)

        instance = self.get_object()
        serializer = self.get_serializer(instance)
        raw_bytes = dumps_json_bytes(serializer.data)
        set_cached_bytes(cache_key, normalize_bytes_origin(raw_bytes, origin), 300)

        resp = PreSerializedJSONResponse(
            raw_bytes,
            status=status.HTTP_200_OK,
            headers={
                'X-Cache': 'MISS',
                'Cache-Control': 'public, max-age=120, stale-while-revalidate=300',
            },
        )
        return strip_vary_cookie(resp)


class MerchantMenuCategoryViewSet(viewsets.ModelViewSet):
    serializer_class = MenuCategorySerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        if self.request.user.is_staff or getattr(self.request.user, 'role', '') == 'ADMIN':
            qs = MenuCategory.objects.all()
        else:
            qs = MenuCategory.objects.filter(restaurant__owner=self.request.user)
        return qs.annotate(items_count=Count('items', distinct=True)).prefetch_related('modifier_groups').order_by('order', 'name')

    def perform_create(self, serializer):
        restaurant = serializer.validated_data.get('restaurant')
        if not restaurant:
            restaurant = Restaurant.objects.filter(owner=self.request.user).first()
            if not restaurant:
                raise ValidationError({'error': 'لا يوجد مطعم مرتبط بحسابك لإضافة تصنيف إليه'})
        inst = serializer.save(restaurant=restaurant)
        invalidate_search_cache(restaurant_id=inst.restaurant_id)

    def perform_update(self, serializer):
        inst = serializer.save()
        invalidate_search_cache(restaurant_id=inst.restaurant_id)

    def perform_destroy(self, instance):
        rid = instance.restaurant_id
        instance.delete()
        invalidate_search_cache(restaurant_id=rid)


class MerchantMenuItemViewSet(viewsets.ModelViewSet):
    serializer_class = MenuItemSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = (MultiPartParser, FormParser, JSONParser)

    def get_queryset(self):
        if self.request.user.is_staff or getattr(self.request.user, 'role', '') == 'ADMIN':
            qs = MenuItem.objects.all()
        else:
            qs = MenuItem.objects.filter(category__restaurant__owner=self.request.user)
        return (
            qs.select_related('category__restaurant')
            .prefetch_related(
                'modifier_groups__modifiers',
                'shared_modifier_groups__modifiers',
                'category__modifier_groups__modifiers',
            )
            .order_by('name')
        )

    def perform_create(self, serializer):
        category = serializer.validated_data.get('category')
        if not category:
            raise ValidationError({'category': 'التصنيف مطلوب'})
        if not (self.request.user.is_staff or getattr(self.request.user, 'role', '') == 'ADMIN'):
            if category.restaurant.owner != self.request.user:
                raise ValidationError({'category': 'ليس لديك صلاحية لإضافة صنف لهذا التصنيف'})
        inst = serializer.save()
        invalidate_search_cache(restaurant_id=inst.category.restaurant_id)

    def perform_update(self, serializer):
        inst = serializer.save()
        invalidate_search_cache(restaurant_id=inst.category.restaurant_id)

    def perform_destroy(self, instance):
        rid = instance.category.restaurant_id
        instance.delete()
        invalidate_search_cache(restaurant_id=rid)


class MerchantMenuItemImageUploadView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        file_obj = request.FILES.get('image') or request.FILES.get('file')
        if not file_obj:
            return Response({'error': 'لم يتم إرسال أي ملف صورة'}, status=status.HTTP_400_BAD_REQUEST)

        # Allowed extensions
        allowed_extensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif']
        ext = os.path.splitext(file_obj.name)[1].lower()
        if ext not in allowed_extensions:
            return Response({
                'error': f'صيغة الملف غير مدعومة. الصيغ المسموحة هي: {", ".join(allowed_extensions)}'
            }, status=status.HTTP_400_BAD_REQUEST)

        # Max size: 10MB
        if file_obj.size > 10 * 1024 * 1024:
            return Response({'error': 'حجم الصورة يتجاوز الحد الأقصى المسموح (10 ميجابايت)'}, status=status.HTTP_400_BAD_REQUEST)

        upload_file = file_obj
        try:
            from PIL import Image, ImageOps
            if ext != '.gif':
                if hasattr(file_obj, 'seek'):
                    file_obj.seek(0)
                with Image.open(file_obj) as img:
                    img = ImageOps.exif_transpose(img)
                    if img.mode in ('RGBA', 'LA', 'P'):
                        img = img.convert('RGBA')
                    elif img.mode != 'RGB':
                        img = img.convert('RGB')
                    img.thumbnail((800, 800), Image.Resampling.LANCZOS)
                    output = BytesIO()
                    img.save(output, format='WEBP', quality=78, method=4)
                    size = output.tell()
                    output.seek(0)
                    base_name = os.path.splitext(re.sub(r'[^a-zA-Z0-9_\.-]', '_', file_obj.name))[0] or 'item'
                    upload_file = InMemoryUploadedFile(
                        file=output,
                        field_name='image',
                        name=f'{base_name}.webp',
                        content_type='image/webp',
                        size=size,
                        charset=None,
                    )
        except Exception:
            if hasattr(file_obj, 'seek'):
                try:
                    file_obj.seek(0)
                except Exception:
                    pass
            upload_file = file_obj

        clean_name = re.sub(r'[^a-zA-Z0-9_\.-]', '_', upload_file.name)
        filename = f"menu_items/{uuid.uuid4().hex[:10]}_{clean_name}"
        saved_path = default_storage.save(filename, upload_file)
        raw_url = default_storage.url(saved_path)
        url = build_imgproxy_url(raw_url, request=request, width=500, height=500, quality=75) or raw_url

        return Response({
            'url': url,
            'path': saved_path,
            'filename': upload_file.name,
            'message': 'تم رفع صورة الصنف بنجاح'
        }, status=status.HTTP_201_CREATED)


class MerchantToggleItemAvailabilityView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            item = MenuItem.objects.get(pk=pk, category__restaurant__owner=request.user)
        except MenuItem.DoesNotExist:
            return Response({'error': 'الصنف غير موجود أو ليس لديك صلاحية'}, status=status.HTTP_404_NOT_FOUND)

        item.is_available = not item.is_available
        item.save(update_fields=['is_available'])
        invalidate_search_cache(restaurant_id=item.category.restaurant_id)
        return Response({
            'item_id': item.id,
            'is_available': item.is_available,
            'message': f"تم تحويل حالة الصنف إلى {'متوفر' if item.is_available else 'غير متوفر (86)'}"
        })


class MerchantQuickStockUpdateView(APIView):
    """PATCH /api/v1/merchant/menu/items/<uuid:pk>/stock/"""

    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, pk):
        try:
            item = MenuItem.objects.get(pk=pk, category__restaurant__owner=request.user)
        except MenuItem.DoesNotExist:
            return Response({'error': 'الصنف غير موجود أو ليس لديك صلاحية'}, status=status.HTTP_404_NOT_FOUND)

        update_fields = []
        if 'is_stock_tracked' in request.data:
            item.is_stock_tracked = bool(request.data.get('is_stock_tracked'))
            update_fields.append('is_stock_tracked')

        if 'stock_quantity' in request.data:
            try:
                qty = Decimal(str(request.data.get('stock_quantity')))
            except (InvalidOperation, ValueError, TypeError):
                return Response({'error': 'قيمة الكمية غير صالحة'}, status=status.HTTP_400_BAD_REQUEST)
            if qty < Decimal('0'):
                return Response({'error': 'لا يمكن أن تكون كمية المخزون سالبة'}, status=status.HTTP_400_BAD_REQUEST)
            item.stock_quantity = qty.quantize(Decimal('0.01'))
            update_fields.append('stock_quantity')

        if 'is_available' in request.data:
            item.is_available = bool(request.data.get('is_available'))
            update_fields.append('is_available')

        if update_fields:
            item.save(update_fields=update_fields)
            invalidate_search_cache(restaurant_id=item.category.restaurant_id)

        return Response(MenuItemSerializer(item, context={'request': request}).data)


class MerchantModifierGroupViewSet(viewsets.ModelViewSet):
    """Store-level reusable modifier groups supporting attachment to MenuCategory and MenuItem."""

    serializer_class = MerchantModifierGroupSerializer
    permission_classes = [permissions.IsAuthenticated]

    def _get_merchant_restaurant(self):
        return Restaurant.objects.filter(owner=self.request.user).first()

    def get_queryset(self):
        if self.request.user.is_staff or getattr(self.request.user, 'role', '') == 'ADMIN':
            qs = ModifierGroup.objects.all()
        else:
            qs = ModifierGroup.objects.filter(
                Q(restaurant__owner=self.request.user)
                | Q(menu_item__category__restaurant__owner=self.request.user)
            ).distinct()
        return qs.prefetch_related('modifiers', 'categories', 'items', 'menu_item').order_by('sort_order', 'name')

    def _sync_group_relations(self, group: ModifierGroup, data: dict, restaurant: Restaurant):
        # Sync nested modifiers list if provided
        if isinstance(data.get('modifiers'), list):
            incoming = data.get('modifiers') or []
            keep_ids = []
            for idx, m in enumerate(incoming):
                m_name = str(m.get('name') or '').strip()
                if not m_name:
                    continue
                try:
                    delta = Decimal(str(m.get('price_delta', '0') or '0')).quantize(Decimal('0.01'))
                except (InvalidOperation, ValueError, TypeError):
                    delta = Decimal('0.00')
                m_avail = bool(m.get('is_available', True))
                m_sort = int(m.get('sort_order', idx) or idx)
                m_id = m.get('id')
                if m_id:
                    mod_obj = Modifier.objects.filter(id=m_id, group=group).first()
                    if mod_obj:
                        mod_obj.name = m_name
                        mod_obj.price_delta = delta
                        mod_obj.is_available = m_avail
                        mod_obj.sort_order = m_sort
                        mod_obj.save()
                        keep_ids.append(mod_obj.id)
                        continue
                new_mod = Modifier.objects.create(
                    group=group,
                    name=m_name,
                    price_delta=delta,
                    is_available=m_avail,
                    sort_order=m_sort,
                )
                keep_ids.append(new_mod.id)
            group.modifiers.exclude(id__in=keep_ids).delete()

        # Sync categories M2M
        if 'category_ids' in data and isinstance(data.get('category_ids'), list):
            cat_ids = [cid for cid in data['category_ids'] if cid]
            valid_cats = MenuCategory.objects.filter(id__in=cat_ids, restaurant=restaurant)
            group.categories.set(valid_cats)

        # Sync items M2M
        if 'item_ids' in data and isinstance(data.get('item_ids'), list):
            item_ids = [iid for iid in data['item_ids'] if iid]
            valid_items = MenuItem.objects.filter(id__in=item_ids, category__restaurant=restaurant)
            group.items.set(valid_items)
            if group.menu_item_id and str(group.menu_item_id) not in {str(v.id) for v in valid_items}:
                group.menu_item = None
                group.save(update_fields=['menu_item'])

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        restaurant = self._get_merchant_restaurant()
        if not restaurant:
            return Response({'error': 'لا يوجد متجر مرتبط بحسابك'}, status=status.HTTP_400_BAD_REQUEST)

        name = str(request.data.get('name') or '').strip()
        if not name:
            return Response({'error': 'اسم مجموعة الإضافات مطلوب'}, status=status.HTTP_400_BAD_REQUEST)

        is_required = bool(request.data.get('is_required', False))
        min_sel = max(0, int(request.data.get('min_selections', 1 if is_required else 0) or 0))
        max_sel = max(min_sel, int(request.data.get('max_selections', 1) or 1))
        sort_order = max(0, int(request.data.get('sort_order', 0) or 0))

        group = ModifierGroup.objects.create(
            restaurant=restaurant,
            name=name,
            is_required=is_required,
            min_selections=min_sel,
            max_selections=max_sel,
            sort_order=sort_order,
        )
        self._sync_group_relations(group, request.data, restaurant)
        invalidate_search_cache(restaurant_id=restaurant.id)
        group = self.get_queryset().get(pk=group.pk)
        return Response(self.get_serializer(group).data, status=status.HTTP_201_CREATED)

    @transaction.atomic
    def partial_update(self, request, *args, **kwargs):
        group = self.get_object()
        restaurant = group.restaurant or self._get_merchant_restaurant()
        if not restaurant:
            return Response({'error': 'المتجر غير محدد'}, status=status.HTTP_400_BAD_REQUEST)

        update_fields = []
        if 'name' in request.data:
            nm = str(request.data.get('name') or '').strip()
            if not nm:
                return Response({'error': 'اسم مجموعة الإضافات مطلوب'}, status=status.HTTP_400_BAD_REQUEST)
            group.name = nm
            update_fields.append('name')
        if 'is_required' in request.data:
            group.is_required = bool(request.data.get('is_required'))
            update_fields.append('is_required')
        if 'min_selections' in request.data:
            group.min_selections = max(0, int(request.data.get('min_selections') or 0))
            update_fields.append('min_selections')
        if 'max_selections' in request.data:
            group.max_selections = max(group.min_selections, int(request.data.get('max_selections') or 1))
            update_fields.append('max_selections')
        if 'sort_order' in request.data:
            group.sort_order = max(0, int(request.data.get('sort_order') or 0))
            update_fields.append('sort_order')
        if not group.restaurant_id:
            group.restaurant = restaurant
            update_fields.append('restaurant')
        if update_fields:
            group.save(update_fields=update_fields)

        self._sync_group_relations(group, request.data, restaurant)
        invalidate_search_cache(restaurant_id=restaurant.id)
        group = self.get_queryset().get(pk=group.pk)
        return Response(self.get_serializer(group).data)

    def perform_destroy(self, instance):
        rid = instance.restaurant_id or (instance.menu_item.category.restaurant_id if instance.menu_item_id else None)
        instance.delete()
        invalidate_search_cache(restaurant_id=rid)


class MerchantToggleModifierAvailabilityView(APIView):
    """POST /api/v1/merchant/menu/modifier-groups/<uuid:pk>/toggle-modifier/<uuid:mod_id>/"""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk, mod_id):
        group = ModifierGroup.objects.filter(pk=pk).filter(
            Q(restaurant__owner=request.user) | Q(menu_item__category__restaurant__owner=request.user)
        ).first()
        if not group:
            return Response({'error': 'المجموعة غير موجودة'}, status=status.HTTP_404_NOT_FOUND)
        mod = Modifier.objects.filter(pk=mod_id, group=group).first()
        if not mod:
            return Response({'error': 'الخيار غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        mod.is_available = not mod.is_available
        mod.save(update_fields=['is_available'])
        rid = group.restaurant_id or (group.menu_item.category.restaurant_id if group.menu_item_id else None)
        invalidate_search_cache(restaurant_id=rid)
        return Response({
            'id': str(mod.id),
            'is_available': mod.is_available,
            'message': f"تم تحويل خيار ({mod.name}) إلى {'متوفر' if mod.is_available else 'غير متوفر'}",
        })


class MerchantCategoryModifiersView(APIView):
    """PATCH /api/v1/merchant/menu/categories/<uuid:pk>/modifiers/"""

    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, pk):
        cat = MenuCategory.objects.filter(pk=pk, restaurant__owner=request.user).first()
        if not cat:
            return Response({'error': 'التصنيف غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        group_ids = request.data.get('modifier_group_ids', [])
        if not isinstance(group_ids, list):
            return Response({'error': 'تنسيق غير صالح'}, status=status.HTTP_400_BAD_REQUEST)
        valid_groups = ModifierGroup.objects.filter(
            id__in=group_ids,
        ).filter(
            Q(restaurant=cat.restaurant) | Q(menu_item__category__restaurant=cat.restaurant)
        ).distinct()
        cat.modifier_groups.set(valid_groups)
        invalidate_search_cache(restaurant_id=cat.restaurant_id)
        return Response(MenuCategorySerializer(cat).data)


class MerchantItemModifiersView(APIView):
    """PATCH /api/v1/merchant/menu/items/<uuid:pk>/modifiers/"""

    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, pk):
        item = MenuItem.objects.select_related('category__restaurant').filter(
            pk=pk, category__restaurant__owner=request.user
        ).first()
        if not item:
            return Response({'error': 'الصنف غير موجود'}, status=status.HTTP_404_NOT_FOUND)
        group_ids = request.data.get('modifier_group_ids', [])
        if not isinstance(group_ids, list):
            return Response({'error': 'تنسيق غير صالح'}, status=status.HTTP_400_BAD_REQUEST)
        valid_groups = ModifierGroup.objects.filter(
            id__in=group_ids,
        ).filter(
            Q(restaurant=item.category.restaurant) | Q(menu_item__category__restaurant=item.category.restaurant)
        ).distinct()
        item.shared_modifier_groups.set(valid_groups)
        # Clear legacy direct menu_item FK for groups unselected on this item
        item.modifier_groups.exclude(id__in=[g.id for g in valid_groups]).update(menu_item=None)
        invalidate_search_cache(restaurant_id=item.category.restaurant_id)
        item = MenuItem.objects.select_related('category__restaurant').prefetch_related(
            'modifier_groups__modifiers',
            'shared_modifier_groups__modifiers',
            'category__modifier_groups__modifiers',
        ).get(pk=item.pk)
        return Response(MenuItemSerializer(item, context={'request': request}).data)
