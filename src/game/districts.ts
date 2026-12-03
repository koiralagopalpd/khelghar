import type { Checkpoint, District, Place } from './types';

export const KATHMANDU = { lat: 27.7172, lon: 85.3240 };

export const POPULAR_DISTRICT_NAMES = ['Kaski', 'Jhapa', 'Chitwan', 'Mustang', 'Solukhumbu', 'Rupandehi'];

export const DISTRICTS: District[] = [
  { ne: 'ताप्लेजुङ', en: 'Taplejung', aliases: ['Taplejung'], lat: 27.353, lon: 87.668, hq: 'फुङलिङ' },
  { ne: 'पाँचथर', en: 'Panchthar', aliases: ['Panchthar'], lat: 27.146, lon: 87.760, hq: 'फिदिम' },
  { ne: 'इलाम', en: 'Ilam', aliases: ['Ilam'], lat: 26.909, lon: 87.928, hq: 'इलाम' },
  { ne: 'झापा', en: 'Jhapa', aliases: ['Jhapa', 'Birtamod', 'Bhadrapur'], lat: 26.545, lon: 87.894, hq: 'भद्रपुर' },
  { ne: 'मोरङ', en: 'Morang', aliases: ['Morang', 'Biratnagar'], lat: 26.658, lon: 87.695, hq: 'विराटनगर' },
  { ne: 'सुनसरी', en: 'Sunsari', aliases: ['Sunsari', 'Dharan', 'Itahari'], lat: 26.663, lon: 87.274, hq: 'इनरुवा' },
  { ne: 'धनकुटा', en: 'Dhankuta', aliases: ['Dhankuta'], lat: 26.983, lon: 87.349, hq: 'धनकुटा' },
  { ne: 'तेह्रथुम', en: 'Terhathum', aliases: ['Terhathum', 'Tehrathum'], lat: 27.128, lon: 87.542, hq: 'म्याङलुङ' },
  { ne: 'संखुवासभा', en: 'Sankhuwasabha', aliases: ['Sankhuwasabha', 'Sankhuwa Sabha'], lat: 27.375, lon: 87.208, hq: 'खाँदबारी' },
  { ne: 'भोजपुर', en: 'Bhojpur', aliases: ['Bhojpur'], lat: 27.171, lon: 87.051, hq: 'भोजपुर' },
  { ne: 'खोटाङ', en: 'Khotang', aliases: ['Khotang'], lat: 27.213, lon: 86.791, hq: 'दिक्तेल' },
  { ne: 'ओखलढुङ्गा', en: 'Okhaldhunga', aliases: ['Okhaldhunga'], lat: 27.316, lon: 86.504, hq: 'ओखलढुङ्गा' },
  { ne: 'सोलुखुम्बु', en: 'Solukhumbu', aliases: ['Solukhumbu', 'Solu', 'Everest'], lat: 27.516, lon: 86.588, hq: 'सल्लेरी' },
  { ne: 'उदयपुर', en: 'Udayapur', aliases: ['Udayapur', 'Gaighat'], lat: 26.858, lon: 86.554, hq: 'गाईघाट' },
  { ne: 'सप्तरी', en: 'Saptari', aliases: ['Saptari', 'Rajbiraj'], lat: 26.646, lon: 86.748, hq: 'राजविराज' },
  { ne: 'सिरहा', en: 'Siraha', aliases: ['Siraha', 'Lahan'], lat: 26.655, lon: 86.207, hq: 'सिरहा' },
  { ne: 'धनुषा', en: 'Dhanusha', aliases: ['Dhanusha', 'Janakpur'], lat: 26.728, lon: 85.926, hq: 'जनकपुर' },
  { ne: 'महोत्तरी', en: 'Mahottari', aliases: ['Mahottari'], lat: 26.650, lon: 85.800, hq: 'जलेश्वर' },
  { ne: 'सर्लाही', en: 'Sarlahi', aliases: ['Sarlahi'], lat: 26.966, lon: 85.560, hq: 'मलंगवा' },
  { ne: 'रौतहट', en: 'Rautahat', aliases: ['Rautahat'], lat: 26.775, lon: 85.277, hq: 'गौर' },
  { ne: 'बारा', en: 'Bara', aliases: ['Bara'], lat: 27.028, lon: 84.870, hq: 'कलैया' },
  { ne: 'पर्सा', en: 'Parsa', aliases: ['Parsa', 'Birgunj'], lat: 27.010, lon: 84.877, hq: 'वीरगञ्ज' },
  { ne: 'दोलखा', en: 'Dolakha', aliases: ['Dolakha', 'Charikot'], lat: 27.668, lon: 86.047, hq: 'चरिकोट' },
  { ne: 'सिन्धुपाल्चोक', en: 'Sindhupalchok', aliases: ['Sindhupalchok', 'Sindhupalchowk'], lat: 27.951, lon: 85.684, hq: 'चौतारा' },
  { ne: 'रसुवा', en: 'Rasuwa', aliases: ['Rasuwa', 'Langtang'], lat: 28.111, lon: 85.296, hq: 'धुन्चे' },
  { ne: 'धादिङ', en: 'Dhading', aliases: ['Dhading'], lat: 27.873, lon: 84.898, hq: 'धादिङबेसी' },
  { ne: 'नुवाकोट', en: 'Nuwakot', aliases: ['Nuwakot'], lat: 27.916, lon: 85.166, hq: 'विदुर' },
  { ne: 'काठमाडौं', en: 'Kathmandu', aliases: ['Kathmandu', 'Kathmandu District', 'Ktm'], lat: 27.7172, lon: 85.3240, hq: 'काठमाडौं' },
  { ne: 'भक्तपुर', en: 'Bhaktapur', aliases: ['Bhaktapur'], lat: 27.671, lon: 85.429, hq: 'भक्तपुर' },
  { ne: 'ललितपुर', en: 'Lalitpur', aliases: ['Lalitpur', 'Patan'], lat: 27.658, lon: 85.325, hq: 'ललितपुर' },
  { ne: 'काभ्रेपलाञ्चोक', en: 'Kavrepalanchok', aliases: ['Kavre', 'Kavrepalanchok', 'Kavrepalanchowk'], lat: 27.629, lon: 85.521, hq: 'धुलिखेल' },
  { ne: 'रामेछाप', en: 'Ramechhap', aliases: ['Ramechhap'], lat: 27.326, lon: 86.087, hq: 'मन्थली' },
  { ne: 'सिन्धुली', en: 'Sindhuli', aliases: ['Sindhuli'], lat: 27.253, lon: 85.971, hq: 'सिन्धुलीमाढी' },
  { ne: 'मकवानपुर', en: 'Makwanpur', aliases: ['Makwanpur', 'Hetauda'], lat: 27.428, lon: 85.032, hq: 'हेटौँडा' },
  { ne: 'चितवन', en: 'Chitwan', aliases: ['Chitwan', 'Bharatpur', 'Sauraha'], lat: 27.529, lon: 84.354, hq: 'भरतपुर' },
  { ne: 'गोरखा', en: 'Gorkha', aliases: ['Gorkha'], lat: 28.000, lon: 84.626, hq: 'गोरखा' },
  { ne: 'मनाङ', en: 'Manang', aliases: ['Manang'], lat: 28.666, lon: 84.023, hq: 'चामे' },
  { ne: 'मुस्ताङ', en: 'Mustang', aliases: ['Mustang', 'Jomsom'], lat: 28.998, lon: 83.847, hq: 'जोमसोम' },
  { ne: 'म्याग्दी', en: 'Myagdi', aliases: ['Myagdi', 'Beni'], lat: 28.354, lon: 83.568, hq: 'बेनी' },
  { ne: 'कास्की', en: 'Kaski', aliases: ['Kaski', 'Pokhara'], lat: 28.2096, lon: 83.9856, hq: 'पोखरा' },
  { ne: 'लमजुङ', en: 'Lamjung', aliases: ['Lamjung'], lat: 28.232, lon: 84.386, hq: 'बेसीसहर' },
  { ne: 'तनहुँ', en: 'Tanahun', aliases: ['Tanahun', 'Damauli'], lat: 27.943, lon: 84.250, hq: 'दमौली' },
  { ne: 'नवलपुर', en: 'Nawalpur', aliases: ['Nawalpur', 'Nawalparasi East'], lat: 27.700, lon: 84.100, hq: 'कावासोती' },
  { ne: 'स्याङ्जा', en: 'Syangja', aliases: ['Syangja'], lat: 28.091, lon: 83.872, hq: 'स्याङ्जा' },
  { ne: 'पर्वत', en: 'Parbat', aliases: ['Parbat', 'Kusma'], lat: 28.224, lon: 83.689, hq: 'कुश्मा' },
  { ne: 'बागलुङ', en: 'Baglung', aliases: ['Baglung'], lat: 28.272, lon: 83.589, hq: 'बागलुङ' },
  { ne: 'रुकुम पूर्व', en: 'Eastern Rukum', aliases: ['Rukum East', 'Eastern Rukum', 'Rukum Purba'], lat: 28.627, lon: 82.628, hq: 'रुकुमकोट' },
  { ne: 'रोल्पा', en: 'Rolpa', aliases: ['Rolpa'], lat: 28.299, lon: 82.642, hq: 'लिवाङ' },
  { ne: 'प्युठान', en: 'Pyuthan', aliases: ['Pyuthan'], lat: 28.104, lon: 82.867, hq: 'खलङ्गा' },
  { ne: 'गुल्मी', en: 'Gulmi', aliases: ['Gulmi'], lat: 28.075, lon: 83.250, hq: 'तम्घास' },
  { ne: 'अर्घाखाँची', en: 'Arghakhanchi', aliases: ['Arghakhanchi'], lat: 27.979, lon: 83.126, hq: 'सन्धिखर्क' },
  { ne: 'पाल्पा', en: 'Palpa', aliases: ['Palpa', 'Tansen'], lat: 27.867, lon: 83.547, hq: 'तानसेन' },
  { ne: 'रुपन्देही', en: 'Rupandehi', aliases: ['Rupandehi', 'Bhairahawa', 'Butwal', 'Lumbini'], lat: 27.505, lon: 83.450, hq: 'भैरहवा' },
  { ne: 'कपिलवस्तु', en: 'Kapilvastu', aliases: ['Kapilvastu'], lat: 27.545, lon: 83.054, hq: 'तौलिहवा' },
  { ne: 'पश्चिम नवलपरासी', en: 'Western Nawalparasi', aliases: ['Nawalparasi West', 'Parasi'], lat: 27.529, lon: 83.666, hq: 'परासी' },
  { ne: 'दाङ', en: 'Dang', aliases: ['Dang', 'Ghorahi', 'Tulsipur'], lat: 28.034, lon: 82.486, hq: 'घोराही' },
  { ne: 'बाँके', en: 'Banke', aliases: ['Banke', 'Nepalgunj'], lat: 28.050, lon: 81.617, hq: 'नेपालगञ्ज' },
  { ne: 'बर्दिया', en: 'Bardiya', aliases: ['Bardiya', 'Bardia'], lat: 28.206, lon: 81.345, hq: 'गुलरिया' },
  { ne: 'सुर्खेत', en: 'Surkhet', aliases: ['Surkhet', 'Birendranagar'], lat: 28.600, lon: 81.633, hq: 'वीरेन्द्रनगर' },
  { ne: 'दैलेख', en: 'Dailekh', aliases: ['Dailekh'], lat: 28.844, lon: 81.710, hq: 'दैलेख' },
  { ne: 'जाजरकोट', en: 'Jajarkot', aliases: ['Jajarkot'], lat: 28.700, lon: 82.187, hq: 'खलङ्गा' },
  { ne: 'डोल्पा', en: 'Dolpa', aliases: ['Dolpa'], lat: 29.036, lon: 82.889, hq: 'दुनै' },
  { ne: 'जुम्ला', en: 'Jumla', aliases: ['Jumla'], lat: 29.275, lon: 82.184, hq: 'चन्दननाथ' },
  { ne: 'कालिकोट', en: 'Kalikot', aliases: ['Kalikot'], lat: 29.134, lon: 81.617, hq: 'मान्म' },
  { ne: 'मुगु', en: 'Mugu', aliases: ['Mugu', 'Rara'], lat: 29.548, lon: 82.092, hq: 'गमगढी' },
  { ne: 'हुम्ला', en: 'Humla', aliases: ['Humla'], lat: 29.967, lon: 81.818, hq: 'सिमकोट' },
  { ne: 'रुकुम पश्चिम', en: 'Western Rukum', aliases: ['Rukum West', 'Western Rukum', 'Rukum Paschim'], lat: 28.627, lon: 82.489, hq: 'मुसिकोट' },
  { ne: 'सल्यान', en: 'Salyan', aliases: ['Salyan'], lat: 28.376, lon: 82.166, hq: 'खलङ्गा' },
  { ne: 'बाजुरा', en: 'Bajura', aliases: ['Bajura'], lat: 29.502, lon: 81.588, hq: 'मार्तडी' },
  { ne: 'बझाङ', en: 'Bajhang', aliases: ['Bajhang'], lat: 29.553, lon: 81.185, hq: 'चैनपुर' },
  { ne: 'अछाम', en: 'Achham', aliases: ['Achham'], lat: 29.061, lon: 81.252, hq: 'मंगलसेन' },
  { ne: 'डोटी', en: 'Doti', aliases: ['Doti'], lat: 29.263, lon: 80.940, hq: 'दिपायल' },
  { ne: 'कैलाली', en: 'Kailali', aliases: ['Kailali', 'Dhangadhi'], lat: 28.695, lon: 80.593, hq: 'धनगढी' },
  { ne: 'कञ्चनपुर', en: 'Kanchanpur', aliases: ['Kanchanpur', 'Mahendranagar'], lat: 28.963, lon: 80.177, hq: 'भीमदत्त' },
  { ne: 'दार्चुला', en: 'Darchula', aliases: ['Darchula'], lat: 29.849, lon: 80.552, hq: 'दार्चुला' },
  { ne: 'बैतडी', en: 'Baitadi', aliases: ['Baitadi'], lat: 29.526, lon: 80.421, hq: 'दशरथचन्द' },
  { ne: 'डडेलधुरा', en: 'Dadeldhura', aliases: ['Dadeldhura'], lat: 29.300, lon: 80.580, hq: 'अमरगढी' }
];

