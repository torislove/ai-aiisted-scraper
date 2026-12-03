'use strict';

/**
 * server/src/taxonomy/extraProductStores.js
 * High-precision product store families across IN, US, GB, AU, AE & global markets.
 * Every family enforces plural-aware domain tokens and strict category separation.
 */

const COMMON_STORE_NOISE_CAT = 'shopping\\s*malls?|hypermarkets?|department\\s*stores?|general\\s*stores?|kirana|convenience\\s*stores?|grocery\\s*stores?|supermarkets?|repair\\s*shops?|service\\s*cent(?:er|re)s?|training\\s*(?:institutes?|schools?|cent(?:er|re)s?)|educational\\s*institutions?|hospitals?|clinics?|dentists?|dental\\s*clinics?|pharmacies|chemists?|wholesalers?|distributors?|schools?|colleges?';

const EXTRA_PRODUCT_STORES = [
  {
    key: 'consumer_electronics_products',
    matchRe: /\b(electronics|consumer\s*electronics|electronics\s*(?:stores?|shops?|showrooms?|megastores?|outlets?))\b/i,
    label: 'Consumer Electronics & Gadget Stores',
    strictFilterRe: /\b(electronics|consumer\s*electronics|electronic\s*goods|audios?|hifi|cameras?|gadgets?|appliances?|home\s*entertainment|croma|reliance\s*digital|bajaj\s*electronics|best\s*buy|currys|jb\s*hi-?fi|harvey\s*norman|sharaf\s*dg|emax|jumbo\s*electronics)\b/i,
    rejectCategoryRe: new RegExp(`\\b(electronics?\\s*repair|electrical\\s*(?:supply\\s*)?(?:store|shop|wholesaler)|${COMMON_STORE_NOISE_CAT})\\b`, 'i'),
    rejectRe: /\b(electricals?|electrician|cables?|wires?|switchgear|mcb|transformer|motor\s*winding|repair\s*shop|computer\s*(?:training|education|institute)|hospital|clinic|dental|pharmacy|grocery|supermarket|clothing|shoe|jewel|furniture|plumb|sanitary)\b/i,
    byCountry: {
      IN: ['Consumer Electronics Showrooms', 'Audio, Home Theater & Camera Stores', 'Multi-Brand Electronics Megastores'],
      US: ['Consumer Electronics Retailers', 'Audio, Video & Hi-Fi Stores', 'Camera & Smart Gadget Stores'],
      GB: ['Consumer Electronics Retailers', 'Audio Visual & Hi-Fi Shops', 'Electrical Appliance Retailers'],
      AU: ['Consumer Electronics Stores', 'Audio Visual & Gadget Retailers', 'Hi-Fi & Home Entertainment Stores'],
      AE: ['Consumer Electronics Megastores', 'Camera, Audio & Smart Gadget Shops', 'Electronics Trading Showrooms'],
      default: ['Consumer Electronics Showrooms', 'Audio Visual & Camera Stores', 'Smart Gadget Retailers']
    }
  },
  {
    key: 'jewellery_stores',
    matchRe: /\b(gold\s*jewel\w*|diamonds?|jewel\w*|silver\s*jewel\w*|bangles?|bridal\s*jewel\w*)\b/i,
    label: 'Jewellery, Gold & Diamond Showrooms',
    strictFilterRe: /\b(jewel\w*|gold|diamonds?|silver|bullion|bangles?|pearls?|gems?|gemstones?|goldsmiths?|tanishq|kalyan\s*jewell\w*|malabar\s*gold|joyalukkas|lalithaa|pandora|tiffany|zales|kay\s*jewelers?|damas)\b/i,
    rejectCategoryRe: new RegExp(`\\b(${COMMON_STORE_NOISE_CAT}|electronics?\\s*store|hardware\\s*store|clothing\\s*store|shoe\\s*store)\\b`, 'i'),
    rejectRe: /\b(computer|laptop|mobile\s*phone|smartphone|appliance|furniture|supermarket|grocery|hospital|clinic|pharmacy|hardware|paint|tile|clothing|apparel|shoe|footwear)\b/i,
    byCountry: {
      IN: ['Gold & Diamond Jewellery Showrooms', 'Traditional & Bridal Jewellery', 'Silver & Gemstone Jewellers', 'Boutique Gold Jewellers'],
      US: ['Fine Jewelry & Diamond Stores', 'Bridal & Engagement Jewelers', 'Custom Goldsmiths & Watch Boutiques'],
      GB: ['Fine Jewellers & Diamond Boutiques', 'Bespoke Goldsmiths & Hatton/Guild Jewellers', 'Silver & Watch Jewellers'],
      AU: ['Fine Jewellery & Diamond Showrooms', 'Engagement & Bridal Jewellers', 'Bespoke Manufacturing Jewellers'],
      AE: ['Gold Souk & Fine Jewellery Galleries', '22K & 24K Gold & Bullion Dealers', 'Diamond & Luxury Watch Boutiques'],
      default: ['Fine Jewellery & Diamond Showrooms', 'Gold & Bridal Jewellers', 'Silver & Gemstone Stores']
    }
  },
  {
    key: 'florist_flower_products',
    matchRe: /\b(florists?|flower\s*(?:shops?|stores?|markets?|boutiques?|deliver(?:y|ies))|floral\s*(?:boutiques?|shops?|studios?)|bouquets?|blumenladen|fleuristes?)\b/i,
    label: 'Florists & Flower Shops',
    strictFilterRe: /\b(florists?|flowers?|bouquets?|florals?|garlands?|blumen\w*|fleurist\w*|ferns\s*n\s*petals|interflora)\b/i,
    rejectCategoryRe: new RegExp(`\\b(${COMMON_STORE_NOISE_CAT}|plant\\s*nursery|garden\\s*cent(?:er|re)|restaurants?|hotels?)\\b`, 'i'),
    rejectRe: /\b(computer|laptop|mobile|hospital|clinic|pharmacy|hardware|paint|supermarket|restaurant|auto|flour\s*mill)\b/i,
    byCountry: {
      IN: ['Florists & Fresh Flower Boutiques', 'Wedding Garland & Floral Decor Shops', 'Same-Day Bouquet & Flower Delivery'],
      US: ['Florists & Flower Shops', 'Wedding Floral Designers', 'Same-Day Bouquet Delivery Shops'],
      GB: ['Independent Florists & Flower Shops', 'Bespoke Wedding Florists', 'Covent & High Street Florists'],
      AU: ['Florists & Botanical Studios', 'Same-Day Flower Delivery Studios', 'Wedding Floral Designers'],
      AE: ['Luxury Flower Boutiques', 'Roses, Bouquet & Event Florists', 'Same-Day Floral Delivery'],
      default: ['Florists & Flower Shops', 'Fresh Bouquet Boutiques', 'Wedding & Event Florists']
    }
  },
  {
    key: 'bakery_cake_products',
    matchRe: /\b(baker(?:y|ies)|cake\s*(?:shops?|stores?|houses?|boutiques?)|pastry\s*shops?|confectioner(?:y|ies)|p[aâ]tisseries?|boulangeries?|b[aä]ckerei(?:en)?|konditorei(?:en)?|sweet\s*shops?|mithai)\b/i,
    label: 'Bakeries, Cake Shops & Patisseries',
    strictFilterRe: /\b(baker(?:y|ies)|cakes?|pastr(?:y|ies)|confection\w*|patisser\w*|boulanger\w*|b[aä]ckerei\w*|konditorei\w*|mithai|sweet\s*(?:shop|shops|stall|stalls|mart|house)|desserts?|cupcakes?|donuts?|karachi\s*bakery)\b/i,
    rejectCategoryRe: new RegExp(`\\b(restaurants?|hotels?|bars?|pubs?|${COMMON_STORE_NOISE_CAT})\\b`, 'i'),
    rejectRe: /\b(computer|laptop|mobile|hospital|clinic|pharmacy|hardware|paint|tile|jewel|clothing|auto\s*part|plumber|electrician|biryani|restaurant|hotel)\b/i,
    byCountry: {
      IN: ['Cake Shops & Custom Birthday Bakeries', 'Artisan Bakeries & Confectioneries', 'Traditional Mithai & Sweet Shops'],
      US: ['Artisan Bakeries & Cake Shops', 'Cupcake, Donut & Pastry Bakeries', 'Custom Wedding Cake Studios'],
      GB: ['Artisan Bakeries & Patisseries', 'Cake Makers & Confectioners', 'Village & Craft Bakers'],
      AU: ['Artisan Sourdough Bakeries', 'Cake & Patisserie Shops', 'Cafe Bakeries'],
      AE: ['Luxury Cake & Patisserie Boutiques', 'Arabic Sweets & Kunafa Shops', 'Artisan French & Viennese Bakeries'],
      DE: ['Handwerksbäckereien', 'Konditoreien & Torten', 'Cafés & Backstuben'],
      FR: ['Boulangeries Artisanales', 'Pâtisseries & Viennoiseries', 'Chocolateries & Salons de Thé'],
      default: ['Bakeries & Cake Shops', 'Patisseries & Confectioneries', 'Custom Wedding & Birthday Cakes']
    }
  },
  {
    key: 'clothing_apparel_stores',
    matchRe: /\b(clothing|clothes|apparel|garments?|sarees?|saris?|lehengas?|kurtas?|abayas?|thobes?|hijabs?|bridal\s*wear|fashion\s*(?:stores?|shops?|boutiques?)|boutiques?|shoes|footwear|sneakers?|menswear|womenswear|ethnic\s*wear)\b/i,
    label: 'Clothing, Saree, Apparel & Footwear Stores',
    strictFilterRe: /\b(cloth\w*|apparel|garments?|fashions?|boutiques?|sarees?|saris?|lehengas?|abayas?|thobes?|hijabs?|ethnics?|bridal\s*wear|menswear|womenswear|tailors?|textiles?|shoes?|footwears?|sneakers?|silks?|handlooms?|kalamandir|pothys|zara|h&m|uniqlo|nike|adidas)\b/i,
    rejectCategoryRe: new RegExp(`\\b(${COMMON_STORE_NOISE_CAT}|electronics?\\s*store|hardware\\s*store|furniture\\s*store|jewel\w*)\\b`, 'i'),
    rejectRe: /\b(computer|laptop|mobile\s*phone|smartphone|appliance|furniture|supermarket|grocery|hospital|clinic|pharmacy|hardware|paint|tile|jewel|gold\s*bullion)\b/i,
    byCountry: {
      IN: ['Saree & Ethnic Wear Showrooms', 'Readymade Garments & Apparel Stores', 'Designer Fashion Boutiques', 'Footwear & Shoe Showrooms'],
      US: ['Apparel & Clothing Stores', 'Fashion Boutiques & Designer Wear', 'Shoe & Sneaker Retailers', 'Menswear & Bridal Boutiques'],
      GB: ['Fashion Boutiques & Clothing Shops', 'Menswear & Tailoring Stores', 'Shoe Shops & Footwear Retailers'],
      AU: ['Fashion & Apparel Boutiques', 'Clothing & Surfwear Stores', 'Footwear & Shoe Retailers'],
      AE: ['Luxury Fashion & Abaya Boutiques', 'Textiles, Suits & Tailoring Stores', 'Designer Footwear & Leather Stores'],
      default: ['Clothing & Apparel Stores', 'Designer Fashion Boutiques', 'Footwear & Shoe Showrooms']
    }
  },
  {
    key: 'bookstore_stationery_products',
    matchRe: /\b(book\s*(?:stores?|shops?)|bookstores?|bookshops?|stationer(?:y|ies)|office\s*supplies|buchhandlung\w*|librairies?)\b/i,
    label: 'Book Stores & Stationery Shops',
    strictFilterRe: /\b(books?\s*(?:store|stores|shop|shops|depot|emporium|world|house|centre|center)?|booksellers?|bookshops?|bookstores?|stationer(?:y|ies)|office\s*suppl\w*|buchhandlung\w*|librair\w*|papeter\w*|crossword|barnes\s*&\s*noble|waterstones|dymocks|kinokuniya)\b/i,
    rejectCategoryRe: new RegExp(`\\b(${COMMON_STORE_NOISE_CAT}|coaching|computers?\\s*store|electronics?\\s*store)\\b`, 'i'),
    rejectRe: /\b(computer|laptop|mobile|hospital|clinic|pharmacy|hardware|paint|restaurant|hotel|salon|coaching|tuition)\b/i,
    byCountry: {
      IN: ['Book Stores & Academic Bookshops', 'Stationery & Office Supply Shops', 'School & Competitive Exam Book Dealers'],
      US: ['Independent Bookstores & Bookshops', 'Office Supplies & Stationery Stores', 'University & Academic Bookstores'],
      GB: ['Bookshops & Independent Booksellers', 'Stationers & Art Supply Shops', 'Academic & Children Bookshops'],
      AU: ['Bookshops & Retailers', 'Stationery & Office Supply Outlets', 'Educational Book Suppliers'],
      AE: ['Bookstores & Cultural Bookshops', 'Office Stationery & Paper Supply Shops', 'School Textbook Distributors'],
      default: ['Book Stores & Bookshops', 'Stationery & Office Supplies', 'Academic Book Retailers']
    }
  },
  {
    key: 'pet_shop_products',
    matchRe: /\b(pet\s*(?:shops?|stores?|suppl(?:y|ies)|boutiques?)|aquarium\s*(?:shops?|stores?)|pet\s*grooming\s*supplies|animalerie|zoohandlung)\b/i,
    label: 'Pet Shops, Aquariums & Pet Supply Stores',
    strictFilterRe: /\b(pets?\s*(?:shop|shops|store|stores|suppl\w*|food|mart|boutique|boutiques|world|paradise|kingdom|zone|emporium)|aquariums?|fish\s*tanks?|kennels?|animaler\w*|zoohandlung\w*|futterhaus|petsmart|petco|pets\s*at\s*home|petbarn)\b/i,
    rejectCategoryRe: new RegExp(`\\b(veterinar\w*|animal\\s*hospital|pet\\s*(?:clinic|hospital)|${COMMON_STORE_NOISE_CAT})\\b`, 'i'),
    rejectRe: /\b(veterinar|animal\s*hospital|pet\s*clinic|human|hospital|computer|laptop|hardware|paint|restaurant)\b/i,
    byCountry: {
      IN: ['Pet Shops & Pet Food Stores', 'Aquarium & Ornamental Fish Shops', 'Dog, Cat & Pet Accessory Boutiques'],
      US: ['Pet Supply Stores & Pet Shops', 'Dog & Cat Nutrition Boutiques', 'Aquarium & Exotic Pet Stores'],
      GB: ['Pet Shops & Animal Feed Stores', 'Aquatics & Aquarium Centres', 'Natural Pet Food & Accessories'],
      AU: ['Pet Supply Superstores & Shops', 'Aquarium & Fish Keeping Stores', 'Pet Food & Grooming Supplies'],
      AE: ['Pet Boutiques & Food Stores', 'Aquarium & Exotic Pet Shops', 'Pet Accessories & Grooming Supply'],
      default: ['Pet Shops & Pet Food Stores', 'Aquarium & Pet Supply Boutiques']
    }
  },
  {
    key: 'two_wheeler_bike_products',
    matchRe: /\b(bike\s*(?:shops?|stores?|showrooms?|dealers?)|motorcycle\s*(?:dealers?|shops?|stores?|showrooms?)|two\s*wheeler\s*(?:dealers?|showrooms?|shops?)|scooter\s*(?:dealers?|showrooms?)|bicycle\s*(?:shops?|stores?)|fahrrad\w*)\b/i,
    label: 'Two-Wheeler, Motorcycle & Bicycle Showrooms',
    strictFilterRe: /\b(bikes?|bicycles?|cycles?|motorcycles?|motorbikes?|scooters?|two\s*wheelers?|mopeds?|ebikes?|e-bikes?|fahrrad\w*|honda|hero\s*motocorp|tvs\s*motors?|bajaj\s*auto|yamaha|royal\s*enfield|suzuki|ktm|ather|ola\s*electric|harley|ducati|triumph)\b/i,
    rejectCategoryRe: new RegExp(`\\b(auto\\s*parts\\s*store|car\\s*parts|car\\s*repair|electronics?\\s*store|${COMMON_STORE_NOISE_CAT})\\b`, 'i'),
    rejectRe: /\b(computer|laptop|mobile|hospital|clinic|pharmacy|grocery|supermarket|jewel|clothing|furniture|paint|car\s*accessor|electronics\s*repair)\b/i,
    byCountry: {
      IN: ['Two-Wheeler & Bike Showrooms', 'EV Scooter & Electric Bike Dealers', 'Bicycle & Kids Cycle Stores', 'Superbike & Motorcycle Dealers'],
      US: ['Motorcycle & Powersports Dealers', 'Bicycle & E-Bike Shops', 'Scooter & Vespa Dealerships'],
      GB: ['Motorcycle & Scooter Dealers', 'Independent Bicycle & E-Bike Shops', 'Cycle Superstores'],
      AU: ['Motorcycle & Dirt Bike Dealers', 'Bicycle & E-Bike Stores', 'Scooter Showrooms'],
      AE: ['Motorcycle & Superbike Showrooms', 'Bicycle & E-Mobility Shops', 'ATV & Desert Bike Dealers'],
      default: ['Motorcycle & Scooter Showrooms', 'Bicycle & E-Bike Shops', 'Two-Wheeler Dealerships']
    }
  },
  {
    key: 'optical_eyewear_products',
    matchRe: /\b(opticians?|optometrists?|optical\s*(?:shops?|stores?|showrooms?|cent(?:er|re)s?)|opticals|eyewear|spectacles?|sunglasses?|optiker|opticien)\b/i,
    label: 'Optical Shops, Opticians & Eyewear Showrooms',
    strictFilterRe: /\b(opticals?|opticians?|optometr\w*|eyewear|spectacles?|sunglasses?|eyeglasses?|contact\s*lens\w*|lenskart|titan\s*eye|specsavers|vision\s*express|opsm|optiker|opticien)\b/i,
    rejectCategoryRe: new RegExp(`\\b(eye\\s*hospital|ophthalmolog\w*|${COMMON_STORE_NOISE_CAT})\\b`, 'i'),
    rejectRe: /\b(eye\s*hospital|netralaya|ophthalmolog|cataract|lasik|retina|computer|laptop|mobile|pharmacy|hospital|clinic|dental)\b/i,
    byCountry: {
      IN: ['Optical Shops & Eyewear Showrooms', 'Lenskart & Branded Frame Stores', 'Prescription Sunglasses & Contact Lenses'],
      US: ['Opticians & Eyewear Boutiques', 'Prescription Glasses & Sunglasses Stores', 'Vision & Optical Centers'],
      GB: ['High Street Opticians', 'Independent Eyewear Boutiques', 'Prescription Glasses & Contact Lens Shops'],
      AU: ['Optometrists & Optical Dispensaries', 'Eyewear & Sunglasses Boutiques', 'Prescription Lens Stores'],
      AE: ['Luxury Eyewear & Optical Boutiques', 'Prescription Glasses & Sunglasses Stores', 'Contact Lens & Vision Shops'],
      default: ['Optical Shops & Opticians', 'Eyewear & Sunglasses Showrooms']
    }
  }
];

module.exports = { EXTRA_PRODUCT_STORES, COMMON_STORE_NOISE_CAT };
