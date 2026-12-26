from unittest.mock import MagicMock, patch
import pytest
from django.core.cache import cache


@pytest.mark.django_db
class TestMartinMapStylesAndVendorAssets:
    def test_light_and_dark_map_styles(self, api_client):
        for theme, expected_name, expected_bg, min_layers in [
            ('light', 'Nawlny Egypt OSM Carto', '#f2efe9', 100),
            ('dark', 'Nawlny Egypt Dark', 'rgb(12,12,12)', 45),
        ]:
            resp = api_client.get(f'/api/v1/auth/map-style/{theme}.json')
            assert resp.status_code == 200
            data = resp.json()
            assert data['version'] == 8
            assert data['name'] == expected_name
            assert 'openmaptiles' in data['sources']
            assert data['sources']['openmaptiles']['tiles'][0].endswith('/tiles/egypt/{z}/{x}/{y}')
            assert data['glyphs'].endswith('/tiles/font/{fontstack}/{range}')
            assert data['sprite'].endswith('/api/v1/auth/map-vendor/ofm')
            assert len(data['layers']) >= min_layers

            bg_layer = next(l for l in data['layers'] if l['id'] == 'background')
            assert bg_layer['paint']['background-color'].lower() == expected_bg

            poi_r1 = next(l for l in data['layers'] if l['id'] == 'poi_r1')
            assert poi_r1['minzoom'] <= 12
            assert poi_r1['layout']['text-font'][0].startswith('Noto Sans Arabic')
            assert poi_r1['layout']['text-field'][:2] == ['coalesce', ['get', 'name:ar']]

            assert any(l['id'] == 'housenumber-label' for l in data['layers'])

    def test_style_origin_upgrades_to_https_for_forwarded_or_nip_io(self, api_client):
        resp = api_client.get(
            '/api/v1/auth/map-style/light.json',
            HTTP_HOST='api-foxshop.169.58.32.179.nip.io',
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data['sources']['openmaptiles']['tiles'][0] == 'https://api-foxshop.169.58.32.179.nip.io/tiles/egypt/{z}/{x}/{y}'
        assert data['glyphs'] == 'https://api-foxshop.169.58.32.179.nip.io/tiles/font/{fontstack}/{range}'
        assert data['sprite'] == 'https://api-foxshop.169.58.32.179.nip.io/api/v1/auth/map-vendor/ofm'

    def test_vendor_assets_served_and_traversal_blocked(self, api_client):
        for name, expected_mime in [
            ('leaflet.css', 'text/css'),
            ('leaflet.js', 'application/javascript'),
            ('maplibre-gl.css', 'text/css'),
            ('maplibre-gl.js', 'application/javascript'),
            ('leaflet-maplibre-gl.js', 'application/javascript'),
            ('mapbox-gl-rtl-text.js', 'application/javascript'),
            ('ofm.json', 'application/json'),
            ('ofm.png', 'image/png'),
            ('ofm@2x.json', 'application/json'),
            ('ofm@2x.png', 'image/png'),
        ]:
            resp = api_client.get(f'/api/v1/auth/map-vendor/{name}')
            assert resp.status_code == 200
            assert expected_mime in resp['Content-Type']
            assert resp['Access-Control-Allow-Origin'] == '*'
            assert len(resp.content) > 1000

        bad = api_client.get('/api/v1/auth/map-vendor/evil.js')
        assert bad.status_code == 404


@pytest.mark.django_db
class TestLocalFirstReverseGeocode:
    def test_invalid_coords_return_400(self, api_client):
        resp = api_client.get('/api/v1/auth/reverse-geocode/?lat=abc&lng=31.2')
        assert resp.status_code == 400
        assert resp.data['display_name'] == ''

    def test_local_osrm_and_meili_resolve_without_nominatim_and_cache_1m(self, api_client):
        cache.delete('revgeo:v4:30.04441:31.23571')

        osrm_mock = MagicMock()
        osrm_mock.status_code = 200
        osrm_mock.json.return_value = {
            'waypoints': [{'name': 'شارع طلعت حرب', 'distance': 12.0}]
        }

        meili_mock = MagicMock()
        meili_mock.status_code = 200
        meili_mock.json.return_value = {
            'hits': [{'name_ar': 'وسط البلد', 'district': 'وسط البلد', 'city': 'القاهرة', '_geoDistance': 120}]
        }

        def fake_get(url, *args, **kwargs):
            if 'nominatim' in url:
                raise AssertionError('Nominatim should NOT be called when local OSRM/Meili succeeds!')
            return osrm_mock

        with patch('apps.accounts.map_styles._postgis_reverse_geocode', return_value=None), \
             patch('apps.accounts.map_styles._local_http.get', side_effect=fake_get), \
             patch('apps.accounts.map_styles._local_http.post', return_value=meili_mock):
            r1 = api_client.get('/api/v1/auth/reverse-geocode/?lat=30.044411&lng=31.235711')
            assert r1.status_code == 200
            assert r1.data['cached'] is False
            assert r1.data['source'] == 'local_osrm'
            assert 'شارع طلعت حرب' in r1.data['display_name']
            assert 'القاهرة' in r1.data['display_name']

            # Sub-meter pan rounds to same 5-decimal grid -> Redis cache hit!
            r2 = api_client.get('/api/v1/auth/reverse-geocode/?lat=30.044414&lng=31.235714')
            assert r2.status_code == 200
            assert r2.data['cached'] is True
            assert r2.data['display_name'] == r1.data['display_name']

    def test_postgis_building_street_district_city_formatting(self, api_client):
        cache.delete('revgeo:v4:30.16215:31.60772')
        fake_pg = {
            'house_number': '155',
            'building_name': '',
            'street': 'شارع الشهيد زياد برهام',
            'district': 'المجاورة 1ح',
            'city': 'الشروق',
            'state': 'القاهرة',
        }
        with patch('apps.accounts.map_styles._postgis_reverse_geocode', return_value=fake_pg):
            r = api_client.get('/api/v1/auth/reverse-geocode/?lat=30.16215&lng=31.60772')
            assert r.status_code == 200
            assert r.data['source'] == 'local_postgis'
            assert r.data['house_number'] == '155'
            assert r.data['street'] == 'شارع الشهيد زياد برهام'
            assert r.data['district'] == 'المجاورة 1ح'
            assert r.data['city'] == 'الشروق'
            assert r.data['display_name'] == 'عمارة 155، شارع الشهيد زياد برهام، المجاورة 1ح، الشروق، القاهرة'

    def test_postgis_exact_zero_distance_building_not_skipped(self):
        from apps.accounts.map_styles import _postgis_reverse_geocode
        fake_cur = MagicMock()
        fake_cur.fetchall.side_effect = [
            [('building', '155', '', '', '', '', 0.0), ('building', '156', '', '', '', '', 17.5)],
            [('شارع الشهيد زياد برهام', 'residential', 0.0)],
            [('المجاورة 1ح', 'neighbourhood', None), ('مدينة الشروق', 'city', 8), ('القاهرة', 'admin', 4)],
        ]
        fake_conn = MagicMock()
        fake_conn.vendor = 'postgresql'
        fake_conn.cursor.return_value.__enter__.return_value = fake_cur

        with patch('django.db.connection', fake_conn):
            res = _postgis_reverse_geocode(30.159665, 31.610214)
        assert res is not None
        assert res['house_number'] == '155'
        assert res['street'] == 'شارع الشهيد زياد برهام'

    def test_postgis_poi_does_not_steal_neighbor_housenumber(self):
        from apps.accounts.map_styles import _postgis_reverse_geocode
        fake_cur = MagicMock()
        fake_cur.fetchall.side_effect = [
            [
                ('poi', '', 'مون يارد مول', '', '', '', 0.0),
                ('building', '104', '', '', 'دار مصر', 'مدينة الشروق', 8.1),
            ],
            [('شارع الحريه', 'tertiary', 32.9)],
            [('مدينة الشروق', 'city', 8), ('القاهرة', 'admin', 4)],
            [],
        ]
        fake_conn = MagicMock()
        fake_conn.vendor = 'postgresql'
        fake_conn.cursor.return_value.__enter__.return_value = fake_cur

        with patch('django.db.connection', fake_conn):
            res = _postgis_reverse_geocode(30.163916, 31.640145)
        assert res is not None
        assert res['building_name'] == 'مون يارد مول'
        assert res['house_number'] == ''
        assert res['district'] != 'دار مصر'
        assert res['street'] == 'شارع الحريه'

    def test_geocode_search_uses_strict_matching_and_allows_fallback(self, api_client):
        strict_hit = [{
            'display_name': 'Value Mall، مركز المدينة 2، مدينة الشروق',
            'lat': 30.1558008,
            'lng': 31.640448,
            'source': 'egypt_osm',
        }]
        with patch('apps.accounts.meili_places.search_places_meilisearch', return_value=strict_hit) as mock_search, \
             patch('apps.accounts.place_search.ensure_places_seeded'), \
             patch('apps.accounts.place_search.search_places_redis', return_value=[]):
            resp = api_client.get('/api/v1/auth/geocode-search/?q=مول فاليو&lat=30.16&lng=31.64')
        assert resp.status_code == 200
        assert mock_search.call_args.kwargs['matching_strategy'] == 'all'
        assert any('Value Mall' in r['display_name'] for r in resp.data['results'])

    def test_map_style_includes_overture_buildings_when_available(self, api_client):
        with patch('apps.accounts.map_styles._martin_has_overture', return_value=True):
            resp = api_client.get('/api/v1/auth/map-style/light.json')
        assert resp.status_code == 200
        data = resp.json()
        assert 'overture' in data['sources']
        assert data['sources']['overture']['tiles'][0].endswith('/tiles/overture_buildings/{z}/{x}/{y}')
        layer_ids = [l['id'] for l in data['layers']]
        assert 'overture-building' in layer_ids
        assert layer_ids.index('overture-building') < layer_ids.index('building')

    def test_poi_with_housenumber_does_not_prepend_building_prefix(self, api_client):
        cache.delete('revgeo:v4:30.16511:31.60051')
        fake_pg = {
            'kind': 'poi',
            'house_number': '1',
            'building_name': 'سهر الليالي',
            'street': 'شارع إحسان عبد القدوس',
            'district': 'حى ريماس',
            'city': 'الشروق',
            'state': 'القاهرة',
        }
        with patch('apps.accounts.verified_archive.lookup_verified_address', return_value=None), \
             patch('apps.accounts.map_styles._postgis_reverse_geocode', return_value=fake_pg):
            r = api_client.get('/api/v1/auth/reverse-geocode/?lat=30.165113&lng=31.600514')
        assert r.status_code == 200
        assert r.data['building_name'] == 'سهر الليالي'
        assert r.data['house_number'] == '1'
        assert not r.data['display_name'].startswith('عمارة 1')
        assert r.data['display_name'] == 'سهر الليالي، شارع إحسان عبد القدوس، حى ريماس، الشروق، القاهرة'

    def test_verified_delivery_archive_takes_precedence_within_18m(self, api_client):
        from apps.accounts.verified_archive import upsert_verified_point
        cache.delete('revgeo:v4:30.16601:31.60101')
        with patch('apps.accounts.meili_places.index_places_meilisearch', return_value=True), \
             patch('apps.accounts.place_search.index_place', return_value=True):
            rec = upsert_verified_point(
                lat=30.16601,
                lng=31.60101,
                street='شارع التسعين الشمالي',
                building_number='14',
                district='التجمع الخامس',
                city='القاهرة الجديدة',
            )
        assert rec is not None
        with patch('apps.accounts.map_styles._postgis_reverse_geocode', return_value=None):
            r = api_client.get('/api/v1/auth/reverse-geocode/?lat=30.16605&lng=31.60105')
        assert r.status_code == 200
        assert r.data['source'] == 'verified_archive'
        assert r.data['house_number'] == '14'
        assert 'عمارة 14' in r.data['display_name']
        assert 'شارع التسعين الشمالي' in r.data['display_name']

    def test_osm_tile_proxy_minio_l2_and_redis_l1_caching(self, api_client):
        from datetime import datetime, timezone
        cache.delete('osm_tile:v2:16:38527:26961')

        png_payload = b'\x89PNG\r\n\x1a\n' + b'x' * 200
        origin_resp = MagicMock()
        origin_resp.status_code = 200
        origin_resp.content = png_payload

        fake_s3 = MagicMock()
        fake_s3.get_object.side_effect = FileNotFoundError('not in bucket yet')

        with patch('apps.accounts.views._get_tile_minio', return_value=(fake_s3, 'foxshop-media')), \
             patch('apps.accounts.views._get_tile_session') as mock_sess:
            mock_sess.return_value.get.return_value = origin_resp
            r1 = api_client.get('/api/v1/auth/tiles/16/38527/26961.png')

        assert r1.status_code == 200
        assert r1['Content-Type'] == 'image/png'
        assert r1['X-Tile-Cache'] == 'ORIGIN'
        fake_s3.put_object.assert_called_once()

        # L1 Redis hit (no MinIO read, no upstream fetch)
        with patch('apps.accounts.views._get_tile_minio', return_value=(fake_s3, 'foxshop-media')), \
             patch('apps.accounts.views._get_tile_session', side_effect=AssertionError('Should hit Redis L1')):
            r2 = api_client.get('/api/v1/auth/tiles/16/38527/26961.png')
        assert r2.status_code == 200
        assert r2['X-Tile-Cache'] == 'REDIS'

        # Evict Redis L1 -> verify persistent L2 MinIO hit without upstream fetch
        cache.delete('osm_tile:v2:16:38527:26961')
        body_mock = MagicMock()
        body_mock.read.return_value = png_payload
        fake_s3.get_object.side_effect = None
        fake_s3.get_object.return_value = {
            'Body': body_mock,
            'LastModified': datetime.now(timezone.utc),
        }
        with patch('apps.accounts.views._get_tile_minio', return_value=(fake_s3, 'foxshop-media')), \
             patch('apps.accounts.views._get_tile_session', side_effect=AssertionError('Should hit MinIO L2')):
            r3 = api_client.get('/api/v1/auth/tiles/16/38527/26961.png')
        assert r3.status_code == 200
        assert r3['X-Tile-Cache'] == 'MINIO'
