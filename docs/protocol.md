# פרוטוקול תקשורת — Mega Game (v1)

התקשורת במערכת מבוססת **Supabase Realtime (Broadcast + Presence)** ללא טבלאות בסיס נתונים, בארכיטקטורת **Host-Authoritative**: דפדפן הטלוויזיה הוא מקור האמת היחיד למצב החדר והשחקנים.

---

## 1. ערוצים (M1.1)

| ערוץ               | תבנית שם                      | שולח                                | מאזין                  | ייעוד                                                                               |
| :----------------- | :---------------------------- | :---------------------------------- | :--------------------- | :---------------------------------------------------------------------------------- |
| ערוץ חדר ציבורי    | `room:{CODE}`                 | המארח (Broadcast) + כולם (Presence) | המארח וכל השחקנים      | שידור `PLAYER_LIST`, `HOST_STATE`, בדיקות `PING/PONG`, ומעקב Presence               |
| ערוץ פעולות למארח  | `room:{CODE}:actions`         | שחקנים                              | רק המארח               | שליחת `JOIN_REQUEST` ו-`PING` מהטלפונים אל הטלוויזיה                                |
| ערוץ לחיצת יד זמני | `room:{CODE}:h:{handshakeId}` | המארח                               | השחקן המצטרף           | תגובת הצטרפות ראשונית (`JOIN_ACCEPTED` / `JOIN_REJECTED` / `JOIN_PENDING_APPROVAL`) |
| ערוץ פרטי לשחקן    | `room:{CODE}:p:{secret}`      | המארח                               | רק השחקן עם ה-`secret` | הודעות פרטיות (`SESSION_REPLACED`, `PLAYER_KICKED`)                                 |

> **אבטחת פרטיות:** המחרוזת `secret` מוגרלת באורך 28 תווים אקראיים. מאחר ששם הערוץ הפרטי כולל את ה-`secret`, שחקנים אחרים אינם יכולים להאזין להודעות הפרטיות של חבריהם.

---

## 2. טיפוסי הודעות (`lib/protocol/index.ts`, M1.2)

כל הודעה כוללת שדה גרסה `v: 1` ושדה `type`.

### 2.1 הודעות שחקן -> מארח (`room:{CODE}:actions`)

- **`JOIN_REQUEST`**
  ```json
  {
    "v": 1,
    "type": "JOIN_REQUEST",
    "name": "דני",
    "sessionId": "abc123...",
    "handshakeId": "hs_xyz...",
    "playerId": "p_... (אופציונלי בחיבור מחדש)",
    "token": "secret... (אופציונלי בחיבור מחדש)",
    "avatar": "🦊",
    "color": "#00F0FF"
  }
  ```
- **`PING`** — בדיקת זמינות / heartbeat גיבוי מהטלפון למארח, כל `PHONE_HEARTBEAT_SECONDS` כשהמסך פתוח. **שלב 6.5:** כשהמסך של הטלפון נכבה או שהדפדפן עובר לרקע, הטלפון שולח מיד `PING` עם `away: true`. אם אחרי `SLEEP_AWAY_SECONDS` לא נשמע ממנו כלום, המארח מסמן אותו מנותק ("ישן"), וגם טלפון שלא נשמע `SLEEP_SILENT_SECONDS` נחשב ישן. `PING` רגיל או כל פעולה מחזירים אותו.

### 2.2 הודעות מארח -> שחקן (`h:{handshakeId}` / `p:{secret}`)

- **`JOIN_ACCEPTED`** — נשלח על ערוץ ה-handshake עם `playerId`, `secret`, `sessionId`, ו-`state` (המצב הציבורי העדכני).
- **`JOIN_REJECTED`** — נשלח על ערוץ ה-handshake עם `reason` (`NAME_TAKEN`, `ROOM_FULL`, `GAME_STARTED`, `INVALID_NAME`, `INVALID_TOKEN`, `HOST_DECLINED`, `ROOM_CLOSED`) והודעה ברורה בעברית.
- **`JOIN_PENDING_APPROVAL`** — נשלח כאשר שם קיים מנסה להצטרף ממכשיר חדש ללא `token` (ממתין לאישור המארח על הטלוויזיה).
- **`SESSION_REPLACED`** — נשלח לערוץ הפרטי כאשר אותו שחקן התחבר מחדש ממכשיר/לשונית חדשה עם `newSessionId`, כדי לנתק את המכשיר הישן.
- **`PLAYER_KICKED`** — נשלח לערוץ הפרטי כאשר המארח מסיר שחקן ידנית.

### 2.3 שידורים ציבוריים (`room:{CODE}`)

- **`PLAYER_LIST`** — רשימת `players` הציבורית (`id`, `name`, `color`, `avatar`, `connected`, `joinedAt`), ללא חשיפת `secret` או `sessionId`.
- **`HOST_STATE`** — קוד החדר, `phase` (`lobby` / `playing`), `createdAt`, `minPlayers`, `maxPlayers`.
- **`PING` / `PONG`** — סנכרון חיות.

> **חיסכון במכסת Realtime:** המארח משדר `PLAYER_LIST` ו-`HOST_STATE` רק כאשר המצב הציבורי משתנה בפועל (ולא בקצב פריימים).

---

## 3. מניעת התנגשות קודים (M1.4)

1. לפני יצירת חדר חדש, המארח בודק נוכחות (`Presence`) בערוץ `room:{CODE}` דרך `checkRoomHasActiveHost` למשך ~750ms.
2. אם נמצא מארח פעיל בערוץ (`role === 'host'`), הקוד נפסל והמערכת מגרילה קוד חדש (עד 6 ניסיונות).
3. **מקרה קצה נדיר (Race Condition בו-זמני):** מאחר שהאלפבית מכיל 29 תווים ללא תווים מבלבלים ($29^6 \approx 594.8$ מיליון קודים), ההסתברות ששני מארחים יגרילו את אותו הקוד באותן מילי-שניות אפסית. אם יקרה מצב כזה, הצופים ב-Presence של הערוץ יזהו שני מארחים, והשחקנים שמצטרפים מחדש יכולים לפתוח חדר חדש בלחיצה על "חדר חדש".

