import csv
import io
import time
from django.core.management.base import BaseCommand
from django.db import connection


PLACE_TYPES = {
    'neighbourhood', 'quarter', 'suburb', 'village',
    'town', 'city', 'district', 'hamlet', 'state', 'region',
}
POI_KEYS = ('amenity', 'shop', 'tourism', 'healthcare', 'office', 'leisure')


def _clean(val: str, limit: int) -> str:
    if not val:
        return ''
    return ' '.join(str(val).replace('\x00', '').split())[:limit]


def _pick_name(tags) -> str:
    return _clean(tags.get('name:ar') or tags.get('name') or tags.get('name:en') or '', 255)


class Command(BaseCommand):
    help = "Bulk-imports Egypt OSM buildings (housenumbers), POIs, named streets, and place polygons into PostGIS."

    def add_arguments(self, parser):
        parser.add_argument('--pbf', type=str, default='/osrm-data/egypt-latest.osm.pbf')
        parser.add_argument('--batch-size', type=int, default=50000)

    def handle(self, *args, **options):
        import osmium

        pbf_path = options['pbf']
        batch_size = options['batch_size']
        t0 = time.time()

        self.stdout.write(f"Starting PostGIS Egypt import from {pbf_path} ...")

        wkbfab = osmium.geom.WKBFactory()

        addr_buf = io.StringIO()
        addr_writer = csv.writer(addr_buf)
        street_buf = io.StringIO()
        street_writer = csv.writer(street_buf)
        place_buf = io.StringIO()
        place_writer = csv.writer(place_buf)

        addr_count = 0
        street_count = 0
        place_count = 0

        with connection.cursor() as cur:
            cur.execute("""
                CREATE TEMP TABLE tmp_overture_poi AS
                SELECT kind, housenumber, name, street, district, city, geom, poly_geom
                FROM accounts_osm_address
                WHERE kind = 'overture_poi';
            """)
            cur.execute("TRUNCATE TABLE accounts_osm_address, accounts_osm_street, accounts_osm_place RESTART IDENTITY;")
            # Drop GIST indexes during bulk load for maximum speed, then recreate once at the end
            cur.execute("""
                SELECT indexname, indexdef FROM pg_indexes
                WHERE tablename IN ('accounts_osm_address', 'accounts_osm_street', 'accounts_osm_place')
                  AND indexname NOT LIKE '%_pkey';
            """)
            saved_indexes = cur.fetchall()
            for idx_name, _ in saved_indexes:
                cur.execute(f'DROP INDEX IF EXISTS "{idx_name}";')

            def flush_addr():
                nonlocal addr_buf, addr_writer
                if addr_buf.tell() == 0:
                    return
                addr_buf.seek(0)
                cur.copy_expert(
                    "COPY accounts_osm_address (kind, housenumber, name, street, district, city, geom, poly_geom) "
                    "FROM STDIN WITH (FORMAT csv, FORCE_NOT_NULL (housenumber, name, street, district, city))",
                    addr_buf,
                )
                addr_buf = io.StringIO()
                addr_writer = csv.writer(addr_buf)

            def flush_street():
                nonlocal street_buf, street_writer
                if street_buf.tell() == 0:
                    return
                street_buf.seek(0)
                cur.copy_expert(
                    "COPY accounts_osm_street (name, highway_class, geom) "
                    "FROM STDIN WITH (FORMAT csv, FORCE_NOT_NULL (name, highway_class))",
                    street_buf,
                )
                street_buf = io.StringIO()
                street_writer = csv.writer(street_buf)

            def flush_place():
                nonlocal place_buf, place_writer
                if place_buf.tell() == 0:
                    return
                place_buf.seek(0)
                cur.copy_expert(
                    "COPY accounts_osm_place (name, place_type, admin_level, center, geom) "
                    "FROM STDIN WITH (FORMAT csv)",
                    place_buf,
                )
                place_buf = io.StringIO()
                place_writer = csv.writer(place_buf)

            class EgyptPostgisHandler(osmium.SimpleHandler):
                def _emit_addr(self, tags, lat: float, lng: float, is_building_way: bool = False, poly_wkt: str = ''):
                    nonlocal addr_count
                    hn = _clean(tags.get('addr:housenumber') or '', 40)
                    name = _pick_name(tags)
                    is_poi = any(k in tags for k in POI_KEYS)
                    if not hn and not (name and (is_poi or is_building_way or 'building' in tags)):
                        return
                    # Preserve POI identity even when addr:housenumber is also tagged (e.g. cafes, malls)
                    kind = 'poi' if (is_poi and name) else 'building'
                    street = _clean(tags.get('addr:street') or '', 255)
                    district = _clean(
                        tags.get('addr:suburb') or tags.get('addr:district') or tags.get('addr:neighbourhood') or '',
                        128,
                    )
                    city = _clean(tags.get('addr:city') or tags.get('is_in:city') or '', 128)
                    addr_writer.writerow([
                        kind, hn, name, street, district, city,
                        f"SRID=4326;POINT({lng:.6f} {lat:.6f})",
                        poly_wkt,
                    ])
                    addr_count += 1
                    if addr_count % batch_size == 0:
                        flush_addr()

                def node(self, n):
                    nonlocal place_count
                    if not n.tags or not n.location.valid():
                        return
                    t = n.tags
                    lat = n.location.lat
                    lng = n.location.lon

                    p_type = t.get('place')
                    if p_type in PLACE_TYPES:
                        name = _pick_name(t)
                        if name:
                            pt_wkt = f"SRID=4326;POINT({lng:.6f} {lat:.6f})"
                            place_writer.writerow([name, p_type[:32], '', pt_wkt, ''])
                            place_count += 1
                            if place_count % batch_size == 0:
                                flush_place()

                    self._emit_addr(t, lat, lng, is_building_way=False)

                def way(self, w):
                    nonlocal street_count
                    if not w.tags or len(w.nodes) == 0:
                        return
                    t = w.tags

                    # Named street LineString (drivable + pedestrian/compounds)
                    hw = t.get('highway')
                    if hw:
                        name = _pick_name(t)
                        if name:
                            pts = [
                                f"{nd.location.lon:.6f} {nd.location.lat:.6f}"
                                for nd in w.nodes
                                if nd.location.valid()
                            ]
                            if len(pts) >= 2:
                                street_writer.writerow([
                                    name, _clean(hw, 40), f"SRID=4326;LINESTRING({','.join(pts)})"
                                ])
                                street_count += 1
                                if street_count % batch_size == 0:
                                    flush_street()

                    # Building / POI centroid + footprint polygon for closed ways
                    if 'addr:housenumber' in t or 'building' in t or any(k in t for k in POI_KEYS):
                        lat_sum = 0.0
                        lng_sum = 0.0
                        ring_pts = []
                        first_ref = None
                        last_ref = None
                        for nd in w.nodes:
                            if nd.location.valid():
                                if first_ref is None:
                                    first_ref = nd.ref
                                last_ref = nd.ref
                                lat_sum += nd.location.lat
                                lng_sum += nd.location.lon
                                ring_pts.append(f"{nd.location.lon:.6f} {nd.location.lat:.6f}")
                        cnt = len(ring_pts)
                        if cnt > 0:
                            poly_wkt = ''
                            if cnt >= 4 and len(set(ring_pts)) >= 3 and (w.is_closed() or first_ref == last_ref):
                                if ring_pts[0] != ring_pts[-1]:
                                    ring_pts.append(ring_pts[0])
                                poly_wkt = f"SRID=4326;POLYGON(({','.join(ring_pts)}))"
                            self._emit_addr(
                                t,
                                lat_sum / cnt,
                                lng_sum / cnt,
                                is_building_way=('building' in t),
                                poly_wkt=poly_wkt,
                            )

                def area(self, a):
                    nonlocal place_count
                    if not a.tags:
                        return
                    t = a.tags
                    p_type = t.get('place')
                    boundary = t.get('boundary')
                    landuse = t.get('landuse')

                    resolved_type = None
                    if p_type in PLACE_TYPES:
                        resolved_type = p_type
                    elif boundary == 'administrative':
                        resolved_type = 'admin'
                    elif landuse in ('commercial', 'retail', 'residential'):
                        resolved_type = landuse

                    if not resolved_type:
                        return
                    name = _pick_name(t)
                    if not name:
                        return

                    admin_lvl = ''
                    if t.get('admin_level') and str(t.get('admin_level')).isdigit():
                        admin_lvl = str(int(t.get('admin_level')))

                    try:
                        wkb_hex = wkbfab.create_multipolygon(a)
                    except Exception:
                        return

                    # Store center lazily via SQL after load or compute lightweight centroid from outer ring
                    place_writer.writerow([name, resolved_type[:32], admin_lvl, 'SRID=4326;POINT(0 0)', f"SRID=4326;{wkb_hex}"])
                    place_count += 1
                    if place_count % batch_size == 0:
                        flush_place()

            handler = EgyptPostgisHandler()
            handler.apply_file(pbf_path, locations=True)
            flush_addr()
            flush_street()
            flush_place()

            cur.execute("""
                INSERT INTO accounts_osm_address (kind, housenumber, name, street, district, city, geom, poly_geom)
                SELECT kind, housenumber, name, street, district, city, geom, poly_geom
                FROM tmp_overture_poi;
            """)
            cur.execute("DROP TABLE IF EXISTS tmp_overture_poi;")

            # Compute true polygon centroids for imported areas
            cur.execute("""
                UPDATE accounts_osm_place
                SET center = ST_PointOnSurface(ST_MakeValid(geom))
                WHERE geom IS NOT NULL;
            """)

            self.stdout.write(f"Loaded rows: addr={addr_count:,}, streets={street_count:,}, places={place_count:,}. Rebuilding GIST indexes ...")
            for idx_name, idx_def in saved_indexes:
                cur.execute(idx_def)
            # Ensure spatial & lookup indexes always exist even after a prior interrupted import
            cur.execute("CREATE INDEX IF NOT EXISTS accounts_osm_address_geom_gist ON accounts_osm_address USING GIST (geom);")
            cur.execute("CREATE INDEX IF NOT EXISTS accounts_osm_address_poly_gist ON accounts_osm_address USING GIST (poly_geom);")
            cur.execute("CREATE INDEX IF NOT EXISTS accounts_osm_address_kind_idx ON accounts_osm_address USING btree (kind);")
            cur.execute("CREATE INDEX IF NOT EXISTS accounts_osm_street_geom_gist ON accounts_osm_street USING GIST (geom);")
            cur.execute("CREATE INDEX IF NOT EXISTS accounts_osm_place_center_gist ON accounts_osm_place USING GIST (center);")
            cur.execute("CREATE INDEX IF NOT EXISTS accounts_osm_place_geom_gist ON accounts_osm_place USING GIST (geom);")
            cur.execute("CREATE INDEX IF NOT EXISTS accounts_osm_place_type_idx ON accounts_osm_place USING btree (place_type);")
            cur.execute("ANALYZE accounts_osm_address; ANALYZE accounts_osm_street; ANALYZE accounts_osm_place;")

        elapsed = round(time.time() - t0, 2)
        self.stdout.write(self.style.SUCCESS(
            f"POSTGIS_IMPORT_DONE addr={addr_count:,} streets={street_count:,} places={place_count:,} in {elapsed}s"
        ))
