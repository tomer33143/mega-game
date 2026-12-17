import type React from 'react';
import type { GameId } from '@/lib/evening/games';
import { Art } from './art';

/**
 * Stage 7.5: the rules of every game, shown on the TV after the host picks it and
 * before "start the game", and as a short list on the phones meanwhile.
 *
 * A Record over every GameId: a new game does not compile without its rules.
 */

export interface RuleStep {
  title: string;
  text: string;
  /** An animated picture for the TV card. */
  art: () => React.ReactElement;
}

export interface RuleSheet {
  /** One line under the title: what the game is. */
  tagline: string;
  /** 3–4 steps, in order. */
  steps: RuleStep[];
  /** What you do on the phone. */
  phone: string;
  /** How you win. */
  win: string;
}

const trivia = (what: string): RuleSheet => ({
  tagline: `10 שאלות ${what}, מהקלה אל הקשה`,
  steps: [
    {
      title: 'עונים בטלפון',
      text: 'השאלה בטלוויזיה, הכפתורים בצבעים ובצורות בטלפון.',
      art: Art.answers,
    },
    {
      title: 'מהר = יותר נקודות',
      text: 'תשובה נכונה מקבלת נקודות, ומי שעונה מהר מקבל בונוס.',
      art: Art.speed,
    },
    {
      title: 'כמה סוגי שאלות',
      text: 'אמריקאית, נכון/לא נכון, סליידר (קרוב = חלק מהנקודות), סידור ומספר מדויק.',
      art: Art.questionTypes,
    },
  ],
  phone: 'בוחרים תשובה בטלפון. אפשר לשנות עד שהזמן נגמר.',
  win: 'הפרס מתחלק לפי הנקודות. יותר נקודות, יותר צ׳יפים.',
});

const simple = (id: string, tagline: string): RuleSheet => ({
  tagline,
  steps: [{ title: 'משחק בדיקה', text: tagline, art: Art.icon(id) }],
  phone: 'עוקבים בטלפון.',
  win: 'לפי התוצאה.',
});

