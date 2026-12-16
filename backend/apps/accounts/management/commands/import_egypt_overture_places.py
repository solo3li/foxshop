import csv
import io
import time
from django.core.management.base import BaseCommand
from django.db import connection
from apps.accounts.meili_places import ensure_places_index, index_places_meilisearch, make_place_doc


def _clean(val: str, limit: int) -> str:
    if not val:
        return ''
    return ' '.join(str(val).replace('\x00', '').split())[:limit]


class Command(BaseCommand):
    help = "Imports Egypt Overture Maps places (POIs) into PostGIS accounts_osm_address and Meilisearch places."

    def add_arguments(self, parser):
        parser.add_argument('--csv', type=str, default='/tmp/overture_egypt_places.csv')
        parser.add_argument('--batch-size', type=int, default=20000)

    def handle(self, *args, **options):
        csv_path = options['csv']
        batch_size = options['batch_size']
        t0 = time.time()

        ensure_places_index()

        buf = io.StringIO()
        writer = csv.writer(buf)
        meili_batch = []
        pg_count = 0
        meili_count = 0

        with connection.cursor() as cur:
            cur.execute("DELETE FROM accounts_osm_address WHERE kind = 'overture_poi';")

            def flush_pg():
                nonlocal buf, writer
                if buf.tell() == 0:
                    return
                buf.seek(0)
                cur.copy_expert(
                    "COPY accounts_osm_address (kind, housenumber, name, street, district, city, geom) "
                    "FROM STDIN WITH (FORMAT csv, FORCE_NOT_NULL (housenumber, name, street, district, city))",
                    buf,
                )
                buf = io.StringIO()
                writer = csv.writer(buf)

            with open(csv_path, 'r', encoding='utf-8') as f:
                reader = csv.DictReader(f)
                for row in reader:
                    name_ar = _clean(row.get('name_ar') or '', 255)
                    name_primary = _clean(row.get('name') or '', 255)
                    display_poi = name_ar or name_primary
                    if not display_poi or len(display_poi) < 2:
                        continue
                    try:
                        lat = float(row['lat'])
                        lng = float(row['lng'])
                    except (TypeError, ValueError, KeyError):
                        continue

                    street = _clean(row.get('street') or '', 255)
                    locality = _clean(row.get('locality') or '', 128)
                    region = _clean(row.get('region') or '', 128)
                    city = locality or region

                    writer.writerow([
                        'overture_poi',
                        '',
                        display_poi,
                        street,
                        locality,
                        city,
                        f"SRID=4326;POINT({lng:.6f} {lat:.6f})",
                    ])
                    pg_count += 1
                    if pg_count % batch_size == 0:
                        flush_pg()

                    parts = [p for p in [display_poi, locality, region] if p]
                    label = '، '.join(dict.fromkeys(parts))
                    meili_batch.append(make_place_doc(
                        display_name=label,
                        lat=lat,
                        lng=lng,
                        source='overture_poi',
                        priority=22,
                        name_ar=name_ar or name_primary,
                        name=name_primary or name_ar,
                        city=city,
                        district=locality,
                    ))
                    if len(meili_batch) >= 15000:
                        index_places_meilisearch(meili_batch)
                        meili_count += len(meili_batch)
                        meili_batch = []

            flush_pg()
            if meili_batch:
                index_places_meilisearch(meili_batch)
                meili_count += len(meili_batch)

            cur.execute("ANALYZE accounts_osm_address;")

        elapsed = round(time.time() - t0, 2)
        self.stdout.write(self.style.SUCCESS(
            f"OVERTURE_PLACES_DONE pg={pg_count:,} meili={meili_count:,} in {elapsed}s"
        ))