---

## 4. הודעות הערב והכלכלה (שלב 2, M2)

כל ההודעות החדשות ממשיכות להשתמש ב-`v: 1`. המארח הוא מקור האמת: הטלפון שולח בקשות בלבד, והמארח מאמת ומחליט.

### 4.1 מארח → כולם (`room:{CODE}`)

- **`EVENING_STATE`** — המצב הציבורי של הערב (`PublicEveningState`): שלב (`choosing` / `betting` / `reveal` / `playing` / `results` / `wheel` / `finished`), מספר המשחק, ארנקים, אפשרויות המשחק ומי בוחר, סטטוס הימורים, תוצאות וחלוקה, ומצב הגלגל.
  - **זמן:** במקום שעון מוחלט נשלח `remainingMs`. הטלפון ממיר אותו לדדליין לפי השעון המקומי שלו, כך שהבדלי שעונים בין המכשירים לא משנים.
  - **פרטיות עד החשיפה:** כל עוד ההימורים פתוחים, `betting.amounts` הוא `null` והסטטוס של כל שחקן הוא רק `choosing` או `locked`. גם `wallets` מציג את הארנק **לפני** ההימור, כדי שאי אפשר יהיה להסיק ממנו את הסכום. ברגע הנעילה (`reveal`) הכול נחשף ביחד.
  - נשלח רק כשהמצב הציבורי משתנה בפועל, ושוב כששחקן מתחבר מחדש.

### 4.2 מארח → שחקן אחד (`room:{CODE}:p:{secret}`)

- **`WALLET_STATE`** — הארנק וההימור של השחקן עצמו: `balance`, `betBase` (הארנק שממנו מחושבות התקרות), `minBet`, `maxBet` (כולל הכפלה במשחק האחרון), `lockedBet` (`null` אם עוד לא נעל, `0` אם בחר לא להמר) ו-`draft`. נשלח רק כשמשהו בו משתנה, ומחדש בכל חיבור מחדש של השחקן.
- **`BET_ACK`** — תשובה ל-`BET_REQUEST`: `ok`, ואם נדחה גם `reason` (`BELOW_MIN_BET`, `ABOVE_CAP`, `ALREADY_CONFIRMED`, `ROUND_LOCKED`, `STALE_ROUND` ועוד).

### 4.3 שחקן → מארח (`room:{CODE}:actions`)

כל בקשה כוללת `playerId` ו-`token` (ה-`secret` של השחקן). המארח מתעלם מבקשה שה-token שלה לא תואם.

- **`BET_REQUEST`** — `{ roundId, amount, confirm }`. `confirm: false` מעדכן את טיוטת הסליידר. `confirm: true` הוא "החזק לנעילה": ההימור סופי והצ'יפים עוברים מיד לקופה הנעולה. `amount: 0` עם `confirm: true` פירושו "לא מהמר".
- **`GAME_VOTE`** — `{ gameId }` (שלב 3). הצבעה על המשחק הבא. כל שחקן יכול להצביע ולשנות עד סוף הזמן, ורק למשחק שאינו אפור. `GAME_CHOICE` הישן מטופל כמו הצבעה.
- **`WHEEL_SPIN_REQUEST`** — שחקן שפשט רגל מושך את הגלגל. מתקבל רק מהשחקן שתורו כעת.

### 4.4 מחזור ערב

```
lobby → choosing → betting → reveal → playing → results → [wheel] → choosing … → finished
```

| שלב        | מה קורה                                                              | סיום                                                                     |
| :--------- | :------------------------------------------------------------------- | :----------------------------------------------------------------------- |
| `choosing` | כולם מצביעים על המשחק הבא. הרוב קובע; בתיקו או בלי קולות הגלגל מכריע | כשכל המחוברים הצביעו, או כשהמארח לוחץ "להמשיך עכשיו" (בבדיקות: 15 שניות) |
| `buyin`    | (משחקים טהורים) כל יושב בוחר כמה צ'יפים להביא לשולחן                 | 20 שניות, או מוקדם כשכל המחוברים נעלו                                    |
| `betting`  | טיוטות ונעילות מהטלפונים                                             | 18 שניות, או מוקדם כשכל המחוברים נעלו                                    |
| `reveal`   | כל ההימורים והקופה נחשפים ביחד                                       | 4 שניות                                                                  |
| `playing`  | המשחק רץ ומחזיר דירוג (בינתיים משחק דמה עם דירוג אקראי)              | כשהמשחק מדווח `finishGame`                                               |
| `results`  | חלוקת הקופה מוצגת                                                    | כשכל המחוברים שלחו `READY_NEXT`, או כשהמארח ממשיך (בבדיקות: 8 שניות)     |
| `wheel`    | כל פושט רגל זכאי מושך בתורו, ואם לא משך בזמן הגלגל מסתובב אוטומטית   | אחרי כל הסיבובים                                                         |

