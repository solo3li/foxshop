from datetime import timedelta
from io import BytesIO
from unittest.mock import patch

import pytest
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from PIL import Image
from rest_framework import status

from apps.accounts.models import Address, User
from apps.accounts.pending_tokens import make_driver_pending_token
from apps.deliveries.models import DriverProfile


def _make_test_image(name='test.jpg', fmt='JPEG', color=(200, 30, 80)):
    buf = BytesIO()
    Image.new('RGB', (32, 32), color=color).save(buf, format=fmt)
    return SimpleUploadedFile(name, buf.getvalue(), content_type=f'image/{fmt.lower()}')


def _driver_reg_payload(username='newcap', phone='01022223333', nid='29901010123456', vehicle_type='MOTORCYCLE'):
    payload = {
        'username': username,
        'password': 'strongpassword123',
        'first_name': 'أحمد',
        'last_name': 'السيد',
        'phone_number': phone,
        'whatsapp_number': phone,
        'national_id': nid,
        'id_document_type': 'NATIONAL_ID',
        'vehicle_type': vehicle_type,
        'license_plate': 'أ ب ج 1234' if vehicle_type != 'BICYCLE' else '',
        'personal_photo': _make_test_image('personal.jpg'),
        'id_document_front': _make_test_image('id_front.jpg'),
        'id_document_back': _make_test_image('id_back.jpg'),
    }
    if vehicle_type != 'BICYCLE':
        payload['vehicle_photo'] = _make_test_image('vehicle.jpg')
        payload['plate_photo'] = _make_test_image('plate.jpg')
        payload['selfie_with_vehicle_photo'] = _make_test_image('selfie.jpg')
    return payload


@pytest.fixture(autouse=True)
def _clear_rate_limit_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.mark.django_db
def test_user_registration(api_client):
    payload = {
        'username': 'newuser',
        'password': 'strongpassword123',
        'first_name': 'محمد',
        'last_name': 'خالد',
        'phone_number': '+201055123456',
        'role': 'CUSTOMER',
    }
    response = api_client.post('/api/v1/auth/register/', payload, format='json')
    assert response.status_code == status.HTTP_201_CREATED
    assert 'access' in response.data
    assert 'refresh' in response.data
    assert response.data['user']['username'] == 'newuser'
    assert response.data['user']['role'] == 'CUSTOMER'
    user = User.objects.get(username='newuser')
    assert user.role == User.Roles.CUSTOMER


@pytest.mark.django_db
def test_register_arabic_digits_and_plus200_phone(api_client):
    payload = {
        'username': 'eg_user_1',
        'password': 'strongpassword123',
        'first_name': 'سارة',
        'last_name': 'أحمد',
        'phone_number': '+٢٠٠١٠٥٥١٢٣٤٥٧',
    }
    response = api_client.post('/api/v1/auth/register/', payload, format='json')
    assert response.status_code == status.HTTP_201_CREATED
    assert response.data['user']['phone_number'] == '+201055123457'


@pytest.mark.django_db
def test_register_rejects_invalid_phone(api_client):
    payload = {
        'username': 'badphoneuser',
        'password': 'strongpassword123',
        'first_name': 'عميل',
        'phone_number': '+966555123456',
    }
    response = api_client.post('/api/v1/auth/register/', payload, format='json')
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert 'phone_number' in response.data


@pytest.mark.django_db
def test_register_with_admin_role_escalation_attempt(api_client):
    payload = {
        'username': 'hackadmin',
        'password': 'strongpassword123',
        'first_name': 'هاكر',
        'last_name': 'مجهول',
        'phone_number': '+201055999001',
        'role': 'ADMIN',
    }
    response = api_client.post('/api/v1/auth/register/', payload, format='json')
    assert response.status_code == status.HTTP_201_CREATED
    assert response.data['user']['role'] == 'CUSTOMER'
    user = User.objects.get(username='hackadmin')
    assert user.role == User.Roles.CUSTOMER
    assert user.is_staff is False
    assert user.is_superuser is False


@pytest.mark.django_db
def test_register_with_ops_manager_role_escalation_attempt(api_client):
    payload = {
        'username': 'hackops',
        'password': 'strongpassword123',
        'first_name': 'هاكر',
        'last_name': 'عمليات',
        'phone_number': '+201055999002',
        'role': 'OPS_MANAGER',
    }
    response = api_client.post('/api/v1/auth/register/', payload, format='json')
    assert response.status_code == status.HTTP_201_CREATED
    assert response.data['user']['role'] == 'CUSTOMER'
    user = User.objects.get(username='hackops')
    assert user.role == User.Roles.CUSTOMER


