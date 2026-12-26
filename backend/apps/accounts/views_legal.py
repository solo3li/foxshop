from django.contrib.auth import authenticate
from django.core.cache import cache
from django.db.models import Q
from django.http import HttpResponse
from django.middleware.csrf import get_token
from django.utils import timezone
from django.utils.html import escape
from django.views.decorators.http import require_http_methods

from .models import User
from .account_lifecycle import (
    ACCOUNT_DELETION_GRACE_DAYS,
    get_customer_deletion_blockers,
    get_driver_deletion_blockers,
    schedule_user_deletion,
)


def privacy_policy_view(request):
    get_token(request)
    html = """<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>سياسة الخصوصية وحماية البيانات — ناولني (Nawlny)</title>
  <style>
    body { font-family: system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 24px 16px; line-height: 1.75; }
    .card { max-width: 780px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 20px; padding: 28px; box-shadow: 0 8px 30px rgba(15,23,42,.04); }
    h1 { color: #d70f64; font-size: 24px; margin-top: 0; }
    h2 { font-size: 18px; margin-top: 22px; color: #1e293b; }
    ul { padding-right: 20px; }
    .badge { display: inline-block; background: #fdf2f8; color: #be185d; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; }
    a { color: #d70f64; text-decoration: none; font-weight: 700; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">تطبيق ناولني وناولني كابتن — Nawlny &amp; Nawlny Captain</span>
    <h1>سياسة الخصوصية وحماية البيانات</h1>
    <p>نحترم خصوصيتك ونلتزم بحماية بياناتك الشخصية في كلٍ من تطبيق العملاء (<strong>Nawlny</strong>) وتطبيق الكباتن (<strong>Nawlny Captain</strong>).</p>

    <h2>1. البيانات التي نجمعها</h2>
    <ul>
      <li><strong>بيانات الحساب:</strong> الاسم، اسم المستخدم، رقم الهاتف، البريد الإلكتروني (اختياري)، وصورة الملف الشخصي.</li>
      <li><strong>بيانات الموقع الجغرافي (GPS):</strong> تُستخدم لتحديد عنوان التوصيل للعميل، ولتتبع مسار التوصيل وإسناد الطلبات القريبة للكابتن (بما في ذلك الموقع في الخلفية أثناء الوردية النشطة في تطبيق الكابتن).</li>
      <li><strong>الكاميرا والصور والميكروفون:</strong> عند رفع صور إثبات الاستلام/التسليم أو إيصالات التوريد أو الرسائل الصوتية في الدعم الفني فقط.</li>
    </ul>

    <h2>2. استخدام ومشاركة البيانات</h2>
    <ul>
      <li>تُستخدم البيانات حصرياً لتنفيذ طلبات التوصيل، معالجة المدفوعات والمحافظ، وإرسال إشعارات حالة الطلب عبر Firebase Cloud Messaging (FCM).</li>
      <li>لا نقوم ببيع بياناتك الشخصية لأي طرف ثالث إطلاقاً.</li>
    </ul>

    <h2>3. حق حذف الحساب والبيانات (مهلة 30 يوماً)</h2>
    <p>يمكنك طلب حذف حسابك وبياناتك الشخصية في أي وقت من داخل التطبيق (الإعدادات ← حذف الحساب) أو عبر صفحة <a href="/account-deletion/">حذف الحساب عبر الويب</a>. عند تأكيد الحذف للعميل (أو بعد موافقة المشرف وتصفية العُهد للكابتن)، يُعطّل الحساب فوراً وتبدأ مهلة سماح <strong>30 يوماً</strong>؛ بعدها يتم إخفاء بيانات الهوية الشخصية نهائياً، مع إمكانية استعادة حساب العميل بتسجيل الدخول قبل انتهاء المهلة.</p>
  </div>
</body>
</html>"""
    return HttpResponse(html, content_type='text/html; charset=utf-8')


