from django.db import migrations, models


def backfill_driver_approval_status(apps, schema_editor):
    DriverProfile = apps.get_model('deliveries', 'DriverProfile')
    for prof in DriverProfile.objects.select_related('user').all():
        user = prof.user
        if user.is_active:
            prof.approval_status = 'APPROVED'
            if prof.approved_at is None:
                prof.approved_at = prof.created_at
        elif getattr(user, 'scheduled_deletion_at', None) is not None or str(user.username).startswith('deleted_'):
            prof.approval_status = 'APPROVED'
        else:
            prof.approval_status = 'PENDING'
        prof.save(update_fields=['approval_status', 'approved_at'])


class Migration(migrations.Migration):

    dependencies = [
        ('deliveries', '0026_alter_supervisoractionlog_action_type'),
    ]

    operations = [
        migrations.AddField(
            model_name='driverprofile',
            name='approval_status',
            field=models.CharField(
                choices=[('PENDING', 'بانتظار الاعتماد'), ('APPROVED', 'معتمد ومفعل'), ('REJECTED', 'مرفوض')],
                db_index=True,
                default='PENDING',
                max_length=20,
                verbose_name='حالة اعتماد الطلب',
            ),
        ),
        migrations.AddField(
            model_name='driverprofile',
            name='approved_at',
            field=models.DateTimeField(blank=True, null=True, verbose_name='تاريخ الاعتماد'),
        ),
        migrations.AddField(
            model_name='driverprofile',
            name='rejection_reason',
            field=models.CharField(blank=True, default='', max_length=255, verbose_name='سبب الرفض'),
        ),
        migrations.AlterField(
            model_name='supervisoractionlog',
            name='action_type',
            field=models.CharField(
                choices=[
                    ('MANUAL_DISPATCH', 'إسناد طلب يدوي'),
                    ('DRIVER_APPROVED', 'قبول وتفعيل كابتن'),
                    ('DRIVER_REJECTED', 'رفض طلب انضمام كابتن'),
                    ('DRIVER_DEACTIVATED', 'إلغاء تفعيل كابتن'),
                    ('DRIVER_DELETION_SCHEDULED', 'اعتماد وجدولة حذف كابتن بعد 30 يوماً'),
                    ('DRIVER_DELETION_CANCELLED', 'إلغاء جدولة حذف كابتن'),
                    ('DRIVER_DELETED', 'حذف وإخفاء بيانات كابتن نهائياً'),
                    ('DRIVER_STATUS_CHANGE', 'تغيير حالة كابتن (أونلاين/مشغول)'),
                    ('DRIVER_PROFILE_UPDATED', 'تعديل المنطقة/المركبة للكابتن'),
                    ('CASH_SETTLED', 'تسوية وتوريد كاش مباشر'),
                    ('CASH_APPROVAL_REQUESTED', 'طلب اعتماد تسوية كاش كبيرة'),
                    ('CASH_APPROVED', 'اعتماد تسوية كاش من المدير'),
                    ('CASH_REJECTED', 'رفض تسوية كاش من المدير'),
                    ('SUPERVISOR_CREATED', 'إنشاء حساب مشرف جديد'),
                    ('SUPERVISOR_STATUS_TOGGLE', 'تعديل حالة حساب مشرف'),
                    ('ZONE_CREATED', 'إنشاء منطقة تشغيل جديدة'),
                    ('ZONE_ASSIGNED', 'تعيين مشرفين لمنطقة تشغيل'),
                    ('COD_CEILING_UPDATED', 'تعديل سقف مديونية الكاش'),
                    ('STORE_BUSY_TOGGLED', 'تعديل وضع انشغال متجر'),
                    ('STORE_STATUS_TOGGLED', 'تفعيل/تعطيل حساب متجر'),
                    ('STORE_SETTINGS_UPDATED', 'تعديل الإعدادات التجارية لمتجر'),
                    ('FINANCE_SETTINGS_UPDATED', 'تعديل بيانات التحصيل و InstaPay'),
                    ('COUPON_CREATED', 'إنشاء كوبون خصم'),
                    ('COUPON_UPDATED', 'تعديل كوبون خصم'),
                    ('COUPON_TOGGLED', 'تفعيل/تعطيل كوبون خصم'),
                    ('OFFER_DISABLED', 'إيقاف عرض متجر أو صنف'),
                    ('BANNER_CREATED', 'إنشاء بنر إعلاني'),
                    ('BANNER_UPDATED', 'تعديل بنر إعلاني'),
                    ('BANNER_TOGGLED', 'تفعيل/تعطيل بنر إعلاني'),
                    ('PUSH_NOTIFICATION_SENT', 'إرسال إشعار جماعي أو موجه'),
                ],
                max_length=50,
                verbose_name='نوع الإجراء',
            ),
        ),
        migrations.RunPython(backfill_driver_approval_status, migrations.RunPython.noop),
    ]