@pytest.mark.django_db
def test_register_without_role_defaults_to_customer(api_client):
    payload = {
        'username': 'noroleuser',
        'password': 'strongpassword123',
        'first_name': 'عميل',
        'last_name': 'طبيعي',
        'phone_number': '+201055999003',
    }
    response = api_client.post('/api/v1/auth/register/', payload, format='json')
    assert response.status_code == status.HTTP_201_CREATED
    assert response.data['user']['role'] == 'CUSTOMER'
    user = User.objects.get(username='noroleuser')
    assert user.role == User.Roles.CUSTOMER


@pytest.mark.django_db
def test_user_login_success(api_client, customer_user):
    response = api_client.post(
        '/api/v1/auth/login/',
        {'username': customer_user.username, 'password': 'password123'},
        format='json',
    )
    assert response.status_code == status.HTTP_200_OK
    assert 'access' in response.data
    assert response.data['user']['role'] == 'CUSTOMER'


@pytest.mark.django_db
def test_user_login_by_case_insensitive_username_and_legacy_and_digit_prefix(api_client):
    User.objects.create_user(
        username='344Hamo',
        password='password123',
        first_name='Hamo',
        phone_number='+201091234567',
        role=User.Roles.CUSTOMER,
    )
    User.objects.create_user(
        username='legacy_saudi',
        password='password123',
        first_name='Legacy',
        phone_number='+966501119999',
        role=User.Roles.CUSTOMER,
    )
    # Digit-prefixed username case-insensitive
    r1 = api_client.post('/api/v1/auth/login/', {'username': '344hamo', 'password': 'password123'}, format='json')
    assert r1.status_code == status.HTTP_200_OK
    # Egyptian local format & Arabic digits
    r2 = api_client.post('/api/v1/auth/login/', {'username': '٠١٠٩١٢٣٤٥٦٧', 'password': 'password123'}, format='json')
    assert r2.status_code == status.HTTP_200_OK
    # Legacy non-Egyptian phone login
    r3 = api_client.post('/api/v1/auth/login/', {'username': '+966501119999', 'password': 'password123'}, format='json')
    assert r3.status_code == status.HTTP_200_OK


@pytest.mark.django_db
def test_user_login_invalid_credentials(api_client, customer_user):
    response = api_client.post(
        '/api/v1/auth/login/',
        {'username': customer_user.username, 'password': 'wrongpassword'},
        format='json',
    )
    assert response.status_code == status.HTTP_400_BAD_REQUEST


@pytest.mark.django_db
def test_check_identifier_excludes_deleted_and_handles_digits(api_client):
    User.objects.create_user(
        username='deleted_abc123',
        password='password123',
        phone_number='+201091112222',
        is_active=False,
        role=User.Roles.CUSTOMER,
    )
    User.objects.create_user(
        username='active_ali',
        password='password123',
        first_name='علي',
        phone_number='+201091113333',
        role=User.Roles.CUSTOMER,
    )
    r_del = api_client.post('/api/v1/auth/check-identifier/', {'identifier': 'deleted_abc123'}, format='json')
    assert r_del.status_code == status.HTTP_200_OK
    assert r_del.data['exists'] is False

    r_phone = api_client.post('/api/v1/auth/check-identifier/', {'identifier': '٠١٠٩١١١٣٣٣٣'}, format='json')
    assert r_phone.status_code == status.HTTP_200_OK
    assert r_phone.data['exists'] is True
    assert r_phone.data['display_hint'] == 'علي'
    assert r_phone.data['is_phone'] is True
    assert r_phone.data['normalized_phone'] == '+201091113333'


