class PermissionsPolicyMiddleware:
    """
    Sets Permissions-Policy header to allow 'unload' event in modern Chromium browsers,
    silencing Chrome's [Violation] Permissions policy violation: unload is not allowed
    emitted by Django Admin's RelatedObjectLookups.js.
    Also strips Cookie from Vary on public cached catalog responses so proxies/browsers cache cleanly.
    """
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        response.headers['Permissions-Policy'] = 'unload=*'
        if response.headers.get('X-Cache') and 'public' in (response.headers.get('Cache-Control') or ''):
            vary = response.headers.get('Vary')
            if vary and 'cookie' in vary.lower():
                parts = [p.strip() for p in vary.split(',') if p.strip() and p.strip().lower() != 'cookie']
                if parts:
                    response['Vary'] = ', '.join(parts)
                else:
                    del response['Vary']
        return response
