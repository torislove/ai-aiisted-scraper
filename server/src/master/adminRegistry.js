'use strict';

/**
 * server/src/master/adminRegistry.js
 * Authoritative 11-Sovereign-Country Administrative Hierarchy Registry (States/Regions & Districts/Counties)
 * for Master Fleet ONLY. Client city zones remain untouched in server/src/geo/.
 */

const COUNTRY_ADMIN_LABELS = {
  IN: {
    level1: 'State / UT',
    level2: 'District',
    level3: 'Mandal / Taluk & Town',
    level4: 'Village / Gram Panchayat / Locality',
    stageNames: {
      hqWards: 'HQ Urban Wards',
      towns: 'Towns / Municipalities',
      mandals: 'Mandals / Taluks',
      villages: 'Villages / Localities'
    },
    scopeText: 'State / UT · District',
    exampleLevel1: 'Andhra Pradesh',
    exampleLevel2: 'Guntur District',
    districtSuffixRe: /\b(district|dist\.?|zilla)\b/i
  },
  US: {
    level1: 'State',
    level2: 'County / Parish / Borough',
    level3: 'Township / City / CDP',
    level4: 'Neighbourhood / Unincorporated Place',
    stageNames: {
      hqWards: 'County Seat Wards',
      towns: 'Cities / Towns',
      mandals: 'Townships / Boroughs / CDPs',
      villages: 'Villages / Neighbourhoods'
    },
    scopeText: 'State · County / Parish',
    exampleLevel1: 'Texas',
    exampleLevel2: 'Harris County',
    districtSuffixRe: /\b(county|parish|borough)\b/i
  },
  GB: {
    level1: 'Nation / Region',
    level2: 'County / Metro Borough / Unitary Authority',
    level3: 'Borough / Market Town / Parish',
    level4: 'Village / Hamlet / Estate',
    stageNames: {
      hqWards: 'HQ Wards',
      towns: 'Towns / Market Towns',
      mandals: 'Boroughs / Civil Parishes',
      villages: 'Villages / Hamlets / Estates'
    },
    scopeText: 'Nation · County / Metro Borough',
    exampleLevel1: 'England',
    exampleLevel2: 'Greater Manchester',
    districtSuffixRe: /\b(county|shire|borough|greater\s+\w+|unitary)\b/i
  },
  AU: {
    level1: 'State / Territory',
    level2: 'Region / LGA / Shire',
    level3: 'Suburb / Town / Shire',
    level4: 'Rural Locality / Neighbourhood',
    stageNames: {
      hqWards: 'CBD / HQ Suburbs',
      towns: 'Regional Towns',
      mandals: 'Suburbs / Shires',
      villages: 'Localities / Estates'
    },
    scopeText: 'State / Territory · Region / LGA',
    exampleLevel1: 'New South Wales',
    exampleLevel2: 'Greater Sydney',
    districtSuffixRe: /\b(shire|lga|region|council|city\s+of|greater\s+\w+)\b/i
  },
  AE: {
    level1: 'Emirate',
    level2: 'Emirate / Administrative Region',
    level3: 'Sector / Town / Community',
    level4: 'Sub-community / Village / Free Zone',
    stageNames: {
      hqWards: 'HQ Sectors',
      towns: 'Major Communities',
      mandals: 'Districts / Sectors',
      villages: 'Sub-communities / Villages'
    },
    scopeText: 'Emirate · Administrative Region',
    exampleLevel1: 'Dubai',
    exampleLevel2: 'Abu Dhabi Region',
    districtSuffixRe: /\b(emirate|region|municipality)\b/i
  },
  CA: {
    level1: 'Province / Territory',
    level2: 'Regional Municipality / Metro',
    level3: 'Borough / Neighbourhood / Town',
    level4: 'Village / Hamlet / Community',
    stageNames: {
      hqWards: 'HQ Wards',
      towns: 'Towns / Cities',
      mandals: 'Boroughs / Townships',
      villages: 'Villages / Communities'
    },
    scopeText: 'Province · Regional Municipality',
    exampleLevel1: 'Ontario',
    exampleLevel2: 'Greater Toronto Area',
    districtSuffixRe: /\b(region|municipality|county|metro|district|division)\b/i
  },
  DE: {
    level1: 'Bundesland',
    level2: 'Landkreis / Bezirk',
    level3: 'Stadtteil / Ortsteil / Gemeinde',
    level4: 'Dorf / Ortsteil / Siedlung',
    stageNames: {
      hqWards: 'Zentrum / Stadtteile',
      towns: 'Städte / Gemeinden',
      mandals: 'Bezirke / Ämter',
      villages: 'Dörfer / Ortsteile'
    },
    scopeText: 'Bundesland · Landkreis / Bezirk',
    exampleLevel1: 'Bavaria',
    exampleLevel2: 'Munich Region',
    districtSuffixRe: /\b(bezirk|landkreis|kreis|region)\b/i
  },
  FR: {
    level1: 'Région',
    level2: 'Département / Métropole',
    level3: 'Arrondissement / Commune',
    level4: 'Village / Hameau / Quartier',
    stageNames: {
      hqWards: 'Quartiers Centraux',
      towns: 'Villes / Communes',
      mandals: 'Cantons / Arrondissements',
      villages: 'Villages / Hameaux'
    },
    scopeText: 'Région · Département / Métropole',
    exampleLevel1: 'Île-de-France',
    exampleLevel2: 'Paris',
    districtSuffixRe: /\b(département|departement|métropole|metropole|arrondissement)\b/i
  },
  IE: {
    level1: 'Province',
    level2: 'County / City Council',
    level3: 'Town / Electoral Area / Suburb',
    level4: 'Village / Townland',
    stageNames: {
      hqWards: 'HQ Electoral Areas',
      towns: 'Towns',
      mandals: 'Baronies / Suburbs',
      villages: 'Villages / Townlands'
    },
    scopeText: 'Province · County',
    exampleLevel1: 'Leinster',
    exampleLevel2: 'County Dublin',
    districtSuffixRe: /\b(county|city|borough)\b/i
  },
  NZ: {
    level1: 'Region',
    level2: 'Territorial Authority / District',
    level3: 'Suburb / Town / Ward',
    level4: 'Rural Locality / Settlement',
    stageNames: {
      hqWards: 'HQ Wards',
      towns: 'Towns',
      mandals: 'Wards / Suburbs',
      villages: 'Localities / Settlements'
    },
    scopeText: 'Region · District / Authority',
    exampleLevel1: 'Auckland Region',
    exampleLevel2: 'Auckland',
    districtSuffixRe: /\b(region|district|city)\b/i
  },
  SG: {
    level1: 'Region',
    level2: 'Planning Area / CDC',
    level3: 'Subzone / Estate / Town',
    level4: 'Precinct / Neighbourhood',
    stageNames: {
      hqWards: 'Central Subzones',
      towns: 'New Towns',
      mandals: 'Planning Areas / Estates',
      villages: 'Precincts / Neighbourhoods'
    },
    scopeText: 'Region · Planning Area',
    exampleLevel1: 'Singapore',
    exampleLevel2: 'Central Singapore',
    districtSuffixRe: /\b(region|district|area|cdc)\b/i
  }
};