- **סוף הטיימר:** טיוטות של שחקנים **מחוברים** ננעלות אוטומטית. שחקן מנותק שלא נעל הוא "לא מהמר". הימור שננעל נשאר גם אם השחקן התנתק.
- **אורך הערב:** אין הגבלה. המארח לוחץ "המשחק הבא הוא האחרון" (`finalAt` במצב הציבורי). במשחק האחרון ("הכל או כלום") תקרת ההימור מוכפלת. אחרי המשחק האחרון אין גלגל.
- **`READY_NEXT`** (שחקן → מארח) — `{ playerId, token, gameNumber }`: "המשך למשחק הבא" במסך התוצאות. `readyIds` במצב הציבורי מראה מי כבר לחץ.
- **`REACTION`** (שחקן → מארח, שלב 4.5 M6) — `{ playerId, token, emoji }`: אימוג'י שעף מעל השם של השחקן בטלוויזיה. רק מהרשימה `REACTION_EMOJIS` (`lib/evening/fx.ts`), ואחד לכל שחקן בכל `REACTION_COOLDOWN_MS` (`allowReaction`). זה לא חלק ממצב הערב ולא משודר הלאה: רק הטלוויזיה מציגה.
- **דו-קרב כבוי:** המארח מתעלם מ-`CHALLENGE_SEND` ו-`CHALLENGE_RESPOND`.
- **גיבוי:** כל המצב (ארנקים, קופה נעולה, יומן) נשמר ל-`localStorage` מיד אחרי כל שינוי. אחרי רענון של הטלוויזיה, "המשך ערב קודם" מחזיר את הערב בדיוק לאותה נקודה. אם הרענון קרה באמצע משחק, המשחק מתחיל מחדש עם אותם הימורים נעולים.

## 5. משחק הטלת מטבע

ירד בשלב 20, יחד עם `COIN_GUESS` ו-`coinFlip`.

## 6. תוספות ממכרות (שלב 2, M6)

- `PublicEveningState.extras`: `challenges` של המשחק הנוכחי (גלויים לכולם), `audience` (האם פתוח, כמה זמן נשאר, מי הימר על מי, מינימום ומקסימום), ו-`challengeAmounts`.
- `result.extras`: `nearMiss`, תוצאות קופת הקהל, ותוצאות הדו-קרבות.
- הודעות שחקן → מארח (`room:{CODE}:actions`, כולן עם `playerId` ו-`token`):
  - `CHALLENGE_SEND { toId, amount }`
  - `CHALLENGE_RESPOND { challengeId, accept }`
  - `AUDIENCE_BET { targetId, amount }`
- המארח מאמת כל הודעה. פעולה לא חוקית נזרקת בשקט, והמצב הציבורי הבא מראה לטלפון מה קרה בפועל.

## 7. הצטרפות באמצע ערב (שלב 2, M7)

- `JOIN_REQUEST` של שחקן חדש מתקבל גם בזמן ערב שרץ, כל עוד הערב לא הסתיים. ב-`addOrReconnectPlayer` זה הדגל `allowLateJoin`. אחרי שהערב הסתיים התשובה עדיין `GAME_STARTED`.
- `PublicEveningState.pendingIds` הוא רשימת השחקנים שממתינים למשחק הבא. `PublicEveningState.lateJoinChips` הוא הארנק שמצטרף יקבל אם ייכנס עכשיו.
- טלפון שה-id שלו נמצא ב-`pendingIds` מציג מסך המתנה. בחזרה לבוחר המשחקים (או מיד, אם הצטרף בזמן הבחירה) השחקן מקבל ארנק ומופיע ב-`wallets` כמו כולם.

## 8. שלב 3: הצבעה, משחקים טהורים ופוקר

### 8.1 שחקן → מארח (`room:{CODE}:actions`)

- **`GAME_VOTE`** — `{ gameId }`: הצבעה, כמתואר בסעיף 4.3.
- **`BUY_IN_REQUEST`** — `{ tableId, amount, confirm }`: קניית צ'יפים לשולחן של משחק טהור.
  - `confirm: false` הוא טיוטת סליידר, `confirm: true` הוא נעילה.
  - הסכום חייב להיות בין `min` ל-`max` של השחקן (100–400, או כל הארנק אם יש בו פחות מ-100).
  - `tableId` שאינו של השולחן הנוכחי נזרק.
- **`GAME_ACTION`** — `{ gameNumber, action }`: פעולה גנרית במשחק שרץ דרך ממשק המשחקים האחיד.
  - המארח מעביר אותה ל-`onAction` של מודול המשחק.
  - פעולה לא חוקית נזרקת, והמארח שולח לטלפון מחדש את `GAME_PRIVATE` שלו, למקרה שהטלפון פעל לפי תצוגה ישנה.
  - פעולות הפוקר מפורטות ב-`docs/poker.md`.

### 8.2 מארח → שחקן אחד (`room:{CODE}:p:{secret}`)

- **`GAME_PRIVATE`** — `{ playerId, gameNumber, kind, view }`: התצוגה הסודית של השחקן במשחק שרץ.
  - בפוקר זה `PrivatePokerState`: הקלפים שלו, שם היד, הפעולות החוקיות כשתורו, פעולה מוקדמת, והאם אפשר להראות קלפים.
  - נשלח רק כשמשהו בו משתנה, בלי ספירת הזמן לאחור. נשלח מחדש בחיבור מחדש של השחקן, ושוב אם השליחה נכשלה.
- **`WALLET_STATE.buyIn`** — `{ tableId, min, max, draft, locked }` בזמן ה-buy-in, למי שיש לו מושב.

### 8.3 מצב ציבורי (`EVENING_STATE`)

- **`choice`** — `{ options, votes, picked, pickedBy, wheelFrom }`:
  - לכל אפשרות: `kind`, `minPlayers`, `blurb`, `disabled` (הסיבה שהמשחק אפור), ומספר הקולות.
  - `pickedBy` הוא `'vote'` או `'wheel'`. `wheelFrom` הם המשחקים שהגלגל בחר ביניהם.
