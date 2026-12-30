'use client';

/** The last net, when even the frame of the page broke: plain, with nothing that can fail. */
export default function GlobalError() {
  return (
    <html lang="he" dir="rtl" translate="no">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'grid',
          placeContent: 'center',
          justifyItems: 'center',
          gap: 24,
          background: '#060711',
          color: '#fff',
          fontFamily: 'sans-serif',
          textAlign: 'center',
        }}
      >
        <h1>הייתה תקלה. הערב שמור.</h1>
        <button
          type="button"
          autoFocus
          onClick={() => window.location.reload()}
          style={{ fontSize: 24, padding: '14px 32px', borderRadius: 16 }}
        >
          🔄 לטעון את הדף מחדש
        </button>
      </body>
    </html>
  );
}
