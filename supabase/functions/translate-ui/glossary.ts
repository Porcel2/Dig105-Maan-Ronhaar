// Hand checked words: single words with no context that machine translation gets wrong
// (DeepL leaves "Painter" in English or turns it into "artist", "Moving" into "motion").
const L = ["ET", "RU", "UK", "ES", "DE", "FI", "PT", "FR", "IT", "LV", "PL", "SV", "AR", "TR", "ZH"];
const rows: Record<string, string[]> = {
  Plumber: ["Torumees", "Сантехник", "Сантехнік", "Fontanero", "Klempner", "Putkimies", "Canalizador", "Plombier", "Idraulico", "Santehniķis", "Hydraulik", "Rörmokare", "سبّاك", "Tesisatçı", "水管工"],
  Electrician: ["Elektrik", "Электрик", "Електрик", "Electricista", "Elektriker", "Sähköasentaja", "Eletricista", "Électricien", "Elettricista", "Elektriķis", "Elektryk", "Elektriker", "كهربائي", "Elektrikçi", "电工"],
  Painter: ["Maaler", "Маляр", "Маляр", "Pintor", "Maler", "Maalari", "Pintor", "Peintre", "Imbianchino", "Krāsotājs", "Malarz", "Målare", "دهّان", "Boyacı", "油漆工"],
  Cleaner: ["Koristaja", "Уборщик", "Прибиральник", "Limpiador", "Reinigungskraft", "Siivooja", "Empregado de limpeza", "Agent d'entretien", "Addetto alle pulizie", "Apkopējs", "Sprzątacz", "Städare", "عامل تنظيف", "Temizlikçi", "清洁工"],
  Handyman: ["Meistrimees", "Мастер на все руки", "Майстер на всі руки", "Manitas", "Handwerker", "Remonttimies", "Faz-tudo", "Homme à tout faire", "Tuttofare", "Meistars", "Złota rączka", "Hantverkare", "عامل صيانة", "Tamirci", "杂工"],
  Mover: ["Kolija", "Грузчик", "Вантажник", "Mudanzas", "Umzugshelfer", "Muuttomies", "Mudanças", "Déménageur", "Traslocatore", "Pārvācējs", "Przeprowadzki", "Flyttare", "عامل نقل", "Nakliyeci", "搬家工"],
  Plumbing: ["Torutööd", "Сантехника", "Сантехніка", "Fontanería", "Sanitär", "Putkityöt", "Canalização", "Plomberie", "Idraulica", "Santehnika", "Hydraulika", "VVS", "السباكة", "Tesisat", "水管维修"],
  Electrical: ["Elektritööd", "Электрика", "Електрика", "Electricidad", "Elektrik", "Sähkötyöt", "Eletricidade", "Électricité", "Elettricità", "Elektrība", "Elektryka", "El", "الكهرباء", "Elektrik", "电工服务"],
  Painting: ["Maalritööd", "Покраска", "Фарбування", "Pintura", "Malerarbeiten", "Maalaus", "Pintura", "Peinture", "Tinteggiatura", "Krāsošana", "Malowanie", "Målning", "الدهان", "Boya", "油漆粉刷"],
  Cleaning: ["Koristus", "Уборка", "Прибирання", "Limpieza", "Reinigung", "Siivous", "Limpeza", "Ménage", "Pulizie", "Uzkopšana", "Sprzątanie", "Städning", "التنظيف", "Temizlik", "清洁"],
  Moving: ["Kolimine", "Переезд", "Переїзд", "Mudanzas", "Umzug", "Muutto", "Mudanças", "Déménagement", "Traslochi", "Pārvākšanās", "Przeprowadzki", "Flytt", "النقل", "Taşınma", "搬家"],
  Escrow: ["Deponeeritud makse", "Эскроу", "Ескроу", "Depósito en garantía", "Treuhand", "Sulkutili", "Depósito caução", "Séquestre", "Deposito vincolato", "Darījuma konts", "Depozyt", "Deposition", "الضمان", "Emanet", "托管"],
};
export const GLOSSARY: Record<string, Record<string, string>> = Object.fromEntries(
  Object.entries(rows).map(([en, t]) => [en, Object.fromEntries(L.map((l, i) => [l, t[i]]))]),
);
