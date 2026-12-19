from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('deliveries', '0027_driverprofile_approval_status_and_actionlog'),
    ]

    operations = [
        migrations.AddField(
            model_name='driverprofile',
            name='id_document_back',
            field=models.ImageField(blank=True, null=True, upload_to='drivers/kyc/id_docs/', verbose_name='صورة ظهر البطاقة'),
        ),
        migrations.AddField(
            model_name='driverprofile',
            name='id_document_front',
            field=models.ImageField(blank=True, null=True, upload_to='drivers/kyc/id_docs/', verbose_name='صورة وجه البطاقة / المستند'),
        ),
        migrations.AddField(
            model_name='driverprofile',
            name='id_document_type',
            field=models.CharField(
                choices=[
                    ('NATIONAL_ID', 'بطاقة الرقم القومي'),
                    ('PASSPORT', 'جواز سفر'),
                    ('BIRTH_CERTIFICATE', 'شهادة ميلاد'),
                ],
                default='NATIONAL_ID',
                max_length=30,
                verbose_name='نوع مستند الهوية',
            ),
        ),
        migrations.AddField(
            model_name='driverprofile',
            name='national_id',
            field=models.CharField(blank=True, db_index=True, default='', max_length=32, verbose_name='الرقم القومي / رقم المستند'),
        ),
        migrations.AddField(
            model_name='driverprofile',
            name='personal_photo',
            field=models.ImageField(blank=True, null=True, upload_to='drivers/kyc/personal/', verbose_name='الصورة الشخصية'),
        ),
        migrations.AddField(
            model_name='driverprofile',
            name='plate_photo',
            field=models.ImageField(blank=True, null=True, upload_to='drivers/kyc/plates/', verbose_name='صورة اللوحة'),
        ),
        migrations.AddField(
            model_name='driverprofile',
            name='selfie_with_vehicle_photo',
            field=models.ImageField(blank=True, null=True, upload_to='drivers/kyc/selfies/', verbose_name='صورة الكابتن مع المركبة واللوحة'),
        ),
        migrations.AddField(
            model_name='driverprofile',
            name='vehicle_photo',
            field=models.ImageField(blank=True, null=True, upload_to='drivers/kyc/vehicles/', verbose_name='صورة المركبة'),
        ),
        migrations.AddField(
            model_name='driverprofile',
            name='whatsapp_number',
            field=models.CharField(blank=True, default='', max_length=20, verbose_name='رقم الواتساب'),
        ),
    ]