def _find_user_by_identifier(identifier: str):
    clean = (identifier or '').strip()
    if not clean:
        return None
    user = User.objects.filter(
        Q(username__iexact=clean) | Q(email__iexact=clean) | Q(phone_number=clean)
    ).first()
    if user:
        return user
    digits = ''.join(ch for ch in clean if ch.isdigit())
    if len(digits) >= 7:
        return User.objects.filter(Q(phone_number__endswith=digits[-9:]) | Q(phone_number__endswith=digits)).first()
    return None


@require_http_methods(['GET', 'POST'])
def account_deletion_view(request):
    status_msg = ''
    error_msg = ''

    if request.method == 'POST':
        identifier = str(request.POST.get('identifier') or '').strip()
        password = str(request.POST.get('password') or '')
        reason = str(request.POST.get('reason') or '').strip()

        user = _find_user_by_identifier(identifier)
        if user is not None:
            auth_user = authenticate(username=user.username, password=password)
            if not auth_user and user.check_password(password):
                auth_user = user
            user = auth_user

        if not user:
            error_msg = 'بيانات الدخول غير صحيحة أو الحساب غير موجود.'
        elif not user.is_active:
            if getattr(user, 'scheduled_deletion_at', None):
                dt_str = timezone.localtime(user.scheduled_deletion_at).strftime('%Y-%m-%d')
                status_msg = f"هذا الحساب معطّل ومجدول بالفعل للحذف النهائي بتاريخ {dt_str}. يمكنك استعادته عبر تسجيل الدخول في التطبيق قبل هذا الموعد (للعملاء) أو مراجعة المشرف (للكباتن)."
            else:
                error_msg = 'هذا الحساب معطّل أو تم حذفه مسبقاً.'
        elif user.role in (User.Roles.SUPERVISOR, User.Roles.OPS_MANAGER, User.Roles.ADMIN) or user.is_staff or user.is_superuser:
            error_msg = 'حسابات الإدارة والمشرفين تُدار عبر مدير النظام فقط.'
        elif user.role == User.Roles.MERCHANT:
            error_msg = 'حسابات المتاجر الشريكة تتطلب تصفية الفواتير عبر إدارة المنصة.'
        elif user.role == User.Roles.DRIVER:
            from apps.deliveries.models import DriverProfile
            from apps.support.models import SupportTicket, TicketMessage

            profile, _ = DriverProfile.objects.get_or_create(user=user)
            blockers = get_driver_deletion_blockers(user, profile=profile)
            if blockers:
                error_msg = blockers[0]
            else:
                now = timezone.now()
                if not user.deletion_requested_at:
                    user.deletion_requested_at = now
                if reason:
                    user.deletion_reason = reason[:250]
                user.save(update_fields=['deletion_requested_at', 'deletion_reason'])
                if not profile.deletion_requested_at:
                    profile.deletion_requested_at = now
                if reason:
                    profile.deletion_reason = reason[:250]
                profile.save(update_fields=['deletion_requested_at', 'deletion_reason'])
                driver_name = user.get_full_name() or user.username
                if not SupportTicket.objects.filter(
                    user=user,
                    subject__startswith='طلب حذف حساب',
                    status__in=[SupportTicket.Status.OPEN, SupportTicket.Status.IN_PROGRESS],
                ).exists():
                    tk = SupportTicket.objects.create(
                        user=user,
                        user_role=user.role,
                        category=SupportTicket.Category.DRIVER_ISSUE,
                        priority=SupportTicket.Priority.HIGH,
                        subject=f"طلب حذف حساب كابتن (ويب): {driver_name}"[:195],
                    )
                    TicketMessage.objects.create(
                        ticket=tk,
                        sender=user,
                        message_text=f"طلب حذف حساب عبر صفحة الويب للكابتن {driver_name}." + (f" السبب: {reason}" if reason else ''),
                    )
                cache.delete('supervisor_stats:v1')
                status_msg = 'تم تسجيل طلب حذف حساب الكابتن بنجاح، وعند اعتماد المشرف وتصفية العهد سيتم تعطيل الحساب وجدولة الحذف النهائي بعد 30 يوماً.'
        else:
            blockers = get_customer_deletion_blockers(user)
            if blockers:
                error_msg = blockers[0]
            else:
                sched = schedule_user_deletion(
                    user,
                    reason=reason or 'web_request',
                    actor=user,
                    grace_days=ACCOUNT_DELETION_GRACE_DAYS,
                )
                status_msg = (
                    f"تم تعطيل حسابك وجدولة الحذف النهائي بعد {sched['grace_days']} يوماً "
                    f"(بتاريخ {sched['scheduled_date_str']}). يمكنك استعادة حسابك بتسجيل الدخول مرة أخرى قبل هذا الموعد."
                )

    csrf_token = get_token(request)
    alert_html = ''
    if status_msg:
        alert_html = f'<div class="alert ok">{escape(status_msg)}</div>'
    elif error_msg:
        alert_html = f'<div class="alert err">{escape(error_msg)}</div>'

    html = f"""<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>حذف الحساب والبيانات — ناولني (Nawlny)</title>
  <style>
    body {{ font-family: system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 24px 16px; line-height: 1.7; }}
    .card {{ max-width: 640px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 20px; padding: 28px; box-shadow: 0 8px 30px rgba(15,23,42,.04); }}
    h1 {{ color: #be123c; font-size: 23px; margin-top: 0; }}
    label {{ display: block; font-size: 13px; font-weight: 700; margin: 14px 0 6px; }}
    input, textarea {{ width: 100%; box-sizing: border-box; padding: 11px 12px; border: 1px solid #cbd5e1; border-radius: 12px; font-size: 14px; font-family: inherit; }}
    button {{ margin-top: 18px; width: 100%; padding: 12px 16px; border: 0; border-radius: 12px; background: #be123c; color: #fff; font-weight: 800; font-size: 15px; cursor: pointer; }}
    .alert {{ padding: 12px 14px; border-radius: 12px; font-size: 14px; font-weight: 700; margin-bottom: 16px; }}
    .ok {{ background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }}
    .err {{ background: #fff1f2; color: #9f1239; border: 1px solid #fecdd3; }}
    .note {{ font-size: 13px; color: #475569; background: #f1f5f9; padding: 12px; border-radius: 12px; margin-top: 14px; }}
  </style>
</head>
<body>
  <div class="card">
    <h1>طلب حذف حساب ناولني / ناولني كابتن</h1>
    <p>أدخل بيانات حسابك لتأكيد الهوية وتنفيذ الحذف النهائي للعملاء أو إرسال طلب التصفية والحذف لحسابات الكباتن.</p>
    {alert_html}
    <form method="post">
      <input type="hidden" name="csrfmiddlewaretoken" value="{escape(csrf_token)}" />
      <label for="identifier">اسم المستخدم أو رقم الهاتف أو البريد الإلكتروني</label>
      <input id="identifier" name="identifier" required placeholder="مثال: 01012345678" />
      <label for="password">كلمة المرور</label>
      <input id="password" name="password" type="password" required placeholder="••••••••" />
      <label for="reason">سبب الحذف (اختياري)</label>
      <textarea id="reason" name="reason" rows="2" placeholder="سبب اختياري..."></textarea>
      <button type="submit">تأكيد طلب حذف الحساب</button>
    </form>
    <div class="note">
      • <strong>للعملاء:</strong> يتم تعطيل الحساب فوراً وجدولة الحذف النهائي بعد <strong>30 يوماً</strong> (يمكنك التراجع واستعادة الحساب بتسجيل الدخول خلال هذه الفترة).<br />
      • <strong>للكباتن:</strong> يُحال الطلب إلى مشرف التشغيل؛ ومن لحظة موافقة المشرف وتصفية العهدة يبدأ عدّ <strong>30 يوماً</strong> قبل الحذف النهائي.
    </div>
  </div>
</body>
</html>"""
    return HttpResponse(html, content_type='text/html; charset=utf-8')
