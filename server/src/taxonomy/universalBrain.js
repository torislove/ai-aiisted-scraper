'use strict';

/**
 * server/src/taxonomy/universalBrain.js
 * SQLite FTS5 — Universal Taxonomy Brain.
 * Disk-backed, ~20 MB RAM, zero boot delay, sub-5ms resolution.
 * Replaces the old Orama in-memory version (which would blow 1 GB Railway RAM at 555k villages).
 *
 * Architecture:
 *  - SQLite FTS5 trigram tokenizer → native typo tolerance (no Levenshtein overhead)
 *  - Exact alias match checked first (zero SQL overhead)
 *  - FTS5 MATCH fallback: handles "phtographers" → photography, "borewel" → borewell etc.
 *  - brain.sqlite persisted to server/db/ and reused on restarts
 *  - resolveQuerySync(raw, cc) → { key, label, sector, subvectors, … } (fully synchronous)
 *  - resolveQuery(raw, cc) → same, wrapped in Promise for drop-in async compat
 */

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// ─── 1. MASTER ENTRY TABLE ────────────────────────────────────────────────────
// { key, label, sector, intentType, aliases[], subvectors{CC, default} }
const MASTER_ENTRIES = [

  // ══ HEALTHCARE ════════════════════════════════════════════════════════════
  { key: 'hospitals', sector: 'healthcare', intentType: 'service',
    label: 'Hospitals & Medical Centers',
    aliases: ['hospital','hospitals','nursing home','nursing homes','medical center','medicity','health center','multi speciality hospital','super speciality hospital','general hospital','trauma hospital','private hospital','krankenhaus','hopital'],
    subvectors: { IN: ['Multi-Speciality Hospitals','Super Speciality Hospitals','General Hospitals & Nursing Homes','Orthopedic & Joint Replacement Hospitals','Eye Hospitals & Netralayam','Maternity & IVF Hospitals','Children & Pediatric Hospitals','Cardiac & Heart Hospitals','Cancer & Oncology Hospitals','Neurology & Spine Hospitals','Gastroenterology & Liver Hospitals','Chest & Pulmonology Hospitals','Psychiatry & Mental Health Hospitals','Skin & Dermatology Hospitals','ENT Hospitals','Kidney & Dialysis Hospitals','Government & Urban Health Centers'], US: ['Regional Medical Centers','Acute Care Hospitals','Multi-Specialty Health Systems','Orthopedic & Spine Centers','Children\'s Hospitals','Heart & Vascular Institutes','Cancer Treatment Centers'], default: ['Multi-Speciality Hospitals','Orthopedic & Spine Hospitals','Eye & Ophthalmic Hospitals','Maternity & IVF Hospitals','Children & Pediatric Hospitals','Cardiac Hospitals','Cancer & Oncology Hospitals'] }
  },

  { key: 'clinics', sector: 'healthcare', intentType: 'service',
    label: 'Clinics & Doctors',
    aliases: ['clinic','clinics','doctor','doctors','physician','physicians','polyclinic','medical clinic','gp','general practitioner','arzt','medecin'],
    subvectors: { IN: ['General Physicians & Family Doctors','Orthopedic Doctors','Cardiologists','Dermatologists & Skin Clinics','Gynecologists','Pediatricians','Neurologists','Ophthalmologists','ENT Specialists','Gastroenterologists','Urologists','Oncologists','Diabetologists'], default: ['General Physicians & Family Doctors','Orthopedic Specialists','Cardiologists','Dermatologists','Gynecologists','Pediatricians','Neurologists','Ophthalmologists','ENT Specialists'] }
  },

  { key: 'dental', sector: 'healthcare', intentType: 'service',
    label: 'Dental Clinics & Hospitals',
    aliases: ['dental','dentist','dentists','dental doctors','dental doctor','dentist doctor','dentist doctors','dental surgeons','dental surgeon','dental clinic','dental clinics','dental hospital','dental hospitals','teeth','tooth','orthodontist','braces','implant','root canal','zahnartz','dentiste'],
    subvectors: { IN: ['Dental Clinics & Orthodontists','Dental Hospitals & Implant Centers','Root Canal & Cosmetic Dentistry','Pediatric Dental Specialists','Smile Care & Whitening Clinics'], default: ['Dental Clinics & Orthodontists','Dental Implant Centers','Root Canal Specialists','Cosmetic & Smile Dentistry'] }
  },

  { key: 'eye_hospital', sector: 'healthcare', intentType: 'service',
    label: 'Eye Hospitals & Ophthalmologists',
    aliases: ['eye hospital','eye clinic','netralayam','netralaya','netralayas','ophthalmologist','optometrist','lasik','cataract','eye care'],
    subvectors: { IN: ['Eye Hospitals & Laser Centers','Ophthalmology & Cataract Clinics','Retina & Eye Care Centers','Netralayam & Eye Centers'], default: ['Eye Hospitals & Laser Centers','Ophthalmology & Cataract Clinics','Retina Specialists','Lasik Surgery Centers'] }
  },

  { key: 'pharmacies', sector: 'healthcare', intentType: 'service',
    label: 'Pharmacies & Medical Stores',
    aliases: ['pharmacy','pharmacies','chemist','chemists','medical store','medical shop','drug store','medicine shop','dawa khana','dawakhana','apotheke','pharmacie'],
    subvectors: { IN: ['Retail Medical Stores & Chemists','24/7 Apollo / MedPlus Pharmacies','Surgical & Medical Supply Stores','Ayurvedic & Homeopathy Pharmacies'], default: ['Retail Pharmacies & Chemists','24/7 Pharmacies','Surgical & Medical Supply Stores'] }
  },

  { key: 'diagnostics', sector: 'healthcare', intentType: 'service',
    label: 'Diagnostic Labs & Scan Centers',
    aliases: ['diagnostic','diagnostics','diagnostic center','scan center','scan centre','pathology','lab','blood test','mri','ct scan','x-ray','ultrasound','radiology','imaging center'],
    subvectors: { IN: ['Blood Test & Pathology Labs','MRI & CT Scan Centers','Ultrasound & Radiology Centers','Full Body Checkup Labs','Home Sample Collection Services'], default: ['Pathology & Blood Test Labs','MRI & CT Scan Centers','Radiology & Imaging Centers'] }
  },

  { key: 'ayurveda', sector: 'healthcare', intentType: 'service',
    label: 'Ayurvedic & Homeopathic Clinics',
    aliases: ['ayurveda','ayurvedic','homeopathy','homeopathic','naturopathy','panchakarma','ayurved','siddha','unani','alternative medicine'],
    subvectors: { IN: ['Ayurvedic Clinics & Panchakarma Centers','Homeopathic Clinics','Naturopathy & Wellness Centers'], default: ['Ayurvedic & Naturopathy Clinics','Homeopathic Clinics','Traditional Medicine Centers'] }
  },

  // ══ EDUCATION ═════════════════════════════════════════════════════════════
  { key: 'schools', sector: 'education', intentType: 'service',
    label: 'Schools & K-12 Education',
    aliases: ['school','schools','high school','primary school','cbse school','icse school','international school','convent school','vidyalaya','montessori','playschool','kindergarten','preschool','english medium school','schule','ecole'],
    subvectors: { IN: ['CBSE & ICSE High Schools','International & IB Schools','State Board High Schools','Primary & Elementary Schools','Montessori & Play Schools','Residential & Convent Schools'], US: ['Public & Charter High Schools','Private & Preparatory Schools','Elementary & Middle Schools','STEM & Magnet Academies','Montessori & Preschools'], default: ['Primary & Elementary Schools','High & Secondary Schools','International & Private Schools','Montessori & Preschools'] }
  },

  { key: 'colleges', sector: 'education', intentType: 'service',
    label: 'Colleges & Universities',
    aliases: ['college','colleges','university','universities','tafe','higher education'],
    subvectors: { IN: ['Engineering & Technology Colleges','Medical & Nursing Colleges','Degree, Arts & Science Colleges','Management & MBA Institutes','Pharmacy & Polytechnic Colleges','Law Colleges'], default: ['Universities & State Colleges','Community & Junior Colleges','Medical & Nursing Schools','Business & MBA Schools'] }
  },

  { key: 'intermediate_colleges', sector: 'education', intentType: 'service', isParticular: true, mode: 'laser_domain_purity',
    label: 'Intermediate & Junior Colleges (+2)',
    aliases: ['intermediate college','intermediate colleges','junior college','junior colleges','inter college','inter colleges','+2 college','+2 colleges','plus two college','plus two colleges','intermediate education','inter collge','inter collegs','intermediate collges','junior collges'],
    strictFilterRe: /(intermediate|junior\s*college|\+2|plus\s*two|inter\s*college)/i,
    rejectRe: /(primary\s*school|elementary|kindergarten|preschool|play\s*school|daycare|nursery|engineering\s*college|medical\s*college|law\s*college|mba|b-school)/i,
    subvectors: {
      IN: [
        'Intermediate Colleges',
        'Junior Colleges',
        '+2 Junior Colleges',
        'Intermediate College for Girls',
        'Intermediate College for Boys',
        'MPC & BiPC Intermediate Colleges',
        'Intermediate Residential Colleges'
      ],
      default: [
        'Junior Colleges',
        'Community Colleges',
        'Higher Secondary Colleges',
        'Pre-University Colleges'
      ]
    }
  },

  { key: 'degree_colleges', sector: 'education', intentType: 'service', isParticular: true, mode: 'laser_domain_purity',
    label: 'Degree Colleges (Arts, Science & Commerce)',
    aliases: ['degree college','degree colleges','arts and science college','arts and science colleges','degree and pg college','degree and pg colleges','degree college for women','degree college for men','degree collges','degree colege','govt degree college'],
    strictFilterRe: /(degree\s*college|arts\s*(&|and)\s*science|degree\s*(&|and)\s*pg|b\.?sc|b\.?com|b\.?a\s*college)/i,
    rejectRe: /(primary\s*school|elementary|kindergarten|preschool|play\s*school|daycare|nursery)/i,
    subvectors: {
      IN: [
        'Degree Colleges',
        'Degree College for Women',
        'Degree College for Men',
        'Govt Degree Colleges',
        'Degree & PG Colleges',
        'B.Sc, B.Com & B.A Degree Colleges'
      ],
      default: [
        'Degree Colleges',
        'Undergraduate Degree Colleges',
        'Arts and Science Colleges',
        'Degree Colleges for Women'
      ]
    }
  },

  { key: 'engineering_colleges', sector: 'education', intentType: 'service', isParticular: true, mode: 'laser_domain_purity',
    label: 'Engineering & Technology Colleges',
    aliases: ['engineering college','engineering colleges','technology institute','technology institutes','btech college','btech colleges','polytechnic','polytechnic college','polytechnic colleges','polytechnic institute','polytecnic college'],
    strictFilterRe: /(engineering|technology\s*institute|polytechnic|b\.?tech|m\.?tech|institute\s*of\s*technology)/i,
    rejectRe: /(primary\s*school|elementary|preschool|intermediate\s*college|junior\s*college)/i,
    subvectors: {
      IN: [
        'Engineering Colleges',
        'B.Tech & M.Tech Engineering Colleges',
        'Autonomous Engineering Colleges',
        'Polytechnic & Diploma Institutes',
        'Computer Science & IT Institutes'
      ],
      default: [
        'Engineering Colleges',
        'Colleges of Technology',
        'Polytechnic Institutes'
      ]
    }
  },

  { key: 'medical_colleges', sector: 'education', intentType: 'service', isParticular: true, mode: 'laser_domain_purity',
    label: 'Medical, Nursing & Pharmacy Colleges',
    aliases: ['medical college','medical colleges','medical school','medical schools','nursing college','nursing colleges','pharmacy college','pharmacy colleges'],
    strictFilterRe: /(medical\s*college|nursing\s*college|pharmacy\s*college|dental\s*college|mbbs|medical\s*institute)/i,
    rejectRe: /(primary\s*school|elementary|preschool|intermediate\s*college|junior\s*college)/i,
    subvectors: {
      IN: [
        'Medical Colleges & Hospitals',
        'Govt Medical Colleges',
        'Private Medical Teaching Hospitals',
        'Nursing & Paramedical Colleges',
        'Dental & Pharmacy Medical Colleges'
      ],
      default: [
        'Medical Colleges & Teaching Hospitals',
        'Colleges of Medicine',
        'Nursing Schools & Colleges'
      ]
    }
  },

  { key: 'coaching', sector: 'education', intentType: 'service',
    label: 'Coaching & Tuition Centers',
    aliases: ['coaching','coaching center','coaching centers','coaching centre','coaching centres','tuition','tuition center','tuition centers','tutorial','tutorials','jee coaching','neet coaching','upsc','appsc','ssc coaching','bank coaching','ielts','gre coaching','spoken english','abacus'],
    subvectors: { IN: ['IIT-JEE & NEET Coaching Centers','Civil Services & UPSC Coaching','Bank, SSC & Railway Coaching','Spoken English & Communication Skills','Degree & Junior College Tuitions','Abacus & Mental Math Centers'], default: ['Competitive Exam Coaching','Professional Certification Training','Language & Communication Coaching','Academic Tuition Centers'] }
  },

  // ══ FOOD & HOSPITALITY ════════════════════════════════════════════════════
  { key: 'restaurants', sector: 'food_dining', intentType: 'service',
    label: 'Restaurants & Dining',
    aliases: ['restaurant','restaurants','dining','eatery','eateries','biryani house','biryani','dhaba','hotel restaurant','south indian restaurant','north indian','chinese restaurant','pizza','fast food','cafe','coffee shop','bakery'],
    subvectors: { IN: ['Family Multi-Cuisine Restaurants','Hyderabadi Dum Biryani & Mandi Houses','Pure Vegetarian & Thali Dining','South Indian Tiffin & Breakfast Centers','Bakeries & Confectioneries','Fine Dining & Rooftop Restaurants'], default: ['Family & Casual Dining','Fine Dining & Bistros','Cafes & Coffee Houses','Fast Food & Takeaway','Specialty Cuisine Restaurants'] }
  },

  { key: 'tiffin_mess', sector: 'food_dining', intentType: 'service',
    label: 'Tiffin Centers, Mess & Dabba Service',
    aliases: ['tiffin','tiffin center','tiffin centre','mess','dabba service','meal delivery','home food','lunch delivery','dinner delivery','pg food','hostel mess','cloud kitchen','tiffen','tiffan'],
    subvectors: { IN: ['Tiffin Centers & Dabba Service','Mess & Hostel Meals','Cloud Kitchen & Home Delivery','Corporate Lunch Delivery'], default: ['Meal Prep & Delivery Services','Cloud Kitchen','Dabba & Home Food Delivery'] }
  },

  { key: 'sweet_shops', sector: 'food_dining', intentType: 'service',
    label: 'Sweet Shops & Mithai',
    aliases: ['sweet shop','sweet stall','mithai','mithai shop','sweets','halwa','laddu','gulab jamun','confectionery','bakery sweets','indian sweets'],
    subvectors: { IN: ['Traditional Mithai & Sweet Stalls','Dry Fruit & Ghee Sweets Outlets','Bakery & Confectionery Marts'], default: ['Sweet Shops & Confectioneries','Dessert Stores'] }
  },

  { key: 'hotels', sector: 'accommodation', intentType: 'service',
    label: 'Hotels & Accommodation',
    aliases: ['hotel','hotels','lodge','lodging','resort','motel','inn','serviced apartment','stay','accommodation','guesthouse','guest house','oyo','boutique hotel'],
    subvectors: { IN: ['Budget & Mid-Range Hotels','Business & Corporate Hotels','Resorts & Leisure Stays','OYO & Serviced Apartments'], default: ['Luxury & 5-Star Hotels','Business Hotels','Budget & Economy Hotels','Boutique & Boutique Stays'] }
  },

  { key: 'catering', sector: 'events', intentType: 'service',
    label: 'Catering Services',
    aliases: ['catering','caterer','caterers','food catering','party catering','wedding caterer','veg caterer','non veg caterer','biryani caterer','buffet catering','outdoor catering','corporate catering','birthday catering','live counter'],
    subvectors: { IN: ['Pure Veg Brahmin & Traditional Caterers','Biryani & Non-Veg Party Caterers','Buffet & Live Counter Corporate Caterers','Birthday Cake & Party Caterers','South Indian Meals & Tiffin Delivery'], default: ['Wedding & Reception Caterers','Corporate & Event Catering','Party & Buffet Catering','Private Chef Services'] }
  },

  // ══ EVENTS & CELEBRATIONS ═════════════════════════════════════════════════
  { key: 'banquet_halls', sector: 'events', intentType: 'service',
    label: 'Banquet Halls & Event Venues',
    aliases: ['banquet hall','banquet halls','function hall','function halls','marriage hall','marriage halls','kalyana mandapam','kalyana mandap','convention center','community hall','sabha hall','party hall','reception hall','wedding venue','event venue','ac hall','conference hall','shaadi hall','sabha halls','dharmasala'],
    subvectors: { IN: ['AC Kalyana Mandapams & Marriage Halls','Open Lawn & Garden Venues','Function Halls & Community Halls','Convention Centers & AC Halls','Resort Wedding & Destination Venues'], default: ['Banquet & Reception Halls','Ballrooms & Wedding Venues','Conference & Event Centres','Outdoor Wedding Venues'] }
  },

  { key: 'tent_house', sector: 'events', intentType: 'service',
    label: 'Tent House & Stage Decoration',
    aliases: ['tent house','tent houses','shamiyana','shamiana','shamiyanas','mandap decoration','stage decoration','wedding decoration','event decoration','led light rental','chair rental','table rental','generator rental','canopy rental','wedding stage','floral decoration','shamiyana rental'],
    subvectors: { IN: ['Tent House & Shamiyana Rentals','Mandap & Stage Decoration Contractors','Wedding Floral & Light Decoration','Plastic Chair & Table Rentals','Generator & LED Light Rentals'], default: ['Tent & Marquee Hire','Stage & Event Decoration','Chair & Table Rentals'] }
  },

  { key: 'photography', sector: 'media', intentType: 'service',
    label: 'Photographers, Studios & Videographers',
    aliases: ['photographer','photographers','photography','photo studio','photo studios','wedding photographer','candid photographer','videographer','videography','cinematographer','cinematography','studio photography','portrait studio','drone photography','baby photography','maternity shoot','pre wedding shoot','event photographer','birthday photographer','commercial photographer','product photography','phtographer','photographr'],
    subvectors: { IN: ['Wedding Photographers & Cinematographers','Candid Wedding Photographers','Photo & Video Studios','Pre-Wedding, Maternity & Baby Shoots','Event & Birthday Party Photographers','Commercial, Product & Fashion Photographers','Drone & Aerial Cinematographers'], US: ['Wedding & Engagement Photographers','Portrait & Headshot Studios','Commercial & Product Photographers','Event Photographers','Real Estate & Architectural Photographers'], default: ['Wedding & Event Photographers','Portrait & Studio Photographers','Commercial Photographers','Drone Photographers'] }
  },

  { key: 'events', sector: 'events', intentType: 'service',
    label: 'Event Planners & Coordinators',
    aliases: ['event planner','event planners','event management','wedding planner','wedding planners','event coordinator','birthday planner','corporate event','party planner','event organizer','event organiser'],
    subvectors: { IN: ['Wedding Planners & Event Coordinators','Corporate Event & Exhibition Organizers','Birthday & Anniversary Planners','Sound, DJ & Lighting Services','Mehendi & Bridal Styling'], default: ['Wedding & Event Planners','Corporate Event Organizers','Party Planners & Coordinators'] }
  },

  { key: 'sound_dj', sector: 'events', intentType: 'service',
    label: 'Sound, DJ & Stage Lighting',
    aliases: ['dj','dj service','dj services','sound system','sound system rental','pa system','lighting rental','stage lighting','led wall','led screen rental','band','orchestra','music band','nadaswaram'],
    subvectors: { IN: ['DJ & Sound System Services','Stage Lighting & LED Screens','Music Bands & Orchestras','Nadaswaram & Traditional Music','Sound & Light Rental for Events'], default: ['DJ & Sound Services','Stage Lighting & AV Hire','Live Music & Entertainment'] }
  },

  // ══ RETAIL & DAILY NEEDS ══════════════════════════════════════════════════
  { key: 'kirana', sector: 'retail', intentType: 'store',
    label: 'Kirana & Grocery Stores',
    aliases: ['kirana','kirna','krana','kiryana','kirana store','kirana stores','kirana shop','kirana shops','provision store','provision stores','general store','general stores','grocery store','grocery stores','departmental store','daily needs store','ration shop','fair price shop','baqala','corner shop','corner shops','milk bar','milk bars','dairy','dairies','tienda'],
    subvectors: { IN: ['Kirana & Provision Stores','General & Departmental Stores','Wholesale Grocery & Ration Dealers'], default: ['Grocery & Convenience Stores','General Stores & Supermarkets'] }
  },

  { key: 'jewellery', sector: 'retail', intentType: 'store',
    label: 'Jewellery Showrooms',
    aliases: ['jewellery','jewelry','gold shop','gold jewellery','diamond jewellery','jewellers','jeweler','bangles','silver jewellery','juwelier','bijouterie'],
    subvectors: { IN: ['Gold & Diamond Jewellery Showrooms','Traditional & Bridal Jewellery','Silver & Imitation Jewellery','Platinum & Fashion Jewellery'], default: ['Gold & Diamond Jewellers','Bridal Jewellery Showrooms','Fashion Jewellery Stores'] }
  },

  { key: 'clothing', sector: 'retail', intentType: 'store',
    label: 'Clothing & Textile Stores',
    aliases: ['clothing','clothes','garments','textile','sarees','saris','salwar','lehenga','kurtas','fashion','boutique','designer wear','readymade garments','dress shop','fashion store','apparel'],
    subvectors: { IN: ['Sarees & Ethnic Wear Showrooms','Readymade Garments & Boutiques','Designer Wear & Bridal Outfits','Kids & School Uniform Shops'], default: ['Fashion & Clothing Stores','Designer Boutiques','Sportswear & Casual Clothing'] }
  },

  { key: 'electronics', sector: 'retail', intentType: 'store', isParticular: true, mode: 'product_store_purity',
    label: 'Consumer Electronics & Gadget Stores',
    aliases: ['electronics','electronics store','electronics showroom','gadget store','home entertainment','hifi store'],
    subvectors: { IN: ['Consumer Electronics Showrooms','Audio, Home Theater & Camera Stores','Multi-Brand Electronics Megastores'], default: ['Consumer Electronics Showrooms','Audio Visual & Camera Stores','Smart Gadget Retailers'] }
  },

  { key: 'computer_it_products', sector: 'retail', intentType: 'store', isParticular: true, mode: 'product_store_purity',
    label: 'Computer, Laptop & IT Hardware Stores',
    aliases: ['computer','computers','computer shop','computer store','laptop','laptops','laptop store','gaming pc','desktop pc'],
    subvectors: { IN: ['Computer & Laptop Stores','Computer Hardware & Peripheral Shops','Gaming PC & Custom Build Stores','IT & Networking Equipment Stores'], default: ['Computer & Laptop Stores','Computer Hardware & Peripheral Shops','IT & Networking Equipment Stores'] }
  },

  { key: 'mobile_phone_products', sector: 'retail', intentType: 'store', isParticular: true, mode: 'product_store_purity',
    label: 'Mobile Phone & Smartphone Stores',
    aliases: ['mobile shop','mobile store','phone shop','smartphone','mobile phone','iphone store'],
    subvectors: { IN: ['Mobile Phone & Smartphone Shops','Apple & Samsung Authorized Stores','Mobile Accessories & Dealers'], default: ['Mobile Phone & Smartphone Shops','Smartphone & Accessory Stores','Mobile Carrier Outlets'] }
  },

  { key: 'tv_appliance_products', sector: 'retail', intentType: 'store', isParticular: true, mode: 'product_store_purity',
    label: 'TV, Appliance & Home Electronics Stores',
    aliases: ['tv showroom','tv showrooms','led tv','television','televisions','appliance store','appliance stores','home appliance','home appliances','refrigerator store','washing machine'],
    subvectors: { IN: ['Electronics & Home Appliance Showrooms','TV & Home Entertainment Stores','Refrigerator & Washing Machine Dealers'], default: ['Electronics & Home Appliance Showrooms','TV & Home Entertainment Stores','Appliance Showrooms'] }
  },

  { key: 'bakery_cake_products', sector: 'retail', intentType: 'store', isParticular: true, mode: 'product_store_purity',
    label: 'Bakeries, Cake Shops & Patisseries',
    aliases: ['bakery','bakeries','cake shop','cake shops','patisserie','bäckerei','backerei','boulangerie','pastry shop'],
    subvectors: { IN: ['Cake Shops & Custom Birthday Bakeries','Artisan Bakeries & Confectioneries'], DE: ['Handwerksbäckereien','Konditoreien & Torten'], FR: ['Boulangeries Artisanales','Pâtisseries & Viennoiseries'], default: ['Bakeries & Cake Shops','Patisseries & Confectioneries'] }
  },

  { key: 'furniture', sector: 'retail', intentType: 'store',
    label: 'Furniture Showrooms & Manufacturers',
    aliases: ['furniture','sofa','bed','wardrobe','modular furniture','wooden furniture','steel furniture','office furniture','interior furniture','möbel','meubles'],
    subvectors: { IN: ['Modular Kitchen & Wardrobe Manufacturers','Wooden & Steel Furniture Showrooms','Sofa & Living Room Furniture','Office & Commercial Furniture'], default: ['Residential Furniture Showrooms','Modular Kitchen & Wardrobes','Office Furniture Stores'] }
  },

  // ══ CONSTRUCTION & HARDWARE ═══════════════════════════════════════════════
  { key: 'hardware', sector: 'construction', intentType: 'store',
    label: 'Hardware, Sanitary & Building Materials',
    aliases: ['hardware','hardware shop','hardware store','sanitary','sanitaryware','bathroom fittings','plumbing shop','ironmonger','builders merchant','building materials','pipes fittings','valves','hardware dealer','baumarkt'],
    subvectors: { IN: ['Hardware & Sanitary Stores','Plywood & Laminates Dealers','Tiles & Marbles Showrooms','Paints & Waterproofing Dealers','TMT Steel & Cement Dealers','Pipes, Fittings & Valves'], GB: ['Builders Merchants & Ironmongers','Plumbing Supplies & Merchants','Tile & Flooring Showrooms'], default: ['Hardware & Building Supplies','Plumbing & Sanitary Stores','Tiles & Flooring Showrooms'] }
  },

  { key: 'steel_cement', sector: 'construction', intentType: 'store',
    label: 'Steel, Cement & Building Material Dealers',
    aliases: ['steel','tmt steel','steel bars','cement','cement dealer','concrete','fly ash brick','building material','rod','iron','tmt bars','ready mix concrete','rmc'],
    subvectors: { IN: ['TMT Steel Bars & Rod Dealers','Cement & Ready Mix Concrete Dealers','Fly Ash Bricks & AAC Blocks','Sand, Metal & Aggregate Dealers'], default: ['Steel Dealers & Stockholders','Cement & Concrete Suppliers','Building Material Merchants'] }
  },

  { key: 'contractors', sector: 'construction', intentType: 'service',
    label: 'Building Contractors & Home Services',
    aliases: ['contractor','contractors','builder','builders','construction','civil contractor','home renovation','building contractor','tradie','general contractor'],
    subvectors: { IN: ['Building Construction Contractors','Plumbing Contractors','Electrical Contractors','AC & HVAC Repair Contractors','Waterproofing & Roofing Contractors','Painting & Interior Contractors','Carpentry & Modular Kitchen','Solar EPC Installers'], default: ['General Building Contractors','Plumbers & Plumbing Contractors','Licensed Electricians','HVAC & Air Conditioning','Roofing Contractors'] }
  },

  { key: 'plumbers', sector: 'construction', intentType: 'service',
    label: 'Plumbers & Plumbing Services',
    aliases: ['plumber','plumbers','plumbing','pipe repair','drain cleaning','blocked drain','water leak','boiler repair','sewer repair','klempner','plombier'],
    subvectors: { IN: ['Plumbers','Emergency Plumbing Services','Drainage & Septic Tank Cleaning','Water Leak Detection','Bathroom & Kitchen Pipe Fitting'], default: ['Plumbers & Plumbing Contractors','Emergency Drain Repair','Water Heater & Boiler Repair'] }
  },

  { key: 'electricians', sector: 'construction', intentType: 'service',
    label: 'Electricians & Electrical Contractors',
    aliases: ['electrician','electricians','electrical','wiring','house wiring','inverter repair','ups repair','solar installer','electrical contractor','elektriker','electricien'],
    subvectors: { IN: ['Electricians','Electrical Contractors','Inverter & UPS Battery Repair','House Wiring & Switchboard Repair','Generator & Transformer Maintenance'], default: ['Licensed Electricians','Commercial Electrical Contractors','EV Charger Installers'] }
  },

  { key: 'borewell', sector: 'construction', intentType: 'service',
    label: 'Borewell & Water Pump Services',
    aliases: ['borewell','borewells','boring','water boring','submersible pump','pump repair','water pump','motor winding','borehole','well pump','tube well','borwell','borwel','borewell contractors','borewell drilling'],
    subvectors: { IN: ['Borewell & Submersible Pump Repair','Water Pump Repair & Winding Services','Borewell Drilling Contractors'], default: ['Well Pump Repair Services','Submersible Pump Technicians'] }
  },

  { key: 'interior_design', sector: 'construction', intentType: 'service',
    label: 'Interior Designers & Decorators',
    aliases: ['interior design','interior designer','interior decorator','modular kitchen','false ceiling','pop work','wallpaper','renovation','home renovation','office interior'],
    subvectors: { IN: ['Interior Designers & Turnkey Contractors','Modular Kitchen & Wardrobes','False Ceiling & POP Contractors','Home & Office Renovation'], default: ['Interior Design Studios','Modular Kitchen & Fit-Out','Home Renovation Contractors'] }
  },

  { key: 'waterproofing_roofing', sector: 'construction', intentType: 'service',
    label: 'Waterproofing & Roofing Contractors',
    aliases: ['waterproofing','waterproof','roofing','roof repair','terrace waterproofing','leakage repair','damp proofing','epoxy grouting','roof leak','gutter repair'],
    subvectors: { IN: ['Waterproofing Contractors','Terrace & Roof Leakage Repair','Roofing Sheet & Shed Contractors','Epoxy Grouting & Damp Proofing'], default: ['Roofing Contractors & Repair','Waterproofing & Damp Proofing','Commercial Flat Roofing'] }
  },

  { key: 'solar', sector: 'construction', intentType: 'service',
    label: 'Solar Panel Installers & EPC',
    aliases: ['solar','solar panel','rooftop solar','solar installer','solar epc','solar water heater','photovoltaic','pv system','solar company','renewable energy'],
    subvectors: { IN: ['Solar EPC Contractors','Rooftop Solar Installers','Solar Water Heater Installers','Commercial Solar Systems'], default: ['Residential Solar Installers','Commercial Solar EPC','Solar Battery Storage'] }
  },

  { key: 'paint_dealers', sector: 'construction', intentType: 'store',
    label: 'Paint, Waterproofing & Chemical Dealers',
    aliases: ['paint','paints','paint shop','paint store','paint dealer','epoxy','putty','primer','coating','wall paint','exterior paint','asian paints','dulux','nerolac','berger paints'],
    subvectors: { IN: ['Asian Paints & Brand Dealers','Waterproofing Contractors & Dealers','Epoxy & Industrial Coating','Wall Putty & Primer Dealers'], default: ['Paint Dealers & Showrooms','Waterproofing Supplies','Industrial Coating Dealers'] }
  },

  // ══ AGRI / B2B ════════════════════════════════════════════════════════════
  { key: 'rice_mills', sector: 'agri_b2b', intentType: 'b2b',
    label: 'Rice Mills & Boilers',
    aliases: ['rice mill','rice mills','boiler rice mill','rice milling','rice processing','paddy mill','raw rice','sona masuri','ponni rice','boiled rice mill'],
    subvectors: { IN: ['Rice Mills & Boilers','Paddy Processing & Milling','Raw & Boiled Rice Dealers','Rice Bran & Husk Products'], default: ['Rice Processing Mills','Grain Milling Contractors'] }
  },

  { key: 'flour_mills', sector: 'agri_b2b', intentType: 'b2b',
    label: 'Flour Mills & Dal Mills',
    aliases: ['flour mill','flour mills','dal mill','dal mills','atta mill','wheat flour mill','chakki','roller flour mill','oil mill','chekku','groundnut oil mill','cold press oil'],
    subvectors: { IN: ['Roller Flour & Wheat Mills','Dal & Pulse Processing Mills','Oil Mills & Cold Press Extractors','Cattle Feed & Poultry Feed Mills'], default: ['Flour & Grain Processing Mills','Oil Extraction Mills'] }
  },

  { key: 'turmeric_spices', sector: 'agri_b2b', intentType: 'b2b',
    label: 'Turmeric, Spices & Agri Commodity Traders',
    aliases: ['turmeric','haldi','pasupu','turmeric dealer','turmeric mill','spices','chilli','mirchi','red chilli','guntur chilli','spice merchant','mandi','apmc','agri commodity','commission agent'],
    subvectors: { IN: ['Turmeric Wholesalers & Commission Agents','Red Chilli Merchants & Exporters','Spice Processing & Polishing Mills','APMC Yard Commodity Traders'], default: ['Spice Traders & Wholesalers','Commodity Commission Agents'] }
  },

  { key: 'cold_storage', sector: 'agri_b2b', intentType: 'b2b',
    label: 'Cold Storage & Warehousing',
    aliases: ['cold storage','cold store','refrigerated warehouse','cold chain','frozen storage','warehouse','godown','storage facility'],
    subvectors: { IN: ['Agricultural Cold Storage','Fruit & Vegetable Cold Rooms','Frozen Food & Ice Plant','Commercial Warehousing & Godowns'], default: ['Cold Chain & Refrigerated Storage','Commercial Warehousing'] }
  },

  { key: 'fertilizer_agri', sector: 'agri_b2b', intentType: 'store',
    label: 'Fertilizer, Seeds & Agri Input Dealers',
    aliases: ['fertilizer','fertilisers','seeds','agri input','pesticide','insecticide','agricultural shop','farm shop','tractor','tractor showroom','agri dealer','crop protection','herbicide'],
    subvectors: { IN: ['Fertilizer & Agri Chemical Dealers','Seed & Crop Protection Shops','Tractor & Farm Equipment Dealers','Drip & Sprinkler Irrigation Systems'], default: ['Agricultural Supply Stores','Farm Equipment Dealers','Fertilizer & Crop Care'] }
  },

  { key: 'wholesale', sector: 'agri_b2b', intentType: 'b2b',
    label: 'Wholesalers & Distributors',
    aliases: ['wholesale','wholesaler','wholesalers','distributor','distributors','stockist','trader','traders','merchant','commission agent','mandi trader','cash and carry','bulk supplier'],
    subvectors: { IN: ['Wholesale Commodity Traders','Stockists & Distributors','FMCG & General Trade Distributors','Building Material Wholesalers'], default: ['Wholesale Distributors','B2B Stockists & Traders'] }
  },

  // ══ PROFESSIONAL SERVICES ══════════════════════════════════════════════════
  { key: 'lawyers', sector: 'professional', intentType: 'service',
    label: 'Lawyers & Advocates',
    aliases: ['lawyer','lawyers','advocate','advocates','attorney','attorneys','solicitor','solicitors','legal counsel','law firm','high court advocate','criminal lawyer','property lawyer','rechtsanwalt','avocat','abogado'],
    subvectors: { IN: ['High Court & Civil Advocates','Corporate & Commercial Lawyers','Property & RERA Lawyers','Family & Matrimonial Advocates','Criminal Defense Advocates','Tax & GST Advocates'], default: ['Civil & Litigation Law Firms','Corporate Lawyers','Family & Divorce Lawyers','Criminal Defense Advocates'] }
  },

  { key: 'accountants', sector: 'professional', intentType: 'service',
    label: 'Chartered Accountants & Tax Consultants',
    aliases: ['chartered accountant','chartered accountants','ca','ca firm','ca firms','cpa','cpa firm','cpa firms','accountant','accountants','auditor','auditors','tax consultant','tax consultants','tax advisor','tax advisors','gst consultant','income tax','audit','bookkeeping','steuerberater','contador'],
    subvectors: { IN: ['Chartered Accountants (CA)','GST & Income Tax Consultants','Audit & Bookkeeping Firms','Wealth & Mutual Fund Advisors'], default: ['CPA & Chartered Accountants','Tax & VAT Consultants','Audit & Bookkeeping Services'] }
  },

  { key: 'real_estate', sector: 'professional', intentType: 'service',
    label: 'Real Estate Agents & Property Developers',
    aliases: ['real estate','realtor','realtors','property','plots','villas','apartments','flats','estate agent','property dealer','house for sale','land sale','immobilien'],
    subvectors: { IN: ['Residential Real Estate Brokerages','Commercial Property & Plots','Villas & Gated Community Projects','Property Management & Rental Agencies'], default: ['Residential Real Estate Agents','Commercial Property Brokers','Property Developers'] }
  },

  { key: 'it_software', sector: 'professional', intentType: 'service',
    label: 'IT Companies & Software Development',
    aliases: ['software company','it company','software development','web design','app development','digital marketing','seo','erp','cloud services','saas','tech startup','it services'],
    subvectors: { IN: ['Custom Software Development','Web & App Development','Digital Marketing & SEO','ERP & Business Solutions'], default: ['Software Development Companies','Web Design & Development','Digital Marketing Agencies'] }
  },

  { key: 'architects', sector: 'professional', intentType: 'service',
    label: 'Architects & Structural Engineers',
    aliases: ['architect','architects','architectural firm','structural engineer','building designer','house design','architectural consultant','architektur','architecte'],
    subvectors: { IN: ['Residential Architects & House Designers','Commercial & Industrial Architects','Structural & Civil Engineers','Landscape & Interior Architects'], default: ['Residential Architects','Commercial Architects','Structural Engineers'] }
  },

  // ══ AUTOMOTIVE ════════════════════════════════════════════════════════════
  { key: 'automotive', sector: 'automotive', intentType: 'service',
    label: 'Car Service & Auto Workshops',
    aliases: ['car service','auto repair','garage','mechanic','car workshop','automobile repair','tyre shop','wheel alignment','battery','car wash','body shop','auto service','vehicle service'],
    subvectors: { IN: ['Multi-Brand Car Service Centers','Tyre & Wheel Alignment Centers','Car AC & Electrical Repairs','Body Shop & Denting-Painting','Battery & Accessories'], default: ['General Auto Repair Shops','Tyre & Wheel Service','Car Electrical & AC Repair'] }
  },

  { key: 'car_dealers', sector: 'automotive', intentType: 'store',
    label: 'Car & Bike Dealers & Showrooms',
    aliases: ['car dealer','car showroom','bike dealer','two wheeler dealer','maruti dealer','hyundai dealer','tata dealer','new car','used car','second hand car','pre-owned car','motorcycle dealer','scooter dealer'],
    subvectors: { IN: ['New Car & SUV Showrooms','Used & Pre-Owned Car Dealers','Two-Wheeler & Bike Showrooms','Commercial Vehicle Dealers'], default: ['New Car Dealerships','Used Car Dealers','Motorcycle & Scooter Dealers'] }
  },

  // ══ BEAUTY & WELLNESS ══════════════════════════════════════════════════════
  { key: 'salons', sector: 'beauty', intentType: 'service',
    label: 'Beauty Salons & Parlours',
    aliases: ['salon','salons','beauty salon','beauty parlour','parlour','barber','hair salon','hair cut','hair styling','unisex salon','ladies salon','gents salon','bridal makeup','makeup studio','hair care','hairdresser','coiffeur'],
    subvectors: { IN: ['Ladies Beauty Parlours & Salons','Unisex Hair Salons & Styling','Bridal Makeup & Mehendi Studios','Men\'s Grooming & Barber Shops'], default: ['Hair Salons & Stylists','Beauty Parlours','Bridal Makeup Artists','Barber Shops'] }
  },

  { key: 'spas', sector: 'beauty', intentType: 'service',
    label: 'Spas & Wellness Centers',
    aliases: ['spa','spas','wellness center','wellness centre','massage','body massage','ayurvedic massage','thai massage','jacuzzi','steam bath','detox','beauty spa'],
    subvectors: { IN: ['Ayurvedic & Kerala Massage Spas','Full Body Massage Centers','Luxury Day Spas','Wellness & Detox Centers'], default: ['Day Spas & Wellness Centers','Massage & Relaxation Spas'] }
  },

  { key: 'fitness', sector: 'beauty', intentType: 'service',
    label: 'Gyms, Fitness & Yoga Studios',
    aliases: ['gym','gyms','fitness center','fitness centre','yoga','pilates','crossfit','sports club','health club','workout','zumba','aerobics','swimming pool','martial arts'],
    subvectors: { IN: ['Gyms & Health Clubs','Yoga & Meditation Studios','CrossFit & Functional Training','Swimming Academies','Martial Arts & Karate Centers'], default: ['Gyms & Health Clubs','Yoga & Pilates Studios','CrossFit & Functional Training','Sports & Swimming Academies'] }
  },

  // ══ LOGISTICS & TRANSPORT ════════════════════════════════════════════════
  { key: 'logistics', sector: 'logistics', intentType: 'service',
    label: 'Logistics, Transport & Packers Movers',
    aliases: ['logistics','transport','packers movers','packers and movers','freight','cargo','courier','delivery','warehouse','fleet','trucking','container transport','spediteur'],
    subvectors: { IN: ['Packers & Movers','Freight & Cargo Transport','Courier & Parcel Services','Cold Chain Logistics','Commercial Fleet & Trucking'], default: ['Logistics & Freight Services','Packers & Movers','Courier & Parcel Delivery'] }
  },

  // ══ FINANCIAL ══════════════════════════════════════════════════════════════
  { key: 'insurance', sector: 'financial', intentType: 'service',
    label: 'Insurance Agents & Companies',
    aliases: ['insurance','insurance agent','life insurance','health insurance','vehicle insurance','car insurance','bike insurance','lic agent','term insurance','mediclaim'],
    subvectors: { IN: ['LIC & Life Insurance Agents','Health & Mediclaim Insurance','Vehicle & Motor Insurance','Term & Investment Plans'], default: ['Life Insurance Agents','Health Insurance Brokers','Vehicle & General Insurance'] }
  },

  { key: 'banks_finance', sector: 'financial', intentType: 'service',
    label: 'Banks, Finance & Loan Services',
    aliases: ['bank','banks','finance','loan','home loan','business loan','personal loan','microfinance','chit fund','money lender','nbfc','bank branch','atm'],
    subvectors: { IN: ['Commercial Banks & ATMs','Home & Business Loan Agents','Chit Fund & Microfinance Companies','NBFCs & Investment Companies'], default: ['Banks & Financial Institutions','Loan & Mortgage Services','Investment & Wealth Management'] }
  },

  { key: 'angel_investors', sector: 'financial', intentType: 'service',
    label: 'Angel Investors & Venture Capital',
    strictFilterRe: /(angel|venture|capital|equity|fund|invest|seed|family\s*office|syndicate|portfolio|partner|incubator|accelerator|wealth|asset\s*management|financial)/i,
    rejectRe: /(hospital|clinic|dental|dentist|eye\s*care|physio|health|nursing|maternity|pharmacy|chemist|patholog|diagnostic|doctor|medical|electric|plumb|hvac|roof|carpenter|restaurant|bakery|cafe|hotel|motel|school|college|university|automotive|car\s*repair|salon|spa|boutique|cloth|supermarket|grocery|hardware)/i,
    aliases: [
      'angel investor', 'angel investors', 'venture capital', 'venture capital firm', 'venture capital firms',
      'venture capital funds', 'seed fund', 'seed funds', 'seed capital', 'angel network', 'angel networks',
      'angel syndicate', 'angel syndicates', 'startup investor', 'startup investors', 'early stage investor',
      'private equity', 'private equity firm', 'family office', 'family offices', 'venture partner', 'venture partners'
    ],
    subvectors: {
      IN: [
        'Angel Investors & Networks (IAN, Hyderabad Angels)',
        'Early-Stage Venture Capital Funds',
        'Startup Incubator & Accelerator Mentors (T-Hub)',
        'Seed & Pre-Seed Capital Funds',
        'Private Equity & Family Offices',
        'Fintech & Tech Startup Angels'
      ],
      US: [
        'Angel Investors & AngelList Syndicates',
        'Early-Stage Venture Capital (Seed & Series A)',
        'Angel Capital Association Networks',
        'Silicon Valley & Texas Angel Groups',
        'Healthcare & Biotech Angel Backers',
        'Private Equity & Family Offices'
      ],
      GB: [
        'UK Business Angels Association (UKBAA) Members',
        'SEIS & EIS Angel Investor Syndicates',
        'London Tech Venture Capital Funds',
        'Early-Stage Startup Seed Funds',
        'Family Offices & Private Equity'
      ],
      AU: [
        'Australian Angel Investors & Syndicates (Angel Loop)',
        'Early-Stage Venture Capital (ESVCLP Funds)',
        'Sydney & Melbourne Tech Angels',
        'Startup Accelerators & Seed Funds'
      ],
      AE: [
        'Dubai Angel Investors (DAI) & Syndicates',
        'Hub71 & DIFC FinTech Hive Venture Partners',
        'Abu Dhabi & Dubai Family Offices',
        'MENA Early-Stage Venture Capital Funds',
        'Tech & AI Startup Investors'
      ],
      default: [
        'Angel Investors & Seed Syndicates',
        'Venture Capital Funds',
        'Startup Accelerators & Seed Incubators',
        'Private Equity & Family Offices'
      ]
    }
  },

  // ══ ACCOMMODATION ════════════════════════════════════════════════════════
  { key: 'pg_hostel', sector: 'accommodation', intentType: 'service',
    label: 'PG, Hostel & Rental Accommodation',
    aliases: ['pg','pg accommodation','paying guest','hostel','student hostel','bachelor accommodation','working women hostel','mens hostel','ladies hostel','rental room','room for rent','shared accommodation'],
    subvectors: { IN: ['PG Accommodation for Students & Bachelors','Working Women & Ladies Hostels','Gents & Bachelor Hostels','Furnished Rental Rooms'], default: ['Hostel & Shared Accommodation','Student Housing','Rental Rooms & Apartments'] }
  },

  // ══ HOME SERVICES ═════════════════════════════════════════════════════════
  { key: 'pest_control', sector: 'services', intentType: 'service',
    label: 'Pest Control Services',
    aliases: ['pest control','termite','cockroach','rodent','fumigation','bed bug','mosquito fogging','exterminator'],
    subvectors: { IN: ['Pest Control Services','Termite Treatment','Cockroach & Bed Bug Control','Rodent & Mosquito Fogging'], default: ['Pest Control & Exterminators','Termite Inspection & Treatment'] }
  },

  { key: 'cleaning', sector: 'services', intentType: 'service',
    label: 'Cleaning & Housekeeping Services',
    aliases: ['cleaning service','deep cleaning','housekeeping','sofa cleaning','carpet cleaning','water tank cleaning','office cleaning','janitorial','facility management'],
    subvectors: { IN: ['Home Deep Cleaning Services','Water Tank & Sump Cleaning','Sofa & Carpet Cleaning','Office & Commercial Housekeeping'], default: ['Residential Deep Cleaning','Commercial Janitorial Services','Carpet & Upholstery Cleaning'] }
  },

  { key: 'ac_repair', sector: 'services', intentType: 'service',
    label: 'AC Repair & HVAC Services',
    aliases: ['ac repair','air conditioner repair','ac service','hvac','split ac','window ac','central ac','aircon','air conditioning','ac installation','ac gas refill'],
    subvectors: { IN: ['AC Repair & Service Centers','Split & Window AC Installation','HVAC & Commercial VRF Systems','AC Gas Refill & AMC Services'], default: ['AC Repair & Service','HVAC Contractors','Air Conditioning Installation'] }
  },

  { key: 'appliance_repair', sector: 'services', intentType: 'service',
    label: 'Home Appliance Repair Services',
    aliases: ['appliance repair','washing machine repair','refrigerator repair','fridge repair','geyser repair','water heater repair','microwave repair','tv repair','led tv repair'],
    subvectors: { IN: ['Geyser & Water Heater Repair','Washing Machine & Fridge Repair','LED TV & Electronics Repair','Home Appliance Service Centers'], default: ['Home Appliance Repair','White Goods Repair Services'] }
  },

  // ══ MANUFACTURING ════════════════════════════════════════════════════════
  { key: 'manufacturing', sector: 'manufacturing', intentType: 'b2b',
    label: 'Manufacturing & Industrial Units',
    aliases: ['manufacturing','manufacturer','manufacturers','factory','factories','industrial','industries','fabrication','machining','cnc','plastic','packaging','processing','engineering works','maschinenbau'],
    subvectors: { IN: ['Plastic & Polymer Manufacturing','Packaging & Printing Industries','Metal Fabrication & CNC Machining','Engineering Components & Auto Parts'], default: ['General Manufacturing Units','Metal Fabrication & Engineering','Plastic & Polymer Production'] }
  },
];

