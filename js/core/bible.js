// Libros de la Biblia (canon protestante, 66 libros), planes de lectura y versículo del día.
import { diffDays } from './dates.js';

export const BOOKS = [
  ['Génesis', 50], ['Éxodo', 40], ['Levítico', 27], ['Números', 36], ['Deuteronomio', 34], ['Josué', 24], ['Jueces', 21], ['Rut', 4],
  ['1 Samuel', 31], ['2 Samuel', 24], ['1 Reyes', 22], ['2 Reyes', 25], ['1 Crónicas', 29], ['2 Crónicas', 36], ['Esdras', 10], ['Nehemías', 13],
  ['Ester', 10], ['Job', 42], ['Salmos', 150], ['Proverbios', 31], ['Eclesiastés', 12], ['Cantares', 8], ['Isaías', 66], ['Jeremías', 52],
  ['Lamentaciones', 5], ['Ezequiel', 48], ['Daniel', 12], ['Oseas', 14], ['Joel', 3], ['Amós', 9], ['Abdías', 1], ['Jonás', 4],
  ['Miqueas', 7], ['Nahúm', 3], ['Habacuc', 3], ['Sofonías', 3], ['Hageo', 2], ['Zacarías', 14], ['Malaquías', 4],
  ['Mateo', 28], ['Marcos', 16], ['Lucas', 24], ['Juan', 21], ['Hechos', 28], ['Romanos', 16], ['1 Corintios', 16], ['2 Corintios', 13],
  ['Gálatas', 6], ['Efesios', 6], ['Filipenses', 4], ['Colosenses', 4], ['1 Tesalonicenses', 5], ['2 Tesalonicenses', 3], ['1 Timoteo', 6],
  ['2 Timoteo', 4], ['Tito', 3], ['Filemón', 1], ['Hebreos', 13], ['Santiago', 5], ['1 Pedro', 5], ['2 Pedro', 3], ['1 Juan', 5],
  ['2 Juan', 1], ['3 Juan', 1], ['Judas', 1], ['Apocalipsis', 22],
].map(([name, chapters], i) => ({ name, chapters, testament: i < 39 ? 'AT' : 'NT' }));

function chaptersOf(filter) {
  const out = [];
  for (const b of BOOKS.filter(filter)) for (let c = 1; c <= b.chapters; c++) out.push(`${b.name} ${c}`);
  return out;
}

export const PLANS = {
  anual: { name: 'Biblia completa en un año', days: 365, list: () => chaptersOf(() => true) },
  nt260: { name: 'Nuevo Testamento en 260 días', days: 260, list: () => chaptersOf(b => b.testament === 'NT') },
  evangelios: { name: 'Los cuatro Evangelios (89 días)', days: 89, list: () => chaptersOf(b => ['Mateo', 'Marcos', 'Lucas', 'Juan'].includes(b.name)) },
  proverbios: { name: 'Proverbios: un capítulo por día del mes', days: 31, list: () => chaptersOf(b => b.name === 'Proverbios') },
  salmos: { name: 'Salmos en 150 días', days: 150, list: () => chaptersOf(b => b.name === 'Salmos') },
};

// Reparte los capítulos de un plan de forma uniforme entre sus días.
export function planReading(planId, startDay, day) {
  const plan = PLANS[planId];
  if (!plan) return null;
  const list = plan.list();
  if (planId === 'proverbios') {
    const d = Number(day.slice(8, 10));
    return { index: d, total: 31, chapters: [`Proverbios ${d}`] };
  }
  const idx = diffDays(startDay, day); // 0-based
  if (idx < 0 || idx >= plan.days) return { index: idx + 1, total: plan.days, chapters: [], finished: idx >= plan.days };
  const from = Math.floor((idx * list.length) / plan.days);
  const to = Math.floor(((idx + 1) * list.length) / plan.days);
  return { index: idx + 1, total: plan.days, chapters: list.slice(from, to) };
}