@pytest.mark.django_db
def test_account_deletion_grace_period_and_restore_login(api_client):
    user = User.objects.create_user(
        username='del_cust',
        password='password123',
        first_name='خالد',
        phone_number='+201092223333',
        role=User.Roles.CUSTOMER,
    )
    login_res = api_client.post('/api/v1/auth/login/', {'username': 'del_cust', 'password': 'password123'}, format='json')
    assert login_res.status_code == status.HTTP_200_OK
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {login_res.data['access']}")

    del_res = api_client.post('/api/v1/auth/delete-account/', {'password': 'password123'}, format='json')
    assert del_res.status_code == status.HTTP_200_OK
    assert del_res.data['scheduled'] is True

    api_client.credentials()
    blocked_login = api_client.post('/api/v1/auth/login/', {'username': 'del_cust', 'password': 'password123'}, format='json')
    assert blocked_login.status_code == status.HTTP_403_FORBIDDEN
    assert blocked_login.data['code'] == 'ACCOUNT_PENDING_DELETION'
    assert blocked_login.data['can_restore'] is True

    restore_login = api_client.post(
        '/api/v1/auth/login/',
        {'username': 'del_cust', 'password': 'password123', 'restore_account': True},
        format='json',
    )
    assert restore_login.status_code == status.HTTP_200_OK
    assert restore_login.data['restored'] is True
    assert 'access' in restore_login.data
    user.refresh_from_db()
    assert user.is_active is True
    assert user.scheduled_deletion_at is None


@pytest.mark.django_db
def test_driver_register_lifecycle_status_and_validation(api_client):
    # Invalid non-image upload rejected
    bad_payload = _driver_reg_payload(username='badimg_drv', phone='01033334444', nid='29901010123457')
    bad_payload['personal_photo'] = SimpleUploadedFile('doc.txt', b'not an image', content_type='text/plain')
    bad_res = api_client.post('/api/v1/auth/driver/register/', bad_payload, format='multipart')
    assert bad_res.status_code == status.HTTP_400_BAD_REQUEST
    assert not User.objects.filter(username='badimg_drv').exists()

    # Valid registration succeeds and returns pending token
    ok_res = api_client.post('/api/v1/auth/driver/register/', _driver_reg_payload(), format='multipart')
    assert ok_res.status_code == status.HTTP_201_CREATED
    assert ok_res.data['is_pending_approval'] is True
    assert ok_res.data['approval_status'] == 'PENDING'
    assert ok_res.data['pending_token']

    # DriverCheckStatusView case-insensitive username & normalized phone
    s_user = api_client.get('/api/v1/auth/driver/check-status/?username=NEWCAP')
    assert s_user.status_code == status.HTTP_200_OK
    assert s_user.data['status'] == 'PENDING'

    s_phone = api_client.get('/api/v1/auth/driver/check-status/?phone=01022223333')
    assert s_phone.status_code == status.HTTP_200_OK
    assert s_phone.data['status'] == 'PENDING'

    # Invalid UUID returns 400 instead of 500
    s_bad_uid = api_client.get('/api/v1/auth/driver/check-status/?user_id=not-a-uuid')
    assert s_bad_uid.status_code == status.HTTP_400_BAD_REQUEST


@pytest.mark.django_db
def test_driver_register_atomic_rollback_prevents_orphaned_user(api_client):
    with patch('apps.deliveries.models.DriverProfile.objects.create', side_effect=RuntimeError('boom')):
        with pytest.raises(RuntimeError):
            api_client.post(
                '/api/v1/auth/driver/register/',
                _driver_reg_payload(username='atomic_drv', phone='01044445555', nid='29901010123458'),
                format='multipart',
            )
    assert not User.objects.filter(username='atomic_drv').exists()


@pytest.mark.django_db
def test_driver_expired_temporary_suspension_auto_lifts_and_returns_jwt(api_client):
    user = User.objects.create_user(
        username='exp_susp_drv',
        password='password123',
        first_name='كابتن',
        phone_number='+201055556666',
        role=User.Roles.DRIVER,
        is_active=False,
    )
    profile = DriverProfile.objects.create(
        user=user,
        vehicle_type='MOTORCYCLE',
        license_plate='س ص 123',
        approval_status=DriverProfile.ApprovalStatus.APPROVED,
        suspension_type=DriverProfile.SuspensionType.TEMPORARY,
        suspended_until=timezone.now() - timedelta(minutes=5),
        suspension_reason='تأخير مؤقت',
    )

    res = api_client.post(
        '/api/v1/auth/login/',
        {'username': 'exp_susp_drv', 'password': 'password123'},
        format='json',
    )
    assert res.status_code == status.HTTP_200_OK
    assert 'access' in res.data
    assert 'refresh' in res.data
    assert res.data['user']['username'] == 'exp_susp_drv'
    user.refresh_from_db()
    profile.refresh_from_db()
    assert user.is_active is True
    assert profile.suspension_type == DriverProfile.SuspensionType.NONE


