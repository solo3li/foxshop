import hashlib
import urllib.request
from decimal import Decimal

from django.core.cache import cache
from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand
from django.utils.text import slugify

from apps.accounts.models import User
from apps.menus.meilisearch_service import (
    init_meilisearch_indexes,
    sync_menu_item_to_meili,
    sync_restaurant_to_meili,
)
from apps.menus.models import MenuCategory, MenuItem, Modifier, ModifierGroup
from apps.restaurants.models import DeliveryZone, Restaurant, StoreSector


IMAGE_FALLBACKS = {
    'RESTAURANT': 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=500&q=80&auto=format&fit=crop',
    'SUPERMARKET': 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=500&q=80&auto=format&fit=crop',
    'PHARMACY': 'https://images.unsplash.com/photo-1587854692152-cbe660dbde88?w=500&q=80&auto=format&fit=crop',
    'CAFE': 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=500&q=80&auto=format&fit=crop',
    'SWEETS': 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=500&q=80&auto=format&fit=crop',
    'BUTCHERY_VEG': 'https://images.unsplash.com/photo-1607623814075-e51df1bdc82f?w=500&q=80&auto=format&fit=crop',
    'FLOWERS_GIFTS': 'https://images.unsplash.com/photo-1487530811176-3780de880c2d?w=500&q=80&auto=format&fit=crop',
    'GENERAL_RETAIL': 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=500&q=80&auto=format&fit=crop',
}

SECTORS_DATA = [
    {
        'code': 'RESTAURANT',
        'name': 'المطاعم',
        'short_title': 'مطاعم',
        'search_placeholder': 'ابحث عن برجر، بيتزا، شاورما، مشويات...',
        'icon_name': 'utensils',
        'sort_order': 1,
        'image_url': 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=400&q=80&auto=format&fit=crop',
    },
    {
        'code': 'SUPERMARKET',
        'legacy_code': '099',
        'name': 'السوبر ماركت',
        'short_title': 'ماركت',
        'search_placeholder': 'ابحث عن بقالة، ألبان، مخبوزات، منظفات...',
        'icon_name': 'shopping-basket',
        'sort_order': 2,
        'image_url': 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=400&q=80&auto=format&fit=crop',
    },
    {
        'code': 'PHARMACY',
        'name': 'الصيدليات',
        'short_title': 'صيدليات',
        'search_placeholder': 'ابحث عن أدوية، فيتامينات، عناية شخصية...',
        'icon_name': 'pill',
        'sort_order': 3,
        'image_url': 'https://images.unsplash.com/photo-1587854692152-cbe660dbde88?w=400&q=80&auto=format&fit=crop',
    },
    {
        'code': 'CAFE',
        'name': 'كافيهات ومشروبات',
        'short_title': 'كافيهات',
        'search_placeholder': 'ابحث عن قهوة، لاتيه، عصائر طازجة، آيس كريم...',
        'icon_name': 'coffee',
        'sort_order': 4,
        'image_url': 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=400&q=80&auto=format&fit=crop',
    },
    {
        'code': 'SWEETS',
        'name': 'حلويات ومخبوزات',
        'short_title': 'حلويات',
        'search_placeholder': 'ابحث عن كنافة، تورت، كرواسون، دوناتس...',
        'icon_name': 'cake',
        'sort_order': 5,
        'image_url': 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=400&q=80&auto=format&fit=crop',
    },
    {
        'code': 'BUTCHERY_VEG',
        'name': 'لحوم وخضار',
        'short_title': 'لحوم وخضار',
        'search_placeholder': 'ابحث عن لحوم بلدي، دواجن، خضار وفاكهة...',
        'icon_name': 'beef',
        'sort_order': 6,
        'image_url': 'https://images.unsplash.com/photo-1607623814075-e51df1bdc82f?w=400&q=80&auto=format&fit=crop',
    },
    {
        'code': 'FLOWERS_GIFTS',
        'name': 'زهور وهدايا',
        'short_title': 'زهور وهدايا',
        'search_placeholder': 'ابحث عن بوكيهات ورد، شوكولاتة، هدايا...',
        'icon_name': 'gift',
        'sort_order': 7,
        'image_url': 'https://images.unsplash.com/photo-1487530811176-3780de880c2d?w=400&q=80&auto=format&fit=crop',
    },
    {
        'code': 'GENERAL_RETAIL',
        'name': 'متاجر عامة',
        'short_title': 'متاجر عامة',
        'search_placeholder': 'ابحث عن إلكترونيات، مستلزمات منزلية، مكتبات...',
        'icon_name': 'shopping-bag',
        'sort_order': 8,
        'image_url': 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=400&q=80&auto=format&fit=crop',
    },
]

