// Starting points for the map: eight moments, and the names a reader is most likely to learn from.
// Every name is spelled as in public/map-data (scripts/check-moments.mjs).

export interface Moment { year: number; title: string; names: string[]; note: string }

export const moments: Moment[] = [
  {
    year: -11000,
    title: 'Villages before farming',
    names: ['Natufians', 'Jōmon', 'Aboriginal Australians'],
    note: 'Natufian foragers settle in villages in the Levant, the Jōmon of Japan make early pottery, and many peoples live across Australia.',
  },
  {
    year: -2600,
    title: 'Caral, Egypt, Indus and Sumer',
    names: ['Caral-Supe', 'Early Dynastic Period of Egypt', 'Indus Valley Civilization', 'Sumerian City-States'],
    note: 'Towns with stone platform mounds stand in coastal Peru in the same years as early Egypt, the Sumerian cities and the Indus towns.',
  },
  {
    year: -1200,
    title: 'Egypt, Shang, Olmec and Lapita',
    names: ['New Kingdom of Egypt', 'Shang Dynasty', 'Olmec', 'Lapita'],
    note: 'The Olmec are building on the Gulf coast of Mexico while Lapita seafarers settle islands in the western Pacific.',
  },
  {
    year: -200,
    title: 'Rome, Carthage, Maurya and Han',
    names: ['Roman Republic', 'Carthage', 'Maurya Empire', 'Han Dynasty', 'Paracas'],
    note: 'Rome, Carthage, the Maurya in India and Han China share these years with the fine weavers of Paracas in Peru.',
  },
  {
    year: 500,
    title: 'Nazca, Teotihuacan, Axum, Gupta',
    names: ['Nazca', 'Teotihuacan', 'Kingdom of Axum', 'Gupta Empire', 'Early Ghana'],
    note: 'Nazca farmers work the dry valleys of Peru in the same years as early Ghana in West Africa, whose start date is disputed.',
  },
  {
    year: 800,
    title: 'Tang, Abbasids, Ghana and Wari',
    names: ['Tang Dynasty', 'Abbasid Caliphate', 'Ghana Empire', 'Wari'],
    note: 'Tang China and the Abbasid Caliphate cover wide lands, the Wari hold Andean outposts and Ghana is on record in West Africa.',
  },
  {
    year: 1250,
    title: 'Mongols, Mali, Zimbabwe, Māori',
    names: ['Mongol Empire', 'Mali Empire', 'Great Zimbabwe', 'Māori'],
    note: 'The Mongols rule across Asia, stone walls rise at Great Zimbabwe, and Polynesian voyagers reach New Zealand around this time.',
  },
  {
    year: 1450,
    title: 'Inca, Mali and Ming',
    names: ['Inca Empire', 'Mali Empire', 'Ming Dynasty', 'Rapa Nui'],
    note: 'The Inca are starting to expand in the Andes, Mali rules in West Africa, the Ming rule China and Rapa Nui has its great moai.',
  },
]

/**
 * Names a reader is likely to learn from, best first. "Alive at the same time" takes the first
 * one living on each continent. A name's place counts only against others judged to be on the
 * same continent, which is why the Ottomans sit among the Europeans.
 */
export const wellKnown: string[] = [
  // Africa
  'New Kingdom of Egypt', 'Middle Kingdom of Egypt', 'Old Kingdom of Egypt', 'Early Dynastic Period of Egypt',
  'Mali Empire', 'Songhai Empire', 'Kingdom of Axum', 'Carthage', 'Kingdom of Kush', 'Great Zimbabwe',
  'Ghana Empire', 'Early Ghana', 'Ptolemaic Kingdom', 'Mamluk Sultanate', 'Kingdom of Kongo',
  'Ethiopian Empire', 'Ashanti Empire', 'Kerma', 'Nok', 'Ife', 'Arab Republic of Egypt',
  'Kingdom of Benin', 'Swahili city-states', 'Naqada', 'Dʿmt', 'Buganda', 'Kintampo', 'Capsian', 'San',
  // Asia
  'Ming Dynasty', 'Tang Dynasty', 'Han Dynasty', 'Gupta Empire', 'Maurya Empire', 'Mongol Empire',
  'Achaemenid Empire', 'Abbasid Caliphate', 'Umayyad Caliphate', 'Qing Dynasty', 'Northern Song',
  'Southern Song', 'Sasanian Empire', 'Parthian Empire', 'Neo-Assyrian Empire', 'Mughal Empire',
  'Khmer Empire', 'Sumerian City-States', 'Indus Valley Civilization',
  'Babylonia', 'Shang Dynasty', 'Zhou Dynasty', 'Çatalhöyük', 'Liangzhu', 'Yangshao', 'Mehrgarh', 'Jōmon', 'Natufians',
  "People's Republic of China", 'Republic of India',
  // Europe
  'Roman Empire', 'Roman Republic', 'Greek City-States', 'Mycenaean Greece', 'Holy Roman Empire',
  'Carolingian Empire', 'Kingdom of the Franks', 'Kingdom of France', 'Kingdom of England',
  'Byzantine Empire', 'Ottoman Empire', 'Eastern Roman Empire', 'Visigothic Kingdom', 'Kievan Rus\'',
  'Russian Empire', 'United Kingdom', 'Linear Pottery farmers', 'Yamnaya',
  'Cucuteni-Trypillia', 'Bell Beaker peoples', 'Hallstatt', 'Nordic Bronze Age', 'Vinča', 'Magdalenian',
  // North America
  'United States of America', 'Aztec Triple Alliance', 'Teotihuacan', 'Mayan City-States',
  'Later Mayan City-States', 'Mississippians (Cahokia)', 'Olmec', 'Haudenosaunee', 'Zapotec Civilization',
  'Early Maya', 'Taíno', 'Pueblo peoples', 'Inuit', 'Hopewell', 'Poverty Point', 'Adena', 'Dorset',
  'Clovis', 'Mixtec', 'Comanche', 'Cherokee', 'Diné (Navajo)', 'Haida', 'Chumash', 'Unangan (Aleut)',
  // South America
  'Republic of Brazil', 'Empire of Brazil', 'Inca Empire', 'Tiwanaku', 'Wari', 'Nazca', 'Moche',
  'Chavín', 'Caral-Supe', 'Chimu Empire', 'Paracas', 'Muisca', 'Mapuche', 'Tupi', 'Guaraní',
  'Chinchorro', 'Valdivia', 'Las Vegas (Ecuador)', 'Aymara kingdoms',
  // Oceania
  'Māori', 'Rapa Nui', 'Native Hawaiians', 'Tonga', 'Lapita', 'Aboriginal Australians', 'New Guinea highlanders',
]