@pytest.mark.django_db
def test_driver_active_suspension_returns_403_suspended(api_client):
    user = User.objects.create_user(
        username='act_susp_drv',
        password='password123',
        first_name='كابتن',
        phone_number='+201055557777',
        role=User.Roles.DRIVER,
        is_active=False,
    )
    DriverProfile.objects.create(
        user=user,
        vehicle_type='MOTORCYCLE',
        license_plate='س ص 456',
        approval_status=DriverProfile.ApprovalStatus.APPROVED,
        suspension_type=DriverProfile.SuspensionType.TEMPORARY,
        suspended_until=timezone.now() + timedelta(hours=2),
        suspension_reason='مراجعة تشغيلية',
    )

    res = api_client.post(
        '/api/v1/auth/login/',
        {'username': 'act_susp_drv', 'password': 'password123'},
        format='json',
    )
    assert res.status_code == status.HTTP_403_FORBIDDEN
    assert res.data['code'] == 'DRIVER_SUSPENDED'
    assert res.data['suspension_type'] == 'TEMPORARY'
    assert res.data['pending_token']


@pytest.mark.django_db
def test_driver_resubmit_requires_valid_pending_token(api_client):
    bad_res = api_client.post(
        '/api/v1/auth/driver/resubmit/',
        {'vehicle_type': 'BICYCLE'},
        format='multipart',
        HTTP_X_PENDING_TOKEN='invalid-token',
    )
    assert bad_res.status_code == status.HTTP_401_UNAUTHORIZED

    user = User.objects.create_user(
        username='rej_drv',
        password='password123',
        first_name='مرفوض',
        phone_number='+201055558888',
        role=User.Roles.DRIVER,
        is_active=False,
    )
    profile = DriverProfile.objects.create(
        user=user,
        vehicle_type='BICYCLE',
        national_id='29901010123459',
        id_document_type='NATIONAL_ID',
        personal_photo=_make_test_image('p.jpg'),
        id_document_front=_make_test_image('f.jpg'),
        id_document_back=_make_test_image('b.jpg'),
        approval_status=DriverProfile.ApprovalStatus.REJECTED,
        rejection_reason='صورة غير واضحة',
    )
    token = make_driver_pending_token(user.id)
    ok_res = api_client.post(
        '/api/v1/auth/driver/resubmit/',
        {
            'vehicle_type': 'BICYCLE',
            'id_document_type': 'NATIONAL_ID',
            'personal_photo': _make_test_image('p2.jpg'),
        },
        format='multipart',
        HTTP_X_PENDING_TOKEN=token,
    )
    assert ok_res.status_code == status.HTTP_200_OK
    profile.refresh_from_db()
    assert profile.approval_status == DriverProfile.ApprovalStatus.PENDING
    assert profile.rejection_reason == ''


