Export Music — האתר והאזור האישי

קבצים:
  index.html      האתר הראשי
  area.html       האזור האישי לתלמידים (כתובת: /area)
  admin.html      מסך הניהול (כתובת: /admin)
  teacher.html    יומן המורים (כתובת: /teacher)
  store.html      החנות (כתובת: /store)
  agreement.html  דף הסכם הלימודים (צפייה, חתימה והדפסה)
  agreement.js    נוסח הסכם הלימודים (לעריכה, מומלץ שעורך דין יעבור עליו)
  store-controller.png, store-headphones.png, store-cables.png   תמונות ברירת מחדל למוצרים
  server.js       השרת
  syllabus.js     השיעורים, המשימות והבחנים לכל מסלול
  push.js         התראות לטלפון
  gcal.js         חיבור ליומן גוגל
  sw.js           קובץ ההתראות של הדפדפן
  em-192.png, em-512.png, apple-touch-icon.png   אייקון האפליקציה
  package.json    הגדרות Node

הגדרות ב-Render (Web Service):
  Build Command:  npm install
  Start Command:  node server.js
  Disk:           Mount Path = /var/data
  Environment:    DATA_DIR = /var/data
                  ADMIN_CODE = קוד מנהל (לפחות 6 תווים)
                  GOOGLE_SA_JSON = התוכן המלא של קובץ המפתח של ה-Service Account
                  GCAL_ID = מזהה היומן של בית הספר (Calendar ID)

יומן גוגל: אירוע חוסם מורה אם השם שלו מופיע בכותרת או בתיאור,
או אם בכותרת כתוב "סגור" (חוסם את כל המורים).