- **`choice.rules`** (שלב 7.5) — `true` כשהמשחק נבחר והחוקים שלו על המסך. הטלוויזיה מראה `GameRules`, והטלפונים את רשימת החוקים (`RulesPhone`) עד שהמארח לוחץ "התחל משחק".
- **`gamePlayers`** (שלב 9) — מי משחק/ת במשחק הנוכחי (רק ב-playing). שחקן שהטלפון שלו ישן כשהמשחק התחיל לא בפנים, והטלפון שלו מראה "👀 צופים".
- **`paused`** (שלב 7.5) — `true` כשהמארח לחץ "⏸ עצור". הטלפונים מכסים את המסך ב"המשחק עצור", והמארח דוחה כל `GAME_ACTION`, הימור, buy-in והימור קהל (`PAUSED`). כל הזמנים בתצוגה קפואים ברגע העצירה.
- **`table`** — `{ tableId, gameId, seated, spectators, locked, buyIns }`. `buyIns` הוא `null` כל עוד ה-buy-in פתוח, כדי שהסכומים יישארו סודיים.
- **`game`** — `{ kind, view }`: התצוגה הציבורית של המשחק שרץ. בפוקר זה `PublicPokerState` (`lib/protocol/poker.ts`). קלפי יד מופיעים בה רק בהצגה, בהרצה של אול-אין, או כשהזוכה בחר להראות. בדיקה אוטומטית מוודאת את זה.
- **`result.pure`** — `true` במשחק טהור. אז `bets` הם ה-buy-ins ו-`payouts` הם הערימות בסוף.

## 8.4 שלב 4: המארח בוחר, הבית והפרס

- **בחירת משחק:** כש-`config.chooser` הוא `'host'`, הטלפונים לא מצביעים (`GAME_VOTE` נזרק). המארח בוחר בטלוויזיה (`hostPickGame`), ו-`choice.pickedBy` הוא `'host'`.
- **משחק נגד הבית** (`kind: 'house'`: `crash`, `roulette`, `blackjack`) ו**משחק פרס** (`kind: 'prize'`: `trivia` וכל קטגוריות הטריוויה, `trivia_geography` … `trivia_mix`) עוברים מ-choosing ישר ל-playing, עם כל השחקנים. אין betting ואין buyin.
- **הפעולות** עוברות ב-`GAME_ACTION` הרגיל. הרשימה המלאה של המשחקים נגד הבית ב-[`docs/casino.md`](casino.md). בטריוויה: `{type:'answer', index, value}`, כאשר `index` הוא מספר השאלה ו-`value` הוא אינדקס התשובה, `true`/`false`, מספר בסליידר ובמקלדת, או בשאלת סדר רשימת האינדקסים של הפריטים (כפי שהוצגו) בסדר שהשחקן בחר (ראו [`docs/trivia.md`](trivia.md)). שלב 5.5: `{type:'feedback', index, kind: 'easy'|'hard'|'wrong'}` על שאלה שכבר נחשפה. המארח שומר אותו בטלוויזיה (`mega_game_trivia_feedback_v1`) ולא מעביר אותו למודול. המצב הציבורי של הטריוויה כולל `category`, ולכל שאלה `category`, `items` (סדר) ו-`media`.
- **`GAME_PRIVATE`:** `PrivateCrashState`, `PrivateRouletteState`, `PrivateBlackjackState` ו-`PrivateTriviaState` (`lib/protocol/`). בתוכם הגבולות של השחקן לסיבוב (`min`/`max`), ההימור שלו והמצב שלו. הארנק עצמו מגיע כרגיל ב-`WALLET_STATE`.
- **מה סודי:** נקודת הפיצוץ, המספר ברולטה לפני הנחיתה, הקלף הסגור של הדילר והתשובה הנכונה בטריוויה לא יוצאים מהמארח לפני הזמן. בדיקות אוטומטיות מוודאות את זה.
- **`result.mode`:** `'house'` בסיום משחק נגד הבית (`bets` = כמה כל אחד הימר, `payouts` = כמה חזר), `'prize'` בטריוויה.
- **סיום ערב:** פעולת מארח בטלוויזיה (`finishEvening`), בלי הודעה מהטלפון.

## 8.5 שלב 5: משחקי קופסא

