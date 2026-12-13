import time
from django.core.management.base import BaseCommand
from apps.accounts.meili_places import ensure_places_index, index_places_meilisearch, make_place_doc


class Command(BaseCommand):
    help = "Imports all named places from Egypt OSM PBF + DeliveryZones + Restaurants into Meilisearch."

    def add_arguments(self, parser):
        parser.add_argument('--pbf', type=str, default='/tmp/egypt-latest.osm.pbf')
        parser.add_argument('--batch-size', type=int, default=15000)

    def handle(self, *args, **options):
        import osmium

        pbf_path = options['pbf']
        batch_size = options['batch_size']

        t0 = time.time()
        ensure_places_index()

        # 1. Seed DeliveryZones & Restaurants first with high priority
        seed_docs = []
        from apps.restaurants.models import DeliveryZone, Restaurant
        for z in DeliveryZone.objects.filter(is_active=True):
            poly = z.polygon_coordinates or []
            if poly:
                lat = sum(float(p[0]) for p in poly) / len(poly)
                lng = sum(float(p[1]) for p in poly) / len(poly)
                label = f"{z.name}، {z.city}" if z.city and z.city not in z.name else z.name
                seed_docs.append(make_place_doc(label, lat, lng, source='zone', priority=100, name_ar=label, city=z.city or ''))

        for rest in Restaurant.objects.filter(is_active=True).exclude(latitude__isnull=True).exclude(longitude__isnull=True):
            label = f"{rest.name}، {rest.address_text}" if rest.address_text else rest.name
            seed_docs.append(make_place_doc(label, float(rest.latitude), float(rest.longitude), source='store', priority=80, name_ar=label))

        if seed_docs:
            index_places_meilisearch(seed_docs)
            self.stdout.write(f"Seeded {len(seed_docs)} zones/stores.")

        # 2. Stream all named nodes & ways from Egypt PBF
        seen = set()
        batch = []
        total_sent = 0
        important_places = {'city', 'town', 'village', 'suburb', 'neighbourhood', 'quarter', 'district', 'hamlet'}
        relevant_keys = ('place', 'highway', 'amenity', 'shop', 'tourism', 'leisure', 'railway', 'building', 'addr:street')

        class EgyptPlacesHandler(osmium.SimpleHandler):
            def _handle_obj(self, tags, lat, lng):
                nonlocal total_sent, batch
                name_ar = tags.get('name:ar') or ''
                name = tags.get('name') or ''
                primary_name = name_ar or name
                if not primary_name or len(primary_name.strip()) < 2:
                    return
                if not any(k in tags for k in relevant_keys):
                    return

                city = tags.get('addr:city') or tags.get('is_in:city') or ''
                district = tags.get('addr:suburb') or tags.get('addr:district') or ''
                parts = [p for p in [primary_name.strip(), district.strip(), city.strip()] if p]
                display_name = '، '.join(dict.fromkeys(parts))

                dedup_key = (display_name.lower(), round(lat, 3), round(lng, 3))
                if dedup_key in seen:
                    return
                seen.add(dedup_key)

                place_val = tags.get('place', '')
                prio = 60 if place_val in important_places else (30 if 'highway' in tags else 15)
                batch.append(make_place_doc(
                    display_name=display_name,
                    lat=lat,
                    lng=lng,
                    source='egypt_osm',
                    priority=prio,
                    name_ar=name_ar or name,
                    name=name or name_ar,
                    city=city,
                    district=district,
                ))
                if len(batch) >= batch_size:
                    index_places_meilisearch(batch)
                    total_sent += len(batch)
                    batch = []

            def node(self, n):
                if n.location.valid() and ('name' in n.tags or 'name:ar' in n.tags):
                    self._handle_obj(n.tags, n.location.lat, n.location.lon)

            def way(self, w):
                if ('name' in w.tags or 'name:ar' in w.tags) and len(w.nodes) > 0:
                    for nd in w.nodes:
                        if nd.location.valid():
                            self._handle_obj(w.tags, nd.location.lat, nd.location.lon)
                            break

        handler = EgyptPlacesHandler()
        handler.apply_file(pbf_path, locations=True)
        if batch:
            index_places_meilisearch(batch)
            total_sent += len(batch)

        elapsed = round(time.time() - t0, 2)
        self.stdout.write(self.style.SUCCESS(f"IMPORT_DONE total_osm_docs={total_sent} elapsed_sec={elapsed}"))