export const normText = (v: string) =>
  v
    .toLocaleLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u0900-\u097f]/g, '');

export function geoDistance(a: [number, number], b: [number, number]): number {
  const R = 6371000;
  const p1 = (a[1] * Math.PI) / 180;
  const p2 = (b[1] * Math.PI) / 180;
  const dp = ((b[1] - a[1]) * Math.PI) / 180;
  const dl = ((b[0] - a[0]) * Math.PI) / 180;
  const x = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function sampleLine(coords: number[][], count: number): number[][] {
  if (!coords.length) return [];
  if (coords.length === 1) return Array.from({ length: count }, () => coords[0]);
  const pts: number[][] = [];
  for (let i = 0; i < count; i++) {
    const pos = (i / Math.max(1, count - 1)) * (coords.length - 1);
    const lo = Math.floor(pos);
    const f = pos - lo;
    const a = coords[lo];
    const b = coords[Math.min(coords.length - 1, lo + 1)];
    pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return pts;
}

export function checkpointIndex(level: number, total: number): number {
  return total <= 1 ? 0 : Math.round(((Math.min(100, Math.max(1, level)) - 1) / 99) * (total - 1));
}

export function makeCheckpoints(coords: number[][], places: Place[], elevations: number[] = []): Checkpoint[] {
  const pts = sampleLine(coords, 120);
  const elevationPoints = sampleLine(coords, 100);
  return pts.map((p, i) => {
    const nearby = places
      .map((x) => ({ x, d: geoDistance([p[0], p[1]], [x.lon, x.lat]) }))
      .filter((x) => x.d < 1800)
      .sort((a, b) => a.d - b.d)[0]?.x;

    const ei = Math.round((i / 119) * 99);
    const previous = Math.max(0, ei - 1);
    const elevation = elevations.length === 100 ? elevations[ei] : undefined;
    const segmentMetres =
      elevationPoints[previous] && elevationPoints[ei]
        ? geoDistance([elevationPoints[previous][0], elevationPoints[previous][1]], [elevationPoints[ei][0], elevationPoints[ei][1]])
        : 0;
    const grade =
      elevations.length === 100 && segmentMetres > 0
        ? Math.abs((elevations[ei] || 0) - (elevations[previous] || 0)) / segmentMetres
        : 0;
    const terrainRank = elevations.length === 100 ? (grade >= 0.075 ? 2 : grade >= 0.035 ? 1 : 0) : 0;
    const stageRank = i < 40 ? 0 : i < 80 ? 1 : 2;
    const rank = Math.max(stageRank, terrainRank);
    const difficulty: 'easy' | 'medium' | 'hard' = rank === 2 ? 'hard' : rank === 1 ? 'medium' : 'easy';

    return {
      lat: p[1],
      lon: p[0],
      name: nearby?.name || 'मार्ग चौतारी ' + String(i + 1).padStart(3, '0'),
      kind: nearby?.type || 'मार्ग चौतारी',
      real: !!nearby,
      info: nearby
        ? 'OpenStreetMap मा नामसहित देखिएको वास्तविक स्थान।'
        : 'यो यात्राको खेल-चौतारी हो; वास्तविक होटल वा बस्तीको नाम होइन।',
      elevation,
      difficulty,
    };
  });
}
