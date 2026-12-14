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
- **`PING`** — בדיקת זמינות / heartbeat גיבוי מהטלפון למארח.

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