const MASTER_ADMIN_PACK = {
  IN: {
    states: [
      { name: 'Andhra Pradesh', aliases: ['ap', 'andhra'], capitalDistrict: 'NTR District', districts: ['Guntur District', 'NTR District', 'Krishna District', 'Visakhapatnam District', 'Tirupati District', 'Chittoor District', 'East Godavari District', 'West Godavari District', 'Prakasam District', 'Nellore District', 'Kurnool District', 'Anantapur District', 'Kadapa District', 'Palnadu District', 'Bapatla District', 'Srikakulam District', 'Vizianagaram District', 'Eluru District', 'Kakinada District'] },
      { name: 'Telangana', aliases: ['ts', 'tg'], capitalDistrict: 'Hyderabad District', districts: ['Hyderabad District', 'Rangareddy District', 'Medchal-Malkajgiri District', 'Sangareddy District', 'Warangal District', 'Hanamkonda District', 'Nizamabad District', 'Karimnagar District', 'Khammam District', 'Nalgonda District', 'Mahabubnagar District', 'Suryapet District', 'Siddipet District'] },
      { name: 'Maharashtra', aliases: ['mh'], capitalDistrict: 'Mumbai Suburban District', districts: ['Mumbai Suburban District', 'Mumbai City District', 'Pune District', 'Thane District', 'Nagpur District', 'Nashik District', 'Chhatrapati Sambhajinagar District', 'Kolhapur District', 'Solapur District', 'Raigad District'] },
      { name: 'Karnataka', aliases: ['ka'], capitalDistrict: 'Bengaluru Urban District', districts: ['Bengaluru Urban District', 'Bengaluru Rural District', 'Mysuru District', 'Dakshina Kannada District', 'Hubballi-Dharwad District', 'Belagavi District', 'Kalaburagi District', 'Udupi District'] },
      { name: 'Tamil Nadu', aliases: ['tn'], capitalDistrict: 'Chennai District', districts: ['Chennai District', 'Coimbatore District', 'Madurai District', 'Tiruchirappalli District', 'Salem District', 'Chengalpattu District', 'Vellore District', 'Tirunelveli District'] },
      { name: 'Delhi', aliases: ['ncr', 'new delhi'], capitalDistrict: 'Central Delhi District', districts: ['Central Delhi District', 'South Delhi District', 'New Delhi District', 'North Delhi District', 'East Delhi District', 'West Delhi District'] },
      { name: 'Gujarat', aliases: ['gj'], capitalDistrict: 'Ahmedabad District', districts: ['Ahmedabad District', 'Surat District', 'Vadodara District', 'Rajkot District', 'Gandhinagar District'] },
      { name: 'Rajasthan', aliases: ['rj'], capitalDistrict: 'Jaipur District', districts: ['Jaipur District', 'Jodhpur District', 'Udaipur District', 'Kota District', 'Ajmer District'] },
      { name: 'Uttar Pradesh', aliases: ['up'], capitalDistrict: 'Lucknow District', districts: ['Lucknow District', 'Gautam Buddha Nagar District', 'Ghaziabad District', 'Kanpur Nagar District', 'Varanasi District', 'Agra District', 'Prayagraj District'] },
      { name: 'West Bengal', aliases: ['wb'], capitalDistrict: 'Kolkata District', districts: ['Kolkata District', 'North 24 Parganas District', 'South 24 Parganas District', 'Howrah District', 'Darjeeling District'] },
      { name: 'Kerala', aliases: ['kl'], capitalDistrict: 'Ernakulam District', districts: ['Ernakulam District', 'Thiruvananthapuram District', 'Kozhikode District', 'Thrissur District', 'Kottayam District'] }
    ],
    districts: {
      'guntur district': {
        state: 'Andhra Pradesh', hq: 'Guntur', center: { lat: 16.3067, lng: 80.4365 },
        towns: ['Tenali', 'Mangalagiri', 'Ponnur', 'Tadepalle'],
        mandals: ['Guntur East', 'Guntur West', 'Prathipadu', 'Phirangipuram', 'Tadikonda', 'Medikonduru', 'Pedakakani', 'Chebrolu', 'Vatticherukuru', 'Duggirala', 'Kollipara', 'Tsundur', 'Thullur', 'Kakumanu', 'Pedanandipadu']
      },
      'palnadu district': {
        state: 'Andhra Pradesh', hq: 'Narasaraopet', center: { lat: 16.2360, lng: 80.0490 },
        towns: ['Narasaraopet', 'Chilakaluripet', 'Sattenapalle', 'Piduguralla', 'Macherla', 'Vinukonda', 'Dachepalli', 'Gurazala'],
        mandals: ['Chilakaluripet', 'Edlapadu', 'Nadendla', 'Narasaraopet', 'Rompicherla', 'Nekarikallu', 'Sattenapalle', 'Rajupalem', 'Muppalla', 'Amaravathi', 'Krosuru', 'Pedakurapadu', 'Atchampet', 'Bellamkonda', 'Piduguralla', 'Gurazala', 'Dachepalli', 'Macherla', 'Rentachintala', 'Durgi', 'Karempudi', 'Vinukonda', 'Nuzendla', 'Savalyapuram', 'Ipuru', 'Bollapalle', 'Veldurthi']
      },
      'bapatla district': {
        state: 'Andhra Pradesh', hq: 'Bapatla', center: { lat: 15.9044, lng: 80.4675 },
        towns: ['Bapatla', 'Chirala', 'Repalle', 'Addanki', 'Parchur', 'Martur', 'Inkollu'],
        mandals: ['Bapatla', 'Chirala', 'Vetapalem', 'Repalle', 'Nizampatnam', 'Nagaram', 'Cherukupalli', 'Bhattiprolu', 'Vemuru', 'Kolluru', 'Addanki', 'Parchur', 'Martur', 'Inkollu', 'Karamchedu']
      },
      'tirupati district': {
        state: 'Andhra Pradesh', hq: 'Tirupati', center: { lat: 13.6288, lng: 79.4192 },
        towns: ['Tirupati', 'Srikalahasti', 'Gudur', 'Sullurpeta', 'Venkatagiri', 'Puttur'],
        mandals: ['Tirupati Urban', 'Tirupati Rural', 'Chandragiri', 'Renigunta', 'Srikalahasti', 'Gudur', 'Sullurpeta', 'Venkatagiri']
      },
      'kakinada district': {
        state: 'Andhra Pradesh', hq: 'Kakinada', center: { lat: 16.9891, lng: 82.2475 },
        towns: ['Kakinada', 'Samalkot', 'Pithapuram', 'Peddapuram', 'Tuni'],
        mandals: ['Kakinada Urban', 'Kakinada Rural', 'Samalkot', 'Pithapuram', 'Peddapuram', 'Tuni', 'Karapa', 'Gollaprolu']
      },
      'eluru district': {
        state: 'Andhra Pradesh', hq: 'Eluru', center: { lat: 16.7107, lng: 81.0952 },
        towns: ['Eluru', 'Jangareddygudem', 'Nuzvid', 'Chintalapudi'],
        mandals: ['Eluru', 'Denduluru', 'Pedapadu', 'Jangareddygudem', 'Nuzvid', 'Agiripalli', 'Kaikaluru']
      },
      'ntr district': {
        state: 'Andhra Pradesh', hq: 'Vijayawada', center: { lat: 16.5062, lng: 80.6480 },
        towns: ['Ibrahimpatnam', 'Jaggaiahpeta', 'Nandigama', 'Tiruvuru', 'Kondapalli'],
        mandals: ['Vijayawada Central', 'Vijayawada East', 'Vijayawada West', 'Vijayawada North', 'Mylavaram', 'G. Konduru', 'Kanchikacherla', 'Veerullapadu', 'Chandarlapadu', 'Penuganchiprolu', 'Vatsavai', 'A. Konduru', 'Gampalagudem', 'Reddigudem', 'Vissannapeta']
      },
      'krishna district': {
        state: 'Andhra Pradesh', hq: 'Machilipatnam', center: { lat: 16.1875, lng: 81.1389 },
        towns: ['Gudivada', 'Vuyyuru', 'Nuzvid', 'Pedana', 'Avanigadda'],
        mandals: ['Machilipatnam', 'Gudivada', 'Gannavaram', 'Kankipadu', 'Penamaluru', 'Unguturu', 'Pamarru', 'Movva', 'Challapalli', 'Ghantasala', 'Koduru', 'Nagayalanka', 'Bantumilli', 'Kruthivennu']
      },
      'hyderabad district': {
        state: 'Telangana', hq: 'Hyderabad', center: { lat: 17.3850, lng: 78.4867 },
        towns: ['Secunderabad', 'Golconda', 'Charminar'],
        mandals: ['Amberpet', 'Asifnagar', 'Bahadurpura', 'Bandlaguda', 'Charminar', 'Golconda', 'Himayatnagar', 'Khairatabad', 'Maredpally', 'Musheerabad', 'Nampally', 'Saidabad', 'Secunderabad', 'Shaikpet', 'Tirumalagiri', 'Ameerpet']
      },
      'rangareddy district': {
        state: 'Telangana', hq: 'Hyderabad', center: { lat: 17.3000, lng: 78.4000 },
        towns: ['Shamshabad', 'Rajendranagar', 'Shadnagar', 'Ibrahimpatnam', 'Maheshwaram', 'Chevella', 'Serilingampally', 'L. B. Nagar'],
        mandals: ['Serilingampally', 'Rajendranagar', 'Gandipet', 'Shamshabad', 'Maheshwaram', 'Kandukur', 'Hayathnagar', 'Abdullapurmet', 'Saroornagar', 'Balapur', 'Moinabad', 'Shankarpally', 'Chevella', 'Shabad', 'Farooqnagar']
      },
      'visakhapatnam district': {
        state: 'Andhra Pradesh', hq: 'Visakhapatnam', center: { lat: 17.6868, lng: 83.2185 },
        towns: ['Bheemunipatnam', 'Gajuwaka', 'Pendurthi', 'Anakapalle'],
        mandals: ['Visakhapatnam Urban', 'Visakhapatnam Rural', 'Bheemunipatnam', 'Gajuwaka', 'Pendurthi', 'Anandapuram', 'Padmanabham', 'Pedagantyada', 'Seethammadhara', 'Gopalapatnam', 'Maharanipeta']
      },
      'pune district': {
        state: 'Maharashtra', hq: 'Pune', center: { lat: 18.5204, lng: 73.8567 },
        towns: ['Pimpri-Chinchwad', 'Baramati', 'Lonavala', 'Talegaon Dabhade', 'Chakan', 'Shirur', 'Daund', 'Indapur'],
        mandals: ['Pune City', 'Haveli', 'Maval', 'Mulshi', 'Khed', 'Shirur', 'Baramati', 'Junnar', 'Ambegaon', 'Bhor', 'Purandar', 'Indapur', 'Daund', 'Velhe']
      },
      'mumbai suburban district': {
        state: 'Maharashtra', hq: 'Mumbai', center: { lat: 19.1136, lng: 72.8697 },
        towns: ['Andheri', 'Borivali', 'Kurla'],
        mandals: ['Andheri', 'Borivali', 'Kurla']
      },
      'bengaluru urban district': {
        state: 'Karnataka', hq: 'Bengaluru', center: { lat: 12.9716, lng: 77.5946 },
        towns: ['Yelahanka', 'Kengeri', 'Anekal', 'Electronic City', 'Whitefield'],
        mandals: ['Bengaluru North', 'Bengaluru South', 'Bengaluru East', 'Yelahanka', 'Anekal']
      },
      'chennai district': {
        state: 'Tamil Nadu', hq: 'Chennai', center: { lat: 13.0827, lng: 80.2707 },
        towns: ['Ambattur', 'Sholinganallur', 'Tiruvottiyur', 'Alandur', 'Madhavaram'],
        mandals: ['Egmore', 'Mylapore', 'Guindy', 'Adyar', 'Velachery', 'Ambattur', 'Madhavaram', 'Perambur', 'Tondiarpet', 'Sholinganallur', 'Alandur', 'Aminjikarai']
      }
    }
  },
  US: {
    states: [
      { name: 'Texas', aliases: ['tx'], capitalDistrict: 'Travis County', districts: ['Harris County', 'Dallas County', 'Travis County', 'Bexar County', 'Tarrant County', 'Collin County'] },
      { name: 'California', aliases: ['ca'], capitalDistrict: 'Sacramento County', districts: ['Los Angeles County', 'San Diego County', 'Orange County', 'Santa Clara County', 'San Francisco County'] },
      { name: 'New York', aliases: ['ny'], capitalDistrict: 'New York County', districts: ['New York County', 'Kings County', 'Queens County', 'Nassau County', 'Suffolk County'] },
      { name: 'Illinois', aliases: ['il'], capitalDistrict: 'Cook County', districts: ['Cook County', 'DuPage County', 'Lake County'] },
      { name: 'Florida', aliases: ['fl'], capitalDistrict: 'Miami-Dade County', districts: ['Miami-Dade County', 'Broward County', 'Orange County', 'Hillsborough County'] }
    ],
    districts: {
      'harris county': { state: 'Texas', hq: 'Houston', center: { lat: 29.7604, lng: -95.3698 }, towns: ['Pasadena', 'Baytown', 'Katy', 'Spring', 'Humble', 'Cypress', 'Bellaire'], mandals: ['North Houston', 'West Houston', 'Clear Lake', 'Tomball', 'La Porte'] },
      'dallas county': { state: 'Texas', hq: 'Dallas', center: { lat: 32.7767, lng: -96.7970 }, towns: ['Irving', 'Garland', 'Grand Prairie', 'Mesquite', 'Richardson', 'Carrollton'], mandals: ['North Dallas', 'Oak Cliff', 'Farmers Branch', 'DeSoto', 'Duncanville'] },
      'travis county': { state: 'Texas', hq: 'Austin', center: { lat: 30.2672, lng: -97.7431 }, towns: ['Austin', 'Pflugerville', 'Lakeway', 'Manor', 'Bee Cave'], mandals: ['Downtown Austin', 'UT Campus Area', 'North Austin', 'South Austin', 'Westlake Hills'] },
      'bexar county': { state: 'Texas', hq: 'San Antonio', center: { lat: 29.4241, lng: -98.4936 }, towns: ['San Antonio', 'Converse', 'Helotes', 'Universal City', 'Schertz'], mandals: ['Downtown San Antonio', 'UTSA Area', 'Alamo Heights', 'Medical Center', 'Stone Oak'] },
      'tarrant county': { state: 'Texas', hq: 'Fort Worth', center: { lat: 32.7555, lng: -97.3308 }, towns: ['Fort Worth', 'Arlington', 'Mansfield', 'Euless', 'Bedford', 'Grapevine'], mandals: ['TCU Area', 'Downtown Fort Worth', 'North Richland Hills', 'Haltom City'] },
      'collin county': { state: 'Texas', hq: 'Plano', center: { lat: 33.0198, lng: -96.6989 }, towns: ['Plano', 'McKinney', 'Frisco', 'Allen', 'Wylie', 'Prosper'], mandals: ['West Plano', 'East Plano', 'Frisco North', 'McKinney Historic'] },
      'denton county': { state: 'Texas', hq: 'Denton', center: { lat: 33.2148, lng: -97.1331 }, towns: ['Denton', 'Lewisville', 'Flower Mound', 'Highland Village', 'Corinth'], mandals: ['UNT Campus Area', 'TWU Area', 'Lewisville Valley'] },
      'brazos county': { state: 'Texas', hq: 'College Station', center: { lat: 30.6280, lng: -96.3344 }, towns: ['College Station', 'Bryan'], mandals: ['Texas A&M Campus', 'Wolf Pen Creek', 'Northgate', 'Downtown Bryan'] },
      'los angeles county': { state: 'California', hq: 'Los Angeles', center: { lat: 34.0522, lng: -118.2437 }, towns: ['Long Beach', 'Glendale', 'Santa Clarita', 'Pasadena', 'Torrance', 'Burbank', 'Santa Monica'], mandals: ['San Fernando Valley', 'San Gabriel Valley', 'South Bay', 'Westside'] },
      'san diego county': { state: 'California', hq: 'San Diego', center: { lat: 32.7157, lng: -117.1611 }, towns: ['San Diego', 'Chula Vista', 'Oceanside', 'Escondido', 'Carlsbad'], mandals: ['Downtown San Diego', 'La Jolla', 'Mission Valley', 'Pacific Beach'] },
      'orange county': { state: 'California', hq: 'Santa Ana', center: { lat: 33.7455, lng: -117.8677 }, towns: ['Anaheim', 'Irvine', 'Santa Ana', 'Huntington Beach', 'Fullerton'], mandals: ['UCI Campus', 'Anaheim Hills', 'Newport Beach'] }
    }
  },
  GB: {
    states: [
      { name: 'England', aliases: ['uk'], capitalDistrict: 'Greater London', districts: ['Greater London', 'Greater Manchester', 'Kent', 'West Midlands', 'West Yorkshire', 'Surrey'] },
      { name: 'Scotland', aliases: [], capitalDistrict: 'City of Edinburgh', districts: ['City of Edinburgh', 'Glasgow City', 'Aberdeenshire'] }
    ],
    districts: {
      'greater manchester': { state: 'England', hq: 'Manchester', center: { lat: 53.4808, lng: -2.2426 }, towns: ['Salford', 'Bolton', 'Stockport', 'Oldham', 'Rochdale', 'Bury', 'Wigan', 'Altrincham'], mandals: ['Trafford', 'Tameside', 'Manchester Central', 'Didsbury', 'Chorlton'] },
      'kent': { state: 'England', hq: 'Maidstone', center: { lat: 51.2787, lng: 0.5217 }, towns: ['Canterbury', 'Maidstone', 'Ashford', 'Dartford', 'Tunbridge Wells', 'Dover', 'Margate'], mandals: ['Sevenoaks', 'Tonbridge', 'Folkestone', 'Gravesham', 'Medway'] },
      'greater london': { state: 'England', hq: 'London', center: { lat: 51.5074, lng: -0.1278 }, towns: ['Croydon', 'Barnet', 'Ealing', 'Bromley', 'Enfield', 'Kingston upon Thames'], mandals: ['Westminster', 'Camden', 'Islington', 'Hackney', 'Southwark', 'Wandsworth'] }
    }
  },
  AU: {
    states: [
      { name: 'New South Wales', aliases: ['nsw'], capitalDistrict: 'Greater Sydney', districts: ['Greater Sydney', 'City of Parramatta', 'Hunter Region'] },
      { name: 'Victoria', aliases: ['vic'], capitalDistrict: 'Greater Melbourne', districts: ['Greater Melbourne', 'Greater Geelong'] },
      { name: 'Queensland', aliases: ['qld'], capitalDistrict: 'City of Brisbane', districts: ['City of Brisbane', 'City of Gold Coast'] }
    ],
    districts: {
      'city of parramatta': { state: 'New South Wales', hq: 'Parramatta', center: { lat: -33.8151, lng: 151.0011 }, towns: ['Epping', 'Westmead', 'Carlingford', 'Granville', 'Rydalmere'], mandals: ['Harris Park', 'Northmead', 'Wentworthville'] },
      'greater sydney': { state: 'New South Wales', hq: 'Sydney', center: { lat: -33.8688, lng: 151.2093 }, towns: ['Parramatta', 'Chatswood', 'Liverpool', 'Penrith', 'Hurstville', 'Bondi'], mandals: ['CBD', 'Surry Hills', 'North Sydney', 'Manly'] }
    }
  },
  AE: {
    states: [
      { name: 'Abu Dhabi', aliases: [], capitalDistrict: 'Abu Dhabi Region', districts: ['Abu Dhabi Region', 'Al Ain Region', 'Al Dhafra Region'] },
      { name: 'Dubai', aliases: [], capitalDistrict: 'Dubai Emirate', districts: ['Dubai Emirate'] },
      { name: 'Sharjah', aliases: [], capitalDistrict: 'Sharjah Emirate', districts: ['Sharjah Emirate'] }
    ],
    districts: {
      'abu dhabi region': { state: 'Abu Dhabi', hq: 'Abu Dhabi', center: { lat: 24.4539, lng: 54.3773 }, towns: ['Al Ain', 'Mussafah', 'Khalifa City', 'Al Shahama', 'Bani Yas'], mandals: ['Al Reem Island', 'Al Maryah Island', 'Yas Island'] },
      'dubai emirate': { state: 'Dubai', hq: 'Dubai', center: { lat: 25.2048, lng: 55.2708 }, towns: ['Deira', 'Business Bay', 'Al Quoz', 'Jebel Ali', 'Marina'], mandals: ['Al Barsha', 'Bur Dubai', 'Jumeirah', 'Karama'] }
    }
  },
  CA: {
    states: [
      { name: 'Ontario', aliases: ['on'], capitalDistrict: 'Greater Toronto Area', districts: ['Greater Toronto Area', 'Ottawa Division'] },
      { name: 'British Columbia', aliases: ['bc'], capitalDistrict: 'Metro Vancouver', districts: ['Metro Vancouver'] },
      { name: 'Quebec', aliases: ['qc'], capitalDistrict: 'Greater Montreal', districts: ['Greater Montreal'] },
      { name: 'Alberta', aliases: ['ab'], capitalDistrict: 'Calgary Region', districts: ['Calgary Region'] }
    ],
    districts: {
      'greater toronto area': { state: 'Ontario', hq: 'Toronto', center: { lat: 43.6532, lng: -79.3832 }, towns: ['Toronto', 'Mississauga', 'Brampton', 'Markham', 'Vaughan'], mandals: ['Downtown Toronto', 'North York', 'Scarborough', 'Etobicoke'] },
      'metro vancouver': { state: 'British Columbia', hq: 'Vancouver', center: { lat: 49.2827, lng: -123.1207 }, towns: ['Vancouver', 'Burnaby', 'Surrey', 'Richmond'], mandals: ['Downtown Vancouver', 'Kitsilano', 'Metrotown'] }
    }
  },
  DE: {
    states: [
      { name: 'Berlin', aliases: ['be'], capitalDistrict: 'Berlin', districts: ['Berlin'] },
      { name: 'Bavaria', aliases: ['by', 'bayern'], capitalDistrict: 'Munich Region', districts: ['Munich Region'] }
    ],
    districts: {
      'berlin': { state: 'Berlin', hq: 'Berlin', center: { lat: 52.5200, lng: 13.4050 }, towns: ['Mitte', 'Charlottenburg', 'Kreuzberg', 'Neukölln'], mandals: ['Mitte', 'Prenzlauer Berg', 'Friedrichshain'] },
      'munich region': { state: 'Bavaria', hq: 'Munich', center: { lat: 48.1351, lng: 11.5820 }, towns: ['Munich', 'Garching', 'Dachau', 'Freising'], mandals: ['Altstadt', 'Schwabing', 'Bogenhausen'] }
    }
  },
  FR: {
    states: [{ name: 'Île-de-France', aliases: ['idf'], capitalDistrict: 'Paris', districts: ['Paris'] }],
    districts: { 'paris': { state: 'Île-de-France', hq: 'Paris', center: { lat: 48.8566, lng: 2.3522 }, towns: ['Paris', 'Boulogne-Billancourt', 'Saint-Denis', 'Neuilly-sur-Seine'], mandals: ['Le Marais', 'La Défense', 'Montmartre'] } }
  },
  IE: {
    states: [{ name: 'Leinster', aliases: [], capitalDistrict: 'County Dublin', districts: ['County Dublin'] }],
    districts: { 'county dublin': { state: 'Leinster', hq: 'Dublin', center: { lat: 53.3498, lng: -6.2603 }, towns: ['Dublin', 'Dún Laoghaire', 'Swords', 'Tallaght'], mandals: ['Dublin 2', 'Dublin 4', 'Sandyford'] } }
  },
  NZ: {
    states: [{ name: 'Auckland Region', aliases: [], capitalDistrict: 'Auckland', districts: ['Auckland'] }],
    districts: { 'auckland': { state: 'Auckland Region', hq: 'Auckland', center: { lat: -36.8485, lng: 174.7633 }, towns: ['Auckland', 'Manukau', 'North Shore', 'Waitakere'], mandals: ['CBD', 'Newmarket', 'Takapuna'] } }
  },
  SG: {
    states: [{ name: 'Singapore', aliases: [], capitalDistrict: 'Central Singapore', districts: ['Central Singapore'] }],
    districts: { 'central singapore': { state: 'Singapore', hq: 'Singapore', center: { lat: 1.3521, lng: 103.8198 }, towns: ['Singapore', 'Orchard', 'Jurong', 'Tampines'], mandals: ['Raffles Place', 'Marina Bay', 'Jurong East'] } }
  }
};