// Versículos en Reina-Valera 1960 (citas breves dentro del uso permitido por Sociedades Bíblicas Unidas).
export const VERSES = [
  ['Josué 1:9', 'Mira que te mando que te esfuerces y seas valiente; no temas ni desmayes, porque Jehová tu Dios estará contigo en dondequiera que vayas.'],
  ['Josué 1:8', 'Nunca se apartará de tu boca este libro de la ley, sino que de día y de noche meditarás en él, para que guardes y hagas conforme a todo lo que en él está escrito; porque entonces harás prosperar tu camino, y todo te saldrá bien.'],
  ['Proverbios 3:5-6', 'Fíate de Jehová de todo tu corazón, y no te apoyes en tu propia prudencia. Reconócelo en todos tus caminos, y él enderezará tus veredas.'],
  ['Filipenses 4:13', 'Todo lo puedo en Cristo que me fortalece.'],
  ['Mateo 6:33', 'Mas buscad primeramente el reino de Dios y su justicia, y todas estas cosas os serán añadidas.'],
  ['Romanos 8:28', 'Y sabemos que a los que aman a Dios, todas las cosas les ayudan a bien, esto es, a los que conforme a su propósito son llamados.'],
  ['2 Timoteo 1:7', 'Porque no nos ha dado Dios espíritu de cobardía, sino de poder, de amor y de dominio propio.'],
  ['Colosenses 3:23', 'Y todo lo que hagáis, hacedlo de corazón, como para el Señor y no para los hombres.'],
  ['Proverbios 16:3', 'Encomienda a Jehová tus obras, y tus pensamientos serán afirmados.'],
  ['Gálatas 6:9', 'No nos cansemos, pues, de hacer bien; porque a su tiempo segaremos, si no desmayamos.'],
  ['Hebreos 12:11', 'Es verdad que ninguna disciplina al presente parece ser causa de gozo, sino de tristeza; pero después da fruto apacible de justicia a los que en ella han sido ejercitados.'],
  ['Proverbios 6:6', 'Ve a la hormiga, oh perezoso, mira sus caminos, y sé sabio.'],
  ['Proverbios 13:4', 'El alma del perezoso desea, y nada alcanza; mas el alma de los diligentes será prosperada.'],
  ['Proverbios 21:5', 'Los pensamientos del diligente ciertamente tienden a la abundancia; mas todo el que se apresura alocadamente, de cierto va a la pobreza.'],
  ['Eclesiastés 9:10', 'Todo lo que te viniere a la mano para hacer, hazlo según tus fuerzas; porque en el Seol, adonde vas, no hay obra, ni trabajo, ni ciencia, ni sabiduría.'],
  ['Salmos 90:12', 'Enséñanos de tal modo a contar nuestros días, que traigamos al corazón sabiduría.'],
  ['Efesios 5:15-16', 'Mirad, pues, con diligencia cómo andéis, no como necios sino como sabios, aprovechando bien el tiempo, porque los días son malos.'],
  ['Lamentaciones 3:22-23', 'Por la misericordia de Jehová no hemos sido consumidos, porque nunca decayeron sus misericordias. Nuevas son cada mañana; grande es tu fidelidad.'],
  ['Salmos 5:3', 'Oh Jehová, de mañana oirás mi voz; de mañana me presentaré delante de ti, y esperaré.'],
  ['Marcos 1:35', 'Levantándose muy de mañana, siendo aún muy oscuro, salió y se fue a un lugar desierto, y allí oraba.'],
  ['Isaías 40:31', 'Pero los que esperan a Jehová tendrán nuevas fuerzas; levantarán alas como las águilas; correrán, y no se cansarán; caminarán, y no se fatigarán.'],
  ['Santiago 1:22', 'Pero sed hacedores de la palabra, y no tan solamente oidores, engañándoos a vosotros mismos.'],
  ['Lucas 16:10', 'El que es fiel en lo muy poco, también en lo más es fiel; y el que en lo muy poco es injusto, también en lo más es injusto.'],
  ['1 Timoteo 4:8', 'Porque el ejercicio corporal para poco es provechoso, pero la piedad para todo aprovecha, pues tiene promesa de esta vida presente, y de la venidera.'],
  ['Salmos 119:105', 'Lámpara es a mis pies tu palabra, y lumbrera a mi camino.'],
  ['Juan 15:5', 'Yo soy la vid, vosotros los pámpanos; el que permanece en mí, y yo en él, éste lleva mucho fruto; porque separados de mí nada podéis hacer.'],
  ['Romanos 12:2', 'No os conforméis a este siglo, sino transformaos por medio de la renovación de vuestro entendimiento, para que comprobéis cuál sea la buena voluntad de Dios, agradable y perfecta.'],
  ['Proverbios 4:23', 'Sobre toda cosa guardada, guarda tu corazón; porque de él mana la vida.'],
  ['1 Tesalonicenses 5:16-18', 'Estad siempre gozosos. Orad sin cesar. Dad gracias en todo, porque esta es la voluntad de Dios para con vosotros en Cristo Jesús.'],
  ['Filipenses 4:6', 'Por nada estéis afanosos, sino sean conocidas vuestras peticiones delante de Dios en toda oración y ruego, con acción de gracias.'],
  ['Mateo 26:41', 'Velad y orad, para que no entréis en tentación; el espíritu a la verdad está dispuesto, pero la carne es débil.'],
  ['Proverbios 12:24', 'La mano de los diligentes señoreará; mas la negligencia será tributaria.'],
  ['Gálatas 5:22-23', 'Mas el fruto del Espíritu es amor, gozo, paz, paciencia, benignidad, bondad, fe, mansedumbre, templanza; contra tales cosas no hay ley.'],
  ['1 Corintios 10:31', 'Si, pues, coméis o bebéis, o hacéis otra cosa, hacedlo todo para la gloria de Dios.'],
  ['Salmos 37:5', 'Encomienda a Jehová tu camino, y confía en él; y él hará.'],
  ['Proverbios 27:17', 'Hierro con hierro se aguza; y así el hombre aguza el rostro de su amigo.'],
  ['Mateo 7:24', 'Cualquiera, pues, que me oye estas palabras, y las hace, le compararé a un hombre prudente, que edificó su casa sobre la roca.'],
  ['Proverbios 10:4', 'La mano negligente empobrece; mas la mano de los diligentes enriquece.'],
  ['2 Corintios 5:17', 'De modo que si alguno está en Cristo, nueva criatura es; las cosas viejas pasaron; he aquí todas son hechas nuevas.'],
  ['Filipenses 3:13-14', 'Hermanos, yo mismo no pretendo haberlo ya alcanzado; pero una cosa hago: olvidando ciertamente lo que queda atrás, y extendiéndome a lo que está delante, prosigo a la meta, al premio del supremo llamamiento de Dios en Cristo Jesús.'],
  ['1 Juan 1:9', 'Si confesamos nuestros pecados, él es fiel y justo para perdonar nuestros pecados, y limpiarnos de toda maldad.'],
  ['Salmos 46:10', 'Estad quietos, y conoced que yo soy Dios; seré exaltado entre las naciones; enaltecido seré en la tierra.'],
].map(([ref, text]) => ({ ref, text, version: 'RVR1960' }));

export function verseOfDay(day) {
  const n = Math.abs(diffDays('2026-01-01', day));
  return VERSES[n % VERSES.length];
}
