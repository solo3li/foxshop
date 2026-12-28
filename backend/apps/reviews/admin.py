from django.contrib import admin
from .models import OrderReview, ProductReview, ReviewReply, ReviewReport


@admin.register(OrderReview)
class OrderReviewAdmin(admin.ModelAdmin):
    list_display = ('order', 'restaurant', 'customer', 'food_rating', 'packaging_rating', 'driver_rating', 'is_hidden', 'created_at')
    list_filter = ('is_hidden', 'restaurant__store_type', 'food_rating', 'packaging_rating', 'driver_rating', 'created_at')
    search_fields = ('order__order_number', 'restaurant__name', 'customer__username', 'customer__phone_number', 'restaurant_comment', 'driver_comment')
    readonly_fields = ('order', 'customer', 'restaurant', 'driver', 'created_at', 'merchant_replied_at', 'supervisor_replied_at', 'hidden_at')


@admin.register(ProductReview)
class ProductReviewAdmin(admin.ModelAdmin):
    list_display = ('restaurant', 'menu_item', 'customer', 'is_verified', 'rating', 'is_hidden', 'created_at')
    list_filter = ('is_verified', 'is_hidden', 'rating', 'created_at')
    search_fields = ('restaurant__name', 'menu_item__name', 'customer__username', 'customer__phone_number', 'comment')
    readonly_fields = ('created_at', 'updated_at', 'hidden_at')


@admin.register(ReviewReply)
class ReviewReplyAdmin(admin.ModelAdmin):
    list_display = ('author', 'author_role', 'is_hidden', 'created_at')
    list_filter = ('author_role', 'is_hidden', 'created_at')
    search_fields = ('body', 'author__username', 'author__phone_number')


@admin.register(ReviewReport)
class ReviewReportAdmin(admin.ModelAdmin):
    list_display = ('reason', 'status', 'reporter', 'created_at')
    list_filter = ('status', 'reason', 'created_at')
    search_fields = ('details', 'reporter__username')