function getCountryAdminLabels(cc = 'IN') {
  return COUNTRY_ADMIN_LABELS[String(cc || 'IN').toUpperCase()] || COUNTRY_ADMIN_LABELS.IN;
}

function normAdminToken(v = '') {
  return String(v || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Reverse lookup from a city / town / mandal HQ name to its canonical Master Level 2 District/County/LGA.
 * Never returns the city itself as valid Master territory — used strictly for rejection guidance & autocomplete promotion.
 */
function findParentTerritoryForCity(cityOrTown = '', cc = 'IN') {
  const code = String(cc || 'IN').toUpperCase();
  const pack = MASTER_ADMIN_PACK[code];
  const q = normAdminToken(cityOrTown);
  if (!pack?.districts || !q) return null;

  for (const [key, info] of Object.entries(pack.districts)) {
    const exactDist = (pack.states || []).flatMap((s) => s.districts || []).find((d) => normAdminToken(d) === normAdminToken(key));
    const districtName = exactDist || key.replace(/\b\w/g, (m) => m.toUpperCase()).replace(/\bOf\b/g, 'of');
    const hq = normAdminToken(info.hq);
    const inTowns = Array.isArray(info.towns) && info.towns.some((t) => normAdminToken(t) === q);
    const inMandals = Array.isArray(info.mandals) && info.mandals.some((m) => normAdminToken(m) === q);
    if ((hq && hq === q) || inTowns || inMandals) {
      return {
        country: code,
        districtName,
        stateName: info.state || '',
        hqCity: info.hq || '',
        matchedCity: cityOrTown,
        label: info.state && districtName.toLowerCase() !== info.state.toLowerCase()
          ? `${districtName}, ${info.state}`
          : districtName
      };
    }
  }
  return null;
}

module.exports = {
  COUNTRY_ADMIN_LABELS,
  MASTER_ADMIN_PACK,
  getCountryAdminLabels,
  findParentTerritoryForCity
};