// ─── 2. ALIAS MAP (for O(1) exact lookup, no SQL needed) ─────────────────────
const _aliasMap = new Map();
for (const e of MASTER_ENTRIES) {
  const keys = [e.key, e.label.toLowerCase(), ...e.aliases];
  for (const a of keys) _aliasMap.set(a.toLowerCase().trim(), e);
}

// ─── 3. SQLite FTS5 INDEX ────────────────────────────────────────────────────
const DB_PATH = path.join(__dirname, '../../db/brain.sqlite');
let _sqliteDb = null;

function _getSqliteDb() {
  if (_sqliteDb) return _sqliteDb;
  try {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    const db = new Database(DB_PATH);
    // FTS5 trigram tokenizer — handles partial matches and typos natively
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS taxonomy USING fts5(
        key UNINDEXED,
        label,
        aliasText,
        tokenize='trigram'
      );
      CREATE TABLE IF NOT EXISTS taxonomy_meta (k TEXT PRIMARY KEY, v TEXT);
    `);
    const crypto = require('crypto');
    const catalogHash = crypto.createHash('sha1').update(JSON.stringify(MASTER_ENTRIES.map(e => [e.key, e.label, e.aliases]))).digest('hex');
    const storedHash = db.prepare("SELECT v FROM taxonomy_meta WHERE k = 'hash'").get()?.v;
    const count = db.prepare('SELECT COUNT(*) AS n FROM taxonomy').get().n;
    if (count !== MASTER_ENTRIES.length || storedHash !== catalogHash) {
      db.exec('DELETE FROM taxonomy;');
      const insert = db.prepare('INSERT INTO taxonomy(key, label, aliasText) VALUES (?, ?, ?)');
      const insertAll = db.transaction(() => {
        for (const e of MASTER_ENTRIES) {
          const aliasText = [e.label, ...e.aliases].join(' ');
          insert.run(e.key, e.label, aliasText);
        }
        db.prepare("INSERT OR REPLACE INTO taxonomy_meta(k, v) VALUES ('hash', ?)").run(catalogHash);
      });
      insertAll();
    }
    _sqliteDb = db;
  } catch (err) {
    // FTS5 or better-sqlite3 not available — degrade gracefully (alias-only mode)
    console.warn('[universalBrain] SQLite FTS5 unavailable, using alias-only mode:', err.message);
  }
  return _sqliteDb;
}

// Pre-build on module load (synchronous, ~1ms for 60 entries)
try { _getSqliteDb(); } catch (_) {}

// ─── 4. RESOLUTION ───────────────────────────────────────────────────────────
function _buildResult(entry, cc) {
  const subvectors = entry.subvectors[cc] || entry.subvectors.default || [];
  const isParticular = Boolean(entry.isParticular || entry.mode === 'laser_domain_purity');
  return {
    key: entry.key,
    label: entry.label,
    sector: entry.sector,
    intentType: entry.intentType,
    isGeneric: !isParticular,
    isParticular,
    mode: isParticular ? 'laser_domain_purity' : 'umbrella',
    countryCode: cc,
    subvectors,
    strictFilterRe: entry.strictFilterRe || null,
    rejectRe: entry.rejectRe || null,
  };
}

/**
 * resolveQuerySync(rawQuery, countryCode = 'IN')
 * Fully synchronous. Returns best matched entry with country-localized subvectors.
 * Step 1: O(1) alias map lookup
 * Step 2: SQLite FTS5 trigram MATCH (handles typos like "phtographers" → photography)
 * Step 3: null
 */
const GENERIC_QUERY_MODIFIERS = new Set([
  'best', 'top', 'good', 'great', 'leading', 'famous', 'popular', 'local', 'near',
  'nearby', 'all', 'licensed', 'certified', 'private', 'govt', 'government', 'authorized',
  'verified', 'emergency', '24hr', '24x7'
]);

function resolveQuerySync(rawQuery = '', countryCode = 'IN') {
  const cc = String(countryCode || 'IN').toUpperCase();
  const clean = String(rawQuery || '').trim().toLowerCase();
  if (!clean || clean.length < 2) return null;

  // Strip location suffix: "photographers in guntur" or "computer stores on troy"
  const categoryPart = clean.replace(/\s+(?:in|near|at|around|on\s+(?!(?:rent|hire|lease|sale|emi|installment\w*|credit|cash|demand|call|wheels|site|board|line|hold|time|gold|jewellery|jewelry|property)\b))\s*[\w\s,.-]+$/i, '').trim();
  const term = categoryPart || clean;
  const termWords = term.split(/\s+/).filter(Boolean);
  const coreWords = termWords.filter((w) => !GENERIC_QUERY_MODIFIERS.has(w));
  const coreTerm = (coreWords.length ? coreWords : termWords).join(' ');

  // Step 1: exact alias map (zero overhead)
  const exactEntry = _aliasMap.get(term) || _aliasMap.get(coreTerm);
  if (exactEntry) return _buildResult(exactEntry, cc);

  // Step 1b: word-boundary partial match ONLY when query does not introduce an uncataloged domain qualifier
  // (e.g. "business schools" / "driving schools" / "culinary schools" must NOT collapse into K-12 "schools")
  if (coreWords.length <= 1) {
    let bestEntry = null;
    let bestLen = 0;
    for (const [alias, entry] of _aliasMap) {
      if (alias.length < 3) continue;
      const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const boundaryHit = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`, 'i').test(coreTerm);
      if (boundaryHit && alias.length > bestLen) {
        bestLen = alias.length;
        bestEntry = entry;
      }
    }
    if (bestEntry) return _buildResult(bestEntry, cc);
  }

  // Step 2: SQLite FTS5 trigram match — normalize typos & query per-token OR/AND safely
  const db = _getSqliteDb();
  if (db && coreTerm.length >= 4) {
    try {
      const ftsTokens = coreWords
        .map((w) => w.replace(/[^\p{L}\p{N}]+/gu, '').trim())
        .filter((w) => w.length >= 3);
      if (ftsTokens.length > 0) {
        const ftsExpr = ftsTokens.map((t) => `"${t}"`).join(' OR ');
        const rows = db.prepare('SELECT key FROM taxonomy WHERE taxonomy MATCH ? ORDER BY rank LIMIT 5').all(ftsExpr);
        for (const row of rows) {
          const entry = MASTER_ENTRIES.find((e) => e.key === row.key);
          if (!entry) continue;
          const hay = `${entry.label || ''} ${(entry.aliases || []).join(' ')} ${(entry.subvectors?.default || []).join(' ')}`.toLowerCase();
          const allMatch = coreWords.every((w) => {
            if (w.length < 3 || hay.includes(w)) return true;
            return hay.split(/[^a-z0-9]+/).some((hw) => hw.length >= 4 && Math.abs(hw.length - w.length) <= 1 && (hw.startsWith(w.slice(0, 3)) || hw.endsWith(w.slice(-3))));
          });
          if (allMatch) return _buildResult(entry, cc);
        }
      }
    } catch (err) {
      console.warn('[universalBrain] FTS5 query error:', err?.message || err);
    }
  }

  return null;
}

/**
 * resolveQuery(rawQuery, countryCode) — async wrapper for drop-in compat
 */
async function resolveQuery(rawQuery = '', countryCode = 'IN') {
  return resolveQuerySync(rawQuery, countryCode);
}

module.exports = { resolveQuery, resolveQuerySync, MASTER_ENTRIES };