export const GAME_RULES: Readonly<Record<GameId, RuleSheet>> = {
  coin_flip: {
    tagline: 'מטבע אחד, שני צדדים, וקופה אחת',
    steps: [
      {
        title: 'מהמרים',
        text: 'כל אחד בוחר כמה צ׳יפים לשים בקופה (סודי עד החשיפה).',
        art: Art.chipsIn,
      },
      { title: 'מנחשים', text: 'עץ או פלי? בוחרים בטלפון לפני ההטלה.', art: Art.coinSpin },
      { title: 'מחלקים', text: 'מי שצדק מתחלק בקופה. ההימור הגדול לוקח יותר.', art: Art.podium },
    ],
    phone: 'מגדל צ׳יפים להימור, ואז עץ או פלי.',
    win: 'צדקת? לוקחים חלק מהקופה לפי ההימור.',
  },
  poker: {
    tagline: 'טקסס הולדם: שני קלפים ביד, חמישה על השולחן',
    steps: [
      { title: 'קונים צ׳יפים', text: 'כל אחד מביא לשולחן 100–400 מהארנק.', art: Art.chipsIn },
      {
        title: 'שני קלפים סודיים',
        text: 'גוררים למעלה בטלפון כדי להציץ. אף אחד לא רואה.',
        art: Art.holeCards,
      },
      {
        title: 'חמישה על השולחן',
        text: 'פלופ, טרן וריבר. היד הכי טובה מ-7 הקלפים מנצחת.',
        art: Art.board,
      },
      { title: 'בתור שלך', text: 'פולד, צ׳ק, קול או העלאה. אפשר גם לבלף.', art: Art.pokerMoves },
    ],
    phone: 'הקלפים שלך וכפתורי הפעולה. אפשר לבחור פעולה מראש.',
    win: 'בסוף כל אחד לוקח את הערימה שלו חזרה לארנק.',
  },
  blackjack: {
    tagline: 'נגד הדילר: הכי קרוב ל-21 בלי לעבור',
    steps: [
      { title: 'מהמרים', text: 'כל יד מתחילה בהימור מול הבית.', art: Art.chipsIn },
      {
        title: 'מגיעים ל-21',
        text: 'אס = 1 או 11, תמונה = 10. בלאק ג׳ק משלם 3:2.',
        art: Art.twentyOne,
      },
      {
        title: 'קלף או עומד',
        text: 'אפשר גם להכפיל או לפצל זוג. כולם משחקים יחד.',
        art: Art.bjMoves,
      },
      {
        title: 'הדילר',
        text: 'הדילר חושף ולוקח קלפים עד 17. עבר 21? כולם מנצחים.',
        art: Art.dealerFlip,
      },
    ],
    phone: '4 כפתורים גדולים. החלקה ימינה = קלף, שמאלה = עומד.',
    win: 'ניצחת את הדילר? ההימור חוזר כפול.',
  },
  roulette: {
    tagline: 'רולטה אירופית: 37 מספרים, כדור אחד',
    steps: [
      {
        title: 'מניחים צ׳יפים',
        text: 'על מספר, על צבע, זוגי/אי-זוגי, שורה או טור. כמה שרוצים.',
        art: Art.rouletteBoard,
      },
      {
        title: 'הגלגל מסתובב',
        text: 'לוחצים "סיימתי". כשכולם סיימו, הכדור יוצא לדרך.',
        art: Art.rouletteSpin,
      },
      { title: 'משלמים', text: 'מספר בודד משלם פי 36. צבע או זוגי משלם פי 2.', art: Art.podium },
    ],
    phone: 'הלוח המלא, צ׳יפים של 10–100, ו"כמו בסיבוב הקודם".',
    win: 'כל הימור שפוגע משולם מהבית.',
  },
  crash: {
    tagline: 'הרקטה עולה, המכפיל גדל, ומתישהו... בום',
    steps: [
      { title: 'מהמרים', text: 'שמים הימור לפני ההמראה.', art: Art.chipsIn },
      { title: 'המכפיל עולה', text: '1.5×, 2×, 5×... כל שנייה שווה יותר.', art: Art.rocket },
      {
        title: 'קח! בזמן',
        text: 'לוחצים "קח!" לפני הפיצוץ ומקבלים הימור × מכפיל. אחרי הפיצוץ: הכל הולך.',
        art: Art.cashOut,
      },
    ],
    phone: 'כפתור "קח!" ענק. אפשר גם לקבוע לקיחה אוטומטית.',
    win: 'מי שלקח בזמן מקבל את ההימור כפול המכפיל.',
  },
  trivia: trivia('ידע כללי'),
  trivia_geography: trivia('גאוגרפיה: דגלים, מפות וערים'),
  trivia_history: trivia('היסטוריה'),
  trivia_bible: trivia('תנ״ך'),
  trivia_israel: trivia('על ישראל'),
  trivia_sports: trivia('ספורט'),
  trivia_math: {
    ...trivia('חשבון מהיר'),
    steps: [
      {
        title: 'מקישים מספר',
        text: 'התרגיל בטלוויזיה, המקלדת בטלפון. לפעמים 3 תשובות לבחירה.',
        art: Art.answers,
      },
      { title: 'מהר = יותר נקודות', text: 'תשובה נכונה ומהירה שווה הכי הרבה.', art: Art.speed },
      { title: 'שלוש רמות', text: 'מתחילים קל ומסיימים בתרגילים של 30 שניות.', art: Art.podium },
    ],
  },
  trivia_mix: trivia('מכל הקטגוריות'),
  clue: {
    tagline: 'שתי קבוצות, מפה סודית, ומילה אחת שמובילה לכמה',
    steps: [
      {
        title: 'שתי קבוצות',
        text: 'אדומים וכחולים. בכל קבוצה מפקד/ת שרואה את המפה הסודית.',
        art: Art.clueTeams,
      },
      {
        title: 'רמז: מילה ומספר',
        text: 'המפקד/ת שולח/ת מילה אחת ומספר: כמה מילים על הלוח קשורות אליה.',
        art: Art.clueHint,
      },
      {
        title: 'מצביעים',
        text: 'הסוכנים מציעים מילה ומצביעים. רוב חושף אותה.',
        art: Art.clueTeams,
      },
      {
        title: 'זהירות מהפצצה',
        text: 'מילה של היריבים מעבירה את התור. הפצצה מפסידה את המשחק.',
        art: Art.clueBomb,
      },
    ],
    phone: 'בוחרים קבוצה. המפקד/ת רואה מפה וטופס רמז, הסוכנים מציעים ומצביעים.',
    win: 'הקבוצה שחושפת ראשונה את כל המילים שלה מנצחת.',
  },
  triples: {
    tagline: '81 קלפים, ארבע תכונות, ומי שרואה ראשון',
    steps: [
      {
        title: 'שלישייה',
        text: 'בכל תכונה (צורה, צבע, כמות, מילוי) שלושת הקלפים כולם זהים או כולם שונים.',
        art: Art.triplesGood,
      },
      {
        title: 'לא שלישייה',
        text: 'אם בתכונה אחת שניים זהים ואחד שונה, זו לא שלישייה.',
        art: Art.triplesBad,
      },
      {
        title: 'הכי מהיר לוקח',
        text: 'מסמנים בטלפון ולוחצים "קח סט!". טעות נועלת ל-4 שניות.',
        art: Art.icon('triples'),
      },
    ],
    phone: 'השולחן בטלפון. מסמנים 3 קלפים ולוחצים "קח סט!".',
    win: 'מי שאסף הכי הרבה שלישיות מנצח/ת.',
  },
  grab: {
    tagline: 'הופכים קלפים בתור, ובסמל זהה חוטפים את המקל',
    steps: [
      { title: 'הופכים בתור', text: 'כל אחד בתורו שולף קלף לערימה הגלויה שלו.', art: Art.grabFlip },
      {
        title: 'סמל זהה? חטוף!',
        text: 'כשלשני שחקנים אותו סמל, המהיר/ה חוטף/ת והאיטי/ת אוסף/ת קלפים.',
        art: Art.grabStick,
      },
      {
        title: 'קלפים מיוחדים',
        text: 'חצים פנימה: כולם חוטפים. החוצה: כולם הופכים. צבעוני: לפי צבע.',
        art: Art.icon('grab'),
      },
    ],
    phone: 'המקל למעלה, כפתור השליפה הגדול למטה. מסתכלים על הטלוויזיה!',
    win: 'מי שנפטר/ה מכל הקלפים ראשון/ה מנצח/ת.',
  },
  liar: {
    tagline: 'קוביות בכוס, טענות על כל השולחן, וקצת שקרים',
    steps: [
      {
        title: 'הקוביות שלך',
        text: 'לכל אחד קוביות בכוס. רק את/ה רואה אותן (גוררים את הכוס למעלה).',
        art: Art.diceCup,
      },
      {
        title: 'מעלים טענה',
        text: '"לפחות 4 קוביות של 5 בכל השולחן". הבא/ה בתור מעלה או לא מאמין/ה.',
        art: Art.diceBid,
      },
      {
        title: 'צ׳יט! או בול!',
        text: 'צ׳יט: כל הכוסות נפתחות, מי שטעה מאבד קובייה. בול (רק מי שאחרי הטוען): בדיוק? הטוען מאבד 2. לא? מאבדים 1.',
        art: Art.diceCall,
      },
      {
        title: 'סיבוב עיוור',
        text: 'מי שנשאר/ה עם קובייה אחת: סיבוב בלי ג׳וקרים (1 לא נספר), ורק מי שיש לו קובייה אחת מציץ.',
        art: Art.icon('liar'),
      },
    ],
    phone: 'הכוס שלך, בורר טענות חוקיות, וכפתורי צ׳יט! ובול!.',
    win: 'האחרון/ה שנשאר/ה עם קוביות מנצח/ת.',
  },
  impostor: simple('impostor', 'אחד מכם מתחזה. מי?'),
  mafia: simple('mafia', 'המאפיה בלילה, העיר ביום.'),
  dummy: simple('dummy', 'משחק בדיקה'),
  dummy_pure: simple('dummy_pure', 'משחק בדיקה עם קנייה לשולחן'),
  dummy_house: simple('dummy_house', 'משחק בדיקה נגד הבית'),
};
