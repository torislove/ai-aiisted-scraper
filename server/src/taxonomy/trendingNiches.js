'use strict';

/**
 * server/src/taxonomy/trendingNiches.js
 * High-Demand 5-Country (IN, US, GB, AU, AE) Real-World Trending, Colloquial & Slang Niches.
 * Every niche enforces singular/plural symmetry, non-empty strictFilterRe & rejectRe,
 * and market-localized subvectors.
 */

const TRENDING_5_COUNTRY_NICHES = [
  // ── IN (India) Trending & Everyday Niches ─────────────────────────────────
  {
    key: 'pg_hostels',
    patterns: [/\b(?:(?:boys?|girls?|mens?|men'?s|ladies?|women'?s?|working\s*women'?s?|student)\s*)?(?:pg\s*(?:hostels?|accommodations?)?|paying\s*guests?|hostels?)\b/i],
    categoryFamily: 'accommodation',
    label: 'PG Accommodation & Student Hostels',
    intentType: 'service',
    strictFilterRe: /\b(pg\b|paying\s*guest|hostels?|dormitor\w*|student\s*hous\w*|coliving|co[\s-]*living|bachelor\s*accom\w*|mens\s*hostel|ladies\s*hostel)\b/i,
    rejectRe: /\b(hospital|clinic|hotel\s*bar|resort\s*spa|shopping\s*mall|plumber|electrician|restaurant\s*only)\b/i,
    synonyms: {
      IN: ['Boys & Mens PG Hostels', 'Ladies & Working Women PG Hostels', 'Student Hostels & Co-Living Spaces', 'Furnished PG Accommodations'],
      US: ['Student Housing & Co-Living', 'Youth Hostels & Dormitories', 'Furnished Shared Residences'],
      GB: ['Student Halls & Hostels', 'Co-Living & HMO Accommodations', 'Backpackers & Youth Hostels'],
      AU: ['Student Accommodation & Hostels', 'Backpackers & Co-Living', 'Boarding Houses'],
      AE: ['Executive Bedspaces & Hostels', 'Student & Staff Accommodations', 'Co-Living Residences'],
      default: ['PG Hostels & Shared Living', 'Student Hostels & Dormitories', 'Co-Living Accommodations']
    }
  },
  {
    key: 'makeup_artists',
    patterns: [/\b(bridal\s*makeup\w*|makeup\s*(?:artists?|studios?)|mua\b)\b/i],
    categoryFamily: 'beauty',
    label: 'Bridal Makeup Artists & Studios',
    intentType: 'service',
    strictFilterRe: /\b(makeup|bridal|mua\b|makeover|cosmetolog|beauty\s*(?:studio|artist|lounge|parlou?r)|salon|mehendi)\b/i,
    rejectRe: /\b(hardware|cosmetic\s*wholesale|hospital|clinic|dental|auto\s*paint|automotive)\b/i,
    synonyms: {
      IN: ['Bridal Makeup Artists (MUA)', 'HD & Airbrush Bridal Makeup Studios', 'Party Makeup & Saree Draping'],
      US: ['Bridal & Wedding Makeup Artists', 'Editorial & Celebrity MUAs', 'Airbrush Makeup Studios'],
      GB: ['Asian Bridal & Wedding MUAs', 'Mobile Makeup Artists', 'Luxury Bridal Beauty Studios'],
      AU: ['Bridal Hair & Makeup Artists', 'Event & Formal Makeup Studios', 'Mobile Makeup Artists'],
      AE: ['Luxury Bridal Makeup Artists', 'Arabic Bridal & Henna Studios', 'VIP Celebrity Makeup Artists'],
      default: ['Bridal Makeup Artists', 'Professional Makeup Studios', 'Wedding Hair & Makeup']
    }
  },
  {
    key: 'water_purifier_service',
    patterns: [/\b(water\s*purifiers?\s*(?:repairs?|services?|maintenance|installation)|ro\s*(?:water\s*)?(?:repairs?|services?|maintenance|purifier\s*repairs?))\b/i],
    categoryFamily: 'appliances',
    label: 'Water Purifier & RO Service Technicians',
    intentType: 'service',
    strictFilterRe: /\b(water\s*purifier|\bro\b|reverse\s*osmosis|aquaguard|kent\s*ro|water\s*filter|purifier\s*(?:repair|service|amc)|filtration)\b/i,
    rejectRe: /\b(hospital|clinic|packaged\s*drinking\s*water\s*only|mineral\s*water\s*plant|sewage|salon|lawyer)\b/i,
    synonyms: {
      IN: ['RO Water Purifier Repair & AMC', 'Aquaguard & Kent RO Service Centers', 'UV & UF Water Filter Technicians'],
      US: ['Home Water Filtration Service', 'Reverse Osmosis Filter Technicians', 'Water Softener Repair & Service'],
      GB: ['Water Filter & Softener Service', 'RO Purification Maintenance', 'Under-Sink Filter Engineers'],
      AU: ['Water Filtration & RO Service', 'Under-Sink Filter Technicians', 'Whole-House Water Filter Service'],
      AE: ['Home Water Filter & RO Maintenance', 'Chilled Water Purifier Service', 'Water Filtration Technicians'],
      default: ['Water Purifier & RO Repair', 'Reverse Osmosis Filter Service', 'Water Filtration Maintenance']
    }
  },
  {
    key: 'gold_loan_finance',
    patterns: [/\b(gold\s*loans?|jewel\s*loans?|pledge\s*loans?|bullion\s*loans?)\b/i],
    categoryFamily: 'financial',
    label: 'Gold Loan & Jewellery Finance Branches',
    intentType: 'service',
    strictFilterRe: /\b(gold\s*loan|jewel\s*loan|muthoot|manappuram|iifl|nbfc|loan|finance|credit|bank|pawn|pledge)\b/i,
    rejectRe: /\b(jewell?ery\s*showroom\s*only|salon|hospital|clinic|plumber|restaurant|hotel)\b/i,
    synonyms: {
      IN: ['Gold Loan NBFC Branches', 'Instant Gold Pledge Finance', 'Bank Gold Loan Desk'],
      US: ['Collateral & Bullion Loan Centers', 'Precious Metal Finance Lenders'],
      GB: ['Luxury Asset & Gold Lenders', 'Secured Jewellery Loan Specialists'],
      AU: ['Gold & Asset Finance Lenders', 'Instant Collateral Loan Providers'],
      AE: ['Bullion & Asset Finance', 'Instant Collateral Finance'],
      default: ['Gold Loan Branches', 'Jewellery Pledge Finance', 'Secured Collateral Lenders']
    }
  },
  {
    key: 'ev_charging_stations',
    patterns: [/\b(ev\s*charg\w*|electric\s*vehicle\s*charg\w*|charging\s*stations?|superchargers?|ev\s*chargers?\s*(?:install\w*)?)\b/i],
    categoryFamily: 'automotive',
    label: 'EV Charging Stations & Charger Networks',
    intentType: 'service',
    strictFilterRe: /\b(\bev\b|electric\s*vehicle|charging\s*(?:station|point|hub|port)|supercharger|charger\s*install|wallbox|dc\s*fast)\b/i,
    rejectRe: /\b(mobile\s*charger|phone\s*shop|battery\s*inverter\s*only|hospital|clinic|restaurant\s*only)\b/i,
    synonyms: {
      IN: ['EV Fast Charging Stations', 'Public Electric Vehicle Chargers', 'Tata Power / Ather EV Hubs'],
      US: ['EV Fast Charging Stations', 'Level 2 & DC Fast Chargers', 'Public EV Charging Hubs'],
      GB: ['EV Rapid Charging Points', 'Public Electric Car Chargers', 'Commercial EV Charge Hubs'],
      AU: ['EV Fast Charging Stations', 'Public Electric Car Chargers', 'Highway EV Superchargers'],
      AE: ['DEWA EV Green Chargers', 'Fast Electric Vehicle Stations', 'Commercial EV Charge Hubs'],
      default: ['EV Fast Charging Stations', 'Public Electric Vehicle Chargers', 'EV Charge Points']
    }
  },
  {
    key: 'tiffin_services',
    patterns: [/\b(tiffin\s*(?:services?|cent(?:er|re)s?|delivery)|dabba\s*services?|homemade\s*meals?\s*(?:delivery|services?)|mess\s*(?:food|services?)|cloud\s*kitchens?)\b/i],
    categoryFamily: 'food_delivery',
    label: 'Tiffin Services, Cloud Kitchens & Meal Subscriptions',
    intentType: 'service',
    strictFilterRe: /\b(tiffin|dabba|mess\b|meal\s*(?:service|box|subscription|prep|delivery)|home\s*food|cloud\s*kitchen|cater\w*|bhojan)\b/i,
    rejectRe: /\b(steel\s*utensil\s*shop|plastic\s*container|tiffin\s*box\s*shop|hospital|clinic|hardware)\b/i,
    synonyms: {
      IN: ['Home-Style Tiffin Services', 'Monthly Meal & Dabba Subscriptions', 'Cloud Kitchens & Meal Boxes', 'Pure Veg Brahmin & Student Mess'],
      US: ['Daily Meal Prep & Delivery', 'Cloud & Ghost Kitchens', 'Homemade Tiffin Subscriptions'],
      GB: ['Tiffin & Home Meal Delivery', 'Dark Kitchens & Meal Prep', 'Monthly Lunchbox Subscriptions'],
      AU: ['Meal Prep & Home Delivery', 'Cloud Kitchens', 'Daily Tiffin & Lunchbox Services'],
      AE: ['Monthly Tiffin & Mess Services', 'Cloud Kitchens', 'Healthy Daily Meal Plans'],
      default: ['Tiffin & Home Meal Services', 'Cloud Kitchens', 'Daily Meal Subscriptions']
    }
  },
  {
    key: 'printing_xerox',
    patterns: [/\b(xerox\w*|photocop\w*|print(?:ing)?\s*(?:shops?|press\w*|cent(?:er|re)s?|services?)|digital\s*print\w*|offset\s*print\w*|dtp\s*cent(?:er|re)s?)\b/i],
    categoryFamily: 'printing',
    label: 'Xerox, Photocopy & Digital Printing Shops',
    intentType: 'service',
    strictFilterRe: /\b(xerox|photocop\w*|print(?:ing|ers?|s)?\s*(?:shop|press|cent(?:er|re)|studio|house|service)?|dtp|flex\s*print|offset|binding|lamination|copy\s*shop|reprograph\w*)\b/i,
    rejectRe: /\b(printer\s*sale\s*only|computer\s*hardware\s*only|hospital|clinic|plumber|salon)\b/i,
    synonyms: {
      IN: ['Xerox, Spiral Binding & DTP Centers', 'Digital & Offset Printing Presses', 'Visiting Card, Flex & Brochure Printers'],
      US: ['Copy, Print & Binding Shops', 'Commercial Offset & Digital Printers', 'Signage & Banner Print Centers'],
      GB: ['Print, Copy & Plan Printing Shops', 'Commercial Digital & Litho Printers', 'Flyer & Business Card Printers'],
      AU: ['Digital Print & Copy Centres', 'Commercial Offset Printers', 'Plan Printing & Signage Shops'],
      AE: ['Digital Printing & Copy Centers', 'Commercial Offset Presses', 'Rollup Banner & Brochure Printers'],
      default: ['Print & Copy Shops', 'Digital & Offset Printing', 'Photocopy & Binding Centers']
    }
  },
  {
    key: 'two_wheeler_repair',
    patterns: [/\b(two[\s-]*wheeler\s*(?:mechanics?|repairs?|services?|garages?|workshops?)|bike\s*(?:mechanics?|repairs?|garages?|services?)|scooter\s*(?:repairs?|mechanics?)|motorcycle\s*(?:mechanics?|repairs?|garages?))\b/i],
    categoryFamily: 'automotive',
    label: 'Two-Wheeler & Motorcycle Mechanics',
    intentType: 'service',
    strictFilterRe: /\b(two[\s-]*wheeler|motorcycle|motorbike|scooter|bike\s*(?:repair|mechanic|garage|service|care)|bullet|royal\s*enfield|honda\s*service|vespa)\b/i,
    rejectRe: /\b(bicycle\s*toy|kids?\s*cycle|hospital|clinic|salon|plumber|real\s*estate)\b/i,
    synonyms: {
      IN: ['Two-Wheeler & Scooter Mechanics', 'Motorcycle Service & Repair Garages', 'Royal Enfield & Superbike Workshops'],
      US: ['Motorcycle Repair & Mechanics', 'Scooter & Powersports Service', 'Bike Maintenance Garages'],
      GB: ['Motorcycle Mechanics & MOT Garages', 'Scooter & Motorbike Servicing', 'Independent Bike Workshops'],
      AU: ['Motorcycle Mechanics & Servicing', 'Scooter & Dirt Bike Workshops', 'Roadworthy Motorbike Inspections'],
      AE: ['Motorcycle & Superbike Workshops', 'Scooter & Delivery Bike Maintenance', 'Moto Repair Garages'],
      default: ['Motorcycle & Scooter Mechanics', 'Two-Wheeler Repair Garages', 'Motorbike Service Workshops']
    }
  },
  {
    key: 'cold_storage',
    patterns: [/\b(cold\s*stor(?:age|e)s?(?:\s*warehouses?)?|cold\s*chain|refrigerat(?:ed)?\s*warehous\w*|frozen\s*stor(?:age|e)s?)\b/i],
    categoryFamily: 'logistics',
    label: 'Cold Storage Warehouses & Cold Chain Units',
    intentType: 'b2b',
    strictFilterRe: /\b(cold\s*stor\w*|cold\s*chain|refrigerat\w*\s*(?:warehous\w*|logistics|freight|transport|cargo)|frozen\s*stor\w*|chiller\s*plant|ice\s*plant|agro\s*stor\w*|warehous\w*)\b/i,
    rejectRe: /\b(fridge\s*repair|home\s*refrigerator|ice\s*cream\s*parlou?r|hospital|clinic|salon)\b/i,
    synonyms: {
      IN: ['Cold Storage & Agro Warehouses', 'Frozen & Chiller Storage Units', 'Pharma & Dairy Cold Chain Warehousing'],
      US: ['Refrigerated Cold Storage Warehouses', 'Third-Party Cold Chain Logistics', 'Blast Freezing & Frozen Storage'],
      GB: ['Temperature-Controlled Cold Storage', 'Chilled & Frozen Logistics Warehouses', 'Food Grade Cold Stores'],
      AU: ['Cold Storage & Chiller Facilities', 'Frozen Freight & Cold Warehousing', 'Horticulture & Meat Cold Stores'],
      AE: ['Temperature-Controlled Warehouses', 'Chilled & Frozen Food Cold Stores', 'Jebel Ali & DIP Cold Chain Hubs'],
      default: ['Cold Storage Warehouses', 'Refrigerated Cold Chain Units', 'Frozen Food Storage']
    }
  },

  // ── US / GB / AU / AE High-Velocity Services & Venues ────────────────────
  {
    key: 'med_spa_aesthetics',
    patterns: [/\b(med[\s-]*spas?|medical\s*spas?|aesthetic\s*(?:laser\s*)?clinics?|laser\s*(?:hair|skin)\s*(?:removal|clinics?)|botox\s*clinics?|cosmetic\s*inject\w*)\b/i],
    categoryFamily: 'aesthetics',
    label: 'Med Spas & Aesthetic Laser Clinics',
    intentType: 'service',
    strictFilterRe: /\b(med[\s-]*spa|medical\s*spa|aesthetic|laser|botox|filler|skin\s*clinic|derma|rejuvenat|hydrafacial|coolsculpt|anti[\s-]*aging|cosmetic\s*clinic)\b/i,
    rejectRe: /\b(barber\s*only|auto\s*spa|car\s*wash|pet\s*spa|plumbing|hardware|lawyer)\b/i,
    synonyms: {
      IN: ['Skin, Laser & Aesthetic Clinics', 'Cosmetology & Laser Hair Removal', 'Anti-Aging Med Spas'],
      US: ['Medical Spas & Botox Clinics', 'Laser Skin & Hair Removal', 'Cosmetic Injectable Med Spas'],
      GB: ['Aesthetic & Skin Laser Clinics', 'Non-Surgical Cosmetic Clinics', 'Botox & Dermal Filler Practitioners'],
      AU: ['Cosmetic Skin & Laser Clinics', 'Anti-Wrinkle & Dermal Aesthetics', 'Medical Grade Skin Spas'],
      AE: ['Luxury Aesthetic & Laser Clinics', 'Dermatology & Derma Med Spas', 'Cosmetic Laser Centers'],
      default: ['Med Spas & Laser Clinics', 'Aesthetic Dermatology Centers', 'Cosmetic Skin Care Clinics']
    }
  },
  {
    key: 'urgent_care_clinics',
    patterns: [/\b(urgent\s*care(?:\s*clinics?)?|walk[\s-]*in\s*(?:medical\s*)?clinics?|after[\s-]*hours\s*clinics?|immediate\s*care\s*clinics?)\b/i],
    categoryFamily: 'healthcare',
    label: 'Urgent Care & Walk-In Medical Clinics',
    intentType: 'healthcare',
    strictFilterRe: /\b(urgent\s*care|walk[\s-]*in\s*clinic|after[\s-]*hours|immediate\s*care|emergency\s*clinic|24\s*hour\s*clinic|medical\s*clinic|polyclinic)\b/i,
    rejectRe: /\b(veterinary|pet\s*urgent|dental\s*only|pharmacy\s*only|auto\s*repair|plumber)\b/i,
    synonyms: {
      IN: ['24/7 Urgent & Walk-In Clinics', 'Polyclinics & Emergency Doctors', 'Daycare Medical Centers'],
      US: ['Urgent Care & Walk-In Clinics', 'Same-Day Express Medical Care', 'After-Hours Family Urgent Care'],
      GB: ['Walk-In NHS & Urgent Care Centres', 'Same-Day Private GP Clinics', 'Minor Injuries Units'],
      AU: ['Medicare Urgent Care Clinics', 'After-Hours Bulk Billing GPs', 'Walk-In Medical Centres'],
      AE: ['24/7 Walk-In & Urgent Care Clinics', 'Emergency Out-Patient Polyclinics', 'Same-Day GP Clinics'],
      default: ['Urgent Care Clinics', 'Walk-In Medical Centers', 'After-Hours Clinics']
    }
  },
  {
    key: 'podiatry_chiropody',
    patterns: [/\b(podiatr\w*|chiropod\w*|foot\s*(?:doctors?|clinics?|care\s*cent(?:er|re)s?))\b/i],
    categoryFamily: 'healthcare',
    label: 'Podiatrists, Chiropodists & Foot Clinics',
    intentType: 'healthcare',
    strictFilterRe: /\b(podiatr\w*|chiropod\w*|foot\s*(?:clinic|care|doctor|specialist|surgeon)|orthotic|ankle)\b/i,
    rejectRe: /\b(shoe\s*repair|cobbler|foot\s*massage\s*only|nail\s*bar\s*only|veterinary|dental)\b/i,
    synonyms: {
      IN: ['Podiatry & Diabetic Foot Clinics', 'Orthotic & Foot Specialists'],
      US: ['Podiatrists & Foot Surgeons', 'Diabetic Foot & Ankle Clinics', 'Custom Orthotics Centers'],
      GB: ['HCPC Podiatrists & Chiropodists', 'Foot Care & Verruca Clinics', 'Biomechanical Foot Specialists'],
      AU: ['Podiatrists & Sports Foot Clinics', 'Orthotic & Diabetic Foot Care', 'Mobile Chiropodists'],
      AE: ['Podiatry & Foot Care Specialists', 'Clinical Chiropody & Orthotics'],
      default: ['Podiatrists & Foot Clinics', 'Chiropodists & Orthotics']
    }
  },
  {
    key: 'waste_skip_junk',
    patterns: [/\b(dumpster\s*rental\w*|skip\s*(?:hire|bin\s*hire)|junk\s*removal\w*|rubbish\s*removal\w*|waste\s*clearance|roll[\s-]*off\s*dumpster\w*)\b/i],
    categoryFamily: 'waste_logistics',
    label: 'Dumpster Rental, Skip Hire & Junk Removal',
    intentType: 'service',
    strictFilterRe: /\b(dumpster|skip\s*hire|skip\s*bin|junk|rubbish|waste|hauling|debris|clearance|trash\s*removal|roll[\s-]*off|bin\s*hire|demolition)\b/i,
    rejectRe: /\b(car\s*rental\s*only|hospital|clinic|restaurant|salon|pharmacy)\b/i,
    synonyms: {
      IN: ['Construction Debris & Malba Removal', 'Scrap & Junk Clearance Services', 'Industrial Waste Management'],
      US: ['Roll-Off Dumpster Rentals', 'Junk Removal & Hauling Services', 'Construction Debris Disposal'],
      GB: ['Skip Hire & Grab Lorry Services', 'House Clearance & Rubbish Removal', 'Commercial Waste Carriers'],
      AU: ['Skip Bin Hire Services', 'Rubbish & Deceased Estate Removal', 'Hard Waste & Green Waste Clearance'],
      AE: ['Construction Waste & Skip Rentals', 'Bulk Junk & Furniture Removal', 'Commercial Waste Disposal'],
      default: ['Dumpster & Skip Bin Hire', 'Junk & Rubbish Removal', 'Commercial Waste Clearance']
    }
  },
  {
    key: 'bail_bonds',
    patterns: [/\b(bail\s*bonds?(?:man|men)?|24[\s-]*hour\s*bail\s*bonds?)\b/i],
    categoryFamily: 'legal',
    label: '24/7 Bail Bonds & Surety Agents',
    intentType: 'service',
    strictFilterRe: /\b(bail\s*bond|bondsman|surety|jail\s*release|bonding\s*company)\b/i,
    rejectRe: /\b(gold\s*loan|hospital|clinic|plumber|restaurant|hotel)\b/i,
    synonyms: {
      US: ['24/7 Bail Bondsmen', 'Surety & Immigration Bail Bonds', 'County Jail Bail Agents'],
      default: ['24/7 Bail Bondsmen', 'Surety Bail Bond Agencies']
    }
  },
  {
    key: 'towing_recovery',
    patterns: [/\b(towing\s*(?:services?|compan(?:y|ies))?|tow\s*trucks?|roadside\s*assistance|breakdown\s*recovery|vehicle\s*recovery)\b/i],
    categoryFamily: 'automotive',
    label: '24/7 Towing, Tow Trucks & Roadside Recovery',
    intentType: 'service',
    strictFilterRe: /\b(tow(?:ing)?|tow\s*truck|roadside|recovery|flatbed|breakdown|winch|jumpstart)\b/i,
    rejectRe: /\b(car\s*dealership\s*only|driving\s*school|hospital|clinic|salon)\b/i,
    synonyms: {
      IN: ['24/7 Crane & Car Towing Services', 'Highway Breakdown & Flatbed Recovery', 'Roadside Assistance Networks'],
      US: ['24/7 Emergency Towing Services', 'Flatbed & Heavy Duty Tow Trucks', 'Roadside Assistance & Lockouts'],
      GB: ['24/7 Breakdown & Vehicle Recovery', 'Roadside Rescue & Flatbed Recovery', 'Accident Vehicle Transport'],
      AU: ['24/7 Tilt Tray & Car Towing', 'Roadside Breakdown Assistance', 'Accident & Prestige Towing'],
      AE: ['24/7 Car Recovery & Flatbed Towing', 'Desert & Highway Breakdown Rescue', 'Prestige Vehicle Transport'],
      default: ['24/7 Car Towing Services', 'Flatbed Tow Trucks & Recovery', 'Roadside Breakdown Assistance']
    }
  },
  {
    key: 'nail_salons',
    patterns: [/\b(nail\s*(?:salons?|bars?|studios?|lounges?)|manicure\s*(?:and|&)?\s*pedicure)\b/i],
    categoryFamily: 'beauty',
    label: 'Nail Salons, Manicure & Pedicure Bars',
    intentType: 'service',
    strictFilterRe: /\b(nail|manicure|pedicure|acrylic|gel[\s-]*x|shellac|nail\s*art|lash|brow|beauty\s*bar|beauty\s*salon)\b/i,
    rejectRe: /\b(hardware\s*store|wire\s*nails|construction\s*nails|hospital|clinic|auto\s*repair)\b/i,
    synonyms: {
      IN: ['Nail Art Studios & Extensions', 'Manicure & Pedicure Lounges', 'Gel & Acrylic Nail Bars'],
      US: ['Nail Salons & Gel Spa Bars', 'Dip Powder & Acrylic Nail Studios', 'Luxury Manicure & Pedicure Spas'],
      GB: ['BIAB & Gel Nail Salons', 'Nail Bars & Beauty Lounges', 'Luxury Manicure & Pedicure Studios'],
      AU: ['SNS & Acrylic Nail Bars', 'Luxury Nail Salons & Spas', 'Gel Manicure Studios'],
      AE: ['Luxury Nail Salons & Beauty Bars', 'Home Service Nail Technicians', 'Gel & Russian Manicure Studios'],
      default: ['Nail Salons & Nail Bars', 'Manicure & Pedicure Studios', 'Gel & Acrylic Nail Extensions']
    }
  },
  {
    key: 'self_storage',
    patterns: [/\b(self[\s-]*stor(?:age|e)s?(?:\s*units?)?|mini[\s-]*stor(?:age|e)s?|stor(?:age|e)\s*(?:units?|lockers?|facilit(?:y|ies)))\b/i],
    categoryFamily: 'storage',
    label: 'Self Storage Units & Personal Lockers',
    intentType: 'service',
    strictFilterRe: /\b(self[\s-]*stor\w*|storage\s*(?:unit|locker|facility|cent(?:er|re)|room|box)|mini[\s-]*storage|climate[\s-]*controlled|safestore|public\s*storage|kennards)\b/i,
    rejectRe: /\b(computer\s*storage|cloud\s*storage|cold\s*storage\s*agro|hospital|clinic|salon)\b/i,
    synonyms: {
      IN: ['Personal & Household Storage Units', 'Document & Luggage Storage Lockers', 'Climate-Controlled Storage'],
      US: ['Climate-Controlled Self Storage', 'Mini Storage & Vehicle Units', 'Drive-Up Storage Lockers'],
      GB: ['Self Storage Units & Container Lockers', 'Student & House Move Storage', 'Business Archive Storage'],
      AU: ['Self Storage Units & Lockers', 'Kennards / National Storage Centres', 'Car & Boat Storage Yards'],
      AE: ['Air-Conditioned Self Storage Units', 'Household & Villa Storage Pods', 'Commercial Archive Storage'],
      default: ['Self Storage Units', 'Personal & Commercial Lockers', 'Climate-Controlled Storage']
    }
  },
  {
    key: 'cannabis_dispensary',
    patterns: [/\b(cannabis\s*dispensar\w*|marijuana\s*dispensar\w*|weed\s*dispensar\w*|cbd\s*dispensar\w*)\b/i],
    categoryFamily: 'retail_regulated',
    label: 'Licensed Cannabis & CBD Dispensaries',
    intentType: 'store',
    strictFilterRe: /\b(cannabis|dispensar\w*|marijuana|thc|cbd|hemp|recreational|medical\s*cannabis)\b/i,
    rejectRe: /\b(hospital|pharmacy\s*only|plumber|school|daycare|kids)\b/i,
    synonyms: {
      US: ['Recreational Cannabis Dispensaries', 'Medical Marijuana Dispensaries', 'CBD & Hemp Boutiques'],
      default: ['Licensed Cannabis Dispensaries', 'Medical Cannabis Clinics & Stores']
    }
  },
  {
    key: 'auto_lube_mot',
    patterns: [/\b(oil\s*change(?:\s*shops?)?|quick\s*lube|lube\s*shops?|mot\s*test(?:ing)?(?:\s*cent(?:er|re)s?)?|mot\s*garages?|pink\s*slip\s*inspect\w*)\b/i],
    categoryFamily: 'automotive',
    label: 'Oil Change, Quick Lube & MOT Testing Centres',
    intentType: 'service',
    strictFilterRe: /\b(oil\s*change|lube|valvoline|jiffy\s*lube|\bmot\b|testing\s*cent|car\s*service|auto\s*repair|garage|inspection|smog|roadworthy|mechanic)\b/i,
    rejectRe: /\b(cooking\s*oil|edible\s*oil|grocery|supermarket|oil\s*mill|petrol\s*station\s*only|hospital|clinic)\b/i,
    synonyms: {
      IN: ['Express Car Oil & Filter Change', 'Multi-Brand Car Servicing Centers', 'PUC & Emissions Testing Centers'],
      US: ['10-Minute Oil Change & Quick Lube', 'Full-Service Oil & Smog Check Shops', 'Preventive Auto Maintenance'],
      GB: ['DVSA Approved MOT Test Centres', 'Interim & Full Car Servicing Garages', 'Express Oil & Filter Garages'],
      AU: ['Express Logbook Service & Oil Change', 'Pink Slip & Roadworthy Inspection Centres', 'Car Servicing Mechanics'],
      AE: ['Express Car Oil & Lube Stations', 'RTA Pre-Inspection & Auto Service', 'AC & Fluid Flush Garages'],
      default: ['Express Oil Change & Lube Shops', 'Vehicle Inspection & MOT Centres', 'Routine Car Service Garages']
    }
  },
  {
    key: 'tattoo_studios',
    patterns: [/\b(tattoo\s*(?:parlou?rs?|studios?|shops?)|body\s*piercing\s*(?:studios?|shops?))\b/i],
    categoryFamily: 'studio',
    label: 'Tattoo Parlors & Body Piercing Studios',
    intentType: 'service',
    strictFilterRe: /\b(tattoo|ink|piercing|tattooing|microblading|body\s*art)\b/i,
    rejectRe: /\b(temporary\s*sticker|stationery|hospital|clinic|plumber|salon\s*haircut\s*only)\b/i,
    synonyms: {
      IN: ['Custom Tattoo Studios & Ink Artists', 'Hygienic Body Piercing Studios'],
      US: ['Custom Tattoo Parlors', 'Fine Line & Realism Tattoo Artists', 'Licensed Body Piercing Studios'],
      GB: ['Registered Tattoo Studios', 'Traditional & Blackwork Tattoo Artists', 'Piercing Boutiques'],
      AU: ['Licensed Tattoo Parlors', 'Custom Tattoo & Piercing Studios'],
      AE: ['Cosmetic Brow & Henna Body Art', 'Microblading & Permanent Makeup Studios'],
      default: ['Tattoo Studios & Parlors', 'Custom Ink & Body Piercing']
    }
  },
  {
    key: 'pet_daycare_boarding',
    patterns: [/\b(dogg?(?:y|ie)?\s*daycare|pet\s*(?:boarding|daycare|hotels?|sitters?|grooming)|dog\s*(?:boarding|grooming|kennels?)|kennels?)\b/i],
    categoryFamily: 'pet_services',
    label: 'Doggy Daycare, Pet Boarding & Grooming',
    intentType: 'service',
    strictFilterRe: /\b(dog(?:gy|gie)?\s*(?:daycare|board\w*|groom\w*|hotel|park|walk)|pet\s*(?:daycare|board\w*|groom\w*|hotel|resort|spa)|kennel|cattery)\b/i,
    rejectRe: /\b(kids?\s*daycare|childcare|preschool|veterinary\s*surgeon\s*only|restaurant|hotel\s*only)\b/i,
    synonyms: {
      IN: ['Pet Boarding & Dog Hostels', 'Mobile Pet Grooming & Spa', 'Dog Daycare & Training Centers'],
      US: ['Doggy Daycare & Luxury Pet Resorts', 'Cage-Free Dog Boarding & Kennels', 'Mobile & Salon Dog Grooming'],
      GB: ['Council Licensed Doggy Daycare', 'Dog Boarding Kennels & Catteries', 'Professional Dog Groomers'],
      AU: ['Doggy Daycare & Pet Hotels', 'Boarding Kennels & Catteries', 'Hydrobath & Dog Grooming Salons'],
      AE: ['Air-Conditioned Pet Boarding Hotels', 'Dog Daycare & Mobile Grooming Vans', 'Catteries & Pet Relocation'],
      default: ['Doggy Daycare & Boarding', 'Pet Hotels & Kennels', 'Dog & Cat Grooming Studios']
    }
  },
  {
    key: 'home_builders_renovation',
    patterns: [/\b(custom\s*home\s*builders?|loft\s*conversion\w*|shed\s*builders?|villa\s*renovation\w*|fit[\s-]*out\s*(?:compan(?:y|ies)|contractors?)|home\s*remodel\w*)\b/i],
    categoryFamily: 'construction',
    label: 'Custom Builders, Renovations & Fit-Out Contractors',
    intentType: 'service',
    strictFilterRe: /\b(builder|renovation|remodel|loft\s*conversion|extension|shed|villa|fit[\s-]*out|turnkey|construction|contractor|joinery|carpentry|interior)\b/i,
    rejectRe: /\b(real\s*estate\s*broker\s*only|hardware\s*shop\s*only|furniture\s*shop\s*only|hospital|clinic|lawyer)\b/i,
    synonyms: {
      IN: ['Turnkey Villa & Home Renovation', 'Commercial Office Fit-Out Contractors', 'Home Extensions & Remodeling'],
      US: ['Custom Home Builders', 'Kitchen & Whole-Home Remodelers', 'ADU & Garage Conversion Builders'],
      GB: ['Loft Conversion Specialists', 'House Extension & Renovation Builders', 'Commercial Fit-Out Contractors'],
      AU: ['Custom Home & Shed Builders', 'Patio, Carport & Steel Shed Contractors', 'Home Extensions & Renovations'],
      AE: ['Luxury Villa Renovation Contractors', 'Turnkey Office & Retail Fit-Out Companies', 'Dubai Municipality Approved Builders'],
      default: ['Custom Home Builders', 'Home Renovation & Remodeling', 'Commercial Fit-Out Contractors']
    }
  },
  {
    key: 'food_trucks',
    patterns: [/\b(food\s*trucks?|street\s*food\s*(?:vans?|carts?)|mobile\s*cater\w*)\b/i],
    categoryFamily: 'food_service',
    label: 'Food Trucks & Mobile Kitchens',
    intentType: 'service',
    strictFilterRe: /\b(food\s*truck|street\s*food|mobile\s*kitchen|taco\s*truck|burger\s*van|catering\s*van|food\s*cart)\b/i,
    rejectRe: /\b(truck\s*repair|logistics\s*fleet|cement\s*mixer|tow\s*truck|hospital|plumber)\b/i,
    synonyms: {
      IN: ['Street Food Carts & Mobile Vans', 'Event Food Trucks & Live Counters'],
      US: ['Gourmet Food Trucks & Parks', 'Event & Wedding Food Truck Catering', 'Taco, BBQ & Burger Trucks'],
      GB: ['Mobile Street Food Vans', 'Festival & Wedding Food Trucks', 'Pizza & Burger Catering Vans'],
      AU: ['Food Trucks & Street Eats', 'Corporate Event Food Vans', 'Mobile Coffee & Gelato Carts'],
      AE: ['Gourmet Food Trucks & Parks', 'Last Exit & Beach Food Vans', 'Event Mobile Kitchens'],
      default: ['Food Trucks & Mobile Kitchens', 'Event Street Food Catering']
    }
  },
  {
    key: 'removals_movers',
    patterns: [/\b(removal\s*(?:compan(?:y|ies)|services?)|house\s*removals?|removals?|man\s*(?:and|&)\s*van)\b/i],
    categoryFamily: 'logistics',
    label: 'Removal Companies, Packers & House Movers',
    intentType: 'service',
    strictFilterRe: /\b(removal|mover|packer|relocation|man\s*(?:and|&)\s*van|furniture\s*shift|transport|moving)\b/i,
    rejectRe: /\b(hair\s*removal|laser\s*removal|junk\s*removal\s*only|tattoo\s*removal|dent\s*removal|pest\s*control)\b/i,
    synonyms: {
      IN: ['Packers and Movers', 'Household & Office Relocation', 'Intercity Car & Bike Shifting'],
      US: ['Local & Long-Distance Movers', 'Full-Service Moving Companies', 'Piano & Commercial Movers'],
      GB: ['BAR Registered Removal Companies', 'House & Flat Removals', 'Man and Van Moving Services'],
      AU: ['AFRA Furniture Removalists', 'Interstate & Local Movers', 'Office Relocation Specialists'],
      AE: ['Villa & Apartment Movers and Packers', 'International Relocation Companies', 'Furniture Shifting & Wrapping'],
      default: ['House & Office Removal Companies', 'Movers and Packers', 'Furniture Relocation Services']
    }
  },
  {
    key: 'conveyancing_legal',
    patterns: [/\b(conveyanc\w*(?:\s*(?:solicitors?|lawyers?|services?))?|property\s*(?:transfer|closing)\s*(?:solicitors?|lawyers?))\b/i],
    categoryFamily: 'legal',
    label: 'Conveyancers & Property Settlement Solicitors',
    intentType: 'service',
    strictFilterRe: /\b(conveyanc\w*|property\s*(?:solicitor|lawyer|settlement|transfer|law)|title\s*company|real\s*estate\s*(?:attorney|lawyer|solicitor)|notary)\b/i,
    rejectRe: /\b(belt\s*conveyor|conveyor\s*belt|hospital|clinic|plumber|real\s*estate\s*broker\s*only)\b/i,
    synonyms: {
      IN: ['Property Registration & Title Lawyers', 'RERA & Sale Deed Advocates'],
      US: ['Real Estate Closing Attorneys', 'Title & Escrow Settlement Companies'],
      GB: ['Licensed Conveyancing Solicitors', 'Residential & Leasehold Conveyancers', 'Commercial Property Solicitors'],
      AU: ['Licensed Property Conveyancers', 'PEXA Electronic Settlements', 'Strata & Off-the-Plan Conveyancers'],
      AE: ['DLD Property Conveyancing Lawyers', 'Real Estate Trustee & Legal Advisory'],
      default: ['Property Conveyancers & Solicitors', 'Real Estate Settlement Lawyers']
    }
  },
  {
    key: 'fish_and_chips',
    patterns: [/\b(fish\s*(?:and|&|n|'?n'?)\s*chips?(?:\s*shops?)?|chippy\s*(?:shop|takeaway))\b/i],
    categoryFamily: 'food_retail',
    label: 'Fish & Chip Shops and Seafood Takeaways',
    intentType: 'store',
    strictFilterRe: /\b(fish\s*(?:and|&|n)\s*chip|chippy|seafood\s*takeaway|fryer|cod\s*and\s*chips|fishery\s*takeaway)\b/i,
    rejectRe: /\b(pet\s*fish|aquarium|casino\s*chips|microchip|electronics|hospital)\b/i,
    synonyms: {
      GB: ['Traditional Fish & Chip Shops', 'Coastal Chippies & Takeaways', 'Gluten-Free Fish & Chips'],
      AU: ['Suburban Fish & Chip Shops', 'Seafood & Burger Takeaways'],
      default: ['Fish & Chip Shops', 'Seafood Takeaway Counters']
    }
  },
  {
    key: 'scaffolding_contractors',
    patterns: [/\b(scaffolding\s*(?:hire|contractors?|services?|compan(?:y|ies))?|scaffolders?)\b/i],
    categoryFamily: 'construction',
    label: 'Scaffolding Hire & Commercial Scaffolders',
    intentType: 'service',
    strictFilterRe: /\b(scaffold\w*|access\s*tower|shoring|formwork|staging\s*hire)\b/i,
    rejectRe: /\b(hospital|clinic|salon|lawyer|restaurant)\b/i,
    synonyms: {
      IN: ['Scaffolding & Centering Rental', 'MS Cuplock & Pipe Scaffolding'],
      US: ['Commercial Scaffolding Rental & Erection', 'Industrial Access & Shoring'],
      GB: ['CISRS Registered Scaffolders', 'Domestic & Commercial Scaffolding Hire', 'Temporary Roof & Tower Scaffolds'],
      AU: ['Licensed Scaffolding Hire & Erection', 'Residential & Commercial Scaffolds', 'Mobile Aluminium Towers'],
      AE: ['Altrad & Industrial Scaffolding Hire', 'High-Rise Access & Formwork'],
      default: ['Scaffolding Hire & Contractors', 'Commercial Access Scaffolding']
    }
  },
  {
    key: 'glazing_windows',
    patterns: [/\b(double\s*glaz\w*(?:\s*windows?)?|upvc\s*windows?|glaziers?|emergency\s*glass\s*repair\w*|window\s*replacement\w*)\b/i],
    categoryFamily: 'construction',
    label: 'Double Glazing, UPVC Windows & Glaziers',
    intentType: 'service',
    strictFilterRe: /\b(glaz(?:ing|ier|ed)|double\s*glaz|upvc\s*window|window\s*repair|glass\s*repair|window\s*install|fenestration|toughened\s*glass|aluminium\s*window)\b/i,
    rejectRe: /\b(car\s*windscreen\s*only|spectacle|eyeglass|optician|hospital|bakery\s*glaze)\b/i,
    synonyms: {
      IN: ['UPVC Windows & Toughened Glass Works', 'Aluminium Doors & Structural Glazing'],
      US: ['Emergency Glass & Window Replacement', 'Double-Pane Insulated Window Installers'],
      GB: ['FENSA Double Glazing Windows', '24/7 Emergency Glaziers', 'UPVC, Sash & Composite Door Fitters'],
      AU: ['24/7 Emergency Glass & Glaziers', 'Aluminium & Double-Glazed Windows', 'Shower Screen & Pool Glass'],
      AE: ['Curtain Wall & Structural Glazing', 'Aluminium & UPVC Thermal Windows', 'Glass Partition Contractors'],
      default: ['Double Glazing & UPVC Windows', 'Emergency Glaziers & Glass Repair']
    }
  },
  {
    key: 'flooring_carpet_fitters',
    patterns: [/\b(carpet\s*fitters?|carpet\s*laying|flooring\s*(?:installers?|fitters?|contractors?)|laminate\s*fitters?|hardwood\s*flooring\s*install\w*)\b/i],
    categoryFamily: 'construction',
    label: 'Carpet Fitters & Flooring Installers',
    intentType: 'service',
    strictFilterRe: /\b(carpet\s*(?:fitter|laying|install|service)|flooring|laminate|vinyl\s*plank|parquet|hardwood\s*floor|wooden\s*floor|epoxy\s*floor)\b/i,
    rejectRe: /\b(dry\s*cleaner|carpet\s*shampoo\s*only|hospital|clinic|lawyer|salon)\b/i,
    synonyms: {
      IN: ['Wooden & Vinyl Flooring Contractors', 'Wall-to-Wall Carpet Installers', 'Epoxy & Industrial Flooring'],
      US: ['Carpet & Hardwood Flooring Installers', 'Luxury Vinyl Plank (LVP) Contractors', 'Commercial Flooring Contractors'],
      GB: ['Professional Carpet Fitters', 'LVT, Karndean & Laminate Fitters', 'Hardwood & Stair Runner Installers'],
      AU: ['Carpet Layers & Flooring Installers', 'Hybrid, Timber & Vinyl Flooring', 'Commercial Floor Prep Contractors'],
      AE: ['Parkay, Wood & Carpet Installers', 'Commercial Carpet Tiles & Epoxy Flooring'],
      default: ['Carpet Fitters & Layers', 'Wood & Laminate Flooring Installers']
    }
  },
  {
    key: 'locksmith_services',
    patterns: [/\b((?:emergency\s*|auto\s*|mobile\s*)?locksmiths?|key\s*duplication|key\s*cutters?)\b/i],
    categoryFamily: 'locksmith',
    label: '24/7 Emergency Locksmiths & Key Cutting',
    intentType: 'service',
    strictFilterRe: /\b(locksmith|key\s*(?:mak|cut|duplicat|program)|safe\s*open|smart\s*lock|lock\s*repair|master\s*key|lockout)\b/i,
    rejectRe: /\b(hair\s*locks|dreadlocks|hospital|clinic|salon|lawyer)\b/i,
    synonyms: {
      IN: ['24/7 Emergency Key Makers & Locksmiths', 'Car Transponder Key & Smart Lock Installers'],
      US: ['24/7 Mobile Emergency Locksmiths', 'Automotive Transponder & Key Fob Experts', 'Commercial Access Control & Rekeying'],
      GB: ['MLA Approved 24/7 Locksmiths', 'UPVC Door Lock & Burglary Repairs', 'Auto Key Cutting & Programming'],
      AU: ['MLAA Master Locksmiths 24/7', 'Automotive Smart Key Specialists', 'Restricted Master Key Systems'],
      AE: ['24/7 Emergency Locksmith Dubai', 'Digital Smart Door Locks & Safe Opening', 'Car Key Programming'],
      default: ['24/7 Emergency Locksmiths', 'Auto & Residential Key Cutting']
    }
  },
  {
    key: 'chimney_sweeps',
    patterns: [/\b(chimney\s*sweeps?|chimney\s*clean\w*|flue\s*clean\w*)\b/i],
    categoryFamily: 'home_maintenance',
    label: 'Chimney Sweeps & Flue Cleaning',
    intentType: 'service',
    strictFilterRe: /\b(chimney|sweep|flue|wood\s*burner|stove\s*install|hetas|fireplace|kitchen\s*hood\s*chimney)\b/i,
    rejectRe: /\b(chimney\s*cake|bakery|hospital|clinic|lawyer|salon)\b/i,
    synonyms: {
      IN: ['Modular Kitchen Chimney Cleaning & Repair', 'Commercial Kitchen Exhaust Cleaning'],
      US: ['CSIA Certified Chimney Sweeps', 'Fireplace & Flue Inspection', 'Masonry Chimney Crown Repair'],
      GB: ['HETAS & NACS Chimney Sweeps', 'Wood Burner & Open Fire Flue Cleaning', 'Smoke Test & Birds Nest Removal'],
      AU: ['Wood Heater & Chimney Sweeps', 'Flue Cleaning & Cowl Installation'],
      AE: ['Commercial Kitchen Hood & Duct Sweeps', 'Villa Chimney & Exhaust Cleaning'],
      default: ['Certified Chimney Sweeps', 'Fireplace & Flue Cleaning']
    }
  },
  {
    key: 'funeral_directors',
    patterns: [/\b(funeral\s*(?:directors?|homes?|services?|parlou?rs?)|undertakers?|crematoriums?)\b/i],
    categoryFamily: 'essential_services',
    label: 'Funeral Directors & Memorial Services',
    intentType: 'service',
    strictFilterRe: /\b(funeral|undertaker|cremat\w*|mortuary|burial|memorial|monument|hearse|repatriation)\b/i,
    rejectRe: /\b(event\s*dj|party\s*planner|florist\s*only|hospital|restaurant)\b/i,
    synonyms: {
      IN: ['Freezer Box, Hearse Van & Antim Sanskar', 'Cremation & Repatriation Services'],
      US: ['Full-Service Funeral Homes', 'Cremation & Memorial Chapels', 'Pre-Need Funeral Planning'],
      GB: ['Independent & NAFD Funeral Directors', 'Traditional Burials & Direct Cremations', 'Repatriation Specialists'],
      AU: ['AFDA Funeral Directors', 'Direct Cremations & Memorial Chapels', 'Pre-Paid Funeral Services'],
      AE: ['Expat Repatriation & Mortuary Services', 'Cemetery & Funeral Assistance'],
      default: ['Funeral Directors & Homes', 'Cremation & Memorial Services']
    }
  },
  {
    key: 'bottle_shop_liquor',
    patterns: [/\b(bottle\s*shops?|off[\s-]*licen[cs]es?|liquor\s*stores?|wine\s*shops?|beer\s*stores?)\b/i],
    categoryFamily: 'retail_beverage',
    label: 'Bottle Shops, Off-Licences & Wine Merchants',
    intentType: 'store',
    strictFilterRe: /\b(bottle\s*shop|off[\s-]*licen[cs]e|liquor|wine\s*(?:shop|store|cellar|merchant)|craft\s*beer|spirits|bws|dan\s*murphy|liquorland|majestic)\b/i,
    rejectRe: /\b(hospital|clinic|school|daycare|hardware|auto\s*repair|plumber)\b/i,
    synonyms: {
      IN: ['Licensed Wine Shops & Liquor Marts', 'Premium Spirit Boutiques'],
      US: ['Fine Wine & Spirits Stores', 'Craft Beer & Liquor Outlets'],
      GB: ['Local Off-Licences & Bottle Shops', 'Independent Wine & Craft Beer Merchants'],
      AU: ['Bottle Shops & Drive-Thru Cellars', 'Boutique Wine & Craft Beer Retailers'],
      AE: ['Licensed MMI & African+Eastern Stores', 'Duty-Free Cellars (RAK & Emirates)'],
      default: ['Bottle Shops & Off-Licences', 'Wine, Beer & Liquor Stores']
    }
  },
  {
    key: 'driving_schools',
    patterns: [/\b(driving\s*(?:instructors?|schools?|lessons?)|motor\s*driving\s*schools?|learner\s*driver\s*train\w*)\b/i],
    categoryFamily: 'non_k12_training',
    label: 'Driving Schools & Certified Driving Instructors',
    intentType: 'service',
    strictFilterRe: /\b(driving\s*(?:school|instructor|lesson|academy|institute|centre|center)|motor\s*training|rto\s*licen|learners?\s*driver|automatic\s*lessons|hgv\s*training)\b/i,
    rejectRe: /\b(high\s*school|primary\s*school|play\s*school|car\s*dealership\s*only|auto\s*repair|hospital)\b/i,
    synonyms: {
      IN: ['Motor Driving Schools & RTO Assistance', 'Two & Four Wheeler Driving Instructors'],
      US: ['DMV Certified Driving Schools', 'Behind-the-Wheel Teen & Adult Lessons'],
      GB: ['DVSA Approved Driving Instructors (ADI)', 'Intensive & Automatic Driving Schools'],
      AU: ['Keys2Drive & Accredited Driving Instructors', 'Logbook & Hazard Test Coaching'],
      AE: ['RTA Approved Driving Institutes (EDI / Galadari)', 'VIP Automatic & Manual Driving Courses'],
      default: ['Certified Driving Instructors', 'Car & Motorcycle Driving Schools']
    }
  },
  {
    key: 'carpentry_joinery',
    patterns: [/\b(chipp(?:y|ie|ies)|carpenters?|carpentry|joiners?|joinery|cabinet\s*makers?)\b/i],
    categoryFamily: 'construction',
    label: 'Carpenters, Joiners & Cabinet Makers',
    intentType: 'service',
    strictFilterRe: /\b(carpenter|carpentry|chippie|joiner|joinery|cabinet\s*mak|woodwork|bespoke\s*kitchen|wardrobe\s*mak|decking|timber\s*frame|furniture\s*repair)\b/i,
    rejectRe: /\b(fish\s*and\s*chip|chippy\s*takeaway|hospital|clinic|lawyer|salon|supermarket)\b/i,
    synonyms: {
      IN: ['Residential Carpenters & Woodworkers', 'Custom Wardrobe & Kitchen Carpenters', 'Teak Door & Window Frame Makers'],
      US: ['Finish Carpenters & Cabinet Makers', 'Framing & Custom Trim Carpenters', 'Deck & Pergola Woodworkers'],
      GB: ['Carpenters & Architectural Joiners', 'Bespoke Fitted Wardrobes & Staircases', 'First & Second Fix Chippies'],
      AU: ['Licensed Chippies & Carpenters', 'Decking, Pergola & Timber Framing', 'Custom Cabinet Makers & Joiners'],
      AE: ['Custom Joinery & Fit-Out Carpenters', 'Bespoke Door, Majlis & Woodwork Factories'],
      default: ['Carpenters & Joiners', 'Custom Cabinet Makers & Woodwork']
    }
  },
  {
    key: 'ndis_disability_care',
    patterns: [/\b(ndis\s*(?:providers?|services?|support|plan\s*manag\w*)|disability\s*(?:support|care)\s*(?:providers?|services?))\b/i],
    categoryFamily: 'community_care',
    label: 'NDIS Registered Providers & Disability Support',
    intentType: 'service',
    strictFilterRe: /\b(ndis|disability|support\s*coordination|plan\s*management|supported\s*independent|sil\b|care\s*provider|allied\s*health|aged\s*care|home\s*care)\b/i,
    rejectRe: /\b(hardware|supermarket|restaurant|auto\s*repair|plumber)\b/i,
    synonyms: {
      AU: ['Registered NDIS Support Providers', 'NDIS Plan Managers & Support Coordinators', 'SIL Housing & Community Nursing Care'],
      GB: ['Domiciliary & Supported Living Providers', 'Social Care & Disability Agencies'],
      US: ['Home Health & Disability Care Agencies', 'Supported Living Providers'],
      default: ['Disability Support & Care Providers', 'Supported Living & Home Care']
    }
  },
  {
    key: 'strata_hoa_management',
    patterns: [/\b(strata\s*(?:management|managers?|services?)|body\s*corporate\s*manag\w*|owners?\s*corporation\s*manag\w*|hoa\s*management)\b/i],
    categoryFamily: 'property_management',
    label: 'Strata Managers, Body Corporate & HOA Management',
    intentType: 'service',
    strictFilterRe: /\b(strata|body\s*corporate|owners?\s*corporation|hoa\b|homeowners?\s*association|community\s*management|oa\s*management|mollak|building\s*management)\b/i,
    rejectRe: /\b(hospital|clinic|restaurant|salon|plumber\s*only)\b/i,
    synonyms: {
      IN: ['RWA & Apartment Facility Management', 'Commercial Complex Owners Association'],
      US: ['HOA & Condo Association Management', 'Community Property Managers'],
      GB: ['Block & Estate Management Companies', 'Leasehold Managing Agents'],
      AU: ['Licensed Strata & Owners Corp Managers', 'Body Corporate Management Specialists'],
      AE: ['RERA Mollak Owners Association Management', 'Strata & Tower Facilities Management'],
      default: ['Strata & Body Corporate Managers', 'HOA & Block Management']
    }
  },
  {
    key: 'pool_fencing_contractors',
    patterns: [/\b(pool\s*fenc\w*|frameless\s*glass\s*pool\s*fenc\w*|pool\s*barrier\s*inspect\w*)\b/i],
    categoryFamily: 'construction',
    label: 'Pool Fencing & Glass Balustrade Installers',
    intentType: 'service',
    strictFilterRe: /\b(pool\s*fenc|glass\s*fenc|balustrade|fencing\s*contractor|pool\s*safety|barrier\s*certifier|colourbond|aluminium\s*fenc)\b/i,
    rejectRe: /\b(pool\s*cleaning\s*only|snooker|billiard|hospital|clinic|lawyer)\b/i,
    synonyms: {
      IN: ['Glass Railings & Balcony Balustrades', 'Swimming Pool Safety Fencing'],
      US: ['Mesh & Glass Pool Safety Fences', 'Aluminum & Vinyl Pool Fence Contractors'],
      GB: ['Glass Balustrades & Garden Fencing', 'Architectural Glass Pool Barriers'],
      AU: ['Frameless Glass Pool Fencing', 'Aluminium Slat & Pool Compliance Inspectors'],
      AE: ['Frameless Glass Pool Barriers & Railings', 'Villa Perimeter Fencing'],
      default: ['Pool Fencing Contractors', 'Frameless Glass Pool Barriers']
    }
  },
  {
    key: 'tree_arborists',
    patterns: [/\b(arborists?|tree\s*(?:lopping|loppers?|surgeons?|removal|pruning|services?)|stump\s*grinding)\b/i],
    categoryFamily: 'landscaping',
    label: 'Arborists, Tree Lopping & Stump Removal',
    intentType: 'service',
    strictFilterRe: /\b(arborist|tree\s*(?:lop|surg|remov|prun|trim|service|care|cut|fell)|stump\s*grind|palm\s*clean|mulch)\b/i,
    rejectRe: /\b(christmas\s*tree\s*shop|nursery\s*plants\s*only|furniture|saw\s*mill|hospital|clinic)\b/i,
    synonyms: {
      IN: ['Commercial Tree Cutting & Pruning Contractors', 'Horticulture & Land Clearing'],
      US: ['ISA Certified Arborists & Tree Removal', 'Emergency Storm Tree Care & Stump Grinding'],
      GB: ['NPTC Qualified Tree Surgeons & Arborists', 'Crown Reduction, Felling & Hedge Cutting'],
      AU: ['AQF Level 3/5 Arborists & Tree Lopping', 'Palm Cleaning, Stump Grinding & Council Reports'],
      AE: ['Date Palm Trimming & Villa Arborists', 'Commercial Landscape Tree Care'],
      default: ['Certified Arborists & Tree Surgeons', 'Tree Removal & Stump Grinding']
    }
  },
  {
    key: 'caravan_rv_dealers',
    patterns: [/\b(caravan\s*(?:dealers?|sales?|yards?|cent(?:er|re)s?)|rv\s*(?:dealers?|sales?)|campervan\s*dealers?|motorhome\s*dealers?)\b/i],
    categoryFamily: 'automotive_retail',
    label: 'Caravan, RV & Motorhome Dealerships',
    intentType: 'store',
    strictFilterRe: /\b(caravan|camper\s*trailer|campervan|motorhome|\brv\b|jayco|fifth\s*wheeler|pop[\s-]*top|tourer)\b/i,
    rejectRe: /\b(caravan\s*park\s*only|holiday\s*park\s*accommodation|hospital|clinic|plumber|salon)\b/i,
    synonyms: {
      US: ['New & Used RV Dealerships', 'Class A/C Motorhome & Travel Trailer Sales'],
      GB: ['Touring Caravan & Motorhome Dealerships', 'Static Caravan & Campervan Sales'],
      AU: ['Off-Road Caravan & Camper Trailer Yards', 'New & Used Motorhome Dealerships'],
      default: ['Caravan & RV Dealerships', 'Motorhome & Camper Retailers']
    }
  },
  {
    key: 'concreting_paving',
    patterns: [/\b(concrete\s*driveways?|concreters?|driveway\s*(?:paving|concreting|resurfacing)|asphalt\s*(?:paving|driveways?))\b/i],
    categoryFamily: 'construction',
    label: 'Concreters, Driveway Paving & Asphalting',
    intentType: 'service',
    strictFilterRe: /\b(concret\w*|driveway|paving|paver|exposed\s*aggregate|stencil|stamped\s*concrete|asphalt|tarmac|slab|kerbing)\b/i,
    rejectRe: /\b(cement\s*bag\s*shop\s*only|hardware\s*only|hospital|clinic|lawyer|salon)\b/i,
    synonyms: {
      IN: ['Interlocking Paver & Stamp Concrete Contractors', 'RMC & Industrial Flooring Concreters'],
      US: ['Stamped Concrete & Driveway Contractors', 'Residential Asphalt Paving & Sealcoating'],
      GB: ['Block Paving, Resin & Tarmac Driveways', 'Pattern Imprinted Concrete Contractors'],
      AU: ['Exposed Aggregate & Coloured Concreters', 'House Slabs, Crossovers & Resurfacing'],
      AE: ['Interlock Paving, Curbstone & Villa Driveways', 'Stamped & Polished Concrete Contractors'],
      default: ['Concrete Driveway Contractors', 'Residential & Commercial Paving']
    }
  },
  {
    key: 'desert_safari_tours',
    patterns: [/\b(desert\s*safari(?:\s*operators?)?|dune\s*bashing|desert\s*camp\s*tours?)\b/i],
    categoryFamily: 'tourism',
    label: 'Desert Safari Operators & Dune Tours',
    intentType: 'service',
    strictFilterRe: /\b(desert\s*safari|dune|safari|quad\s*bike|camel\s*ride|desert\s*camp|bbq\s*desert|tourism)\b/i,
    rejectRe: /\b(safari\s*software|suit\s*tailor|hospital|clinic|plumber)\b/i,
    synonyms: {
      AE: ['Evening & Overnight Desert Safari Operators', 'VIP Private Hummer & Land Cruiser Dune Safaris', 'Red Dunes Quad Bike & Bedouin Camp Tours'],
      default: ['Desert Safari Tour Operators', 'Adventure Dune & Camp Excursions']
    }
  },
  {
    key: 'yacht_boat_charter',
    patterns: [/\b(yacht\s*(?:charters?|rentals?|hire)|boat\s*(?:charters?|rentals?|hire)|dhow\s*cruise)\b/i],
    categoryFamily: 'marine_tourism',
    label: 'Yacht Charters, Boat Rentals & Dhow Cruises',
    intentType: 'service',
    strictFilterRe: /\b(yacht|charter|boat\s*(?:rent|hire|charter)|catamaran|dhow|marina\s*cruise|superyacht|sailing)\b/i,
    rejectRe: /\b(toy\s*boat|model\s*ship|hospital|clinic|plumber|salon)\b/i,
    synonyms: {
      US: ['Private Yacht & Pontoon Boat Charters', 'Deep Sea Fishing & Sunset Cruises'],
      GB: ['Solent & Thames Boat & Yacht Charters', 'Luxury Crewed Motor Yachts'],
      AU: ['Sydney Harbour & Whitsunday Yacht Charters', 'Party Boat & Catamaran Hire'],
      AE: ['Dubai Marina & Palm Luxury Yacht Charters', 'Dubai Creek & Marina Dhow Dinner Cruises'],
      default: ['Luxury Yacht Charters', 'Private Boat Rentals & Cruises']
    }
  },
  {
    key: 'oud_perfume_stores',
    patterns: [/\b(oud\s*(?:and|&)?\s*perfume\w*|perfume\s*(?:souks?|shops?|stores?|boutiques?|whol\w*|traders?)|attar\s*(?:shops?|stores?)|fragrance\s*(?:stores?|boutiques?|whol\w*))\b/i],
    categoryFamily: 'retail_fragrance',
    label: 'Oud, Attar & Luxury Perfume Houses',
    intentType: 'store',
    strictFilterRe: /\b(oud|oudh|bakhoor|perfum\w*|fragrance|attar|agarwood|scent|cologn\w*|parfum)\b/i,
    rejectRe: /\b(car\s*freshener\s*only|hospital|clinic|plumber|hardware)\b/i,
    synonyms: {
      IN: ['Attar, Kannauj Oils & Perfume Boutiques', 'Luxury Fragrance & Oud Retailers'],
      US: ['Luxury Fragrance & Niche Perfume Boutiques', 'Wholesale Perfume & Cologne Distributors'],
      GB: ['Niche Oud & Luxury Perfumeries', 'Designer Fragrance Houses'],
      AU: ['Artisan Oud & Perfume Boutiques', 'Luxury Fragrance Stores'],
      AE: ['Deira Perfume Souk & Emirati Oud Houses', 'Bakhoor, Dehn Al Oud & Luxury Attar Boutiques', 'GCC Perfume Wholesale & Export Traders'],
      default: ['Oud, Attar & Perfume Stores', 'Luxury Fragrance Boutiques']
    }
  },
  {
    key: 'car_rentals',
    patterns: [/\b(rent[\s-]*a[\s-]*car|cars?\s*(?:on|for)\s*rent|car\s*(?:rentals?|hire)|self[\s-]*drive\s*cars?|luxury\s*car\s*hire)\b/i],
    categoryFamily: 'automotive_rental',
    label: 'Car Rentals, Self-Drive & Fleet Hire',
    intentType: 'service',
    strictFilterRe: /\b(rent[\s-]*a[\s-]*car|car\s*rent|car\s*hire|vehicle\s*hire|self[\s-]*drive|fleet\s*leas|hertz|avis|sixt|enterprise|europcar|dollar|thrifty)\b/i,
    rejectRe: /\b(car\s*wash\s*only|car\s*repair\s*only|driving\s*school|hospital|clinic|plumber)\b/i,
    synonyms: {
      IN: ['Self-Drive Car Rentals & Zoomcar Hubs', 'Outstation Chauffeur & Luxury Wedding Cars'],
      US: ['Daily & Weekly Car Rental Branches', 'Airport & Exotic SUV Rentals'],
      GB: ['Car & Van Hire Agencies', 'Weekend & Airport Car Rentals'],
      AU: ['Car, Ute & Van Rental Branches', 'Airport & Long-Term Car Hire'],
      AE: ['Monthly & No-Deposit Rent a Car Dubai', 'Supercars, Luxury SUV & Sedan Rentals'],
      default: ['Car Rental Agencies', 'Self-Drive & Chauffeur Car Hire']
    }
  },
  {
    key: 'maids_domestic_agency',
    patterns: [/\b(maids?\s*(?:services?|agenc(?:y|ies))|housemaid\w*|domestic\s*helper\w*|nann(?:y|ies)\s*(?:agenc(?:y|ies)|services?))\b/i],
    categoryFamily: 'domestic_staffing',
    label: 'Maids Services, Nannies & Domestic Staffing',
    intentType: 'service',
    strictFilterRe: /\b(maid|housemaid|nanny|babysitt|domestic|housekeep|tadbeer|helper|aaya|caretaker|cleaning\s*lady|full[\s-]*time\s*maid)\b/i,
    rejectRe: /\b(bridesmaid\s*dress|bridal\s*boutique|hospital|plumber|auto\s*repair)\b/i,
    synonyms: {
      IN: ['24-Hour Verified Maids & Japa Care', 'Cook, Nanny & Domestic Helper Bureaus'],
      US: ['Bonded Maid & Housecleaning Services', 'Licensed Nanny & Au Pair Placement'],
      GB: ['Domestic Housekeeping & Nanny Agencies', 'Daily Home Help & Maternity Nurses'],
      AU: ['Home Cleaning & Nanny Agencies', 'NDIS & Senior Domestic Support'],
      AE: ['MOHRE & Tadbeer Licensed Maids Agencies', 'Part-Time Hourly Cleaning Maids & Live-In Nannies'],
      default: ['Maids & Domestic Helper Agencies', 'Nanny & Home Housekeeping Services']
    }
  }
];

module.exports = { TRENDING_5_COUNTRY_NICHES };
