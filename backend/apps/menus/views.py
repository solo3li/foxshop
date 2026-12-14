import os
import uuid
import re
from io import BytesIO
from rest_framework import generics, viewsets, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import InMemoryUploadedFile
from django.db.models import Count
from core.image_utils import build_imgproxy_url
from .models import MenuCategory, MenuItem, ModifierGroup, Modifier
from .serializers import MenuCategoryWithItemsSerializer, MenuItemSerializer, MenuCategorySerializer
from rest_framework.exceptions import ValidationError
from apps.restaurants.models import Restaurant


class CustomerRestaurantMenuListView(generics.ListAPIView):
    serializer_class = MenuCategoryWithItemsSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        restaurant_id = self.kwargs.get('restaurant_id')
        return MenuCategory.objects.filter(restaurant_id=restaurant_id).select_related('restaurant').prefetch_related(
            'items__category__restaurant',
            'items__modifier_groups__modifiers',
        )


class CustomerMenuItemDetailView(generics.RetrieveAPIView):
    serializer_class = MenuItemSerializer
    permission_classes = [permissions.AllowAny]
    queryset = MenuItem.objects.select_related('category__restaurant').prefetch_related('modifier_groups__modifiers').all()
    lookup_field = 'id'


class MerchantMenuCategoryViewSet(viewsets.ModelViewSet):
    serializer_class = MenuCategorySerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        if self.request.user.is_staff or getattr(self.request.user, 'role', '') == 'ADMIN':
            qs = MenuCategory.objects.all()
        else:
            qs = MenuCategory.objects.filter(restaurant__owner=self.request.user)
        return qs.annotate(items_count=Count('items')).order_by('order', 'name')

    def perform_create(self, serializer):
        restaurant = serializer.validated_data.get('restaurant')
        if not restaurant:
            restaurant = Restaurant.objects.filter(owner=self.request.user).first()
            if not restaurant:
                raise ValidationError({'error': 'لا يوجد مطعم مرتبط بحسابك لإضافة تصنيف إليه'})
        serializer.save(restaurant=restaurant)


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
            .prefetch_related('modifier_groups__modifiers')
            .order_by('name')
        )

    def perform_create(self, serializer):
        category = serializer.validated_data.get('category')
        if not category:
            raise ValidationError({'category': 'التصنيف مطلوب'})
        if not (self.request.user.is_staff or getattr(self.request.user, 'role', '') == 'ADMIN'):
            if category.restaurant.owner != self.request.user:
                raise ValidationError({'category': 'ليس لديك صلاحية لإضافة صنف لهذا التصنيف'})
        serializer.save()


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
        return Response({
            'item_id': item.id,
            'is_available': item.is_available,
            'message': f"تم تحويل حالة الصنف إلى {'متوفر' if item.is_available else 'غير متوفر (86)'}"
        })
