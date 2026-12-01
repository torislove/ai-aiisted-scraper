/**
 * shared/data/extraIntentRules.js
 * Client-side mirror of specialized retail verticals (Electronics, Jewellery, Clothing,
 * Bakeries, Florists, Bookstores, Pet Shops, Two-Wheelers, Opticals) across all countries.
 */

export const EXTRA_PRODUCT_STORE_EXPANSIONS = [
  {
    key: 'consumer_electronics_products',
    label: 'Consumer Electronics & Gadget Stores',
    matchRe: /\b(electronics|consumer\s*electronics|electronics\s*(?:stores?|shops?|showrooms?|megastores?|outlets?))\b/i,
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
    label: 'Jewellery, Gold & Diamond Showrooms',
    matchRe: /\b(gold\s*jewel\w*|diamonds?|jewel\w*|silver\s*jewel\w*|bangles?|bridal\s*jewel\w*)\b/i,
    byCountry: {
      IN: ['Gold & Diamond Jewellery Showrooms', 'Traditional & Bridal Jewellery', 'Silver & Gemstone Jewellers', 'Boutique Gold Jewellers'],
      US: ['Fine Jewelry & Diamond Stores', 'Bridal & Engagement Jewelers', 'Custom Goldsmiths & Watch Boutiques'],
      GB: ['Fine Jewellers & Diamond Boutiques', 'Bespoke Goldsmiths', 'Silver & Watch Jewellers'],
      AU: ['Fine Jewellery & Diamond Showrooms', 'Engagement & Bridal Jewellers', 'Bespoke Manufacturing Jewellers'],
      AE: ['Gold Souk & Fine Jewellery Galleries', '22K & 24K Gold & Bullion Dealers', 'Diamond & Luxury Watch Boutiques'],
      default: ['Fine Jewellery & Diamond Showrooms', 'Gold & Bridal Jewellers', 'Silver & Gemstone Stores']
    }
  },
  {
    key: 'clothing_apparel_stores',
    label: 'Clothing, Saree & Footwear Stores',
    matchRe: /\b(clothing|clothes|apparel|garments?|sarees?|saris?|lehengas?|kurtas?|abayas?|thobes?|hijabs?|bridal\s*wear|fashion\s*(?:stores?|shops?|boutiques?)|boutiques?|shoes|footwear|sneakers?|menswear|womenswear|ethnic\s*wear)\b/i,
    byCountry: {
      IN: ['Saree & Ethnic Wear Showrooms', 'Readymade Garments & Apparel Stores', 'Designer Fashion Boutiques', 'Footwear & Shoe Showrooms'],
      US: ['Apparel & Clothing Stores', 'Fashion Boutiques & Designer Wear', 'Shoe & Sneaker Retailers'],
      GB: ['Fashion Boutiques & Clothing Shops', 'Menswear & Tailoring Stores', 'Shoe Shops & Footwear Retailers'],
      AU: ['Fashion & Apparel Boutiques', 'Clothing & Surfwear Stores', 'Footwear & Shoe Retailers'],
      AE: ['Luxury Fashion & Abaya Boutiques', 'Textiles, Suits & Tailoring Stores', 'Designer Footwear Stores'],
      default: ['Clothing & Apparel Stores', 'Designer Fashion Boutiques', 'Footwear & Shoe Showrooms']
    }
  },
  {
    key: 'bakery_cake_products',
    label: 'Bakeries, Cake Shops & Patisseries',
    matchRe: /\b(baker(?:y|ies)|cake\s*(?:shops?|stores?|houses?)|pastry\s*shops?|confectioner(?:y|ies)|p[aâ]tisseries?|boulangeries?|b[aä]ckerei(?:en)?|konditorei(?:en)?|sweet\s*shops?|mithai)\b/i,
    byCountry: {
      IN: ['Cake Shops & Custom Birthday Bakeries', 'Artisan Bakeries & Confectioneries', 'Traditional Mithai & Sweet Shops'],
      US: ['Artisan Bakeries & Cake Shops', 'Cupcake, Donut & Pastry Bakeries', 'Custom Wedding Cake Studios'],
      GB: ['Artisan Bakeries & Patisseries', 'Cake Makers & Confectioners', 'Village & Craft Bakers'],
      AU: ['Artisan Sourdough Bakeries', 'Cake & Patisserie Shops', 'Cafe Bakeries'],
      AE: ['Luxury Cake & Patisserie Boutiques', 'Arabic Sweets & Kunafa Shops', 'Artisan Bakeries'],
      DE: ['Handwerksbäckereien', 'Konditoreien & Torten', 'Cafés & Backstuben'],
      FR: ['Boulangeries Artisanales', 'Pâtisseries & Viennoiseries', 'Chocolateries & Salons de Thé'],
      default: ['Bakeries & Cake Shops', 'Patisseries & Confectioneries', 'Custom Wedding & Birthday Cakes']
    }
  },
  {
    key: 'florist_flower_products',
    label: 'Florists & Flower Shops',
    matchRe: /\b(florists?|flower\s*(?:shops?|stores?|markets?|boutiques?)|bouquets?|blumenladen|fleuristes?)\b/i,
    byCountry: {
      IN: ['Florists & Fresh Flower Boutiques', 'Wedding Garland & Floral Decor Shops', 'Same-Day Bouquet Delivery'],
      US: ['Florists & Flower Shops', 'Wedding Floral Designers', 'Same-Day Bouquet Delivery Shops'],
      GB: ['Independent Florists & Flower Shops', 'Bespoke Wedding Florists', 'High Street Florists'],
      AU: ['Florists & Botanical Studios', 'Same-Day Flower Delivery Studios', 'Wedding Floral Designers'],
      AE: ['Luxury Flower Boutiques', 'Roses, Bouquet & Event Florists', 'Same-Day Floral Delivery'],
      default: ['Florists & Flower Shops', 'Fresh Bouquet Boutiques', 'Wedding & Event Florists']
    }
  },
  {
    key: 'bookstore_stationery_products',
    label: 'Book Stores & Stationery Shops',
    matchRe: /\b(book\s*(?:stores?|shops?)|bookstores?|bookshops?|stationer(?:y|ies)|office\s*supplies|buchhandlung\w*|librairies?)\b/i,
    byCountry: {
      IN: ['Book Stores & Academic Bookshops', 'Stationery & Office Supply Shops', 'Competitive Exam Book Dealers'],
      US: ['Independent Bookstores & Bookshops', 'Office Supplies & Stationery Stores', 'Academic Bookstores'],
      GB: ['Bookshops & Independent Booksellers', 'Stationers & Art Supply Shops', 'Academic Bookshops'],
      AU: ['Bookshops & Retailers', 'Stationery & Office Supply Outlets', 'Educational Book Suppliers'],
      AE: ['Bookstores & Cultural Bookshops', 'Office Stationery & Paper Supply Shops', 'School Textbook Distributors'],
      default: ['Book Stores & Bookshops', 'Stationery & Office Supplies', 'Academic Book Retailers']
    }
  },
  {
    key: 'pet_shop_products',
    label: 'Pet Shops & Pet Supply Stores',
    matchRe: /\b(pet\s*(?:shops?|stores?|suppl(?:y|ies)|boutiques?)|aquarium\s*(?:shops?|stores?)|animalerie|zoohandlung)\b/i,
    byCountry: {
      IN: ['Pet Shops & Pet Food Stores', 'Aquarium & Ornamental Fish Shops', 'Dog & Cat Accessory Boutiques'],
      US: ['Pet Supply Stores & Pet Shops', 'Dog & Cat Nutrition Boutiques', 'Aquarium & Exotic Pet Stores'],
      GB: ['Pet Shops & Animal Feed Stores', 'Aquatics & Aquarium Centres', 'Natural Pet Food & Accessories'],
      AU: ['Pet Supply Superstores & Shops', 'Aquarium & Fish Keeping Stores', 'Pet Food & Grooming Supplies'],
      AE: ['Pet Boutiques & Food Stores', 'Aquarium & Exotic Pet Shops', 'Pet Accessories & Grooming Supply'],
      default: ['Pet Shops & Pet Food Stores', 'Aquarium & Pet Supply Boutiques']
    }
  },
  {
    key: 'two_wheeler_bike_products',
    label: 'Two-Wheeler & Bicycle Showrooms',
    matchRe: /\b(bike\s*(?:shops?|stores?|showrooms?|dealers?)|motorcycle\s*(?:dealers?|shops?|stores?|showrooms?)|two\s*wheeler\s*(?:dealers?|showrooms?|shops?)|scooter\s*(?:dealers?|showrooms?)|bicycle\s*(?:shops?|stores?)|fahrrad\w*)\b/i,
    byCountry: {
      IN: ['Two-Wheeler & Bike Showrooms', 'EV Scooter & Electric Bike Dealers', 'Bicycle & Kids Cycle Stores'],
      US: ['Motorcycle & Powersports Dealers', 'Bicycle & E-Bike Shops', 'Scooter Dealerships'],
      GB: ['Motorcycle & Scooter Dealers', 'Independent Bicycle & E-Bike Shops', 'Cycle Superstores'],
      AU: ['Motorcycle & Dirt Bike Dealers', 'Bicycle & E-Bike Stores', 'Scooter Showrooms'],
      AE: ['Motorcycle & Superbike Showrooms', 'Bicycle & E-Mobility Shops', 'ATV & Desert Bike Dealers'],
      default: ['Motorcycle & Scooter Showrooms', 'Bicycle & E-Bike Shops', 'Two-Wheeler Dealerships']
    }
  },
  {
    key: 'optical_eyewear_products',
    label: 'Optical Shops & Eyewear Showrooms',
    matchRe: /\b(opticians?|optometrists?|optical\s*(?:shops?|stores?|showrooms?)|opticals|eyewear|spectacles?|sunglasses?|optiker|opticien)\b/i,
    byCountry: {
      IN: ['Optical Shops & Eyewear Showrooms', 'Branded Frame Stores', 'Prescription Sunglasses & Lenses'],
      US: ['Opticians & Eyewear Boutiques', 'Prescription Glasses & Sunglasses Stores', 'Optical Centers'],
      GB: ['High Street Opticians', 'Independent Eyewear Boutiques', 'Prescription Glasses Shops'],
      AU: ['Optometrists & Optical Dispensaries', 'Eyewear & Sunglasses Boutiques', 'Prescription Lens Stores'],
      AE: ['Luxury Eyewear & Optical Boutiques', 'Prescription Glasses Stores', 'Contact Lens & Vision Shops'],
      default: ['Optical Shops & Opticians', 'Eyewear & Sunglasses Showrooms']
    }
  }
];