@pytest.mark.django_db
def test_authorization_boundaries_and_token_revocation(api_client):
    customer = User.objects.create_user(
        username='authz_cust', password='password123', phone_number='+201066660001', role=User.Roles.CUSTOMER
    )
    driver = User.objects.create_user(
        username='authz_drv', password='password123', phone_number='+201066660002', role=User.Roles.DRIVER
    )
    DriverProfile.objects.create(user=driver, approval_status=DriverProfile.ApprovalStatus.APPROVED)
    supervisor = User.objects.create_user(
        username='authz_sup', password='password123', phone_number='+201066660003', role=User.Roles.SUPERVISOR
    )

    # 1. Unauthenticated requests rejected with 401
    for url in (
        '/api/v1/auth/profile/',
        '/api/v1/auth/addresses/',
        '/api/v1/driver/profile/',
        '/api/v1/merchant/restaurants/',
        '/api/v1/supervisor/stats/',
    ):
        assert api_client.get(url).status_code == status.HTTP_401_UNAUTHORIZED

    # 2. Supervisor portal blocks customer/driver login
    assert api_client.post(
        '/api/v1/auth/login/',
        {'username': 'authz_cust', 'password': 'password123', 'portal': 'supervisor'},
        format='json',
    ).status_code == status.HTTP_403_FORBIDDEN
    assert api_client.post(
        '/api/v1/auth/login/',
        {'username': 'authz_drv', 'password': 'password123', 'portal': 'supervisor'},
        format='json',
    ).status_code == status.HTTP_403_FORBIDDEN
    assert api_client.post(
        '/api/v1/auth/login/',
        {'username': 'authz_sup', 'password': 'password123', 'portal': 'supervisor'},
        format='json',
    ).status_code == status.HTTP_200_OK

    # 3. Customer JWT cannot access driver/supervisor/agency endpoints; merchant restaurants is owner-scoped
    c_login = api_client.post('/api/v1/auth/login/', {'username': 'authz_cust', 'password': 'password123'}, format='json')
    c_access, c_refresh = c_login.data['access'], c_login.data['refresh']
    api_client.credentials(HTTP_AUTHORIZATION=f'Bearer {c_access}')
    assert api_client.get('/api/v1/auth/profile/').status_code == status.HTTP_200_OK
    assert api_client.get('/api/v1/driver/profile/').status_code == status.HTTP_403_FORBIDDEN
    cust_stores_res = api_client.get('/api/v1/merchant/restaurants/')
    assert cust_stores_res.status_code == status.HTTP_200_OK
    assert cust_stores_res.data == []
    assert api_client.get('/api/v1/supervisor/stats/').status_code == status.HTTP_403_FORBIDDEN
    assert api_client.get('/api/v1/agency/dashboard/').status_code == status.HTTP_403_FORBIDDEN

    # 4. Pending driver token cannot access JWT-protected endpoints
    api_client.credentials(HTTP_X_PENDING_TOKEN=make_driver_pending_token(driver.id))
    assert api_client.get('/api/v1/auth/profile/').status_code == status.HTTP_401_UNAUTHORIZED
    assert api_client.get('/api/v1/driver/profile/').status_code == status.HTTP_401_UNAUTHORIZED

    # 5. Logout revokes BOTH access token (via Redis JTI) and refresh token (blacklist)
    api_client.credentials(HTTP_AUTHORIZATION=f'Bearer {c_access}')
    out = api_client.post('/api/v1/auth/logout/', {'refresh': c_refresh}, format='json')
    assert out.status_code == status.HTTP_200_OK
    assert api_client.get('/api/v1/auth/profile/').status_code == status.HTTP_401_UNAUTHORIZED
    assert api_client.post('/api/v1/auth/token/refresh/', {'refresh': c_refresh}, format='json').status_code == status.HTTP_401_UNAUTHORIZED

    # 6. Driver JWT denied on supervisor & agency routes; merchant restaurants is owner-scoped empty
    api_client.credentials()
    d_login = api_client.post('/api/v1/auth/login/', {'username': 'authz_drv', 'password': 'password123'}, format='json')
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {d_login.data['access']}")
    assert api_client.get('/api/v1/driver/profile/').status_code == status.HTTP_200_OK
    drv_stores_res = api_client.get('/api/v1/merchant/restaurants/')
    assert drv_stores_res.status_code == status.HTTP_200_OK
    assert drv_stores_res.data == []
    assert api_client.get('/api/v1/supervisor/stats/').status_code == status.HTTP_403_FORBIDDEN
    assert api_client.get('/api/v1/agency/dashboard/').status_code == status.HTTP_403_FORBIDDEN

    # 7. Refresh token rotation works and invalidates old refresh token
    d_refresh = d_login.data['refresh']
    ref_res = api_client.post('/api/v1/auth/token/refresh/', {'refresh': d_refresh}, format='json')
    assert ref_res.status_code == status.HTTP_200_OK
    assert 'access' in ref_res.data
    assert api_client.post('/api/v1/auth/token/refresh/', {'refresh': d_refresh}, format='json').status_code == status.HTTP_401_UNAUTHORIZED

    # 8. Supervisor JWT allowed on supervisor stats
    api_client.credentials()
    s_login = api_client.post('/api/v1/auth/login/', {'username': 'authz_sup', 'password': 'password123'}, format='json')
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {s_login.data['access']}")
    assert api_client.get('/api/v1/supervisor/stats/').status_code == status.HTTP_200_OK


@pytest.mark.django_db
def test_customer_address_management(api_client, customer_user):
    api_client.force_authenticate(user=customer_user)

    payload = {
        'title': 'العمل',
        'street': 'طريق الملك عبدالله',
        'building_number': '4',
        'latitude': 24.720000,
        'longitude': 46.680000,
        'is_default': True,
    }
    response = api_client.post('/api/v1/auth/addresses/', payload, format='json')
    assert response.status_code == status.HTTP_201_CREATED
    assert response.data['title'] == 'العمل'

    address = Address.objects.get(id=response.data['id'])
    assert address.user == customer_user
    assert address.is_default is True