STORES_DATA = [
    # ─────────────────────── 1. RESTAURANT (4 stores) ───────────────────────
    {
        'name': 'شاورما',
        'slug_key': 'shawarma_house',
        'store_type': 'RESTAURANT',
        'description': 'أشهى ساندوتشات وفتة الشاورما السوري والمصري المشوية على الفحم مع صوص الثومية الأصلي.',
        'address_text': 'محور الشباب، الشروق',
        'lat': '30.145962',
        'lng': '31.638703',
        'rating': '4.9',
        'rating_count': 420,
        'prep': 20,
        'delivery_fee': '15.00',
        'min_order': '60.00',
        'preserve_existing_images': True,
        'logo_url': 'https://images.unsplash.com/photo-1529006557810-274b9b2fc783?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1561651823-34feb02250e4?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'ساندوتشات الشاورما',
                [
                    ('شاورما فراخ سوري', 'شاورما دجاج متبلة في خبز صاج محمص مع ثومية ومخلل خيار', 95, 'PIECE', 'https://images.unsplash.com/photo-1529006557810-274b9b2fc783?w=400&q=80&auto=format&fit=crop', True),
                    ('شاورما لحم بلدي', 'شاورما لحم بقري طازج مع بقدونس وطحينة وبصل سماق', 120, 'PIECE', 'https://images.unsplash.com/photo-1561651823-34feb02250e4?w=400&q=80&auto=format&fit=crop', True),
                    ('وجبة فتة شاورما ميكس', 'أرز بسمتي مع خبز محمص وشاورما فراخ ولحم وصوص ثومية', 175, 'PIECE', 'https://images.unsplash.com/photo-1544025162-d76694265947?w=400&q=80&auto=format&fit=crop', False),
                    ('بوكس شاورما عربي', 'قطع شاورما عربي مقطعة مع بطاطس مقرمشة وثومية ومخلل', 145, 'PIECE', 'https://images.unsplash.com/photo-1626700051175-6818013e1d4f?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'برجر تايم مدينتي',
        'slug_key': 'burger_time_madinaty',
        'store_type': 'RESTAURANT',
        'description': 'برجر لحم أنجوس طازج مشوي على اللهب مع خبز بريوش وصوصات خاصة يومية.',
        'address_text': 'أوبن إير مول، مدينتي',
        'lat': '30.153800',
        'lng': '31.648500',
        'rating': '4.8',
        'rating_count': 315,
        'prep': 25,
        'delivery_fee': '18.00',
        'min_order': '80.00',
        'logo_url': 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1550547660-d9450f859349?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'البرجر',
                [
                    ('برجر كلاسيك لحم', 'برجر لحم بقري مشوي مع جبنة شيدر وخس وطماطم وصوص خاص', 135, 'PIECE', 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=400&q=80&auto=format&fit=crop', True),
                    ('دبل تشيز برجر', 'قطعتين لحم بقري مشوي مع دبل جبنة شيدر ذائبة', 185, 'PIECE', 'https://images.unsplash.com/photo-1553979459-d2229ba7433b?w=400&q=80&auto=format&fit=crop', True),
                    ('برجر دجاج كريسبي', 'صدور دجاج مقرمشة متبلة مع خس ومايونيز وجبنة', 120, 'PIECE', 'https://images.unsplash.com/photo-1606755962773-d324e0a13086?w=400&q=80&auto=format&fit=crop', False),
                    ('بطاطس تشيدر وهالبينو', 'بطاطس مقرمشة مغطاة بصوص جبنة شيدر ساخن وهالبينو', 65, 'PIECE', 'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?w=400&q=80&auto=format&fit=crop', False),
                    ('برجر مشروم سويس', 'لحم بقري مشوي مع مشروم سوتيه وجبنة سويسرية', 165, 'PIECE', 'https://images.unsplash.com/photo-1550547660-d9450f859349?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'بيتزا هوم',
        'slug_key': 'pizza_home',
        'store_type': 'RESTAURANT',
        'description': 'بيتزا إيطالية أصلية بعجينة مخمرة 48 ساعة في فرن حجري ومكونات طازجة.',
        'address_text': 'الحي الثاني، الشروق',
        'lat': '30.159000',
        'lng': '31.653000',
        'rating': '4.7',
        'rating_count': 260,
        'prep': 25,
        'delivery_fee': '15.00',
        'min_order': '75.00',
        'logo_url': 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'البيتزا الإيطالية',
                [
                    ('بيتزا مارجريتا', 'صوص طماطم إيطالي مع جبنة موزاريلا وريحان طازج', 140, 'PIECE', 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?w=400&q=80&auto=format&fit=crop', True),
                    ('بيتزا بيبروني', 'شرائح بيبروني بقري مع موزاريلا غنية وأوريجانو', 175, 'PIECE', 'https://images.unsplash.com/photo-1628840042765-356cda07504e?w=400&q=80&auto=format&fit=crop', True),
                    ('بيتزا تشيكن رانش', 'دجاج مشوي مع صوص الرانش الكريمي وجبنة موزاريلا', 185, 'PIECE', 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=400&q=80&auto=format&fit=crop', False),
                    ('بيتزا سوبريم خضار ولحوم', 'فلفل ألوان وزيتون ومشروم وسوسيس وموزاريلا', 195, 'PIECE', 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=400&q=80&auto=format&fit=crop', False),
                    ('باستا ألفريدو دجاج', 'مكرونة فيتوتشيني بصوص الكريمة والبارميزان والدجاج المشوي', 155, 'PIECE', 'https://images.unsplash.com/photo-1645112411341-6c4fd023714a?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'حضرموت مشويات',
        'slug_key': 'hadramout_grills',
        'store_type': 'RESTAURANT',
        'description': 'مشويات على الفحم، مندي ومظبي لحم وفراخ، وكفتة وطرب بلدي أصلي.',
        'address_text': 'طريق السادات، الشروق',
        'lat': '30.136000',
        'lng': '31.641000',
        'rating': '4.8',
        'rating_count': 510,
        'prep': 35,
        'delivery_fee': '20.00',
        'min_order': '100.00',
        'logo_url': 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1544025162-d76694265947?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'المشويات والمندي',
                [
                    ('نصف فرخة مندي على الفحم', 'دجاج مندي متبل يقدم مع أرز بسمتي ودقوس وسلطة خضراء', 195, 'PIECE', 'https://images.unsplash.com/photo-1598103442097-8b74394b95c6?w=400&q=80&auto=format&fit=crop', True),
                    ('كفتة مشوية على الفحم (نصف كيلو)', 'كفتة ضاني وبتلو متبلة تقدم مع طحينة وعيش بلدي وسلطات', 290, 'PIECE', 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=400&q=80&auto=format&fit=crop', True),
                    ('ميكس جريل ملكي', 'كباب وكفتة وشيش طاووق وريش ضاني مع أرز بسمتي', 380, 'PIECE', 'https://images.unsplash.com/photo-1544025162-d76694265947?w=400&q=80&auto=format&fit=crop', False),
                    ('طاجن ورق عنب بالموزة', 'ورق عنب مطهو بالليمون ودبس الرمان مع موزة ضاني دايبة', 340, 'PIECE', 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },

    # ─────────────────────── 2. SUPERMARKET (3 stores) ───────────────────────
    {
        'name': 'سوبر ماركت البركة',
        'slug_key': 'albaraka_market',
        'store_type': 'SUPERMARKET',
        'description': 'كل احتياجات البيت اليومية من ألبان وأجبان وبقالة ومشروبات بتوصيل سريع خلال 25 دقيقة.',
        'address_text': 'ميدان الجامعة الفرنسية، الشروق',
        'lat': '30.141200',
        'lng': '31.634000',
        'rating': '4.8',
        'rating_count': 285,
        'prep': 15,
        'delivery_fee': '12.00',
        'min_order': '50.00',
        'logo_url': 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1578916171728-46686eac8d58?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'الألبان والمخبوزات',
                [
                    ('حليب طازج كامل الدسم 1 لتر', 'حليب طبيعي مبستر كامل الدسم من مزارع محلية', 48, 'LITER', 'https://images.unsplash.com/photo-1550583724-b2692b85b150?w=400&q=80&auto=format&fit=crop', True),
                    ('خبز بريوش طازج', 'خبز طازج مخبوز يومياً بالزبدة الطبيعية', 35, 'PIECE', 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=400&q=80&auto=format&fit=crop', True),
                    ('طبق بيض بلدي طازج (30 بيضة)', 'بيض مزارع طازج مغلف بعناية', 165, 'PIECE', 'https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?w=400&q=80&auto=format&fit=crop', False),
                    ('جبنة شيدر مستوردة 250 جم', 'جبنة شيدر ناضجة غنية الطعم للساندوتشات', 95, 'PIECE', 'https://images.unsplash.com/photo-1486297678162-eb2a19b0a32d?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'هايبر الشروق',
        'slug_key': 'hyper_shorouk',
        'store_type': 'SUPERMARKET',
        'description': 'هايبر ماركت شامل بأفضل أسعار الجملة للبقالة، الزيوت، المنظفات، والمشروبات.',
        'address_text': 'مول بانوراما، الشروق',
        'lat': '30.148500',
        'lng': '31.628000',
        'rating': '4.7',
        'rating_count': 390,
        'prep': 20,
        'delivery_fee': '15.00',
        'min_order': '70.00',
        'logo_url': 'https://images.unsplash.com/photo-1534723452862-4c874018d66d?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1604719312566-8912e9227c6a?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'البقالة والأساسيات',
                [
                    ('أرز بسمتي هندي ذهبي 1 كجم', 'أرز بسمتي طويل الحبة عالي الجودة', 78, 'KG', 'https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400&q=80&auto=format&fit=crop', True),
                    ('زيت زيتون بكر ممتاز 500 مل', 'عصرة أولى على البارد للسلطات والطبخ الصحي', 210, 'PIECE', 'https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?w=400&q=80&auto=format&fit=crop', True),
                    ('مكرونة إيطالية سباجيتي 500 جم', 'مكرونة سميد قمح صلب لا تلتصق', 32, 'PIECE', 'https://images.unsplash.com/photo-1551462147-ff29053bfc14?w=400&q=80&auto=format&fit=crop', False),
                    ('عسل نحل طبيعي جبلي 500 جم', 'عسل نحل نقي 100% بدون إضافات', 185, 'PIECE', 'https://images.unsplash.com/photo-1587049352846-4a222e784d38?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'ماركت الخير',
        'slug_key': 'alkheir_market',
        'store_type': 'SUPERMARKET',
        'description': 'بقالة سريعة وسناكس ومشروبات باردة ومثلجات تصلك في أقل من 20 دقيقة.',
        'address_text': 'المجاورة الثالثة، الشروق',
        'lat': '30.132500',
        'lng': '31.644500',
        'rating': '4.6',
        'rating_count': 174,
        'prep': 15,
        'delivery_fee': '10.00',
        'min_order': '40.00',
        'logo_url': 'https://images.unsplash.com/photo-1583258292688-d0213dc5a3a8?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'المشروبات والتسالي',
                [
                    ('مياه معدنية طبيعية (كرتونة 12 زجاجة)', 'مياه نقية 600 مل × 12 عبوة', 62, 'PIECE', 'https://images.unsplash.com/photo-1560023907-5f339617ea30?w=400&q=80&auto=format&fit=crop', True),
                    ('عصير برتقال طبيعي 1 لتر', 'عصير برتقال بدون سكر مضاف', 45, 'LITER', 'https://images.unsplash.com/photo-1600271886742-f049cd451bba?w=400&q=80&auto=format&fit=crop', True),
                    ('مكسرات مشكلة محمصة 250 جم', 'لوز وكاجو وفستق وبندق محمص بالملح الخفيف', 145, 'PIECE', 'https://images.unsplash.com/photo-1599599810769-bcde5a160d32?w=400&q=80&auto=format&fit=crop', False),
                    ('شوكولاتة داكنة فاخرة 100 جم', 'شوكولاتة بلجيكية بنسبة كاكاو 70%', 75, 'PIECE', 'https://images.unsplash.com/photo-1511381939415-e44015466834?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },

    # ─────────────────────── 3. PHARMACY (3 stores) ───────────────────────
    {
        'name': 'صيدلية الحياة',
        'slug_key': 'alhayat_pharmacy',
        'store_type': 'PHARMACY',
        'description': 'خدمة صيدلانية متكاملة 24 ساعة — أدوية، فيتامينات، مستحضرات تجميل وعناية بالبشرة.',
        'address_text': 'الحي الأول، الشروق',
        'lat': '30.137500',
        'lng': '31.629500',
        'rating': '4.9',
        'rating_count': 310,
        'prep': 15,
        'delivery_fee': '12.00',
        'min_order': '30.00',
        'logo_url': 'https://images.unsplash.com/photo-1587854692152-cbe660dbde88?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'العناية والفيتامينات',
                [
                    ('فيتامين سي فوار 1000 مجم', 'مكمل غذائي لتقوية المناعة بطعم البرتقال', 85, 'PIECE', 'https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?w=400&q=80&auto=format&fit=crop', True),
                    ('أوميجا 3 بلس 30 كبسولة', 'زيت سمك نقي لدعم صحة القلب والتركيز', 140, 'PIECE', 'https://images.unsplash.com/photo-1550572017-edd951b55104?w=400&q=80&auto=format&fit=crop', True),
                    ('واقي شمس طبي SPF 50+', 'حماية عالية من الأشعة فوق البنفسجية لجميع أنواع البشرة', 295, 'PIECE', 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=400&q=80&auto=format&fit=crop', False),
                    ('جهاز قياس حرارة رقمي سريع', 'ترمومتر ديجيتال دقيق للاستخدام المنزلي والأطفال', 130, 'PIECE', 'https://images.unsplash.com/photo-1584017911766-d451b3d0e843?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'صيدلية العزبي - مدينتي',
        'slug_key': 'elezaby_madinaty',
        'store_type': 'PHARMACY',
        'description': 'أكبر تشكيلة من الأدوية، منتجات العناية بالبشرة والشعر، ومستلزمات الأم والطفل.',
        'address_text': 'ساوث بارك، مدينتي',
        'lat': '30.151000',
        'lng': '31.656000',
        'rating': '4.9',
        'rating_count': 640,
        'prep': 20,
        'delivery_fee': '15.00',
        'min_order': '50.00',
        'logo_url': 'https://images.unsplash.com/photo-1576602976047-174e57a47881?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1631549916768-4119b2e5f926?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'العناية بالبشرة والشعر',
                [
                    ('غسول وجه طبي للبشرة المختلطة', 'ينظف المسام بلطف دون تجفيف البشرة 200 مل', 240, 'PIECE', 'https://images.unsplash.com/photo-1556228578-8c89e6adf883?w=400&q=80&auto=format&fit=crop', True),
                    ('سيروم هيالورونيك أسيد مرطب', 'ترطيب عميق ونضارة فورية للبشرة 30 مل', 320, 'PIECE', 'https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=400&q=80&auto=format&fit=crop', True),
                    ('شامبو طبي مقوي للشعر 400 مل', 'خالي من السلفات والبارابين لتقليل التساقط', 195, 'PIECE', 'https://images.unsplash.com/photo-1535585209827-a15fcdbc4c2d?w=400&q=80&auto=format&fit=crop', False),
                    ('كريم مرطب لليدين والجسم', 'تركيبة غنية بالبانثينول وزبدة الشيا', 115, 'PIECE', 'https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'صيدلية الشفاء',
        'slug_key': 'alshifa_pharmacy',
        'store_type': 'PHARMACY',
        'description': 'إسعافات أولية، مستلزمات أطفال، فيتامينات يومية، وتوصيل طارئ سريع.',
        'address_text': 'طريق الشباب، الشروق',
        'lat': '30.143000',
        'lng': '31.622000',
        'rating': '4.7',
        'rating_count': 195,
        'prep': 15,
        'delivery_fee': '10.00',
        'min_order': '30.00',
        'logo_url': 'https://images.unsplash.com/photo-1585435557343-3b092031a831?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1587854692152-cbe660dbde88?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'الإسعافات والأطفال',
                [
                    ('حقيبة إسعافات أولية منزلية', 'تحتوي على شاش معقم ولصقات طبية ومطهر', 180, 'PIECE', 'https://images.unsplash.com/photo-1603398938378-e54eab446dde?w=400&q=80&auto=format&fit=crop', True),
                    ('فيتامين د3 5000 وحدة (60 قرص)', 'لدعم صحة العظام والمناعة اليومية', 125, 'PIECE', 'https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?w=400&q=80&auto=format&fit=crop', False),
                    ('مناديل مبللة للأطفال خالية من العطور', 'عبوة 72 منديل ناعمة وآمنة على البشرة الحساسة', 55, 'PIECE', 'https://images.unsplash.com/photo-1515488042361-ee00e0ddd4e4?w=400&q=80&auto=format&fit=crop', False),
                    ('معجون أسنان طبي مبيض وللأسنان الحساسة', 'حماية متكاملة للثة والمينا 75 مل', 72, 'PIECE', 'https://images.unsplash.com/photo-1559591937-e6821c074a22?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },

    # ─────────────────────── 4. CAFE (3 stores) ───────────────────────
    {
        'name': 'كافيه أرابيكا',
        'slug_key': 'arabica_cafe',
        'store_type': 'CAFE',
        'description': 'قهوة مختصة محمصة طازجاً يومياً، إسبريسو، سبانيش لاتيه، ومشروبات مثلجة مميزة.',
        'address_text': 'بوابة 2، الشروق',
        'lat': '30.144500',
        'lng': '31.635500',
        'rating': '4.9',
        'rating_count': 410,
        'prep': 15,
        'delivery_fee': '12.00',
        'min_order': '45.00',
        'logo_url': 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'القهوة المختصة',
                [
                    ('آيس سبانيش لاتيه', 'إسبريسو مزدوج مع حليب مكثف محلى وثلج', 85, 'PIECE', 'https://images.unsplash.com/photo-1517701550927-30cf4ba1dba5?w=400&q=80&auto=format&fit=crop', True),
                    ('كابتشينو إيطالي كلاسيك', 'شوت إسبريسو غني مع حليب مبخر ورغوة كثيفة', 70, 'PIECE', 'https://images.unsplash.com/photo-1572442388796-11668a67e53d?w=400&q=80&auto=format&fit=crop', True),
                    ('كراميل ماكياتو مثلج', 'إسبريسو وحليب بارد مع صوص كراميل مملح', 90, 'PIECE', 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?w=400&q=80&auto=format&fit=crop', False),
                    ('ماتشا لاتيه بارد', 'شاي ماتشا ياباني أصلي مع حليب بارد وعسل خفيف', 95, 'PIECE', 'https://images.unsplash.com/photo-1515823064-d6e0c04616a7?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'موكا هاوس',
        'slug_key': 'mocha_house',
        'store_type': 'CAFE',
        'description': 'فرابتشينو، هوت شوكليت بلجيكي، قهوة تركي، ومشروبات شتوية وصيفية مبتكرة.',
        'address_text': 'كرافت زون، مدينتي',
        'lat': '30.155200',
        'lng': '31.644200',
        'rating': '4.7',
        'rating_count': 230,
        'prep': 15,
        'delivery_fee': '15.00',
        'min_order': '50.00',
        'logo_url': 'https://images.unsplash.com/photo-1442512595331-e89e73853f31?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'المشروبات المميزة',
                [
                    ('آيس موكا شوكولاتة', 'إسبريسو مع شوكولاتة بلجيكية داكنة وكريمة مخفوقة', 92, 'PIECE', 'https://images.unsplash.com/photo-1578314675249-a6910f80cc4e?w=400&q=80&auto=format&fit=crop', True),
                    ('هوت شوكليت بالمارشميلو', 'شوكولاتة ساخنة كريمية مغطاة بقطع المارشميلو', 80, 'PIECE', 'https://images.unsplash.com/photo-1542990253-0d0f5be5f0ed?w=400&q=80&auto=format&fit=crop', True),
                    ('فلات وايت مزدوج', 'دبل ريستريتو مع حليب ميكروفوم حريري', 75, 'PIECE', 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=400&q=80&auto=format&fit=crop', False),
                    ('قهوة تركي محوجة دبل', 'بن برازيلي فاخر بالهيل مع وش ثقيل', 45, 'PIECE', 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'جوس لاب للعصائر',
        'slug_key': 'juice_lab',
        'store_type': 'CAFE',
        'description': 'عصائر فريش 100% بدون سكر، سموثي فواكه استوائية، وميلك شيك طبيعي.',
        'address_text': 'شارع الحرية، الشروق',
        'lat': '30.139000',
        'lng': '31.637500',
        'rating': '4.8',
        'rating_count': 185,
        'prep': 15,
        'delivery_fee': '12.00',
        'min_order': '45.00',
        'logo_url': 'https://images.unsplash.com/photo-1622597467836-f3285f2131b8?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1589733955941-5eeaf752f6dd?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'العصائر والسموثي',
                [
                    ('سموثي مانجو وباشن فروت', 'مانجو طبيعية مثلجة مع باشن فروت منعش', 75, 'PIECE', 'https://images.unsplash.com/photo-1623065422902-30a2d299bbe4?w=400&q=80&auto=format&fit=crop', True),
                    ('عصير فراولة فريش باللبن', 'فراولة طازجة مضروبة مع حليب طازج وعسل', 65, 'PIECE', 'https://images.unsplash.com/photo-1553530666-ba11a7da3888?w=400&q=80&auto=format&fit=crop', True),
                    ('ديتوكس أخضر (تفاح وكيوي ونعناع)', 'عصير طبيعي معصور على البارد للانتعاش والطاقة', 70, 'PIECE', 'https://images.unsplash.com/photo-1610970881699-44a5587cabec?w=400&q=80&auto=format&fit=crop', False),
                    ('ميلك شيك أوريو وفانيليا', 'آيس كريم فانيليا مع بسكويت أوريو وكريمة', 85, 'PIECE', 'https://images.unsplash.com/photo-1572490122747-3968b75cc699?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },

    # ─────────────────────── 5. SWEETS (3 stores) ───────────────────────
    {
        'name': 'حلواني السلطان',
        'slug_key': 'sultan_sweets',
        'store_type': 'SWEETS',
        'description': 'أفخر الحلويات الشرقية بالسمن البلدي والفستق الحلبي — كنافة، بقلاوة، وبسبوسة طازجة.',
        'address_text': 'محور جمال عبد الناصر، الشروق',
        'lat': '30.146800',
        'lng': '31.632200',
        'rating': '4.9',
        'rating_count': 470,
        'prep': 20,
        'delivery_fee': '15.00',
        'min_order': '70.00',
        'logo_url': 'https://images.unsplash.com/photo-1519676867240-f03562e64548?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1551024601-bec78aea704b?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'حلويات شرقية',
                [
                    ('كنافة نابلسية بالجبنة الساخنة', 'كنافة مقرمشة محشوة جبنة عكاوي أصلية مع فستق حلبي', 145, 'PIECE', 'https://images.unsplash.com/photo-1579372786545-d24232daf58c?w=400&q=80&auto=format&fit=crop', True),
                    ('علبة بقلاوة فاخرة بالفستق (500 جم)', 'طبقات رقائق مقرمشة بالسمن البلدي والفستق', 240, 'PIECE', 'https://images.unsplash.com/photo-1519676867240-f03562e64548?w=400&q=80&auto=format&fit=crop', True),
                    ('بسبوسة بالقشطة والمكسرات (500 جم)', 'بسبوسة مرملة بالسمن البلدي محشوة قشطة طازجة', 160, 'PIECE', 'https://images.unsplash.com/photo-1551024601-bec78aea704b?w=400&q=80&auto=format&fit=crop', False),
                    ('طاجن أم علي بالمكسرات', 'رقائق ميل فوي بالحليب الساخن والقشطة والمكسرات', 90, 'PIECE', 'https://images.unsplash.com/photo-1488477181946-6428a0291777?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'بكري لاونج للمخبوزات',
        'slug_key': 'bakery_lounge',
        'store_type': 'SWEETS',
        'description': 'مخبوزات فرنسية طازجة، كرواسون بالزبدة، تشيز كيك، وتورت مناسبات يومية.',
        'address_text': 'بوابة 1، مدينتي',
        'lat': '30.156500',
        'lng': '31.649800',
        'rating': '4.8',
        'rating_count': 290,
        'prep': 20,
        'delivery_fee': '15.00',
        'min_order': '65.00',
        'logo_url': 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'الكرواسون والتورت',
                [
                    ('كرواسون زبدة فرنسي طازج', 'مخبوز يومياً بزبدة طبيعية مقرمش من الخارج وهش من الداخل', 55, 'PIECE', 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=400&q=80&auto=format&fit=crop', True),
                    ('تشيز كيك توت أحمر (قطعة)', 'قاعدة بسكويت مقرمش مع جبنة كريمية وصوص توت طبيعي', 95, 'PIECE', 'https://images.unsplash.com/photo-1533134242443-d4fd215305ad?w=400&q=80&auto=format&fit=crop', True),
                    ('تورتة شوكولاتة جاناش (مقاس وسط)', 'كيك شوكولاتة غني مع طبقات جاناش شوكولاتة بلجيكية', 360, 'PIECE', 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=400&q=80&auto=format&fit=crop', False),
                    ('سينابون رول بكريمة الجبن', 'رول قرفة دافئ مغطى بصوص الجبنة الكريمية والكراميل', 80, 'PIECE', 'https://images.unsplash.com/photo-1509365465985-25d11c17e812?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'دوناتس آند مور',
        'slug_key': 'donuts_and_more',
        'store_type': 'SWEETS',
        'description': 'دوناتس طازجة محشوة، وافل بلجيكي، وبان كيك بالنوتيلا والفراولة.',
        'address_text': 'ميدان الجامعات، الشروق',
        'lat': '30.140200',
        'lng': '31.641800',
        'rating': '4.7',
        'rating_count': 210,
        'prep': 15,
        'delivery_fee': '12.00',
        'min_order': '55.00',
        'logo_url': 'https://images.unsplash.com/photo-1551024601-bec78aea704b?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1527515637462-cff94eecc1ac?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'الدوناتس والوافل',
                [
                    ('بوكس 6 قطع دوناتس مشكلة', 'تشكيلة شوكولاتة ولوتس وفراولة وكريمة كاسترد', 175, 'PIECE', 'https://images.unsplash.com/photo-1551024601-bec78aea704b?w=400&q=80&auto=format&fit=crop', True),
                    ('وافل بلجيكي بالنوتيلا والفراولة', 'وافل مقرمش ساخن مع نوتيلا أصلية وشرائح فراولة طازجة', 110, 'PIECE', 'https://images.unsplash.com/photo-1562376552-0d160a2f238d?w=400&q=80&auto=format&fit=crop', True),
                    ('كوكيز شوكولاتة طرية (3 قطع)', 'كوكيز محشوة قطع شوكولاتة ذائبة مخبوزة للتو', 90, 'PIECE', 'https://images.unsplash.com/photo-1499636136210-6f4ee915583e?w=400&q=80&auto=format&fit=crop', False),
                    ('بان كيك مابل سيروب وتوت', 'طبقات بان كيك هشة مع زبدة ومابل سيروب وتوت أزرق', 105, 'PIECE', 'https://images.unsplash.com/photo-1567620905732-2d1ec7ab7445?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },

    # ─────────────────────── 6. BUTCHERY_VEG (3 stores) ───────────────────────
    {
        'name': 'جزارة البركة البلدي',
        'slug_key': 'albaraka_butcher',
        'store_type': 'BUTCHERY_VEG',
        'description': 'لحوم بلدي طازجة يومياً، قطعيات ستيك، مفروم، وسجق بلدي متبل بتغليف صحي مبرد.',
        'address_text': 'الحي الرابع، الشروق',
        'lat': '30.135200',
        'lng': '31.633500',
        'rating': '4.8',
        'rating_count': 245,
        'prep': 25,
        'delivery_fee': '18.00',
        'min_order': '120.00',
        'logo_url': 'https://images.unsplash.com/photo-1607623814075-e51df1bdc82f?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1588347818036-558601350947?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'اللحوم البلدي الطازجة',
                [
                    ('لحم كندوز بلدي مكعبات (1 كجم)', 'قطعيات طرية مناسبة للطبخ والطواجن مغلفة حرارياً', 420, 'KG', 'https://images.unsplash.com/photo-1607623814075-e51df1bdc82f?w=400&q=80&auto=format&fit=crop', True),
                    ('ستيك ريب آي بلدي (500 جم)', 'شرائح ستيك متوازنة الدهن للشوي السريع', 260, 'PIECE', 'https://images.unsplash.com/photo-1588347818036-558601350947?w=400&q=80&auto=format&fit=crop', True),
                    ('لحم مفروم بلدي قليل الدسم (1 كجم)', 'مفروم طازج يومياً للكفتة والمكرونة بالبشاميل', 395, 'KG', 'https://images.unsplash.com/photo-1603048297172-c92544798d5a?w=400&q=80&auto=format&fit=crop', False),
                    ('سجق بلدي متبل (500 جم)', 'سجق بلدي بالبهارات الشرقية الأصلية', 210, 'PIECE', 'https://images.unsplash.com/photo-1529692236671-f1f6cf9683ba?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'فريش ماركت خضار وفاكهة',
        'slug_key': 'fresh_veg_fruit',
        'store_type': 'BUTCHERY_VEG',
        'description': 'خضروات وفواكه قطفة اليوم من المزرعة مباشرة — منتقاة بالواحدة وتغليف نظيف.',
        'address_text': 'السوق التجاري، الشروق',
        'lat': '30.147200',
        'lng': '31.640200',
        'rating': '4.8',
        'rating_count': 330,
        'prep': 20,
        'delivery_fee': '12.00',
        'min_order': '60.00',
        'logo_url': 'https://images.unsplash.com/photo-1610832958506-aa56368176cf?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'خضروات وفواكه طازجة',
                [
                    ('طماطم مزارع طازجة (1 كجم)', 'طماطم حمراء متماسكة قطفة اليوم', 22, 'KG', 'https://images.unsplash.com/photo-1546470427-e26264be0b11?w=400&q=80&auto=format&fit=crop', True),
                    ('فراولة طازجة منتقاة (500 جم)', 'فراولة حلوة طازجة مغلفة في علبة محكمة', 45, 'PIECE', 'https://images.unsplash.com/photo-1464965911861-746a04b4bca6?w=400&q=80&auto=format&fit=crop', True),
                    ('أفوكادو مستورد ناضج (2 حبة)', 'أفوكادو طازج جاهز للأكل والسلطات', 95, 'PIECE', 'https://images.unsplash.com/photo-1523049673857-eb18f1d7b578?w=400&q=80&auto=format&fit=crop', False),
                    ('بوكس خضار الأسبوع المشكل', 'بطاطس وبصل وخيار وفلفل ألوان وجزر وخضرة طازجة (5 كجم)', 145, 'PIECE', 'https://images.unsplash.com/photo-1610832958506-aa56368176cf?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'مزارع الدواجن الطازجة',
        'slug_key': 'fresh_poultry_farms',
        'store_type': 'BUTCHERY_VEG',
        'description': 'دواجن طازجة مبردة يومياً، بانيه، شيش طاووق متبل، وبط بلدي منظف ومجهز للطهي.',
        'address_text': 'الحي الثالث، الشروق',
        'lat': '30.150500',
        'lng': '31.631000',
        'rating': '4.7',
        'rating_count': 190,
        'prep': 20,
        'delivery_fee': '15.00',
        'min_order': '80.00',
        'logo_url': 'https://images.unsplash.com/photo-1604503468506-a8da13d82791?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1587593810167-a84920ea0781?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'الدواجن الطازجة',
                [
                    ('صدور دجاج بانيه طازجة (1 كجم)', 'شرائح صدور دجاج نظيفة ومبردة جاهزة للتتبيل', 215, 'KG', 'https://images.unsplash.com/photo-1604503468506-a8da13d82791?w=400&q=80&auto=format&fit=crop', True),
                    ('شيش طاووق متبل جاهز للشوي (1 كجم)', 'مكعبات أوراك دجاج متبلة بالزبادي والبابريكا', 225, 'KG', 'https://images.unsplash.com/photo-1587593810167-a84920ea0781?w=400&q=80&auto=format&fit=crop', True),
                    ('دجاجة كاملة طازجة 1.4 كجم', 'دجاج مزارع مبرد نظيف بدون أحشاء', 165, 'PIECE', 'https://images.unsplash.com/photo-1598103442097-8b74394b95c6?w=400&q=80&auto=format&fit=crop', False),
                    ('أجنحة دجاج متبلة باربكيو (1 كجم)', 'أجنحة طازجة متبلة بصوص الباربكيو للشوي', 135, 'KG', 'https://images.unsplash.com/photo-1527477396000-e27163b481c2?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },

    # ─────────────────────── 7. FLOWERS_GIFTS (3 stores) ───────────────────────
    {
        'name': 'فلورا للزهور',
        'slug_key': 'flora_flowers',
        'store_type': 'FLOWERS_GIFTS',
        'description': 'بوكيهات ورد طبيعي مستورد وهولندي، تنسيق فازات، وتوصيل مفاجآت في نفس الساعة.',
        'address_text': 'ممشى مدينتي، مدينتي',
        'lat': '30.154200',
        'lng': '31.651200',
        'rating': '4.9',
        'rating_count': 275,
        'prep': 25,
        'delivery_fee': '20.00',
        'min_order': '150.00',
        'logo_url': 'https://images.unsplash.com/photo-1487530811176-3780de880c2d?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1561181286-d3fee7d55364?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'بوكيهات الورد الطبيعي',
                [
                    ('بوكيه ورد جوري أحمر (25 وردة)', 'ورد طبيعي أحمر فاخر بتغليف كرافت أنيق وكارت إهداء', 480, 'PIECE', 'https://images.unsplash.com/photo-1518895949257-7621c3c786d7?w=400&q=80&auto=format&fit=crop', True),
                    ('بوكيه توليب وأبيض هولندي', 'تنسيق رقيق من التوليب والبيبي روز الأبيض', 550, 'PIECE', 'https://images.unsplash.com/photo-1487530811176-3780de880c2d?w=400&q=80&auto=format&fit=crop', True),
                    ('فازة زهور موسمية مبهجة', 'فازة زجاجية بتنسيق ورود ملونة للمنزل أو المكتب', 620, 'PIECE', 'https://images.unsplash.com/photo-1561181286-d3fee7d55364?w=400&q=80&auto=format&fit=crop', False),
                    ('نبات زينة داخلي بأصيص سيراميك', 'نبات طبيعي سهل العناية مع أصيص أبيض أنيق', 290, 'PIECE', 'https://images.unsplash.com/photo-1459411552884-841db9b3cc2a?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'شوكو جيفت',
        'slug_key': 'choco_gift',
        'store_type': 'FLOWERS_GIFTS',
        'description': 'علب شوكولاتة بلجيكية فاخرة للهدايا والمناسبات مع تنسيق ورد طبيعي وكروت إهداء.',
        'address_text': 'مول سكاي بلازا، الشروق',
        'lat': '30.143800',
        'lng': '31.630500',
        'rating': '4.8',
        'rating_count': 198,
        'prep': 20,
        'delivery_fee': '18.00',
        'min_order': '120.00',
        'logo_url': 'https://images.unsplash.com/photo-1549007994-cb92caebd54b?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1481391319762-47dff72954d9?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'صناديق الشوكولاتة والهدايا',
                [
                    ('بوكس شوكولاتة بلجيكية فاخرة (24 قطعة)', 'حشوات بندق وكراميل وبستاشيو في علبة هدايا مخملية', 450, 'PIECE', 'https://images.unsplash.com/photo-1549007994-cb92caebd54b?w=400&q=80&auto=format&fit=crop', True),
                    ('صندوق ورد وشوكولاتة للمناسبات', 'تنسيق ورد جوري مع علبة ترافل شوكولاتة وكارت إهداء', 680, 'PIECE', 'https://images.unsplash.com/photo-1513885535751-8b9238bd345a?w=400&q=80&auto=format&fit=crop', True),
                    ('ترافل شوكولاتة داكنة بالبندق (12 قطعة)', 'ترافل طازج مغلف بالكاكاو الفاخر', 260, 'PIECE', 'https://images.unsplash.com/photo-1481391319762-47dff72954d9?w=400&q=80&auto=format&fit=crop', False),
                    ('علبة ماكارون فرنسي ملون (12 قطعة)', 'نكهات فستق وتوت وفانيليا وشوكولاتة', 310, 'PIECE', 'https://images.unsplash.com/photo-1569864358642-9d1684040f43?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'بيت الهدايا',
        'slug_key': 'gift_house',
        'store_type': 'FLOWERS_GIFTS',
        'description': 'شموع معطرة، عطور منزلية، مجات هدايا، وصناديق مفاجآت جاهزة للتوصيل الفوري.',
        'address_text': 'الحي الخامس، الشروق',
        'lat': '30.138200',
        'lng': '31.646200',
        'rating': '4.7',
        'rating_count': 142,
        'prep': 20,
        'delivery_fee': '15.00',
        'min_order': '100.00',
        'logo_url': 'https://images.unsplash.com/photo-1513885535751-8b9238bd345a?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'هدايا وعطور منزلية',
                [
                    ('شمعة صويا معطرة بالفانيليا والعود', 'شمعة طبيعية تدوم حتى 45 ساعة في برطمان زجاجي أنيق', 220, 'PIECE', 'https://images.unsplash.com/photo-1602607716083-c98c24c1b73e?w=400&q=80&auto=format&fit=crop', True),
                    ('طقم فواحة عطرية للمنزل', 'زيت عطري باللافندر والياسمين مع أعواد خيزران', 280, 'PIECE', 'https://images.unsplash.com/photo-1595425970377-c9703cf48b6d?w=400&q=80&auto=format&fit=crop', True),
                    ('صندوق هدية قهوة ومج سيراميك', 'مج حراري أنيق مع عبوة بن مختص وتغليف هدايا', 350, 'PIECE', 'https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?w=400&q=80&auto=format&fit=crop', False),
                    ('دبدوب قطيفة ناعم مع بالون هيليوم', 'هدية لطيفة لأعياد الميلاد والمناسبات السعيدة', 240, 'PIECE', 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },

    # ─────────────────────── 8. GENERAL_RETAIL (3 stores) ───────────────────────
    {
        'name': 'متجر تصفية 6',
        'slug_key': 'settlement_store_6',
        'store_type': 'GENERAL_RETAIL',
        'description': 'مستلزمات منزلية ومنتجات تجزئة متنوعة بتوصيل فوري داخل الشروق ومدينتي.',
        'address_text': 'المنطقة المركزية، الشروق',
        'lat': '30.143962',
        'lng': '31.646703',
        'rating': '4.6',
        'rating_count': 96,
        'prep': 20,
        'delivery_fee': '15.00',
        'min_order': '50.00',
        'logo_url': 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1472851294608-062f824d29cc?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'مستلزمات منزلية',
                [
                    ('زجاجة مياه حرارية ستانلس 750 مل', 'تحفظ البرودة 24 ساعة والسخونة 12 ساعة', 240, 'PIECE', 'https://images.unsplash.com/photo-1602143407151-7111542de6e8?w=400&q=80&auto=format&fit=crop', True),
                    ('منظم مكتب خشبي متعدد الاستخدام', 'تصميم عصري لترتيب الأقلام والهاتف والأوراق', 195, 'PIECE', 'https://images.unsplash.com/photo-1513519245088-0e12902e5a38?w=400&q=80&auto=format&fit=crop', False),
                    ('طقم مجات قهوة زجاج مزدوج (2 قطعة)', 'زجاج مقاوم للحرارة بتصميم شفاف أنيق', 210, 'PIECE', 'https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?w=400&q=80&auto=format&fit=crop', False),
                    ('بطانية خفيفة ناعمة للكنبة', 'قماش ناعم ومريح مناسب لجميع الفصول', 320, 'PIECE', 'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'تك ستور إكسسوارات',
        'slug_key': 'tech_store_acc',
        'store_type': 'GENERAL_RETAIL',
        'description': 'إكسسوارات موبايل وكمبيوتر أصلية — شواحن سريعة، كابلات، سماعات بلوتوث، وباور بانك.',
        'address_text': 'أوبن إير مول، مدينتي',
        'lat': '30.152800',
        'lng': '31.646500',
        'rating': '4.8',
        'rating_count': 264,
        'prep': 20,
        'delivery_fee': '18.00',
        'min_order': '100.00',
        'logo_url': 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1519389950473-47ba0277781c?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'إكسسوارات الموبايل والصوتيات',
                [
                    ('سماعة رأس بلوتوث عازلة للضوضاء', 'صوت محيطي نقي وبطارية تدوم حتى 30 ساعة شحن', 950, 'PIECE', 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=400&q=80&auto=format&fit=crop', True),
                    ('شاحن سريع جداري 35 واط Type-C', 'شحن آمن وسريع لهواتف أندرويد وآيفون', 390, 'PIECE', 'https://images.unsplash.com/photo-1583863788434-e58a36330cf0?w=400&q=80&auto=format&fit=crop', True),
                    ('باور بانك 10000 مللي أمبير شحن سريع', 'حجم نحيف مع منفذين USB-A و Type-C', 650, 'PIECE', 'https://images.unsplash.com/photo-1609091839311-d5365f9ff1c5?w=400&q=80&auto=format&fit=crop', False),
                    ('ماوس لاسلكي صامت للعمل والدراسة', 'تصميم مريح لليد بدقة عالية وبطارية طويلة العمر', 320, 'PIECE', 'https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
    {
        'name': 'مكتبة النور',
        'slug_key': 'alnoor_stationery',
        'store_type': 'GENERAL_RETAIL',
        'description': 'أدوات مكتبية ومدرسية، دفاتر ملاحظات فاخرة، أقلام، ومستلزمات رسم وهندسة.',
        'address_text': 'بجوار الجامعة الفرنسية، الشروق',
        'lat': '30.141900',
        'lng': '31.636800',
        'rating': '4.8',
        'rating_count': 180,
        'prep': 15,
        'delivery_fee': '12.00',
        'min_order': '40.00',
        'logo_url': 'https://images.unsplash.com/photo-1456735190827-d1262f71b8a3?w=300&q=80&auto=format&fit=crop',
        'cover_url': 'https://images.unsplash.com/photo-1513475382585-d06e58bcb0e0?w=900&q=80&auto=format&fit=crop',
        'categories': [
            (
                'الأدوات المكتبية والقرطاسية',
                [
                    ('دفتر ملاحظات جلدي فاخر A5', '200 ورقة كريمي سميك مناسب للعمل والجامعة', 120, 'PIECE', 'https://images.unsplash.com/photo-1531346878377-a5be20888e57?w=400&q=80&auto=format&fit=crop', True),
                    ('طقم أقلام جيل ناعمة (6 ألوان)', 'خط انسيابي سريع الجفاف بدون تلطيخ', 85, 'PIECE', 'https://images.unsplash.com/photo-1456735190827-d1262f71b8a3?w=400&q=80&auto=format&fit=crop', True),
                    ('حقيبة لاب توب وظهر مقاومة للماء', 'مبطنة بالكامل بمقاس يناسب حتى 15.6 بوصة', 540, 'PIECE', 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=400&q=80&auto=format&fit=crop', False),
                    ('رزمة ورق طباعة A4 (500 ورقة 80 جم)', 'ورق أبيض ناصع للطباعة الليزر والإنك جيت', 195, 'PIECE', 'https://images.unsplash.com/photo-1586075010923-2dd4570fb338?w=400&q=80&auto=format&fit=crop', False),
                ],
            ),
        ],
    },
]


class Command(BaseCommand):
    help = 'Seed full realistic Nawlny catalog (8 sectors, 25 stores, ~100+ items, MinIO photos, modifiers, Meilisearch).'

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._img_cache: dict[str, bytes] = {}

    def _download_image(self, url: str, fallback_key: str) -> bytes:
        for candidate in (url, IMAGE_FALLBACKS.get(fallback_key, IMAGE_FALLBACKS['RESTAURANT'])):
            if candidate in self._img_cache:
                return self._img_cache[candidate]
            try:
                req = urllib.request.Request(
                    candidate,
                    headers={'User-Agent': 'Mozilla/5.0 (NawlnyCatalogSeeder/1.0)'},
                )
                with urllib.request.urlopen(req, timeout=20) as resp:
                    data = resp.read()
                    if data and len(data) > 500:
                        self._img_cache[candidate] = data
                        return data
            except Exception as exc:
                self.stderr.write(f'  [warn] image download failed ({candidate}): {exc}')
        raise RuntimeError(f'Unable to download image or fallback for {url}')

    def _ensure_modifiers(self, item: MenuItem, store_type: str):
        if store_type == 'RESTAURANT':
            size_grp, _ = ModifierGroup.objects.get_or_create(
                menu_item=item,
                name='اختر الحجم',
                defaults={'is_required': True, 'min_selections': 1, 'max_selections': 1},
            )
            for mod_name, delta in [('وسط (قياسي)', Decimal('0.00')), ('كبير (إكسترا)', Decimal('35.00'))]:
                Modifier.objects.get_or_create(
                    group=size_grp,
                    name=mod_name,
                    defaults={'price_delta': delta, 'is_available': True},
                )

            extras_grp, _ = ModifierGroup.objects.get_or_create(
                menu_item=item,
                name='إضافات اختيارية',
                defaults={'is_required': False, 'min_selections': 0, 'max_selections': 4},
            )
            for mod_name, delta in [
                ('جبنة شيدر إضافية', Decimal('15.00')),
                ('بطاطس مقرمشة', Decimal('25.00')),
                ('بيبسي بارد كانز', Decimal('20.00')),
                ('صوص خاص جانبي', Decimal('10.00')),
            ]:
                Modifier.objects.get_or_create(
                    group=extras_grp,
                    name=mod_name,
                    defaults={'price_delta': delta, 'is_available': True},
                )
        elif store_type == 'CAFE':
            size_grp, _ = ModifierGroup.objects.get_or_create(
                menu_item=item,
                name='اختر الحجم',
                defaults={'is_required': True, 'min_selections': 1, 'max_selections': 1},
            )
            for mod_name, delta in [('وسط', Decimal('0.00')), ('كبير', Decimal('20.00'))]:
                Modifier.objects.get_or_create(
                    group=size_grp,
                    name=mod_name,
                    defaults={'price_delta': delta, 'is_available': True},
                )

            extras_grp, _ = ModifierGroup.objects.get_or_create(
                menu_item=item,
                name='إضافات المشروب',
                defaults={'is_required': False, 'min_selections': 0, 'max_selections': 3},
            )
            for mod_name, delta in [
                ('شوت إسبريسو إضافي', Decimal('15.00')),
                ('حليب شوفان أو لوز', Decimal('18.00')),
                ('صوص كراميل', Decimal('12.00')),
                ('كريمة مخفوقة', Decimal('10.00')),
            ]:
                Modifier.objects.get_or_create(
                    group=extras_grp,
                    name=mod_name,
                    defaults={'price_delta': delta, 'is_available': True},
                )

    def handle(self, *args, **options):
        self.stdout.write(self.style.NOTICE('1) Preparing default merchant owner & delivery zone...'))
        default_owner, _ = User.objects.get_or_create(
            username='nawlny_catalog_merchant',
            defaults={
                'email': 'catalog@nawlny.local',
                'first_name': 'شريك',
                'last_name': 'ناولني',
                'role': 'MERCHANT',
                'phone_number': '01090001000',
            },
        )
        zone = DeliveryZone.objects.filter(is_active=True).first()
        if not zone:
            self.stderr.write('No active DeliveryZone found; stores will be created without zone link.')
        else:
            self.stdout.write(f'  Active DeliveryZone: {zone.name} ({zone.id})')

        self.stdout.write(self.style.NOTICE('2) Seeding 8 StoreSectors with real MinIO images...'))
        sectors_by_code: dict[str, StoreSector] = {}
        for cfg in SECTORS_DATA:
            code = cfg['code']
            sector = StoreSector.objects.filter(code=code).first()
            if not sector and cfg.get('legacy_code'):
                sector = StoreSector.objects.filter(code=cfg['legacy_code']).first()
            if not sector:
                sector = StoreSector(code=code)
            sector.code = code
            sector.name = cfg['name']
            sector.short_title = cfg['short_title']
            sector.search_placeholder = cfg['search_placeholder']
            sector.icon_name = cfg['icon_name']
            sector.sort_order = cfg['sort_order']
            sector.is_active = True

            img_bytes = self._download_image(cfg['image_url'], code)
            sector.image.save(f'sector_{code.lower()}.jpg', ContentFile(img_bytes), save=False)
            sector.save()
            sectors_by_code[code] = sector
            self.stdout.write(f'  [sector] {sector.code} -> {sector.short_title} ({sector.image.name})')

        self.stdout.write(self.style.NOTICE('3) Seeding 25 Stores, Categories, Products & Modifiers...'))
        total_items = 0
        total_modifiers = 0

        for idx, cfg in enumerate(STORES_DATA, 1):
            st_code = cfg['store_type']
            sector = sectors_by_code[st_code]
            store = Restaurant.objects.filter(name=cfg['name']).first()
            created = False
            if not store:
                base_slug = slugify(cfg['slug_key']) or f'store-{idx}'
                unique_slug = base_slug
                counter = 1
                while Restaurant.objects.filter(slug=unique_slug).exists():
                    counter += 1
                    unique_slug = f'{base_slug}-{counter}'
                store = Restaurant(
                    owner=default_owner,
                    name=cfg['name'],
                    slug=unique_slug,
                )
                created = True

            store.sector = sector
            store.store_type = st_code
            store.description = cfg['description']
            store.address_text = cfg['address_text']
            store.latitude = Decimal(cfg['lat'])
            store.longitude = Decimal(cfg['lng'])
            store.delivery_radius_km = Decimal('15.00')
            store.currency_id = 'EGP'
            store.min_order_amount = Decimal(cfg['min_order'])
            store.delivery_fee = Decimal(cfg['delivery_fee'])
            store.estimated_prep_time_minutes = cfg['prep']
            store.rating = Decimal(cfg['rating'])
            store.rating_count = cfg['rating_count']
            store.is_active = True
            store.is_busy = False

            preserve = cfg.get('preserve_existing_images', False)
            if not (preserve and store.logo):
                logo_bytes = self._download_image(cfg['logo_url'], st_code)
                store.logo.save(f"{cfg['slug_key']}_logo.jpg", ContentFile(logo_bytes), save=False)
            if not (preserve and store.cover_image):
                cover_bytes = self._download_image(cfg['cover_url'], st_code)
                store.cover_image.save(f"{cfg['slug_key']}_cover.jpg", ContentFile(cover_bytes), save=False)

            store.save()
            if zone:
                store.delivery_zones.add(zone)

            store_items = 0
            for cat_order, (cat_name, items_list) in enumerate(cfg['categories'], 1):
                cat, _ = MenuCategory.objects.get_or_create(
                    restaurant=store,
                    name=cat_name,
                    defaults={'order': cat_order},
                )
                for item_idx, (item_name, desc, price, unit, img_url, is_pop) in enumerate(items_list, 1):
                    item, item_created = MenuItem.objects.get_or_create(
                        category=cat,
                        name=item_name,
                        defaults={
                            'description': desc,
                            'base_price': Decimal(str(price)),
                            'pricing_unit': unit,
                            'is_available': True,
                            'is_popular': is_pop,
                            'is_stock_tracked': st_code in ('SUPERMARKET', 'PHARMACY', 'GENERAL_RETAIL'),
                            'stock_quantity': 40 if st_code in ('SUPERMARKET', 'PHARMACY', 'GENERAL_RETAIL') else 0,
                        },
                    )
                    if not item_created:
                        item.description = desc
                        item.base_price = Decimal(str(price))
                        item.pricing_unit = unit
                        item.is_available = True
                        item.is_popular = is_pop
                    if not item.image:
                        url_hash = hashlib.md5(img_url.encode('utf-8')).hexdigest()[:8]
                        img_bytes = self._download_image(img_url, st_code)
                        item.image.save(
                            f"{cfg['slug_key']}_{cat_order}_{item_idx}_{url_hash}.jpg",
                            ContentFile(img_bytes),
                            save=False,
                        )
                    item.save()
                    store_items += 1
                    total_items += 1

                    if st_code in ('RESTAURANT', 'CAFE'):
                        before = Modifier.objects.filter(group__menu_item=item).count()
                        self._ensure_modifiers(item, st_code)
                        total_modifiers += max(0, Modifier.objects.filter(group__menu_item=item).count() - before)

            tag = 'CREATED' if created else 'UPDATED'
            self.stdout.write(f'  [{idx:02d}/25] {tag}: {store.name} ({st_code}) — {store_items} items')

        self.stdout.write(self.style.NOTICE('4) Re-indexing Meilisearch & clearing Redis cache...'))
        init_meilisearch_indexes()
        all_restaurants = list(Restaurant.objects.filter(is_active=True))
        all_items = list(MenuItem.objects.select_related('category__restaurant').all())
        for r in all_restaurants:
            sync_restaurant_to_meili(r)
        for m in all_items:
            sync_menu_item_to_meili(m)
        cache.clear()

        self.stdout.write(
            self.style.SUCCESS(
                f'Done! Sectors={StoreSector.objects.filter(is_active=True).count()}, '
                f'Stores={len(all_restaurants)}, MenuItems={len(all_items)}, '
                f'ModifierGroups={ModifierGroup.objects.count()}, Modifiers={Modifier.objects.count()}.'
            )
        )