- **מבצע רמז** (`kind: 'prize'`, `clue`) עובר מ-choosing ישר ל-playing כמו טריוויה. הפעולות (`team`, `start`, `captain`, `clue`, `propose`, `vote`, `cancel`) מתוארות ב-[`docs/board-games.md`](board-games.md).
- **`PublicClueState`** (`lib/protocol/clue.ts`) כולל את המילים, `revealed` (צבע רק לקלפים שנחשפו), `left`, `turn`, `clue`, `history`, `vote` (בעד/נגד וזמן שנותר) ו-`teamsProblem`. המפתח המלא מופיע בו רק בשלב `over`.
- **`PrivateClueState`**: הקבוצה שלי, האם אני המפקד/ת, המפתח (רק למפקד/ת) וההצבעה שלי.
- **שלב 6, שלישייה** (`triples`): `{type:'claim', cards:[a,b,c], v: boardVersion}`. `PublicTriplesState` (`lib/protocol/triples.ts`) כולל את השולחן, `boardVersion`, ניקוד ושלישיות, נעילות (`lockedUntil`, בשעון המארח), `last` (השלישייה האחרונה והקלפים שנכנסו), `lastWrong` ו-`extra`. `PrivateTriplesState`: הנעילה שלי ו-`feedback` (`ok`, `wrong`, `taken` עם `by`).
- **שלב 6, חטוף!** (`grab`): `{type:'draw'}` ו-`{type:'grab'}`. `PublicGrabState` (`lib/protocol/grab.ts`): לכל מושב כמה קלפים ביד ובערימה והקלף העליון, התור והזמן שלו, `mode`, `freeUntil`, `outAt`, `lastDraw`, `grab` (מי חטף, סוג, מי התאים ומי אסף כמה) ו-`winner`. `PrivateGrabState`: כמה קלפים ביד והאם התור שלי.
- **שלב 7, שקרן!** (`liar`): `{type:'bid', count, face}`, `{type:'dudo'}` ו-`{type:'calza'}`. `PublicLiarState` (`lib/protocol/liar.ts`): לכל מושב כמה קוביות ו-`out`, הצופים, סך הקוביות, התור והזמן שלו, הטענה וההיסטוריה של הסיבוב, `palifico`, `calza`, `reveal` (כל הכוסות, רק אחרי צ'יט/בול) ו-`winner`. `PrivateLiarState`: הקוביות שלי, האם התור שלי, ו-`blind` בסיבוב עיוור (אז `dice` הוא `null`). ב-`reveal` יש `lost`: כמה קוביות הפסיד/ה המפסיד/ה (2 בבול מדויק).
- **שלב 8, משחקי קלפים** (`yaniv`, `queen`, `cheat`, פירוט ב-`docs/card-games.md`): הטיפוסים ב-`lib/protocol/cards.ts`. יניב: `{type:'play', cards, take}`, `{type:'slam'}`, `{type:'yaniv'}`; `PublicYanivState` עם המושבים (כמה קלפים, ניקוד, `out`), הקבוצה העליונה (`top`), הקופה, התור, `last`, `slam` (רק מי ועד מתי), `reveal` (כל הידיים, רק אחרי יניב!); `PrivateYanivState`: היד, הסכום, `canYaniv`, `slamCard`. מלכה שחורה: `{type:'offer', card}`, `{type:'take', pick}`, `{type:'more'}`; `PublicQueenState` עם מי מעביר למי, כמה קלפים הוצעו, `forced`, `lastPass` ו-`result` (כל הידיים, רק בסוף); `PrivateQueenState`: היד, ההצעה שלי, `mustOffer`, `mayTake`, `received`. צ'יט: `{type:'play', cards, rank}`, `{type:'draw'}`, `{type:'call'}` (רק מי שבתור, על ההנחה שלפניו/ה; שלב 10) ו-`{type:'pass'}` ("מאמין/ה" על קלף אחרון); `PublicCheatState` עם כמה קלפים לכל אחד, הערימה והקופה (מספרים), ההצהרות (`plays`), `allowed`, `call` (הקלפים שנבדקו, רק בחשיפה), `lastDraw`, `lastCard` (מי הניח/ה קלף אחרון ומחכה להחלטה); `PrivateCheatState`: היד, `myTurn`, `canCall`. פרזידנט: `PublicPresidentState.skip` (`{by, skipped, at}`): אותו ערך שדילג על הבא/ה (שלב 10).
- **שלב 9, פרזידנט** (`president`): `{type:'play', cards}`, `{type:'pass'}`, ובהחלפה `mode`/`ask`/`offer`/`accept`/`veto`/`give`. `PublicPresidentState` (`lib/protocol/cards.ts`): שלב, סיבוב מתוך כמה, `finalRound` ו-`multiplier`, מושבים (כמה קלפים, ניקוד, מעמד, מקום, `twoOut`, `passed`), הקבוצה העליונה (`top`), התור, `last`, `cut`, `threes` (ה-3 שנזרקו, גלויים), `exchange` (מי עם מי וכמה עבר, בלי הקלפים), `roundResult` ו-`winner`. `PrivatePresidentState`: היד, `myTurn`, `playable`, `canPass`, ו-`swap` (התפקיד שלי בהחלפה, השיטה, מה לקחתי, ההצעה, מה נשלל, תשובת הפאנל, מה קיבלתי).
- **שעון המארח בדפדפן:** בתצוגות של שלב 6 יש `now`, ו-`useHostClock` (`components/ui/useHostClock.ts`) מחשב ממנו טיימרים חיים.
- **פעולת מארח:** הטלוויזיה שולחת פעולות משחק בשם `HOST_ID` (`'__host__'`) דרך `hostGameAction` ב-`useEveningHost`. כרגע רק `start` במבצע רמז.

- **זיכרון (שלב 17):** `{type:'move', to}`, `{type:'pick', cell}`, ומ-`HOST_ID` `{type:'board', size}`. התצוגה `PublicMemoryState`; השדה `world` (מה שעל הקלפים הפתוחים) נשאר בטלוויזיה ולא משודר.

## 8.6 שלב 10: בוטים

- **אין הודעה להוספה או הסרה של בוט.** רק המארח מוסיף ומסיר, מהטלוויזיה (לובי או בין משחקים). הסרה רושמת את הארנק כ-`bot_exit`.
- **`PublicPlayer.isBot`** — לתצוגה בלבד (🤖 בפינת האווטאר, שהוא `b:<אימוג'י>`). הבוט עצמו רץ בטלוויזיה ושולח את ההודעות הרגילות (`GAME_ACTION`, `PLACE_BET`, `READY_NEXT`...) עם ה-secret שלו, דרך אותו `handleAction`. פירוט ב-[`docs/bots.md`](bots.md).

## 8.7 שלב 11: מיני גיימס (קלט בזמן אמת)

- **`RTC_OFFER`** (שחקן → מארח, `room:{CODE}:actions`): `{playerId, token, linkId, sdp}`. הטלפון פותח WebRTC data channel לג׳ויסטיק (לא מסודר, בלי שליחה חוזרת), ושולח את ההצעה אחרי איסוף ICE (עד 1.2 שניות, בלי trickle). `linkId` חדש לכל ניסיון.
- **`RTC_ANSWER`** (מארח → שחקן, `room:{CODE}:p:{secret}`): `{linkId, sdp}`. הטלפון מתעלם מתשובה עם `linkId` אחר.
- **בקישור עצמו** (לא בערוץ החדר): `[seq, x, y, b, ax, ay, f, u]` (x, y, ax, ay כפול 100) 30 פעמים בשנייה מהטלפון (ומיד בלחיצה או בשחרור), ו-`["p", t, rtt]` / `["q", t]` כל 300ms: זמן הלוך-חזור (שהטלפון מודד ומספר לטלוויזיה), וסימן חיים. `LinkMeter` סופר בטלפון מה אבד ומה איחר, ומזה בא סימן הווייפיי החלש (`WEAK_NET`). טלפון שלא שמע כלום 1.2 שניות שולח בערוץ החדר ופותח קישור חדש.
- **בלי קישור:** אותו קלט ב-`GAME_ACTION` עם `action: {type: 'input', seq, x, y, b, ax, ay, f, u}`, רק כשהוא משתנה, וחזרה פעם ב-500ms. המארח מכניס אותו ישר לעולם (בלי commit ובלי שידור), והטלוויזיה מראה "🐢 חיבור איטי". `{type: 'ready'}` ב-`GAME_ACTION` אומר שהטלפון לרוחב (ובמסך מלא).
- **`EVENING_STATE` בלי העולם:** בזמן מיני גיים התצוגה הציבורית בשידור היא `liteMiniView` (שלב, מוכנים, זמנים, `board`, `now`), בלי `world`. את הזירה רואים רק בטלוויזיה. `GAME_PRIVATE` (אורך, חיים, תחמושת, יכולת, `respawnAt`, `now`) נשלח עד פעמיים בשנייה.
- **כדורגל (שלב 12):** בזמן `ready`: `{type: 'team', team: 'red'|'blue'}` מהטלפון, ו-`{type: 'split'}` מהטלפון או מהטלוויזיה (`HOST_ID`). בתצוגה הציבורית (גם בשידור לטלפונים): `teams` (מי באיזו קבוצה), `teamsProblem` (למה עוד לא מתחילים, או `null`) ו-`score`. בעולם (רק בטלוויזיה) `log`: כל הגולים של המשחק לסיכום. בעולם גם `ball.holder` (מי מחזיק בכדור) ולכל שחקן `dashUntil` ו-`dizzyUntil`. `GAME_PRIVATE` בכדורגל: קבוצה, גולים, בישולים, מונים של לחיצות A (בעיטה/חטיפה) ודאש (`shots`, `uses`), `hasBall`, `dizzyUntil`, `dashReadyAt`. בערוץ ה-WebRTC הטלוויזיה שולחת לטלפון `['b', 1]` / `['b', 0]` (הכדור אצלך או לא) ברגע שזה משתנה ושוב פעם בשנייה, כדי שהכפתור יתחלף מיד.
- **כדורגל, סוג המשחק ופנדלים:** מ-`HOST_ID` בזמן `ready`: `{type:'mode', mode:'regular'|'plus'}`. בזמן הפנדלים מהטלפון, ב-`GAME_ACTION` רגיל: `{type:'stop', turn, t}` (כמה זמן מד הכוח רץ אצל הבועט/ת), `{type:'shoot', turn, x, y}` (מטרים, במישור השער) ו-`{type:'dive', turn, x, y}` מהשוער/ת, שאפשר לשנות עד הבעיטה. בתצוגה הציבורית `mode`, `picked`, `part` (`main`/`extra`/`pens`), `moment`, `until` ו-`pens` (`PublicPens`): **לאן מכוונים ולאן קופצים לא יוצא לאף מסך לפני הבעיטה**, רק `set` (השוער/ת כבר בחר/ה). בעולם של הטלוויזיה `pens.shot` מגיע מרגע הבעיטה.
- **מרוץ מכוניות (שלב 17):** אותו קלט: `x`,`y` הם הכיוון שההגה מצביע אליו על המסך (באורך 1), `b` גז (1) וברקס (2), `f` מונה לחיצות בוסט. מ-`HOST_ID`: `{type:'races', races}`. ב-WebRTC הטלוויזיה שולחת `['c', n]` כשמספר הטעינות משתנה (ולכולם פעם בשנייה), ו-`['h', …]` על התנגשות. `GAME_PRIVATE` (`PrivateRaceState`): מרוץ, רגע, הקפה, מקום, טעינות, `wrong`, `heading` (הכיוון על קו הזינוק), נקודות.
- **קרב על הגג וזירת מכות (שלב 16):** בעולם (רק בטלוויזיה) `hits` (`MiniHit`: מי פגע/ה במי, איפה ובאיזה כוח). בערוץ ה-WebRTC הטלוויזיה שולחת `['h', 1]` למי שפגע/ה ו-`['h', 2]` למי שחטף/ה, לרטט מיידי. `GAME_PRIVATE` בקרב על הגג: גם `hits` ו-`points`. בזירת מכות (`PrivateBrawlState`): `round`, `rounds`, `moment` (`countdown`/`fight`/`table`/`done`), `momentUntil`, `alive`, `inRound`, `pct`, `dashReadyAt`, `place`, `kos`, `gained`, `points` ומוני הלחיצות `shots` (מכה) ו-`uses` (דאש). בקלט: `b` עם `BTN_A` בקרב על הגג = ממשיך לירות.
- פירוט ב-[`docs/minigames.md`](minigames.md).

## 8.8 שלב 13: משחקי האימפוסטר

הכל עובר ב-`GAME_ACTION`, `GAME_PRIVATE` ו-`EVENING_STATE` הרגילים. הטיפוסים ב-`lib/protocol/impostor.ts`.

- **אימפוסטר מילה, שחקן:** `{type:'seen'}`, `{type:'word', word}`, `{type:'vote', target}`. **מארח (`HOST_ID`):** `{type:'deal', count, rounds}`, `{type:'draw'}`, `{type:'continue'}`, ו-`{type:'next'}` לסבב הבא.
- **אימפוסטר שאלות, שחקן:** `{type:'answer', value}` (שחקן = מזהה), `{type:'vote', target}`. **מארח:** `{type:'deal', rounds}`, ו-`{type:'next'}` (לפתוח את ההצבעה מוקדם, או לסבב הבא). `main` (השאלה של כולם) ציבורי משלב `talk`.
- **בשניהם:** `match: {no, of, wins}` במצב הציבורי.
- **פרטי:** `PrivateImpostorState` (`card`: תפקיד ומילה או רמז, `myVote`) ו-`PrivateQuestionsState` (`question`, `answerKind`, `myAnswer`, `myVote`). השאלה נשלחת בלי שום סימן שהיא שונה.
- **ציבורי:** מי הצביע ומי ענה, לא מה. הקולות, התפקידים והשאלות מופיעים רק בשלבי החשיפה.

## 8.9 שלב 15: על הסקאלה ורמז הצבע

הכל עובר ב-`GAME_ACTION`, `GAME_PRIVATE` ו-`EVENING_STATE` הרגילים. הטיפוסים ב-`lib/protocol/aim.ts`, זהים לשני המשחקים.

- **שחקן:** `{type:'clue', turn, text}` (רק נותן/ת הרמז, פעם אחת), `{type:'guess', turn, guess}` (פעם אחת). `guess` הוא 0–100 ב"על הסקאלה", ומספר משבצת 0–287 (`שורה × 24 + עמודה`) ברמז הצבע. `turn` שלא תואם לתור הנוכחי נדחה.
- **מארח (`HOST_ID`):** `{type:'rounds', turn, rounds}` בפתיחה, `{type:'next', turn}` להתחלה, אחרי הנקודות ומהטבלה.
- **פרטי** (`PrivateAimState`): `target` רק לנותן/ת הרמז, `myGuess`.
- **ציבורי** (`PublicAimState`): מי נעל, לא איפה. `reveal.guesses` רק מהחשיפה, `reveal.target` משלב 1, והנקודות (גם ב-`scores`) משלב 2.

## 8.10 שלב 18: פונג, תפוס ת׳דגל, עצירה מושלמת ורמז הציור

- **פונג ותפוס ת׳דגל:** הקלט הרגיל של המיני גיימס (8.7). בתפוס ת׳דגל יש גם `team` ו-`split` כמו בכדורגל, `f` הוא הכפתור החכם ו-`u` הדאש, והטלוויזיה שולחת ב-WebRTC `['z', bits]` (מה הכפתור עושה עכשיו).
- **עצירה מושלמת:** `CLOCK_PING` (שחקן → מארח) ו-`CLOCK_PONG` (מארח → כולם, תשובה אחת לכמה טלפונים, לכל היותר כל 120ms) לסנכרון השעון. `{type:'stop', round, t}`: מאיות השנייה מתחילת הטיימר לפי שעון המארח, או `null` כשאין סנכרון (ואז קובע זמן ההגעה). הלחיצות של אחרים ציבוריות רק בחשיפה.
- **רמז הציור** (`lib/protocol/sketch.ts`):
  - **מארח (`HOST_ID`):** `{type:'rounds', turn, rounds}`, `{type:'next', turn}`.
  - **מנחש/ת:** `{type:'guess', turn, text}`. **מצייר/ת:** `{type:'hello', turn, key}` (המסך הזה מצייר; `key` חדש אחרי רענון), `'swap'`, `'start'`.
  - **הציור:** ב-WebRTC נפרד, אמין ומסודר (`openPhoneLink({reliable: true})`): `['d', turn, key, n, ops]` כל 50ms, והטלוויזיה מאשרת `['d', key, n]`. בלי קישור: `GAME_ACTION` עם `{type:'draw', turn, key, n, ops}` כל 100ms, והאישור ב-`pen.n` הפרטי. בלי אישור 2.5 שניות נשלח כל הציור מחדש.
  - **`ops`:** `['s', צבע, עובי, x, y]` קו חדש, `['p', x, y, …]` נקודות, `['e']` סוף, `['u']` ביטול, `['x']` נקה הכל, `['r', strokes]` הכל מחדש. הלוח הוא 1600×1200.
  - **פרטי** (`PrivateSketchState`): `word` רק למצייר/ת, `pen`, `restore` אחרי רענון, `got`, `close` ("כמעט!"). **ציבורי:** `blanks` רק מתחילת הציור, `said` (ניחושים שגויים; ניחוש כמעט נכון לא מופיע), `got`, ו-`word` רק בחשיפה. הלוח (`world`) לא משודר לטלפונים.

## 8.11 מנהל/ת: שליטה מרחוק בטלוויזיה

- **`PLAYER_LIST`:** `isManager: true` לשחקן/ית שמונה/תה בטלוויזיה (אחד/ת לכל היותר).
- **הפקודות** (`RemoteOp`, `lib/protocol/remote.ts`): `['go', 'up'|'down'|'left'|'right']`, `['ok']`, `['back']`, `['pause']`, `['move', dx, dy]` (אלפיות מרוחב הטלוויזיה), `['tap']`.
- **הדרך:** קישור WebRTC אמין משלו (`RTC_OFFER` עם `use: 'remote'`, כדי לא לסגור את הקישור של המשחק): `['r', op, …]`, והטלוויזיה מחזירה `['t', שם הכפתור המסומן]`. בלי קישור: `REMOTE_CONTROL` (שחקן → מארח) עם `{playerId, token, ops}`, העכבר עד 10 פעמים בשנייה.
- **אבטחה:** המארח בודק token וגם שהשולח/ת הוא/היא המנהל/ת עכשיו, ומסנן כל פקודה לא מוכרת (`cleanOps`).

## 8.12 שלב 19: סמל כפול ועיירה

- **שלישייה:** מ-`HOST_ID` `{type:'length', all}` בשלב `setup`; `all` בתצוגה הציבורית.
- **סמל כפול** (`lib/protocol/double.ts`): `{type:'tap', round, symbol, t}` (`t` = זמן הלחיצה בשעון המארח, או `null`), ומ-`HOST_ID` `{type:'deck', deck:'full'|'short'}`. הקלף שבאמצע (`center`) מגיע רק כשהוא נפתח. פרטי: `lockedUntil`, `found`. קודים: `TOO_LATE`, `LOCKED`, `TOO_SOON`, `ALREADY`.
- **עיירה** (`lib/protocol/town.ts`): `{type:'seen'}`, `{type:'pick', night, target}`, `{type:'answer', night, target, yes}`, `{type:'vote', target}`, אותן הודעות לכל התפקידים. מ-`HOST_ID`: `{type:'deal', count}`, `{type:'more'}`, `{type:'vote'}`. התפקיד והבחירות רק ב-`PrivateTownState`; `result` עם התפקידים רק ב-`over`.

## 8.13 שלב 20: ערב שלם

פירוט ב-[`evening.md`](evening.md).

- **`EVENING_ACTION`** (שחקן → מארח): `{gameNumber, action}`. `action` הוא אחד מאלה: `{type:'here'}`, `{type:'veto', game}`, `{type:'pick', game}`, `{type:'joker'}`, `{type:'again'}`, `{type:'opponent', id}`, `{type:'duel_game', game}`. פעולה של מי שאינו/ה בתור, או מחוץ לשלב, נזרקת.
- **ההצבעה** עצמה היא `GAME_VOTE`, גם על הקלף הסגור (`gameId: 'mystery'`).
- **שלבים חדשים:** `duel` ו-`halftime`. במחצית ממשיכים עם `READY_NEXT`.
- **`PublicEveningState.full`** (`lib/protocol/full.ts`): זמן שנשאר, `asleep`, `canClose`, `boost` (קופה כפולה, ג׳וקרים, פרס על הראש), `jokers` (מי עוד יכול/ה), `again`, `news` (הכרוז), `duel` ו-`summary`.
- **`choice`:** `power`, `picker`, `again`, ולכל קלף `card` (`minutes`, `pot`, `mystery`). קלף סגור נשלח בלי שם, קטגוריה או זמן.
- **בכל ערב:** `tables` (ארנק השולחן והתקרה בקזינו) ו-`result.bonuses` (רגע יפה, ג׳וקר, פרס על הראש).

## 8.14 לחיצות שלא הולכות לאיבוד

- **מספר לכל לחיצה:** כל פעולה של שחקן נושאת `n`. הטלפון (`Outbox`, `lib/net/outbox.ts`) שולח שוב אחרי 60, 150, 350, 800, 1,500, 2,500 ו-4,000ms עד שהטלוויזיה עונה, ומוותר אחרי 5.5 שניות. שתי החזרות הראשונות רק בקו הישיר, ומהשלישית גם בערוץ החדר (`ROOM_FROM_TRY`). הטלוויזיה (`Inbox`) מבצעת כל מספר פעם אחת.
- **תשובה:** `ACTION_ACK` בערוץ הפרטי, או `["k", n, ok, code]` בקו הישיר.
- **הקו הישיר:** לכל טלפון קישור WebRTC אמין לאורך כל הערב (`RTC_OFFER` עם `use: 'talk'`, `lib/net/line.ts`). בלעדיו הכול עובר בערוץ החדר כמו קודם. בקו שני ערוצים: `draw` (אמין ומסודר) ו-`quick` (לא מסודר, בלי שליחה חוזרת). חבילה שאבדה מעכבת את הערוץ האמין עד חצי שנייה, ולכן לחיצות (`["A", [כל מה שעוד מחכה לתשובה]]`), אישורים ומצבים יוצאים בשניהם, והראשון שמגיע קובע. גם הג׳ויסטיק והרמזים (`b`, `h`, `c`, `z`) עוברים בקו הזה כשהקישור של המשחק למטה (`line.hint`).
- **בלי לחכות לציור:** כל שינוי מוצלח בטלוויזיה (`commit`) יוצא לטלפונים מיד, לפני ש-React מצייר. זמנים קבועים (תור, חשיפה) נגמרים בזמן ולא עד רבע שנייה אחרי (`nextDeadline`, עם 60ms ללחיצה של הרגע האחרון). כשכל הטלפונים על הקו הישיר, אותו מצב בערוץ החדר הוא רק גיבוי, פעם ב-400ms. הגיבוי של הטלוויזיה נכתב 250ms אחרי השינוי, או מיד כשהדף נסגר.
- **`PING`** עובר בקו הישיר כשהוא פתוח. שחקן שהקו שלו חי לא מסומן מנותק גם כשהאינטרנט נפל.
- **מצב שאבד:** כל מצב נושא חותמת `at`, ו-`PING.seen` אומר מה הטלפון ראה, כך שהטלוויזיה שולחת שוב מה שחסר.
- **פעולה חדשה בטלפון** עוברת תמיד דרך `onAction` (`SendAction`), לא ישר לערוץ.

## 9. מראה השחקן

- **`JOIN_REQUEST.avatar`** — אימוג'י מהקטלוג (`lib/avatar`) או דמות בנויה `c:<גוף>-<עיניים>-<פה>-<ראש>` (כל חלק 0–7). ערך אחר נזרק, והמארח בוחר אווטאר פנוי.
- **`JOIN_REQUEST.color`** — כל צבע `#RRGGBB`. אם הוא דומה מדי לצבע של שחקן אחר, המארח מזיז את הגוון לצבע הפנוי הקרוב.
- **`PROFILE_UPDATE`** (שחקן → מארח, `room:{CODE}:actions`) — `{ playerId, token, avatar?, color? }`. שינוי מראה בכל שלב, עם אותם כללים. הטלפון שולח אותו בהשהיה של רבע שנייה בזמן גרירת הסליידר. המארח מעדכן את החדר, וה-`PLAYER_LIST` הבא מעדכן את כולם.

## 8.15 שלב 21: הכי אני

- **ציבורי** (`PublicMostMeState`, `lib/protocol/mostme.ts`): `answered` אומר מי ענה/תה, לא מה. `options` נפתחות אחת אחת, ו-`options[].by` הוא `null` עד שהשמות נחשפים; גם `scores` מתעדכן רק אז.
- **פרטי** (`PrivateMostMeState`): `myAnswer`.
- **שחקן/ית:** `{type:'answer', turn, text}` (עד 60 תווים), ומי שהשאלה עליו/ה `{type:'pick', turn, n}`.
- **מארח (`HOST_ID`):** `{type:'rounds', rounds}` בפתיחה, ו-`next` / `swap` / `skip` עם `turn` ו-`stage`. לחיצה שהתיישנה נדחית (`STALE`).
